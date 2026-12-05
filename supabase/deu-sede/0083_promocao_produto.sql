-- PROMOÇÃO POR PRODUTO: "leve N por R$ X" (ex.: 3 Brahma lata por R$ 10).
--
-- Só ACRESCENTA: uma tabela nova e três funções novas. Nenhuma tabela,
-- função ou dado que já existe é alterado. A promoção é calculada na tela
-- (PDV e comanda) e entra na venda como o desconto da venda, que o
-- registrar_venda já aceita. Os itens da comanda continuam com o preço cheio
-- lançado; o desconto só aparece no total e entra quando ela é recebida.

create table if not exists deusede.promocoes_produto (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references deusede.produtos (id) on delete cascade,
  quantidade integer not null check (quantidade >= 2 and quantidade <= 100),
  preco numeric(14, 2) not null check (preco > 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (produto_id)
);

alter table deusede.promocoes_produto enable row level security;
revoke all on deusede.promocoes_produto from anon, authenticated;
grant select on deusede.promocoes_produto to authenticated;
grant all on deusede.promocoes_produto to service_role;
drop policy if exists promocoes_produto_select on deusede.promocoes_produto;
create policy promocoes_produto_select on deusede.promocoes_produto for select to authenticated using (deusede.pode_ler());

-- p: { so_ativos? }
create or replace function deusede.listar_promocoes_produto(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by lower(x.produto_nome))
      from (select pp.*, pr.nome as produto_nome
              from deusede.promocoes_produto pp
              join deusede.produtos pr on pr.id = pp.produto_id
             where coalesce((p ->> 'so_ativos')::boolean, false) = false or pp.ativo) x), '[]');
end $$;

-- p: { id?, produto_id, quantidade, preco, ativo? }  (uma promoção por produto)
create or replace function deusede.salvar_promocao_produto(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.promocoes_produto;
  v_prod deusede.produtos;
  v_qtd numeric := deusede.num(p, 'quantidade');
  v_preco numeric := deusede.num(p, 'preco');
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera as promoções.'; end if;
  select * into v_prod from deusede.produtos where id = deusede.uid(p, 'produto_id');
  if v_prod.id is null then raise exception 'Escolha o produto.'; end if;
  if v_qtd is null or v_qtd <> trunc(v_qtd) or v_qtd < 2 or v_qtd > 100 then raise exception 'A quantidade da promoção vai de 2 a 100.'; end if;
  if v_preco is null or v_preco <= 0 then raise exception 'Informe o preço da promoção.'; end if;
  if v_prod.preco_venda is not null and v_preco >= v_prod.preco_venda * v_qtd then
    raise exception 'O preço da promoção precisa ser menor que % unidades no preço normal (R$ %).', trim_scale(v_qtd), to_char(v_prod.preco_venda * v_qtd, 'FM999G990D00');
  end if;
  insert into deusede.promocoes_produto (produto_id, quantidade, preco, ativo)
  values (v_prod.id, v_qtd::integer, round(v_preco, 2), coalesce((p ->> 'ativo')::boolean, true))
  on conflict (produto_id) do update
    set quantidade = excluded.quantidade, preco = excluded.preco,
        ativo = coalesce((p ->> 'ativo')::boolean, deusede.promocoes_produto.ativo), updated_at = now()
  returning * into v;
  return to_jsonb(v);
end $$;

-- p: { id }
create or replace function deusede.excluir_promocao_produto(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador altera as promoções.'; end if;
  delete from deusede.promocoes_produto where id = deusede.uid(p, 'id');
  return jsonb_build_object('ok', true);
end $$;

grant execute on function deusede.listar_promocoes_produto(jsonb), deusede.salvar_promocao_produto(jsonb), deusede.excluir_promocao_produto(jsonb) to authenticated;
revoke execute on function deusede.listar_promocoes_produto(jsonb), deusede.salvar_promocao_produto(jsonb), deusede.excluir_promocao_produto(jsonb) from anon, public;
