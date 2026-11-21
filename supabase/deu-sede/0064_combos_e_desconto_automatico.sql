-- =====================================================================
-- DEU SEDE! — Migração 0064: COMBOS E DESCONTO AUTOMÁTICO.
--
-- COMBOS: produto da categoria "COMBO" feito de outros produtos (ex.: 1
-- whisky + 1 Baly 2L + 3 gelos). Tem preço próprio; ao vender, o estoque
-- sai de cada produto de dentro, e o custo do combo é a soma dos custos
-- deles (para contribuição e margem). O combo não tem estoque próprio: o
-- PDV mostra quantos dá para montar com o estoque atual.
-- Cancelar venda (combo ou não) devolve exatamente o que saiu do estoque.
--
-- DESCONTO AUTOMÁTICO: regras "acima de X, dar Y de desconto" (X em R$ da
-- compra ou em quantidade de itens; Y em R$ ou %). O PDV aplica sozinho a
-- melhor regra que a venda alcança.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0063. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.combos (
  produto_id uuid primary key references deusede.produtos (id) on delete cascade,
  grupo text not null default '',
  linha text not null default '',
  updated_at timestamptz not null default now()
);
create table if not exists deusede.combo_itens (
  combo_id uuid not null references deusede.combos (produto_id) on delete cascade,
  produto_id uuid not null references deusede.produtos (id) on delete restrict,
  quantidade numeric(12, 3) not null check (quantidade > 0),
  ordem integer not null default 0,
  primary key (combo_id, produto_id)
);
create index if not exists combo_itens_produto_idx on deusede.combo_itens (produto_id);

create table if not exists deusede.descontos_automaticos (
  id uuid primary key default gen_random_uuid(),
  nome text not null default '',
  condicao text not null default 'valor' check (condicao in ('valor', 'quantidade')),
  minimo numeric(14, 2) not null check (minimo > 0),
  desconto numeric(14, 2) not null check (desconto > 0),
  desconto_tipo text not null default 'valor' check (desconto_tipo in ('valor', 'porcentagem')),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['combos', 'combo_itens', 'descontos_automaticos'] loop
    execute format('alter table deusede.%I enable row level security', t);
    execute format('revoke all on deusede.%I from anon, authenticated', t);
    execute format('grant select on deusede.%I to authenticated', t);
    execute format('grant all on deusede.%I to service_role', t);
    execute format('drop policy if exists %I on deusede.%I', t || '_select', t);
    execute format('create policy %I on deusede.%I for select to authenticated using (deusede.pode_ler())', t || '_select', t);
  end loop;
end $$;

-- custo por unidade de agora: última entrada com custo, senão o do cadastro
create or replace function deusede.custo_atual(p_produto uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(
    (select m.custo_unitario from deusede.estoque_movimentos m
      where m.produto_id = p_produto and m.tipo = 'entrada' and m.custo_unitario is not null
      order by m.created_at desc, m.id desc limit 1),
    (select pr.custo_referencia from deusede.produtos pr where pr.id = p_produto))
$$;

-- quantos combos dá para montar com o estoque de agora
create or replace function deusede.saldo_combo(p_combo uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(min(floor(greatest(coalesce(e.saldo, 0), 0) / ci.quantidade)), 0)
    from deusede.combo_itens ci
    left join lateral (select sum(m.quantidade_unidades) as saldo from deusede.estoque_movimentos m where m.produto_id = ci.produto_id) e on true
   where ci.combo_id = p_combo
$$;

-- categoria COMBO (cria se não existir)
create or replace function deusede.categoria_combo()
returns uuid language plpgsql security definer set search_path = deusede as $$
declare v uuid;
begin
  select id into v from deusede.categorias where lower(btrim(nome)) in ('combo', 'combos') order by ativo desc, created_at limit 1;
  if v is null then
    insert into deusede.categorias (nome, ordem) values ('COMBO', 0) returning id into v;
  else
    update deusede.categorias set ativo = true where id = v and not ativo;
  end if;
  return v;
end $$;

-- p: { } -> [ { id, nome, grupo, linha, preco, ativo, custo, contribuicao, margem, disponivel, itens: [...] } ]
create or replace function deusede.listar_combos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(x order by x.ordem_grupo, lower(x.grupo), x.ordem_linha, x.preco nulls last, lower(x.nome)) from (
      select pr.id, pr.nome, cb.grupo, cb.linha, pr.preco_venda as preco, pr.ativo,
             case lower(cb.linha) when 'clássica' then 1 when 'classica' then 1 when 'especial' then 2 when 'premium' then 3 else 4 end as ordem_linha,
             case lower(cb.grupo) when 'whisky' then 1 when 'gin' then 2 when 'vodka' then 3 else 4 end as ordem_grupo,
             c.custo, round(pr.preco_venda - c.custo, 2) as contribuicao,
             case when pr.preco_venda > 0 then round((pr.preco_venda - c.custo) / pr.preco_venda * 100, 2) end as margem,
             deusede.saldo_combo(pr.id) as disponivel, c.sem_custo,
             coalesce((select jsonb_agg(jsonb_build_object(
                 'produto_id', ci.produto_id, 'nome', ip.nome, 'quantidade', ci.quantidade,
                 'custo_unitario', deusede.custo_atual(ci.produto_id),
                 'saldo', coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.produto_id = ci.produto_id), 0))
               order by ci.ordem, lower(ip.nome))
               from deusede.combo_itens ci join deusede.produtos ip on ip.id = ci.produto_id where ci.combo_id = pr.id), '[]') as itens
        from deusede.combos cb
        join deusede.produtos pr on pr.id = cb.produto_id
        cross join lateral (
          select round(coalesce(sum(ci.quantidade * coalesce(deusede.custo_atual(ci.produto_id), 0)), 0), 2) as custo,
                 bool_or(deusede.custo_atual(ci.produto_id) is null) as sem_custo
            from deusede.combo_itens ci where ci.combo_id = pr.id) c
       where coalesce((p ->> 'so_ativos')::boolean, false) = false or pr.ativo
    ) x), '[]');
