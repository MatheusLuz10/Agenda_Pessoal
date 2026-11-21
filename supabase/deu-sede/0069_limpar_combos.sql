-- =====================================================================
-- DEU SEDE! — Migração 0069: BOTÃO "LIMPAR COMBOS".
--
-- O QUE MUDA NO BANCO AO RODAR ESTE ARQUIVO: nada nos dados. Só cria a
-- função limpar_combos(), usada pelo botão "Limpar combos" da aba COMBO.
--
-- O QUE O BOTÃO FAZ (só quando um administrador clica e confirma):
--   * apaga TODOS os combos e o que vai dentro deles;
--   * NÃO mexe em produtos (preço, custo, estoque continuam iguais);
--   * vendas já feitas continuam registradas (caixa e relatórios) com o
--     nome do combo; só deixam de apontar para o combo apagado.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0068. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

create or replace function deusede.limpar_combos(p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare v_n int;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador apaga combos.'; end if;
  select count(*) into v_n from deusede.combos;
  -- vendas já feitas: guardam o nome do combo, deixam de apontar para ele
  perform set_config('deusede.juntando_produtos', txid_current()::text, true);
  update deusede.venda_itens set combo_id = null where combo_id is not null;
  perform set_config('deusede.juntando_produtos', '', true);
  delete from deusede.combo_itens;
  delete from deusede.combos;
  return jsonb_build_object('apagados', v_n);
end $$;
grant execute on function deusede.limpar_combos(jsonb) to authenticated;
revoke execute on function deusede.limpar_combos(jsonb) from anon, public;
alter function deusede.limpar_combos(jsonb) set timezone to 'America/Sao_Paulo';
