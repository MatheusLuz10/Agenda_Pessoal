-- =====================================================================
-- 0126: PESQUISA DE SATISFAÇÃO DO SITE + ABA "CLIENTES E PESQUISA" (só do Matheus Luz).
--
-- Pedido do dono (30/12): uma aba só dele com os clientes cadastrados, os
-- horários em que mais acessam e, no site, uma pesquisa de 1 a 5 estrelas
-- que aparece uma vez só para o cliente.
--
-- ACRESCENTA (só acrescenta):
--   * tabela nova deusede.site_avaliacoes (a nota, a hora, um código
--     aleatório do aparelho e, se o cliente entrou com a senha, quem é);
--   * função pública deusede_site_avaliar (uma nota por aparelho);
--   * função deusede.clientes_painel (a aba: só no login do dono e com a
--     senha do Matheus Luz, o mesmo cadeado das Contas pessoais, 0044).
-- USA, sem mudar: deusede.site_acessos (0125) para os horários,
--   deusede.site_clientes (0123/0124) e deusede.site_pedidos para os clientes.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pedidos nem nenhuma
--   função que já existe. Não apaga nada.
-- Rodar depois da 0125. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_avaliacoes (
  id bigint generated always as identity primary key,
  visitante uuid not null unique,
  estrelas smallint not null check (estrelas between 1 and 5),
  cliente_id uuid references deusede.site_clientes (id),
  criado_em timestamptz not null default now()
);
create index if not exists site_avaliacoes_criado_em on deusede.site_avaliacoes (criado_em desc);
alter table deusede.site_avaliacoes enable row level security;
revoke all on deusede.site_avaliacoes from anon, authenticated;
grant all on deusede.site_avaliacoes to service_role;

-- ---------- visitante: manda as estrelas (uma vez só por aparelho; a segunda é ignorada)
-- p_acesso: a chave que o aparelho guarda quando o cliente entra (0125), para saber quem deu a nota
create or replace function public.deusede_site_avaliar(p_visitante uuid, p_estrelas int, p_acesso uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v_cliente uuid;
begin
  if p_visitante is null or p_estrelas is null or p_estrelas not between 1 and 5 then
    return jsonb_build_object('ok', false);
  end if;
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then return jsonb_build_object('ok', false); end if;
  if (select count(*) from deusede.site_avaliacoes where criado_em > now() - interval '1 hour') >= 300 then return jsonb_build_object('ok', false); end if;
  if p_acesso is not null then select id into v_cliente from deusede.site_clientes where acesso = p_acesso; end if;
  insert into deusede.site_avaliacoes (visitante, estrelas, cliente_id) values (p_visitante, p_estrelas, v_cliente)
    on conflict (visitante) do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_site_avaliar(uuid, int, uuid) from public;
grant execute on function public.deusede_site_avaliar(uuid, int, uuid) to anon, authenticated;

-- ---------- a aba (p: { pin, dias? }). Só o login do dono com a senha do Matheus Luz
-- (senha errada conta nas tentativas, como nas Contas pessoais).
create or replace function deusede.clientes_painel(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_dias int := least(greatest(coalesce(nullif(p->>'dias', '')::int, 30), 1), 365);
  v_de timestamptz;
begin
  if not deusede.e_dono() then raise exception 'Esta aba só abre no login do dono.'; end if;
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  v_de := now() - make_interval(days => v_dias);
  return jsonb_build_object('ok', true, 'dias', v_dias,
    -- aberturas do site (clientes e visitantes, 0125)
    'visitas', (select count(*) from deusede.site_acessos where tipo in ('cliente', 'visitante') and criado_em > v_de),
    'visitas_clientes', (select count(*) from deusede.site_acessos where tipo = 'cliente' and criado_em > v_de),

    -- horário que mais acessam (hora de Belém) e dia da semana (0 = domingo)
    'por_hora', coalesce((
      select jsonb_agg(jsonb_build_object('hora', h.hora, 'visitas', h.visitas) order by h.hora)
        from (select extract(hour from criado_em at time zone 'America/Belem')::int as hora, count(*) as visitas
                from deusede.site_acessos where tipo in ('cliente', 'visitante') and criado_em > v_de group by 1) h), '[]'::jsonb),
    'por_dia_semana', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d.dia, 'visitas', d.visitas) order by d.dia)
        from (select extract(dow from criado_em at time zone 'America/Belem')::int as dia, count(*) as visitas
                from deusede.site_acessos where tipo in ('cliente', 'visitante') and criado_em > v_de group by 1) d), '[]'::jsonb),

    -- clientes cadastrados: quem se cadastrou na tela inicial (0123) e quem deixou
    -- nome e telefone num pedido do site, juntos pelo WhatsApp (todos, sem limite de dias)
    'clientes', coalesce((
      select jsonb_agg(jsonb_build_object('nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro, 'idade', c.idade,
                                          'cadastrado_em', c.cadastrado_em, 'pedidos', c.pedidos, 'ultimo_pedido', c.ultimo_pedido,
                                          'ultimo_acesso', c.ultimo_acesso)
                       order by greatest(c.cadastrado_em, c.ultimo_pedido, c.ultimo_acesso) desc nulls last)
        from (
          select coalesce(sc.telefone, pd.telefone) as telefone,
                 coalesce(sc.nome, pd.nome) as nome, sc.bairro, sc.idade, sc.criado_em as cadastrado_em,
                 coalesce(pd.pedidos, 0) as pedidos, pd.ultimo as ultimo_pedido,
                 (select max(a.criado_em) from deusede.site_acessos a where a.cliente_id = sc.id) as ultimo_acesso
            from deusede.site_clientes sc
            full join (
              select deusede.fone_fidelidade(sp.telefone) as telefone,
                     (array_agg(sp.nome order by sp.criado_em desc))[1] as nome,
                     count(*) as pedidos, max(sp.criado_em) as ultimo
                from deusede.site_pedidos sp
               where deusede.fone_fidelidade(sp.telefone) is not null
               group by 1) pd on pd.telefone = sc.telefone
           limit 1000) c), '[]'::jsonb),

    -- pesquisa de satisfação
    'avaliacoes', jsonb_build_object(
      'total', (select count(*) from deusede.site_avaliacoes where criado_em > v_de),
      'media', (select round(avg(estrelas)::numeric, 1) from deusede.site_avaliacoes where criado_em > v_de),
      'por_estrela', coalesce((
        select jsonb_agg(jsonb_build_object('estrelas', e.estrelas, 'vezes', e.vezes) order by e.estrelas desc)
          from (select estrelas, count(*) as vezes from deusede.site_avaliacoes where criado_em > v_de group by 1) e), '[]'::jsonb),
      'ultimas', coalesce((
        select jsonb_agg(jsonb_build_object('estrelas', u.estrelas, 'em', u.criado_em, 'nome', u.nome) order by u.criado_em desc)
          from (
            select av.estrelas, av.criado_em, sc.nome
              from deusede.site_avaliacoes av
              left join deusede.site_clientes sc on sc.id = av.cliente_id
             where av.criado_em > v_de
             order by av.criado_em desc
             limit 30) u), '[]'::jsonb)));
end $$;
revoke all on function deusede.clientes_painel(jsonb) from public, anon;
grant execute on function deusede.clientes_painel(jsonb) to authenticated;
