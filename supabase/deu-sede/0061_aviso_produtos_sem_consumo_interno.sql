-- =====================================================================
-- DEU SEDE! — Migração 0061: BOLINHA DE PRODUTOS SEM O CONSUMO INTERNO.
--
-- A bolinha vermelha de Produtos avisa "tem estoque e está sem preço de
-- venda". Produto de consumo interno (0046) nunca tem preço de venda (não
-- é vendido), então ele acendia a bolinha para sempre e o "Mostrar quais"
-- da aba Produtos ficava vazio. Agora o aviso conta só os produtos de
-- venda. O resto dos avisos não muda (igual à 0020).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0046. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

CREATE OR REPLACE FUNCTION deusede.avisos(p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET "TimeZone" TO 'America/Sao_Paulo'
AS $function$
declare
  v_so_pedidos boolean := deusede.e_so_pedidos();
begin
  if not deusede.pode_ler() then return '{}'::jsonb; end if;
  return jsonb_build_object(
    -- pedido realizado e ainda não enviado ao fornecedor
    'pedidos', (select count(*) from deusede.pedidos where status in ('em_elaboracao', 'aguardando_aprovacao', 'aprovado')),
    'contas', case when v_so_pedidos then 0 else
      (select count(*) from deusede.contas_pagar_parcelas where status = 'aberta' and vencimento <= current_date) end,
    -- pedido a caminho: falta receber
    'recebimentos', case when v_so_pedidos then 0 else
      (select count(*) from deusede.pedidos where status in ('enviado', 'confirmado', 'em_transporte', 'parcialmente_recebido')) end,
    'estoque', case when v_so_pedidos then 0 else
      (select count(*) from deusede.vw_estoque e join deusede.produtos pr on pr.id = e.produto_id where pr.ativo and e.abaixo_minimo) end,
    -- tem estoque para vender, mas não tem preço de venda (consumo interno não se vende: fica de fora)
    'produtos', case when v_so_pedidos then 0 else
      (select count(*) from deusede.vw_estoque e join deusede.produtos pr on pr.id = e.produto_id
        where pr.ativo and not coalesce(pr.consumo_interno, false)
          and e.saldo_unidades > 0 and pr.preco_venda is null and pr.preco_venda_embalagem is null) end
  );
end $function$;
