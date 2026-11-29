-- =====================================================================
-- DEU SEDE! — Migração 0076: FECHAR O CAIXA DO DIA.
--
-- O QUE MUDA NO BANCO (só coisas NOVAS):
--   * tabela caixa_fechamentos: um fechamento por dia, com o troco do
--     início, as vendas do dia por forma (dinheiro, PIX, débito, crédito,
--     outro), quanto deveria ter de dinheiro na gaveta, quanto foi contado,
--     a diferença (sobra ou falta), quanto fica na gaveta para o dia
--     seguinte, quem fechou e quando. Não se apaga: fechar de novo o mesmo
--     dia guarda o fechamento anterior no histórico do próprio dia;
--   * funções: caixa_fechamento_previa (as contas do dia antes de fechar),
--     caixa_fechar e caixa_fechamentos (lista).
--   Conta do dinheiro: troco do início + vendas em dinheiro do dia. As
--   saídas de caixa NÃO entram na conta do dia (saem do saldo total do
--   caixa); aparecem só para informação.
--   Fechar não trava o PDV: venda feita depois do fechamento aparece como
--   "vendas depois do fechamento" e dá para fechar o dia de novo.
-- NÃO MUDA: vendas, caixa_movimentos (saldo do caixa), estoque, produtos,
-- contas a pagar, Braseiro. Nenhum dado existente é alterado.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0075. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.caixa_fechamentos (
  id uuid primary key default gen_random_uuid(),
  dia date not null unique,
  troco_inicial numeric(12, 2) not null default 0 check (troco_inicial >= 0),
  vendas_qtd integer not null default 0,
  vendas_total numeric(12, 2) not null default 0,
  vendas_dinheiro numeric(12, 2) not null default 0,
  vendas_pix numeric(12, 2) not null default 0,
  vendas_debito numeric(12, 2) not null default 0,
  vendas_credito numeric(12, 2) not null default 0,
  vendas_outro numeric(12, 2) not null default 0,
  canceladas_qtd integer not null default 0,
  saidas_dinheiro numeric(12, 2) not null default 0,
  saidas_pix numeric(12, 2) not null default 0,
  esperado_dinheiro numeric(12, 2) not null,
  contado_dinheiro numeric(12, 2) not null check (contado_dinheiro >= 0),
  diferenca numeric(12, 2) not null,
  fica_na_gaveta numeric(12, 2) not null default 0 check (fica_na_gaveta >= 0),
  observacoes text not null default '' check (length(observacoes) <= 300),
  fechado_por text,
  fechado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  -- fechamentos anteriores do mesmo dia (quando fecha de novo)
  historico jsonb not null default '[]'
);
alter table deusede.caixa_fechamentos enable row level security;
revoke all on deusede.caixa_fechamentos from anon, authenticated;

create or replace function deusede.caixa_fechamentos_sem_apagar()
returns trigger language plpgsql as $$
begin
  raise exception 'Fechamento de caixa não se apaga (feche o dia de novo para corrigir).';
end $$;
drop trigger if exists caixa_fechamentos_sem_apagar on deusede.caixa_fechamentos;
create trigger caixa_fechamentos_sem_apagar before delete on deusede.caixa_fechamentos
  for each row execute function deusede.caixa_fechamentos_sem_apagar();

-- as contas de um dia (sem gravar nada)
create or replace function deusede.caixa_contas_do_dia(v_dia date)
returns jsonb language sql stable security definer set search_path = deusede as $$
  with v as (
    select v.id, v.status, v.total, v.created_at,
           coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total))) as pags
      from deusede.vendas v
     where deusede.data_brasil(v.created_at) = v_dia
  ), pg as (
    select x ->> 'forma' as forma, sum((x ->> 'valor')::numeric) as valor
      from v, jsonb_array_elements(v.pags) x
     where v.status = 'concluida'
     group by 1
  ), s as (
    select m.valor, m.descricao from deusede.caixa_movimentos m
     where m.origem = 'saida_pdv' and m.valor < 0 and m.data = v_dia
       and not exists (select 1 from deusede.caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                         and e.descricao like 'Estorno da saída #' || m.id || ':%')
  )
  select jsonb_build_object(
    'dia', v_dia,
    'vendas_qtd', (select count(*) from v where status = 'concluida'),
    'vendas_total', coalesce((select sum(total) from v where status = 'concluida'), 0),
    'vendas_dinheiro', coalesce((select valor from pg where forma = 'dinheiro'), 0),
    'vendas_pix', coalesce((select valor from pg where forma = 'pix'), 0),
    'vendas_debito', coalesce((select valor from pg where forma = 'debito'), 0),
    'vendas_credito', coalesce((select valor from pg where forma = 'credito'), 0),
    'vendas_outro', coalesce((select sum(valor) from pg where forma not in ('dinheiro', 'pix', 'debito', 'credito')), 0),
    'canceladas_qtd', (select count(*) from v where status = 'cancelada'),
    'saidas_dinheiro', coalesce((select -sum(valor) from s where descricao ilike '%(Dinheiro)%'), 0),
    'saidas_pix', coalesce((select -sum(valor) from s where descricao ilike '%(PIX)%'), 0),
    'saidas_total', coalesce((select -sum(valor) from s), 0),
    'ultima_venda_em', (select max(created_at) from v)
  )
$$;

