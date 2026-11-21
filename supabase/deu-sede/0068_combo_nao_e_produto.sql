-- =====================================================================
-- DEU SEDE! — Migração 0068: COMBO NÃO É PRODUTO.
--
-- O combo deixa de ser um produto (não aparece em Produtos, Estoque,
-- pedidos, notas, fornecedores…). É só uma "receita" com produtos do
-- estoque e um preço: deusede.combos + deusede.combo_itens. Na venda, o
-- item guarda o combo (venda_itens.combo_id) e o estoque sai de cada
-- produto de dentro.
-- Combos criados pela 0064 (que eram produtos da categoria COMBO) são
-- convertidos: as vendas passam a apontar para o combo e o produto
-- "COMBO" some (ou fica desativado, se não der para apagar).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0067. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- 1) a versão antiga (combo = produto) fica de lado para ser convertida
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'deusede' and table_name = 'combos' and column_name = 'produto_id') then
    alter table deusede.combo_itens rename to combo_itens_v1;
    alter table deusede.combos rename to combos_v1;
  end if;
end $$;

create table if not exists deusede.combos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) >= 2),
  grupo text not null default '',
  linha text not null default '',
  preco numeric(14, 2) not null check (preco > 0),
  desconto_lucro numeric(5, 2) check (desconto_lucro is null or desconto_lucro between 0 and 100),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists combos_nome_uk on deusede.combos (lower(btrim(nome)));
create table if not exists deusede.combo_itens (
  combo_id uuid not null references deusede.combos (id) on delete cascade,
  produto_id uuid not null references deusede.produtos (id) on delete restrict,
  quantidade numeric(12, 3) not null check (quantidade > 0),
  ordem integer not null default 0,
  primary key (combo_id, produto_id)
);
create index if not exists combo_itens_produto_idx2 on deusede.combo_itens (produto_id);
alter table deusede.venda_itens add column if not exists combo_id uuid references deusede.combos (id) on delete restrict;

do $$
declare t text;
begin
  foreach t in array array['combos', 'combo_itens'] loop
    execute format('alter table deusede.%I enable row level security', t);
    execute format('revoke all on deusede.%I from anon, authenticated', t);
    execute format('grant select on deusede.%I to authenticated', t);
    execute format('grant all on deusede.%I to service_role', t);
    execute format('drop policy if exists %I on deusede.%I', t || '_select', t);
    execute format('create policy %I on deusede.%I for select to authenticated using (deusede.pode_ler())', t || '_select', t);
  end loop;
end $$;

-- 2) converte os combos antigos (eram produtos)
do $$
declare
  v_ids uuid[];
  v_id uuid;
begin
  if to_regclass('deusede.combos_v1') is null then return; end if;
  select coalesce(array_agg(produto_id), '{}') into v_ids from deusede.combos_v1;
  insert into deusede.combos (id, nome, grupo, linha, preco, desconto_lucro, ativo, created_at, updated_at)
  select c.produto_id, pr.nome, c.grupo, c.linha, greatest(coalesce(pr.preco_venda, 0.01), 0.01),
         nullif(to_jsonb(c) ->> 'desconto_lucro', '')::numeric, pr.ativo, pr.created_at, c.updated_at
    from deusede.combos_v1 c join deusede.produtos pr on pr.id = c.produto_id
  on conflict do nothing;
  insert into deusede.combo_itens (combo_id, produto_id, quantidade, ordem)
  select combo_id, produto_id, quantidade, ordem from deusede.combo_itens_v1
  on conflict do nothing;
  -- vendas já feitas: o item passa a apontar para o combo
  perform set_config('deusede.juntando_produtos', txid_current()::text, true);
  update deusede.venda_itens set combo_id = produto_id, produto_id = null where produto_id = any (v_ids);
  perform set_config('deusede.juntando_produtos', '', true);
  drop table deusede.combo_itens_v1;
  drop table deusede.combos_v1;
  -- o produto "COMBO" some (se algo ainda o usar, fica só desativado)
  foreach v_id in array v_ids loop
    begin
      perform set_config('deusede.excluindo_produto', 'on', true);
      if to_regclass('deusede.historico_precos') is not null then
        delete from deusede.historico_precos where produto_id = v_id;
      end if;
      delete from deusede.fornecedor_produtos where produto_id = v_id;
      delete from deusede.produtos where id = v_id;
      perform set_config('deusede.excluindo_produto', 'off', true);
    exception when others then
      perform set_config('deusede.excluindo_produto', 'off', true);
      update deusede.produtos set ativo = false, updated_at = now() where id = v_id;
    end;
  end loop;
  delete from deusede.categorias c where lower(btrim(c.nome)) in ('combo', 'combos')
     and not exists (select 1 from deusede.produtos p where p.categoria_id = c.id);
