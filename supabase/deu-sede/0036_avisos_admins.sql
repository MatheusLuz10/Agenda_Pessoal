-- =====================================================================
-- DEU SEDE! — Migração 0036: AVISOS ENTRE ADMINISTRADORES.
--
-- Aba "Avisos ADM" (dentro do ADM, só administradores):
--   * recados: aviso de um administrador para o outro (ou para os dois),
--     com assunto, texto, categoria, prioridade (normal, importante,
--     urgente), prazo, quem já leu, respostas e situação (aberto/resolvido);
--   * informacoes_adm: quadro de informações fixas (contatos, combinados,
--     horários...), com quem atualizou e quando.
-- Nada se apaga: aviso resolvido sai da lista de abertos, mas fica guardado.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0035. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.recados (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  autor text not null,
  para text not null default 'todos',
  categoria text not null default 'geral' check (categoria in ('geral', 'compras', 'estoque', 'financeiro', 'vendas', 'braseiro', 'equipe')),
  prioridade text not null default 'normal' check (prioridade in ('normal', 'importante', 'urgente')),
  assunto text not null check (length(btrim(assunto)) between 2 and 120),
  texto text not null default '' check (length(texto) <= 2000),
  prazo date,
  situacao text not null default 'aberto' check (situacao in ('aberto', 'resolvido')),
  resolvido_por text,
  resolvido_em timestamptz,
  lido_por text[] not null default '{}',
  criado_em timestamptz not null default now(),
  usuario_id uuid default auth.uid()
);
create index if not exists recados_situacao_idx on deusede.recados (situacao, criado_em desc);

create table if not exists deusede.recado_respostas (
  id uuid primary key default gen_random_uuid(),
  recado_id uuid not null references deusede.recados(id) on delete cascade,
  autor text not null,
  texto text not null check (length(btrim(texto)) between 1 and 1000),
  criado_em timestamptz not null default now()
);
create index if not exists recado_respostas_idx on deusede.recado_respostas (recado_id, criado_em);

create table if not exists deusede.informacoes_adm (
  id uuid primary key default gen_random_uuid(),
  categoria text not null default 'geral' check (categoria in ('geral', 'compras', 'estoque', 'financeiro', 'vendas', 'braseiro', 'equipe')),
  assunto text not null check (length(btrim(assunto)) between 2 and 120),
  informacao text not null check (length(btrim(informacao)) between 1 and 2000),
  atualizado_por text not null,
  atualizado_em timestamptz not null default now()
);

alter table deusede.recados enable row level security;
alter table deusede.recado_respostas enable row level security;
alter table deusede.informacoes_adm enable row level security;
revoke all on deusede.recados, deusede.recado_respostas, deusede.informacoes_adm from anon, authenticated;
grant all on deusede.recados, deusede.recado_respostas, deusede.informacoes_adm to service_role;

-- quem escreve precisa ser um dos administradores (senhas por pessoa, 0035)
create or replace function deusede.admin_valido(p_nome text)
returns text language plpgsql stable security definer set search_path = deusede as $$
declare v text := btrim(coalesce(p_nome, ''));
begin
  if not exists (select 1 from deusede.operadores where ativo and papel = 'admin' and nome = v) then
    raise exception 'Só os administradores usam os avisos (entre com a senha de administrador).';
  end if;
  return v;
end $$;
revoke all on function deusede.admin_valido(text) from public, anon, authenticated;

-- ---------- Lista. p: { situacao?: aberto|resolvido|todos, para?: nome }
create or replace function deusede.recados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_sit text := coalesce(deusede.txt(p, 'situacao'), 'aberto'); v_para text := deusede.txt(p, 'para');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê os avisos.'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by
      case when x.situacao = 'aberto' then 0 else 1 end,
      case x.prioridade when 'urgente' then 0 when 'importante' then 1 else 2 end,
      x.criado_em desc)
    from (
      select r.*,
        coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'autor', a.autor, 'texto', a.texto, 'criado_em', a.criado_em) order by a.criado_em)
          from deusede.recado_respostas a where a.recado_id = r.id), '[]') as respostas
      from deusede.recados r
      where (v_sit = 'todos' or r.situacao = v_sit)
        and (v_para is null or r.para = 'todos' or r.para = v_para or r.autor = v_para)
      order by r.criado_em desc
      limit 300
    ) x), '[]');
end $$;

-- ---------- Novo aviso. p: { autor, para, categoria, prioridade, assunto, texto, prazo }
create or replace function deusede.salvar_recado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_autor text; v_para text := coalesce(nullif(btrim(deusede.txt(p, 'para')), ''), 'todos'); r deusede.recados;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador escreve avisos.'; end if;
  v_autor := deusede.admin_valido(deusede.txt(p, 'autor'));
  if v_para <> 'todos' then perform deusede.admin_valido(v_para); end if;
  if length(btrim(coalesce(deusede.txt(p, 'assunto'), ''))) < 2 then raise exception 'Escreva o assunto do aviso.'; end if;
  insert into deusede.recados (autor, para, categoria, prioridade, assunto, texto, prazo, lido_por)
  values (v_autor, v_para, coalesce(deusede.txt(p, 'categoria'), 'geral'), coalesce(deusede.txt(p, 'prioridade'), 'normal'),
    btrim(deusede.txt(p, 'assunto')), btrim(coalesce(deusede.txt(p, 'texto'), '')), (p ->> 'prazo')::date, array[v_autor])
  returning * into r;
  return to_jsonb(r);
