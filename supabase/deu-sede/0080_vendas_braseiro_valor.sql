-- =====================================================================
-- DEU SEDE! — Migração 0080: VENDAS BRASEIRO com o VALOR DE VENDA.
--
-- O QUE MUDA NO BANCO:
--   * braseiro_vendas_churrasquinho (a tela Vendas Braseiro) passa a dar,
--     além da quantidade, quanto os churrasquinhos venderam em R$: no
--     total, por dia, por tipo, por sabor e em cada venda. O valor é o
--     preço cobrado em cada item (quantidade × preço no PDV). Desconto dado
--     no total da venda não entra aqui; a tela avisa quantas vendas
--     tiveram desconto.
-- NÃO MUDA: vendas, caixa, estoque, produtos. A função só LÊ as vendas,
-- do mesmo jeito da 0077 (os mesmos itens, as mesmas quantidades).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0079. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.braseiro_vendas_churrasquinho(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()) - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê as vendas do Braseiro.'; end if;
  return (
    with it as (
      select deusede.data_brasil(v.created_at) as dia, v.created_at, v.id as venda_id, v.desconto,
             i.produto_nome as nome, i.quantidade_unidades as qtd, i.subtotal as valor, i.preco_unitario as preco,
             -- novos: "Churrasquinho · Sabor · Tipo"
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 2) end as sabor,
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 3)
                  when i.produto_nome ~* 'complet|jantinh' then 'Completo'
                  when i.produto_nome ~* 'cobert' then 'Coberto'
                  when i.produto_nome ~* 'adicional' then 'Adicional'
                  when i.produto_nome ~* 'simples' then 'Simples' end as tipo,
             not (i.produto_nome ~* '^churrasquinho · ') as antigo
        from deusede.venda_itens i join deusede.vendas v on v.id = i.venda_id
       where v.status = 'concluida'
         and deusede.data_brasil(v.created_at) between v_de and v_ate
         and i.produto_nome ~* '(churrasquinh|espetinh|espeto)'
         and i.produto_nome !~* '(salgad|amendup|chips)'
    )
    select jsonb_build_object(
      'de', v_de, 'ate', v_ate,
      'total', coalesce((select sum(qtd) from it), 0),
      'valor', coalesce((select sum(valor) from it), 0),
      'antigos', coalesce((select sum(qtd) from it where antigo), 0),
      -- vendas com desconto no total (o desconto não sai do valor acima)
      'vendas_com_desconto', (select count(distinct venda_id) from it where desconto > 0),
      'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'qtd', q, 'valor', vl) order by dia desc) from (select dia, sum(qtd) q, sum(valor) vl from it group by dia) d), '[]'),
      'por_tipo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t, 'qtd', q, 'valor', vl) order by q desc, t) from (select coalesce(tipo, 'Sem tipo') t, sum(qtd) q, sum(valor) vl from it group by 1) d), '[]'),
      'por_sabor', coalesce((select jsonb_agg(jsonb_build_object('sabor', s, 'qtd', q, 'valor', vl) order by q desc, s) from (select coalesce(sabor, 'Sem sabor (lançamento antigo)') s, sum(qtd) q, sum(valor) vl from it group by 1) d), '[]'),
      'itens', coalesce((select jsonb_agg(jsonb_build_object('quando', created_at, 'nome', nome, 'qtd', qtd, 'preco', preco, 'valor', valor, 'antigo', antigo) order by created_at desc) from it), '[]'))
  );
end $$;

-- Datas no horário de Brasília (ver 0012)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'deusede' and p.prokind = 'f'
      and (p.prolang = (select oid from pg_language where lanname = 'plpgsql')
        or p.prosrc ~* '(current_date|current_timestamp|localtime|now\(|date_trunc|to_char|::date)')
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c ilike 'timezone=%')
  loop
    execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo');
  end loop;
end $$;
