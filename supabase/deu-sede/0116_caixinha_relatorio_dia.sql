-- =====================================================================
-- 0116: RELATÓRIO DO DIA NAS CAIXINHAS.
-- Pedido do dono (28/12): no dia a dia, ver o que vendeu, o lucro total e
-- como o dinheiro se divide entre as caixinhas, num relatório que abre
-- por um botão (a tela continua simples).
--
-- SÓ LÊ: cria uma função nova de consulta. Não muda nenhuma tabela, nenhum
-- valor, não lança nada no caixa. Pode rodar de novo (idempotente).
-- Rodar depois da 0108.
-- =====================================================================

-- p: { dia: 'AAAA-MM-DD' } (sem dia = hoje)
create or replace function deusede.caixinha_relatorio_dia(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_dia date := coalesce(nullif(deusede.txt(p, 'dia'), '')::date, current_date);
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return (
    with v as materialized (
      select * from vendas where status = 'concluida' and data_brasil(created_at) = v_dia
    ), i as materialized (
      select it.* from venda_itens it join v on v.id = it.venda_id
    )
    select jsonb_build_object(
      'dia', v_dia,
      'vendas', (select count(*) from v),
      'total', coalesce((select sum(total) from v), 0),
      'custo', coalesce((select sum(coalesce(custo_total, 0)) from v), 0),
      'descontos', coalesce((select sum(coalesce(desconto, 0)) from v), 0),
      'entregas', coalesce((select sum(coalesce(taxa_entrega, 0)) from v), 0),
      'canceladas', (select count(*) from vendas where status <> 'concluida' and data_brasil(created_at) = v_dia),
      'sem_custo', (select count(*) from i where coalesce(i.custo_unitario, 0) = 0 and i.subtotal > 0),
      'formas', coalesce((select jsonb_agg(jsonb_build_object('forma', f.forma, 'vendas', f.n, 'valor', f.valor) order by f.valor desc)
          from (select forma_pagamento forma, count(*) n, sum(total) valor from v group by 1) f), '[]'),
      'produtos', coalesce((select jsonb_agg(to_jsonb(x) order by x.valor desc) from (
          select i.produto_nome nome, sum(i.quantidade) quantidade, sum(i.subtotal) valor,
                 sum(i.subtotal - coalesce(i.custo_unitario, 0) * coalesce(i.quantidade_unidades, i.quantidade)) lucro
            from i group by i.produto_nome order by sum(i.subtotal) desc limit 80) x), '[]'),
      'caixinhas', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'percentual', d.percentual,
            'separar', d.separar, 'retirado', d.retirado, 'falta', d.falta) order by c.ordem)
          from caixinha_dias() d join caixinhas c on c.id = d.caixinha_id where d.dia = v_dia), '[]')
    )
  );
end $$;

revoke all on function deusede.caixinha_relatorio_dia(jsonb) from public, anon;
grant execute on function deusede.caixinha_relatorio_dia(jsonb) to authenticated;
