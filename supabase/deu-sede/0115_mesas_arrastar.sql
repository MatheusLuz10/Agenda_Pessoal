-- =====================================================================
-- 0115: ORGANIZAR AS MESAS ARRASTANDO E SOLTANDO.
-- (Feita como 0107; renumerada para 0115 porque a 0107 do repositório é a
-- do copão e a 0113 é a do fiado. Na nuvem: deusede_0115_mesas_arrastar.)
--
-- Pedido do dono (22/12): "quero poder organizar as mesas com arrasta e
-- solta". Na tela de Comandas, "Organizar mesas" deixa arrastar cada mesa
-- para outro lugar; a ordem fica guardada no banco, e todos os aparelhos
-- veem as mesas na mesma ordem.
--
-- Muda:
--   * comanda_config ganha a coluna ordem_mesas (lista de números de mesa;
--     vazia = a ordem de sempre, 1, 2, 3...);
--   * comandas_listar devolve também "ordem_mesas";
--   * função nova comanda_mesas_ordem_salvar (quem vende pode organizar).
-- NÃO MUDA: número das mesas, quantidade de mesas, comandas, itens,
-- pagamentos, fiados, estoque, caixa, preços. Mesa 5 continua sendo a mesa 5;
-- só muda o lugar dela na tela.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0104. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.comanda_config add column if not exists ordem_mesas integer[];

-- p: { ordem: [3, 1, 2, ...] | null } -> { ordem_mesas }
-- ordem vazia ou null volta para a ordem de sempre (1, 2, 3...).
-- Mesa que não estiver na lista aparece no fim, na ordem do número.
create or replace function deusede.comanda_mesas_ordem_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_ordem integer[];
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para organizar as mesas.'; end if;
  if p -> 'ordem' is null or jsonb_typeof(p -> 'ordem') = 'null' then
    v_ordem := null;
  elsif jsonb_typeof(p -> 'ordem') <> 'array' then
    raise exception 'Ordem das mesas inválida.';
  else
    if exists (select 1 from jsonb_array_elements(p -> 'ordem') e
                where not coalesce(case when jsonb_typeof(e) = 'number' and (e #>> '{}') ~ '^[0-9]{1,3}$'
                                        then (e #>> '{}')::integer between 1 and 200 end, false)) then
      raise exception 'Ordem das mesas inválida (mesas de 1 a 200).';
    end if;
    select array_agg((e #>> '{}')::integer order by n) into v_ordem
      from jsonb_array_elements(p -> 'ordem') with ordinality as t(e, n);
    if v_ordem is not null and cardinality(v_ordem) <> (select count(distinct x) from unnest(v_ordem) x) then
      raise exception 'A mesma mesa aparece duas vezes na ordem.';
    end if;
    if cardinality(v_ordem) = 0 then v_ordem := null; end if;
  end if;
  update deusede.comanda_config set ordem_mesas = v_ordem where id = 1;
  return jsonb_build_object('ordem_mesas', to_jsonb(v_ordem));
end $$;
grant execute on function deusede.comanda_mesas_ordem_salvar(jsonb) to authenticated;
revoke execute on function deusede.comanda_mesas_ordem_salvar(jsonb) from anon, public;

-- a lista da 0104 + a ordem das mesas (ordem_mesas: null = 1, 2, 3...)
create or replace function deusede.comandas_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao PDV.'; end if;
  return jsonb_build_object(
    'qtd_mesas', (select qtd_mesas from deusede.comanda_config where id = 1),
    'ordem_mesas', (select to_jsonb(ordem_mesas) from deusede.comanda_config where id = 1),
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
