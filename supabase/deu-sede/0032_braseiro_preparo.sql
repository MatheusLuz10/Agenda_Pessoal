-- =====================================================================
-- DEU SEDE! — Migração 0032: preparo do dia e custos do BRASEIRO.
--
-- A antiga aba "Na brasa" (fila de comandas) virou o PREPARO DO DIA, dentro
-- do Gerenciar (senha do ADM):
--   * insumos ganham o tipo "ingrediente" (farinha, bacon, tomate...) e a
--     PERDA % (o que se perde ao limpar a carne);
--   * braseiro_config_custos: custo extra por espeto (palito, tempero,
--     embalagem), carvão por dia e a margem usada para sugerir o preço;
--   * braseiro_preparos: cada preparo salvo (quanto foi preparado, quanto
--     custou cada item e as compras do dia), para o histórico e para
--     comparar com o que foi vendido no PDV;
--   * a compra digitada no preparo entra no estoque já descontando a perda;
--   * braseiro_definir_preco: troca só o preço do item (preço sugerido);
--   * a venda não trava mais por falta de insumo no estoque do Braseiro
--     (o saldo pode ficar negativo e aparece no controle).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0031. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- ---------- Insumos: tipo "ingrediente" e perda %
alter table deusede.braseiro_insumos drop constraint if exists braseiro_insumos_tipo_check;
alter table deusede.braseiro_insumos add constraint braseiro_insumos_tipo_check check (tipo in ('carne','descartavel','ingrediente'));
alter table deusede.braseiro_insumos add column if not exists perda_pct numeric(5,2) not null default 0;
alter table deusede.braseiro_insumos drop constraint if exists braseiro_insumos_perda_check;
alter table deusede.braseiro_insumos add constraint braseiro_insumos_perda_check check (perda_pct >= 0 and perda_pct < 100);

create or replace function deusede.braseiro_salvar_insumo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_id uuid:=deusede.uid(p,'id'); v_nome text:=btrim(coalesce(deusede.txt(p,'nome'),''));
  v_tipo text:=deusede.txt(p,'tipo'); v_unidade text:=deusede.txt(p,'unidade');
  v_minimo numeric:=coalesce(deusede.num(p,'minimo'),0); v_perda numeric:=deusede.num(p,'perda_pct');
  v_row deusede.braseiro_insumos; v_key uuid:=deusede.uid(p,'chave_idempotencia');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador gerencia o estoque do Braseiro.'; end if;
  if length(v_nome)<2 or length(v_nome)>100 then raise exception 'Informe um nome entre 2 e 100 letras.'; end if;
  if v_tipo not in ('carne','descartavel','ingrediente') then raise exception 'Tipo de insumo inválido.'; end if;
  if v_unidade not in ('g','unidade') then raise exception 'Unidade inválida.'; end if;
  if v_minimo<0 then raise exception 'Estoque mínimo inválido.'; end if;
  if v_perda is not null and (v_perda<0 or v_perda>=100) then raise exception 'A perda precisa ficar entre 0%% e 99%%.'; end if;
  if v_id is null and v_key is not null then select * into v_row from deusede.braseiro_insumos where chave_idempotencia=v_key; if found then return to_jsonb(v_row); end if; end if;
  if v_id is null then
    insert into deusede.braseiro_insumos(nome,tipo,unidade,minimo,perda_pct,chave_idempotencia)
      values(v_nome,v_tipo,v_unidade,v_minimo,coalesce(v_perda,0),v_key) returning * into v_row;
  else
    update deusede.braseiro_insumos set nome=v_nome,tipo=v_tipo,unidade=v_unidade,minimo=v_minimo,perda_pct=coalesce(v_perda,perda_pct)
      where id=v_id returning * into v_row;
    if not found then raise exception 'Insumo não encontrado.'; end if;
  end if;
  return to_jsonb(v_row);
end $$;

