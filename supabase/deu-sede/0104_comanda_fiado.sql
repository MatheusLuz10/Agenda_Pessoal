-- =====================================================================
-- 0104: COMANDA VIRA FIADO.
-- A comanda aberta pode "virar fiado": o cliente leva e paga depois. Ela sai
-- da mesa (a mesa fica livre) e vai para a aba FIADO da tela de comandas,
-- com o nome de quem vai pagar e o total que falta.
-- Depois, no FIADO:
--   * "Receber tudo": leva os itens para o PDV, como fechar uma comanda; a
--     venda sai com todos os itens (estoque, custo, lucro) e o fiado fecha;
--   * "Pagar um valor": o cliente paga uma parte (0103); fica anotado no
--     fiado e vai junto na venda quando o fiado for recebido;
--   * "Cancelar fiado": com motivo (fica guardado como cancelado).
-- Como na comanda aberta, o fiado NÃO mexe no estoque nem no caixa: isso só
-- acontece na venda do PDV que recebe o fiado.
--
-- NOVO: status "fiado" na comanda; colunas fiado_em, fiado_por e fiado_obs;
--   função comanda_virar_fiado.
-- MUDA (só para aceitar o fiado; o resto continua igual):
--   comandas_listar (devolve também os fiados), comanda_pagar_valor,
--   comanda_desfazer_pagamento, comanda_fechar, comanda_cancelar,
--   comanda_renomear (corrige o nome no fiado) e comanda_adicionar_itens
--   (no fiado não se lança item).
-- NÃO MUDA: vendas, estoque, caixa, produtos, preços, comandas e itens que já
--   existem (nenhum valor do banco é alterado).
-- Rodar depois da 0103. Pode rodar de novo (idempotente).
-- =====================================================================

alter table deusede.comandas add column if not exists fiado_em timestamptz;
alter table deusede.comandas add column if not exists fiado_por text;
alter table deusede.comandas add column if not exists fiado_obs text;
alter table deusede.comandas drop constraint if exists comandas_fiado_obs_check;
alter table deusede.comandas add constraint comandas_fiado_obs_check check (fiado_obs is null or length(fiado_obs) <= 200);

-- o status ganha "fiado"
alter table deusede.comandas drop constraint if exists comandas_status_check;
alter table deusede.comandas add constraint comandas_status_check check (status in ('aberta', 'fiado', 'fechada', 'cancelada'));
create index if not exists comandas_fiado_idx on deusede.comandas (fiado_em) where status = 'fiado';

-- p: { id, nome, obs?, quem? }: a comanda aberta vira fiado (precisa do nome de quem vai pagar)
create or replace function deusede.comanda_virar_fiado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_nome text := nullif(btrim(coalesce(deusede.txt(p, 'nome'), '')), '');
  v_obs text := nullif(btrim(coalesce(deusede.txt(p, 'obs'), '')), '');
  v_total numeric;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status = 'fiado' then return to_jsonb(v); end if; -- reenvio
  if v.status <> 'aberta' then raise exception 'Esta comanda não está aberta.'; end if;
  if v_nome is null then raise exception 'Escreva o nome de quem vai pagar o fiado.'; end if;
  if length(v_nome) > 60 then raise exception 'Nome muito longo (até 60 letras).'; end if;
  if length(coalesce(v_obs, '')) > 200 then raise exception 'Observação muito longa (até 200 letras).'; end if;
  select coalesce(round(sum(round(i.quantidade * i.preco_unitario, 2)), 2), 0) into v_total from deusede.comanda_itens i where i.comanda_id = v.id;
  if v_total <= 0 then raise exception 'A comanda está vazia.'; end if;
  if v_total - deusede.comanda_pago(v.id) <= 0.005 then raise exception 'Esta comanda já está paga. Feche e receba no PDV.'; end if;
  update deusede.comandas
     set status = 'fiado', nome = v_nome, fiado_em = now(),
         fiado_por = nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), fiado_obs = v_obs
   where id = v.id
  returning * into v;
  return to_jsonb(v);
end $$;
grant execute on function deusede.comanda_virar_fiado(jsonb) to authenticated;
revoke execute on function deusede.comanda_virar_fiado(jsonb) from anon, public;

