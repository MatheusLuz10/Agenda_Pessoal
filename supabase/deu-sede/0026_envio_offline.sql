-- =====================================================================
-- DEU SEDE! — Migração 0026: ENVIO DO QUE FOI FEITO SEM INTERNET.
--
-- O app guarda no aparelho o que é feito sem internet e envia quando a
-- conexão volta. Esta migração só ACRESCENTA (nada do que existe muda):
--
--   * executar_offline(p): recebe { chave, funcao, payload, feito_em } e
--     roda a função pedida (uma das funções de gravação do app), com as
--     MESMAS regras e permissões de sempre. A "chave" garante que o mesmo
--     envio nunca é gravado duas vezes, mesmo que chegue repetido (internet
--     caiu no meio da resposta e o app tentou de novo).
--   * envios_offline: o que já foi recebido (chave → resposta).
--   * feito_em: a data/hora em que a ação aconteceu no aparelho. Venda,
--     movimento de estoque e movimento de caixa gravados por um envio
--     atrasado ficam com essa data (a venda de sábado à noite entra no
--     caixa de sábado, mesmo enviada no domingo). Aceita até 15 dias atrás.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.envios_offline (
  chave uuid primary key,
  usuario_id uuid not null default auth.uid(),
  funcao text not null,
  feito_em timestamptz,
  recebido_em timestamptz not null default now(),
  resultado jsonb
);
create index if not exists envios_offline_usuario_idx on deusede.envios_offline (usuario_id, recebido_em desc);

alter table deusede.envios_offline enable row level security;
drop policy if exists envios_offline_select on deusede.envios_offline;
create policy envios_offline_select on deusede.envios_offline for select to authenticated
  using (usuario_id = auth.uid());
drop policy if exists envios_offline_insert on deusede.envios_offline;
create policy envios_offline_insert on deusede.envios_offline for insert to authenticated
  with check (usuario_id = auth.uid());
revoke all on deusede.envios_offline from anon;
revoke update, delete on deusede.envios_offline from authenticated;
grant select, insert on deusede.envios_offline to authenticated;
grant all on deusede.envios_offline to service_role;

-- Funções de gravação que podem chegar por envio atrasado. Só estas.
create or replace function deusede.funcoes_offline()
returns text[] language sql immutable as $$
  select array[
    'registrar_venda', 'cancelar_venda',
    'salvar_produto', 'definir_ativo', 'excluir_produtos', 'salvar_categoria',
    'salvar_fornecedor', 'salvar_fornecedor_produto', 'salvar_empresa',
    'registrar_movimento_estoque', 'registrar_entrada_nota',
    'gerar_pedidos', 'atualizar_pedido', 'mudar_status_pedido', 'concluir_pedido',
    'registrar_recebimento', 'definir_compra_avulsa',
    'lancar_conta_pagar', 'pagar_parcela', 'estornar_parcela', 'cancelar_conta_pagar', 'movimentar_caixa'
  ]
$$;

-- Data/hora da ação no aparelho, quando um envio atrasado a informou.
create or replace function deusede.feito_em()
returns timestamptz language sql stable as $$
  select nullif(current_setting('deusede.feito_em', true), '')::timestamptz
$$;

-- Roda uma função de gravação vinda do aparelho, uma vez só por chave.
-- SECURITY INVOKER (o padrão): roda com o usuário logado, então valem as
-- mesmas permissões e regras de quando a tela chama a função direto.
create or replace function deusede.executar_offline(p jsonb)
returns jsonb language plpgsql set search_path = deusede, public as $$
declare
  v_chave uuid := deusede.uid(p, 'chave');
  v_funcao text := deusede.txt(p, 'funcao');
  v_feito timestamptz;
  v_ja deusede.envios_offline;
  v_resultado jsonb;
begin
  if auth.uid() is null then raise exception 'Faça login para enviar.'; end if;
  if v_chave is null then raise exception 'Envio sem chave.'; end if;
  if v_funcao is null or not (v_funcao = any (deusede.funcoes_offline())) then
    raise exception 'Ação não pode ser enviada depois: %.', coalesce(v_funcao, '(vazia)');
  end if;

  -- já recebido: devolve a mesma resposta, sem gravar de novo
  select * into v_ja from deusede.envios_offline where chave = v_chave;
  if found then
    if v_ja.usuario_id <> auth.uid() then raise exception 'Envio de outro usuário.'; end if;
    return v_ja.resultado;
  end if;

  -- data/hora real da ação: só passado recente (até 15 dias) e nada no futuro
  begin
    v_feito := deusede.txt(p, 'feito_em')::timestamptz;
  exception when others then
    v_feito := null;
  end;
  if v_feito is not null and (v_feito > now() + interval '10 minutes' or v_feito < now() - interval '15 days') then
    v_feito := null;
  end if;
  perform set_config('deusede.feito_em', coalesce(v_feito::text, ''), true);

  execute format('select deusede.%I($1)', v_funcao) into v_resultado using coalesce(p -> 'payload', '{}'::jsonb);

  perform set_config('deusede.feito_em', '', true);
  insert into deusede.envios_offline (chave, funcao, feito_em, resultado)
  values (v_chave, v_funcao, v_feito, v_resultado);
  return v_resultado;
end $$;

-- Venda, estoque e caixa gravados por um envio atrasado ficam com a data
-- em que a ação aconteceu. Fora de envio atrasado, não muda nada.
-- (uma função por tabela: cada uma tem as suas colunas de data)
create or replace function deusede.venda_feito_em()
returns trigger language plpgsql as $$
declare
  v_feito timestamptz := deusede.feito_em();
begin
  if v_feito is not null then new.created_at := v_feito; end if;
  return new;
end $$;

create or replace function deusede.estoque_feito_em()
returns trigger language plpgsql as $$
declare
  v_feito timestamptz := deusede.feito_em();
begin
  if v_feito is not null then
    new.created_at := v_feito;
    if new.data_movimento = deusede.data_brasil(now()) then new.data_movimento := deusede.data_brasil(v_feito); end if;
  end if;
  return new;
end $$;

create or replace function deusede.caixa_feito_em()
returns trigger language plpgsql as $$
declare
  v_feito timestamptz := deusede.feito_em();
begin
  if v_feito is not null then
    new.created_at := v_feito;
    if new.data = deusede.data_brasil(now()) then new.data := deusede.data_brasil(v_feito); end if;
  end if;
  return new;
end $$;

drop trigger if exists vendas_feito_em on deusede.vendas;
create trigger vendas_feito_em before insert on deusede.vendas
  for each row execute function deusede.venda_feito_em();
drop trigger if exists estoque_movimentos_feito_em on deusede.estoque_movimentos;
create trigger estoque_movimentos_feito_em before insert on deusede.estoque_movimentos
  for each row execute function deusede.estoque_feito_em();
drop trigger if exists caixa_movimentos_feito_em on deusede.caixa_movimentos;
create trigger caixa_movimentos_feito_em before insert on deusede.caixa_movimentos
  for each row execute function deusede.caixa_feito_em();

revoke all on function deusede.executar_offline(jsonb) from anon;
grant execute on function deusede.executar_offline(jsonb) to authenticated, service_role;

-- Datas no horário de Brasília (ver 0012): toda migração que cria ou
-- recria função termina com este bloco.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'deusede'
      and p.prokind = 'f'
      and (
        p.prolang = (select oid from pg_language where lanname = 'plpgsql')
        or p.prosrc ~* '(current_date|current_timestamp|localtime|now\(|date_trunc|to_char|::date)'
      )
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c ilike 'timezone=%'
      )
  loop
    execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo');
  end loop;
end $$;
