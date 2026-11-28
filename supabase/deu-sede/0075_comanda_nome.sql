-- =====================================================================
-- DEU SEDE! — Migração 0075: NOME NA COMANDA DA MESA.
--
-- O QUE MUDA NO BANCO: só uma função NOVA, comanda_renomear, que coloca,
-- troca ou tira o nome de uma comanda ABERTA (ex.: "Mesa 1 · João").
-- Quando a conta fecha, a mesa volta a ser só "Mesa 1" (a próxima comanda
-- da mesa começa sem nome). Usa a coluna "nome" que a comanda já tinha (0072).
-- NÃO MUDA: nenhuma tabela, nenhum dado; vendas, caixa, estoque, produtos.
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0074. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- p: { id, nome } (nome vazio tira o nome; comanda sem mesa precisa de nome)
create or replace function deusede.comanda_renomear(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v deusede.comandas;
  v_nome text := nullif(btrim(coalesce(deusede.txt(p, 'nome'), '')), '');
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer nas comandas.'; end if;
  select * into v from deusede.comandas where id = deusede.uid(p, 'id') for update;
  if v.id is null then raise exception 'Comanda não encontrada.'; end if;
  if v.status <> 'aberta' then raise exception 'Esta comanda já foi fechada.'; end if;
  if length(coalesce(v_nome, '')) > 60 then raise exception 'Nome muito longo (até 60 letras).'; end if;
  if v.mesa is null and v_nome is null then raise exception 'Comanda sem mesa precisa de um nome.'; end if;
  update deusede.comandas set nome = v_nome where id = v.id returning * into v;
  return to_jsonb(v);
end $$;

grant execute on function deusede.comanda_renomear(jsonb) to authenticated;
revoke execute on function deusede.comanda_renomear(jsonb) from anon, public;
alter function deusede.comanda_renomear(jsonb) set timezone to 'America/Sao_Paulo';
