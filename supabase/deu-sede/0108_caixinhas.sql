-- =====================================================================
-- 0108: CAIXINHAS (separar o dinheiro antes de gastar).
-- Pedido do dono (24/12): uma aba separada que diz, dia por dia, quanto tirar
-- do caixa e guardar em cada caixinha, já com os percentuais prontos: lucro,
-- retirada do Matheus, retirada do Eron (saídas separadas), impostos e contas
-- da loja. Vai somando dia por dia e, na segunda-feira, mostra o total da
-- semana que fechou (segunda a domingo) para retirar. "Retirei" lança a saída
-- no caixa; o que não foi retirado acumula.
--
-- NOVO: tabelas caixinhas, caixinha_percentuais (quanto e a partir de que dia)
--   e caixinha_retiradas (qual dia foi pago por qual saída do caixa); funções
--   caixinha_dados, caixinha_retirar e caixinha_percentuais_salvar.
-- Cada caixinha gera a SUA saída (registrar_saida_caixa, 0071/0073): aparece
--   nas saídas do dia, no fechamento e no saldo. Desfazer = estornar_saida_caixa:
--   se a saída for desfeita (aqui ou no PDV), o dia volta a ficar pendente.
-- NÃO MUDA: vendas, preços, estoque e lançamentos que já existem.
-- Rodar depois da 0106. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.caixinhas (
  id text primary key,
  nome text not null,
  detalhe text not null default '',
  ordem int not null default 0,
  ativo boolean not null default true
);
create table if not exists deusede.caixinha_percentuais (
  caixinha_id text not null references deusede.caixinhas (id) on delete restrict,
  a_partir_de date not null,
  percentual numeric(5, 2) not null check (percentual >= 0 and percentual <= 50),
  definido_por uuid default auth.uid(),
  definido_em timestamptz not null default now(),
  primary key (caixinha_id, a_partir_de)
);
create table if not exists deusede.caixinha_retiradas (
  id bigint generated always as identity primary key,
  caixinha_id text not null references deusede.caixinhas (id) on delete restrict,
  dia date not null,
  valor numeric(14, 2) not null check (valor > 0),
  movimento_id bigint not null references deusede.caixa_movimentos (id) on delete restrict,
  chave uuid not null,
  criado_em timestamptz not null default now(),
  unique (movimento_id, caixinha_id, dia)
);
create index if not exists caixinha_retiradas_dia on deusede.caixinha_retiradas (caixinha_id, dia);
create index if not exists caixinha_retiradas_chave on deusede.caixinha_retiradas (chave);
alter table deusede.caixinhas enable row level security;
alter table deusede.caixinha_percentuais enable row level security;
alter table deusede.caixinha_retiradas enable row level security;
revoke all on deusede.caixinhas, deusede.caixinha_percentuais, deusede.caixinha_retiradas from public, anon, authenticated;

-- começa em 24/12/2026 com o padrão combinado (os percentuais mudam na tela)
insert into deusede.caixinhas (id, nome, detalhe, ordem) values
  ('lucro', 'Lucro', 'Guardar e não mexer', 1),
  ('matheus', 'Matheus', 'Retirada do Matheus', 2),
  ('eron', 'Eron', 'Retirada do Eron', 3),
  ('impostos', 'Impostos', 'DAS e outras guias', 4),
  ('contas', 'Contas da loja', 'Aluguel, energia, internet, Kátia', 5)
on conflict (id) do nothing;
insert into deusede.caixinha_percentuais (caixinha_id, a_partir_de, percentual)
select x.id, date '2026-12-24', x.p from (values ('lucro', 5), ('matheus', 3), ('eron', 3), ('impostos', 1), ('contas', 12)) x(id, p)
 where not exists (select 1 from deusede.caixinha_percentuais);

