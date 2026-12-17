-- =====================================================================
-- 0091: ENTREGA E PEDIDOS PELO SITE (/contato).
-- O cliente monta o pedido no site e escolhe:
--   - ENTREGA (taxa pela distância até a loja, em faixas de km) ou RETIRAR;
--   - mandar o pedido PELO APP (cai no PDV, aba "Pedidos do site") ou
--     PELO WHATSAPP (a mensagem sai pronta, nada fica gravado aqui).
-- A distância é em LINHA RETA (fórmula de Haversine) entre a localização
-- que o cliente liberou no celular e o ponto da loja cadastrado no ADM.
-- Sem localização, a taxa fica "a combinar".
-- O banco CONFERE tudo de novo: preço de cada item, distância e taxa (o
-- que vem do navegador não vale).
-- NOVO: site_entrega (1 linha), site_pedidos; funções públicas
--   deusede_site_entrega, deusede_site_enviar_pedido,
--   deusede_site_pedido_situacao; ADM: site_entrega_config,
--   site_entrega_salvar, site_pedidos_listar, site_pedido_status.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, site_info.
-- Rodar depois da 0090. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_entrega (
  id int primary key default 1 check (id = 1),
  -- faz entrega? (desligado: o site só oferece "retirar na loja")
  ativo boolean not null default false,
  -- o cliente pode escolher mandar pelo app e/ou pelo WhatsApp
  pedido_app boolean not null default true,
  pedido_whatsapp boolean not null default true,
  -- ponto de saída (a loja)
  loja_lat double precision check (loja_lat between -90 and 90),
  loja_lng double precision check (loja_lng between -180 and 180),
  -- faixas: [{ "ate_km": 3, "taxa": 5 }, { "ate_km": 5, "taxa": 8 }] (em ordem)
  faixas jsonb not null default '[]',
  aviso text not null default '',
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
insert into deusede.site_entrega (id) values (1) on conflict (id) do nothing;
alter table deusede.site_entrega enable row level security;
revoke all on deusede.site_entrega from anon, authenticated;
grant all on deusede.site_entrega to service_role;

create table if not exists deusede.site_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  criado_em timestamptz not null default now(),
  nome text not null,
  telefone text not null,
  tipo text not null check (tipo in ('entrega', 'retirada')),
  endereco text not null default '',
  referencia text not null default '',
  lat double precision,
  lng double precision,
  distancia_km numeric(8, 2),
  -- null = "a combinar" (sem localização)
  taxa_entrega numeric(10, 2),
  forma_pagamento text not null check (forma_pagamento in ('pix', 'dinheiro', 'cartao')),
  troco_para numeric(10, 2),
  observacao text not null default '',
  -- [{ produto_id, nome, unidade_venda, quantidade, preco, embalagem }]
  itens jsonb not null,
  subtotal numeric(10, 2) not null,
  status text not null default 'novo' check (status in ('novo', 'aceito', 'saiu', 'concluido', 'cancelado')),
  motivo text,
  venda_chave uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
create index if not exists site_pedidos_criado_em on deusede.site_pedidos (criado_em desc);
create index if not exists site_pedidos_status on deusede.site_pedidos (status);
alter table deusede.site_pedidos enable row level security;
revoke all on deusede.site_pedidos from anon, authenticated;
grant all on deusede.site_pedidos to service_role;

-- ---------- distância em linha reta (km) e taxa pela faixa
create or replace function deusede.distancia_km(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns numeric language sql immutable as $$
  select round((2 * 6371 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))::numeric, 2)
$$;

-- taxa da primeira faixa que cobre a distância; null = fora da área
create or replace function deusede.taxa_por_distancia(p_faixas jsonb, p_km numeric)
returns numeric language sql immutable as $$
  select (f ->> 'taxa')::numeric
    from jsonb_array_elements(coalesce(p_faixas, '[]')) f
   where p_km <= (f ->> 'ate_km')::numeric
   order by (f ->> 'ate_km')::numeric
   limit 1
$$;

-- ---------- público: como funciona a entrega (só com o site publicado)
create or replace function public.deusede_site_entrega()
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case when not coalesce(s.publicado, false) then jsonb_build_object('ativo', false, 'pedido_app', false, 'pedido_whatsapp', true) else
    jsonb_build_object(
      'ativo', e.ativo and e.loja_lat is not null and jsonb_array_length(e.faixas) > 0,
      'pedido_app', e.pedido_app,
      'pedido_whatsapp', e.pedido_whatsapp or not e.pedido_app,
      'loja', case when e.loja_lat is not null then jsonb_build_object('lat', e.loja_lat, 'lng', e.loja_lng) end,
      'faixas', e.faixas,
      'aviso', e.aviso)
  end
  from deusede.site_entrega e cross join deusede.site_info s where e.id = 1 and s.id = 1
$$;
revoke all on function public.deusede_site_entrega() from public;
grant execute on function public.deusede_site_entrega() to anon, authenticated;

-- ---------- público: o cliente manda o pedido pelo app
create or replace function public.deusede_site_enviar_pedido(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  s deusede.site_info;
  e deusede.site_entrega;
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_tipo text := coalesce(p ->> 'tipo', '');
  v_forma text := coalesce(p ->> 'forma_pagamento', '');
  v_lat double precision := nullif(p ->> 'lat', '')::double precision;
  v_lng double precision := nullif(p ->> 'lng', '')::double precision;
  v_km numeric;
  v_taxa numeric;
  v_item jsonb;
  v_itens jsonb := '[]';
  v_sub numeric := 0;
  v_qtd int;
  v_emb boolean;
  v_preco numeric;
  pr record;
  v deusede.site_pedidos;
begin
  select * into s from deusede.site_info where id = 1;
  select * into e from deusede.site_entrega where id = 1;
  if not coalesce(s.publicado, false) or not coalesce(e.pedido_app, false) then
    raise exception 'Pedido pelo site desligado no momento. Chame no WhatsApp.';
  end if;
  if length(v_nome) < 2 then raise exception 'Escreva seu nome.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'Telefone inválido: coloque o DDD.'; end if;
  if v_tipo not in ('entrega', 'retirada') then raise exception 'Escolha entrega ou retirar na loja.'; end if;
  if v_forma not in ('pix', 'dinheiro', 'cartao') then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(p -> 'itens') <> 'array' or jsonb_array_length(p -> 'itens') = 0 then raise exception 'O pedido está vazio.'; end if;
  if jsonb_array_length(p -> 'itens') > 60 then raise exception 'Pedido grande demais pelo site. Chame no WhatsApp.'; end if;

  -- trava contra robô: no máximo 60 pedidos por hora no total e 5 por telefone
  if (select count(*) from deusede.site_pedidos where criado_em > now() - interval '1 hour') >= 60
     or (select count(*) from deusede.site_pedidos where telefone = v_tel and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos. Aguarde um pouco ou chame no WhatsApp.';
  end if;

  -- itens: o preço sai do cadastro (não do navegador)
  for v_item in select * from jsonb_array_elements(p -> 'itens') loop
    v_qtd := (v_item ->> 'quantidade')::int;
    v_emb := coalesce((v_item ->> 'embalagem')::boolean, false);
    if v_qtd is null or v_qtd not between 1 and 999 then raise exception 'Quantidade inválida.'; end if;
    select pr2.id, pr2.nome, pr2.preco_venda, pr2.preco_venda_embalagem, pr2.unidades_por_embalagem, pr2.tipo_embalagem
      into pr
      from deusede.produtos pr2
     where pr2.id = nullif(v_item ->> 'produto_id', '')::uuid and pr2.ativo
       and not (pr2.categoria_id = any (s.categorias_ocultas));
    if not found then raise exception 'Um produto do pedido não está mais disponível. Atualize a página.'; end if;
    v_preco := case when v_emb then pr.preco_venda_embalagem else pr.preco_venda end;
    if v_preco is null then raise exception 'Sem preço para "%". Atualize a página.', pr.nome; end if;
    v_sub := v_sub + v_preco * v_qtd;
    v_itens := v_itens || jsonb_build_object('produto_id', pr.id, 'nome', pr.nome, 'quantidade', v_qtd,
      'unidade_venda', case when v_emb then 'embalagem' else 'unidade' end, 'preco', v_preco,
      'embalagem', case when v_emb then pr.tipo_embalagem || ' c/ ' || pr.unidades_por_embalagem end);
  end loop;

  if v_tipo = 'entrega' then
    if not (e.ativo and e.loja_lat is not null and jsonb_array_length(e.faixas) > 0) then
      raise exception 'Entrega desligada no momento: escolha retirar na loja.';
    end if;
    if length(btrim(coalesce(p ->> 'endereco', ''))) < 5 then raise exception 'Escreva o endereço da entrega.'; end if;
    if v_lat is not null and v_lng is not null then
      if v_lat not between -90 and 90 or v_lng not between -180 and 180 then raise exception 'Localização inválida.'; end if;
      v_km := deusede.distancia_km(e.loja_lat, e.loja_lng, v_lat, v_lng);
      v_taxa := deusede.taxa_por_distancia(e.faixas, v_km);
      if v_taxa is null then raise exception 'Fora da nossa área de entrega (% km). Chame no WhatsApp ou escolha retirar.', replace(v_km::text, '.', ','); end if;
    else
      v_lat := null; v_lng := null;
    end if;
  else
    v_lat := null; v_lng := null;
  end if;

  insert into deusede.site_pedidos (nome, telefone, tipo, endereco, referencia, lat, lng, distancia_km, taxa_entrega,
                                    forma_pagamento, troco_para, observacao, itens, subtotal)
  values (v_nome, v_tel, v_tipo,
          case when v_tipo = 'entrega' then left(btrim(p ->> 'endereco'), 200) else '' end,
          case when v_tipo = 'entrega' then left(btrim(coalesce(p ->> 'referencia', '')), 200) else '' end,
          v_lat, v_lng, v_km, v_taxa, v_forma,
          case when v_forma = 'dinheiro' then nullif(p ->> 'troco_para', '')::numeric end,
          left(btrim(coalesce(p ->> 'observacao', '')), 300), v_itens, round(v_sub, 2))
  returning * into v;

  return jsonb_build_object('id', v.id, 'numero', v.numero, 'status', v.status,
    'subtotal', case when s.mostrar_precos then v.subtotal end,
    'taxa_entrega', v.taxa_entrega, 'distancia_km', v.distancia_km);
end $$;
revoke all on function public.deusede_site_enviar_pedido(jsonb) from public;
grant execute on function public.deusede_site_enviar_pedido(jsonb) to anon, authenticated;

-- ---------- público: o cliente acompanha o pedido (pelo id, que só ele tem)
create or replace function public.deusede_site_pedido_situacao(p_id uuid)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object('numero', numero, 'status', status, 'tipo', tipo, 'motivo', motivo, 'atualizado_em', atualizado_em)
    from deusede.site_pedidos where id = p_id and criado_em > now() - interval '3 days'
$$;
revoke all on function public.deusede_site_pedido_situacao(uuid) from public;
grant execute on function public.deusede_site_pedido_situacao(uuid) to anon, authenticated;

-- ---------- ADM: configuração da entrega
create or replace function deusede.site_entrega_config(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return (select to_jsonb(e) from deusede.site_entrega e where e.id = 1);
end $$;

create or replace function deusede.site_entrega_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_faixas jsonb := '[]';
  f jsonb;
  v_km numeric;
  v_taxa numeric;
  v_ant numeric := 0;
  v_lat double precision := nullif(p ->> 'loja_lat', '')::double precision;
  v_lng double precision := nullif(p ->> 'loja_lng', '')::double precision;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador muda a entrega.'; end if;
  if (v_lat is null) <> (v_lng is null) then raise exception 'Coloque latitude e longitude da loja.'; end if;
  if v_lat is not null and (v_lat not between -90 and 90 or v_lng not between -180 and 180) then raise exception 'Localização da loja inválida.'; end if;
  for f in select x from jsonb_array_elements(coalesce(p -> 'faixas', '[]')) x
           order by (x ->> 'ate_km')::numeric loop
    v_km := (f ->> 'ate_km')::numeric;
    v_taxa := (f ->> 'taxa')::numeric;
    if v_km is null or v_km <= 0 or v_km > 100 then raise exception 'Distância da faixa inválida (de 0,1 a 100 km).'; end if;
    if v_taxa is null or v_taxa < 0 or v_taxa > 1000 then raise exception 'Taxa da faixa inválida.'; end if;
    if v_km = v_ant then raise exception 'Duas faixas com a mesma distância (% km).', v_km; end if;
    v_ant := v_km;
    v_faixas := v_faixas || jsonb_build_object('ate_km', v_km, 'taxa', round(v_taxa, 2));
  end loop;
  if jsonb_array_length(v_faixas) > 20 then raise exception 'No máximo 20 faixas.'; end if;
  if coalesce((p ->> 'ativo')::boolean, false) and (v_lat is null or jsonb_array_length(v_faixas) = 0) then
    raise exception 'Para ligar a entrega, marque o ponto da loja e cadastre pelo menos uma faixa.';
  end if;
  if not coalesce((p ->> 'pedido_app')::boolean, true) and not coalesce((p ->> 'pedido_whatsapp')::boolean, true) then
    raise exception 'Deixe pelo menos um jeito de mandar o pedido (app ou WhatsApp).';
  end if;
  update deusede.site_entrega set
    ativo = coalesce((p ->> 'ativo')::boolean, false),
    pedido_app = coalesce((p ->> 'pedido_app')::boolean, true),
    pedido_whatsapp = coalesce((p ->> 'pedido_whatsapp')::boolean, true),
    loja_lat = v_lat, loja_lng = v_lng,
    faixas = v_faixas,
    aviso = left(btrim(coalesce(p ->> 'aviso', '')), 300),
    atualizado_em = now(),
    atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
  where id = 1;
  return deusede.site_entrega_config('{}');
end $$;

-- ---------- PDV: pedidos que chegaram pelo site (atendente também vê)
-- p: { abertos: true } = novo/aceito/saiu; senão os dos últimos "dias" (padrão 2)
create or replace function deusede.site_pedidos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 2), 1), 60);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pedidos do site.'; end if;
  return jsonb_build_object(
    'novos', (select count(*) from deusede.site_pedidos where status = 'novo'),
    'pedidos', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.criado_em desc)
        from deusede.site_pedidos x
       where (coalesce((p ->> 'abertos')::boolean, true) and x.status in ('novo', 'aceito', 'saiu'))
          or (not coalesce((p ->> 'abertos')::boolean, true) and x.criado_em > now() - make_interval(days => v_dias))), '[]'::jsonb));
