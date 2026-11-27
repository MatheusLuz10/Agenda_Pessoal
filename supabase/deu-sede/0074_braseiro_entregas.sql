-- =====================================================================
-- DEU SEDE! — Migração 0074: ENTREGAS DO BRASEIRO (pedido do cliente pelo
-- app + motoboys).
--
-- O QUE MUDA NO BANCO (só coisas NOVAS do BRASEIRO):
--   * braseiro_entrega_config: local de retirada (único, fixo), taxa de
--     entrega do cliente, taxa padrão do motoboy, acréscimo do cartão
--     (débito e crédito, pago pelo cliente) e se está aceitando pedidos;
--   * braseiro_entregadores: cadastro dos motoboys (nome, WhatsApp, placa,
--     PIN de 4 dígitos guardado só como hash). Só pega corrida depois que o
--     ADM aprova;
--   * braseiro_pedidos: pedido do cliente pelo app (itens, destino com
--     latitude/longitude, pagamento antecipado por PIX ou na entrega);
--   * braseiro_propostas: o motoboy pode propor outro valor/horário;
--   * funções públicas (sem login): cardápio do pedido, fazer pedido,
--     acompanhar o pedido, cadastro/entrada do motoboy, lista de entregas,
--     aceitar, propor e finalizar a corrida;
--   * funções do ADM (com login): listar pedidos e motoboys, aceitar/recusar
--     pedido, confirmar PIX, escolher proposta, aprovar/bloquear motoboy,
--     configurar.
--   Um motoboy só tem UMA corrida por vez: enquanto não finalizar, não vê
--   nem pega outra.
-- NÃO MUDA: nada que já existe. Nenhuma tabela da DEU SEDE! (produtos,
-- estoque, vendas, caixa) e nenhuma tabela antiga do Braseiro é alterada.
-- O pedido pelo app tem só a comida do Braseiro (sem bebidas, que são do
-- estoque da DEU SEDE!).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0073. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- ---------- Configuração (uma linha)
create table if not exists deusede.braseiro_entrega_config (
  id integer primary key default 1 check (id = 1),
  aceitando boolean not null default true,
  retirada_endereco text not null default '',
  retirada_lat numeric(10, 7),
  retirada_lng numeric(10, 7),
  taxa_cliente numeric(10, 2) not null default 0 check (taxa_cliente >= 0),
  taxa_motoboy numeric(10, 2) not null default 0 check (taxa_motoboy >= 0),
  acrescimo_debito_pct numeric(5, 2) not null default 0 check (acrescimo_debito_pct between 0 and 30),
  acrescimo_credito_pct numeric(5, 2) not null default 0 check (acrescimo_credito_pct between 0 and 30),
  atualizado_em timestamptz not null default now()
);
insert into deusede.braseiro_entrega_config (id) values (1) on conflict (id) do nothing;

-- ---------- Motoboys
create table if not exists deusede.braseiro_entregadores (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 80),
  whatsapp text not null unique check (whatsapp ~ '^[0-9]{10,13}$'),
  placa text not null default '',
  pin_sal text not null,
  pin_hash text not null,
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'bloqueado')),
  token uuid,
  tentativas int not null default 0,
  travado_ate timestamptz,
  criado_em timestamptz not null default now()
);
create unique index if not exists braseiro_entregadores_token on deusede.braseiro_entregadores (token) where token is not null;

-- ---------- Pedidos do cliente
create table if not exists deusede.braseiro_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  chave_idempotencia uuid not null unique,
  token uuid not null default gen_random_uuid(),
  cliente_nome text not null check (length(btrim(cliente_nome)) between 2 and 80),
  cliente_whatsapp text not null check (cliente_whatsapp ~ '^[0-9]{10,13}$'),
  destino_texto text not null default '' check (length(destino_texto) <= 300),
  destino_lat numeric(10, 7) not null check (destino_lat between -90 and 90),
  destino_lng numeric(10, 7) not null check (destino_lng between -180 and 180),
  destino_precisao numeric(10, 1),
  -- [{item_id, nome, formato, quantidade, preco_unitario, subtotal}]
  itens jsonb not null,
  observacoes text not null default '' check (length(observacoes) <= 300),
  subtotal numeric(10, 2) not null check (subtotal > 0),
  taxa_entrega numeric(10, 2) not null default 0,
  acrescimo numeric(10, 2) not null default 0,
  total numeric(10, 2) not null,
  -- antecipado = PIX na hora do pedido; entrega = paga ao motoboy
  pagamento text not null check (pagamento in ('antecipado', 'entrega')),
  forma text not null check (forma in ('pix', 'dinheiro', 'debito', 'credito')),
  troco_para numeric(10, 2),
  pago boolean not null default false,
  status text not null default 'recebido' check (status in ('recebido', 'aceito', 'em_entrega', 'entregue', 'recusado', 'cancelado')),
  motivo text,
  taxa_motoboy numeric(10, 2),
  horario_combinado text,
  entregador_id uuid references deusede.braseiro_entregadores (id) on delete restrict,
  criado_em timestamptz not null default now(),
  aceito_em timestamptz,
  saiu_em timestamptz,
  entregue_em timestamptz,
  recebido_forma text
);
create index if not exists braseiro_pedidos_status on deusede.braseiro_pedidos (status, criado_em desc);
-- um motoboy, uma corrida por vez
create unique index if not exists braseiro_pedidos_um_por_motoboy on deusede.braseiro_pedidos (entregador_id) where status = 'em_entrega';

