-- =====================================================================
-- 0090: O QUE OS CLIENTES PROCURAM NO SITE (/contato).
-- Cada busca feita na barra "Procurar bebida…" fica guardada: SÓ o termo
-- (em minúsculas, até 60 letras) e a data/hora. Nada de dado pessoal: sem
-- IP, telefone, aparelho ou nome.
-- NOVO: tabela site_buscas; public.deusede_site_registrar_busca (visitante
--   grava, só com o site publicado); deusede.site_buscas_resumo (ADM vê os
--   termos mais procurados e se o site achou produto para eles).
-- NÃO MUDA: produtos, preços, estoque, vendas, configuração do site.
-- Rodar depois da 0086. Pode rodar de novo (idempotente).
-- =====================================================================

create table if not exists deusede.site_buscas (
  id bigint generated always as identity primary key,
  termo text not null check (length(termo) between 2 and 60),
  criado_em timestamptz not null default now()
);
create index if not exists site_buscas_criado_em on deusede.site_buscas (criado_em desc);
alter table deusede.site_buscas enable row level security;
revoke all on deusede.site_buscas from anon, authenticated;
grant all on deusede.site_buscas to service_role;

-- ---------- visitante: guarda a busca (ignora vazia/curta e excesso)
create or replace function public.deusede_site_registrar_busca(p_termo text)
returns void language plpgsql volatile security definer set search_path = deusede as $$
declare
  v text := left(regexp_replace(lower(btrim(coalesce(p_termo, ''))), '\s+', ' ', 'g'), 60);
begin
  if length(v) < 2 then return; end if;
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then return; end if;
  -- trava simples contra robô: no máximo 500 buscas por hora no total
  if (select count(*) from deusede.site_buscas where criado_em > now() - interval '1 hour') >= 500 then return; end if;
  insert into deusede.site_buscas (termo) values (v);
end $$;
revoke all on function public.deusede_site_registrar_busca(text) from public;
grant execute on function public.deusede_site_registrar_busca(text) to anon, authenticated;

-- ---------- ADM: termos mais procurados (p: { dias })
create or replace function deusede.site_buscas_resumo(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_dias int := least(greatest(coalesce(nullif(p->>'dias', '')::int, 30), 1), 365);
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso ao DEU SEDE!.'; end if;
  return jsonb_build_object(
    'dias', v_dias,
    'total', (select count(*) from deusede.site_buscas where criado_em > now() - make_interval(days => v_dias)),
    'termos', coalesce((
      select jsonb_agg(jsonb_build_object('termo', t.termo, 'vezes', t.vezes, 'ultima', t.ultima, 'achou', t.achou) order by t.vezes desc, t.ultima desc)
        from (
          select b.termo, count(*) as vezes, max(b.criado_em) as ultima,
                 exists (select 1 from deusede.produtos pr
                          where pr.ativo and position(translate(b.termo, 'áàâãéêíóôõúüç', 'aaaaeeiooouuc') in translate(lower(pr.nome), 'áàâãéêíóôõúüç', 'aaaaeeiooouuc')) > 0) as achou
            from deusede.site_buscas b
           where b.criado_em > now() - make_interval(days => v_dias)
           group by b.termo
           order by count(*) desc, max(b.criado_em) desc
           limit 50) t), '[]'::jsonb));
end $$;
revoke all on function deusede.site_buscas_resumo(jsonb) from public, anon;
grant execute on function deusede.site_buscas_resumo(jsonb) to authenticated;
