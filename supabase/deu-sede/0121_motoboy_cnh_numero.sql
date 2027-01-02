-- =====================================================================
-- 0121: MOTOBOY — NÚMERO DA CNH NO CADASTRO.
--   - "Seja nosso motoboy": quem marca que tem CNH escreve o número dela
--     (11 números). Sem CNH, fica vazio.
--   - O número só aparece para administrador no ADM (Motoboys). Quem só
--     vende não vê, e nada do site público devolve o número.
-- SÓ ACRESCENTA a coluna cnh_numero (vazia nos cadastros que já existem) e
-- troca o texto de duas funções. NÃO MUDA: dados dos motoboys, pedidos,
-- entregas, produtos, estoque, caixa.
-- Rodar depois da 0099. Pode rodar de novo (idempotente).
-- =====================================================================

alter table deusede.motoboys add column if not exists cnh_numero text;

-- ---------- público: "Seja nosso motoboy" (igual à 0099 + número da CNH)
create or replace function public.deusede_site_cadastrar_motoboy(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_bairro text := left(btrim(coalesce(p ->> 'bairro', '')), 60);
  v_tem_cnh boolean := coalesce((p ->> 'tem_cnh')::boolean, true);
  v_cnh text := regexp_replace(coalesce(p ->> 'cnh_numero', ''), '\D', '', 'g');
  v_contato text := regexp_replace(coalesce((select whatsapp from deusede.site_info where id = 1), ''), '\D', '', 'g');
  v_codigo text;
  v deusede.motoboys;
begin
  if not coalesce((select publicado from deusede.site_info where id = 1), false) then
    raise exception 'Cadastro fechado no momento.';
  end if;
  if length(v_nome) < 3 then raise exception 'Escreva seu nome completo.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'WhatsApp inválido: coloque o DDD.'; end if;
  if length(v_bairro) < 3 then raise exception 'Escreva o bairro onde você mora.'; end if;
  -- 0121: tem CNH → número da CNH (11 números)
  if v_tem_cnh and length(v_cnh) <> 11 then raise exception 'Escreva o número da sua CNH (11 números).'; end if;
  -- trava contra robô: no máximo 20 cadastros por hora no total
  if (select count(*) from deusede.motoboys where origem = 'site' and criado_em > now() - interval '1 hour') >= 20 then
    raise exception 'Muitos cadastros agora. Tente mais tarde.';
  end if;
  -- já cadastrado: NÃO gera código novo nem troca os dados aqui (quem só
  -- sabe o WhatsApp ou o nome não pode mexer no cadastro de outro).
  if exists (select 1 from deusede.motoboys where telefone = v_tel) then
    return jsonb_build_object('ok', true, 'ja_cadastrado', true, 'motivo', 'telefone', 'contato', v_contato);
  end if;
  if exists (select 1 from deusede.motoboys where deusede.motoboy_nome_chave(nome) = deusede.motoboy_nome_chave(v_nome)) then
    return jsonb_build_object('ok', true, 'ja_cadastrado', true, 'motivo', 'nome', 'contato', v_contato);
  end if;
  v_codigo := deusede.motoboy_gerar_codigo();
  insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, cnh_numero, moto, disponibilidade, observacao, origem, status, codigo_hash, codigo_criado_em)
  values (v_nome, v_tel, v_bairro, coalesce((p ->> 'tem_moto')::boolean, true), v_tem_cnh, case when v_tem_cnh then v_cnh end,
          left(btrim(coalesce(p ->> 'moto', '')), 60), left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
          left(btrim(coalesce(p ->> 'observacao', '')), 300), 'site', 'candidato', deusede.motoboy_hash_codigo(v_codigo), now())
  returning * into v;
  return jsonb_build_object('ok', true, 'ja_cadastrado', false, 'codigo', v_codigo, 'foto_caminho', deusede.motoboy_reservar_foto(v.id));
end $$;
revoke all on function public.deusede_site_cadastrar_motoboy(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_motoboy(jsonb) to anon, authenticated;

-- ---------- ADM: lista (igual à 0096; o número da CNH só para administrador)
create or replace function deusede.motoboys_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare v_dias int := least(greatest(coalesce(nullif(p ->> 'dias', '')::int, 30), 1), 365);
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso aos motoboys.'; end if;
  return jsonb_build_object('dias', v_dias, 'motoboys', coalesce((
    select jsonb_agg((deusede.motoboy_publico(m) - (case when deusede.pode_editar() then array[]::text[] else array['acesso', 'cnh_numero'] end)) || jsonb_build_object(
        'entregas', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'fretes', (select coalesce(sum(sp.taxa_entrega), 0) from deusede.site_pedidos sp where sp.motoboy_id = m.id and (sp.status = 'concluido' or sp.entregue_em is not null) and sp.status <> 'cancelado' and sp.criado_em > now() - make_interval(days => v_dias)),
        'em_rota', (select count(*) from deusede.site_pedidos sp where sp.motoboy_id = m.id and sp.status = 'saiu'))
      order by case m.status when 'candidato' then 0 when 'ativo' then 1 when 'inativo' then 2 else 3 end, lower(m.nome))
      from deusede.motoboys m), '[]'::jsonb));
end $$;
-- recriar a função apaga o horário que a 0096 tinha posto: põe de novo
alter function deusede.motoboys_listar(jsonb) set timezone to 'America/Sao_Paulo';
