-- =====================================================================
-- DEU SEDE! — Migração 0033: cardápio real do BRASEIRO.
--
--   * SABORES com FORMATOS: o espeto (sabor) é vendido como
--       só o espeto (espeto adicional), espetinho simples, jantinha completa
--       ou espetinho coberto (Alho, Verde ou Crocante), cada um com o seu preço;
--   * braseiro_formatos + braseiro_formato_receitas: o que cada formato leva
--     (farofa, vinagrete, molho, arroz, mandioca, maionese, batata palha...);
--   * COMBOS com escolhas: a composição fica no item (composicao) e, na venda,
--     o PDV manda os sabores e as bebidas escolhidos; as bebidas do combo vão
--     para a DEU SEDE! pelo preço normal e o resto fica com o Braseiro;
--   * baixa de estoque = receita do sabor + receita do formato;
--   * insumos com PREÇO DE REFERÊNCIA (usado até haver uma compra);
--   * preparo do dia também com acompanhamentos em kg; o histórico compara
--     com o que as vendas consumiram;
--   * cardápio inicial real (preços e custos de REFERÊNCIA, para ajustar).
--     Os itens de teste antigos saem (as vendas antigas guardam o nome).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0032. Pode rodar de novo sem problema (idempotente):
-- o cardápio inicial só é colocado uma vez.
-- =====================================================================

-- ---------- Estrutura
alter table deusede.braseiro_itens
  add column if not exists formatos boolean not null default false,
  add column if not exists preco_simples numeric(10,2),
  add column if not exists preco_jantinha numeric(10,2),
  add column if not exists preco_coberto numeric(10,2),
  add column if not exists composicao jsonb not null default '[]';
alter table deusede.braseiro_insumos add column if not exists custo_referencia numeric(14,6);
alter table deusede.braseiro_venda_itens
  add column if not exists formato text,
  add column if not exists combo_item_id uuid references deusede.braseiro_venda_itens(id) on delete cascade;
alter table deusede.braseiro_preparos add column if not exists insumos jsonb not null default '[]';
alter table deusede.braseiro_config_custos add column if not exists cardapio_real boolean not null default false;

create table if not exists deusede.braseiro_formatos (
  codigo text primary key check (codigo in ('adicional','simples','jantinha','coberto_alho','coberto_verde','coberto_crocante')),
  nome text not null,
  descricao text not null default '',
  ordem integer not null default 0
);
insert into deusede.braseiro_formatos (codigo, nome, descricao, ordem) values
  ('adicional', 'Só o espeto', 'Espeto adicional, sem acompanhamento', 0),
  ('simples', 'Espetinho simples', 'Farofa, vinagrete e molho', 1),
  ('jantinha', 'Jantinha completa', 'Arroz, mandioca, farofa, vinagrete e molho', 2),
  ('coberto_alho', 'Coberto Alho', 'Maionese de alho e batata palha', 3),
  ('coberto_verde', 'Coberto Verde', 'Maionese verde e batata palha', 4),
  ('coberto_crocante', 'Coberto Crocante', 'Maionese temperada e farofa fina', 5)
on conflict (codigo) do nothing;

create table if not exists deusede.braseiro_formato_receitas (
  formato text not null references deusede.braseiro_formatos(codigo) on delete cascade,
  insumo_id uuid not null references deusede.braseiro_insumos(id) on delete restrict,
  quantidade numeric(14,3) not null check (quantidade > 0),
  primary key (formato, insumo_id)
);
alter table deusede.braseiro_formatos enable row level security;
alter table deusede.braseiro_formato_receitas enable row level security;
revoke all on deusede.braseiro_formatos, deusede.braseiro_formato_receitas from anon, authenticated;
grant all on deusede.braseiro_formatos, deusede.braseiro_formato_receitas to service_role;

-- preço de um sabor num formato (null = não vende nesse formato)
create or replace function deusede.braseiro_preco_formato(i deusede.braseiro_itens, f text)
returns numeric language sql immutable as $$
  select case
    when f is null or f = 'adicional' then i.preco
    when f = 'simples' then i.preco_simples
    when f = 'jantinha' then i.preco_jantinha
    when f like 'coberto%' then i.preco_coberto
  end
$$;
create or replace function deusede.braseiro_grupo_formato(f text)
returns text language sql immutable as $$ select case when f like 'coberto%' then 'coberto' else f end $$;

