-- Controle operacional do Braseiro: insumos, compras, receitas e resultado.
-- Rodar no SQL Editor depois das migrações 0027 e 0028.

create table if not exists deusede.braseiro_insumos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 100),
  tipo text not null check (tipo in ('carne','descartavel')),
  unidade text not null check (unidade in ('g','unidade')),
  minimo numeric(14,3) not null default 0 check (minimo >= 0),
  ativo boolean not null default true,
  chave_idempotencia uuid unique,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists deusede.braseiro_compras (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references deusede.braseiro_insumos(id) on delete restrict,
  quantidade numeric(14,3) not null check (quantidade > 0),
  valor_total numeric(14,2) not null check (valor_total >= 0),
  fornecedor text not null default '',
  observacoes text not null default '',
  comprado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  chave_idempotencia uuid unique
);

create table if not exists deusede.braseiro_movimentos (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references deusede.braseiro_insumos(id) on delete restrict,
  tipo text not null check (tipo in ('compra','venda','desperdicio','consumo_proprio','ajuste')),
  quantidade numeric(14,3) not null check (quantidade <> 0),
  custo_unitario numeric(14,6) not null default 0 check (custo_unitario >= 0),
  motivo text not null default '',
  compra_id uuid references deusede.braseiro_compras(id) on delete restrict,
  venda_id uuid,
  venda_item_id uuid,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  chave_idempotencia uuid unique
);

create table if not exists deusede.braseiro_receitas (
  item_id uuid not null references deusede.braseiro_itens(id) on delete cascade,
  insumo_id uuid not null references deusede.braseiro_insumos(id) on delete restrict,
  quantidade numeric(14,3) not null check (quantidade > 0),
  primary key (item_id, insumo_id)
);

create table if not exists deusede.braseiro_vendas (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  chave_idempotencia uuid not null unique,
  forma_pagamento text not null check (forma_pagamento in ('dinheiro','pix','debito','credito','outro')),
  total numeric(14,2) not null check (total >= 0),
  criada_em timestamptz not null default now(),
  criada_por uuid default auth.uid()
);

create table if not exists deusede.braseiro_venda_itens (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references deusede.braseiro_vendas(id) on delete restrict,
  item_id uuid references deusede.braseiro_itens(id) on delete set null,
  nome text not null,
  quantidade numeric(14,3) not null check (quantidade > 0),
  preco_unitario numeric(14,2) not null check (preco_unitario >= 0),
  subtotal numeric(14,2) not null check (subtotal >= 0)
);

create index if not exists braseiro_mov_insumo_data_idx on deusede.braseiro_movimentos(insumo_id, criado_em desc);
create index if not exists braseiro_vendas_data_idx on deusede.braseiro_vendas(criada_em desc);

alter table deusede.braseiro_insumos enable row level security;
alter table deusede.braseiro_compras enable row level security;
alter table deusede.braseiro_movimentos enable row level security;
alter table deusede.braseiro_receitas enable row level security;
alter table deusede.braseiro_vendas enable row level security;
alter table deusede.braseiro_venda_itens enable row level security;
revoke all on deusede.braseiro_insumos, deusede.braseiro_compras, deusede.braseiro_movimentos,
  deusede.braseiro_receitas, deusede.braseiro_vendas, deusede.braseiro_venda_itens from anon, authenticated;
grant all on deusede.braseiro_insumos, deusede.braseiro_compras, deusede.braseiro_movimentos,
  deusede.braseiro_receitas, deusede.braseiro_vendas, deusede.braseiro_venda_itens to service_role;

