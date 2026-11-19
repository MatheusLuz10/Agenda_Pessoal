-- =====================================================================
-- DEU SEDE! — Migração 0050: CONTAS A PAGAR FORA DO CAIXA.
--
-- O "Saldo do caixa" passa a ser SÓ o que entra pelo PDV (vendas menos
-- cancelamentos). Contas a pagar é só para gerenciar as contas:
--   * pagar, desfazer o pagamento e cancelar conta não mexem no caixa;
--   * o saldo e o extrato do caixa deixam de contar os pagamentos de conta
--     já feitos, os estornos e os movimentos manuais (troco inicial,
--     entradas e retiradas) — ficam guardados, mas fora da conta.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0016. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.saldo_caixa()
returns numeric language sql stable as $$
  select coalesce(sum(valor), 0) from deusede.caixa_movimentos
   where origem in ('venda', 'estorno_venda')
$$;

create or replace function deusede.caixa(p jsonb default '{}')
returns jsonb language plpgsql stable as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, current_date - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'saldo', deusede.saldo_caixa(),
    'saldo_anterior', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data < v_de and m.origem in ('venda', 'estorno_venda')), 0),
    'entradas', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor > 0 and m.origem in ('venda', 'estorno_venda')), 0),
    'saidas', coalesce((select -sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor < 0 and m.origem in ('venda', 'estorno_venda')), 0),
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
               where m.origem in ('venda', 'estorno_venda')
               group by m.data,
                        case when m.origem in ('venda', 'estorno_venda') then 'vendas' else m.origem end,
                        case when m.origem in ('venda', 'estorno_venda') then 'Vendas do PDV' else m.descricao end,
                        case when m.origem in ('venda', 'estorno_venda') then 0 else m.id end
            ) a
        ) g
       where g.data between v_de and v_ate), '[]')
  );
end $$;

create or replace function deusede.pagar_parcela_interno(p_parcela uuid, p_data date)
returns void language plpgsql security definer set search_path = deusede as $$
declare
  v_par deusede.contas_pagar_parcelas;
  v_conta deusede.contas_pagar;
  v_qtd integer;
begin
  select * into v_par from deusede.contas_pagar_parcelas where id = p_parcela for update;
  if not found then raise exception 'Parcela não encontrada.'; end if;
  if v_par.status = 'paga' then raise exception 'Esta parcela já foi paga.'; end if;
  if v_par.status = 'cancelada' then raise exception 'Esta parcela é de uma conta cancelada.'; end if;
  select * into v_conta from deusede.contas_pagar where id = v_par.conta_id for update;
  select count(*) into v_qtd from deusede.contas_pagar_parcelas where conta_id = v_conta.id;
  update deusede.contas_pagar_parcelas set status = 'paga', paga_em = p_data where id = v_par.id;
  -- conta paga não mexe no saldo do caixa (0050)
  if not exists (select 1 from deusede.contas_pagar_parcelas where conta_id = v_conta.id and status = 'aberta') then
    update deusede.contas_pagar set status = 'paga' where id = v_conta.id;
  end if;
end $$;

create or replace function deusede.cancelar_conta_interno(p_conta uuid, p_motivo text)
returns void language plpgsql security definer set search_path = deusede as $$
declare
  v_conta deusede.contas_pagar;
begin
  select * into v_conta from deusede.contas_pagar where id = p_conta for update;
  if not found then raise exception 'Conta não encontrada.'; end if;
  if v_conta.status = 'cancelada' then return; end if;
  -- conta não mexe no caixa (0050): cancelar não devolve nada ao caixa
  update deusede.contas_pagar_parcelas set status = 'cancelada' where conta_id = v_conta.id;
  update deusede.contas_pagar set status = 'cancelada', cancelada_em = now(),
         motivo_cancelamento = coalesce(nullif(trim(p_motivo), ''), 'Cancelada')
   where id = v_conta.id;
end $$;

create or replace function deusede.estornar_parcela(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_par deusede.contas_pagar_parcelas;
  v_conta deusede.contas_pagar;
begin
  perform deusede.exigir_financeiro();
  select * into v_par from deusede.contas_pagar_parcelas where id = deusede.uid(p, 'parcela_id') for update;
  if not found then raise exception 'Parcela não encontrada.'; end if;
  if v_par.status <> 'paga' then raise exception 'Só dá para desfazer o pagamento de parcela paga.'; end if;
  select * into v_conta from deusede.contas_pagar where id = v_par.conta_id for update;
  update deusede.contas_pagar_parcelas set status = 'aberta', paga_em = null where id = v_par.id;
  update deusede.contas_pagar set status = 'aberta' where id = v_conta.id;
  return (select deusede.conta_pagar_json(c) from deusede.contas_pagar c where c.id = v_conta.id)
         || jsonb_build_object('saldo_caixa', deusede.saldo_caixa());
end $$;

revoke all on function deusede.pagar_parcela_interno(uuid, date) from public;
revoke all on function deusede.cancelar_conta_interno(uuid, text) from public;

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
