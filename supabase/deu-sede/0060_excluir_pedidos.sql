-- =====================================================================
-- DEU SEDE! — Migração 0060: LIMPAR PEDIDOS (excluir de vez).
--
-- Para quem só lança por nota: pedidos que sobraram (testes, pedidos
-- montados e não usados, "compra avulsa" de notas) podem ser apagados.
-- excluir_pedidos(p { ids }) apaga cada pedido SEM recebimento lançado:
--   * itens, histórico do pedido e preços registrados por ele;
--   * a conta a pagar dele (parcelas e lançamentos antigos no caixa);
--   * se era a "compra avulsa" de uma nota, a nota continua (só deixa de
--     contar no Total comprado).
-- Pedido com recebimento fica de fora (o recebimento mexeu no estoque),
-- com o motivo. Só administrador/comprador. Fica nos Registros.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0059. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.contas_sem_exclusao()
returns trigger language plpgsql as $$
begin
  -- só dentro de excluir_pedidos (security definer), na mesma transação
  if current_setting('deusede.excluindo_pedido', true) = txid_current()::text
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  raise exception 'Contas a pagar não podem ser apagadas: cancele a conta (com motivo).';
end $$;

create or replace function deusede.caixa_imutavel()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('deusede.excluindo_venda', true) = txid_current()::text
                           or current_setting('deusede.excluindo_pedido', true) = txid_current()::text)
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  raise exception 'Lançamentos do caixa não podem ser alterados nem apagados. Faça um lançamento de correção.';
end $$;

-- a trava dos pedidos (igual à 0041) deixa apagar só dentro da limpeza
create or replace function deusede.tg_pedidos_regras()
returns trigger language plpgsql security definer set search_path = deusede
set timezone to 'America/Sao_Paulo' as $$
begin
  if tg_op = 'DELETE' then
    -- limpar pedidos (0060): só dentro da função, na mesma transação
    if current_setting('deusede.excluindo_pedido', true) = txid_current()::text then
      return old;
    end if;
    if old.nota_entrada_id is not null
       and current_setting('deusede.removendo_compra_avulsa', true) = old.id::text then
      return old;
    end if;
    raise exception 'Pedidos não podem ser excluídos. Use o cancelamento com justificativa.';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'em_elaboracao' then
      raise exception 'Um pedido novo começa em elaboração.';
    end if;
    insert into deusede.eventos (entidade, entidade_id, acao, status_novo)
    values ('pedido', new.id, 'criado', new.status);
    return new;
  end if;

  -- só o nome mudou (renomear, 0041): vale em qualquer situação, até
  -- concluído ou cancelado; o código e o resto do pedido não mudam
  if (to_jsonb(new) - 'nome' - 'updated_at') = (to_jsonb(old) - 'nome' - 'updated_at') then
    return new;
  end if;

  if old.status in ('recebido', 'cancelado') then
    raise exception 'Pedido % está % e não pode mais ser alterado.', deusede.formatar_numero('PED', old.numero), old.status;
  end if;

  if (new.numero, new.lote_id, new.fornecedor_id, new.nota_entrada_id, new.created_at, new.created_by)
     is distinct from (old.numero, old.lote_id, old.fornecedor_id, old.nota_entrada_id, old.created_at, old.created_by) then
    raise exception 'Número, lote, fornecedor, nota de origem e criação do pedido não podem ser alterados.';
  end if;

  if not deusede.pedido_editavel(old.status) and (
    new.data_pedido, new.condicao_pagamento, new.frete, new.desconto_geral, new.fornecedor_nome, new.fornecedor_whatsapp
  ) is distinct from (
    old.data_pedido, old.condicao_pagamento, old.frete, old.desconto_geral, old.fornecedor_nome, old.fornecedor_whatsapp
  ) then
    raise exception 'Pedido % já aprovado: valores e condições não podem mais ser alterados.', deusede.formatar_numero('PED', old.numero);
  end if;

  if new.status <> old.status then
    if not (old.status = 'em_elaboracao' and new.status = 'recebido' and old.nota_entrada_id is not null)
       and not deusede.pedido_transicao_valida(old.status, new.status) then
      raise exception 'Mudança de status do pedido não permitida: % → %.', old.status, new.status;
    end if;
    if new.status in ('aguardando_aprovacao', 'aprovado', 'recebido')
       and not exists (select 1 from deusede.pedido_itens where pedido_id = new.id) then
      raise exception 'O pedido precisa ter ao menos um item.';
    end if;
    if new.status = 'cancelado' and length(trim(coalesce(new.motivo_cancelamento, ''))) < 5 then
      raise exception 'Informe o motivo do cancelamento.';
    end if;
    if new.status in ('parcialmente_recebido', 'recebido') and new.nota_entrada_id is null and not exists (
      select 1 from deusede.recebimentos where pedido_id = new.id and cancelado_em is null
    ) then
      raise exception 'Registre o recebimento antes de marcar o pedido como recebido.';
    end if;
    if new.status = 'enviado' then new.enviado_em := coalesce(new.enviado_em, now()); end if;
    if new.status = 'recebido' then new.concluido_em := now(); end if;
    if new.status = 'cancelado' then new.cancelado_em := now(); end if;
    insert into deusede.eventos (entidade, entidade_id, acao, status_anterior, status_novo, detalhe)
    values ('pedido', new.id, 'status_alterado', old.status, new.status,
            case when new.nota_entrada_id is not null then 'Compra avulsa marcada na nota.'
                 when new.status = 'cancelado' then new.motivo_cancelamento end);
  end if;
  return new;
