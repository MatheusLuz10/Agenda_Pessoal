-- =====================================================================
-- DEU SEDE! — Migração 0047: CONSUMO PESSOAL ACHA OS LANÇAMENTOS ANTIGOS.
--
-- O relatório de consumo pessoal (0043) só achava saídas com o motivo
-- começando exatamente por "Consumo pessoal" e só no período escolhido.
-- Agora:
--   * acha também o motivo escrito de outro jeito em "Outro" (consumo
--     pessoal, uso pessoal, consumo próprio, Consumo Pessoal...), em
--     qualquer parte do texto;
--   * opção de incluir as saídas "Consumo interno" (antes da opção
--     "Consumo pessoal" existir, era a que havia);
--   * diz quantos lançamentos ficaram antes do período (e a data do mais
--     antigo), para a tela oferecer "ver desde ...".
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0043. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.e_consumo_pessoal(v_motivo text, v_interno boolean default false)
returns boolean language sql immutable as $$
  select coalesce(v_motivo, '') ~* '(consumo|uso|gasto)[[:space:]]+(pessoa|pr[oó]pri)'
      or (v_interno and coalesce(v_motivo, '') ~* 'consumo[[:space:]]+interno')
$$;

-- p: { de, ate, incluir_interno }
create or replace function deusede.relatorio_consumo_pessoal(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, date_trunc('month', current_date)::date);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
  v_interno boolean := coalesce((p ->> 'incluir_interno')::boolean, false);
  v_antes int; v_mais_antigo date;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê o consumo pessoal.'; end if;

  select count(*), min(dia) into v_antes, v_mais_antigo from (
    select m.data_movimento as dia from deusede.estoque_movimentos m
     where m.tipo = 'saida' and m.origem = 'saida_manual' and deusede.e_consumo_pessoal(m.motivo, v_interno) and m.data_movimento < v_de
    union all
    select m.criado_em::date from deusede.braseiro_movimentos m
     where m.tipo = 'consumo_proprio' and m.criado_em::date < v_de
  ) a;

  return jsonb_build_object('de', v_de, 'ate', v_ate, 'antes', v_antes, 'mais_antigo', v_mais_antigo, 'itens', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.quando desc)
    from (
      -- DEU SEDE!
      select 'deusede' as origem, m.id::text as id, m.created_at as quando, m.data_movimento as dia,
        pr.nome as produto, -m.quantidade_unidades as quantidade, 'un' as unidade,
        coalesce(m.custo_unitario,
          (select e.custo_unitario from deusede.estoque_movimentos e
            where e.produto_id = m.produto_id and e.tipo = 'entrada' and e.custo_unitario is not null and e.created_at <= m.created_at
            order by e.created_at desc limit 1),
          pr.custo_referencia) as custo_unitario,
        pr.preco_venda as preco_venda_unitario,
        m.motivo
      from deusede.estoque_movimentos m join deusede.produtos pr on pr.id = m.produto_id
      where m.tipo = 'saida' and m.origem = 'saida_manual' and deusede.e_consumo_pessoal(m.motivo, v_interno)
        and m.data_movimento between v_de and v_ate
      union all
      -- BRASEIRO (insumos)
      select 'braseiro', m.id::text, m.criado_em, m.criado_em::date,
        i.nome, -m.quantidade, case when i.unidade = 'g' then 'g' else 'un' end,
        m.custo_unitario, null::numeric, coalesce(nullif(m.motivo, ''), 'Consumo pessoal')
      from deusede.braseiro_movimentos m join deusede.braseiro_insumos i on i.id = m.insumo_id
      where m.tipo = 'consumo_proprio' and m.criado_em::date between v_de and v_ate
    ) x), '[]'));
end $$;

grant execute on function deusede.relatorio_consumo_pessoal(jsonb) to authenticated;
revoke execute on function deusede.relatorio_consumo_pessoal(jsonb) from anon, public;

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
