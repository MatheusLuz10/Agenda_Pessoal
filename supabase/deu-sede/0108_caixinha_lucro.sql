-- =====================================================================
-- 0108: CAIXINHA DO LUCRO (guardar o lucro primeiro).
-- Pedido do dono (24/12): uma aba separada que diz, dia por dia, quanto dá
-- para tirar do caixa e guardar (5% das vendas do dia). O botão "Retirei"
-- lança a saída no caixa; o dia que não foi retirado vai acumulando.
--
-- NOVO: tabelas caixinha_percentuais (o percentual e a partir de que dia ele
--   vale) e caixinha_retiradas (qual dia foi pago por qual saída do caixa);
--   funções caixinha_dados, caixinha_retirar e caixinha_percentual_salvar.
-- A retirada usa a registrar_saida_caixa (0071/0073): aparece nas saídas do
--   dia, no fechamento e no saldo. Desfazer = estornar_saida_caixa: se a saída
--   for desfeita (aqui ou no PDV), o dia volta a ficar pendente.
-- NÃO MUDA: vendas, preços, estoque e lançamentos que já existem.
-- Rodar depois da 0106. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.caixinha_percentuais (
  a_partir_de date primary key,
  percentual numeric(5, 2) not null check (percentual > 0 and percentual <= 50),
  definido_por uuid default auth.uid(),
  definido_em timestamptz not null default now()
);
create table if not exists deusede.caixinha_retiradas (
  id bigint generated always as identity primary key,
  dia date not null,
  valor numeric(14, 2) not null check (valor > 0),
  movimento_id bigint not null references deusede.caixa_movimentos (id) on delete restrict,
  chave uuid not null,
  criado_em timestamptz not null default now(),
  unique (movimento_id, dia)
);
create index if not exists caixinha_retiradas_dia on deusede.caixinha_retiradas (dia);
create index if not exists caixinha_retiradas_chave on deusede.caixinha_retiradas (chave);
alter table deusede.caixinha_percentuais enable row level security;
alter table deusede.caixinha_retiradas enable row level security;
revoke all on deusede.caixinha_percentuais, deusede.caixinha_retiradas from public, anon, authenticated;

-- começa em 24/12/2026, com 5%
insert into deusede.caixinha_percentuais (a_partir_de, percentual)
select date '2026-12-24', 5 where not exists (select 1 from deusede.caixinha_percentuais);

-- Um dia por linha: vendas, percentual, quanto separar, quanto já foi retirado.
create or replace function deusede.caixinha_dias()
returns table (dia date, vendas numeric, percentual numeric, separar numeric, retirado numeric, falta numeric)
language sql stable security definer set search_path = deusede as $$
  with ini as (select min(a_partir_de) d from caixinha_percentuais),
  v as (
    select data_brasil(v.created_at) dia, sum(v.total) total
      from vendas v, ini
     where v.status = 'concluida' and v.created_at >= (ini.d::timestamp at time zone 'America/Sao_Paulo')
     group by 1
  ), r as (
    select c.dia, sum(c.valor) valor
      from caixinha_retiradas c
     where not exists (select 1 from caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                         and e.descricao like 'Estorno da saída #' || c.movimento_id || ':%')
     group by 1
  ), t as (
    select coalesce(v.dia, r.dia) dia, coalesce(v.total, 0) vendas, coalesce(r.valor, 0) retirado
      from v full join r on r.dia = v.dia
  )
  select t.dia, t.vendas, p.percentual,
         round(t.vendas * p.percentual / 100, 2),
         t.retirado,
         greatest(round(t.vendas * p.percentual / 100, 2) - t.retirado, 0)
    from t
    cross join lateral (select q.percentual from caixinha_percentuais q where q.a_partir_de <= t.dia order by q.a_partir_de desc limit 1) p
$$;
revoke all on function deusede.caixinha_dias() from public, anon, authenticated;

create or replace function deusede.caixinha_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return jsonb_build_object(
    'hoje', current_date,
    'percentual', (select q.percentual from caixinha_percentuais q where q.a_partir_de <= current_date order by q.a_partir_de desc limit 1),
    'saldo_caixa', deusede.saldo_caixa(),
    'pendente', coalesce((select sum(falta) from caixinha_dias()), 0),
    'guardado', coalesce((select sum(retirado) from caixinha_dias()), 0),
    'dias', coalesce((select jsonb_agg(to_jsonb(d) order by d.dia desc) from (
        select * from caixinha_dias() x order by x.falta > 0 desc, x.dia desc limit 120) d), '[]'),
    'retiradas', coalesce((select jsonb_agg(to_jsonb(s) order by s.id desc) from (
        select m.id, m.created_at, -m.valor as valor, m.descricao,
               (select count(*) from caixinha_retiradas c where c.movimento_id = m.id) as dias,
               exists (select 1 from caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                          and e.descricao like 'Estorno da saída #' || m.id || ':%') as desfeita
          from caixa_movimentos m
         where exists (select 1 from caixinha_retiradas c where c.movimento_id = m.id)
         order by m.id desc limit 30) s), '[]')
  );