-- Uma linha por caixinha e por dia: quanto separar, quanto já foi retirado e quanto falta.
create or replace function deusede.caixinha_dias()
returns table (caixinha_id text, dia date, vendas numeric, percentual numeric, separar numeric, retirado numeric, falta numeric)
language sql stable security definer set search_path = deusede as $$
  with ini as (select min(a_partir_de) d from caixinha_percentuais),
  v as (
    select data_brasil(v.created_at) dia, sum(v.total) total
      from vendas v, ini
     where v.status = 'concluida' and v.created_at >= (ini.d::timestamp at time zone 'America/Sao_Paulo')
     group by 1
  ), r as (
    select c.caixinha_id, c.dia, sum(c.valor) valor
      from caixinha_retiradas c
     where not exists (select 1 from caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                         and e.descricao like 'Estorno da saída #' || c.movimento_id || ':%')
     group by 1, 2
  ), dd as (select dia from v union select dia from r)
  select c.id, dd.dia, coalesce(v.total, 0), p.percentual,
         round(coalesce(v.total, 0) * p.percentual / 100, 2),
         coalesce(r.valor, 0),
         greatest(round(coalesce(v.total, 0) * p.percentual / 100, 2) - coalesce(r.valor, 0), 0)
    from dd
    cross join caixinhas c
    cross join lateral (select q.percentual from caixinha_percentuais q where q.caixinha_id = c.id and q.a_partir_de <= dd.dia order by q.a_partir_de desc limit 1) p
    left join v on v.dia = dd.dia
    left join r on r.dia = dd.dia and r.caixinha_id = c.id
   where c.ativo
$$;
revoke all on function deusede.caixinha_dias() from public, anon, authenticated;

create or replace function deusede.caixinha_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v jsonb; v_segunda date := date_trunc('week', current_date)::date;
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  with d as materialized (select * from caixinha_dias()),
  por_dia as (
    select d.dia, max(d.vendas) vendas, sum(d.falta) falta, sum(d.retirado) retirado,
           jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'percentual', d.percentual, 'falta', d.falta, 'retirado', d.retirado) order by c.ordem) itens
      from d join caixinhas c on c.id = d.caixinha_id
     group by d.dia
  )
  select jsonb_build_object(
    'hoje', current_date,
    'saldo_caixa', deusede.saldo_caixa(),
    'pendente', coalesce((select sum(falta) from d), 0),
    'segunda', v_segunda,
    'a_retirar', coalesce((select sum(falta) from d where d.dia < v_segunda), 0),
    'caixinhas', (select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'detalhe', c.detalhe,
          'percentual', coalesce((select q.percentual from caixinha_percentuais q where q.caixinha_id = c.id and q.a_partir_de <= current_date order by q.a_partir_de desc limit 1), 0),
          'pendente', coalesce((select sum(d.falta) from d where d.caixinha_id = c.id), 0),
          'a_retirar', coalesce((select sum(d.falta) from d where d.caixinha_id = c.id and d.dia < v_segunda), 0),
          'retirado', coalesce((select sum(d.retirado) from d where d.caixinha_id = c.id), 0)) order by c.ordem)
        from caixinhas c where c.ativo),
    'dias', coalesce((select jsonb_agg(to_jsonb(x) order by x.dia desc) from (
        select * from por_dia y order by y.falta > 0 desc, y.dia desc limit 120) x), '[]'),
    'retiradas', coalesce((select jsonb_agg(to_jsonb(s) order by s.id desc) from (
        select m.id, m.created_at, -m.valor as valor, m.descricao, g.nome, g.dias,
               exists (select 1 from caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                          and e.descricao like 'Estorno da saída #' || m.id || ':%') as desfeita
          from caixa_movimentos m
          join (select r.movimento_id, max(c.nome) nome, count(*) dias
                  from caixinha_retiradas r join caixinhas c on c.id = r.caixinha_id group by 1) g on g.movimento_id = m.id
         order by m.id desc limit 40) s), '[]')
  ) into v;
  return v;
end $$;

-- p: { chave, forma: 'pix'|'dinheiro', caixinha (vazio = todas), dia (só esse dia),
--      ate (até esse dia; dia e ate vazios = todos os pendentes),
--      valor (o total que a tela mostrou), quem }. Uma saída do caixa para cada caixinha.
create or replace function deusede.caixinha_retirar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_chave uuid := deusede.uid(p, 'chave');
  v_dia date := deusede.txt(p, 'dia')::date;
  v_ate date := deusede.txt(p, 'ate')::date;
  v_caixinha text := deusede.txt(p, 'caixinha');
  v_forma text := deusede.txt(p, 'forma');
  v_mostrado numeric := deusede.num(p, 'valor');
  v_quem text := left(btrim(coalesce(deusede.txt(p, 'quem'), '')), 40);
  v_total numeric; v_saldo numeric; v_linhas jsonb; v_mov bigint; g record;