end $$;

-- p: { id?, nome, grupo, linha, preco, ativo?, itens: [{ produto_id, quantidade }] } -> combo
create or replace function deusede.salvar_combo(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_preco numeric := deusede.num(p, 'preco');
  v_restricao text;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra combos.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do combo.'; end if;
  if v_preco is null or v_preco <= 0 then raise exception 'Informe o preço do combo.'; end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'Coloque ao menos um produto dentro do combo.';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'itens') x
              left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
             where pr.id is null or coalesce(deusede.num(x, 'quantidade'), 0) <= 0) then
    raise exception 'Produto do combo inválido ou sem quantidade.';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'itens') x join deusede.combos cb on cb.produto_id = deusede.uid(x, 'produto_id')) then
    raise exception 'Um combo não pode ter outro combo dentro.';
  end if;
  if v_id is not null and deusede.uid(p, 'id') in (select deusede.uid(x, 'produto_id') from jsonb_array_elements(p -> 'itens') x) then
    raise exception 'O combo não pode ter ele mesmo dentro.';
  end if;

  if v_id is null then
    insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, preco_venda, ativo)
    values (v_nome, deusede.categoria_combo(), 'unidade', 1, round(v_preco, 2), coalesce((p ->> 'ativo')::boolean, true))
    returning id into v_id;
    insert into deusede.combos (produto_id) values (v_id);
  else
    if not exists (select 1 from deusede.combos where produto_id = v_id) then raise exception 'Combo não encontrado.'; end if;
    update deusede.produtos set nome = v_nome, preco_venda = round(v_preco, 2),
           ativo = coalesce((p ->> 'ativo')::boolean, ativo), updated_at = now()
     where id = v_id;
  end if;
  update deusede.combos set grupo = btrim(coalesce(deusede.txt(p, 'grupo'), '')), linha = btrim(coalesce(deusede.txt(p, 'linha'), '')),
         updated_at = now() where produto_id = v_id;
  delete from deusede.combo_itens where combo_id = v_id;
  insert into deusede.combo_itens (combo_id, produto_id, quantidade, ordem)
  select v_id, deusede.uid(x, 'produto_id'), sum(deusede.num(x, 'quantidade')), min(n)
    from jsonb_array_elements(p -> 'itens') with ordinality as t(x, n)
   group by deusede.uid(x, 'produto_id');
  return (select e from jsonb_array_elements(deusede.listar_combos('{}')) e where (e ->> 'id')::uuid = v_id);
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