-- 0103 + o fiado também recebe pagamento por valor
create or replace function deusede.comanda_pagar_valor(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_chave uuid := coalesce(deusede.uid(p, 'chave_idempotencia'), gen_random_uuid());
  v_forma text := deusede.txt(p, 'forma');
  v_valor numeric := round(coalesce(deusede.num(p, 'valor'), 0), 2);
  v_total numeric;
  v_pago numeric;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  -- reenvio: já foi registrado
  if exists (select 1 from deusede.comanda_pagamentos where chave_idempotencia = v_chave) then
    return jsonb_build_object('ok', true, 'pago', deusede.comanda_pago((select comanda_id from deusede.comanda_pagamentos where chave_idempotencia = v_chave)));
  end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'comanda_id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda não está aberta.'; end if;
  if v_forma is null or v_forma not in ('dinheiro', 'pix', 'debito', 'credito', 'outro') then raise exception 'Escolha a forma de pagamento.'; end if;
  if v_valor <= 0 then raise exception 'Informe o valor pago.'; end if;
  select coalesce(round(sum(round(i.quantidade * i.preco_unitario, 2)), 2), 0) into v_total from deusede.comanda_itens i where i.comanda_id = v.id;
  v_pago := deusede.comanda_pago(v.id);
  if v_pago + v_valor > v_total + 0.005 then
    raise exception 'O valor passa do que falta na comanda (falta %).', deusede.reais_texto(greatest(v_total - v_pago, 0));
  end if;
  insert into deusede.comanda_pagamentos (comanda_id, forma, valor, feito_por, feito_em, chave_idempotencia)
  values (v.id, v_forma, v_valor, nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), coalesce(deusede.feito_em(), now()), v_chave);
  return jsonb_build_object('ok', true, 'pago', v_pago + v_valor, 'falta', greatest(v_total - v_pago - v_valor, 0));
end $$;
revoke execute on function deusede.comanda_pagar_valor(jsonb) from anon, public;
grant execute on function deusede.comanda_pagar_valor(jsonb) to authenticated;

-- 0103 + desfazer pagamento também no fiado
create or replace function deusede.comanda_desfazer_pagamento(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  g deusede.comanda_pagamentos;
  v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into g from deusede.comanda_pagamentos where id = deusede.uid(p, 'id');
  if g.id is null then raise exception 'Pagamento não encontrado.'; end if;
  select * into v from deusede.comandas where id = g.comanda_id for update;
  select * into g from deusede.comanda_pagamentos where id = g.id for update;
  if g.status = 'desfeito' then return jsonb_build_object('ok', true); end if;
  if g.status <> 'aberto' or v.status not in ('aberta', 'fiado') then raise exception 'Este pagamento já foi para uma venda: não dá para desfazer aqui.'; end if;
  update deusede.comanda_pagamentos
     set status = 'desfeito', desfeito_em = now(),
         desfeito_por = nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''),
         motivo = nullif(btrim(coalesce(deusede.txt(p, 'motivo'), '')), '')
   where id = g.id;
  return jsonb_build_object('ok', true, 'pago', deusede.comanda_pago(v.id));
end $$;
revoke execute on function deusede.comanda_desfazer_pagamento(jsonb) from anon, public;
grant execute on function deusede.comanda_desfazer_pagamento(jsonb) to authenticated;

-- 0072 + o fiado recebido no PDV também fecha (pode vir da fila sem internet)
create or replace function deusede.comanda_fechar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status = 'fechada' then return jsonb_build_object('ok', true); end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda foi cancelada.'; end if;
  update deusede.comandas set status = 'fechada', fechada_em = coalesce(deusede.feito_em(), now()), venda_chave = deusede.uid(p, 'venda_chave') where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- 0072 + cancelar o fiado também (com motivo; fica guardado como cancelado)
create or replace function deusede.comanda_cancelar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda não está aberta.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'motivo'), ''))) < 3 then raise exception 'Escreva o motivo do cancelamento.'; end if;
  update deusede.comandas set status = 'cancelada', fechada_em = now(), motivo_cancelamento = btrim(deusede.txt(p, 'motivo')) where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function deusede.comanda_fechar(jsonb), deusede.comanda_cancelar(jsonb) to authenticated;
revoke execute on function deusede.comanda_fechar(jsonb), deusede.comanda_cancelar(jsonb) from anon, public;

