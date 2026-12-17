-- =====================================================================
-- 0093: SAÚDE FINANCEIRA (DEU SEDE! → Saúde financeira).
-- Uma função só de LEITURA que junta os números para os gráficos e o
-- relatório: vendas por dia e por mês, lucro bruto e margem, formas de
-- pagamento, horários, produtos que mais dão lucro, entradas e saídas do
-- caixa, contas a pagar dos próximos meses e estoque parado.
-- NÃO GRAVA NADA. Rodar depois da 0090. Pode rodar de novo.
-- =====================================================================

-- p: { dias } (padrão 30): período dos gráficos de dia, produtos e horários
create or replace function deusede.saude_financeira(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 30), 7), 180);
  v_ini date := current_date - (v_dias - 1);
  v_mes date := date_trunc('month', current_date)::date;
  v_dia_mes int := extract(day from current_date)::int;
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não vê o financeiro.'; end if;
  return jsonb_build_object(
    'hoje', current_date,
    'dias', v_dias,

    -- este mês x o mesmo pedaço do mês passado (dia 1 até hoje)
    'mes_atual', (select jsonb_build_object('vendas', count(*), 'faturamento', coalesce(sum(total), 0),
                    'custo', coalesce(sum(custo_total), 0), 'fretes', coalesce(sum(taxa_entrega), 0))
                    from vendas where status = 'concluida' and created_at::date >= v_mes),
    'mes_anterior_ate_hoje', (select jsonb_build_object('vendas', count(*), 'faturamento', coalesce(sum(total), 0),
                    'custo', coalesce(sum(custo_total), 0))
                    from vendas where status = 'concluida'
                     and created_at::date >= (v_mes - interval '1 month')::date
                     and created_at::date < least((v_mes - interval '1 month')::date + v_dia_mes, v_mes)),

    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', d.dia, 'faturamento', coalesce(x.fat, 0), 'lucro', coalesce(x.lucro, 0), 'vendas', coalesce(x.n, 0)) order by d.dia)
        from generate_series(v_ini, current_date, interval '1 day') as d(dia)
        left join (select created_at::date dia, sum(total) fat, sum(total - custo_total) lucro, count(*) n
                     from vendas where status = 'concluida' and created_at::date >= v_ini group by 1) x on x.dia = d.dia::date), '[]'::jsonb),

    'por_mes', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'faturamento', fat, 'custo', custo, 'lucro', fat - custo, 'vendas', n) order by mes)
        from (select to_char(date_trunc('month', created_at), 'YYYY-MM') mes, sum(total) fat, sum(custo_total) custo, count(*) n
                from vendas where status = 'concluida' and created_at >= (v_mes - interval '11 months') group by 1) m), '[]'::jsonb),

    'pagamentos', coalesce((select jsonb_agg(jsonb_build_object('forma', forma_pagamento, 'valor', v, 'vendas', n) order by v desc)
        from (select forma_pagamento, sum(total) v, count(*) n from vendas
               where status = 'concluida' and created_at::date >= v_ini group by 1) f), '[]'::jsonb),

    'por_hora', coalesce((select jsonb_agg(jsonb_build_object('hora', h, 'faturamento', v, 'vendas', n) order by h)
        from (select extract(hour from created_at)::int h, sum(total) v, count(*) n from vendas
               where status = 'concluida' and created_at::date >= v_ini group by 1) x), '[]'::jsonb),

    'por_dia_semana', coalesce((select jsonb_agg(jsonb_build_object('dia', d, 'faturamento', v, 'dias', q) order by d)
        from (select extract(isodow from created_at)::int d, sum(total) v, count(distinct created_at::date) q from vendas
               where status = 'concluida' and created_at::date >= v_ini group by 1) x), '[]'::jsonb),

    -- produtos: lucro = venda - custo da unidade × unidades vendidas
    'produtos', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'faturamento', fat, 'lucro', lucro, 'unidades', un, 'sem_custo', sem_custo) order by lucro desc)
        from (select vi.produto_nome nome, sum(vi.subtotal) fat,
                     sum(vi.subtotal - coalesce(vi.custo_unitario, 0) * vi.quantidade_unidades) lucro,
                     sum(vi.quantidade_unidades) un,
                     bool_or(coalesce(vi.custo_unitario, 0) = 0 and vi.subtotal > 0) sem_custo
                from venda_itens vi join vendas v on v.id = vi.venda_id
               where v.status = 'concluida' and v.created_at::date >= v_ini
               group by 1 order by 3 desc limit 12) x), '[]'::jsonb),
    'faturamento_sem_custo', (select coalesce(sum(vi.subtotal), 0) from venda_itens vi join vendas v on v.id = vi.venda_id
               where v.status = 'concluida' and v.created_at::date >= v_ini and coalesce(vi.custo_unitario, 0) = 0 and vi.subtotal > 0),

    -- caixa por mês: o que entrou e o que saiu (compras, gastos, retiradas)
    'caixa_mes', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'entradas', e, 'saidas', s) order by mes)
        from (select to_char(date_trunc('month', data), 'YYYY-MM') mes,
                     sum(valor) filter (where valor > 0) e, -sum(valor) filter (where valor < 0) s
                from caixa_movimentos where data >= (v_mes - interval '5 months') group by 1) c), '[]'::jsonb),
    'saidas_mes', coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'valor', v) order by v desc)
        from (select case when descricao ilike 'Compra de mercadoria%' then 'Compra de mercadoria'
                          when origem = 'parcela' or parcela_id is not null then 'Contas pagas'
                          when origem = 'estorno_venda' then 'Vendas estornadas'
                          else 'Outras saídas' end tipo, -sum(valor) v
                from caixa_movimentos where valor < 0 and data >= v_mes group by 1) s), '[]'::jsonb),

    -- contas a pagar em aberto, por mês de vencimento (próximos 6 meses)
    'contas_mes', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'valor', v, 'parcelas', n) order by mes)
        from (select to_char(date_trunc('month', pa.vencimento), 'YYYY-MM') mes, sum(pa.valor) v, count(*) n
                from contas_pagar_parcelas pa join contas_pagar c on c.id = pa.conta_id
               where pa.status = 'aberta' and c.status <> 'cancelada'
                 and pa.vencimento < (v_mes + interval '6 months') group by 1) x), '[]'::jsonb),
    'contas_vencidas', (select coalesce(sum(pa.valor), 0) from contas_pagar_parcelas pa join contas_pagar c on c.id = pa.conta_id
               where pa.status = 'aberta' and c.status <> 'cancelada' and pa.vencimento < current_date),

    -- estoque (custo): total e o que está parado há 20 dias ou mais
    'estoque', (select jsonb_build_object(
        'valor', coalesce(sum(valor_estimado), 0),
        'parado_valor', coalesce(sum(valor_estimado) filter (where ultima_movimentacao < now() - interval '20 days'), 0),
        'parados', coalesce((select jsonb_agg(jsonb_build_object('nome', produto_nome, 'valor', round(valor_estimado, 2)) order by valor_estimado desc)
              from (select produto_nome, valor_estimado from vw_estoque
                     where ativo and saldo_unidades > 0 and valor_estimado > 0 and ultima_movimentacao < now() - interval '20 days'
                     order by valor_estimado desc limit 8) y), '[]'::jsonb))
      from vw_estoque where ativo and saldo_unidades > 0)
  );
end $$;
alter function deusede.saude_financeira(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.saude_financeira(jsonb) from public, anon;
grant execute on function deusede.saude_financeira(jsonb) to authenticated;
