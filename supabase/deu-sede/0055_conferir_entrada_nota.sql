-- =====================================================================
-- DEU SEDE! — Migração 0055: CONFERIR O QUE A NOTA LANÇOU NO ESTOQUE.
--
-- O detalhe da entrada por nota (Estoque → Entradas por nota) mostrava
-- "entrou X un" fazendo a conta na tela. Agora cada produto da nota traz
-- do banco o que realmente entrou no estoque por aquela linha (no_estoque)
-- e o saldo de hoje do produto (saldo_atual), além do código e se o
-- produto está ativo — para achar na hora quando a quantidade foi para
-- outro produto (ex.: um produto novo com nome parecido).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0051. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.obter_entrada_nota(p jsonb)
returns jsonb language sql stable as $$
  select to_jsonb(n) || jsonb_build_object(
    'numero_formatado', deusede.formatar_numero('ENT', n.numero),
    'criado_por_nome', (select nullif(pf.nome, '') from deusede.perfis pf where pf.id = n.created_by),
    -- nome de hoje do produto (se foi renomeado depois); o da época fica em nome_na_entrada
    'itens', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('produto_nome', coalesce(pr.nome, i.produto_nome), 'nome_na_entrada', i.produto_nome,
                        'codigo', pr.codigo, 'produto_ativo', pr.ativo,
                        -- o que esta linha da nota realmente lançou no estoque, e o saldo de hoje do produto
                        'no_estoque', coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.nota_item_id = i.id), 0),
                        'saldo_atual', (select e.saldo_unidades from deusede.vw_estoque e where e.produto_id = i.produto_id))
                        order by lower(coalesce(pr.nome, i.produto_nome)))
                       from deusede.notas_entrada_itens i left join deusede.produtos pr on pr.id = i.produto_id
                      where i.nota_id = n.id), '[]'),
    'total', coalesce((select sum(subtotal) from deusede.notas_entrada_itens i where i.nota_id = n.id), 0),
    'compra_avulsa', (
      select jsonb_build_object('pedido_id', v.id, 'numero_formatado', v.numero_formatado, 'valor_total', v.valor_total)
      from deusede.vw_pedidos v where v.nota_entrada_id = n.id
    )
  )
  from deusede.notas_entrada n where n.id = deusede.uid(p, 'id')
$$;