create or replace function deusede.braseiro_estoque(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.tipo, lower(x.nome)), '[]') from (
    select i.id, i.nome, i.tipo, i.unidade, i.minimo, i.ativo,
      coalesce(sum(m.quantidade),0) as saldo,
      coalesce(sum(m.quantidade) filter (where m.tipo='compra' or m.tipo='ajuste' and m.quantidade>0),0) as comprado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='venda'),0) as vendido,
      coalesce(sum(-m.quantidade) filter (where m.tipo='desperdicio'),0) as desperdicado,
      coalesce(sum(-m.quantidade) filter (where m.tipo='consumo_proprio'),0) as consumo_proprio
    from deusede.braseiro_insumos i left join deusede.braseiro_movimentos m on m.insumo_id=i.id
    where i.ativo and deusede.pode_editar() group by i.id
  ) x
$$;

create or replace function deusede.braseiro_salvar_insumo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_id uuid:=deusede.uid(p,'id'); v_nome text:=btrim(coalesce(deusede.txt(p,'nome'),''));
  v_tipo text:=deusede.txt(p,'tipo'); v_unidade text:=deusede.txt(p,'unidade');
  v_minimo numeric:=coalesce(deusede.num(p,'minimo'),0); v_row deusede.braseiro_insumos; v_key uuid:=deusede.uid(p,'chave_idempotencia');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador gerencia o estoque do Braseiro.'; end if;
  if length(v_nome)<2 or length(v_nome)>100 then raise exception 'Informe um nome entre 2 e 100 letras.'; end if;
  if v_tipo not in ('carne','descartavel') then raise exception 'Tipo de insumo inválido.'; end if;
  if v_unidade not in ('g','unidade') then raise exception 'Unidade inválida.'; end if;
  if v_minimo<0 then raise exception 'Estoque mínimo inválido.'; end if;
  if v_id is null and v_key is not null then select * into v_row from deusede.braseiro_insumos where chave_idempotencia=v_key; if found then return to_jsonb(v_row); end if; end if;
  if v_id is null then
    insert into deusede.braseiro_insumos(nome,tipo,unidade,minimo,chave_idempotencia) values(v_nome,v_tipo,v_unidade,v_minimo,v_key) returning * into v_row;
  else
    update deusede.braseiro_insumos set nome=v_nome,tipo=v_tipo,unidade=v_unidade,minimo=v_minimo
      where id=v_id returning * into v_row;
    if not found then raise exception 'Insumo não encontrado.'; end if;
  end if;
  return to_jsonb(v_row);
end $$;

create or replace function deusede.braseiro_registrar_compra(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_insumo uuid:=deusede.uid(p,'insumo_id'); v_qtd numeric:=deusede.num(p,'quantidade');
  v_valor numeric:=deusede.num(p,'valor_total'); v_compra deusede.braseiro_compras; v_custo numeric; v_key uuid:=deusede.uid(p,'chave_idempotencia');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador registra compras.'; end if;
  if v_qtd is null or v_qtd<=0 then raise exception 'Informe o peso/quantidade comprado.'; end if;
  if v_valor is null or v_valor<0 then raise exception 'Informe o valor da compra.'; end if;
  if v_key is not null then select * into v_compra from deusede.braseiro_compras where chave_idempotencia=v_key; if found then return to_jsonb(v_compra); end if; end if;
  perform 1 from deusede.braseiro_insumos where id=v_insumo and ativo for update;
  if not found then raise exception 'Insumo não encontrado ou inativo.'; end if;
  v_custo:=v_valor/v_qtd;
  insert into deusede.braseiro_compras(insumo_id,quantidade,valor_total,fornecedor,observacoes,chave_idempotencia)
    values(v_insumo,v_qtd,round(v_valor,2),coalesce(deusede.txt(p,'fornecedor'),''),coalesce(deusede.txt(p,'observacoes'),''),v_key) returning * into v_compra;
  insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,compra_id)
    values(v_insumo,'compra',v_qtd,v_custo,'Compra '||coalesce(deusede.txt(p,'fornecedor'),''),v_compra.id);
  return to_jsonb(v_compra);
end $$;

