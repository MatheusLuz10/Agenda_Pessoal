-- 0084: CORRIGE "UPDATE requires a WHERE clause" ao salvar o churrasquinho.
-- O Supabase recusa UPDATE sem WHERE. A função desligava todos os tipos e
-- sabores antes de gravar a lista nova com um UPDATE sem WHERE; agora usa
-- "where ativo" (mesmo resultado). É a mesma função da 0079 (com todas as
-- validações: sem "·" no nome, produto ligado ativo, preço de R$ 0 a R$ 1.000),
-- só com o WHERE. Não muda nenhum dado, produto, preço ou estoque. Pode rodar
-- mais de uma vez. (Na branch da outra sessão ela se chamava 0080; o 0080 e o
-- 0083 já estavam em uso.)

create or replace function deusede.churrasquinho_salvar(p jsonb)
returns jsonb language plpgsql security definer set search_path = deusede as $$
declare x jsonb; n int := 0; v_cod text; v_prod uuid;
begin
  if not deusede.pode_editar() then raise exception 'Só administrador ou comprador muda o churrasquinho.'; end if;
  if jsonb_typeof(p -> 'tipos') <> 'array' or jsonb_typeof(p -> 'sabores') <> 'array' then raise exception 'Dados inválidos.'; end if;
  update deusede.churrasquinho_tipos set ativo = false where ativo;
  for x in select * from jsonb_array_elements(p -> 'tipos') loop
    n := n + 1;
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada tipo.'; end if;
    if x ->> 'nome' like '%·%' then raise exception 'O nome do tipo não pode ter "·".'; end if;
    v_cod := coalesce(nullif(x ->> 'codigo', ''), regexp_replace(lower(translate(btrim(x ->> 'nome'), 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'aaaaeeiooouucAAAAEEIOOOUUC')), '[^a-z0-9]+', '_', 'g'));
    v_cod := lower(left(trim(both '_' from v_cod), 30));
    if v_cod !~ '^[a-z0-9_]{2,30}$' then raise exception 'O nome do tipo "%" precisa ter letras ou números.', x ->> 'nome'; end if;
    v_prod := nullif(x ->> 'produto_id', '')::uuid;
    if v_prod is not null and not exists (select 1 from deusede.produtos where id = v_prod and ativo) then
      raise exception 'O produto ligado ao tipo "%" não existe mais ou foi desativado.', x ->> 'nome';
    end if;
    -- preço próprio: obrigatório sem produto ligado; com produto, é o que vale se a ligação sair
    if (v_prod is null and (x ->> 'preco') is null)
       or ((x ->> 'preco') is not null and ((x ->> 'preco')::numeric < 0 or (x ->> 'preco')::numeric > 1000)) then
      raise exception 'Preço inválido no tipo "%" (de R$ 0 a R$ 1.000).', x ->> 'nome';
    end if;
    insert into deusede.churrasquinho_tipos (codigo, nome, preco, descricao, ordem, ativo, produto_id)
    values (v_cod, btrim(x ->> 'nome'), round(coalesce((x ->> 'preco')::numeric, 0), 2), left(btrim(coalesce(x ->> 'descricao', '')), 120), n, coalesce((x ->> 'ativo')::boolean, true), v_prod)
    on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, descricao = excluded.descricao, ordem = excluded.ordem, ativo = excluded.ativo, produto_id = excluded.produto_id;
  end loop;
  update deusede.churrasquinho_sabores set ativo = false where ativo;
  n := 0;
  for x in select * from jsonb_array_elements(p -> 'sabores') loop
    n := n + 1;
    if length(btrim(coalesce(x ->> 'nome', ''))) < 2 then raise exception 'Escreva o nome de cada sabor.'; end if;
    if x ->> 'nome' like '%·%' then raise exception 'O nome do sabor não pode ter "·".'; end if;
    insert into deusede.churrasquinho_sabores (nome, ordem, ativo)
    values (btrim(x ->> 'nome'), n, coalesce((x ->> 'ativo')::boolean, true))
    on conflict (nome) do update set ordem = excluded.ordem, ativo = excluded.ativo;
  end loop;
  return deusede.churrasquinho_catalogo('{"todos": true}');
end $$;

-- "create or replace" mantém as permissões; o fuso precisa ser posto de novo
alter function deusede.churrasquinho_salvar(jsonb) set timezone to 'America/Sao_Paulo';
