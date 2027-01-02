-- =====================================================================
-- 0128: ALERTA DE MOTOBOY NOVO CADASTRADO.
--
-- Pedido do dono (30/12): saber na hora quando um motoboy se cadastra pelo
-- site. A área ADM mostra uma bolinha em "Motoboys" e um aviso no topo com
-- quem se cadastrou e ainda espera aprovação.
--
-- ACRESCENTA (só acrescenta):
--   * função deusede.motoboys_novos (só administrador): quantos candidatos
--     esperam aprovação, com nome, bairro e a hora do cadastro (sem telefone,
--     sem CNH, sem foto). Para quem não é administrador devolve zero.
-- NÃO MUDA: nenhuma tabela, nenhum dado de motoboy, produtos, preços,
--   estoque, vendas, caixa nem pedidos. Só lê.
-- Pode rodar de novo (idempotente).
-- =====================================================================

create or replace function deusede.motoboys_novos(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_editar() then
    return jsonb_build_object('total', 0, 'motoboys', '[]'::jsonb);
  end if;
  return (
    select jsonb_build_object(
      'total', count(*),
      'motoboys', coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'bairro', m.bairro, 'criado_em', m.criado_em)
        order by m.criado_em desc), '[]'::jsonb))
    from deusede.motoboys m
    where m.status = 'candidato'
  );
end $$;

revoke all on function deusede.motoboys_novos(jsonb) from public, anon;
grant execute on function deusede.motoboys_novos(jsonb) to authenticated;
