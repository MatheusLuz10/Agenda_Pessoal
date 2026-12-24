-- =====================================================================
-- 0110: CAIXINHAS, SEGUNDA PARTE (ideias do livro "Lucro Primeiro").
-- Pedido do dono (24/12): lucro subindo 1% a cada trimestre, o prêmio
-- trimestral (metade do lucro guardado) e quanto tem em cada caixinha.
--
-- NOVO: caixinha_plano (a subida do lucro), caixinha_usos (dinheiro que saiu
--   da caixinha: conta paga ou prêmio); funções caixinha_plano_dados,
--   caixinha_plano_salvar, caixinha_usar e caixinha_uso_desfazer.
-- MUDA: caixinha_percentuais_salvar também refaz a subida do lucro.
-- O dinheiro da caixinha JÁ saiu do caixa na retirada: usar ou tirar o prêmio
--   NÃO lança nada no caixa (senão contaria duas vezes).
-- Rodar depois da 0108. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.caixinha_plano (
  unico boolean primary key default true check (unico),
  ativa boolean not null default true,
  passo numeric(5, 2) not null default 1 check (passo > 0 and passo <= 5),
  teto numeric(5, 2) not null default 10 check (teto > 0 and teto <= 30),
  comeca_em date not null
);
create table if not exists deusede.caixinha_usos (
  id bigint generated always as identity primary key,
  caixinha_id text not null references deusede.caixinhas (id) on delete restrict,
  tipo text not null check (tipo in ('uso', 'premio')),
  valor numeric(14, 2) not null check (valor > 0),
  descricao text not null default '',
  trimestre date,
  chave uuid not null unique,
  quem text not null default '',
  criado_em timestamptz not null default now(),
  desfeito_em timestamptz
);
-- um prêmio por trimestre
create unique index if not exists caixinha_premio_trimestre on deusede.caixinha_usos (trimestre) where tipo = 'premio' and desfeito_em is null;
alter table deusede.caixinha_plano enable row level security;
alter table deusede.caixinha_usos enable row level security;
revoke all on deusede.caixinha_plano, deusede.caixinha_usos from public, anon, authenticated;

-- Quanto tem em cada caixinha: o que foi retirado do caixa menos o que já foi usado.
create or replace function deusede.caixinha_guardado(p_antes_de date default null)
returns table (caixinha_id text, guardado numeric)
language sql stable security definer set search_path = deusede as $$
  select c.id,
         coalesce((select sum(r.valor) from caixinha_retiradas r
                    where r.caixinha_id = c.id and (p_antes_de is null or data_brasil(r.criado_em) < p_antes_de)
                      and not exists (select 1 from caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                                        and e.descricao like 'Estorno da saída #' || r.movimento_id || ':%')), 0)
       - coalesce((select sum(u.valor) from caixinha_usos u
                    where u.caixinha_id = c.id and u.desfeito_em is null and (p_antes_de is null or data_brasil(u.criado_em) < p_antes_de)), 0)
    from caixinhas c where c.ativo
$$;
revoke all on function deusede.caixinha_guardado(date) from public, anon, authenticated;

-- Primeiro dia de trimestre (jan, abr, jul, out) com pelo menos 60 dias pela frente.
create or replace function deusede.caixinha_proximo_trimestre(p_hoje date)
returns date language sql immutable as $$
  select (t + case when t - p_hoje < 60 then interval '3 months' else interval '0' end)::date
    from (select (date_trunc('quarter', p_hoje::timestamp) + interval '3 months')::date t) x
$$;
revoke all on function deusede.caixinha_proximo_trimestre(date) from public, anon, authenticated;

