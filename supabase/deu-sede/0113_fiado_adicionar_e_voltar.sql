-- =====================================================================
-- 0113: FIADO ACEITA MAIS PRODUTOS E PODE VOLTAR PARA A COMANDA.
-- Pedido do dono (27/12): depois que a comanda ia para o fiado não dava para
-- lançar mais nada nela.
--
-- NOVO: função comanda_voltar_do_fiado: o fiado volta a ser comanda aberta,
--   com os mesmos itens e o que já foi pago. Se a mesa dele já tiver outra
--   comanda aberta (ou não existir mais), volta sem mesa, só com o nome.
-- MUDA: comanda_adicionar_itens aceita também a comanda no fiado (o resto da
--   função é igual à 0104).
-- NÃO MUDA: vendas, estoque, caixa, produtos, preços, comandas e itens que já
--   existem. Como antes, o estoque só sai quando o fiado é recebido no PDV.
-- Rodar depois da 0112. Pode rodar de novo (idempotente).
-- =====================================================================

-- 0104 + o fiado também recebe itens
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
  if v.status not in ('aberta', 'fiado') then raise exception 'Esta comanda já foi %.', case v.status when 'fechada' then 'fechada' else 'cancelada' end; end if;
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

-- p: { id }: o fiado volta para as comandas abertas
create or replace function deusede.comanda_voltar_do_fiado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_mesa integer;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status = 'aberta' then return to_jsonb(v); end if; -- reenvio
  if v.status <> 'fiado' then raise exception 'Esta comanda não está no fiado.'; end if;
  v_mesa := v.mesa;
  if v_mesa is not null and (
       v_mesa > (select qtd_mesas from deusede.comanda_config where id = 1)
       or exists (select 1 from deusede.comandas o where o.mesa = v_mesa and o.status = 'aberta')) then
    v_mesa := null; -- o fiado sempre tem nome, então a comanda continua identificada
  end if;
  update deusede.comandas set status = 'aberta', mesa = v_mesa where id = v.id returning * into v;
  return to_jsonb(v);
end $$;
grant execute on function deusede.comanda_voltar_do_fiado(jsonb) to authenticated;
revoke execute on function deusede.comanda_voltar_do_fiado(jsonb) from anon, public;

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
