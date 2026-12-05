-- =====================================================================
-- DEU SEDE! — Migração 0079: o CHURRASQUINHO puxa o preço dos espetinhos
-- cadastrados no PDV.
--
-- O QUE MUDA NO BANCO:
--   * churrasquinho_tipos ganha a coluna produto_id: o tipo fica ligado a um
--     produto e o preço passa a ser o PREÇO DE VENDA desse produto (mudou em
--     Produtos, o churrasquinho muda junto). Sem produto ligado (ou com o
--     produto desativado), vale o preço próprio do tipo;
--   * liga uma vez: Simples -> "Espetinho Simples" e Completo -> "Espetinho
--     completo" (se existirem e o tipo ainda não estiver ligado);
--   * churrasquinho_catalogo e churrasquinho_salvar passam a ler/gravar a
--     ligação (o salvar continua com as conferências da 0077: código sem
--     acento, nome sem "·", preço de R$ 0 a R$ 1.000);
--   * juntar_produtos: se o produto repetido estava ligado a um tipo, a
--     ligação passa para o produto que fica (igual à da 0078 + 1 linha).
-- NÃO MUDA: os produtos (nome, preço, estoque), vendas, caixa. O
-- churrasquinho continua sem estoque: só LÊ o preço do produto.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0078. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.churrasquinho_tipos add column if not exists produto_id uuid references deusede.produtos (id) on delete set null;

update deusede.churrasquinho_tipos t set produto_id = (select p.id from deusede.produtos p where p.ativo and lower(btrim(p.nome)) = 'espetinho simples' order by p.created_at limit 1)
 where t.codigo = 'simples' and t.produto_id is null;
update deusede.churrasquinho_tipos t set produto_id = (select p.id from deusede.produtos p where p.ativo and lower(btrim(p.nome)) = 'espetinho completo' order by p.created_at limit 1)
 where t.codigo = 'completo' and t.produto_id is null;

-- preço do tipo: o do produto ligado (ativo e com preço de venda); senão o próprio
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
        from deusede.churrasquinho_tipos t left join deusede.produtos pr on pr.id = t.produto_id and pr.ativo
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
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada tipo.'; end if;
    if x ->> 'nome' like '%·%' then raise exception 'O nome do tipo não pode ter "·".'; end if;
    v_cod := coalesce(nullif(x ->> 'codigo', ''), regexp_replace(lower(translate(btrim(x ->> 'nome'), 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'aaaaeeiooouucAAAAEEIOOOUUC')), '[^a-z0-9]+', '_', 'g'));
    v_cod := lower(left(trim(both '_' from v_cod), 30));
    if v_cod !~ '^[a-z0-9_]{2,30}$' then raise exception 'O nome do tipo "%" precisa ter letras ou números.', x ->> 'nome'; end if;
    v_prod := nullif(x ->> 'produto_id', '')::uuid;
    if v_prod is not null and not exists (select 1 from deusede.produtos where id = v_prod and ativo) then
      raise exception 'O produto ligado ao tipo "%" não existe mais ou foi desativado.', x ->> 'nome';
    end if;
    -- preço próprio: obrigatório sem produto ligado; com produto, é o que vale se a ligação sair
    if (v_prod is null and (x ->> 'preco') is null)
       or ((x ->> 'preco') is not null and ((x ->> 'preco')::numeric < 0 or (x ->> 'preco')::numeric > 1000)) then
      raise exception 'Preço inválido no tipo "%" (de R$ 0 a R$ 1.000).', x ->> 'nome';
    end if;
    insert into deusede.churrasquinho_tipos (codigo, nome, preco, descricao, ordem, ativo, produto_id)
    values (v_cod, btrim(x ->> 'nome'), round(coalesce((x ->> 'preco')::numeric, 0), 2), left(btrim(coalesce(x ->> 'descricao', '')), 120), n, coalesce((x ->> 'ativo')::boolean, true), v_prod)
    on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, descricao = excluded.descricao, ordem = excluded.ordem, ativo = excluded.ativo, produto_id = excluded.produto_id;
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