create table if not exists deusede.braseiro_propostas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references deusede.braseiro_pedidos (id) on delete cascade,
  entregador_id uuid not null references deusede.braseiro_entregadores (id) on delete restrict,
  valor numeric(10, 2) not null check (valor >= 0 and valor <= 1000),
  horario text not null default '' check (length(horario) <= 60),
  status text not null default 'aberta' check (status in ('aberta', 'aceita', 'recusada')),
  criado_em timestamptz not null default now(),
  unique (pedido_id, entregador_id)
);

alter table deusede.braseiro_entrega_config enable row level security;
alter table deusede.braseiro_entregadores enable row level security;
alter table deusede.braseiro_pedidos enable row level security;
alter table deusede.braseiro_propostas enable row level security;
revoke all on deusede.braseiro_entrega_config, deusede.braseiro_entregadores, deusede.braseiro_pedidos, deusede.braseiro_propostas from anon, authenticated;

-- ---------- ajudas
create or replace function deusede.braseiro_so_digitos(t text)
returns text language sql immutable as $$ select regexp_replace(coalesce(t, ''), '\D', '', 'g') $$;

create or replace function deusede.braseiro_pin_hash(p_sal text, p_pin text)
returns text language sql immutable as $$ select encode(sha256(convert_to(p_sal || ':' || p_pin, 'UTF8')), 'hex') $$;

-- motoboy pelo token (aprovado); erro se não achar
create or replace function deusede.braseiro_motoboy(p jsonb, p_aprovado boolean default true)
returns deusede.braseiro_entregadores language plpgsql stable set search_path = deusede as $$
declare e deusede.braseiro_entregadores;
begin
  select * into e from deusede.braseiro_entregadores where token = deusede.uid(p, 'token');
  if e.id is null then raise exception 'Entre de novo com o seu WhatsApp e PIN.'; end if;
  if p_aprovado and e.status <> 'aprovado' then
    raise exception '%', case e.status when 'pendente' then 'Seu cadastro ainda está esperando a aprovação do Braseiro.' else 'Seu cadastro está bloqueado. Fale com o Braseiro.' end;
  end if;
  return e;
end $$;

-- o que o motoboy vê de um pedido
create or replace function deusede.braseiro_pedido_motoboy(d deusede.braseiro_pedidos, p_completo boolean)
returns jsonb language sql stable set search_path = deusede as $$
  select jsonb_build_object(
    'id', d.id, 'numero', d.numero, 'status', d.status, 'criado_em', d.criado_em, 'aceito_em', d.aceito_em, 'saiu_em', d.saiu_em,
    'destino_texto', d.destino_texto, 'destino_lat', d.destino_lat, 'destino_lng', d.destino_lng,
    'qtd_itens', (select coalesce(sum((x ->> 'quantidade')::numeric), 0) from jsonb_array_elements(d.itens) x),
    'taxa_motoboy', coalesce(d.taxa_motoboy, (select c.taxa_motoboy from braseiro_entrega_config c where c.id = 1)),
    'horario_combinado', d.horario_combinado,
    'pagamento', d.pagamento, 'forma', d.forma, 'pago', d.pago, 'troco_para', d.troco_para,
    'cobrar', case when d.pagamento = 'entrega' then d.total else 0 end,
    'total', d.total)
  || case when p_completo then jsonb_build_object('cliente_nome', d.cliente_nome, 'cliente_whatsapp', d.cliente_whatsapp, 'itens', d.itens, 'observacoes', d.observacoes) else '{}'::jsonb end
