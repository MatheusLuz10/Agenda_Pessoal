-- =====================================================================
-- DEU SEDE! — Migração 0046: corrigir a forma de pagamento de uma venda.
--
-- A troca é permitida para admin/comprador, apenas em vendas concluídas.
-- Itens, valores e caixa não mudam. Cada troca fica registrada na própria
-- venda para manter o histórico.
--
-- Como aplicar: Supabase SQL Editor -> colar este arquivo inteiro -> Run.
-- Pode rodar mais de uma vez.
-- =====================================================================

alter table deusede.vendas
  add column if not exists alteracoes_pagamento jsonb not null default '[]'::jsonb;

create or replace function deusede.alterar_pagamento_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_venda deusede.vendas;
  v_forma text := deusede.txt(p, 'forma_pagamento');
begin
  if not deusede.pode_editar() then
    raise exception 'Só administrador ou comprador pode corrigir o pagamento de uma venda.';
  end if;
  if v_forma is null or v_forma not in ('dinheiro', 'pix', 'debito', 'credito', 'outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;

  select * into v_venda
    from deusede.vendas
   where id = deusede.uid(p, 'id')
   for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v_venda.status = 'cancelada' then
    raise exception 'Venda cancelada não pode mudar a forma de pagamento.';
  end if;
  if v_venda.forma_pagamento = v_forma then
    return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
  end if;

  update deusede.vendas
     set forma_pagamento = v_forma,
         alteracoes_pagamento = coalesce(alteracoes_pagamento, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'em', now(),
             'de', v_venda.forma_pagamento,
             'para', v_forma,
             'por', coalesce((select nome from deusede.perfis where id = auth.uid()), '')
           )
         )
   where id = v_venda.id;

  return deusede.obter_venda(jsonb_build_object('id', v_venda.id));
end $$;

revoke all on function deusede.alterar_pagamento_venda(jsonb) from public, anon;
grant execute on function deusede.alterar_pagamento_venda(jsonb) to authenticated;
alter function deusede.alterar_pagamento_venda(jsonb) set timezone to 'America/Sao_Paulo';
