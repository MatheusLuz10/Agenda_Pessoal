-- =====================================================================
-- DEU SEDE! — Migração 0077: CHURRASQUINHO (produto especial) e VENDAS
-- BRASEIRO.
--
-- O QUE MUDA NO BANCO (só coisas NOVAS):
--   * churrasquinho_tipos: os tipos e o preço de cada um (Simples,
--     Completo, Coberto, Adicional...);
--   * churrasquinho_sabores: os sabores (Carne, Frango, Linguiça...);
--   * churrasquinho_catalogo: o PDV lê os tipos e sabores para vender;
--   * churrasquinho_salvar: o ADM muda tipos, preços e sabores;
--   * braseiro_vendas_churrasquinho: quantos churrasquinhos foram vendidos
--     (por dia, tipo e sabor), lendo as vendas do PDV — também as antigas
--     lançadas como "Outro" com o nome do espetinho.
--   O churrasquinho NÃO tem estoque: no PDV ele entra como os itens "Outro"
--   (sem estoque), com o nome "Churrasquinho · Sabor · Tipo" e o preço do
--   tipo. Por isso a função de venda do PDV NÃO muda.
-- NÃO MUDA: vendas, caixa, estoque, produtos, nenhuma função da DEU SEDE!.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0076. Pode rodar de novo sem problema (idempotente):
-- os tipos e sabores iniciais só entram na primeira vez.
-- =====================================================================

create table if not exists deusede.churrasquinho_tipos (
  codigo text primary key check (codigo ~ '^[a-z0-9_]{2,30}$'),
  nome text not null check (length(btrim(nome)) between 2 and 40),
  preco numeric(10, 2) not null check (preco >= 0 and preco <= 1000),
  descricao text not null default '' check (length(descricao) <= 120),
  ordem integer not null default 0,
  ativo boolean not null default true
);
create table if not exists deusede.churrasquinho_sabores (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique check (length(btrim(nome)) between 2 and 40),
  ordem integer not null default 0,
  ativo boolean not null default true
);
alter table deusede.churrasquinho_tipos enable row level security;
alter table deusede.churrasquinho_sabores enable row level security;
revoke all on deusede.churrasquinho_tipos, deusede.churrasquinho_sabores from anon, authenticated;

-- iniciais (só se estiver vazio): preços tirados das vendas já feitas
insert into deusede.churrasquinho_tipos (codigo, nome, preco, descricao, ordem)
select * from (values
  ('simples', 'Simples', 12.00, 'Espeto com farofa e vinagrete', 1),
  ('completo', 'Completo', 25.00, 'Jantinha: arroz, mandioca, farofa e vinagrete', 2),
  ('coberto', 'Coberto', 12.00, 'Com maionese e batata palha', 3),
  ('adicional', 'Adicional', 10.00, 'Só o espeto', 4)
) v(codigo, nome, preco, descricao, ordem)
where not exists (select 1 from deusede.churrasquinho_tipos);
insert into deusede.churrasquinho_sabores (nome, ordem)
select * from (values ('Carne', 1), ('Frango', 2), ('Linguiça', 3), ('Coração', 4), ('Kafta', 5), ('Misto', 6)) v(nome, ordem)
where not exists (select 1 from deusede.churrasquinho_sabores);

