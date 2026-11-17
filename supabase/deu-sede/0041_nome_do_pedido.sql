-- =====================================================================
-- DEU SEDE! — Migração 0041: NOME DO PEDIDO.
--
-- Um pedido já feito pode ganhar um nome (ex.: "Cervejas da semana"),
-- trocado quando quiser, até em pedido concluído ou cancelado. O código
-- (PED-00007) nunca muda. Em branco: o pedido fica só com o código.
--   * pedidos.nome (até 80 caracteres);
--   * renomear_pedido {id, nome}: quem faz pedido (admin, comprador e o
--     login de pedidos) renomeia; o histórico do pedido registra;
--   * a trava dos pedidos deixa passar a mudança só do nome;
--   * a busca da lista de pedidos também procura pelo nome.
--
-- vw_pedidos usa p.*: com a coluna nova ela é recriada aqui (igual à 0023),
-- senão rodar as migrações de novo (modo de teste local) falha.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

alter table deusede.pedidos add column if not exists nome text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pedidos_nome_tamanho') then
    alter table deusede.pedidos add constraint pedidos_nome_tamanho check (nome is null or length(nome) <= 80);
  end if;
end $$;

-- ---------- vw_pedidos com a coluna nova (cópia da 0023)
drop function if exists deusede.pedidos_comprados(jsonb);
drop view if exists deusede.vw_pedidos;
create view deusede.vw_pedidos with (security_invoker = true) as
select
  p.*,
  deusede.formatar_numero('PED', p.numero) as numero_formatado,
  deusede.pedido_conta_como_compra(p.status) as compra_realizada,
  coalesce(t.qtd_itens, 0) as qtd_itens,
  coalesce(t.valor_bruto, 0) as valor_bruto,
  coalesce(t.desconto_itens, 0) + p.desconto_geral as total_descontos,
  coalesce(t.valor_bruto, 0) - coalesce(t.desconto_itens, 0) - p.desconto_geral + p.frete as valor_total,
  coalesce(t.valor_recebido, 0) as valor_recebido_itens,
  coalesce(t.qtd_pendente, 0) as quantidade_pendente
from deusede.pedidos p
left join lateral (
  select count(*) as qtd_itens,
         sum(round(s.quantidade_embalagens * s.preco_embalagem, 2)) as valor_bruto,
         sum(s.desconto_valor) as desconto_itens,
         sum(s.valor_recebido) as valor_recebido,
         sum(s.quantidade_pendente) as qtd_pendente
    from deusede.vw_pedido_itens_saldo s
   where s.pedido_id = p.id
) t on true;
-- mesmas permissões da 0001 (o drop apaga as permissões da view)
grant select, insert, update, delete on deusede.vw_pedidos to authenticated;
grant all on deusede.vw_pedidos to service_role;
revoke all on deusede.vw_pedidos from anon;

-- Pedidos (compras realizadas) do período, com os mesmos filtros (igual à 0007).
create or replace function deusede.pedidos_comprados(p jsonb)
returns setof deusede.vw_pedidos language sql stable as $$
  select v.* from deusede.vw_pedidos v
  where v.compra_realizada
    and v.data_pedido between deusede.periodo_de(p) and deusede.periodo_ate(p)
    and (deusede.uid(p, 'fornecedor_id') is null or v.fornecedor_id = deusede.uid(p, 'fornecedor_id'))
    and (deusede.txt(p, 'status') is null or v.status = deusede.txt(p, 'status'))
    and (deusede.txt(p, 'numero') is null or v.numero_formatado ilike '%' || deusede.txt(p, 'numero') || '%')
    and (deusede.uid(p, 'produto_id') is null or exists (
          select 1 from deusede.pedido_itens i where i.pedido_id = v.id and i.produto_id = deusede.uid(p, 'produto_id')))
    and (deusede.uid(p, 'categoria_id') is null or exists (
          select 1 from deusede.pedido_itens i join deusede.produtos pr on pr.id = i.produto_id
           where i.pedido_id = v.id and pr.categoria_id = deusede.uid(p, 'categoria_id')))
$$;

-- ---------- Lista de pedidos: a busca também acha pelo nome
create or replace function deusede.listar_pedidos(p jsonb default '{}')
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(v) order by v.data_pedido desc, v.numero desc), '[]')
  from (
    select * from deusede.vw_pedidos v
    where (deusede.txt(p, 'status') is null or v.status = deusede.txt(p, 'status'))
      and (coalesce((p ->> 'aguardando_recebimento')::boolean, false) = false
           or deusede.pedido_aceita_recebimento(v.status))
      and (coalesce((p ->> 'abertos')::boolean, false) = false or v.status not in ('recebido', 'cancelado'))
      and (deusede.uid(p, 'fornecedor_id') is null or v.fornecedor_id = deusede.uid(p, 'fornecedor_id'))
      and (deusede.txt(p, 'de') is null or v.data_pedido >= deusede.txt(p, 'de')::date)
      and (deusede.txt(p, 'ate') is null or v.data_pedido <= deusede.txt(p, 'ate')::date)
      and (deusede.txt(p, 'busca') is null
           or v.numero_formatado ilike '%' || deusede.txt(p, 'busca') || '%'
           or v.fornecedor_nome ilike '%' || deusede.txt(p, 'busca') || '%'
           or v.nome ilike '%' || deusede.txt(p, 'busca') || '%')
      and (deusede.uid(p, 'produto_id') is null or exists (
            select 1 from deusede.pedido_itens i where i.pedido_id = v.id and i.produto_id = deusede.uid(p, 'produto_id')))
      and (deusede.uid(p, 'categoria_id') is null or exists (
            select 1 from deusede.pedido_itens i join deusede.produtos pr on pr.id = i.produto_id
             where i.pedido_id = v.id and pr.categoria_id = deusede.uid(p, 'categoria_id')))
    order by v.data_pedido desc, v.numero desc
    limit 500
  ) v
