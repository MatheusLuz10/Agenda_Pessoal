-- =====================================================================
-- DEU SEDE! — Migração 0031: PDV DO CHURRASQUINHO (BRASEIRO).
--
-- O BRASEIRO passa a vender por um PDV (igual ao da DEU SEDE!), e as
-- BEBIDAS vêm direto do estoque da DEU SEDE!:
--
--   * braseiro_registrar_venda_pdv(p): uma venda do churrasquinho, numa
--     transação só:
--       - espetinhos, acompanhamentos e combos (itens do cardápio do
--         Braseiro) viram a venda do Braseiro (braseiro_vendas): é só isso
--         que o painel do Braseiro soma;
--       - as bebidas (produtos da DEU SEDE!) viram uma venda da DEU SEDE!
--         (dá baixa no estoque e entra no caixa da DEU SEDE!), com cliente
--         "Churrasquinho (Braseiro)" e a observação "Vendida no
--         churrasquinho (Braseiro)…", para o controle.
--     Se faltar estoque de qualquer coisa, nada é gravado.
--   * braseiro_vendas.venda_bebidas_id: liga a venda do Braseiro à venda
--     das bebidas na DEU SEDE!. Cancelar a comanda cancela as duas.
--   * Entra na lista do envio sem internet (0026).
--
-- Só acrescenta (as funções antigas continuam funcionando).
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.braseiro_vendas
  add column if not exists venda_bebidas_id uuid references deusede.vendas (id) on delete restrict;

-- Correção: a comanda (0029) usava "x" ao mesmo tempo como variável e como
-- nome nas consultas, e o banco recusava toda venda com "column reference
-- x is ambiguous". Mesma função, com o nome trocado para "it".
create or replace function deusede.braseiro_registrar_comanda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=coalesce(deusede.uid(p,'chave_idempotencia'),gen_random_uuid()); v_venda deusede.braseiro_vendas;
  v_total numeric:=0; v_forma text:=coalesce(deusede.txt(p,'forma_pagamento'),'dinheiro'); x jsonb; r record;
  v_saldo numeric; v_qtd numeric; v_custo numeric; v_id uuid;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v_venda from deusede.braseiro_vendas where chave_idempotencia=v_chave;
  if found then return to_jsonb(v_venda); end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens')=0 then raise exception 'Adicione itens à comanda.'; end if;
  if v_forma not in ('dinheiro','pix','debito','credito','outro') then raise exception 'Forma de pagamento inválida.'; end if;
  for x in select value from jsonb_array_elements(p->'itens') loop
    v_id:=deusede.uid(x,'item_id'); v_qtd:=deusede.num(x,'quantidade');
    if v_qtd is null or v_qtd<=0 or not exists(select 1 from deusede.braseiro_itens where id=v_id and not esgotado) then raise exception 'Item ou quantidade inválida.'; end if;
    select v_total+round(i.preco*v_qtd,2) into v_total from deusede.braseiro_itens i where i.id=v_id;
  end loop;
  -- Trava e confere todos os insumos antes de confirmar a venda.
  for r in
    select q.insumo_id,sum(q.quantidade) as quantidade from (
      select rec.insumo_id, rec.quantidade*deusede.num(it,'quantidade') as quantidade
      from jsonb_array_elements(p->'itens') it join deusede.braseiro_receitas rec on rec.item_id=deusede.uid(it,'item_id')
    ) q group by q.insumo_id order by q.insumo_id
  loop
    perform 1 from deusede.braseiro_insumos where id=r.insumo_id for update;
    select coalesce(sum(quantidade),0) into v_saldo from deusede.braseiro_movimentos where insumo_id=r.insumo_id;
    if v_saldo<r.quantidade then raise exception 'Estoque insuficiente de insumo do Braseiro (saldo %, pedido %).',trim_scale(v_saldo),trim_scale(r.quantidade); end if;
  end loop;
  insert into deusede.braseiro_vendas(chave_idempotencia,forma_pagamento,total) values(v_chave,v_forma,v_total) returning * into v_venda;
  for x in select value from jsonb_array_elements(p->'itens') loop
    v_id:=deusede.uid(x,'item_id'); v_qtd:=deusede.num(x,'quantidade');
    insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal)
      select v_venda.id,id,nome,v_qtd,preco,round(preco*v_qtd,2) from deusede.braseiro_itens where id=v_id;
  end loop;
  for r in
    select q.insumo_id,sum(q.quantidade) quantidade from (
      select rec.insumo_id,rec.quantidade*deusede.num(it,'quantidade') quantidade from jsonb_array_elements(p->'itens') it
        join deusede.braseiro_receitas rec on rec.item_id=deusede.uid(it,'item_id')
    ) q group by q.insumo_id order by q.insumo_id
  loop
    select coalesce(sum(valor_total)/nullif(sum(quantidade),0),0) into v_custo from deusede.braseiro_compras where insumo_id=r.insumo_id;
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
      values(r.insumo_id,'venda',-r.quantidade,v_custo,'Venda Braseiro #'||v_venda.numero,v_venda.id);
  end loop;
  -- Bebidas ligadas ao estoque DEU SEDE também usam a venda/baixa oficial do PDV.
  if exists(select 1 from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null) then
    perform deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia',v_chave,'forma_pagamento',v_forma,'cliente','Braseiro',
      'observacoes','Venda da comanda Braseiro #'||v_venda.numero,
      'itens',(select jsonb_agg(jsonb_build_object('produto_id',i.produto_estoque_id,'unidade_venda','unidade',
        'quantidade',deusede.num(it,'quantidade')*i.unidades_estoque,'preco_unitario',i.preco/i.unidades_estoque))
        from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null)
    ));
  end if;
  return to_jsonb(v_venda);
