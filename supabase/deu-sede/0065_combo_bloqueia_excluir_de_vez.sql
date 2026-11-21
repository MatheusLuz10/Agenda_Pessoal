-- =====================================================================
-- DEU SEDE! — Migração 0065: "EXCLUIR DE VEZ" COM PRODUTO DE COMBO.
--
-- A 0064 (combos) não deixa apagar um produto que está dentro de um combo
-- (combo_itens -> produtos, on delete restrict). Sem esta migração, marcar
-- esse produto no "Excluir de vez" (ou na exclusão de uma entrada por nota
-- com os produtos dela) fazia a operação inteira falhar com erro do banco,
-- sem apagar nenhum dos outros. Agora ele fica de fora com o motivo
-- ("está dentro do combo ..."), como os que já foram vendidos, e os
-- outros produtos marcados saem normalmente.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0064. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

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
    -- combos (0064): produto de dentro de combo não sai (o combo usa ele)
    if exists (select 1 from deusede.combo_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo',
        'está dentro do combo ' || (select string_agg(pc.nome, ', ' order by pc.nome)
                                      from deusede.combo_itens ci join deusede.produtos pc on pc.id = ci.combo_id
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
