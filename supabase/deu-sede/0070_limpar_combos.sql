-- =====================================================================
-- DEU SEDE! — Migração 0070: BOTÃO "LIMPAR COMBOS".
--
-- O QUE MUDA NO BANCO AO RODAR ESTE ARQUIVO: nada nos dados. Só cria a
-- função limpar_combos(), usada pelo botão "Limpar combos" da aba COMBO.
--
-- O QUE O BOTÃO FAZ (só quando um administrador clica e confirma):
--   * apaga TODOS os combos e o que vai dentro deles;
--   * NÃO mexe em produtos (preço, custo, estoque continuam iguais);
--   * vendas já feitas continuam registradas (caixa e relatórios) com o
--     nome do combo; só deixam de apontar para o combo apagado. Na Gestão
--     de vendas elas continuam na categoria COMBO.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0069. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.limpar_combos(p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_n int;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador apaga combos.'; end if;
  select count(*) into v_n from deusede.combos;
  -- vendas já feitas: guardam o nome do combo, deixam de apontar para ele
  perform set_config('deusede.juntando_produtos', txid_current()::text, true);
  update deusede.venda_itens set combo_id = null where combo_id is not null;
  perform set_config('deusede.juntando_produtos', '', true);
  -- "where true": no Supabase o acesso pela API (safeupdate) recusa DELETE sem WHERE
  delete from deusede.combo_itens where true;
  delete from deusede.combos where true;
  return jsonb_build_object('apagados', v_n);
end $$;
grant execute on function deusede.limpar_combos(jsonb) to authenticated;
revoke execute on function deusede.limpar_combos(jsonb) from anon, public;

-- Gestão de vendas: venda de combo apagado continua na categoria COMBO
create or replace function deusede.gestao_vendas(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  if v_ate < v_de then raise exception 'A data final é antes da inicial.'; end if;
  if v_ate - v_de > 400 then raise exception 'Escolha um período de até 400 dias.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'vendas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', v.id, 'numero_formatado', deusede.formatar_numero('VEN', v.numero), 'created_at', v.created_at,
          'data', deusede.data_brasil(v.created_at),
          'hora', extract(hour from v.created_at at time zone 'America/Sao_Paulo')::int,
          'status', v.status, 'forma_pagamento', v.forma_pagamento,
          'pagamentos', coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))),
          'cliente', v.cliente, 'subtotal', v.subtotal,
          'desconto', v.desconto + coalesce((select sum(i.desconto_item) from deusede.venda_itens i where i.venda_id = v.id), 0),
          'total', v.total, 'custo_total', coalesce(v.custo_total, 0), 'taxa_entrega', v.taxa_entrega,
          'valor_recebido', v.valor_recebido, 'troco', v.troco,
          'motivo_cancelamento', v.motivo_cancelamento,
          'vendedor', nullif(btrim(pf.nome), ''),
          'qtd_itens', (select count(*) from deusede.venda_itens i where i.venda_id = v.id))
        order by v.created_at desc)
        from deusede.vendas v
        left join deusede.perfis pf on pf.id = v.created_by
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
          'venda_id', i.venda_id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'produto_nome', i.produto_nome,
          'categoria', coalesce(c.nome, case when i.combo_id is not null then 'COMBO'
                                             -- combo apagado pelo Limpar combos: o item tirou produtos do estoque (o "Outro" não tira)
                                             when i.produto_id is null and exists (select 1 from deusede.estoque_movimentos m where m.venda_item_id = i.id) then 'COMBO'
                                             when i.produto_id is null then 'Outro (sem cadastro)' end),
          'quantidade_unidades', i.quantidade_unidades, 'subtotal', i.subtotal,
          'custo', round(coalesce(i.custo_unitario, 0) * i.quantidade_unidades, 2),
          'sem_custo', i.custo_unitario is null))
        from deusede.venda_itens i
        join deusede.vendas v on v.id = i.venda_id
        left join deusede.produtos pr on pr.id = i.produto_id
        left join deusede.categorias c on c.id = pr.categoria_id
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'));
end $$;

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
