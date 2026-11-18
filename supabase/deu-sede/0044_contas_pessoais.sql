-- =====================================================================
-- DEU SEDE! — Migração 0044: CONTAS PESSOAIS (só do Matheus Luz).
--
-- Aba particular do administrador Matheus Luz: entradas e saídas pessoais,
-- contas a pagar (vencimento, pago/pendente, repetir por N meses),
-- categorias e resumo do mês.
--
-- Privacidade (no banco, não só na tela):
--   * só o login do dono (o usuário mais antigo do projeto, ver 0038)
--     E com a senha de 4 números do Matheus Luz em cada pedido;
--   * a senha errada conta nas tentativas (0038: 10 erros travam 5 min);
--   * as tabelas não podem ser lidas nem gravadas direto pela internet.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0043. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- quem pode usar as contas pessoais (o Matheus Luz)
alter table deusede.operadores add column if not exists contas_pessoais boolean not null default false;
update deusede.operadores set contas_pessoais = true where nome = 'Matheus Luz' and not contas_pessoais;

create table if not exists deusede.cpe_categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 40),
  tipo text not null check (tipo in ('entrada', 'saida')),
  ordem integer not null default 0
);
create unique index if not exists cpe_categorias_nome_uk on deusede.cpe_categorias (tipo, lower(btrim(nome)));

create table if not exists deusede.cpe_lancamentos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada', 'saida')),
  descricao text not null check (length(btrim(descricao)) between 2 and 120),
  categoria_id uuid references deusede.cpe_categorias(id) on delete set null,
  valor numeric(14,2) not null check (valor > 0),
  vencimento date not null,
  pago boolean not null default false,
  pago_em date,
  forma text check (forma is null or forma in ('pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto', 'transferencia', 'outro')),
  observacao text check (observacao is null or length(observacao) <= 300),
  grupo_id uuid,
  parcela integer,
  total_parcelas integer,
  criado_em timestamptz not null default now()
);
create index if not exists cpe_lancamentos_venc_idx on deusede.cpe_lancamentos (vencimento);
create index if not exists cpe_lancamentos_grupo_idx on deusede.cpe_lancamentos (grupo_id);

alter table deusede.cpe_categorias enable row level security;
alter table deusede.cpe_lancamentos enable row level security;
revoke all on deusede.cpe_categorias, deusede.cpe_lancamentos from anon, authenticated;
grant all on deusede.cpe_categorias, deusede.cpe_lancamentos to service_role;

-- categorias iniciais (só se não houver nenhuma)
insert into deusede.cpe_categorias (nome, tipo, ordem)
select v.nome, v.tipo, v.ordem from (values
  ('Moradia', 'saida', 0), ('Contas da casa', 'saida', 1), ('Alimentação', 'saida', 2), ('Transporte', 'saida', 3),
  ('Saúde', 'saida', 4), ('Cartão de crédito', 'saida', 5), ('Lazer', 'saida', 6), ('Outros', 'saida', 7),
  ('Retirada da empresa', 'entrada', 0), ('Salário', 'entrada', 1), ('Outros', 'entrada', 2)
) v(nome, tipo, ordem)
where not exists (select 1 from deusede.cpe_categorias);

-- confere o login do dono + a senha do Matheus (conta a tentativa errada)
create or replace function deusede.cpe_autorizado(p jsonb)
returns boolean language plpgsql security definer set search_path = deusede as $$
declare o deusede.operadores;
begin
  if not deusede.e_dono() then raise exception 'As contas pessoais só abrem no login do dono.'; end if;
  perform deusede.senha_conferir_bloqueio();
  o := deusede.operador_do_pin(deusede.txt(p, 'pin'));
  perform deusede.senha_resultado(o.id is not null and o.contas_pessoais);
  return o.id is not null and o.contas_pessoais;
end $$;
revoke all on function deusede.cpe_autorizado(jsonb) from public, anon, authenticated;

create or replace function deusede.cpe_negado()
returns jsonb language sql immutable as $$ select jsonb_build_object('ok', false, 'erro', 'Senha do Matheus Luz incorreta.') $$;

