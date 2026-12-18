-- =====================================================================
-- 0096: MOTOBOY — CÓDIGO DO CADASTRO, SENHA E FOTO.
--   - No fim do cadastro ("Seja nosso motoboy"), o motoboy recebe um
--     CÓDIGO (ex.: K7QM-2XPA) para copiar. Com ele, consulta no site se
--     está "aprovado" ou "esperando aprovação".
--   - Depois que a loja aprova, ele usa o código para CRIAR UMA SENHA e já
--     entra na tela de entregas (/entregador). Nas próximas vezes entra
--     com o WhatsApp e a senha.
--   - O cadastro pede a FOTO da pessoa. Fica numa pasta PRIVADA do Storage
--     ("deusede-motoboys"): só o administrador vê, no ADM → Motoboys.
--   - ADM → Motoboys ganha "Novo código" (perdeu o código ou esqueceu a
--     senha): gera outro código, apaga a senha e troca o link antigo.
-- Segurança:
--   - O código e a senha NUNCA ficam guardados: só o "hash". A senha usa
--     bcrypt (pgcrypto). A lista do ADM não mostra nada disso.
--   - Com o código só se vê o primeiro nome e a situação do próprio
--     cadastro (nada de outros motoboys).
--   - 5 senhas erradas seguidas: o acesso fica travado por 15 minutos.
--   - A foto só pode ser enviada para o lugar que o próprio cadastro
--     reservou (por 30 minutos) e só por candidato.
-- NÃO MUDA: pedidos, entregas, produtos, preços, estoque, vendas, caixa.
-- Rodar depois da 0092 (se rodar a 0092 de novo, rode esta depois).
-- Pode rodar de novo (idempotente).
-- =====================================================================

-- pgcrypto (bcrypt) já vem no Supabase, no esquema "extensions"
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    begin
      create schema if not exists extensions;
      create extension pgcrypto with schema extensions;
    exception when others then
      raise notice 'pgcrypto indisponível aqui: a senha do motoboy não vai funcionar neste banco.';
    end;
  end if;
end $$;

alter table deusede.motoboys add column if not exists codigo_hash text;
alter table deusede.motoboys add column if not exists codigo_criado_em timestamptz;
alter table deusede.motoboys add column if not exists senha_hash text;
alter table deusede.motoboys add column if not exists senha_criada_em timestamptz;
alter table deusede.motoboys add column if not exists senha_erros int not null default 0;
alter table deusede.motoboys add column if not exists senha_bloqueio_ate timestamptz;
alter table deusede.motoboys add column if not exists foto text;
alter table deusede.motoboys add column if not exists foto_vaga text;
alter table deusede.motoboys add column if not exists foto_vaga_ate timestamptz;
create unique index if not exists motoboys_codigo on deusede.motoboys (codigo_hash) where codigo_hash is not null;
create unique index if not exists motoboys_foto_vaga on deusede.motoboys (foto_vaga) where foto_vaga is not null;