-- produto que é combo não vira combo de outro jeito; produto de dentro de combo não some
-- PDV: combo mostra quantos dá para montar (o "estoque" dele)
create or replace function deusede.pdv_produtos(p jsonb default '{}')
returns jsonb language plpgsql stable as $$
begin
  -- (plpgsql: a 0067 muda a tabela de combos; rodar esta de novo não quebra)
  return (
select coalesce(jsonb_agg(jsonb_build_object(
      'produto_id', pr.id, 'nome', pr.nome, 'codigo', pr.codigo, 'marca', pr.marca,
      'categoria_id', pr.categoria_id, 'categoria_nome', e.categoria_nome,
      'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
      'preco_venda', pr.preco_venda, 'preco_venda_embalagem', pr.preco_venda_embalagem,
      'saldo_unidades', case when cb.produto_id is not null then deusede.saldo_combo(pr.id) else e.saldo_unidades end,
      'combo', cb.produto_id is not null
    ) order by lower(pr.nome)), '[]')
  from deusede.produtos pr
  join deusede.vw_estoque e on e.produto_id = pr.id
  left join deusede.combos cb on cb.produto_id = pr.id
  where pr.ativo and not pr.consumo_interno
  );
end $$;

-- cancelar: devolve ao estoque exatamente o que a venda tirou (vale para combo)
create or replace function deusede.cancelar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_venda deusede.vendas;
  v_motivo text := deusede.txt(p, 'motivo');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cancela vendas.'; end if;
  select * into v_venda from deusede.vendas where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v_venda.status = 'cancelada' then raise exception 'Esta venda já foi cancelada.'; end if;
  if length(trim(coalesce(v_motivo, ''))) < 5 then raise exception 'Informe o motivo do cancelamento.'; end if;

  update deusede.vendas set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = v_motivo where id = v_venda.id;
  insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
  select m.produto_id, 'entrada', 'estorno_venda', -m.quantidade_unidades, m.custo_unitario, m.venda_item_id,
         'Venda ' || deusede.formatar_numero('VEN', v_venda.numero) || ' cancelada: ' || v_motivo
    from deusede.estoque_movimentos m
    join deusede.venda_itens i on i.id = m.venda_item_id
   where i.venda_id = v_venda.id and m.origem = 'venda';
  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
end $$;

-- ---------- desconto automático
create or replace function deusede.listar_descontos_automaticos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) order by d.condicao, d.minimo) from deusede.descontos_automaticos d
                    where coalesce((p ->> 'so_ativos')::boolean, false) = false or d.ativo), '[]');
end $$;

