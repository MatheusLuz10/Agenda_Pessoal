-- 0082: FOTO E INFORMAÇÕES DOS PRODUTOS NO SITE PARA OS CLIENTES (/contato).
-- Cada produto do site pode ter uma foto e um texto curto (ex.: "Gelada,
-- pronta para beber"). Fica numa tabela SÓ DO SITE (site_produtos): o
-- cadastro de produtos, preços e estoque NÃO MUDAM.
-- As fotos ficam no Storage, numa pasta PÚBLICA "deusede-site" (qualquer
-- pessoa vê a foto pelo link, como num site); só ADM/comprador envia ou apaga.
-- Precisa da 0081. Pode rodar de novo.

create table if not exists deusede.site_produtos (
  produto_id uuid primary key references deusede.produtos (id) on delete cascade,
  foto text check (foto is null or foto ~ '^[a-z0-9-]+/[A-Za-z0-9._-]+$'),
  info text not null default '' check (length(info) <= 200),
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
alter table deusede.site_produtos enable row level security;
revoke all on deusede.site_produtos from anon, authenticated;
grant all on deusede.site_produtos to service_role;

-- ---------- público: agora com foto, marca, volume e informações
create or replace function public.deusede_site_cliente()
returns jsonb language sql stable security definer set search_path = deusede as $$
  select case when not s.publicado then jsonb_build_object('publicado', false) else
    jsonb_build_object(
      'publicado', true,
      'info', jsonb_build_object('nome', s.nome, 'slogan', s.slogan, 'sobre', s.sobre, 'whatsapp', s.whatsapp,
                                 'telefone', s.telefone, 'endereco', s.endereco, 'mapa_link', s.mapa_link,
                                 'horario', s.horario, 'instagram', s.instagram,
                                 'mostrar_precos', s.mostrar_precos, 'mostrar_produtos', s.mostrar_produtos),
      'produtos', case when not s.mostrar_produtos then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', pr.id, 'nome', pr.nome, 'categoria', coalesce(c.nome, 'Outros'),
            'preco', case when s.mostrar_precos then pr.preco_venda end,
            'preco_embalagem', case when s.mostrar_precos then pr.preco_venda_embalagem end,
            'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
            'disponivel', coalesce(e.saldo_unidades, 0) > 0,
            'marca', nullif(btrim(pr.marca), ''), 'volume', pr.volume_por_unidade, 'unidade_medida', pr.unidade_medida,
            'foto', sp.foto, 'info', nullif(sp.info, ''))
          order by lower(coalesce(c.nome, 'zzz')), lower(pr.nome))
          from deusede.produtos pr
          left join deusede.categorias c on c.id = pr.categoria_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
          left join deusede.site_produtos sp on sp.produto_id = pr.id
         where pr.ativo
           and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)
           and not (pr.categoria_id = any (s.categorias_ocultas))), '[]'::jsonb) end)
  end
  from deusede.site_info s where s.id = 1
$$;
revoke all on function public.deusede_site_cliente() from public;
grant execute on function public.deusede_site_cliente() to anon, authenticated;
alter function public.deusede_site_cliente() set timezone to 'America/Sao_Paulo';

-- ---------- ADM: lista dos produtos que vão para o site (com foto e informações)
create or replace function deusede.site_produtos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'produto_id', pr.id, 'nome', pr.nome, 'categoria', coalesce(c.nome, 'Outros'),
        'marca', nullif(btrim(pr.marca), ''), 'volume', pr.volume_por_unidade, 'unidade_medida', pr.unidade_medida,
        'tipo_embalagem', pr.tipo_embalagem, 'unidades_por_embalagem', pr.unidades_por_embalagem,
        'foto', sp.foto, 'info', coalesce(sp.info, ''),
        'no_site', not (pr.categoria_id = any (s.categorias_ocultas)))
      order by lower(coalesce(c.nome, 'zzz')), lower(pr.nome))
      from deusede.produtos pr
      cross join deusede.site_info s
      left join deusede.categorias c on c.id = pr.categoria_id
      left join deusede.site_produtos sp on sp.produto_id = pr.id
     where s.id = 1 and pr.ativo
       and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)), '[]'::jsonb);
end $$;

-- p: { produto_id, foto?: "pasta/arquivo.webp" | null, info?: texto }
-- devolve { anterior: foto antiga } para o app apagar o arquivo velho
create or replace function deusede.site_produto_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_id uuid := nullif(p ->> 'produto_id', '')::uuid; v_antiga text; v_foto text; v_info text;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda o site.'; end if;
  if v_id is null or not exists (select 1 from deusede.produtos where id = v_id) then raise exception 'Produto não encontrado.'; end if;
  select foto, info into v_antiga, v_info from deusede.site_produtos where produto_id = v_id;
  v_foto := case when p ? 'foto' then nullif(p ->> 'foto', '') else v_antiga end;
  if v_foto is not null and v_foto !~ '^[a-z0-9-]+/[A-Za-z0-9._-]+$' then raise exception 'Foto inválida.'; end if;
  v_info := case when p ? 'info' then left(btrim(coalesce(p ->> 'info', '')), 200) else coalesce(v_info, '') end;
  insert into deusede.site_produtos (produto_id, foto, info, atualizado_em, atualizado_por)
  values (v_id, v_foto, v_info, now(), nullif(btrim(coalesce(p ->> 'quem', '')), ''))
  on conflict (produto_id) do update set foto = excluded.foto, info = excluded.info, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
  return jsonb_build_object('foto', v_foto, 'info', v_info,
                            'anterior', case when v_antiga is distinct from v_foto then v_antiga end);
end $$;

grant execute on function deusede.site_produtos_listar(jsonb), deusede.site_produto_salvar(jsonb) to authenticated;
revoke execute on function deusede.site_produtos_listar(jsonb), deusede.site_produto_salvar(jsonb) from anon, public;
alter function deusede.site_produtos_listar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_produto_salvar(jsonb) set timezone to 'America/Sao_Paulo';

-- ---------- fotos (Supabase Storage): pasta PÚBLICA para leitura; só ADM/comprador envia
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('deusede-site', 'deusede-site', true, 3145728, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];
  execute 'drop policy if exists "deusede site ler" on storage.objects';
  execute 'drop policy if exists "deusede site enviar" on storage.objects';
  execute 'drop policy if exists "deusede site trocar" on storage.objects';
  execute 'drop policy if exists "deusede site apagar" on storage.objects';
  -- (o Storage pede "ler" para apagar/trocar; o público vê pelo link da pasta pública)
  execute $p$create policy "deusede site ler" on storage.objects for select to authenticated
    using (bucket_id = 'deusede-site' and deusede.pode_editar())$p$;
  execute $p$create policy "deusede site enviar" on storage.objects for insert to authenticated
    with check (bucket_id = 'deusede-site' and deusede.pode_editar())$p$;
  execute $p$create policy "deusede site trocar" on storage.objects for update to authenticated
    using (bucket_id = 'deusede-site' and deusede.pode_editar())$p$;
  execute $p$create policy "deusede site apagar" on storage.objects for delete to authenticated
    using (bucket_id = 'deusede-site' and deusede.pode_editar())$p$;
end $$;