end $$;

-- p: { id, status, motivo?, venda_chave?, quem? }
create or replace function deusede.site_pedido_status(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.site_pedidos;
  v_novo text := p ->> 'status';
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pedidos do site.'; end if;
  select * into v from deusede.site_pedidos where id = (p ->> 'id')::uuid for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if v_novo not in ('novo', 'aceito', 'saiu', 'concluido', 'cancelado') then raise exception 'Situação inválida.'; end if;
  if v.status in ('concluido', 'cancelado') and v_novo <> v.status then raise exception 'Este pedido já foi %.', case when v.status = 'concluido' then 'concluído' else 'cancelado' end; end if;
  if v_novo = 'saiu' and v.tipo <> 'entrega' then raise exception 'Pedido para retirar não sai para entrega.'; end if;
  if v_novo = 'cancelado' and length(btrim(coalesce(p ->> 'motivo', ''))) < 3 then raise exception 'Escreva o motivo do cancelamento.'; end if;
  update deusede.site_pedidos set
    status = v_novo,
    motivo = case when v_novo = 'cancelado' then left(btrim(p ->> 'motivo'), 200) else motivo end,
    venda_chave = coalesce(nullif(p ->> 'venda_chave', '')::uuid, venda_chave),
    atualizado_em = now(),
    atualizado_por = coalesce(nullif(btrim(coalesce(p ->> 'quem', '')), ''), atualizado_por)
  where id = v.id
  returning * into v;
  return to_jsonb(v);
end $$;

alter function deusede.site_entrega_config(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_entrega_salvar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_pedidos_listar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_pedido_status(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.site_entrega_config(jsonb), deusede.site_entrega_salvar(jsonb),
  deusede.site_pedidos_listar(jsonb), deusede.site_pedido_status(jsonb) from public, anon;
grant execute on function deusede.site_entrega_config(jsonb), deusede.site_entrega_salvar(jsonb),
  deusede.site_pedidos_listar(jsonb), deusede.site_pedido_status(jsonb) to authenticated;
