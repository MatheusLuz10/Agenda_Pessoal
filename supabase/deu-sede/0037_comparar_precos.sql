-- =====================================================================
-- DEU SEDE! — Migração 0037: aba COMPARAR PREÇOS (feita do zero).
--
-- Tudo em tabelas próprias (prefixo cp_), sem mexer em Fornecedores,
-- Produtos, Estoque ou Pedidos:
--   * cp_categorias: categorias (de fornecedor e de produto);
--   * cp_fornecedores: só o nome é obrigatório; CNPJ, contato, cidade/UF,
--     prazo de entrega, pedido mínimo, formas de pagamento; várias categorias;
--   * cp_produtos: produto da comparação, com categoria;
--   * cp_precos: cada preço lançado (fornecedor, produto, embalagem,
--     unidades, preço, data). O preço atual é o último; os anteriores ficam
--     para o maior/menor valor e a variação em %.
-- A comparação (filtros, Excel, PDF, texto) é feita na tela.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.cp_categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 60),
  criado_em timestamptz not null default now()
);
create unique index if not exists cp_categorias_nome_uk on deusede.cp_categorias (lower(btrim(nome)));

create table if not exists deusede.cp_fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 120),
  cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  inscricao_estadual text check (inscricao_estadual is null or length(inscricao_estadual) <= 20),
  vendedor text,
  telefone text,
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$'),
  email text,
  cidade text,
  uf text check (uf is null or uf ~ '^[A-Z]{2}$'),
  endereco text,
  prazo_entrega_dias integer check (prazo_entrega_dias is null or prazo_entrega_dias between 0 and 365),
  pedido_minimo numeric(14,2) check (pedido_minimo is null or pedido_minimo >= 0),
  formas_pagamento text[] not null default '{}',
  prazo_pagamento_dias integer check (prazo_pagamento_dias is null or prazo_pagamento_dias between 0 and 365),
  categorias uuid[] not null default '{}',
  observacoes text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table deusede.cp_fornecedores add column if not exists inscricao_estadual text;
create unique index if not exists cp_fornecedores_nome_uk on deusede.cp_fornecedores (lower(btrim(nome)));
create unique index if not exists cp_fornecedores_cnpj_uk on deusede.cp_fornecedores (cnpj) where cnpj is not null;

create table if not exists deusede.cp_produtos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 120),
  categoria_id uuid references deusede.cp_categorias(id) on delete set null,
  observacoes text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists cp_produtos_nome_uk on deusede.cp_produtos (lower(btrim(nome)));

create table if not exists deusede.cp_precos (
  id uuid primary key default gen_random_uuid(),
  fornecedor_id uuid not null references deusede.cp_fornecedores(id) on delete cascade,
  produto_id uuid not null references deusede.cp_produtos(id) on delete cascade,
  embalagem text not null default 'unidade' check (length(btrim(embalagem)) between 1 and 40),
  unidades integer not null default 1 check (unidades > 0),
  preco numeric(14,2) not null check (preco >= 0),
  preco_unitario numeric(14,4) generated always as (round(preco / unidades, 4)) stored,
  data date not null default current_date,
  observacao text,
  autor text,
  criado_em timestamptz not null default now()
);
create index if not exists cp_precos_idx on deusede.cp_precos (produto_id, fornecedor_id, data desc, criado_em desc);

alter table deusede.cp_categorias enable row level security;
alter table deusede.cp_fornecedores enable row level security;
alter table deusede.cp_produtos enable row level security;
alter table deusede.cp_precos enable row level security;
revoke all on deusede.cp_categorias, deusede.cp_fornecedores, deusede.cp_produtos, deusede.cp_precos from anon, authenticated;
grant all on deusede.cp_categorias, deusede.cp_fornecedores, deusede.cp_produtos, deusede.cp_precos to service_role;

-- ---------- Tudo da aba (os preços dos últimos 2 anos)
create or replace function deusede.cp_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador usa a comparação de preços.'; end if;
  return jsonb_build_object(
    'categorias', coalesce((select jsonb_agg(to_jsonb(c) order by lower(c.nome)) from deusede.cp_categorias c), '[]'),
    'fornecedores', coalesce((select jsonb_agg(to_jsonb(f) order by lower(f.nome)) from deusede.cp_fornecedores f), '[]'),
    'produtos', coalesce((select jsonb_agg(to_jsonb(x) order by lower(x.nome)) from deusede.cp_produtos x), '[]'),
    'precos', coalesce((select jsonb_agg(to_jsonb(r) order by r.data desc, r.criado_em desc) from (
      select * from deusede.cp_precos where data >= current_date - 730 order by data desc, criado_em desc limit 20000) r), '[]'));