-- juntar_produtos: igual à da 0078, mais a ligação do churrasquinho (marcada abaixo)
create or replace function deusede.juntar_produtos(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_or deusede.produtos; v_de deusede.produtos;
  v_mov int; v_notas int; v_vendas int; v_ped int := 0; n int; v_conflito text;
  r record;
begin
  perform deusede.exigir_edicao();
  select * into v_or from deusede.produtos where id = deusede.uid(p, 'origem_id') for update;
  select * into v_de from deusede.produtos where id = deusede.uid(p, 'destino_id') for update;
  if v_or.id is null or v_de.id is null then raise exception 'Produto não encontrado.'; end if;
  if v_or.id = v_de.id then raise exception 'Escolha dois produtos diferentes.'; end if;
  -- pedido com os dois na mesma embalagem viraria item repetido: avisa antes
  select deusede.formatar_numero('PED', pe.numero) into v_conflito
    from deusede.pedido_itens a
    join deusede.pedido_itens b on b.pedido_id = a.pedido_id and b.tipo_embalagem = a.tipo_embalagem
                               and b.unidades_por_embalagem = a.unidades_por_embalagem and b.produto_id = v_de.id
    join deusede.pedidos pe on pe.id = a.pedido_id
   where a.produto_id = v_or.id
   limit 1;
  if v_conflito is not null then
    raise exception 'O pedido % tem os dois produtos na mesma embalagem. Tire um deles do pedido antes de juntar.', v_conflito;
  end if;

  perform set_config('deusede.juntando_produtos', txid_current()::text, true);

  update deusede.estoque_movimentos set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_mov = row_count;
  update deusede.notas_entrada_itens set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_notas = row_count;
  update deusede.venda_itens set produto_id = v_de.id where produto_id = v_or.id;
  get diagnostics v_vendas = row_count;
  update deusede.historico_precos set produto_id = v_de.id where produto_id = v_or.id;
  -- itens de pedido: liberados pedido a pedido (trava dos pedidos enviados)
  for r in select distinct pedido_id from deusede.pedido_itens where produto_id = v_or.id loop
    perform set_config('deusede.editando_itens_pedido', r.pedido_id::text, true);
    update deusede.pedido_itens set produto_id = v_de.id where produto_id = v_or.id and pedido_id = r.pedido_id;
    get diagnostics n = row_count;
    v_ped := v_ped + n;
  end loop;
  perform set_config('deusede.editando_itens_pedido', '', true);
  if to_regclass('deusede.cotacao_itens') is not null then
    execute 'update deusede.cotacao_itens set produto_id = $1 where produto_id = $2' using v_de.id, v_or.id;
  end if;

  -- preços dos fornecedores: o vínculo não troca de produto; cria no original o que falta
  for r in select * from deusede.fornecedor_produtos where produto_id = v_or.id loop
    if exists (select 1 from deusede.fornecedor_produtos f
                where f.fornecedor_id = r.fornecedor_id and f.produto_id = v_de.id
                  and f.tipo_embalagem = r.tipo_embalagem and f.unidades_por_embalagem = r.unidades_por_embalagem) then
      update deusede.fornecedor_produtos f set preco_atual = r.preco_atual, preco_origem = r.preco_origem
       where f.fornecedor_id = r.fornecedor_id and f.produto_id = v_de.id
         and f.tipo_embalagem = r.tipo_embalagem and f.unidades_por_embalagem = r.unidades_por_embalagem
         and f.preco_atual is null and r.preco_atual is not null;
    else
      insert into deusede.fornecedor_produtos (fornecedor_id, produto_id, codigo_no_fornecedor, tipo_embalagem, unidades_por_embalagem, preco_atual, preco_origem, ativo)
      values (r.fornecedor_id, v_de.id, r.codigo_no_fornecedor, r.tipo_embalagem, r.unidades_por_embalagem, r.preco_atual,
              case when r.preco_origem = 'cotacao' then 'manual' else r.preco_origem end, r.ativo);
    end if;
  end loop;
  delete from deusede.fornecedor_produtos where produto_id = v_or.id;

  -- combos (0064): o produto de dentro do combo passa a ser o destino
  update deusede.combo_itens d set quantidade = d.quantidade + o.quantidade
    from deusede.combo_itens o where o.produto_id = v_or.id and d.produto_id = v_de.id and d.combo_id = o.combo_id;
  delete from deusede.combo_itens o where o.produto_id = v_or.id
     and exists (select 1 from deusede.combo_itens d where d.combo_id = o.combo_id and d.produto_id = v_de.id);
  update deusede.combo_itens set produto_id = v_de.id where produto_id = v_or.id;
  -- churrasquinho (0079): o tipo ligado ao repetido passa a puxar o preço do que fica
  update deusede.churrasquinho_tipos set produto_id = v_de.id where produto_id = v_or.id;
  delete from deusede.produtos where id = v_or.id;
  -- o original fica com o código e o custo do repetido, se não tinha
  update deusede.produtos set
    codigo = coalesce(codigo, case when v_or.codigo is not null and not exists (select 1 from deusede.produtos x where x.codigo = v_or.codigo) then v_or.codigo end),
    custo_referencia = coalesce(custo_referencia, v_or.custo_referencia),
    updated_at = now()
  where id = v_de.id;
  perform set_config('deusede.juntando_produtos', '', true);

  return jsonb_build_object('destino', v_de.nome, 'origem', v_or.nome, 'movimentos', v_mov, 'notas', v_notas, 'vendas', v_vendas, 'pedidos', v_ped);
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
