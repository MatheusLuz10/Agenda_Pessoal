-- =====================================================================
-- 0124: CLIENTE ENTRA NO SITE COM WHATSAPP E SENHA.
--
-- Pedido do dono (30/12): "Sou cliente" pede WhatsApp e senha; "Ainda não
-- sou cliente" abre o site com a barra "Seja nosso cliente", que leva ao
-- cadastro (0123), agora também com a senha.
--
-- ACRESCENTA (só acrescenta):
--   * colunas novas em deusede.site_clientes (só o hash da senha e a trava);
--   * função pública deusede_site_cliente_entrar;
--   * função deusede.site_cliente_nova_senha (ADM libera quem esqueceu).
-- MUDA: deusede_site_cadastrar_cliente passa a pedir a senha; a lista do ADM
--   passa a dizer se o cliente tem senha.
-- SEGURANÇA: a senha nunca fica guardada, só o hash (bcrypt); 5 erros
--   seguidos travam por 15 minutos.
-- Quem se cadastrou antes da senha (ou teve a senha liberada pelo ADM) faz o
-- cadastro de novo com o mesmo WhatsApp e cria a senha.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pontos, pedidos.
-- Pode rodar de novo (idempotente). Usa o pgcrypto, como a 0096.
-- =====================================================================

alter table deusede.site_clientes add column if not exists senha_hash text;
alter table deusede.site_clientes add column if not exists senha_criada_em timestamptz;
alter table deusede.site_clientes add column if not exists senha_erros int not null default 0;
alter table deusede.site_clientes add column if not exists senha_bloqueio_ate timestamptz;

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
  returning c.id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'ja_cadastrado', true); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_site_cadastrar_cliente(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_cliente(jsonb) to anon, authenticated;

-- erro de senha volta como { ok: false, erro } (sem "raise") para a contagem
-- de tentativas ficar gravada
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
  return jsonb_build_object('ok', true, 'nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro);
end $$;
revoke all on function public.deusede_site_cliente_entrar(text, text) from public;
grant execute on function public.deusede_site_cliente_entrar(text, text) to anon, authenticated;

create or replace function deusede.site_clientes_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador vê os clientes cadastrados.'; end if;
  return jsonb_build_object(
    'total', (select count(*) from deusede.site_clientes),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro, 'idade', c.idade, 'criado_em', c.criado_em,
        'tem_senha', c.senha_hash is not null) order by c.criado_em desc)
      from (select * from deusede.site_clientes order by criado_em desc limit 500) c), '[]'::jsonb));
end $$;
revoke all on function deusede.site_clientes_listar(jsonb) from public, anon;
grant execute on function deusede.site_clientes_listar(jsonb) to authenticated;
alter function deusede.site_clientes_listar(jsonb) set timezone to 'America/Sao_Paulo';

-- ADM: o cliente esqueceu a senha. Tira a senha; ele cria outra no cadastro.
create or replace function deusede.site_cliente_nova_senha(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v_id uuid;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador libera uma senha nova.'; end if;
  update deusede.site_clientes set senha_hash = null, senha_criada_em = null, senha_erros = 0, senha_bloqueio_ate = null
   where id = deusede.uid(p, 'id') returning id into v_id;
  if v_id is null then raise exception 'Cliente não encontrado.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function deusede.site_cliente_nova_senha(jsonb) from public, anon;
grant execute on function deusede.site_cliente_nova_senha(jsonb) to authenticated;
alter function deusede.site_cliente_nova_senha(jsonb) set timezone to 'America/Sao_Paulo';