-- ---------- ajudantes (internos: ninguém de fora chama)
-- código de 8 letras/números sem os parecidos (0/O, 1/I): 32 símbolos
create or replace function deusede.motoboy_hash_codigo(p_codigo text)
returns text language sql immutable as $$
  select encode(sha256(convert_to('motoboy:' || upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

create or replace function deusede.motoboy_gerar_codigo()
returns text language plpgsql volatile set search_path = deusede as $$
declare
  alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  r text;
  i int;
begin
  loop
    b := uuid_send(gen_random_uuid());
    r := '';
    -- só os bytes 100% aleatórios do uuid (fora os de versão/variante)
    foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10] loop
      r := r || substr(alfabeto, (get_byte(b, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from deusede.motoboys where codigo_hash = deusede.motoboy_hash_codigo(r));
  end loop;
  return left(r, 4) || '-' || right(r, 4);
end $$;

create or replace function deusede.motoboy_do_codigo(p_codigo text)
returns deusede.motoboys language sql stable security definer set search_path = deusede as $$
  select * from deusede.motoboys
   where codigo_hash = deusede.motoboy_hash_codigo(p_codigo)
     and length(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g')) = 8
$$;

-- o que o ADM vê de um motoboy (sem código, senha ou travas)
create or replace function deusede.motoboy_publico(m deusede.motoboys)
returns jsonb language sql stable set search_path = deusede as $$
  select (to_jsonb(m) - array['codigo_hash', 'senha_hash', 'senha_erros', 'senha_bloqueio_ate', 'foto_vaga', 'foto_vaga_ate'])
    || jsonb_build_object('tem_codigo', m.codigo_hash is not null, 'tem_senha', m.senha_hash is not null)
$$;

-- reserva o lugar da foto (30 min) para um candidato
create or replace function deusede.motoboy_reservar_foto(p_id uuid)
returns text language plpgsql volatile security definer set search_path = deusede as $$
declare v_caminho text := 'motoboys/' || p_id::text || '/' || gen_random_uuid()::text || '.jpg';
begin
  update deusede.motoboys set foto_vaga = v_caminho, foto_vaga_ate = now() + interval '30 minutes' where id = p_id;
  return v_caminho;
end $$;

revoke all on function deusede.motoboy_hash_codigo(text), deusede.motoboy_gerar_codigo(), deusede.motoboy_do_codigo(text),
  deusede.motoboy_publico(deusede.motoboys), deusede.motoboy_reservar_foto(uuid) from public, anon, authenticated;

-- ---------- público: "Seja nosso motoboy" agora devolve o CÓDIGO e o lugar da foto
create or replace function public.deusede_site_cadastrar_motoboy(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_bairro text := left(btrim(coalesce(p ->> 'bairro', '')), 60);
  v_codigo text;
  v deusede.motoboys;
begin
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then
    raise exception 'Cadastro fechado no momento.';
  end if;
  if length(v_nome) < 3 then raise exception 'Escreva seu nome completo.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'WhatsApp inválido: coloque o DDD.'; end if;
  if length(v_bairro) < 3 then raise exception 'Escreva o bairro onde você mora.'; end if;
  -- trava contra robô: no máximo 20 cadastros por hora no total
  if (select count(*) from deusede.motoboys where origem = 'site' and criado_em > now() - interval '1 hour') >= 20 then
    raise exception 'Muitos cadastros agora. Tente mais tarde.';
  end if;
  select * into v from deusede.motoboys where telefone = v_tel;
  if found then
    -- já cadastrado: NÃO gera código novo nem troca os dados aqui (quem só
    -- sabe o WhatsApp não pode mexer no cadastro de outro). Perdeu o código?
    -- A loja gera outro no ADM; dados errados, a loja corrige no ADM.
    return jsonb_build_object('ok', true, 'ja_cadastrado', true);
  end if;
  v_codigo := deusede.motoboy_gerar_codigo();
  insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, origem, status, codigo_hash, codigo_criado_em)
  values (v_nome, v_tel, v_bairro, coalesce((p ->> 'tem_moto')::boolean, true), coalesce((p ->> 'tem_cnh')::boolean, true),
          left(btrim(coalesce(p ->> 'moto', '')), 60), left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
          left(btrim(coalesce(p ->> 'observacao', '')), 300), 'site', 'candidato', deusede.motoboy_hash_codigo(v_codigo), now())
  returning * into v;
  return jsonb_build_object('ok', true, 'ja_cadastrado', false, 'codigo', v_codigo, 'foto_caminho', deusede.motoboy_reservar_foto(v.id));
end $$;
revoke all on function public.deusede_site_cadastrar_motoboy(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_motoboy(jsonb) to anon, authenticated;

-- ---------- público: consultar a situação pelo código (só o próprio cadastro)
create or replace function public.deusede_motoboy_consultar(p_codigo text)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare m deusede.motoboys;
begin
  m := deusede.motoboy_do_codigo(p_codigo);
  if m.id is null then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  return jsonb_build_object(
    'nome', split_part(m.nome, ' ', 1),
    'situacao', case m.status when 'ativo' then 'aprovado' when 'candidato' then 'esperando' when 'recusado' then 'recusado' else 'desativado' end,
    'tem_senha', m.senha_hash is not null,
    'tem_foto', m.foto is not null);
end $$;

-- ---------- público: foto (reservar lugar → enviar ao Storage → confirmar)
create or replace function public.deusede_motoboy_foto_vaga(p_codigo text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys;
begin
  m := deusede.motoboy_do_codigo(p_codigo);
  if m.id is null then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if m.status <> 'candidato' then raise exception 'A foto só pode ser enviada enquanto o cadastro espera aprovação. Fale com a loja.'; end if;
  return jsonb_build_object('foto_caminho', deusede.motoboy_reservar_foto(m.id));
end $$;

create or replace function public.deusede_motoboy_foto_confirmar(p_codigo text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys; v_tem boolean;
begin
  m := deusede.motoboy_do_codigo(p_codigo);
  if m.id is null then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if m.foto_vaga is null then raise exception 'Envie a foto de novo.'; end if;
  if to_regclass('storage.objects') is null then
    v_tem := true; -- banco de teste, sem Storage
  else
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)' into v_tem using 'deusede-motoboys', m.foto_vaga;
  end if;
  if not v_tem then raise exception 'A foto não chegou. Envie de novo.'; end if;
  update deusede.motoboys set foto = foto_vaga, foto_vaga = null, foto_vaga_ate = null, atualizado_em = now() where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

-- regra do Storage: o visitante só grava no lugar que o cadastro reservou
create or replace function public.deusede_motoboy_foto_liberada(p_nome text)
returns boolean language sql stable security definer set search_path = deusede as $$
  select exists (select 1 from deusede.motoboys
                  where foto_vaga = p_nome and foto_vaga_ate > now() and status = 'candidato')
$$;

-- ---------- público: criar a senha (só aprovado, uma vez) e entrar
create or replace function public.deusede_motoboy_criar_senha(p_codigo text, p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys;
begin
  m := deusede.motoboy_do_codigo(p_codigo);
  if m.id is null then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if m.status <> 'ativo' then raise exception 'Seu cadastro ainda não foi aprovado.'; end if;
  if m.senha_hash is not null then raise exception 'Você já criou sua senha. Entre com seu WhatsApp e a senha.'; end if;
  if length(coalesce(p_senha, '')) < 6 then raise exception 'A senha precisa ter pelo menos 6 letras ou números.'; end if;
  if length(p_senha) > 72 then raise exception 'Senha comprida demais (até 72).'; end if;
  update deusede.motoboys set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)), senha_criada_em = now(),
    senha_erros = 0, senha_bloqueio_ate = null, atualizado_em = now()
  where id = m.id;
  return jsonb_build_object('ok', true, 'acesso', m.acesso, 'nome', m.nome);
end $$;

-- erro de senha volta como { ok: false, erro } (sem "raise") para a
-- contagem de tentativas ficar gravada
create or replace function public.deusede_motoboy_entrar(p_telefone text, p_senha text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  m deusede.motoboys;
  n int;
  errado constant jsonb := jsonb_build_object('ok', false, 'erro', 'WhatsApp ou senha incorretos.');
begin
  if length(v_tel) < 10 then return jsonb_build_object('ok', false, 'erro', 'Escreva seu WhatsApp com DDD.'); end if;
  select * into m from deusede.motoboys where telefone = v_tel;
  if not found then
    -- aceita com ou sem o 55 / o 9 extra, se só um motoboy bater
    select count(*) into n from deusede.motoboys where right(telefone, 10) = right(v_tel, 10);
    if n = 1 then select * into m from deusede.motoboys where right(telefone, 10) = right(v_tel, 10); end if;
  end if;
  if m.id is null or m.senha_hash is null then return errado; end if;
  if m.senha_bloqueio_ate > now() then
    return jsonb_build_object('ok', false, 'erro', 'Muitas tentativas erradas. Espere 15 minutos ou fale com a loja.');
  end if;
  if m.senha_hash <> extensions.crypt(coalesce(p_senha, ''), m.senha_hash) then
    update deusede.motoboys set
      senha_erros = case when senha_erros + 1 >= 5 then 0 else senha_erros + 1 end,
      senha_bloqueio_ate = case when senha_erros + 1 >= 5 then now() + interval '15 minutes' else senha_bloqueio_ate end
    where id = m.id;
    return errado;
  end if;
  update deusede.motoboys set senha_erros = 0, senha_bloqueio_ate = null where id = m.id;
  if m.status <> 'ativo' then return jsonb_build_object('ok', false, 'erro', 'Seu acesso está desativado. Fale com a loja.'); end if;
  return jsonb_build_object('ok', true, 'acesso', m.acesso, 'nome', m.nome);
end $$;

revoke all on function public.deusede_motoboy_consultar(text), public.deusede_motoboy_foto_vaga(text), public.deusede_motoboy_foto_confirmar(text),
  public.deusede_motoboy_foto_liberada(text), public.deusede_motoboy_criar_senha(text, text), public.deusede_motoboy_entrar(text, text) from public;
grant execute on function public.deusede_motoboy_consultar(text), public.deusede_motoboy_foto_vaga(text), public.deusede_motoboy_foto_confirmar(text),
  public.deusede_motoboy_foto_liberada(text), public.deusede_motoboy_criar_senha(text, text), public.deusede_motoboy_entrar(text, text) to anon, authenticated;

-- ---------- ADM: novo código (perdeu o código ou esqueceu a senha)
-- p: { id, quem } → { codigo } (aparece uma vez só, para mandar a ele)
create or replace function deusede.motoboy_novo_codigo(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v_codigo text; n int;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador gera código de motoboy.'; end if;
  v_codigo := deusede.motoboy_gerar_codigo();
  update deusede.motoboys set codigo_hash = deusede.motoboy_hash_codigo(v_codigo), codigo_criado_em = now(),
    senha_hash = null, senha_criada_em = null, senha_erros = 0, senha_bloqueio_ate = null,
    acesso = gen_random_uuid(), atualizado_em = now(), atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
  where id = nullif(p ->> 'id', '')::uuid;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Motoboy não encontrado.'; end if;
  return jsonb_build_object('codigo', v_codigo);
end $$;

-- ---------- ADM: lista e salvar sem mostrar código/senha (com a foto)
create or replace function deusede.motoboys_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 30), 1), 365);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos motoboys.'; end if;
  return jsonb_build_object('dias', v_dias, 'motoboys', coalesce((
    select jsonb_agg((deusede.motoboy_publico(m) - case when deusede.pode_editar() then '' else 'acesso' end) || jsonb_build_object(
        'entregas', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'fretes', (select coalesce(sum(sp.taxa_entrega), 0) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'em_rota', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and sp.status = 'saiu'))
      order by case m.status when 'candidato' then 0 when 'ativo' then 1 when 'inativo' then 2 else 3 end, lower(m.nome))
      from deusede.motoboys m), '[]'::jsonb));
end $$;

-- igual à 0092, mas devolve sem código/senha
create or replace function deusede.motoboy_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'ativo');
  v deusede.motoboys;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador cadastra motoboy.'; end if;
  if length(v_nome) < 2 then raise exception 'Escreva o nome do motoboy.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'WhatsApp inválido: coloque o DDD.'; end if;
  if v_status not in ('candidato', 'ativo', 'inativo', 'recusado') then raise exception 'Situação inválida.'; end if;
  if exists (select 1 from deusede.motoboys where telefone = v_tel and id is distinct from v_id) then
    raise exception 'Já existe motoboy com esse WhatsApp.';
  end if;
  if v_id is null then
    insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, origem, status, atualizado_por)
    values (v_nome, v_tel, left(btrim(coalesce(p ->> 'bairro', '')), 60), coalesce((p ->> 'tem_moto')::boolean, true),
            coalesce((p ->> 'tem_cnh')::boolean, true), left(btrim(coalesce(p ->> 'moto', '')), 60),
            left(btrim(coalesce(p ->> 'disponibilidade', '')), 120), left(btrim(coalesce(p ->> 'observacao', '')), 300),
            'adm', v_status, nullif(btrim(coalesce(p ->> 'quem', '')), ''))
    returning * into v;
  else
    update deusede.motoboys set nome = v_nome, telefone = v_tel,
      bairro = left(btrim(coalesce(p ->> 'bairro', '')), 60),
      tem_moto = coalesce((p ->> 'tem_moto')::boolean, tem_moto), tem_cnh = coalesce((p ->> 'tem_cnh')::boolean, tem_cnh),
      moto = left(btrim(coalesce(p ->> 'moto', '')), 60), disponibilidade = left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
      observacao = left(btrim(coalesce(p ->> 'observacao', '')), 300), status = v_status,
      acesso = case when coalesce((p ->> 'novo_link')::boolean, false) then gen_random_uuid() else acesso end,
      atualizado_em = now(), atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
    where id = v_id
    returning * into v;
    if not found then raise exception 'Motoboy não encontrado.'; end if;
  end if;
  return deusede.motoboy_publico(v);
end $$;

alter function deusede.motoboys_listar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.motoboy_salvar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.motoboy_novo_codigo(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.motoboys_listar(jsonb), deusede.motoboy_salvar(jsonb), deusede.motoboy_novo_codigo(jsonb) from public, anon;
grant execute on function deusede.motoboys_listar(jsonb), deusede.motoboy_salvar(jsonb), deusede.motoboy_novo_codigo(jsonb) to authenticated;

-- ---------- Storage: pasta PRIVADA das fotos dos motoboys
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('deusede-motoboys', 'deusede-motoboys', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
  execute 'drop policy if exists "deusede motoboys foto enviar" on storage.objects';
  execute 'drop policy if exists "deusede motoboys foto ler" on storage.objects';
  -- visitante: só grava no lugar reservado pelo próprio cadastro (não lê, não troca, não apaga)
  execute $p$create policy "deusede motoboys foto enviar" on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'deusede-motoboys' and public.deusede_motoboy_foto_liberada(name))$p$;
  -- só administrador vê as fotos
  execute $p$create policy "deusede motoboys foto ler" on storage.objects for select to authenticated
    using (bucket_id = 'deusede-motoboys' and deusede.pode_editar())$p$;
end $$;