-- ---------- Formatos e o que cada um leva
create or replace function deusede.braseiro_formatos(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select case when deusede.pode_ler() then coalesce(jsonb_agg(jsonb_build_object(
      'codigo', f.codigo, 'nome', f.nome, 'descricao', f.descricao, 'ordem', f.ordem,
      'receita', coalesce((select jsonb_agg(jsonb_build_object('insumo_id', r.insumo_id, 'insumo_nome', s.nome, 'unidade', s.unidade, 'quantidade', r.quantidade) order by lower(s.nome))
        from deusede.braseiro_formato_receitas r join deusede.braseiro_insumos s on s.id = r.insumo_id where r.formato = f.codigo), '[]'))
    order by f.ordem), '[]') else '[]'::jsonb end
  from deusede.braseiro_formatos f
$$;

create or replace function deusede.braseiro_salvar_formato_receita(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_f text := deusede.txt(p,'formato'); v_ins uuid := deusede.uid(p,'insumo_id'); v_q numeric := deusede.num(p,'quantidade');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador configura receitas.'; end if;
  if not exists (select 1 from deusede.braseiro_formatos where codigo = v_f) then raise exception 'Formato não encontrado.'; end if;
  if not exists (select 1 from deusede.braseiro_insumos where id = v_ins and ativo) then raise exception 'Insumo não encontrado.'; end if;
  if v_q is null or v_q <= 0 then raise exception 'Informe a quantidade.'; end if;
  insert into deusede.braseiro_formato_receitas (formato, insumo_id, quantidade) values (v_f, v_ins, v_q)
    on conflict (formato, insumo_id) do update set quantidade = excluded.quantidade;
  return jsonb_build_object('ok', true);
end $$;

create or replace function deusede.braseiro_excluir_formato_receita(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador configura receitas.'; end if;
  delete from deusede.braseiro_formato_receitas where formato = deusede.txt(p,'formato') and insumo_id = deusede.uid(p,'insumo_id');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Composição de combo: [{tipo:'espeto', formato, quantidade} | {tipo:'item', item_id, quantidade} | {tipo:'bebida', quantidade}]
create or replace function deusede.braseiro_validar_composicao(c jsonb)
returns void language plpgsql stable set search_path=deusede as $$
declare s jsonb;
begin
  if jsonb_typeof(c) is distinct from 'array' then raise exception 'Composição do combo inválida.'; end if;
  for s in select value from jsonb_array_elements(c) loop
    if coalesce(deusede.num(s,'quantidade'),0) <= 0 or deusede.num(s,'quantidade') <> trunc(deusede.num(s,'quantidade')) then
      raise exception 'Cada parte do combo precisa de uma quantidade inteira.';
    end if;
    if s->>'tipo' = 'espeto' then
      if coalesce(s->>'formato','') not in ('adicional','simples','jantinha','coberto') then raise exception 'Formato inválido no combo.'; end if;
    elsif s->>'tipo' = 'item' then
      if not exists (select 1 from deusede.braseiro_itens where id = deusede.uid(s,'item_id') and categoria <> 'combos' and categoria <> 'bebidas') then
        raise exception 'Item do combo não encontrado.';
      end if;
    elsif s->>'tipo' is distinct from 'bebida' then
      raise exception 'Parte do combo inválida.';
    end if;
  end loop;
end $$;

-- ---------- Criar / alterar item (com formatos e composição; o que não vier fica como está)
create or replace function deusede.braseiro_salvar_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_cat text := deusede.txt(p, 'categoria');
  v_preco numeric := deusede.num(p, 'preco');
  v_desenho text := coalesce(deusede.txt(p, 'desenho'), 'carne');
  v_esgotado boolean := coalesce((p ->> 'esgotado')::boolean, false);
  v_produto uuid := deusede.uid(p, 'produto_estoque_id');
  v_unidades numeric := coalesce(deusede.num(p, 'unidades_estoque'), 1);
  v_atual deusede.braseiro_itens;
  v_formatos boolean; v_ps numeric; v_pj numeric; v_pc numeric; v_comp jsonb;
  v_item deusede.braseiro_itens;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.'; end if;
  if length(v_nome) < 2 or length(v_nome) > 80 then raise exception 'Informe um nome entre 2 e 80 letras.'; end if;
  if length(v_desc) > 200 then raise exception 'Descrição muito longa (até 200 letras).'; end if;
  if v_cat is null or v_cat not in ('espetinhos', 'acompanhamentos', 'bebidas', 'combos') then raise exception 'Escolha a categoria.'; end if;
  if v_preco is null or v_preco < 0 or v_preco > 100000 then raise exception 'Informe um preço válido.'; end if;
  if v_unidades is null or v_unidades <= 0 then raise exception 'A quantidade retirada do estoque precisa ser maior que zero.'; end if;
  if v_produto is not null and not exists (select 1 from deusede.produtos where id = v_produto and ativo) then raise exception 'Produto de estoque não encontrado ou inativo.'; end if;
  if v_desenho not in ('carne','frango','linguica','queijo','coracao','kafta','misto','pao','lata-refri','lata-guarana','lata-cerveja','garrafa-cerveja','agua','farofa','vinagrete','mandioca','arroz','tropeiro','combo') then
    raise exception 'Escolha um desenho válido para o item.';
  end if;
  if v_id is not null then
    select * into v_atual from deusede.braseiro_itens where id = v_id;
    if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  end if;
  v_formatos := case when p ? 'formatos' then coalesce((p->>'formatos')::boolean, false) else coalesce(v_atual.formatos, false) end;
  v_ps := case when p ? 'preco_simples' then deusede.num(p,'preco_simples') else v_atual.preco_simples end;
  v_pj := case when p ? 'preco_jantinha' then deusede.num(p,'preco_jantinha') else v_atual.preco_jantinha end;
  v_pc := case when p ? 'preco_coberto' then deusede.num(p,'preco_coberto') else v_atual.preco_coberto end;
  v_comp := case when p ? 'composicao' then coalesce(p->'composicao','[]') else coalesce(v_atual.composicao, '[]') end;
  if v_cat <> 'espetinhos' then v_formatos := false; end if;
  if not v_formatos then v_ps := null; v_pj := null; v_pc := null; end if;
  if (v_ps is not null and (v_ps < 0 or v_ps > 100000)) or (v_pj is not null and (v_pj < 0 or v_pj > 100000)) or (v_pc is not null and (v_pc < 0 or v_pc > 100000)) then
    raise exception 'Preço de formato inválido.';
  end if;
  if v_cat = 'combos' then perform deusede.braseiro_validar_composicao(v_comp); else v_comp := '[]'; end if;

  if v_id is null then
    insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, esgotado, ordem, produto_estoque_id, unidades_estoque,
      formatos, preco_simples, preco_jantinha, preco_coberto, composicao)
    values (v_nome, v_desc, v_cat, round(v_preco,2), v_desenho, v_esgotado,
      coalesce((select max(ordem)+1 from deusede.braseiro_itens where categoria=v_cat),0), v_produto, v_unidades,
      v_formatos, round(v_ps,2), round(v_pj,2), round(v_pc,2), v_comp)
    returning * into v_item;
  else
    update deusede.braseiro_itens set nome=v_nome, descricao=v_desc, categoria=v_cat, preco=round(v_preco,2),
      desenho=v_desenho, esgotado=v_esgotado, produto_estoque_id=v_produto, unidades_estoque=v_unidades,
      formatos=v_formatos, preco_simples=round(v_ps,2), preco_jantinha=round(v_pj,2), preco_coberto=round(v_pc,2), composicao=v_comp,
      updated_at=now(), updated_by=auth.uid()
    where id=v_id returning * into v_item;
  end if;
  return to_jsonb(v_item);
end $$;

-- ---------- Trocar só preços (o que vier: preco, preco_simples, preco_jantinha, preco_coberto)
create or replace function deusede.braseiro_definir_preco(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_item deusede.braseiro_itens; k text;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.'; end if;
  foreach k in array array['preco','preco_simples','preco_jantinha','preco_coberto'] loop
    if p ? k and (deusede.num(p,k) is null or deusede.num(p,k) < 0) then raise exception 'Informe o preço.'; end if;
    if p ? k and deusede.num(p,k) > 100000 then raise exception 'Preço muito alto.'; end if;
  end loop;
  if not (p ? 'preco' or p ? 'preco_simples' or p ? 'preco_jantinha' or p ? 'preco_coberto') then raise exception 'Informe o preço.'; end if;
  update deusede.braseiro_itens set
      preco = case when p ? 'preco' then round(deusede.num(p,'preco'),2) else preco end,
      preco_simples = case when p ? 'preco_simples' and formatos then round(deusede.num(p,'preco_simples'),2) else preco_simples end,
      preco_jantinha = case when p ? 'preco_jantinha' and formatos then round(deusede.num(p,'preco_jantinha'),2) else preco_jantinha end,
      preco_coberto = case when p ? 'preco_coberto' and formatos then round(deusede.num(p,'preco_coberto'),2) else preco_coberto end,
      updated_at = now(), updated_by = auth.uid()
   where id = deusede.uid(p,'item_id') returning * into v_item;
  if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  return to_jsonb(v_item);
end $$;

-- ---------- Insumo com preço de referência (por g ou por unidade)
create or replace function deusede.braseiro_salvar_insumo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_id uuid:=deusede.uid(p,'id'); v_nome text:=btrim(coalesce(deusede.txt(p,'nome'),''));
  v_tipo text:=deusede.txt(p,'tipo'); v_unidade text:=deusede.txt(p,'unidade');
  v_minimo numeric:=coalesce(deusede.num(p,'minimo'),0); v_perda numeric:=deusede.num(p,'perda_pct');
  v_ref numeric:=deusede.num(p,'custo_referencia');
  v_row deusede.braseiro_insumos; v_key uuid:=deusede.uid(p,'chave_idempotencia');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador gerencia o estoque do Braseiro.'; end if;
  if length(v_nome)<2 or length(v_nome)>100 then raise exception 'Informe um nome entre 2 e 100 letras.'; end if;
  if v_tipo not in ('carne','descartavel','ingrediente') then raise exception 'Tipo de insumo inválido.'; end if;
  if v_unidade not in ('g','unidade') then raise exception 'Unidade inválida.'; end if;
  if v_minimo<0 then raise exception 'Estoque mínimo inválido.'; end if;
  if v_perda is not null and (v_perda<0 or v_perda>=100) then raise exception 'A perda precisa ficar entre 0%% e 99%%.'; end if;
  if v_ref is not null and v_ref<0 then raise exception 'Preço de referência inválido.'; end if;
  if v_id is null and v_key is not null then select * into v_row from deusede.braseiro_insumos where chave_idempotencia=v_key; if found then return to_jsonb(v_row); end if; end if;
  if v_id is null then
    insert into deusede.braseiro_insumos(nome,tipo,unidade,minimo,perda_pct,custo_referencia,chave_idempotencia)
      values(v_nome,v_tipo,v_unidade,v_minimo,coalesce(v_perda,0),v_ref,v_key) returning * into v_row;
  else
    update deusede.braseiro_insumos set nome=v_nome,tipo=v_tipo,unidade=v_unidade,minimo=v_minimo,perda_pct=coalesce(v_perda,perda_pct),
      custo_referencia=case when p ? 'custo_referencia' then v_ref else custo_referencia end
      where id=v_id returning * into v_row;
    if not found then raise exception 'Insumo não encontrado.'; end if;
  end if;
  return to_jsonb(v_row);
end $$;

create or replace function deusede.braseiro_estoque(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.tipo, lower(x.nome)), '[]') from (
    select i.id, i.nome, i.tipo, i.unidade, i.minimo, i.ativo, i.perda_pct, i.custo_referencia,
      coalesce(sum(m.quantidade),0) as saldo,
      coalesce(sum(m.quantidade) filter (where m.tipo='compra' or m.tipo='ajuste' and m.quantidade>0),0) as comprado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='venda'),0) as vendido,
      coalesce(sum(-m.quantidade) filter (where m.tipo='desperdicio'),0) as desperdicado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='consumo_proprio'),0) as consumo_proprio,
      (select c.valor_total/c.quantidade from deusede.braseiro_compras c where c.insumo_id=i.id order by c.comprado_em desc limit 1) as custo_ultimo,
      (select sum(c.valor_total)/nullif(sum(c.quantidade),0) from deusede.braseiro_compras c where c.insumo_id=i.id) as custo_medio
    from deusede.braseiro_insumos i left join deusede.braseiro_movimentos m on m.insumo_id=i.id
    where i.ativo and deusede.pode_editar() group by i.id
  ) x