-- tipos e sabores (o PDV usa; com "todos" vêm também os desativados)
create or replace function deusede.churrasquinho_catalogo(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_todos boolean := coalesce((p ->> 'todos')::boolean, false);
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return jsonb_build_object(
    'tipos', coalesce((select jsonb_agg(to_jsonb(t) order by t.ordem, t.nome) from deusede.churrasquinho_tipos t where v_todos or t.ativo), '[]'),
    'sabores', coalesce((select jsonb_agg(to_jsonb(s) order by s.ordem, s.nome) from deusede.churrasquinho_sabores s where v_todos or s.ativo), '[]'));
end $$;

-- p: { tipos: [{codigo, nome, preco, descricao?, ativo}], sabores: [{id?, nome, ativo}] }
-- (o que não vier na lista fica desativado — nada se apaga: as vendas antigas guardam o nome)
create or replace function deusede.churrasquinho_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare x jsonb; n int := 0; v_cod text;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda o churrasquinho.'; end if;
  if jsonb_typeof(p -> 'tipos') <> 'array' or jsonb_typeof(p -> 'sabores') <> 'array' then raise exception 'Dados inválidos.'; end if;
  update deusede.churrasquinho_tipos set ativo = false where ativo;
  for x in select * from jsonb_array_elements(p -> 'tipos') loop
    n := n + 1;
    -- (as duas listas do translate têm o mesmo tamanho: cada letra com acento vira a sua sem acento)
    v_cod := coalesce(nullif(x ->> 'codigo', ''), regexp_replace(lower(translate(btrim(x ->> 'nome'), 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'aaaaeeiooouucAAAAEEIOOOUUC')), '[^a-z0-9]+', '_', 'g'));
    v_cod := lower(left(trim(both '_' from v_cod), 30));
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada tipo.'; end if;
    -- o " · " separa sabor e tipo no nome do item da venda (Vendas Braseiro lê por ele)
    if x ->> 'nome' like '%·%' then raise exception 'O nome do tipo não pode ter "·".'; end if;
    if v_cod !~ '^[a-z0-9_]{2,30}$' then raise exception 'O nome do tipo "%" precisa ter letras ou números.', x ->> 'nome'; end if;
    if (x ->> 'preco') is null or (x ->> 'preco')::numeric < 0 or (x ->> 'preco')::numeric > 1000 then raise exception 'Preço inválido no tipo "%" (de R$ 0 a R$ 1.000).', x ->> 'nome'; end if;
    insert into deusede.churrasquinho_tipos (codigo, nome, preco, descricao, ordem, ativo)
    values (v_cod, btrim(x ->> 'nome'), round((x ->> 'preco')::numeric, 2), left(btrim(coalesce(x ->> 'descricao', '')), 120), n, coalesce((x ->> 'ativo')::boolean, true))
    on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, descricao = excluded.descricao, ordem = excluded.ordem, ativo = excluded.ativo;
  end loop;
  update deusede.churrasquinho_sabores set ativo = false where ativo;
  n := 0;
  for x in select * from jsonb_array_elements(p -> 'sabores') loop
    n := n + 1;
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada sabor.'; end if;
    if x ->> 'nome' like '%·%' then raise exception 'O nome do sabor não pode ter "·".'; end if;
    insert into deusede.churrasquinho_sabores (nome, ordem, ativo)
    values (btrim(x ->> 'nome'), n, coalesce((x ->> 'ativo')::boolean, true))
    on conflict (nome) do update set ordem = excluded.ordem, ativo = excluded.ativo;
  end loop;
  return deusede.churrasquinho_catalogo('{"todos": true}');
end $$;

-- p: { de, ate } -> quantos churrasquinhos foram vendidos (só quantidade)
create or replace function deusede.braseiro_vendas_churrasquinho(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()) - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê as vendas do Braseiro.'; end if;
  return (
    with it as (
      select deusede.data_brasil(v.created_at) as dia, v.created_at, i.produto_nome as nome, i.quantidade_unidades as qtd,
             -- novos: "Churrasquinho · Sabor · Tipo"
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 2) end as sabor,
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 3)
                  when i.produto_nome ~* 'complet|jantinh' then 'Completo'
                  when i.produto_nome ~* 'cobert' then 'Coberto'
                  when i.produto_nome ~* 'adicional' then 'Adicional'
                  when i.produto_nome ~* 'simples' then 'Simples' end as tipo,
             not (i.produto_nome ~* '^churrasquinho · ') as antigo
        from deusede.venda_itens i join deusede.vendas v on v.id = i.venda_id
       where v.status = 'concluida'
         and deusede.data_brasil(v.created_at) between v_de and v_ate
         and i.produto_nome ~* '(churrasquinh|espetinh|espeto)'
         and i.produto_nome !~* '(salgad|amendup|chips)'
    )
    select jsonb_build_object(
      'de', v_de, 'ate', v_ate,
      'total', coalesce((select sum(qtd) from it), 0),
      'antigos', coalesce((select sum(qtd) from it where antigo), 0),
      'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'qtd', q) order by dia desc) from (select dia, sum(qtd) q from it group by dia) d), '[]'),
      'por_tipo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t, 'qtd', q) order by q desc) from (select coalesce(tipo, 'Sem tipo') t, sum(qtd) q from it group by 1) d), '[]'),
      'por_sabor', coalesce((select jsonb_agg(jsonb_build_object('sabor', s, 'qtd', q) order by q desc) from (select coalesce(sabor, 'Sem sabor (lançamento antigo)') s, sum(qtd) q from it group by 1) d), '[]'),
      'itens', coalesce((select jsonb_agg(jsonb_build_object('quando', created_at, 'nome', nome, 'qtd', qtd, 'antigo', antigo) order by created_at desc) from it), '[]'))
  );
end $$;

grant execute on function deusede.churrasquinho_catalogo(jsonb), deusede.churrasquinho_salvar(jsonb), deusede.braseiro_vendas_churrasquinho(jsonb) to authenticated;
revoke execute on function deusede.churrasquinho_catalogo(jsonb), deusede.churrasquinho_salvar(jsonb), deusede.braseiro_vendas_churrasquinho(jsonb) from anon, public;
alter function deusede.churrasquinho_catalogo(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.churrasquinho_salvar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.braseiro_vendas_churrasquinho(jsonb) set timezone to 'America/Sao_Paulo';
