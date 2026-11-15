-- =====================================================================
-- DEU SEDE! — Migração 0027: cardápio do BRASEIRO na nuvem.
--
-- A aba BRASEIRO (espetinhos) tinha o cardápio fixo no código. Agora ele
-- fica no banco, igual em todos os aparelhos, e é gerenciado na própria
-- aba ("Gerenciar", com a senha do ADM):
--   * braseiro_itens: nome, descrição, categoria, preço, desenho e esgotado;
--   * braseiro_cardapio(p): lista (quem tem acesso ao DEU SEDE! lê);
--   * braseiro_salvar_item(p): cria ou altera um item (admin ou comprador);
--   * braseiro_excluir_item(p): apaga um item (admin ou comprador).
-- As comandas (pedidos na brasa) continuam só na tela, como antes.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.braseiro_itens (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 80),
  descricao text not null default '' check (length(descricao) <= 200),
  categoria text not null check (categoria in ('espetinhos', 'acompanhamentos', 'bebidas', 'combos')),
  preco numeric(10, 2) not null check (preco >= 0 and preco <= 100000),
  desenho text not null default 'carne' check (desenho in (
    'carne', 'frango', 'linguica', 'queijo', 'coracao', 'kafta', 'misto', 'pao',
    'lata-refri', 'lata-guarana', 'lata-cerveja', 'garrafa-cerveja', 'agua',
    'farofa', 'vinagrete', 'mandioca', 'arroz', 'tropeiro', 'combo'
  )),
  esgotado boolean not null default false,
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create index if not exists braseiro_itens_categoria_idx on deusede.braseiro_itens (categoria, ordem, nome);
alter table deusede.braseiro_itens add column if not exists produto_estoque_id uuid references deusede.produtos(id) on delete restrict;
alter table deusede.braseiro_itens add column if not exists unidades_estoque numeric(12,3) not null default 1 check (unidades_estoque > 0);

-- leitura direta só para quem tem perfil no DEU SEDE!; gravação só pelas funções
alter table deusede.braseiro_itens enable row level security;
drop policy if exists braseiro_itens_ler on deusede.braseiro_itens;
create policy braseiro_itens_ler on deusede.braseiro_itens for select to authenticated using (deusede.pode_ler());
revoke all on deusede.braseiro_itens from anon;
revoke insert, update, delete on deusede.braseiro_itens from authenticated;
grant select on deusede.braseiro_itens to authenticated;
grant all on deusede.braseiro_itens to service_role;

-- ---------- Cardápio (na ordem: espetinhos, acompanhamentos, bebidas, combos)
create or replace function deusede.braseiro_cardapio(p jsonb default '{}')
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object('produto_estoque_nome', pr.nome, 'saldo_estoque', e.saldo_unidades) order by
    case i.categoria when 'espetinhos' then 1 when 'acompanhamentos' then 2 when 'bebidas' then 3 else 4 end,
    i.ordem, lower(i.nome)), '[]')
  from deusede.braseiro_itens i
  left join deusede.produtos pr on pr.id = i.produto_estoque_id
  left join deusede.vw_estoque e on e.produto_id = pr.id
$$;

-- ---------- Criar / alterar item, com vínculo opcional ao estoque da DEU SEDE.
create or replace function deusede.braseiro_salvar_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_cat text := deusede.txt(p, 'categoria');
  v_preco numeric := deusede.num(p, 'preco');
  v_desenho text := coalesce(deusede.txt(p, 'desenho'), 'carne');
  v_esgotado boolean := coalesce((p ->> 'esgotado')::boolean, false);
  v_produto uuid := deusede.uid(p, 'produto_estoque_id');
  v_unidades numeric := coalesce(deusede.num(p, 'unidades_estoque'), 1);
  v_item deusede.braseiro_itens;
begin
  if not deusede.pode_editar() then
    raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.';
  end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do item.'; end if;
  if length(v_nome) > 80 then raise exception 'Nome muito longo (até 80 letras).'; end if;
  if length(v_desc) > 200 then raise exception 'Descrição muito longa (até 200 letras).'; end if;
  if v_cat is null or v_cat not in ('espetinhos', 'acompanhamentos', 'bebidas', 'combos') then
    raise exception 'Escolha a categoria.';
  end if;
  if v_preco is null or v_preco < 0 then raise exception 'Informe o preço.'; end if;
  if v_preco > 100000 then raise exception 'Preço muito alto.'; end if;
  if v_unidades <= 0 then raise exception 'A quantidade retirada do estoque precisa ser maior que zero.'; end if;
  if v_produto is not null and not exists (select 1 from deusede.produtos where id = v_produto and ativo) then
    raise exception 'Produto de estoque não encontrado ou inativo.';
  end if;
  if v_desenho not in (
    'carne', 'frango', 'linguica', 'queijo', 'coracao', 'kafta', 'misto', 'pao',
    'lata-refri', 'lata-guarana', 'lata-cerveja', 'garrafa-cerveja', 'agua',
    'farofa', 'vinagrete', 'mandioca', 'arroz', 'tropeiro', 'combo'
  ) then
    raise exception 'Escolha um desenho válido para o item.';
  end if;

  if v_id is null then
    insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, esgotado, ordem, produto_estoque_id, unidades_estoque)
    values (v_nome, v_desc, v_cat, round(v_preco, 2), v_desenho, v_esgotado,
            coalesce((select max(ordem) + 1 from deusede.braseiro_itens where categoria = v_cat), 0),
            v_produto, v_unidades)
    returning * into v_item;
  else
    update deusede.braseiro_itens
       set nome = v_nome, descricao = v_desc, categoria = v_cat, preco = round(v_preco, 2),
           desenho = v_desenho, esgotado = v_esgotado, produto_estoque_id = v_produto,
           unidades_estoque = v_unidades, updated_at = now(), updated_by = auth.uid()
     where id = v_id
    returning * into v_item;
    if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  end if;
  return to_jsonb(v_item);
