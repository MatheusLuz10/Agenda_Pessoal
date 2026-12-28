-- =====================================================================
-- 0114: AGENDAR PEDIDO PELO SITE, COM PIX PAGO ANTES.
-- (Feita como 0107 e depois 0112; renumerada para 0114 porque na nuvem a
-- 0112 já é a contexto_ia. Na nuvem foi gravada como
-- deusede_0113_site_agendar_pedido_pix, aplicada em 28/12.)
--
-- Pedido do dono: o cliente pode AGENDAR o pedido (dia e horário), mas só
-- pagando antes no Pix. O site mostra o QR Code e o "copia e cola" do Pix
-- com o valor certo, o cliente paga no banco dele e ANEXA O COMPROVANTE.
-- O administrador confere e ACEITA ou RECUSA o pedido no PDV.
--
--   - Dono liga em ADM → Site → "Agendar pedido com Pix" e cadastra a
--     CHAVE PIX, o nome e a cidade de quem recebe (o banco não tinha isso).
--   - Horários: das 18h às 22h30, de 30 em 30 minutos (o horário de
--     entrega do site), de hoje até N dias à frente (padrão 7), com
--     antecedência mínima (padrão 60 minutos).
--   - Pagamento é sempre Pix. Entrega agendada precisa da localização
--     (o valor do Pix já leva a taxa certa).
--   - O pedido agendado só "toca" no PDV depois que o comprovante chega.
--   - Só o administrador aceita ou recusa pedido agendado. Aceitar pede o
--     comprovante. Recusar pede o motivo. A devolução do Pix é feita pelo
--     dono, no banco, fora do app.
--   - Motoboy só vê o pedido agendado 1 hora antes do horário.
--   - Comprovante numa pasta PRIVADA do Storage ("deusede-comprovantes"):
--     o cliente só grava no lugar que o próprio pedido reservou (2 horas);
--     só quem usa o PDV vê.
--
-- NOVO: tabela site_pix (1 linha); colunas novas em site_pedidos;
--   públicas deusede_site_agendamento, deusede_site_agendar_pedido,
--   deusede_site_comprovante_vaga, deusede_site_comprovante_confirmar;
--   ADM: site_pix_config, site_pix_salvar.
-- MUDA (só acrescenta): deusede_site_pedido_situacao, site_pedidos_listar,
--   site_pedido_status, deusede_motoboy_painel, deusede_motoboy_pegar.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pedidos já feitos.
-- Rodar depois da 0111. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_pix (
  id int primary key default 1 check (id = 1),
  -- agendamento ligado no site?
  agendar boolean not null default false,
  -- chave Pix de quem recebe (vai dentro do QR Code)
  chave_tipo text not null default 'aleatoria' check (chave_tipo in ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria')),
  chave text not null default '',
  nome text not null default '',
  cidade text not null default '',
  -- até quantos dias à frente o cliente pode agendar (0 = só hoje)
  dias int not null default 7 check (dias between 0 and 30),
  -- antecedência mínima, em minutos
  antecedencia_min int not null default 60 check (antecedencia_min between 0 and 1440),
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
insert into deusede.site_pix (id) values (1) on conflict (id) do nothing;
alter table deusede.site_pix enable row level security;
revoke all on deusede.site_pix from anon, authenticated;
grant all on deusede.site_pix to service_role;

alter table deusede.site_pedidos add column if not exists agendado_para timestamptz;
alter table deusede.site_pedidos add column if not exists pix_valor numeric(10, 2);
alter table deusede.site_pedidos add column if not exists comprovante text;
alter table deusede.site_pedidos add column if not exists comprovante_em timestamptz;
alter table deusede.site_pedidos add column if not exists comprovante_vaga text;
alter table deusede.site_pedidos add column if not exists comprovante_vaga_ate timestamptz;
create index if not exists site_pedidos_agendado on deusede.site_pedidos (agendado_para) where agendado_para is not null;

-- ---------- ADM: configuração do agendamento e da chave Pix
create or replace function deusede.site_pix_config(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador vê a chave Pix do site.'; end if;
  return (select to_jsonb(x) from deusede.site_pix x where x.id = 1);
end $$;

-- p: { agendar, chave_tipo, chave, nome, cidade, dias, antecedencia_min, quem }
create or replace function deusede.site_pix_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_tipo text := coalesce(nullif(p ->> 'chave_tipo', ''), 'aleatoria');
  v_chave text := btrim(coalesce(p ->> 'chave', ''));
  v_dig text;
  v_nome text := left(btrim(coalesce(p ->> 'nome', '')), 60);
  v_cidade text := left(btrim(coalesce(p ->> 'cidade', '')), 40);
  v_dias int := coalesce(nullif(p ->> 'dias', '')::int, 7);
  v_ant int := coalesce(nullif(p ->> 'antecedencia_min', '')::int, 60);
  v_ligar boolean := coalesce((p ->> 'agendar')::boolean, false);
begin
  if not deusede.pode_editar() then raise exception 'Só administrador muda o agendamento e a chave Pix.'; end if;
  if v_tipo not in ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria') then raise exception 'Tipo de chave Pix inválido.'; end if;
  v_dig := regexp_replace(v_chave, '\D', '', 'g');
  if v_chave <> '' then
    if v_tipo = 'cpf' then
      if length(v_dig) <> 11 then raise exception 'CPF da chave Pix precisa ter 11 números.'; end if;
      v_chave := v_dig;
    elsif v_tipo = 'cnpj' then
      if length(v_dig) <> 14 then raise exception 'CNPJ da chave Pix precisa ter 14 números.'; end if;
      v_chave := v_dig;
    elsif v_tipo = 'telefone' then
      if v_dig like '55%' and length(v_dig) in (12, 13) then v_dig := substr(v_dig, 3); end if;
      if length(v_dig) not in (10, 11) then raise exception 'Telefone da chave Pix: coloque o DDD e o número.'; end if;
      v_chave := '+55' || v_dig;
    elsif v_tipo = 'email' then
      v_chave := lower(v_chave);
      if v_chave !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_chave) > 77 then raise exception 'E-mail da chave Pix inválido.'; end if;
    else
      v_chave := lower(v_chave);
      if v_chave !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Chave aleatória inválida: copie do app do banco, com os tracinhos.';
      end if;
    end if;
  end if;
  if v_dias not between 0 and 30 then raise exception 'Dias para agendar: de 0 a 30.'; end if;
  if v_ant not between 0 and 1440 then raise exception 'Antecedência: de 0 a 1440 minutos.'; end if;
  if v_ligar and (v_chave = '' or length(v_nome) < 2 or length(v_cidade) < 2) then
    raise exception 'Para ligar o agendamento, cadastre a chave Pix, o nome e a cidade de quem recebe.';
  end if;
  update deusede.site_pix set
    agendar = v_ligar, chave_tipo = v_tipo, chave = v_chave, nome = v_nome, cidade = v_cidade,
    dias = v_dias, antecedencia_min = v_ant,
    atualizado_em = now(), atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
  where id = 1;
  return deusede.site_pix_config('{}');
end $$;
revoke all on function deusede.site_pix_config(jsonb), deusede.site_pix_salvar(jsonb) from public, anon;
grant execute on function deusede.site_pix_config(jsonb), deusede.site_pix_salvar(jsonb) to authenticated;

-- ---------- público: o site sabe se dá para agendar (e a chave para o QR Code)
create or replace function public.deusede_site_agendamento()
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case
    when coalesce(s.publicado, false) and coalesce(e.pedido_app, false) and x.agendar and x.chave <> '' then
      jsonb_build_object('ativo', true, 'chave', x.chave, 'nome', x.nome, 'cidade', x.cidade,
                         'dias', x.dias, 'antecedencia_min', x.antecedencia_min, 'inicio', 18, 'fim', 23)
    else jsonb_build_object('ativo', false) end
  from deusede.site_pix x
  cross join deusede.site_info s
  cross join deusede.site_entrega e
  where x.id = 1 and s.id = 1 and e.id = 1
$$;
revoke all on function public.deusede_site_agendamento() from public;
grant execute on function public.deusede_site_agendamento() to anon, authenticated;

-- ---------- público: agendar o pedido (o mesmo pedido do site + dia/horário + Pix)
-- p: o mesmo de deusede_site_enviar_pedido + { agendado_para: "2026-12-24T19:30:00-03:00" }
create or replace function public.deusede_site_agendar_pedido(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  x deusede.site_pix;
  v_ag timestamptz;
  v_loc timestamp;
  v_hoje date := (now() at time zone 'America/Belem')::date;
  r jsonb;
  v deusede.site_pedidos;
  v_vaga text;
begin
  select * into x from deusede.site_pix where id = 1;
  if not coalesce(x.agendar, false) or coalesce(x.chave, '') = '' then
    raise exception 'Agendamento desligado no momento. Chame no WhatsApp.';
  end if;
  begin
    v_ag := nullif(p ->> 'agendado_para', '')::timestamptz;
  exception when others then
    raise exception 'Escolha o dia e o horário de novo.';
  end;
  if v_ag is null then raise exception 'Escolha o dia e o horário.'; end if;
  v_loc := v_ag at time zone 'America/Belem';
  if extract(second from v_loc) <> 0 or extract(minute from v_loc)::int not in (0, 30)
     or extract(hour from v_loc)::int not between 18 and 22 then
    raise exception 'Escolha um horário entre 18h e 22h30.';
  end if;
  if v_ag < now() + make_interval(mins => x.antecedencia_min) then
    raise exception 'Escolha um horário com pelo menos % minutos de antecedência.', x.antecedencia_min;
  end if;
  if v_loc::date > v_hoje + x.dias then
    raise exception 'Dá para agendar até % dia(s) à frente.', x.dias;
  end if;
  if coalesce(p ->> 'tipo', '') = 'entrega' and (nullif(p ->> 'lat', '') is null or nullif(p ->> 'lng', '') is null) then
    raise exception 'Para agendar entrega, toque em "Usar minha localização": o Pix já vai com a taxa certa.';
  end if;

  -- o pedido de sempre (confere preço, itens, área de entrega, trava contra robô)
  r := public.deusede_site_enviar_pedido(p || jsonb_build_object('forma_pagamento', 'pix', 'troco_para', null));

  v_vaga := 'pedido-' || (r ->> 'id') || '/' || replace(gen_random_uuid()::text, '-', '');
  update deusede.site_pedidos set
    agendado_para = v_ag,
    pix_valor = round(subtotal + coalesce(taxa_entrega, 0), 2),
    comprovante_vaga = v_vaga,
    comprovante_vaga_ate = now() + interval '2 hours'
  where id = (r ->> 'id')::uuid
  returning * into v;

  return r || jsonb_build_object('agendado_para', v.agendado_para, 'pix_valor', v.pix_valor,
    'txid', 'DEUSEDE' || v.numero, 'comprovante_caminho', v_vaga);
end $$;
revoke all on function public.deusede_site_agendar_pedido(jsonb) from public;
grant execute on function public.deusede_site_agendar_pedido(jsonb) to anon, authenticated;

-- ---------- público: comprovante (reservar lugar → enviar ao Storage → confirmar)
-- reservar de novo (mandar outro comprovante, enquanto a loja não aceitou)
create or replace function public.deusede_site_comprovante_vaga(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v deusede.site_pedidos; v_vaga text;
begin
  select * into v from deusede.site_pedidos where id = p_id for update;
  if not found or v.agendado_para is null then raise exception 'Pedido agendado não encontrado.'; end if;
  if v.status <> 'novo' then raise exception 'A loja já respondeu este pedido.'; end if;
  if v.criado_em < now() - interval '3 days' then raise exception 'Pedido antigo. Chame no WhatsApp.'; end if;
  v_vaga := 'pedido-' || v.id || '/' || replace(gen_random_uuid()::text, '-', '');
  update deusede.site_pedidos set comprovante_vaga = v_vaga, comprovante_vaga_ate = now() + interval '2 hours' where id = v.id;
  return jsonb_build_object('comprovante_caminho', v_vaga);
end $$;

create or replace function public.deusede_site_comprovante_confirmar(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare v deusede.site_pedidos; v_tem boolean;
begin
  select * into v from deusede.site_pedidos where id = p_id for update;
  if not found or v.agendado_para is null then raise exception 'Pedido agendado não encontrado.'; end if;
  if v.status <> 'novo' then raise exception 'A loja já respondeu este pedido.'; end if;
  if v.comprovante_vaga is null then raise exception 'Envie o comprovante de novo.'; end if;
  if to_regclass('storage.objects') is null then
    v_tem := true; -- banco de teste, sem Storage
  else
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)' into v_tem using 'deusede-comprovantes', v.comprovante_vaga;
  end if;
  if not v_tem then raise exception 'O comprovante não chegou. Envie de novo.'; end if;
  update deusede.site_pedidos set comprovante = comprovante_vaga, comprovante_em = now(),
    comprovante_vaga = null, comprovante_vaga_ate = null, atualizado_em = now()
  where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- regra do Storage: o cliente só grava no lugar que o próprio pedido reservou
create or replace function public.deusede_site_comprovante_liberado(p_nome text)
returns boolean language sql stable security definer set search_path = deusede as $$
  select exists (select 1 from deusede.site_pedidos
                  where comprovante_vaga = p_nome and comprovante_vaga_ate > now() and status = 'novo')
$$;
revoke all on function public.deusede_site_comprovante_vaga(uuid), public.deusede_site_comprovante_confirmar(uuid), public.deusede_site_comprovante_liberado(text) from public;
grant execute on function public.deusede_site_comprovante_vaga(uuid), public.deusede_site_comprovante_confirmar(uuid), public.deusede_site_comprovante_liberado(text) to anon, authenticated;

-- ---------- público: acompanhar (igual à 0091 + agendamento e comprovante)
create or replace function public.deusede_site_pedido_situacao(p_id uuid)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object('numero', numero, 'status', status, 'tipo', tipo, 'motivo', motivo, 'atualizado_em', atualizado_em,
                            'agendado_para', agendado_para, 'pix_valor', pix_valor, 'tem_comprovante', comprovante is not null)
    from deusede.site_pedidos
   where id = p_id and (criado_em > now() - interval '3 days' or agendado_para > now() - interval '1 day')
$$;
revoke all on function public.deusede_site_pedido_situacao(uuid) from public;
grant execute on function public.deusede_site_pedido_situacao(uuid) to anon, authenticated;

-- ---------- PDV: lista (igual à 0092; o agendado sem comprovante não conta como "novo")
create or replace function deusede.site_pedidos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 2), 1), 60);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pedidos do site.'; end if;
  return jsonb_build_object(
    'novos', (select count(*) from deusede.site_pedidos where status = 'novo' and (agendado_para is null or comprovante is not null)),
    'pedidos', coalesce((
      select jsonb_agg((to_jsonb(x) - 'comprovante_vaga' - 'comprovante_vaga_ate') || jsonb_build_object('motoboy', mb.nome, 'motoboy_telefone', mb.telefone) order by x.criado_em desc)
        from deusede.site_pedidos x
        left join deusede.motoboys mb on mb.id = x.motoboy_id
       where (coalesce((p ->> 'abertos')::boolean, true) and x.status in ('novo', 'aceito', 'saiu'))
          or (not coalesce((p ->> 'abertos')::boolean, true) and x.criado_em > now() - make_interval(days => v_dias))), '[]'::jsonb));
end $$;
alter function deusede.site_pedidos_listar(jsonb) set timezone to 'America/Sao_Paulo';

-- ---------- PDV: mudar a situação (igual à 0092 + regras do agendado)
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
  -- 0114: pedido agendado (Pix pago antes): só o administrador aceita ou recusa
  if v.agendado_para is not null and v.status = 'novo' and v_novo in ('aceito', 'cancelado') and not deusede.pode_editar() then
    raise exception 'Só o administrador aceita ou recusa pedido agendado.';
  end if;
  if v.agendado_para is not null and v.status = 'novo' and v_novo = 'aceito' and v.comprovante is null then
    raise exception 'Pedido agendado: aceite só depois que o cliente mandar o comprovante do Pix.';
  end if;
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
alter function deusede.site_pedido_status(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.site_pedido_status(jsonb) from public, anon;
grant execute on function deusede.site_pedido_status(jsonb) to authenticated;

-- ---------- motoboy (igual à 0092): o agendado só aparece 1 hora antes do horário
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
        'agendado_para', x.agendado_para,
        'qtd_itens', (select coalesce(sum((i ->> 'quantidade')::int), 0) from jsonb_array_elements(x.itens) i)) order by coalesce(x.agendado_para, x.criado_em))
      from deusede.site_pedidos x where x.status = 'aceito' and x.tipo = 'entrega' and x.motoboy_id is null
        and (x.agendado_para is null or x.agendado_para <= now() + interval '1 hour')), '[]'::jsonb),
    -- as dele, em andamento (com tudo para entregar e cobrar)
    'minhas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'nome', x.nome, 'telefone', x.telefone,
        'endereco', x.endereco, 'referencia', x.referencia, 'lat', x.lat, 'lng', x.lng, 'distancia_km', x.distancia_km,
        'taxa_entrega', x.taxa_entrega, 'subtotal', x.subtotal, 'forma_pagamento', x.forma_pagamento, 'troco_para', x.troco_para,
        'observacao', x.observacao, 'itens', x.itens, 'entregue_em', x.entregue_em,
        'agendado_para', x.agendado_para, 'pago_antes', x.agendado_para is not null) order by x.motoboy_pegou_em)
      from deusede.site_pedidos x where x.motoboy_id = m.id and x.status = 'saiu'), '[]'::jsonb),
    'hoje', jsonb_build_object(
      'entregas', (select count(*) from deusede.site_pedidos x where x.motoboy_id = m.id and x.entregue_em >= date_trunc('day', now())),
      'fretes', (select coalesce(sum(x.taxa_entrega), 0) from deusede.site_pedidos x where x.motoboy_id = m.id and x.entregue_em >= date_trunc('day', now()))));
