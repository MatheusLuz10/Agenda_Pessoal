-- Liga itens do Braseiro ao estoque existente da DEU SEDE.
-- Execute no SQL Editor do Supabase; pode ser aplicado mais de uma vez.
alter table deusede.braseiro_itens
  add column if not exists produto_estoque_id uuid references deusede.produtos(id) on delete restrict,
  add column if not exists unidades_estoque numeric(12,3) not null default 1 check (unidades_estoque > 0);

create or replace function deusede.braseiro_cardapio(p jsonb default '{}')
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object('produto_estoque_nome', pr.nome, 'saldo_estoque', e.saldo_unidades) order by
    case i.categoria when 'espetinhos' then 1 when 'acompanhamentos' then 2 when 'bebidas' then 3 else 4 end,
    i.ordem, lower(i.nome)), '[]')
  from deusede.braseiro_itens i
  left join deusede.produtos pr on pr.id = i.produto_estoque_id
  left join deusede.vw_estoque e on e.produto_id = pr.id
$$;

create or replace function deusede.braseiro_salvar_item(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'id');
  v_nome text := btrim(coalesce(deusede.txt(p, 'nome'), ''));
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  v_cat text := deusede.txt(p, 'categoria');
  v_preco numeric := deusede.num(p, 'preco');
  v_desenho text := coalesce(deusede.txt(p, 'desenho'), 'carne');
  v_esgotado boolean := coalesce((p ->> 'esgotado')::boolean, false);
  v_produto uuid := deusede.uid(p, 'produto_estoque_id');
  v_unidades numeric := coalesce(deusede.num(p, 'unidades_estoque'), 1);
  v_item deusede.braseiro_itens;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera o cardápio do Braseiro.'; end if;
  if length(v_nome) < 2 or length(v_nome) > 80 then raise exception 'Informe um nome entre 2 e 80 letras.'; end if;
  if length(v_desc) > 200 then raise exception 'Descrição muito longa (até 200 letras).'; end if;
  if v_cat is null or v_cat not in ('espetinhos', 'acompanhamentos', 'bebidas', 'combos') then raise exception 'Escolha a categoria.'; end if;
  if v_preco is null or v_preco < 0 or v_preco > 100000 then raise exception 'Informe um preço válido.'; end if;
  if v_unidades is null or v_unidades <= 0 then raise exception 'A quantidade retirada do estoque precisa ser maior que zero.'; end if;
  if v_produto is not null and not exists (select 1 from deusede.produtos where id = v_produto and ativo) then raise exception 'Produto de estoque não encontrado ou inativo.'; end if;
  if v_desenho not in ('carne','frango','linguica','queijo','coracao','kafta','misto','pao','lata-refri','lata-guarana','lata-cerveja','garrafa-cerveja','agua','farofa','vinagrete','mandioca','arroz','tropeiro','combo') then
    raise exception 'Escolha um desenho válido para o item.';
  end if;
  if v_id is null then
    insert into deusede.braseiro_itens (nome, descricao, categoria, preco, desenho, esgotado, ordem, produto_estoque_id, unidades_estoque)
    values (v_nome, v_desc, v_cat, round(v_preco,2), v_desenho, v_esgotado,
      coalesce((select max(ordem)+1 from deusede.braseiro_itens where categoria=v_cat),0), v_produto, v_unidades)
    returning * into v_item;
  else
    update deusede.braseiro_itens set nome=v_nome, descricao=v_desc, categoria=v_cat, preco=round(v_preco,2),
      desenho=v_desenho, esgotado=v_esgotado, produto_estoque_id=v_produto, unidades_estoque=v_unidades,
      updated_at=now(), updated_by=auth.uid()
    where id=v_id returning * into v_item;
    if not found then raise exception 'Item do cardápio não encontrado.'; end if;
  end if;
  return to_jsonb(v_item);
end $$;

grant execute on function deusede.braseiro_cardapio(jsonb) to authenticated;
grant execute on function deusede.braseiro_salvar_item(jsonb) to authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as assinatura from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='deusede' and p.prokind='f' and p.proname in ('braseiro_cardapio','braseiro_salvar_item')
  loop execute format('alter function %s set timezone to %L', f.assinatura, 'America/Sao_Paulo'); end loop;
end $$;
