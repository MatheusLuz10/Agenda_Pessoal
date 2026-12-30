-- =====================================================================
-- 0125: ACESSOS: QUEM ABRIU O SITE, AS ENTREGAS E A ADMINISTRAÇÃO.
--
-- Pedido do dono (30/12): acompanhar quem acessou. Em Configurações,
-- Acessos: clientes, motoboys, visitantes sem cadastro e a administração
-- (que já era registrada em "atividades", 0017).
--
-- ACRESCENTA (só acrescenta):
--   * tabela nova deusede.site_acessos (só tipo, quem e a hora: sem IP, sem
--     localização e sem dados do aparelho);
--   * coluna acesso em deusede.site_clientes (chave que o aparelho guarda ao
--     entrar; só serve para dizer quem abriu o site);
--   * função pública deusede_site_registrar_acesso;
--   * função deusede.acessos_listar (só administrador).
-- MUDA: cadastrar e entrar devolvem também essa chave; liberar senha nova
--   troca a chave.
-- REGRAS: a mesma pessoa conta uma vez a cada 10 minutos; quem está com a
--   administração conectada no aparelho não conta como visitante.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pontos, pedidos.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_acessos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('visitante', 'cliente', 'motoboy')),
  cliente_id uuid references deusede.site_clientes (id),
  motoboy_id uuid references deusede.motoboys (id),
  criado_em timestamptz not null default now()
);
create index if not exists site_acessos_criado_em on deusede.site_acessos (criado_em desc);
alter table deusede.site_acessos enable row level security;
revoke all on deusede.site_acessos from anon, authenticated;
grant all on deusede.site_acessos to service_role;

alter table deusede.site_clientes add column if not exists acesso uuid not null default gen_random_uuid();
create unique index if not exists site_clientes_acesso on deusede.site_clientes (acesso);

create or replace function public.deusede_site_registrar_acesso(p_onde text, p_acesso uuid default null)
returns void language plpgsql volatile security definer set search_path = deusede as $$
declare v_id uuid;
begin
  if auth.uid() is not null then return; end if;
  if p_onde = 'entregas' then
    select id into v_id from deusede.motoboys where acesso = p_acesso and status = 'ativo';
    if v_id is null then return; end if;
    if exists (select 1 from deusede.site_acessos where motoboy_id = v_id and criado_em > now() - interval '10 minutes') then return; end if;
    insert into deusede.site_acessos (tipo, motoboy_id) values ('motoboy', v_id);
  elsif p_onde = 'site' then
    if not coalesce((select publicado from deusede.site_info where id = 1), false) then return; end if;
    if p_acesso is not null then select id into v_id from deusede.site_clientes where acesso = p_acesso; end if;
    if v_id is not null then
      if exists (select 1 from deusede.site_acessos where cliente_id = v_id and criado_em > now() - interval '10 minutes') then return; end if;
      insert into deusede.site_acessos (tipo, cliente_id) values ('cliente', v_id);
    else
      -- trava simples contra robô: no máximo 500 visitas sem cadastro por hora
      if (select count(*) from deusede.site_acessos where tipo = 'visitante' and criado_em > now() - interval '1 hour') >= 500 then return; end if;
      insert into deusede.site_acessos (tipo) values ('visitante');
    end if;
  end if;
end $$;
revoke all on function public.deusede_site_registrar_acesso(text, uuid) from public;
grant execute on function public.deusede_site_registrar_acesso(text, uuid) to anon, authenticated;

create or replace function deusede.acessos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador vê os acessos.'; end if;
  return (
    with t as (
      select 's' || a.id as id, a.tipo, coalesce(c.nome, m.nome) as nome, coalesce(a.cliente_id, a.motoboy_id)::text as quem, a.criado_em as quando
        from deusede.site_acessos a
        left join deusede.site_clientes c on c.id = a.cliente_id
        left join deusede.motoboys m on m.id = a.motoboy_id
       where deusede.data_brasil(a.criado_em) between v_de and v_ate
      union all
      select 'a' || g.id, 'administracao', coalesce(nullif(g.operador, ''), g.usuario_nome), coalesce(nullif(g.operador, ''), g.usuario_nome), g.created_at
        from deusede.atividades g
       where g.area = 'acesso' and g.acao = 'entrou' and deusede.data_brasil(g.created_at) between v_de and v_ate
    )
    select jsonb_build_object(
      'totais', jsonb_build_object(
        'clientes', (select count(distinct quem) from t where tipo = 'cliente'),
        'motoboys', (select count(distinct quem) from t where tipo = 'motoboy'),
        'visitantes', (select count(*) from t where tipo = 'visitante'),
        'administracao', (select count(*) from t where tipo = 'administracao')),
      'acessos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'nome', x.nome, 'quando', x.quando) order by x.quando desc)
        from (select * from t where deusede.txt(p, 'tipo') is null or tipo = deusede.txt(p, 'tipo') order by quando desc limit 300) x), '[]'::jsonb)));
end $$;
revoke all on function deusede.acessos_listar(jsonb) from public, anon;
grant execute on function deusede.acessos_listar(jsonb) to authenticated;
alter function deusede.acessos_listar(jsonb) set timezone to 'America/Sao_Paulo';