create or replace function deusede.braseiro_movimentar_insumo(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_id uuid:=deusede.uid(p,'insumo_id'); v_tipo text:=deusede.txt(p,'tipo');
  v_qtd numeric:=deusede.num(p,'quantidade'); v_saldo numeric; v_custo numeric; v_key uuid:=deusede.uid(p,'chave_idempotencia');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador registra saídas e ajustes.'; end if;
  if v_tipo not in ('desperdicio','consumo_proprio','ajuste') then raise exception 'Tipo de movimento inválido.'; end if;
  if v_qtd is null or v_qtd=0 then raise exception 'Informe uma quantidade diferente de zero.'; end if;
  if v_key is not null and exists(select 1 from deusede.braseiro_movimentos where chave_idempotencia=v_key) then return jsonb_build_object('ok',true); end if;
  perform 1 from deusede.braseiro_insumos where id=v_id and ativo for update;
  if not found then raise exception 'Insumo não encontrado ou inativo.'; end if;
  select coalesce(sum(quantidade),0) into v_saldo from deusede.braseiro_movimentos where insumo_id=v_id;
  if v_tipo='ajuste' then
    v_qtd:=v_qtd-v_saldo;
    if v_qtd=0 then raise exception 'A contagem é igual ao saldo atual.'; end if;
  elsif v_qtd<0 then raise exception 'Informe a quantidade como número positivo.';
  elsif v_qtd>v_saldo then raise exception 'Estoque insuficiente (saldo %).',trim_scale(v_saldo);
  else v_qtd:=-v_qtd;
  end if;
  select coalesce(sum(valor_total)/nullif(sum(quantidade),0),0) into v_custo from deusede.braseiro_compras where insumo_id=v_id;
  insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,chave_idempotencia)
    values(v_id,v_tipo,v_qtd,v_custo,coalesce(deusede.txt(p,'motivo'),''),v_key);
  return jsonb_build_object('ok',true);
end $$;