$$;

-- custo de 1 g/un do insumo: média das compras; sem compra, o preço de referência
create or replace function deusede.braseiro_custo_insumo(v_insumo uuid)
returns numeric language sql stable set search_path=deusede as $$
  select coalesce(
    (select sum(valor_total)/nullif(sum(quantidade),0) from deusede.braseiro_compras where insumo_id=v_insumo),
    (select custo_referencia from deusede.braseiro_insumos where id=v_insumo), 0)
$$;

-- ---------- Valor das bebidas de um combo, pelo preço normal da DEU SEDE! (por unidade)
create or replace function deusede.braseiro_valor_bebidas(b jsonb)
returns numeric language plpgsql stable set search_path=deusede as $$
declare x jsonb; v numeric := 0; v_preco numeric;
begin
  if b is null or jsonb_typeof(b) <> 'array' then return 0; end if;
  for x in select value from jsonb_array_elements(b) loop
    select pr.preco_venda into v_preco from deusede.produtos pr where pr.id = deusede.uid(x,'produto_id') and pr.ativo;
    if not found or v_preco is null then raise exception 'Bebida do combo não encontrada no estoque da DEU SEDE!.'; end if;
    v := v + v_preco * coalesce(deusede.num(x,'quantidade'),0);
  end loop;
  return v;
end $$;

