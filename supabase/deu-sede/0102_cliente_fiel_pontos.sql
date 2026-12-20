-- =====================================================================
-- 0102: CLIENTE FIEL — PONTOS QUE VIRAM PRÊMIO (ex.: 1 latinha).
--
-- Pedido do dono (20/12): em vez de desconto no 1º pedido, programa de
-- pontos. O cliente é identificado pelo WhatsApp.
--   * Ganha: N pontos a cada R$ 1 (padrão 1) em pedido do SITE que virou
--     venda no PDV (pedido falso não conta). Compra no BALCÃO só conta se
--     o ADM ligar a chave "pontos no balcão" (começa DESLIGADA) e o
--     atendente informar o WhatsApp do cliente na venda.
--   * Troca: X pontos (padrão 100) = 1 unidade do produto-prêmio, que o
--     ADM escolhe no app. A troca dá baixa nos pontos e no estoque do
--     prêmio (saída de estoque "Prêmio cliente fiel"). NÃO é venda: a
--     trava de venda sem lucro (0098) não entra e o preço do produto
--     não muda.
--   * Validade: cada compra gera pontos que vencem em D dias (padrão 90).
--     A troca usa primeiro os pontos mais antigos.
--   * Venda cancelada ou excluída: os pontos dela saem.
--   * Juntar produtos e excluir produto de vez continuam funcionando com
--     o prêmio: o histórico de pontos guarda o produto sem travar, e o
--     prêmio escolhido fica vazio se o produto sumir (o ADM escolhe outro).
--
-- Tabelas NOVAS: fidelidade_config (1 linha) e fidelidade_movimentos.
-- NÃO MUDA: produtos, preços, estoque, vendas, caixa, pedidos já feitos.
-- Pedidos já concluídos antes desta migração não ganham pontos.
-- Rodar depois da 0101. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.fidelidade_config (
  id int primary key default 1 check (id = 1),
  ativo boolean not null default true,
  pontos_por_real numeric not null default 1 check (pontos_por_real > 0 and pontos_por_real <= 100),
  pontos_premio int not null default 100 check (pontos_premio between 1 and 100000),
  premio_produto_id uuid references deusede.produtos(id) on delete set null,
  validade_dias int not null default 90 check (validade_dias between 1 and 3650),
  balcao_ativo boolean not null default false,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
insert into deusede.fidelidade_config (id) values (1) on conflict (id) do nothing;

create table if not exists deusede.fidelidade_movimentos (
  id bigserial primary key,
  telefone text not null,
  tipo text not null check (tipo in ('ganho', 'troca', 'estorno')),
  pontos int not null check (pontos <> 0),
  origem text check (origem in ('site', 'balcao')),
  venda_id uuid,
  valor_compra numeric,
  validade date,
  -- sem chave estrangeira: o histórico não se altera, então não pode travar
  -- juntar produtos nem excluir produto de vez (o prêmio trocado fica anotado)
  produto_id uuid,
  estoque_movimento_id bigint,
  quem text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index if not exists fidelidade_movimentos_telefone on deusede.fidelidade_movimentos (telefone, criado_em);
-- uma venda ganha pontos uma vez só (e perde uma vez só)
create unique index if not exists fidelidade_ganho_por_venda on deusede.fidelidade_movimentos (venda_id) where tipo = 'ganho';
create unique index if not exists fidelidade_estorno_por_venda on deusede.fidelidade_movimentos (venda_id) where tipo = 'estorno';

alter table deusede.fidelidade_config enable row level security;
alter table deusede.fidelidade_movimentos enable row level security;
revoke all on deusede.fidelidade_config, deusede.fidelidade_movimentos from anon, public;
-- leitura e gravação só pelas funções abaixo (security definer)
revoke insert, update, delete on deusede.fidelidade_config, deusede.fidelidade_movimentos from authenticated;

-- histórico de pontos não se apaga nem se edita (como as vendas)
create or replace function deusede.tg_fidelidade_imutavel()
returns trigger language plpgsql as $$
begin
  raise exception 'O histórico de pontos não pode ser alterado nem apagado.';
end $$;
drop trigger if exists fidelidade_movimentos_imutavel on deusede.fidelidade_movimentos;
create trigger fidelidade_movimentos_imutavel before update or delete on deusede.fidelidade_movimentos
  for each row execute function deusede.tg_fidelidade_imutavel();

-- WhatsApp do jeito que guardamos: só números, sem o 55 do Brasil.
-- (o site guarda "5593...", o atendente pode digitar "(93) 9...": dá o mesmo)
create or replace function deusede.fone_fidelidade(p text)
returns text language sql immutable as $$
  select case
    when d is null or length(d) < 10 then null
    when length(d) in (12, 13) and left(d, 2) = '55' then substr(d, 3)
    else d end
  from (select nullif(ltrim(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '0'), '') d) x
$$;

-- ---------------------------------------------------------------------
-- SALDO: pontos ainda válidos (a troca usa os mais antigos primeiro)
-- ---------------------------------------------------------------------
create or replace function deusede.fidelidade_saldo(p_telefone text)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_tel text := deusede.fone_fidelidade(p_telefone);
  v_hoje date := deusede.data_brasil(now());
  pts int[] := '{}';
  val date[] := '{}';
  vid uuid[] := '{}';
  m record;
  i int;
  falta int;
  usa int;
  v_saldo int := 0;
  v_vence date;
  v_a_vencer int := 0;
begin
  if v_tel is null then return jsonb_build_object('saldo', 0); end if;
  for m in select * from deusede.fidelidade_movimentos where telefone = v_tel order by criado_em, id loop
    if m.pontos > 0 then
      pts := pts || m.pontos; val := val || m.validade; vid := vid || m.venda_id;
    else
      falta := -m.pontos;
      -- estorno: tira primeiro da compra cancelada
      if m.tipo = 'estorno' and m.venda_id is not null then
        for i in 1 .. coalesce(array_length(pts, 1), 0) loop
          if vid[i] = m.venda_id and pts[i] > 0 then
            usa := least(pts[i], falta); pts[i] := pts[i] - usa; falta := falta - usa;
          end if;
        end loop;
      end if;
      -- troca (e o resto do estorno): dos mais antigos ainda válidos naquele dia
      for i in 1 .. coalesce(array_length(pts, 1), 0) loop
        exit when falta <= 0;
        if pts[i] > 0 and val[i] >= deusede.data_brasil(m.criado_em) then
          usa := least(pts[i], falta); pts[i] := pts[i] - usa; falta := falta - usa;
        end if;
      end loop;
    end if;
  end loop;
  for i in 1 .. coalesce(array_length(pts, 1), 0) loop
    if pts[i] > 0 and val[i] >= v_hoje then
      v_saldo := v_saldo + pts[i];
      if v_vence is null or val[i] < v_vence then v_vence := val[i]; v_a_vencer := pts[i];
      elsif val[i] = v_vence then v_a_vencer := v_a_vencer + pts[i]; end if;
    end if;
  end loop;
  return jsonb_build_object('saldo', v_saldo, 'vence_em', v_vence, 'a_vencer', v_a_vencer);
end $$;
revoke execute on function deusede.fidelidade_saldo(text) from anon, public;

-- ---------------------------------------------------------------------
-- GANHAR: pontos de uma venda concluída (uma vez por venda)
-- ---------------------------------------------------------------------
create or replace function deusede.fidelidade_creditar(p_venda uuid, p_telefone text, p_origem text)
returns int language plpgsql security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  v deusede.vendas;
  v_tel text := deusede.fone_fidelidade(p_telefone);
  v_base numeric;
  v_pts int;
begin
  select * into c from deusede.fidelidade_config where id = 1;
  if not coalesce(c.ativo, false) or v_tel is null or p_venda is null then return 0; end if;
  select * into v from deusede.vendas where id = p_venda;
  if not found or v.status <> 'concluida' then return 0; end if;
  if exists (select 1 from deusede.fidelidade_movimentos where venda_id = v.id and tipo = 'ganho') then return 0; end if;
  -- conta o que o cliente comprou: o total sem a taxa do cartão (o frete já fica fora do total)
  select v.total - coalesce(sum(vi.subtotal), 0) into v_base
    from deusede.venda_itens vi where vi.venda_id = v.id and vi.produto_nome ilike 'Taxa do cartão%';
  v_pts := floor(greatest(coalesce(v_base, 0), 0) * c.pontos_por_real)::int;
  if v_pts <= 0 then return 0; end if;
  insert into deusede.fidelidade_movimentos (telefone, tipo, pontos, origem, venda_id, valor_compra, validade)
  values (v_tel, 'ganho', v_pts, p_origem, v.id, v_base, deusede.data_brasil(v.created_at) + c.validade_dias)
  on conflict do nothing;
  return v_pts;
end $$;
revoke execute on function deusede.fidelidade_creditar(uuid, text, text) from anon, public, authenticated;

-- pedido do site concluído com a venda do PDV: ganha pontos
create or replace function deusede.tg_fidelidade_site_pedido()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  v_venda uuid;
begin
  if new.status = 'concluido' and new.venda_chave is not null then
    select id into v_venda from deusede.vendas where chave_idempotencia = new.venda_chave;
    if v_venda is not null then perform deusede.fidelidade_creditar(v_venda, new.telefone, 'site'); end if;
  end if;
  return null;
end $$;
drop trigger if exists fidelidade_site_pedido on deusede.site_pedidos;
create trigger fidelidade_site_pedido after update of status, venda_chave on deusede.site_pedidos
  for each row execute function deusede.tg_fidelidade_site_pedido();

-- venda que chegou depois do pedido (envio atrasado) e venda cancelada ou excluída
create or replace function deusede.tg_fidelidade_venda()
returns trigger language plpgsql security definer set search_path = deusede as $$
declare
  s deusede.site_pedidos;
  g deusede.fidelidade_movimentos;
begin
  if tg_op = 'INSERT' then
    select * into s from deusede.site_pedidos where venda_chave = new.chave_idempotencia and status = 'concluido' limit 1;
    if found then perform deusede.fidelidade_creditar(new.id, s.telefone, 'site'); end if;
  elsif tg_op = 'DELETE' or (new.status = 'cancelada' and old.status is distinct from 'cancelada') then
    -- excluir venda (0059) apaga a venda: os pontos dela saem também
    select * into g from deusede.fidelidade_movimentos where venda_id = old.id and tipo = 'ganho';
    if found then
      insert into deusede.fidelidade_movimentos (telefone, tipo, pontos, origem, venda_id, quem)
      values (g.telefone, 'estorno', -g.pontos, g.origem, old.id,
              case when tg_op = 'DELETE' then 'Venda excluída' else 'Venda cancelada' end)
      on conflict do nothing;
    end if;
  end if;
  return null;
end $$;
-- confere no fim da gravação, com os itens da venda já gravados
drop trigger if exists fidelidade_venda on deusede.vendas;
create constraint trigger fidelidade_venda after insert or update of status or delete on deusede.vendas
  deferrable initially deferred
  for each row execute function deusede.tg_fidelidade_venda();

-- ---------------------------------------------------------------------
-- O QUE O APP CHAMA
-- ---------------------------------------------------------------------
create or replace function deusede.fidelidade_premio_json(c deusede.fidelidade_config)
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case when pr.id is null then null else jsonb_build_object(
    'produto_id', pr.id, 'nome', pr.nome, 'ativo', pr.ativo,
    'custo', deusede.custo_referencia_venda(pr.id),
    'estoque', coalesce((select sum(m.quantidade_unidades) from deusede.estoque_movimentos m where m.produto_id = pr.id), 0)) end
  from (select 1) x left join deusede.produtos pr on pr.id = c.premio_produto_id
$$;
revoke execute on function deusede.fidelidade_premio_json(deusede.fidelidade_config) from anon, public;

-- PDV: pontos do cliente pelo WhatsApp. p: { telefone }
create or replace function deusede.fidelidade_cliente(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  v_tel text := deusede.fone_fidelidade(deusede.txt(p, 'telefone'));
  s jsonb;
  v_saldo int;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pontos dos clientes.'; end if;
  select * into c from deusede.fidelidade_config where id = 1;
  if v_tel is null then return jsonb_build_object('ativo', coalesce(c.ativo, false), 'telefone', null, 'saldo', 0); end if;
  s := deusede.fidelidade_saldo(v_tel);
  v_saldo := (s ->> 'saldo')::int;
  return s || jsonb_build_object(
    'ativo', c.ativo, 'telefone', v_tel,
    'nome', (select sp.nome from deusede.site_pedidos sp where deusede.fone_fidelidade(sp.telefone) = v_tel order by sp.criado_em desc limit 1),
    'pontos_premio', c.pontos_premio, 'premios', v_saldo / c.pontos_premio,
    'falta', greatest(c.pontos_premio - v_saldo, 0),
    'premio', deusede.fidelidade_premio_json(c),
    'pode_trocar', c.ativo and v_saldo >= c.pontos_premio and c.premio_produto_id is not null
                   and coalesce((select ativo from deusede.produtos where id = c.premio_produto_id), false));
end $$;

-- PDV: troca em um toque. p: { telefone, quem? }
create or replace function deusede.fidelidade_trocar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  pr deusede.produtos;
  v_tel text := deusede.fone_fidelidade(deusede.txt(p, 'telefone'));
  v_saldo int;
  v_mov bigint;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não pode trocar pontos.'; end if;
  if v_tel is null then raise exception 'Informe o WhatsApp do cliente com DDD.'; end if;
  select * into c from deusede.fidelidade_config where id = 1;
  if not c.ativo then raise exception 'O programa de pontos está desligado.'; end if;
  select * into pr from deusede.produtos where id = c.premio_produto_id;
  if not found or not pr.ativo then raise exception 'Escolha o produto do prêmio em Cliente fiel (pontos).'; end if;
  -- duas trocas ao mesmo tempo para o mesmo cliente: uma espera a outra
  perform pg_advisory_xact_lock(hashtext('fidelidade:' || v_tel));
  v_saldo := (deusede.fidelidade_saldo(v_tel) ->> 'saldo')::int;
  if v_saldo < c.pontos_premio then
    raise exception 'Pontos insuficientes: o cliente tem % e a troca precisa de %.', v_saldo, c.pontos_premio;
  end if;
  -- baixa de 1 unidade no estoque (não é venda: sem preço, sem caixa)
  insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, motivo, data_movimento)
  values (pr.id, 'saida', 'saida_manual', -1, deusede.custo_referencia_venda(pr.id),
          'Prêmio cliente fiel (troca de ' || c.pontos_premio || ' pontos) — WhatsApp final ' || right(v_tel, 4),
          deusede.data_brasil(now()))
  returning id into v_mov;
  insert into deusede.fidelidade_movimentos (telefone, tipo, pontos, produto_id, estoque_movimento_id, quem)
  values (v_tel, 'troca', -c.pontos_premio, pr.id, v_mov, left(nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''), 60));
  return deusede.fidelidade_cliente(jsonb_build_object('telefone', v_tel)) || jsonb_build_object('trocou', pr.nome);
end $$;

-- PDV: venda no balcão com o WhatsApp do cliente. p: { venda_chave, telefone }
-- Só dá pontos com a chave "pontos no balcão" ligada. Pedido do site já
-- ganha sozinho (não ganha duas vezes).
create or replace function deusede.fidelidade_venda_balcao(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  v_venda uuid;
  v_pts int := 0;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não pode registrar pontos.'; end if;
  select * into c from deusede.fidelidade_config where id = 1;
  if c.ativo and c.balcao_ativo then
    select id into v_venda from deusede.vendas where chave_idempotencia = deusede.uid(p, 'venda_chave');
    if v_venda is not null
       and not exists (select 1 from deusede.site_pedidos where venda_chave = deusede.uid(p, 'venda_chave')) then
      v_pts := deusede.fidelidade_creditar(v_venda, deusede.txt(p, 'telefone'), 'balcao');
    end if;
  end if;
  return jsonb_build_object('pontos', v_pts, 'balcao_ativo', coalesce(c.balcao_ativo, false));
end $$;

-- ADM: configuração, sugestão de prêmio, clientes com pontos e trocas
create or replace function deusede.fidelidade_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos pontos dos clientes.'; end if;
  select * into c from deusede.fidelidade_config where id = 1;
  return jsonb_build_object(
    'config', to_jsonb(c),
    'premio', deusede.fidelidade_premio_json(c),
    -- só sugestão: a lata ativa de menor custo (nada é gravado)
    'sugestao', (select jsonb_build_object('produto_id', pr.id, 'nome', pr.nome, 'custo', deusede.custo_referencia_venda(pr.id))
                   from deusede.produtos pr
                  where pr.ativo and pr.nome ilike '%lata%' and deusede.custo_referencia_venda(pr.id) > 0
                  order by deusede.custo_referencia_venda(pr.id), pr.nome limit 1),
    'clientes', coalesce((
      select jsonb_agg(x order by (x ->> 'saldo')::int desc, x ->> 'telefone')
        from (select deusede.fidelidade_saldo(t.telefone)
                     || jsonb_build_object('telefone', t.telefone,
                          'nome', (select sp.nome from deusede.site_pedidos sp where deusede.fone_fidelidade(sp.telefone) = t.telefone order by sp.criado_em desc limit 1),
                          'ultima_compra', (select max(m.criado_em) from deusede.fidelidade_movimentos m where m.telefone = t.telefone and m.tipo = 'ganho')) as x
                from (select distinct telefone from deusede.fidelidade_movimentos) t) y
       where (x ->> 'saldo')::int > 0), '[]'::jsonb),
    'trocas', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'quando', m.criado_em, 'telefone', m.telefone, 'pontos', -m.pontos,
                                          'produto', pr.nome, 'custo', em.custo_unitario, 'quem', m.quem) order by m.criado_em desc)
        from (select * from deusede.fidelidade_movimentos where tipo = 'troca' order by criado_em desc limit 50) m
        left join deusede.produtos pr on pr.id = m.produto_id
        left join deusede.estoque_movimentos em on em.id = m.estoque_movimento_id), '[]'::jsonb),
    'totais', (select jsonb_build_object(
        'pontos_dados', coalesce(sum(pontos) filter (where tipo = 'ganho'), 0),
        'trocas', count(*) filter (where tipo = 'troca'),
        'clientes', count(distinct telefone))
      from deusede.fidelidade_movimentos));
