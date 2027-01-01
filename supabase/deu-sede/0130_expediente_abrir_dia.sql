-- =====================================================================
-- 0130: INICIAR E FINALIZAR O DIA (EXPEDIENTE) NO PDV.
-- Pedido do dono (29/12 e 01/01): saber a hora em que o dia começou, a hora
-- em que terminou e quantas horas durou. Tem noite que vai até 3, 4, 5 da
-- manhã: o expediente vale do início até o "Finalizar dia", mesmo passando
-- da meia-noite.
-- É SÓ UM REGISTRO A MAIS: não lança nada no caixa e não mexe nas vendas. A
-- venda continua no dia (data) em que aconteceu; relatórios, caixa e totais
-- por data NÃO mudam.
--
-- Regras:
-- - Iniciar: a primeira marcação inicia o dia. Outra pessoa que marca depois
--   entra no mesmo expediente. Marcar de novo não troca a hora.
-- - Finalizar: só pelo botão "Finalizar dia". Finalizar de novo não troca a
--   hora. Não fecha sozinho.
-- - Esqueceu de finalizar: o dia fica "sem finalizar" na lista, e no dia
--   seguinte (depois das 6h e 20 horas depois do início) o PDV pergunta de
--   novo se vai iniciar o dia.
-- - Na aba Vendas do PDV: início, fim e horas trabalhadas de cada dia do
--   período, e o botão "Fechamento do dia" com o relatório do expediente
--   (expediente_relatorio, só leitura, só para quem vê o financeiro).
--
-- NOVO: tabelas expediente_entradas e expediente_fechamentos; funções
--   expediente_dados (consulta dos últimos 62 dias), expediente_relatorio,
--   expediente_marcar, expediente_fechar e, por dentro, expediente_dia_atual. Iniciar e
--   finalizar vão depois, sem internet, com a hora real.
-- NÃO MUDA: vendas, caixa, estoque, preços. Pode rodar de novo (idempotente).
-- =====================================================================
create table if not exists deusede.expediente_entradas (
  id uuid primary key default gen_random_uuid(),
  dia date not null,
  quem text not null default '',
  entrada_em timestamptz not null,
  usuario_id uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  unique (dia, quem)
);
alter table deusede.expediente_entradas enable row level security;
revoke all on deusede.expediente_entradas from public, anon, authenticated;

create table if not exists deusede.expediente_fechamentos (
  dia date primary key,
  quem text not null default '',
  fechado_em timestamptz not null,
  usuario_id uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
alter table deusede.expediente_fechamentos enable row level security;
revoke all on deusede.expediente_fechamentos from public, anon, authenticated;

-- o expediente que vale em p_agora: o último iniciado há menos de 20 horas
-- e ainda não finalizado; senão, o dia das rotinas (vira às 6h)
create or replace function deusede.expediente_dia_atual(p_agora timestamptz default now())
returns date language sql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
  select coalesce((
    select a.dia from (select e.dia, min(e.entrada_em) aberto_em from expediente_entradas e group by e.dia) a
     where a.aberto_em <= p_agora and a.aberto_em > p_agora - interval '20 hours'
       and not exists (select 1 from expediente_fechamentos f where f.dia = a.dia and f.fechado_em <= p_agora)
     order by a.aberto_em desc limit 1), rotina_dia(p_agora))
$$;
revoke all on function deusede.expediente_dia_atual(timestamptz) from public, anon, authenticated;

create or replace function deusede.expediente_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_dia date := expediente_dia_atual();
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao expediente.'; end if;
  return jsonb_build_object(
    'dia', v_dia,
    'fechado_em', (select fechado_em from expediente_fechamentos where dia = v_dia),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d.dia, 'entradas', d.entradas,
                                          'fechado_em', (select f.fechado_em from expediente_fechamentos f where f.dia = d.dia)) order by d.dia desc)
        from (select e.dia, jsonb_agg(jsonb_build_object('quem', e.quem, 'entrada_em', e.entrada_em) order by e.entrada_em) entradas
                from expediente_entradas e group by e.dia order by e.dia desc limit 62) d), '[]'));
end $$;

