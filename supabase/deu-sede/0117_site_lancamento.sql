-- =====================================================================
-- 0117: LANÇAMENTO DO SITE DO CLIENTE (pedidos do dono em 29/12/2026).
--
--   1. Cigarro não aparece nem se vende no site (Anvisa, RDC 840/2023,
--      proíbe a venda pela internet). Continua no PDV e no estoque.
--      Seda, piteira, isqueiro e acessórios seguem no site ("Tabacaria").
--   2. O cliente só consegue pedir a quantidade que tem no estoque.
--   3. Horário conferido no banco:
--        retirada: terça a quinta e domingo 14h à 1h; sexta e sábado 14h às 4h
--        entrega:  18h à meia-noite, nos dias em que a loja abre
--   4. O cliente vê "Entregue" assim que o motoboy marca.
--
-- NOVO: função deusede.site_aberto(tipo, quando).
-- MUDA (só as funções): deusede_site_cliente, deusede_site_enviar_pedido,
--   deusede_site_pedido_situacao.
-- NÃO MUDA: nenhuma linha de tabela (produtos, preços, estoque, vendas,
--   caixa, pedidos). Rodar depois da 0116. Pode rodar de novo (idempotente).
-- =====================================================================

-- O dia de expediente vira às 6h: 1h da manhã de quarta ainda é a terça.
create or replace function deusede.site_aberto(p_tipo text, p_quando timestamptz default now())
returns boolean language sql stable set search_path = deusede as $$
  with l as (select p_quando at time zone 'America/Belem' as ts),
       d as (select (ts - interval '6 hours')::date as dia, ts from l),
       h as (select extract(isodow from dia)::int as sem, extract(epoch from ts - dia::timestamp) / 3600 as hora from d)
  select case
    when sem = 1 then false
    when p_tipo = 'entrega' then hora >= 18 and hora < 24
    when sem in (5, 6) then hora >= 14 and hora < 28
    else hora >= 14 and hora < 25 end
  from h
$$;
revoke all on function deusede.site_aberto(text, timestamptz) from public, anon;

create or replace function public.deusede_site_cliente()
returns jsonb language sql stable security definer set search_path = deusede set timezone = 'America/Sao_Paulo' as $$
  select case when not s.publicado then jsonb_build_object('publicado', false) else
    jsonb_build_object(
      'publicado', true,
      'info', jsonb_build_object('nome', s.nome, 'slogan', s.slogan, 'sobre', s.sobre, 'whatsapp', s.whatsapp,
                                 'telefone', s.telefone, 'endereco', s.endereco, 'mapa_link', s.mapa_link,
                                 'horario', s.horario, 'instagram', s.instagram,
                                 'mostrar_precos', s.mostrar_precos, 'mostrar_produtos', s.mostrar_produtos),
      'produtos', case when not s.mostrar_produtos then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', pr.id, 'nome', pr.nome, 'categoria', coalesce(c.nome, 'Outros'),
            'preco', case when s.mostrar_precos then pr.preco_venda end,
            'preco_embalagem', case when s.mostrar_precos then pr.preco_venda_embalagem end,
            'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
            'disponivel', coalesce(e.saldo_unidades, 0) > 0,
            'saldo', greatest(floor(coalesce(e.saldo_unidades, 0)), 0),
            'marca', nullif(btrim(pr.marca), ''), 'volume', pr.volume_por_unidade, 'unidade_medida', pr.unidade_medida,
            'foto', sp.foto, 'info', nullif(sp.info, ''))
          order by lower(coalesce(c.nome, 'zzz')), lower(pr.nome))
          from deusede.produtos pr
          left join deusede.categorias c on c.id = pr.categoria_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
          left join deusede.site_produtos sp on sp.produto_id = pr.id
         where pr.ativo
           and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)
           and pr.nome !~* '\mcigarros?\M'
           and not (pr.categoria_id = any (s.categorias_ocultas))
           and coalesce(sp.mostrar_no_site, true)), '[]'::jsonb) end,
      -- 0089: promoções do PDV ("leve N por R$ X")
      'promocoes', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', pp.id, 'produto_id', pr.id, 'nome', pr.nome, 'quantidade', pp.quantidade,
            'preco', case when s.mostrar_precos then pp.preco end,
            'preco_normal', case when s.mostrar_precos and pr.preco_venda is not null then round(pr.preco_venda * pp.quantidade, 2) end,
            'disponivel', coalesce(e.saldo_unidades, 0) >= pp.quantidade,
            'saldo', greatest(floor(coalesce(e.saldo_unidades, 0)), 0),
            'foto', sp.foto)
          order by lower(pr.nome))
          from deusede.promocoes_produto pp
          join deusede.produtos pr on pr.id = pp.produto_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
          left join deusede.site_produtos sp on sp.produto_id = pr.id
         where pp.ativo and pr.ativo
           and pr.nome !~* '\mcigarros?\M'
           and not (coalesce(pr.categoria_id = any (s.categorias_ocultas), false))
           and coalesce(sp.mostrar_no_site, true)), '[]'::jsonb),
      -- 0089: combos ativos, com os itens (só nome e quantidade)
      'combos', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', cb.id, 'nome', cb.nome, 'grupo', nullif(btrim(cb.grupo), ''), 'linha', nullif(btrim(cb.linha), ''),
            'preco', case when s.mostrar_precos then cb.preco end,
            'itens', it.itens, 'disponivel', it.disponivel)
          order by lower(coalesce(nullif(btrim(cb.grupo), ''), 'zzz')), cb.preco, lower(cb.nome))
          from deusede.combos cb
          cross join lateral (
            select jsonb_agg(jsonb_build_object('produto_id', pr.id, 'nome', pr.nome, 'quantidade', ci.quantidade,
                                               'saldo', greatest(floor(coalesce(e.saldo_unidades, 0)), 0)) order by ci.ordem, lower(pr.nome)) as itens,
                   bool_and(coalesce(e.saldo_unidades, 0) >= ci.quantidade) as disponivel,
                   bool_and(pr.ativo) and not bool_or(pr.nome ~* '\mcigarros?\M') as todos_ativos
              from deusede.combo_itens ci
              join deusede.produtos pr on pr.id = ci.produto_id
              left join deusede.vw_estoque e on e.produto_id = pr.id
             where ci.combo_id = cb.id) it
         where cb.ativo and it.itens is not null and it.todos_ativos), '[]'::jsonb)
    )
  end
  from deusede.site_info s where s.id = 1
