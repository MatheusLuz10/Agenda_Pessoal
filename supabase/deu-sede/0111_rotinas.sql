-- =====================================================================
-- 0111: ROTINAS (checklist do dia).
-- Pedido do dono (24/12): uma aba com o que fazer no começo do dia, no meio,
-- à tarde, à noite e no final. Marca o que fez; no dia seguinte começa limpo.
--
-- NOVO: tabelas rotina_itens e rotina_feitos; funções rotinas_dados,
--   rotina_marcar, rotina_item_salvar e rotina_item_tirar.
-- O dia da rotina vira às 6h da manhã: a loja vende até de madrugada, e o
--   fechamento marcado às 2h ainda é do dia que terminou.
-- NÃO MUDA: vendas, caixa, estoque. Pode rodar de novo (idempotente).
-- =====================================================================
create table if not exists deusede.rotina_itens (
  id uuid primary key default gen_random_uuid(),
  periodo text not null check (periodo in ('comeco', 'meio', 'tarde', 'noite', 'final')),
  texto text not null check (length(btrim(texto)) between 2 and 120),
  -- dia da semana (0 = domingo ... 6 = sábado); vazio = todo dia
  dia_semana int check (dia_semana between 0 and 6),
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists deusede.rotina_feitos (
  item_id uuid not null references deusede.rotina_itens (id) on delete restrict,
  dia date not null,
  quem text not null default '',
  feito_em timestamptz not null default now(),
  primary key (item_id, dia)
);
create index if not exists rotina_feitos_dia on deusede.rotina_feitos (dia);
alter table deusede.rotina_itens enable row level security;
alter table deusede.rotina_feitos enable row level security;
revoke all on deusede.rotina_itens, deusede.rotina_feitos from public, anon, authenticated;

insert into deusede.rotina_itens (periodo, texto, dia_semana, ordem)
select x.periodo, x.texto, x.dia, x.ordem from (values
  ('comeco', 'Contar o troco do caixa', null::int, 1),
  ('comeco', 'Conferir se os freezers estão gelando', null, 2),
  ('comeco', 'Repor cerveja nos freezers (quente na parede, gelada em cima)', null, 3),
  ('comeco', 'Conferir o gelo', null, 4),
  ('comeco', 'Varrer e arrumar a loja', null, 5),
  ('meio', 'Ver no app o que está com estoque baixo', null, 1),
  ('meio', 'Pedir o que está faltando', null, 2),
  ('meio', 'Fazer a lista de compras do fim de semana', 4, 3),
  ('tarde', 'Lançar as notas que chegaram', null, 1),
  ('tarde', 'Ver contas que vencem hoje', null, 2),
  ('tarde', 'Conferir gelo saborizado, copos e canudos', null, 3),
  ('tarde', 'Encher os freezers antes do movimento da noite', null, 4),
  ('noite', 'Repor os freezers', null, 1),
  ('noite', 'Conferir as comandas abertas', null, 2),
  ('noite', 'Trocar o saco de lixo', null, 3),
  ('final', 'Fechar todas as comandas', null, 1),
  ('final', 'Contar o dinheiro e fechar o caixa no app', null, 2),
  ('final', 'Guardar o dinheiro', null, 3),
  ('final', 'Abastecer os freezers para amanhã', null, 4),
  ('final', 'Tirar o lixo, apagar as luzes e trancar', null, 5)
) x(periodo, texto, dia, ordem)
 where not exists (select 1 from deusede.rotina_itens);

create or replace function deusede.rotina_dia(p_agora timestamptz default now())
returns date language sql stable as $$ select ((p_agora at time zone 'America/Sao_Paulo') - interval '6 hours')::date $$;
revoke all on function deusede.rotina_dia(timestamptz) from public, anon, authenticated;

create or replace function deusede.rotinas_dados(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_dia date := rotina_dia();
begin
  if not deusede.pode_ler() then raise exception 'Seu usuário não tem acesso às rotinas.'; end if;
  return jsonb_build_object(
    'dia', v_dia,
    'hora', extract(hour from now()),
    'itens', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'periodo', i.periodo, 'texto', i.texto, 'dia_semana', i.dia_semana,
        'hoje', i.dia_semana is null or i.dia_semana = extract(dow from v_dia),
        'feito_em', f.feito_em, 'quem', f.quem) order by i.periodo, i.ordem, i.criado_em)
      from rotina_itens i left join rotina_feitos f on f.item_id = i.id and f.dia = v_dia where i.ativo), '[]'));
end $$;

-- p: { id, feito: true|false, quem }
create or replace function deusede.rotina_marcar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_id uuid := deusede.uid(p, 'id');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para marcar a rotina.'; end if;
  if not exists (select 1 from rotina_itens where id = v_id and ativo) then raise exception 'Este item saiu da rotina.'; end if;
  if coalesce((p ->> 'feito')::boolean, true) then
    insert into rotina_feitos (item_id, dia, quem) values (v_id, rotina_dia(), left(coalesce(deusede.txt(p, 'quem'), ''), 40)) on conflict do nothing;
  else
    delete from rotina_feitos where item_id = v_id and dia = rotina_dia();
  end if;
  return rotinas_dados();
end $$;

-- p: { id?, periodo, texto, dia_semana? }
create or replace function deusede.rotina_item_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_id uuid := deusede.uid(p, 'id'); v_texto text := btrim(coalesce(deusede.txt(p, 'texto'), '')); v_periodo text := deusede.txt(p, 'periodo'); v_dia int := deusede.num(p, 'dia_semana')::int;
begin
  perform deusede.exigir_edicao();
  if length(v_texto) < 2 or length(v_texto) > 120 then raise exception 'Escreva o que precisa fazer (até 120 letras).'; end if;
  if v_periodo is null or v_periodo not in ('comeco', 'meio', 'tarde', 'noite', 'final') then raise exception 'Escolha a parte do dia.'; end if;
  if v_dia is not null and v_dia not between 0 and 6 then raise exception 'Dia da semana inválido.'; end if;
  if v_id is null then
    insert into rotina_itens (periodo, texto, dia_semana, ordem)
    values (v_periodo, v_texto, v_dia, (select coalesce(max(ordem), 0) + 1 from rotina_itens where periodo = v_periodo));
  else
    update rotina_itens set periodo = v_periodo, texto = v_texto, dia_semana = v_dia where id = v_id and ativo;
    if not found then raise exception 'Este item saiu da rotina.'; end if;
  end if;
  return rotinas_dados();
end $$;

-- Sai da lista; o que já foi marcado fica guardado.
create or replace function deusede.rotina_item_tirar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
begin
  perform deusede.exigir_edicao();
  update rotina_itens set ativo = false where id = deusede.uid(p, 'id');
  return rotinas_dados();
end $$;

revoke all on function deusede.rotinas_dados(jsonb), deusede.rotina_marcar(jsonb), deusede.rotina_item_salvar(jsonb), deusede.rotina_item_tirar(jsonb) from public, anon;
grant execute on function deusede.rotinas_dados(jsonb), deusede.rotina_marcar(jsonb), deusede.rotina_item_salvar(jsonb), deusede.rotina_item_tirar(jsonb) to authenticated;