end $$;

-- ---------- Categorias. p: { id?, nome }
create or replace function deusede.cp_salvar_categoria(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare c deusede.cp_categorias; v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome da categoria.'; end if;
  if exists (select 1 from deusede.cp_categorias where lower(btrim(nome)) = lower(v_nome) and id is distinct from deusede.uid(p, 'id')) then
    raise exception 'Já existe a categoria %.', v_nome;
  end if;
  if deusede.uid(p, 'id') is null then
    insert into deusede.cp_categorias (nome) values (v_nome) returning * into c;
  else
    update deusede.cp_categorias set nome = v_nome where id = deusede.uid(p, 'id') returning * into c;
    if not found then raise exception 'Categoria não encontrada.'; end if;
  end if;
  return to_jsonb(c);
end $$;

create or replace function deusede.cp_excluir_categoria(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_id uuid := deusede.uid(p, 'id');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra.'; end if;
  update deusede.cp_fornecedores set categorias = array_remove(categorias, v_id) where v_id = any(categorias);
  delete from deusede.cp_categorias where id = v_id;
  if not found then raise exception 'Categoria não encontrada.'; end if;
  return jsonb_build_object('excluido', true);
end $$;

-- ---------- Fornecedores (só o nome é obrigatório)
create or replace function deusede.cp_salvar_fornecedor(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  f deusede.cp_fornecedores;
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_cnpj text := nullif(regexp_replace(coalesce(deusede.txt(p, 'cnpj'), ''), '\D', '', 'g'), '');
  v_whats text := nullif(regexp_replace(coalesce(deusede.txt(p, 'whatsapp'), ''), '\D', '', 'g'), '');
  v_uf text := nullif(upper(btrim(coalesce(deusede.txt(p, 'uf'), ''))), '');
  v_cats uuid[];
  v_formas text[];
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do fornecedor.'; end if;
  if v_cnpj is not null and length(v_cnpj) <> 14 then raise exception 'CNPJ deve ter 14 números.'; end if;
  if v_whats is not null and (length(v_whats) < 10 or length(v_whats) > 13) then raise exception 'WhatsApp com DDD (10 a 13 números).'; end if;
  if v_uf is not null and v_uf !~ '^[A-Z]{2}$' then raise exception 'UF com 2 letras (ex.: PA).'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'inscricao_estadual'), ''))) > 20 then raise exception 'Inscrição estadual muito longa.'; end if;
  if exists (select 1 from deusede.cp_fornecedores where lower(btrim(nome)) = lower(v_nome) and id is distinct from v_id) then
    raise exception 'Já existe o fornecedor %.', v_nome;
  end if;
  if v_cnpj is not null and exists (select 1 from deusede.cp_fornecedores where cnpj = v_cnpj and id is distinct from v_id) then
    raise exception 'Já existe um fornecedor com esse CNPJ.';
  end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_cats
    from jsonb_array_elements_text(coalesce(p -> 'categorias', '[]')) x
   where exists (select 1 from deusede.cp_categorias c where c.id = x::uuid);
  select coalesce(array_agg(distinct x), '{}') into v_formas
    from jsonb_array_elements_text(coalesce(p -> 'formas_pagamento', '[]')) x
   where x in ('boleto', 'pix', 'dinheiro', 'cartao', 'transferencia', 'a_prazo');
  if v_id is null then
    insert into deusede.cp_fornecedores (nome) values (v_nome) returning * into f;
    v_id := f.id;
  end if;
  update deusede.cp_fornecedores set
    nome = v_nome, cnpj = v_cnpj,
    inscricao_estadual = nullif(btrim(coalesce(deusede.txt(p, 'inscricao_estadual'), '')), ''),
    vendedor = nullif(btrim(coalesce(deusede.txt(p, 'vendedor'), '')), ''),
    telefone = nullif(btrim(coalesce(deusede.txt(p, 'telefone'), '')), ''),
    whatsapp = v_whats,
    email = nullif(btrim(coalesce(deusede.txt(p, 'email'), '')), ''),
    cidade = nullif(btrim(coalesce(deusede.txt(p, 'cidade'), '')), ''),
    uf = v_uf,
    endereco = nullif(btrim(coalesce(deusede.txt(p, 'endereco'), '')), ''),
    prazo_entrega_dias = deusede.num(p, 'prazo_entrega_dias')::integer,
    pedido_minimo = round(deusede.num(p, 'pedido_minimo'), 2),
    formas_pagamento = v_formas,
    prazo_pagamento_dias = deusede.num(p, 'prazo_pagamento_dias')::integer,
    categorias = v_cats,
    observacoes = nullif(btrim(coalesce(deusede.txt(p, 'observacoes'), '')), ''),
    ativo = coalesce((p ->> 'ativo')::boolean, true),
    atualizado_em = now()
  where id = v_id returning * into f;
  if not found then raise exception 'Fornecedor não encontrado.'; end if;
  return to_jsonb(f);