end $$;

-- ADM: salvar. p: { ativo?, pontos_por_real?, pontos_premio?, premio_produto_id?, validade_dias?, balcao_ativo?, quem? }
create or replace function deusede.fidelidade_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  v_prod uuid;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador muda o programa de pontos.'; end if;
  select * into c from deusede.fidelidade_config where id = 1 for update;
  if p ? 'premio_produto_id' then
    v_prod := deusede.uid(p, 'premio_produto_id');
    if v_prod is not null and not exists (select 1 from deusede.produtos where id = v_prod and ativo) then
      raise exception 'Escolha um produto ativo para o prêmio.';
    end if;
  else
    v_prod := c.premio_produto_id;
  end if;
  if p ? 'pontos_por_real' and coalesce(deusede.num(p, 'pontos_por_real'), 0) <= 0 then raise exception 'Pontos por real: use um número maior que zero.'; end if;
  if p ? 'pontos_premio' and coalesce(deusede.num(p, 'pontos_premio'), 0) < 1 then raise exception 'Pontos do prêmio: use 1 ou mais.'; end if;
  if p ? 'validade_dias' and coalesce(deusede.num(p, 'validade_dias'), 0) < 1 then raise exception 'Validade: use 1 dia ou mais.'; end if;
  update deusede.fidelidade_config set
    ativo = coalesce((p ->> 'ativo')::boolean, ativo),
    pontos_por_real = coalesce(deusede.num(p, 'pontos_por_real'), pontos_por_real),
    pontos_premio = coalesce(deusede.num(p, 'pontos_premio')::int, pontos_premio),
    premio_produto_id = v_prod,
    validade_dias = coalesce(deusede.num(p, 'validade_dias')::int, validade_dias),
    balcao_ativo = coalesce((p ->> 'balcao_ativo')::boolean, balcao_ativo),
    atualizado_em = now(),
    atualizado_por = coalesce(left(nullif(btrim(coalesce(p ->> 'quem', '')), ''), 60), atualizado_por)
  where id = 1;
  return deusede.fidelidade_dados('{}');
