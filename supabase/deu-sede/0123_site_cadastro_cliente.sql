-- =====================================================================
-- 0123: "AINDA NÃO SOU CLIENTE": CADASTRO SIMPLES DO CLIENTE NO SITE.
--
-- Pedido do dono (30/12): na tela inicial, embaixo de "Sou cliente", quem
-- ainda não é cliente coloca só nome, WhatsApp, bairro e idade. Nada de
-- documento, endereço ou senha.
--
-- ACRESCENTA (só acrescenta):
--   * tabela nova deusede.site_clientes;
--   * função pública deusede_site_cadastrar_cliente (só grava: não devolve
--     dado nenhum, nem diz se o WhatsApp já tinha cadastro);
--   * função deusede.site_clientes_listar (lista para o administrador).
-- REGRAS: só maior de 18 (menor não é guardado); um cadastro por WhatsApp;
--   quem repete o WhatsApp não troca os dados que já estavam guardados.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pontos, pedidos.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text not null,
  bairro text not null,
  -- idade no dia do cadastro (ver criado_em)
  idade integer not null check (idade between 18 and 120),
  criado_em timestamptz not null default now()
);
create unique index if not exists site_clientes_telefone on deusede.site_clientes (telefone);
create index if not exists site_clientes_criado_em on deusede.site_clientes (criado_em);
alter table deusede.site_clientes enable row level security;
revoke all on deusede.site_clientes from anon, authenticated;
grant all on deusede.site_clientes to service_role;

create or replace function public.deusede_site_cadastrar_cliente(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g')), 80);
  v_tel text := deusede.fone_fidelidade(p ->> 'telefone');
  v_bairro text := left(btrim(regexp_replace(coalesce(p ->> 'bairro', ''), '\s+', ' ', 'g')), 60);
  v_idade_txt text := btrim(coalesce(p ->> 'idade', ''));
  v_idade integer;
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
  -- trava contra robô: no máximo 100 cadastros por hora no total
  if (select count(*) from deusede.site_clientes where criado_em > now() - interval '1 hour') >= 100 then
    raise exception 'Muitos cadastros agora. Tente mais tarde.';
  end if;
  insert into deusede.site_clientes (nome, telefone, bairro, idade)
  values (v_nome, v_tel, v_bairro, v_idade)
  on conflict (telefone) do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_site_cadastrar_cliente(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_cliente(jsonb) to anon, authenticated;

create or replace function deusede.site_clientes_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador vê os clientes cadastrados.'; end if;
  return jsonb_build_object(
    'total', (select count(*) from deusede.site_clientes),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome, 'telefone', c.telefone, 'bairro', c.bairro, 'idade', c.idade, 'criado_em', c.criado_em) order by c.criado_em desc)
      from (select * from deusede.site_clientes order by criado_em desc limit 500) c), '[]'::jsonb));
end $$;
revoke all on function deusede.site_clientes_listar(jsonb) from public, anon;
grant execute on function deusede.site_clientes_listar(jsonb) to authenticated;
alter function deusede.site_clientes_listar(jsonb) set timezone to 'America/Sao_Paulo';
