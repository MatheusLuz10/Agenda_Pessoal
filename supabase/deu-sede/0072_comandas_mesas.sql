-- =====================================================================
-- DEU SEDE! — Migração 0072: COMANDAS POR MESA (PDV).
--
-- O QUE MUDA NO BANCO DA DEU SEDE! (só ACRESCENTA, nada existente muda):
--   * tabelas novas: comandas, comanda_itens e comanda_config (quantas mesas);
--   * funções novas: comandas_listar, comanda_abrir, comanda_adicionar_itens,
--     comanda_remover_item, comanda_cancelar, comanda_fechar,
--     comanda_config_salvar;
--   * comanda_fechar entra na lista do que funciona sem internet (vai junto
--     com a venda na fila).
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, contas, Braseiro.
-- A comanda NÃO mexe no estoque nem no caixa: ao fechar, os itens viram uma
-- venda normal no PDV (registrar_venda), e só aí sai do estoque e entra no caixa.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0071. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.comanda_config (
  id integer primary key default 1 check (id = 1),
  qtd_mesas integer not null default 10 check (qtd_mesas between 0 and 200)
);
insert into deusede.comanda_config (id) values (1) on conflict (id) do nothing;

create sequence if not exists deusede.comandas_numero_seq;
create table if not exists deusede.comandas (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('deusede.comandas_numero_seq'),
  -- mesa numerada (1..N) e/ou nome livre (balcão, cliente)
  mesa integer check (mesa is null or mesa between 1 and 200),
  nome text check (nome is null or length(btrim(nome)) between 1 and 60),
  status text not null default 'aberta' check (status in ('aberta', 'fechada', 'cancelada')),
  aberta_por text,
  aberta_em timestamptz not null default now(),
  fechada_em timestamptz,
  -- a venda do PDV que fechou a comanda (chave da venda; acha a venda depois)
  venda_chave uuid,
  motivo_cancelamento text,
  chave_idempotencia uuid not null unique default gen_random_uuid(),
  check (mesa is not null or nome is not null)
);
-- uma comanda aberta por mesa
create unique index if not exists comandas_mesa_aberta_uk on deusede.comandas (mesa) where status = 'aberta' and mesa is not null;

create table if not exists deusede.comanda_itens (
  id uuid primary key default gen_random_uuid(),
  comanda_id uuid not null references deusede.comandas (id) on delete cascade,
  produto_id uuid references deusede.produtos (id) on delete set null,
  combo_id uuid references deusede.combos (id) on delete set null,
  descricao text not null check (length(btrim(descricao)) >= 1),
  unidade_venda text not null default 'unidade' check (unidade_venda in ('unidade', 'embalagem')),
  quantidade numeric(12, 3) not null check (quantidade > 0),
  -- preço na hora em que foi lançado
  preco_unitario numeric(14, 2) not null check (preco_unitario >= 0),
  lancado_por text,
  lancado_em timestamptz not null default now(),
  -- cada envio do aparelho tem uma chave: reenviar não duplica
  chave uuid not null unique default gen_random_uuid()
);
create index if not exists comanda_itens_comanda_idx on deusede.comanda_itens (comanda_id);

-- Produto ou combo apagado (excluir de vez, juntar produtos, excluir/limpar
-- combos): o item da comanda fica com a descrição e o preço e vira "Outro" no
-- PDV, em vez de travar a exclusão. Refeito aqui para quem já tinha a tabela.
alter table deusede.comanda_itens drop constraint if exists comanda_itens_produto_id_fkey;
alter table deusede.comanda_itens add constraint comanda_itens_produto_id_fkey
  foreign key (produto_id) references deusede.produtos (id) on delete set null;
alter table deusede.comanda_itens drop constraint if exists comanda_itens_combo_id_fkey;
alter table deusede.comanda_itens add constraint comanda_itens_combo_id_fkey
  foreign key (combo_id) references deusede.combos (id) on delete set null;

do $$
declare t text;
begin
  foreach t in array array['comanda_config', 'comandas', 'comanda_itens'] loop
    execute format('alter table deusede.%I enable row level security', t);
    execute format('revoke all on deusede.%I from anon, authenticated', t);
    execute format('grant all on deusede.%I to service_role', t);
  end loop;
end $$;
revoke all on sequence deusede.comandas_numero_seq from anon, authenticated;

-- p: { status?: aberta | todas } -> { qtd_mesas, comandas: [...com itens e total] }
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
            from deusede.comanda_itens i where i.comanda_id = c.id), '[]'))
        order by c.mesa nulls last, c.aberta_em)
        from deusede.comandas c
       where c.status = 'aberta' or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
