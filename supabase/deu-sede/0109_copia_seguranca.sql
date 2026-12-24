-- =====================================================================
-- 0109: CÓPIA DE SEGURANÇA dentro do app.
-- Pedido do dono (24/12): o plano grátis do Supabase não faz backup. O app
-- baixa uma cópia completa e guarda no aparelho, para abrir sem internet.
--
-- NOVO: função copia_seguranca (só leitura, só administrador): devolve todas
--   as tabelas da DEU SEDE! em JSON, mais o estoque e o saldo do momento.
--   Tabela nova entra sozinha na cópia.
-- FICA DE FORA: senhas e chaves (seguranca, push_config, motoboy_push,
--   senha_tentativas e as colunas de senha), as contas pessoais (cpe_*, que
--   nunca ficam no aparelho), e registros técnicos (atividades,
--   envios_offline, documentos_envio).
-- NÃO MUDA: nenhum dado. Pode rodar de novo.
-- =====================================================================
create or replace function deusede.copia_seguranca(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede set "TimeZone" to 'America/Sao_Paulo' as $$
declare v_tab record; v_linhas jsonb; v_tabelas jsonb := '{}';
begin
  if not deusede.pode_editar() then raise exception 'A cópia de segurança é só para administrador.'; end if;
  for v_tab in
    select c.relname::text nome from pg_class c
     where c.relnamespace = 'deusede'::regnamespace and c.relkind = 'r'
       and c.relname not in ('seguranca', 'push_config', 'motoboy_push', 'senha_tentativas', 'atividades', 'envios_offline', 'documentos_envio')
       and c.relname not like 'cpe\_%'
     order by 1
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t) - array[''pin_hash'', ''pin_sal'', ''codigo_hash'', ''senha_hash'']), ''[]'') from deusede.%I t', v_tab.nome) into v_linhas;
    v_tabelas := v_tabelas || jsonb_build_object(v_tab.nome, v_linhas);
  end loop;
  return jsonb_build_object(
    'versao', 1,
    'feita_em', now(),
    'saldo_caixa', deusede.saldo_caixa(),
    'estoque', coalesce((select jsonb_agg(to_jsonb(e) order by e.produto_nome) from vw_estoque e), '[]'),
    'tabelas', v_tabelas);
end $$;
revoke all on function deusede.copia_seguranca(jsonb) from public, anon;
grant execute on function deusede.copia_seguranca(jsonb) to authenticated;