$$;

create or replace function deusede.braseiro_retirada()
returns jsonb language sql stable set search_path = deusede as $$
  select jsonb_build_object('endereco', c.retirada_endereco, 'lat', c.retirada_lat, 'lng', c.retirada_lng)
    from braseiro_entrega_config c where c.id = 1
$$;

-- =====================================================================
-- PÚBLICO (sem login) — esquema public, só pelas funções abaixo
-- =====================================================================

-- cardápio para pedir: comida do Braseiro (sem bebidas e sem combos), taxas e se está aberto
create or replace function public.braseiro_pedido_cardapio(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object(
    'aceitando', c.aceitando,
    'taxa_entrega', c.taxa_cliente,
    'acrescimo_debito_pct', c.acrescimo_debito_pct,
    'acrescimo_credito_pct', c.acrescimo_credito_pct,
    'retirada', deusede.braseiro_retirada(),
    'whatsapp', (select i.whatsapp from braseiro_cardapio_info i where i.id = 1),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', i.id, 'nome', i.nome, 'descricao', i.descricao, 'categoria', i.categoria, 'desenho', i.desenho,
          'esgotado', i.esgotado, 'preco', i.preco, 'formatos', i.formatos,
          'preco_simples', i.preco_simples, 'preco_jantinha', i.preco_jantinha, 'preco_coberto', i.preco_coberto)
        order by case i.categoria when 'espetinhos' then 1 when 'acompanhamentos' then 2 else 3 end, i.ordem, lower(i.nome))
        from braseiro_itens i
       where i.categoria in ('espetinhos', 'acompanhamentos')), '[]'::jsonb))
    from braseiro_entrega_config c where c.id = 1
$$;

-- p: { chave_idempotencia, cliente_nome, cliente_whatsapp, destino_texto, destino_lat, destino_lng, destino_precisao?,
--      itens: [{item_id, formato?, quantidade}], observacoes?, pagamento: antecipado|entrega, forma, troco_para? }
create or replace function public.braseiro_pedido_criar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  c deusede.braseiro_entrega_config;
  d deusede.braseiro_pedidos;
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_nome text := btrim(coalesce(deusede.txt(p, 'cliente_nome'), ''));
  v_zap text := deusede.braseiro_so_digitos(deusede.txt(p, 'cliente_whatsapp'));
  v_lat numeric := deusede.num(p, 'destino_lat');
  v_lng numeric := deusede.num(p, 'destino_lng');
  v_pag text := deusede.txt(p, 'pagamento');
  v_forma text := deusede.txt(p, 'forma');
  v_troco numeric := deusede.num(p, 'troco_para');
  v_itens jsonb := '[]'::jsonb;
  v_sub numeric := 0;
  v_acr numeric := 0;
  x jsonb;
  i deusede.braseiro_itens;
  v_fmt text;
  v_qtd numeric;
  v_preco numeric;
