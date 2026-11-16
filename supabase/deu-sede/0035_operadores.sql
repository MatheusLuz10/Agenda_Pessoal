-- =====================================================================
-- DEU SEDE! — Migração 0035: SENHAS POR PESSOA (operadores).
--
-- Antes havia UMA senha de 4 números para as áreas protegidas. Agora cada
-- pessoa tem a sua:
--   * ADMIN 1 — Matheus Luz (senha inicial 1234)
--   * ADMIN 2 — J. Heron    (senha inicial 5678)
--   * Atendente             (senha inicial 1122): vende nos PDVs; o resto
--     pede a senha de um dos administradores.
-- Cada um troca a própria senha (com a senha atual). Duas pessoas não podem
-- ter a mesma senha.
--
-- Os REGISTROS (tabela atividades, 0017) passam a guardar QUEM estava usando
-- (operador) e QUEM AUTORIZOU a mudança (autorizado_por). Registros não se
-- alteram nem se apagam.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente): as senhas iniciais só são
-- criadas uma vez.
-- =====================================================================

create table if not exists deusede.operadores (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique check (length(btrim(nome)) between 2 and 60),
  papel text not null check (papel in ('admin', 'atendente')),
  pin_sal text not null,
  pin_hash text not null,
  pin_trocado boolean not null default false,
  ativo boolean not null default true,
  ordem integer not null default 0,
  atualizado_em timestamptz not null default now()
);
alter table deusede.operadores enable row level security;
revoke all on deusede.operadores from anon, authenticated;
grant all on deusede.operadores to service_role;

-- senhas iniciais (só se ainda não há ninguém)
do $$
declare v_sal text;
begin
  if exists (select 1 from deusede.operadores) then return; end if;
  v_sal := gen_random_uuid()::text;
  insert into deusede.operadores (nome, papel, pin_sal, pin_hash, ordem) values ('Matheus Luz', 'admin', v_sal, deusede.hash_senha(v_sal, '1234'), 0);
  v_sal := gen_random_uuid()::text;
  insert into deusede.operadores (nome, papel, pin_sal, pin_hash, ordem) values ('J. Heron', 'admin', v_sal, deusede.hash_senha(v_sal, '5678'), 1);
  v_sal := gen_random_uuid()::text;
  insert into deusede.operadores (nome, papel, pin_sal, pin_hash, ordem) values ('Atendente', 'atendente', v_sal, deusede.hash_senha(v_sal, '1122'), 2);
end $$;

-- quem tem esta senha (null se ninguém)
create or replace function deusede.operador_do_pin(p_pin text)
returns deusede.operadores language sql stable security definer set search_path = deusede as $$
  select o.* from deusede.operadores o
   where o.ativo and o.pin_hash = deusede.hash_senha(o.pin_sal, coalesce(p_pin, ''))
   order by o.ordem limit 1
$$;
revoke all on function deusede.operador_do_pin(text) from public, anon, authenticated;

-- p: { pin } -> { ok, operador: { id, nome, papel, pin_trocado } }
create or replace function deusede.entrar_operador(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare o deusede.operadores;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  o := deusede.operador_do_pin(deusede.txt(p, 'pin'));
  if o.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'operador', jsonb_build_object('id', o.id, 'nome', o.nome, 'papel', o.papel, 'pin_trocado', o.pin_trocado));
end $$;

-- lista (sem as senhas): para a tela de senhas
create or replace function deusede.listar_operadores(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case when deusede.pode_ler() then coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'nome', o.nome, 'papel', o.papel, 'pin_trocado', o.pin_trocado, 'atualizado_em', o.atualizado_em) order by o.ordem), '[]')
  else '[]'::jsonb end
  from deusede.operadores o where o.ativo
$$;