$$;
revoke all on function public.deusede_site_cliente() from public;
grant execute on function public.deusede_site_cliente() to anon, authenticated;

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
  v_falta record;
begin
  select * into s from deusede.site_info where id = 1;
  select * into e from deusede.site_entrega where id = 1;
  if not coalesce(s.publicado, false) or not coalesce(e.pedido_app, false) then
    raise exception 'Pedido pelo site desligado no momento. Chame no WhatsApp.';
  end if;
  if length(v_nome) < 2 then raise exception 'Escreva seu nome.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'Telefone inválido: coloque o DDD.'; end if;
  if v_tipo not in ('entrega', 'retirada') then raise exception 'Escolha entrega ou retirar na loja.'; end if;
  -- 0117: horário da loja. Pedido agendado (Pix antes) escolhe o próprio horário.
  if not (nullif(p ->> 'agendado_para', '') is not null and coalesce((select agendar from deusede.site_pix where id = 1), false))
     and not deusede.site_aberto(v_tipo) then
    if v_tipo = 'entrega' then raise exception 'As entregas são das 18h à meia-noite, de terça a domingo.'; end if;
    raise exception 'A loja está fechada agora. Atendimento: terça a quinta e domingo das 14h à 1h; sexta e sábado das 14h às 4h.';
  end if;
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
         and not coalesce(pr2.categoria_id = any (s.categorias_ocultas), false)
         and coalesce((select sp.mostrar_no_site from deusede.site_produtos sp where sp.produto_id = pr2.id), true);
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
         and not (pr2.categoria_id = any (s.categorias_ocultas))
         and coalesce((select sp.mostrar_no_site from deusede.site_produtos sp where sp.produto_id = pr2.id), true);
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

  -- 0117: cigarro não se vende pela internet (Anvisa, RDC 840/2023)
  if exists (
    select 1 from jsonb_array_elements(v_itens) i
      left join deusede.combo_itens ci on coalesce((i ->> 'combo')::boolean, false) and ci.combo_id = (i ->> 'produto_id')::uuid
      join deusede.produtos px on px.id = coalesce(ci.produto_id, (i ->> 'produto_id')::uuid)
     where px.nome ~* '\mcigarros?\M') then
    raise exception 'Cigarro é vendido só no balcão da loja. Tire ele do carrinho.';
  end if;

  -- 0117: só a quantidade que tem no estoque, somando unidade, caixa, promoção e combo do mesmo produto
  select px.nome, greatest(floor(coalesce(es.saldo_unidades, 0)), 0)::int as tem into v_falta
    from (
      select coalesce(ci.produto_id, (i ->> 'produto_id')::uuid) as produto_id,
             sum((i ->> 'quantidade')::numeric * case
                 when coalesce((i ->> 'combo')::boolean, false) then ci.quantidade
                 when i ->> 'unidade_venda' = 'embalagem' then pe.unidades_por_embalagem
                 else 1 end) as usa
        from jsonb_array_elements(v_itens) i
        left join deusede.combo_itens ci on coalesce((i ->> 'combo')::boolean, false) and ci.combo_id = (i ->> 'produto_id')::uuid
        left join deusede.produtos pe on pe.id = (i ->> 'produto_id')::uuid
       group by 1) u
    join deusede.produtos px on px.id = u.produto_id
    left join deusede.vw_estoque es on es.produto_id = u.produto_id
   where u.usa > coalesce(es.saldo_unidades, 0)
   order by px.nome limit 1;
  if found then
    if v_falta.tem < 1 then raise exception '"%" acabou no estoque. Tire do carrinho.', v_falta.nome; end if;
    raise exception 'Só temos % unidade(s) de "%" no estoque. Diminua a quantidade.', v_falta.tem, v_falta.nome;
  end if;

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

create or replace function public.deusede_site_pedido_situacao(p_id uuid)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object('numero', numero, 'status', status, 'tipo', tipo, 'motivo', motivo, 'atualizado_em', atualizado_em,
                            'agendado_para', agendado_para, 'pix_valor', pix_valor, 'tem_comprovante', comprovante is not null,
                            'entregue_em', entregue_em, 'motoboy_pegou', motoboy_id is not null)
    from deusede.site_pedidos
   where id = p_id and (criado_em > now() - interval '3 days' or agendado_para > now() - interval '1 day')
$$;
revoke all on function public.deusede_site_pedido_situacao(uuid) from public;
grant execute on function public.deusede_site_pedido_situacao(uuid) to anon, authenticated;

