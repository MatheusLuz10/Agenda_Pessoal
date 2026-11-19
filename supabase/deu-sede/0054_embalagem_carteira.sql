-- =====================================================================
-- DEU SEDE! — Migração 0054: EMBALAGEM "CARTEIRA" (cigarro).
--
-- Cigarro: cadastre como Carteira c/ 20. O estoque fica em cigarros
-- (unidades) e o PDV vende a carteira fechada ou o cigarro solto (a
-- granel) — vender solto vai tirando da carteira aberta, sem precisar
-- "abrir" nada. Preço da carteira e preço do cigarro solto são separados.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0001. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.embalagem_valida(tipo text)
returns boolean language sql immutable as $$
  select tipo in ('caixa', 'fardo', 'pack', 'engradado', 'garrafao', 'carteira', 'unidade', 'outro')
$$;
