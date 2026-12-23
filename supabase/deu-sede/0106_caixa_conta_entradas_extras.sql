-- =====================================================================
-- 0106: O SALDO DO CAIXA PASSA A CONTAR AS ENTRADAS EXTRAS.
-- (Na nuvem tem o nome deusede_0102_caixa_conta_entradas_extras: foi
-- aplicada em 22/12 com o número 0102, que já era do cliente fiel.)
--
-- Pedido do dono (22/12): o saldo ficou negativo porque a entrada extra
-- de R$ 5.000 (dinheiro colocado no caixa, origem 'entrada_manual') não
-- entrava na conta. Desde a 0050 o saldo só somava vendas, cancelamentos
-- e saídas do PDV.
--
-- Agora também contam os movimentos manuais do caixa ('entrada_manual' e
-- 'saida_manual') lançados a partir de 13/12/2026 (horário de Belém).
-- Os dois manuais antigos (troco inicial de R$ 80 e o DAS de R$ 82,05,
-- de novembro) ficam de fora de propósito: em 12/12 o caixa foi acertado
-- com a contagem física e esse acerto já levou eles em conta. Contar de
-- novo mudaria o saldo conferido em -R$ 2,05.
-- Pagamentos de contas a pagar continuam fora do caixa, como na 0050.
--
-- Muda, sempre com a mesma regra:
--   * saldo_caixa(): o saldo do caixa;
--   * caixa(): saldo anterior, entradas, saídas e a lista com o saldo
--     depois de cada movimento;
--   * caixa_contas_do_dia(): o fechamento do dia mostra as entradas extras
--     (dinheiro / PIX), só para informação, como as saídas.
--
-- NÃO MUDA: nenhum lançamento, valor, venda, preço ou fechamento salvo.
-- Rodar depois da 0076 e da 0105. Pode rodar de novo (idempotente).
-- =====================================================================

-- Regra única: este movimento entra no saldo do caixa?
create or replace function deusede.caixa_conta_no_saldo(p_origem text, p_criado timestamptz)
returns boolean language sql immutable as $$
  select p_origem in ('venda', 'estorno_venda', 'saida_pdv')
      or (p_origem in ('entrada_manual', 'saida_manual')
          and p_criado >= timestamptz '2026-12-13 00:00:00-03')
$$;

create or replace function deusede.saldo_caixa()
returns numeric language sql stable as $$
  select coalesce(sum(valor), 0) - deusede.credito_a_receber()
    from deusede.caixa_movimentos m
   where deusede.caixa_conta_no_saldo(m.origem, m.created_at)
$$;

create or replace function deusede.caixa(p jsonb default '{}')
returns jsonb language plpgsql stable set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, current_date - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'saldo', deusede.saldo_caixa(),
    'saldo_anterior', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data < v_de and deusede.caixa_conta_no_saldo(m.origem, m.created_at)), 0),
    'entradas', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor > 0 and deusede.caixa_conta_no_saldo(m.origem, m.created_at)), 0),
    'saidas', coalesce((select -sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor < 0 and deusede.caixa_conta_no_saldo(m.origem, m.created_at)), 0),
    'movimentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'data', g.data, 'origem', g.origem, 'descricao', g.descricao, 'valor', g.valor,
               'quantidade', g.qtd, 'saldo_apos', g.saldo_apos) order by g.data desc, g.ordem desc)
        from (
          select a.*, sum(a.valor) over (order by a.data, a.ordem) as saldo_apos
            from (
              select m.data,
                     case when m.origem in ('venda', 'estorno_venda') then 'vendas' else m.origem end as origem,
                     case when m.origem in ('venda', 'estorno_venda') then 'Vendas do PDV' else m.descricao end as descricao,
                     sum(m.valor) as valor,
                     count(*) as qtd,
                     min(m.id) as ordem
                from deusede.caixa_movimentos m
               where deusede.caixa_conta_no_saldo(m.origem, m.created_at)
               group by m.data,
                        case when m.origem in ('venda', 'estorno_venda') then 'vendas' else m.origem end,
                        case when m.origem in ('venda', 'estorno_venda') then 'Vendas do PDV' else m.descricao end,
                        case when m.origem in ('venda', 'estorno_venda') then 0 else m.id end
            ) a
        ) g
       where g.data between v_de and v_ate), '[]')
  );
end $$;

-- Igual à 0076 + entradas extras do dia (e saídas manuais nas saídas).
create or replace function deusede.caixa_contas_do_dia(v_dia date)
returns jsonb language sql stable security definer set search_path = deusede as $$
  with v as (
    select v.id, v.status, v.total, v.created_at,
           coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))) as pags
      from deusede.vendas v
     where deusede.data_brasil(v.created_at) = v_dia
  ), pg as (
    select x ->> 'forma' as forma, sum((x ->> 'valor')::numeric) as valor
      from v, jsonb_array_elements(v.pags) x
     where v.status = 'concluida'
     group by 1
  ), s as (
    select m.valor, m.descricao from deusede.caixa_movimentos m
     where m.origem = 'saida_pdv' and m.valor < 0 and m.data = v_dia
       and not exists (select 1 from deusede.caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                         and e.descricao like 'Estorno da saída #' || m.id || ':%')
    union all
    select m.valor, m.descricao from deusede.caixa_movimentos m
     where m.origem = 'saida_manual' and m.data = v_dia and deusede.caixa_conta_no_saldo(m.origem, m.created_at)
  ), e as (
    select m.valor, m.descricao from deusede.caixa_movimentos m
     where m.origem = 'entrada_manual' and m.data = v_dia and deusede.caixa_conta_no_saldo(m.origem, m.created_at)
  )
  select jsonb_build_object(
    'dia', v_dia,
    'vendas_qtd', (select count(*) from v where status = 'concluida'),
    'vendas_total', coalesce((select sum(total) from v where status = 'concluida'), 0),
    'vendas_dinheiro', coalesce((select valor from pg where forma = 'dinheiro'), 0),
    'vendas_pix', coalesce((select valor from pg where forma = 'pix'), 0),
    'vendas_debito', coalesce((select valor from pg where forma = 'debito'), 0),
    'vendas_credito', coalesce((select valor from pg where forma = 'credito'), 0),
    'vendas_outro', coalesce((select sum(valor) from pg where forma not in ('dinheiro', 'pix', 'debito', 'credito')), 0),
    'canceladas_qtd', (select count(*) from v where status = 'cancelada'),
    'saidas_dinheiro', coalesce((select -sum(valor) from s where descricao ilike '%(Dinheiro)%'), 0),
    'saidas_pix', coalesce((select -sum(valor) from s where descricao ilike '%(PIX)%'), 0),
    'saidas_total', coalesce((select -sum(valor) from s), 0),
    'entradas_dinheiro', coalesce((select sum(valor) from e where descricao ilike '%(Dinheiro)%'), 0),
    'entradas_pix', coalesce((select sum(valor) from e where descricao ilike '%(PIX)%'), 0),
    'entradas_total', coalesce((select sum(valor) from e), 0),
    'ultima_venda_em', (select max(created_at) from v)
  )
$$;

revoke all on function deusede.caixa_contas_do_dia(date) from anon, authenticated, public;