-- p: { id?, nome, condicao, minimo, desconto, desconto_tipo, ativo }
create or replace function deusede.salvar_desconto_automatico(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.descontos_automaticos;
  v_cond text := coalesce(deusede.txt(p, 'condicao'), 'valor');
  v_tipo text := coalesce(deusede.txt(p, 'desconto_tipo'), 'valor');
  v_min numeric := deusede.num(p, 'minimo');
  v_desc numeric := deusede.num(p, 'desconto');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o desconto automático.'; end if;
  if v_cond not in ('valor', 'quantidade') then raise exception 'Condição inválida.'; end if;
  if v_tipo not in ('valor', 'porcentagem') then raise exception 'Tipo de desconto inválido.'; end if;
  if v_min is null or v_min <= 0 then raise exception 'Informe a partir de quanto vale o desconto.'; end if;
  if v_desc is null or v_desc <= 0 then raise exception 'Informe o desconto.'; end if;
  if v_tipo = 'porcentagem' and v_desc > 100 then raise exception 'A porcentagem vai até 100%%.'; end if;
  if v_tipo = 'valor' and v_cond = 'valor' and v_desc >= v_min then raise exception 'O desconto precisa ser menor que o valor mínimo da compra.'; end if;
  if deusede.uid(p, 'id') is null then
    insert into deusede.descontos_automaticos (nome, condicao, minimo, desconto, desconto_tipo, ativo)
    values (btrim(coalesce(deusede.txt(p, 'nome'), '')), v_cond, round(v_min, 2), round(v_desc, 2), v_tipo, coalesce((p ->> 'ativo')::boolean, true))
    returning * into v;
  else
    update deusede.descontos_automaticos set nome = btrim(coalesce(deusede.txt(p, 'nome'), '')), condicao = v_cond, minimo = round(v_min, 2),
           desconto = round(v_desc, 2), desconto_tipo = v_tipo, ativo = coalesce((p ->> 'ativo')::boolean, ativo), updated_at = now()
     where id = deusede.uid(p, 'id') returning * into v;
    if v.id is null then raise exception 'Desconto não encontrado.'; end if;
  end if;
  return to_jsonb(v);
end $$;

create or replace function deusede.excluir_desconto_automatico(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o desconto automático.'; end if;
  delete from deusede.descontos_automaticos where id = deusede.uid(p, 'id');
  return jsonb_build_object('ok', true);
end $$;

create or replace function deusede.registrar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_venda deusede.vendas;
  v_item deusede.venda_itens;
  v_prod deusede.produtos;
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
    where coalesce(deusede.num(x, 'quantidade'), 0) <= 0
       or (deusede.uid(x, 'produto_id') is not null and pr.id is null)
       or (deusede.uid(x, 'produto_id') is null and (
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
       where not exists (select 1 from deusede.combos cb where cb.produto_id = pp.id)
      union all
      select ci.produto_id, deusede.num(x, 'quantidade') * ci.quantidade
        from jsonb_array_elements(p -> 'itens') x
        join deusede.combo_itens ci on ci.combo_id = deusede.uid(x, 'produto_id')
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

  select min(coalesce(pr.nome, deusede.txt(x, 'descricao'))) filter (where preco is null), coalesce(sum(round(deusede.num(x, 'quantidade') * preco, 2)), 0)
    into v_sem_preco, v_subtotal
  from jsonb_array_elements(p -> 'itens') x
  left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
  cross join lateral (select coalesce(
    deusede.num(x, 'preco_unitario'),
    case when deusede.txt(x, 'unidade_venda') = 'embalagem'
         then coalesce(pr.preco_venda_embalagem, pr.preco_venda * pr.unidades_por_embalagem)
         else pr.preco_venda end
  ) as preco) c;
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
    -- combo (0064): o item fica com o nome do combo e o custo dos produtos
    -- de dentro; o estoque sai de cada produto do combo
    if exists (select 1 from deusede.combos cb where cb.produto_id = v_prod.id) then
      v_qtd := deusede.num(it, 'quantidade');
      select coalesce(sum(ci.quantidade * coalesce(deusede.custo_atual(ci.produto_id), 0)), 0) into v_custo
        from deusede.combo_itens ci where ci.combo_id = v_prod.id;
      insert into deusede.venda_itens (
        venda_id, produto_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
        preco_tabela, preco_unitario, custo_unitario
      ) values (
        v_venda.id, v_prod.id, v_prod.nome, 'unidade', 1, v_qtd, v_qtd,
        v_prod.preco_venda, coalesce(deusede.num(it, 'preco_unitario'), v_prod.preco_venda), v_custo
      ) returning * into v_item;
      insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
      select ci.produto_id, 'saida', 'venda', -(ci.quantidade * v_qtd), deusede.custo_atual(ci.produto_id), v_item.id,
             'Venda ' || deusede.formatar_numero('VEN', v_venda.numero) || ' (' || v_prod.nome || ')'
        from deusede.combo_itens ci where ci.combo_id = v_prod.id;
      v_custo_total := v_custo_total + v_custo * v_qtd;
      continue;
    end if;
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

create or replace function deusede.juntar_produtos(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_or deusede.produtos; v_de deusede.produtos;
  v_mov int; v_notas int; v_vendas int; v_ped int := 0; n int; v_conflito text;
  r record;
begin
  perform deusede.exigir_edicao();
  select * into v_or from deusede.produtos where id = deusede.uid(p, 'origem_id') for update;
  select * into v_de from deusede.produtos where id = deusede.uid(p, 'destino_id') for update;
  if v_or.id is null or v_de.id is null then raise exception 'Produto não encontrado.'; end if;
  if v_or.id = v_de.id then raise exception 'Escolha dois produtos diferentes.'; end if;
  -- pedido com os dois na mesma embalagem viraria item repetido: avisa antes
  select deusede.formatar_numero('PED', pe.numero) into v_conflito
    from deusede.pedido_itens a
    join deusede.pedido_itens b on b.pedido_id = a.pedido_id and b.tipo_embalagem = a.tipo_embalagem
                               and b.unidades_por_embalagem = a.unidades_por_embalagem and b.produto_id = v_de.id
    join deusede.pedidos pe on pe.id = a.pedido_id
   where a.produto_id = v_or.id
   limit 1;
  if v_conflito is not null then
    raise exception 'O pedido % tem os dois produtos na mesma embalagem. Tire um deles do pedido antes de juntar.', v_conflito;
  end if;

  perform set_config('deusede.juntando_produtos', txid_current()::text, true);

  update deusede.estoque_movimentos set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_mov = row_count;
  update deusede.notas_entrada_itens set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_notas = row_count;
  update deusede.venda_itens set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_vendas = row_count;
  update deusede.historico_precos set produto_id = v_de.id where produto_id = v_or.id;
  -- itens de pedido: liberados pedido a pedido (trava dos pedidos enviados)
  for r in select distinct pedido_id from deusede.pedido_itens where produto_id = v_or.id loop
    perform set_config('deusede.editando_itens_pedido', r.pedido_id::text, true);
    update deusede.pedido_itens set produto_id = v_de.id where produto_id = v_or.id and pedido_id = r.pedido_id;
    get diagnostics n = row_count;
    v_ped := v_ped + n;
  end loop;
  perform set_config('deusede.editando_itens_pedido', '', true);
  if to_regclass('deusede.cotacao_itens') is not null then
    execute 'update deusede.cotacao_itens set produto_id = $1 where produto_id = $2' using v_de.id, v_or.id;
  end if;
  update deusede.braseiro_itens set produto_estoque_id = v_de.id where produto_estoque_id = v_or.id;

  -- preços dos fornecedores: o vínculo não troca de produto; cria no original o que falta
  for r in select * from deusede.fornecedor_produtos where produto_id = v_or.id loop
    if exists (select 1 from deusede.fornecedor_produtos f
                where f.fornecedor_id = r.fornecedor_id and f.produto_id = v_de.id
                  and f.tipo_embalagem = r.tipo_embalagem and f.unidades_por_embalagem = r.unidades_por_embalagem) then
      update deusede.fornecedor_produtos f set preco_atual = r.preco_atual, preco_origem = r.preco_origem
       where f.fornecedor_id = r.fornecedor_id and f.produto_id = v_de.id
         and f.tipo_embalagem = r.tipo_embalagem and f.unidades_por_embalagem = r.unidades_por_embalagem
         and f.preco_atual is null and r.preco_atual is not null;
    else
      insert into deusede.fornecedor_produtos (fornecedor_id, produto_id, codigo_no_fornecedor, tipo_embalagem, unidades_por_embalagem, preco_atual, preco_origem, ativo)
      values (r.fornecedor_id, v_de.id, r.codigo_no_fornecedor, r.tipo_embalagem, r.unidades_por_embalagem, r.preco_atual,
              case when r.preco_origem = 'cotacao' then 'manual' else r.preco_origem end, r.ativo);
    end if;
  end loop;
  delete from deusede.fornecedor_produtos where produto_id = v_or.id;

  -- bebida marcada no cardápio do cliente (0045)
  if exists (select 1 from information_schema.columns where table_schema = 'deusede' and table_name = 'braseiro_cardapio_info' and column_name = 'bebidas_no_cardapio') then
    execute 'update deusede.braseiro_cardapio_info set bebidas_no_cardapio = array_remove(array_replace(bebidas_no_cardapio, $1, $2), null) where $1 = any(bebidas_no_cardapio)' using v_or.id, v_de.id;
  end if;
  -- combos (0064): o produto de dentro do combo passa a ser o destino
  update deusede.combo_itens d set quantidade = d.quantidade + o.quantidade
    from deusede.combo_itens o where o.produto_id = v_or.id and d.produto_id = v_de.id and d.combo_id = o.combo_id;
  delete from deusede.combo_itens o where o.produto_id = v_or.id
     and exists (select 1 from deusede.combo_itens d where d.combo_id = o.combo_id and d.produto_id = v_de.id);
  update deusede.combo_itens set produto_id = v_de.id where produto_id = v_or.id;
  delete from deusede.produtos where id = v_or.id;
  -- o original fica com o código e o custo do repetido, se não tinha
  update deusede.produtos set
    codigo = coalesce(codigo, case when v_or.codigo is not null and not exists (select 1 from deusede.produtos x where x.codigo = v_or.codigo) then v_or.codigo end),
    custo_referencia = coalesce(custo_referencia, v_or.custo_referencia),
    updated_at = now()
  where id = v_de.id;
  perform set_config('deusede.juntando_produtos', '', true);

  return jsonb_build_object('destino', v_de.nome, 'origem', v_or.nome, 'movimentos', v_mov, 'notas', v_notas, 'vendas', v_vendas, 'pedidos', v_ped);
end $$;

grant execute on function deusede.custo_atual(uuid), deusede.saldo_combo(uuid), deusede.listar_combos(jsonb), deusede.salvar_combo(jsonb),
  deusede.listar_descontos_automaticos(jsonb), deusede.salvar_desconto_automatico(jsonb), deusede.excluir_desconto_automatico(jsonb) to authenticated;
revoke execute on function deusede.custo_atual(uuid), deusede.saldo_combo(uuid), deusede.listar_combos(jsonb), deusede.salvar_combo(jsonb),
  deusede.listar_descontos_automaticos(jsonb), deusede.salvar_desconto_automatico(jsonb), deusede.excluir_desconto_automatico(jsonb),
  deusede.categoria_combo() from anon, public;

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