end $$;

-- p: { ids: [uuid] } -> { excluidos: [numero], bloqueados: [{ numero, motivo }] }
create or replace function deusede.excluir_pedidos(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid; v_ped deusede.pedidos; v_num text;
  v_excluidos text[] := '{}';
  v_bloqueados jsonb := '[]';
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador exclui pedidos.'; end if;
  if jsonb_typeof(p -> 'ids') is distinct from 'array' or jsonb_array_length(p -> 'ids') = 0 then
    raise exception 'Escolha ao menos um pedido.';
  end if;
  for v_id in select distinct x::uuid from jsonb_array_elements_text(p -> 'ids') x loop
    select * into v_ped from deusede.pedidos where id = v_id for update;
    if not found then continue; end if;
    v_num := deusede.formatar_numero('PED', v_ped.numero);
    if exists (select 1 from deusede.recebimentos where pedido_id = v_ped.id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('numero', v_num, 'motivo', 'tem recebimento lançado (mexeu no estoque)');
      continue;
    end if;

    perform set_config('deusede.excluindo_pedido', txid_current()::text, true);
    perform set_config('deusede.excluindo_produto', 'on', true);          -- histórico e eventos (registros permanentes)
    perform set_config('deusede.removendo_compra_avulsa', v_ped.id::text, true);  -- travas de pedido e itens
    delete from deusede.caixa_movimentos m using deusede.contas_pagar_parcelas pa, deusede.contas_pagar c
     where m.parcela_id = pa.id and pa.conta_id = c.id and c.pedido_id = v_ped.id;
    delete from deusede.contas_pagar_parcelas pa using deusede.contas_pagar c where pa.conta_id = c.id and c.pedido_id = v_ped.id;
    delete from deusede.contas_pagar where pedido_id = v_ped.id;
    delete from deusede.historico_precos h using deusede.pedido_itens i where h.pedido_item_id = i.id and i.pedido_id = v_ped.id;
    delete from deusede.eventos where entidade = 'pedido' and entidade_id = v_ped.id;
    delete from deusede.pedido_itens where pedido_id = v_ped.id;
    delete from deusede.pedidos where id = v_ped.id;
    perform set_config('deusede.removendo_compra_avulsa', '', true);
    perform set_config('deusede.excluindo_produto', 'off', true);
    perform set_config('deusede.excluindo_pedido', '', true);
    v_excluidos := v_excluidos || v_num;
  end loop;
  return jsonb_build_object('excluidos', to_jsonb(v_excluidos), 'bloqueados', v_bloqueados);
end $$;

grant execute on function deusede.excluir_pedidos(jsonb) to authenticated;
revoke execute on function deusede.excluir_pedidos(jsonb) from anon, public;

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
