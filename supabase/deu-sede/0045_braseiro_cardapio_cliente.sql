-- =====================================================================
-- DEU SEDE! — Migração 0045: CARDÁPIO DO BRASEIRO PARA O CLIENTE.
--
-- * Página pública (sem login), aberta pelo QR code: mostra o que está no
--   PDV do Braseiro (espetinhos com formatos, acompanhamentos, combos e as
--   bebidas que vêm da DEU SEDE!), com preço e "Esgotado hoje".
--   O cliente só VÊ: não pede, não grava nada. Não mostra custo, estoque
--   nem nada interno.
-- * Informações do topo (horário, endereço, WhatsApp, recado do rodapé) e
--   as BEBIDAS DO CARDÁPIO — só administrador altera. Só aparecem as
--   bebidas marcadas (produto novo da DEU SEDE! não entra sozinho); no
--   começo vêm marcadas as das categorias cervejas, refrigerantes,
--   energéticos e águas.
-- * "Esgotado hoje" com um toque, sem abrir o item inteiro.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0043. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.braseiro_cardapio_info (
  id integer primary key default 1 check (id = 1),
  slogan text not null default 'Espetinhos na brasa',
  horario text not null default '',
  endereco text not null default '',
  whatsapp text not null default '',
  recado text not null default '',
  bebidas_no_cardapio uuid[] not null default '{}',
  atualizado_em timestamptz not null default now()
);
-- (banco de teste que rodou a versão antiga desta migração)
alter table deusede.braseiro_cardapio_info add column if not exists bebidas_no_cardapio uuid[] not null default '{}';
alter table deusede.braseiro_cardapio_info drop column if exists bebidas_ocultas;
-- começa com as bebidas geladas marcadas (só na primeira vez)
insert into deusede.braseiro_cardapio_info (id, bebidas_no_cardapio)
select 1, coalesce(array_agg(pr.id order by pr.nome), '{}')
  from deusede.produtos pr
  join deusede.categorias c on c.id = pr.categoria_id
 where lower(btrim(c.nome)) in ('cervejas', 'cerveja', 'refrigerantes', 'refrigerante', 'energéticos', 'energético',
                                'energeticos', 'energetico', 'águas', 'água', 'aguas', 'agua')
on conflict (id) do nothing;
alter table deusede.braseiro_cardapio_info enable row level security;
revoke all on deusede.braseiro_cardapio_info from anon, authenticated;
grant all on deusede.braseiro_cardapio_info to service_role;

-- ---------- público (sem login): só o que o cliente precisa ver.
-- Fica no esquema "public" (o visitante sem login não entra no esquema
-- deusede); só lê, e só devolve o que aparece no cardápio.
drop function if exists deusede.braseiro_cardapio_publico(jsonb);
create or replace function public.braseiro_cardapio_cliente()
returns jsonb language sql stable security definer set search_path = deusede as $$
  select jsonb_build_object(
    'info', (select jsonb_build_object('slogan', c.slogan, 'horario', c.horario, 'endereco', c.endereco, 'whatsapp', c.whatsapp, 'recado', c.recado)
               from deusede.braseiro_cardapio_info c where c.id = 1),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', i.id, 'nome', i.nome, 'descricao', i.descricao, 'categoria', i.categoria, 'desenho', i.desenho,
          'esgotado', i.esgotado, 'ordem', i.ordem, 'preco', i.preco, 'formatos', i.formatos,
          'preco_simples', i.preco_simples, 'preco_jantinha', i.preco_jantinha, 'preco_coberto', i.preco_coberto,
          'composicao', i.composicao)
        order by case i.categoria when 'espetinhos' then 1 when 'combos' then 2 when 'acompanhamentos' then 3 else 4 end, i.ordem, lower(i.nome))
        from deusede.braseiro_itens i
       where i.categoria <> 'bebidas'), '[]'::jsonb),
    'bebidas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', pr.id, 'nome', pr.nome, 'categoria', e.categoria_nome,
          'preco', pr.preco_venda, 'preco_embalagem', pr.preco_venda_embalagem,
          'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
          'esgotado', coalesce(e.saldo_unidades, 0) <= 0)
        order by lower(coalesce(e.categoria_nome, '')), lower(pr.nome))
        from deusede.produtos pr
        join deusede.vw_estoque e on e.produto_id = pr.id
       where pr.ativo
         and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)
         and pr.id = any (coalesce((select c.bebidas_no_cardapio from deusede.braseiro_cardapio_info c where c.id = 1), '{}'))), '[]'::jsonb)
  )
