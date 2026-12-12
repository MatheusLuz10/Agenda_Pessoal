-- =====================================================================
-- 0088: RECEBER PARTE DA COMANDA.
-- Na mesa, cada um paga o seu e vai embora: na comanda aberta, o botão
-- "Receber parte" escolhe os itens (e quantos) que serão pagos agora. Eles vão
-- para o PDV (venda normal: dinheiro, PIX, cartão, dividir, desconto...) e,
-- quando a venda é concluída, SAEM da comanda. A comanda continua aberta com o
-- resto; se não sobrar nada, ela fecha.
-- NOVO: tabela comanda_baixas (uma linha por venda, reenviar não duplica) e a
--   função comanda_baixar_itens; entra na lista do que funciona sem internet.
-- NÃO MUDA: vendas, estoque, caixa, produtos (a venda é a do PDV, como sempre).
-- Rodar depois da 0087. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.comanda_baixas (
  venda_chave uuid primary key,
  comanda_id uuid not null references deusede.comandas (id) on delete cascade,
  itens jsonb not null,
  feita_em timestamptz not null default now()
);
alter table deusede.comanda_baixas enable row level security;
revoke all on deusede.comanda_baixas from anon, authenticated;
grant all on deusede.comanda_baixas to service_role;

-- p: { id, venda_chave, itens: [{ item_id, quantidade }] }
-- A venda do PDV foi feita com parte da comanda: tira essas quantidades.
create or replace function deusede.comanda_baixar_itens(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_chave uuid := deusede.uid(p, 'venda_chave');
  r record;
  v_qtd numeric;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  if v_chave is null then raise exception 'Falta a chave da venda.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  -- reenvio (fila sem internet): já foi feito
  if exists (select 1 from deusede.comanda_baixas where venda_chave = v_chave) then
    return jsonb_build_object('ok', true);
  end if;
  if v.status <> 'aberta' then
    -- a venda já foi feita; só registra (não dá erro na fila)
    insert into deusede.comanda_baixas (venda_chave, comanda_id, itens) values (v_chave, v.id, coalesce(p -> 'itens', '[]'::jsonb));
    return jsonb_build_object('ok', true, 'aviso', 'A comanda já não estava aberta.');
  end if;

  for r in
    select (e ->> 'item_id')::uuid as item_id, (e ->> 'quantidade')::numeric as qtd
    from jsonb_array_elements(coalesce(p -> 'itens', '[]'::jsonb)) e
  loop
    if r.qtd is null or r.qtd <= 0 then continue; end if;
    select quantidade into v_qtd from deusede.comanda_itens where id = r.item_id and comanda_id = v.id for update;
    if v_qtd is null then continue; end if; -- já tirado por outro aparelho
    if r.qtd >= v_qtd then
      delete from deusede.comanda_itens where id = r.item_id;
    else
      update deusede.comanda_itens set quantidade = v_qtd - r.qtd where id = r.item_id;
    end if;
  end loop;

  insert into deusede.comanda_baixas (venda_chave, comanda_id, itens) values (v_chave, v.id, coalesce(p -> 'itens', '[]'::jsonb));

  -- não sobrou nada: a comanda fecha
  if not exists (select 1 from deusede.comanda_itens where comanda_id = v.id) then
    update deusede.comandas set status = 'fechada', fechada_em = coalesce(deusede.feito_em(), now()), venda_chave = v_chave where id = v.id;
    return jsonb_build_object('ok', true, 'fechou', true);
  end if;
  return jsonb_build_object('ok', true, 'fechou', false);
end $$;

grant execute on function deusede.comanda_baixar_itens(jsonb) to authenticated;
revoke execute on function deusede.comanda_baixar_itens(jsonb) from anon, public;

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
    'registrar_saida_caixa', 'comanda_fechar', 'comanda_baixar_itens'
  ]
$$;
