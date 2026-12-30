-- =====================================================================
-- 0119: ABA "CONTRATOS" EM DOCUMENTOS.
-- (Feita como 0117 e depois 0118; renumerada para 0119 porque a 0117 é o
-- lançamento do site e a 0118 é a observação da comanda.)
--
-- Pedido do dono (29/12/2026): guardar no app os contratos (o primeiro é o
-- contrato de comodato dos expositores da JR Distribuidora) numa aba própria
-- de Documentos.
--
-- SÓ ACRESCENTA: o tipo de documento 'contrato' passa a ser aceito, além de
--   'documento' e 'nota_compra'.
--   - documentos_categoria_check: aceita também 'contrato'.
--   - documento_registrar: aceita categoria 'contrato' (o resto igual à 0095).
-- NÃO MUDA: nenhum documento já guardado, nenhuma nota, estoque, caixa,
--   preço ou venda. documentos_listar já filtra por qualquer categoria.
-- Pode rodar de novo (idempotente).
-- =====================================================================

alter table deusede.documentos drop constraint if exists documentos_categoria_check;
alter table deusede.documentos add constraint documentos_categoria_check
  check (categoria in ('documento', 'nota_compra', 'contrato'));

-- p: { nome, arquivo_nome, caminho, tipo, tamanho, enviado_por, categoria?, nota_id? }
create or replace function deusede.documento_registrar(p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'deusede'
 set "TimeZone" to 'America/Sao_Paulo'
as $function$
declare
  d deusede.documentos;
  v_cat text := coalesce(deusede.txt(p, 'categoria'), 'documento');
  v_nota uuid := deusede.uid(p, 'nota_id');
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'nome'), ''))) = 0 then raise exception 'Informe o nome do documento.'; end if;
  if length(btrim(deusede.txt(p, 'nome'))) > 120 then raise exception 'Nome muito longo (até 120 letras).'; end if;
  if coalesce(deusede.num(p, 'tamanho'), 0) > 20971520 then raise exception 'O arquivo passa de 20 MB.'; end if;
  if v_cat not in ('documento', 'nota_compra', 'contrato') then raise exception 'Tipo de documento inválido.'; end if;
  if v_nota is not null and not exists (select 1 from deusede.notas_entrada where id = v_nota) then raise exception 'Entrada não encontrada.'; end if;
  insert into deusede.documentos (nome, arquivo_nome, caminho, tipo, tamanho, enviado_por, categoria, nota_id)
  values (btrim(deusede.txt(p, 'nome')), coalesce(deusede.txt(p, 'arquivo_nome'), 'arquivo'), deusede.txt(p, 'caminho'),
    deusede.txt(p, 'tipo'), coalesce(deusede.num(p, 'tamanho'), 0)::bigint, deusede.txt(p, 'enviado_por'), v_cat, v_nota)
  returning * into d;
  return to_jsonb(d) - 'usuario_id';
exception when unique_violation then raise exception 'Esse arquivo já foi registrado.';
          when check_violation then raise exception 'Arquivo inválido.';
end $function$;
