-- =====================================================================
-- DEU SEDE! — Migração 0042: produtos da NOTA aparecem no FORNECEDOR.
--
-- Antes, a entrada por nota só ligava o produto ao fornecedor quando o item
-- tinha preço E a opção "Atualizar o preço atual do fornecedor" estava
-- marcada. Sem isso o produto entrava no estoque, mas não aparecia em
-- Fornecedores → "Produtos que vende".
--   * Agora, com fornecedor marcado na nota, o produto sempre fica ligado.
--   * O preço do fornecedor continua só mudando com a opção marcada
--     (vínculo novo já leva o preço da nota, se houver).
--   * Conserta as notas já lançadas: liga ao fornecedor os produtos delas
--     (com o preço da nota mais recente, se o vínculo ainda não existia).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.registrar_entrada_nota(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede
set timezone to 'America/Sao_Paulo' as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_forn deusede.fornecedores;
  v_nota deusede.notas_entrada;
  v_item deusede.notas_entrada_itens;
  v_prod deusede.produtos;
  it jsonb;
  v_qtd numeric;
  v_unid int;
  v_restricao text;
begin
  if not deusede.pode_receber() then raise exception 'Seu usuário não tem permissão para dar entrada no estoque.'; end if;
  if v_chave is not null then
    select * into v_nota from deusede.notas_entrada where chave_idempotencia = v_chave;
    if found then
      if deusede.txt(p, 'rascunho') is not null then
        delete from deusede.rascunhos where usuario_id = auth.uid() and chave = deusede.txt(p, 'rascunho');
      end if;
      return deusede.obter_entrada_nota(jsonb_build_object('id', v_nota.id));
    end if;
  end if;
  if jsonb_typeof(p -> 'itens') is distinct from 'array' or jsonb_array_length(p -> 'itens') = 0 then raise exception 'Adicione ao menos um produto.'; end if;
  if deusede.uid(p, 'fornecedor_id') is not null then
    select * into v_forn from deusede.fornecedores where id = deusede.uid(p, 'fornecedor_id');
    if not found then raise exception 'Fornecedor não encontrado.'; end if;
  end if;

  insert into deusede.notas_entrada (fornecedor_id, fornecedor_nome, numero_nota, data_entrada, observacoes, chave_idempotencia, lista_colada)
  values (v_forn.id, v_forn.nome, deusede.txt(p, 'numero_nota'), coalesce(deusede.txt(p, 'data_entrada')::date, current_date),
          deusede.txt(p, 'observacoes'), coalesce(v_chave, gen_random_uuid()), left(deusede.txt(p, 'lista_colada'), 100000))
  returning * into v_nota;

  for it in select x from jsonb_array_elements(p -> 'itens') x loop
    select * into v_prod from deusede.produtos where id = deusede.uid(it, 'produto_id');
    if not found then raise exception 'Produto não encontrado.'; end if;
    v_qtd := deusede.num(it, 'quantidade_embalagens');
    if v_qtd is null or v_qtd <= 0 then raise exception 'Informe a quantidade de "%".', v_prod.nome; end if;
    v_unid := coalesce(deusede.num(it, 'unidades_por_embalagem')::int, v_prod.unidades_por_embalagem);
    insert into deusede.notas_entrada_itens (nota_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem, quantidade_embalagens, preco_embalagem)
    values (v_nota.id, v_prod.id, v_prod.nome, coalesce(deusede.txt(it, 'tipo_embalagem'), v_prod.tipo_embalagem), v_unid, v_qtd, deusede.num(it, 'preco_embalagem'))
    returning * into v_item;
    insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario, nota_item_id, data_movimento)
    values (v_prod.id, 'entrada', 'nota', v_qtd * v_unid,
            case when v_item.preco_embalagem is null then null else round(v_item.preco_embalagem / v_unid, 4) end,
            v_item.id, v_nota.data_entrada);
    -- 0042: com fornecedor marcado, o produto SEMPRE fica ligado a ele
    -- (aparece em "Produtos que vende"). O preço do fornecedor só muda com
    -- "Atualizar o preço atual do fornecedor"; vínculo novo já leva o preço
    -- da nota, se houver.
    if v_forn.id is not null then
      insert into deusede.fornecedor_produtos as fp (fornecedor_id, produto_id, tipo_embalagem, unidades_por_embalagem, preco_atual, preco_origem)
      values (v_forn.id, v_prod.id, v_item.tipo_embalagem, v_unid, v_item.preco_embalagem,
              case when v_item.preco_embalagem is null then 'manual' else 'nota' end)
      on conflict (fornecedor_id, produto_id, tipo_embalagem, unidades_por_embalagem) do update
        set ativo = true,
            preco_atual = case when excluded.preco_atual is not null
                                and (coalesce((p ->> 'atualizar_precos')::boolean, false) or fp.preco_atual is null)
                               then excluded.preco_atual else fp.preco_atual end,
            preco_origem = case when excluded.preco_atual is not null
                                and (coalesce((p ->> 'atualizar_precos')::boolean, false) or fp.preco_atual is null)
                               then 'nota' else fp.preco_origem end;
    end if;
  end loop;

  if deusede.txt(p, 'rascunho') is not null then
    delete from deusede.rascunhos where usuario_id = auth.uid() and chave = deusede.txt(p, 'rascunho');
  end if;
  return deusede.obter_entrada_nota(jsonb_build_object('id', v_nota.id));
exception when others then
  get stacked diagnostics v_restricao = constraint_name;
  raise exception '%', deusede.traduzir_erro(sqlstate, sqlerrm, v_restricao);
end $$;


-- ---------- conserta as notas já lançadas (só cria o que falta; não muda preço existente)
insert into deusede.fornecedor_produtos (fornecedor_id, produto_id, tipo_embalagem, unidades_por_embalagem, preco_atual, preco_origem)
select distinct on (n.fornecedor_id, i.produto_id, i.tipo_embalagem, i.unidades_por_embalagem)
       n.fornecedor_id, i.produto_id, i.tipo_embalagem, i.unidades_por_embalagem, i.preco_embalagem,
       case when i.preco_embalagem is null then 'manual' else 'nota' end
  from deusede.notas_entrada_itens i
  join deusede.notas_entrada n on n.id = i.nota_id
  join deusede.produtos pr on pr.id = i.produto_id
 where n.fornecedor_id is not null
   and not exists (select 1 from deusede.fornecedor_produtos fp
                    where fp.fornecedor_id = n.fornecedor_id and fp.produto_id = i.produto_id
                      and fp.tipo_embalagem = i.tipo_embalagem and fp.unidades_por_embalagem = i.unidades_por_embalagem)
 order by n.fornecedor_id, i.produto_id, i.tipo_embalagem, i.unidades_por_embalagem,
          (i.preco_embalagem is null), n.data_entrada desc, n.created_at desc
on conflict (fornecedor_id, produto_id, tipo_embalagem, unidades_por_embalagem) do nothing;

-- vínculos que estavam desativados e voltaram a ter nota: reativa
update deusede.fornecedor_produtos fp set ativo = true
 where not fp.ativo and exists (
   select 1 from deusede.notas_entrada_itens i join deusede.notas_entrada n on n.id = i.nota_id
    where n.fornecedor_id = fp.fornecedor_id and i.produto_id = fp.produto_id
      and n.created_at > fp.updated_at);

grant execute on function deusede.registrar_entrada_nota(jsonb) to authenticated;
