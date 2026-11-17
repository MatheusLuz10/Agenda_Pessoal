-- =====================================================================
-- DEU SEDE! — Migração 0040: EDITAR OS PRODUTOS DE UM PEDIDO já feito.
--
-- Depois de "Realizar pedido" (e até depois de enviar ao fornecedor), dá
-- para acrescentar produtos, tirar produtos e mudar quantidade e valor,
-- enquanto nada do pedido foi recebido. Concluído, cancelado ou com
-- recebimento: não muda mais (faça outro pedido).
--
-- O que acontece junto:
--   * o histórico do pedido registra o que entrou, saiu e mudou, com o
--     total antes e depois;
--   * Contas a pagar acompanha o novo total:
--       - pago à vista: a conta antiga é cancelada (o valor volta para o
--         caixa) e uma nova, paga à vista com o valor novo, entra no lugar;
--         no caixa fica só a diferença;
--       - parcelado sem nenhuma parcela paga: as parcelas são refeitas com
--         o valor novo (mesmas datas);
--       - parcelado com parcela já paga: a conta não muda sozinha (o
--         resultado avisa para ajustar em Contas a pagar).
--
-- p: { id, itens: [{ id? (item que já está no pedido) | produto_id (novo),
--      quantidade_embalagens, preco_embalagem, tipo_embalagem?,
--      unidades_por_embalagem?, observacoes? }] }
-- Item do pedido que não vier na lista sai do pedido.
-- Devolve: { pedido, mudou, total_antes, total_depois, conta: {...} | null }
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- Até onde os produtos de um pedido podem mudar (sem contar recebimento).
create or replace function deusede.pedido_aceita_edicao_itens(status text)
returns boolean language sql immutable as $$
  select status in ('em_elaboracao', 'aguardando_aprovacao', 'aprovado', 'enviado', 'confirmado', 'em_transporte')
$$;

-- A trava dos itens deixa passar só a edição feita por editar_itens_pedido.
create or replace function deusede.tg_pedido_itens_trava()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_status text;
begin
  if tg_op = 'DELETE'
     and current_setting('deusede.removendo_compra_avulsa', true) = old.pedido_id::text then
    return old;
  end if;
  if tg_op = 'UPDATE' and new.pedido_id <> old.pedido_id then
    raise exception 'Um item não pode mudar de pedido.';
  end if;
  if current_setting('deusede.editando_itens_pedido', true) = coalesce(new.pedido_id, old.pedido_id)::text then
    return coalesce(new, old);
  end if;
  select status into v_status from deusede.pedidos where id = coalesce(new.pedido_id, old.pedido_id);
  if v_status is not null and not deusede.pedido_editavel(v_status) then
    raise exception 'Pedido já aprovado: os itens não podem mais ser alterados.';
  end if;
  return coalesce(new, old);
end $$;

-- "R$ 1.234,50" para os textos do histórico
create or replace function deusede.texto_moeda(v numeric)
returns text language sql immutable as $$
  -- "," e "." no formato são fixos (não dependem do idioma do servidor)
  select 'R$ ' || replace(replace(replace(to_char(round(coalesce(v, 0), 2), 'FM999,999,990.00'), ',', '#'), '.', ','), '#', '.')
$$;

