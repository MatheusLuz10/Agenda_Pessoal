-- 0086: SITE PARA OS CLIENTES (página de contato pública, sem login).
-- Endereço: .../contato. Mostra o nome da loja, o texto "sobre", endereço,
-- horário, WhatsApp, Instagram e (se ligado) a lista de produtos.
-- Os PREÇOS só aparecem se "mostrar_precos" estiver ligado; desligado, o
-- visitante vê o botão "Solicitar valor" (abre o WhatsApp).
--
-- SÓ CRIA COISAS NOVAS: a tabela site_info (1 linha) e 3 funções. Não muda
-- produto, preço, estoque, venda nem nada que já existe. Pode rodar de novo.

create table if not exists deusede.site_info (
  id int primary key default 1 check (id = 1),
  publicado boolean not null default false,
  nome text not null default 'DEU SEDE!',
  slogan text not null default '',
  sobre text not null default '',
  whatsapp text not null default '',
  telefone text not null default '',
  endereco text not null default '',
  mapa_link text not null default '',
  horario text not null default '',
  instagram text not null default '',
  mostrar_produtos boolean not null default true,
  mostrar_precos boolean not null default false,
  -- categorias que NÃO aparecem no site (ex.: cigarro)
  categorias_ocultas uuid[] not null default '{}',
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
insert into deusede.site_info (id) values (1) on conflict (id) do nothing;
alter table deusede.site_info enable row level security;
revoke all on deusede.site_info from anon, authenticated;
grant all on deusede.site_info to service_role;

-- ---------- público (sem login): só o que o visitante pode ver.
-- Fica no esquema "public" (o visitante sem login não entra no esquema deusede).
-- O preço só sai do banco se "mostrar_precos" estiver ligado.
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
            'disponivel', coalesce(e.saldo_unidades, 0) > 0)
          order by lower(coalesce(c.nome, 'zzz')), lower(pr.nome))
          from deusede.produtos pr
          left join deusede.categorias c on c.id = pr.categoria_id
          left join deusede.vw_estoque e on e.produto_id = pr.id
         where pr.ativo
           and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)
           and not (pr.categoria_id = any (s.categorias_ocultas))), '[]'::jsonb) end)
  end
  from deusede.site_info s where s.id = 1
$$;
revoke all on function public.deusede_site_cliente() from public;
grant execute on function public.deusede_site_cliente() to anon, authenticated;
alter function public.deusede_site_cliente() set timezone to 'America/Sao_Paulo';

-- ---------- ADM: ler e salvar
create or replace function deusede.site_config(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return (select to_jsonb(s) from deusede.site_info s where s.id = 1)
    || jsonb_build_object('categorias', coalesce((
         select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome,
                  'produtos', (select count(*) from deusede.produtos pr where pr.categoria_id = c.id and pr.ativo
                                and (pr.preco_venda is not null or pr.preco_venda_embalagem is not null)))
                order by lower(c.nome))
           from deusede.categorias c), '[]'::jsonb));
end $$;

create or replace function deusede.site_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_txt text; v_max int;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda o site.'; end if;
  foreach v_txt in array array['nome','slogan','sobre','whatsapp','telefone','endereco','mapa_link','horario','instagram'] loop
    v_max := case when v_txt = 'sobre' then 1500 else 300 end;
    if length(coalesce(p ->> v_txt, '')) > v_max then
      raise exception 'Texto grande demais em "%".', v_txt;
    end if;
  end loop;
  if length(btrim(coalesce(p ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome da loja.'; end if;
  if coalesce(p ->> 'mapa_link', '') <> '' and (p ->> 'mapa_link') !~* '^https://' then raise exception 'O link do mapa precisa começar com https://'; end if;
  update deusede.site_info set
    publicado = coalesce((p ->> 'publicado')::boolean, publicado),
    nome = btrim(p ->> 'nome'),
    slogan = btrim(coalesce(p ->> 'slogan', '')),
    sobre = btrim(coalesce(p ->> 'sobre', '')),
    whatsapp = regexp_replace(coalesce(p ->> 'whatsapp', ''), '\D', '', 'g'),
    telefone = btrim(coalesce(p ->> 'telefone', '')),
    endereco = btrim(coalesce(p ->> 'endereco', '')),
    mapa_link = btrim(coalesce(p ->> 'mapa_link', '')),
    horario = btrim(coalesce(p ->> 'horario', '')),
    instagram = regexp_replace(btrim(coalesce(p ->> 'instagram', '')), '^@', ''),
    mostrar_produtos = coalesce((p ->> 'mostrar_produtos')::boolean, mostrar_produtos),
    mostrar_precos = coalesce((p ->> 'mostrar_precos')::boolean, mostrar_precos),
    categorias_ocultas = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p -> 'categorias_ocultas') x), '{}'),
    atualizado_em = now(),
    atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
  where id = 1;
  return deusede.site_config('{}');
end $$;

alter function deusede.site_config(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.site_salvar(jsonb) set timezone to 'America/Sao_Paulo';
grant execute on function deusede.site_config(jsonb), deusede.site_salvar(jsonb) to authenticated;
revoke execute on function deusede.site_config(jsonb), deusede.site_salvar(jsonb) from anon, public;