end $$;

-- chave da venda das bebidas na DEU SEDE!, tirada da chave da comanda
create or replace function deusede.braseiro_chave_bebidas(v_chave uuid)
returns uuid language sql immutable as $$
  select md5(v_chave::text || ':bebidas-deu-sede')::uuid
$$;

create or replace function deusede.braseiro_registrar_venda_pdv(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_forma text := coalesce(deusede.txt(p, 'forma_pagamento'), 'dinheiro');
  v_itens jsonb := coalesce(p -> 'itens', '[]'::jsonb);
  v_bebidas jsonb := coalesce(p -> 'bebidas', '[]'::jsonb);
  v_chave_beb uuid;
  v_br deusede.braseiro_vendas;
  v_beb jsonb;
  v_numero bigint;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  if v_chave is null then raise exception 'Venda sem chave.'; end if;
  if jsonb_typeof(v_itens) <> 'array' or jsonb_typeof(v_bebidas) <> 'array' then raise exception 'Itens inválidos.'; end if;
  if jsonb_array_length(v_itens) = 0 and jsonb_array_length(v_bebidas) = 0 then raise exception 'Adicione itens à venda.'; end if;
  v_chave_beb := deusede.braseiro_chave_bebidas(v_chave);

  -- já registrada (clique repetido ou envio repetido): devolve o que existe
  select * into v_br from deusede.braseiro_vendas where chave_idempotencia = v_chave;
  if found or exists (select 1 from deusede.vendas where chave_idempotencia = v_chave_beb) then
    return jsonb_build_object(
      'braseiro', case when v_br.id is null then null else to_jsonb(v_br) end,
      'bebidas', (select deusede.obter_venda(jsonb_build_object('id', id)) from deusede.vendas where chave_idempotencia = v_chave_beb));
  end if;

  -- 1) churrasquinho, acompanhamentos e combos: venda do Braseiro
  if jsonb_array_length(v_itens) > 0 then
    if exists (
      select 1 from jsonb_array_elements(v_itens) x
      join deusede.braseiro_itens i on i.id = deusede.uid(x, 'item_id')
      where i.categoria = 'bebidas'
    ) then
      raise exception 'As bebidas do Braseiro vêm do estoque da DEU SEDE!: escolha a bebida na categoria Bebidas do PDV.';
    end if;
    select * into v_br from jsonb_populate_record(null::deusede.braseiro_vendas,
      deusede.braseiro_registrar_comanda(jsonb_build_object('chave_idempotencia', v_chave, 'forma_pagamento', v_forma, 'itens', v_itens)));
    v_numero := v_br.numero;
  end if;

  -- 2) bebidas: venda da DEU SEDE! (baixa no estoque e caixa de lá)
  if jsonb_array_length(v_bebidas) > 0 then
    v_beb := deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia', v_chave_beb,
      'forma_pagamento', v_forma,
      'cliente', 'Churrasquinho (Braseiro)',
      'observacoes', 'Vendida no churrasquinho (Braseiro)' || coalesce(' — comanda #' || v_numero, ''),
      'itens', v_bebidas));
    if v_br.id is not null then
      update deusede.braseiro_vendas set venda_bebidas_id = (v_beb ->> 'id')::uuid where id = v_br.id returning * into v_br;
    end if;
  end if;

  return jsonb_build_object('braseiro', case when v_br.id is null then null else to_jsonb(v_br) end, 'bebidas', v_beb);
