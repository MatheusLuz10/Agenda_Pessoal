-- =====================================================================
-- 0107: COPÃO BAIXA A GARRAFA DO ESTOQUE.
-- (Na nuvem tem o nome deusede_0105_copao_baixa_garrafa, aplicada em 24/12.
-- NÃO precisa rodar na nuvem de novo.)
-- Pedido do dono (24/12): cada copão vendido soma os ml da bebida; quando
-- completa uma garrafa, sai 1 garrafa do estoque. Usa a configuração do
-- copão (rascunhos: config:copao). Cancelar a venda desfaz a conta.
-- Copão digitado à mão (sem "Copão · Tipo · ml") não conta.
-- Rodar depois da 0100. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.copao_garrafa_aberta (
  produto_id uuid primary key references deusede.produtos(id) on delete cascade,
  ml_usado numeric not null default 0 check (ml_usado >= 0),
  atualizado_em timestamptz not null default now()
);
create table if not exists deusede.copao_usos (
  venda_item_id uuid primary key references deusede.venda_itens(id) on delete cascade,
  produto_id uuid not null references deusede.produtos(id) on delete cascade,
  ml numeric not null check (ml > 0),
  garrafa_ml numeric not null check (garrafa_ml > 0),
  estornado_em timestamptz,
  criado_em timestamptz not null default now()
);
alter table deusede.copao_garrafa_aberta enable row level security;
alter table deusede.copao_usos enable row level security;
revoke all on deusede.copao_garrafa_aberta, deusede.copao_usos from public, anon, authenticated;

create or replace function deusede.copao_somar_ml(p_produto uuid, p_ml numeric, p_garrafa numeric, p_motivo text)
returns void language plpgsql security definer set search_path to 'deusede' as $f$
declare v_ml numeric; v_n numeric;
begin
  insert into deusede.copao_garrafa_aberta (produto_id) values (p_produto) on conflict do nothing;
  select ml_usado into v_ml from deusede.copao_garrafa_aberta where produto_id = p_produto for update;
  v_ml := v_ml + p_ml;
  v_n := floor(v_ml / p_garrafa);  -- positivo: garrafas completadas; negativo: devolver (cancelamento)
  if v_n <> 0 then
    insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, motivo)
    values (p_produto, case when v_n > 0 then 'saida' else 'entrada' end,
            case when v_n > 0 then 'venda' else 'estorno_venda' end,
            -v_n, deusede.custo_fifo(p_produto, abs(v_n)), p_motivo);
    v_ml := v_ml - v_n * p_garrafa;
  end if;
  update deusede.copao_garrafa_aberta set ml_usado = v_ml, atualizado_em = now() where produto_id = p_produto;
end $f$;

create or replace function deusede.tg_copao_baixa_garrafa()
returns trigger language plpgsql security definer set search_path to 'deusede' as $f$
declare v_cfg jsonb; v_tipo jsonb; v_ml numeric; v_garrafa numeric; v_prod uuid;
begin
  if new.produto_id is not null or new.combo_id is not null or new.produto_nome !~* '^cop[aã]o · .+ · ' then return null; end if;
  -- erro aqui nunca pode impedir a venda
  begin
    select r.dados into v_cfg from deusede.rascunhos r where r.chave = 'config:copao' order by r.updated_at desc limit 1;
    select t into v_tipo from jsonb_array_elements(coalesce(v_cfg -> 'tipos', '[]'::jsonb)) t
     where lower(trim(t ->> 'nome')) = lower(trim(split_part(new.produto_nome, ' · ', 2))) limit 1;
    if v_tipo is null or coalesce(v_tipo ->> 'bebida_produto_id', '') !~ '^[0-9a-f-]{36}$' then return null; end if;
    v_prod := (v_tipo ->> 'bebida_produto_id')::uuid;
    v_ml := coalesce(nullif(regexp_replace(split_part(new.produto_nome, ' · ', 3), '[^0-9]', '', 'g'), '')::numeric,
                     nullif(v_tipo ->> 'ml', '')::numeric) * new.quantidade;
    v_garrafa := nullif(v_tipo ->> 'garrafa_ml', '')::numeric;
    if coalesce(v_ml, 0) <= 0 or coalesce(v_garrafa, 0) <= 0 then return null; end if;
    insert into deusede.copao_usos (venda_item_id, produto_id, ml, garrafa_ml) values (new.id, v_prod, v_ml, v_garrafa);
    perform deusede.copao_somar_ml(v_prod, v_ml, v_garrafa, 'Garrafa completada em copões');
  exception when others then
    raise warning 'copao_baixa_garrafa: %', sqlerrm;
  end;
  return null;
end $f$;

create or replace function deusede.tg_copao_venda_cancelada()
returns trigger language plpgsql security definer set search_path to 'deusede' as $f$
declare u record;
begin
  begin
    for u in select c.* from deusede.copao_usos c join deusede.venda_itens i on i.id = c.venda_item_id
              where i.venda_id = new.id and c.estornado_em is null for update of c loop
      update deusede.copao_usos set estornado_em = now() where venda_item_id = u.venda_item_id;
      perform deusede.copao_somar_ml(u.produto_id, -u.ml, u.garrafa_ml, 'Copão cancelado: garrafa devolvida');
    end loop;
  exception when others then
    raise warning 'copao_venda_cancelada: %', sqlerrm;
  end;
  return null;
end $f$;

revoke all on function deusede.copao_somar_ml(uuid, numeric, numeric, text) from public, anon, authenticated;
revoke all on function deusede.tg_copao_baixa_garrafa() from public, anon, authenticated;
revoke all on function deusede.tg_copao_venda_cancelada() from public, anon, authenticated;

drop trigger if exists venda_item_copao_baixa_garrafa on deusede.venda_itens;
create trigger venda_item_copao_baixa_garrafa after insert on deusede.venda_itens
  for each row execute function deusede.tg_copao_baixa_garrafa();
drop trigger if exists venda_copao_cancelada on deusede.vendas;
create trigger venda_copao_cancelada after update of status on deusede.vendas
  for each row when (new.status = 'cancelada' and old.status is distinct from 'cancelada')
  execute function deusede.tg_copao_venda_cancelada();
