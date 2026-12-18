-- =====================================================================
-- 0099: MOTOBOY — UM CADASTRO POR CELULAR E POR NOME.
--   - "Seja nosso motoboy" (site): se o WhatsApp OU o nome já tiver
--     cadastro, não cria outro. Devolve "ja_cadastrado" com o motivo
--     ("telefone" ou "nome") e o WhatsApp da loja (site_info.whatsapp),
--     para a página mostrar o botão "Falar com o administrador".
--   - Nome igual: sem diferença de maiúsculas, acentos e espaços extras
--     ("João  da Silva" = "joao da silva").
--   - ADM (Motoboys → salvar): também barra nome repetido ao cadastrar ou
--     ao trocar o nome. Editar outros dados de quem já está repetido
--     continua livre (nada que já existe é apagado ou alterado).
--   - Sem trava única no banco para o nome: já pode haver nomes repetidos
--     de antes, e eles ficam como estão. O WhatsApp já é único (0092).
-- NÃO MUDA: dados dos motoboys, pedidos, entregas, produtos, estoque, caixa.
-- Rodar depois da 0096. Pode rodar de novo (idempotente).
-- =====================================================================

-- chave do nome para comparar: minúsculo, sem acento, espaços normais
create or replace function deusede.motoboy_nome_chave(p_nome text)
returns text language sql immutable as $$
  select lower(regexp_replace(btrim(translate(coalesce(p_nome, ''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy')), '\s+', ' ', 'g'))
$$;
revoke all on function deusede.motoboy_nome_chave(text) from public, anon, authenticated;

-- ---------- público: "Seja nosso motoboy" (igual à 0096 + nome único)
create or replace function public.deusede_site_cadastrar_motoboy(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = deusede as $$
declare
  v_nome text := left(btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_bairro text := left(btrim(coalesce(p ->> 'bairro', '')), 60);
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
  insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, origem, status, codigo_hash, codigo_criado_em)
  values (v_nome, v_tel, v_bairro, coalesce((p ->> 'tem_moto')::boolean, true), coalesce((p ->> 'tem_cnh')::boolean, true),
          left(btrim(coalesce(p ->> 'moto', '')), 60), left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
          left(btrim(coalesce(p ->> 'observacao', '')), 300), 'site', 'candidato', deusede.motoboy_hash_codigo(v_codigo), now())
  returning * into v;
  return jsonb_build_object('ok', true, 'ja_cadastrado', false, 'codigo', v_codigo, 'foto_caminho', deusede.motoboy_reservar_foto(v.id));
end $$;
revoke all on function public.deusede_site_cadastrar_motoboy(jsonb) from public;
grant execute on function public.deusede_site_cadastrar_motoboy(jsonb) to anon, authenticated;

-- ---------- ADM: igual à 0096 + nome único (ao cadastrar ou trocar o nome)
create or replace function deusede.motoboy_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_nome text := left(btrim(regexp_replace(coalesce(p ->> 'nome', ''), '\s+', ' ', 'g')), 80);
  v_tel text := regexp_replace(coalesce(p ->> 'telefone', ''), '\D', '', 'g');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'ativo');
  v_nome_antes text;
  v deusede.motoboys;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador cadastra motoboy.'; end if;
  if length(v_nome) < 2 then raise exception 'Escreva o nome do motoboy.'; end if;
  if length(v_tel) not between 10 and 13 then raise exception 'WhatsApp inválido: coloque o DDD.'; end if;
  if v_status not in ('candidato', 'ativo', 'inativo', 'recusado') then raise exception 'Situação inválida.'; end if;
  if exists (select 1 from deusede.motoboys where telefone = v_tel and id is distinct from v_id) then
    raise exception 'Já existe motoboy com esse WhatsApp.';
  end if;
  if v_id is not null then
    select nome into v_nome_antes from deusede.motoboys where id = v_id;
  end if;
  if (v_nome_antes is null or deusede.motoboy_nome_chave(v_nome_antes) <> deusede.motoboy_nome_chave(v_nome))
     and exists (select 1 from deusede.motoboys
                  where deusede.motoboy_nome_chave(nome) = deusede.motoboy_nome_chave(v_nome) and id is distinct from v_id) then
    raise exception 'Já existe motoboy com esse nome.';
  end if;
  if v_id is null then
    insert into deusede.motoboys (nome, telefone, bairro, tem_moto, tem_cnh, moto, disponibilidade, observacao, origem, status, atualizado_por)
    values (v_nome, v_tel, left(btrim(coalesce(p ->> 'bairro', '')), 60), coalesce((p ->> 'tem_moto')::boolean, true),
            coalesce((p ->> 'tem_cnh')::boolean, true), left(btrim(coalesce(p ->> 'moto', '')), 60),
            left(btrim(coalesce(p ->> 'disponibilidade', '')), 120), left(btrim(coalesce(p ->> 'observacao', '')), 300),
            'adm', v_status, nullif(btrim(coalesce(p ->> 'quem', '')), ''))
    returning * into v;
  else
    update deusede.motoboys set nome = v_nome, telefone = v_tel,
      bairro = left(btrim(coalesce(p ->> 'bairro', '')), 60),
      tem_moto = coalesce((p ->> 'tem_moto')::boolean, tem_moto), tem_cnh = coalesce((p ->> 'tem_cnh')::boolean, tem_cnh),
      moto = left(btrim(coalesce(p ->> 'moto', '')), 60), disponibilidade = left(btrim(coalesce(p ->> 'disponibilidade', '')), 120),
      observacao = left(btrim(coalesce(p ->> 'observacao', '')), 300), status = v_status,
      acesso = case when coalesce((p ->> 'novo_link')::boolean, false) then gen_random_uuid() else acesso end,
      atualizado_em = now(), atualizado_por = nullif(btrim(coalesce(p ->> 'quem', '')), '')
    where id = v_id
    returning * into v;
    if not found then raise exception 'Motoboy não encontrado.'; end if;
  end if;
  return deusede.motoboy_publico(v);
end $$;
alter function deusede.motoboy_salvar(jsonb) set timezone to 'America/Sao_Paulo';
revoke all on function deusede.motoboy_salvar(jsonb) from public, anon;
grant execute on function deusede.motoboy_salvar(jsonb) to authenticated;
