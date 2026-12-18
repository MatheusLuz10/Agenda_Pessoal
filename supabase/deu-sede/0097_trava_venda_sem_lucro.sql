-- =====================================================================
-- 0097: TRAVA DE VENDA SEM LUCRO (alerta de emergência).
--
-- O app não deixa vender, nem colocar preço, igual ou abaixo do custo.
--
-- Custo usado (o mesmo dos combos, 0095): o "Preço de custo" do cadastro
-- (produtos.custo_referencia); só se ele estiver vazio vale o custo da
-- última entrada do estoque. Combo = soma dos produtos de dentro.
-- Sem custo conhecido, nada é barrado (não dá para saber o lucro).
--
-- O que trava (gatilhos, valem para qualquer tela e para o modo offline
-- quando a venda chega ao banco):
--   * venda (venda_itens): item com preço <= custo. Inclui combo, promoção,
--     preço digitado no caixa, desconto no item e item "Outro" com custo
--     (copão, churrasquinho). A linha "Taxa do cartão ... paga pela loja"
--     (preço 0, custo = taxa) é custo da loja, não venda: passa.
--   * venda com desconto no total (vendas): total <= custo dos produtos.
--   * comanda (comanda_itens): lançar item com preço <= custo.
--   * pedido do site (site_pedidos): item com preço <= custo. O cliente vê
--     só "indisponível no momento", sem custo.
--   * preço no cadastro (produtos): só quando o PREÇO muda (ou o produto é
--     reativado). A entrada de nota que sobe o custo NÃO é barrada (é fato);
--     o produto passa a aparecer no alerta e a venda dele fica travada.
--   * promoção "leve N por R$ X" (promocoes_produto) e combo (combos,
--     combo_itens; conferido no fim da gravação).
--
-- itens_sem_lucro(): lista o que está ativo hoje com preço <= custo
-- (alerta de emergência no topo do app).
--
-- NÃO MUDA: registrar_venda, salvar_produto, salvar_combo, tabelas, dados.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function deusede.custo_referencia_venda(p_produto uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(
    (select pr.custo_referencia from deusede.produtos pr where pr.id = p_produto),
    deusede.custo_atual(p_produto))
$$;
revoke execute on function deusede.custo_referencia_venda(uuid) from anon, public;
grant execute on function deusede.custo_referencia_venda(uuid) to authenticated;

create or replace function deusede.custo_referencia_combo(p_combo uuid)
returns numeric language sql stable security definer set search_path = deusede as $$
  select coalesce(sum(ci.quantidade * coalesce(deusede.custo_referencia_venda(ci.produto_id), 0)), 0)
    from deusede.combo_itens ci where ci.combo_id = p_combo
$$;
revoke execute on function deusede.custo_referencia_combo(uuid) from anon, public;
grant execute on function deusede.custo_referencia_combo(uuid) to authenticated;

create or replace function deusede.reais_texto(v numeric)
returns text language sql immutable as $$
  select 'R$ ' || replace(to_char(round(coalesce(v, 0), 2), 'FM999999990.00'), '.', ',')
$$;

-- O app reconhece o começo "ALERTA DE EMERGÊNCIA" e mostra o aviso em destaque.
-- Quem não cuida de preço (atendente) não vê o custo: só que o preço não cobre.
create or replace function deusede.erro_sem_lucro(p_nome text, p_preco numeric, p_custo numeric, p_venda boolean default true)
returns text language sql stable set search_path = deusede as $$
  select format(
    'ALERTA DE EMERGÊNCIA: %s sem lucro. "%s" sai a %s %s. %s',
    case when p_venda then 'venda' else 'preço' end,
    p_nome, deusede.reais_texto(p_preco),
    case when deusede.pode_editar() then 'e custa ' || deusede.reais_texto(p_custo) else 'e não cobre o custo' end,
    case when not p_venda
      then 'NÃO foi salvo: coloque um preço maior que o custo (ou corrija o custo, se estiver errado).'
      when deusede.pode_editar()
      then 'A venda NÃO foi feita: corrija o preço de venda (ou o custo no cadastro, se estiver errado).'
      else 'A venda NÃO foi feita: chame o responsável para corrigir o preço.' end)
$$;

-- ---------------------------------------------------------------------
-- VENDA: cada item
-- ---------------------------------------------------------------------
create or replace function deusede.tg_venda_item_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_custo numeric;
begin
  if new.combo_id is not null then
    v_custo := deusede.custo_referencia_combo(new.combo_id);
  elsif new.produto_id is not null then
    v_custo := deusede.custo_referencia_venda(new.produto_id) * greatest(coalesce(new.unidades_por_item, 1), 1);
  elsif new.produto_nome ilike 'Taxa do cartão%paga pela loja%' then
    return new; -- taxa da maquininha paga pela loja: é custo, não venda
  else
    v_custo := new.custo_unitario * greatest(coalesce(new.unidades_por_item, 1), 1);
  end if;
  if coalesce(v_custo, 0) > 0 and new.preco_unitario is not null and new.preco_unitario <= v_custo then
    raise exception '%', deusede.erro_sem_lucro(new.produto_nome, new.preco_unitario, v_custo);
  end if;
  return new;
end $$;

-- roda depois de venda_item_custo_churrasquinho (ordem alfabética), que preenche o custo do churrasquinho
drop trigger if exists venda_item_trava_lucro on deusede.venda_itens;
create trigger venda_item_trava_lucro before insert on deusede.venda_itens
  for each row execute function deusede.tg_venda_item_trava_lucro();

-- ---------------------------------------------------------------------
-- VENDA: desconto no total (conferido no fim, com todos os itens gravados)
-- ---------------------------------------------------------------------
create or replace function deusede.tg_venda_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_custo numeric;
begin
  if coalesce(new.desconto, 0) <= 0 then return null; end if;
  select coalesce(sum(case
           when vi.combo_id is not null then deusede.custo_referencia_combo(vi.combo_id) * vi.quantidade
           when vi.produto_id is not null then coalesce(deusede.custo_referencia_venda(vi.produto_id), 0) * vi.quantidade_unidades
           when vi.produto_nome ilike 'Taxa do cartão%' then 0
           else coalesce(vi.custo_unitario, 0) * vi.quantidade_unidades
         end), 0)
    into v_custo
    from deusede.venda_itens vi where vi.venda_id = new.id;
  if v_custo > 0 and new.total <= v_custo then
    raise exception 'ALERTA DE EMERGÊNCIA: venda sem lucro. Com o desconto de %, a venda fica em % e %. A venda NÃO foi feita: diminua o desconto.',
      deusede.reais_texto(new.desconto), deusede.reais_texto(new.total),
      case when deusede.pode_editar() then 'os produtos custam ' || deusede.reais_texto(v_custo) else 'não cobre o custo dos produtos' end;
  end if;
  return null;
end $$;

drop trigger if exists venda_trava_lucro on deusede.vendas;
create constraint trigger venda_trava_lucro after insert on deusede.vendas
  deferrable initially deferred
  for each row execute function deusede.tg_venda_trava_lucro();

-- ---------------------------------------------------------------------
-- COMANDA: lançar item
-- ---------------------------------------------------------------------
create or replace function deusede.tg_comanda_item_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_custo numeric;
begin
  if new.combo_id is not null then
    v_custo := deusede.custo_referencia_combo(new.combo_id);
  elsif new.produto_id is not null then
    select deusede.custo_referencia_venda(pr.id) * case when new.unidade_venda = 'embalagem' then pr.unidades_por_embalagem else 1 end
      into v_custo from deusede.produtos pr where pr.id = new.produto_id;
  else
    return new; -- item avulso da comanda: sem custo conhecido
  end if;
  if coalesce(v_custo, 0) > 0 and new.preco_unitario is not null and new.preco_unitario <= v_custo then
    raise exception '%', replace(deusede.erro_sem_lucro(new.descricao, new.preco_unitario, v_custo),
      'A venda NÃO foi feita', 'NÃO foi lançado na comanda');
  end if;
  return new;
end $$;

drop trigger if exists comanda_item_trava_lucro on deusede.comanda_itens;
create trigger comanda_item_trava_lucro before insert on deusede.comanda_itens
  for each row execute function deusede.tg_comanda_item_trava_lucro();

-- ---------------------------------------------------------------------
-- PEDIDO DO SITE: o cliente não vê custo, só que o item está indisponível
-- ---------------------------------------------------------------------
create or replace function deusede.tg_site_pedido_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  x jsonb;
  v_id uuid;
  v_custo numeric;
begin
  if jsonb_typeof(new.itens) is distinct from 'array' then return new; end if;
  for x in select value from jsonb_array_elements(new.itens) loop
    v_id := nullif(x ->> 'produto_id', '')::uuid;
    if v_id is null then continue; end if;
    if coalesce((x ->> 'combo')::boolean, false) then
      v_custo := deusede.custo_referencia_combo(v_id);
    else
      select deusede.custo_referencia_venda(pr.id) * case when x ->> 'unidade_venda' = 'embalagem' then pr.unidades_por_embalagem else 1 end
        into v_custo from deusede.produtos pr where pr.id = v_id;
    end if;
    if coalesce(v_custo, 0) > 0 and nullif(x ->> 'preco', '')::numeric <= v_custo then
      raise exception 'Um item do pedido está indisponível no momento: "%". Tire ele do carrinho ou chame no WhatsApp.', coalesce(x ->> 'nome', 'item');
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists site_pedido_trava_lucro on deusede.site_pedidos;
create trigger site_pedido_trava_lucro before insert on deusede.site_pedidos
  for each row execute function deusede.tg_site_pedido_trava_lucro();

-- ---------------------------------------------------------------------
-- PREÇO NO CADASTRO: só quando o preço muda ou o produto volta a ficar ativo
-- ---------------------------------------------------------------------
create or replace function deusede.tg_produto_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_custo numeric;
begin
  if not coalesce(new.ativo, true) or coalesce(new.consumo_interno, false) then return new; end if;
  if tg_op = 'UPDATE' and coalesce(old.ativo, true)
     and new.preco_venda is not distinct from old.preco_venda
     and new.preco_venda_embalagem is not distinct from old.preco_venda_embalagem then
    return new; -- só o custo mudou (ex.: nota): não barra; aparece no alerta
  end if;
  v_custo := coalesce(new.custo_referencia, case when tg_op = 'UPDATE' then deusede.custo_atual(new.id) end);
  if coalesce(v_custo, 0) <= 0 then return new; end if;
  if new.preco_venda is not null and new.preco_venda <= v_custo then
    raise exception '%', deusede.erro_sem_lucro(new.nome, new.preco_venda, v_custo, false);
  end if;
  if new.preco_venda_embalagem is not null and coalesce(new.unidades_por_embalagem, 1) > 1
     and new.preco_venda_embalagem <= v_custo * new.unidades_por_embalagem then
    raise exception '%', deusede.erro_sem_lucro(
      new.nome || ' (embalagem com ' || new.unidades_por_embalagem || ')', new.preco_venda_embalagem, v_custo * new.unidades_por_embalagem, false);
  end if;
  return new;
end $$;

drop trigger if exists produtos_trava_lucro on deusede.produtos;
create trigger produtos_trava_lucro before insert or update on deusede.produtos
  for each row execute function deusede.tg_produto_trava_lucro();

-- ---------------------------------------------------------------------
-- PROMOÇÃO "leve N por R$ X"
-- ---------------------------------------------------------------------
create or replace function deusede.tg_promocao_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_custo numeric;
  v_nome text;
begin
  if not new.ativo then return new; end if;
  if tg_op = 'UPDATE' and old.ativo and new.preco is not distinct from old.preco
     and new.quantidade is not distinct from old.quantidade and new.produto_id is not distinct from old.produto_id then
    return new;
  end if;
  select pr.nome, deusede.custo_referencia_venda(pr.id) * new.quantidade into v_nome, v_custo
    from deusede.produtos pr where pr.id = new.produto_id;
  if coalesce(v_custo, 0) > 0 and new.preco is not null and new.preco <= v_custo then
    raise exception '%', deusede.erro_sem_lucro(v_nome || ' (promoção ' || new.quantidade || ' por)', new.preco, v_custo, false);
  end if;
  return new;
end $$;

drop trigger if exists promocao_trava_lucro on deusede.promocoes_produto;
create trigger promocao_trava_lucro before insert or update on deusede.promocoes_produto
  for each row execute function deusede.tg_promocao_trava_lucro();

-- ---------------------------------------------------------------------
-- COMBO: conferido no fim da gravação (combo + produtos de dentro)
-- ---------------------------------------------------------------------
create or replace function deusede.tg_combo_trava_lucro()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid;
  cb deusede.combos;
  v_preco numeric;
  v_custo numeric;
begin
  if tg_table_name = 'combos' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.combo_id;
  else
    v_id := new.combo_id;
  end if;
  select * into cb from deusede.combos where id = v_id;
  if not found or not cb.ativo then return null; end if;
  v_preco := deusede.preco_combo(cb.id);
  v_custo := deusede.custo_referencia_combo(cb.id);
  if v_preco is not null and v_custo > 0 and v_preco <= v_custo then
    raise exception '%', deusede.erro_sem_lucro(cb.nome, v_preco, v_custo, false);
  end if;
  return null;
end $$;

drop trigger if exists combos_trava_lucro on deusede.combos;
create constraint trigger combos_trava_lucro after insert or update on deusede.combos
  deferrable initially deferred
  for each row execute function deusede.tg_combo_trava_lucro();
drop trigger if exists combo_itens_trava_lucro on deusede.combo_itens;
create constraint trigger combo_itens_trava_lucro after insert or update or delete on deusede.combo_itens
  deferrable initially deferred
  for each row execute function deusede.tg_combo_trava_lucro();

-- ---------------------------------------------------------------------
-- ALERTA: o que está ativo hoje com preço <= custo
-- ---------------------------------------------------------------------
create or replace function deusede.itens_sem_lucro(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  -- custo é coisa de quem cuida de preço: para o atendente a lista vem vazia
  if not deusede.pode_editar() then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('tipo', t.tipo, 'id', t.id, 'nome', t.nome, 'preco', t.preco, 'custo', round(t.custo, 2))
                     order by t.ordem, lower(t.nome))
    from (
      select 1 as ordem, 'produto' as tipo, pr.id, pr.nome, pr.preco_venda as preco, deusede.custo_referencia_venda(pr.id) as custo
        from deusede.produtos pr
       where pr.ativo and not coalesce(pr.consumo_interno, false) and pr.preco_venda is not null
      union all
      select 1, 'produto', pr.id, pr.nome || ' (embalagem com ' || pr.unidades_por_embalagem || ')', pr.preco_venda_embalagem,
             deusede.custo_referencia_venda(pr.id) * pr.unidades_por_embalagem
        from deusede.produtos pr
       where pr.ativo and not coalesce(pr.consumo_interno, false) and pr.preco_venda_embalagem is not null and pr.unidades_por_embalagem > 1
      union all
      select 2, 'combo', cb.id, cb.nome, deusede.preco_combo(cb.id), deusede.custo_referencia_combo(cb.id)
        from deusede.combos cb where cb.ativo
      union all
      select 3, 'promocao', pp.id, pr.nome || ' (promoção ' || pp.quantidade || ' por)', pp.preco,
             deusede.custo_referencia_venda(pr.id) * pp.quantidade
        from deusede.promocoes_produto pp join deusede.produtos pr on pr.id = pp.produto_id
       where pp.ativo and pr.ativo
    ) t
    where t.preco is not null and coalesce(t.custo, 0) > 0 and t.preco <= t.custo
  ), '[]'::jsonb);
end $$;
grant execute on function deusede.itens_sem_lucro(jsonb) to authenticated;
revoke execute on function deusede.itens_sem_lucro(jsonb) from anon, public;
