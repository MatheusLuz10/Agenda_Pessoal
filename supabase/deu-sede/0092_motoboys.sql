-- =====================================================================
-- 0092: MOTOBOYS.
--   - No site (/contato/motoboy): o motoboy se cadastra sozinho
--     ("Seja nosso motoboy"). Entra como CANDIDATO.
--   - No ADM (DEU SEDE! → Motoboys): aprovar/recusar candidatos, cadastrar
--     os que já trabalham, ver entregas e fretes de cada um.
--   - TELA DO MOTOBOY (/entregador, link pessoal): depois que a loja
--     CONFIRMA o pedido de entrega, ele aparece para todos os motoboys
--     ativos. O primeiro que tocar em "Pegar entrega" leva; some para os
--     outros. Ele marca "Entregue" e a loja recebe no caixa.
-- NOVO: tabela motoboys; coluna site_pedidos.motoboy_id;
--   public.deusede_site_cadastrar_motoboy; deusede.motoboys_listar,
--   deusede.motoboy_salvar; site_pedido_status passa a aceitar motoboy_id.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa.
-- Rodar depois da 0091. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.motoboys (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text not null,
  bairro text not null default '',
  tem_moto boolean not null default true,
  tem_cnh boolean not null default true,
  moto text not null default '',
  disponibilidade text not null default '',
  observacao text not null default '',
  origem text not null default 'adm' check (origem in ('site', 'adm')),
  status text not null default 'candidato' check (status in ('candidato', 'ativo', 'inativo', 'recusado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
alter table deusede.motoboys add column if not exists acesso uuid not null default gen_random_uuid();
create unique index if not exists motoboys_acesso on deusede.motoboys (acesso);
create index if not exists motoboys_status on deusede.motoboys (status);
create unique index if not exists motoboys_telefone on deusede.motoboys (telefone);
alter table deusede.motoboys enable row level security;
revoke all on deusede.motoboys from anon, authenticated;
grant all on deusede.motoboys to service_role;

alter table deusede.site_pedidos add column if not exists motoboy_id uuid references deusede.motoboys (id);
-- hora em que o motoboy pegou e em que marcou "entregue"
alter table deusede.site_pedidos add column if not exists motoboy_pegou_em timestamptz;
alter table deusede.site_pedidos add column if not exists entregue_em timestamptz;

-- ---------- público: "Seja nosso motoboy" (só com o site publicado)
create or replace function public.deusede_site_cadastrar_motoboy(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_bairro text := left(btrim(coalesce(p ->> 'bairro', '')), 60);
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
    if v.status in ('ativo', 'inativo', 'recusado') then
      return jsonb_build_object('ok', true, 'ja_cadastrado', true);
    end if;
    update deusede.motoboys set nome = v_nome, bairro = v_bairro,
      tem_moto = coalesce((p ->> 'tem_moto')::boolean, tem_moto), tem_cnh = coalesce((p ->> 'tem_cnh')::boolean, tem_cnh),
      moto = left(btrim(coalesce(p ->> 'moto', '')), 60), disponibilidade = left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
      observacao = left(btrim(coalesce(p ->> 'observacao', '')), 300), atualizado_em = now()
    where id = v.id;
    return jsonb_build_object('ok', true, 'ja_cadastrado', true);
  end if;
  insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, origem, status)
  values (v_nome, v_tel, v_bairro, coalesce((p ->> 'tem_moto')::boolean, true), coalesce((p ->> 'tem_cnh')::boolean, true),
          left(btrim(coalesce(p ->> 'moto', '')), 60), left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
          left(btrim(coalesce(p ->> 'observacao', '')), 300), 'site', 'candidato');
  return jsonb_build_object('ok', true, 'ja_cadastrado', false);
end $$;
revoke all on function public.deusede_site_cadastrar_motoboy(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_motoboy(jsonb) to anon, authenticated;

-- ---------- TELA DO MOTOBOY (link pessoal: o "acesso" só ele tem)
create or replace function deusede.motoboy_do_acesso(p_acesso uuid)
returns deusede.motoboys language sql stable security definer set search_path = deusede as $$
  select * from deusede.motoboys where acesso = p_acesso and status = 'ativo'
$$;
revoke all on function deusede.motoboy_do_acesso(uuid) from public, anon, authenticated;

create or replace function public.deusede_motoboy_painel(p_acesso uuid)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare m deusede.motoboys;
begin
  m := deusede.motoboy_do_acesso(p_acesso);
  if m.id is null then raise exception 'Link inválido ou motoboy desativado. Fale com a loja.'; end if;
  return jsonb_build_object(
    'nome', m.nome,
    -- confirmadas pela loja e sem motoboy: qualquer ativo pode pegar
    'disponiveis', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'criado_em', x.criado_em,
        'endereco', x.endereco, 'referencia', x.referencia, 'distancia_km', x.distancia_km, 'taxa_entrega', x.taxa_entrega,
        'qtd_itens', (select coalesce(sum((i ->> 'quantidade')::int), 0) from jsonb_array_elements(x.itens) i)) order by x.criado_em)
      from deusede.site_pedidos x where x.status = 'aceito' and x.tipo = 'entrega' and x.motoboy_id is null), '[]'::jsonb),
    -- as dele, em andamento (com tudo para entregar e cobrar)
    'minhas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'nome', x.nome, 'telefone', x.telefone,
        'endereco', x.endereco, 'referencia', x.referencia, 'lat', x.lat, 'lng', x.lng, 'distancia_km', x.distancia_km,
        'taxa_entrega', x.taxa_entrega, 'subtotal', x.subtotal, 'forma_pagamento', x.forma_pagamento, 'troco_para', x.troco_para,
        'observacao', x.observacao, 'itens', x.itens, 'entregue_em', x.entregue_em) order by x.motoboy_pegou_em)
      from deusede.site_pedidos x where x.motoboy_id = m.id and x.status = 'saiu'), '[]'::jsonb),
    'hoje', jsonb_build_object(
      'entregas', (select count(*) from deusede.site_pedidos x where x.motoboy_id = m.id and x.entregue_em >= date_trunc('day', now())),
      'fretes', (select coalesce(sum(x.taxa_entrega), 0) from deusede.site_pedidos x where x.motoboy_id = m.id and x.entregue_em >= date_trunc('day', now()))));
