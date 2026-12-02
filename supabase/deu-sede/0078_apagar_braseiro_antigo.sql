-- =====================================================================
-- DEU SEDE! — Migração 0078: APAGAR O BRASEIRO ANTIGO.
--
-- O BRASEIRO ficou só com "Vendas Braseiro" (0077), que lê as vendas do
-- PDV da DEU SEDE!. Tudo o que era SÓ do Braseiro antigo sai do banco:
--   * as tabelas do Braseiro: cardápio e formatos, insumos, receitas,
--     compras, movimentos, preparos, custos, gastos, vendas próprias do
--     Braseiro e as entregas (pedidos, motoboys, propostas, configuração);
--   * as funções braseiro_* (menos braseiro_vendas_churrasquinho, da 0077),
--     inclusive as públicas sem login das entregas (0074) e do cardápio do
--     cliente (0045).
-- NÃO MUDA nenhum dado da DEU SEDE!: vendas (também as bebidas vendidas
-- pelo Braseiro, que já são vendas da DEU SEDE!), estoque, produtos, caixa,
-- financeiro, recados. Cinco funções da DEU SEDE! só perdem o trecho que
-- tocava nas tabelas do Braseiro (o resto fica igual):
--   excluir_venda, excluir_produtos_de_vez, juntar_produtos,
--   relatorio_consumo_pessoal (só o consumo da DEU SEDE!) e funcoes_offline.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0077. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- 1) As cinco funções da DEU SEDE! sem o Braseiro --------------------------

create or replace function deusede.excluir_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.vendas;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador exclui vendas.'; end if;
  select * into v from deusede.vendas where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Venda não encontrada.'; end if;

  perform set_config('deusede.excluindo_venda', txid_current()::text, true);
  perform set_config('deusede.excluindo_produto', 'on', true);  -- libera estoque e itens (registros permanentes)
  delete from deusede.caixa_movimentos where venda_id = v.id;
  delete from deusede.estoque_movimentos m using deusede.venda_itens i where m.venda_item_id = i.id and i.venda_id = v.id;
  delete from deusede.venda_itens where venda_id = v.id;
  delete from deusede.vendas where id = v.id;
  perform set_config('deusede.excluindo_produto', 'off', true);
  perform set_config('deusede.excluindo_venda', '', true);
  return jsonb_build_object('numero_formatado', deusede.formatar_numero('VEN', v.numero), 'total', v.total, 'status', v.status);
end $$;