end $$;
drop function if exists deusede.categoria_combo();

-- quantos combos dá para montar com o estoque de agora
create or replace function deusede.saldo_combo(p_combo uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(min(floor(greatest(coalesce(e.saldo, 0), 0) / ci.quantidade)), 0)
    from deusede.combo_itens ci
    left join lateral (select sum(m.quantidade_unidades) as saldo from deusede.estoque_movimentos m where m.produto_id = ci.produto_id) e on true
   where ci.combo_id = p_combo
$$;

create or replace function deusede.listar_combos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(c.dados order by c.ordem_grupo, lower(c.grupo), c.ordem_linha, c.preco nulls last, lower(c.nome))
    from (
      select cb.nome, cb.grupo, cb.preco,
             case lower(cb.linha) when 'clássica' then 1 when 'classica' then 1 when 'especial' then 2 when 'premium' then 3 else 4 end as ordem_linha,
             case lower(cb.grupo) when 'whisky' then 1 when 'gin' then 2 when 'vodka' then 3 else 4 end as ordem_grupo,
             jsonb_build_object(
               'id', cb.id, 'nome', cb.nome, 'grupo', cb.grupo, 'linha', cb.linha, 'preco', cb.preco, 'ativo', cb.ativo,
               'custo', t.custo, 'contribuicao', round(cb.preco - t.custo, 2),
               'margem', case when cb.preco > 0 then round((cb.preco - t.custo) / cb.preco * 100, 2) end,
               'disponivel', deusede.saldo_combo(cb.id),
               'vendas', (select count(*) from deusede.venda_itens vi where vi.combo_id = cb.id),
               'sem_custo', t.sem_custo, 'sem_preco', t.sem_preco,
               'venda_separada', t.venda, 'lucro_separado', round(t.venda - t.custo, 2),
               'desconto_lucro', cb.desconto_lucro,
               'desconto_combo', round(t.venda - cb.preco, 2),
               'preco_sugerido', case when cb.desconto_lucro is not null
                                      then round(t.venda - greatest(t.venda - t.custo, 0) * cb.desconto_lucro / 100, 2) end,
               'itens', t.itens) as dados
        from deusede.combos cb
        cross join lateral (
          select round(coalesce(sum(i.quantidade * coalesce(i.custo, 0)), 0), 2) as custo,
                 round(coalesce(sum(i.quantidade * coalesce(i.preco, 0)), 0), 2) as venda,
                 coalesce(bool_or(i.custo is null), false) as sem_custo,
                 coalesce(bool_or(i.preco is null), false) as sem_preco,
                 coalesce(jsonb_agg(jsonb_build_object(
                   'produto_id', i.produto_id, 'nome', i.nome, 'quantidade', i.quantidade, 'ativo', i.ativo,
                   'custo_unitario', i.custo, 'preco_unitario', i.preco,
                   'custo_total', round(i.quantidade * coalesce(i.custo, 0), 2),
                   'venda_total', round(i.quantidade * coalesce(i.preco, 0), 2),
                   'lucro_total', round(i.quantidade * (coalesce(i.preco, 0) - coalesce(i.custo, 0)), 2),
                   'saldo', i.saldo) order by i.ordem, lower(i.nome)) filter (where i.produto_id is not null), '[]') as itens
            from (
              select ci.produto_id, ci.quantidade, ci.ordem, ip.nome, ip.ativo,
                     deusede.custo_atual(ci.produto_id) as custo,
                     deusede.preco_unidade(ci.produto_id) as preco,
                     coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.produto_id = ci.produto_id), 0) as saldo
                from deusede.combo_itens ci join deusede.produtos ip on ip.id = ci.produto_id
               where ci.combo_id = cb.id) i
        ) t
       where coalesce((p ->> 'so_ativos')::boolean, false) = false or cb.ativo
    ) c), '[]');
end $$;