end $$;

-- pegar a entrega: só um leva (o primeiro que tocar)
create or replace function public.deusede_motoboy_pegar(p_acesso uuid, p_pedido uuid)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys; n int;
begin
  m := deusede.motoboy_do_acesso(p_acesso);
  if m.id is null then raise exception 'Link inválido ou motoboy desativado. Fale com a loja.'; end if;
  update deusede.site_pedidos set motoboy_id = m.id, status = 'saiu', motoboy_pegou_em = now(), atualizado_em = now(), atualizado_por = 'Motoboy ' || m.nome
   where id = p_pedido and status = 'aceito' and tipo = 'entrega' and motoboy_id is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Outro motoboy já pegou essa entrega.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- marcar entregue (a loja ainda recebe no caixa) ou devolver (volta para os outros)
create or replace function public.deusede_motoboy_marcar(p_acesso uuid, p_pedido uuid, p_acao text)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys; n int;
begin
  m := deusede.motoboy_do_acesso(p_acesso);
  if m.id is null then raise exception 'Link inválido ou motoboy desativado. Fale com a loja.'; end if;
  if p_acao = 'entregue' then
    update deusede.site_pedidos set entregue_em = now(), atualizado_em = now(), atualizado_por = 'Motoboy ' || m.nome
     where id = p_pedido and motoboy_id = m.id and status = 'saiu' and entregue_em is null;
  elsif p_acao = 'devolver' then
    update deusede.site_pedidos set motoboy_id = null, status = 'aceito', motoboy_pegou_em = null, atualizado_em = now(), atualizado_por = 'Motoboy ' || m.nome
     where id = p_pedido and motoboy_id = m.id and status = 'saiu' and entregue_em is null;
  else
    raise exception 'Ação inválida.';
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Essa entrega não está mais com você.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_motoboy_painel(uuid), public.deusede_motoboy_pegar(uuid, uuid), public.deusede_motoboy_marcar(uuid, uuid, text) from public;
grant execute on function public.deusede_motoboy_painel(uuid), public.deusede_motoboy_pegar(uuid, uuid), public.deusede_motoboy_marcar(uuid, uuid, text) to anon, authenticated;

