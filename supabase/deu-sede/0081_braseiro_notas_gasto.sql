-- =====================================================================
-- DEU SEDE! — Migração 0081: NOTAS DE GASTOS do BRASEIRO.
--
-- O QUE MUDA NO BANCO:
--   * tabela NOVA braseiro_notas: cada nota de gasto do Braseiro (dia,
--     fornecedor, número da nota, o que foi comprado, VALOR FINAL, quem
--     lançou). Não se apaga: nota errada é cancelada com motivo;
--   * braseiro_nota_lancar e braseiro_nota_cancelar;
--   * braseiro_vendas_churrasquinho (Vendas Braseiro) continua igual à 0080
--     (quantidade e valor de venda) e passa a devolver também os GASTOS
--     (soma das notas do período, sem as canceladas), o GANHO (valor
--     vendido − notas), os gastos de cada dia e a lista das notas.
-- NÃO MUDA: vendas, caixa, estoque, produtos da DEU SEDE! (as notas são só
-- do Braseiro e não saem do caixa da DEU SEDE!).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0080. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create table if not exists deusede.braseiro_notas (
  id uuid primary key default gen_random_uuid(),
  chave_idempotencia uuid unique,
  dia date not null,
  fornecedor text not null default '' check (length(fornecedor) <= 80),
  numero text not null default '' check (length(numero) <= 40),
  descricao text not null check (length(btrim(descricao)) between 2 and 200),
  valor numeric(12, 2) not null check (valor > 0 and valor <= 100000),
  quem text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  cancelada boolean not null default false,
  cancelada_em timestamptz,
  motivo_cancelamento text
);
create index if not exists braseiro_notas_dia on deusede.braseiro_notas (dia desc);
alter table deusede.braseiro_notas enable row level security;
revoke all on deusede.braseiro_notas from anon, authenticated;

create or replace function deusede.braseiro_notas_sem_apagar()
returns trigger language plpgsql as $$
begin
  raise exception 'Nota de gasto não se apaga: cancele com o motivo.';
end $$;
drop trigger if exists braseiro_notas_sem_apagar on deusede.braseiro_notas;
create trigger braseiro_notas_sem_apagar before delete on deusede.braseiro_notas
  for each row execute function deusede.braseiro_notas_sem_apagar();

-- p: { dia?, fornecedor?, numero?, descricao, valor, quem?, chave_idempotencia? }
create or replace function deusede.braseiro_nota_lancar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := deusede.uid(p, 'chave_idempotencia');
  v_dia date := coalesce(deusede.txt(p, 'dia')::date, deusede.data_brasil(now()));
  v_valor numeric := round(deusede.num(p, 'valor'), 2);
  v_desc text := btrim(coalesce(deusede.txt(p, 'descricao'), ''));
  n deusede.braseiro_notas;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador lança nota do Braseiro.'; end if;
  if v_chave is not null then
    select * into n from deusede.braseiro_notas where chave_idempotencia = v_chave;
    if found then return to_jsonb(n); end if;
  end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor final da nota.'; end if;
  if v_valor > 100000 then raise exception 'Valor muito alto.'; end if;
  if length(v_desc) < 2 then raise exception 'Escreva o que foi comprado.'; end if;
  if v_dia > deusede.data_brasil(now()) then raise exception 'A data da nota não pode ser no futuro.'; end if;
  insert into deusede.braseiro_notas (chave_idempotencia, dia, fornecedor, numero, descricao, valor, quem)
  values (v_chave, v_dia, left(btrim(coalesce(deusede.txt(p, 'fornecedor'), '')), 80), left(btrim(coalesce(deusede.txt(p, 'numero'), '')), 40),
          left(v_desc, 200), v_valor, nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), ''))
  returning * into n;
  return to_jsonb(n);
end $$;

-- p: { id, motivo }
create or replace function deusede.braseiro_nota_cancelar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare n deusede.braseiro_notas; v_motivo text := btrim(coalesce(deusede.txt(p, 'motivo'), ''));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador cancela nota do Braseiro.'; end if;
  if length(v_motivo) < 3 then raise exception 'Escreva o motivo do cancelamento.'; end if;
  select * into n from deusede.braseiro_notas where id = deusede.uid(p, 'id') for update;
  if n.id is null then raise exception 'Nota não encontrada.'; end if;
  if n.cancelada then raise exception 'Esta nota já foi cancelada.'; end if;
  update deusede.braseiro_notas set cancelada = true, cancelada_em = now(), motivo_cancelamento = left(v_motivo, 200) where id = n.id returning * into n;
  return to_jsonb(n);
