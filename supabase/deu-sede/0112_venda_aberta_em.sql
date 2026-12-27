-- =====================================================================
-- 0112: HORA DE ABERTURA DA VENDA NO RECIBO.
-- Pedido do dono (24/12): o recibo mostra a hora em que a venda (ou a
-- comanda) foi aberta e a hora em que foi fechada.
--
-- NOVO: coluna vendas.aberta_em (vazia nas vendas antigas), o gatilho
--   vendas_aberta_em, que guarda a hora de abertura enviada pelo PDV, e a
--   função venda_aberta_comanda (só lê a hora de abertura da comanda).
-- MUDA: executar_offline passa a hora de abertura da venda para o gatilho
--   (o resto da função é igual); obter_venda devolve "aberta_em": a hora em
--   que a comanda foi aberta (também nas vendas antigas de comanda) ou a hora
--   guardada pelo PDV.
-- NÃO MUDA: valores, preços, estoque, caixa, registrar_venda. Nenhuma venda
--   existente é alterada. Pode rodar de novo (idempotente).
-- =====================================================================

alter table deusede.vendas add column if not exists aberta_em timestamptz;

-- hora de abertura enviada pelo PDV: só vale se for antes do fechamento
-- (até 10 min de folga do relógio) e no máximo 60 dias antes
create or replace function deusede.venda_aberta_em()
returns trigger
language plpgsql
as $$
declare
  v_aberta timestamptz;
  -- fechamento: a hora real da venda (feita sem internet) ou a de agora
  v_fechada timestamptz := coalesce(deusede.feito_em(), new.created_at, now());
begin
  begin
    v_aberta := nullif(current_setting('deusede.aberta_em', true), '')::timestamptz;
  exception when others then
    v_aberta := null;
  end;
  if v_aberta is not null
     and v_aberta <= v_fechada + interval '10 minutes'
     and v_aberta >= v_fechada - interval '60 days' then
    new.aberta_em := least(v_aberta, v_fechada);
  end if;
  return new;
end $$;

drop trigger if exists vendas_aberta_em on deusede.vendas;
create trigger vendas_aberta_em before insert on deusede.vendas
  for each row execute function deusede.venda_aberta_em();

-- igual à versão em uso, mais as 2 linhas de "deusede.aberta_em"
create or replace function deusede.executar_offline(p jsonb)
returns jsonb
language plpgsql
set search_path to 'deusede', 'public'
set "TimeZone" to 'America/Sao_Paulo'
as $$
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
  -- hora em que a venda foi aberta no PDV (0112): o gatilho vendas_aberta_em confere e guarda
  perform set_config('deusede.aberta_em', case when v_funcao = 'registrar_venda' then coalesce(p -> 'payload' ->> 'aberta_em', '') else '' end, true);

  execute format('select deusede.%I($1)', v_funcao) into v_resultado using coalesce(p -> 'payload', '{}'::jsonb);

  perform set_config('deusede.feito_em', '', true);
  perform set_config('deusede.aberta_em', '', true);
  insert into deusede.envios_offline (chave, funcao, feito_em, resultado)
  values (v_chave, v_funcao, v_feito, v_resultado);
  return v_resultado;
end $$;

-- hora em que foi aberta a comanda fechada (inteira ou em parte) por esta venda.
-- Só devolve a hora: quem vê a venda nem sempre pode ler a tabela de comandas.
create or replace function deusede.venda_aberta_comanda(p_chave uuid)
returns timestamptz
language sql
stable
security definer
set search_path = deusede
as $$
  select coalesce(
    (select c.aberta_em from deusede.comandas c where p_chave is not null and c.venda_chave = p_chave limit 1),
    (select c.aberta_em from deusede.comanda_baixas b join deusede.comandas c on c.id = b.comanda_id
      where p_chave is not null and b.venda_chave = p_chave limit 1))
$$;
revoke all on function deusede.venda_aberta_comanda(uuid) from public, anon;
grant execute on function deusede.venda_aberta_comanda(uuid) to authenticated;

-- igual à versão em uso, mais "aberta_em": a comanda fechada por esta venda
-- (inteira ou em parte) manda; senão, a hora guardada pelo PDV
create or replace function deusede.obter_venda(p jsonb)
returns jsonb
language sql
stable
as $$
  select to_jsonb(v) || jsonb_build_object(
    'numero_formatado', deusede.formatar_numero('VEN', v.numero),
    'data', deusede.data_brasil(v.created_at),
    'aberta_em', coalesce(deusede.venda_aberta_comanda(v.chave_idempotencia), v.aberta_em),
    'itens', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at, lower(i.produto_nome))
                       from deusede.venda_itens i where i.venda_id = v.id), '[]'),
    'empresa', (select to_jsonb(e) from deusede.configuracoes_empresa e limit 1)
  )
  from deusede.vendas v where v.id = deusede.uid(p, 'id')
$$;