-- ---------- ADM/PDV: lista com as entregas e os fretes de cada um
-- p: { dias } (padrão 30) — período das contas de entregas/fretes
create or replace function deusede.motoboys_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 30), 1), 365);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos motoboys.'; end if;
  return jsonb_build_object('dias', v_dias, 'motoboys', coalesce((
    select jsonb_agg((to_jsonb(m) - case when deusede.pode_editar() then '' else 'acesso' end) || jsonb_build_object(
        'entregas', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'fretes', (select coalesce(sum(sp.taxa_entrega), 0) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'em_rota', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and sp.status = 'saiu'))
      order by case m.status when 'candidato' then 0 when 'ativo' then 1 when 'inativo' then 2 else 3 end, lower(m.nome))
      from deusede.motoboys m), '[]'::jsonb));
end $$;

-- p: { id?, nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, status, quem }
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
  return to_jsonb(v);
end $$;

-- ---------- pedido do site: agora guarda quem levou (motoboy_id)
-- p: { id, status, motivo?, venda_chave?, motoboy_id?, quem? }
create or replace function deusede.site_pedido_status(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.site_pedidos;
  v_novo text := p ->> 'status';
  v_moto uuid := nullif(p ->> 'motoboy_id', '')::uuid;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pedidos do site.'; end if;
  select * into v from deusede.site_pedidos where id = (p ->> 'id')::uuid for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if v_novo not in ('novo', 'aceito', 'saiu', 'concluido', 'cancelado') then raise exception 'Situação inválida.'; end if;
  if v.status in ('concluido', 'cancelado') and v_novo <> v.status then raise exception 'Este pedido já foi %.', case when v.status = 'concluido' then 'concluído' else 'cancelado' end; end if;
  if v_novo = 'saiu' and v.tipo <> 'entrega' then raise exception 'Pedido para retirar não sai para entrega.'; end if;
  if v_novo = 'cancelado' and length(btrim(coalesce(p ->> 'motivo', ''))) < 3 then raise exception 'Escreva o motivo do cancelamento.'; end if;
  if v_moto is not null and not exists (select 1 from deusede.motoboys where id = v_moto and status = 'ativo') then
    raise exception 'Motoboy não está ativo.';
  end if;
  update deusede.site_pedidos set
    status = v_novo,
    motivo = case when v_novo = 'cancelado' then left(btrim(p ->> 'motivo'), 200) else motivo end,
    venda_chave = coalesce(nullif(p ->> 'venda_chave', '')::uuid, venda_chave),
    motoboy_id = coalesce(v_moto, motoboy_id),
    atualizado_em = now(),
    atualizado_por = coalesce(nullif(btrim(coalesce(p ->> 'quem', '')), ''), atualizado_por)
  where id = v.id
  returning * into v;
  return to_jsonb(v);
end $$;

-- pedidos do site no PDV: agora com o nome do motoboy
create or replace function deusede.site_pedidos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 2), 1), 60);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pedidos do site.'; end if;
  return jsonb_build_object(
    'novos', (select count(*) from deusede.site_pedidos where status = 'novo'),
    'pedidos', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('motoboy', mb.nome, 'motoboy_telefone', mb.telefone) order by x.criado_em desc)
        from deusede.site_pedidos x
        left join deusede.motoboys mb on mb.id = x.motoboy_id
       where (coalesce((p ->> 'abertos')::boolean, true) and x.status in ('novo', 'aceito', 'saiu'))
          or (not coalesce((p ->> 'abertos')::boolean, true) and x.criado_em > now() - make_interval(days => v_dias))), '[]'::jsonb));