end $$;

-- ---------- Apagar item. p: { id }
create or replace function deusede.braseiro_excluir_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then
    raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.';
  end if;
  delete from deusede.braseiro_itens where id = deusede.uid(p, 'id');
  if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  return jsonb_build_object('excluido', true);
end $$;

-- ---------- Cardápio inicial: os produtos de teste da aba (só com a tabela vazia)
insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, esgotado, ordem)
select v.nome, v.descricao, v.categoria, v.preco, v.desenho, v.esgotado, v.ordem
from (values
  ('Espetinho de carne', 'Alcatra temperada no sal grosso', 'espetinhos', 9, 'carne', false, 0),
  ('Espetinho de frango', 'Peito de frango com tempero da casa', 'espetinhos', 7, 'frango', false, 1),
  ('Linguiça toscana', 'Linguiça artesanal na brasa', 'espetinhos', 7, 'linguica', false, 2),
  ('Coraçãozinho', 'Coração de frango no alho', 'espetinhos', 8, 'coracao', false, 3),
  ('Queijo coalho', 'Com mel de engenho ou orégano', 'espetinhos', 8, 'queijo', false, 4),
  ('Kafta', 'Carne moída com hortelã', 'espetinhos', 9, 'kafta', true, 5),
  ('Espetinho misto', 'Carne, frango e linguiça', 'espetinhos', 10, 'misto', false, 6),
  ('Pão de alho', 'Cremoso, dourado na grelha', 'espetinhos', 6, 'pao', false, 7),
  ('Espetinho de picanha', 'Picanha com a gordurinha', 'espetinhos', 14, 'carne', false, 8),
  ('Medalhão de frango', 'Frango enrolado no bacon', 'espetinhos', 10, 'frango', false, 9),
  ('Farofa da casa', 'Farofa de bacon, porção individual', 'acompanhamentos', 5, 'farofa', false, 0),
  ('Vinagrete', 'Tomate, cebola e cheiro-verde', 'acompanhamentos', 5, 'vinagrete', false, 1),
  ('Mandioca frita', 'Porção para 2 pessoas', 'acompanhamentos', 14, 'mandioca', false, 2),
  ('Arroz branco', 'Porção individual', 'acompanhamentos', 6, 'arroz', false, 3),
  ('Feijão tropeiro', 'Com linguiça e couve', 'acompanhamentos', 10, 'tropeiro', false, 4),
  ('Refrigerante lata', 'Cola 350 ml, bem gelado', 'bebidas', 6, 'lata-refri', false, 0),
  ('Guaraná lata', '350 ml', 'bebidas', 6, 'lata-guarana', false, 1),
  ('Cerveja lata', '350 ml', 'bebidas', 6, 'lata-cerveja', false, 2),
  ('Cerveja 600 ml', 'Garrafa, trincando', 'bebidas', 13, 'garrafa-cerveja', false, 3),
  ('Água mineral', '500 ml, com ou sem gás', 'bebidas', 4, 'agua', true, 4),
  ('Combo individual', '2 espetinhos + farofa + refrigerante', 'combos', 25, 'combo', false, 0),
  ('Combo casal', '5 espetinhos + mandioca + 2 latas', 'combos', 59, 'combo', false, 1),
  ('Combo galera', '12 espetinhos + 2 acompanhamentos + 4 latas', 'combos', 129, 'combo', false, 2)
) as v(nome, descricao, categoria, preco, desenho, esgotado, ordem)
where not exists (select 1 from deusede.braseiro_itens);

-- Datas no horário de Brasília (ver 0012): toda migração que cria ou
-- recria função termina com este bloco.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'deusede'
      and p.prokind = 'f'
      and (
        p.prolang = (select oid from pg_language where lanname = 'plpgsql')
        or p.prosrc ~* '(current_date|current_timestamp|localtime|now\(|date_trunc|to_char|::date)'
      )
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c ilike 'timezone=%'
      )
  loop
    execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo');
  end loop;
end $$;
