-- =====================================================================
-- DEU SEDE! — Migração 0038: SEGURANÇA.
--
-- 1) Dados da antiga AGENDA (calendário, tarefas, finanças, documentos,
--    pets, operação, solicitações...): antes, QUALQUER login lia e alterava
--    tudo. Agora só o DONO (o primeiro usuário do projeto, Matheus).
--    As telas da Agenda já saíram do app; os dados continuam guardados.
-- 2) Página pública de solicitações (já fora do app): visitante sem login
--    não cria mais solicitação nem manda fotos; a busca pelo código também
--    deixa de ser pública.
-- 3) Arquivos: o bucket "documents" (documentos pessoais) deixa de ser
--    público (antes qualquer um com o link abria); avatars, documents e
--    fotos de solicitação só para o dono.
-- 4) Senhas de 4 números: o servidor conta as tentativas erradas. Depois
--    de 10 erros seguidos, as senhas ficam travadas por 5 minutos naquele
--    login (antes dava para testar as 10.000 senhas pela internet).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0037. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- ---------- quem é o dono (o usuário mais antigo do projeto)
create or replace function deusede.e_dono()
returns boolean language sql stable security definer set search_path = deusede, auth as $$
  select auth.uid() is not null
     and auth.uid() = (select u.id from auth.users u order by u.created_at, u.id limit 1)
$$;
revoke all on function deusede.e_dono() from public, anon;
grant execute on function deusede.e_dono() to authenticated;

-- ---------- 1 e 2) tabelas da Agenda (schema public): só o dono
do $$
declare r record; v_cmd text; v_check boolean;
begin
  for r in
    select schemaname, tablename, policyname, cmd from pg_policies
     where schemaname = 'public'
       and (policyname like 'authenticated %' or policyname like 'public insert %')
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    -- visitante sem login não cria mais nada
    continue when r.policyname like 'public insert %';
    v_cmd := case r.cmd when 'ALL' then 'all' when 'SELECT' then 'select' when 'INSERT' then 'insert' when 'UPDATE' then 'update' else 'delete' end;
    v_check := r.cmd in ('ALL', 'INSERT', 'UPDATE');
    if r.cmd = 'INSERT' then
      execute format('create policy %I on %I.%I for insert to authenticated with check (deusede.e_dono())', r.policyname, r.schemaname, r.tablename);
    elsif v_check then
      execute format('create policy %I on %I.%I for %s to authenticated using (deusede.e_dono()) with check (deusede.e_dono())', r.policyname, r.schemaname, r.tablename, v_cmd);
    else
      execute format('create policy %I on %I.%I for %s to authenticated using (deusede.e_dono())', r.policyname, r.schemaname, r.tablename, v_cmd);
    end if;
  end loop;
end $$;

do $$
begin
  if to_regclass('public.service_requests') is not null then
    revoke insert, update, delete on public.service_requests from anon;
  end if;
  if to_regclass('public.service_request_photos') is not null then
    revoke insert, update, delete on public.service_request_photos from anon;
  end if;
  if to_regprocedure('public.lookup_service_request(text)') is not null then
    revoke execute on function public.lookup_service_request(text) from anon, public;
  end if;
end $$;

-- ---------- 3) arquivos (Supabase Storage)
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  update storage.buckets set public = false where id in ('documents', 'service-request-photos');
  execute 'drop policy if exists "public upload service-request-photos" on storage.objects';
  execute 'drop policy if exists "authenticated manage avatars" on storage.objects';
  execute 'drop policy if exists "authenticated manage documents" on storage.objects';
  execute $p$create policy "authenticated manage avatars" on storage.objects for all to authenticated
    using (bucket_id = 'avatars' and deusede.e_dono()) with check (bucket_id = 'avatars' and deusede.e_dono())$p$;
  execute $p$create policy "authenticated manage documents" on storage.objects for all to authenticated
    using (bucket_id = 'documents' and deusede.e_dono()) with check (bucket_id = 'documents' and deusede.e_dono())$p$;
  -- fotos de solicitação: quem lia/apagava era "qualquer login"
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'authenticated select service-request-photos') then
    execute 'drop policy "authenticated select service-request-photos" on storage.objects';
    execute $p$create policy "authenticated select service-request-photos" on storage.objects for select to authenticated
      using (bucket_id = 'service-request-photos' and deusede.e_dono())$p$;
  end if;
end $$;

