-- =====================================================================
-- 0131: DESCONTO DENTRO DA COMANDA.
--
-- Pedido do dono (01/01): "eu quero dar desconto dentro da comanda, tá?
-- Não quero dar desconto somente na venda."
--
-- O desconto fica guardado na comanda (todos os aparelhos veem), já sai no
-- total da mesa e, quando a comanda toda é recebida no PDV, vai junto para a
-- venda como o "Desconto" da venda (o mesmo campo que o PDV já tinha).
--
-- Acrescenta (só acrescenta):
--   * colunas novas na tabela comandas: desconto, desconto_tipo
--     ('valor' = R$ ou 'porcentagem' = %), desconto_por e desconto_em
--     (quem deu e quando). Ficam vazias em todas as comandas que já existem
--     (vazio = sem desconto);
--   * função nova comanda_desconto (quem vende põe, troca ou tira o desconto
--     de uma comanda aberta ou de um fiado);
--   * comandas_listar devolve também "desconto", "desconto_tipo" e
--     "desconto_por" (o resto da lista fica igual ao que está no banco hoje,
--     da 0122).
-- NÃO MUDA: nenhum dado que já existe; comandas, itens, pagamentos,
-- fiados, vendas, estoque, caixa, preços.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0122. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.comandas add column if not exists desconto numeric(12,2);
alter table deusede.comandas add column if not exists desconto_tipo text;
alter table deusede.comandas add column if not exists desconto_por text;
alter table deusede.comandas add column if not exists desconto_em timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'comandas_desconto_check') then
    alter table deusede.comandas add constraint comandas_desconto_check check (
      (desconto is null and desconto_tipo is null)
      or (desconto > 0 and desconto_tipo = 'valor')
      or (desconto > 0 and desconto <= 100 and desconto_tipo = 'porcentagem'));
  end if;
end $$;

-- p: { id, desconto, desconto_tipo ('valor' | 'porcentagem'), quem }
-- desconto vazio ou 0 tira o desconto
create or replace function deusede.comanda_desconto(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_desc numeric := round(coalesce(deusede.num(p, 'desconto'), 0), 2);
  v_tipo text := coalesce(nullif(deusede.txt(p, 'desconto_tipo'), ''), 'valor');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer nas comandas.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda já foi fechada.'; end if;
  if v_tipo not in ('valor', 'porcentagem') then raise exception 'Tipo de desconto inválido.'; end if;
  if v_desc < 0 then raise exception 'O desconto não pode ser negativo.'; end if;
  if v_tipo = 'porcentagem' and v_desc > 100 then raise exception 'O desconto passa de 100%%.'; end if;
  if v_desc = 0 then
    update deusede.comandas set desconto = null, desconto_tipo = null, desconto_por = null, desconto_em = null
     where id = v.id returning * into v;
  else
    update deusede.comandas
       set desconto = v_desc, desconto_tipo = v_tipo,
           desconto_por = nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), desconto_em = now()
     where id = v.id returning * into v;
  end if;
  return to_jsonb(v);
end $$;
grant execute on function deusede.comanda_desconto(jsonb) to authenticated;
revoke execute on function deusede.comanda_desconto(jsonb) from anon, public;
alter function deusede.comanda_desconto(jsonb) set timezone to 'America/Sao_Paulo';

-- a lista que está no banco hoje (0122) + "desconto", "desconto_tipo", "desconto_por"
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
          'desconto', c.desconto, 'desconto_tipo', c.desconto_tipo, 'desconto_por', c.desconto_por,
          'total', coalesce((select round(sum(round(i.quantidade * i.preco_unitario, 2)), 2) from deusede.comanda_itens i where i.comanda_id = c.id), 0),
          'itens', coalesce((select jsonb_agg(jsonb_build_object(
              'id', i.id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'descricao', i.descricao,
              'unidade_venda', i.unidade_venda, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
              'lancado_por', i.lancado_por, 'lancado_em', i.lancado_em) order by i.lancado_em, i.id)
            from deusede.comanda_itens i where i.comanda_id = c.id), '[]'),
          'pago', deusede.comanda_pago(c.id),
          'pagamentos', coalesce((select jsonb_agg(jsonb_build_object(
              'id', g.id, 'forma', g.forma, 'valor', g.valor, 'feito_por', g.feito_por, 'feito_em', g.feito_em) order by g.feito_em, g.id)
            from deusede.comanda_pagamentos g where g.comanda_id = c.id and g.status = 'aberto'), '[]'),
          'juntadas', coalesce((select jsonb_agg(jsonb_build_object(
              'numero', j.origem_numero, 'mesa', j.origem_mesa, 'nome', j.origem_nome, 'status', j.origem_status,
              'total', j.total, 'feita_por', j.feita_por, 'feita_em', j.feita_em) order by j.feita_em, j.origem_numero)
            from deusede.comanda_juntadas j where j.destino_id = c.id), '[]'))
        order by c.mesa nulls last, c.aberta_em)
        from deusede.comandas c
       where c.status in ('aberta', 'fiado') or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
end $$;
alter function deusede.comandas_listar(jsonb) set timezone to 'America/Sao_Paulo';
