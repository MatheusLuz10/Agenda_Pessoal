-- =====================================================================
-- DEU SEDE! — Migração 0062: EMBALAGEM "MAÇO" (cigarro na compra).
--
-- Cigarro: o produto fica como Carteira c/ 20 (o PDV vende a carteira ou
-- o cigarro solto, a granel). Na compra (entrada por nota / fornecedor),
-- a embalagem "Maço" = 10 carteiras = 200 cigarros: 1 maço na nota põe
-- 200 cigarros no estoque.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0054. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.embalagem_valida(tipo text)
returns boolean language sql immutable as $$
  select tipo in ('caixa', 'fardo', 'pack', 'engradado', 'garrafao', 'carteira', 'maco', 'unidade', 'outro')
$$;
