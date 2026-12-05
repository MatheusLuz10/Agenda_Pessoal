-- =====================================================================
-- DEU SEDE! — Migração 0078: o CHURRASQUINHO puxa o preço dos espetinhos
-- cadastrados no PDV.
--
-- O QUE MUDA NO BANCO:
--   * churrasquinho_tipos ganha a coluna produto_id: o tipo fica ligado a um
--     produto e o preço passa a ser o PREÇO DE VENDA desse produto (mudou em
--     Produtos, o churrasquinho muda junto). Sem produto ligado, vale o
--     preço próprio do tipo;
--   * liga uma vez: Simples -> "Espetinho Simples" e Completo -> "Espetinho
--     completo" (se existirem e o tipo ainda não estiver ligado);
--   * churrasquinho_catalogo e churrasquinho_salvar passam a ler/gravar a
--     ligação.
-- NÃO MUDA: os produtos (nome, preço, estoque), vendas, caixa. O
-- churrasquinho continua sem estoque: só LÊ o preço do produto.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0077. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.churrasquinho_tipos add column if not exists produto_id uuid references deusede.produtos (id) on delete set null;

update deusede.churrasquinho_tipos t set produto_id = (select p.id from deusede.produtos p where p.ativo and lower(btrim(p.nome)) = 'espetinho simples' order by p.created_at limit 1)
 where t.codigo = 'simples' and t.produto_id is null;
update deusede.churrasquinho_tipos t set produto_id = (select p.id from deusede.produtos p where p.ativo and lower(btrim(p.nome)) = 'espetinho completo' order by p.created_at limit 1)
 where t.codigo = 'completo' and t.produto_id is null;

-- preço do tipo: o do produto ligado (se tiver preço de venda); senão o próprio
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
               'produto_preco', pr.preco_venda) order by t.ordem, t.nome)
        from deusede.churrasquinho_tipos t left join deusede.produtos pr on pr.id = t.produto_id
       where v_todos or t.ativo), '[]'),
    'sabores', coalesce((select jsonb_agg(to_jsonb(s) order by s.ordem, s.nome) from deusede.churrasquinho_sabores s where v_todos or s.ativo), '[]'),
    -- produtos que podem dar o preço (para escolher na tela)
    'produtos', case when v_todos then coalesce((
      select jsonb_agg(jsonb_build_object('id', pr.id, 'nome', pr.nome, 'preco_venda', pr.preco_venda) order by pr.nome)
        from deusede.produtos pr where pr.ativo and pr.preco_venda is not null and pr.nome ~* '(espet|churras)' and pr.nome !~* '(salgad|amendup)'), '[]') end);
end $$;

-- p: { tipos: [{codigo, nome, preco, descricao?, ativo, produto_id?}], sabores: [{nome, ativo}] }
create or replace function deusede.churrasquinho_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare x jsonb; n int := 0; v_cod text; v_prod uuid;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda o churrasquinho.'; end if;
  if jsonb_typeof(p -> 'tipos') <> 'array' or jsonb_typeof(p -> 'sabores') <> 'array' then raise exception 'Dados inválidos.'; end if;
  update deusede.churrasquinho_tipos set ativo = false where ativo;
  for x in select * from jsonb_array_elements(p -> 'tipos') loop
    n := n + 1;
    v_cod := coalesce(nullif(x ->> 'codigo', ''), regexp_replace(lower(translate(btrim(x ->> 'nome'), 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ', 'aaaaeeiooouucAAAAEEIOOOUUC')), '[^a-z0-9]+', '_', 'g'));
    v_cod := lower(left(trim(both '_' from v_cod), 30));
    v_prod := nullif(x ->> 'produto_id', '')::uuid;
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada tipo.'; end if;
    if v_prod is not null and not exists (select 1 from deusede.produtos where id = v_prod) then raise exception 'Produto ligado ao tipo "%" não existe.', x ->> 'nome'; end if;
    if v_prod is null and ((x ->> 'preco') is null or (x ->> 'preco')::numeric < 0) then raise exception 'Preço inválido no tipo "%".', x ->> 'nome'; end if;
    insert into deusede.churrasquinho_tipos (codigo, nome, preco, descricao, ordem, ativo, produto_id)
    values (v_cod, btrim(x ->> 'nome'), round(coalesce((x ->> 'preco')::numeric, 0), 2), left(btrim(coalesce(x ->> 'descricao', '')), 120), n, coalesce((x ->> 'ativo')::boolean, true), v_prod)
    on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, descricao = excluded.descricao, ordem = excluded.ordem, ativo = excluded.ativo, produto_id = excluded.produto_id;
  end loop;
  update deusede.churrasquinho_sabores set ativo = false where ativo;
  n := 0;
  for x in select * from jsonb_array_elements(p -> 'sabores') loop
    n := n + 1;
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada sabor.'; end if;
    insert into deusede.churrasquinho_sabores (nome, ordem, ativo)
    values (btrim(x ->> 'nome'), n, coalesce((x ->> 'ativo')::boolean, true))
    on conflict (nome) do update set ordem = excluded.ordem, ativo = excluded.ativo;
  end loop;
  return deusede.churrasquinho_catalogo('{"todos": true}');
end $$;

alter function deusede.churrasquinho_catalogo(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.churrasquinho_salvar(jsonb) set timezone to 'America/Sao_Paulo';
