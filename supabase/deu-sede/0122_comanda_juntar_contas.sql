-- =====================================================================
-- 0122: JUNTAR CONTAS (COMANDA, MESA OU FIADO) NUMA CONTA SÓ.
-- (Renumerada de 0121 para 0122: a 0121 é o número da CNH do motoboy.)
--
-- Pedido do dono (29/12): "Quero agrupar comanda, fiado ou mesa aberta numa
-- conta só". Na comanda (ou no fiado) aberta, "Juntar outra conta aqui"
-- escolhe as outras contas abertas (mesas, comandas com nome, fiados) e os
-- itens delas vêm para esta.
--
-- Como fica:
--   * os itens da conta de origem passam para a conta de destino do jeito que
--     foram lançados (mesmo produto, quantidade, preço, quem lançou e a hora).
--     Nenhum item é copiado: cada item continua existindo uma vez só, então
--     nada é cobrado duas vezes nem some;
--   * o que já foi pago por valor (0103) na origem também passa para o destino
--     e continua descontando do total;
--   * a conta de origem NÃO é apagada: fica guardada com o status novo
--     "juntada", a hora, quem juntou e em qual conta foi juntada. A mesa dela
--     fica livre;
--   * cada junção fica registrada na tabela nova comanda_juntadas, com a cópia
--     dos itens e dos pagamentos que passaram (o rastro de onde veio);
--   * a conta de destino continua como era: mesa continua mesa, fiado continua
--     fiado, com o mesmo nome. Se o destino não tem nome, fica com o nome da
--     primeira conta juntada. A observação da origem (e a do fiado) é somada na
--     observação do destino quando cabe; se não couber, fica na origem.
--   * como antes, nada disso mexe no estoque nem no caixa: só a venda do PDV
--     que receber a conta de destino faz isso.
--
-- ACRESCENTA (só acrescenta):
--   * status "juntada" na lista de status da comanda;
--   * colunas novas na comanda: juntada_em, juntada_por, juntada_destino_id
--     (vazias em todas as comandas que já existem);
--   * tabela nova comanda_juntadas (o registro de cada junção);
--   * função nova comanda_juntar;
--   * comandas_listar devolve também "juntadas" (de quais contas veio); o resto
--     da lista fica igual à da 0118.
-- NÃO MUDA: nenhum valor que já existe; vendas, estoque, caixa, produtos,
--   preços. Nenhuma outra função de comanda muda.
-- Só com internet (como lançar item na comanda).
--
-- Como aplicar: SQL Editor -> colar este arquivo inteiro -> Run.
-- Rodar depois da 0121. Pode rodar de novo sem problema (idempotente).
-- =====================================================================

-- o status ganha "juntada" (os que já existem continuam valendo)
alter table deusede.comandas drop constraint if exists comandas_status_check;
alter table deusede.comandas add constraint comandas_status_check
  check (status in ('aberta', 'fiado', 'fechada', 'cancelada', 'juntada'));

alter table deusede.comandas add column if not exists juntada_em timestamptz;
alter table deusede.comandas add column if not exists juntada_por text;
alter table deusede.comandas add column if not exists juntada_destino_id uuid references deusede.comandas (id);
create index if not exists comandas_juntada_destino_idx on deusede.comandas (juntada_destino_id) where juntada_destino_id is not null;

-- uma linha por conta juntada: de onde veio, para onde foi e o que passou
create table if not exists deusede.comanda_juntadas (
  id uuid primary key default gen_random_uuid(),
  chave_idempotencia uuid not null,
  origem_id uuid not null references deusede.comandas (id),
  destino_id uuid not null references deusede.comandas (id),
  -- como a origem estava na hora: status (aberta/fiado), número, mesa e nome
  origem_status text not null,
  origem_numero bigint not null,
  origem_mesa integer,
  origem_nome text,
  -- cópia do que passou (só para consulta; os itens de verdade estão no destino)
  itens jsonb not null default '[]',
  pagamentos jsonb not null default '[]',
  total numeric(14, 2) not null default 0,
  pago numeric(14, 2) not null default 0,
  feita_por text,
  feita_em timestamptz not null default now(),
  unique (chave_idempotencia, origem_id),
  unique (origem_id)
);
create index if not exists comanda_juntadas_destino_idx on deusede.comanda_juntadas (destino_id);
alter table deusede.comanda_juntadas enable row level security;
revoke all on deusede.comanda_juntadas from anon, authenticated;
grant all on deusede.comanda_juntadas to service_role;