-- p: { dia? } -> contas do dia + troco sugerido (o que o último fechamento deixou na gaveta) + fechamento já feito
create or replace function deusede.caixa_fechamento_previa(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dia date := coalesce(deusede.txt(p, 'dia')::date, deusede.data_brasil(now())); f deusede.caixa_fechamentos; c jsonb;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador fecha o caixa.'; end if;
  c := deusede.caixa_contas_do_dia(v_dia);
  select * into f from deusede.caixa_fechamentos where dia = v_dia;
  return c || jsonb_build_object(
    'troco_sugerido', coalesce((select fica_na_gaveta from deusede.caixa_fechamentos where dia < v_dia order by dia desc limit 1), 0),
    'fechamento', case when f.id is not null then to_jsonb(f) end,
    'vendas_depois_do_fechamento', case when f.id is not null then
        (select count(*) from deusede.vendas v where deusede.data_brasil(v.created_at) = v_dia and v.status = 'concluida' and v.created_at > f.fechado_em) end);
end $$;

-- p: { dia?, troco_inicial, contado_dinheiro, fica_na_gaveta?, observacoes?, quem? }
create or replace function deusede.caixa_fechar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_dia date := coalesce(deusede.txt(p, 'dia')::date, deusede.data_brasil(now()));
  v_troco numeric := round(coalesce(deusede.num(p, 'troco_inicial'), 0), 2);
  v_contado numeric := round(deusede.num(p, 'contado_dinheiro'), 2);
  v_fica numeric := round(coalesce(deusede.num(p, 'fica_na_gaveta'), 0), 2);
  v_obs text := btrim(coalesce(deusede.txt(p, 'observacoes'), ''));
  c jsonb;
  v_esperado numeric;
  f deusede.caixa_fechamentos;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador fecha o caixa.'; end if;
  if v_dia > deusede.data_brasil(now()) then raise exception 'Não dá para fechar um dia que ainda não chegou.'; end if;
  if v_troco < 0 or v_troco > 100000 then raise exception 'Troco do início inválido.'; end if;
  if v_contado is null or v_contado < 0 or v_contado > 1000000 then raise exception 'Informe quanto dinheiro tem na gaveta.'; end if;
  if v_fica < 0 or v_fica > v_contado then raise exception 'O que fica na gaveta não pode ser maior que o contado.'; end if;
  if length(v_obs) > 300 then raise exception 'Observação muito longa (até 300 letras).'; end if;
  perform pg_advisory_xact_lock(hashtext('deusede.fechar_caixa'));
  c := deusede.caixa_contas_do_dia(v_dia);
  -- saídas de caixa não entram na conta do dia (saem do saldo total)
  v_esperado := v_troco + (c ->> 'vendas_dinheiro')::numeric;
  select * into f from deusede.caixa_fechamentos where dia = v_dia for update;
  if f.id is null then
    insert into deusede.caixa_fechamentos (dia, troco_inicial, vendas_qtd, vendas_total, vendas_dinheiro, vendas_pix, vendas_debito, vendas_credito, vendas_outro,
        canceladas_qtd, saidas_dinheiro, saidas_pix, esperado_dinheiro, contado_dinheiro, diferenca, fica_na_gaveta, observacoes, fechado_por)
    values (v_dia, v_troco, (c ->> 'vendas_qtd')::int, (c ->> 'vendas_total')::numeric, (c ->> 'vendas_dinheiro')::numeric, (c ->> 'vendas_pix')::numeric,
        (c ->> 'vendas_debito')::numeric, (c ->> 'vendas_credito')::numeric, (c ->> 'vendas_outro')::numeric, (c ->> 'canceladas_qtd')::int,
        (c ->> 'saidas_dinheiro')::numeric, (c ->> 'saidas_pix')::numeric, v_esperado, v_contado, v_contado - v_esperado, v_fica, v_obs,
        nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''))
    returning * into f;
  else
    update deusede.caixa_fechamentos set
        historico = historico || jsonb_build_array(to_jsonb(f) - 'historico'),
        troco_inicial = v_troco, vendas_qtd = (c ->> 'vendas_qtd')::int, vendas_total = (c ->> 'vendas_total')::numeric,
        vendas_dinheiro = (c ->> 'vendas_dinheiro')::numeric, vendas_pix = (c ->> 'vendas_pix')::numeric, vendas_debito = (c ->> 'vendas_debito')::numeric,
        vendas_credito = (c ->> 'vendas_credito')::numeric, vendas_outro = (c ->> 'vendas_outro')::numeric, canceladas_qtd = (c ->> 'canceladas_qtd')::int,
        saidas_dinheiro = (c ->> 'saidas_dinheiro')::numeric, saidas_pix = (c ->> 'saidas_pix')::numeric,
        esperado_dinheiro = v_esperado, contado_dinheiro = v_contado, diferenca = v_contado - v_esperado, fica_na_gaveta = v_fica,
        observacoes = v_obs, fechado_por = nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), fechado_em = now(), criado_por = auth.uid()
     where id = f.id
    returning * into f;
  end if;
  return to_jsonb(f);
end $$;

-- p: { de?, ate? } -> fechamentos (mais novo primeiro)
create or replace function deusede.caixa_fechamentos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()) - 60); v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê os fechamentos de caixa.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(f) order by f.dia desc) from deusede.caixa_fechamentos f where f.dia between v_de and v_ate), '[]');
end $$;

grant execute on function deusede.caixa_fechamento_previa(jsonb), deusede.caixa_fechar(jsonb), deusede.caixa_fechamentos(jsonb) to authenticated;
revoke execute on function deusede.caixa_fechamento_previa(jsonb), deusede.caixa_fechar(jsonb), deusede.caixa_fechamentos(jsonb) from anon, public;
revoke all on function deusede.caixa_contas_do_dia(date) from anon, authenticated, public;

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