-- Refaz os degraus futuros do lucro a partir do percentual que vale hoje.
create or replace function deusede.caixinha_subida_refazer()
returns void language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare pl caixinha_plano; v_p numeric; v_outras numeric; v_d date;
begin
  select * into pl from caixinha_plano;
  delete from caixinha_percentuais where caixinha_id = 'lucro' and a_partir_de > current_date;
  if pl.unico is null or not pl.ativa then return; end if;
  select q.percentual into v_p from caixinha_percentuais q where q.caixinha_id = 'lucro' order by a_partir_de desc limit 1;
  select coalesce(sum(x.percentual), 0) into v_outras from caixinhas c
    cross join lateral (select q.percentual from caixinha_percentuais q where q.caixinha_id = c.id order by q.a_partir_de desc limit 1) x
   where c.ativo and c.id <> 'lucro';
  if greatest(pl.teto, v_p) + v_outras > 60 then raise exception 'Com o lucro em %, as caixinhas passam de 60%% das vendas. Diminua o limite da subida.', replace(trim_scale(greatest(pl.teto, v_p))::text, '.', ',') || '%'; end if;
  v_d := greatest(pl.comeca_em, (date_trunc('quarter', current_date::timestamp) + interval '3 months')::date);
  while v_p < pl.teto loop
    v_p := least(v_p + pl.passo, pl.teto);
    insert into caixinha_percentuais (caixinha_id, a_partir_de, percentual) values ('lucro', v_d, v_p);
    v_d := (v_d + interval '3 months')::date;
  end loop;
end $$;
revoke all on function deusede.caixinha_subida_refazer() from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from deusede.caixinha_plano) then
    insert into deusede.caixinha_plano (comeca_em) values (deusede.caixinha_proximo_trimestre(deusede.data_brasil(now())));
    perform deusede.caixinha_subida_refazer();
  end if;
end $$;

create or replace function deusede.caixinha_plano_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_tri date := date_trunc('quarter', current_date)::date; v_inicio date; v_base numeric;
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  select min(a_partir_de) into v_inicio from caixinha_percentuais;
  select greatest(g.guardado, 0) into v_base from caixinha_guardado(v_tri) g where g.caixinha_id = 'lucro';
  return jsonb_build_object(
    'guardado', (select jsonb_object_agg(g.caixinha_id, g.guardado) from caixinha_guardado() g),
    'plano', (select jsonb_build_object('ativa', pl.ativa, 'passo', pl.passo, 'teto', pl.teto, 'comeca_em', pl.comeca_em,
        'degraus', coalesce((select jsonb_agg(jsonb_build_object('dia', q.a_partir_de, 'percentual', q.percentual) order by q.a_partir_de)
                     from caixinha_percentuais q where q.caixinha_id = 'lucro' and q.a_partir_de > current_date), '[]')) from caixinha_plano pl),
    -- o primeiro prêmio espera um trimestre quase inteiro de caixinha
    'premio', jsonb_build_object(
        'trimestre', v_tri,
        'liberado', v_inicio <= v_tri - 60,
        'proximo', case when v_inicio <= v_tri - 60 then (v_tri + interval '3 months')::date else caixinha_proximo_trimestre(v_inicio) end,
        'base', v_base,
        'valor', round(v_base / 2, 2),
        'tirado', (select u.valor from caixinha_usos u where u.tipo = 'premio' and u.trimestre = v_tri and u.desfeito_em is null)),
    -- a mercadoria está cabendo no que sobra? (últimos 30 dias)
    'giro', jsonb_build_object(
        'vendas', coalesce((select sum(total) from vendas where status = 'concluida' and data_brasil(created_at) > current_date - 30), 0),
        'compras', coalesce((select sum(i.subtotal) from notas_entrada n join notas_entrada_itens i on i.nota_id = n.id where n.data_entrada > current_date - 30 and n.data_entrada <= current_date), 0),
        'percentual', coalesce((select sum(x.percentual) from caixinhas c cross join lateral (select q.percentual from caixinha_percentuais q
                         where q.caixinha_id = c.id and q.a_partir_de <= current_date order by q.a_partir_de desc limit 1) x where c.ativo), 0)),
    'usos', coalesce((select jsonb_agg(to_jsonb(s) order by s.id desc) from (
        select u.id, u.criado_em, c.nome, u.tipo, u.valor, u.descricao, u.quem, u.desfeito_em is not null desfeito
          from caixinha_usos u join caixinhas c on c.id = u.caixinha_id order by u.id desc limit 40) s), '[]'));
end $$;