end $$;

-- p: { chave, forma: 'pix'|'dinheiro', dia (vazio = todos os pendentes), valor (o que a tela mostrou), quem }
create or replace function deusede.caixinha_retirar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_chave uuid := deusede.uid(p, 'chave');
  v_dia date := deusede.txt(p, 'dia')::date;
  v_forma text := deusede.txt(p, 'forma');
  v_mostrado numeric := deusede.num(p, 'valor');
  v_quem text := left(btrim(coalesce(deusede.txt(p, 'quem'), '')), 40);
  v_total numeric; v_de date; v_ate date; v_saldo numeric; v_dias jsonb; v_mov bigint;
begin
  perform deusede.exigir_edicao();
  if v_chave is null then raise exception 'Falta a chave do envio.'; end if;
  if v_forma is null or v_forma not in ('pix', 'dinheiro') then raise exception 'Escolha se a retirada foi em dinheiro ou PIX.'; end if;
  perform pg_advisory_xact_lock(hashtext('deusede.saida_caixa'));
  -- reenvio (toque duplo): não tira de novo
  if exists (select 1 from caixinha_retiradas where chave = v_chave) then return deusede.caixinha_dados(); end if;

  select sum(d.falta), min(d.dia), max(d.dia), jsonb_agg(jsonb_build_object('dia', d.dia, 'falta', d.falta))
    into v_total, v_de, v_ate, v_dias
    from caixinha_dias() d where d.falta > 0 and (v_dia is null or d.dia = v_dia);
  if coalesce(v_total, 0) <= 0 then raise exception 'Não há nada para retirar%.', case when v_dia is null then '' else ' nesse dia' end; end if;
  if v_mostrado is not null and abs(v_mostrado - v_total) > 0.005 then
    raise exception 'O valor mudou para R$ % (entrou ou saiu venda). Confira e toque de novo.', replace(to_char(v_total, 'FM999999990.00'), '.', ',');
  end if;
  v_saldo := deusede.saldo_caixa();
  if v_saldo < v_total then raise exception 'O caixa tem só R$ %. Não dá para retirar R$ %.', replace(to_char(v_saldo, 'FM999999990.00'), '.', ','), replace(to_char(v_total, 'FM999999990.00'), '.', ','); end if;

  v_mov := (deusede.registrar_saida_caixa(jsonb_build_object('valor', v_total, 'motivo', 'outro', 'descricao',
      case v_forma when 'pix' then '(PIX)' else '(Dinheiro)' end || ' Lucro guardado na caixinha - ' || to_char(v_de, 'DD/MM')
      || case when v_ate > v_de then ' a ' || to_char(v_ate, 'DD/MM') else '' end
      || case when v_quem <> '' then ' · por ' || v_quem else '' end)) ->> 'id')::bigint;
  insert into caixinha_retiradas (dia, valor, movimento_id, chave)
  select (x ->> 'dia')::date, (x ->> 'falta')::numeric, v_mov, v_chave from jsonb_array_elements(v_dias) x;
  return deusede.caixinha_dados();
end $$;

-- O novo percentual vale de hoje em diante; os dias anteriores não mudam.
create or replace function deusede.caixinha_percentual_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v numeric := deusede.num(p, 'percentual');
begin
  perform deusede.exigir_edicao();
  if v is null or v <= 0 or v > 50 then raise exception 'Informe um percentual entre 0,1 e 50.'; end if;
  insert into caixinha_percentuais (a_partir_de, percentual) values (current_date, v)
  on conflict (a_partir_de) do update set percentual = excluded.percentual, definido_por = auth.uid(), definido_em = now();
  return deusede.caixinha_dados();
end $$;

revoke all on function deusede.caixinha_dados(jsonb), deusede.caixinha_retirar(jsonb), deusede.caixinha_percentual_salvar(jsonb) from public, anon;
grant execute on function deusede.caixinha_dados(jsonb), deusede.caixinha_retirar(jsonb), deusede.caixinha_percentual_salvar(jsonb) to authenticated;
