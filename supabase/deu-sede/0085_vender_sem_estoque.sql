-- 0085: o PDV vende mesmo sem estoque.
-- A venda nunca é recusada por falta de saldo: a baixa acontece igual e o
-- estoque do produto pode ficar negativo. Só tira a trava de registrar_venda
-- (o resto da função continua como está no banco).
do $mig$
declare
  d text := pg_get_functiondef('deusede.registrar_venda(jsonb)'::regprocedure);
  trava text := $t$raise exception 'Estoque insuficiente de "%": saldo de % unidade(s), a venda pede %.', r.nome, trim_scale(v_saldo), trim_scale(r.qtd_un);$t$;
begin
  if position(trava in d) = 0 then
    raise exception 'registrar_venda: trava de estoque não encontrada (já removida?)';
  end if;
  d := replace(d, trava, 'null; -- 0085: vende mesmo sem estoque; o saldo pode ficar negativo');
  execute d;
end
$mig$;
