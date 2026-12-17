-- =====================================================================
-- 0094: CARRINHO DO SITE COM COMBOS E PROMOÇÕES (/contato).
-- O cliente agora põe no carrinho, além dos produtos (unidade ou caixa):
--   - COMBOS ativos (preço do combo, como aparece no site);
--   - PROMOÇÕES "leve N por R$ X" (cada "1" no carrinho = N unidades).
-- O banco confere tudo de novo (preço, combo ativo, promoção ativa).
-- No pedido guardado:
--   - combo: produto_id = id do combo e combo = true (o PDV acha o combo);
--   - promoção: N × quantidade unidades do produto, a X / N cada.
-- Muda SÓ a função deusede_site_enviar_pedido. Item sem "tipo" continua
-- sendo produto, como na 0091 (o site antigo segue funcionando).
-- NÃO MUDA: tabelas, produtos, preços, combos, promoções, estoque, vendas.
-- Rodar depois da 0091 (e da 0093). Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function public.deusede_site_enviar_pedido(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  s deusede.site_info;
  e deusede.site_entrega;
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_tipo text := coalesce(p ->> 'tipo', '');
  v_forma text := coalesce(p ->> 'forma_pagamento', '');
  v_lat double precision := nullif(p ->> 'lat', '')::double precision;
  v_lng double precision := nullif(p ->> 'lng', '')::double precision;
  v_km numeric;
  v_taxa numeric;
  v_item jsonb;
  v_itens jsonb := '[]';
  v_sub numeric := 0;
  v_qtd int;
  v_emb boolean;
  v_preco numeric;
  pr record;
  v_cb record;
  v_pm record;
  v_kind text;
  v deusede.site_pedidos;
begin
  select * into s from deusede.site_info where id = 1;
  select * into e from deusede.site_entrega where id = 1;
  if not coalesce(s.publicado, false) or not coalesce(e.pedido_app, false) then
    raise exception 'Pedido pelo site desligado no momento. Chame no WhatsApp.';
  end if;
  if length(v_nome) < 2 then raise exception 'Escreva seu nome.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'Telefone inválido: coloque o DDD.'; end if;
  if v_tipo not in ('entrega', 'retirada') then raise exception 'Escolha entrega ou retirar na loja.'; end if;
  if v_forma not in ('pix', 'dinheiro', 'cartao') then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(p -> 'itens') <> 'array' or jsonb_array_length(p -> 'itens') = 0 then raise exception 'O pedido está vazio.'; end if;
  if jsonb_array_length(p -> 'itens') > 60 then raise exception 'Pedido grande demais pelo site. Chame no WhatsApp.'; end if;

  -- trava contra robô: no máximo 60 pedidos por hora no total e 5 por telefone
  if (select count(*) from deusede.site_pedidos where criado_em > now() - interval '1 hour') >= 60
     or (select count(*) from deusede.site_pedidos where telefone = v_tel and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos. Aguarde um pouco ou chame no WhatsApp.';
  end if;

  -- itens: o preço sai do cadastro (não do navegador)
  -- 0094: além de produto (unidade ou caixa), o carrinho leva COMBO e PROMOÇÃO
  for v_item in select * from jsonb_array_elements(p -> 'itens') loop
    v_qtd := (v_item ->> 'quantidade')::int;
    v_emb := coalesce((v_item ->> 'embalagem')::boolean, false);
    v_kind := coalesce(nullif(v_item ->> 'tipo', ''), 'produto');
    if v_qtd is null or v_qtd not between 1 and 999 then raise exception 'Quantidade inválida.'; end if;

    if v_kind = 'combo' then
      -- combo ativo, com todos os produtos de dentro ativos (o mesmo que o site mostra)
      select cb.id, cb.nome, cb.preco into v_cb
        from deusede.combos cb
       where cb.id = nullif(v_item ->> 'produto_id', '')::uuid and cb.ativo
         and exists (select 1 from deusede.combo_itens ci where ci.combo_id = cb.id)
         and not exists (select 1 from deusede.combo_itens ci join deusede.produtos px on px.id = ci.produto_id
                          where ci.combo_id = cb.id and not px.ativo);
      if not found then raise exception 'Um combo do pedido não está mais disponível. Atualize a página.'; end if;
      if v_cb.preco is null then raise exception 'Sem preço para "%". Atualize a página.', v_cb.nome; end if;
      v_sub := v_sub + v_cb.preco * v_qtd;
      -- produto_id = id do combo: o PDV acha o combo na lista dele (combo: true)
      v_itens := v_itens || jsonb_build_object('produto_id', v_cb.id, 'combo', true, 'nome', v_cb.nome,
        'quantidade', v_qtd, 'unidade_venda', 'unidade', 'preco', v_cb.preco, 'embalagem', null);

    elsif v_kind = 'promocao' then
      -- promoção "leve N por R$ X": vira N × pacotes unidades do produto, a X / N cada
      select pp.id, pp.quantidade, pp.preco, pr2.id as produto_id, pr2.nome into v_pm
        from deusede.promocoes_produto pp
        join deusede.produtos pr2 on pr2.id = pp.produto_id
       where pp.id = nullif(v_item ->> 'produto_id', '')::uuid and pp.ativo and pr2.ativo
         and not coalesce(pr2.categoria_id = any (s.categorias_ocultas), false);
      if not found then raise exception 'Uma promoção do pedido acabou. Atualize a página.'; end if;
      if v_pm.preco is null or v_pm.quantidade < 1 then raise exception 'Sem preço para a promoção de "%". Atualize a página.', v_pm.nome; end if;
      v_sub := v_sub + v_pm.preco * v_qtd;
      v_itens := v_itens || jsonb_build_object('produto_id', v_pm.produto_id, 'promocao_id', v_pm.id,
        'nome', v_pm.nome || ' (promoção ' || v_pm.quantidade || ' por R$ ' || replace(to_char(v_pm.preco, 'FM999990.00'), '.', ',') || ')',
        'quantidade', v_pm.quantidade * v_qtd, 'unidade_venda', 'unidade',
        'preco', round(v_pm.preco / v_pm.quantidade, 4), 'embalagem', null);

    elsif v_kind = 'produto' then
      select pr2.id, pr2.nome, pr2.preco_venda, pr2.preco_venda_embalagem, pr2.unidades_por_embalagem, pr2.tipo_embalagem
        into pr
        from deusede.produtos pr2
       where pr2.id = nullif(v_item ->> 'produto_id', '')::uuid and pr2.ativo
         and not (pr2.categoria_id = any (s.categorias_ocultas));
      if not found then raise exception 'Um produto do pedido não está mais disponível. Atualize a página.'; end if;
      v_preco := case when v_emb then pr.preco_venda_embalagem else pr.preco_venda end;
      if v_preco is null then raise exception 'Sem preço para "%". Atualize a página.', pr.nome; end if;
      v_sub := v_sub + v_preco * v_qtd;
      v_itens := v_itens || jsonb_build_object('produto_id', pr.id, 'nome', pr.nome, 'quantidade', v_qtd,
        'unidade_venda', case when v_emb then 'embalagem' else 'unidade' end, 'preco', v_preco,
        'embalagem', case when v_emb then pr.tipo_embalagem || ' c/ ' || pr.unidades_por_embalagem end);
    else
      raise exception 'Item inválido no pedido. Atualize a página.';
    end if;
  end loop;

  if v_tipo = 'entrega' then
    if not (e.ativo and e.loja_lat is not null and jsonb_array_length(e.faixas) > 0) then
      raise exception 'Entrega desligada no momento: escolha retirar na loja.';
    end if;
    if length(btrim(coalesce(p ->> 'endereco', ''))) < 5 then raise exception 'Escreva o endereço da entrega.'; end if;
    if v_lat is not null and v_lng is not null then
      if v_lat not between -90 and 90 or v_lng not between -180 and 180 then raise exception 'Localização inválida.'; end if;
      v_km := deusede.distancia_km(e.loja_lat, e.loja_lng, v_lat, v_lng);
      v_taxa := deusede.taxa_por_distancia(e.faixas, v_km);
      if v_taxa is null then raise exception 'Fora da nossa área de entrega (% km). Chame no WhatsApp ou escolha retirar.', replace(v_km::text, '.', ','); end if;
    else
      v_lat := null; v_lng := null;
    end if;
  else
    v_lat := null; v_lng := null;
  end if;

  insert into deusede.site_pedidos (nome, telefone, tipo, endereco, referencia, lat, lng, distancia_km, taxa_entrega,
                                    forma_pagamento, troco_para, observacao, itens, subtotal)
  values (v_nome, v_tel, v_tipo,
          case when v_tipo = 'entrega' then left(btrim(p ->> 'endereco'), 200) else '' end,
          case when v_tipo = 'entrega' then left(btrim(coalesce(p ->> 'referencia', '')), 200) else '' end,
          v_lat, v_lng, v_km, v_taxa, v_forma,
          case when v_forma = 'dinheiro' then nullif(p ->> 'troco_para', '')::numeric end,
          left(btrim(coalesce(p ->> 'observacao', '')), 300), v_itens, round(v_sub, 2))
  returning * into v;

  return jsonb_build_object('id', v.id, 'numero', v.numero, 'status', v.status,
    'subtotal', case when s.mostrar_precos then v.subtotal end,
    'taxa_entrega', v.taxa_entrega, 'distancia_km', v.distancia_km);
end $$;
revoke all on function public.deusede_site_enviar_pedido(jsonb) from public;
grant execute on function public.deusede_site_enviar_pedido(jsonb) to anon, authenticated;
