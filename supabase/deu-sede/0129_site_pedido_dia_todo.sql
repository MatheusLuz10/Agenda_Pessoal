-- =====================================================================
-- 0129: site aceita pedido para RETIRAR o dia todo (pedido do dono, 31/12)
-- MUDA (só a função): deusede.site_aberto. Retirada: terça a domingo, a
--   qualquer hora (antes: 14h à 1h; sexta e sábado 14h às 4h). Segunda
--   continua fechada. Entrega continua das 18h à meia-noite.
-- NÃO MUDA: nenhuma linha de tabela (produtos, preços, estoque, vendas,
--   caixa, pedidos). Pode rodar de novo. Para voltar ao horário antigo,
--   rode de novo a função da 0117.
-- =====================================================================
create or replace function deusede.site_aberto(p_tipo text, p_quando timestamptz default now())
returns boolean language sql stable set search_path = deusede as $$
  with l as (select p_quando at time zone 'America/Belem' as ts),
       d as (select (ts - interval '6 hours')::date as dia, ts from l),
       h as (select extract(isodow from dia)::int as sem, extract(epoch from ts - dia::timestamp) / 3600 as hora from d)
  select case
    when sem = 1 then false
    when p_tipo = 'entrega' then hora >= 18 and hora < 24
    else true end
  from h
$$;
revoke all on function deusede.site_aberto(text, timestamptz) from public, anon;