end $$;
alter function deusede.site_pedidos_listar(jsonb) set timezone to 'America/Sao_Paulo';

alter function deusede.motoboys_listar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.motoboy_salvar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_pedido_status(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.motoboys_listar(jsonb), deusede.motoboy_salvar(jsonb), deusede.site_pedido_status(jsonb) from public, anon;
grant execute on function deusede.motoboys_listar(jsonb), deusede.motoboy_salvar(jsonb), deusede.site_pedido_status(jsonb) to authenticated;
alter function public.deusede_motoboy_painel(uuid) set timezone to 'America/Sao_Paulo';

-- ---------- SEM INTERNET: na loja, confirmar/entregar/cancelar pedido do
-- site e cadastrar motoboy ficam guardados no aparelho e vão sozinhos
-- quando a internet volta (fila do 0026). A tela do motoboy precisa de internet.
create or replace function deusede.funcoes_offline()
returns text[] language sql immutable as $$
  select array[
    'registrar_venda', 'cancelar_venda',
    'salvar_produto', 'definir_ativo', 'excluir_produtos', 'salvar_categoria',
    'salvar_fornecedor', 'salvar_fornecedor_produto', 'salvar_empresa',
    'registrar_movimento_estoque', 'registrar_entrada_nota',
    'gerar_pedidos', 'atualizar_pedido', 'mudar_status_pedido', 'concluir_pedido',
    'registrar_recebimento', 'definir_compra_avulsa',
    'lancar_conta_pagar', 'pagar_parcela', 'estornar_parcela', 'cancelar_conta_pagar', 'movimentar_caixa',
    'registrar_saida_caixa', 'comanda_fechar', 'comanda_baixar_itens',
    'site_pedido_status', 'motoboy_salvar'
  ]
$$;

-- ---------- AVISO NA BARRA DE NOTIFICAÇÃO DO MOTOBOY (Web Push, grátis)
-- O celular do motoboy guarda uma "assinatura" de avisos. Quando a loja
-- confirma um pedido de entrega, a função "avisar-motoboys" (Edge Function)
-- manda o aviso para todos os motoboys ativos.
-- As chaves VAPID ficam em push_config (só o servidor lê). A chave privada
-- NÃO fica neste arquivo: é gravada direto no banco, uma vez.
create table if not exists deusede.push_config (
  id int primary key default 1 check (id = 1),
  vapid_publica text not null,
  vapid_privada text not null,
  contato text not null default 'mailto:contato@deusede.app'
);
alter table deusede.push_config enable row level security;
revoke all on deusede.push_config from anon, authenticated;
grant all on deusede.push_config to service_role;

create table if not exists deusede.motoboy_push (
  id bigint generated always as identity primary key,
  motoboy_id uuid not null references deusede.motoboys (id) on delete cascade,
  endpoint text not null unique,
  assinatura jsonb not null,
  criado_em timestamptz not null default now()
);
alter table deusede.motoboy_push enable row level security;
revoke all on deusede.motoboy_push from anon, authenticated;
grant all on deusede.motoboy_push to service_role;

-- o motoboy liga os avisos no celular dele (pelo link pessoal)
create or replace function public.deusede_motoboy_push_salvar(p_acesso uuid, p_assinatura jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys; v_end text := p_assinatura ->> 'endpoint';
begin
  m := deusede.motoboy_do_acesso(p_acesso);
  if m.id is null then raise exception 'Link inválido ou motoboy desativado. Fale com a loja.'; end if;
  if v_end is null or v_end !~ '^https://' or length(v_end) > 1000 then raise exception 'Aviso inválido.'; end if;
  insert into deusede.motoboy_push (motoboy_id, endpoint, assinatura) values (m.id, v_end, p_assinatura)
  on conflict (endpoint) do update set motoboy_id = excluded.motoboy_id, assinatura = excluded.assinatura, criado_em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_motoboy_push_salvar(uuid, jsonb) from public;
grant execute on function public.deusede_motoboy_push_salvar(uuid, jsonb) to anon, authenticated;