$$;
revoke all on function public.braseiro_cardapio_cliente() from public;
grant execute on function public.braseiro_cardapio_cliente() to anon, authenticated;
alter function public.braseiro_cardapio_cliente() set timezone to 'America/Sao_Paulo';

-- ---------- dentro do app
create or replace function deusede.braseiro_cardapio_config(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare c deusede.braseiro_cardapio_info;
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  select * into c from deusede.braseiro_cardapio_info where id = 1;
  return jsonb_build_object('slogan', c.slogan, 'horario', c.horario, 'endereco', c.endereco, 'whatsapp', c.whatsapp,
    'recado', c.recado, 'bebidas_no_cardapio', to_jsonb(c.bebidas_no_cardapio), 'atualizado_em', c.atualizado_em);
end $$;

create or replace function deusede.braseiro_salvar_cardapio_info(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_slogan text := btrim(coalesce(deusede.txt(p, 'slogan'), ''));
  v_horario text := btrim(coalesce(deusede.txt(p, 'horario'), ''));
  v_endereco text := btrim(coalesce(deusede.txt(p, 'endereco'), ''));
  v_whats text := btrim(coalesce(deusede.txt(p, 'whatsapp'), ''));
  v_recado text := btrim(coalesce(deusede.txt(p, 'recado'), ''));
  v_lista uuid[];
begin
  if not deusede.pode_editar() then raise exception 'Só administrador altera o cardápio do Braseiro.'; end if;
  if length(v_slogan) > 60 then raise exception 'Frase do topo muito longa (até 60 letras).'; end if;
  if length(v_horario) > 120 then raise exception 'Horário muito longo (até 120 letras).'; end if;
  if length(v_endereco) > 160 then raise exception 'Endereço muito longo (até 160 letras).'; end if;
  if length(v_whats) > 30 then raise exception 'WhatsApp inválido.'; end if;
  if length(v_recado) > 200 then raise exception 'Recado muito longo (até 200 letras).'; end if;
  if p ? 'bebidas_no_cardapio' then
    select coalesce(array_agg(distinct x::uuid), '{}') into v_lista from jsonb_array_elements_text(coalesce(p -> 'bebidas_no_cardapio', '[]')) x;
  end if;
  update deusede.braseiro_cardapio_info set
    slogan = case when p ? 'slogan' then v_slogan else slogan end,
    horario = case when p ? 'horario' then v_horario else horario end,
    endereco = case when p ? 'endereco' then v_endereco else endereco end,
    whatsapp = case when p ? 'whatsapp' then v_whats else whatsapp end,
    recado = case when p ? 'recado' then v_recado else recado end,
    bebidas_no_cardapio = coalesce(v_lista, bebidas_no_cardapio),
    atualizado_em = now()
  where id = 1;
  return deusede.braseiro_cardapio_config('{}');
end $$;

-- p: { id, esgotado }
create or replace function deusede.braseiro_definir_esgotado(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v deusede.braseiro_itens;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador altera o cardápio do Braseiro.'; end if;
  update deusede.braseiro_itens set esgotado = coalesce((p ->> 'esgotado')::boolean, false), updated_at = now(), updated_by = auth.uid()
   where id = deusede.uid(p, 'id') returning * into v;
  if v.id is null then raise exception 'Item não encontrado.'; end if;
  return jsonb_build_object('id', v.id, 'esgotado', v.esgotado);
end $$;

grant execute on function deusede.braseiro_cardapio_config(jsonb), deusede.braseiro_salvar_cardapio_info(jsonb), deusede.braseiro_definir_esgotado(jsonb) to authenticated;
revoke execute on function deusede.braseiro_cardapio_config(jsonb), deusede.braseiro_salvar_cardapio_info(jsonb), deusede.braseiro_definir_esgotado(jsonb) from anon, public;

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
