-- =====================================================================
-- DEU SEDE! — Migração 0053: PDV — ITEM "OUTRO" E PAGAMENTO DIVIDIDO.
--
-- * Item "Outro": vender algo que não está cadastrado/no estoque (descrição,
--   preço e, se quiser, o custo). Entra na venda, no caixa e nos relatórios,
--   mas não mexe no estoque. (venda_itens.produto_id fica vazio.)
-- * Pagamento dividido: uma venda paga em partes (ex.: total 9 = 3 dinheiro
--   + 3 PIX + 3 débito). vendas.pagamentos guarda as partes; a forma fica
--   "misto" quando tem mais de uma; as partes têm de somar o total; o troco
--   é sobre a parte em dinheiro. O resumo por forma soma cada parte.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0024. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.vendas add column if not exists pagamentos jsonb;
alter table deusede.vendas drop constraint if exists vendas_forma_pagamento_check;
alter table deusede.vendas add constraint vendas_forma_pagamento_check
  check (forma_pagamento in ('dinheiro', 'pix', 'debito', 'credito', 'outro', 'misto'));
alter table deusede.venda_itens alter column produto_id drop not null;

create or replace function deusede.registrar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_venda deusede.vendas;
  v_item deusede.venda_itens;
  v_prod deusede.produtos;
  r record;
  it jsonb;
  v_saldo numeric;
  v_subtotal numeric;
  v_sem_preco text;
  v_desc numeric := coalesce(deusede.num(p, 'desconto'), 0);
  v_total numeric;
  v_forma text := coalesce(deusede.txt(p, 'forma_pagamento'), 'dinheiro');
  v_recebido numeric := deusede.num(p, 'valor_recebido');
  v_unid int;
  v_qtd numeric;
  v_tabela numeric;
  v_custo numeric;
  v_custo_total numeric := 0;
  v_restricao text;
  v_pags jsonb := p -> 'pagamentos';
  v_soma_pags numeric;
  v_dinheiro numeric;
  v_qtd_formas int;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  if v_chave is not null then
    select * into v_venda from deusede.vendas where chave_idempotencia = v_chave;
    if found then return deusede.obter_venda(jsonb_build_object('id', v_venda.id)); end if;
  end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then
    raise exception 'Adicione ao menos um produto.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p -> 'itens') x
    left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
    where coalesce(deusede.num(x, 'quantidade'), 0) <= 0
       or (deusede.uid(x, 'produto_id') is not null and pr.id is null)
       or (deusede.uid(x, 'produto_id') is null and (
             length(btrim(coalesce(deusede.txt(x, 'descricao'), ''))) < 2
             or coalesce(deusede.num(x, 'preco_unitario'), -1) < 0))
  ) then
    raise exception 'Produto inválido ou sem quantidade (item "Outro" precisa de descrição e preço).';
  end if;

  for r in
    select pr.id, pr.nome,
           sum(deusede.num(x, 'quantidade') * case when deusede.txt(x, 'unidade_venda') = 'embalagem' then pr.unidades_por_embalagem else 1 end) as qtd_un
    from jsonb_array_elements(p -> 'itens') x
    join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
    group by pr.id, pr.nome
  loop
    perform 1 from deusede.produtos where id = r.id for update;
    select coalesce(sum(quantidade_unidades), 0) into v_saldo from deusede.estoque_movimentos where produto_id = r.id;
    if r.qtd_un > v_saldo then
      raise exception 'Estoque insuficiente de "%": saldo de % unidade(s), a venda pede %.', r.nome, trim_scale(v_saldo), trim_scale(r.qtd_un);
    end if;
  end loop;

  select min(coalesce(pr.nome, deusede.txt(x, 'descricao'))) filter (where preco is null), coalesce(sum(round(deusede.num(x, 'quantidade') * preco, 2)), 0)
    into v_sem_preco, v_subtotal
  from jsonb_array_elements(p -> 'itens') x
  left join deusede.produtos pr on pr.id = deusede.uid(x, 'produto_id')
  cross join lateral (select coalesce(
    deusede.num(x, 'preco_unitario'),
    case when deusede.txt(x, 'unidade_venda') = 'embalagem'
         then coalesce(pr.preco_venda_embalagem, pr.preco_venda * pr.unidades_por_embalagem)
         else pr.preco_venda end
  ) as preco) c;
  if v_sem_preco is not null then raise exception 'Informe o preço de venda de "%".', v_sem_preco; end if;
  if v_desc < 0 or v_desc > v_subtotal then raise exception 'Desconto inválido.'; end if;
  v_total := v_subtotal - v_desc;
  -- pagamento dividido (0053): pagamentos = [{ forma, valor }], somando o total
  if jsonb_typeof(v_pags) = 'array' and jsonb_array_length(v_pags) > 0 then
    if exists (select 1 from jsonb_array_elements(v_pags) g
                where deusede.txt(g, 'forma') is null or deusede.txt(g, 'forma') not in ('dinheiro', 'pix', 'debito', 'credito', 'outro')
                   or coalesce(deusede.num(g, 'valor'), 0) <= 0) then
      raise exception 'Pagamento dividido inválido: cada parte precisa da forma e de um valor maior que zero.';
    end if;
    select round(sum(deusede.num(g, 'valor')), 2), count(distinct deusede.txt(g, 'forma')),
           round(coalesce(sum(deusede.num(g, 'valor')) filter (where deusede.txt(g, 'forma') = 'dinheiro'), 0), 2)
      into v_soma_pags, v_qtd_formas, v_dinheiro
      from jsonb_array_elements(v_pags) g;
    if abs(v_soma_pags - round(v_total, 2)) > 0.005 then
      raise exception 'As partes do pagamento somam R$ % e o total é R$ %.', to_char(v_soma_pags, 'FM999G999G990D00'), to_char(v_total, 'FM999G999G990D00');
    end if;
    v_pags := (select jsonb_agg(jsonb_build_object('forma', f, 'valor', v)) from (
                 select deusede.txt(g, 'forma') as f, round(sum(deusede.num(g, 'valor')), 2) as v
                   from jsonb_array_elements(v_pags) g group by 1 order by 1) s);
    v_forma := case when v_qtd_formas > 1 then 'misto' else (v_pags -> 0 ->> 'forma') end;
    if v_recebido is not null and v_dinheiro > 0 and v_recebido < v_dinheiro then
      raise exception 'Valor recebido em dinheiro menor que a parte em dinheiro.';
    end if;
    if v_dinheiro = 0 then v_recebido := null; end if;
  else
    v_pags := null;
    v_dinheiro := case when v_forma = 'dinheiro' then v_total else 0 end;
    if v_forma = 'dinheiro' and v_recebido is not null and v_recebido < v_total then
      raise exception 'Valor recebido menor que o total da venda.';
    end if;
  end if;

  insert into deusede.vendas (forma_pagamento, pagamentos, cliente, subtotal, desconto, total, valor_recebido, troco, observacoes, chave_idempotencia)
  values (v_forma, v_pags, deusede.txt(p, 'cliente'), v_subtotal, v_desc, v_total, v_recebido,
          case when v_dinheiro > 0 and v_recebido is not null then v_recebido - v_dinheiro end,
          deusede.txt(p, 'observacoes'), coalesce(v_chave, gen_random_uuid()))
  returning * into v_venda;

  for it in select x from jsonb_array_elements(p -> 'itens') x loop
    -- item "Outro" (sem cadastro): entra na venda, não mexe no estoque
    if deusede.uid(it, 'produto_id') is null then
      insert into deusede.venda_itens (
        venda_id, produto_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
        preco_tabela, preco_unitario, custo_unitario
      ) values (
        v_venda.id, null, btrim(deusede.txt(it, 'descricao')), 'unidade', 1, deusede.num(it, 'quantidade'), deusede.num(it, 'quantidade'),
        deusede.num(it, 'preco_unitario'), deusede.num(it, 'preco_unitario'),
        case when deusede.num(it, 'custo_unitario') >= 0 then deusede.num(it, 'custo_unitario') end
      ) returning * into v_item;
      v_custo_total := v_custo_total + coalesce(v_item.custo_unitario, 0) * v_item.quantidade_unidades;
      continue;
    end if;
    select * into v_prod from deusede.produtos where id = deusede.uid(it, 'produto_id');
    v_unid := case when deusede.txt(it, 'unidade_venda') = 'embalagem' then v_prod.unidades_por_embalagem else 1 end;
    v_qtd := deusede.num(it, 'quantidade');
    v_tabela := case when v_unid > 1 or deusede.txt(it, 'unidade_venda') = 'embalagem'
                     then coalesce(v_prod.preco_venda_embalagem, v_prod.preco_venda * v_prod.unidades_por_embalagem)
                     else v_prod.preco_venda end;
    select m.custo_unitario into v_custo from deusede.estoque_movimentos m
     where m.produto_id = v_prod.id and m.tipo = 'entrada' and m.custo_unitario is not null
     order by m.created_at desc, m.id desc limit 1;

    insert into deusede.venda_itens (
      venda_id, produto_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades,
      preco_tabela, preco_unitario, custo_unitario
    ) values (
      v_venda.id, v_prod.id, v_prod.nome, coalesce(deusede.txt(it, 'unidade_venda'), 'unidade'), v_unid, v_qtd, v_qtd * v_unid,
      v_tabela, coalesce(deusede.num(it, 'preco_unitario'), v_tabela), v_custo
    ) returning * into v_item;

    insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
    values (v_prod.id, 'saida', 'venda', -v_item.quantidade_unidades, v_custo, v_item.id,
            'Venda ' || deusede.formatar_numero('VEN', v_venda.numero));
    v_custo_total := v_custo_total + coalesce(v_custo, 0) * v_item.quantidade_unidades;
  end loop;

  update deusede.vendas set custo_total = round(v_custo_total, 2) where id = v_venda.id;
  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;