$$;

-- ---------- Trava dos pedidos (0025) + exceção: mudar só o nome
create or replace function deusede.tg_pedidos_regras()
returns trigger language plpgsql security definer set search_path = deusede
set timezone to 'America/Sao_Paulo' as $$
begin
  if tg_op = 'DELETE' then
    if old.nota_entrada_id is not null
       and current_setting('deusede.removendo_compra_avulsa', true) = old.id::text then
      return old;
    end if;
    raise exception 'Pedidos não podem ser excluídos. Use o cancelamento com justificativa.';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'em_elaboracao' then
      raise exception 'Um pedido novo começa em elaboração.';
    end if;
    insert into deusede.eventos (entidade, entidade_id, acao, status_novo)
    values ('pedido', new.id, 'criado', new.status);
    return new;
  end if;

  -- só o nome mudou (renomear, 0041): vale em qualquer situação, até
  -- concluído ou cancelado; o código e o resto do pedido não mudam
  if (to_jsonb(new) - 'nome' - 'updated_at') = (to_jsonb(old) - 'nome' - 'updated_at') then
    return new;
  end if;

  if old.status in ('recebido', 'cancelado') then
    raise exception 'Pedido % está % e não pode mais ser alterado.', deusede.formatar_numero('PED', old.numero), old.status;
  end if;

  if (new.numero, new.lote_id, new.fornecedor_id, new.nota_entrada_id, new.created_at, new.created_by)
     is distinct from (old.numero, old.lote_id, old.fornecedor_id, old.nota_entrada_id, old.created_at, old.created_by) then
    raise exception 'Número, lote, fornecedor, nota de origem e criação do pedido não podem ser alterados.';
  end if;

  if not deusede.pedido_editavel(old.status) and (
    new.data_pedido, new.condicao_pagamento, new.frete, new.desconto_geral, new.fornecedor_nome, new.fornecedor_whatsapp
  ) is distinct from (
    old.data_pedido, old.condicao_pagamento, old.frete, old.desconto_geral, old.fornecedor_nome, old.fornecedor_whatsapp
  ) then
    raise exception 'Pedido % já aprovado: valores e condições não podem mais ser alterados.', deusede.formatar_numero('PED', old.numero);
  end if;

  if new.status <> old.status then
    if not (old.status = 'em_elaboracao' and new.status = 'recebido' and old.nota_entrada_id is not null)
       and not deusede.pedido_transicao_valida(old.status, new.status) then
      raise exception 'Mudança de status do pedido não permitida: % → %.', old.status, new.status;
    end if;
    if new.status in ('aguardando_aprovacao', 'aprovado', 'recebido')
       and not exists (select 1 from deusede.pedido_itens where pedido_id = new.id) then
      raise exception 'O pedido precisa ter ao menos um item.';
    end if;
    if new.status = 'cancelado' and length(trim(coalesce(new.motivo_cancelamento, ''))) < 5 then
      raise exception 'Informe o motivo do cancelamento.';
    end if;
    if new.status in ('parcialmente_recebido', 'recebido') and new.nota_entrada_id is null and not exists (
      select 1 from deusede.recebimentos where pedido_id = new.id and cancelado_em is null
    ) then
      raise exception 'Registre o recebimento antes de marcar o pedido como recebido.';
    end if;
    if new.status = 'enviado' then new.enviado_em := coalesce(new.enviado_em, now()); end if;
    if new.status = 'recebido' then new.concluido_em := now(); end if;
    if new.status = 'cancelado' then new.cancelado_em := now(); end if;
    insert into deusede.eventos (entidade, entidade_id, acao, status_anterior, status_novo, detalhe)
    values ('pedido', new.id, 'status_alterado', old.status, new.status,
            case when new.nota_entrada_id is not null then 'Compra avulsa marcada na nota.'
                 when new.status = 'cancelado' then new.motivo_cancelamento end);
  end if;
  return new;
end $$;

-- ---------- Renomear. p: { id, nome } (nome vazio: fica só o código)
create or replace function deusede.renomear_pedido(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_ped deusede.pedidos;
  v_nome text := nullif(btrim(coalesce(p ->> 'nome', '')), '');
begin
  perform deusede.exigir_pedido();
  if length(v_nome) > 80 then raise exception 'Nome muito longo (até 80 caracteres).'; end if;
  select * into v_ped from deusede.pedidos where id = v_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if v_nome is distinct from v_ped.nome then
    update deusede.pedidos set nome = v_nome where id = v_id;
    insert into deusede.eventos (entidade, entidade_id, acao, status_anterior, status_novo, detalhe)
    values ('pedido', v_id, 'renomeado', v_ped.status, v_ped.status,
            coalesce('“' || v_ped.nome || '”', 'sem nome') || ' → ' || coalesce('“' || v_nome || '”', 'sem nome'));
  end if;
  return deusede.obter_pedido(jsonb_build_object('id', v_id));
end $$;
revoke all on function deusede.renomear_pedido(jsonb) from public, anon;
grant execute on function deusede.renomear_pedido(jsonb) to authenticated;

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
