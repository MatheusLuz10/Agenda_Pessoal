-- =====================================================================
-- DEU SEDE! — Migração 0071: SAÍDA DE DINHEIRO DO CAIXA (PDV).
--
-- O QUE MUDA NO BANCO DA DEU SEDE!:
--   * caixa_movimentos aceita a origem nova 'saida_pdv' (saída lançada no PDV);
--   * o "Saldo do caixa" e o extrato do caixa passam a contar, além das
--     vendas, as saídas do PDV (compra de mercadoria, pagamento de serviço,
--     outros). As saídas ANTIGAS (manuais, contas a pagar) continuam fora;
--   * funções novas: registrar_saida_caixa, estornar_saida_caixa e
--     listar_saidas_caixa; a saída também funciona sem internet.
-- NÃO MUDA: produtos, preços, estoque, vendas, contas a pagar, Braseiro.
-- Nenhum dado existente é alterado.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0070. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.caixa_movimentos drop constraint if exists caixa_movimentos_origem_check;
alter table deusede.caixa_movimentos add constraint caixa_movimentos_origem_check check (origem in (
  'venda', 'estorno_venda', 'pagamento_conta', 'estorno_pagamento', 'entrada_manual', 'saida_manual', 'saida_pdv'
));

create or replace function deusede.saldo_caixa()
returns numeric language sql stable as $$
  select coalesce(sum(valor), 0) from deusede.caixa_movimentos
   where origem in ('venda', 'estorno_venda', 'saida_pdv')
$$;

create or replace function deusede.caixa(p jsonb default '{}')
returns jsonb language plpgsql stable as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, current_date - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, current_date);
begin
  if not deusede.pode_ver_financeiro() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return jsonb_build_object(
    'de', v_de, 'ate', v_ate,
    'saldo', deusede.saldo_caixa(),
    'saldo_anterior', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data < v_de and m.origem in ('venda', 'estorno_venda', 'saida_pdv')), 0),
    'entradas', coalesce((select sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor > 0 and m.origem in ('venda', 'estorno_venda', 'saida_pdv')), 0),
    'saidas', coalesce((select -sum(valor) from deusede.caixa_movimentos m where m.data between v_de and v_ate and m.valor < 0 and m.origem in ('venda', 'estorno_venda', 'saida_pdv')), 0),
    'movimentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'data', g.data, 'origem', g.origem, 'descricao', g.descricao, 'valor', g.valor,
               'quantidade', g.qtd, 'saldo_apos', g.saldo_apos) order by g.data desc, g.ordem desc)
        from (
          select a.*, sum(a.valor) over (order by a.data, a.ordem) as saldo_apos
            from (
              select m.data,
                     case when m.origem in ('venda', 'estorno_venda') then 'vendas' else m.origem end as origem,
                     case when m.origem in ('venda', 'estorno_venda') then 'Vendas do PDV' else m.descricao end as descricao,
                     sum(m.valor) as valor,
                     count(*) as qtd,
                     min(m.id) as ordem
                from deusede.caixa_movimentos m
               where m.origem in ('venda', 'estorno_venda', 'saida_pdv')
               group by m.data,
                        case when m.origem in ('venda', 'estorno_venda') then 'vendas' else m.origem end,
                        case when m.origem in ('venda', 'estorno_venda') then 'Vendas do PDV' else m.descricao end,
                        case when m.origem in ('venda', 'estorno_venda') then 0 else m.id end
            ) a
        ) g
       where g.data between v_de and v_ate), '[]')
  );
end $$;

-- p: { valor, motivo: compra_mercadoria | servico | outro, descricao }
create or replace function deusede.registrar_saida_caixa(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_valor numeric := round(coalesce(deusede.num(p, 'valor'), 0), 2);
  v_motivo text := coalesce(deusede.txt(p, 'motivo'), 'outro');
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_rotulo text;
  v_id bigint;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer no caixa.'; end if;
  if v_valor <= 0 then raise exception 'Informe o valor da saída.'; end if;
  if v_valor > 100000 then raise exception 'Valor da saída muito alto.'; end if;
  v_rotulo := case v_motivo when 'compra_mercadoria' then 'Compra de mercadoria' when 'servico' then 'Pagamento de serviço' when 'outro' then 'Outra saída'
                else null end;
  if v_rotulo is null then raise exception 'Motivo da saída inválido.'; end if;
  if v_motivo = 'outro' and length(v_desc) < 3 then raise exception 'Escreva o motivo da saída.'; end if;
  if length(v_desc) > 200 then raise exception 'Descrição muito longa (até 200 letras).'; end if;
  insert into deusede.caixa_movimentos (origem, valor, descricao)
  values ('saida_pdv', -v_valor, v_rotulo || case when v_desc <> '' then ': ' || v_desc else '' end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'valor', v_valor, 'saldo_caixa', deusede.saldo_caixa());
end $$;

-- p: { id }: desfaz uma saída lançada errado (o dinheiro volta ao saldo)
create or replace function deusede.estornar_saida_caixa(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare m deusede.caixa_movimentos;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador desfaz saída do caixa.'; end if;
  select * into m from deusede.caixa_movimentos where id = (p ->> 'id')::bigint and origem = 'saida_pdv' and valor < 0 for update;
  if m.id is null then raise exception 'Saída não encontrada.'; end if;
  if exists (select 1 from deusede.caixa_movimentos where origem = 'saida_pdv' and valor > 0 and descricao like 'Estorno da saída #' || m.id || ':%') then
    raise exception 'Esta saída já foi desfeita.';
  end if;
  insert into deusede.caixa_movimentos (origem, valor, descricao)
  values ('saida_pdv', -m.valor, 'Estorno da saída #' || m.id || ': ' || m.descricao);
  return jsonb_build_object('ok', true, 'saldo_caixa', deusede.saldo_caixa());
end $$;

-- p: { de, ate } -> saídas do PDV no período (com o estorno, se houver)
create or replace function deusede.listar_saidas_caixa(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', m.id, 'data', m.data, 'created_at', m.created_at, 'valor', -m.valor, 'descricao', m.descricao,
        'quem', nullif(btrim(pf.nome), ''),
        'estornada', exists (select 1 from deusede.caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                                and e.descricao like 'Estorno da saída #' || m.id || ':%'))
      order by m.created_at desc)
      from deusede.caixa_movimentos m
      left join deusede.perfis pf on pf.id = m.created_by
     where m.origem = 'saida_pdv' and m.valor < 0 and m.data between v_de and v_ate), '[]');
end $$;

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
    'braseiro_registrar_venda_pdv', 'registrar_saida_caixa'
  ]
$$;

grant execute on function deusede.registrar_saida_caixa(jsonb), deusede.estornar_saida_caixa(jsonb), deusede.listar_saidas_caixa(jsonb) to authenticated;
revoke execute on function deusede.registrar_saida_caixa(jsonb), deusede.estornar_saida_caixa(jsonb), deusede.listar_saidas_caixa(jsonb) from anon, public;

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
