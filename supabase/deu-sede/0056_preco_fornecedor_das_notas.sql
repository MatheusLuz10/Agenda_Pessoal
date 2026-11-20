-- =====================================================================
-- DEU SEDE! — Migração 0056: PREÇO NO FORNECEDOR VINDO DAS NOTAS.
--
-- Em Fornecedores → "Produtos que vende", produto ligado ao fornecedor sem
-- preço aparecia com "—", mesmo tendo nota daquele fornecedor com preço.
-- Esta migração preenche, em cada vínculo SEM preço, o preço da nota mais
-- recente daquele fornecedor para aquele produto (convertido para a
-- embalagem do vínculo). Não mexe em vínculo que já tem preço. O histórico
-- de preços registra a mudança (origem "nota").
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0042. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

update deusede.fornecedor_produtos fp
   set preco_atual = u.preco,
       preco_origem = 'nota'
  from (
    select distinct on (v.id) v.id,
           round(i.preco_embalagem / i.unidades_por_embalagem * v.unidades_por_embalagem, 2) as preco
      from deusede.fornecedor_produtos v
      join deusede.notas_entrada n on n.fornecedor_id = v.fornecedor_id
      join deusede.notas_entrada_itens i on i.nota_id = n.id and i.produto_id = v.produto_id
     where v.preco_atual is null and i.preco_embalagem is not null and i.preco_embalagem > 0
     order by v.id, n.data_entrada desc, n.created_at desc
  ) u
 where fp.id = u.id and fp.preco_atual is null;