-- ---------- Venda do Braseiro (comanda): sabores com formato e combos com escolhas.
-- itens: [{item_id, quantidade, formato?, escolhas?: [{item_id, formato, quantidade}], bebidas?: [{produto_id, quantidade}]}]
create or replace function deusede.braseiro_registrar_comanda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=coalesce(deusede.uid(p,'chave_idempotencia'),gen_random_uuid()); v_venda deusede.braseiro_vendas;
  v_total numeric:=0; v_forma text:=coalesce(deusede.txt(p,'forma_pagamento'),'dinheiro'); x jsonb; e jsonb; s jsonb; r record;
  v_qtd numeric; v_custo numeric; v_item deusede.braseiro_itens; v_sabor deusede.braseiro_itens; v_formato text; v_preco numeric;
  v_linha uuid; v_nome_f text; v_precos numeric[]:='{}'; v_formatos text[]:='{}'; n int:=0; v_esp numeric; v_beb numeric;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v_venda from deusede.braseiro_vendas where chave_idempotencia=v_chave;
  if found then return to_jsonb(v_venda); end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens')=0 then raise exception 'Adicione itens à comanda.'; end if;
  if v_forma not in ('dinheiro','pix','debito','credito','outro') then raise exception 'Forma de pagamento inválida.'; end if;

  -- 1) confere tudo e calcula os preços
  for x in select value from jsonb_array_elements(p->'itens') loop
    n := n + 1;
    v_qtd:=deusede.num(x,'quantidade');
    select * into v_item from deusede.braseiro_itens where id=deusede.uid(x,'item_id') and not esgotado;
    if v_qtd is null or v_qtd<=0 or not found then raise exception 'Item ou quantidade inválida.'; end if;
    v_formato := null;
    if v_item.categoria='combos' then
      if v_qtd <> 1 then raise exception 'Cada combo vai numa linha (quantidade 1).'; end if;
      -- espetos escolhidos batem com a composição
      for r in
        select coalesce(a.grupo,b.grupo) grupo, coalesce(a.q,0) pede, coalesce(b.q,0) veio from
          (select deusede.braseiro_grupo_formato(c->>'formato') grupo, sum(deusede.num(c,'quantidade')) q
             from jsonb_array_elements(v_item.composicao) c where c->>'tipo'='espeto' group by 1) a
          full join
          (select deusede.braseiro_grupo_formato(c->>'formato') grupo, sum(deusede.num(c,'quantidade')) q
             from jsonb_array_elements(coalesce(x->'escolhas','[]')) c group by 1) b on a.grupo=b.grupo
      loop
        if r.pede <> r.veio then raise exception 'Escolha os sabores do combo % (faltam ou sobram espetos).', v_item.nome; end if;
      end loop;
      for e in select value from jsonb_array_elements(coalesce(x->'escolhas','[]')) loop
        select * into v_sabor from deusede.braseiro_itens where id=deusede.uid(e,'item_id') and formatos and not esgotado;
        if not found then raise exception 'Sabor escolhido no combo não está disponível.'; end if;
        if coalesce(e->>'formato','') not in (select codigo from deusede.braseiro_formatos) then raise exception 'Formato inválido no combo.'; end if;
        if coalesce(deusede.num(e,'quantidade'),0)<=0 then raise exception 'Quantidade inválida no combo.'; end if;
      end loop;
      for s in select value from jsonb_array_elements(v_item.composicao) where value->>'tipo'='item' loop
        if not exists (select 1 from deusede.braseiro_itens where id=deusede.uid(s,'item_id')) then raise exception 'Um item do combo % não existe mais no cardápio.', v_item.nome; end if;
      end loop;
      select coalesce(sum(deusede.num(c,'quantidade')),0) into v_esp from jsonb_array_elements(v_item.composicao) c where c->>'tipo'='bebida';
      select coalesce(sum(deusede.num(c,'quantidade')),0) into v_beb from jsonb_array_elements(coalesce(x->'bebidas','[]')) c;
      if v_esp <> v_beb then raise exception 'Escolha as bebidas do combo %.', v_item.nome; end if;
      v_preco := v_item.preco - deusede.braseiro_valor_bebidas(x->'bebidas');
      if v_preco < 0 then raise exception 'O preço do combo % é menor que o das bebidas escolhidas.', v_item.nome; end if;
    elsif v_item.formatos then
      v_formato := coalesce(nullif(x->>'formato',''),'adicional');
      if v_formato not in (select codigo from deusede.braseiro_formatos) then raise exception 'Formato inválido.'; end if;
      v_preco := deusede.braseiro_preco_formato(v_item, v_formato);
      if v_preco is null then raise exception '% não tem preço nesse formato.', v_item.nome; end if;
    else
      v_preco := v_item.preco;
    end if;
    v_precos := v_precos || v_preco; v_formatos := v_formatos || v_formato;
    v_total := v_total + round(v_preco*v_qtd,2);
  end loop;

  insert into deusede.braseiro_vendas(chave_idempotencia,forma_pagamento,total) values(v_chave,v_forma,v_total) returning * into v_venda;

  -- 2) linhas da venda (o combo ganha linhas filhas, sem valor, com o que foi escolhido)
  n := 0;
  for x in select value from jsonb_array_elements(p->'itens') loop
    n := n + 1;
    v_qtd:=deusede.num(x,'quantidade');
    select * into v_item from deusede.braseiro_itens where id=deusede.uid(x,'item_id');
    v_formato := v_formatos[n];
    select nome into v_nome_f from deusede.braseiro_formatos where codigo=v_formato;
    insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal,formato)
      values(v_venda.id,v_item.id,v_item.nome||coalesce(' · '||v_nome_f,''),v_qtd,v_precos[n],round(v_precos[n]*v_qtd,2),v_formato)
      returning id into v_linha;
    if v_item.categoria='combos' then
      for e in select value from jsonb_array_elements(coalesce(x->'escolhas','[]')) loop
        select * into v_sabor from deusede.braseiro_itens where id=deusede.uid(e,'item_id');
        select nome into v_nome_f from deusede.braseiro_formatos where codigo=e->>'formato';
        insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal,formato,combo_item_id)
          values(v_venda.id,v_sabor.id,v_sabor.nome||' · '||v_nome_f||' (combo)',deusede.num(e,'quantidade'),0,0,e->>'formato',v_linha);
      end loop;
      for s in select value from jsonb_array_elements(v_item.composicao) where value->>'tipo'='item' loop
        insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal,combo_item_id)
          select v_venda.id,i.id,i.nome||' (combo)',deusede.num(s,'quantidade'),0,0,v_linha from deusede.braseiro_itens i where i.id=deusede.uid(s,'item_id');
      end loop;
    end if;
  end loop;

  -- 3) baixa dos insumos: receita do item + receita do formato, de todas as linhas
  for r in
    select q.insumo_id,sum(q.quantidade) quantidade from (
      select rec.insumo_id, rec.quantidade*vi.quantidade quantidade from deusede.braseiro_venda_itens vi
        join deusede.braseiro_receitas rec on rec.item_id=vi.item_id where vi.venda_id=v_venda.id
      union all
      select fr.insumo_id, fr.quantidade*vi.quantidade from deusede.braseiro_venda_itens vi
        join deusede.braseiro_formato_receitas fr on fr.formato=vi.formato where vi.venda_id=v_venda.id
    ) q group by q.insumo_id order by q.insumo_id
  loop
    perform 1 from deusede.braseiro_insumos where id=r.insumo_id for update;
    v_custo := deusede.braseiro_custo_insumo(r.insumo_id);
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
      values(r.insumo_id,'venda',-r.quantidade,v_custo,'Venda Braseiro #'||v_venda.numero,v_venda.id);
  end loop;

  -- itens antigos ligados ao estoque da DEU SEDE! (cardápio antigo) continuam funcionando
  if exists(select 1 from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null) then
    perform deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia',v_chave,'forma_pagamento',v_forma,'cliente','Braseiro',
      'observacoes','Venda da comanda Braseiro #'||v_venda.numero,
      'itens',(select jsonb_agg(jsonb_build_object('produto_id',i.produto_estoque_id,'unidade_venda','unidade',
        'quantidade',deusede.num(it,'quantidade')*i.unidades_estoque,'preco_unitario',i.preco/i.unidades_estoque))
        from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null)
    ));
  end if;
  return to_jsonb(v_venda);