end $$;

-- Cancelar a comanda também cancela as bebidas vendidas com ela na DEU SEDE!
create or replace function deusede.braseiro_cancelar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_venda deusede.braseiro_vendas; v_motivo text:=btrim(coalesce(deusede.txt(p,'motivo'),'')); r record; v_deu_sede deusede.vendas;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cancela vendas do Braseiro.'; end if;
  select * into v_venda from deusede.braseiro_vendas where id=deusede.uid(p,'id') for update;
  if not found then raise exception 'Venda do Braseiro não encontrada.'; end if;
  if v_venda.status='cancelada' then
    if v_venda.motivo_cancelamento=v_motivo then return to_jsonb(v_venda); end if;
    raise exception 'Esta comanda já foi cancelada.';
  end if;
  if length(v_motivo)<5 then raise exception 'Informe o motivo do cancelamento (mínimo 5 letras).'; end if;
  -- venda antiga (bebida ligada ao estoque, mesma chave)
  select * into v_deu_sede from deusede.vendas where chave_idempotencia=v_venda.chave_idempotencia for update;
  if found and v_deu_sede.status='concluida' then
    perform deusede.cancelar_venda(jsonb_build_object('id',v_deu_sede.id,'motivo','Braseiro: '||v_motivo));
  end if;
  -- bebidas vendidas pelo PDV do churrasquinho (0031)
  if v_venda.venda_bebidas_id is not null then
    select * into v_deu_sede from deusede.vendas where id=v_venda.venda_bebidas_id for update;
    if found and v_deu_sede.status='concluida' then
      perform deusede.cancelar_venda(jsonb_build_object('id',v_deu_sede.id,'motivo','Braseiro: '||v_motivo));
    end if;
  end if;
  for r in select insumo_id,-quantidade as quantidade,custo_unitario from deusede.braseiro_movimentos where venda_id=v_venda.id and tipo='venda' loop
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
    values(r.insumo_id,'estorno_venda',r.quantidade,r.custo_unitario,'Estorno comanda #'||v_venda.numero||': '||v_motivo,v_venda.id);
  end loop;
  update deusede.braseiro_vendas set status='cancelada',cancelada_em=now(),motivo_cancelamento=v_motivo where id=v_venda.id returning * into v_venda;
  return to_jsonb(v_venda);
end $$;

-- Envio sem internet (0026): a venda do churrasquinho também pode esperar.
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
    'braseiro_registrar_venda_pdv'
  ]
$$;

revoke all on function deusede.braseiro_registrar_venda_pdv(jsonb) from anon;
grant execute on function deusede.braseiro_registrar_venda_pdv(jsonb) to authenticated;
grant execute on function deusede.braseiro_cancelar_venda(jsonb) to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.proname in ('braseiro_registrar_venda_pdv','braseiro_cancelar_venda','braseiro_chave_bebidas','braseiro_registrar_comanda')
  loop execute format('alter function %s set timezone to %L',f.assinatura,'America/Sao_Paulo'); end loop;
end $$;
