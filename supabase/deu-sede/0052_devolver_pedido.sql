-- =====================================================================
-- DEU SEDE! — Migração 0052: DEVOLVER PEDIDO PARA CORREÇÃO (recebimento).
--
-- No recebimento, o pedido que veio errado (produto, quantidade, preço)
-- pode voltar para "Em elaboração" para ser corrigido e enviado de novo —
-- ou cancelado em "Pedidos de compra".
-- devolver_pedido_correcao(p { id, motivo }):
--   * só pedido enviado/confirmado/em transporte, SEM recebimento lançado;
--   * volta para "Em elaboração" (sai da lista de recebimento);
--   * a conta a pagar do pedido é cancelada (ao reenviar, entra de novo);
--   * fica no histórico do pedido, com o motivo.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0041. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- a volta para "em elaboração" só é aceita dentro da função abaixo
create or replace function deusede.pedido_transicao_valida(de text, para text)
returns boolean language sql volatile as $$
  select (de, para) in (
    ('em_elaboracao', 'aguardando_aprovacao'), ('em_elaboracao', 'aprovado'), ('em_elaboracao', 'cancelado'),
    ('aguardando_aprovacao', 'em_elaboracao'), ('aguardando_aprovacao', 'aprovado'), ('aguardando_aprovacao', 'cancelado'),
    ('aprovado', 'enviado'), ('aprovado', 'cancelado'),
    ('enviado', 'confirmado'), ('enviado', 'em_transporte'), ('enviado', 'parcialmente_recebido'),
    ('enviado', 'recebido'), ('enviado', 'cancelado'),
    ('confirmado', 'em_transporte'), ('confirmado', 'parcialmente_recebido'), ('confirmado', 'recebido'),
    ('confirmado', 'cancelado'),
    ('em_transporte', 'parcialmente_recebido'), ('em_transporte', 'recebido'), ('em_transporte', 'cancelado'),
    ('parcialmente_recebido', 'recebido')
  )
  or (para = 'em_elaboracao' and de in ('enviado', 'confirmado', 'em_transporte')
      -- vale só dentro da mesma transação da devolução (o aviso leva o número dela)
      and current_setting('deusede.devolvendo_pedido', true) = txid_current()::text)
$$;

-- p: { id, motivo } -> { id, status }
create or replace function deusede.devolver_pedido_correcao(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_ped deusede.pedidos;
  v_motivo text := btrim(coalesce(deusede.txt(p, 'motivo'), ''));
  v_conta record;
begin
  perform deusede.exigir_pedido();
  if length(v_motivo) < 5 then raise exception 'Diga o que precisa ser corrigido (ao menos 5 letras).'; end if;
  select * into v_ped from deusede.pedidos where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if v_ped.status not in ('enviado', 'confirmado', 'em_transporte') then
    raise exception 'Só dá para devolver pedido enviado e ainda não recebido.';
  end if;
  if exists (select 1 from deusede.recebimentos where pedido_id = v_ped.id and cancelado_em is null) then
    raise exception 'Este pedido já tem recebimento lançado: não dá para devolver.';
  end if;

  for v_conta in select id from deusede.contas_pagar where pedido_id = v_ped.id and status <> 'cancelada' loop
    perform deusede.cancelar_conta_interno(v_conta.id, 'Pedido devolvido para correção: ' || v_motivo);
  end loop;

  perform set_config('deusede.devolvendo_pedido', txid_current()::text, true);
  update deusede.pedidos set status = 'em_elaboracao', enviado_em = null, updated_at = now() where id = v_ped.id;
  perform set_config('deusede.devolvendo_pedido', '', true);

  insert into deusede.eventos (entidade, entidade_id, acao, status_anterior, status_novo, detalhe)
  values ('pedido', v_ped.id, 'devolvido_correcao', v_ped.status, 'em_elaboracao', 'Devolvido para correção no recebimento: ' || v_motivo);
  return jsonb_build_object('id', v_ped.id, 'status', 'em_elaboracao');
end $$;

grant execute on function deusede.devolver_pedido_correcao(jsonb) to authenticated;
revoke execute on function deusede.devolver_pedido_correcao(jsonb) from anon, public;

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
