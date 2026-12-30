-- =====================================================================
-- 0118: OBSERVAÇÃO NA COMANDA.
--
-- Pedido do dono (29/12): "quero uma telinha de observação embaixo" da
-- comanda do PDV. A observação fica guardada na comanda (todos os aparelhos
-- veem) e, quando a comanda é recebida no PDV, vai junto para a venda
-- (no campo de observações que a venda já tinha).
--
-- Acrescenta (só acrescenta):
--   * coluna nova "observacao" na tabela comandas (vazia em todas as
--     comandas que já existem);
--   * função nova comanda_observacao (quem vende escreve, troca ou apaga a
--     observação de uma comanda aberta ou de um fiado);
--   * comandas_listar devolve também "observacao" (o resto da lista fica
--     igual à da 0115).
-- NÃO MUDA: nenhum dado que já existe; comandas, itens, pagamentos,
-- fiados, vendas, estoque, caixa, preços.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0117. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.comandas add column if not exists observacao text;

-- p: { id, observacao } (vazio apaga a observação)
create or replace function deusede.comanda_observacao(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_obs text := nullif(btrim(coalesce(deusede.txt(p, 'observacao'), '')), '');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer nas comandas.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda já foi fechada.'; end if;
  if length(coalesce(v_obs, '')) > 300 then raise exception 'Observação muito longa (até 300 letras).'; end if;
  update deusede.comandas set observacao = v_obs where id = v.id returning * into v;
  return to_jsonb(v);
end $$;
grant execute on function deusede.comanda_observacao(jsonb) to authenticated;
revoke execute on function deusede.comanda_observacao(jsonb) from anon, public;
alter function deusede.comanda_observacao(jsonb) set timezone to 'America/Sao_Paulo';

-- a lista da 0115 + "observacao"
create or replace function deusede.comandas_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao PDV.'; end if;
  return jsonb_build_object(
    'qtd_mesas', (select qtd_mesas from deusede.comanda_config where id = 1),
    'ordem_mesas', (select to_jsonb(ordem_mesas) from deusede.comanda_config where id = 1),
    'comandas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'numero', c.numero, 'mesa', c.mesa, 'nome', c.nome, 'status', c.status,
          'aberta_por', c.aberta_por, 'aberta_em', c.aberta_em,
          'fiado_em', c.fiado_em, 'fiado_por', c.fiado_por, 'fiado_obs', c.fiado_obs,
          'observacao', c.observacao,
          'total', coalesce((select round(sum(round(i.quantidade * i.preco_unitario, 2)), 2) from deusede.comanda_itens i where i.comanda_id = c.id), 0),
          'itens', coalesce((select jsonb_agg(jsonb_build_object(
              'id', i.id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'descricao', i.descricao,
              'unidade_venda', i.unidade_venda, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
              'lancado_por', i.lancado_por, 'lancado_em', i.lancado_em) order by i.lancado_em, i.id)
            from deusede.comanda_itens i where i.comanda_id = c.id), '[]'),
          'pago', deusede.comanda_pago(c.id),
          'pagamentos', coalesce((select jsonb_agg(jsonb_build_object(
              'id', g.id, 'forma', g.forma, 'valor', g.valor, 'feito_por', g.feito_por, 'feito_em', g.feito_em) order by g.feito_em, g.id)
            from deusede.comanda_pagamentos g where g.comanda_id = c.id and g.status = 'aberto'), '[]'))
        order by c.mesa nulls last, c.aberta_em)
        from deusede.comandas c
       where c.status in ('aberta', 'fiado') or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
end $$;
alter function deusede.comandas_listar(jsonb) set timezone to 'America/Sao_Paulo';