-- RELATÓRIO "FECHAMENTO DO DIA" de um expediente (só LÊ). p: { dia }
-- Vendas concluídas do início até o "Finalizar dia" (sem finalizar: até agora,
-- no máximo 20 horas depois do início). As vendas continuam na data delas; a
-- parte "madrugada" só mostra quantas caíram depois da meia-noite.
create or replace function deusede.expediente_relatorio(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_dia date := deusede.txt(p, 'dia')::date;
  v_inicio timestamptz;
  v_fechado timestamptz;
  v_fim timestamptz;
  v_r jsonb;
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao relatório de vendas.'; end if;
  select min(entrada_em) into v_inicio from expediente_entradas where dia = v_dia;
  if v_inicio is null then raise exception 'Esse dia não foi iniciado.'; end if;
  select fechado_em into v_fechado from expediente_fechamentos where dia = v_dia;
  v_fim := coalesce(v_fechado, least(now(), v_inicio + interval '20 hours'));

  with v as (select * from vendas where created_at >= v_inicio and created_at <= v_fim),
  ok as (select * from v where status = 'concluida'),
  h as (select date_trunc('hour', created_at) h, count(*) qtd, sum(total) total from ok group by 1)
  select jsonb_build_object(
    'dia', v_dia,
    'inicio', v_inicio,
    'fim', v_fim,
    'finalizado', v_fechado is not null,
    'quem_iniciou', (select quem from expediente_entradas where dia = v_dia order by entrada_em limit 1),
    'quem_finalizou', (select quem from expediente_fechamentos where dia = v_dia),
    'total', coalesce((select sum(total) from ok), 0),
    'qtd_vendas', (select count(*) from ok),
    'ticket_medio', coalesce((select round(avg(total), 2) from ok), 0),
    'descontos', coalesce((select sum(desconto) from ok), 0)
                 + coalesce((select sum(i.desconto_item) from venda_itens i join ok on ok.id = i.venda_id), 0),
    'custo_total', coalesce((select sum(custo_total) from ok), 0),
    'margem', coalesce((select sum(total) - sum(coalesce(custo_total, 0)) from ok), 0),
    'canceladas', (select count(*) from v where status = 'cancelada'),
    'por_forma', coalesce((select jsonb_object_agg(forma, t) from (
        select coalesce(pg.forma, ok.forma_pagamento) forma, sum(coalesce(pg.valor, ok.total)) t
          from ok left join lateral jsonb_to_recordset(ok.pagamentos) as pg(forma text, valor numeric) on true
         group by 1) f), '{}'),
    'mais_vendidos', coalesce((select jsonb_agg(x) from (
        select i.produto_id, i.produto_nome, sum(i.quantidade_unidades) unidades, sum(i.subtotal) total
          from venda_itens i join ok on ok.id = i.venda_id
         group by i.produto_id, i.produto_nome order by sum(i.subtotal) desc limit 10) x), '[]'),
    'por_hora', coalesce((select jsonb_agg(jsonb_build_object('hora', extract(hour from h)::int, 'qtd', qtd, 'total', total) order by h) from h), '[]'),
    'madrugada', jsonb_build_object(
        'qtd', (select count(*) from ok where data_brasil(created_at) > v_dia),
        'total', coalesce((select sum(total) from ok where data_brasil(created_at) > v_dia), 0)),
    'primeira_venda_em', (select min(created_at) from ok),
    'ultima_venda_em', (select max(created_at) from ok))
  into v_r;
  return v_r;
end $$;
revoke all on function deusede.expediente_relatorio(jsonb) from public, anon;
grant execute on function deusede.expediente_relatorio(jsonb) to authenticated;

-- iniciar o dia / marcar a entrada. p: { quem }
create or replace function deusede.expediente_marcar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_hora timestamptz := coalesce(nullif(current_setting('deusede.feito_em', true), '')::timestamptz, now());
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para iniciar o dia.'; end if;
  insert into expediente_entradas (dia, quem, entrada_em)
  values (expediente_dia_atual(v_hora), left(btrim(coalesce(deusede.txt(p, 'quem'), '')), 40), v_hora)
  on conflict (dia, quem) do nothing;
  return expediente_dados();
end $$;

-- finalizar o dia iniciado. p: { quem }. Finalizar de novo não troca a hora.
create or replace function deusede.expediente_fechar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_hora timestamptz := coalesce(nullif(current_setting('deusede.feito_em', true), '')::timestamptz, now());
  v_dia date := expediente_dia_atual(v_hora);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para finalizar o dia.'; end if;
  if not exists (select 1 from expediente_entradas where dia = v_dia) then
    raise exception 'O dia ainda não foi iniciado.';
  end if;
  insert into expediente_fechamentos (dia, quem, fechado_em)
  values (v_dia, left(btrim(coalesce(deusede.txt(p, 'quem'), '')), 40), v_hora)
  on conflict (dia) do nothing;
  return expediente_dados();
end $$;

revoke all on function deusede.expediente_dados(jsonb), deusede.expediente_marcar(jsonb), deusede.expediente_fechar(jsonb) from public, anon;
grant execute on function deusede.expediente_dados(jsonb), deusede.expediente_marcar(jsonb), deusede.expediente_fechar(jsonb) to authenticated;

-- sem internet: iniciar e finalizar esperam no aparelho e vão com a hora real
do $$
declare v text[] := deusede.funcoes_offline();
begin
  if not ('expediente_marcar' = any (v)) then v := v || array['expediente_marcar']; end if;
  if not ('expediente_fechar' = any (v)) then v := v || array['expediente_fechar']; end if;
  execute format('create or replace function deusede.funcoes_offline() returns text[] language sql immutable as %L',
                 format('select %L::text[]', v));
end $$;