-- 0072 + no fiado não se lança item (mensagem certa)
create or replace function deusede.comanda_adicionar_itens(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  x jsonb;
  v_desc text;
  v_n int := 0;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'comanda_id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status = 'fiado' then raise exception 'Esta comanda está no fiado: não dá para lançar mais itens nela.'; end if;
  if v.status <> 'aberta' then raise exception 'Esta comanda já foi %.', case v.status when 'fechada' then 'fechada' else 'cancelada' end; end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then raise exception 'Escolha os itens.'; end if;
  for x in select value from jsonb_array_elements(p -> 'itens') loop
    if coalesce(deusede.num(x, 'quantidade'), 0) <= 0 or coalesce(deusede.num(x, 'preco_unitario'), -1) < 0 then
      raise exception 'Item sem quantidade ou sem preço.';
    end if;
    v_desc := coalesce(
      (select pr.nome from deusede.produtos pr where pr.id = deusede.uid(x, 'produto_id')),
      (select cb.nome from deusede.combos cb where cb.id = deusede.uid(x, 'combo_id')),
      nullif(btrim(coalesce(deusede.txt(x, 'descricao'), '')), ''));
    if v_desc is null then raise exception 'Item inválido.'; end if;
    insert into deusede.comanda_itens (comanda_id, produto_id, combo_id, descricao, unidade_venda, quantidade, preco_unitario, lancado_por, chave)
    values (v.id, deusede.uid(x, 'produto_id'), deusede.uid(x, 'combo_id'), v_desc,
            case when deusede.txt(x, 'unidade_venda') = 'embalagem' then 'embalagem' else 'unidade' end,
            deusede.num(x, 'quantidade'), round(deusede.num(x, 'preco_unitario'), 2),
            nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), coalesce(deusede.uid(x, 'chave'), gen_random_uuid()))
    on conflict (chave) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('adicionados', v_n);
end $$;
grant execute on function deusede.comanda_adicionar_itens(jsonb) to authenticated;
revoke execute on function deusede.comanda_adicionar_itens(jsonb) from anon, public;

-- 0075 + corrigir o nome de quem deve no fiado (o fiado não fica sem nome)
create or replace function deusede.comanda_renomear(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_nome text := nullif(btrim(coalesce(deusede.txt(p, 'nome'), '')), '');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer nas comandas.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda já foi fechada.'; end if;
  if length(coalesce(v_nome, '')) > 60 then raise exception 'Nome muito longo (até 60 letras).'; end if;
  if v.status = 'fiado' and v_nome is null then raise exception 'O fiado precisa do nome de quem vai pagar.'; end if;
  if v.mesa is null and v_nome is null then raise exception 'Comanda sem mesa precisa de um nome.'; end if;
  update deusede.comandas set nome = v_nome where id = v.id returning * into v;
  return to_jsonb(v);
end $$;
grant execute on function deusede.comanda_renomear(jsonb) to authenticated;
revoke execute on function deusede.comanda_renomear(jsonb) from anon, public;

-- a lista da 0103 + os fiados (status "fiado", com fiado_em, fiado_por e fiado_obs)
create or replace function deusede.comandas_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao PDV.'; end if;
  return jsonb_build_object(
    'qtd_mesas', (select qtd_mesas from deusede.comanda_config where id = 1),
    'comandas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'numero', c.numero, 'mesa', c.mesa, 'nome', c.nome, 'status', c.status,
          'aberta_por', c.aberta_por, 'aberta_em', c.aberta_em,
          'fiado_em', c.fiado_em, 'fiado_por', c.fiado_por, 'fiado_obs', c.fiado_obs,
          'total', coalesce((select round(sum(round(i.quantidade * i.preco_unitario, 2)), 2) from deusede.comanda_itens i where i.comanda_id = c.id), 0),
          'itens', coalesce((select jsonb_agg(jsonb_build_object(
              'id', i.id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'descricao', i.descricao,
              'unidade_venda', i.unidade_venda, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
              'lancado_por', i.lancado_por, 'lancado_em', i.lancado_em) order by i.lancado_em, i.id)
            from deusede.comanda_itens i where i.comanda_id = c.id), '[]'),
          'pago', deusede.comanda_pago(c.id),
          'pagamentos', coalesce((select jsonb_agg(jsonb_build_object(
              'id', g.id, 'forma', g.forma, 'valor', g.valor, 'feito_por', g.feito_por, 'feito_em', g.feito_em) order by g.feito_em, g.id)
            from deusede.comanda_pagamentos g where g.comanda_id = c.id and g.status = 'aberto'), '[]'))
        order by c.mesa nulls last, c.aberta_em)
        from deusede.comandas c
       where c.status in ('aberta', 'fiado') or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
end $$;
grant execute on function deusede.comandas_listar(jsonb) to authenticated;
revoke execute on function deusede.comandas_listar(jsonb) from anon, public;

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