-- p: { id?, nome, grupo, linha, preco, desconto_lucro?, ativo?, itens: [{ produto_id, quantidade }] }
create or replace function deusede.salvar_combo(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_preco numeric := deusede.num(p, 'preco');
  v_pct numeric := deusede.num(p, 'desconto_lucro');
  v_restricao text;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra combos.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do combo.'; end if;
  if v_preco is null or v_preco <= 0 then raise exception 'Informe o preço do combo.'; end if;
  if v_pct is not null and (v_pct < 0 or v_pct > 100) then raise exception 'O desconto sobre o lucro vai de 0 a 100%%.'; end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'Coloque ao menos um produto dentro do combo.';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'itens') x
              left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
             where pr.id is null or coalesce(deusede.num(x, 'quantidade'), 0) <= 0) then
    raise exception 'Produto do combo inválido ou sem quantidade.';
  end if;
  if (select count(*) <> count(distinct deusede.uid(x, 'produto_id')) from jsonb_array_elements(p -> 'itens') x) then
    raise exception 'O mesmo produto foi escolhido duas vezes no combo: junte numa linha só (aumente a quantidade).';
  end if;
  if exists (select 1 from deusede.combos c where lower(btrim(c.nome)) = lower(v_nome) and c.id is distinct from v_id) then
    raise exception 'Já existe um combo com o nome "%".', v_nome;
  end if;

  if v_id is null then
    insert into deusede.combos (nome, grupo, linha, preco, desconto_lucro, ativo)
    values (v_nome, btrim(coalesce(deusede.txt(p, 'grupo'), '')), btrim(coalesce(deusede.txt(p, 'linha'), '')), round(v_preco, 2),
            round(v_pct, 2), coalesce((p ->> 'ativo')::boolean, true))
    returning id into v_id;
  else
    update deusede.combos set nome = v_nome, grupo = btrim(coalesce(deusede.txt(p, 'grupo'), '')), linha = btrim(coalesce(deusede.txt(p, 'linha'), '')),
           preco = round(v_preco, 2), desconto_lucro = round(v_pct, 2), ativo = coalesce((p ->> 'ativo')::boolean, ativo), updated_at = now()
     where id = v_id;
    if not found then raise exception 'Combo não encontrado.'; end if;
  end if;
  delete from deusede.combo_itens where combo_id = v_id;
  insert into deusede.combo_itens (combo_id, produto_id, quantidade, ordem)
  select v_id, deusede.uid(x, 'produto_id'), deusede.num(x, 'quantidade'), n
    from jsonb_array_elements(p -> 'itens') with ordinality as t(x, n);
  return (select e from jsonb_array_elements(deusede.listar_combos('{}')) e where (e ->> 'id')::uuid = v_id);
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