create or replace function deusede.editar_itens_pedido(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_ped deusede.pedidos;
  v_num text;
  v_antes numeric;
  v_depois numeric;
  it jsonb;
  v_item deusede.pedido_itens;
  v_prod deusede.produtos;
  v_qtd numeric;
  v_preco numeric;
  v_tipo text;
  v_unid int;
  v_manter uuid[] := '{}';
  v_entrou text[] := '{}';
  v_saiu text[] := '{}';
  v_mudou text[] := '{}';
  v_conta deusede.contas_pagar;
  v_n int;
  v_pagas int;
  v_primeiro date;
  v_base numeric;
  v_nova jsonb;
  v_fin jsonb;
  v_restricao text;
begin
  perform deusede.exigir_pedido();
  select * into v_ped from deusede.pedidos where id = v_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  v_num := deusede.formatar_numero('PED', v_ped.numero);
  if v_ped.status in ('recebido', 'cancelado') then
    raise exception 'Pedido % está %: os produtos não mudam mais.', v_num, case v_ped.status when 'recebido' then 'concluído' else 'cancelado' end;
  end if;
  if not deusede.pedido_aceita_edicao_itens(v_ped.status)
     or exists (select 1 from deusede.recebimentos where pedido_id = v_id and cancelado_em is null) then
    raise exception 'Pedido % já tem recebimento: os produtos não mudam mais. Faça outro pedido para o que faltar.', v_num;
  end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'O pedido precisa ter ao menos um produto. Para desistir de tudo, cancele o pedido.';
  end if;

  select valor_total into v_antes from deusede.vw_pedidos where id = v_id;
  perform set_config('deusede.editando_itens_pedido', v_id::text, true);

  -- 1) itens que continuam: quantidade e valor
  for it in select x from jsonb_array_elements(p -> 'itens') x where deusede.uid(x, 'id') is not null loop
    select * into v_item from deusede.pedido_itens where id = deusede.uid(it, 'id') and pedido_id = v_id;
    if not found then raise exception 'Um dos produtos não é deste pedido. Abra o pedido de novo.'; end if;
    if v_item.id = any(v_manter) then raise exception '"%" apareceu duas vezes.', v_item.produto_nome; end if;
    v_qtd := deusede.num(it, 'quantidade_embalagens');
    v_preco := coalesce(deusede.num(it, 'preco_embalagem'), v_item.preco_embalagem);
    if v_qtd is null or v_qtd <= 0 then raise exception 'Informe a quantidade de "%".', v_item.produto_nome; end if;
    if v_preco < 0 then raise exception 'Valor inválido em "%".', v_item.produto_nome; end if;
    v_manter := v_manter || v_item.id;
    if v_qtd <> v_item.quantidade_embalagens or round(v_preco, 2) <> v_item.preco_embalagem then
      update deusede.pedido_itens set
        quantidade_embalagens = v_qtd,
        preco_embalagem = round(v_preco, 2),
        desconto_valor = least(desconto_valor, round(v_qtd * round(v_preco, 2), 2)),
        updated_at = now()
      where id = v_item.id;
      v_mudou := v_mudou || (v_item.produto_nome || ': ' ||
        case when v_qtd <> v_item.quantidade_embalagens then trim_scale(v_item.quantidade_embalagens)::text || ' → ' || trim_scale(v_qtd)::text else '' end ||
        case when v_qtd <> v_item.quantidade_embalagens and round(v_preco, 2) <> v_item.preco_embalagem then ', ' else '' end ||
        case when round(v_preco, 2) <> v_item.preco_embalagem then deusede.texto_moeda(v_item.preco_embalagem) || ' → ' || deusede.texto_moeda(v_preco) else '' end);
    end if;
  end loop;

  -- 2) itens que saíram
  for v_item in select * from deusede.pedido_itens where pedido_id = v_id and not (id = any(v_manter)) order by lower(produto_nome) loop
    if exists (select 1 from deusede.recebimento_itens where pedido_item_id = v_item.id)
       or exists (select 1 from deusede.historico_precos where pedido_item_id = v_item.id) then
      raise exception '"%" já tem registro de recebimento e não pode sair do pedido. Mude só a quantidade.', v_item.produto_nome;
    end if;
    delete from deusede.pedido_itens where id = v_item.id;
    v_saiu := v_saiu || (trim_scale(v_item.quantidade_embalagens)::text || ' × ' || v_item.produto_nome);
  end loop;

  -- 3) produtos novos
  for it in select x from jsonb_array_elements(p -> 'itens') x where deusede.uid(x, 'id') is null loop
    select * into v_prod from deusede.produtos where id = deusede.uid(it, 'produto_id');
    if v_prod.id is null then raise exception 'Produto não encontrado.'; end if;
    v_qtd := deusede.num(it, 'quantidade_embalagens');
    v_preco := deusede.num(it, 'preco_embalagem');
    if v_qtd is null or v_qtd <= 0 then raise exception 'Informe a quantidade de "%".', v_prod.nome; end if;
    if v_preco is null or v_preco < 0 then raise exception 'Informe o valor de "%".', v_prod.nome; end if;
    v_tipo := coalesce(deusede.txt(it, 'tipo_embalagem'), v_prod.tipo_embalagem);
    v_unid := coalesce(deusede.num(it, 'unidades_por_embalagem')::int, v_prod.unidades_por_embalagem);
    if exists (select 1 from deusede.pedido_itens where pedido_id = v_id and produto_id = v_prod.id
                and tipo_embalagem = v_tipo and unidades_por_embalagem = v_unid) then
      raise exception '"%" já está no pedido: mude a quantidade dele.', v_prod.nome;
    end if;
    insert into deusede.pedido_itens (
      pedido_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem,
      quantidade_embalagens, preco_embalagem, desconto_valor, observacoes
    ) values (v_id, v_prod.id, v_prod.nome, v_tipo, v_unid, v_qtd, round(v_preco, 2), 0, deusede.txt(it, 'observacoes'));
    v_entrou := v_entrou || (trim_scale(v_qtd)::text || ' × ' || v_prod.nome);
  end loop;

  perform set_config('deusede.editando_itens_pedido', '', true);
  select valor_total into v_depois from deusede.vw_pedidos where id = v_id;

  if cardinality(v_entrou) + cardinality(v_saiu) + cardinality(v_mudou) = 0 then
    return jsonb_build_object('pedido', deusede.obter_pedido(jsonb_build_object('id', v_id)), 'mudou', false,
      'total_antes', v_antes, 'total_depois', v_depois, 'conta', null);
  end if;

  -- 4) Contas a pagar acompanha o novo total
  if v_depois <> v_antes then
    select * into v_conta from deusede.contas_pagar where pedido_id = v_id and status <> 'cancelada' for update;
    if found then
      select count(*), count(*) filter (where status = 'paga'), min(vencimento)
        into v_n, v_pagas, v_primeiro
        from deusede.contas_pagar_parcelas where conta_id = v_conta.id;
      v_base := trunc(v_depois / greatest(v_n, 1), 2);
      if v_depois <= 0 then
        v_fin := jsonb_build_object('ajustada', false, 'forma', v_conta.forma,
          'aviso', 'O pedido ficou sem valor: cancele a conta em Contas a pagar.');
      elsif v_pagas = 0 and v_base > 0 then
        -- nada pago: refaz o valor das parcelas (mesmas datas)
        update deusede.contas_pagar_parcelas set valor = case when numero = v_n then v_depois - v_base * (v_n - 1) else v_base end
         where conta_id = v_conta.id;
        update deusede.contas_pagar set valor_total = v_depois where id = v_conta.id;
        v_fin := jsonb_build_object('ajustada', true, 'forma', v_conta.forma, 'parcelas', v_n, 'como', 'parcelas_refeitas');
      elsif v_conta.forma = 'a_vista' and v_pagas = v_n then
        -- pago à vista: devolve o antigo ao caixa e paga o novo
        perform deusede.cancelar_conta_interno(v_conta.id,
          'Pedido ' || v_num || ' alterado: ' || deusede.texto_moeda(v_antes) || ' → ' || deusede.texto_moeda(v_depois));
        v_nova := deusede.lancar_conta_pagar(jsonb_build_object('pedido_id', v_id, 'forma', 'a_vista',
          'descricao', v_conta.descricao, 'observacoes', v_conta.observacoes));
        v_fin := jsonb_build_object('ajustada', true, 'forma', 'a_vista', 'como', 'repago_a_vista',
          'diferenca', v_depois - v_antes, 'conta_numero', v_nova ->> 'numero_formatado', 'saldo_caixa', v_nova -> 'saldo_caixa');
      else
        v_fin := jsonb_build_object('ajustada', false, 'forma', v_conta.forma,
          'aviso', 'A conta deste pedido tem parcela paga e não mudou sozinha: ajuste em Contas a pagar.');
      end if;
    end if;
  end if;

  insert into deusede.eventos (entidade, entidade_id, acao, status_anterior, status_novo, detalhe)
  values ('pedido', v_id, 'itens_alterados', v_ped.status, v_ped.status,
    concat_ws('. ',
      case when cardinality(v_entrou) > 0 then 'Entrou: ' || array_to_string(v_entrou, '; ') end,
      case when cardinality(v_saiu) > 0 then 'Saiu: ' || array_to_string(v_saiu, '; ') end,
      case when cardinality(v_mudou) > 0 then 'Mudou: ' || array_to_string(v_mudou, '; ') end,
      'Total ' || deusede.texto_moeda(v_antes) || ' → ' || deusede.texto_moeda(v_depois)) || '.');

  return jsonb_build_object('pedido', deusede.obter_pedido(jsonb_build_object('id', v_id)), 'mudou', true,
    'total_antes', v_antes, 'total_depois', v_depois, 'conta', v_fin,
    'entrou', to_jsonb(v_entrou), 'saiu', to_jsonb(v_saiu), 'mudou_itens', to_jsonb(v_mudou));
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

revoke all on function deusede.editar_itens_pedido(jsonb) from public, anon;
grant execute on function deusede.editar_itens_pedido(jsonb) to authenticated;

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
