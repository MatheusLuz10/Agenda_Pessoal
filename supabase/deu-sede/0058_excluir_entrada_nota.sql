-- =====================================================================
-- DEU SEDE! — Migração 0058: EXCLUIR UMA ENTRADA POR NOTA.
--
-- excluir_entrada_nota(p { id, apagar_produtos, simular }):
--   * tira do estoque o que a nota colocou (apaga as entradas dela), apaga
--     os itens e a própria nota; se ela era "Compra avulsa", tira também o
--     pedido avulso (não deixa se já tem conta a pagar ligada);
--   * apagar_produtos = true: apaga também os produtos CADASTRADOS por esta
--     nota (vieram da lista colada desta nota e não aparecem em nenhuma
--     outra nota). Produto já vendido no PDV ou em pedido de compra não é
--     apagado (fica, com o motivo);
--   * simular = true: não apaga nada, só diz o que seria apagado.
-- Só administrador/comprador. Fica nos Registros.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0049. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.excluir_entrada_nota(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_nota deusede.notas_entrada;
  v_simular boolean := coalesce((p ->> 'simular')::boolean, false);
  v_apagar boolean := coalesce((p ->> 'apagar_produtos')::boolean, false);
  v_criados uuid[];
  v_itens int; v_un numeric;
  v_res jsonb := '{}';
  v_negativos jsonb;
  v_ped text; v_conta text;
begin
  perform deusede.exigir_edicao();
  select * into v_nota from deusede.notas_entrada where id = deusede.uid(p, 'id') for update;
  if not found then raise exception 'Entrada não encontrada.'; end if;
  -- compra avulsa com conta a pagar não sai (a conta aponta para ela): avisa já na prévia
  select deusede.formatar_numero('PED', pe.numero), deusede.formatar_numero('CP', c.numero) into v_ped, v_conta
    from deusede.pedidos pe join deusede.contas_pagar c on c.pedido_id = pe.id
   where pe.nota_entrada_id = v_nota.id
   limit 1;
  if v_conta is not null then
    raise exception 'A entrada % não pode ser excluída: a compra avulsa % dela tem a conta a pagar % ligada.',
      deusede.formatar_numero('ENT', v_nota.numero), v_ped, v_conta;
  end if;

  select count(*), coalesce(sum(i.quantidade_embalagens * i.unidades_por_embalagem), 0) into v_itens, v_un
    from deusede.notas_entrada_itens i where i.nota_id = v_nota.id;

  -- produtos cadastrados por esta nota: da lista colada, criados até a hora
  -- da nota e que não aparecem em nenhuma outra nota
  select coalesce(array_agg(distinct pr.id), '{}') into v_criados
    from deusede.notas_entrada_itens i
    join deusede.produtos pr on pr.id = i.produto_id
   where i.nota_id = v_nota.id
     and coalesce(pr.observacoes, '') ilike '%lista colada%'
     and pr.created_at between v_nota.created_at - interval '1 day' and v_nota.created_at + interval '5 minutes'
     and not exists (select 1 from deusede.notas_entrada_itens o where o.produto_id = pr.id and o.nota_id <> v_nota.id);

  -- produtos que ficariam com estoque negativo (venderam o que a nota trouxe)
  select coalesce(jsonb_agg(jsonb_build_object('nome', pr.nome, 'saldo_depois', e.saldo_unidades - x.un)), '[]') into v_negativos
    from (select i.produto_id, sum(m.quantidade_unidades) un
            from deusede.notas_entrada_itens i join deusede.estoque_movimentos m on m.nota_item_id = i.id
           where i.nota_id = v_nota.id group by i.produto_id) x
    join deusede.vw_estoque e on e.produto_id = x.produto_id
    join deusede.produtos pr on pr.id = x.produto_id
   where e.saldo_unidades - x.un < 0 and not (x.produto_id = any(v_criados) and v_apagar);

  v_res := jsonb_build_object(
    'numero_formatado', deusede.formatar_numero('ENT', v_nota.numero),
    'itens', v_itens, 'unidades', v_un,
    'produtos_criados', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'nome', pr.nome) order by pr.nome)
                                  from deusede.produtos pr where pr.id = any(v_criados)), '[]'),
    'ficam_negativos', v_negativos);
  if v_simular then return v_res || jsonb_build_object('simulacao', true); end if;

  perform deusede.remover_compra_avulsa(v_nota.id);
  perform set_config('deusede.excluindo_produto', 'on', true);
  delete from deusede.estoque_movimentos m using deusede.notas_entrada_itens i
   where m.nota_item_id = i.id and i.nota_id = v_nota.id;
  delete from deusede.notas_entrada_itens where nota_id = v_nota.id;
  delete from deusede.notas_entrada where id = v_nota.id;
  perform set_config('deusede.excluindo_produto', 'off', true);

  if v_apagar and array_length(v_criados, 1) > 0 then
    v_res := v_res || jsonb_build_object('produtos', deusede.excluir_produtos_de_vez(jsonb_build_object('ids', to_jsonb(v_criados))));
  end if;
  return v_res || jsonb_build_object('excluida', true);
end $$;

grant execute on function deusede.excluir_entrada_nota(jsonb) to authenticated;
revoke execute on function deusede.excluir_entrada_nota(jsonb) from anon, public;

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
