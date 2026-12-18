-- =====================================================================
-- 0100: CUSTO DO COPÃO AUTOMÁTICO, PELO CUSTO DO ESTOQUE.
--
-- Antes: o custo de cada copão era um número fixo digitado em
-- Produtos → Copão (ex.: Dreher R$ 4,52). Se a bebida subisse, o custo
-- ficava velho.
--
-- Agora: no "config:copao" cada tipo diz qual produto do estoque é a
-- bebida (bebida_produto_id) e há uma lista de "insumos" iguais para
-- todos (energético, copo, gelo, canudo). Ao gravar a venda, o banco
-- calcula o custo do copão com o custo de hoje de cada produto
-- (custo_referencia_venda: o mesmo custo que as outras vendas usam):
--   bebida: custo da garrafa ÷ ml da garrafa × ml do copão
--   insumo com produto: custo do produto × fração (ex.: Baly 2L × 0,15 = 300 ml)
--   insumo sem produto: valor fixo (ex.: canudo R$ 0,05)
-- Se faltar algum dado, fica o custo que veio do PDV (como antes).
--
-- NÃO MUDA: vendas já gravadas, estoque, produtos, preços.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function deusede.custo_copao(p_nome text)
returns numeric language plpgsql stable security definer
set search_path = deusede as $$
declare
  v_cfg jsonb;
  v_tipo jsonb;
  v_ins jsonb;
  v_ml numeric;
  v_garrafa numeric;
  v_c numeric;
  v_total numeric;
begin
  -- só o copão lançado pelo botão: "Copão · Tipo · 100 ml"
  if p_nome is null or p_nome !~* '^cop[aã]o · .+ · ' then return null; end if;
  select r.dados into v_cfg from deusede.rascunhos r
   where r.chave = 'config:copao' order by r.updated_at desc limit 1;
  if v_cfg is null then return null; end if;
  select t into v_tipo from jsonb_array_elements(coalesce(v_cfg -> 'tipos', '[]'::jsonb)) t
   where lower(trim(t ->> 'nome')) = lower(trim(split_part(p_nome, ' · ', 2))) limit 1;
  if v_tipo is null or coalesce(v_tipo ->> 'bebida_produto_id', '') !~ '^[0-9a-f-]{36}$' then return null; end if;

  -- ml: o do nome da venda; se não tiver, o do cadastro
  v_ml := coalesce(nullif(regexp_replace(split_part(p_nome, ' · ', 3), '[^0-9]', '', 'g'), '')::numeric,
                   nullif(v_tipo ->> 'ml', '')::numeric);
  v_garrafa := nullif(v_tipo ->> 'garrafa_ml', '')::numeric;
  v_c := deusede.custo_referencia_venda((v_tipo ->> 'bebida_produto_id')::uuid);
  if v_c is null or v_ml is null or coalesce(v_garrafa, 0) <= 0 then return null; end if;
  v_total := v_c / v_garrafa * v_ml;

  for v_ins in select * from jsonb_array_elements(coalesce(v_cfg -> 'insumos', '[]'::jsonb)) loop
    if coalesce(v_ins ->> 'produto_id', '') ~ '^[0-9a-f-]{36}$' then
      v_c := deusede.custo_referencia_venda((v_ins ->> 'produto_id')::uuid);
      if v_c is null then return null; end if;
      v_total := v_total + v_c * coalesce(nullif(v_ins ->> 'fracao', '')::numeric, 0);
    else
      v_total := v_total + coalesce(nullif(v_ins ->> 'valor', '')::numeric, 0);
    end if;
  end loop;
  return round(v_total, 2);
end $$;
grant execute on function deusede.custo_copao(text) to authenticated;
revoke execute on function deusede.custo_copao(text) from anon, public;

-- Na venda: o copão leva o custo calculado agora.
create or replace function deusede.tg_venda_item_custo_copao()
returns trigger language plpgsql security definer
set search_path = deusede as $$
declare v numeric;
begin
  if new.produto_id is null and new.combo_id is null then
    v := deusede.custo_copao(new.produto_nome);
    if v is not null then new.custo_unitario := v; end if;
  end if;
  return new;
end $$;

-- o nome faz rodar antes da trava de lucro (venda_item_trava_lucro)
drop trigger if exists venda_item_custo_copao on deusede.venda_itens;
create trigger venda_item_custo_copao before insert on deusede.venda_itens
  for each row execute function deusede.tg_venda_item_custo_copao();

-- Tela Produtos → Copão: o custo de hoje de cada tipo.
create or replace function deusede.custos_copao(p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer
set search_path = deusede as $$
declare v_cfg jsonb;
begin
  if auth.uid() is null or not deusede.pode_ler() then
    raise exception 'Seu usuário não tem acesso ao DEU SEDE!.';
  end if;
  select r.dados into v_cfg from deusede.rascunhos r
   where r.chave = 'config:copao' order by r.updated_at desc limit 1;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'nome', t ->> 'nome',
             'custo', deusede.custo_copao('Copão · ' || (t ->> 'nome') || ' · ' || coalesce(t ->> 'ml', '0') || ' ml')))
      from jsonb_array_elements(coalesce(v_cfg -> 'tipos', '[]'::jsonb)) t), '[]'::jsonb);
end $$;
grant execute on function deusede.custos_copao(jsonb) to authenticated;
revoke execute on function deusede.custos_copao(jsonb) from anon, public;
