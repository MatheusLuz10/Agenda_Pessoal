-- =====================================================================
-- DEU SEDE! — Migração 0048: ABA "DOCUMENTOS" (só administrador).
--
-- Guardar arquivos (contrato, alvará, nota, boleto, foto...) com um nome.
--   * deusede.documentos: nome, arquivo, tipo, tamanho, quem enviou, quando;
--   * os arquivos ficam no Storage, no bucket PRIVADO "deusede-documentos"
--     (até 20 MB cada); só quem pode alterar o DEU SEDE! (administrador ou
--     comprador) lê, envia e apaga; visitante e "consulta" não;
--   * documentos_listar, documento_registrar, documento_excluir.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0045. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.documentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 120),
  arquivo_nome text not null check (length(arquivo_nome) between 1 and 255),
  caminho text not null unique check (caminho ~ '^[0-9a-f-]{36}/[^/]{1,255}$'),
  tipo text,
  tamanho bigint not null default 0 check (tamanho >= 0 and tamanho <= 20971520),
  enviado_por text,
  usuario_id uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists documentos_criado_idx on deusede.documentos (criado_em desc);
alter table deusede.documentos enable row level security;
revoke all on deusede.documentos from anon, authenticated;
grant all on deusede.documentos to service_role;

-- -> [ { id, nome, arquivo_nome, caminho, tipo, tamanho, enviado_por, criado_em } ]
create or replace function deusede.documentos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome, 'arquivo_nome', d.arquivo_nome, 'caminho', d.caminho,
      'tipo', d.tipo, 'tamanho', d.tamanho, 'enviado_por', d.enviado_por, 'criado_em', d.criado_em) order by d.criado_em desc)
    from deusede.documentos d), '[]'::jsonb);
end $$;

-- p: { nome, arquivo_nome, caminho, tipo, tamanho, enviado_por }  (depois de enviar o arquivo)
create or replace function deusede.documento_registrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare d deusede.documentos;
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'nome'), ''))) = 0 then raise exception 'Informe o nome do documento.'; end if;
  if length(btrim(deusede.txt(p, 'nome'))) > 120 then raise exception 'Nome muito longo (até 120 letras).'; end if;
  if coalesce(deusede.num(p, 'tamanho'), 0) > 20971520 then raise exception 'O arquivo passa de 20 MB.'; end if;
  insert into deusede.documentos (nome, arquivo_nome, caminho, tipo, tamanho, enviado_por)
  values (btrim(deusede.txt(p, 'nome')), coalesce(deusede.txt(p, 'arquivo_nome'), 'arquivo'), deusede.txt(p, 'caminho'),
    deusede.txt(p, 'tipo'), coalesce(deusede.num(p, 'tamanho'), 0)::bigint, deusede.txt(p, 'enviado_por'))
  returning * into d;
  return to_jsonb(d) - 'usuario_id';
exception when unique_violation then raise exception 'Esse arquivo já foi registrado.';
          when check_violation then raise exception 'Arquivo inválido.';
end $$;

-- p: { id } -> { caminho } (o app apaga o arquivo do Storage)
create or replace function deusede.documento_excluir(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare d deusede.documentos;
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  delete from deusede.documentos where id = deusede.uid(p, 'id') returning * into d;
  if d.id is null then raise exception 'Documento não encontrado.'; end if;
  return jsonb_build_object('caminho', d.caminho);
end $$;

grant execute on function deusede.documentos_listar(jsonb), deusede.documento_registrar(jsonb), deusede.documento_excluir(jsonb) to authenticated;
revoke execute on function deusede.documentos_listar(jsonb), deusede.documento_registrar(jsonb), deusede.documento_excluir(jsonb) from anon, public;

-- ---------- arquivos (Supabase Storage): bucket privado
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('deusede-documentos', 'deusede-documentos', false, 20971520)
  on conflict (id) do update set public = false, file_size_limit = 20971520;
  execute 'drop policy if exists "deusede documentos ler" on storage.objects';
  execute 'drop policy if exists "deusede documentos enviar" on storage.objects';
  execute 'drop policy if exists "deusede documentos apagar" on storage.objects';
  execute $p$create policy "deusede documentos ler" on storage.objects for select to authenticated
    using (bucket_id = 'deusede-documentos' and deusede.pode_editar())$p$;
  execute $p$create policy "deusede documentos enviar" on storage.objects for insert to authenticated
    with check (bucket_id = 'deusede-documentos' and deusede.pode_editar())$p$;
  execute $p$create policy "deusede documentos apagar" on storage.objects for delete to authenticated
    using (bucket_id = 'deusede-documentos' and deusede.pode_editar())$p$;
end $$;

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
