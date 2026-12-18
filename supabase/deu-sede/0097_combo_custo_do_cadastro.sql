-- =====================================================================
-- 0097: CUSTO DOS PRODUTOS DENTRO DO COMBO = PREÇO DE CUSTO DO CADASTRO.
--
-- Antes: a tela de combos (listar_combos) e o preço automático do combo
-- (preco_combo) usavam deusede.custo_atual(), que pega o custo da ÚLTIMA
-- ENTRADA de estoque e só usa o cadastro se não houver entrada com custo.
-- Assim, corrigir o "Preço de custo" no cadastro não mudava nada no combo.
-- Ex.: Gelo saborizado 200ml com custo R$ 2,50 no cadastro aparecia com
-- R$ 3,00 (última entrada); Whisky Old Parr e Jack Daniel's Honey
-- apareciam com o custo errado da entrada inicial do estoque.
--
-- Agora: o combo usa o "Preço de custo" do cadastro
-- (produtos.custo_referencia). As notas e recebimentos já atualizam esse
-- campo sozinhos (0021). Só se o cadastro estiver vazio vale a última
-- entrada, como antes.
--
-- NÃO MUDA: custo_atual() e o custo das vendas no PDV (custo_fifo), tabelas,
-- produtos, preços, combos, estoque, vendas.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function deusede.custo_combo_item(p_produto uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(
    (select pr.custo_referencia from deusede.produtos pr where pr.id = p_produto),
    deusede.custo_atual(p_produto))
$$;
grant execute on function deusede.custo_combo_item(uuid) to authenticated;
revoke execute on function deusede.custo_combo_item(uuid) from anon, public;

create or replace function deusede.preco_combo(p_combo uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select case
           when cb.desconto_lucro is not null and t.venda > 0 and not t.sem_preco
             then round(t.venda - greatest(t.venda - t.custo, 0) * cb.desconto_lucro / 100, 2)
           else cb.preco
         end
    from deusede.combos cb
    cross join lateral (
      select coalesce(sum(ci.quantidade * coalesce(deusede.preco_unidade(ci.produto_id), 0)), 0) as venda,
             coalesce(sum(ci.quantidade * coalesce(deusede.custo_combo_item(ci.produto_id), 0)), 0) as custo,
             coalesce(bool_or(deusede.preco_unidade(ci.produto_id) is null), false) as sem_preco
        from deusede.combo_itens ci where ci.combo_id = cb.id) t
   where cb.id = p_combo
$$;
grant execute on function deusede.preco_combo(uuid) to authenticated;
revoke execute on function deusede.preco_combo(uuid) from anon, public;

create or replace function deusede.listar_combos(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer
set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(c.dados order by c.ordem_grupo, lower(c.grupo), c.ordem_linha, c.preco nulls last, lower(c.nome))
    from (
      select cb.nome, cb.grupo, deusede.preco_combo(cb.id) as preco,
             case lower(cb.linha) when 'clássica' then 1 when 'classica' then 1 when 'especial' then 2 when 'premium' then 3 else 4 end as ordem_linha,
             case lower(cb.grupo) when 'whisky' then 1 when 'gin' then 2 when 'vodka' then 3 else 4 end as ordem_grupo,
             jsonb_build_object(
               'id', cb.id, 'nome', cb.nome, 'grupo', cb.grupo, 'linha', cb.linha, 'preco', deusede.preco_combo(cb.id), 'preco_manual', cb.preco, 'preco_automatico', cb.desconto_lucro is not null, 'ativo', cb.ativo,
               'custo', t.custo, 'contribuicao', round(deusede.preco_combo(cb.id) - t.custo, 2),
               'margem', case when deusede.preco_combo(cb.id) > 0 then round((deusede.preco_combo(cb.id) - t.custo) / deusede.preco_combo(cb.id) * 100, 2) end,
               'disponivel', deusede.saldo_combo(cb.id),
               'vendas', (select count(*) from deusede.venda_itens vi where vi.combo_id = cb.id),
               'sem_custo', t.sem_custo, 'sem_preco', t.sem_preco,
               'venda_separada', t.venda, 'lucro_separado', round(t.venda - t.custo, 2),
               'desconto_lucro', cb.desconto_lucro,
               'desconto_combo', round(t.venda - deusede.preco_combo(cb.id), 2),
               'preco_sugerido', case when cb.desconto_lucro is not null
                                      then round(t.venda - greatest(t.venda - t.custo, 0) * cb.desconto_lucro / 100, 2) end,
               'itens', t.itens) as dados
        from deusede.combos cb
        cross join lateral (
          select round(coalesce(sum(i.quantidade * coalesce(i.custo, 0)), 0), 2) as custo,
                 round(coalesce(sum(i.quantidade * coalesce(i.preco, 0)), 0), 2) as venda,
                 coalesce(bool_or(i.custo is null), false) as sem_custo,
                 coalesce(bool_or(i.preco is null), false) as sem_preco,
                 coalesce(jsonb_agg(jsonb_build_object(
                   'produto_id', i.produto_id, 'nome', i.nome, 'quantidade', i.quantidade, 'ativo', i.ativo,
                   'custo_unitario', i.custo, 'preco_unitario', i.preco,
                   'custo_total', round(i.quantidade * coalesce(i.custo, 0), 2),
                   'venda_total', round(i.quantidade * coalesce(i.preco, 0), 2),
                   'lucro_total', round(i.quantidade * (coalesce(i.preco, 0) - coalesce(i.custo, 0)), 2),
                   'saldo', i.saldo) order by i.ordem, lower(i.nome)) filter (where i.produto_id is not null), '[]') as itens
            from (
              select ci.produto_id, ci.quantidade, ci.ordem, ip.nome, ip.ativo,
                     deusede.custo_combo_item(ci.produto_id) as custo,
                     deusede.preco_unidade(ci.produto_id) as preco,
                     coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.produto_id = ci.produto_id), 0) as saldo
                from deusede.combo_itens ci join deusede.produtos ip on ip.id = ci.produto_id
               where ci.combo_id = cb.id) i
        ) t
       where coalesce((p ->> 'so_ativos')::boolean, false) = false or cb.ativo
    ) c), '[]');
end $$;
grant execute on function deusede.listar_combos(jsonb) to authenticated;
revoke execute on function deusede.listar_combos(jsonb) from anon, public;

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