end $$;

-- ---------- PDV do churrasquinho: as bebidas dos combos também vão para a DEU SEDE!
create or replace function deusede.braseiro_registrar_venda_pdv(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_forma text := coalesce(deusede.txt(p, 'forma_pagamento'), 'dinheiro');
  v_itens jsonb := coalesce(p -> 'itens', '[]'::jsonb);
  v_bebidas jsonb := coalesce(p -> 'bebidas', '[]'::jsonb);
  v_chave_beb uuid;
  v_br deusede.braseiro_vendas;
  v_beb jsonb;
  v_numero bigint;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  if v_chave is null then raise exception 'Venda sem chave.'; end if;
  if jsonb_typeof(v_itens) <> 'array' or jsonb_typeof(v_bebidas) <> 'array' then raise exception 'Itens inválidos.'; end if;
  if jsonb_array_length(v_itens) = 0 and jsonb_array_length(v_bebidas) = 0 then raise exception 'Adicione itens à venda.'; end if;
  v_chave_beb := deusede.braseiro_chave_bebidas(v_chave);

  select * into v_br from deusede.braseiro_vendas where chave_idempotencia = v_chave;
  if found or exists (select 1 from deusede.vendas where chave_idempotencia = v_chave_beb) then
    return jsonb_build_object(
      'braseiro', case when v_br.id is null then null else to_jsonb(v_br) end,
      'bebidas', (select deusede.obter_venda(jsonb_build_object('id', id)) from deusede.vendas where chave_idempotencia = v_chave_beb));
  end if;

  -- bebidas escolhidas nos combos: vão junto, pelo preço normal da DEU SEDE!
  v_bebidas := v_bebidas || coalesce((
    select jsonb_agg(jsonb_build_object('produto_id', b->>'produto_id', 'unidade_venda', 'unidade', 'quantidade', deusede.num(b,'quantidade')))
    from jsonb_array_elements(v_itens) x, jsonb_array_elements(coalesce(x->'bebidas','[]')) b), '[]');

  if jsonb_array_length(v_itens) > 0 then
    if exists (
      select 1 from jsonb_array_elements(v_itens) x
      join deusede.braseiro_itens i on i.id = deusede.uid(x, 'item_id')
      where i.categoria = 'bebidas'
    ) then
      raise exception 'As bebidas do Braseiro vêm do estoque da DEU SEDE!: escolha a bebida na categoria Bebidas do PDV.';
    end if;
    select * into v_br from jsonb_populate_record(null::deusede.braseiro_vendas,
      deusede.braseiro_registrar_comanda(jsonb_build_object('chave_idempotencia', v_chave, 'forma_pagamento', v_forma, 'itens', v_itens)));
    v_numero := v_br.numero;
  end if;

  if jsonb_array_length(v_bebidas) > 0 then
    v_beb := deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia', v_chave_beb,
      'forma_pagamento', v_forma,
      'cliente', 'Churrasquinho (Braseiro)',
      'observacoes', 'Vendida no churrasquinho (Braseiro)' || coalesce(' — comanda #' || v_numero, ''),
      'itens', v_bebidas));
    if v_br.id is not null then
      update deusede.braseiro_vendas set venda_bebidas_id = (v_beb ->> 'id')::uuid where id = v_br.id returning * into v_br;
    end if;
  end if;

  return jsonb_build_object('braseiro', case when v_br.id is null then null else to_jsonb(v_br) end, 'bebidas', v_beb);
end $$;