begin
  if v_chave is null then raise exception 'Pedido sem identificação. Recarregue a página.'; end if;
  select * into d from braseiro_pedidos where chave_idempotencia = v_chave;
  if found then return jsonb_build_object('id', d.id, 'numero', d.numero, 'token', d.token, 'total', d.total); end if;
  select * into c from braseiro_entrega_config where id = 1;
  if not coalesce(c.aceitando, false) then raise exception 'O Braseiro não está recebendo pedidos agora.'; end if;
  if length(v_nome) < 2 or length(v_nome) > 80 then raise exception 'Escreva o seu nome.'; end if;
  if length(v_zap) < 10 or length(v_zap) > 13 then raise exception 'Informe o WhatsApp com DDD.'; end if;
  -- função aberta (sem login): no máximo 3 pedidos esperando resposta por WhatsApp
  if (select count(*) from braseiro_pedidos where cliente_whatsapp = v_zap and status = 'recebido') >= 3 then
    raise exception 'Você já tem pedidos esperando o Braseiro responder. Aguarde a resposta ou chame no WhatsApp.';
  end if;
  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    raise exception 'Toque em "Adicionar local automaticamente" para o motoboy achar você.';
  end if;
  if v_pag not in ('antecipado', 'entrega') then raise exception 'Escolha como vai pagar.'; end if;
  if v_pag = 'antecipado' and v_forma <> 'pix' then raise exception 'Pagamento antecipado é só por PIX.'; end if;
  if v_forma not in ('pix', 'dinheiro', 'debito', 'credito') then raise exception 'Forma de pagamento inválida.'; end if;
  if jsonb_typeof(p -> 'itens') <> 'array' or jsonb_array_length(p -> 'itens') = 0 then raise exception 'Escolha pelo menos um item.'; end if;
  if jsonb_array_length(p -> 'itens') > 40 then raise exception 'Pedido grande demais: fale com o Braseiro pelo WhatsApp.'; end if;
  -- preços conferidos aqui (o que vale é o preço de agora)
  for x in select * from jsonb_array_elements(p -> 'itens') loop
    v_qtd := floor(coalesce((x ->> 'quantidade')::numeric, 0));
    if v_qtd < 1 or v_qtd > 50 then raise exception 'Quantidade inválida.'; end if;
    select * into i from braseiro_itens where id = nullif(x ->> 'item_id', '')::uuid and categoria in ('espetinhos', 'acompanhamentos');
    if i.id is null then raise exception 'Um item do pedido não está mais no cardápio. Recarregue a página.'; end if;
    if i.esgotado then raise exception '% está esgotado.', i.nome; end if;
    v_fmt := case when i.formatos then coalesce(nullif(x ->> 'formato', ''), 'adicional') else null end;
    if v_fmt is not null and v_fmt not in ('adicional', 'simples', 'jantinha', 'coberto_alho', 'coberto_verde', 'coberto_crocante') then raise exception 'Formato inválido.'; end if;
    v_preco := deusede.braseiro_preco_formato(i, v_fmt);
    if v_preco is null then raise exception '% não é vendido assim.', i.nome; end if;
    v_sub := v_sub + v_preco * v_qtd;
    v_itens := v_itens || jsonb_build_array(jsonb_build_object('item_id', i.id, 'nome', i.nome, 'formato', v_fmt, 'quantidade', v_qtd, 'preco_unitario', v_preco, 'subtotal', round(v_preco * v_qtd, 2)));
  end loop;
  if v_forma in ('debito', 'credito') then
    v_acr := round((v_sub + c.taxa_cliente) * (case v_forma when 'debito' then c.acrescimo_debito_pct else c.acrescimo_credito_pct end) / 100, 2);
  end if;
  if v_forma = 'dinheiro' and v_troco is not null and v_troco < v_sub + c.taxa_cliente then raise exception 'O troco precisa ser para um valor maior que o total.'; end if;
  insert into braseiro_pedidos (chave_idempotencia, cliente_nome, cliente_whatsapp, destino_texto, destino_lat, destino_lng, destino_precisao,
      itens, observacoes, subtotal, taxa_entrega, acrescimo, total, pagamento, forma, troco_para)
  values (v_chave, v_nome, v_zap, left(btrim(coalesce(deusede.txt(p, 'destino_texto'), '')), 300), round(v_lat, 7), round(v_lng, 7), deusede.num(p, 'destino_precisao'),
      v_itens, left(btrim(coalesce(deusede.txt(p, 'observacoes'), '')), 300), round(v_sub, 2), c.taxa_cliente, v_acr, round(v_sub + c.taxa_cliente + v_acr, 2),
      v_pag, v_forma, case when v_forma = 'dinheiro' then v_troco end)
  returning * into d;
  return jsonb_build_object('id', d.id, 'numero', d.numero, 'token', d.token, 'total', d.total);
end $$;

