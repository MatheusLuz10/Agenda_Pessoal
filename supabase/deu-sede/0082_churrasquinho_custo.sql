-- =====================================================================
-- DEU SEDE! — Migração 0082: CUSTO do CHURRASQUINHO na venda.
--
-- PROBLEMA: o churrasquinho entra na venda como item "Outro" (sem estoque),
-- com o nome "Churrasquinho · Sabor · Tipo", e ia SEM custo. A margem das
-- vendas não enxergava o custo do espetinho.
--
-- O QUE MUDA NO BANCO:
--   * churrasquinho_catalogo devolve também o CUSTO de cada tipo (o
--     custo_referencia do produto ligado ao tipo, ex.: Espetinho Simples);
--   * venda_itens ganha um gatilho ANTES DE INSERIR: item sem produto e sem
--     custo cujo nome é
--       - "Churrasquinho · Sabor · Tipo"  -> custo do produto ligado ao tipo;
--       - o nome do produto ligado a um tipo, digitado à mão
--         (ex.: "espetinho simples")      -> custo desse produto.
--     Vale para venda no PDV e para comanda fechada.
-- NÃO MUDA: o nome do item (a aba Vendas Braseiro conta por ele), estoque,
-- vendas antigas (venda_itens é permanente).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0081. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- custo do churrasquinho pelo nome do item (null se não for churrasquinho)
create or replace function deusede.custo_churrasquinho(p_nome text)
returns numeric language sql stable security definer set search_path = deusede as $$
  with partes as (select string_to_array(btrim(coalesce(p_nome, '')), ' · ') p)
  select coalesce(
    -- "Churrasquinho · Sabor · Tipo"
    (select pr.custo_referencia
       from partes, deusede.churrasquinho_tipos t join deusede.produtos pr on pr.id = t.produto_id
      where array_length(p, 1) = 3 and lower(p[1]) = 'churrasquinho' and lower(btrim(t.nome)) = lower(btrim(p[3]))
        and pr.custo_referencia is not null
      order by t.ativo desc, t.ordem limit 1),
    -- nome do produto do tipo digitado à mão
    (select pr.custo_referencia
       from deusede.churrasquinho_tipos t join deusede.produtos pr on pr.id = t.produto_id
      where lower(btrim(pr.nome)) = lower(btrim(coalesce(p_nome, ''))) and pr.custo_referencia is not null
      order by t.ativo desc, t.ordem limit 1));
$$;

create or replace function deusede.tg_venda_item_custo_churrasquinho()
returns trigger language plpgsql security definer set search_path = deusede as $$
begin
  if new.produto_id is null and new.combo_id is null and new.custo_unitario is null then
    new.custo_unitario := deusede.custo_churrasquinho(new.produto_nome);
  end if;
  return new;
end $$;

drop trigger if exists venda_item_custo_churrasquinho on deusede.venda_itens;
create trigger venda_item_custo_churrasquinho
  before insert on deusede.venda_itens
  for each row execute function deusede.tg_venda_item_custo_churrasquinho();

-- catálogo: igual à 0079 + 'custo' de cada tipo
create or replace function deusede.churrasquinho_catalogo(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_todos boolean := coalesce((p ->> 'todos')::boolean, false);
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return jsonb_build_object(
    'tipos', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object(
               'preco', coalesce(pr.preco_venda, t.preco),
               'preco_proprio', t.preco,
               'produto_nome', pr.nome,
               'produto_preco', pr.preco_venda,
               'custo', pc.custo_referencia) order by t.ordem, t.nome)
        from deusede.churrasquinho_tipos t
        left join deusede.produtos pr on pr.id = t.produto_id and pr.ativo
        left join deusede.produtos pc on pc.id = t.produto_id
       where v_todos or t.ativo), '[]'),
    'sabores', coalesce((select jsonb_agg(to_jsonb(s) order by s.ordem, s.nome) from deusede.churrasquinho_sabores s where v_todos or s.ativo), '[]'),
    'produtos', case when v_todos then coalesce((
      select jsonb_agg(jsonb_build_object('id', pr.id, 'nome', pr.nome, 'preco_venda', pr.preco_venda) order by pr.nome)
        from deusede.produtos pr where pr.ativo and pr.preco_venda is not null and pr.nome ~* '(espet|churras)' and pr.nome !~* '(salgad|amendup)'), '[]') end);
end $$;

revoke all on function deusede.custo_churrasquinho(text) from public, anon, authenticated;

-- Datas no horário de Brasília (ver 0012): o "create or replace" acima tira
-- o fuso do churrasquinho_catalogo; aqui ele volta.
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
