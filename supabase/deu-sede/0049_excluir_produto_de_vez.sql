-- =====================================================================
-- DEU SEDE! — Migração 0049: EXCLUIR PRODUTO DE VEZ.
--
-- Antes, "Excluir" só apagava produto sem nenhum histórico; com histórico,
-- ele era só desativado. Agora a tela pergunta: desativar OU excluir de vez.
-- excluir_produtos_de_vez(p { ids }) apaga o produto e o que é só dele:
-- entradas/saídas de estoque, itens de notas de entrada, histórico de
-- preços, preços dos fornecedores (e cotações antigas); tira o vínculo do item do
-- Braseiro. NÃO apaga (fica bloqueado, com o motivo) produto que:
--   * já foi vendido no PDV (mudaria o caixa e os relatórios de venda);
--   * está em algum pedido de compra.
-- Esses podem ser desativados.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0013. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- registros permanentes continuam permanentes; a única exceção é a
-- exclusão de produto feita por esta função (nunca por acesso direto)
create or replace function deusede.tg_somente_inclusao()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE'
     and current_setting('deusede.excluindo_produto', true) = 'on'
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  raise exception 'Registros de % são permanentes e não podem ser alterados nem excluídos.', tg_table_name;
end $$;

-- p: { ids: [uuid] } -> { excluidos: [nome], bloqueados: [{ nome, motivo }] }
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

grant execute on function deusede.excluir_produtos_de_vez(jsonb) to authenticated;
revoke execute on function deusede.excluir_produtos_de_vez(jsonb) from anon, public;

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
