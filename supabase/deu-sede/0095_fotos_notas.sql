-- =====================================================================
-- 0095: FOTOS DAS NOTAS DE COMPRA (DEU SEDE! → Fotos das notas).
-- Um lugar só para guardar a foto de cada nota/recibo de compra. Usa os
-- mesmos arquivos da aba Documentos (0048, bucket privado), marcados como
-- "nota de compra" e, quando dá, ligados à entrada no estoque (ENT-..).
-- NOVO: documentos.categoria, documentos.nota_id; documentos_listar aceita
--   { categoria, nota_id }; documento_registrar aceita { categoria, nota_id }.
-- NÃO MUDA: estoque, caixa, vendas. Rodar depois da 0048. Pode rodar de novo.
-- =====================================================================

alter table deusede.documentos add column if not exists categoria text not null default 'documento';
alter table deusede.documentos drop constraint if exists documentos_categoria_check;
alter table deusede.documentos add constraint documentos_categoria_check check (categoria in ('documento', 'nota_compra'));
alter table deusede.documentos add column if not exists nota_id uuid references deusede.notas_entrada (id) on delete set null;
create index if not exists documentos_nota_idx on deusede.documentos (nota_id);
create index if not exists documentos_categoria_idx on deusede.documentos (categoria, criado_em desc);

-- p: { categoria?, nota_id? } -> [ { id, nome, ..., categoria, nota_id, nota_numero, nota_fornecedor, nota_data } ]
create or replace function deusede.documentos_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'nome', d.nome, 'arquivo_nome', d.arquivo_nome, 'caminho', d.caminho,
      'tipo', d.tipo, 'tamanho', d.tamanho, 'enviado_por', d.enviado_por, 'criado_em', d.criado_em,
      'categoria', d.categoria, 'nota_id', d.nota_id,
      'nota_numero', case when n.id is not null then deusede.formatar_numero('ENT', n.numero) end,
      'nota_fornecedor', n.fornecedor_nome, 'nota_data', n.data_entrada) order by d.criado_em desc)
    from deusede.documentos d
    left join deusede.notas_entrada n on n.id = d.nota_id
   where (deusede.txt(p, 'categoria') is null or d.categoria = deusede.txt(p, 'categoria'))
     and (deusede.uid(p, 'nota_id') is null or d.nota_id = deusede.uid(p, 'nota_id'))), '[]'::jsonb);
end $$;

-- p: { nome, arquivo_nome, caminho, tipo, tamanho, enviado_por, categoria?, nota_id? }
create or replace function deusede.documento_registrar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  d deusede.documentos;
  v_cat text := coalesce(deusede.txt(p, 'categoria'), 'documento');
  v_nota uuid := deusede.uid(p, 'nota_id');
begin
  if not deusede.pode_editar() then raise exception 'Os documentos são só para administrador.'; end if;
  if length(btrim(coalesce(deusede.txt(p, 'nome'), ''))) = 0 then raise exception 'Informe o nome do documento.'; end if;
  if length(btrim(deusede.txt(p, 'nome'))) > 120 then raise exception 'Nome muito longo (até 120 letras).'; end if;
  if coalesce(deusede.num(p, 'tamanho'), 0) > 20971520 then raise exception 'O arquivo passa de 20 MB.'; end if;
  if v_cat not in ('documento', 'nota_compra') then raise exception 'Tipo de documento inválido.'; end if;
  if v_nota is not null and not exists (select 1 from deusede.notas_entrada where id = v_nota) then raise exception 'Entrada não encontrada.'; end if;
  insert into deusede.documentos (nome, arquivo_nome, caminho, tipo, tamanho, enviado_por, categoria, nota_id)
  values (btrim(deusede.txt(p, 'nome')), coalesce(deusede.txt(p, 'arquivo_nome'), 'arquivo'), deusede.txt(p, 'caminho'),
    deusede.txt(p, 'tipo'), coalesce(deusede.num(p, 'tamanho'), 0)::bigint, deusede.txt(p, 'enviado_por'), v_cat, v_nota)
  returning * into d;
  return to_jsonb(d) - 'usuario_id';
exception when unique_violation then raise exception 'Esse arquivo já foi registrado.';
          when check_violation then raise exception 'Arquivo inválido.';
end $$;

alter function deusede.documentos_listar(jsonb) set timezone to 'America/Sao_Paulo';
alter function deusede.documento_registrar(jsonb) set timezone to 'America/Sao_Paulo';
grant execute on function deusede.documentos_listar(jsonb), deusede.documento_registrar(jsonb) to authenticated;
revoke execute on function deusede.documentos_listar(jsonb), deusede.documento_registrar(jsonb) from anon, public;