end $$;

do $$
declare f text;
begin
  foreach f in array array['deusede.fidelidade_cliente(jsonb)', 'deusede.fidelidade_trocar(jsonb)',
    'deusede.fidelidade_venda_balcao(jsonb)', 'deusede.fidelidade_dados(jsonb)', 'deusede.fidelidade_salvar(jsonb)'] loop
    execute format('alter function %s set timezone to %L', f, 'America/Sao_Paulo');
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- SITE (público): "Meus pontos" pelo WhatsApp do cliente.
-- Mostra só números (saldo, quanto falta, validade): nada de nome,
-- endereço ou compras.
-- ---------------------------------------------------------------------
create or replace function public.deusede_site_pontos(p_telefone text default null)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  c deusede.fidelidade_config;
  v_tel text := deusede.fone_fidelidade(p_telefone);
  s jsonb;
  v_saldo int;
  v_premio text;
begin
  select * into c from deusede.fidelidade_config where id = 1;
  if not coalesce(c.ativo, false) or not coalesce((select publicado from deusede.site_info where id = 1), false) then
    return jsonb_build_object('ativo', false);
  end if;
  select nome into v_premio from deusede.produtos where id = c.premio_produto_id and ativo;
  s := jsonb_build_object('ativo', true, 'pontos_por_real', c.pontos_por_real, 'pontos_premio', c.pontos_premio,
                          'validade_dias', c.validade_dias, 'premio', v_premio);
  if v_tel is null then return s; end if;
  v_saldo := (deusede.fidelidade_saldo(v_tel) ->> 'saldo')::int;
  return s || deusede.fidelidade_saldo(v_tel) || jsonb_build_object(
    'telefone', true, 'premios', case when v_premio is null then 0 else v_saldo / c.pontos_premio end,
    'falta', greatest(c.pontos_premio - v_saldo, 0));
end $$;
alter function public.deusede_site_pontos(text) set timezone to 'America/Sao_Paulo';
revoke all on function public.deusede_site_pontos(text) from public;
grant execute on function public.deusede_site_pontos(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- SEM INTERNET: o WhatsApp do cliente na venda do balcão vai na fila
-- logo depois da venda (a lista de antes continua igual, só acrescenta).
-- A troca precisa de internet (confere o saldo na hora).
-- ---------------------------------------------------------------------
do $$
declare
  v text[] := deusede.funcoes_offline();
begin
  if not ('fidelidade_venda_balcao' = any (v)) then
    v := v || 'fidelidade_venda_balcao'::text;
    execute format('create or replace function deusede.funcoes_offline() returns text[] language sql immutable as %L',
                   format('select %L::text[]', v));
  end if;
end $$;
