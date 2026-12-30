-- =====================================================================
-- 0124: ACESSOS DO SITE + PESQUISA DE SATISFAÇÃO (aba "Acessos", só do Matheus Luz).
--
-- O que o site (/contato) passa a guardar, com o mínimo de dado:
--   * cada visita: um código aleatório do aparelho (gerado no navegador,
--     sem nome, telefone, IP ou modelo do aparelho) e a data/hora;
--   * quando o visitante faz um pedido, o código fica ligado a esse pedido
--     (assim a aba mostra o nome de quem já pediu);
--   * a nota da pesquisa (1 a 5 estrelas), uma vez só por aparelho.
--
-- NOVO (só acrescenta):
--   tabelas site_acessos, site_visitante_pedido, site_avaliacoes;
--   public.deusede_site_registrar_acesso   (visitante grava a visita)
--   public.deusede_site_ligar_pedido       (liga o aparelho ao pedido que ele acabou de fazer)
--   public.deusede_site_avaliar            (visitante manda as estrelas, 1x só)
--   deusede.acessos_painel                 (a aba: só no login do dono e com a senha do Matheus Luz)
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pedidos do site
--   nem nenhuma função que já existe. Não apaga nada.
-- Rodar depois da 0123 (cadastro do cliente). Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_acessos (
  id bigint generated always as identity primary key,
  visitante uuid not null,
  criado_em timestamptz not null default now()
);
create index if not exists site_acessos_criado_em on deusede.site_acessos (criado_em desc);
create index if not exists site_acessos_visitante on deusede.site_acessos (visitante, criado_em desc);

create table if not exists deusede.site_visitante_pedido (
  visitante uuid not null,
  pedido_id uuid not null references deusede.site_pedidos(id),
  criado_em timestamptz not null default now(),
  primary key (visitante, pedido_id)
);

create table if not exists deusede.site_avaliacoes (
  id bigint generated always as identity primary key,
  visitante uuid not null unique,
  estrelas smallint not null check (estrelas between 1 and 5),
  criado_em timestamptz not null default now()
);
create index if not exists site_avaliacoes_criado_em on deusede.site_avaliacoes (criado_em desc);

alter table deusede.site_acessos enable row level security;
alter table deusede.site_visitante_pedido enable row level security;
alter table deusede.site_avaliacoes enable row level security;
revoke all on deusede.site_acessos, deusede.site_visitante_pedido, deusede.site_avaliacoes from anon, authenticated;
grant all on deusede.site_acessos, deusede.site_visitante_pedido, deusede.site_avaliacoes to service_role;

-- ---------- visitante: guarda a visita (1 a cada 30 min por aparelho; trava contra robô)
create or replace function public.deusede_site_registrar_acesso(p_visitante uuid)
returns void language plpgsql volatile security definer set search_path = deusede as $$
begin
  if p_visitante is null then return; end if;
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then return; end if;
  if exists (select 1 from deusede.site_acessos where visitante = p_visitante and criado_em > now() - interval '30 minutes') then return; end if;
  if (select count(*) from deusede.site_acessos where criado_em > now() - interval '1 hour') >= 2000 then return; end if;
  insert into deusede.site_acessos (visitante) values (p_visitante);
end $$;
revoke all on function public.deusede_site_registrar_acesso(uuid) from public;
grant execute on function public.deusede_site_registrar_acesso(uuid) to anon, authenticated;

-- ---------- visitante: liga o aparelho ao pedido que acabou de fazer (pedido de até 30 min)
create or replace function public.deusede_site_ligar_pedido(p_visitante uuid, p_pedido uuid)
returns void language plpgsql volatile security definer set search_path = deusede as $$
begin
  if p_visitante is null or p_pedido is null then return; end if;
  if not exists (select 1 from deusede.site_pedidos where id = p_pedido and criado_em > now() - interval '30 minutes') then return; end if;
  -- um pedido fica ligado a um aparelho só
  if exists (select 1 from deusede.site_visitante_pedido where pedido_id = p_pedido) then return; end if;
  insert into deusede.site_visitante_pedido (visitante, pedido_id) values (p_visitante, p_pedido) on conflict do nothing;
end $$;
revoke all on function public.deusede_site_ligar_pedido(uuid, uuid) from public;
grant execute on function public.deusede_site_ligar_pedido(uuid, uuid) to anon, authenticated;

-- ---------- visitante: manda as estrelas (uma vez só por aparelho; a segunda é ignorada)
create or replace function public.deusede_site_avaliar(p_visitante uuid, p_estrelas int)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
begin
  if p_visitante is null or p_estrelas is null or p_estrelas not between 1 and 5 then
    return jsonb_build_object('ok', false);
  end if;
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then return jsonb_build_object('ok', false); end if;
  if (select count(*) from deusede.site_avaliacoes where criado_em > now() - interval '1 hour') >= 300 then return jsonb_build_object('ok', false); end if;
  insert into deusede.site_avaliacoes (visitante, estrelas) values (p_visitante, p_estrelas) on conflict (visitante) do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_site_avaliar(uuid, int) from public;
