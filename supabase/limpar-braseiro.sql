-- =====================================================================
-- BRASEIRO — LIMPEZA DO BANCO (começar do zero)
--
-- FICA:
--   * os insumos cadastrados no dia 25/11/2026 (horário de Brasília),
--     com as compras e o estoque lançados para eles;
--   * as configurações do Braseiro (carvão, margem, tempero por espeto),
--     os nomes dos formatos (simples, jantinha, coberto...) e as
--     informações do cardápio (endereço, WhatsApp...).
--
-- SAI (só tabelas do BRASEIRO):
--   * todos os outros insumos, com as compras e movimentos deles;
--   * todos os espetinhos e itens (braseiro_itens) e todas as receitas
--     (o que vai em cada espeto e em cada formato);
--   * todas as vendas do Braseiro e os itens delas;
--   * os preparos do dia (histórico) e os gastos operacionais;
--   * baixas de estoque por venda dos insumos que ficam.
--
-- NÃO MEXE na DEU SEDE!: produtos, estoque das bebidas, vendas (inclusive
-- as bebidas vendidas pelo Braseiro), caixa e financeiro continuam iguais.
--
-- COMO USAR (SQL Editor do Supabase):
--   1) Rode só a PARTE 1 e confira os números (nada é apagado).
--   2) Se estiver certo, rode a PARTE 2. Ela é tudo-ou-nada: se der
--      qualquer erro, nada é apagado.
--   NÃO DÁ PARA DESFAZER depois da PARTE 2.
-- =====================================================================


-- ============ PARTE 1 — CONFERIR (não apaga nada) ============
select 'Insumos que FICAM (cadastrados em 25/11/2026)' as o_que, count(*)::text as quantos,
       coalesce(string_agg(nome, ', ' order by nome), '—') as quais
  from deusede.braseiro_insumos
 where (created_at at time zone 'America/Sao_Paulo')::date = date '2026-11-25'
union all
select 'Insumos que SAEM', count(*)::text, coalesce(string_agg(nome, ', ' order by nome), '—')
  from deusede.braseiro_insumos
 where (created_at at time zone 'America/Sao_Paulo')::date <> date '2026-11-25'
union all
select 'Compras que SAEM', count(*)::text, '' from deusede.braseiro_compras c
  join deusede.braseiro_insumos i on i.id = c.insumo_id
 where (i.created_at at time zone 'America/Sao_Paulo')::date <> date '2026-11-25'
union all
select 'Movimentos de estoque que SAEM', count(*)::text, '' from deusede.braseiro_movimentos m
  join deusede.braseiro_insumos i on i.id = m.insumo_id
 where (i.created_at at time zone 'America/Sao_Paulo')::date <> date '2026-11-25' or m.tipo = 'venda'
union all
select 'Espetinhos e itens que SAEM', count(*)::text, coalesce(string_agg(nome, ', ' order by nome), '—') from deusede.braseiro_itens
union all
select 'Receitas dos espetos que SAEM', count(*)::text, '' from deusede.braseiro_receitas
union all
select 'Receitas dos formatos que SAEM', count(*)::text, '' from deusede.braseiro_formato_receitas
union all
select 'Vendas do Braseiro que SAEM', count(*)::text, '' from deusede.braseiro_vendas
union all
select 'Preparos (histórico) que SAEM', count(*)::text, '' from deusede.braseiro_preparos
union all
select 'Gastos operacionais que SAEM', count(*)::text, '' from deusede.braseiro_gastos_operacionais;


-- ============ PARTE 2 — APAGAR (rode depois de conferir) ============
do $$
declare
  v_dia constant date := date '2026-11-25';
  v_ficam int;
begin
  select count(*) into v_ficam from deusede.braseiro_insumos
   where (created_at at time zone 'America/Sao_Paulo')::date = v_dia;
  -- trava de segurança: sem nenhum insumo do dia, para tudo (não apaga nada)
  if v_ficam = 0 then
    raise exception 'Nenhum insumo cadastrado em %. Nada foi apagado.', to_char(v_dia, 'DD/MM/YYYY');
  end if;

  -- vendas do Braseiro (as vendas de bebidas da DEU SEDE ficam)
  delete from deusede.braseiro_venda_itens;
  delete from deusede.braseiro_vendas;
  -- histórico de preparos e gastos
  delete from deusede.braseiro_preparos;
  delete from deusede.braseiro_gastos_operacionais;
  -- receitas, espetinhos e itens
  delete from deusede.braseiro_receitas;
  delete from deusede.braseiro_formato_receitas;
  delete from deusede.braseiro_itens;
  -- estoque: movimentos e compras dos insumos que saem; baixas por venda
  delete from deusede.braseiro_movimentos m
   using deusede.braseiro_insumos i
   where i.id = m.insumo_id
     and ((i.created_at at time zone 'America/Sao_Paulo')::date <> v_dia or m.tipo = 'venda');
  delete from deusede.braseiro_compras c
   using deusede.braseiro_insumos i
   where i.id = c.insumo_id and (i.created_at at time zone 'America/Sao_Paulo')::date <> v_dia;
  delete from deusede.braseiro_insumos
   where (created_at at time zone 'America/Sao_Paulo')::date <> v_dia;

  raise notice 'Braseiro limpo: ficaram % insumos de %.', v_ficam, to_char(v_dia, 'DD/MM/YYYY');
end $$;

-- Depois da PARTE 2, para conferir o que ficou:
-- select nome, tipo, unidade from deusede.braseiro_insumos order by nome;