-- ---------- tudo da aba. p: { pin, de?, ate? }  (padrão: mês atual; inclui as pendentes vencidas)
create or replace function deusede.cpe_dados(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_de date := coalesce((p ->> 'de')::date, date_trunc('month', current_date)::date);
  v_ate date := coalesce((p ->> 'ate')::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date);
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  return jsonb_build_object('ok', true, 'de', v_de, 'ate', v_ate, 'hoje', current_date,
    'categorias', coalesce((select jsonb_agg(to_jsonb(c) order by c.tipo desc, c.ordem, lower(c.nome)) from deusede.cpe_categorias c), '[]'),
    'lancamentos', coalesce((select jsonb_agg(to_jsonb(l) order by l.vencimento, l.criado_em) from deusede.cpe_lancamentos l
      where l.vencimento between v_de and v_ate), '[]'),
    -- pendentes de fora do período: vencidas e as próximas 60 dias
    'pendentes', coalesce((select jsonb_agg(to_jsonb(l) order by l.vencimento) from deusede.cpe_lancamentos l
      where not l.pago and l.tipo = 'saida' and l.vencimento <= current_date + 60), '[]'));
end $$;

-- ---------- novo / alterar. p: { pin, id?, tipo, descricao, categoria_id?, valor, vencimento, pago?, forma?, observacao?, repetir_meses? }
create or replace function deusede.cpe_salvar_lancamento(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_tipo text := deusede.txt(p, 'tipo');
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_valor numeric := deusede.num(p, 'valor');
  v_venc date := (p ->> 'vencimento')::date;
  v_pago boolean := coalesce((p ->> 'pago')::boolean, false);
  v_forma text := nullif(deusede.txt(p, 'forma'), '');
  v_obs text := nullif(btrim(coalesce(deusede.txt(p, 'observacao'), '')), '');
  v_cat uuid := deusede.uid(p, 'categoria_id');
  v_rep int := greatest(1, least(coalesce(deusede.num(p, 'repetir_meses')::int, 1), 60));
  v_grupo uuid; i int; l deusede.cpe_lancamentos;
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  if v_tipo not in ('entrada', 'saida') then raise exception 'Escolha entrada ou saída.'; end if;
  if length(v_desc) < 2 then raise exception 'Escreva a descrição.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  if v_venc is null then raise exception 'Informe a data.'; end if;
  if v_cat is not null and not exists (select 1 from deusede.cpe_categorias where id = v_cat) then raise exception 'Categoria não encontrada.'; end if;
  if v_id is not null then
    update deusede.cpe_lancamentos set tipo = v_tipo, descricao = v_desc, categoria_id = v_cat, valor = round(v_valor, 2), vencimento = v_venc,
      pago = v_pago, pago_em = case when v_pago then coalesce(pago_em, current_date) else null end, forma = v_forma, observacao = v_obs
     where id = v_id returning * into l;
    if not found then raise exception 'Lançamento não encontrado.'; end if;
    return jsonb_build_object('ok', true, 'lancamento', to_jsonb(l));
  end if;
  v_grupo := case when v_rep > 1 then gen_random_uuid() end;
  for i in 1..v_rep loop
    insert into deusede.cpe_lancamentos (tipo, descricao, categoria_id, valor, vencimento, pago, pago_em, forma, observacao, grupo_id, parcela, total_parcelas)
    values (v_tipo, v_desc, v_cat, round(v_valor, 2), (v_venc + make_interval(months => i - 1))::date,
      v_pago and i = 1, case when v_pago and i = 1 then current_date end, v_forma, v_obs,
      v_grupo, case when v_rep > 1 then i end, case when v_rep > 1 then v_rep end);
  end loop;
  return jsonb_build_object('ok', true, 'criados', v_rep);
end $$;

-- ---------- pago / não pago. p: { pin, id, pago, forma? }
create or replace function deusede.cpe_marcar_pago(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare l deusede.cpe_lancamentos; v_pago boolean := coalesce((p ->> 'pago')::boolean, true);
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  update deusede.cpe_lancamentos set pago = v_pago, pago_em = case when v_pago then current_date end,
    forma = coalesce(nullif(deusede.txt(p, 'forma'), ''), forma)
   where id = deusede.uid(p, 'id') returning * into l;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  return jsonb_build_object('ok', true, 'lancamento', to_jsonb(l));
end $$;

-- ---------- apagar. p: { pin, id, proximos?: true = também os próximos da mesma repetição ainda não pagos }
create or replace function deusede.cpe_excluir_lancamento(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare l deusede.cpe_lancamentos; v_n int;
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  select * into l from deusede.cpe_lancamentos where id = deusede.uid(p, 'id');
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  if coalesce((p ->> 'proximos')::boolean, false) and l.grupo_id is not null then
    delete from deusede.cpe_lancamentos where grupo_id = l.grupo_id and (id = l.id or (vencimento > l.vencimento and not pago));
  else
    delete from deusede.cpe_lancamentos where id = l.id;
  end if;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'excluidos', v_n);
end $$;

-- ---------- categorias. p: { pin, id?, nome, tipo }  /  { pin, id } para apagar
create or replace function deusede.cpe_salvar_categoria(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare c deusede.cpe_categorias; v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), '')); v_tipo text := deusede.txt(p, 'tipo');
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  if length(v_nome) < 2 then raise exception 'Escreva o nome da categoria.'; end if;
  if v_tipo not in ('entrada', 'saida') then raise exception 'Escolha entrada ou saída.'; end if;
  if exists (select 1 from deusede.cpe_categorias where tipo = v_tipo and lower(btrim(nome)) = lower(v_nome) and id is distinct from deusede.uid(p, 'id')) then
    raise exception 'Já existe a categoria %.', v_nome;
  end if;
  if deusede.uid(p, 'id') is null then
    insert into deusede.cpe_categorias (nome, tipo, ordem) values (v_nome, v_tipo, coalesce((select max(ordem) + 1 from deusede.cpe_categorias where tipo = v_tipo), 0)) returning * into c;
  else
    update deusede.cpe_categorias set nome = v_nome, tipo = v_tipo where id = deusede.uid(p, 'id') returning * into c;
    if not found then raise exception 'Categoria não encontrada.'; end if;
  end if;
  return jsonb_build_object('ok', true, 'categoria', to_jsonb(c));
end $$;

create or replace function deusede.cpe_excluir_categoria(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.cpe_autorizado(p) then return deusede.cpe_negado(); end if;
  delete from deusede.cpe_categorias where id = deusede.uid(p, 'id');
  if not found then raise exception 'Categoria não encontrada.'; end if;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function deusede.cpe_dados(jsonb), deusede.cpe_salvar_lancamento(jsonb), deusede.cpe_marcar_pago(jsonb),
  deusede.cpe_excluir_lancamento(jsonb), deusede.cpe_salvar_categoria(jsonb), deusede.cpe_excluir_categoria(jsonb) to authenticated;
revoke execute on function deusede.cpe_dados(jsonb), deusede.cpe_salvar_lancamento(jsonb), deusede.cpe_marcar_pago(jsonb),
  deusede.cpe_excluir_lancamento(jsonb), deusede.cpe_salvar_categoria(jsonb), deusede.cpe_excluir_categoria(jsonb) from anon, public;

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