-- ---------- 4) tentativas de senha (por login)
create table if not exists deusede.senha_tentativas (
  usuario_id uuid primary key,
  falhas integer not null default 0,
  bloqueado_ate timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table deusede.senha_tentativas enable row level security;
revoke all on deusede.senha_tentativas from anon, authenticated;
grant all on deusede.senha_tentativas to service_role;

create or replace function deusede.senha_conferir_bloqueio()
returns void language plpgsql security definer set search_path = deusede as $$
declare t deusede.senha_tentativas;
begin
  select * into t from deusede.senha_tentativas where usuario_id = auth.uid();
  if found and t.bloqueado_ate is not null and t.bloqueado_ate > now() then
    raise exception 'Muitas senhas erradas. Tente de novo em % minuto(s).', greatest(1, ceil(extract(epoch from (t.bloqueado_ate - now())) / 60)::int);
  end if;
end $$;

create or replace function deusede.senha_resultado(p_ok boolean)
returns void language plpgsql security definer set search_path = deusede as $$
begin
  if auth.uid() is null then return; end if;
  if p_ok then
    delete from deusede.senha_tentativas where usuario_id = auth.uid();
    return;
  end if;
  insert into deusede.senha_tentativas as t (usuario_id, falhas, atualizado_em) values (auth.uid(), 1, now())
  on conflict (usuario_id) do update set
    falhas = case when t.bloqueado_ate is not null and t.bloqueado_ate <= now() then 1 else t.falhas + 1 end,
    bloqueado_ate = case when (case when t.bloqueado_ate is not null and t.bloqueado_ate <= now() then 1 else t.falhas + 1 end) >= 10
                         then now() + interval '5 minutes' else null end,
    atualizado_em = now();
end $$;
revoke all on function deusede.senha_conferir_bloqueio() from public, anon, authenticated;
revoke all on function deusede.senha_resultado(boolean) from public, anon, authenticated;

-- p: { pin } -> { ok, operador }
create or replace function deusede.entrar_operador(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare o deusede.operadores;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  perform deusede.senha_conferir_bloqueio();
  o := deusede.operador_do_pin(deusede.txt(p, 'pin'));
  perform deusede.senha_resultado(o.id is not null);
  if o.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'operador', jsonb_build_object('id', o.id, 'nome', o.nome, 'papel', o.papel, 'pin_trocado', o.pin_trocado));
end $$;

create or replace function deusede.verificar_senha(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare o deusede.operadores;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  perform deusede.senha_conferir_bloqueio();
  o := deusede.operador_do_pin(deusede.txt(p, 'pin'));
  perform deusede.senha_resultado(o.id is not null and o.papel = 'admin');
  return jsonb_build_object('ok', o.id is not null and o.papel = 'admin', 'definida', true,
    'operador', case when o.id is null then null else jsonb_build_object('id', o.id, 'nome', o.nome, 'papel', o.papel) end);
end $$;

-- troca de senha: senha errada também conta (e não desfaz a contagem)
create or replace function deusede.trocar_senha_operador(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  o deusede.operadores; adm deusede.operadores; outro deusede.operadores;
  v_novo text := deusede.txt(p, 'pin_novo'); v_sal text;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  perform deusede.senha_conferir_bloqueio();
  if deusede.uid(p, 'operador_id') is not null then
    adm := deusede.operador_do_pin(deusede.txt(p, 'pin_admin'));
    if adm.id is null or adm.papel <> 'admin' then
      perform deusede.senha_resultado(false);
      return jsonb_build_object('ok', false, 'erro', 'Senha do administrador incorreta.');
    end if;
    select * into o from deusede.operadores where id = deusede.uid(p, 'operador_id') and ativo for update;
    if not found then raise exception 'Pessoa não encontrada.'; end if;
    if o.papel = 'admin' and o.id <> adm.id then raise exception 'Cada administrador troca a própria senha.'; end if;
  else
    o := deusede.operador_do_pin(deusede.txt(p, 'pin_atual'));
    if o.id is null then
      perform deusede.senha_resultado(false);
      return jsonb_build_object('ok', false, 'erro', 'Senha atual incorreta.');
    end if;
    perform 1 from deusede.operadores where id = o.id for update;
  end if;
  perform deusede.senha_resultado(true);
  if v_novo is null or v_novo !~ '^[0-9]{4}$' then raise exception 'A senha nova deve ter exatamente 4 números.'; end if;
  outro := deusede.operador_do_pin(v_novo);
  if outro.id is not null and outro.id <> o.id then raise exception 'Essa senha já é de outra pessoa. Escolha outra.'; end if;
  v_sal := gen_random_uuid()::text;
  update deusede.operadores set pin_sal = v_sal, pin_hash = deusede.hash_senha(v_sal, v_novo), pin_trocado = true, atualizado_em = now()
   where id = o.id returning * into o;
  insert into deusede.atividades (usuario_id, usuario_nome, papel, area, acao, descricao, operador, autorizado_por)
  select auth.uid(), pf.nome, pf.papel, 'senhas', 'trocou_senha', 'Senha de ' || o.nome || ' trocada', o.nome, coalesce(adm.nome, o.nome)
    from (select 1) x left join deusede.perfis pf on pf.id = auth.uid();
  return jsonb_build_object('ok', true, 'operador', jsonb_build_object('id', o.id, 'nome', o.nome, 'papel', o.papel, 'pin_trocado', o.pin_trocado));
end $$;

grant execute on function deusede.entrar_operador(jsonb), deusede.verificar_senha(jsonb), deusede.trocar_senha_operador(jsonb) to authenticated;
revoke execute on function deusede.entrar_operador(jsonb), deusede.verificar_senha(jsonb), deusede.trocar_senha_operador(jsonb) from anon, public;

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