end $$;

-- ---------- Produtos. p: { id?, nome, categoria_id?, observacoes?, ativo? }
create or replace function deusede.cp_salvar_produto(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare x deusede.cp_produtos; v_id uuid := deusede.uid(p, 'id'); v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_cat uuid := deusede.uid(p, 'categoria_id');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cadastra.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do produto.'; end if;
  if v_cat is not null and not exists (select 1 from deusede.cp_categorias where id = v_cat) then raise exception 'Categoria não encontrada.'; end if;
  if exists (select 1 from deusede.cp_produtos where lower(btrim(nome)) = lower(v_nome) and id is distinct from v_id) then
    raise exception 'Já existe o produto %.', v_nome;
  end if;
  if v_id is null then
    insert into deusede.cp_produtos (nome, categoria_id, observacoes) values (v_nome, v_cat, nullif(btrim(coalesce(deusede.txt(p, 'observacoes'), '')), ''))
    returning * into x;
  else
    update deusede.cp_produtos set nome = v_nome, categoria_id = v_cat,
      observacoes = nullif(btrim(coalesce(deusede.txt(p, 'observacoes'), '')), ''), ativo = coalesce((p ->> 'ativo')::boolean, true)
    where id = v_id returning * into x;
    if not found then raise exception 'Produto não encontrado.'; end if;
  end if;
  return to_jsonb(x);
end $$;

-- ---------- Preços. p: { precos: [{ fornecedor_id, produto_id, embalagem, unidades, preco, data?, observacao? }], autor? }
create or replace function deusede.cp_lancar_precos(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare it jsonb; v_n int := 0; v_preco numeric; v_un int;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador lança preços.'; end if;
  if jsonb_typeof(p -> 'precos') is distinct from 'array' or jsonb_array_length(p -> 'precos') = 0 then raise exception 'Informe pelo menos um preço.'; end if;
  for it in select value from jsonb_array_elements(p -> 'precos') loop
    v_preco := deusede.num(it, 'preco');
    v_un := coalesce(deusede.num(it, 'unidades'), 1)::int;
    if v_preco is null or v_preco < 0 then raise exception 'Preço inválido.'; end if;
    if v_un <= 0 then raise exception 'Unidades por embalagem inválida.'; end if;
    if not exists (select 1 from deusede.cp_fornecedores where id = deusede.uid(it, 'fornecedor_id')) then raise exception 'Fornecedor não encontrado.'; end if;
    if not exists (select 1 from deusede.cp_produtos where id = deusede.uid(it, 'produto_id')) then raise exception 'Produto não encontrado.'; end if;
    insert into deusede.cp_precos (fornecedor_id, produto_id, embalagem, unidades, preco, data, observacao, autor)
    values (deusede.uid(it, 'fornecedor_id'), deusede.uid(it, 'produto_id'),
      coalesce(nullif(btrim(coalesce(deusede.txt(it, 'embalagem'), '')), ''), 'unidade'), v_un, round(v_preco, 2),
      coalesce((it ->> 'data')::date, current_date), nullif(btrim(coalesce(deusede.txt(it, 'observacao'), '')), ''),
      nullif(btrim(coalesce(deusede.txt(p, 'autor'), '')), ''));
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('lancados', v_n);
end $$;

create or replace function deusede.cp_excluir_preco(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador lança preços.'; end if;
  delete from deusede.cp_precos where id = deusede.uid(p, 'id');
  if not found then raise exception 'Preço não encontrado.'; end if;
  return jsonb_build_object('excluido', true);
end $$;

grant execute on function deusede.cp_dados(jsonb), deusede.cp_salvar_categoria(jsonb), deusede.cp_excluir_categoria(jsonb),
  deusede.cp_salvar_fornecedor(jsonb), deusede.cp_salvar_produto(jsonb), deusede.cp_lancar_precos(jsonb),
  deusede.cp_excluir_preco(jsonb) to authenticated;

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