-- p: { destino_id, origens: [id, ...], quem?, chave_idempotencia? }
-- Os itens e os pagamentos por valor das origens passam para o destino.
create or replace function deusede.comanda_juntar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare
  v_chave uuid := coalesce(deusede.uid(p, 'chave_idempotencia'), gen_random_uuid());
  v_quem text := nullif(btrim(coalesce(deusede.txt(p, 'quem'), '')), '');
  v_destino_id uuid := deusede.uid(p, 'destino_id');
  v_origens uuid[];
  d deusede.comandas;
  o deusede.comandas;
  v_id uuid;
  v_itens jsonb;
  v_pags jsonb;
  v_total numeric;
  v_pago numeric;
  v_antes numeric;
  v_antes_pago numeric;
  v_depois numeric;
  v_depois_pago numeric;
  v_obs text;
  v_rotulo text;
  v_parte text;
  v_n int := 0;
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem permissão para mexer nas comandas.'; end if;
  -- reenvio: já foi feito
  if exists (select 1 from deusede.comanda_juntadas where chave_idempotencia = v_chave) then
    return jsonb_build_object('ok', true, 'juntadas', (select count(*) from deusede.comanda_juntadas where chave_idempotencia = v_chave),
                              'destino_id', (select destino_id from deusede.comanda_juntadas where chave_idempotencia = v_chave limit 1));
  end if;
  if v_destino_id is null then raise exception 'Escolha a conta que vai ficar.'; end if;
  if jsonb_typeof(p -> 'origens') is distinct from 'array' then raise exception 'Escolha as contas para juntar.'; end if;
  -- sem repetir e na ordem em que vieram (a primeira dá o nome ao destino sem nome)
  select array_agg(x.id order by x.pos) into v_origens
    from (select (t.e #>> '{}')::uuid id, min(t.pos) pos
            from jsonb_array_elements(p -> 'origens') with ordinality t(e, pos)
           where nullif(t.e #>> '{}', '') is not null
           group by 1) x;
  if v_origens is null or cardinality(v_origens) = 0 then raise exception 'Escolha as contas para juntar.'; end if;
  if v_destino_id = any (v_origens) then raise exception 'A conta não pode ser juntada com ela mesma.'; end if;
  if cardinality(v_origens) > 20 then raise exception 'Junte até 20 contas de uma vez.'; end if;

  -- trava todas as contas envolvidas sempre na mesma ordem (dois aparelhos ao mesmo tempo)
  perform 1 from deusede.comandas where id = v_destino_id or id = any (v_origens) order by id for update;

  select * into d from deusede.comandas where id = v_destino_id;
  if d.id is null then raise exception 'Conta não encontrada.'; end if;
  if d.status not in ('aberta', 'fiado') then raise exception 'A conta que vai ficar já não está aberta.'; end if;

  select coalesce(round(sum(round(i.quantidade * i.preco_unitario, 2)), 2), 0) into v_antes
    from deusede.comanda_itens i where i.comanda_id = d.id or i.comanda_id = any (v_origens);
  select coalesce(round(sum(g.valor), 2), 0) into v_antes_pago
    from deusede.comanda_pagamentos g where g.status = 'aberto' and (g.comanda_id = d.id or g.comanda_id = any (v_origens));

  v_obs := d.observacao;
  foreach v_id in array v_origens loop
    select * into o from deusede.comandas where id = v_id;
    if o.id is null then raise exception 'Uma das contas não foi encontrada.'; end if;
    v_rotulo := case when o.mesa is not null then 'Mesa ' || o.mesa || coalesce(' · ' || o.nome, '') else coalesce(o.nome, 'Comanda ' || o.numero) end;
    if o.status not in ('aberta', 'fiado') then
      raise exception 'A conta % já não está aberta (está %).', v_rotulo, o.status;
    end if;

    -- cópia do que vai passar (o rastro)
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', i.id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'descricao', i.descricao,
             'unidade_venda', i.unidade_venda, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
             'lancado_por', i.lancado_por, 'lancado_em', i.lancado_em) order by i.lancado_em, i.id), '[]'),
           coalesce(round(sum(round(i.quantidade * i.preco_unitario, 2)), 2), 0)
      into v_itens, v_total
      from deusede.comanda_itens i where i.comanda_id = o.id;
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', g.id, 'forma', g.forma, 'valor', g.valor, 'feito_por', g.feito_por, 'feito_em', g.feito_em) order by g.feito_em, g.id), '[]'),
           coalesce(round(sum(g.valor), 2), 0)
      into v_pags, v_pago
      from deusede.comanda_pagamentos g where g.comanda_id = o.id and g.status = 'aberto';

    -- os itens e o que já foi pago passam para o destino (sem copiar: cada um continua um só)
    update deusede.comanda_itens set comanda_id = d.id where comanda_id = o.id;
    update deusede.comanda_pagamentos set comanda_id = d.id where comanda_id = o.id and status = 'aberto';

    -- observações da origem vão junto, quando cabem (senão ficam guardadas na origem)
    foreach v_parte in array array[
        case when nullif(btrim(coalesce(o.observacao, '')), '') is not null then v_rotulo || ': ' || btrim(o.observacao) end,
        case when nullif(btrim(coalesce(o.fiado_obs, '')), '') is not null then v_rotulo || ' (fiado): ' || btrim(o.fiado_obs) end] loop
      if v_parte is not null and length(coalesce(v_obs || ' | ', '') || v_parte) <= 300 then
        v_obs := coalesce(v_obs || ' | ', '') || v_parte;
      end if;
    end loop;

    -- destino sem nome fica com o nome da primeira conta juntada
    if d.nome is null and o.nome is not null then
      update deusede.comandas set nome = o.nome where id = d.id returning * into d;
    end if;

    update deusede.comandas
       set status = 'juntada', fechada_em = now(), juntada_em = now(), juntada_por = v_quem, juntada_destino_id = d.id
     where id = o.id;

    insert into deusede.comanda_juntadas (chave_idempotencia, origem_id, destino_id, origem_status, origem_numero, origem_mesa, origem_nome, itens, pagamentos, total, pago, feita_por)
    values (v_chave, o.id, d.id, o.status, o.numero, o.mesa, o.nome, v_itens, v_pags, v_total, v_pago, v_quem);
    v_n := v_n + 1;
  end loop;

  if v_obs is distinct from d.observacao then
    update deusede.comandas set observacao = v_obs where id = d.id;
  end if;

  -- conferência: o destino tem que somar exatamente o que as contas tinham juntas
  select coalesce(round(sum(round(i.quantidade * i.preco_unitario, 2)), 2), 0) into v_depois from deusede.comanda_itens i where i.comanda_id = d.id;
  v_depois_pago := deusede.comanda_pago(d.id);
  if v_depois <> v_antes or v_depois_pago <> v_antes_pago then
    raise exception 'A soma não bateu ao juntar (antes %, depois %). Nada foi juntado.', v_antes, v_depois;
  end if;

  return jsonb_build_object('ok', true, 'juntadas', v_n, 'destino_id', d.id, 'total', v_depois, 'pago', v_depois_pago);