create or replace function deusede.cancelar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_venda deusede.vendas;
  v_motivo text := deusede.txt(p, 'motivo');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cancela vendas.'; end if;
  select * into v_venda from deusede.vendas where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v_venda.status = 'cancelada' then raise exception 'Esta venda já foi cancelada.'; end if;
  if length(trim(coalesce(v_motivo, ''))) < 5 then raise exception 'Informe o motivo do cancelamento.'; end if;

  update deusede.vendas set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = v_motivo where id = v_venda.id;
  insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, venda_item_id, motivo)
  select i.produto_id, 'entrada', 'estorno_venda', i.quantidade_unidades, i.custo_unitario, i.id,
         'Venda ' || deusede.formatar_numero('VEN', v_venda.numero) || ' cancelada: ' || v_motivo
  from deusede.venda_itens i where i.venda_id = v_venda.id and i.produto_id is not null;
  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
end $$;

create or replace function deusede.resumo_vendas(p jsonb default '{}')
returns jsonb language sql stable as $$
  with v as (
    select * from deusede.vendas
    where deusede.data_brasil(created_at) between coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()))
                                             and coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()))
  ),
  ok as (select * from v where status = 'concluida')
  select jsonb_build_object(
    'total', coalesce((select sum(total) from ok), 0),
    'qtd_vendas', (select count(*) from ok),
    'ticket_medio', coalesce((select round(avg(total), 2) from ok), 0),
    'descontos', coalesce((select sum(desconto) from ok), 0) + coalesce((
      select sum(i.desconto_item) from deusede.venda_itens i join ok on ok.id = i.venda_id
    ), 0),
    'custo_total', coalesce((select sum(custo_total) from ok), 0),
    'margem', coalesce((select sum(total) - sum(coalesce(custo_total, 0)) from ok), 0),
    'canceladas', (select count(*) from v where status = 'cancelada'),
    -- pagamento dividido entra em cada forma pelo valor de cada parte
    'por_forma', coalesce((select jsonb_object_agg(forma, t) from (
        select coalesce(pg.forma, ok.forma_pagamento) as forma, sum(coalesce(pg.valor, ok.total)) as t
          from ok left join lateral jsonb_to_recordset(ok.pagamentos) as pg(forma text, valor numeric) on true
         group by 1) f), '{}'),
    'mais_vendidos', coalesce((select jsonb_agg(x) from (
        select i.produto_id, i.produto_nome, sum(i.quantidade_unidades) as unidades, sum(i.subtotal) as total
        from deusede.venda_itens i join ok on ok.id = i.venda_id
        group by i.produto_id, i.produto_nome order by sum(i.subtotal) desc limit 10) x), '[]')
  )
