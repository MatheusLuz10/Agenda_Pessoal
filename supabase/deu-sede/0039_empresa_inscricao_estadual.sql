-- =====================================================================
-- DEU SEDE! — Migração 0039: INSCRIÇÃO ESTADUAL nos dados da empresa
-- (Configurações -> Dados da empresa). Opcional, até 20 caracteres
-- (números com ou sem pontos, ou "ISENTO"). Sai no comprovante do PDV.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.configuracoes_empresa add column if not exists inscricao_estadual text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'configuracoes_empresa_ie_tamanho') then
    alter table deusede.configuracoes_empresa add constraint configuracoes_empresa_ie_tamanho
      check (inscricao_estadual is null or length(inscricao_estadual) <= 20);
  end if;
end $$;

create or replace function deusede.salvar_empresa(p jsonb)
returns jsonb language plpgsql as $$
declare r deusede.configuracoes_empresa; v_ie text := nullif(upper(btrim(coalesce(deusede.txt(p, 'inscricao_estadual'), ''))), '');
begin
  if not deusede.e_admin() then raise exception 'Só o administrador altera os dados da empresa.'; end if;
  if length(v_ie) > 20 then raise exception 'Inscrição estadual muito longa (até 20 caracteres).'; end if;
  update deusede.configuracoes_empresa set
    nome = coalesce(deusede.txt(p, 'nome'), 'DEU SEDE!'),
    cnpj = deusede.txt(p, 'cnpj'),
    -- tela antiga (sem o campo) não apaga a inscrição já salva
    inscricao_estadual = case when p ? 'inscricao_estadual' then v_ie else inscricao_estadual end,
    telefone = deusede.txt(p, 'telefone'),
    email = deusede.txt(p, 'email'),
    endereco = deusede.txt(p, 'endereco')
  where id
  returning * into r;
  return to_jsonb(r);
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
