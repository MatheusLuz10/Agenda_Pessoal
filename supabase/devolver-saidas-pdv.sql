-- =====================================================================
-- DEU SEDE! — DEVOLVER AO SALDO DO CAIXA AS SAÍDAS DO PDV
--
-- O QUE FAZ: desfaz TODAS as saídas de dinheiro lançadas no PDV que ainda
-- não foram desfeitas, do mesmo jeito que o botão "Desfazer" fazia: para
-- cada saída entra um "Estorno da saída #N" com o mesmo valor, positivo.
-- O valor volta para o Saldo do caixa.
--   * NADA é apagado nem alterado: as saídas continuam no histórico,
--     marcadas como desfeitas (o registro do caixa não pode ser apagado);
--   * também guarda o saldo antes/depois de cada estorno (0073);
--   * não mexe em vendas, produtos, estoque, contas a pagar nem Braseiro.
--
-- COMO USAR (SQL Editor do Supabase):
--   1) Rode só a PARTE 1 e confira (não muda nada).
--   2) Rode a PARTE 2. É tudo-ou-nada. Pode rodar de novo: o que já foi
--      desfeito não é desfeito duas vezes.
-- =====================================================================


-- ============ PARTE 1 — CONFERIR (não muda nada) ============
select m.id as saida, to_char(m.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as quando,
       -m.valor as valor, m.descricao,
       deusede.saldo_caixa() as saldo_agora,
       deusede.saldo_caixa() + sum(-m.valor) over () as saldo_depois_de_devolver
  from deusede.caixa_movimentos m
 where m.origem = 'saida_pdv' and m.valor < 0
   and not exists (select 1 from deusede.caixa_movimentos e
                    where e.origem = 'saida_pdv' and e.valor > 0 and e.descricao like 'Estorno da saída #' || m.id || ':%')
 order by m.id;


-- ============ PARTE 2 — DEVOLVER (rode depois de conferir) ============
do $$
declare
  m record;
  v_id bigint;
  v_antes numeric;
  v_qtd int := 0;
  v_total numeric := 0;
begin
  perform pg_advisory_xact_lock(hashtext('deusede.saida_caixa'));
  for m in
    select * from deusede.caixa_movimentos s
     where s.origem = 'saida_pdv' and s.valor < 0
       and not exists (select 1 from deusede.caixa_movimentos e
                        where e.origem = 'saida_pdv' and e.valor > 0 and e.descricao like 'Estorno da saída #' || s.id || ':%')
     order by s.id
  loop
    v_antes := deusede.saldo_caixa();
    insert into deusede.caixa_movimentos (origem, valor, descricao)
    values ('saida_pdv', -m.valor, 'Estorno da saída #' || m.id || ': ' || m.descricao)
    returning id into v_id;
    if to_regclass('deusede.caixa_saidas_saldo') is not null then
      insert into deusede.caixa_saidas_saldo (movimento_id, saldo_antes, saldo_depois) values (v_id, v_antes, v_antes - m.valor);
    end if;
    v_qtd := v_qtd + 1;
    v_total := v_total - m.valor;
  end loop;
  raise notice 'Devolvidas % saídas (R$ %). Saldo do caixa agora: R$ %.', v_qtd, v_total, deusede.saldo_caixa();
end $$;

-- Para conferir depois:
-- select deusede.saldo_caixa();