-- p: { id, token } -> situação do pedido para o cliente
create or replace function public.braseiro_pedido_acompanhar(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare d deusede.braseiro_pedidos; e deusede.braseiro_entregadores;
begin
  select * into d from braseiro_pedidos where id = deusede.uid(p, 'id') and token = deusede.uid(p, 'token');
  if d.id is null then raise exception 'Pedido não encontrado.'; end if;
  select * into e from braseiro_entregadores where id = d.entregador_id;
  return jsonb_build_object('id', d.id, 'numero', d.numero, 'status', d.status, 'motivo', d.motivo, 'itens', d.itens,
    'subtotal', d.subtotal, 'taxa_entrega', d.taxa_entrega, 'acrescimo', d.acrescimo, 'total', d.total,
    'pagamento', d.pagamento, 'forma', d.forma, 'pago', d.pago, 'troco_para', d.troco_para, 'criado_em', d.criado_em,
    'aceito_em', d.aceito_em, 'saiu_em', d.saiu_em, 'entregue_em', d.entregue_em,
    'motoboy', case when e.id is not null and d.status in ('em_entrega', 'entregue') then jsonb_build_object('nome', e.nome, 'placa', e.placa, 'whatsapp', e.whatsapp) end);
end $$;

-- ---------- motoboy
-- p: { nome, whatsapp, placa, pin }
create or replace function public.braseiro_motoboy_cadastrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_zap text := deusede.braseiro_so_digitos(deusede.txt(p, 'whatsapp')); v_pin text := coalesce(deusede.txt(p, 'pin'), ''); v_sal text := gen_random_uuid()::text;
  e deusede.braseiro_entregadores;
begin
  if length(btrim(coalesce(deusede.txt(p, 'nome'), ''))) < 2 then raise exception 'Escreva o seu nome.'; end if;
  if length(v_zap) < 10 or length(v_zap) > 13 then raise exception 'Informe o WhatsApp com DDD.'; end if;
  if v_pin !~ '^[0-9]{4}$' then raise exception 'O PIN precisa ter 4 números.'; end if;
  if exists (select 1 from braseiro_entregadores where whatsapp = v_zap) then raise exception 'Este WhatsApp já tem cadastro. Use "Entrar".'; end if;
  insert into braseiro_entregadores (nome, whatsapp, placa, pin_sal, pin_hash, token)
  values (left(btrim(deusede.txt(p, 'nome')), 80), v_zap, upper(left(btrim(coalesce(deusede.txt(p, 'placa'), '')), 10)), v_sal, deusede.braseiro_pin_hash(v_sal, v_pin), gen_random_uuid())
  returning * into e;
  return jsonb_build_object('token', e.token, 'nome', e.nome, 'status', e.status);
end $$;

-- p: { whatsapp, pin } -> token novo (5 erros = trava 15 minutos)
create or replace function public.braseiro_motoboy_entrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare e deusede.braseiro_entregadores; v_token uuid := gen_random_uuid();
begin
  select * into e from braseiro_entregadores where whatsapp = deusede.braseiro_so_digitos(deusede.txt(p, 'whatsapp')) for update;
  if e.id is null then raise exception 'WhatsApp ou PIN errado.'; end if;
  if e.travado_ate is not null and e.travado_ate > now() then raise exception 'Muitas tentativas. Tente de novo em alguns minutos.'; end if;
  if e.pin_hash <> deusede.braseiro_pin_hash(e.pin_sal, coalesce(deusede.txt(p, 'pin'), '')) then
    -- não dá erro (o erro desfaria a contagem): devolve a mensagem
    update braseiro_entregadores set tentativas = case when tentativas + 1 >= 5 then 0 else tentativas + 1 end,
      travado_ate = case when tentativas + 1 >= 5 then now() + interval '15 minutes' else travado_ate end
     where id = e.id;
    return jsonb_build_object('erro', 'WhatsApp ou PIN errado.');
  end if;
  update braseiro_entregadores set token = v_token, tentativas = 0, travado_ate = null where id = e.id;
  return jsonb_build_object('token', v_token, 'nome', e.nome, 'status', e.status);
end $$;

-- p: { token } -> { eu, retirada, minha (corrida em andamento), abertas, propostas }
create or replace function public.braseiro_motoboy_entregas(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare e deusede.braseiro_entregadores := deusede.braseiro_motoboy(p, false); d deusede.braseiro_pedidos;
begin
  select * into d from braseiro_pedidos where entregador_id = e.id and status = 'em_entrega';
  return jsonb_build_object(
    'eu', jsonb_build_object('nome', e.nome, 'placa', e.placa, 'status', e.status),
    'retirada', deusede.braseiro_retirada(),
    'minha', case when d.id is not null then deusede.braseiro_pedido_motoboy(d, true) end,
    'abertas', case when e.status = 'aprovado' and d.id is null then coalesce((
        select jsonb_agg(deusede.braseiro_pedido_motoboy(x, false) || jsonb_build_object(
                 'minha_proposta', (select jsonb_build_object('valor', pr.valor, 'horario', pr.horario, 'status', pr.status)
                                      from braseiro_propostas pr where pr.pedido_id = x.id and pr.entregador_id = e.id))
               order by x.aceito_em)
          from braseiro_pedidos x where x.status = 'aceito' and x.entregador_id is null), '[]'::jsonb) else '[]'::jsonb end,
    'feitas_hoje', (select count(*) from braseiro_pedidos x where x.entregador_id = e.id and x.status = 'entregue' and x.entregue_em::date = deusede.data_brasil(now())),
    'ganho_hoje', (select coalesce(sum(x.taxa_motoboy), 0) from braseiro_pedidos x where x.entregador_id = e.id and x.status = 'entregue' and x.entregue_em::date = deusede.data_brasil(now())));
end $$;

-- p: { token, pedido_id } -> pega a corrida pela taxa fixa (o primeiro que aceitar)
create or replace function public.braseiro_motoboy_aceitar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare e deusede.braseiro_entregadores := deusede.braseiro_motoboy(p); d deusede.braseiro_pedidos;
begin
  if exists (select 1 from braseiro_pedidos where entregador_id = e.id and status = 'em_entrega') then raise exception 'Termine a sua corrida antes de pegar outra.'; end if;
  select * into d from braseiro_pedidos where id = deusede.uid(p, 'pedido_id') for update;
  if d.id is null then raise exception 'Corrida não encontrada.'; end if;
  if d.status <> 'aceito' or d.entregador_id is not null then raise exception 'Esta corrida já foi pega por outro motoboy.'; end if;
  update braseiro_pedidos set entregador_id = e.id, status = 'em_entrega', saiu_em = now(),
      taxa_motoboy = coalesce(taxa_motoboy, (select c.taxa_motoboy from braseiro_entrega_config c where c.id = 1))
   where id = d.id returning * into d;
  update braseiro_propostas set status = 'recusada' where pedido_id = d.id and status = 'aberta';
  return deusede.braseiro_pedido_motoboy(d, true);
end $$;

-- p: { token, pedido_id, valor, horario } -> proposta (o Braseiro escolhe)
create or replace function public.braseiro_motoboy_propor(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare e deusede.braseiro_entregadores := deusede.braseiro_motoboy(p); d deusede.braseiro_pedidos; v_valor numeric := round(deusede.num(p, 'valor'), 2);
begin
  select * into d from braseiro_pedidos where id = deusede.uid(p, 'pedido_id');
  if d.id is null or d.status <> 'aceito' or d.entregador_id is not null then raise exception 'Esta corrida não está mais aberta.'; end if;
  if v_valor is null or v_valor < 0 or v_valor > 1000 then raise exception 'Informe o valor que você quer pela corrida.'; end if;
  insert into braseiro_propostas (pedido_id, entregador_id, valor, horario)
  values (d.id, e.id, v_valor, left(btrim(coalesce(deusede.txt(p, 'horario'), '')), 60))
  on conflict (pedido_id, entregador_id) do update set valor = excluded.valor, horario = excluded.horario, status = 'aberta', criado_em = now();
  return jsonb_build_object('ok', true);
end $$;

-- p: { token, pedido_id, recebido_forma? } -> entregue (libera o motoboy)
create or replace function public.braseiro_motoboy_finalizar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare e deusede.braseiro_entregadores := deusede.braseiro_motoboy(p, false); d deusede.braseiro_pedidos; v_forma text := deusede.txt(p, 'recebido_forma');
begin
  select * into d from braseiro_pedidos where id = deusede.uid(p, 'pedido_id') and entregador_id = e.id for update;
  if d.id is null then raise exception 'Corrida não encontrada.'; end if;
  if d.status = 'entregue' then return jsonb_build_object('ok', true); end if;
  if d.status <> 'em_entrega' then raise exception 'Esta corrida não está em entrega.'; end if;
  if d.pagamento = 'entrega' and coalesce(v_forma, '') not in ('pix', 'dinheiro', 'debito', 'credito') then raise exception 'Confirme como o cliente pagou.'; end if;
  update braseiro_pedidos set status = 'entregue', entregue_em = now(),
      recebido_forma = case when d.pagamento = 'entrega' then v_forma else 'antecipado' end,
      pago = true
   where id = d.id;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- ADM (dentro do app, com login)
-- =====================================================================
create or replace function deusede.braseiro_entregas_painel(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(deusede.num(p, 'dias'), 1)::int, 1), 90);
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê as entregas do Braseiro.'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) from braseiro_entrega_config c where c.id = 1),
    'pedidos', coalesce((
      select jsonb_agg(to_jsonb(d) - 'token' - 'chave_idempotencia' || jsonb_build_object(
          'entregador', (select jsonb_build_object('nome', e.nome, 'placa', e.placa, 'whatsapp', e.whatsapp) from braseiro_entregadores e where e.id = d.entregador_id),
          'propostas', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'valor', pr.valor, 'horario', pr.horario, 'status', pr.status, 'criado_em', pr.criado_em,
                                    'entregador', e.nome, 'placa', e.placa, 'livre', not exists (select 1 from braseiro_pedidos o where o.entregador_id = e.id and o.status = 'em_entrega'))
                                    order by pr.valor, pr.criado_em)
                                  from braseiro_propostas pr join braseiro_entregadores e on e.id = pr.entregador_id where pr.pedido_id = d.id), '[]'::jsonb))
        order by d.criado_em desc)
        from braseiro_pedidos d
       where d.status in ('recebido', 'aceito', 'em_entrega') or d.criado_em >= now() - make_interval(days => v_dias)), '[]'::jsonb),
    'entregadores', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'whatsapp', e.whatsapp, 'placa', e.placa, 'status', e.status, 'criado_em', e.criado_em,
          'em_corrida', exists (select 1 from braseiro_pedidos o where o.entregador_id = e.id and o.status = 'em_entrega'),
          'entregas', (select count(*) from braseiro_pedidos o where o.entregador_id = e.id and o.status = 'entregue'),
          'a_receber_hoje', (select coalesce(sum(o.taxa_motoboy), 0) from braseiro_pedidos o where o.entregador_id = e.id and o.status = 'entregue' and o.entregue_em::date = deusede.data_brasil(now())))
        order by case e.status when 'pendente' then 0 when 'aprovado' then 1 else 2 end, lower(e.nome))
        from braseiro_entregadores e), '[]'::jsonb));