end $$;

-- ---------- Responder. p: { id, autor, texto }
create or replace function deusede.responder_recado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_autor text; r deusede.recados;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador responde avisos.'; end if;
  v_autor := deusede.admin_valido(deusede.txt(p, 'autor'));
  select * into r from deusede.recados where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Aviso não encontrado.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'texto'), ''))) < 1 then raise exception 'Escreva a resposta.'; end if;
  insert into deusede.recado_respostas (recado_id, autor, texto) values (r.id, v_autor, btrim(deusede.txt(p, 'texto')));
  -- quem respondeu já leu; os outros precisam ler a resposta
  update deusede.recados set lido_por = array[v_autor] where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Marcar. p: { id, autor, acao: lido|resolver|reabrir }
create or replace function deusede.marcar_recado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_autor text; v_acao text := deusede.txt(p, 'acao'); r deusede.recados;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador mexe nos avisos.'; end if;
  v_autor := deusede.admin_valido(deusede.txt(p, 'autor'));
  select * into r from deusede.recados where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Aviso não encontrado.'; end if;
  if v_acao = 'lido' then
    update deusede.recados set lido_por = (select array_agg(distinct x) from unnest(lido_por || array[v_autor]) x) where id = r.id returning * into r;
  elsif v_acao = 'resolver' then
    update deusede.recados set situacao = 'resolvido', resolvido_por = v_autor, resolvido_em = now(),
      lido_por = (select array_agg(distinct x) from unnest(lido_por || array[v_autor]) x) where id = r.id returning * into r;
  elsif v_acao = 'reabrir' then
    update deusede.recados set situacao = 'aberto', resolvido_por = null, resolvido_em = null, lido_por = array[v_autor] where id = r.id returning * into r;
  else
    raise exception 'Ação inválida.';
  end if;
  return to_jsonb(r);
end $$;

-- ---------- Avisos que esta pessoa ainda não leu (bolinha no menu). p: { nome }
create or replace function deusede.recados_nao_lidos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_nome text := deusede.txt(p, 'nome');
begin
  if not deusede.pode_editar() or v_nome is null then return jsonb_build_object('total', 0, 'urgentes', 0); end if;
  return (select jsonb_build_object('total', count(*), 'urgentes', count(*) filter (where prioridade = 'urgente'))
    from deusede.recados
    where situacao = 'aberto' and (para = 'todos' or para = v_nome or autor = v_nome) and not (v_nome = any(lido_por)));
end $$;

-- ---------- Quadro de informações
create or replace function deusede.informacoes_adm(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê o quadro.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(i) order by i.categoria, lower(i.assunto)) from deusede.informacoes_adm i), '[]');
end $$;

-- p: { id?, autor, categoria, assunto, informacao }
create or replace function deusede.salvar_informacao_adm(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_autor text; i deusede.informacoes_adm;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o quadro.'; end if;
  v_autor := deusede.admin_valido(deusede.txt(p, 'autor'));
  if length(btrim(coalesce(deusede.txt(p, 'assunto'), ''))) < 2 then raise exception 'Escreva o assunto.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'informacao'), ''))) < 1 then raise exception 'Escreva a informação.'; end if;
  if deusede.uid(p, 'id') is null then
    insert into deusede.informacoes_adm (categoria, assunto, informacao, atualizado_por)
    values (coalesce(deusede.txt(p, 'categoria'), 'geral'), btrim(deusede.txt(p, 'assunto')), btrim(deusede.txt(p, 'informacao')), v_autor)
    returning * into i;
  else
    update deusede.informacoes_adm set categoria = coalesce(deusede.txt(p, 'categoria'), categoria), assunto = btrim(deusede.txt(p, 'assunto')),
      informacao = btrim(deusede.txt(p, 'informacao')), atualizado_por = v_autor, atualizado_em = now()
    where id = deusede.uid(p, 'id') returning * into i;
    if not found then raise exception 'Informação não encontrada.'; end if;
  end if;
  return to_jsonb(i);
end $$;

create or replace function deusede.excluir_informacao_adm(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o quadro.'; end if;
  perform deusede.admin_valido(deusede.txt(p, 'autor'));
  delete from deusede.informacoes_adm where id = deusede.uid(p, 'id');
  if not found then raise exception 'Informação não encontrada.'; end if;
  return jsonb_build_object('excluido', true);
end $$;

grant execute on function deusede.recados(jsonb), deusede.salvar_recado(jsonb), deusede.responder_recado(jsonb),
  deusede.marcar_recado(jsonb), deusede.recados_nao_lidos(jsonb), deusede.informacoes_adm(jsonb),
  deusede.salvar_informacao_adm(jsonb), deusede.excluir_informacao_adm(jsonb) to authenticated;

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
