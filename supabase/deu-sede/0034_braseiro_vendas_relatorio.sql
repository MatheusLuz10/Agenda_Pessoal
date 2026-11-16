-- =====================================================================
-- DEU SEDE! — Migração 0034: BRASEIRO — gerenciar vendas e relatório completo.
--
--   * braseiro_listar_vendas(p {de, ate}): as comandas do período (datas de
--     Brasília) com os itens (o combo com o que foi escolhido), as bebidas
--     vendidas junto na DEU SEDE!, custo, quem vendeu, cancelamento e as
--     trocas de forma de pagamento.
--   * braseiro_alterar_pagamento(p {id, forma_pagamento}): corrige a forma de
--     pagamento de uma comanda (e das bebidas dela na DEU SEDE!). A troca
--     fica anotada na comanda (braseiro_vendas.alteracoes).
--   * braseiro_relatorio(p {de, ate}): resumo (vendas, custo, lucro, gastos,
--     desperdício, bebidas), por dia, por forma de pagamento, por horário,
--     por dia da semana, por item, por formato, por categoria, bebidas por
--     produto e gastos por categoria.
--
-- Tudo só para administrador ou comprador.
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0033. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.braseiro_vendas add column if not exists alteracoes jsonb not null default '[]';

-- período pedido (de/até, no máximo 1 ano); sem datas = hoje
create or replace function deusede.braseiro_periodo(p jsonb, out de date, out ate date)
language plpgsql stable set search_path = deusede as $$
begin
  de := coalesce(nullif(p ->> 'de', '')::date, current_date);
  ate := coalesce(nullif(p ->> 'ate', '')::date, de);
  if ate < de then raise exception 'A data final vem antes da inicial.'; end if;
  if ate - de > 366 then raise exception 'Escolha um período de até 1 ano.'; end if;
end $$;

-- custo de uma comanda: insumos baixados na venda + bebidas antigas ligadas
-- ao estoque da DEU SEDE! (mesma chave; cardápio de antes da 0031)
create or replace function deusede.braseiro_custo_venda(v_id uuid, v_chave uuid)
returns numeric language sql stable set search_path = deusede as $$
  select coalesce((select sum((-m.quantidade) * m.custo_unitario) from deusede.braseiro_movimentos m
                    where m.venda_id = v_id and m.tipo = 'venda'), 0)
       + coalesce((select sum(vi.custo_unitario * vi.quantidade_unidades) from deusede.vendas dv
                    join deusede.venda_itens vi on vi.venda_id = dv.id where dv.chave_idempotencia = v_chave), 0)
$$;

-- ---------- Vendas do período (gerenciar)
create or replace function deusede.braseiro_listar_vendas(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_de date; v_ate date;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso', true, 'itens', '[]'::jsonb); end if;
  select x.de, x.ate into v_de, v_ate from deusede.braseiro_periodo(p) x;
  return jsonb_build_object('de', v_de, 'ate', v_ate, 'itens', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.criada_em desc) from (
      select v.id, v.numero, v.total, v.forma_pagamento, v.status, v.criada_em, v.cancelada_em,
        v.motivo_cancelamento, v.alteracoes,
        coalesce(pf.nome, '') as vendedor,
        deusede.braseiro_custo_venda(v.id, v.chave_idempotencia) as custo,
        coalesce((select jsonb_agg(jsonb_build_object(
            'id', i.id, 'nome', i.nome, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
            'subtotal', i.subtotal, 'formato', i.formato,
            'combo', coalesce((select jsonb_agg(jsonb_build_object('nome', c.nome, 'quantidade', c.quantidade) order by c.nome)
                                 from deusede.braseiro_venda_itens c where c.combo_item_id = i.id), '[]'::jsonb))
          order by i.nome)
          from deusede.braseiro_venda_itens i where i.venda_id = v.id and i.combo_item_id is null), '[]'::jsonb) as itens,
        (select jsonb_build_object(
            'id', b.id, 'numero_formatado', deusede.formatar_numero('VEN', b.numero), 'total', b.total,
            'status', b.status, 'custo', coalesce(b.custo_total, 0),
            'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', bi.produto_nome, 'quantidade', bi.quantidade_unidades,
                                 'subtotal', bi.subtotal) order by bi.produto_nome)
                               from deusede.venda_itens bi where bi.venda_id = b.id), '[]'::jsonb))
          from deusede.vendas b where b.id = v.venda_bebidas_id) as bebidas
      from deusede.braseiro_vendas v
      left join deusede.perfis pf on pf.id = v.criada_por
      where v.criada_em >= v_de::timestamp at time zone 'America/Sao_Paulo'
        and v.criada_em < (v_ate + 1)::timestamp at time zone 'America/Sao_Paulo'
      order by v.criada_em desc
      limit 1000
    ) x), '[]'::jsonb));
