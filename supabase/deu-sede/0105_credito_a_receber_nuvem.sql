-- =====================================================================
-- 0105: CÓPIA DA MIGRAÇÃO QUE SÓ EXISTIA NA NUVEM
-- (20261206052422 credito_entra_no_caixa_apos_1_dia_util, aplicada em 06/12).
--
-- Ela foi aplicada direto na nuvem e nunca entrou no repositório. A 0106
-- (saldo do caixa com entradas extras) usa deusede.credito_a_receber(),
-- então sem este arquivo o teste do banco local não roda.
--
-- O texto abaixo é o mesmo que está na nuvem. NÃO precisa rodar na nuvem
-- de novo. Se rodar, rode a 0106 logo depois (esta volta o saldo_caixa
-- antigo, sem as entradas extras).
-- =====================================================================

-- Venda no crédito (InfinityPay, 1 dia útil) só entra no saldo do caixa no dia útil seguinte.
-- Vale para vendas feitas a partir de 06/12/2026 02:25 (as anteriores já foram acertadas na correção de caixa).
create or replace function deusede.credito_libera_em(d date)
returns date language sql immutable as $$
  select case extract(isodow from d)::int when 5 then d + 3 when 6 then d + 2 else d + 1 end
$$;

create or replace function deusede.credito_a_receber()
returns numeric language sql stable set search_path to 'deusede' as $$
  select coalesce(sum((x ->> 'valor')::numeric), 0)
    from deusede.vendas v,
         jsonb_array_elements(coalesce(v.pagamentos, jsonb_build_array(jsonb_build_object('forma', v.forma_pagamento, 'valor', v.total)))) x
   where v.status = 'concluida'
     and x ->> 'forma' = 'credito'
     and v.created_at >= timestamptz '2026-12-06 05:25:00+00'
     and deusede.credito_libera_em(deusede.data_brasil(v.created_at)) > deusede.data_brasil(now())
$$;

create or replace function deusede.saldo_caixa()
returns numeric language sql stable as $$
  select coalesce(sum(valor), 0) - deusede.credito_a_receber()
    from deusede.caixa_movimentos
   where origem in ('venda', 'estorno_venda', 'saida_pdv')
$$;
