-- =====================================================================
-- 0130: ABRIR O DIA NO PDV (hora de entrada) E O FLUXO DE VENDAS DO DIA.
-- Pedido do dono (29/12 e 01/01): saber a hora em que o dia começou e
-- acompanhar as vendas desde a abertura. Ao abrir o PDV dá para escolher:
-- abrir o dia (marcar a entrada) ou só entrar, sem marcar nada.
--
-- NOVO: tabela expediente_entradas; funções expediente_dados (consulta) e
--   expediente_marcar. A marcação entra na lista do que pode ser enviado
--   depois, quando estiver sem internet (com a hora real).
-- O dia vira às 6h da manhã, igual às rotinas (0111): a madrugada conta no
-- dia anterior. Uma entrada por pessoa em cada dia: marcar de novo não troca
-- a primeira hora.
-- Fluxo de vendas: só LÊ as vendas concluídas desde a abertura (quantas,
-- total, por forma de pagamento e por hora). Só quem vê o financeiro recebe.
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

-- vendas concluídas de um dia (6h às 6h), a partir de p_inicio
create or replace function deusede.expediente_vendas(p_dia date, p_inicio timestamptz)
returns jsonb language sql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
  with v as (
    select v.total, v.created_at,
           coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))) pags
      from vendas v
     where v.status = 'concluida' and rotina_dia(v.created_at) = p_dia and v.created_at >= p_inicio
  ), pg as (
    select x ->> 'forma' forma, sum((x ->> 'valor')::numeric) valor from v, jsonb_array_elements(v.pags) x group by 1
  ), h as (
    select extract(hour from v.created_at at time zone 'America/Sao_Paulo')::int hora, count(*) qtd, sum(v.total) total
      from v group by 1
  )
  select jsonb_build_object(
    'inicio', p_inicio,
    'qtd', (select count(*) from v),
    'total', coalesce((select sum(total) from v), 0),
    'dinheiro', coalesce((select valor from pg where forma = 'dinheiro'), 0),
    'pix', coalesce((select valor from pg where forma = 'pix'), 0),
    'debito', coalesce((select valor from pg where forma = 'debito'), 0),
    'credito', coalesce((select valor from pg where forma = 'credito'), 0),
    'outro', coalesce((select sum(valor) from pg where forma not in ('dinheiro', 'pix', 'debito', 'credito')), 0),
    'ultima_venda_em', (select max(created_at) from v),
    -- na ordem do expediente: 14h, 15h ... 23h, 0h, 1h (madrugada no fim)
    'por_hora', coalesce((select jsonb_agg(jsonb_build_object('hora', hora, 'qtd', qtd, 'total', total)
                                           order by (hora + 18) % 24) from h), '[]'))
$$;
revoke all on function deusede.expediente_vendas(date, timestamptz) from public, anon, authenticated;

-- dia, dias (os últimos 30 que tiveram entrada) e, para quem vê o financeiro,
-- as vendas de hoje desde a primeira entrada (ou desde as 6h, sem entrada)
create or replace function deusede.expediente_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_dia date := rotina_dia();
  v_inicio timestamptz;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao expediente.'; end if;
  select min(entrada_em) into v_inicio from expediente_entradas where dia = v_dia;
  v_inicio := coalesce(v_inicio, (v_dia + time '06:00') at time zone 'America/Sao_Paulo');
  return jsonb_build_object(
    'dia', v_dia,
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d.dia, 'entradas', d.entradas) order by d.dia desc)
        from (select e.dia, jsonb_agg(jsonb_build_object('quem', e.quem, 'entrada_em', e.entrada_em) order by e.entrada_em) entradas
                from expediente_entradas e group by e.dia order by e.dia desc limit 30) d), '[]'),
    'vendas', case when deusede.pode_ver_financeiro() then expediente_vendas(v_dia, v_inicio) end);
end $$;

-- p: { quem }
create or replace function deusede.expediente_marcar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_hora timestamptz := coalesce(nullif(current_setting('deusede.feito_em', true), '')::timestamptz, now());
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para abrir o dia.'; end if;
  insert into expediente_entradas (dia, quem, entrada_em)
  values (rotina_dia(v_hora), left(btrim(coalesce(deusede.txt(p, 'quem'), '')), 40), v_hora)
  on conflict (dia, quem) do nothing;
  return expediente_dados();
end $$;

revoke all on function deusede.expediente_dados(jsonb), deusede.expediente_marcar(jsonb) from public, anon;
grant execute on function deusede.expediente_dados(jsonb), deusede.expediente_marcar(jsonb) to authenticated;

-- sem internet: a marcação espera no aparelho e vai com a hora em que foi feita
do $$
declare v text[] := deusede.funcoes_offline();
begin
  if not ('expediente_marcar' = any (v)) then
    v := v || array['expediente_marcar'];
    execute format('create or replace function deusede.funcoes_offline() returns text[] language sql immutable as %L',
                   format('select %L::text[]', v));
  end if;
end $$;