-- p: { id }: apaga o combo; se já foi vendido, só desativa (as vendas guardam o combo)
create or replace function deusede.excluir_combo(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.combos;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera combos.'; end if;
  select * into v from deusede.combos where id = deusede.uid(p, 'id');
  if v.id is null then raise exception 'Combo não encontrado.'; end if;
  if exists (select 1 from deusede.venda_itens where combo_id = v.id) then
    update deusede.combos set ativo = false, updated_at = now() where id = v.id;
    return jsonb_build_object('apagado', false, 'desativado', true, 'nome', v.nome);
  end if;
  delete from deusede.combos where id = v.id;
  return jsonb_build_object('apagado', true, 'desativado', false, 'nome', v.nome);
end $$;

-- PDV: os produtos (sem combo) e, à parte, os combos ativos
create or replace function deusede.pdv_produtos(p jsonb default '{}')
returns jsonb language sql stable as $$
  select coalesce((select jsonb_agg(jsonb_build_object(
      'produto_id', pr.id, 'nome', pr.nome, 'codigo', pr.codigo, 'marca', pr.marca,
      'categoria_id', pr.categoria_id, 'categoria_nome', e.categoria_nome,
      'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
      'preco_venda', pr.preco_venda, 'preco_venda_embalagem', pr.preco_venda_embalagem,
      'saldo_unidades', e.saldo_unidades
    ) order by lower(pr.nome))
  from deusede.produtos pr
  join deusede.vw_estoque e on e.produto_id = pr.id
  where pr.ativo and not pr.consumo_interno), '[]'::jsonb)
  || coalesce((select jsonb_agg(jsonb_build_object(
      'produto_id', cb.id, 'nome', cb.nome, 'codigo', null, 'marca', null,
      'categoria_id', 'combo', 'categoria_nome', 'COMBO',
      'tipo_embalagem', 'unidade', 'unidades_por_embalagem', 1,
      'preco_venda', cb.preco, 'preco_venda_embalagem', null,
      'saldo_unidades', deusede.saldo_combo(cb.id), 'combo', true
    ) order by lower(cb.nome))
  from deusede.combos cb where cb.ativo), '[]'::jsonb)
$$;

create or replace function deusede.registrar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_venda deusede.vendas;
  v_item deusede.venda_itens;
  v_prod deusede.produtos;
  v_combo deusede.combos;
  r record;
  it jsonb;
  v_saldo numeric;
  v_subtotal numeric;
  v_sem_preco text;
  v_desc numeric := coalesce(deusede.num(p, 'desconto'), 0);
  v_total numeric;
  v_forma text := coalesce(deusede.txt(p, 'forma_pagamento'), 'dinheiro');
  v_recebido numeric := deusede.num(p, 'valor_recebido');
  v_unid int;
  v_qtd numeric;
  v_tabela numeric;
  v_custo numeric;
  v_custo_total numeric := 0;
  v_restricao text;
  v_pags jsonb := p -> 'pagamentos';
  v_soma_pags numeric;
  v_dinheiro numeric;
  v_qtd_formas int;
  -- entrega (0063): o frete fica na venda, mas fora do total e do caixa
  v_frete numeric := round(coalesce(deusede.num(p, 'taxa_entrega'), 0), 2);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  if v_chave is not null then
    select * into v_venda from deusede.vendas where chave_idempotencia = v_chave;
    if found then return deusede.obter_venda(jsonb_build_object('id', v_venda.id)); end if;
  end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'Adicione ao menos um produto.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p -> 'itens') x
    left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
    left join deusede.combos cb on cb.id = deusede.uid(x, 'combo_id')
    where coalesce(deusede.num(x, 'quantidade'), 0) <= 0
       or (deusede.uid(x, 'produto_id') is not null and pr.id is null)
       or (deusede.uid(x, 'combo_id') is not null and (cb.id is null or not cb.ativo))
       or (deusede.uid(x, 'produto_id') is null and deusede.uid(x, 'combo_id') is null and (
             length(btrim(coalesce(deusede.txt(x, 'descricao'), ''))) < 2
             or coalesce(deusede.num(x, 'preco_unitario'), -1) < 0))
  ) then
    raise exception 'Produto inválido ou sem quantidade (item "Outro" precisa de descrição e preço).';
  end if;

  -- combo (0064): o que sai do estoque são os produtos de dentro do combo
  for r in
    select pr.id, pr.nome, sum(q.qtd_un) as qtd_un
    from (
      select deusede.uid(x, 'produto_id') as produto_id,
             deusede.num(x, 'quantidade') * case when deusede.txt(x, 'unidade_venda') = 'embalagem' then pp.unidades_por_embalagem else 1 end as qtd_un
        from jsonb_array_elements(p -> 'itens') x
        join deusede.produtos pp on pp.id = deusede.uid(x, 'produto_id')
      union all
      select ci.produto_id, deusede.num(x, 'quantidade') * ci.quantidade
        from jsonb_array_elements(p -> 'itens') x
        join deusede.combo_itens ci on ci.combo_id = deusede.uid(x, 'combo_id')
    ) q
    join deusede.produtos pr on pr.id = q.produto_id
    group by pr.id, pr.nome
  loop
    perform 1 from deusede.produtos where id = r.id for update;
    select coalesce(sum(quantidade_unidades), 0) into v_saldo from deusede.estoque_movimentos where produto_id = r.id;
    if r.qtd_un > v_saldo then
      raise exception 'Estoque insuficiente de "%": saldo de % unidade(s), a venda pede %.', r.nome, trim_scale(v_saldo), trim_scale(r.qtd_un);
    end if;
  end loop;

  select min(coalesce(pr.nome, cbp.nome, deusede.txt(x, 'descricao'))) filter (where c.preco_item is null), coalesce(sum(round(deusede.num(x, 'quantidade') * c.preco_item, 2)), 0)
    into v_sem_preco, v_subtotal
  from jsonb_array_elements(p -> 'itens') x
  left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
  left join deusede.combos cbp on cbp.id = deusede.uid(x, 'combo_id')
  cross join lateral (select coalesce(
    deusede.num(x, 'preco_unitario'),
    cbp.preco,
    case when deusede.txt(x, 'unidade_venda') = 'embalagem'
         then coalesce(pr.preco_venda_embalagem, pr.preco_venda * pr.unidades_por_embalagem)
         else pr.preco_venda end
  ) as preco_item) c;
  if v_sem_preco is not null then raise exception 'Informe o preço de venda de "%".', v_sem_preco; end if;
  if v_desc < 0 or v_desc > v_subtotal then raise exception 'Desconto inválido.'; end if;
  v_total := v_subtotal - v_desc;
  if v_frete < 0 or v_frete > 10000 then raise exception 'Taxa de entrega inválida.'; end if;
  -- pagamento dividido (0053): pagamentos = [{ forma, valor }], somando o total
  if jsonb_typeof(v_pags) = 'array' and jsonb_array_length(v_pags) > 0 then
    if exists (select 1 from jsonb_array_elements(v_pags) g
                where deusede.txt(g, 'forma') is null or deusede.txt(g, 'forma') not in ('dinheiro', 'pix', 'debito', 'credito', 'outro')
                   or coalesce(deusede.num(g, 'valor'), 0) <= 0) then
      raise exception 'Pagamento dividido inválido: cada parte precisa da forma e de um valor maior que zero.';
    end if;
    select round(sum(deusede.num(g, 'valor')), 2), count(distinct deusede.txt(g, 'forma')),
           round(coalesce(sum(deusede.num(g, 'valor')) filter (where deusede.txt(g, 'forma') = 'dinheiro'), 0), 2)
      into v_soma_pags, v_qtd_formas, v_dinheiro
      from jsonb_array_elements(v_pags) g;
    if abs(v_soma_pags - round(v_total, 2)) > 0.005 then
      raise exception 'As partes do pagamento somam R$ % e o total é R$ %.', to_char(v_soma_pags, 'FM999G999G990D00'), to_char(v_total, 'FM999G999G990D00');
    end if;
    v_pags := (select jsonb_agg(jsonb_build_object('forma', f, 'valor', v)) from (
                 select deusede.txt(g, 'forma') as f, round(sum(deusede.num(g, 'valor')), 2) as v
                   from jsonb_array_elements(v_pags) g group by 1 order by 1) s);
    v_forma := case when v_qtd_formas > 1 then 'misto' else (v_pags -> 0 ->> 'forma') end;
    if v_recebido is not null and v_dinheiro > 0 and v_recebido < v_dinheiro then
      raise exception 'Valor recebido em dinheiro menor que a parte em dinheiro.';
    end if;
    if v_dinheiro = 0 then v_recebido := null; end if;
  else
    v_pags := null;
    -- o cliente paga produtos + frete: o troco considera os dois
    v_dinheiro := case when v_forma = 'dinheiro' then v_total + v_frete else 0 end;
    if v_forma = 'dinheiro' and v_recebido is not null and v_recebido < v_total + v_frete then
      raise exception 'Valor recebido menor que o total da venda.';
    end if;
  end if;

  insert into deusede.vendas (forma_pagamento, pagamentos, taxa_entrega, cliente, subtotal, desconto, total, valor_recebido, troco, observacoes, chave_idempotencia)
  values (v_forma, v_pags, v_frete, deusede.txt(p, 'cliente'), v_subtotal, v_desc, v_total, v_recebido,
          case when v_dinheiro > 0 and v_recebido is not null then v_recebido - v_dinheiro end,
          deusede.txt(p, 'observacoes'), coalesce(v_chave, gen_random_uuid()))
  returning * into v_venda;

  for it in select x from jsonb_array_elements(p -> 'itens') x loop
    -- combo (0068): não é produto; o item guarda o combo e o estoque sai
    -- de cada produto de dentro dele
    if deusede.uid(it, 'combo_id') is not null then
      select * into v_combo from deusede.combos where id = deusede.uid(it, 'combo_id');
      v_qtd := deusede.num(it, 'quantidade');
      select coalesce(sum(ci.quantidade * coalesce(deusede.custo_atual(ci.produto_id), 0)), 0) into v_custo
        from deusede.combo_itens ci where ci.combo_id = v_combo.id;
      insert into deusede.venda_itens (
        venda_id, produto_id, combo_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
        preco_tabela, preco_unitario, custo_unitario
      ) values (
        v_venda.id, null, v_combo.id, v_combo.nome, 'unidade', 1, v_qtd, v_qtd,
        v_combo.preco, coalesce(deusede.num(it, 'preco_unitario'), v_combo.preco), v_custo
      ) returning * into v_item;
      insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
      select ci.produto_id, 'saida', 'venda', -(ci.quantidade * v_qtd), deusede.custo_atual(ci.produto_id), v_item.id,
             'Venda ' || deusede.formatar_numero('VEN', v_venda.numero) || ' (' || v_combo.nome || ')'
        from deusede.combo_itens ci where ci.combo_id = v_combo.id;
      v_custo_total := v_custo_total + v_custo * v_qtd;
      continue;
    end if;
    -- item "Outro" (sem cadastro): entra na venda, não mexe no estoque
    if deusede.uid(it, 'produto_id') is null then
      insert into deusede.venda_itens (
        venda_id, produto_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
        preco_tabela, preco_unitario, custo_unitario
      ) values (
        v_venda.id, null, btrim(deusede.txt(it, 'descricao')), 'unidade', 1, deusede.num(it, 'quantidade'), deusede.num(it, 'quantidade'),
        deusede.num(it, 'preco_unitario'), deusede.num(it, 'preco_unitario'),
        case when deusede.num(it, 'custo_unitario') >= 0 then deusede.num(it, 'custo_unitario') end
      ) returning * into v_item;
      v_custo_total := v_custo_total + coalesce(v_item.custo_unitario, 0) * v_item.quantidade_unidades;
      continue;
    end if;
    select * into v_prod from deusede.produtos where id = deusede.uid(it, 'produto_id');
    v_unid := case when deusede.txt(it, 'unidade_venda') = 'embalagem' then v_prod.unidades_por_embalagem else 1 end;
    v_qtd := deusede.num(it, 'quantidade');
    v_tabela := case when v_unid > 1 or deusede.txt(it, 'unidade_venda') = 'embalagem'
                     then coalesce(v_prod.preco_venda_embalagem, v_prod.preco_venda * v_prod.unidades_por_embalagem)
                     else v_prod.preco_venda end;
    select m.custo_unitario into v_custo from deusede.estoque_movimentos m
     where m.produto_id = v_prod.id and m.tipo = 'entrada' and m.custo_unitario is not null
     order by m.created_at desc, m.id desc limit 1;

    insert into deusede.venda_itens (
      venda_id, produto_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
      preco_tabela, preco_unitario, custo_unitario
    ) values (
      v_venda.id, v_prod.id, v_prod.nome, coalesce(deusede.txt(it, 'unidade_venda'), 'unidade'), v_unid, v_qtd, v_qtd * v_unid,
      v_tabela, coalesce(deusede.num(it, 'preco_unitario'), v_tabela), v_custo
    ) returning * into v_item;

    insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
    values (v_prod.id, 'saida', 'venda', -v_item.quantidade_unidades, v_custo, v_item.id,
            'Venda ' || deusede.formatar_numero('VEN', v_venda.numero));
    v_custo_total := v_custo_total + coalesce(v_custo, 0) * v_item.quantidade_unidades;
  end loop;

  update deusede.vendas set custo_total = round(v_custo_total, 2) where id = v_venda.id;
  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

