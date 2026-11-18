-- =====================================================================
-- DEU SEDE! — Migração 0046: PRODUTO DE CONSUMO INTERNO.
--
-- Produto marcado como "consumo interno" (ex.: copo descartável, material
-- de limpeza, gelo da casa) continua no cadastro e no estoque normalmente
-- (entradas, saídas, custo), mas NÃO tem preço de venda: não aparece no
-- PDV, no Braseiro nem no cardápio do cliente.
--   * produtos.consumo_interno
--   * salvar_produto aceita o campo consumo_interno
--   * definir_consumo_interno(p { ids, consumo_interno }): vários de uma vez
--   * o banco garante: consumo interno = sem preço de venda
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0043. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.produtos add column if not exists consumo_interno boolean not null default false;

-- consumo interno nunca fica com preço de venda (vale para qualquer tela)
create or replace function deusede.trg_consumo_interno_sem_preco()
returns trigger language plpgsql as $$
begin
  if new.consumo_interno then
    new.preco_venda := null;
    new.preco_venda_embalagem := null;
  end if;
  return new;
end $$;
drop trigger if exists produtos_consumo_interno_sem_preco on deusede.produtos;
create trigger produtos_consumo_interno_sem_preco before insert or update on deusede.produtos
  for each row execute function deusede.trg_consumo_interno_sem_preco();

create or replace function deusede.salvar_produto(p jsonb)
returns jsonb language plpgsql as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  r deusede.produtos;
  v_restricao text;
begin
  perform deusede.exigir_edicao();
  if deusede.txt(p, 'nome') is null then raise exception 'Informe o nome do produto.'; end if;
  if deusede.uid(p, 'categoria_id') is null then raise exception 'Escolha a categoria.'; end if;
  if deusede.num(p, 'custo_referencia') < 0 then raise exception 'Preço de custo inválido.'; end if;

  if v_id is null then
    insert into deusede.produtos (
      nome, categoria_id, marca, codigo, tipo_embalagem, unidades_por_embalagem,
      volume_por_unidade, unidade_medida, observacoes, ativo, estoque_minimo, preco_venda, preco_venda_embalagem,
      custo_referencia, consumo_interno
    ) values (
      deusede.txt(p, 'nome'), deusede.uid(p, 'categoria_id'), deusede.txt(p, 'marca'), deusede.txt(p, 'codigo'),
      coalesce(deusede.txt(p, 'tipo_embalagem'), 'caixa'), coalesce(deusede.num(p, 'unidades_por_embalagem')::int, 1),
      deusede.num(p, 'volume_por_unidade'), deusede.txt(p, 'unidade_medida'), deusede.txt(p, 'observacoes'),
      coalesce((p ->> 'ativo')::boolean, true), deusede.num(p, 'estoque_minimo'),
      deusede.num(p, 'preco_venda'), deusede.num(p, 'preco_venda_embalagem'),
      round(deusede.num(p, 'custo_referencia'), 4), coalesce((p ->> 'consumo_interno')::boolean, false)
    ) returning * into r;
  else
    -- campo ausente = mantém; campo presente (mesmo vazio) = grava
    update deusede.produtos set
      nome = deusede.txt(p, 'nome'),
      categoria_id = deusede.uid(p, 'categoria_id'),
      marca = case when p ? 'marca' then deusede.txt(p, 'marca') else marca end,
      codigo = case when p ? 'codigo' then deusede.txt(p, 'codigo') else codigo end,
      tipo_embalagem = coalesce(deusede.txt(p, 'tipo_embalagem'), tipo_embalagem),
      unidades_por_embalagem = coalesce(deusede.num(p, 'unidades_por_embalagem')::int, unidades_por_embalagem),
      volume_por_unidade = case when p ? 'volume_por_unidade' then deusede.num(p, 'volume_por_unidade') else volume_por_unidade end,
      unidade_medida = case when p ? 'unidade_medida' then deusede.txt(p, 'unidade_medida') else unidade_medida end,
      observacoes = case when p ? 'observacoes' then deusede.txt(p, 'observacoes') else observacoes end,
      ativo = coalesce((p ->> 'ativo')::boolean, ativo),
      estoque_minimo = case when p ? 'estoque_minimo' then deusede.num(p, 'estoque_minimo') else estoque_minimo end,
      preco_venda = case when p ? 'preco_venda' then deusede.num(p, 'preco_venda') else preco_venda end,
      preco_venda_embalagem = case when p ? 'preco_venda_embalagem' then deusede.num(p, 'preco_venda_embalagem') else preco_venda_embalagem end,
      custo_referencia = case when p ? 'custo_referencia' then round(deusede.num(p, 'custo_referencia'), 4) else custo_referencia end,
      consumo_interno = coalesce((p ->> 'consumo_interno')::boolean, consumo_interno)
    where id = v_id
    returning * into r;
    if r.id is null then raise exception 'Produto não encontrado.'; end if;
  end if;
  return to_jsonb(r);
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

-- PDV (e bebidas do Braseiro): consumo interno não aparece para vender
create or replace function deusede.pdv_produtos(p jsonb default '{}')
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'produto_id', pr.id, 'nome', pr.nome, 'codigo', pr.codigo, 'marca', pr.marca,
      'categoria_id', pr.categoria_id, 'categoria_nome', e.categoria_nome,
      'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
      'preco_venda', pr.preco_venda, 'preco_venda_embalagem', pr.preco_venda_embalagem,
      'saldo_unidades', e.saldo_unidades
    ) order by lower(pr.nome)), '[]')
  from deusede.produtos pr
  join deusede.vw_estoque e on e.produto_id = pr.id
  where pr.ativo and not pr.consumo_interno
$$;

-- p: { ids: [uuid], consumo_interno: boolean } -> { alterados }
create or replace function deusede.definir_consumo_interno(p jsonb)
returns jsonb language plpgsql as $$
declare v_valor boolean := coalesce((p ->> 'consumo_interno')::boolean, true); v_n int;
begin
  perform deusede.exigir_edicao();
  update deusede.produtos set consumo_interno = v_valor, updated_at = now()
   where id in (select x::uuid from jsonb_array_elements_text(coalesce(p -> 'ids', '[]')) x)
     and consumo_interno <> v_valor;
  get diagnostics v_n = row_count;
  return jsonb_build_object('alterados', v_n);
end $$;
grant execute on function deusede.definir_consumo_interno(jsonb) to authenticated;
revoke execute on function deusede.definir_consumo_interno(jsonb) from anon, public;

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
