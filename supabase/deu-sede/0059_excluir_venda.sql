-- =====================================================================
-- DEU SEDE! — Migração 0059: EXCLUIR VENDA DO PDV.
--
-- Antes a venda só podia ser cancelada (ficava guardada como cancelada).
-- excluir_venda(p { id }) apaga a venda de vez:
--   * devolve ao estoque o que ela tirou (apaga a saída da venda e, se ela
--     já estava cancelada, também o estorno — o saldo fica como se a venda
--     nunca tivesse existido);
--   * tira a venda do caixa (e o estorno, se cancelada) e dos relatórios;
--   * se era a parte das bebidas de uma comanda do Braseiro, a comanda
--     fica sem essa ligação.
-- Só administrador/comprador. Os registros permanentes continuam
-- protegidos para qualquer outro acesso. Fica nos Registros.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0049. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.tg_vendas_sem_exclusao()
returns trigger language plpgsql as $$
begin
  -- só dentro de excluir_venda (security definer), na mesma transação
  if current_setting('deusede.excluindo_venda', true) = txid_current()::text
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  raise exception 'Vendas não podem ser excluídas. Cancele com justificativa.';
end $$;

create or replace function deusede.caixa_imutavel()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('deusede.excluindo_venda', true) = txid_current()::text
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  raise exception 'Lançamentos do caixa não podem ser alterados nem apagados. Faça um lançamento de correção.';
end $$;

-- p: { id } -> { numero_formatado, total }
create or replace function deusede.excluir_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.vendas;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador exclui vendas.'; end if;
  select * into v from deusede.vendas where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Venda não encontrada.'; end if;

  perform set_config('deusede.excluindo_venda', txid_current()::text, true);
  perform set_config('deusede.excluindo_produto', 'on', true);  -- libera estoque e itens (registros permanentes)
  if to_regclass('deusede.braseiro_vendas') is not null then
    update deusede.braseiro_vendas set venda_bebidas_id = null where venda_bebidas_id = v.id;
  end if;
  delete from deusede.caixa_movimentos where venda_id = v.id;
  delete from deusede.estoque_movimentos m using deusede.venda_itens i where m.venda_item_id = i.id and i.venda_id = v.id;
  delete from deusede.venda_itens where venda_id = v.id;
  delete from deusede.vendas where id = v.id;
  perform set_config('deusede.excluindo_produto', 'off', true);
  perform set_config('deusede.excluindo_venda', '', true);
  return jsonb_build_object('numero_formatado', deusede.formatar_numero('VEN', v.numero), 'total', v.total, 'status', v.status);
end $$;

grant execute on function deusede.excluir_venda(jsonb) to authenticated;
revoke execute on function deusede.excluir_venda(jsonb) from anon, public;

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
