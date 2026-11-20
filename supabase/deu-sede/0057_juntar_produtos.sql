-- =====================================================================
-- DEU SEDE! — Migração 0057: JUNTAR PRODUTO REPETIDO NO ORIGINAL.
--
-- Quando a entrada por nota (Colar lista) cria um produto novo com o nome
-- da nota ("CERV SKOL LT 350ML") para um produto que já existia ("Cerveja
-- Skol Pilsen Lata 350 ml"), a quantidade entra no novo e o original
-- continua "sem estoque". juntar_produtos(p { origem_id, destino_id }) leva
-- TUDO do repetido (origem) para o original (destino) e apaga o repetido:
--   * entradas/saídas de estoque (o saldo passa para o original);
--   * itens das notas de entrada, das vendas e dos pedidos;
--   * histórico de preços e preços dos fornecedores (o do original vale;
--     se o original não tinha preço naquele fornecedor, fica o do repetido);
--   * item do Braseiro ligado ao estoque.
-- Só administrador/comprador. Registros permanentes continuam protegidos
-- para qualquer outro acesso (a liberação vale só dentro desta função).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0049. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.tg_somente_inclusao()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE'
     and current_setting('deusede.excluindo_produto', true) = 'on'
     and current_user not in ('anon', 'authenticated') then
    return old;
  end if;
  -- juntar produtos (0057): só troca o produto, dentro da mesma transação e
  -- só dentro da função (security definer), como na exclusão acima
  if tg_op = 'UPDATE'
     and current_setting('deusede.juntando_produtos', true) = txid_current()::text
     and current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  raise exception 'Registros de % são permanentes e não podem ser alterados nem excluídos.', tg_table_name;
end $$;

-- p: { origem_id, destino_id } -> { destino, movimentos, notas, vendas, pedidos }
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
  update deusede.braseiro_itens set produto_estoque_id = v_de.id where produto_estoque_id = v_or.id;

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

  -- bebida marcada no cardápio do cliente (0045)
  if exists (select 1 from information_schema.columns where table_schema = 'deusede' and table_name = 'braseiro_cardapio_info' and column_name = 'bebidas_no_cardapio') then
    execute 'update deusede.braseiro_cardapio_info set bebidas_no_cardapio = array_remove(array_replace(bebidas_no_cardapio, $1, $2), null) where $1 = any(bebidas_no_cardapio)' using v_or.id, v_de.id;
  end if;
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

grant execute on function deusede.juntar_produtos(jsonb) to authenticated;
revoke execute on function deusede.juntar_produtos(jsonb) from anon, public;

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