end $$;
grant execute on function deusede.comanda_juntar(jsonb) to authenticated;
revoke execute on function deusede.comanda_juntar(jsonb) from anon, public;
alter function deusede.comanda_juntar(jsonb) set timezone to 'America/Sao_Paulo';

-- a lista da 0118 + "juntadas" (de quais contas vieram os itens)
create or replace function deusede.comandas_listar(p jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = deusede as $$
begin
  if not deusede.pode_vender() then raise exception 'Seu usuário não tem acesso ao PDV.'; end if;
  return jsonb_build_object(
    'qtd_mesas', (select qtd_mesas from deusede.comanda_config where id = 1),
    'ordem_mesas', (select to_jsonb(ordem_mesas) from deusede.comanda_config where id = 1),
    'comandas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'numero', c.numero, 'mesa', c.mesa, 'nome', c.nome, 'status', c.status,
          'aberta_por', c.aberta_por, 'aberta_em', c.aberta_em,
          'fiado_em', c.fiado_em, 'fiado_por', c.fiado_por, 'fiado_obs', c.fiado_obs,
          'observacao', c.observacao,
          'total', coalesce((select round(sum(round(i.quantidade * i.preco_unitario, 2)), 2) from deusede.comanda_itens i where i.comanda_id = c.id), 0),
          'itens', coalesce((select jsonb_agg(jsonb_build_object(
              'id', i.id, 'produto_id', i.produto_id, 'combo_id', i.combo_id, 'descricao', i.descricao,
              'unidade_venda', i.unidade_venda, 'quantidade', i.quantidade, 'preco_unitario', i.preco_unitario,
              'lancado_por', i.lancado_por, 'lancado_em', i.lancado_em) order by i.lancado_em, i.id)
            from deusede.comanda_itens i where i.comanda_id = c.id), '[]'),
          'pago', deusede.comanda_pago(c.id),
          'pagamentos', coalesce((select jsonb_agg(jsonb_build_object(
              'id', g.id, 'forma', g.forma, 'valor', g.valor, 'feito_por', g.feito_por, 'feito_em', g.feito_em) order by g.feito_em, g.id)
            from deusede.comanda_pagamentos g where g.comanda_id = c.id and g.status = 'aberto'), '[]'),
          'juntadas', coalesce((select jsonb_agg(jsonb_build_object(
              'numero', j.origem_numero, 'mesa', j.origem_mesa, 'nome', j.origem_nome, 'status', j.origem_status,
              'total', j.total, 'feita_por', j.feita_por, 'feita_em', j.feita_em) order by j.feita_em, j.origem_numero)
            from deusede.comanda_juntadas j where j.destino_id = c.id), '[]'))
        order by c.mesa nulls last, c.aberta_em)
        from deusede.comandas c
       where c.status in ('aberta', 'fiado') or coalesce(deusede.txt(p, 'status'), 'aberta') = 'todas'), '[]'));
end $$;
grant execute on function deusede.comandas_listar(jsonb) to authenticated;
revoke execute on function deusede.comandas_listar(jsonb) from anon, public;
alter function deusede.comandas_listar(jsonb) set timezone to 'America/Sao_Paulo';