$$;

-- ---------- Corrigir a forma de pagamento (0046_alterar_pagamento_venda)
-- com o pagamento dividido: trocar uma venda "Dividido" deixa uma forma só
-- e apaga as partes (senão o resumo por forma continuaria somando as
-- partes antigas). As partes antigas ficam guardadas no histórico.
create or replace function deusede.alterar_pagamento_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_venda deusede.vendas;
  v_forma text := deusede.txt(p, 'forma_pagamento');
begin
  if not deusede.pode_editar() then
    raise exception 'Só administrador ou comprador pode corrigir o pagamento de uma venda.';
  end if;
  if v_forma is null or v_forma not in ('dinheiro', 'pix', 'debito', 'credito', 'outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;

  select * into v_venda
    from deusede.vendas
   where id = deusede.uid(p, 'id')
   for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v_venda.status = 'cancelada' then
    raise exception 'Venda cancelada não pode mudar a forma de pagamento.';
  end if;
  if v_venda.forma_pagamento = v_forma and v_venda.pagamentos is null then
    return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
  end if;

  update deusede.vendas
     set forma_pagamento = v_forma,
         pagamentos = null,
         alteracoes_pagamento = coalesce(alteracoes_pagamento, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'em', now(),
             'de', v_venda.forma_pagamento,
             'para', v_forma,
             'por', coalesce((select nome from deusede.perfis where id = auth.uid()), '')
           ) || case when v_venda.pagamentos is not null then jsonb_build_object('partes', v_venda.pagamentos) else '{}'::jsonb end
         )
   where id = v_venda.id;

  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
end $$;

revoke all on function deusede.alterar_pagamento_venda(jsonb) from public, anon;
grant execute on function deusede.alterar_pagamento_venda(jsonb) to authenticated;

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