-- estoque com perda e custo (último preço pago e preço médio, por g ou por unidade, já com a perda)
create or replace function deusede.braseiro_estoque(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.tipo, lower(x.nome)), '[]') from (
    select i.id, i.nome, i.tipo, i.unidade, i.minimo, i.ativo, i.perda_pct,
      coalesce(sum(m.quantidade),0) as saldo,
      coalesce(sum(m.quantidade) filter (where m.tipo='compra' or m.tipo='ajuste' and m.quantidade>0),0) as comprado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='venda'),0) as vendido,
      coalesce(sum(-m.quantidade) filter (where m.tipo='desperdicio'),0) as desperdicado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='consumo_proprio'),0) as consumo_proprio,
      (select c.valor_total/c.quantidade from deusede.braseiro_compras c where c.insumo_id=i.id order by c.comprado_em desc limit 1) as custo_ultimo,
      (select sum(c.valor_total)/nullif(sum(c.quantidade),0) from deusede.braseiro_compras c where c.insumo_id=i.id) as custo_medio
    from deusede.braseiro_insumos i left join deusede.braseiro_movimentos m on m.insumo_id=i.id
    where i.ativo and deusede.pode_editar() group by i.id
  ) x
$$;

-- ---------- Configuração dos custos (uma linha só)
create table if not exists deusede.braseiro_config_custos (
  id smallint primary key default 1 check (id = 1),
  extra_por_espeto numeric(10,2) not null default 0 check (extra_por_espeto >= 0),
  carvao_por_dia numeric(10,2) not null default 0 check (carvao_por_dia >= 0),
  margem_pct numeric(5,2) not null default 60 check (margem_pct >= 0 and margem_pct < 100),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into deusede.braseiro_config_custos (id) values (1) on conflict (id) do nothing;
alter table deusede.braseiro_config_custos enable row level security;
revoke all on deusede.braseiro_config_custos from anon, authenticated;
grant all on deusede.braseiro_config_custos to service_role;

create or replace function deusede.braseiro_config_custos(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select case when deusede.pode_editar() then
    (select jsonb_build_object('extra_por_espeto',extra_por_espeto,'carvao_por_dia',carvao_por_dia,'margem_pct',margem_pct)
       from deusede.braseiro_config_custos where id=1)
  else jsonb_build_object('sem_acesso',true) end
$$;

create or replace function deusede.braseiro_salvar_config_custos(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_extra numeric:=deusede.num(p,'extra_por_espeto'); v_carvao numeric:=deusede.num(p,'carvao_por_dia'); v_margem numeric:=deusede.num(p,'margem_pct');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera os custos do Braseiro.'; end if;
  if v_extra is not null and v_extra<0 then raise exception 'O custo extra por espeto não pode ser negativo.'; end if;
  if v_carvao is not null and v_carvao<0 then raise exception 'O carvão por dia não pode ser negativo.'; end if;
  if v_margem is not null and (v_margem<0 or v_margem>=100) then raise exception 'A margem precisa ficar entre 0%% e 99%%.'; end if;
  insert into deusede.braseiro_config_custos (id) values (1) on conflict (id) do nothing;
  update deusede.braseiro_config_custos
     set extra_por_espeto=round(coalesce(v_extra,extra_por_espeto),2), carvao_por_dia=round(coalesce(v_carvao,carvao_por_dia),2),
         margem_pct=round(coalesce(v_margem,margem_pct),2), updated_at=now(), updated_by=auth.uid()
   where id=1;
  return deusede.braseiro_config_custos('{}');
end $$;

-- ---------- Trocar só o preço de um item (preço sugerido ou digitado)
create or replace function deusede.braseiro_definir_preco(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_preco numeric:=deusede.num(p,'preco'); v_item deusede.braseiro_itens;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.'; end if;
  if v_preco is null or v_preco<0 then raise exception 'Informe o preço.'; end if;
  if v_preco>100000 then raise exception 'Preço muito alto.'; end if;
  update deusede.braseiro_itens set preco=round(v_preco,2), updated_at=now(), updated_by=auth.uid()
   where id=deusede.uid(p,'item_id') returning * into v_item;
  if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  return to_jsonb(v_item);
end $$;

-- ---------- Preparos salvos
create table if not exists deusede.braseiro_preparos (
  id uuid primary key default gen_random_uuid(),
  chave_idempotencia uuid not null unique,
  dia date not null,
  -- [{item_id, nome, categoria, quantidade, custo_unitario, preco_venda}]
  itens jsonb not null,
  -- [{insumo_id, nome, unidade, quantidade_comprada, quantidade_util, valor_total, perda_pct, compra_id}]
  compras jsonb not null default '[]',
  custo_total numeric(14,2) not null default 0 check (custo_total >= 0),
  receita_prevista numeric(14,2) not null default 0 check (receita_prevista >= 0),
  extra_por_espeto numeric(10,2) not null default 0,
  carvao numeric(10,2) not null default 0,
  observacoes text not null default '' check (length(observacoes) <= 300),
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index if not exists braseiro_preparos_dia_idx on deusede.braseiro_preparos (dia desc, criado_em desc);
alter table deusede.braseiro_preparos enable row level security;
revoke all on deusede.braseiro_preparos from anon, authenticated;
grant all on deusede.braseiro_preparos to service_role;

-- p: { chave_idempotencia, dia?, itens: [{item_id, quantidade, custo_unitario}],
--      compras?: [{insumo_id, quantidade (g ou un compradas), valor_total, perda_pct?}],
--      custo_total, receita_prevista?, extra_por_espeto?, carvao?, observacoes? }
create or replace function deusede.braseiro_salvar_preparo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=deusede.uid(p,'chave_idempotencia'); v_dia date:=coalesce((p->>'dia')::date, current_date);
  v_row deusede.braseiro_preparos; it jsonb; v_itens jsonb:='[]'; v_compras jsonb:='[]';
  v_qtd numeric; v_custo numeric; v_item deusede.braseiro_itens; v_ins deusede.braseiro_insumos;
  v_valor numeric; v_perda numeric; v_util numeric; v_compra jsonb; v_receita numeric:=0; v_custo_total numeric:=deusede.num(p,'custo_total');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador salva o preparo do Braseiro.'; end if;
  if v_chave is null then raise exception 'Envio sem identificação (chave_idempotencia).'; end if;
  select * into v_row from deusede.braseiro_preparos where chave_idempotencia=v_chave;
  if found then return to_jsonb(v_row); end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' then raise exception 'Informe quanto vai preparar.'; end if;
  if v_custo_total is null or v_custo_total<0 then raise exception 'Custo total inválido.'; end if;

  for it in select value from jsonb_array_elements(p->'itens') loop
    v_qtd:=deusede.num(it,'quantidade'); v_custo:=coalesce(deusede.num(it,'custo_unitario'),0);
    continue when v_qtd is null or v_qtd=0;
    if v_qtd<0 or v_custo<0 then raise exception 'Quantidade ou custo inválido no preparo.'; end if;
    select * into v_item from deusede.braseiro_itens where id=deusede.uid(it,'item_id');
    if not found then raise exception 'Item do cardápio não encontrado.'; end if;
    v_itens:=v_itens||jsonb_build_object('item_id',v_item.id,'nome',v_item.nome,'categoria',v_item.categoria,
      'quantidade',v_qtd,'custo_unitario',round(v_custo,4),'preco_venda',v_item.preco);
    v_receita:=v_receita+v_item.preco*v_qtd;
  end loop;
  if jsonb_array_length(v_itens)=0 then raise exception 'Informe quanto vai preparar de pelo menos um item.'; end if;

  -- compras do dia: entram no estoque já sem a perda
  if jsonb_typeof(p->'compras')='array' then
    for it in select value from jsonb_array_elements(p->'compras') loop
      v_qtd:=deusede.num(it,'quantidade'); v_valor:=deusede.num(it,'valor_total');
      continue when coalesce(v_qtd,0)=0 and coalesce(v_valor,0)=0;
      if v_qtd is null or v_qtd<=0 then raise exception 'Informe quanto foi comprado.'; end if;
      if v_valor is null or v_valor<0 then raise exception 'Informe o valor da compra.'; end if;
      select * into v_ins from deusede.braseiro_insumos where id=deusede.uid(it,'insumo_id') and ativo;
      if not found then raise exception 'Insumo da compra não encontrado.'; end if;
      v_perda:=coalesce(deusede.num(it,'perda_pct'),v_ins.perda_pct);
      if v_perda<0 or v_perda>=100 then raise exception 'A perda precisa ficar entre 0%% e 99%%.'; end if;
      if v_perda<>v_ins.perda_pct then update deusede.braseiro_insumos set perda_pct=v_perda where id=v_ins.id; end if;
      v_util:=round(v_qtd*(1-v_perda/100),3);
      v_compra:=deusede.braseiro_registrar_compra(jsonb_build_object(
        'insumo_id',v_ins.id,'quantidade',v_util,'valor_total',v_valor,'fornecedor','',
        'observacoes','Preparo de '||to_char(v_dia,'DD/MM')||': comprado '||trim_scale(v_qtd)||case when v_ins.unidade='g' then ' g' else ' un' end
          ||case when v_perda>0 then ', perda de '||trim_scale(v_perda)||'%' else '' end,
        'chave_idempotencia',md5(v_chave::text||':compra:'||v_ins.id::text)::uuid));
      v_compras:=v_compras||jsonb_build_object('insumo_id',v_ins.id,'nome',v_ins.nome,'unidade',v_ins.unidade,
        'quantidade_comprada',v_qtd,'quantidade_util',v_util,'valor_total',round(v_valor,2),'perda_pct',v_perda,'compra_id',v_compra->>'id');
    end loop;
  end if;

  insert into deusede.braseiro_preparos(chave_idempotencia,dia,itens,compras,custo_total,receita_prevista,extra_por_espeto,carvao,observacoes)
  values(v_chave,v_dia,v_itens,v_compras,round(v_custo_total,2),round(v_receita,2),
    round(coalesce(deusede.num(p,'extra_por_espeto'),0),2),round(coalesce(deusede.num(p,'carvao'),0),2),
    left(btrim(coalesce(deusede.txt(p,'observacoes'),'')),300))
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function deusede.braseiro_excluir_preparo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador apaga preparos.'; end if;
  delete from deusede.braseiro_preparos where id=deusede.uid(p,'id');
  if not found then raise exception 'Preparo não encontrado.'; end if;
  return jsonb_build_object('excluido',true);
end $$;

-- histórico: preparos + o que foi vendido no PDV em cada dia (só vendas concluídas)
create or replace function deusede.braseiro_preparos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=deusede as $$
declare v_dias int:=greatest(1,least(coalesce((p->>'dias')::int,30),365)); v_inicio date;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso',true,'preparos','[]'::jsonb,'vendidos','[]'::jsonb); end if;
  v_inicio:=current_date-(v_dias-1);
  return jsonb_build_object('periodo_dias',v_dias,
    'preparos',coalesce((select jsonb_agg(to_jsonb(x) order by x.dia desc, x.criado_em desc) from (
      select id,dia,itens,compras,custo_total,receita_prevista,extra_por_espeto,carvao,observacoes,criado_em
      from deusede.braseiro_preparos where dia>=v_inicio) x),'[]'),
    'vendidos',coalesce((select jsonb_agg(to_jsonb(x)) from (
      select v.criada_em::date as dia, vi.item_id, sum(vi.quantidade) as quantidade
      from deusede.braseiro_venda_itens vi join deusede.braseiro_vendas v on v.id=vi.venda_id
      where v.status='concluida' and v.criada_em::date>=v_inicio and vi.item_id is not null
      group by v.criada_em::date, vi.item_id) x),'[]'));
end $$;

-- ---------- Venda não trava por falta de insumo do Braseiro (saldo pode ficar negativo)
create or replace function deusede.braseiro_registrar_comanda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=coalesce(deusede.uid(p,'chave_idempotencia'),gen_random_uuid()); v_venda deusede.braseiro_vendas;
  v_total numeric:=0; v_forma text:=coalesce(deusede.txt(p,'forma_pagamento'),'dinheiro'); x jsonb; r record;
  v_qtd numeric; v_custo numeric; v_id uuid;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para vender.'; end if;
  select * into v_venda from deusede.braseiro_vendas where chave_idempotencia=v_chave;
  if found then return to_jsonb(v_venda); end if;
  if jsonb_typeof(p->'itens') is distinct from 'array' or jsonb_array_length(p->'itens')=0 then raise exception 'Adicione itens à comanda.'; end if;
  if v_forma not in ('dinheiro','pix','debito','credito','outro') then raise exception 'Forma de pagamento inválida.'; end if;
  for x in select value from jsonb_array_elements(p->'itens') loop
    v_id:=deusede.uid(x,'item_id'); v_qtd:=deusede.num(x,'quantidade');
    if v_qtd is null or v_qtd<=0 or not exists(select 1 from deusede.braseiro_itens where id=v_id and not esgotado) then raise exception 'Item ou quantidade inválida.'; end if;
    select v_total+round(i.preco*v_qtd,2) into v_total from deusede.braseiro_itens i where i.id=v_id;
  end loop;
  insert into deusede.braseiro_vendas(chave_idempotencia,forma_pagamento,total) values(v_chave,v_forma,v_total) returning * into v_venda;
  for x in select value from jsonb_array_elements(p->'itens') loop
    v_id:=deusede.uid(x,'item_id'); v_qtd:=deusede.num(x,'quantidade');
    insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal)
      select v_venda.id,id,nome,v_qtd,preco,round(preco*v_qtd,2) from deusede.braseiro_itens where id=v_id;
  end loop;
  for r in
    select q.insumo_id,sum(q.quantidade) quantidade from (
      select rec.insumo_id,rec.quantidade*deusede.num(it,'quantidade') quantidade from jsonb_array_elements(p->'itens') it
        join deusede.braseiro_receitas rec on rec.item_id=deusede.uid(it,'item_id')
    ) q group by q.insumo_id order by q.insumo_id
  loop
    perform 1 from deusede.braseiro_insumos where id=r.insumo_id for update;
    select coalesce(sum(valor_total)/nullif(sum(quantidade),0),0) into v_custo from deusede.braseiro_compras where insumo_id=r.insumo_id;
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
      values(r.insumo_id,'venda',-r.quantidade,v_custo,'Venda Braseiro #'||v_venda.numero,v_venda.id);
  end loop;
  -- Bebidas ligadas ao estoque DEU SEDE também usam a venda/baixa oficial do PDV.
  if exists(select 1 from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null) then
    perform deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia',v_chave,'forma_pagamento',v_forma,'cliente','Braseiro',
      'observacoes','Venda da comanda Braseiro #'||v_venda.numero,
      'itens',(select jsonb_agg(jsonb_build_object('produto_id',i.produto_estoque_id,'unidade_venda','unidade',
        'quantidade',deusede.num(it,'quantidade')*i.unidades_estoque,'preco_unitario',i.preco/i.unidades_estoque))
        from jsonb_array_elements(p->'itens') it join deusede.braseiro_itens i on i.id=deusede.uid(it,'item_id') where i.produto_estoque_id is not null)
    ));
  end if;
  return to_jsonb(v_venda);
end $$;

grant execute on function deusede.braseiro_salvar_insumo(jsonb), deusede.braseiro_estoque(jsonb),
  deusede.braseiro_config_custos(jsonb), deusede.braseiro_salvar_config_custos(jsonb),
  deusede.braseiro_definir_preco(jsonb), deusede.braseiro_salvar_preparo(jsonb),
  deusede.braseiro_excluir_preparo(jsonb), deusede.braseiro_preparos(jsonb),
  deusede.braseiro_registrar_comanda(jsonb) to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.proname like 'braseiro_%' and p.prokind='f'
  loop execute format('alter function %s set timezone to %L',f.assinatura,'America/Sao_Paulo'); end loop;
end $$;