create or replace function deusede.excluir_produtos_de_vez(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid; v_nome text;
  v_excluidos text[] := '{}';
  v_bloqueados jsonb := '[]';
begin
  perform deusede.exigir_edicao();
  if jsonb_typeof(p -> 'ids') is distinct from 'array' or jsonb_array_length(p -> 'ids') = 0 then
    raise exception 'Escolha ao menos um produto.';
  end if;

  for v_id in select distinct x::uuid from jsonb_array_elements_text(p -> 'ids') as x loop
    select nome into v_nome from deusede.produtos where id = v_id;
    if not found then continue; end if;
    if exists (select 1 from deusede.venda_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo', 'já foi vendido no PDV');
      continue;
    end if;
    if exists (select 1 from deusede.pedido_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo', 'está em pedido de compra');
      continue;
    end if;
    -- combos (0064/0068): produto de dentro de combo não sai (o combo usa ele)
    if exists (select 1 from deusede.combo_itens where produto_id = v_id) then
      v_bloqueados := v_bloqueados || jsonb_build_object('nome', v_nome, 'motivo',
        'está dentro do combo ' || (select string_agg(pc.nome, ', ' order by pc.nome)
                                      from deusede.combo_itens ci join deusede.combos pc on pc.id = ci.combo_id
                                     where ci.produto_id = v_id)
        || ' (tire do combo antes)');
      continue;
    end if;

    perform set_config('deusede.excluindo_produto', 'on', true);
    delete from deusede.estoque_movimentos where produto_id = v_id;
    delete from deusede.notas_entrada_itens where produto_id = v_id;
    delete from deusede.historico_precos where produto_id = v_id;
    if to_regclass('deusede.cotacao_itens') is not null then
      execute 'delete from deusede.cotacao_itens where produto_id = $1' using v_id;
    end if;
    delete from deusede.fornecedor_produtos where produto_id = v_id;
    delete from deusede.produtos where id = v_id;
    perform set_config('deusede.excluindo_produto', 'off', true);
    v_excluidos := v_excluidos || v_nome;
  end loop;

  return jsonb_build_object('excluidos', to_jsonb(v_excluidos), 'bloqueados', v_bloqueados);
end $$;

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

-- consumo pessoal: só o da DEU SEDE! (o do Braseiro vinha dos insumos, que saem)
create or replace function deusede.relatorio_consumo_pessoal(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, date_trunc('month', current_date)::date);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
  v_interno boolean := coalesce((p ->> 'incluir_interno')::boolean, false);
  v_antes int; v_mais_antigo date;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê o consumo pessoal.'; end if;

  select count(*), min(m.data_movimento) into v_antes, v_mais_antigo
    from deusede.estoque_movimentos m
   where m.tipo = 'saida' and m.origem = 'saida_manual' and deusede.e_consumo_pessoal(m.motivo, v_interno) and m.data_movimento < v_de;

  return jsonb_build_object('de', v_de, 'ate', v_ate, 'antes', v_antes, 'mais_antigo', v_mais_antigo, 'itens', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.quando desc)
    from (
      select 'deusede' as origem, m.id::text as id, m.created_at as quando, m.data_movimento as dia,
        pr.nome as produto, -m.quantidade_unidades as quantidade, 'un' as unidade,
        coalesce(m.custo_unitario,
          (select e.custo_unitario from deusede.estoque_movimentos e
            where e.produto_id = m.produto_id and e.tipo = 'entrada' and e.custo_unitario is not null and e.created_at <= m.created_at
            order by e.created_at desc limit 1),
          pr.custo_referencia) as custo_unitario,
        pr.preco_venda as preco_venda_unitario,
        m.motivo
      from deusede.estoque_movimentos m join deusede.produtos pr on pr.id = m.produto_id
      where m.tipo = 'saida' and m.origem = 'saida_manual' and deusede.e_consumo_pessoal(m.motivo, v_interno)
        and m.data_movimento between v_de and v_ate
    ) x), '[]'));
end $$;

-- envios sem internet: sai a venda do PDV antigo do Braseiro
create or replace function deusede.funcoes_offline()
returns text[] language sql immutable as $$
  select array[
    'registrar_venda', 'cancelar_venda',
    'salvar_produto', 'definir_ativo', 'excluir_produtos', 'salvar_categoria',
    'salvar_fornecedor', 'salvar_fornecedor_produto', 'salvar_empresa',
    'registrar_movimento_estoque', 'registrar_entrada_nota',
    'gerar_pedidos', 'atualizar_pedido', 'mudar_status_pedido', 'concluir_pedido',
    'registrar_recebimento', 'definir_compra_avulsa',
    'lancar_conta_pagar', 'pagar_parcela', 'estornar_parcela', 'cancelar_conta_pagar', 'movimentar_caixa',
    'registrar_saida_caixa', 'comanda_fechar'
  ]
$$;

-- 2) As funções do Braseiro antigo (antes das tabelas: algumas recebem uma
--    linha de tabela do Braseiro). Ficam as do BRASEIRO novo: a
--    braseiro_vendas_churrasquinho (0077) e as das notas de gastos (0081:
--    braseiro_nota_*, braseiro_notas_*), para esta migração poder rodar de
--    novo sem apagar o que veio depois.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('deusede', 'public') and p.proname like 'braseiro\_%'
       and p.proname !~ '^braseiro_(vendas_churrasquinho$|notas?_)'
  loop
    execute format('drop function %s', f.assinatura);
  end loop;
end $$;

-- 3) As tabelas do Braseiro antigo (sem cascade: se algo da DEU SEDE! ainda
--    usasse uma delas, o banco recusaria e nada seria apagado)
drop table if exists
  deusede.braseiro_propostas, deusede.braseiro_pedidos, deusede.braseiro_entregadores, deusede.braseiro_entrega_config,
  deusede.braseiro_venda_itens, deusede.braseiro_vendas,
  deusede.braseiro_preparos, deusede.braseiro_formato_receitas, deusede.braseiro_formatos, deusede.braseiro_receitas,
  deusede.braseiro_movimentos, deusede.braseiro_compras, deusede.braseiro_insumos,
  deusede.braseiro_gastos_operacionais, deusede.braseiro_config_custos,
  deusede.braseiro_cardapio_info, deusede.braseiro_itens;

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
