-- =====================================================================
-- DEU SEDE! — Migração 0065: COMBO COM CUSTO, VENDA E LUCRO DE CADA PRODUTO.
--
-- * Cada produto de dentro do combo mostra custo, preço de venda (avulso)
--   e lucro; o combo mostra a soma "vendendo separado".
-- * Desconto sobre o lucro: combos.desconto_lucro (%). Preço do combo =
--   venda separada − (lucro separado × desconto%). "preco_sugerido" é esse
--   preço com os custos e preços de hoje.
-- * Avisos: produto sem preço de venda / sem custo; o mesmo produto duas
--   vezes no combo não é aceito.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0064. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.combos add column if not exists desconto_lucro numeric(5, 2);
alter table deusede.combos drop constraint if exists combos_desconto_lucro_check;
alter table deusede.combos add constraint combos_desconto_lucro_check check (desconto_lucro is null or desconto_lucro between 0 and 100);

-- preço de venda de 1 unidade (se só tem o preço da embalagem, divide)
create or replace function deusede.preco_unidade(p_produto uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(pr.preco_venda, round(pr.preco_venda_embalagem / nullif(pr.unidades_por_embalagem, 0), 4))
    from deusede.produtos pr where pr.id = p_produto
$$;

create or replace function deusede.listar_combos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(c.dados order by c.ordem_grupo, lower(c.grupo), c.ordem_linha, c.preco nulls last, lower(c.nome))
    from (
      select pr.nome, cb.grupo, pr.preco_venda as preco,
             case lower(cb.linha) when 'clássica' then 1 when 'classica' then 1 when 'especial' then 2 when 'premium' then 3 else 4 end as ordem_linha,
             case lower(cb.grupo) when 'whisky' then 1 when 'gin' then 2 when 'vodka' then 3 else 4 end as ordem_grupo,
             jsonb_build_object(
               'id', pr.id, 'nome', pr.nome, 'grupo', cb.grupo, 'linha', cb.linha, 'preco', pr.preco_venda, 'ativo', pr.ativo,
               'custo', t.custo, 'contribuicao', round(pr.preco_venda - t.custo, 2),
               'margem', case when pr.preco_venda > 0 then round((pr.preco_venda - t.custo) / pr.preco_venda * 100, 2) end,
               'disponivel', deusede.saldo_combo(pr.id),
               'sem_custo', t.sem_custo, 'sem_preco', t.sem_preco,
               'venda_separada', t.venda, 'lucro_separado', round(t.venda - t.custo, 2),
               'desconto_lucro', cb.desconto_lucro,
               'desconto_combo', round(t.venda - pr.preco_venda, 2),
               'preco_sugerido', case when cb.desconto_lucro is not null
                                      then round(t.venda - greatest(t.venda - t.custo, 0) * cb.desconto_lucro / 100, 2) end,
               'itens', t.itens) as dados
        from deusede.combos cb
        join deusede.produtos pr on pr.id = cb.produto_id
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
                     deusede.custo_atual(ci.produto_id) as custo,
                     deusede.preco_unidade(ci.produto_id) as preco,
                     coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.produto_id = ci.produto_id), 0) as saldo
                from deusede.combo_itens ci join deusede.produtos ip on ip.id = ci.produto_id
               where ci.combo_id = pr.id) i
        ) t
       where coalesce((p ->> 'so_ativos')::boolean, false) = false or pr.ativo
    ) c), '[]');
end $$;

create or replace function deusede.salvar_combo(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_preco numeric := deusede.num(p, 'preco');
  v_restricao text;
  -- desconto sobre o lucro (0065): null = preço digitado à mão
  v_pct numeric := deusede.num(p, 'desconto_lucro');
begin
  if v_pct is not null and (v_pct < 0 or v_pct > 100) then raise exception 'O desconto sobre o lucro vai de 0 a 100%%.'; end if;
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra combos.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do combo.'; end if;
  if v_preco is null or v_preco <= 0 then raise exception 'Informe o preço do combo.'; end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'Coloque ao menos um produto dentro do combo.';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'itens') x
              left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
             where pr.id is null or coalesce(deusede.num(x, 'quantidade'), 0) <= 0) then
    raise exception 'Produto do combo inválido ou sem quantidade.';
  end if;
  if exists (select 1 from jsonb_array_elements(p -> 'itens') x join deusede.combos cb on cb.produto_id = deusede.uid(x, 'produto_id')) then
    raise exception 'Um combo não pode ter outro combo dentro.';
  end if;
  if (select count(*) <> count(distinct deusede.uid(x, 'produto_id')) from jsonb_array_elements(p -> 'itens') x) then
    raise exception 'O mesmo produto foi escolhido duas vezes no combo: junte numa linha só (aumente a quantidade).';
  end if;
  if v_id is not null and deusede.uid(p, 'id') in (select deusede.uid(x, 'produto_id') from jsonb_array_elements(p -> 'itens') x) then
    raise exception 'O combo não pode ter ele mesmo dentro.';
  end if;

  if v_id is null then
    insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, preco_venda, ativo)
    values (v_nome, deusede.categoria_combo(), 'unidade', 1, round(v_preco, 2), coalesce((p ->> 'ativo')::boolean, true))
    returning id into v_id;
    insert into deusede.combos (produto_id) values (v_id);
  else
    if not exists (select 1 from deusede.combos where produto_id = v_id) then raise exception 'Combo não encontrado.'; end if;
    update deusede.produtos set nome = v_nome, preco_venda = round(v_preco, 2),
           ativo = coalesce((p ->> 'ativo')::boolean, ativo), updated_at = now()
     where id = v_id;
  end if;
  update deusede.combos set grupo = btrim(coalesce(deusede.txt(p, 'grupo'), '')), linha = btrim(coalesce(deusede.txt(p, 'linha'), '')),
         desconto_lucro = case when v_pct is null then null else round(v_pct, 2) end,
         updated_at = now() where produto_id = v_id;
  delete from deusede.combo_itens where combo_id = v_id;
  insert into deusede.combo_itens (combo_id, produto_id, quantidade, ordem)
  select v_id, deusede.uid(x, 'produto_id'), sum(deusede.num(x, 'quantidade')), min(n)
    from jsonb_array_elements(p -> 'itens') with ordinality as t(x, n)
   group by deusede.uid(x, 'produto_id');
  return (select e from jsonb_array_elements(deusede.listar_combos('{}')) e where (e ->> 'id')::uuid = v_id);
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

grant execute on function deusede.preco_unidade(uuid) to authenticated;
revoke execute on function deusede.preco_unidade(uuid) from anon, public;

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