end $$;

-- p: { de, ate } -> o mesmo da 0080 (quantidade e valor de venda) + notas de gasto e ganho
create or replace function deusede.braseiro_vendas_churrasquinho(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_de date := coalesce(deusede.txt(p, 'de')::date, deusede.data_brasil(now()) - 30);
  v_ate date := coalesce(deusede.txt(p, 'ate')::date, deusede.data_brasil(now()));
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador vê as vendas do Braseiro.'; end if;
  return (
    with it as (
      select deusede.data_brasil(v.created_at) as dia, v.created_at, v.id as venda_id, v.desconto,
             i.produto_nome as nome, i.quantidade_unidades as qtd, i.subtotal as valor, i.preco_unitario as preco,
             -- novos: "Churrasquinho · Sabor · Tipo"
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 2) end as sabor,
             case when i.produto_nome ~* '^churrasquinho · ' then split_part(i.produto_nome, ' · ', 3)
                  when i.produto_nome ~* 'complet|jantinh' then 'Completo'
                  when i.produto_nome ~* 'cobert' then 'Coberto'
                  when i.produto_nome ~* 'adicional' then 'Adicional'
                  when i.produto_nome ~* 'simples' then 'Simples' end as tipo,
             not (i.produto_nome ~* '^churrasquinho · ') as antigo
        from deusede.venda_itens i join deusede.vendas v on v.id = i.venda_id
       where v.status = 'concluida'
         and deusede.data_brasil(v.created_at) between v_de and v_ate
         and i.produto_nome ~* '(churrasquinh|espetinh|espeto)'
         and i.produto_nome !~* '(salgad|amendup|chips)'
    ), nt as (
      select * from deusede.braseiro_notas where dia between v_de and v_ate
    ), dias as (
      -- dias com venda ou com nota (uma nota num dia sem venda também aparece)
      select dia from it union select dia from nt where not cancelada
    )
    select jsonb_build_object(
      'de', v_de, 'ate', v_ate,
      'total', coalesce((select sum(qtd) from it), 0),
      'valor', coalesce((select sum(valor) from it), 0),
      'antigos', coalesce((select sum(qtd) from it where antigo), 0),
      -- vendas com desconto no total (o desconto não sai do valor acima)
      'vendas_com_desconto', (select count(distinct venda_id) from it where desconto > 0),
      'gastos', coalesce((select sum(valor) from nt where not cancelada), 0),
      'ganho', coalesce((select sum(valor) from it), 0) - coalesce((select sum(valor) from nt where not cancelada), 0),
      'por_dia', coalesce((select jsonb_agg(jsonb_build_object(
            'dia', d.dia,
            'qtd', coalesce((select sum(qtd) from it where it.dia = d.dia), 0),
            'valor', coalesce((select sum(valor) from it where it.dia = d.dia), 0),
            'gastos', coalesce((select sum(valor) from nt where nt.dia = d.dia and not cancelada), 0)) order by d.dia desc) from dias d), '[]'),
      'por_tipo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t, 'qtd', q, 'valor', vl) order by q desc, t) from (select coalesce(tipo, 'Sem tipo') t, sum(qtd) q, sum(valor) vl from it group by 1) d), '[]'),
      'por_sabor', coalesce((select jsonb_agg(jsonb_build_object('sabor', s, 'qtd', q, 'valor', vl) order by q desc, s) from (select coalesce(sabor, 'Sem sabor (lançamento antigo)') s, sum(qtd) q, sum(valor) vl from it group by 1) d), '[]'),
      'itens', coalesce((select jsonb_agg(jsonb_build_object('quando', created_at, 'nome', nome, 'qtd', qtd, 'preco', preco, 'valor', valor, 'antigo', antigo) order by created_at desc) from it), '[]'),
      'notas', coalesce((select jsonb_agg(to_jsonb(nt) - 'chave_idempotencia' - 'criado_por' order by nt.dia desc, nt.criado_em desc) from nt), '[]'))
  );
end $$;

grant execute on function deusede.braseiro_nota_lancar(jsonb), deusede.braseiro_nota_cancelar(jsonb), deusede.braseiro_vendas_churrasquinho(jsonb) to authenticated;
revoke execute on function deusede.braseiro_nota_lancar(jsonb), deusede.braseiro_nota_cancelar(jsonb), deusede.braseiro_vendas_churrasquinho(jsonb) from anon, public;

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