-- p: { ativa, passo, teto, adiar?: true (empurra o próximo degrau um trimestre) }
create or replace function deusede.caixinha_plano_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_passo numeric := deusede.num(p, 'passo'); v_teto numeric := deusede.num(p, 'teto'); v_prox date;
begin
  perform deusede.exigir_edicao();
  if v_passo is null or v_passo <= 0 or v_passo > 5 then raise exception 'A subida precisa ser de até 5%% por trimestre.'; end if;
  if v_teto is null or v_teto <= 0 or v_teto > 30 then raise exception 'O limite do lucro precisa ser de até 30%%.'; end if;
  select min(a_partir_de) into v_prox from caixinha_percentuais where caixinha_id = 'lucro' and a_partir_de > current_date;
  update caixinha_plano set ativa = coalesce((p ->> 'ativa')::boolean, ativa), passo = v_passo, teto = v_teto,
         comeca_em = case when (p ->> 'adiar')::boolean then (coalesce(v_prox, caixinha_proximo_trimestre(current_date)) + interval '3 months')::date
                          when comeca_em <= current_date then caixinha_proximo_trimestre(current_date) else comeca_em end
   where unico;
  perform caixinha_subida_refazer();
  return caixinha_plano_dados();
end $$;

-- p: { chave, tipo: 'uso'|'premio', caixinha (uso), valor, descricao, quem }. Não mexe no caixa.
create or replace function deusede.caixinha_usar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare
  v_chave uuid := deusede.uid(p, 'chave'); v_tipo text := coalesce(deusede.txt(p, 'tipo'), 'uso'); v_valor numeric := deusede.num(p, 'valor');
  v_id text; v_tem numeric; v_premio jsonb; v_desc text := left(btrim(coalesce(deusede.txt(p, 'descricao'), '')), 120);
begin
  perform deusede.exigir_edicao();
  if v_chave is null then raise exception 'Falta a chave do envio.'; end if;
  perform pg_advisory_xact_lock(hashtext('deusede.caixinha_usos'));
  if exists (select 1 from caixinha_usos where chave = v_chave) then return caixinha_plano_dados(); end if;
  if v_tipo = 'premio' then
    v_id := 'lucro'; v_desc := 'Prêmio do trimestre';
    v_premio := caixinha_plano_dados() -> 'premio';
    if not (v_premio ->> 'liberado')::boolean then raise exception 'O primeiro prêmio é só depois de um trimestre de caixinha.'; end if;
    if v_premio ->> 'tirado' is not null then raise exception 'O prêmio deste trimestre já foi tirado.'; end if;
    if v_valor is null or v_valor <> (v_premio ->> 'valor')::numeric then raise exception 'O valor do prêmio mudou. Confira e toque de novo.'; end if;
  elsif v_tipo = 'uso' then
    select id into v_id from caixinhas where id = deusede.txt(p, 'caixinha') and ativo;
    if v_id is null then raise exception 'Escolha a caixinha.'; end if;
    if v_desc = '' then raise exception 'Escreva com o que usou.'; end if;
  else raise exception 'Tipo inválido.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  v_valor := round(v_valor, 2);
  select guardado into v_tem from caixinha_guardado() where caixinha_id = v_id;
  if v_valor > v_tem then raise exception 'Esta caixinha tem só R$ %.', replace(to_char(greatest(v_tem, 0), 'FM999999990.00'), '.', ','); end if;
  insert into caixinha_usos (caixinha_id, tipo, valor, descricao, trimestre, chave, quem)
  values (v_id, v_tipo, v_valor, v_desc, case when v_tipo = 'premio' then date_trunc('quarter', current_date)::date end, v_chave, left(coalesce(deusede.txt(p, 'quem'), ''), 40));
  return caixinha_plano_dados();
end $$;

create or replace function deusede.caixinha_uso_desfazer(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
begin
  perform deusede.exigir_edicao();
  update caixinha_usos set desfeito_em = now() where id = deusede.num(p, 'id') and desfeito_em is null;
  if not found then raise exception 'Este lançamento já foi desfeito.'; end if;
  return caixinha_plano_dados();
end $$;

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
  perform caixinha_subida_refazer();
  return deusede.caixinha_dados();
end $$;

revoke all on function deusede.caixinha_plano_dados(jsonb), deusede.caixinha_plano_salvar(jsonb), deusede.caixinha_usar(jsonb), deusede.caixinha_uso_desfazer(jsonb), deusede.caixinha_percentuais_salvar(jsonb) from public, anon;
grant execute on function deusede.caixinha_plano_dados(jsonb), deusede.caixinha_plano_salvar(jsonb), deusede.caixinha_usar(jsonb), deusede.caixinha_uso_desfazer(jsonb), deusede.caixinha_percentuais_salvar(jsonb) to authenticated;
