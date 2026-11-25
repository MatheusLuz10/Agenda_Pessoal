-- =====================================================================
-- DEU SEDE! — Migração 0073: SAÍDA DO CAIXA COM O SALDO ANTES E DEPOIS.
--
-- O QUE MUDA NO BANCO DA DEU SEDE!:
--   * tabela NOVA caixa_saidas_saldo: a cada saída do caixa lançada no PDV
--     (e a cada saída desfeita) guarda o saldo do caixa ANTES e DEPOIS.
--     Não dá para alterar nem apagar (fica como histórico);
--   * registrar_saida_caixa e estornar_saida_caixa passam a gravar esse saldo
--     (o desconto do saldo continua igual: a saída já saía do saldo na 0071);
--   * listar_saidas_caixa devolve também o saldo antes/depois de cada saída
--     (as saídas antigas, de antes desta migração, têm o saldo calculado pelo
--     extrato do caixa);
--   * função nova saldo_caixa_pdv: o saldo do caixa agora, para a tela de saída.
--   O saldo só aparece para quem vê o financeiro.
-- NÃO MUDA: nenhum dado existente; produtos, preços, estoque, vendas,
-- contas a pagar, Braseiro.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0072. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.caixa_saidas_saldo (
  movimento_id bigint primary key references deusede.caixa_movimentos (id) on delete restrict,
  saldo_antes numeric(14, 2) not null,
  saldo_depois numeric(14, 2) not null,
  criado_em timestamptz not null default now()
);
alter table deusede.caixa_saidas_saldo enable row level security;
revoke all on deusede.caixa_saidas_saldo from anon, authenticated;

create or replace function deusede.caixa_saidas_saldo_imutavel()
returns trigger language plpgsql as $$
begin
  raise exception 'O saldo guardado das saídas do caixa não pode ser alterado nem apagado.';
end $$;
drop trigger if exists caixa_saidas_saldo_imutavel on deusede.caixa_saidas_saldo;
create trigger caixa_saidas_saldo_imutavel before update or delete on deusede.caixa_saidas_saldo
  for each row execute function deusede.caixa_saidas_saldo_imutavel();

-- p: { valor, motivo: compra_mercadoria | servico | outro, descricao }
create or replace function deusede.registrar_saida_caixa(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_valor numeric := round(coalesce(deusede.num(p, 'valor'), 0), 2);
  v_motivo text := coalesce(deusede.txt(p, 'motivo'), 'outro');
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_rotulo text;
  v_id bigint;
  v_antes numeric;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer no caixa.'; end if;
  if v_valor <= 0 then raise exception 'Informe o valor da saída.'; end if;
  if v_valor > 100000 then raise exception 'Valor da saída muito alto.'; end if;
  v_rotulo := case v_motivo when 'compra_mercadoria' then 'Compra de mercadoria' when 'servico' then 'Pagamento de serviço' when 'outro' then 'Outra saída'
                else null end;
  if v_rotulo is null then raise exception 'Motivo da saída inválido.'; end if;
  if v_motivo = 'outro' and length(v_desc) < 3 then raise exception 'Escreva o motivo da saída.'; end if;
  if length(v_desc) > 200 then raise exception 'Descrição muito longa (até 200 letras).'; end if;
  -- uma saída por vez: o saldo "antes" fica certo mesmo com dois aparelhos
  perform pg_advisory_xact_lock(hashtext('deusede.saida_caixa'));
  v_antes := deusede.saldo_caixa();
  insert into deusede.caixa_movimentos (origem, valor, descricao)
  values ('saida_pdv', -v_valor, v_rotulo || case when v_desc <> '' then ': ' || v_desc else '' end)
  returning id into v_id;
  insert into deusede.caixa_saidas_saldo (movimento_id, saldo_antes, saldo_depois) values (v_id, v_antes, v_antes - v_valor);
  return jsonb_build_object('id', v_id, 'valor', v_valor, 'saldo_antes', v_antes, 'saldo_caixa', deusede.saldo_caixa());
end $$;

-- p: { id }: desfaz uma saída lançada errado (o dinheiro volta ao saldo)
create or replace function deusede.estornar_saida_caixa(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare m deusede.caixa_movimentos; v_id bigint; v_antes numeric;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador desfaz saída do caixa.'; end if;
  perform pg_advisory_xact_lock(hashtext('deusede.saida_caixa'));
  select * into m from deusede.caixa_movimentos where id = (p ->> 'id')::bigint and origem = 'saida_pdv' and valor < 0 for update;
  if m.id is null then raise exception 'Saída não encontrada.'; end if;
  if exists (select 1 from deusede.caixa_movimentos where origem = 'saida_pdv' and valor > 0 and descricao like 'Estorno da saída #' || m.id || ':%') then
    raise exception 'Esta saída já foi desfeita.';
  end if;
  v_antes := deusede.saldo_caixa();
  insert into deusede.caixa_movimentos (origem, valor, descricao)
  values ('saida_pdv', -m.valor, 'Estorno da saída #' || m.id || ': ' || m.descricao)
  returning id into v_id;
  insert into deusede.caixa_saidas_saldo (movimento_id, saldo_antes, saldo_depois) values (v_id, v_antes, v_antes - m.valor);
  return jsonb_build_object('ok', true, 'saldo_caixa', deusede.saldo_caixa());
end $$;

-- p: { de, ate } -> saídas do PDV no período, com o saldo antes/depois
create or replace function deusede.listar_saidas_caixa(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()));
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
  v_fin boolean := deusede.pode_ver_financeiro();
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', m.id, 'data', m.data, 'created_at', m.created_at, 'valor', -m.valor, 'descricao', m.descricao,
        'quem', nullif(btrim(pf.nome), ''),
        'saldo_antes', case when v_fin then coalesce(g.saldo_antes, x.saldo_depois + (-m.valor)) end,
        'saldo_depois', case when v_fin then coalesce(g.saldo_depois, x.saldo_depois) end,
        'saldo_guardado', g.movimento_id is not null,
        'estornada', exists (select 1 from deusede.caixa_movimentos e where e.origem = 'saida_pdv' and e.valor > 0
                                and e.descricao like 'Estorno da saída #' || m.id || ':%'))
      order by m.created_at desc)
      from deusede.caixa_movimentos m
      left join deusede.perfis pf on pf.id = m.created_by
      left join deusede.caixa_saidas_saldo g on g.movimento_id = m.id
      -- saídas antigas: saldo pelo extrato (soma de tudo o que conta no saldo até ela)
      left join lateral (
        select coalesce(sum(o.valor), 0) as saldo_depois from deusede.caixa_movimentos o
         where o.id <= m.id and o.origem in ('venda', 'estorno_venda', 'saida_pdv')
      ) x on g.movimento_id is null and v_fin
     where m.origem = 'saida_pdv' and m.valor < 0 and m.data between v_de and v_ate), '[]');
end $$;

-- saldo do caixa agora (só para quem vê o financeiro; os outros recebem null)
create or replace function deusede.saldo_caixa_pdv(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao caixa.'; end if;
  return jsonb_build_object('saldo', case when deusede.pode_ver_financeiro() then deusede.saldo_caixa() end);
end $$;

grant execute on function deusede.registrar_saida_caixa(jsonb), deusede.estornar_saida_caixa(jsonb), deusede.listar_saidas_caixa(jsonb), deusede.saldo_caixa_pdv(jsonb) to authenticated;
revoke execute on function deusede.registrar_saida_caixa(jsonb), deusede.estornar_saida_caixa(jsonb), deusede.listar_saidas_caixa(jsonb), deusede.saldo_caixa_pdv(jsonb) from anon, public;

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
