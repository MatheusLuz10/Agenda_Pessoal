-- =====================================================================
-- 0120: MOTOBOY — "ESQUECI MEU CÓDIGO": VER A SITUAÇÃO PELO NOME E WHATSAPP.
-- (Feita como 0118; renumerada para 0120 porque a 0118 é a observação da
-- comanda e a 0119 é a aba Contratos.)
--   - Quem não guardou o código do cadastro digita o nome completo e o
--     WhatsApp do cadastro e vê na hora se está esperando, aprovado ou
--     recusado (sem e-mail).
--   - Os dois precisam bater com o mesmo cadastro (nome sem diferença de
--     maiúsculas, acentos e espaços, como na 0099).
--   - Só mostra a situação. NÃO mostra nem troca o código e NÃO cria senha:
--     o código fica guardado embaralhado e é ele que deixa criar a senha
--     (quem só sabe o nome e o WhatsApp não entra na conta de outro).
--     Aprovado sem senha: a loja manda um código novo pelo ADM, como hoje.
-- SÓ ACRESCENTA uma função. NÃO MUDA: dados dos motoboys, pedidos,
-- entregas, produtos, estoque, caixa.
-- Rodar depois da 0099. Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function public.deusede_motoboy_situacao_por_dados(p_nome text, p_telefone text)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_chave text := deusede.motoboy_nome_chave(p_nome);
  m deusede.motoboys;
  n int;
begin
  if length(v_chave) < 3 then raise exception 'Escreva seu nome completo, igual ao do cadastro.'; end if;
  if length(v_tel) < 10 then raise exception 'Escreva seu WhatsApp com DDD.'; end if;
  -- WhatsApp igual, ou com/sem o 55 se só um bater (como no entrar)
  select count(*) into n from deusede.motoboys where right(telefone, 10) = right(v_tel, 10) and deusede.motoboy_nome_chave(nome) = v_chave;
  if n = 1 then
    select * into m from deusede.motoboys where right(telefone, 10) = right(v_tel, 10) and deusede.motoboy_nome_chave(nome) = v_chave;
  end if;
  if m.id is null then raise exception 'Não achamos cadastro com esse nome e WhatsApp. Confira ou fale com a loja.'; end if;
  return jsonb_build_object(
    'nome', split_part(m.nome, ' ', 1),
    'situacao', case m.status when 'ativo' then 'aprovado' when 'candidato' then 'esperando' when 'recusado' then 'recusado' else 'desativado' end,
    'tem_senha', m.senha_hash is not null,
    'tem_foto', m.foto is not null);
end $$;
revoke all on function public.deusede_motoboy_situacao_por_dados(text, text) from public;
grant execute on function public.deusede_motoboy_situacao_por_dados(text, text) to anon, authenticated;