create or replace function deusede.gestao_vendas(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  if v_ate < v_de then raise exception 'A data final é antes da inicial.'; end if;
  if v_ate - v_de > 400 then raise exception 'Escolha um período de até 400 dias.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'vendas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', v.id, 'numero_formatado', deusede.formatar_numero('VEN', v.numero), 'created_at', v.created_at,
          'data', deusede.data_brasil(v.created_at),
          'hora', extract(hour from v.created_at at time zone 'America/Sao_Paulo')::int,
          'status', v.status, 'forma_pagamento', v.forma_pagamento,
          'pagamentos', coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))),
          'cliente', v.cliente, 'subtotal', v.subtotal,
          'desconto', v.desconto + coalesce((select sum(i.desconto_item) from deusede.venda_itens i where i.venda_id = v.id), 0),
          'total', v.total, 'custo_total', coalesce(v.custo_total, 0), 'taxa_entrega', v.taxa_entrega,
          'valor_recebido', v.valor_recebido, 'troco', v.troco,
          'motivo_cancelamento', v.motivo_cancelamento,
          'vendedor', nullif(btrim(pf.nome), ''),
          'qtd_itens', (select count(*) from deusede.venda_itens i where i.venda_id = v.id))
        order by v.created_at desc)
        from deusede.vendas v
        left join deusede.perfis pf on pf.id = v.created_by
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
          'venda_id', i.venda_id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'produto_nome', i.produto_nome,
          'categoria', coalesce(c.nome, case when i.combo_id is not null then 'COMBO' when i.produto_id is null then 'Outro (sem cadastro)' end),
          'quantidade_unidades', i.quantidade_unidades, 'subtotal', i.subtotal,
          'custo', round(coalesce(i.custo_unitario, 0) * i.quantidade_unidades, 2),
          'sem_custo', i.custo_unitario is null))
        from deusede.venda_itens i
        join deusede.vendas v on v.id = i.venda_id
        left join deusede.produtos pr on pr.id = i.produto_id
        left join deusede.categorias c on c.id = pr.categoria_id
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'));
end $$;