-- ---------- Preparo: também acompanhamentos em kg (insumos: [{insumo_id, quantidade, custo_unitario}])
create or replace function deusede.braseiro_salvar_preparo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=deusede.uid(p,'chave_idempotencia'); v_dia date:=coalesce((p->>'dia')::date, current_date);
  v_row deusede.braseiro_preparos; it jsonb; v_itens jsonb:='[]'; v_compras jsonb:='[]'; v_ins_prep jsonb:='[]';
  v_qtd numeric; v_custo numeric; v_item deusede.braseiro_itens; v_ins deusede.braseiro_insumos;
  v_valor numeric; v_perda numeric; v_util numeric; v_compra jsonb; v_receita numeric:=0; v_custo_total numeric:=deusede.num(p,'custo_total');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador salva o preparo do Braseiro.'; end if;
  if v_chave is null then raise exception 'Envio sem identificação (chave_idempotencia).'; end if;
  select * into v_row from deusede.braseiro_preparos where chave_idempotencia=v_chave;
  if found then return to_jsonb(v_row); end if;
  if jsonb_typeof(coalesce(p->'itens','[]')) <> 'array' or jsonb_typeof(coalesce(p->'insumos','[]')) <> 'array' then raise exception 'Informe quanto vai preparar.'; end if;
  if v_custo_total is null or v_custo_total<0 then raise exception 'Custo total inválido.'; end if;

  for it in select value from jsonb_array_elements(coalesce(p->'itens','[]')) loop
    v_qtd:=deusede.num(it,'quantidade'); v_custo:=coalesce(deusede.num(it,'custo_unitario'),0);
    continue when v_qtd is null or v_qtd=0;
    if v_qtd<0 or v_custo<0 then raise exception 'Quantidade ou custo inválido no preparo.'; end if;
    select * into v_item from deusede.braseiro_itens where id=deusede.uid(it,'item_id');
    if not found then raise exception 'Item do cardápio não encontrado.'; end if;
    v_itens:=v_itens||jsonb_build_object('item_id',v_item.id,'nome',v_item.nome,'categoria',v_item.categoria,
      'quantidade',v_qtd,'custo_unitario',round(v_custo,4),'preco_venda',coalesce(v_item.preco_simples,v_item.preco));
    v_receita:=v_receita+coalesce(v_item.preco_simples,v_item.preco)*v_qtd;
  end loop;
  for it in select value from jsonb_array_elements(coalesce(p->'insumos','[]')) loop
    v_qtd:=deusede.num(it,'quantidade'); v_custo:=coalesce(deusede.num(it,'custo_unitario'),0);
    continue when v_qtd is null or v_qtd=0;
    if v_qtd<0 or v_custo<0 then raise exception 'Quantidade ou custo inválido no preparo.'; end if;
    select * into v_ins from deusede.braseiro_insumos where id=deusede.uid(it,'insumo_id');
    if not found then raise exception 'Insumo do preparo não encontrado.'; end if;
    v_ins_prep:=v_ins_prep||jsonb_build_object('insumo_id',v_ins.id,'nome',v_ins.nome,'unidade',v_ins.unidade,'quantidade',v_qtd,'custo_unitario',round(v_custo,6));
  end loop;
  if jsonb_array_length(v_itens)=0 and jsonb_array_length(v_ins_prep)=0 then raise exception 'Informe quanto vai preparar de pelo menos um item.'; end if;

  if jsonb_typeof(p->'compras')='array' then
    for it in select value from jsonb_array_elements(p->'compras') loop
      v_qtd:=deusede.num(it,'quantidade'); v_valor:=deusede.num(it,'valor_total');
      continue when coalesce(v_qtd,0)=0 and coalesce(v_valor,0)=0;
      if v_qtd is null or v_qtd<=0 then raise exception 'Informe quanto foi comprado.'; end if;
      if v_valor is null or v_valor<0 then raise exception 'Informe o valor da compra.'; end if;
      select * into v_ins from deusede.braseiro_insumos where id=deusede.uid(it,'insumo_id') and ativo;
      if not found then raise exception 'Insumo da compra não encontrado.'; end if;
      v_perda:=coalesce(deusede.num(it,'perda_pct'),v_ins.perda_pct);
      if v_perda<0 or v_perda>=100 then raise exception 'A perda precisa ficar entre 0%% e 99%%.'; end if;
      if v_perda<>v_ins.perda_pct then update deusede.braseiro_insumos set perda_pct=v_perda where id=v_ins.id; end if;
      v_util:=round(v_qtd*(1-v_perda/100),3);
      v_compra:=deusede.braseiro_registrar_compra(jsonb_build_object(
        'insumo_id',v_ins.id,'quantidade',v_util,'valor_total',v_valor,'fornecedor','',
        'observacoes','Preparo de '||to_char(v_dia,'DD/MM')||': comprado '||trim_scale(v_qtd)||case when v_ins.unidade='g' then ' g' else ' un' end
          ||case when v_perda>0 then ', perda de '||trim_scale(v_perda)||'%' else '' end,
        'chave_idempotencia',md5(v_chave::text||':compra:'||v_ins.id::text)::uuid));
      v_compras:=v_compras||jsonb_build_object('insumo_id',v_ins.id,'nome',v_ins.nome,'unidade',v_ins.unidade,
        'quantidade_comprada',v_qtd,'quantidade_util',v_util,'valor_total',round(v_valor,2),'perda_pct',v_perda,'compra_id',v_compra->>'id');
    end loop;
  end if;

  insert into deusede.braseiro_preparos(chave_idempotencia,dia,itens,insumos,compras,custo_total,receita_prevista,extra_por_espeto,carvao,observacoes)
  values(v_chave,v_dia,v_itens,v_ins_prep,v_compras,round(v_custo_total,2),round(v_receita,2),
    round(coalesce(deusede.num(p,'extra_por_espeto'),0),2),round(coalesce(deusede.num(p,'carvao'),0),2),
    left(btrim(coalesce(deusede.txt(p,'observacoes'),'')),300))
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- histórico: preparos + vendidos por item (inclui os espetos escolhidos nos combos)
-- + quanto as vendas consumiram de cada insumo no dia
create or replace function deusede.braseiro_preparos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=deusede as $$
declare v_dias int:=greatest(1,least(coalesce((p->>'dias')::int,30),365)); v_inicio date;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso',true,'preparos','[]'::jsonb,'vendidos','[]'::jsonb,'consumo','[]'::jsonb); end if;
  v_inicio:=current_date-(v_dias-1);
  return jsonb_build_object('periodo_dias',v_dias,
    'preparos',coalesce((select jsonb_agg(to_jsonb(x) order by x.dia desc, x.criado_em desc) from (
      select id,dia,itens,insumos,compras,custo_total,receita_prevista,extra_por_espeto,carvao,observacoes,criado_em
      from deusede.braseiro_preparos where dia>=v_inicio) x),'[]'),
    'vendidos',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select v.criada_em::date as dia, vi.item_id, sum(vi.quantidade) as quantidade
      from deusede.braseiro_venda_itens vi join deusede.braseiro_vendas v on v.id=vi.venda_id
      where v.status='concluida' and v.criada_em::date>=v_inicio and vi.item_id is not null
      group by v.criada_em::date, vi.item_id) x),'[]'),
    'consumo',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select m.criado_em::date as dia, m.insumo_id, sum(-m.quantidade) as quantidade
      from deusede.braseiro_movimentos m join deusede.braseiro_vendas v on v.id=m.venda_id
      where m.tipo='venda' and v.status='concluida' and m.criado_em::date>=v_inicio
      group by m.criado_em::date, m.insumo_id) x),'[]'));