end $$;

-- ---------- Trocar a forma de pagamento de uma comanda
create or replace function deusede.braseiro_alterar_pagamento(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_venda deusede.braseiro_vendas; v_forma text := deusede.txt(p, 'forma_pagamento');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera vendas do Braseiro.'; end if;
  if v_forma is null or v_forma not in ('dinheiro', 'pix', 'debito', 'credito', 'outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;
  select * into v_venda from deusede.braseiro_vendas where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Venda do Braseiro não encontrada.'; end if;
  if v_venda.status = 'cancelada' then raise exception 'Comanda cancelada não muda a forma de pagamento.'; end if;
  if v_venda.forma_pagamento = v_forma then return to_jsonb(v_venda); end if;
  -- as bebidas vendidas com a comanda foram pagas juntas
  update deusede.vendas set forma_pagamento = v_forma
   where status = 'concluida'
     and (id = v_venda.venda_bebidas_id or chave_idempotencia = v_venda.chave_idempotencia);
  update deusede.braseiro_vendas
     set forma_pagamento = v_forma,
         alteracoes = alteracoes || jsonb_build_array(jsonb_build_object(
           'em', now(), 'de', v_venda.forma_pagamento, 'para', v_forma,
           'por', coalesce((select nome from deusede.perfis where id = auth.uid()), '')))
   where id = v_venda.id
  returning * into v_venda;
  return to_jsonb(v_venda);
end $$;

-- ---------- Relatório completo do período
create or replace function deusede.braseiro_relatorio(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_de date; v_ate date; v_ini timestamptz; v_fim timestamptz; v_r jsonb;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso', true); end if;
  select x.de, x.ate into v_de, v_ate from deusede.braseiro_periodo(p) x;
  v_ini := v_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (v_ate + 1)::timestamp at time zone 'America/Sao_Paulo';

  with
  vs as (
    select v.id, v.total, v.forma_pagamento, v.status,
      (v.criada_em at time zone 'America/Sao_Paulo') as local,
      deusede.braseiro_custo_venda(v.id, v.chave_idempotencia) as custo
    from deusede.braseiro_vendas v where v.criada_em >= v_ini and v.criada_em < v_fim
  ),
  ok as (select * from vs where status = 'concluida'),
  linhas as (
    select i.item_id, i.quantidade, i.subtotal, i.formato, i.combo_item_id,
      coalesce(bi.categoria, case when i.formato is not null then 'espetinhos' else 'outros' end) as categoria,
      coalesce(bi.nome, regexp_replace(regexp_replace(i.nome, ' \(combo\)$', ''), ' · .*$', '')) as nome
    from deusede.braseiro_venda_itens i
    join ok on ok.id = i.venda_id
    left join deusede.braseiro_itens bi on bi.id = i.item_id
  ),
  -- bebidas vendidas no churrasquinho (vão para a DEU SEDE!)
  beb as (
    select b.id, b.total, b.custo_total from deusede.vendas b
    where b.status = 'concluida' and b.created_at >= v_ini and b.created_at < v_fim
      and b.observacoes like 'Vendida no churrasquinho (Braseiro)%'
  ),
  mov as (
    select m.tipo, sum((-m.quantidade) * m.custo_unitario) as valor from deusede.braseiro_movimentos m
    where m.tipo in ('desperdicio', 'consumo_proprio') and m.criado_em >= v_ini and m.criado_em < v_fim
    group by m.tipo
  ),
  gas as (
    select g.categoria, sum(g.valor) as total, count(*) as quantidade from deusede.braseiro_gastos_operacionais g
    where g.ocorrido_em >= v_ini and g.ocorrido_em < v_fim group by g.categoria
  ),
  res as (
    select
      coalesce((select sum(total) from ok), 0) as total,
      (select count(*) from ok) as comandas,
      coalesce((select round(avg(total), 2) from ok), 0) as ticket_medio,
      coalesce((select sum(custo) from ok), 0) as custo,
      (select count(*) from vs where status = 'cancelada') as canceladas,
      coalesce((select sum(total) from vs where status = 'cancelada'), 0) as total_cancelado,
      coalesce((select sum(quantidade) from linhas where categoria = 'espetinhos'), 0) as espetos,
      coalesce((select sum(total) from beb), 0) as bebidas_total,
      coalesce((select sum(coalesce(custo_total, 0)) from beb), 0) as bebidas_custo,
      (select count(*) from beb) as bebidas_vendas,
      coalesce((select valor from mov where tipo = 'desperdicio'), 0) as desperdicio,
      coalesce((select valor from mov where tipo = 'consumo_proprio'), 0) as consumo_proprio,
      coalesce((select sum(total) from gas), 0) as gastos,
      coalesce((select sum(valor_total) from deusede.braseiro_compras where comprado_em >= v_ini and comprado_em < v_fim), 0) as compras
  )
  select jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'resumo', (select to_jsonb(r) || jsonb_build_object(
        'lucro_bruto', round(r.total - r.custo, 2),
        'lucro', round(r.total - r.custo - r.desperdicio - r.consumo_proprio - r.gastos, 2)) from res r),
    'por_dia', (select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'comandas', coalesce(x.comandas, 0),
                  'total', coalesce(x.total, 0), 'custo', coalesce(x.custo, 0)) order by d.dia), '[]'::jsonb)
                from (select generate_series(v_de, v_ate, interval '1 day')::date as dia) d
                left join (select local::date as dia, count(*) as comandas, sum(total) as total, sum(custo) as custo
                           from ok group by local::date) x on x.dia = d.dia),
    'por_forma', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total desc), '[]'::jsonb) from (
                   select forma_pagamento as forma, count(*) as comandas, sum(total) as total from ok group by forma_pagamento) x),
    'por_hora', (select coalesce(jsonb_agg(to_jsonb(x) order by x.hora), '[]'::jsonb) from (
                  select extract(hour from local)::int as hora, count(*) as comandas, sum(total) as total from ok
                  group by extract(hour from local)::int) x),
    'por_dia_semana', (select coalesce(jsonb_agg(to_jsonb(x) order by x.dia_semana), '[]'::jsonb) from (
                  select extract(isodow from local)::int as dia_semana, count(*) as comandas, sum(total) as total,
                    count(distinct local::date) as dias from ok
                  group by extract(isodow from local)::int) x),
    'por_item', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receita desc, x.quantidade desc, x.nome), '[]'::jsonb) from (
                  select max(nome) as nome, max(categoria) as categoria,
                    coalesce(sum(quantidade) filter (where combo_item_id is null), 0) as quantidade,
                    coalesce(sum(quantidade) filter (where combo_item_id is not null), 0) as em_combos,
                    sum(subtotal) as receita
                  from linhas group by coalesce(item_id::text, nome)) x),
    'por_formato', (select coalesce(jsonb_agg(to_jsonb(x) order by x.ordem), '[]'::jsonb) from (
                  select l.formato, coalesce(f.nome, l.formato) as nome, coalesce(f.ordem, 99) as ordem,
                    coalesce(sum(l.quantidade) filter (where l.combo_item_id is null), 0) as quantidade,
                    coalesce(sum(l.quantidade) filter (where l.combo_item_id is not null), 0) as em_combos,
                    sum(l.subtotal) as receita
                  from linhas l left join deusede.braseiro_formatos f on f.codigo = l.formato
                  where l.formato is not null group by l.formato, f.nome, f.ordem) x),
    'por_categoria', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receita desc), '[]'::jsonb) from (
                  select categoria, coalesce(sum(quantidade) filter (where combo_item_id is null), 0) as quantidade,
                    sum(subtotal) as receita from linhas group by categoria) x),
    'bebidas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.total desc), '[]'::jsonb) from (
                  select bi.produto_nome as nome, sum(bi.quantidade_unidades) as unidades, sum(bi.subtotal) as total
                  from deusede.venda_itens bi join beb on beb.id = bi.venda_id group by bi.produto_nome) x),
    'gastos', (select coalesce(jsonb_agg(to_jsonb(g) order by g.total desc), '[]'::jsonb) from gas g)
  ) into v_r;
  return v_r;
end $$;

grant execute on function deusede.braseiro_listar_vendas(jsonb), deusede.braseiro_alterar_pagamento(jsonb),
  deusede.braseiro_relatorio(jsonb) to authenticated;
revoke all on function deusede.braseiro_listar_vendas(jsonb), deusede.braseiro_alterar_pagamento(jsonb),
  deusede.braseiro_relatorio(jsonb) from anon;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'deusede' and p.proname like 'braseiro_%' and p.prokind = 'f'
  loop execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo'); end loop;
end $$;