grant execute on function public.deusede_site_avaliar(uuid, int) to anon, authenticated;

-- ---------- a aba "Acessos" (p: { pin, dias? }). Só o login do dono com a senha do
-- Matheus Luz (o mesmo cadeado das Contas pessoais, 0044: senha errada conta nas tentativas).
create or replace function deusede.acessos_painel(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_dias int := least(greatest(coalesce(nullif(p->>'dias', '')::int, 30), 1), 365);
  v_de timestamptz;
begin
  if not deusede.e_dono() then raise exception 'A aba Acessos só abre no login do dono.'; end if;
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  v_de := now() - make_interval(days => v_dias);
  return jsonb_build_object('ok', true, 'dias', v_dias,
    'visitas', (select count(*) from deusede.site_acessos where criado_em > v_de),
    'visitantes', (select count(distinct visitante) from deusede.site_acessos where criado_em > v_de),

    -- quem acessou: os últimos aparelhos, com o nome de quem já fez pedido
    'quem', coalesce((
      select jsonb_agg(jsonb_build_object('visitante', left(q.visitante::text, 6), 'vezes', q.vezes, 'ultima', q.ultima,
                                          'nome', q.nome, 'telefone', q.telefone) order by q.ultima desc)
        from (
          select a.visitante, count(*) as vezes, max(a.criado_em) as ultima,
                 (select sp.nome from deusede.site_visitante_pedido vp join deusede.site_pedidos sp on sp.id = vp.pedido_id
                   where vp.visitante = a.visitante order by sp.criado_em desc limit 1) as nome,
                 (select sp.telefone from deusede.site_visitante_pedido vp join deusede.site_pedidos sp on sp.id = vp.pedido_id
                   where vp.visitante = a.visitante order by sp.criado_em desc limit 1) as telefone
            from deusede.site_acessos a
           where a.criado_em > v_de
           group by a.visitante
           order by max(a.criado_em) desc
           limit 100) q), '[]'::jsonb),

    -- horário que mais acessam (hora de Belém) e dia da semana (0 = domingo)
    'por_hora', coalesce((
      select jsonb_agg(jsonb_build_object('hora', h.hora, 'visitas', h.visitas) order by h.hora)
        from (select extract(hour from criado_em at time zone 'America/Belem')::int as hora, count(*) as visitas
                from deusede.site_acessos where criado_em > v_de group by 1) h), '[]'::jsonb),
    'por_dia_semana', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d.dia, 'visitas', d.visitas) order by d.dia)
        from (select extract(dow from criado_em at time zone 'America/Belem')::int as dia, count(*) as visitas
                from deusede.site_acessos where criado_em > v_de group by 1) d), '[]'::jsonb),

    -- clientes cadastrados: quem se cadastrou na tela inicial (0123) e quem deixou
    -- nome e telefone num pedido do site, juntos pelo WhatsApp (todos, sem limite de dias)
    'clientes', coalesce((
      select jsonb_agg(jsonb_build_object('nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro, 'idade', c.idade,
                                          'cadastrado_em', c.cadastrado_em, 'pedidos', c.pedidos, 'ultimo_pedido', c.ultimo_pedido)
                       order by greatest(c.cadastrado_em, c.ultimo_pedido) desc nulls last)
        from (
          select coalesce(sc.telefone, pd.telefone) as telefone,
                 coalesce(sc.nome, pd.nome) as nome, sc.bairro, sc.idade, sc.criado_em as cadastrado_em,
                 coalesce(pd.pedidos, 0) as pedidos, pd.ultimo as ultimo_pedido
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
            select av.estrelas, av.criado_em,
                   (select sp.nome from deusede.site_visitante_pedido vp join deusede.site_pedidos sp on sp.id = vp.pedido_id
                     where vp.visitante = av.visitante order by sp.criado_em desc limit 1) as nome
              from deusede.site_avaliacoes av
             where av.criado_em > v_de
             order by av.criado_em desc
             limit 30) u), '[]'::jsonb)),

    -- a equipe no app (o que já fica nos Registros: quem entrou e quando)
    'equipe', coalesce((
      select jsonb_agg(jsonb_build_object('quem', coalesce(t.operador, t.usuario_nome), 'em', t.created_at) order by t.created_at desc)
        from (select operador, usuario_nome, created_at from deusede.atividades
               where area = 'acesso' and acao = 'entrou' and created_at > v_de
               order by created_at desc limit 30) t), '[]'::jsonb));
end $$;
revoke all on function deusede.acessos_painel(jsonb) from public, anon;
grant execute on function deusede.acessos_painel(jsonb) to authenticated;
