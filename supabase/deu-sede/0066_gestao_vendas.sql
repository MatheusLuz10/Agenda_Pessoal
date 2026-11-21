-- =====================================================================
-- DEU SEDE! — Migração 0066: GESTÃO DE VENDAS DO PDV.
--
-- gestao_vendas(p { de, ate }) devolve as vendas do período (com as
-- partes do pagamento, custo, frete e quem vendeu) e os itens vendidos
-- (produto, categoria, quantidade, valor e custo). A tela "Gestão de
-- vendas" faz os filtros, os totais (ganho, dinheiro, PIX, débito,
-- crédito…), os resumos por dia, hora, produto e categoria, e o relatório
-- em PDF ou Word. Só lê: não muda nada no banco.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0063. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.gestao_vendas(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  if v_ate < v_de then raise exception 'A data final é antes da inicial.'; end if;
  if v_ate - v_de > 400 then raise exception 'Escolha um período de até 400 dias.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'vendas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', v.id, 'numero_formatado', deusede.formatar_numero('VEN', v.numero), 'created_at', v.created_at,
          'data', deusede.data_brasil(v.created_at),
          'hora', extract(hour from v.created_at at time zone 'America/Sao_Paulo')::int,
          'status', v.status, 'forma_pagamento', v.forma_pagamento,
          'pagamentos', coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))),
          'cliente', v.cliente, 'subtotal', v.subtotal,
          'desconto', v.desconto + coalesce((select sum(i.desconto_item) from deusede.venda_itens i where i.venda_id = v.id), 0),
          'total', v.total, 'custo_total', coalesce(v.custo_total, 0), 'taxa_entrega', v.taxa_entrega,
          'valor_recebido', v.valor_recebido, 'troco', v.troco,
          'motivo_cancelamento', v.motivo_cancelamento,
          'vendedor', nullif(btrim(pf.nome), ''),
          'qtd_itens', (select count(*) from deusede.venda_itens i where i.venda_id = v.id))
        order by v.created_at desc)
        from deusede.vendas v
        left join deusede.perfis pf on pf.id = v.created_by
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
          'venda_id', i.venda_id, 'produto_id', i.produto_id, 'produto_nome', i.produto_nome,
          'categoria', coalesce(c.nome, case when i.produto_id is null then 'Outro (sem cadastro)' end),
          'quantidade_unidades', i.quantidade_unidades, 'subtotal', i.subtotal,
          'custo', round(coalesce(i.custo_unitario, 0) * i.quantidade_unidades, 2),
          'sem_custo', i.custo_unitario is null))
        from deusede.venda_itens i
        join deusede.vendas v on v.id = i.venda_id
        left join deusede.produtos pr on pr.id = i.produto_id
        left join deusede.categorias c on c.id = pr.categoria_id
       where deusede.data_brasil(v.created_at) between v_de and v_ate), '[]'));
end $$;
grant execute on function deusede.gestao_vendas(jsonb) to authenticated;
revoke execute on function deusede.gestao_vendas(jsonb) from anon, public;
alter function deusede.gestao_vendas(jsonb) set timezone to 'America/Sao_Paulo';