end $$;

-- ---------- Cardápio inicial real (uma vez só): preços e custos de REFERÊNCIA
do $$
declare v_cfg boolean; v_pao uuid; v_mandioca uuid; v_molho uuid;
begin
  insert into deusede.braseiro_config_custos (id) values (1) on conflict (id) do nothing;
  select cardapio_real into v_cfg from deusede.braseiro_config_custos where id=1;
  if v_cfg then return; end if;

  -- insumos (se ainda não existem com o mesmo nome). custo_referencia: por g (peso) ou por unidade
  insert into deusede.braseiro_insumos (nome, tipo, unidade, perda_pct, custo_referencia)
  select v.nome, v.tipo, v.unidade, v.perda, v.ref from (values
    ('Carne bovina (alcatra)', 'carne', 'g', 10, 0.042),
    ('Peito de frango', 'carne', 'g', 5, 0.020),
    ('Linguiça toscana', 'carne', 'g', 0, 0.022),
    ('Coração de frango', 'carne', 'g', 0, 0.026),
    ('Pernil suíno', 'carne', 'g', 10, 0.022),
    ('Meio da asa', 'carne', 'g', 5, 0.024),
    ('Coxa e sobrecoxa', 'carne', 'g', 5, 0.014),
    ('Carne moída (kafta)', 'carne', 'g', 0, 0.034),
    ('Bacon', 'carne', 'g', 0, 0.040),
    ('Queijo coalho', 'ingrediente', 'g', 0, 0.045),
    ('Farofa pronta', 'ingrediente', 'g', 0, 0.012),
    ('Vinagrete pronto', 'ingrediente', 'g', 0, 0.010),
    ('Molho da casa', 'ingrediente', 'g', 0, 0.015),
    ('Arroz pronto', 'ingrediente', 'g', 0, 0.006),
    ('Mandioca cozida', 'ingrediente', 'g', 0, 0.006),
    ('Maionese temperada', 'ingrediente', 'g', 0, 0.018),
    ('Maionese de alho', 'ingrediente', 'g', 0, 0.020),
    ('Maionese verde', 'ingrediente', 'g', 0, 0.020),
    ('Batata palha', 'ingrediente', 'g', 0, 0.035),
    ('Farofa crocante', 'ingrediente', 'g', 0, 0.016),
    ('Pão de alho (unidade)', 'ingrediente', 'unidade', 0, 2.50),
    ('Palito de espeto', 'descartavel', 'unidade', 0, 0.05),
    ('Marmitex', 'descartavel', 'unidade', 0, 0.80),
    ('Pote de molho', 'descartavel', 'unidade', 0, 0.15)
  ) v(nome, tipo, unidade, perda, ref)
  where not exists (select 1 from deusede.braseiro_insumos i where lower(i.nome)=lower(v.nome));

  -- o que cada formato leva
  insert into deusede.braseiro_formato_receitas (formato, insumo_id, quantidade)
  select v.f, i.id, v.q from (values
    ('simples', 'Farofa pronta', 30), ('simples', 'Vinagrete pronto', 30), ('simples', 'Molho da casa', 20),
    ('jantinha', 'Arroz pronto', 120), ('jantinha', 'Mandioca cozida', 100), ('jantinha', 'Farofa pronta', 30),
    ('jantinha', 'Vinagrete pronto', 40), ('jantinha', 'Molho da casa', 30), ('jantinha', 'Marmitex', 1),
    ('coberto_alho', 'Maionese de alho', 30), ('coberto_alho', 'Batata palha', 20),
    ('coberto_verde', 'Maionese verde', 30), ('coberto_verde', 'Batata palha', 20),
    ('coberto_crocante', 'Maionese temperada', 30), ('coberto_crocante', 'Farofa crocante', 20)
  ) v(f, nome, q) join deusede.braseiro_insumos i on lower(i.nome)=lower(v.nome)
  on conflict (formato, insumo_id) do nothing;

  -- sai o cardápio de teste (as vendas antigas guardam o nome do item)
  delete from deusede.braseiro_itens;

  -- sabores: preço só o espeto / simples / jantinha / coberto
  insert into deusede.braseiro_itens (nome, descricao, categoria, preco, preco_simples, preco_jantinha, preco_coberto, formatos, desenho, ordem)
  values
    ('Carne bovina', 'Alcatra temperada na brasa', 'espetinhos', 8, 10, 22, 13, true, 'carne', 0),
    ('Misto', 'Carne, frango e linguiça', 'espetinhos', 8, 10, 22, 13, true, 'misto', 1),
    ('Linguiça toscana', 'Linguiça na brasa', 'espetinhos', 7, 9, 20, 12, true, 'linguica', 2),
    ('Coraçãozinho', 'Coração de frango no alho', 'espetinhos', 8, 10, 22, 13, true, 'coracao', 3),
    ('Pernil suíno', 'Pernil temperado', 'espetinhos', 7, 9, 20, 12, true, 'carne', 4),
    ('Medalhão de carne', 'Carne enrolada no bacon', 'espetinhos', 10, 12, 24, 15, true, 'carne', 5),
    ('Medalhão de frango', 'Frango enrolado no bacon', 'espetinhos', 9, 11, 23, 14, true, 'frango', 6),
    ('Kafta com queijo', 'Kafta recheada com queijo coalho', 'espetinhos', 9, 11, 23, 14, true, 'kafta', 7),
    ('Meio da asa', 'Asinha na brasa', 'espetinhos', 8, 10, 22, 13, true, 'frango', 8),
    ('Coxa/sobrecoxa', 'Coxa e sobrecoxa de frango', 'espetinhos', 8, 10, 22, 13, true, 'frango', 9);
  insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, ordem) values
    ('Pão de alho', 'Cremoso, dourado na brasa', 'espetinhos', 6, 'pao', 10),
    ('Molho extra', 'Pote de molho da casa', 'acompanhamentos', 2, 'vinagrete', 0),
    ('Mandioca extra', 'Porção de 200 g', 'acompanhamentos', 8, 'mandioca', 1);

  -- receita de cada espeto (carne + palito)
  insert into deusede.braseiro_receitas (item_id, insumo_id, quantidade)
  select it.id, i.id, v.q from (values
    ('Carne bovina', 'Carne bovina (alcatra)', 100), ('Carne bovina', 'Palito de espeto', 1),
    ('Misto', 'Carne bovina (alcatra)', 40), ('Misto', 'Peito de frango', 30), ('Misto', 'Linguiça toscana', 30), ('Misto', 'Palito de espeto', 1),
    ('Linguiça toscana', 'Linguiça toscana', 100), ('Linguiça toscana', 'Palito de espeto', 1),
    ('Coraçãozinho', 'Coração de frango', 100), ('Coraçãozinho', 'Palito de espeto', 1),
    ('Pernil suíno', 'Pernil suíno', 100), ('Pernil suíno', 'Palito de espeto', 1),
    ('Medalhão de carne', 'Carne bovina (alcatra)', 100), ('Medalhão de carne', 'Bacon', 20), ('Medalhão de carne', 'Palito de espeto', 1),
    ('Medalhão de frango', 'Peito de frango', 100), ('Medalhão de frango', 'Bacon', 20), ('Medalhão de frango', 'Palito de espeto', 1),
    ('Kafta com queijo', 'Carne moída (kafta)', 90), ('Kafta com queijo', 'Queijo coalho', 20), ('Kafta com queijo', 'Palito de espeto', 1),
    ('Meio da asa', 'Meio da asa', 120), ('Meio da asa', 'Palito de espeto', 1),
    ('Coxa/sobrecoxa', 'Coxa e sobrecoxa', 150), ('Coxa/sobrecoxa', 'Palito de espeto', 1),
    ('Pão de alho', 'Pão de alho (unidade)', 1), ('Pão de alho', 'Palito de espeto', 1),
    ('Molho extra', 'Molho da casa', 30), ('Molho extra', 'Pote de molho', 1),
    ('Mandioca extra', 'Mandioca cozida', 200)
  ) v(item, insumo, q)
  join deusede.braseiro_itens it on it.nome = v.item
  join deusede.braseiro_insumos i on lower(i.nome) = lower(v.insumo)
  on conflict (item_id, insumo_id) do nothing;

  select id into v_pao from deusede.braseiro_itens where nome='Pão de alho';
  select id into v_mandioca from deusede.braseiro_itens where nome='Mandioca extra';
  select id into v_molho from deusede.braseiro_itens where nome='Molho extra';

  insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, ordem, composicao) values
    ('Jantinha Dupla', '1 jantinha + 2 espetos', 'combos', 35, 'combo', 0, jsonb_build_array(
      jsonb_build_object('tipo','espeto','formato','jantinha','quantidade',1),
      jsonb_build_object('tipo','espeto','formato','adicional','quantidade',2))),
    ('Casal', '2 jantinhas + pão de alho + 2 bebidas', 'combos', 58, 'combo', 1, jsonb_build_array(
      jsonb_build_object('tipo','espeto','formato','jantinha','quantidade',2),
      jsonb_build_object('tipo','item','item_id',v_pao,'quantidade',1),
      jsonb_build_object('tipo','bebida','quantidade',2))),
    ('Resenha', '4 espetinhos simples + mandioca extra + molhos', 'combos', 45, 'combo', 2, jsonb_build_array(
      jsonb_build_object('tipo','espeto','formato','simples','quantidade',4),
      jsonb_build_object('tipo','item','item_id',v_mandioca,'quantidade',1),
      jsonb_build_object('tipo','item','item_id',v_molho,'quantidade',2))),
    ('Coberto em Dobro', '2 espetinhos cobertos', 'combos', 24, 'combo', 3, jsonb_build_array(
      jsonb_build_object('tipo','espeto','formato','coberto','quantidade',2))),
    ('Jantarzão', '1 jantinha + 2 espetos + pão de alho + bebida', 'combos', 45, 'combo', 4, jsonb_build_array(
      jsonb_build_object('tipo','espeto','formato','jantinha','quantidade',1),
      jsonb_build_object('tipo','espeto','formato','adicional','quantidade',2),
      jsonb_build_object('tipo','item','item_id',v_pao,'quantidade',1),
      jsonb_build_object('tipo','bebida','quantidade',1)));

  update deusede.braseiro_config_custos set cardapio_real = true,
    extra_por_espeto = case when extra_por_espeto = 0 then 0.10 else extra_por_espeto end,
    carvao_por_dia = case when carvao_por_dia = 0 then 40 else carvao_por_dia end
  where id = 1;
end $$;

grant execute on function deusede.braseiro_formatos(jsonb), deusede.braseiro_salvar_formato_receita(jsonb),
  deusede.braseiro_excluir_formato_receita(jsonb), deusede.braseiro_salvar_item(jsonb), deusede.braseiro_definir_preco(jsonb),
  deusede.braseiro_salvar_insumo(jsonb), deusede.braseiro_estoque(jsonb), deusede.braseiro_registrar_comanda(jsonb),
  deusede.braseiro_registrar_venda_pdv(jsonb), deusede.braseiro_salvar_preparo(jsonb), deusede.braseiro_preparos(jsonb) to authenticated;
revoke all on function deusede.braseiro_registrar_venda_pdv(jsonb) from anon;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.proname like 'braseiro_%' and p.prokind='f'
  loop execute format('alter function %s set timezone to %L',f.assinatura,'America/Sao_Paulo'); end loop;
end $$;