end $$;

-- p: { mesa?, nome?, quem?, chave_idempotencia? } -> comanda
create or replace function deusede.comanda_abrir(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := coalesce(deusede.uid(p, 'chave_idempotencia'), gen_random_uuid());
  v_mesa integer := (p ->> 'mesa')::integer;
  v_nome text := nullif(btrim(coalesce(deusede.txt(p, 'nome'), '')), '');
  v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where chave_idempotencia = v_chave;
  if found then return to_jsonb(v); end if;
  if v_mesa is null and v_nome is null then raise exception 'Escolha a mesa ou escreva um nome para a comanda.'; end if;
  if v_mesa is not null and v_mesa > (select qtd_mesas from deusede.comanda_config where id = 1) then raise exception 'Mesa % não existe.', v_mesa; end if;
  if v_mesa is not null and exists (select 1 from deusede.comandas where mesa = v_mesa and status = 'aberta') then
    raise exception 'A mesa % já tem comanda aberta.', v_mesa;
  end if;
  if length(coalesce(v_nome, '')) > 60 then raise exception 'Nome muito longo (até 60 letras).'; end if;
  insert into deusede.comandas (mesa, nome, aberta_por, chave_idempotencia)
  values (v_mesa, v_nome, nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), v_chave)
  returning * into v;
  return to_jsonb(v);
end $$;

-- p: { comanda_id, quem?, itens: [{ chave, produto_id? | combo_id? | descricao, unidade_venda?, quantidade, preco_unitario }] }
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

-- p: { item_id }
create or replace function deusede.comanda_remover_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_status text;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select c.status into v_status from deusede.comanda_itens i join deusede.comandas c on c.id = i.comanda_id where i.id = deusede.uid(p, 'item_id');
  if v_status is null then raise exception 'Item não encontrado.'; end if;
  if v_status <> 'aberta' then raise exception 'A comanda não está mais aberta.'; end if;
  delete from deusede.comanda_itens where id = deusede.uid(p, 'item_id');
  return jsonb_build_object('ok', true);
end $$;

-- p: { id, motivo }
create or replace function deusede.comanda_cancelar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status <> 'aberta' then raise exception 'Esta comanda não está aberta.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'motivo'), ''))) < 3 then raise exception 'Escreva o motivo do cancelamento.'; end if;
  update deusede.comandas set status = 'cancelada', fechada_em = now(), motivo_cancelamento = btrim(deusede.txt(p, 'motivo')) where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- p: { id, venda_chave }: a venda do PDV foi feita; a comanda fecha (pode vir da fila sem internet)
create or replace function deusede.comanda_fechar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.comandas;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status = 'fechada' then return jsonb_build_object('ok', true); end if;
  if v.status <> 'aberta' then raise exception 'Esta comanda foi cancelada.'; end if;
  update deusede.comandas set status = 'fechada', fechada_em = coalesce(deusede.feito_em(), now()), venda_chave = deusede.uid(p, 'venda_chave') where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- p: { qtd_mesas }
create or replace function deusede.comanda_config_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_qtd integer := (p ->> 'qtd_mesas')::integer;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda as mesas.'; end if;
  if v_qtd is null or v_qtd < 0 or v_qtd > 200 then raise exception 'Informe de 0 a 200 mesas.'; end if;
  if exists (select 1 from deusede.comandas where status = 'aberta' and mesa > v_qtd) then
    raise exception 'Há comanda aberta numa mesa acima de %. Feche antes.', v_qtd;
  end if;
  update deusede.comanda_config set qtd_mesas = v_qtd where id = 1;
  return jsonb_build_object('qtd_mesas', v_qtd);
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
    'braseiro_registrar_venda_pdv', 'registrar_saida_caixa', 'comanda_fechar'
  ]
$$;

grant execute on function deusede.comandas_listar(jsonb), deusede.comanda_abrir(jsonb), deusede.comanda_adicionar_itens(jsonb),
  deusede.comanda_remover_item(jsonb), deusede.comanda_cancelar(jsonb), deusede.comanda_fechar(jsonb), deusede.comanda_config_salvar(jsonb) to authenticated;
revoke execute on function deusede.comandas_listar(jsonb), deusede.comanda_abrir(jsonb), deusede.comanda_adicionar_itens(jsonb),
  deusede.comanda_remover_item(jsonb), deusede.comanda_cancelar(jsonb), deusede.comanda_fechar(jsonb), deusede.comanda_config_salvar(jsonb) from anon, public;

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
