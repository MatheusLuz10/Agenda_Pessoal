-- =====================================================================
-- 0130: CONTA JUNTADA MOSTRA CADA MESA SEPARADA.
--
-- Pedido do dono (31/12): "quando eu juntar duas mesas, especifique qual era o
-- nome da mesa, quais eram os produtos que estavam na mesa. Cada mesa dentro
-- de uma comanda só, mas cada mesa separada."
--
-- A junção (0122) já guarda, em comanda_juntadas, a cópia de cada item que
-- passou (com o id do item). Esta função só LÊ esse registro e devolve, para
-- uma conta, de quais mesas/contas vieram itens e os ids desses itens, para a
-- tela separar os produtos por mesa. Se a conta juntada já tinha recebido
-- outra antes (A foi para B, depois B foi para C), a função segue a cadeia e
-- devolve A e B, cada uma com os seus itens.
--
-- ACRESCENTA (só acrescenta):
--   * função nova comanda_mesas_origem (só leitura).
-- NÃO MUDA: nenhuma tabela, nenhum dado, nenhuma outra função. Vendas,
--   estoque, caixa, produtos e preços ficam como estão.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0122. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- p: { comanda_id }
-- devolve: [{ origem_id, destino_id, numero, mesa, nome, status, feita_por, feita_em, total, itens_ids: [...] }]
-- da junção mais antiga para a mais nova
create or replace function deusede.comanda_mesas_origem(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
declare
  v_id uuid := deusede.uid(p, 'comanda_id');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao PDV.'; end if;
  if v_id is null then return '[]'::jsonb; end if;
  return coalesce((
    with recursive cadeia as (
      select j.*, 1 as nivel from deusede.comanda_juntadas j where j.destino_id = v_id
      union all
      select j.*, c.nivel + 1 from deusede.comanda_juntadas j join cadeia c on j.destino_id = c.origem_id
       where c.nivel < 20
    )
    select jsonb_agg(jsonb_build_object(
        'origem_id', c.origem_id, 'destino_id', c.destino_id,
        'numero', c.origem_numero, 'mesa', c.origem_mesa, 'nome', c.origem_nome, 'status', c.origem_status,
        'feita_por', c.feita_por, 'feita_em', c.feita_em, 'total', c.total,
        'itens_ids', coalesce((select jsonb_agg(e ->> 'id') from jsonb_array_elements(c.itens) e where e ? 'id'), '[]'))
      order by c.feita_em, c.origem_numero)
      from cadeia c), '[]'::jsonb);
end $$;
grant execute on function deusede.comanda_mesas_origem(jsonb) to authenticated;
revoke execute on function deusede.comanda_mesas_origem(jsonb) from anon, public;
alter function deusede.comanda_mesas_origem(jsonb) set timezone to 'America/Sao_Paulo';
