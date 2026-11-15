-- Histórico detalhado de vendas e registro de gastos operacionais do Braseiro.
-- Execute após 0029_braseiro_operacao.sql.

create table if not exists deusede.braseiro_gastos_operacionais (
  id uuid primary key default gen_random_uuid(),
  chave_idempotencia uuid not null unique,
  categoria text not null check (categoria in ('carvao','gas','transporte','manutencao','energia','outros')),
  descricao text not null check (length(btrim(descricao)) between 2 and 160),
  valor numeric(14,2) not null check (valor > 0),
  observacoes text not null default '',
  ocorrido_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index if not exists braseiro_gastos_data_idx on deusede.braseiro_gastos_operacionais(ocorrido_em desc);
alter table deusede.braseiro_vendas add column if not exists status text not null default 'concluida' check (status in ('concluida','cancelada'));
alter table deusede.braseiro_vendas add column if not exists cancelada_em timestamptz;
alter table deusede.braseiro_vendas add column if not exists motivo_cancelamento text;
alter table deusede.braseiro_movimentos drop constraint if exists braseiro_movimentos_tipo_check;
alter table deusede.braseiro_movimentos add constraint braseiro_movimentos_tipo_check check (tipo in ('compra','venda','desperdicio','consumo_proprio','ajuste','estorno_venda'));
alter table deusede.braseiro_gastos_operacionais enable row level security;
revoke all on deusede.braseiro_gastos_operacionais from anon, authenticated;
grant all on deusede.braseiro_gastos_operacionais to service_role;

create or replace function deusede.braseiro_registrar_gasto(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_key uuid:=deusede.uid(p,'chave_idempotencia'); v_categoria text:=deusede.txt(p,'categoria');
  v_descricao text:=btrim(coalesce(deusede.txt(p,'descricao'),'')); v_valor numeric:=deusede.num(p,'valor');
  v_gasto deusede.braseiro_gastos_operacionais;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador registra gastos do Braseiro.'; end if;
  if v_key is null then raise exception 'Chave de operação ausente; atualize a tela e tente novamente.'; end if;
  select * into v_gasto from deusede.braseiro_gastos_operacionais where chave_idempotencia=v_key;
  if found then return to_jsonb(v_gasto); end if;
  if v_categoria not in ('carvao','gas','transporte','manutencao','energia','outros') then raise exception 'Escolha a categoria do gasto.'; end if;
  if length(v_descricao)<2 or length(v_descricao)>160 then raise exception 'Descreva o gasto (2 a 160 caracteres).'; end if;
  if v_valor is null or v_valor<=0 then raise exception 'Informe um valor maior que zero.'; end if;
  insert into deusede.braseiro_gastos_operacionais(chave_idempotencia,categoria,descricao,valor,observacoes,ocorrido_em)
  values(v_key,v_categoria,v_descricao,round(v_valor,2),coalesce(deusede.txt(p,'observacoes'),''),
    coalesce(nullif(p->>'ocorrido_em','')::timestamptz,now())) returning * into v_gasto;
  return to_jsonb(v_gasto);
end $$;

create or replace function deusede.braseiro_gastos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=deusede as $$
declare v_dias int:=greatest(1,least(coalesce((p->>'dias')::int,30),365)); v_inicio timestamptz;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso',true,'total',0,'itens','[]'::jsonb); end if;
  v_inicio:=now()-make_interval(days=>v_dias);
  return jsonb_build_object('periodo_dias',v_dias,
    'total',coalesce((select sum(valor) from deusede.braseiro_gastos_operacionais where ocorrido_em>=v_inicio),0),
    'itens',coalesce((select jsonb_agg(to_jsonb(x) order by x.ocorrido_em desc) from (
      select id,categoria,descricao,valor,observacoes,ocorrido_em from deusede.braseiro_gastos_operacionais
      where ocorrido_em>=v_inicio order by ocorrido_em desc limit 100
    ) x),'[]'));
end $$;

create or replace function deusede.braseiro_vendas(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=deusede as $$
declare v_dias int:=greatest(1,least(coalesce((p->>'dias')::int,30),365)); v_inicio timestamptz;
begin
  if not deusede.pode_editar() then return jsonb_build_object('sem_acesso',true,'itens','[]'::jsonb); end if;
  v_inicio:=now()-make_interval(days=>v_dias);
  return jsonb_build_object('periodo_dias',v_dias,
    'total_vendas',coalesce((select sum(total) from deusede.braseiro_vendas where criada_em>=v_inicio and status='concluida'),0),
    'quantidade_vendas',coalesce((select count(*) from deusede.braseiro_vendas where criada_em>=v_inicio and status='concluida'),0),
    'total_cancelado',coalesce((select sum(total) from deusede.braseiro_vendas where criada_em>=v_inicio and status='cancelada'),0),
    'custo_cancelado',coalesce((select sum(
      coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.venda_id=v.id and m.tipo='venda'),0)
      +coalesce((select sum(vi.custo_unitario*vi.quantidade_unidades) from deusede.vendas dv join deusede.venda_itens vi on vi.venda_id=dv.id where dv.chave_idempotencia=v.chave_idempotencia),0))
      from deusede.braseiro_vendas v where v.criada_em>=v_inicio and v.status='cancelada'),0),
    'itens',coalesce((select jsonb_agg(to_jsonb(x) order by x.criada_em desc) from (
      select v.id,v.numero,v.total,v.forma_pagamento,v.criada_em,v.status,v.cancelada_em,v.motivo_cancelamento,
        coalesce((select sum((-m.quantidade)*m.custo_unitario) from deusede.braseiro_movimentos m where m.venda_id=v.id and m.tipo='venda'),0)
          +coalesce((select sum(vi.custo_unitario*vi.quantidade_unidades) from deusede.vendas dv join deusede.venda_itens vi on vi.venda_id=dv.id where dv.chave_idempotencia=v.chave_idempotencia),0) as custo,
        coalesce((select jsonb_agg(jsonb_build_object('nome',i.nome,'quantidade',i.quantidade,
          'preco_unitario',i.preco_unitario,'subtotal',i.subtotal) order by i.nome)
          from deusede.braseiro_venda_itens i where i.venda_id=v.id),'[]') as itens
      from deusede.braseiro_vendas v where v.criada_em>=v_inicio order by v.criada_em desc limit 100
    ) x),'[]'));
end $$;

create or replace function deusede.braseiro_cancelar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path=deusede as $$
declare v_venda deusede.braseiro_vendas; v_motivo text:=btrim(coalesce(deusede.txt(p,'motivo'),'')); r record; v_deu_sede deusede.vendas;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cancela vendas do Braseiro.'; end if;
  select * into v_venda from deusede.braseiro_vendas where id=deusede.uid(p,'id') for update;
  if not found then raise exception 'Venda do Braseiro não encontrada.'; end if;
  if v_venda.status='cancelada' then
    if v_venda.motivo_cancelamento=v_motivo then return to_jsonb(v_venda); end if;
    raise exception 'Esta comanda já foi cancelada.';
  end if;
  if length(v_motivo)<5 then raise exception 'Informe o motivo do cancelamento (mínimo 5 letras).'; end if;
  select * into v_deu_sede from deusede.vendas where chave_idempotencia=v_venda.chave_idempotencia for update;
  if found and v_deu_sede.status='concluida' then
    perform deusede.cancelar_venda(jsonb_build_object('id',v_deu_sede.id,'motivo','Braseiro: '||v_motivo));
  end if;
  for r in select insumo_id,-quantidade as quantidade,custo_unitario from deusede.braseiro_movimentos where venda_id=v_venda.id and tipo='venda' loop
    insert into deusede.braseiro_movimentos(insumo_id,tipo,quantidade,custo_unitario,motivo,venda_id)
    values(r.insumo_id,'estorno_venda',r.quantidade,r.custo_unitario,'Estorno comanda #'||v_venda.numero||': '||v_motivo,v_venda.id);
  end loop;
  update deusede.braseiro_vendas set status='cancelada',cancelada_em=now(),motivo_cancelamento=v_motivo where id=v_venda.id returning * into v_venda;
  return to_jsonb(v_venda);
end $$;

grant execute on function deusede.braseiro_registrar_gasto(jsonb), deusede.braseiro_cancelar_venda(jsonb) to authenticated;
grant execute on function deusede.braseiro_gastos(jsonb), deusede.braseiro_vendas(jsonb) to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.proname in ('braseiro_registrar_gasto','braseiro_gastos','braseiro_vendas','braseiro_cancelar_venda')
  loop execute format('alter function %s set timezone to %L',f.assinatura,'America/Sao_Paulo'); end loop;
end $$;
