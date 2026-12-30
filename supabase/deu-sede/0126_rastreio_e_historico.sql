-- =====================================================================
-- 0126: CÓDIGO DE RASTREIO DO PEDIDO E HISTÓRICO DO CLIENTE.
--
-- Pedido do dono (30/12): não obrigar cadastro. Quem não tem cadastro pede e
-- recebe um código para acompanhar só aquele pedido; quando o PDV conclui
-- (entregue), o código morre. Quem entrou com WhatsApp e senha vê os pedidos
-- anteriores.
--
-- ACRESCENTA (só acrescenta):
--   * colunas em deusede.site_pedidos: rastreio (código sorteado de 8 letras
--     e números; os pedidos antigos ficam sem) e cliente_id;
--   * função pública deusede_site_fazer_pedido (chama a deusede_site_enviar_
--     pedido, que continua igual, e devolve o código);
--   * função pública deusede_site_rastrear (código -> situação do pedido, sem
--     nome, telefone nem endereço);
--   * função pública deusede_site_meus_pedidos (só com a chave de quem entrou).
-- MUDA: deusede_site_pedido_situacao deixa de responder pedido sem cadastro
--   já concluído.
-- NÃO MUDA: preços, estoque, vendas, caixa, pontos nem pedidos já feitos.
-- Pode rodar de novo (idempotente).
-- =====================================================================

alter table deusede.site_pedidos add column if not exists rastreio text;
alter table deusede.site_pedidos alter column rastreio set default deusede.motoboy_gerar_codigo();
alter table deusede.site_pedidos add column if not exists cliente_id uuid references deusede.site_clientes (id);
create unique index if not exists site_pedidos_rastreio on deusede.site_pedidos (rastreio);
create index if not exists site_pedidos_cliente on deusede.site_pedidos (cliente_id, criado_em desc);

create or replace function public.deusede_site_fazer_pedido(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  r jsonb := public.deusede_site_enviar_pedido(p - 'acesso');
  v_cliente uuid;
  v_rastreio text;
begin
  if coalesce(p ->> 'acesso', '') ~ '^[0-9a-f-]{36}$' then
    select id into v_cliente from deusede.site_clientes where acesso = (p ->> 'acesso')::uuid;
  end if;
  update deusede.site_pedidos set cliente_id = v_cliente where id = (r ->> 'id')::uuid returning rastreio into v_rastreio;
  return r || jsonb_build_object('rastreio', v_rastreio, 'com_cadastro', v_cliente is not null);
end $$;
revoke all on function public.deusede_site_fazer_pedido(jsonb) from public;
grant execute on function public.deusede_site_fazer_pedido(jsonb) to anon, authenticated;

-- entregue pelo PDV = o código não vale mais; cancelado ainda mostra o motivo por 1 dia
create or replace function public.deusede_site_rastrear(p_codigo text)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object('numero', x.numero, 'status', x.status, 'tipo', x.tipo, 'motivo', x.motivo, 'criado_em', x.criado_em,
           'agendado_para', x.agendado_para, 'entregue_em', x.entregue_em, 'subtotal', x.subtotal, 'taxa_entrega', x.taxa_entrega,
           'itens', (select coalesce(jsonb_agg(jsonb_build_object('nome', i ->> 'nome', 'quantidade', i -> 'quantidade', 'embalagem', i ->> 'embalagem')), '[]'::jsonb) from jsonb_array_elements(x.itens) i))
    from deusede.site_pedidos x, (select regexp_replace(upper(coalesce(p_codigo, '')), '[^A-Z0-9]', '', 'g') c) k
   where length(k.c) = 8 and x.rastreio = left(k.c, 4) || '-' || right(k.c, 4)
     and x.status <> 'concluido'
     and (x.status <> 'cancelado' or x.atualizado_em > now() - interval '1 day')
     and (x.criado_em > now() - interval '3 days' or x.agendado_para > now() - interval '1 day')
$$;
revoke all on function public.deusede_site_rastrear(text) from public;
grant execute on function public.deusede_site_rastrear(text) to anon, authenticated;

create or replace function public.deusede_site_meus_pedidos(p_acesso uuid)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_cliente uuid;
begin
  select id into v_cliente from deusede.site_clientes where acesso = p_acesso;
  if v_cliente is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'pedidos', coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'criado_em', x.criado_em, 'status', x.status, 'tipo', x.tipo, 'motivo', x.motivo,
        'agendado_para', x.agendado_para, 'entregue_em', x.entregue_em, 'subtotal', x.subtotal, 'taxa_entrega', x.taxa_entrega,
        'itens', (select coalesce(jsonb_agg(jsonb_build_object('nome', i ->> 'nome', 'quantidade', i -> 'quantidade', 'embalagem', i ->> 'embalagem')), '[]'::jsonb) from jsonb_array_elements(x.itens) i))
      order by x.criado_em desc)
    from (select * from deusede.site_pedidos where cliente_id = v_cliente order by criado_em desc limit 50) x), '[]'::jsonb));
end $$;
revoke all on function public.deusede_site_meus_pedidos(uuid) from public;
grant execute on function public.deusede_site_meus_pedidos(uuid) to anon, authenticated;

-- igual à 0117, mas o pedido sem cadastro some quando o PDV conclui
create or replace function public.deusede_site_pedido_situacao(p_id uuid)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object('numero', numero, 'status', status, 'tipo', tipo, 'motivo', motivo, 'atualizado_em', atualizado_em,
                            'agendado_para', agendado_para, 'pix_valor', pix_valor, 'tem_comprovante', comprovante is not null,
                            'entregue_em', entregue_em, 'motoboy_pegou', motoboy_id is not null)
    from deusede.site_pedidos
   where id = p_id and (criado_em > now() - interval '3 days' or agendado_para > now() - interval '1 day')
     and not (status = 'concluido' and cliente_id is null and rastreio is not null)
$$;
revoke all on function public.deusede_site_pedido_situacao(uuid) from public;
grant execute on function public.deusede_site_pedido_situacao(uuid) to anon, authenticated;
