-- =====================================================================
-- 0089: CUPONS E PROMOÇÕES NO SITE PARA OS CLIENTES (/contato).
-- O site passa a mostrar, direto do app:
--   - as PROMOÇÕES ativas do PDV (promocoes_produto: "6 por R$ 48");
--   - os COMBOS ativos (combos + combo_itens), com o que vem em cada um.
-- Os preços saem na hora do banco: mudou no app, mudou no site.
-- Só vai o que o cliente pode ver: nome, itens, quantidade, preço e se tem
-- no estoque. NUNCA vai custo, margem ou o desconto de lucro do combo.
-- Respeita "mostrar preços" (sem preço, o site mostra "Solicitar valor") e
-- as categorias escondidas do site.
-- NÃO MUDA: produtos, preços, promoções, combos, estoque, vendas.
-- Rodar depois da 0087. Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function public.deusede_site_cliente()
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case when not s.publicado then jsonb_build_object('publicado', false) else
    jsonb_build_object(
      'publicado', true,
      'info', jsonb_build_object('nome', s.nome, 'slogan', s.slogan, 'sobre', s.sobre, 'whatsapp', s.whatsapp,
                                 'telefone', s.telefone, 'endereco', s.endereco, 'mapa_link', s.mapa_link,
                                 'horario', s.horario, 'instagram', s.instagram,
                                 'mostrar_precos', s.mostrar_precos, 'mostrar_produtos', s.mostrar_produtos),
      'produtos', case when not s.mostrar_produtos then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', pr.id, 'nome', pr.nome, 'categoria', coalesce(c.nome, 'Outros'),
            'preco', case when s.mostrar_precos then pr.preco_venda end,
            'preco_embalagem', case when s.mostrar_precos then pr.preco_venda_embalagem end,
            'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
            'disponivel', coalesce(e.saldo_unidades, 0) > 0,
            'marca', nullif(btrim(pr.marca), ''), 'volume', pr.volume_por_unidade, 'unidade_medida', pr.unidade_medida,
            'foto', sp.foto, 'info', nullif(sp.info, ''))
          order by lower(coalesce(c.nome, 'zzz')), lower(pr.nome))
          from deusede.produtos pr
          left join deusede.categorias c on c.id = pr.categoria_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
          left join deusede.site_produtos sp on sp.produto_id = pr.id
         where pr.ativo
           and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)
           and not (pr.categoria_id = any (s.categorias_ocultas))), '[]'::jsonb) end,
      -- 0089: promoções do PDV ("leve N por R$ X")
      'promocoes', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', pp.id, 'produto_id', pr.id, 'nome', pr.nome, 'quantidade', pp.quantidade,
            'preco', case when s.mostrar_precos then pp.preco end,
            'preco_normal', case when s.mostrar_precos and pr.preco_venda is not null then round(pr.preco_venda * pp.quantidade, 2) end,
            'disponivel', coalesce(e.saldo_unidades, 0) >= pp.quantidade,
            'foto', sp.foto)
          order by lower(pr.nome))
          from deusede.promocoes_produto pp
          join deusede.produtos pr on pr.id = pp.produto_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
          left join deusede.site_produtos sp on sp.produto_id = pr.id
         where pp.ativo and pr.ativo
           and not (coalesce(pr.categoria_id = any (s.categorias_ocultas), false))), '[]'::jsonb),
      -- 0089: combos ativos, com os itens (só nome e quantidade)
      'combos', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', cb.id, 'nome', cb.nome, 'grupo', nullif(btrim(cb.grupo), ''), 'linha', nullif(btrim(cb.linha), ''),
            'preco', case when s.mostrar_precos then cb.preco end,
            'itens', it.itens, 'disponivel', it.disponivel)
          order by lower(coalesce(nullif(btrim(cb.grupo), ''), 'zzz')), cb.preco, lower(cb.nome))
          from deusede.combos cb
          cross join lateral (
            select jsonb_agg(jsonb_build_object('nome', pr.nome, 'quantidade', ci.quantidade) order by ci.ordem, lower(pr.nome)) as itens,
                   bool_and(coalesce(e.saldo_unidades, 0) >= ci.quantidade) as disponivel,
                   bool_and(pr.ativo) as todos_ativos
              from deusede.combo_itens ci
              join deusede.produtos pr on pr.id = ci.produto_id
              left join deusede.vw_estoque e on e.produto_id = pr.id
             where ci.combo_id = cb.id) it
         where cb.ativo and it.itens is not null and it.todos_ativos), '[]'::jsonb)
    )
  end
  from deusede.site_info s where s.id = 1
$$;
revoke all on function public.deusede_site_cliente() from public;
grant execute on function public.deusede_site_cliente() to anon, authenticated;
alter function public.deusede_site_cliente() set timezone to 'America/Sao_Paulo';