end $$;
alter function public.deusede_motoboy_painel(uuid) set timezone to 'America/Sao_Paulo';

create or replace function public.deusede_motoboy_pegar(p_acesso uuid, p_pedido uuid)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare m deusede.motoboys; n int;
begin
  m := deusede.motoboy_do_acesso(p_acesso);
  if m.id is null then raise exception 'Link inválido ou motoboy desativado. Fale com a loja.'; end if;
  update deusede.site_pedidos set motoboy_id = m.id, status = 'saiu', motoboy_pegou_em = now(), atualizado_em = now(), atualizado_por = 'Motoboy ' || m.nome
   where id = p_pedido and status = 'aceito' and tipo = 'entrega' and motoboy_id is null
     and (agendado_para is null or agendado_para <= now() + interval '1 hour');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Outro motoboy já pegou essa entrega.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.deusede_motoboy_painel(uuid), public.deusede_motoboy_pegar(uuid, uuid) from public;
grant execute on function public.deusede_motoboy_painel(uuid), public.deusede_motoboy_pegar(uuid, uuid) to anon, authenticated;

-- ---------- Storage: pasta PRIVADA dos comprovantes do Pix
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('deusede-comprovantes', 'deusede-comprovantes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  execute 'drop policy if exists "deusede comprovantes enviar" on storage.objects';
  execute 'drop policy if exists "deusede comprovantes ler" on storage.objects';
  -- cliente: só grava no lugar reservado pelo próprio pedido (não lê, não troca, não apaga)
  execute $p$create policy "deusede comprovantes enviar" on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'deusede-comprovantes' and public.deusede_site_comprovante_liberado(name))$p$;
  -- quem usa o PDV vê o comprovante
  execute $p$create policy "deusede comprovantes ler" on storage.objects for select to authenticated
    using (bucket_id = 'deusede-comprovantes' and deusede.pode_vender())$p$;
end $$;
