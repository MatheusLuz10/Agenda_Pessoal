-- =====================================================================
-- 0103: PAGAR PARTE DA COMANDA POR VALOR.
-- Além de escolher os produtos (0088), dá para pagar um VALOR da comanda
-- (ex.: "toma R$ 50 por conta"). O valor fica anotado na comanda, com a forma
-- (dinheiro, PIX, débito, crédito), e a comanda mostra "Já pago" e "Falta".
-- Quando a comanda é recebida no PDV, a venda sai com TODOS os itens (estoque,
-- custo, lucro e trava sem lucro como sempre) e o pagamento da venda já leva
-- esses valores (pagamento dividido). Assim a venda e o caixa ficam com o
-- total certo, e o pago por valor não é cobrado de novo.
--
-- NOVO: tabela comanda_pagamentos; funções comanda_pagar_valor e
--   comanda_desfazer_pagamento; comandas_listar devolve também "pago" e
--   "pagamentos"; gatilho na comanda:
--     * fechou (venda concluída): os pagamentos ficam "usado" com a chave da venda;
--     * cancelar com valor pago: não deixa (desfaça os pagamentos antes).
-- NÃO MUDA: vendas, venda_itens, estoque, caixa, produtos, preços, comandas e
--   itens que já existem (nenhum valor do banco é alterado). registrar_venda,
--   comanda_fechar, comanda_baixar_itens e comanda_cancelar continuam iguais.
-- Só com internet (como lançar item na comanda).
-- Rodar depois da 0101 (ou da 0102). Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.comanda_pagamentos (
  id uuid primary key default gen_random_uuid(),
  comanda_id uuid not null references deusede.comandas (id) on delete restrict,
  forma text not null check (forma in ('dinheiro', 'pix', 'debito', 'credito', 'outro')),
  valor numeric(14, 2) not null check (valor > 0),
  -- aberto: ainda na comanda; usado: foi na venda que fechou a comanda; desfeito: lançado por engano
  status text not null default 'aberto' check (status in ('aberto', 'usado', 'desfeito')),
  feito_por text,
  feito_em timestamptz not null default now(),
  venda_chave uuid,
  desfeito_por text,
  desfeito_em timestamptz,
  motivo text,
  chave_idempotencia uuid not null unique
);
create index if not exists comanda_pagamentos_comanda on deusede.comanda_pagamentos (comanda_id) where status = 'aberto';
alter table deusede.comanda_pagamentos enable row level security;
revoke all on deusede.comanda_pagamentos from anon, authenticated;
grant all on deusede.comanda_pagamentos to service_role;

-- quanto já foi pago por valor (e ainda está na comanda)
create or replace function deusede.comanda_pago(p_comanda uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(round(sum(valor), 2), 0) from deusede.comanda_pagamentos where comanda_id = p_comanda and status = 'aberto'
$$;
revoke execute on function deusede.comanda_pago(uuid) from anon, public;
grant execute on function deusede.comanda_pago(uuid) to authenticated;

-- p: { comanda_id, forma, valor, quem, chave_idempotencia }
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
  if v.status <> 'aberta' then raise exception 'Esta comanda não está aberta.'; end if;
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

-- p: { id, quem, motivo }  (lançado por engano: fica guardado como "desfeito")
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
  if g.status <> 'aberto' or v.status <> 'aberta' then raise exception 'Este pagamento já foi para uma venda: não dá para desfazer aqui.'; end if;
  update deusede.comanda_pagamentos
     set status = 'desfeito', desfeito_em = now(),
         desfeito_por = nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''),
         motivo = nullif(btrim(coalesce(deusede.txt(p, 'motivo'), '')), '')
   where id = g.id;
  return jsonb_build_object('ok', true, 'pago', deusede.comanda_pago(v.id));
end $$;
revoke execute on function deusede.comanda_desfazer_pagamento(jsonb) from anon, public;
grant execute on function deusede.comanda_desfazer_pagamento(jsonb) to authenticated;

-- A comanda fechou (a venda do PDV levou os pagamentos): ficam "usado".
-- Cancelar com valor pago não pode: o dinheiro já foi recebido.
create or replace function deusede.comanda_pagamentos_status()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare v_pago numeric;
begin
  if new.status = old.status then return new; end if;
  if new.status = 'cancelada' then
    v_pago := deusede.comanda_pago(new.id);
    if v_pago > 0 then
      raise exception 'Esta comanda tem % pagos por valor. Desfaça os pagamentos antes de cancelar.', deusede.reais_texto(v_pago);
    end if;
  elsif new.status = 'fechada' then
    update deusede.comanda_pagamentos set status = 'usado', venda_chave = new.venda_chave
     where comanda_id = new.id and status = 'aberto';
  end if;
  return new;
end $$;
drop trigger if exists comandas_pagamentos_status on deusede.comandas;
create trigger comandas_pagamentos_status after update of status on deusede.comandas
  for each row execute function deusede.comanda_pagamentos_status();

-- a mesma lista de antes (0072) + "pago" e "pagamentos" (os que ainda estão na comanda)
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
       where c.status = 'aberta' or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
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
