-- =====================================================================
-- DEU SEDE! — Migração 0051: NOME ATUAL DO PRODUTO NAS ENTRADAS POR NOTA.
--
-- Ao renomear um produto, o detalhe das entradas por nota (Estoque →
-- Entradas por nota) continuava com o nome antigo, guardado no dia da
-- entrada. Agora mostra o nome de hoje do produto (o nome da época fica
-- guardado em nome_na_entrada). Saldo e movimentações já usavam o nome atual.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0025. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.obter_entrada_nota(p jsonb)
returns jsonb language sql stable as $$
  select to_jsonb(n) || jsonb_build_object(
    'numero_formatado', deusede.formatar_numero('ENT', n.numero),
    'criado_por_nome', (select nullif(pf.nome, '') from deusede.perfis pf where pf.id = n.created_by),
    -- nome de hoje do produto (se foi renomeado depois); o da época fica em nome_na_entrada
    'itens', coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('produto_nome', coalesce(pr.nome, i.produto_nome), 'nome_na_entrada', i.produto_nome)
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