create or replace function deusede.braseiro_salvar_receita(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_item uuid:=deusede.uid(p,'item_id'); v_insumo uuid:=deusede.uid(p,'insumo_id'); v_qtd numeric:=deusede.num(p,'quantidade');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador configura receitas.'; end if;
  if not exists(select 1 from deusede.braseiro_itens where id=v_item) then raise exception 'Item do cardápio não encontrado.'; end if;
  if not exists(select 1 from deusede.braseiro_insumos where id=v_insumo and ativo) then raise exception 'Insumo não encontrado.'; end if;
  if v_qtd is null or v_qtd<=0 then raise exception 'Informe o consumo por item vendido.'; end if;
  insert into deusede.braseiro_receitas(item_id,insumo_id,quantidade) values(v_item,v_insumo,v_qtd)
    on conflict(item_id,insumo_id) do update set quantidade=excluded.quantidade;
  return jsonb_build_object('ok',true);
end $$;

create or replace function deusede.braseiro_excluir_receita(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador configura receitas.'; end if;
  delete from deusede.braseiro_receitas where item_id=deusede.uid(p,'item_id') and insumo_id=deusede.uid(p,'insumo_id');
  return jsonb_build_object('ok',true);
end $$;

create or replace function deusede.braseiro_receitas(p jsonb default '{}')
returns jsonb language sql stable security definer set search_path=deusede as $$
  select coalesce(jsonb_agg(jsonb_build_object('item_id',r.item_id,'insumo_id',r.insumo_id,
    'item_nome',i.nome,'insumo_nome',s.nome,'unidade',s.unidade,'quantidade',r.quantidade)
    order by lower(i.nome),lower(s.nome)),'[]')
  from deusede.braseiro_receitas r join deusede.braseiro_itens i on i.id=r.item_id
  join deusede.braseiro_insumos s on s.id=r.insumo_id where s.ativo and deusede.pode_editar()
$$;

create or replace function deusede.braseiro_registrar_comanda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_chave uuid:=coalesce(deusede.uid(p,'chave_idempotencia'),gen_random_uuid()); v_venda deusede.braseiro_vendas;
  v_total numeric:=0; v_forma text:=coalesce(deusede.txt(p,'forma_pagamento'),'dinheiro'); x jsonb; r record;
  v_saldo numeric; v_qtd numeric; v_custo numeric; v_id uuid;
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
  -- Trava e confere todos os insumos antes de confirmar a venda.
  for r in
    select q.insumo_id,sum(q.quantidade) as quantidade from (
      select rec.insumo_id, rec.quantidade*deusede.num(x,'quantidade') as quantidade
      from jsonb_array_elements(p->'itens') x join deusede.braseiro_receitas rec on rec.item_id=deusede.uid(x,'item_id')
    ) q group by q.insumo_id order by q.insumo_id
  loop
    perform 1 from deusede.braseiro_insumos where id=r.insumo_id for update;
    select coalesce(sum(quantidade),0) into v_saldo from deusede.braseiro_movimentos where insumo_id=r.insumo_id;
    if v_saldo<r.quantidade then raise exception 'Estoque insuficiente de insumo do Braseiro (saldo %, pedido %).',trim_scale(v_saldo),trim_scale(r.quantidade); end if;
  end loop;
  insert into deusede.braseiro_vendas(chave_idempotencia,forma_pagamento,total) values(v_chave,v_forma,v_total) returning * into v_venda;
  for x in select value from jsonb_array_elements(p->'itens') loop
    v_id:=deusede.uid(x,'item_id'); v_qtd:=deusede.num(x,'quantidade');
    insert into deusede.braseiro_venda_itens(venda_id,item_id,nome,quantidade,preco_unitario,subtotal)
      select v_venda.id,id,nome,v_qtd,preco,round(preco*v_qtd,2) from deusede.braseiro_itens where id=v_id;
  end loop;
  for r in
    select q.insumo_id,sum(q.quantidade) quantidade from (
      select rec.insumo_id,rec.quantidade*deusede.num(x,'quantidade') quantidade from jsonb_array_elements(p->'itens') x
        join deusede.braseiro_receitas rec on rec.item_id=deusede.uid(x,'item_id')
    ) q group by q.insumo_id order by q.insumo_id
  loop
    select coalesce(sum(valor_total)/nullif(sum(quantidade),0),0) into v_custo from deusede.braseiro_compras where insumo_id=r.insumo_id;
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
      values(r.insumo_id,'venda',-r.quantidade,v_custo,'Venda Braseiro #'||v_venda.numero,v_venda.id);
  end loop;
  -- Bebidas ligadas ao estoque DEU SEDE também usam a venda/baixa oficial do PDV.
  if exists(select 1 from jsonb_array_elements(p->'itens') x join deusede.braseiro_itens i on i.id=deusede.uid(x,'item_id') where i.produto_estoque_id is not null) then
    perform deusede.registrar_venda(jsonb_build_object(
      'chave_idempotencia',v_chave,'forma_pagamento',v_forma,'cliente','Braseiro',
      'observacoes','Venda da comanda Braseiro #'||v_venda.numero,
      'itens',(select jsonb_agg(jsonb_build_object('produto_id',i.produto_estoque_id,'unidade_venda','unidade',
        'quantidade',deusede.num(x,'quantidade')*i.unidades_estoque,'preco_unitario',i.preco/i.unidades_estoque))
        from jsonb_array_elements(p->'itens') x join deusede.braseiro_itens i on i.id=deusede.uid(x,'item_id') where i.produto_estoque_id is not null)
    ));
  end if;
  return to_jsonb(v_venda);
end $$;

create or replace function deusede.braseiro_painel(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=deusede as $$
declare v_dias int:=greatest(1,least(coalesce((p->>'dias')::int,30),365)); v_inicio timestamptz;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso',true); end if;
  v_inicio:=now()-make_interval(days=>v_dias);
  return jsonb_build_object(
    'periodo_dias',v_dias,
    'vendas',coalesce((select sum(total) from deusede.braseiro_vendas where criada_em>=v_inicio),0),
    'quantidade_vendas',coalesce((select count(*) from deusede.braseiro_vendas where criada_em>=v_inicio),0),
    'custo_vendido',coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.tipo='venda' and m.criado_em>=v_inicio),0)
      +coalesce((select sum(vi.custo_unitario*vi.quantidade_unidades) from deusede.venda_itens vi join deusede.vendas v on v.id=vi.venda_id where v.created_at>=v_inicio and v.observacoes like 'Venda da comanda Braseiro%'),0),
    'desperdicio',coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.tipo='desperdicio' and m.criado_em>=v_inicio),0),
    'consumo_proprio',coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.tipo='consumo_proprio' and m.criado_em>=v_inicio),0),
    'compras',coalesce((select sum(valor_total) from deusede.braseiro_compras where comprado_em>=v_inicio),0),
    'lucro_estimado',coalesce((select sum(v.total) from deusede.braseiro_vendas v where v.criada_em>=v_inicio),0)
      -coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.tipo in ('venda','desperdicio','consumo_proprio') and m.criado_em>=v_inicio),0)
      -coalesce((select sum(vi.custo_unitario*vi.quantidade_unidades) from deusede.venda_itens vi join deusede.vendas v on v.id=vi.venda_id where v.created_at>=v_inicio and v.observacoes like 'Venda da comanda Braseiro%'),0),
    'estoque',deusede.braseiro_estoque('{}'),
    'ultimas_compras',coalesce((select jsonb_agg(to_jsonb(x) order by x.comprado_em desc) from (
      select c.id,c.insumo_id,i.nome insumo_nome,i.unidade,c.quantidade,c.valor_total,c.fornecedor,c.comprado_em
      from deusede.braseiro_compras c join deusede.braseiro_insumos i on i.id=c.insumo_id
      where c.comprado_em>=v_inicio order by c.comprado_em desc limit 30
    ) x),'[]'),
    'ultimas_vendas',coalesce((select jsonb_agg(to_jsonb(v) order by v.criada_em desc) from (select id,numero,total,forma_pagamento,criada_em from deusede.braseiro_vendas where criada_em>=v_inicio order by criada_em desc limit 20) v),'[]'),
    'saidas_recentes',coalesce((select jsonb_agg(to_jsonb(x) order by x.criado_em desc) from (
      select m.id,m.tipo,m.quantidade,m.custo_unitario,m.motivo,m.criado_em,i.nome insumo_nome,i.unidade
      from deusede.braseiro_movimentos m join deusede.braseiro_insumos i on i.id=m.insumo_id
      where m.tipo in ('desperdicio','consumo_proprio') and m.criado_em>=v_inicio
      order by m.criado_em desc limit 30
    ) x),'[]'),
    'vendas_por_item',coalesce((select jsonb_agg(to_jsonb(x) order by x.receita desc) from (
      select i.item_id,coalesce(ci.nome,i.nome) nome,sum(i.quantidade) quantidade,sum(i.subtotal) receita
      from deusede.braseiro_venda_itens i left join deusede.braseiro_itens ci on ci.id=i.item_id
      join deusede.braseiro_vendas v on v.id=i.venda_id where v.criada_em>=v_inicio group by i.item_id,ci.nome,i.nome order by sum(i.subtotal) desc limit 10
    ) x),'[]')
  );
end $$;

grant execute on function deusede.braseiro_estoque(jsonb), deusede.braseiro_painel(jsonb) to authenticated;
grant execute on function deusede.braseiro_receitas(jsonb) to authenticated;
grant execute on function deusede.braseiro_salvar_insumo(jsonb), deusede.braseiro_registrar_compra(jsonb),
  deusede.braseiro_movimentar_insumo(jsonb), deusede.braseiro_salvar_receita(jsonb),
  deusede.braseiro_excluir_receita(jsonb), deusede.braseiro_registrar_comanda(jsonb) to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.proname like 'braseiro_%' and p.prokind='f'
  loop execute format('alter function %s set timezone to %L',f.assinatura,'America/Sao_Paulo'); end loop;
end $$;