grant execute on function deusede.saldo_combo(uuid), deusede.listar_combos(jsonb), deusede.salvar_combo(jsonb), deusede.excluir_combo(jsonb) to authenticated;
revoke execute on function deusede.saldo_combo(uuid), deusede.listar_combos(jsonb), deusede.salvar_combo(jsonb), deusede.excluir_combo(jsonb) from anon, public;

-- Excluir de vez (0065): o nome do combo agora vem de deusede.combos
-- (antes vinha de produtos; sem isto o motivo do bloqueio ficava vazio)
create or replace function deusede.excluir_produtos_de_vez(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid; v_nome text;
  v_excluidos text[] := '{}';
  v_bloqueados jsonb := '[]';
begin
  perform deusede.exigir_edicao();
  if jsonb_typeof(p -> 'ids') is distinct from 'array' or jsonb_array_length(p -> 'ids') = 0 then
    raise exception 'Escolha ao menos um produto.';
  end if;

  for v_id in select distinct x::uuid from jsonb_array_elements_text(p -> 'ids') as x loop
    select nome into v_nome from deusede.produtos where id = v_id;
    if not found then continue; end if;
    if exists (select 1 from deusede.venda_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo', 'já foi vendido no PDV');
      continue;
    end if;
    if exists (select 1 from deusede.pedido_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo', 'está em pedido de compra');
      continue;
    end if;
    -- combos (0064/0068): produto de dentro de combo não sai (o combo usa ele)
    if exists (select 1 from deusede.combo_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo',
        'está dentro do combo ' || (select string_agg(pc.nome, ', ' order by pc.nome)
                                      from deusede.combo_itens ci join deusede.combos pc on pc.id = ci.combo_id
                                     where ci.produto_id = v_id)
        || ' (tire do combo antes)');
      continue;
    end if;

    perform set_config('deusede.excluindo_produto', 'on', true);
    delete from deusede.estoque_movimentos where produto_id = v_id;
    delete from deusede.notas_entrada_itens where produto_id = v_id;
    delete from deusede.historico_precos where produto_id = v_id;
    if to_regclass('deusede.cotacao_itens') is not null then
      execute 'delete from deusede.cotacao_itens where produto_id = $1' using v_id;
    end if;
    delete from deusede.fornecedor_produtos where produto_id = v_id;
    update deusede.braseiro_itens set produto_estoque_id = null where produto_estoque_id = v_id;
    delete from deusede.produtos where id = v_id;
    perform set_config('deusede.excluindo_produto', 'off', true);
    v_excluidos := v_excluidos || v_nome;
  end loop;

  return jsonb_build_object('excluidos', to_jsonb(v_excluidos), 'bloqueados', v_bloqueados);
end $$;

-- Datas no horário de Brasília (ver 0012)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'deusede' and p.prokind = 'f'
      and (p.prolang = (select oid from pg_language where lanname = 'plpgsql')
        or p.prosrc ~* '(current_date|current_timestamp|localtime|now\(|date_trunc|to_char|::date)')
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c ilike 'timezone=%')
  loop
    execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo');
  end loop;
end $$;