-- p: { pin_atual, pin_novo } -> troca a senha de quem tem a senha atual
--    (um administrador também pode trocar a da atendente: { operador_id, pin_admin, pin_novo })
create or replace function deusede.trocar_senha_operador(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  o deusede.operadores; adm deusede.operadores; outro deusede.operadores;
  v_novo text := deusede.txt(p, 'pin_novo'); v_sal text;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  if deusede.uid(p, 'operador_id') is not null then
    adm := deusede.operador_do_pin(deusede.txt(p, 'pin_admin'));
    if adm.id is null or adm.papel <> 'admin' then raise exception 'Senha do administrador incorreta.'; end if;
    select * into o from deusede.operadores where id = deusede.uid(p, 'operador_id') and ativo for update;
    if not found then raise exception 'Pessoa não encontrada.'; end if;
    if o.papel = 'admin' and o.id <> adm.id then raise exception 'Cada administrador troca a própria senha.'; end if;
  else
    o := deusede.operador_do_pin(deusede.txt(p, 'pin_atual'));
    if o.id is null then raise exception 'Senha atual incorreta.'; end if;
    perform 1 from deusede.operadores where id = o.id for update;
  end if;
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

-- ---------- Compatibilidade: a senha "antiga" das áreas passa a ser a de qualquer administrador
create or replace function deusede.verificar_senha(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare o deusede.operadores;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  o := deusede.operador_do_pin(deusede.txt(p, 'pin'));
  return jsonb_build_object('ok', o.id is not null and o.papel = 'admin', 'definida', true,
    'operador', case when o.id is null then null else jsonb_build_object('id', o.id, 'nome', o.nome, 'papel', o.papel) end);
end $$;

create or replace function deusede.config_senha(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare s deusede.seguranca;
begin
  if not deusede.pode_ler() then return null; end if;
  select * into s from deusede.seguranca where id;
  return jsonb_build_object(
    'definida', true,
    'operadores', exists (select 1 from deusede.operadores where ativo),
    'areas', to_jsonb(array(select distinct unnest(coalesce(s.areas, '{}') || array['configuracoes']))),
    'atualizado_em', s.atualizado_em
  );
end $$;

-- ---------- Registros com quem usava e quem autorizou
alter table deusede.atividades add column if not exists operador text;
alter table deusede.atividades add column if not exists autorizado_por text;

create or replace function deusede.registrar_atividade(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_perfil deusede.perfis;
  v_item jsonb;
  v_momento timestamptz;
  v_n integer := 0;
begin
  select * into v_perfil from deusede.perfis where id = auth.uid() and ativo;
  if not found then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  if coalesce(jsonb_typeof(p -> 'itens'), '') <> 'array' then raise exception 'Nada para registrar.'; end if;
  if jsonb_array_length(p -> 'itens') > 200 then raise exception 'Registros demais de uma vez.'; end if;
  for v_item in select * from jsonb_array_elements(p -> 'itens') loop
    begin
      v_momento := (v_item ->> 'momento')::timestamptz;
    exception when others then
      v_momento := null;
    end;
    -- registros feitos sem internet podem chegar dias depois
    if v_momento is null or v_momento < now() - interval '30 days' or v_momento > now() + interval '5 minutes' then
      v_momento := now();
    end if;
    insert into deusede.atividades (usuario_id, usuario_nome, papel, area, acao, descricao, detalhes, created_at, operador, autorizado_por)
    values (
      v_perfil.id, v_perfil.nome, v_perfil.papel,
      left(coalesce(nullif(trim(v_item ->> 'area'), ''), 'app'), 40),
      left(coalesce(nullif(trim(v_item ->> 'acao'), ''), 'acao'), 60),
      left(coalesce(nullif(trim(v_item ->> 'descricao'), ''), '—'), 500),
      case when jsonb_typeof(v_item -> 'detalhes') = 'object' and length((v_item -> 'detalhes')::text) <= 20000
           then v_item -> 'detalhes' else '{}'::jsonb end,
      v_momento,
      left(nullif(trim(v_item ->> 'operador'), ''), 60),
      left(nullif(trim(v_item ->> 'autorizado_por'), ''), 60)
    );
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('registrados', v_n);
end $$;

create or replace function deusede.listar_atividades(p jsonb default '{}')
returns jsonb language plpgsql stable as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, current_date - 7);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
  v_usuario uuid := deusede.uid(p, 'usuario_id');
  v_area text := deusede.txt(p, 'area');
  v_operador text := deusede.txt(p, 'operador');
  v_limite integer := least(coalesce(deusede.num(p, 'limite')::integer, 1000), 5000);
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê os registros.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'usuarios', coalesce((
      select jsonb_agg(jsonb_build_object('id', pf.id, 'nome', pf.nome, 'papel', pf.papel) order by pf.nome)
        from deusede.perfis pf), '[]'),
    'operadores', coalesce((select jsonb_agg(x ->> 'nome') from jsonb_array_elements(deusede.listar_operadores('{}')) x), '[]'),
    'registros', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.quando desc, r.ordem desc)
        from (
          select *
            from (
              select 'app' as origem, a.id as ordem, a.created_at as quando, a.usuario_id, a.usuario_nome, a.papel,
                     a.area, a.acao, a.descricao, a.detalhes, a.operador, a.autorizado_por
                from deusede.atividades a
              union all
              select 'historico', e.id, e.created_at, e.usuario_id, pf.nome, pf.papel,
                     case e.entidade when 'pedido' then 'pedidos' else 'recebimentos' end,
                     e.acao,
                     case e.entidade
                       when 'pedido' then 'Pedido ' || coalesce((select deusede.formatar_numero('PED', x.numero) from deusede.pedidos x where x.id = e.entidade_id), '')
                       else 'Recebimento'
                     end
                     || ': ' || replace(e.acao, '_', ' ')
                     || coalesce(' (' || e.status_anterior || ' → ' || e.status_novo || ')', ' → ' || e.status_novo, '')
                     || coalesce(' — ' || nullif(e.detalhe, ''), ''),
                     jsonb_build_object('entidade', e.entidade, 'id', e.entidade_id),
                     null::text, null::text
                from deusede.eventos e
                left join deusede.perfis pf on pf.id = e.usuario_id
            ) t
           where deusede.data_brasil(t.quando) between v_de and v_ate
             and (v_usuario is null or t.usuario_id = v_usuario)
             and (v_area is null or t.area = v_area)
             and (v_operador is null or t.operador = v_operador or t.autorizado_por = v_operador)
           order by t.quando desc, t.ordem desc
           limit v_limite
        ) r), '[]')
  );
end $$;

grant execute on function deusede.entrar_operador(jsonb), deusede.listar_operadores(jsonb), deusede.trocar_senha_operador(jsonb),
  deusede.verificar_senha(jsonb), deusede.config_senha(jsonb), deusede.registrar_atividade(jsonb), deusede.listar_atividades(jsonb) to authenticated;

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