end $$;

-- p: { aceitando?, retirada_endereco?, retirada_lat?, retirada_lng?, taxa_cliente?, taxa_motoboy?, acrescimo_debito_pct?, acrescimo_credito_pct? }
create or replace function deusede.braseiro_entregas_salvar_config(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare c deusede.braseiro_entrega_config;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda as entregas do Braseiro.'; end if;
  update braseiro_entrega_config set
    aceitando = coalesce((p ->> 'aceitando')::boolean, aceitando),
    retirada_endereco = coalesce(left(btrim(p ->> 'retirada_endereco'), 200), retirada_endereco),
    retirada_lat = case when p ? 'retirada_lat' then deusede.num(p, 'retirada_lat') else retirada_lat end,
    retirada_lng = case when p ? 'retirada_lng' then deusede.num(p, 'retirada_lng') else retirada_lng end,
    taxa_cliente = coalesce(deusede.num(p, 'taxa_cliente'), taxa_cliente),
    taxa_motoboy = coalesce(deusede.num(p, 'taxa_motoboy'), taxa_motoboy),
    acrescimo_debito_pct = coalesce(deusede.num(p, 'acrescimo_debito_pct'), acrescimo_debito_pct),
    acrescimo_credito_pct = coalesce(deusede.num(p, 'acrescimo_credito_pct'), acrescimo_credito_pct),
    atualizado_em = now()
   where id = 1 returning * into c;
  return to_jsonb(c);
end $$;

-- p: { id, acao: aceitar|recusar|cancelar|confirmar_pix, taxa_motoboy?, motivo? }
create or replace function deusede.braseiro_entregas_pedido(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare d deusede.braseiro_pedidos; v_acao text := deusede.txt(p, 'acao');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador mexe nos pedidos do Braseiro.'; end if;
  select * into d from braseiro_pedidos where id = deusede.uid(p, 'id') for update;
  if d.id is null then raise exception 'Pedido não encontrado.'; end if;
  if v_acao = 'confirmar_pix' then
    update braseiro_pedidos set pago = true where id = d.id;
  elsif v_acao = 'aceitar' then
    if d.status <> 'recebido' then raise exception 'Este pedido já foi respondido.'; end if;
    if d.pagamento = 'antecipado' and not d.pago then raise exception 'Confirme que o PIX caiu antes de aceitar.'; end if;
    update braseiro_pedidos set status = 'aceito', aceito_em = now(),
        taxa_motoboy = coalesce(deusede.num(p, 'taxa_motoboy'), (select c.taxa_motoboy from braseiro_entrega_config c where c.id = 1))
     where id = d.id;
  elsif v_acao in ('recusar', 'cancelar') then
    if d.status in ('entregue', 'recusado', 'cancelado') then raise exception 'Este pedido já foi encerrado.'; end if;
    if length(btrim(coalesce(deusede.txt(p, 'motivo'), ''))) < 3 then raise exception 'Escreva o motivo (o cliente vê).'; end if;
    update braseiro_pedidos set status = case when v_acao = 'recusar' and d.status = 'recebido' then 'recusado' else 'cancelado' end,
        motivo = left(btrim(deusede.txt(p, 'motivo')), 200)
     where id = d.id;
  elsif v_acao = 'devolver' then
    -- motoboy não pôde ir: a corrida volta para a lista
    if d.status <> 'em_entrega' then raise exception 'Este pedido não está em entrega.'; end if;
    update braseiro_pedidos set status = 'aceito', entregador_id = null, saiu_em = null where id = d.id;
  else
    raise exception 'Ação inválida.';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- p: { proposta_id } -> a corrida vai para quem propôs, pelo valor e horário propostos
create or replace function deusede.braseiro_entregas_escolher_proposta(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare pr deusede.braseiro_propostas; d deusede.braseiro_pedidos;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador escolhe a proposta.'; end if;
  select * into pr from braseiro_propostas where id = deusede.uid(p, 'proposta_id') for update;
  if pr.id is null then raise exception 'Proposta não encontrada.'; end if;
  select * into d from braseiro_pedidos where id = pr.pedido_id for update;
  if d.status <> 'aceito' or d.entregador_id is not null then raise exception 'Esta corrida já tem motoboy.'; end if;
  if not exists (select 1 from braseiro_entregadores where id = pr.entregador_id and status = 'aprovado') then raise exception 'Este motoboy não está aprovado.'; end if;
  if exists (select 1 from braseiro_pedidos where entregador_id = pr.entregador_id and status = 'em_entrega') then raise exception 'Este motoboy está em outra corrida agora.'; end if;
  update braseiro_pedidos set entregador_id = pr.entregador_id, status = 'em_entrega', saiu_em = now(), taxa_motoboy = pr.valor,
      horario_combinado = nullif(pr.horario, '')
   where id = d.id;
  update braseiro_propostas set status = case when id = pr.id then 'aceita' else 'recusada' end where pedido_id = d.id;
  return jsonb_build_object('ok', true);
end $$;

-- p: { id, status: aprovado|bloqueado|pendente }
create or replace function deusede.braseiro_entregas_motoboy(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_status text := deusede.txt(p, 'status');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador aprova motoboys.'; end if;
  if v_status not in ('aprovado', 'bloqueado', 'pendente') then raise exception 'Situação inválida.'; end if;
  update braseiro_entregadores set status = v_status, token = case when v_status = 'bloqueado' then null else token end where id = deusede.uid(p, 'id');
  if not found then raise exception 'Motoboy não encontrado.'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- permissões
revoke all on function public.braseiro_pedido_cardapio(jsonb), public.braseiro_pedido_criar(jsonb), public.braseiro_pedido_acompanhar(jsonb),
  public.braseiro_motoboy_cadastrar(jsonb), public.braseiro_motoboy_entrar(jsonb), public.braseiro_motoboy_entregas(jsonb),
  public.braseiro_motoboy_aceitar(jsonb), public.braseiro_motoboy_propor(jsonb), public.braseiro_motoboy_finalizar(jsonb) from public;
grant execute on function public.braseiro_pedido_cardapio(jsonb), public.braseiro_pedido_criar(jsonb), public.braseiro_pedido_acompanhar(jsonb),
  public.braseiro_motoboy_cadastrar(jsonb), public.braseiro_motoboy_entrar(jsonb), public.braseiro_motoboy_entregas(jsonb),
  public.braseiro_motoboy_aceitar(jsonb), public.braseiro_motoboy_propor(jsonb), public.braseiro_motoboy_finalizar(jsonb) to anon, authenticated;
revoke all on function deusede.braseiro_entregas_painel(jsonb), deusede.braseiro_entregas_salvar_config(jsonb), deusede.braseiro_entregas_pedido(jsonb),
  deusede.braseiro_entregas_escolher_proposta(jsonb), deusede.braseiro_entregas_motoboy(jsonb) from anon, public;
grant execute on function deusede.braseiro_entregas_painel(jsonb), deusede.braseiro_entregas_salvar_config(jsonb), deusede.braseiro_entregas_pedido(jsonb),
  deusede.braseiro_entregas_escolher_proposta(jsonb), deusede.braseiro_entregas_motoboy(jsonb) to authenticated;
-- ajudas internas: ninguém chama de fora
revoke all on function deusede.braseiro_motoboy(jsonb, boolean), deusede.braseiro_pedido_motoboy(deusede.braseiro_pedidos, boolean), deusede.braseiro_retirada(),
  deusede.braseiro_pin_hash(text, text), deusede.braseiro_so_digitos(text) from anon, authenticated, public;

-- Datas no horário de Brasília (ver 0012)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('deusede', 'public') and p.prokind = 'f' and p.proname like 'braseiro%'
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c ilike 'timezone=%')
  loop
    execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo');
  end loop;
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