-- ---------- iguais às da 0124, mais a chave de acesso
create or replace function public.deusede_site_cadastrar_cliente(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g')), 80);
  v_tel text := deusede.fone_fidelidade(p ->> 'telefone');
  v_bairro text := left(btrim(regexp_replace(coalesce(p ->> 'bairro', ''), '\s+', ' ', 'g')), 60);
  v_idade_txt text := btrim(coalesce(p ->> 'idade', ''));
  v_senha text := coalesce(p ->> 'senha', '');
  v_idade integer;
  v_id uuid;
  v_acesso uuid;
begin
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then
    raise exception 'Cadastro fechado no momento.';
  end if;
  if length(v_nome) < 3 then raise exception 'Escreva seu nome.'; end if;
  if v_tel is null or length(v_tel) not in (10, 11) then raise exception 'WhatsApp inválido: coloque o DDD.'; end if;
  if length(v_bairro) < 3 then raise exception 'Escreva o bairro onde você mora.'; end if;
  if v_idade_txt !~ '^\d{1,3}$' then raise exception 'Escreva sua idade.'; end if;
  v_idade := v_idade_txt::integer;
  if v_idade < 18 then raise exception 'Cadastro só para maiores de 18 anos.'; end if;
  if v_idade > 120 then raise exception 'Confira sua idade.'; end if;
  if length(v_senha) < 6 then raise exception 'A senha precisa ter pelo menos 6 letras ou números.'; end if;
  if length(v_senha) > 72 or octet_length(v_senha) > 72 then raise exception 'Senha comprida demais.'; end if;
  -- trava contra robô: no máximo 100 cadastros por hora no total
  if (select count(*) from deusede.site_clientes where criado_em > now() - interval '1 hour') >= 100 then
    raise exception 'Muitos cadastros agora. Tente mais tarde.';
  end if;
  if exists (select 1 from deusede.site_clientes where telefone = v_tel and senha_hash is not null) then
    return jsonb_build_object('ok', false, 'ja_cadastrado', true);
  end if;
  insert into deusede.site_clientes as c (nome, telefone, bairro, idade, senha_hash, senha_criada_em)
  values (v_nome, v_tel, v_bairro, v_idade, extensions.crypt(v_senha, extensions.gen_salt('bf', 10)), now())
  -- sem senha ainda (cadastro de antes ou senha liberada): completa agora
  on conflict (telefone) do update set nome = excluded.nome, bairro = excluded.bairro, idade = excluded.idade,
    senha_hash = excluded.senha_hash, senha_criada_em = now(), senha_erros = 0, senha_bloqueio_ate = null
    where c.senha_hash is null
  returning c.id, c.acesso into v_id, v_acesso;
  if v_id is null then return jsonb_build_object('ok', false, 'ja_cadastrado', true); end if;
  return jsonb_build_object('ok', true, 'acesso', v_acesso);
end $$;
revoke all on function public.deusede_site_cadastrar_cliente(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_cliente(jsonb) to anon, authenticated;

create or replace function public.deusede_site_cliente_entrar(p_telefone text, p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_tel text := deusede.fone_fidelidade(p_telefone);
  c deusede.site_clientes;
  errado constant jsonb := jsonb_build_object('ok', false, 'erro', 'WhatsApp ou senha incorretos.');
begin
  if v_tel is null then return jsonb_build_object('ok', false, 'erro', 'Escreva seu WhatsApp com DDD.'); end if;
  select * into c from deusede.site_clientes where telefone = v_tel for update;
  if c.id is null or c.senha_hash is null then return errado; end if;
  if c.senha_bloqueio_ate > now() then
    return jsonb_build_object('ok', false, 'erro', 'Muitas tentativas erradas. Espere 15 minutos ou fale com a loja.');
  end if;
  if c.senha_hash <> extensions.crypt(left(coalesce(p_senha, ''), 200), c.senha_hash) then
    update deusede.site_clientes set
      senha_erros = case when senha_erros + 1 >= 5 then 0 else senha_erros + 1 end,
      senha_bloqueio_ate = case when senha_erros + 1 >= 5 then now() + interval '15 minutes' else senha_bloqueio_ate end
    where id = c.id;
    return errado;
  end if;
  update deusede.site_clientes set senha_erros = 0, senha_bloqueio_ate = null where id = c.id;
  return jsonb_build_object('ok', true, 'nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro, 'acesso', c.acesso);
end $$;
revoke all on function public.deusede_site_cliente_entrar(text, text) from public;
grant execute on function public.deusede_site_cliente_entrar(text, text) to anon, authenticated;

create or replace function deusede.site_cliente_nova_senha(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v_id uuid;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador libera uma senha nova.'; end if;
  update deusede.site_clientes set senha_hash = null, senha_criada_em = null, senha_erros = 0, senha_bloqueio_ate = null, acesso = gen_random_uuid()
   where id = deusede.uid(p, 'id') returning id into v_id;
  if v_id is null then raise exception 'Cliente não encontrado.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function deusede.site_cliente_nova_senha(jsonb) from public, anon;
grant execute on function deusede.site_cliente_nova_senha(jsonb) to authenticated;
alter function deusede.site_cliente_nova_senha(jsonb) set timezone to 'America/Sao_Paulo';