begin
  perform deusede.exigir_edicao();
  if v_chave is null then raise exception 'Falta a chave do envio.'; end if;
  if v_forma is null or v_forma not in ('pix', 'dinheiro') then raise exception 'Escolha se a retirada foi em dinheiro ou PIX.'; end if;
  perform pg_advisory_xact_lock(hashtext('deusede.saida_caixa'));
  -- reenvio (toque duplo): não tira de novo
  if exists (select 1 from caixinha_retiradas where chave = v_chave) then return deusede.caixinha_dados(); end if;

  select coalesce(sum(d.falta), 0), jsonb_agg(jsonb_build_object('c', d.caixinha_id, 'dia', d.dia, 'falta', d.falta))
    into v_total, v_linhas
    from caixinha_dias() d
   where d.falta > 0 and (v_dia is null or d.dia = v_dia) and (v_ate is null or d.dia <= v_ate) and (v_caixinha is null or d.caixinha_id = v_caixinha);
  if v_total <= 0 then raise exception 'Não há nada para retirar.'; end if;
  if v_mostrado is not null and abs(v_mostrado - v_total) > 0.005 then
    raise exception 'O valor mudou para R$ % (entrou ou saiu venda). Confira e toque de novo.', replace(to_char(v_total, 'FM999999990.00'), '.', ',');
  end if;
  v_saldo := deusede.saldo_caixa();
  if v_saldo < v_total then raise exception 'O caixa tem só R$ %. Não dá para retirar R$ %.', replace(to_char(v_saldo, 'FM999999990.00'), '.', ','), replace(to_char(v_total, 'FM999999990.00'), '.', ','); end if;

  for g in
    select c.id, c.nome, sum((x ->> 'falta')::numeric) valor, min((x ->> 'dia')::date) de, max((x ->> 'dia')::date) ate
      from jsonb_array_elements(v_linhas) x join caixinhas c on c.id = x ->> 'c'
     group by c.id, c.nome, c.ordem order by c.ordem
  loop
    v_mov := (deusede.registrar_saida_caixa(jsonb_build_object('valor', g.valor, 'motivo', 'outro', 'descricao',
        case v_forma when 'pix' then '(PIX)' else '(Dinheiro)' end || ' Caixinha ' || g.nome || ' - ' || to_char(g.de, 'DD/MM')
        || case when g.ate > g.de then ' a ' || to_char(g.ate, 'DD/MM') else '' end
        || case when v_quem <> '' then ' · por ' || v_quem else '' end)) ->> 'id')::bigint;
    insert into caixinha_retiradas (caixinha_id, dia, valor, movimento_id, chave)
    select g.id, (x ->> 'dia')::date, (x ->> 'falta')::numeric, v_mov, v_chave
      from jsonb_array_elements(v_linhas) x where x ->> 'c' = g.id;
  end loop;
  return deusede.caixinha_dados();
end $$;

-- p: { percentuais: { lucro: 5, matheus: 3, ... } }. Vale de hoje em diante; os dias anteriores não mudam.
create or replace function deusede.caixinha_percentuais_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare c record; v numeric; v_soma numeric := 0;
begin
  perform deusede.exigir_edicao();
  if jsonb_typeof(p -> 'percentuais') is distinct from 'object' then raise exception 'Informe os percentuais.'; end if;
  for c in select * from caixinhas where ativo order by ordem loop
    v := deusede.num(p -> 'percentuais', c.id);
    if v is null or v < 0 or v > 50 then raise exception 'Percentual de "%" inválido (de 0 a 50).', c.nome; end if;
    v_soma := v_soma + v;
    insert into caixinha_percentuais (caixinha_id, a_partir_de, percentual) values (c.id, current_date, v)
    on conflict (caixinha_id, a_partir_de) do update set percentual = excluded.percentual, definido_por = auth.uid(), definido_em = now();
  end loop;
  if v_soma > 60 then raise exception 'As caixinhas somam %, demais: não sobra para repor a mercadoria (máximo 60).', replace(trim_scale(v_soma)::text, '.', ',') || '%'; end if;
  return deusede.caixinha_dados();
end $$;

revoke all on function deusede.caixinha_dados(jsonb), deusede.caixinha_retirar(jsonb), deusede.caixinha_percentuais_salvar(jsonb) from public, anon;
grant execute on function deusede.caixinha_dados(jsonb), deusede.caixinha_retirar(jsonb), deusede.caixinha_percentuais_salvar(jsonb) to authenticated;
