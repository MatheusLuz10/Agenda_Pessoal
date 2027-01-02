// Testa as migrações do DEU SEDE! (supabase/deu-sede/*.sql) num Postgres
// local (PGlite), com um "auth" e uma tabela da Agenda simulados como no
// Supabase. Não precisa de internet nem do banco real.
//   npm run test:deu-sede
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const dir = new URL("./", import.meta.url);
const arquivos = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const ler = (lista) => lista.map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
// As seções 1–30 rodam ANTES da 0020 (que tira as cotações), com cotações de
// verdade no banco, como estava a nuvem; a 0020 em diante entra na seção 31.
const SEM_COTACOES = "0020";
const migration = ler(arquivos.filter((f) => f < SEM_COTACOES));
// a seção 31 confere só a 0020; as seguintes entram logo depois dela
const migracaoSemCotacoes = ler(arquivos.filter((f) => f.startsWith(SEM_COTACOES)));
const migracoesDepoisDaSemCotacoes = ler(arquivos.filter((f) => f > SEM_COTACOES && !f.startsWith(SEM_COTACOES)));
const todasAsMigracoes = ler(arquivos);
// pgcrypto: a senha do motoboy usa bcrypt, como no Supabase (0096)
const db = new PGlite({ extensions: { pgcrypto } });

let ok = 0;
let fail = 0;
function pass(msg) { ok++; console.log("  ✔", msg); }
function bad(msg, extra = "") { fail++; console.log("  ✘", msg, extra); }

async function expectOk(msg, sql, params) {
  try { const r = await db.query(sql, params); pass(msg); return r; }
  catch (e) { bad(msg, "-> " + e.message); return null; }
}
async function expectErr(msg, sql, pattern, params) {
  try { await db.query(sql, params); bad(msg, "-> NÃO deu erro"); }
  catch (e) {
    if (!pattern || pattern.test(e.message)) pass(`${msg}  [${e.message}]`);
    else bad(msg, "-> erro diferente: " + e.message);
  }
}
// Como usuário: RLS ignora (0 linhas). Como superusuário: o gatilho barra com erro.
async function zeroRows(msg, sql, params, pattern) {
  const r = await db.query(sql, params);
  r.affectedRows === 0 ? pass(msg + ' — RLS: 0 linhas') : bad(msg + ' — RLS', r.affectedRows + ' linhas');
  await asSuper();
  await expectErr(msg + ' — gatilho, mesmo p/ superusuário', sql, pattern, params);
  await as('00000000-0000-0000-0000-0000000000aa');
}
async function one(sql, params) { return (await db.query(sql, params)).rows[0]; }
async function as(userId) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  await db.exec(userId ? "set role authenticated" : "set role anon");
}
async function asSuper() { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }


const ADMIN = "00000000-0000-0000-0000-0000000000aa";
const OUTRO_ANTIGO = "00000000-0000-0000-0000-0000000000a2";
const LEITOR = "00000000-0000-0000-0000-0000000000bb";
const SEM_PERFIL = "00000000-0000-0000-0000-0000000000cc";

// --- Simula o Supabase com a Agenda Pessoal já instalada
const SUPABASE_SIMULADO = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(), email text,
    raw_user_meta_data jsonb default '{}', created_at timestamptz default now()
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  -- usuários que já existiam na Agenda (o mais antigo é o dono)
  insert into auth.users (id, email, created_at) values
    ('${ADMIN}', 'dono@agenda.local', '2025-01-01'),
    ('${OUTRO_ANTIGO}', 'outro@agenda.local', '2025-06-01');
  -- tabela da Agenda usada pela página pública (acesso anônimo)
  create table public.service_requests (id serial primary key, descricao text);
  grant usage on schema public to anon, authenticated;
  grant select, insert on public.service_requests to anon;
  grant usage on all sequences in schema public to anon;
  -- tabela da Agenda com acesso para qualquer usuário logado (como no Supabase)
  create table public.calendars (id serial primary key, nome text);
  alter table public.calendars enable row level security;
  create policy "authenticated full access calendars" on public.calendars for all to authenticated
    using (auth.uid() is not null) with check (auth.uid() is not null);
  grant select, insert, update, delete on public.calendars to authenticated;
  grant usage on all sequences in schema public to authenticated;
  insert into public.calendars (nome) values ('Aniversário');
`;
await db.exec(SUPABASE_SIMULADO);

console.log("\n1) Migração");
try { await db.exec(migration); pass("roda do zero"); }
catch (e) { bad("roda do zero", `-> ${e.message} | ${e.where ?? ""}`); process.exit(1); }
try { await db.exec(migration); pass("roda de novo sem erro (idempotente)"); }
catch (e) { bad("idempotente", `-> ${e.message} | ${e.where ?? ""}`); }
await db.exec("set search_path = deusede, public");

console.log("\n2) Usuários e papéis");
const perfis = (await db.query("select id, papel from deusede.perfis order by id")).rows;
perfis.length === 1 && perfis[0].id === ADMIN && perfis[0].papel === "admin"
  ? pass("só o usuário mais antigo da Agenda (o dono) virou admin, mesmo rodando 2x")
  : bad("admin inicial", JSON.stringify(perfis));
await db.exec(`insert into auth.users (id, email) values ('${LEITOR}', 'leitura@agenda.local'), ('${SEM_PERFIL}', 'sem@agenda.local')`);
const novos = await one("select count(*)::int n from deusede.perfis");
novos.n === 1 ? pass("usuário novo da Agenda não ganha acesso ao DEU SEDE! sozinho") : bad("perfil automático", novos.n);
await db.exec(`insert into deusede.perfis (id, nome, papel) values ('${LEITOR}', 'Leitor', 'consulta')`);
const cats = await one("select count(*)::int n from deusede.categorias");
cats.n === 7 ? pass("7 categorias iniciais (sem duplicar na 2ª execução)") : bad("categorias", cats.n);

console.log("\n3) Cadastros");
await as(ADMIN);
const f1 = (await expectOk("admin cadastra fornecedor",
  `insert into fornecedores (nome, whatsapp, cnpj) values ('Teste Fornecedor 1', '11999990000', '12345678000190') returning id`))?.rows[0].id;
await expectErr("CNPJ duplicado bloqueado",
  `insert into fornecedores (nome, cnpj) values ('Outro', '12345678000190')`, /duplicate key/);
await expectErr("nome de fornecedor duplicado (maiúsc./espaços) bloqueado",
  `insert into fornecedores (nome) values ('  teste fornecedor 1 ')`, /duplicate key/);
await expectErr("WhatsApp com letras bloqueado",
  `insert into fornecedores (nome, whatsapp) values ('X', '(11) 9999-0000')`, /check constraint/);
const cat = (await one("select id from categorias where nome = 'Cervejas'")).id;
const p1 = (await expectOk("admin cadastra produto",
  `insert into produtos (nome, categoria_id, marca, tipo_embalagem, unidades_por_embalagem, volume_por_unidade, unidade_medida)
   values ('Produto Teste Lata', $1, 'Marca T', 'caixa', 12, 269, 'ml') returning id`, [cat]))?.rows[0].id;
await expectErr("mesmo produto (nome+marca+volume) não duplica",
  `insert into produtos (nome, categoria_id, marca, volume_por_unidade, unidade_medida, unidades_por_embalagem)
   values ('produto teste lata', $1, 'MARCA T', 269, 'ml', 15)`, /duplicate key/, [cat]);

console.log("\n4) Cotação");
const c1 = (await expectOk("cria cotação", `insert into cotacoes (fornecedor_id, frete) values ($1, 25) returning id`, [f1]))?.rows[0].id;
const ci = (await expectOk("adiciona item (10 cx × R$ 39,90, desconto R$ 9,00)",
  `insert into cotacao_itens (cotacao_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem,
     quantidade_embalagens, preco_embalagem, desconto_valor)
   values ($1, $2, 'Produto Teste Lata', 'caixa', 12, 10, 39.90, 9) returning id, subtotal, preco_unitario`, [c1, p1]))?.rows[0];
ci && Number(ci.subtotal) === 390 ? pass("subtotal = 399,00 − 9,00 = 390,00") : bad("subtotal", ci?.subtotal);
ci && Number(ci.preco_unitario) === 3.25 ? pass("preço por unidade = 390 / 120 = 3,25") : bad("preço unitário", ci?.preco_unitario);
const vc = await one("select valor_bruto, total_descontos, valor_total, numero_formatado from vw_cotacoes where id = $1", [c1]);
Number(vc.valor_total) === 415 ? pass(`total da cotação ${vc.numero_formatado} = 390 + 25 frete = 415`) : bad("total cotação", JSON.stringify(vc));
await expectErr("pula status inválido (em elaboração → aprovada)",
  `update cotacoes set status = 'aprovada' where id = $1`, /não permitida/, [c1]);
await expectOk("marca como recebida", `update cotacoes set status = 'recebida' where id = $1`, [c1]);
await expectErr("item de cotação recebida não muda",
  `update cotacao_itens set preco_embalagem = 10 where id = $1`, /não podem mais ser alterados/, [ci?.id]);
await expectErr("frete de cotação recebida não muda",
  `update cotacoes set frete = 0 where id = $1`, /preservados/, [c1]);
await expectOk("observação de cotação recebida pode ser editada",
  `update cotacoes set observacoes = 'ok' where id = $1`, [c1]);
await expectErr("cotação recebida não é excluída",
  `delete from cotacoes where id = $1`, /histórico/, [c1]);
const c2 = (await one(`insert into cotacoes (fornecedor_id) values ($1) returning id`, [f1])).id;
await expectOk("rascunho de cotação pode ser excluído", `delete from cotacoes where id = $1`, [c2]);
await expectErr("validade antes da data da cotação bloqueada",
  `insert into cotacoes (fornecedor_id, data_cotacao, validade) values ($1, '2026-11-07', '2026-11-01')`, /check constraint/, [f1]);

console.log("\n5) Pedido");
const lote = "11111111-1111-1111-1111-111111111111";
const ped = (await expectOk("cria pedido a partir da cotação",
  `insert into pedidos (lote_id, fornecedor_id, cotacao_id, fornecedor_nome, frete) values ($1, $2, $3, 'Teste Fornecedor 1', 25) returning id`,
  [lote, f1, c1]))?.rows[0].id;
await expectErr("mesmo lote + fornecedor não duplica (clique repetido)",
  `insert into pedidos (lote_id, fornecedor_id, fornecedor_nome) values ($1, $2, 'x')`, /duplicate key/, [lote, f1]);
await expectErr("pedido não nasce aprovado (ficaria sem itens)",
  `insert into pedidos (fornecedor_id, fornecedor_nome, status) values ($1, 'x', 'aprovado')`, /começa em elaboração/, [f1]);
await expectErr("cotação não nasce recebida (ficaria sem itens)",
  `insert into cotacoes (fornecedor_id, status) values ($1, 'recebida')`, /começa em elaboração/, [f1]);
await expectErr("não aprova pedido sem itens",
  `update pedidos set status = 'aprovado' where id = $1`, /ao menos um item/, [ped]);
const pi = (await expectOk("adiciona 20 caixas ao pedido",
  `insert into pedido_itens (pedido_id, produto_id, cotacao_item_id, produto_nome, tipo_embalagem, unidades_por_embalagem, quantidade_embalagens, preco_embalagem)
   values ($1, $2, $3, 'Produto Teste Lata', 'caixa', 12, 20, 39.90) returning id`, [ped, p1, ci?.id]))?.rows[0].id;
await expectErr("não envia sem aprovar", `update pedidos set status = 'enviado' where id = $1`, /não permitida/, [ped]);
await expectOk("aprova", `update pedidos set status = 'aprovado' where id = $1`, [ped]);
await expectErr("item de pedido aprovado não muda",
  `update pedido_itens set quantidade_embalagens = 1 where id = $1`, /não podem mais ser alterados/, [pi]);
await expectErr("frete de pedido aprovado não muda", `update pedidos set frete = 0 where id = $1`, /não podem mais/, [ped]);
await expectErr("recebimento antes do envio bloqueado",
  `insert into recebimentos (pedido_id) values ($1)`, /enviado ao fornecedor/, [ped]);
await expectOk("marca como enviado ao fornecedor", `update pedidos set status = 'enviado' where id = $1`, [ped]);
const env = await one("select enviado_em from pedidos where id = $1", [ped]);
env.enviado_em ? pass("data de envio registrada automaticamente") : bad("enviado_em");

console.log("\n6) Recebimento parcial e conclusão");
await expectErr("não marca recebido sem recebimento", `update pedidos set status = 'recebido' where id = $1`, /Registre o recebimento/, [ped]);
const r1 = (await one(`insert into recebimentos (pedido_id) values ($1) returning id`, [ped])).id;
await expectOk("recebe 15 de 20 caixas",
  `insert into recebimento_itens (recebimento_id, pedido_item_id, quantidade_recebida) values ($1, $2, 15)`, [r1, pi]);
await expectOk("status parcialmente recebido", `update pedidos set status = 'parcialmente_recebido' where id = $1`, [ped]);
let s = await one("select quantidade_embalagens, quantidade_aceita, quantidade_pendente from vw_pedido_itens_saldo where id = $1", [pi]);
Number(s.quantidade_pendente) === 5 ? pass("solicitado 20, recebido 15, pendente 5") : bad("saldo", JSON.stringify(s));
await expectErr("não aceita receber mais do que o pendente",
  `insert into recebimento_itens (recebimento_id, pedido_item_id, quantidade_recebida)
   values ((select id from recebimentos where pedido_id = $1 limit 1), $2, 1)`, /duplicate key|pendente/, [ped, pi]);
const r2 = (await one(`insert into recebimentos (pedido_id) values ($1) returning id`, [ped])).id;
await expectErr("excedente bloqueado no 2º recebimento",
  `insert into recebimento_itens (recebimento_id, pedido_item_id, quantidade_recebida) values ($1, $2, 6)`, /pendente: 5/, [r2, pi]);
await expectOk("recebe as 5 restantes (1 danificada)",
  `insert into recebimento_itens (recebimento_id, pedido_item_id, quantidade_recebida, quantidade_danificada) values ($1, $2, 5, 1)`, [r2, pi]);
s = await one("select quantidade_pendente from vw_pedido_itens_saldo where id = $1", [pi]);
Number(s.quantidade_pendente) === 1 ? pass("caixa danificada continua pendente (1)") : bad("pendente após avaria", JSON.stringify(s));
await expectErr("recebimento lançado não é alterado",
  `update recebimentos set data_recebimento = '2020-01-01' where id = $1`, /não pode ser alterado/, [r2]);
await expectOk("conclui o pedido", `update pedidos set status = 'recebido' where id = $1`, [ped]);
await expectErr("pedido recebido não muda mais", `update pedidos set observacoes = 'x' where id = $1`, /não pode mais ser alterado/, [ped]);
await zeroRows("pedido não é excluído", `delete from pedidos where id = $1`, [ped], /cancelamento/);
const vp = await one("select numero_formatado, valor_total, valor_recebido_itens, compra_realizada from vw_pedidos where id = $1", [ped]);
Number(vp.valor_total) === 823 && vp.compra_realizada
  ? pass(`${vp.numero_formatado}: total 798 + 25 frete = 823; recebido ${vp.valor_recebido_itens}; conta como compra`)
  : bad("totais do pedido", JSON.stringify(vp));

console.log("\n7) Cancelamento");
const ped2 = (await one(`insert into pedidos (fornecedor_id, fornecedor_nome) values ($1, 'Teste Fornecedor 1') returning id`, [f1])).id;
await expectErr("cancelar exige motivo", `update pedidos set status = 'cancelado' where id = $1`, /motivo/, [ped2]);
await expectOk("cancela com motivo", `update pedidos set status = 'cancelado', motivo_cancelamento = 'Fornecedor sem estoque' where id = $1`, [ped2]);
const vp2 = await one("select compra_realizada from vw_pedidos where id = $1", [ped2]);
vp2.compra_realizada === false ? pass("pedido cancelado não conta como compra") : bad("cancelado conta como compra");

console.log("\n8) Histórico e auditoria");
const h = (await expectOk("registra preço no histórico",
  `insert into historico_precos (produto_id, fornecedor_id, origem, data_referencia, tipo_embalagem, unidades_por_embalagem, preco_embalagem)
   values ($1, $2, 'manual', current_date, 'caixa', 12, 41.50) returning id, preco_unitario`, [p1, f1]))?.rows[0];
await zeroRows("histórico de preço não é alterado", `update historico_precos set preco_embalagem = 1 where id = $1`, [h?.id], /permanentes/);
await zeroRows("histórico de preço não é excluído", `delete from historico_precos where id = $1`, [h?.id], /permanentes/);
const ev = await one("select count(*)::int n from eventos where entidade_id = $1", [ped]);
ev.n >= 6 ? pass(`${ev.n} eventos de auditoria do pedido (criação, status, recebimentos)`) : bad("eventos", ev.n);
await zeroRows("auditoria não é apagada", `delete from eventos`, [], /permanentes/);
await expectOk("produto usado em cotação: desativar funciona", `update produtos set ativo = false where id = $1`, [p1]);
await expectErr("produto usado em cotação não é excluído", `delete from produtos where id = $1`, /foreign key/, [p1]);

console.log("\n9) Permissões (RLS)");
await as(LEITOR);
const lido = await one("select count(*)::int n from produtos");
lido.n === 1 ? pass("perfil 'consulta' lê produtos") : bad("leitor lê", lido.n);
await expectErr("perfil 'consulta' não cadastra fornecedor",
  `insert into fornecedores (nome) values ('Invasor')`, /row-level security/);
const upd = await db.query(`update produtos set nome = 'hack' where id = $1`, [p1]);
upd.affectedRows === 0 ? pass("perfil 'consulta' não altera produto (0 linhas)") : bad("leitor alterou produto");
const meusPerfis = await one("select count(*)::int n from perfis");
meusPerfis.n === 1 ? pass("perfil 'consulta' só vê o próprio perfil") : bad("perfis visíveis", meusPerfis.n);
const promo = await db.query(`update perfis set papel = 'admin' where id = '${LEITOR}'`);
promo.affectedRows === 0 ? pass("perfil 'consulta' não se promove a admin (0 linhas)") : bad("leitor se promoveu");
await as(null);
await expectErr("sem login (anon) não lê nada", `select * from deusede.produtos`, /permission denied for schema deusede/);
await expectErr("sem login (anon) não grava nada", `insert into deusede.categorias (nome) values ('x')`, /permission denied for schema deusede/);
await asSuper();
const papel = await one(`select papel from perfis where id = '${LEITOR}'`);
papel.papel === "consulta" ? pass("papel do leitor continua 'consulta'") : bad("leitor virou", papel.papel);

console.log("\n10) Convivência com a Agenda Pessoal");
await as(SEM_PERFIL);
const semPerfil = await one("select count(*)::int n from produtos");
semPerfil.n === 0 ? pass("logado na Agenda mas sem perfil no DEU SEDE!: não vê nada") : bad("sem perfil viu", semPerfil.n);
await expectErr("logado sem perfil não grava", `insert into fornecedores (nome) values ('x')`, /row-level security/);
await as(null);
await expectOk("página pública da Agenda (anônimo) continua gravando", `insert into public.service_requests (descricao) values ('teste')`);
await expectErr("anônimo não enxerga o esquema deusede", `select 1 from deusede.produtos`, /permission denied/);
await asSuper();
const publicas = await one(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename not in ('service_requests', 'calendars')`);
publicas.n === 0 ? pass("nenhuma tabela criada no esquema public da Agenda") : bad("tabelas no public", publicas.n);

// =====================================================================
// Etapas 2 a 7 — roteiro de aceitação da especificação, pelas funções
// (RPC) que o app chama.
// =====================================================================
async function rpc(fn, payload = {}) {
  const r = await db.query(`select deusede.${fn}($1::jsonb) as r`, [JSON.stringify(payload)]);
  return r.rows[0].r;
}
async function rpcOk(msg, fn, payload) {
  try { const r = await rpc(fn, payload); pass(msg); return r; }
  catch (e) { bad(msg, "-> " + e.message); return null; }
}
async function rpcErr(msg, fn, payload, pattern) {
  return expectErr(msg, `select deusede.${fn}($1::jsonb)`, pattern, [JSON.stringify(payload)]);
}
const num = (v) => Number(v);

console.log("\n11) Etapa 2 — cadastros");
await as(ADMIN);
const fa = await rpcOk("#1 cadastra fornecedor A", "salvar_fornecedor", { nome: "Fornecedor A (teste)", whatsapp: "11911110000" });
const fb = await rpcOk("#1 cadastra fornecedor B", "salvar_fornecedor", { nome: "Fornecedor B (teste)", whatsapp: "5511922220000" });
const fc = await rpcOk("#1 cadastra fornecedor C", "salvar_fornecedor", { nome: "Fornecedor C (teste)" });
await rpcErr("nome repetido tem mensagem clara", "salvar_fornecedor", { nome: "fornecedor a (TESTE)" }, /Já existe um fornecedor com esse nome/);
const catBebida = (await one("select id from categorias where nome = 'Cervejas'")).id;
const catRefri = (await one("select id from categorias where nome = 'Refrigerantes'")).id;
const brahma = await rpcOk("cadastra produto (caixa c/ 12)", "salvar_produto", {
  nome: "Cerveja Teste Lata 269 ml", categoria_id: catBebida, marca: "Teste", tipo_embalagem: "caixa",
  unidades_por_embalagem: 12, volume_por_unidade: 269, unidade_medida: "ml" });
const refri = await rpcOk("cadastra produto (fardo c/ 6)", "salvar_produto", {
  nome: "Refrigerante Teste 2 L", categoria_id: catRefri, tipo_embalagem: "fardo", unidades_por_embalagem: 6,
  volume_por_unidade: 2, unidade_medida: "l" });
await rpcErr("produto sem categoria barrado", "salvar_produto", { nome: "X" }, /Escolha a categoria/);
const vinc = await rpcOk("#2 mesmo produto com outra embalagem e preço (fardo c/ 15 no C)", "salvar_fornecedor_produto", {
  fornecedor_id: fc.id, produto_id: brahma.id, tipo_embalagem: "fardo", unidades_por_embalagem: 15, preco_atual: 49.5 });
let cad = await rpc("cadastros");
cad.fornecedores.length >= 3 && cad.produtos.some((x) => x.id === brahma.id)
  ? pass("cadastros() devolve fornecedores e produtos") : bad("cadastros()");
const fpC = cad.fornecedor_produtos.find((x) => x.id === vinc.id);
num(fpC?.preco_unitario) === 3.3 ? pass("preço atual por unidade = 49,50 / 15 = 3,30") : bad("preço unitário vínculo", fpC?.preco_unitario);
await rpcOk("desativa produto e reativa", "definir_ativo", { tabela: "produtos", id: refri.id, ativo: false });
await rpc("definir_ativo", { tabela: "produtos", id: refri.id, ativo: true });

console.log("\n12) Etapa 3 — cotações");
// "hoje" como o app manda (data de Brasília), não a data em UTC.
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const cotA = await rpcOk("#3 cotação do A (recebida)", "salvar_cotacao", {
  fornecedor_id: fa.id, data_cotacao: hoje, frete: 30, status: "recebida", itens: [
    { produto_id: brahma.id, quantidade_embalagens: 20, preco_embalagem: 39.9 },
    { produto_id: refri.id, quantidade_embalagens: 10, preco_embalagem: 45 }] });
const cotB = await rpcOk("#3 cotação do B (recebida)", "salvar_cotacao", {
  fornecedor_id: fb.id, data_cotacao: hoje, frete: 0, status: "recebida", itens: [
    { produto_id: brahma.id, quantidade_embalagens: 20, preco_embalagem: 41.5 },
    { produto_id: refri.id, quantidade_embalagens: 10, preco_embalagem: 42, desconto_valor: 10 }] });
const cotC = await rpcOk("#3 cotação do C (recebida, fardo c/ 15)", "salvar_cotacao", {
  fornecedor_id: fc.id, data_cotacao: hoje, frete: 50, status: "recebida", itens: [
    { produto_id: brahma.id, tipo_embalagem: "fardo", unidades_por_embalagem: 15, quantidade_embalagens: 16, preco_embalagem: 48 }] });
num(cotA?.valor_total) === 30 + 798 + 450 ? pass("total da cotação A = 798 + 450 + 30 frete = 1.278,00") : bad("total cot A", cotA?.valor_total);
await rpcErr("cotação recebida não é editada", "salvar_cotacao", { ...{ id: cotA.id, fornecedor_id: fa.id },
  itens: [{ produto_id: brahma.id, quantidade_embalagens: 1, preco_embalagem: 1 }] }, /não pode mais ser editada/);
await rpcErr("rejeitar exige motivo", "mudar_status_cotacao", { id: cotB.id, status: "rejeitada" }, /motivo/);
const rasc = await rpcOk("rascunho de cotação", "salvar_cotacao", { fornecedor_id: fa.id,
  itens: [{ produto_id: refri.id, quantidade_embalagens: 1, preco_embalagem: 40 }] });
await rpcOk("rascunho editado (itens substituídos)", "salvar_cotacao", { id: rasc.id, fornecedor_id: fa.id,
  itens: [{ produto_id: refri.id, quantidade_embalagens: 2, preco_embalagem: 41 }] });
await rpcOk("rascunho excluído", "excluir_cotacao", { id: rasc.id });
const dup = await rpcOk("duplicar cotação recebida", "duplicar_cotacao", { id: cotA.id });
dup?.status === "em_elaboracao" && dup.itens.length === 2 ? pass("cópia nasce em elaboração com os 2 itens") : bad("duplicar", JSON.stringify(dup?.status));
const histBrahma = await rpc("historico_produto", { produto_id: brahma.id });
histBrahma.length === 4 ? pass("histórico do produto: 1 manual + 3 de cotação") : bad("histórico brahma", histBrahma.length);
cad = await rpc("cadastros");
const fpA = cad.fornecedor_produtos.find((x) => x.fornecedor_id === fa.id && x.produto_id === brahma.id);
fpA && num(fpA.preco_atual) === 39.9 && fpA.preco_origem === "cotacao"
  ? pass("cotação recebida atualizou o preço atual do fornecedor A") : bad("preço atual via cotação", JSON.stringify(fpA));

console.log("\n13) Etapa 4 — comparação");
const ofertas = await rpc("ofertas_comparacao", { produto_ids: [brahma.id] });
const unit = Object.fromEntries(ofertas.map((o) => [o.fornecedor_nome[11], num(o.preco_unitario)]));
unit.A === 3.325 && unit.B === 3.4583 && unit.C === 3.2
  ? pass("#4 preço por unidade normalizado: A 3,325 · B 3,4583 · C 3,20 (fardo 15)") : bad("ofertas", JSON.stringify(unit));
ofertas.every((o) => o.cotacao_status === "recebida") ? pass("só entram cotações recebidas (rascunho/cópia fora)") : bad("status ofertas");

console.log("\n14) Etapa 5 — pedidos");
const ofC = ofertas.find((o) => o.fornecedor_id === fc.id);
const ofRefriB = (await rpc("ofertas_comparacao", { produto_ids: [refri.id] })).find((o) => o.fornecedor_id === fb.id);
const loteMontar = "22222222-2222-2222-2222-222222222222";
const pedidoPayload = { lote_id: loteMontar,
  itens: [
    { fornecedor_id: fc.id, produto_id: brahma.id, cotacao_item_id: ofC.cotacao_item_id, quantidade_embalagens: 16 },
    { fornecedor_id: fb.id, produto_id: refri.id, cotacao_item_id: ofRefriB.cotacao_item_id, quantidade_embalagens: 5 }],
  fornecedores: [{ fornecedor_id: fc.id, frete: 50 }, { fornecedor_id: fb.id, frete: 0 }] };
const lote1 = await rpcOk("#5/#6 itens de 2 fornecedores geram pedidos separados", "gerar_pedidos", pedidoPayload);
lote1?.pedidos.length === 2 && lote1.pedidos.every((x) => x.status === "aprovado")
  ? pass("2 pedidos independentes, aprovados") : bad("pedidos gerados", JSON.stringify(lote1?.pedidos?.map((x) => x.status)));
const pedC = lote1.pedidos.find((x) => x.fornecedor_id === fc.id);
const pedB = lote1.pedidos.find((x) => x.fornecedor_id === fb.id);
num(pedC.valor_total) === 16 * 48 + 50 ? pass("#7 pedido C = 16 × 48,00 + 50 frete = 818,00 (igual à cotação)") : bad("valor C", pedC.valor_total);
num(pedB.valor_total) === 5 * 42 - 5 ? pass("#7 pedido B = 5 × 42,00 − desconto proporcional 5,00 = 205,00") : bad("valor B", pedB.valor_total);
pedC.cotacao_id === cotC.id ? pass("pedido guarda a cotação de origem") : bad("cotação de origem");
const lote2 = await rpc("gerar_pedidos", pedidoPayload);
const totalPed = await one("select count(*)::int n from pedidos where lote_id = $1", [loteMontar]);
lote2.pedidos.length === 2 && totalPed.n === 2 ? pass("clique repetido devolve os mesmos 2 pedidos (sem duplicar)") : bad("duplicou", totalPed.n);
await rpcErr("preço de outro fornecedor barrado", "gerar_pedidos", { lote_id: "33333333-3333-3333-3333-333333333333",
  itens: [{ fornecedor_id: fa.id, produto_id: brahma.id, cotacao_item_id: ofC.cotacao_item_id, quantidade_embalagens: 1 }] }, /não pertence/);
await rpcErr("recebido não é marcado à mão", "mudar_status_pedido", { id: pedC.id, status: "recebido" }, /registro de recebimento/);
await rpcOk("#8 confirma envio pelo WhatsApp -> Enviado", "mudar_status_pedido", { id: pedC.id, status: "enviado" });
await rpcOk("previsão de entrega atualizada", "atualizar_pedido", { id: pedC.id, previsao_entrega: hoje, observacoes: "Entregar pela manhã" });
await rpcErr("cancelar sem motivo barrado", "mudar_status_pedido", { id: pedB.id, status: "cancelado" }, /motivo/);

console.log("\n15) Etapa 6 — recebimentos");
let det = await rpc("obter_pedido", { id: pedC.id });
const itemC = det.itens[0];
const chave = "44444444-4444-4444-4444-444444444444";
det = await rpcOk("#9 recebimento parcial (10 de 16)", "registrar_recebimento", { pedido_id: pedC.id, chave_idempotencia: chave,
  itens: [{ pedido_item_id: itemC.id, quantidade_recebida: 10, preco_cobrado: 48.5 }] });
det?.status === "parcialmente_recebido" && num(det.itens[0].quantidade_pendente) === 6
  ? pass("status Parcialmente recebido; pendente 6") : bad("parcial", det?.status);
await rpc("registrar_recebimento", { pedido_id: pedC.id, chave_idempotencia: chave,
  itens: [{ pedido_item_id: itemC.id, quantidade_recebida: 10 }] });
const recs = await one("select count(*)::int n from recebimentos where pedido_id = $1", [pedC.id]);
recs.n === 1 ? pass("reenvio do mesmo recebimento não duplica") : bad("recebimento duplicado", recs.n);
det = await rpcOk("#10 recebe o restante (6)", "registrar_recebimento", { pedido_id: pedC.id,
  itens: [{ pedido_item_id: itemC.id, quantidade_recebida: 6 }] });
det?.status === "recebido" ? pass("tudo recebido -> pedido concluído (Recebido)") : bad("conclusão", det?.status);
det.recebimentos[0].itens[0].preco_cobrado == 48.5 ? pass("divergência de preço registrada (cobrado 48,50 × pedido 48,00)") : bad("divergência");
await rpc("mudar_status_pedido", { id: pedB.id, status: "enviado" });
const itemB = (await rpc("obter_pedido", { id: pedB.id })).itens[0];
await rpcOk("nota com preço novo (43,00 × 42,00 do pedido), confirmado", "registrar_recebimento", {
  pedido_id: pedB.id, atualizar_precos: true,
  itens: [{ pedido_item_id: itemB.id, quantidade_recebida: 3, quantidade_danificada: 1, preco_cobrado: 43 }] });
const cadNota = await rpc("cadastros");
const fpNota = cadNota.fornecedor_produtos.find((x) => x.fornecedor_id === fb.id && x.produto_id === refri.id);
fpNota && num(fpNota.preco_atual) === 43 && fpNota.preco_origem === "nota"
  ? pass("preço da nota virou o preço atual do fornecedor B (origem: nota)") : bad("preço da nota", JSON.stringify(fpNota));
const histNota = await rpc("historico_produto", { produto_id: refri.id, fornecedor_id: fb.id });
histNota.some((h) => h.origem === "nota" && num(h.preco_embalagem) === 43) ? pass("histórico registra o preço da nota") : bad("histórico nota");
num((await rpc("obter_pedido", { id: pedB.id })).itens[0].preco_embalagem) === 42 ? pass("o pedido continua com o preço negociado (42,00)") : bad("pedido mudou com a nota");
await rpcErr("concluir com pendência exige justificativa", "concluir_pedido", { id: pedB.id }, /Explique/);
det = await rpcOk("conclui com pendência e justificativa", "concluir_pedido", { id: pedB.id, justificativa: "Fornecedor sem estoque do restante" });
det?.status === "recebido" && det.eventos.some((e) => e.acao === "concluido_com_pendencia")
  ? pass("auditoria registra a conclusão com pendência") : bad("concluir pendência");
(await rpc("listar_recebimentos")).filter((r) => [pedC.id, pedB.id].includes(r.pedido_id)).length === 3
  ? pass("histórico lista os 3 recebimentos desses pedidos") : bad("listar recebimentos");

console.log("\n16) Etapa 7 — painel e relatórios");
const painel = await rpc("painel", { de: hoje, ate: hoje });
num(painel.total_comprado) === 818 + 205 + 823 ? pass(`painel: total comprado ${painel.total_comprado} (só pedidos enviados; cotações fora)`) : bad("painel total", painel.total_comprado);
painel.pedidos_realizados === 3 ? pass("painel: 3 compras realizadas") : bad("painel pedidos", painel.pedidos_realizados);
painel.fornecedor_maior_volume?.nome ? pass(`painel: maior volume = ${painel.fornecedor_maior_volume.nome}`) : bad("maior volume");
painel.mensal.length === 12 ? pass("painel: comparativo de 12 meses") : bad("mensal", painel.mensal.length);
const rf = await rpcOk("#11 relatório financeiro por fornecedor e período", "relatorio_financeiro", { de: hoje, ate: hoje, fornecedor_id: fc.id });
num(rf?.resumo.total_comprado) === 818 && num(rf.resumo.total_fretes) === 50 ? pass("financeiro do C: 818,00 com 50,00 de frete") : bad("financeiro C", JSON.stringify(rf?.resumo));
const rforn = await rpcOk("relatório de fornecedores", "relatorio_fornecedores", { de: hoje, ate: hoje });
rforn?.find((x) => x.fornecedor_id === fc.id)?.qtd_pedidos === 1 ? pass("fornecedores: C com 1 pedido") : bad("rel fornecedores");
const rprod = await rpcOk("relatório de produtos", "relatorio_produtos", { de: hoje, ate: hoje });
const lb = rprod?.find((x) => x.produto_id === brahma.id);
lb && num(lb.unidades_compradas) === 240 && num(lb.menor_preco_unitario) === 3.2 && lb.melhor_fornecedor === "Fornecedor C (teste)"
  ? pass("produtos: 240 latas, menor preço 3,20, melhor fornecedor C") : bad("rel produtos", JSON.stringify(lb));
const rped = await rpcOk("relatório de pedidos", "relatorio_pedidos", { de: hoje, ate: hoje });
rped?.por_status?.recebido?.quantidade >= 2 ? pass("pedidos por status") : bad("rel pedidos", JSON.stringify(rped?.por_status));

console.log("\n17) #13 — mudar o preço atual não altera o passado");
const antes = (await rpc("historico_produto", { produto_id: brahma.id })).map((h) => `${h.id}:${h.preco_embalagem}`).sort();
await rpcOk("altera preço atual do C para 52,00", "salvar_fornecedor_produto", { id: vinc.id, preco_atual: 52 });
const depois = await rpc("historico_produto", { produto_id: brahma.id });
antes.every((x) => depois.map((h) => `${h.id}:${h.preco_embalagem}`).includes(x)) && depois.length === antes.length + 1
  ? pass("histórico anterior intacto + 1 linha nova") : bad("histórico mudou");
const itemCdepois = (await rpc("obter_pedido", { id: pedC.id })).itens[0];
num(itemCdepois.preco_embalagem) === 48 ? pass("pedido continua com 48,00") : bad("pedido mudou", itemCdepois.preco_embalagem);
const cotCdepois = await rpc("obter_cotacao", { id: cotC.id });
num(cotCdepois.itens[0].preco_embalagem) === 48 ? pass("cotação continua com 48,00") : bad("cotação mudou");

console.log("\n18) Estoque");
await as(ADMIN);
const saldoDe = async (produto_id) => num((await rpc("estoque", { produto_id }))[0]?.saldo_unidades);
(await saldoDe(brahma.id)) === 240 ? pass("recebimento do pedido C deu entrada de 16 fardos × 15 = 240 latas") : bad("saldo brahma", await saldoDe(brahma.id));
(await saldoDe(refri.id)) === 12 ? pass("pedido B: 3 recebidos − 1 avariado = 2 fardos × 6 = 12 unidades (avaria não entra)") : bad("saldo refri", await saldoDe(refri.id));
(await saldoDe(p1)) === 228 ? pass("PED-00001: 19 caixas aceitas × 12 = 228 unidades") : bad("saldo p1", await saldoDe(p1));
const chaveNota = "55555555-5555-5555-5555-555555555555";
const nota = await rpcOk("entrada por nota (sem pedido), com preço atualizado", "registrar_entrada_nota", {
  chave_idempotencia: chaveNota, fornecedor_id: fa.id, numero_nota: "123", atualizar_precos: true,
  itens: [{ produto_id: brahma.id, quantidade_embalagens: 2, preco_embalagem: 40, tipo_embalagem: "caixa", unidades_por_embalagem: 12 }] });
nota?.numero_formatado?.startsWith("ENT-") && num(nota.total) === 80 ? pass(`${nota.numero_formatado}: 2 caixas a R$ 40,00 = R$ 80,00`) : bad("nota", JSON.stringify(nota));
(await saldoDe(brahma.id)) === 264 ? pass("saldo 240 + 24 = 264") : bad("saldo após nota", await saldoDe(brahma.id));
await rpc("registrar_entrada_nota", { chave_idempotencia: chaveNota, itens: [{ produto_id: brahma.id, quantidade_embalagens: 2 }] });
(await saldoDe(brahma.id)) === 264 ? pass("reenviar a mesma nota não duplica a entrada") : bad("nota duplicada");
const fpNotaA = (await rpc("cadastros")).fornecedor_produtos.find((x) => x.fornecedor_id === fa.id && x.produto_id === brahma.id && x.unidades_por_embalagem === 12);
num(fpNotaA?.preco_atual) === 40 && fpNotaA.preco_origem === "nota" ? pass("preço da nota confirmado virou o preço atual do A") : bad("preço atual via nota", JSON.stringify(fpNotaA));
await rpcErr("saída maior que o saldo é barrada", "registrar_movimento_estoque", { produto_id: brahma.id, tipo: "saida", quantidade: 300, motivo: "Venda" }, /maior que o saldo/);
await rpcErr("saída sem motivo é barrada", "registrar_movimento_estoque", { produto_id: brahma.id, tipo: "saida", quantidade: 1 }, /motivo/);
await rpcOk("saída de 5 caixas (60 latas) — venda", "registrar_movimento_estoque", { produto_id: brahma.id, tipo: "saida", quantidade: 5, unidade: "embalagem", motivo: "Venda" });
(await saldoDe(brahma.id)) === 204 ? pass("saldo 264 − 60 = 204") : bad("saldo após saída", await saldoDe(brahma.id));
await rpcOk("ajuste pela contagem física (contou 200)", "registrar_movimento_estoque", { produto_id: brahma.id, tipo: "ajuste", contagem: 200 });
(await saldoDe(brahma.id)) === 200 ? pass("ajuste gerou −4 e o saldo ficou 200") : bad("saldo após ajuste", await saldoDe(brahma.id));
const movs = await rpc("movimentos_estoque", { produto_id: brahma.id });
movs.length === 5 && num(movs[0].saldo_apos) === 200 && movs.some((m) => m.pedido_numero) && movs.some((m) => m.nota_entrada_numero)
  ? pass("movimentações com saldo após cada uma, pedido e nota de origem") : bad("movimentos", JSON.stringify(movs.map((m) => [m.origem, m.saldo_apos])));
await zeroRows("movimentação não é alterada", "update estoque_movimentos set quantidade_unidades = 1", [], /permanentes/);
await rpcOk("produto com estoque mínimo de 20 caixas", "salvar_produto", { ...brahma, estoque_minimo: 20 });
const resumoEst = await rpc("resumo_estoque");
resumoEst.lista_abaixo_minimo.some((x) => x.produto_id === brahma.id) ? pass("200 latas = 16,7 caixas < mínimo de 20: aparece abaixo do mínimo") : bad("abaixo do mínimo", JSON.stringify(resumoEst));
await as(LEITOR);
await rpcErr("perfil 'consulta' não dá entrada no estoque", "registrar_entrada_nota", { itens: [{ produto_id: brahma.id, quantidade_embalagens: 1 }] }, /não tem permissão/);
await as(ADMIN);

console.log("\n19) PDV integrado ao estoque");
await as(ADMIN);
await rpcOk("preço de venda: R$ 4,50 a lata e R$ 50,00 a caixa c/ 12", "salvar_produto", { ...brahma, estoque_minimo: 20, preco_venda: 4.5, preco_venda_embalagem: 50 });
const chaveVenda = "66666666-6666-6666-6666-666666666666";
const venda = await rpcOk("venda: 1 caixa + 6 latas, desconto R$ 2, dinheiro R$ 100", "registrar_venda", {
  chave_idempotencia: chaveVenda, forma_pagamento: "dinheiro", valor_recebido: 100, desconto: 2,
  itens: [{ produto_id: brahma.id, unidade_venda: "embalagem", quantidade: 1 }, { produto_id: brahma.id, unidade_venda: "unidade", quantidade: 6 }] });
venda && num(venda.subtotal) === 77 && num(venda.total) === 75 && num(venda.troco) === 25
  ? pass(`${venda.numero_formatado}: 50 + 27 = 77 − 2 = 75; troco R$ 25`) : bad("venda", JSON.stringify(venda && [venda.subtotal, venda.total, venda.troco]));
(await saldoDe(brahma.id)) === 182 ? pass("baixa no estoque: 200 − 18 = 182") : bad("saldo após venda", await saldoDe(brahma.id));
await rpc("registrar_venda", { chave_idempotencia: chaveVenda, itens: [{ produto_id: brahma.id, quantidade: 1 }] });
(await saldoDe(brahma.id)) === 182 ? pass("clique repetido em finalizar não duplica a venda") : bad("venda duplicada");
await rpcErr("não vende mais que o saldo", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: brahma.id, quantidade: 1000 }] }, /Estoque insuficiente/);
await rpcErr("produto sem preço de venda pede o preço", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: refri.id, quantidade: 1 }] }, /Informe o preço/);
await rpcOk("preço digitado no caixa", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: refri.id, quantidade: 2, preco_unitario: 9.99 }] });
await rpcErr("dinheiro recebido menor que o total", "registrar_venda", { forma_pagamento: "dinheiro", valor_recebido: 1, itens: [{ produto_id: brahma.id, quantidade: 1 }] }, /menor que o total/);
await rpcErr("cancelar exige motivo", "cancelar_venda", { id: venda.id }, /motivo/);
const cancelada = await rpcOk("cancela a venda com motivo", "cancelar_venda", { id: venda.id, motivo: "Cliente desistiu" });
cancelada?.status === "cancelada" && (await saldoDe(brahma.id)) === 200 ? pass("venda cancelada devolve 18 latas: saldo 200") : bad("estorno venda", await saldoDe(brahma.id));
const resumoV = await rpc("resumo_vendas");
num(resumoV.total) === 19.98 && resumoV.canceladas === 1 && num(resumoV.por_forma.pix) === 19.98
  ? pass("resumo do dia: R$ 19,98 em PIX; cancelada fora do total") : bad("resumo vendas", JSON.stringify(resumoV));
(await rpc("movimentos_estoque", { produto_id: brahma.id })).some((m) => m.venda_numero && m.origem === "estorno_venda")
  ? pass("movimentações mostram a venda e o estorno") : bad("movimentos venda");
await asSuper();
await db.exec(`insert into deusede.perfis (id, nome, papel) values ('${SEM_PERFIL}', 'Vendedor', 'vendedor')`);
await as(SEM_PERFIL);
await rpcOk("perfil 'vendedor' vende", "registrar_venda", { forma_pagamento: "debito", itens: [{ produto_id: brahma.id, quantidade: 1 }] });
await rpcErr("perfil 'vendedor' não cancela venda", "cancelar_venda", { id: venda.id, motivo: "teste de permissão" }, /administrador ou comprador/);
await rpcErr("perfil 'vendedor' não altera cadastro", "salvar_produto", { ...brahma, preco_venda: 0.01 }, /não tem permissão/);
await asSuper();
await db.exec(`delete from deusede.perfis where id = '${SEM_PERFIL}'`);

console.log("\n20) Catálogo de referência");
await as(ADMIN);
const catalogo = [
  { nome: "Cerveja Exemplo Catálogo Lata 350 ml", categoria: "Cervejas", marca: "Exemplo", tipo_embalagem: "pack", unidades_por_embalagem: 12, volume_por_unidade: 350, unidade_medida: "ml" },
  { nome: "Cachaça Exemplo", categoria: "Bebidas quentes", tipo_embalagem: "unidade", unidades_por_embalagem: 1 },
];
const imp1 = await rpcOk("importa 2 produtos (cria a categoria Bebidas quentes)", "importar_produtos", { produtos: catalogo });
imp1?.criados === 2 && imp1.categorias_criadas === 1 ? pass("2 produtos e 1 categoria criados") : bad("importar", JSON.stringify(imp1));
const imp2 = await rpc("importar_produtos", { produtos: catalogo });
imp2.criados === 0 && imp2.existentes === 2 ? pass("reimportar não duplica") : bad("reimportar", JSON.stringify(imp2));

console.log("\n21) Senha de 4 dígitos");
await as(ADMIN);
const cfg0 = await rpc("config_senha");
cfg0.definida === false && cfg0.areas.includes("relatorios") ? pass("sem senha criada; relatórios protegidos por padrão") : bad("config inicial", JSON.stringify(cfg0));
await rpcErr("senha precisa de 4 números", "salvar_seguranca", { pin_novo: "12a4" }, /4 números/);
await rpcOk("cria a senha 2468", "salvar_seguranca", { pin_novo: "2468" });
(await rpc("verificar_senha", { pin: "2468" })).ok === true ? pass("senha certa libera") : bad("senha certa");
(await rpc("verificar_senha", { pin: "1111" })).ok === false ? pass("senha errada não libera") : bad("senha errada");
await rpcErr("trocar exige a senha atual", "salvar_seguranca", { pin_atual: "0000", pin_novo: "1357" }, /Senha atual incorreta/);
const cfg1 = await rpcOk("escolhe áreas (tira o painel)", "salvar_seguranca", { pin_atual: "2468", areas: ["relatorios", "cancelar_venda"] });
!cfg1?.areas.includes("painel") && cfg1.areas.includes("configuracoes") ? pass("painel liberado; configurações continuam protegidas") : bad("areas", JSON.stringify(cfg1));
const vazamento = JSON.stringify(await rpc("empresa")) + JSON.stringify(cfg1);
!/2468|pin_hash|pin_sal/.test(vazamento) ? pass("a senha e o hash nunca saem do banco") : bad("vazou senha");
await expectErr("tabela da senha não é legível pela API", "select * from seguranca", /permission denied/);
await as(LEITOR);
await rpcErr("só o administrador troca a senha", "salvar_seguranca", { pin_atual: "2468", pin_novo: "1111" }, /administrador/);
await as(ADMIN);

console.log("\n22) Permissões nas funções");
await as(LEITOR);
await rpcErr("perfil 'consulta' não grava por função", "salvar_fornecedor", { nome: "Z" }, /não tem permissão/);
(await rpc("cadastros")).produtos.length > 0 ? pass("perfil 'consulta' lê pelas funções") : bad("consulta lê");
await as(SEM_PERFIL);
const vazio = await rpc("cadastros");
vazio.produtos.length === 0 && (await rpc("meu_acesso")) === null ? pass("sem perfil: funções não devolvem nada") : bad("sem perfil leu");
await rpcErr("sem perfil não registra recebimento", "registrar_recebimento", { pedido_id: pedB.id }, /não tem permissão/);
await asSuper();

console.log("\n23) Datas no horário de Brasília (o Supabase roda em UTC)");
await asSuper();
const semFuso = await one(`select count(*)::int as n, string_agg(p.proname, ', ') as nomes
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'deusede' and p.prokind = 'f'
    and (p.prolang = (select oid from pg_language where lanname = 'plpgsql')
         or p.prosrc ~* '(current_date|current_timestamp|localtime|now\\(|date_trunc|to_char|::date)')
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c ilike 'timezone=%')`);
semFuso.n === 0 ? pass("toda função que grava ou calcula data roda no horário de Brasília") : bad("funções sem fuso:", semFuso.nomes);
await db.exec("set timezone = 'UTC'");
await as(ADMIN);
const cotHoje = await rpcOk("cotação sem data informada", "salvar_cotacao", {
  fornecedor_id: fa.id, itens: [{ produto_id: brahma.id, quantidade_embalagens: 1, preco_embalagem: 1 }] });
const hojeBr = (await one("select (now() at time zone 'America/Sao_Paulo')::date::text as d")).d;
cotHoje?.data_cotacao === hojeBr
  ? pass(`data da cotação = hoje em Brasília (${hojeBr}), mesmo com o banco em UTC`)
  : bad("data da cotação", `${cotHoje?.data_cotacao} ≠ ${hojeBr} (hoje em Brasília)`);
await asSuper();

console.log("\n24) Excluir produtos (um ou vários)");
await as(ADMIN);
const semUso1 = await rpcOk("cadastra produto nunca usado (1)", "salvar_produto", { nome: "Produto Sem Uso 1", categoria_id: catBebida });
const semUso2 = await rpcOk("cadastra produto nunca usado (2)", "salvar_produto", { nome: "Produto Sem Uso 2", categoria_id: catRefri });
await rpcOk("vínculo com fornecedor SEM preço no produto sem uso", "salvar_fornecedor_produto", {
  fornecedor_id: fa.id, produto_id: semUso2.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6 });
const comPreco = await rpcOk("cadastra produto só com preço registrado", "salvar_produto", { nome: "Produto Com Preço", categoria_id: catRefri });
await rpcOk("preço registrado vira histórico de preço", "salvar_fornecedor_produto", {
  fornecedor_id: fa.id, produto_id: comPreco.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, preco_atual: 30 });
await rpcErr("lista vazia é barrada", "excluir_produtos", { ids: [] }, /Escolha ao menos um produto/);
const exc = await rpcOk("exclui 4 de uma vez", "excluir_produtos", { ids: [semUso1.id, semUso2.id, comPreco.id, brahma.id] });
exc?.excluidos.length === 2 && exc.inativados.length === 2 && exc.inativados.includes("Cerveja Teste Lata 269 ml") && exc.inativados.includes("Produto Com Preço")
  ? pass("sem uso: excluídos; com histórico (compras ou preço registrado): só desativados") : bad("resultado excluir", JSON.stringify(exc));
const cadExc = await rpc("cadastros");
!cadExc.produtos.some((x) => [semUso1.id, semUso2.id].includes(x.id)) && !cadExc.fornecedor_produtos.some((v) => v.produto_id === semUso2.id)
  ? pass("produtos sem uso e seus preços por fornecedor sumiram") : bad("ainda existem");
const brahmaDepois = cadExc.produtos.find((x) => x.id === brahma.id);
brahmaDepois && brahmaDepois.ativo === false ? pass("produto com histórico continua (inativo) e o histórico fica intacto") : bad("brahma", JSON.stringify(brahmaDepois));
(await rpc("historico_produto", { produto_id: brahma.id })).length > 0 ? pass("histórico de preço do produto desativado preservado") : bad("histórico sumiu");
await rpcOk("reativa o produto", "definir_ativo", { tabela: "produtos", id: brahma.id, ativo: true });
await as(LEITOR);
await rpcErr("perfil 'consulta' não exclui produto", "excluir_produtos", { ids: [refri.id] }, /não tem permissão/);
await asSuper();

console.log("\n25) Código do produto controlado pelo sistema");
const semCodigo = await one("select count(*)::int n from deusede.produtos where codigo is null or trim(codigo) = ''");
semCodigo.n === 0 ? pass("todos os produtos existentes ganharam código") : bad("produtos sem código", semCodigo.n);
await as(ADMIN);
const auto1 = await rpcOk("produto sem código", "salvar_produto", { nome: "Produto Código Auto 1", categoria_id: catBebida });
const auto2 = await rpcOk("outro produto sem código", "salvar_produto", { nome: "Produto Código Auto 2", categoria_id: catBebida });
/^\d{4,}$/.test(auto1?.codigo ?? "") && /^\d{4,}$/.test(auto2?.codigo ?? "") && Number(auto2.codigo) > Number(auto1.codigo)
  ? pass(`código automático em sequência (${auto1.codigo}, ${auto2.codigo})`) : bad("códigos automáticos", `${auto1?.codigo} ${auto2?.codigo}`);
const proximoLivre = String(Number(auto2.codigo) + 1).padStart(4, "0");
const manual = await rpcOk("código informado à mão", "salvar_produto", { nome: "Produto Código Manual", categoria_id: catBebida, codigo: proximoLivre });
manual?.codigo === proximoLivre ? pass("código informado é mantido") : bad("código manual", manual?.codigo);
const auto3 = await rpcOk("produto sem código depois de um manual", "salvar_produto", { nome: "Produto Código Auto 3", categoria_id: catBebida });
auto3?.codigo && auto3.codigo !== proximoLivre ? pass(`o sistema pula o número já usado à mão (${auto3.codigo})`) : bad("pulou?", auto3?.codigo);
const limpo = await rpcOk("apagar o código de um produto", "salvar_produto", { id: auto1.id, nome: auto1.nome, categoria_id: catBebida, codigo: "" });
limpo?.codigo && limpo.codigo !== auto1.codigo ? pass(`código apagado vira um novo (${limpo.codigo})`) : bad("código apagado", limpo?.codigo);
await rpcErr("código repetido é barrado", "salvar_produto", { nome: "Produto Código Repetido", categoria_id: catBebida, codigo: auto2.codigo }, /código já é usado/);
await asSuper();

console.log("\n26) Login só de pedidos de compra (papel 'pedidos')");
const PEDIDOS = "00000000-0000-0000-0000-0000000000dd";
await asSuper();
await db.exec(`insert into auth.users (id, email) values ('${PEDIDOS}', 'pedidos@deusede.app');
  insert into deusede.perfis (id, nome, papel) values ('${PEDIDOS}', 'Pedidos', 'pedidos')`);
await as(PEDIDOS);
(await rpc("meu_acesso"))?.papel === "pedidos" ? pass("perfil 'pedidos' reconhecido") : bad("meu_acesso");
(await rpc("cadastros"))?.produtos?.length > 0 ? pass("vê produtos, fornecedores e preços") : bad("cadastros");
const lotePed = await rpcOk("gera pedido de compra", "gerar_pedidos", {
  lote_id: "44444444-4444-4444-4444-444444444444",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 2, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id, frete: 0 }] });
const pedSo = lotePed?.pedidos?.[0];
pedSo && num(pedSo.valor_total) === 60 ? pass("pedido gerado (2 × 30,00 = 60,00)") : bad("pedido", JSON.stringify(lotePed));
await rpcOk("marca o pedido como enviado", "mudar_status_pedido", { id: pedSo.id, status: "enviado" });
await rpcOk("altera observações do pedido", "atualizar_pedido", { id: pedSo.id, observacoes: "entregar de manhã" });
await rpcErr("não altera produto", "salvar_produto", { nome: "Produto Proibido", categoria_id: catBebida }, /não tem permissão/);
await rpcErr("não exclui produto", "excluir_produtos", { ids: [refri.id] }, /não tem permissão/);
await rpcErr("não cadastra fornecedor", "salvar_fornecedor", { nome: "Fornecedor Proibido" }, /não tem permissão/);
await rpcErr("não dá entrada no estoque", "registrar_entrada_nota", {
  chave_idempotencia: "55555555-5555-5555-5555-555555555555", itens: [{ produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 1 }] }, /permissão/);
const agendaPed = await one("select count(*)::int n from public.calendars");
agendaPed.n === 0 ? pass("não enxerga a Agenda (calendários)") : bad("agenda visível", agendaPed.n);
await expectErr("não grava na Agenda", "insert into public.calendars (nome) values ('x')", /row-level security/);
await as(ADMIN);
const agendaAdmin = await one("select count(*)::int n from public.calendars");
agendaAdmin.n === 1 ? pass("o dono continua vendo a Agenda") : bad("agenda do dono", agendaAdmin.n);
await rpcOk("admin continua gerando pedido", "gerar_pedidos", {
  lote_id: "66666666-6666-6666-6666-666666666666",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 1, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] });
await as(LEITOR);
await rpcErr("perfil 'consulta' não gera pedido", "gerar_pedidos", {
  lote_id: "77777777-7777-7777-7777-777777777777",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 1, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] }, /permissão/);
await asSuper();

console.log("\n27) Financeiro: caixa, contas a pagar, lucro e entrada manual de estoque");
await as(ADMIN);
const fin0 = await rpcOk("lista de contas a pagar abre", "contas_pagar", {});
const somaVendas = await one("select coalesce(sum(total), 0) - coalesce(sum(total) filter (where status = 'cancelada'), 0) n from deusede.vendas");
Math.abs(num(fin0?.saldo_caixa) - num(somaVendas.n)) < 0.005
  ? pass(`vendas que já existiam entraram no caixa (saldo R$ ${num(fin0.saldo_caixa).toFixed(2)})`) : bad("caixa inicial", `${fin0?.saldo_caixa} x ${somaVendas.n}`);
const saldoCaixa = async () => num((await rpc("contas_pagar", {})).saldo_caixa);
let caixa = await saldoCaixa();

// venda entra, venda cancelada sai
const vendaFin = await rpcOk("venda no PIX", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: brahma.id, quantidade: 2 }] });
(await saldoCaixa()) === Math.round((caixa + num(vendaFin.total)) * 100) / 100 ? pass(`venda de R$ ${num(vendaFin.total).toFixed(2)} entra no caixa (PIX também)`) : bad("venda no caixa", await saldoCaixa());
await rpcOk("cancela a venda", "cancelar_venda", { id: vendaFin.id, motivo: "Teste do caixa" });
(await saldoCaixa()) === caixa ? pass("venda cancelada sai do caixa") : bad("estorno da venda no caixa", await saldoCaixa());

// lançamento avulso no caixa: pode ficar negativo
await rpcErr("lançamento no caixa sem descrição", "movimentar_caixa", { tipo: "saida", valor: 10 }, /descrição/);
await rpcOk("retirada de R$ 5.000,00", "movimentar_caixa", { tipo: "saida", valor: 5000, descricao: "Retirada de teste" });
caixa = Math.round((caixa - 5000) * 100) / 100;
(await saldoCaixa()) === caixa && caixa < 0 ? pass(`caixa fica negativo (R$ ${caixa.toFixed(2)})`) : bad("caixa negativo", await saldoCaixa());
await rpcOk("saldo inicial de R$ 10.000,00", "movimentar_caixa", { tipo: "entrada", valor: 10000, descricao: "Saldo inicial" });
caixa = Math.round((caixa + 10000) * 100) / 100;

// conta avulsa à vista: paga na hora
await rpcErr("conta sem valor", "lancar_conta_pagar", { descricao: "Energia", forma: "a_vista" }, /valor/);
const energia = await rpcOk("conta de energia à vista R$ 150,00", "lancar_conta_pagar", { descricao: "Energia elétrica", valor_total: 150, forma: "a_vista" });
energia?.status === "paga" && energia.parcelas.length === 1 && energia.parcelas[0].status === "paga"
  ? pass("à vista: conta já nasce paga") : bad("à vista", JSON.stringify(energia?.status));
caixa = Math.round((caixa - 150) * 100) / 100;
num(energia?.saldo_caixa) === caixa ? pass("à vista sai do caixa na hora (− 150,00)") : bad("à vista no caixa", energia?.saldo_caixa);

// conta parcelada: 3 × 33,33 + centavo na última, mensal
const aluguel = await rpcOk("aluguel R$ 100,00 em 3 parcelas", "lancar_conta_pagar", {
  descricao: "Aluguel do galpão", valor_total: 100, forma: "parcelado", parcelas: 3, primeiro_vencimento: "2026-01-31", fornecedor_id: fa.id });
const pa = aluguel?.parcelas ?? [];
pa.map((x) => num(x.valor)).join("|") === "33.33|33.33|33.34" ? pass("parcelas 33,33 + 33,33 + 33,34 = 100,00") : bad("valores", pa.map((x) => x.valor).join("|"));
pa.map((x) => x.vencimento).join("|") === "2026-01-31|2026-02-28|2026-03-31" ? pass("vencimentos mensais (31/01, 28/02, 31/03)") : bad("vencimentos", pa.map((x) => x.vencimento).join("|"));
aluguel?.fornecedor_nome === fa.nome ? pass("guarda o fornecedor da conta") : bad("fornecedor", aluguel?.fornecedor_nome);
(await saldoCaixa()) === caixa ? pass("parcelado não mexe no caixa ao lançar") : bad("parcelado mexeu no caixa");
const fin1 = await rpc("contas_pagar", {});
num(fin1.vencidas) >= 100 && fin1.qtd_vencidas >= 3 ? pass("parcelas de 2026 em diante: vencidas aparecem no resumo") : bad("vencidas", JSON.stringify([fin1.vencidas, fin1.qtd_vencidas]));
const pago1 = await rpcOk("paga a 1ª parcela", "pagar_parcela", { parcela_id: pa[0].id });
caixa = Math.round((caixa - 33.33) * 100) / 100;
num(pago1?.saldo_caixa) === caixa && pago1.status === "aberta" ? pass("parcela paga sai do caixa; conta continua em aberto") : bad("pagar parcela", JSON.stringify([pago1?.saldo_caixa, pago1?.status]));
await rpcErr("pagar de novo a mesma parcela", "pagar_parcela", { parcela_id: pa[0].id }, /já foi paga/);
const desfeito = await rpcOk("desfaz o pagamento", "estornar_parcela", { parcela_id: pa[0].id });
caixa = Math.round((caixa + 33.33) * 100) / 100;
num(desfeito?.saldo_caixa) === caixa && desfeito.parcelas[0].status === "aberta" ? pass("pagamento desfeito volta para o caixa") : bad("estornar", desfeito?.saldo_caixa);
for (const x of pa) await rpc("pagar_parcela", { parcela_id: x.id });
caixa = Math.round((caixa - 100) * 100) / 100;
(await rpc("obter_conta_pagar", { id: aluguel.id }))?.status === "paga" ? pass("todas pagas -> conta Paga") : bad("conta paga");
await rpcErr("cancelar conta sem motivo", "cancelar_conta_pagar", { id: aluguel.id }, /motivo/);
const canc = await rpcOk("cancela a conta paga", "cancelar_conta_pagar", { id: aluguel.id, motivo: "Lançada em duplicidade" });
caixa = Math.round((caixa + 100) * 100) / 100;
canc?.status === "cancelada" && num(canc.saldo_caixa) === caixa ? pass("conta cancelada: o que foi pago volta para o caixa") : bad("cancelar conta", JSON.stringify([canc?.status, canc?.saldo_caixa]));

// pedido de compra -> contas a pagar
await as(PEDIDOS);
await rpcErr("login de pedidos não vê as contas", "contas_pagar", {}, /acesso/);
await rpcErr("login de pedidos não vê lucro nem caixa", "painel_financeiro", {}, /acesso ao financeiro/);
await rpcErr("login de pedidos não lança conta avulsa", "lancar_conta_pagar", { descricao: "Conta proibida", valor_total: 10, forma: "a_vista" }, /permissão/);
const contaPed = await rpcOk("login de pedidos lança o pedido parcelado em 2x", "lancar_conta_pagar", {
  pedido_id: pedSo.id, forma: "parcelado", parcelas: 2, primeiro_vencimento: "2030-01-10" });
num(contaPed?.valor_total) === 60 && contaPed.parcelas.length === 2 && contaPed.pedido_id === pedSo.id && /PED-/.test(contaPed.descricao)
  ? pass(`conta do pedido: R$ 60,00 em 2x ("${contaPed.descricao}")`) : bad("conta do pedido", JSON.stringify(contaPed));
await rpcErr("o mesmo pedido não entra duas vezes", "lancar_conta_pagar", { pedido_id: pedSo.id, forma: "a_vista" }, /já está em contas a pagar/);
await rpcErr("login de pedidos não paga parcela", "pagar_parcela", { parcela_id: contaPed.parcelas[0].id }, /permissão/);
await expectErr("função interna de pagamento fechada para o app", "select deusede.pagar_parcela_interno($1::uuid, current_date)", /permission denied|permissão/, [contaPed.parcelas[0].id]);
await as(ADMIN);
(await rpc("obter_conta_pagar", { pedido_id: pedSo.id }))?.id === contaPed.id ? pass("acha a conta pelo pedido") : bad("conta pelo pedido");
await rpcOk("cancela o pedido", "mudar_status_pedido", { id: pedSo.id, status: "cancelado", motivo: "Fornecedor sem estoque" });
(await rpc("obter_conta_pagar", { id: contaPed.id }))?.status === "cancelada" ? pass("pedido cancelado cancela a conta dele") : bad("conta do pedido cancelado");
(await saldoCaixa()) === caixa ? pass("conta parcelada sem pagamento: caixa não muda") : bad("caixa após cancelar pedido");

// pedido à vista sai do caixa; cancelado, volta
const lotePv = await rpcOk("novo pedido de R$ 90,00", "gerar_pedidos", {
  lote_id: "88888888-8888-8888-8888-888888888888",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 3, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] });
const pedPv = lotePv.pedidos[0];
const contaPv = await rpcOk("pedido à vista", "lancar_conta_pagar", { pedido_id: pedPv.id, forma: "a_vista" });
caixa = Math.round((caixa - 90) * 100) / 100;
contaPv?.status === "paga" && num(contaPv.saldo_caixa) === caixa ? pass("pedido à vista: paga e sai do caixa (− 90,00)") : bad("pedido à vista", JSON.stringify([contaPv?.status, contaPv?.saldo_caixa]));
await rpcOk("cancela o pedido à vista", "mudar_status_pedido", { id: pedPv.id, status: "cancelado", motivo: "Pedido errado" });
caixa = Math.round((caixa + 90) * 100) / 100;
(await saldoCaixa()) === caixa ? pass("pedido à vista cancelado: o dinheiro volta para o caixa") : bad("estorno pedido à vista", await saldoCaixa());

// extrato
const ext = await rpcOk("extrato do caixa", "caixa", {});
num(ext?.saldo) === caixa && num(ext.movimentos[0]?.saldo_apos) === caixa ? pass("extrato: saldo após o último lançamento = saldo do caixa") : bad("extrato", JSON.stringify([ext?.saldo, ext?.movimentos?.[0]]));
ext?.movimentos.some((m) => m.origem === "vendas" && m.descricao === "Vendas do PDV" && m.quantidade >= 2) ? pass("vendas do PDV aparecem somadas por dia") : bad("vendas agrupadas");

// painel: lucro = vendas − custo do vendido
const pf = await rpcOk("painel financeiro", "painel_financeiro", {});
const lucroBanco = await one("select coalesce(sum(total - coalesce(custo_total, 0)), 0) l from deusede.vendas where status = 'concluida'");
num(pf?.lucro_total) === num(lucroBanco.l) && num(pf.saldo_caixa) === caixa
  ? pass(`lucro total = vendas − custo do vendido (R$ ${num(pf.lucro_total).toFixed(2)}); saldo do caixa no painel`) : bad("painel financeiro", JSON.stringify(pf));

// o caixa é um extrato: não se altera nem apaga
await asSuper();
await expectErr("lançamento do caixa não se altera (nem superusuário)", "update deusede.caixa_movimentos set valor = 1", /não podem ser alterados/);
await expectErr("conta a pagar não se apaga", "delete from deusede.contas_pagar", /não podem ser apagadas/);
await as(ADMIN);
await expectErr("app não grava direto no caixa", "insert into deusede.caixa_movimentos (origem, valor, descricao) values ('entrada_manual', 1, 'x')", /permission denied|row-level security/);
await as(LEITOR);
(await rpc("contas_pagar", {}))?.saldo_caixa !== undefined ? pass("perfil 'consulta' vê as contas") : bad("consulta vê contas");
await rpcErr("perfil 'consulta' não paga conta", "movimentar_caixa", { tipo: "entrada", valor: 1, descricao: "Teste" }, /permissão/);

// avisos do menu (bolinha vermelha)
await as(ADMIN);
await rpcOk("parcela vencida para o aviso", "lancar_conta_pagar", { descricao: "Conta vencida (aviso)", valor_total: 10, forma: "parcelado", parcelas: 1, primeiro_vencimento: "2025-01-10" });
const av = await rpcOk("avisos do menu", "avisos", {});
av && av.contas >= 1 && typeof av.pedidos === "number" && typeof av.estoque === "number" && typeof av.produtos === "number"
  ? pass(`avisos: contas ${av.contas}, pedidos ${av.pedidos}, recebimentos ${av.recebimentos}, estoque ${av.estoque}, cotações ${av.cotacoes}, produtos ${av.produtos}`)
  : bad("avisos", JSON.stringify(av));
await as(PEDIDOS);
const avP = await rpcOk("avisos do login de pedidos", "avisos", {});
avP && avP.contas === 0 && avP.estoque === 0 && typeof avP.pedidos === "number" ? pass("login de pedidos só recebe o aviso de pedidos") : bad("avisos pedidos", JSON.stringify(avP));

// entrada manual de estoque
await as(ADMIN);
const antesRefri = await saldoDe(refri.id);
const entr = await rpcOk("entrada manual: 2 fardos a R$ 30,00 o fardo", "registrar_movimento_estoque", {
  produto_id: refri.id, tipo: "entrada", quantidade: 2, unidade: "embalagem", custo: 30, motivo: "Compra no atacarejo" });
(await saldoDe(refri.id)) === antesRefri + 12 ? pass(`estoque sobe 12 unidades (${antesRefri} -> ${antesRefri + 12})`) : bad("entrada manual", await saldoDe(refri.id));
const movEntr = (await rpc("movimentos_estoque", { produto_id: refri.id })).find((m) => m.origem === "entrada_manual");
movEntr && num(movEntr.custo_unitario) === 5 ? pass("custo por unidade = 30 ÷ 6 = 5,00") : bad("custo entrada manual", JSON.stringify(movEntr));
entr && num(entr.ultimo_custo_unitario) === 5 ? pass("último custo do produto atualizado") : bad("último custo", entr?.ultimo_custo_unitario);
await rpcErr("entrada sem quantidade", "registrar_movimento_estoque", { produto_id: refri.id, tipo: "entrada" }, /quantidade/);
await as(PEDIDOS);
await rpcErr("login de pedidos não mexe no estoque", "registrar_movimento_estoque", { produto_id: refri.id, tipo: "entrada", quantidade: 1 }, /permissão/);
await asSuper();

console.log("\n28) Registros (logs) do que cada login faz");
await as(PEDIDOS);
await rpcErr("registrar sem itens", "registrar_atividade", {}, /Nada para registrar/);
const reg = await rpcOk("login de pedidos registra marcar/desmarcar", "registrar_atividade", { itens: [
  { area: "pedidos", acao: "marcou_produto", descricao: "Marcou Refrigerante Teste 2 L", detalhes: { produto_id: refri.id, quantidade: "1" } },
  { area: "pedidos", acao: "desmarcou_produto", descricao: "Desmarcou Refrigerante Teste 2 L", detalhes: { produto_id: refri.id }, momento: new Date(Date.now() - 60000).toISOString() },
  { area: "acesso", acao: "entrou", descricao: "Entrou no sistema", momento: "2000-01-01T00:00:00Z" },
] });
reg?.registrados === 3 ? pass("3 ações gravadas de uma vez") : bad("registrar", JSON.stringify(reg));
await rpcErr("login de pedidos não lê os registros", "listar_atividades", {}, /administrador ou comprador/);
const vistoPeloPedidos = await one("select count(*)::int n from deusede.atividades");
vistoPeloPedidos.n === 0 ? pass("login de pedidos não lê a tabela de registros (RLS)") : bad("RLS registros", vistoPeloPedidos.n);
await expectErr("app não grava direto na tabela de registros", "insert into deusede.atividades (area, acao, descricao) values ('x', 'y', 'z')", /permission denied|row-level security/);
await as(ADMIN);
const logs = await rpcOk("admin lê os registros", "listar_atividades", { usuario_id: PEDIDOS });
const doPed = logs?.registros ?? [];
doPed.some((r) => r.acao === "marcou_produto" && r.usuario_nome === "Pedidos" && r.papel === "pedidos" && r.detalhes.produto_id === refri.id)
  ? pass("registro guarda quem fez (nome e papel) e os detalhes") : bad("registro", JSON.stringify(doPed[0]));
doPed.some((r) => r.origem === "historico" && /Pedido PED-/.test(r.descricao))
  ? pass("junta o histórico dos pedidos do mesmo login") : bad("histórico junto", JSON.stringify(doPed.map((r) => r.descricao)));
const iMarc = doPed.findIndex((r) => r.acao === "marcou_produto");
const iDesm = doPed.findIndex((r) => r.acao === "desmarcou_produto");
iMarc >= 0 && iDesm > iMarc ? pass("ordem pela hora da ação (mais recente primeiro)") : bad("ordem", `${iMarc} ${iDesm}`);
const entrou = doPed.find((r) => r.acao === "entrou");
entrou && new Date(entrou.quando).getFullYear() >= 2026 ? pass("hora absurda do aparelho vira a hora do servidor") : bad("momento", entrou?.quando);
(await rpc("listar_atividades", { usuario_id: ADMIN, area: "acesso" })).registros.length === 0 ? pass("filtra por usuário e área") : bad("filtro");
await asSuper();
await expectErr("registro não se altera (nem superusuário)", "update deusede.atividades set descricao = 'x'", /não podem ser alterados/);

console.log("\n29) Preço de custo no cadastro do produto");
await as(ADMIN);
const comCusto = await rpcOk("produto novo com custo R$ 2,50/un e venda R$ 4,00", "salvar_produto", {
  nome: "Produto Custo Teste", categoria_id: catBebida, tipo_embalagem: "fardo", unidades_por_embalagem: 6, custo_referencia: 2.5, preco_venda: 4 });
num(comCusto?.custo_referencia) === 2.5 && num(comCusto.preco_venda) === 4 ? pass("guarda custo por unidade e preço de venda") : bad("custo novo", JSON.stringify(comCusto));
const soNome = await rpcOk("edita só o nome (sem mandar preços)", "salvar_produto", { id: comCusto.id, nome: "Produto Custo Teste 2", categoria_id: catBebida });
num(soNome?.custo_referencia) === 2.5 && num(soNome.preco_venda) === 4 && soNome.tipo_embalagem === "fardo"
  ? pass("campo que não veio continua como estava (custo e venda mantidos)") : bad("editar apagou", JSON.stringify(soNome));
const limpaVenda = await rpcOk("apaga só o preço de venda", "salvar_produto", { id: comCusto.id, nome: "Produto Custo Teste 2", categoria_id: catBebida, preco_venda: null });
limpaVenda?.preco_venda === null && num(limpaVenda.custo_referencia) === 2.5 ? pass("campo enviado vazio é apagado") : bad("apagar venda", JSON.stringify(limpaVenda));
await rpcErr("custo negativo", "salvar_produto", { id: comCusto.id, nome: "Produto Custo Teste 2", categoria_id: catBebida, custo_referencia: -1 }, /custo inválido/i);
const entCusto = await rpcOk("entrada manual sem custo", "registrar_movimento_estoque", { produto_id: comCusto.id, tipo: "entrada", quantidade: 1, unidade: "embalagem" });
num(entCusto?.ultimo_custo_unitario) === 2.5 ? pass("entrada sem custo usa o custo do cadastro (2,50/un)") : bad("custo da entrada", entCusto?.ultimo_custo_unitario);
await asSuper();

console.log("\n30) Entrada por nota guardada (rascunho na nuvem e lista colada)");
await as(ADMIN);
(await rpc("obter_rascunho", { chave: "entrada_nota" })) === null ? pass("sem rascunho: devolve vazio") : bad("rascunho inicial");
await rpcOk("guarda o rascunho da nota (item ainda sem quantidade)", "salvar_rascunho", {
  chave: "entrada_nota", dados: { numero_nota: "123", linhas: [{ produto_id: brahma.id, quantidade: "" }] } });
const rascN = await rpc("obter_rascunho", { chave: "entrada_nota" });
rascN?.dados?.numero_nota === "123" && rascN.dados.linhas.length === 1 && rascN.atualizado_em
  ? pass("lê o rascunho de volta, com a hora em que foi salvo") : bad("ler rascunho", JSON.stringify(rascN));
await rpc("salvar_rascunho", { chave: "entrada_nota", dados: { numero_nota: "456" } });
(await rpc("obter_rascunho", { chave: "entrada_nota" }))?.dados?.numero_nota === "456" ? pass("salvar de novo substitui") : bad("substituir rascunho");
await rpcErr("chave inválida", "salvar_rascunho", { chave: "X Y", dados: {} }, /Rascunho inválido/);
await rpcErr("dados que não são objeto", "salvar_rascunho", { chave: "entrada_nota", dados: [1] }, /Rascunho inválido/);
await as(LEITOR);
(await rpc("obter_rascunho", { chave: "entrada_nota" })) === null ? pass("outro login não vê o rascunho") : bad("rascunho vazou");
(await one("select count(*)::int n from deusede.rascunhos")).n === 0 ? pass("outro login não lê a tabela de rascunhos (RLS)") : bad("RLS rascunhos");
await expectErr("app não grava direto na tabela de rascunhos", `insert into deusede.rascunhos (usuario_id, chave, dados) values ('${LEITOR}', 'x', '{}')`, /permission denied|row-level security/);
await as("00000000-0000-0000-0000-0000000000ee");
await rpcErr("login sem perfil não guarda rascunho", "salvar_rascunho", { chave: "entrada_nota", dados: {} }, /não tem acesso/);
await as(ADMIN);
const chaveG = crypto.randomUUID();
const itensG = [{ produto_id: brahma.id, quantidade_embalagens: 2, preco_embalagem: 39.9 }];
const notaG = await rpcOk("dá entrada com a lista colada", "registrar_entrada_nota", {
  chave_idempotencia: chaveG, rascunho: "entrada_nota", lista_colada: "2 cx Cerveja Teste 39,90", itens: itensG });
notaG?.lista_colada === "2 cx Cerveja Teste 39,90" ? pass("a nota gravada guarda a lista colada") : bad("lista colada", JSON.stringify(notaG));
notaG && "criado_por_nome" in notaG && notaG.itens?.length === 1 ? pass("a nota devolve os itens e quem registrou") : bad("detalhe da nota");
(await rpc("obter_rascunho", { chave: "entrada_nota" })) === null ? pass("ao dar entrada, o rascunho é apagado") : bad("rascunho ficou");
await rpc("salvar_rascunho", { chave: "entrada_nota", dados: { chave_idempotencia: chaveG } });
const repetida = await rpc("registrar_entrada_nota", { chave_idempotencia: chaveG, rascunho: "entrada_nota", itens: itensG });
repetida?.id === notaG?.id ? pass("rascunho antigo confirmado de novo não duplica a nota") : bad("nota duplicada");
(await rpc("obter_rascunho", { chave: "entrada_nota" })) === null ? pass("e o rascunho que sobrou é apagado") : bad("rascunho repetido ficou");
await rpc("salvar_rascunho", { chave: "entrada_nota", dados: { x: 1 } });
await rpcErr("item sem quantidade: a nota é recusada", "registrar_entrada_nota", {
  chave_idempotencia: crypto.randomUUID(), rascunho: "entrada_nota", itens: [{ produto_id: brahma.id }] }, /Informe a quantidade/);
(await rpc("obter_rascunho", { chave: "entrada_nota" }))?.dados?.x === 1 ? pass("com erro, o rascunho continua guardado") : bad("rascunho perdido no erro");
(await rpc("apagar_rascunho", { chave: "entrada_nota" }))?.apagado === true ? pass("descarta o rascunho") : bad("apagar rascunho");
await asSuper();

console.log("\n31) Sem cotações e sem comparação de preços (0020)");
await asSuper();
await db.exec("update deusede.seguranca set areas = array['relatorios', 'cotacoes', 'comparacao', 'configuracoes']");
const contar31 = () => one(`select (select count(*) from deusede.historico_precos)::int hist,
  (select count(*) from deusede.historico_precos where origem = 'cotacao')::int hist_cot,
  (select count(*) from deusede.historico_precos where cotacao_item_id is not null)::int hist_ligado,
  (select count(*) from deusede.pedidos)::int ped, (select count(*) from deusede.pedidos where cotacao_id is not null)::int ped_cot,
  (select count(*) from deusede.pedido_itens where cotacao_item_id is not null)::int itens_cot,
  (select count(*) from deusede.eventos)::int ev, (select count(*) from deusede.eventos where entidade = 'cotacao')::int ev_cot,
  (select count(*) from deusede.fornecedor_produtos)::int fp, (select count(*) from deusede.estoque_movimentos)::int mov`);
const antes31 = await contar31();
const cotAntes = await one("select count(*)::int n from deusede.cotacoes");
cotAntes.n > 0 && antes31.ped_cot > 0 && antes31.itens_cot > 0 && antes31.hist_cot > 0 && antes31.ev_cot > 0
  ? pass(`antes: ${cotAntes.n} cotações, pedido ligado a cotação, ${antes31.hist_cot} preços vindos de cotação, histórico de cotação`)
  : bad("dados antes da 0020", JSON.stringify({ cot: cotAntes.n, ...antes31 }));
try { await db.exec(migracaoSemCotacoes); pass("a 0020 roda sobre um banco com cotações"); }
catch (e) { bad("aplicar 0020", `-> ${e.message} | ${e.where ?? ""}`); }
await db.exec("set search_path = deusede, public");
const regs = await one("select to_regclass('deusede.cotacoes') c, to_regclass('deusede.cotacao_itens') ci, to_regclass('deusede.vw_cotacoes') v, to_regclass('deusede.cotacoes_numero_seq') s");
!regs.c && !regs.ci && !regs.v && !regs.s ? pass("tabelas, view e numeração de cotação apagadas") : bad("sobrou cotação", JSON.stringify(regs));
const fnsCot = await one(`select count(*)::int n, string_agg(proname, ', ') nomes from pg_proc
  where pronamespace = 'deusede'::regnamespace and (proname ~* 'cotac|ofertas' or prosrc ~* 'deusede\\.cotac|ofertas_comparacao|formatar_numero\\(''COT''')`);
fnsCot.n === 0 ? pass("nenhuma função de cotação/comparação sobrou") : bad("funções com cotação", fnsCot.nomes);
const depois31 = await contar31();
depois31.hist === antes31.hist && depois31.hist_cot === antes31.hist_cot && depois31.hist_ligado === 0
  ? pass("histórico de preços mantido (os que vieram de cotação também), sem ligação com cotação") : bad("histórico", JSON.stringify(depois31));
depois31.ped === antes31.ped && depois31.ped_cot === 0 && depois31.itens_cot === 0
  ? pass("pedidos mantidos, sem ligação com cotação") : bad("pedidos", JSON.stringify(depois31));
depois31.ev === antes31.ev - antes31.ev_cot && depois31.ev_cot === 0 ? pass("só o histórico (eventos) das cotações saiu") : bad("eventos", JSON.stringify(depois31));
depois31.fp === antes31.fp && depois31.mov === antes31.mov ? pass("preços dos fornecedores e estoque intactos") : bad("cadastros", JSON.stringify(depois31));
// migrações seguintes (0021 em diante) sobre o mesmo banco, duas vezes
try {
  await db.exec(migracoesDepoisDaSemCotacoes);
  await db.exec(migracoesDepoisDaSemCotacoes);
  await db.exec("set search_path = deusede, public");
  pass("as migrações depois da 0020 rodam (e de novo) sobre este banco");
} catch (e) { bad("migrações depois da 0020", `-> ${e.message} | ${e.where ?? ""}`); }
await db.exec("set search_path = deusede, public");
// 0023 + 0025: nota (colada ou não) não vira compra avulsa sozinha
const av23 = await one(`select (select count(*) from deusede.pedidos where nota_entrada_id is not null)::int pedidos,
  (select count(*) from deusede.estoque_movimentos)::int mov`);
av23.pedidos === 0 && av23.mov === depois31.mov
  ? pass("notas não viram compra avulsa (Total comprado) sozinhas") : bad("pedidos avulsos automáticos", JSON.stringify(av23));
const areas31 = (await one("select areas from deusede.seguranca")).areas;
!areas31.includes("cotacoes") && !areas31.includes("comparacao") && areas31.includes("relatorios")
  ? pass("senha: áreas de cotação/comparação saem, as outras ficam") : bad("áreas", JSON.stringify(areas31));
await expectErr("evento de cotação não é mais aceito", "insert into deusede.eventos (entidade, entidade_id, acao) values ('cotacao', gen_random_uuid(), 'criada')", /check constraint/);

await as(ADMIN);
await rpcErr("tela de cotações não existe mais", "listar_cotacoes", {}, /does not exist/);
await rpcErr("comparação de preços não existe mais", "ofertas_comparacao", {}, /does not exist/);
const lote31 = await rpcOk("gera pedido sem cotação (item com cotação antiga é ignorado)", "gerar_pedidos", {
  lote_id: crypto.randomUUID(),
  itens: [{ fornecedor_id: fa.id, produto_id: brahma.id, cotacao_item_id: crypto.randomUUID(), quantidade_embalagens: 3, preco_embalagem: 40 }] });
const ped31 = lote31?.pedidos?.[0];
ped31 && num(ped31.valor_total) === 120 && !("cotacao_id" in (await rpc("obter_pedido", { id: ped31.id })))
  ? pass("pedido de 3 × 40,00 = 120,00; detalhe sem cotação") : bad("pedido sem cotação", JSON.stringify(ped31));
const obtC = await rpcOk("abre pedido que tinha cotação de origem", "obter_pedido", { id: pedC.id });
obtC && !("cotacao_numero" in obtC) && obtC.itens.length > 0 ? pass("pedido antigo abre normal, sem cotação") : bad("pedido antigo", JSON.stringify(Object.keys(obtC ?? {})));
const pain31 = await rpcOk("painel sem cotação", "painel", {});
pain31 && !("orcamentos_recebidos" in pain31) && "total_comprado" in pain31 ? pass("painel sem 'orçamentos'") : bad("painel", JSON.stringify(Object.keys(pain31 ?? {})));
const av31 = await rpcOk("avisos sem cotação", "avisos", {});
av31 && !("cotacoes" in av31) && "pedidos" in av31 ? pass("avisos (bolinha) sem cotações") : bad("avisos", JSON.stringify(av31));
const hist31 = await rpcOk("histórico de preços do produto", "historico_produto", { produto_id: brahma.id });
hist31?.some((h) => h.origem === "cotacao") && hist31.every((h) => !("cotacao_item_id" in h) && !("cotacao_id" in h))
  ? pass("histórico do produto mostra os preços que vieram de cotação, sem link") : bad("histórico produto", JSON.stringify(hist31?.[0]));
const mov31 = await rpcOk("movimentos do produto", "movimentos_produto", { id: brahma.id });
mov31 && !("cotacoes" in mov31) && mov31.pedidos.length > 0 ? pass("movimentos do produto: só pedidos") : bad("movimentos", JSON.stringify(Object.keys(mov31 ?? {})));
const res31 = await rpcOk("resumo do fornecedor", "resumo_fornecedor", { id: fc.id });
res31 && !("cotacoes" in res31) && res31.pedidos.length > 0 ? pass("resumo do fornecedor sem cotações") : bad("resumo fornecedor", JSON.stringify(Object.keys(res31 ?? {})));
const rel31 = await rpcOk("relatório de fornecedores", "relatorio_fornecedores", {});
rel31?.length > 0 && rel31.every((x) => !("cotacoes_recebidas" in x)) ? pass("relatório de fornecedores sem coluna de cotações") : bad("relatório", JSON.stringify(rel31?.[0]));
await rpcOk("registros (logs) abrem sem cotação", "listar_atividades", {});
const seg31 = await rpcOk("senha: salvar áreas", "salvar_seguranca", { pin_atual: "2468", areas: ["cotacoes", "comparacao", "relatorios"] });
seg31 && !seg31.areas.includes("cotacoes") && seg31.areas.includes("relatorios") ? pass("áreas de cotação não são mais aceitas") : bad("salvar áreas", JSON.stringify(seg31?.areas));
await asSuper();

// Modo de teste local: o banco do navegador estava na 0019, com cotação
// gravada; quando chega migração nova, ele reaplica TODAS (0001…) de novo.
const bancoLocal = new PGlite();
try {
  await bancoLocal.exec(SUPABASE_SIMULADO);
  await bancoLocal.exec(migration);
  await bancoLocal.exec(`
    insert into deusede.fornecedores (nome) values ('Fornecedor local');
    insert into deusede.produtos (nome, categoria_id) select 'Produto local', id from deusede.categorias order by nome limit 1;
    insert into deusede.cotacoes (fornecedor_id) select id from deusede.fornecedores where nome = 'Fornecedor local';
    insert into deusede.cotacao_itens (cotacao_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem, quantidade_embalagens, preco_embalagem)
      select c.id, p.id, p.nome, 'caixa', 12, 1, 10 from deusede.cotacoes c cross join deusede.produtos p where p.nome = 'Produto local';`);
  await bancoLocal.exec(todasAsMigracoes);
  await bancoLocal.exec(todasAsMigracoes);
  pass("modo local: banco na 0019 com cotação recebe todas as migrações de novo (2x)");
} catch (e) { bad("modo local", `-> ${e.message} | ${e.where ?? ""}`); }
const local31 = (await bancoLocal.query(`select to_regclass('deusede.cotacoes') c,
  (select count(*)::int from deusede.produtos where nome = 'Produto local') p`)).rows[0];
!local31.c && local31.p === 1 ? pass("modo local: cotações fora, produtos no lugar") : bad("modo local depois", JSON.stringify(local31));
await bancoLocal.close();
const bancoNovo = new PGlite();
try {
  await bancoNovo.exec(SUPABASE_SIMULADO);
  await bancoNovo.exec(todasAsMigracoes);
  await bancoNovo.exec(todasAsMigracoes);
  pass("banco novo: todas as migrações rodam do zero (2x)");
} catch (e) { bad("banco novo", `-> ${e.message} | ${e.where ?? ""}`); }
!(await bancoNovo.query("select to_regclass('deusede.cotacoes') c")).rows[0].c ? pass("banco novo não tem cotações") : bad("banco novo com cotações");
await bancoNovo.close();

console.log("\n32) Preço de compra da nota vira o preço de custo do produto (0021)");
await as(ADMIN);
const custoDe = async (id) => num((await one("select custo_referencia c from deusede.produtos where id = $1", [id]))?.c);
const semCusto = await rpcOk("produto sem preço de custo", "salvar_produto", {
  nome: "Produto Nota Custo", categoria_id: catBebida, tipo_embalagem: "fardo", unidades_por_embalagem: 6 });
await rpcOk("nota sem fornecedor: fardo de 6 a R$ 48,00", "registrar_entrada_nota", {
  data_entrada: "2026-03-10", itens: [{ produto_id: semCusto.id, quantidade_embalagens: 2, unidades_por_embalagem: 6, preco_embalagem: 48 }] });
(await custoDe(semCusto.id)) === 8 ? pass("preço de custo do cadastro = R$ 8,00/un") : bad("custo pela nota", await custoDe(semCusto.id));
await rpcOk("nota nova com preço maior (R$ 54,00)", "registrar_entrada_nota", {
  data_entrada: "2026-03-20", itens: [{ produto_id: semCusto.id, quantidade_embalagens: 1, unidades_por_embalagem: 6, preco_embalagem: 54 }] });
(await custoDe(semCusto.id)) === 9 ? pass("custo atualizado para R$ 9,00/un") : bad("custo atualizado", await custoDe(semCusto.id));
await rpcOk("nota com data antiga (R$ 30,00)", "registrar_entrada_nota", {
  data_entrada: "2026-01-05", itens: [{ produto_id: semCusto.id, quantidade_embalagens: 1, unidades_por_embalagem: 6, preco_embalagem: 30 }] });
(await custoDe(semCusto.id)) === 9 ? pass("nota antiga não sobrescreve o custo mais recente") : bad("nota antiga", await custoDe(semCusto.id));
await rpcOk("nota sem preço", "registrar_entrada_nota", {
  data_entrada: "2026-03-25", itens: [{ produto_id: semCusto.id, quantidade_embalagens: 1, unidades_por_embalagem: 6 }] });
(await custoDe(semCusto.id)) === 9 ? pass("nota sem preço não apaga o custo") : bad("nota sem preço", await custoDe(semCusto.id));
await asSuper();

console.log("\n33) Compra avulsa: opção de cada nota lançada (0025)");
await as(ADMIN);
const prodAv = await rpcOk("produto para a compra avulsa", "salvar_produto", {
  nome: "Produto Compra Avulsa", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12 });
const PERIODO_AV = { de: "2026-04-01", ate: "2026-04-30" };
const totalComprado = async () => num((await one("select coalesce(sum(valor_total), 0) t from deusede.pedidos_comprados($1::jsonb)", [JSON.stringify(PERIODO_AV)])).t);
const avulsosDa = async (id) => num((await one("select count(*) n from deusede.pedidos where nota_entrada_id = $1", [id])).n);
const movAntes = num((await one("select count(*) n from deusede.estoque_movimentos")).n);
const total0 = await totalComprado();
const notaAv = await rpcOk("registra nota colada (2 cx a R$ 60,00)", "registrar_entrada_nota", {
  data_entrada: "2026-04-10", lista_colada: "2 cx Produto Compra Avulsa R$ 60,00",
  itens: [{ produto_id: prodAv.id, quantidade_embalagens: 2, unidades_por_embalagem: 12, preco_embalagem: 60 }] });
notaAv?.compra_avulsa === null && (await avulsosDa(notaAv.id)) === 0 && (await totalComprado()) === total0
  ? pass("nota registrada NÃO entra sozinha no Total comprado") : bad("nota entrou sozinha", JSON.stringify(notaAv?.compra_avulsa));
const movDepoisNota = num((await one("select count(*) n from deusede.estoque_movimentos")).n);
movDepoisNota === movAntes + 1 ? pass("a nota deu entrada no estoque") : bad("estoque da nota", movDepoisNota - movAntes);

await as(LEITOR);
await rpcErr("perfil consulta não marca compra avulsa", "definir_compra_avulsa", { id: notaAv.id, avulsa: true }, /administrador ou comprador/);
await as(ADMIN);

const marcada = await rpcOk("marca Compra avulsa", "definir_compra_avulsa", { id: notaAv.id, avulsa: true });
num(marcada?.compra_avulsa?.valor_total) === 120 && /^PED-/.test(marcada?.compra_avulsa?.numero_formatado ?? "")
  ? pass(`compra avulsa ${marcada.compra_avulsa.numero_formatado} com o valor da nota (R$ 120,00)`) : bad("compra avulsa marcada", JSON.stringify(marcada?.compra_avulsa));
(await totalComprado()) === total0 + 120 ? pass("Total comprado do período sobe R$ 120,00") : bad("total comprado", await totalComprado());
num((await one("select count(*) n from deusede.estoque_movimentos")).n) === movDepoisNota
  ? pass("marcar não mexe no estoque") : bad("estoque mudou ao marcar");
const ped33 = await one("select status from deusede.pedidos where nota_entrada_id = $1", [notaAv.id]);
ped33?.status === "recebido" ? pass("pedido avulso fica como recebido") : bad("status do pedido avulso", ped33?.status);
const marcada2 = await rpcOk("marcar de novo", "definir_compra_avulsa", { id: notaAv.id, avulsa: true });
(await avulsosDa(notaAv.id)) === 1 && marcada2?.compra_avulsa?.pedido_id === marcada.compra_avulsa.pedido_id
  ? pass("marcar de novo não duplica") : bad("compra avulsa duplicada", await avulsosDa(notaAv.id));
const lista33 = (await rpc("listar_entradas_nota")).find((n) => n.id === notaAv.id);
lista33?.compra_avulsa === true ? pass("a lista de notas mostra a compra avulsa") : bad("lista sem compra avulsa", JSON.stringify(lista33));

// pelo app o RLS já não deixa apagar pedido; como superusuário, a trava é que segura
await asSuper();
await expectErr("trava: pedido comum continua sem poder ser excluído",
  "delete from deusede.pedidos where id = (select id from deusede.pedidos where nota_entrada_id is null limit 1)", /não podem ser excluídos/);
await expectErr("trava: pedido avulso também não se exclui direto (só pela opção)",
  `delete from deusede.pedidos where nota_entrada_id = '${notaAv.id}'`, /não podem ser excluídos/);
await expectErr("trava: item do pedido avulso não se apaga direto",
  `delete from deusede.pedido_itens where pedido_id = (select id from deusede.pedidos where nota_entrada_id = '${notaAv.id}')`, /não podem mais ser alterados/);
await as(ADMIN);

const desmarcada = await rpcOk("desmarca Compra avulsa", "definir_compra_avulsa", { id: notaAv.id, avulsa: false });
desmarcada?.compra_avulsa === null && (await avulsosDa(notaAv.id)) === 0
  ? pass("o pedido avulso sai") : bad("pedido avulso ficou", JSON.stringify(desmarcada?.compra_avulsa));
(await totalComprado()) === total0 ? pass("Total comprado volta ao que era") : bad("total depois de desmarcar", await totalComprado());
num((await one("select count(*) n from deusede.estoque_movimentos")).n) === movDepoisNota
  ? pass("desmarcar não mexe no estoque (a nota continua)") : bad("estoque mudou ao desmarcar");
(await one("select count(*)::int n from deusede.notas_entrada_itens where nota_id = $1", [notaAv.id])).n === 1
  ? pass("a nota e os itens dela continuam") : bad("nota perdeu itens");
(await one("select count(*)::int n from deusede.eventos where acao = 'compra_avulsa_removida' and entidade_id = $1", [marcada.compra_avulsa.pedido_id])).n === 1
  ? pass("fica o registro de que a compra avulsa foi desmarcada") : bad("sem evento de desmarcar");
await rpcOk("desmarcar o que já está desmarcado não dá erro", "definir_compra_avulsa", { id: notaAv.id, avulsa: false });

// nota digitada (sem lista colada) também pode ser compra avulsa
const notaDig = await rpcOk("nota digitada, sem lista colada", "registrar_entrada_nota", {
  data_entrada: "2026-04-12", itens: [{ produto_id: prodAv.id, quantidade_embalagens: 1, unidades_por_embalagem: 12, preco_embalagem: 55 }] });
const marcDig = await rpcOk("marca a nota digitada", "definir_compra_avulsa", { id: notaDig.id, avulsa: true });
num(marcDig?.compra_avulsa?.valor_total) === 55 ? pass("nota digitada vira compra avulsa de R$ 55,00") : bad("nota digitada", JSON.stringify(marcDig?.compra_avulsa));

// com conta a pagar lançada, a compra avulsa não sai
await rpcOk("lança conta a pagar da compra avulsa", "lancar_conta_pagar", { pedido_id: marcDig.compra_avulsa.pedido_id, forma: "a_vista", primeiro_vencimento: "2026-04-20" });
await rpcErr("com conta a pagar, não desmarca", "definir_compra_avulsa", { id: notaDig.id, avulsa: false }, /conta a pagar/);
(await avulsosDa(notaDig.id)) === 1 ? pass("a compra avulsa com conta continua") : bad("compra com conta saiu");
await asSuper();

console.log("\n34) Envio do que foi feito sem internet (0026)");
await as(ADMIN);
const prodOff = await rpcOk("produto para venda offline (R$ 5,00 a unidade)", "salvar_produto", {
  nome: "Produto Offline Teste", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 5 });
await rpcOk("entrada de 10 unidades", "registrar_movimento_estoque", { produto_id: prodOff.id, tipo: "entrada", quantidade: 10, custo: 2 });
const ontem = new Date(Date.now() - 26 * 3600e3); // ontem, mais ou menos a esta hora
const dataBR = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const envio = {
  chave: "77777777-7777-4777-8777-777777777777", funcao: "registrar_venda", feito_em: ontem.toISOString(),
  payload: { chave_idempotencia: "77777777-7777-4777-8777-777777777778", forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 3 }] },
};
const vOff = await rpcOk("venda feita ontem sem internet chega hoje", "executar_offline", envio);
num(vOff?.total) === 15 ? pass("venda offline de R$ 15,00 registrada") : bad("venda offline", JSON.stringify(vOff));
(await saldoDe(prodOff.id)) === 7 ? pass("baixa no estoque: 10 − 3 = 7") : bad("saldo offline", await saldoDe(prodOff.id));
const vRow = await one("select deusede.data_brasil(created_at)::text d from deusede.vendas where id = $1", [vOff?.id]);
vRow?.d === dataBR(ontem) ? pass(`venda fica com a data em que aconteceu (${vRow.d}), não a do envio`) : bad("data da venda", JSON.stringify(vRow));
const cxRow = await one("select data::text d from deusede.caixa_movimentos where venda_id = $1 and origem = 'venda'", [vOff?.id]);
cxRow?.d === dataBR(ontem) ? pass("entra no caixa do dia da venda") : bad("data no caixa", JSON.stringify(cxRow));
const emRow = await one("select data_movimento::text d from deusede.estoque_movimentos where origem = 'venda' and produto_id = $1", [prodOff?.id]);
emRow?.d === dataBR(ontem) ? pass("saída do estoque com a data da venda") : bad("data no estoque", JSON.stringify(emRow));
const vRep = await rpcOk("o mesmo envio chega de novo (internet caiu na resposta)", "executar_offline", envio);
vRep?.id === vOff?.id && (await saldoDe(prodOff.id)) === 7 ? pass("não grava duas vezes: mesma venda, saldo continua 7") : bad("envio repetido", JSON.stringify(vRep));
await rpcOk("venda normal (com internet) depois", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 1 }] });
const hojeRow = await one("select deusede.data_brasil(created_at)::text d from deusede.vendas order by numero desc limit 1");
hojeRow?.d === dataBR(new Date()) ? pass("fora do envio atrasado, a data continua a de hoje") : bad("data normal", JSON.stringify(hojeRow));
const velha = await rpcOk("envio com data de 40 dias atrás", "executar_offline", {
  chave: "77777777-7777-4777-8777-777777777779", funcao: "registrar_venda", feito_em: new Date(Date.now() - 40 * 864e5).toISOString(),
  payload: { forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 1 }] } });
const velhaRow = await one("select deusede.data_brasil(created_at)::text d from deusede.vendas where id = $1", [velha?.id]);
velhaRow?.d === dataBR(new Date()) ? pass("data muito antiga (mais de 15 dias) não é aceita: fica a de hoje") : bad("data velha", JSON.stringify(velhaRow));
// (até a 0085 o exemplo era "estoque insuficiente"; agora a venda sem estoque passa — seção 88)
await rpcErr("item sem quantidade na hora do envio: recusado, nada gravado", "executar_offline", {
  chave: "77777777-7777-4777-8777-77777777777a", funcao: "registrar_venda",
  payload: { forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 0 }] } }, /sem quantidade/);
(await one("select count(*)::int n from deusede.envios_offline where chave = '77777777-7777-4777-8777-77777777777a'")).n === 0
  ? pass("envio recusado não fica marcado como recebido (pode tentar de novo)") : bad("recusado marcado");
await rpcErr("só ações de gravação da lista", "executar_offline", { chave: "77777777-7777-4777-8777-77777777777b", funcao: "salvar_seguranca", payload: {} }, /não pode ser enviada/);
await rpcErr("nome de função inventado", "executar_offline", { chave: "77777777-7777-4777-8777-77777777777c", funcao: "produtos; drop table x", payload: {} }, /não pode ser enviada/);
await rpcErr("envio sem chave", "executar_offline", { funcao: "registrar_venda", payload: {} }, /sem chave/);
const outroEnvio = await rpcOk("outra ação offline: cadastro de categoria", "executar_offline", {
  chave: "77777777-7777-4777-8777-77777777777d", funcao: "salvar_categoria", payload: { nome: "Categoria Offline" } });
outroEnvio?.nome === "Categoria Offline" ? pass("cadastros também chegam pelo envio atrasado") : bad("categoria offline", JSON.stringify(outroEnvio));
await as(LEITOR);
await rpcErr("perfil 'consulta' continua sem poder vender, mesmo por envio atrasado", "executar_offline", {
  chave: "77777777-7777-4777-8777-77777777777e", funcao: "registrar_venda", payload: { forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 1 }] } }, /permissão/);
(await one("select count(*)::int n from deusede.envios_offline")).n === 0 ? pass("outro usuário não vê os envios do admin") : bad("envios visíveis a outro usuário");
await rpcErr("outro usuário não recebe a resposta de um envio do admin", "executar_offline", envio, /outro usuário|permissão/);
await asSuper();
const pend = await one("select count(*)::int n from deusede.envios_offline");
pend.n === 3 ? pass("3 envios recebidos guardados (o repetido não conta)") : bad("envios guardados", pend.n);

console.log("\n41) SENHAS POR PESSOA: 2 administradores e atendente (0035)");
await as(ADMIN);
const ops = await rpc("listar_operadores", {});
ops.length === 3 && ops[0].nome === "Matheus Luz" && ops[1].nome === "J. Heron" && ops[2].papel === "atendente"
  ? pass("Matheus Luz e J. Heron (admin) e Atendente") : bad("operadores", JSON.stringify(ops));
!JSON.stringify(ops).includes("pin_hash") ? pass("a lista não mostra as senhas") : bad("lista expõe senha");
const e1 = await rpc("entrar_operador", { pin: "1234" });
e1.ok && e1.operador.nome === "Matheus Luz" && e1.operador.papel === "admin" ? pass("1234 entra como Matheus Luz") : bad("1234", JSON.stringify(e1));
const e2 = await rpc("entrar_operador", { pin: "5678" });
e2.ok && e2.operador.nome === "J. Heron" ? pass("5678 entra como J. Heron") : bad("5678", JSON.stringify(e2));
const e3 = await rpc("entrar_operador", { pin: "1122" });
e3.ok && e3.operador.papel === "atendente" ? pass("1122 entra como atendente") : bad("1122", JSON.stringify(e3));
(await rpc("entrar_operador", { pin: "9999" })).ok === false ? pass("senha errada não entra") : bad("senha errada entrou");
(await rpc("verificar_senha", { pin: "1122" })).ok === false && (await rpc("verificar_senha", { pin: "5678" })).ok === true
  ? pass("área protegida: só senha de administrador libera") : bad("verificar_senha");
(await rpc("trocar_senha_operador", { pin_atual: "0000", pin_novo: "4321" }))?.erro === "Senha atual incorreta." ? pass("trocar com a senha atual errada é recusado") : bad("senha atual errada");
await rpcErr("não pode usar a senha de outra pessoa", "trocar_senha_operador", { pin_atual: "1234", pin_novo: "5678" }, /outra pessoa/);
await rpcErr("senha nova precisa de 4 números", "trocar_senha_operador", { pin_atual: "1234", pin_novo: "12" }, /4 números/);
const tr = await rpcOk("Matheus Luz troca a senha para 4321", "trocar_senha_operador", { pin_atual: "1234", pin_novo: "4321" });
tr?.operador?.pin_trocado === true ? pass("senha trocada") : bad("troca", JSON.stringify(tr));
(await rpc("entrar_operador", { pin: "1234" })).ok === false && (await rpc("entrar_operador", { pin: "4321" })).operador?.nome === "Matheus Luz"
  ? pass("a senha antiga não vale mais; a nova vale") : bad("senha nova");
await rpcErr("J. Heron não troca a senha do Matheus", "trocar_senha_operador", { operador_id: ops[0].id, pin_admin: "5678", pin_novo: "1111" }, /própria senha/);
(await rpc("trocar_senha_operador", { operador_id: ops[2].id, pin_admin: "1122", pin_novo: "3344" }))?.erro === "Senha do administrador incorreta." ? pass("atendente não autoriza troca") : bad("atendente autorizou troca");
await rpcOk("administrador troca a senha da atendente", "trocar_senha_operador", { operador_id: ops[2].id, pin_admin: "5678", pin_novo: "3344" });
(await rpc("entrar_operador", { pin: "3344" })).operador?.papel === "atendente" ? pass("atendente entra com a senha nova") : bad("senha atendente");
await rpcOk("registro com quem usava e quem autorizou", "registrar_atividade", { itens: [{ area: "produtos", acao: "salvar_produto", descricao: "Alterou o preço", operador: "Atendente", autorizado_por: "J. Heron" }] });
const regs40 = await rpc("listar_atividades", { operador: "J. Heron" });
regs40.registros.some((r) => r.acao === "salvar_produto" && r.operador === "Atendente" && r.autorizado_por === "J. Heron")
  && regs40.registros.some((r) => r.acao === "trocou_senha")
  ? pass("Registros mostram quem usava, quem autorizou e as trocas de senha") : bad("registros", JSON.stringify(regs40.registros.slice(0, 3)));
await as(LEITOR);
(await rpc("entrar_operador", { pin: "5678" })).ok ? pass("perfil consulta também usa as senhas (aparelho do balcão)") : bad("leitor");
await as(SEM_PERFIL);
await rpcErr("login sem perfil não confere senha", "entrar_operador", { pin: "5678" }, /acesso/);
await asSuper();
await expectErr("registro não se apaga", "delete from deusede.atividades", /não podem ser alterados/);

console.log("\n42) AVISOS ENTRE ADMINISTRADORES (0036)");
await as(ADMIN);
const av1 = await rpcOk("Matheus escreve um aviso urgente para o J. Heron", "salvar_recado", {
  autor: "Matheus Luz", para: "J. Heron", categoria: "compras", prioridade: "urgente", assunto: "Fornecedor de carvão mudou o preço", texto: "Agora é R$ 45 o saco.", prazo: "2026-12-01" });
av1?.numero && av1.lido_por?.includes("Matheus Luz") ? pass("aviso criado, já lido por quem escreveu") : bad("aviso", JSON.stringify(av1));
await rpcErr("atendente não escreve aviso", "salvar_recado", { autor: "Atendente", assunto: "Teste" }, /Só os administradores/);
await rpcErr("nome inventado não escreve aviso", "salvar_recado", { autor: "Fulano", assunto: "Teste" }, /Só os administradores/);
await rpcErr("aviso sem assunto", "salvar_recado", { autor: "J. Heron", assunto: "" }, /assunto/);
const nl1 = await rpc("recados_nao_lidos", { nome: "J. Heron" });
num(nl1.total) === 1 && num(nl1.urgentes) === 1 ? pass("J. Heron tem 1 aviso urgente não lido") : bad("não lidos", JSON.stringify(nl1));
num((await rpc("recados_nao_lidos", { nome: "Matheus Luz" })).total) === 0 ? pass("quem escreveu não conta como não lido") : bad("não lido do autor");
await rpcOk("J. Heron marca como lido", "marcar_recado", { id: av1.id, autor: "J. Heron", acao: "lido" });
num((await rpc("recados_nao_lidos", { nome: "J. Heron" })).total) === 0 ? pass("depois de ler, some da bolinha") : bad("leitura");
await rpcOk("J. Heron responde", "responder_recado", { id: av1.id, autor: "J. Heron", texto: "Ok, vou ajustar o custo do carvão." });
num((await rpc("recados_nao_lidos", { nome: "Matheus Luz" })).total) === 1 ? pass("a resposta volta como não lida para o Matheus") : bad("resposta não avisou");
const lista41 = await rpc("recados", {});
lista41[0]?.respostas?.length === 1 && lista41[0].respostas[0].autor === "J. Heron" ? pass("aviso traz as respostas") : bad("respostas", JSON.stringify(lista41[0]));
await rpcOk("um aviso normal para todos", "salvar_recado", { autor: "J. Heron", assunto: "Reunião sábado", prioridade: "normal" });
(await rpc("recados", {}))[0]?.prioridade === "urgente" ? pass("urgentes aparecem primeiro") : bad("ordem por prioridade");
await rpcOk("Matheus resolve o aviso", "marcar_recado", { id: av1.id, autor: "Matheus Luz", acao: "resolver" });
(await rpc("recados", {})).every((r) => r.id !== av1.id) && (await rpc("recados", { situacao: "resolvido" }))[0]?.resolvido_por === "Matheus Luz"
  ? pass("resolvido sai dos abertos e fica guardado com quem resolveu") : bad("resolver");
await rpcOk("reabre", "marcar_recado", { id: av1.id, autor: "J. Heron", acao: "reabrir" });
const inf = await rpcOk("informação no quadro", "salvar_informacao_adm", { autor: "Matheus Luz", categoria: "compras", assunto: "Contato do fornecedor de gelo", informacao: "(93) 99999-0000, entrega até 10h" });
const inf2 = await rpcOk("J. Heron atualiza a informação", "salvar_informacao_adm", { id: inf.id, autor: "J. Heron", categoria: "compras", assunto: "Contato do fornecedor de gelo", informacao: "(93) 99999-0000, entrega até 11h" });
inf2.atualizado_por === "J. Heron" && (await rpc("informacoes_adm", {})).length === 1 ? pass("quadro guarda quem atualizou por último") : bad("quadro", JSON.stringify(inf2));
await rpcOk("tira do quadro", "excluir_informacao_adm", { id: inf.id, autor: "Matheus Luz" });
await as(LEITOR);
await rpcErr("perfil consulta não lê os avisos", "recados", {}, /Só administrador/);
await asSuper();

console.log("\n43) COMPARAR PREÇOS: aba própria (0037)");
await as(ADMIN);
const cpCat = await rpcOk("categoria Bebidas", "cp_salvar_categoria", { nome: "Bebidas" });
await rpcErr("categoria repetida", "cp_salvar_categoria", { nome: " bebidas " }, /Já existe/);
const cpA = await rpcOk("fornecedor só com o nome", "cp_salvar_fornecedor", { nome: "Atacadão Teste" });
cpA?.nome === "Atacadão Teste" && cpA.cnpj === null ? pass("só o nome é obrigatório") : bad("fornecedor mínimo", JSON.stringify(cpA));
const cpB = await rpcOk("fornecedor completo", "cp_salvar_fornecedor", {
  nome: "Distribuidora B", cnpj: "12.345.678/0001-90", inscricao_estadual: "15.123.456-7", whatsapp: "(93) 99999-0000", cidade: "Uruará", uf: "pa",
  prazo_entrega_dias: 2, pedido_minimo: 300, formas_pagamento: ["boleto", "pix", "xx"], categorias: [cpCat.id] });
cpB?.cnpj === "12345678000190" && cpB.inscricao_estadual === "15.123.456-7" && cpB.uf === "PA" && cpB.formas_pagamento.length === 2 && cpB.categorias[0] === cpCat.id
  ? pass("CNPJ e WhatsApp só com números, UF em maiúscula, formas válidas e categoria") : bad("fornecedor completo", JSON.stringify(cpB));
await rpcErr("CNPJ curto", "cp_salvar_fornecedor", { nome: "X Ltda", cnpj: "123" }, /14 números/);
await rpcErr("CNPJ repetido", "cp_salvar_fornecedor", { nome: "Outra", cnpj: "12345678000190" }, /CNPJ/);
await rpcErr("sem nome", "cp_salvar_fornecedor", { nome: "" }, /nome/);
const cpP = await rpcOk("produto com categoria", "cp_salvar_produto", { nome: "Cerveja lata 350", categoria_id: cpCat.id });
await rpcOk("preços: A fardo 12 por R$ 36 e B caixa 15 por R$ 42", "cp_lancar_precos", { autor: "Matheus Luz", precos: [
  { fornecedor_id: cpA.id, produto_id: cpP.id, embalagem: "fardo", unidades: 12, preco: 36, data: "2026-11-01" },
  { fornecedor_id: cpB.id, produto_id: cpP.id, embalagem: "caixa", unidades: 15, preco: 42, data: "2026-11-01" },
  { fornecedor_id: cpA.id, produto_id: cpP.id, embalagem: "fardo", unidades: 12, preco: 39.6, data: "2026-11-10" } ] });
const cpD = await rpc("cp_dados", {});
const cpPa = cpD.precos.filter((x) => x.fornecedor_id === cpA.id);
cpPa.length === 2 && num(cpPa[0].preco_unitario) === 3.3 && num(cpD.precos.find((x) => x.fornecedor_id === cpB.id).preco_unitario) === 2.8
  ? pass("preço por unidade calculado (A R$ 3,30, B R$ 2,80) e histórico guardado") : bad("preços", JSON.stringify(cpD.precos));
await rpcErr("preço negativo", "cp_lancar_precos", { precos: [{ fornecedor_id: cpA.id, produto_id: cpP.id, preco: -1 }] }, /Preço inválido/);
await rpcOk("apaga a categoria (sai do fornecedor)", "cp_excluir_categoria", { id: cpCat.id });
(await rpc("cp_dados", {})).fornecedores.find((f) => f.id === cpB.id).categorias.length === 0 ? pass("categoria apagada sai do fornecedor") : bad("categoria no fornecedor");
await as(LEITOR);
await rpcErr("perfil consulta não usa a aba", "cp_dados", {}, /Só administrador/);
await asSuper();

console.log("\n44) SEGURANÇA (0038)");
await as(ADMIN);
(await one("select deusede.e_dono() d")).d === true ? pass("o dono (usuário mais antigo) é reconhecido") : bad("e_dono do admin");
await as(LEITOR);
(await one("select deusede.e_dono() d")).d === false ? pass("outro login não é o dono") : bad("leitor virou dono");
(await db.query("select * from public.calendars")).rows.length === 0 ? pass("outro login não lê mais os dados da Agenda") : bad("Agenda aberta para outro login");
await expectErr("outro login não grava na Agenda", "insert into public.calendars (nome) values ('x')", /row-level security|violates/);
await as(ADMIN);
(await db.query("select * from public.calendars")).rows.length >= 1 ? pass("o dono continua vendo a Agenda") : bad("dono perdeu a Agenda");
await as(null);
await expectErr("visitante sem login não cria solicitação", "insert into public.service_requests (descricao) values ('spam')", /permission denied/);
await expectErr("visitante sem login não confere senha", "select deusede.entrar_operador('{\"pin\":\"5678\"}')", /permission denied/);
// força bruta: 10 erros travam por 5 minutos
await as(OUTRO_ANTIGO);
await asSuper();
await db.exec(`insert into deusede.perfis (id, nome, papel) values ('${SEM_PERFIL}', 'Balcão teste', 'vendedor') on conflict (id) do nothing`);
await as(SEM_PERFIL);
let travou = false;
for (let i = 0; i < 12; i++) {
  try { await db.query(`select deusede.entrar_operador('{"pin":"${String(9000 + i)}"}')`); }
  catch (e) { if (/Muitas senhas erradas/.test(e.message)) { travou = i; break; } }
}
travou === 10 ? pass("depois de 10 senhas erradas, trava (a 11ª é recusada)") : bad("não travou", travou);
await rpcErr("travado, nem a senha certa entra", "entrar_operador", { pin: "5678" }, /Muitas senhas erradas/);
await asSuper();
await db.exec(`update deusede.senha_tentativas set bloqueado_ate = now() - interval '1 second' where usuario_id = '${SEM_PERFIL}'`);
await as(SEM_PERFIL);
(await rpc("entrar_operador", { pin: "5678" }))?.ok === true ? pass("passado o tempo, a senha certa entra e zera a contagem") : bad("não destravou");
await asSuper();
(await one(`select count(*)::int n from deusede.senha_tentativas where usuario_id = '${SEM_PERFIL}'`)).n === 0 ? pass("contagem zerada depois do acerto") : bad("contagem não zerou");
await as(SEM_PERFIL);
await expectErr("ninguém lê a tabela de tentativas pela internet", "select * from deusede.senha_tentativas", /permission denied/);
await asSuper();

console.log("\n47) CONSUMO PESSOAL: quem consumiu e relatório (0043)");
await as(ADMIN);
const cpGelo = await rpcOk("produto gelo (venda R$ 15)", "salvar_produto", { nome: "Gelo consumo teste", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 15 });
await rpcOk("entrada de 10 a R$ 8", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "entrada", quantidade: 10, custo: 8 });
await rpcOk("Matheus consome 2", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 2, motivo: "Consumo pessoal — Matheus Luz" });
await rpcOk("os dois consomem 1", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "Consumo pessoal — Matheus Luz e J. Heron" });
await rpcOk("perda não entra no relatório", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "Perda / avaria" });
const rel = await rpc("relatorio_consumo_pessoal", {});
const doGelo = rel.itens.filter((x) => x.produto === "Gelo consumo teste");
doGelo.length === 2 && doGelo.every((x) => num(x.custo_unitario) === 8 && num(x.preco_venda_unitario) === 15)
  ? pass("DEU SEDE!: só o consumo pessoal (sem a perda), custo da última entrada R$ 8 e venda R$ 15") : bad("itens DEU SEDE", JSON.stringify(doGelo));
num(doGelo.find((x) => /e J\. Heron/.test(x.motivo))?.quantidade) === 1 ? pass("guarda quem consumiu (os dois)") : bad("quem consumiu");
rel.itens.every((x) => x.origem === "deusede") ? pass("só o consumo da DEU SEDE! (o do Braseiro antigo saiu na 0078)") : bad("origem no consumo", JSON.stringify(rel.itens.map((x) => x.origem)));
await as(LEITOR);
await rpcErr("perfil consulta não vê o consumo pessoal", "relatorio_consumo_pessoal", {}, /Só administrador/);
await asSuper();

console.log("\n45) Inscrição Estadual da empresa (0039)");
await as(ADMIN);
const emp45 = await rpcOk("salva a inscrição estadual", "salvar_empresa", { nome: "DEU SEDE!", cnpj: "11222333000181", inscricao_estadual: " 15.123.456-7 " });
emp45?.inscricao_estadual === "15.123.456-7" ? pass("guarda sem espaços nas pontas") : bad("IE salva", emp45?.inscricao_estadual);
(await rpc("empresa"))?.inscricao_estadual === "15.123.456-7" ? pass("aparece ao ler os dados da empresa") : bad("IE na leitura");
(await rpcOk("tela antiga (sem o campo) não apaga a inscrição", "salvar_empresa", { nome: "DEU SEDE!", cnpj: "11222333000181" }))?.inscricao_estadual === "15.123.456-7"
  ? pass("inscrição continua lá") : bad("IE apagada por tela antiga");
(await rpcOk("aceita ISENTO", "salvar_empresa", { nome: "DEU SEDE!", inscricao_estadual: "isento" }))?.inscricao_estadual === "ISENTO" ? pass("ISENTO em maiúsculas") : bad("ISENTO");
(await rpcOk("campo vazio limpa", "salvar_empresa", { nome: "DEU SEDE!", inscricao_estadual: "" }))?.inscricao_estadual === null ? pass("vazio vira sem inscrição") : bad("IE vazia");
await rpcErr("mais de 20 caracteres é recusado", "salvar_empresa", { nome: "DEU SEDE!", inscricao_estadual: "1".repeat(21) }, /muito longa/);
await as(LEITOR);
await rpcErr("só o administrador altera", "salvar_empresa", { nome: "X", inscricao_estadual: "123" }, /administrador/);
await asSuper();

console.log("\n46) Editar os produtos de um pedido já feito (0040)");
await as(PEDIDOS);
const ped46 = (await rpcOk("login de pedidos faz um pedido (2 refri × 30)", "gerar_pedidos", {
  lote_id: "46464646-4646-4646-4646-464646464646",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 2, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] }))?.pedidos?.[0];
const conta46 = await rpcOk("pago à vista (R$ 60,00 sai do caixa)", "lancar_conta_pagar", { pedido_id: ped46.id, forma: "a_vista" });
await rpcOk("enviado ao fornecedor", "mudar_status_pedido", { id: ped46.id, status: "enviado" });
await as(ADMIN);
const caixa46 = await saldoCaixa();
await as(PEDIDOS);
let det46 = await rpc("obter_pedido", { id: ped46.id });
const itemRefri46 = det46.itens[0];
const ed1 = await rpcOk("acrescenta 3 cervejas × 40 e muda o refri para 1", "editar_itens_pedido", { id: ped46.id, itens: [
  { id: itemRefri46.id, quantidade_embalagens: 1, preco_embalagem: 30 },
  { produto_id: brahma.id, quantidade_embalagens: 3, preco_embalagem: 40 }] });
ed1?.mudou === true && num(ed1.total_antes) === 60 && num(ed1.total_depois) === 150 && ed1.pedido.itens.length === 2 && ed1.pedido.status === "enviado"
  ? pass("total 60,00 → 150,00; continua enviado") : bad("edição 1", JSON.stringify([ed1?.total_antes, ed1?.total_depois, ed1?.pedido?.status]));
ed1?.conta?.ajustada === true && ed1.conta.como === "repago_a_vista" && num(ed1.conta.diferenca) === 90
  ? pass("conta à vista refeita: a diferença (R$ 90,00) sai do caixa") : bad("conta após edição", JSON.stringify(ed1?.conta));
const ev46 = ed1?.pedido?.eventos?.find((e) => e.acao === "itens_alterados");
ev46 && /Entrou: 3 × Cerveja Teste/.test(ev46.detalhe) && /Refrigerante Teste 2 L: 2 → 1/.test(ev46.detalhe) && /R\$ 60,00 → R\$ 150,00/.test(ev46.detalhe)
  ? pass(`histórico: "${ev46.detalhe}"`) : bad("evento", ev46?.detalhe);
await as(ADMIN);
// 0050: contas a pagar não mexem no saldo do caixa (só o PDV)
(await saldoCaixa()) === caixa46 ? pass("caixa: pedido editado não mexe no saldo do caixa (0050)") : bad("caixa", [caixa46, await saldoCaixa()]);
const contas46 = await one("select count(*) filter (where status = 'cancelada')::int canceladas, count(*) filter (where status = 'paga')::int pagas, max(valor_total) filter (where status = 'paga') valor from contas_pagar where pedido_id = $1", [ped46.id]);
contas46.canceladas === 1 && contas46.pagas === 1 && num(contas46.valor) === 150 ? pass("conta antiga cancelada, nova paga com R$ 150,00") : bad("contas do pedido", JSON.stringify(contas46));
await as(PEDIDOS);
det46 = await rpc("obter_pedido", { id: ped46.id });
const itemCerv46 = det46.itens.find((i) => i.produto_id === brahma.id);
const ed2 = await rpcOk("tira o refri do pedido", "editar_itens_pedido", { id: ped46.id, itens: [{ id: itemCerv46.id, quantidade_embalagens: 3, preco_embalagem: 40 }] });
ed2?.pedido?.itens?.length === 1 && num(ed2.total_depois) === 120 && /Saiu: 1 × Refrigerante/.test(ed2.pedido.eventos.at(-1).detalhe)
  ? pass("refri saiu; total R$ 120,00") : bad("tirar item", JSON.stringify([ed2?.pedido?.itens?.length, ed2?.total_depois]));
await as(ADMIN);
(await saldoCaixa()) === caixa46 ? pass("tirou produto: saldo do caixa igual (0050)") : bad("caixa após tirar", await saldoCaixa());
await as(PEDIDOS);
const ed3 = await rpcOk("salvar sem mudar nada", "editar_itens_pedido", { id: ped46.id, itens: [{ id: itemCerv46.id, quantidade_embalagens: 3, preco_embalagem: 40 }] });
ed3?.mudou === false ? pass("nada mudou: não registra nem mexe na conta") : bad("sem mudança", ed3?.mudou);
await rpcErr("pedido sem produto é recusado", "editar_itens_pedido", { id: ped46.id, itens: [] }, /ao menos um produto/);
await rpcErr("produto repetido é recusado", "editar_itens_pedido", { id: ped46.id, itens: [
  { id: itemCerv46.id, quantidade_embalagens: 3 }, { produto_id: brahma.id, quantidade_embalagens: 1, preco_embalagem: 40 }] }, /já está no pedido/);
await rpcErr("quantidade zero é recusada", "editar_itens_pedido", { id: ped46.id, itens: [{ id: itemCerv46.id, quantidade_embalagens: 0 }] }, /quantidade/);
await rpcErr("item de outro pedido é recusado", "editar_itens_pedido", { id: ped46.id, itens: [{ id: itemRefri46.id, quantidade_embalagens: 1 }] }, /não é deste pedido/);
(await rpc("obter_pedido", { id: ped46.id })).itens.length === 1 ? pass("recusado não muda nada") : bad("erro mudou o pedido");
await expectErr("a trava continua para quem mexe direto nos itens", `update deusede.pedido_itens set quantidade_embalagens = 9 where id = '${itemCerv46.id}'`, /não podem mais ser alterados|permission|row-level/);
await as(LEITOR);
await rpcErr("perfil consulta não edita", "editar_itens_pedido", { id: ped46.id, itens: [{ id: itemCerv46.id, quantidade_embalagens: 5 }] }, /permissão/);
// parcelado sem nada pago: parcelas refeitas
await as(PEDIDOS);
const ped46b = (await rpc("gerar_pedidos", { lote_id: "46464646-4646-4646-4646-464646464647",
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 1, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] })).pedidos[0];
await rpc("lancar_conta_pagar", { pedido_id: ped46b.id, forma: "parcelado", parcelas: 3, primeiro_vencimento: "2030-02-10" });
const it46b = (await rpc("obter_pedido", { id: ped46b.id })).itens[0];
const ed4 = await rpcOk("parcelado em 3x sem pagamento: muda para 3 refri", "editar_itens_pedido", { id: ped46b.id, itens: [{ id: it46b.id, quantidade_embalagens: 3.5, preco_embalagem: 30 }] });
await as(ADMIN);
const parc46 = (await rpc("obter_conta_pagar", { pedido_id: ped46b.id }))?.parcelas?.map((x) => [num(x.valor), x.vencimento]);
ed4?.conta?.como === "parcelas_refeitas" && JSON.stringify(parc46) === JSON.stringify([[35, "2030-02-10"], [35, "2030-03-10"], [35, "2030-04-10"]])
  ? pass("parcelas refeitas: 3 × R$ 35,00 nas mesmas datas") : bad("parcelas", JSON.stringify([ed4?.conta, parc46]));
// parcelado com parcela paga: não muda sozinho
await rpc("pagar_parcela", { parcela_id: (await rpc("obter_conta_pagar", { pedido_id: ped46b.id })).parcelas[0].id });
const ed5 = await rpcOk("com parcela paga, edita mesmo assim", "editar_itens_pedido", { id: ped46b.id, itens: [{ id: it46b.id, quantidade_embalagens: 2, preco_embalagem: 30 }] });
ed5?.conta?.ajustada === false && /Contas a pagar/.test(ed5.conta.aviso) && num((await rpc("obter_conta_pagar", { pedido_id: ped46b.id })).valor_total) === 105
  ? pass("conta com parcela paga não muda; aviso para ajustar") : bad("conta com parcela paga", JSON.stringify(ed5?.conta));
// com recebimento: travado
await rpc("mudar_status_pedido", { id: ped46b.id, status: "enviado" });
(await rpc("registrar_recebimento", { pedido_id: ped46b.id, chave_idempotencia: "46464646-4646-4646-4646-46464646464a", itens: [{ pedido_item_id: it46b.id, quantidade_recebida: 1 }] }))?.status === "parcialmente_recebido"
  ? pass("recebeu 1 de 2 (parcial)") : bad("recebimento parcial");
await rpcErr("pedido com recebimento não muda mais", "editar_itens_pedido", { id: ped46b.id, itens: [{ id: it46b.id, quantidade_embalagens: 2 }] }, /já tem recebimento/);
await rpcErr("pedido cancelado não muda", "editar_itens_pedido", { id: pedSo.id, itens: [{ produto_id: refri.id, quantidade_embalagens: 1, preco_embalagem: 1 }] }, /cancelado/);
(await one("select deusede.texto_moeda(1234.5) t")).t === "R$ 1.234,50" ? pass("valores no histórico em reais (R$ 1.234,50)") : bad("texto_moeda");
await asSuper();

console.log("\n47) Nome do pedido (0041)");
await as(PEDIDOS);
const ren1 = await rpcOk("login de pedidos dá nome ao pedido", "renomear_pedido", { id: ped46.id, nome: "  Cervejas da semana  " });
ren1?.nome === "Cervejas da semana" && ren1.numero_formatado === det46.numero_formatado
  ? pass(`nome "Cervejas da semana"; o código continua ${ren1.numero_formatado}`) : bad("renomear", JSON.stringify([ren1?.nome, ren1?.numero_formatado]));
const evRen = ren1?.eventos?.find((e) => e.acao === "renomeado");
evRen && evRen.detalhe === "sem nome → “Cervejas da semana”" ? pass(`histórico: ${evRen.detalhe}`) : bad("evento renomeado", evRen?.detalhe);
(await rpc("listar_pedidos", { busca: "semana" }))?.some((x) => x.id === ped46.id) ? pass("a busca da lista acha pelo nome") : bad("busca pelo nome");
(await rpc("listar_pedidos", { busca: det46.numero_formatado }))?.[0]?.nome === "Cervejas da semana" ? pass("a lista traz o nome") : bad("nome na lista");
const ren2 = await rpcOk("mesmo nome de novo não registra outra vez", "renomear_pedido", { id: ped46.id, nome: "Cervejas da semana" });
ren2?.eventos?.filter((e) => e.acao === "renomeado").length === 1 ? pass("sem evento repetido") : bad("evento repetido");
await rpcErr("nome com mais de 80 letras é recusado", "renomear_pedido", { id: ped46.id, nome: "x".repeat(81) }, /muito longo/);
(await rpcOk("renomeia pedido cancelado", "renomear_pedido", { id: pedSo.id, nome: "Pedido desistido" }))?.nome === "Pedido desistido"
  ? pass("cancelado aceita só o nome") : bad("renomear cancelado");
await asSuper();
await expectErr("cancelado continua travado para o resto", `update deusede.pedidos set observacoes = 'x' where id = '${pedSo.id}'`, /não pode mais ser alterado/);
await expectErr("o código não muda", `update deusede.pedidos set numero = numero + 1000 where id = '${ped46.id}'`, /não podem ser alterados/);
await as(PEDIDOS);
(await rpc("renomear_pedido", { id: ped46.id, nome: "" }))?.nome === null ? pass("nome vazio: volta a ficar só com o código") : bad("limpar nome");
await as(LEITOR);
await rpcErr("perfil consulta não renomeia", "renomear_pedido", { id: ped46.id, nome: "X" }, /permissão/);
await as(ADMIN);
Array.isArray(await rpc("pedidos_comprados", {})) || (await one("select count(*)::int n from deusede.pedidos_comprados('{}')")).n >= 0
  ? pass("relatório de compras (pedidos_comprados) continua funcionando") : bad("pedidos_comprados");
await asSuper();

console.log("\n46) NOTA LIGA O PRODUTO AO FORNECEDOR (0042)");
await as(ADMIN);
const fAvis = await rpcOk("fornecedor AVISPARÁ teste", "salvar_fornecedor", { nome: "AVISPARÁ Teste" });
const pSem = await rpcOk("produto sem preço na nota", "salvar_produto", { nome: "Produto nota sem preço", categoria_id: catBebida, tipo_embalagem: "fardo", unidades_por_embalagem: 6 });
const pCom = await rpcOk("produto com preço na nota", "salvar_produto", { nome: "Produto nota com preço", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12 });
await rpcOk("nota com fornecedor, sem 'atualizar preços'", "registrar_entrada_nota", {
  fornecedor_id: fAvis.id, numero_nota: "777", atualizar_precos: false,
  itens: [{ produto_id: pSem.id, quantidade_embalagens: 2 }, { produto_id: pCom.id, quantidade_embalagens: 1, preco_embalagem: 48 }] });
await asSuper();
const vinc46 = (await db.query(`select produto_id, preco_atual from deusede.fornecedor_produtos where fornecedor_id = $1`, [fAvis.id])).rows;
vinc46.length === 2 ? pass("os 2 produtos da nota aparecem no fornecedor") : bad("vínculos", JSON.stringify(vinc46));
vinc46.find((v) => v.produto_id === pSem.id)?.preco_atual === null && num(vinc46.find((v) => v.produto_id === pCom.id)?.preco_atual) === 48
  ? pass("sem preço: ligado sem preço; com preço: vínculo novo leva o preço da nota") : bad("preços dos vínculos", JSON.stringify(vinc46));
await as(ADMIN);
await rpcOk("outra nota, preço 50, sem 'atualizar preços'", "registrar_entrada_nota", {
  fornecedor_id: fAvis.id, atualizar_precos: false, itens: [{ produto_id: pCom.id, quantidade_embalagens: 1, preco_embalagem: 50 }] });
await asSuper();
num((await one(`select preco_atual from deusede.fornecedor_produtos where fornecedor_id = $1 and produto_id = $2`, [fAvis.id, pCom.id])).preco_atual) === 48
  ? pass("sem a opção marcada, o preço do fornecedor não muda") : bad("preço mudou sem a opção");
// conserto das notas antigas: apaga o vínculo e roda a 0042 de novo
await db.exec(`delete from deusede.fornecedor_produtos where fornecedor_id = '${fAvis.id}'`);
await db.exec(readFileSync(new URL("0042_nota_vincula_fornecedor.sql", dir), "utf8"));
const vinc2 = (await db.query(`select produto_id, preco_atual from deusede.fornecedor_produtos where fornecedor_id = $1`, [fAvis.id])).rows;
vinc2.length === 2 && num(vinc2.find((v) => v.produto_id === pCom.id)?.preco_atual) === 50
  ? pass("notas já lançadas: os produtos voltam para o fornecedor (com o preço da nota mais recente)") : bad("conserto das notas antigas", JSON.stringify(vinc2));

console.log("\n48) CONTAS PESSOAIS do Matheus Luz (0044)");
await as(ADMIN);
// a senha do Matheus foi trocada para 4321 na seção 40
const PIN_ML = "4321";
const cpe0 = await rpc("cpe_dados", { pin: PIN_ML });
cpe0?.ok === true && cpe0.categorias.length >= 10 ? pass("Matheus abre as contas pessoais (com categorias iniciais)") : bad("abrir contas pessoais", JSON.stringify(cpe0).slice(0, 200));
(await rpc("cpe_dados", { pin: "5678" }))?.ok === false ? pass("com a senha do J. Heron, não abre") : bad("J. Heron abriu");
(await rpc("cpe_dados", { pin: "3344" }))?.ok === false ? pass("com a senha da atendente, não abre") : bad("atendente abriu");
const catLuz = cpe0.categorias.find((c) => c.nome === "Contas da casa");
const novoL = await rpcOk("conta de luz R$ 180, repetir 3 meses", "cpe_salvar_lancamento", {
  pin: PIN_ML, tipo: "saida", descricao: "Conta de luz", categoria_id: catLuz.id, valor: 180, vencimento: "2026-11-10", repetir_meses: 3 });
novoL?.criados === 3 ? pass("criou 3 contas (nov, dez, jan)") : bad("repetição", JSON.stringify(novoL));
await rpcOk("salário R$ 3000 recebido", "cpe_salvar_lancamento", { pin: PIN_ML, tipo: "entrada", descricao: "Retirada", valor: 3000, vencimento: "2026-11-05", pago: true });
const cpeNov = await rpc("cpe_dados", { pin: PIN_ML, de: "2026-11-01", ate: "2026-11-30" });
const luzNov = cpeNov.lancamentos.find((l) => l.descricao === "Conta de luz");
cpeNov.lancamentos.length === 2 && luzNov?.parcela === 1 && luzNov.total_parcelas === 3 ? pass("novembro: luz (1/3) e a retirada") : bad("novembro", JSON.stringify(cpeNov.lancamentos));
const pagoL = await rpcOk("marca a luz como paga (Pix)", "cpe_marcar_pago", { pin: PIN_ML, id: luzNov.id, pago: true, forma: "pix" });
pagoL?.lancamento?.pago === true && pagoL.lancamento.forma === "pix" && pagoL.lancamento.pago_em ? pass("paga, com a data e a forma") : bad("marcar pago", JSON.stringify(pagoL));
const cpeDez = await rpc("cpe_dados", { pin: PIN_ML, de: "2026-12-01", ate: "2026-12-31" });
const luzDez = cpeDez.lancamentos.find((l) => l.descricao === "Conta de luz");
const cpeExc = await rpcOk("apaga dezembro e os próximos", "cpe_excluir_lancamento", { pin: PIN_ML, id: luzDez.id, proximos: true });
cpeExc?.excluidos === 2 ? pass("apagou dezembro e janeiro, novembro (pago) fica") : bad("apagar próximos", JSON.stringify(cpeExc));
await rpcErr("valor zero é recusado", "cpe_salvar_lancamento", { pin: PIN_ML, tipo: "saida", descricao: "X", valor: 0, vencimento: "2026-11-10" }, /valor|descrição/);
await asSuper();
await as(ADMIN);
await expectErr("ninguém lê a tabela direto pela internet", "select * from deusede.cpe_lancamentos", /permission denied/);
await as(OUTRO_ANTIGO);
await rpcErr("outro login (não é o dono) não abre, nem com a senha certa", "cpe_dados", { pin: PIN_ML }, /login do dono|acesso/);
await as(SEM_PERFIL);
await asSuper();

console.log("\n55) NOME ATUAL DO PRODUTO NAS ENTRADAS POR NOTA (0051)");
await as(ADMIN);
const p55 = await rpcOk("produto", "salvar_produto", { nome: "Nome antigo 55", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 6 });
const n55 = await rpcOk("entrada por nota", "registrar_entrada_nota", { numero_nota: "5555", itens: [{ produto_id: p55.id, quantidade_embalagens: 1, preco_embalagem: 30 }] });
await rpcOk("renomeia o produto", "salvar_produto", { id: p55.id, nome: "Nome novo 55", categoria_id: catBebida });
const nid55 = n55?.id ?? n55?.nota?.id ?? n55?.nota_id;
const det55 = await rpcOk("abre a entrada", "obter_entrada_nota", { id: nid55 });
const it55 = det55?.itens?.find((i) => i.produto_id === p55.id);
it55?.produto_nome === "Nome novo 55" && it55?.nome_na_entrada === "Nome antigo 55" ? pass("a nota mostra o nome novo (e guarda o antigo)") : bad("nome na nota", JSON.stringify([nid55, it55]));
const est55 = (await rpc("estoque", {})).find((e) => e.produto_id === p55.id);
est55?.produto_nome === "Nome novo 55" ? pass("saldo do estoque com o nome novo") : bad("estoque", est55?.produto_nome);
const mov55 = (await rpc("movimentos_estoque", {})).find((m) => m.produto_id === p55.id);
mov55?.produto_nome === "Nome novo 55" ? pass("movimentações com o nome novo") : bad("movimentos", mov55?.produto_nome);

console.log("\n51) CONSUMO PESSOAL acha os lançamentos antigos (0047)");
await as(ADMIN);
await rpcOk("saída antiga: motivo digitado em 'Outro'", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "consumo pessoall do Matheus" });
await rpcOk("saída antiga: 'uso próprio'", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "Uso próprio" });
await rpcOk("saída 'Consumo interno'", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "Consumo interno" });
await rpcOk("saída de 3 meses atrás", "registrar_movimento_estoque", { produto_id: cpGelo.id, tipo: "saida", quantidade: 1, motivo: "Consumo pessoal — J. Heron", data: new Date(Date.now() - 95 * 864e5).toISOString().slice(0, 10) });
const r51 = await rpc("relatorio_consumo_pessoal", {});
const g51 = r51.itens.filter((x) => x.produto === "Gelo consumo teste");
g51.length === 4 ? pass("acha 'consumo pessoall' e 'uso próprio' digitados à mão (4 no mês)") : bad("antigos", JSON.stringify(g51.map((x) => x.motivo)));
!g51.some((x) => x.motivo === "Consumo interno") ? pass("'Consumo interno' fica de fora se não pedir") : bad("interno entrou");
const r51b = await rpc("relatorio_consumo_pessoal", { incluir_interno: true });
r51b.itens.filter((x) => x.produto === "Gelo consumo teste").length === 5 ? pass("com a opção, entra o 'Consumo interno'") : bad("incluir interno");
r51.antes >= 1 && r51.mais_antigo ? pass(`avisa o que ficou antes do período (${r51.antes}, desde ${r51.mais_antigo})`) : bad("antes", JSON.stringify({ antes: r51.antes, mais_antigo: r51.mais_antigo }));
const r51c = await rpc("relatorio_consumo_pessoal", { de: r51.mais_antigo });
r51c.itens.filter((x) => x.produto === "Gelo consumo teste").length === 5 && r51c.antes === 0 ? pass("vendo desde o mais antigo, aparece tudo") : bad("desde o mais antigo", r51c.antes);
await asSuper();

console.log("\n53) EXCLUIR PRODUTO DE VEZ (0049)");
await as(ADMIN);
const f53 = await rpcOk("fornecedor", "salvar_fornecedor", { nome: "Fornecedor exclusão 53" });
const p53 = await rpcOk("produto lançado por nota", "salvar_produto", { nome: "Produto para excluir 53", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 5 });
await rpcOk("entrada por nota com fornecedor e preço", "registrar_entrada_nota", { fornecedor_id: f53.id, numero_nota: "5353", atualizar_precos: true, itens: [{ produto_id: p53.id, quantidade_embalagens: 2, preco_embalagem: 40 }] });
await rpcOk("saída de 1", "registrar_movimento_estoque", { produto_id: p53.id, tipo: "saida", quantidade: 1, motivo: "Perda / avaria" });
const des53 = await rpcOk("o 'Excluir' antigo só desativa (tem histórico)", "excluir_produtos", { ids: [p53.id] });
des53?.inativados?.length === 1 ? pass("desativar continua funcionando") : bad("desativar", JSON.stringify(des53));
const exc53 = await rpcOk("excluir de vez (produto vendido junto na lista)", "excluir_produtos_de_vez", { ids: [p53.id, brahma.id] });
exc53?.excluidos?.includes("Produto para excluir 53") ? pass("o produto com nota, preço e saídas foi excluído de vez") : bad("excluir de vez", JSON.stringify(exc53));
exc53?.bloqueados?.some((b) => b.nome === brahma.nome && /vendido/.test(b.motivo)) ? pass("produto já vendido no PDV fica bloqueado, com o motivo") : bad("bloqueio venda", JSON.stringify(exc53?.bloqueados));
await asSuper();
const sobra53 = await one(`select
  (select count(*) from deusede.produtos where id = $1)::int p,
  (select count(*) from deusede.estoque_movimentos where produto_id = $1)::int m,
  (select count(*) from deusede.notas_entrada_itens where produto_id = $1)::int n,
  (select count(*) from deusede.historico_precos where produto_id = $1)::int h,
  (select count(*) from deusede.fornecedor_produtos where produto_id = $1)::int f`, [p53.id]);
sobra53.p + sobra53.m + sobra53.n + sobra53.h + sobra53.f === 0 ? pass("não sobra nada do produto (estoque, nota, preços, fornecedor)") : bad("sobrou", JSON.stringify(sobra53));
(await one("select count(*)::int n from deusede.produtos where id = $1", [brahma.id])).n === 1 ? pass("o vendido continua no cadastro") : bad("vendido sumiu");
await as(ADMIN);
await db.query("select set_config('deusede.excluindo_produto', 'on', false)");
await asSuper();
const antes53 = (await one("select count(*)::int n from deusede.estoque_movimentos where produto_id = $1", [brahma.id])).n;
await as(ADMIN);
await db.query("select set_config('deusede.excluindo_produto', 'on', false)");
try { await db.query("delete from deusede.estoque_movimentos where produto_id = $1", [brahma.id]); } catch { /* bloqueado */ }
await asSuper();
(await one("select count(*)::int n from deusede.estoque_movimentos where produto_id = $1", [brahma.id])).n === antes53 && antes53 > 0
  ? pass("histórico continua permanente para acesso direto (mesmo com o aviso ligado)") : bad("apagou histórico direto");
await as(ADMIN);
await as(LEITOR);
await rpcErr("perfil consulta não exclui", "excluir_produtos_de_vez", { ids: [brahma.id] }, /permissão/);
await asSuper();
await db.exec("reset role; select set_config('deusede.excluindo_produto', 'off', false);");

console.log("\n52) DOCUMENTOS (0048)");
await as(ADMIN);
const cam52 = "11111111-2222-3333-4444-555555555555/contrato.pdf";
const doc52 = await rpcOk("admin registra um documento", "documento_registrar", { nome: "Contrato do ponto", arquivo_nome: "contrato.pdf", caminho: cam52, tipo: "application/pdf", tamanho: 12345, enviado_por: "Matheus Luz" });
doc52?.nome === "Contrato do ponto" && !("usuario_id" in (doc52 ?? {})) ? pass("guardado com o nome") : bad("registrar", JSON.stringify(doc52));
const lst52 = await rpcOk("lista os documentos", "documentos_listar", {});
lst52?.some((d) => d.id === doc52?.id && d.enviado_por === "Matheus Luz") ? pass("aparece na lista, com quem enviou") : bad("lista");
await rpcErr("sem nome não", "documento_registrar", { nome: " ", arquivo_nome: "a.pdf", caminho: "11111111-2222-3333-4444-555555555556/a.pdf" }, /nome do documento/);
await rpcErr("arquivo de mais de 20 MB não", "documento_registrar", { nome: "Grande", arquivo_nome: "g.zip", caminho: "11111111-2222-3333-4444-555555555557/g.zip", tamanho: 30000000 }, /20 MB/);
await rpcErr("caminho estranho não", "documento_registrar", { nome: "X", arquivo_nome: "x", caminho: "../outro/x" }, /inválido/);
await as(LEITOR);
await rpcErr("perfil consulta não vê documentos", "documentos_listar", {}, /só para administrador/);
await rpcErr("perfil consulta não apaga", "documento_excluir", { id: doc52?.id }, /só para administrador/);
await expectErr("ninguém lê a tabela direto", "select * from deusede.documentos", /permission denied/);
await as(ADMIN);
const exc52 = await rpcOk("admin apaga", "documento_excluir", { id: doc52?.id });
exc52?.caminho === cam52 ? pass("devolve o caminho do arquivo para apagar") : bad("excluir", JSON.stringify(exc52));

console.log("\n56) DEVOLVER PEDIDO PARA CORREÇÃO NO RECEBIMENTO (0052)");
await as(ADMIN);
const mkPed56 = async (lote) => (await rpc("gerar_pedidos", { lote_id: lote,
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 2, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] })).pedidos[0];
const enviar56 = async (id) => {
  let st = (await rpc("obter_pedido", { id })).status;
  if (st === "em_elaboracao") { await rpc("mudar_status_pedido", { id, status: "aprovado" }); st = "aprovado"; }
  if (st === "aprovado") await rpc("mudar_status_pedido", { id, status: "enviado" });
};
const ped56 = await mkPed56("56565656-5656-5656-5656-565656565656");
await enviar56(ped56.id);
await rpcOk("conta à vista do pedido", "lancar_conta_pagar", { pedido_id: ped56.id, forma: "a_vista" });
await rpcErr("sem dizer o que corrigir não", "devolver_pedido_correcao", { id: ped56.id, motivo: "x" }, /corrigido/);
const dev56 = await rpcOk("devolve para correção", "devolver_pedido_correcao", { id: ped56.id, motivo: "Preço do refri veio diferente" });
const det56 = await rpc("obter_pedido", { id: ped56.id });
dev56?.status === "em_elaboracao" && det56.status === "em_elaboracao" ? pass("pedido volta para 'Em elaboração' (sai do recebimento)") : bad("status", det56.status);
det56.eventos?.some((e) => e.acao === "devolvido_correcao" && /Preço do refri/.test(e.detalhe)) ? pass("fica no histórico, com o motivo") : bad("evento", JSON.stringify(det56.eventos?.at(-1)));
await asSuper();
const ct56 = await one("select count(*) filter (where status = 'cancelada')::int canc, count(*) filter (where status <> 'cancelada')::int ativas from deusede.contas_pagar where pedido_id = $1", [ped56.id]);
ct56.canc === 1 && ct56.ativas === 0 ? pass("a conta a pagar do pedido é cancelada") : bad("conta", JSON.stringify(ct56));
await as(ADMIN);
await enviar56(ped56.id);
await rpcOk("corrigido e reenviado: entra de novo em contas a pagar", "lancar_conta_pagar", { pedido_id: ped56.id, forma: "a_vista" });
const ped56b = await mkPed56("56565656-5656-5656-5656-565656565657");
await enviar56(ped56b.id);
const it56b = (await rpc("obter_pedido", { id: ped56b.id })).itens[0];
await rpcOk("recebe parte do pedido", "registrar_recebimento", { pedido_id: ped56b.id, chave_idempotencia: "56565656-0000-0000-0000-000000000001",
  itens: [{ pedido_item_id: it56b.id, quantidade_recebida: 1, quantidade_danificada: 0 }] });
await rpcErr("com recebimento lançado não devolve", "devolver_pedido_correcao", { id: ped56b.id, motivo: "Tentando devolver" }, /recebimento|recebido/);
const ped56c = await mkPed56("56565656-5656-5656-5656-565656565658");
await enviar56(ped56c.id);
await db.query("select set_config('deusede.devolvendo_pedido', 'on', false)");
await rpcErr("o caminho normal não volta para elaboração (nem ligando o aviso)", "mudar_status_pedido", { id: ped56c.id, status: "em_elaboracao" }, /não permitida/);
await db.query("select set_config('deusede.devolvendo_pedido', 'off', false)");
await rpcOk("devolve outro", "devolver_pedido_correcao", { id: ped56c.id, motivo: "Fornecedor errado" });
const canc56 = await rpcOk("e cancela pelo pedido de compra", "mudar_status_pedido", { id: ped56c.id, status: "cancelado", motivo: "Não vamos mais comprar" });
(await rpc("obter_pedido", { id: ped56c.id })).status === "cancelado" ? pass("pedido devolvido pode ser cancelado") : bad("cancelar", JSON.stringify(canc56));
await as(LEITOR);
await rpcErr("perfil consulta não devolve", "devolver_pedido_correcao", { id: ped56.id, motivo: "Tentando devolver" }, /permissão|pedido/);

console.log("\n54) SALDO DO CAIXA: PDV + ENTRADAS/SAÍDAS EXTRAS DESDE 13/12; CONTAS A PAGAR FORA DO CAIXA (0050/0106)");
await as(ADMIN);
const cx54 = async () => num((await rpc("contas_pagar", {})).saldo_caixa);
await asSuper();
// um movimento manual antigo (antes de 13/12) não entra no saldo (0106)
await one("insert into deusede.caixa_movimentos (data, origem, valor, descricao, created_at) values ('2026-12-01', 'entrada_manual', 999, 'Troco antigo 54', timestamptz '2026-12-01 12:00:00-03') returning id");
const conta54 = num((await one("select coalesce(sum(valor), 0) - deusede.credito_a_receber() n from deusede.caixa_movimentos m where deusede.caixa_conta_no_saldo(m.origem, m.created_at)")).n);
const fora54 = (await one("select count(*)::int n from deusede.caixa_movimentos m where not deusede.caixa_conta_no_saldo(m.origem, m.created_at)")).n;
const regra54 = await one("select deusede.caixa_conta_no_saldo('entrada_manual', timestamptz '2026-12-12 23:59:00-03') antes, deusede.caixa_conta_no_saldo('entrada_manual', timestamptz '2026-12-13 00:00:00-03') depois, deusede.caixa_conta_no_saldo('pagamento_conta', now()) conta");
await as(ADMIN);
let s54 = await cx54();
Math.abs(s54 - conta54) < 0.005 && fora54 > 0 ? pass(`saldo = PDV + extras desde 13/12 (R$ ${s54.toFixed(2)}); pagamentos de contas e o troco antigo ficam fora`) : bad("saldo do caixa", JSON.stringify([s54, conta54, fora54]));
!regra54.antes && regra54.depois && !regra54.conta ? pass("regra: manual de 12/12 fora, de 13/12 dentro; pagamento de conta fora") : bad("regra 0106", JSON.stringify(regra54));
const p54 = await rpcOk("produto para vender", "salvar_produto", { nome: "Produto caixa 54", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
await rpcOk("entrada de 5", "registrar_movimento_estoque", { produto_id: p54.id, tipo: "entrada", quantidade: 5, custo: 4 });
const v54 = await rpcOk("venda no PDV de R$ 20,00", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p54.id, quantidade: 2 }] });
(await cx54()) === Math.round((s54 + 20) * 100) / 100 ? pass("venda do PDV entra no caixa") : bad("venda no caixa", await cx54());
s54 = await cx54();
const c54 = await rpcOk("conta à vista R$ 300,00", "lancar_conta_pagar", { descricao: "Internet 54", valor_total: 300, forma: "a_vista" });
c54?.status === "paga" && (await cx54()) === s54 ? pass("conta paga à vista não mexe no caixa") : bad("conta à vista no caixa", JSON.stringify([c54?.status, await cx54()]));
const c54b = await rpcOk("conta em 2 parcelas", "lancar_conta_pagar", { descricao: "Freezer 54", valor_total: 200, forma: "parcelado", parcelas: 2, primeiro_vencimento: "2026-12-10" });
const par54 = await rpcOk("paga a 1ª parcela", "pagar_parcela", { parcela_id: c54b.parcelas[0].id });
par54?.parcelas?.[0]?.status === "paga" && (await cx54()) === s54 ? pass("parcela paga não mexe no caixa (a conta fica paga)") : bad("parcela no caixa", await cx54());
await rpcOk("desfaz o pagamento", "estornar_parcela", { parcela_id: c54b.parcelas[0].id });
await rpcOk("cancela a conta à vista", "cancelar_conta_pagar", { id: c54.id, motivo: "Teste 54" });
(await cx54()) === s54 ? pass("desfazer pagamento e cancelar conta não mexem no caixa") : bad("estorno no caixa", await cx54());
await rpcOk("retirada manual", "movimentar_caixa", { tipo: "saida", valor: 50, descricao: "Retirada 54" });
(await cx54()) === Math.round((s54 - 50) * 100) / 100 ? pass("retirada manual de hoje sai do saldo do caixa (0106)") : bad("manual no caixa", await cx54());
await rpcOk("cancela a venda", "cancelar_venda", { id: v54.id, motivo: "Teste 54" });
(await cx54()) === Math.round((s54 - 50 - 20) * 100) / 100 ? pass("venda cancelada no PDV sai do caixa") : bad("cancelar venda", await cx54());
const ext54 = await rpcOk("extrato do caixa", "caixa", {});
const mov54 = ext54?.movimentos ?? [];
mov54.every((m) => ["vendas", "saida_pdv", "entrada_manual", "saida_manual"].includes(m.origem)) && mov54.some((m) => m.descricao === "Retirada 54") && !mov54.some((m) => m.descricao === "Troco antigo 54") && num(ext54.saldo) === (await cx54())
  ? pass("extrato do caixa: vendas, saídas do PDV e extras de hoje (sem o troco antigo)") : bad("extrato", JSON.stringify(mov54.slice(0, 3)));
await asSuper();

console.log("\n50) PRODUTO DE CONSUMO INTERNO (0046)");
await as(ADMIN);
const ci50 = await rpcOk("cadastra produto de consumo interno (mesmo mandando preço)", "salvar_produto", {
  nome: "Copo descartável 200 ml", categoria_id: catBebida, tipo_embalagem: "pack", unidades_por_embalagem: 100, consumo_interno: true, preco_venda: 1, custo_referencia: 0.08 });
ci50?.consumo_interno === true && ci50?.preco_venda === null ? pass("fica marcado e sem preço de venda") : bad("consumo interno", JSON.stringify(ci50));
await rpcOk("entrada no estoque normal", "registrar_entrada_nota", { itens: [{ produto_id: ci50?.id, quantidade_embalagens: 2, preco_embalagem: 8 }] });
const est50 = (await rpc("estoque", {})).find((e) => e.produto_id === ci50?.id);
num(est50?.saldo_unidades) === 200 ? pass("continua no estoque (200 unidades)") : bad("estoque do consumo interno", JSON.stringify(est50));
const normal50 = await rpcOk("produto normal com preço", "salvar_produto", { nome: "Produto normal 50", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 5, preco_venda_embalagem: 55 });
const alt50 = await rpcOk("marca vários como consumo interno", "definir_consumo_interno", { ids: [normal50?.id, ci50?.id], consumo_interno: true });
alt50?.alterados === 1 ? pass("só muda o que estava diferente") : bad("alterados", JSON.stringify(alt50));
await asSuper();
const n50 = await one("select consumo_interno, preco_venda, preco_venda_embalagem from deusede.produtos where id = $1", [normal50?.id]);
n50.consumo_interno && n50.preco_venda === null && n50.preco_venda_embalagem === null ? pass("ao virar consumo interno, perde o preço de venda") : bad("preço não saiu", JSON.stringify(n50));
await as(ADMIN);
await rpcOk("tenta pôr preço num de consumo interno", "salvar_produto", { id: normal50?.id, nome: "Produto normal 50", categoria_id: catBebida, preco_venda: 9 });
(await asSuper(), (await one("select preco_venda from deusede.produtos where id = $1", [normal50?.id])).preco_venda === null) ? pass("o banco não deixa consumo interno ter preço") : bad("ganhou preço");
await as(ADMIN);
const pdv50 = await rpcOk("lista do PDV", "pdv_produtos", {});
!pdv50?.some((x) => x.produto_id === ci50?.id || x.produto_id === normal50?.id) ? pass("consumo interno não aparece no PDV") : bad("consumo interno no PDV");
await rpcOk("volta a ser produto de venda", "definir_consumo_interno", { ids: [normal50?.id], consumo_interno: false });
const v50 = await rpcOk("agora aceita preço", "salvar_produto", { id: normal50?.id, nome: "Produto normal 50", categoria_id: catBebida, preco_venda: 6 });
num(v50?.preco_venda) === 6 && v50?.consumo_interno === false ? pass("produto de venda de novo, com preço") : bad("voltar", JSON.stringify(v50));
await as(LEITOR);
await rpcErr("leitor não marca consumo interno", "definir_consumo_interno", { ids: [normal50?.id] }, /permissão/);
await as(ADMIN);

console.log("\n57) PDV: ITEM 'OUTRO' E PAGAMENTO DIVIDIDO (0053)");
await as(ADMIN);
const p57 = await rpcOk("produto com estoque", "salvar_produto", { nome: "Produto PDV 57", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 4 });
await rpcOk("entrada de 10", "registrar_movimento_estoque", { produto_id: p57.id, tipo: "entrada", quantidade: 10, custo: 2 });
await asSuper();
const movAntes57 = (await one("select count(*)::int n from deusede.estoque_movimentos")).n;
await as(ADMIN);
const v57 = await rpcOk("venda: 1 produto (R$ 4) + 'Outro' (gelo avulso R$ 6, custo 3) = R$ 10, dividido 4 dinheiro + 3 PIX + 3 débito", "registrar_venda", {
  itens: [{ produto_id: p57.id, quantidade: 1 }, { descricao: "Gelo avulso", quantidade: 1, preco_unitario: 6, custo_unitario: 3 }],
  pagamentos: [{ forma: "dinheiro", valor: 4 }, { forma: "pix", valor: 3 }, { forma: "debito", valor: 3 }], valor_recebido: 5 });
num(v57?.total) === 10 && v57?.forma_pagamento === "misto" && v57?.pagamentos?.length === 3 ? pass("total R$ 10, forma 'misto' com as 3 partes") : bad("venda dividida", JSON.stringify([v57?.total, v57?.forma_pagamento, v57?.pagamentos]));
num(v57?.troco) === 1 ? pass("troco sobre a parte em dinheiro (recebeu 5 de 4 = R$ 1)") : bad("troco", v57?.troco);
const outro57 = v57?.itens?.find((i) => i.produto_nome === "Gelo avulso");
outro57 && outro57.produto_id === null ? pass("item 'Outro' na venda, sem produto cadastrado") : bad("item outro", JSON.stringify(outro57));
num(v57?.custo_total) === 5 ? pass("custo da venda: 2 do produto + 3 do 'Outro'") : bad("custo", v57?.custo_total);
await asSuper();
(await one("select count(*)::int n from deusede.estoque_movimentos")).n === movAntes57 + 1 ? pass("só o produto cadastrado baixou o estoque") : bad("estoque");
await as(ADMIN);
await rpcErr("partes que não somam o total", "registrar_venda", { itens: [{ produto_id: p57.id, quantidade: 1 }], pagamentos: [{ forma: "pix", valor: 1 }, { forma: "debito", valor: 1 }] }, /somam/);
await rpcErr("'Outro' sem descrição", "registrar_venda", { itens: [{ quantidade: 1, preco_unitario: 5 }], forma_pagamento: "pix" }, /Outro/);
const v57b = await rpcOk("só um 'Outro', pago no PIX (sem dividir)", "registrar_venda", { itens: [{ descricao: "Taxa de entrega", quantidade: 1, preco_unitario: 5 }], forma_pagamento: "pix" });
v57b?.forma_pagamento === "pix" && v57b?.pagamentos === null ? pass("venda normal continua igual") : bad("venda simples", JSON.stringify([v57b?.forma_pagamento, v57b?.pagamentos]));
const res57 = await rpc("resumo_vendas", {});
num(res57.por_forma?.dinheiro) >= 4 && num(res57.por_forma?.debito) >= 3 && !("misto" in (res57.por_forma ?? {})) ? pass("resumo por forma soma cada parte (sem 'misto')") : bad("resumo", JSON.stringify(res57.por_forma));
// corrigir o pagamento de uma venda dividida (0046_alterar_pagamento_venda + 0053): vira uma forma só
const v57c = await rpcOk("venda dividida R$ 10 (5 PIX + 5 crédito)", "registrar_venda", {
  itens: [{ descricao: "Avulso 57c", quantidade: 1, preco_unitario: 10 }], pagamentos: [{ forma: "pix", valor: 5 }, { forma: "credito", valor: 5 }] });
const credAntes57 = num(res57.por_forma?.credito ?? 0);
const alt57 = await rpcOk("corrige o pagamento para dinheiro", "alterar_pagamento_venda", { id: v57c.id, forma_pagamento: "dinheiro" });
alt57?.forma_pagamento === "dinheiro" && alt57?.pagamentos === null ? pass("venda dividida corrigida: uma forma só, sem as partes") : bad("corrigir dividida", JSON.stringify([alt57?.forma_pagamento, alt57?.pagamentos]));
alt57?.alteracoes_pagamento?.[0]?.de === "misto" && alt57.alteracoes_pagamento[0].partes?.length === 2 ? pass("histórico guarda as partes antigas") : bad("histórico", JSON.stringify(alt57?.alteracoes_pagamento));
const res57c = await rpc("resumo_vendas", {});
num(res57c.por_forma?.credito ?? 0) === credAntes57 ? pass("resumo não conta mais as partes antigas") : bad("resumo depois de corrigir", JSON.stringify(res57c.por_forma));
await rpcOk("cancela a venda dividida", "cancelar_venda", { id: v57.id, motivo: "Teste 57 cancelamento" });
await asSuper();
(await one("select count(*)::int n from deusede.estoque_movimentos")).n === movAntes57 + 2 ? pass("cancelar devolve só o produto ao estoque") : bad("cancelar estoque");

console.log("\n58) CIGARRO: CARTEIRA C/ 20, VENDE FECHADA OU SOLTO (0054)");
await as(ADMIN);
const cig = await rpcOk("cadastra cigarro: carteira c/ 20, R$ 1,00 o solto e R$ 15,00 a carteira", "salvar_produto", {
  nome: "Cigarro Teste", categoria_id: catBebida, tipo_embalagem: "carteira", unidades_por_embalagem: 20, preco_venda: 1, preco_venda_embalagem: 15 });
cig?.tipo_embalagem === "carteira" ? pass("embalagem 'carteira' aceita") : bad("carteira", JSON.stringify(cig));
await rpcOk("entram 2 carteiras (40 cigarros)", "registrar_movimento_estoque", { produto_id: cig.id, tipo: "entrada", quantidade: 40, custo: 0.6 });
const vc1 = await rpcOk("vende 1 carteira fechada", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: cig.id, unidade_venda: "embalagem", quantidade: 1 }] });
const vc2 = await rpcOk("vende 3 cigarros soltos", "registrar_venda", { forma_pagamento: "dinheiro", itens: [{ produto_id: cig.id, unidade_venda: "unidade", quantidade: 3 }] });
num(vc1?.total) === 15 && num(vc2?.total) === 3 ? pass("carteira R$ 15,00; 3 soltos R$ 3,00") : bad("preços", JSON.stringify([vc1?.total, vc2?.total]));
const sc = (await rpc("estoque", {})).find((e) => e.produto_id === cig.id);
num(sc?.saldo_unidades) === 17 ? pass("sobram 17 cigarros (40 − 20 − 3)") : bad("saldo cigarro", sc?.saldo_unidades);
await asSuper();

console.log("\n59) CONFERIR O QUE A NOTA LANÇOU NO ESTOQUE (0055)");
await as(ADMIN);
const p59 = await rpcOk("produto caixa c/ 12", "salvar_produto", { nome: "Produto nota 59", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12 });
const n59 = await rpcOk("nota com 3 caixas", "registrar_entrada_nota", { numero_nota: "5959", itens: [{ produto_id: p59.id, quantidade_embalagens: 3, preco_embalagem: 24 }] });
const d59 = await rpc("obter_entrada_nota", { id: n59.id ?? n59.nota?.id });
const i59 = d59.itens.find((i) => i.produto_id === p59.id);
num(i59?.no_estoque) === 36 && num(i59?.saldo_atual) === 36 ? pass("a nota mostra 36 un lançadas no estoque e o saldo de hoje (36)") : bad("conferência", JSON.stringify(i59));
await asSuper();

console.log("\n61) JUNTAR PRODUTO REPETIDO NO ORIGINAL (0057)");
await as(ADMIN);
const orig61 = await rpcOk("produto original (sem estoque)", "salvar_produto", { nome: "Cerveja Skol Lata 350 ml 61", categoria_id: catBebida, tipo_embalagem: "pack", unidades_por_embalagem: 12, preco_venda: 4 });
const rep61 = await rpcOk("repetido criado pela nota", "salvar_produto", { nome: "CERV SKOL LT 350ML 61", codigo: "7890000006161", categoria_id: catBebida, tipo_embalagem: "pack", unidades_por_embalagem: 12 });
const f61 = await rpcOk("fornecedor", "salvar_fornecedor", { nome: "Fornecedor 61" });
await rpcOk("nota 0007 entra no repetido (2 packs a R$ 36)", "registrar_entrada_nota", { fornecedor_id: f61.id, numero_nota: "0007", itens: [{ produto_id: rep61.id, quantidade_embalagens: 2, preco_embalagem: 36 }] });
await rpcOk("vende 1 do repetido", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: rep61.id, quantidade: 1, preco_unitario: 4 }] });
let s61 = (await rpc("estoque", {})).find((e) => e.produto_id === orig61.id);
num(s61?.saldo_unidades) === 0 ? pass("antes: o original aparece sem estoque (a nota foi para o repetido)") : bad("antes", s61?.saldo_unidades);
const j61 = await rpcOk("junta o repetido no original", "juntar_produtos", { origem_id: rep61.id, destino_id: orig61.id });
j61?.movimentos === 2 && j61?.notas === 1 && j61?.vendas === 1 ? pass("levou 2 movimentos, 1 item de nota e 1 de venda") : bad("juntar", JSON.stringify(j61));
s61 = (await rpc("estoque", {})).find((e) => e.produto_id === orig61.id);
num(s61?.saldo_unidades) === 23 ? pass("depois: o original tem 23 un (24 da nota − 1 vendido)") : bad("saldo depois", s61?.saldo_unidades);
await asSuper();
const r61 = await one(`select (select count(*) from deusede.produtos where id = $1)::int existe,
  (select codigo from deusede.produtos where id = $2) codigo,
  (select preco_atual from deusede.fornecedor_produtos where produto_id = $2 and fornecedor_id = $3) preco`, [rep61.id, orig61.id, f61.id]);
r61.existe === 0 && r61.codigo && num(r61.preco) === 36 ? pass("repetido apagado; original ficou com o próprio código e ganhou o preço do fornecedor") : bad("depois", JSON.stringify(r61));
await as(ADMIN);
await asSuper();
await db.query("select set_config('deusede.juntando_produtos', '1', false)");
await expectErr("histórico continua permanente fora da função (mesmo ligando o aviso)", "update deusede.estoque_movimentos set quantidade_unidades = 1 where produto_id = '" + orig61.id + "'", /permanentes/);
await db.query("select set_config('deusede.juntando_produtos', '', false)");
// pedido com os dois na mesma embalagem: avisa (em vez de erro de chave repetida)
await as(ADMIN);
const a61 =await rpcOk("outro repetido", "salvar_produto", { nome: "CERV SKOL LT 350ML 61b", categoria_id: catBebida, tipo_embalagem: "pack", unidades_por_embalagem: 12 });
await asSuper();
const ped61 = (await one("insert into deusede.pedidos (fornecedor_id, fornecedor_nome) values ($1, 'Fornecedor 61') returning id", [f61.id])).id;
for (const [prod, nome] of [[orig61.id, "orig"], [a61.id, "rep"]])
  await db.query("insert into deusede.pedido_itens (pedido_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem, quantidade_embalagens, preco_embalagem) values ($1, $2, $3, 'pack', 12, 1, 36)", [ped61, prod, nome]);
await as(ADMIN);
await rpcErr("pedido com os dois na mesma embalagem: avisa antes de juntar", "juntar_produtos", { origem_id: a61.id, destino_id: orig61.id }, /mesma embalagem/);
await rpcErr("não junta o produto com ele mesmo", "juntar_produtos", { origem_id: orig61.id, destino_id: orig61.id }, /diferentes/);
await as(LEITOR);
await rpcErr("perfil consulta não junta", "juntar_produtos", { origem_id: orig61.id, destino_id: brahma.id }, /permissão/);
await asSuper();

console.log("\n60) PREÇO NO FORNECEDOR VINDO DAS NOTAS (0056)");
await asSuper();
const f60 = (await one("insert into deusede.fornecedores (nome) values ('Fornecedor 60') returning id")).id;
const p60 = (await one("select id from deusede.produtos where ativo limit 1")).id;
const u60 = (await one("select unidades_por_embalagem u from deusede.produtos where id = $1", [p60])).u;
await db.query("insert into deusede.fornecedor_produtos (fornecedor_id, produto_id, tipo_embalagem, unidades_por_embalagem, preco_origem) values ($1, $2, 'caixa', $3, 'manual')", [f60, p60, u60]);
const n60 = (await one("insert into deusede.notas_entrada (fornecedor_id, fornecedor_nome, numero_nota) values ($1, 'Fornecedor 60', '6060') returning id", [f60])).id;
await db.query("insert into deusede.notas_entrada_itens (nota_id, produto_id, produto_nome, tipo_embalagem, unidades_por_embalagem, quantidade_embalagens, preco_embalagem) values ($1, $2, 'x', 'caixa', $3, 1, 48)", [n60, p60, u60]);
await db.exec(readFileSync(new URL("0056_preco_fornecedor_das_notas.sql", dir), "utf8"));
num((await one("select preco_atual from deusede.fornecedor_produtos where fornecedor_id = $1 and produto_id = $2", [f60, p60])).preco_atual) === 48
  ? pass("vínculo sem preço ganha o preço da última nota do fornecedor") : bad("preço da nota no vínculo");

console.log("\n62) EXCLUIR ENTRADA POR NOTA E OS PRODUTOS CADASTRADOS POR ELA (0058)");
await as(ADMIN);
const velho62 = await rpcOk("produto que já existia", "salvar_produto", { nome: "Produto antigo 62", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 3 });
await rpcOk("já tinha 5 no estoque", "registrar_movimento_estoque", { produto_id: velho62.id, tipo: "entrada", quantidade: 5, custo: 1 });
const novo62 = await rpcOk("produto criado pela lista colada", "salvar_produto", { nome: "PRODUTO DA NOTA 62", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 6, observacoes: "Cadastrado pela lista colada." });
const n62 = await rpcOk("a nota", "registrar_entrada_nota", { itens: [{ produto_id: velho62.id, quantidade_embalagens: 10 }, { produto_id: novo62.id, quantidade_embalagens: 2, preco_embalagem: 30 }] });
const id62 = n62.id ?? n62.nota?.id;
const sim62 = await rpcOk("simula a exclusão", "excluir_entrada_nota", { id: id62, apagar_produtos: true, simular: true });
sim62?.produtos_criados?.length === 1 && sim62.produtos_criados[0].nome === "PRODUTO DA NOTA 62" && num(sim62.unidades) === 22
  ? pass("mostra o que seria apagado: 22 un e 1 produto cadastrado pela nota (o antigo fica)") : bad("simulação", JSON.stringify(sim62));
(await rpc("estoque", {})).find((e) => e.produto_id === velho62.id)?.saldo_unidades == 15 ? pass("simular não apaga nada") : bad("simular apagou");
const ex62 = await rpcOk("exclui a nota e os produtos dela", "excluir_entrada_nota", { id: id62, apagar_produtos: true });
ex62?.excluida && ex62?.produtos?.excluidos?.includes("PRODUTO DA NOTA 62") ? pass("nota excluída e o produto da nota apagado") : bad("excluir", JSON.stringify(ex62));
num((await rpc("estoque", {})).find((e) => e.produto_id === velho62.id)?.saldo_unidades) === 5 ? pass("o produto antigo volta a ter só os 5 de antes") : bad("saldo antigo");
await asSuper();
const r62 = await one("select (select count(*) from deusede.notas_entrada where id = $1)::int n, (select count(*) from deusede.produtos where id = $2)::int p, (select count(*) from deusede.produtos where id = $3)::int v", [id62, novo62.id, velho62.id]);
r62.n === 0 && r62.p === 0 && r62.v === 1 ? pass("no banco: sem a nota, sem o produto da nota, o antigo continua") : bad("banco", JSON.stringify(r62));
await as(ADMIN);
await rpcErr("nota com conta a pagar não se exclui (avisa já na prévia)", "excluir_entrada_nota", { id: notaDig.id, simular: true }, /conta a pagar CP-/);
await as(LEITOR);
await rpcErr("perfil consulta não exclui nota", "excluir_entrada_nota", { id: id62 }, /permissão/);
await asSuper();

console.log("\n63) EXCLUIR VENDA DO PDV (0059)");
await as(ADMIN);
const p63 = await rpcOk("produto", "salvar_produto", { nome: "Produto venda 63", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
await rpcOk("entrada de 10", "registrar_movimento_estoque", { produto_id: p63.id, tipo: "entrada", quantidade: 10, custo: 5 });
const caixa63 = num((await rpc("contas_pagar", {})).saldo_caixa);
const v63 = await rpcOk("venda de 3 (R$ 30)", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p63.id, quantidade: 3 }] });
const ex63 = await rpcOk("exclui a venda", "excluir_venda", { id: v63.id });
ex63?.numero_formatado === v63.numero_formatado ? pass("venda excluída") : bad("excluir venda", JSON.stringify(ex63));
num((await rpc("estoque", {})).find((e) => e.produto_id === p63.id)?.saldo_unidades) === 10 ? pass("o estoque volta para 10") : bad("estoque 63");
num((await rpc("contas_pagar", {})).saldo_caixa) === caixa63 ? pass("o caixa volta ao que era") : bad("caixa 63");
await asSuper();
(await one("select count(*)::int n from deusede.vendas where id = $1", [v63.id])).n === 0 ? pass("a venda não existe mais no banco") : bad("venda ainda existe");
await as(ADMIN);
const v63b = await rpcOk("outra venda de 2", "registrar_venda", { forma_pagamento: "dinheiro", itens: [{ produto_id: p63.id, quantidade: 2 }] });
await rpcOk("cancela", "cancelar_venda", { id: v63b.id, motivo: "Teste 63 cancelada" });
await rpcOk("exclui a venda cancelada", "excluir_venda", { id: v63b.id });
num((await rpc("estoque", {})).find((e) => e.produto_id === p63.id)?.saldo_unidades) === 10 && num((await rpc("contas_pagar", {})).saldo_caixa) === caixa63
  ? pass("venda cancelada excluída: estoque e caixa continuam certos") : bad("cancelada 63");
await asSuper();
await expectErr("excluir direto continua proibido", "delete from deusede.vendas where id = '" + venda.id + "'", /não podem ser excluídas|permanentes|restrict|violates/);
await as(LEITOR);
await rpcErr("perfil consulta não exclui venda", "excluir_venda", { id: venda.id }, /Só administrador/);

console.log("\n65) LIMPAR PEDIDOS (0060)");
await as(ADMIN);
const mk65 = async (lote) => (await rpc("gerar_pedidos", { lote_id: lote,
  itens: [{ fornecedor_id: fa.id, produto_id: refri.id, tipo_embalagem: "fardo", unidades_por_embalagem: 6, quantidade_embalagens: 2, preco_embalagem: 30 }],
  fornecedores: [{ fornecedor_id: fa.id }] })).pedidos[0];
const pA65 = await mk65("65656565-6565-6565-6565-656565656561");
await rpcOk("pedido A com conta à vista", "lancar_conta_pagar", { pedido_id: pA65.id, forma: "a_vista" });
const pB65 = await mk65("65656565-6565-6565-6565-656565656562");
let st65 = (await rpc("obter_pedido", { id: pB65.id })).status;
if (st65 === "em_elaboracao") await rpc("mudar_status_pedido", { id: pB65.id, status: "aprovado" });
if ((await rpc("obter_pedido", { id: pB65.id })).status === "aprovado") await rpc("mudar_status_pedido", { id: pB65.id, status: "enviado" });
const itB65 = (await rpc("obter_pedido", { id: pB65.id })).itens[0];
await rpcOk("pedido B recebido em parte", "registrar_recebimento", { pedido_id: pB65.id, chave_idempotencia: "65656565-0000-0000-0000-000000000001", itens: [{ pedido_item_id: itB65.id, quantidade_recebida: 1, quantidade_danificada: 0 }] });
const ex65 = await rpcOk("limpa os dois", "excluir_pedidos", { ids: [pA65.id, pB65.id] });
ex65?.excluidos?.length === 1 && ex65?.bloqueados?.length === 1 && /recebimento/.test(ex65.bloqueados[0].motivo) ? pass("apaga o sem recebimento; o recebido fica, com o motivo") : bad("limpar", JSON.stringify(ex65));
await asSuper();
const r65 = await one("select (select count(*) from deusede.pedidos where id = $1)::int ped, (select count(*) from deusede.contas_pagar where pedido_id = $1)::int contas, (select count(*) from deusede.eventos where entidade = 'pedido' and entidade_id = $1)::int ev", [pA65.id]);
r65.ped + r65.contas + r65.ev === 0 ? pass("sem sobra: pedido, conta e histórico apagados") : bad("sobras", JSON.stringify(r65));
await as(ADMIN);
const ex65b = await rpcOk("limpa a compra avulsa de uma nota (com conta a pagar)", "excluir_pedidos", { ids: [marcDig.compra_avulsa.pedido_id] });
await asSuper();
const r65b = await one("select (select count(*) from deusede.notas_entrada where id = $1)::int nota, (select count(*) from deusede.pedidos where nota_entrada_id = $1)::int ped", [notaDig.id]);
ex65b?.excluidos?.length === 1 && r65b.nota === 1 && r65b.ped === 0 ? pass("compra avulsa e a conta dela apagadas; a nota continua") : bad("avulsa 65", JSON.stringify([ex65b, r65b]));
await expectErr("conta a pagar não se apaga direto", "delete from deusede.contas_pagar where id = (select id from deusede.contas_pagar limit 1)", /não podem ser apagadas/);
await expectErr("lançamento do caixa não se apaga direto", "delete from deusede.caixa_movimentos where id = (select id from deusede.caixa_movimentos limit 1)", /não podem ser alterados nem apagados/);
await as(LEITOR);
await rpcErr("perfil consulta não limpa pedidos", "excluir_pedidos", { ids: [pB65.id] }, /Só administrador/);
await asSuper();

console.log("\n66) BOLINHA DE PRODUTOS SEM O CONSUMO INTERNO (0061)");
await as(ADMIN);
const conta66 = async () => num((await rpc("avisos", {})).produtos);
const antes66 = await conta66();
const ci66 = await rpcOk("produto de consumo interno (sem preço)", "salvar_produto", { nome: "Copo descartável 66", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, consumo_interno: true });
await rpcOk("com estoque", "registrar_movimento_estoque", { produto_id: ci66.id, tipo: "entrada", quantidade: 4, custo: 1 });
(await conta66()) === antes66 ? pass("consumo interno com estoque não acende a bolinha de Produtos") : bad("consumo interno na bolinha", `${antes66} -> ${await conta66()}`);
const sp66 = await rpcOk("produto de venda sem preço", "salvar_produto", { nome: "Produto sem preço 66", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1 });
await rpcOk("com estoque", "registrar_movimento_estoque", { produto_id: sp66.id, tipo: "entrada", quantidade: 2, custo: 1 });
(await conta66()) === antes66 + 1 ? pass("produto de venda com estoque e sem preço acende") : bad("produto sem preço na bolinha", `${antes66} -> ${await conta66()}`);
await asSuper();

console.log("\n67) CIGARRO: COMPRA EM MAÇO (10 carteiras), VENDE CARTEIRA OU SOLTO (0062)");
await as(ADMIN);
const cg66 = await rpcOk("cigarro: carteira c/ 20, solto R$ 1,50, carteira R$ 25", "salvar_produto", { nome: "Cigarro Teste 66", categoria_id: catBebida, tipo_embalagem: "carteira", unidades_por_embalagem: 20, preco_venda: 1.5, preco_venda_embalagem: 25 });
const n66 = await rpcOk("nota: 2 maços (200 cigarros cada) a R$ 200", "registrar_entrada_nota", { itens: [{ produto_id: cg66.id, tipo_embalagem: "maco", unidades_por_embalagem: 200, quantidade_embalagens: 2, preco_embalagem: 200 }] });
num((await rpc("estoque", {})).find((e) => e.produto_id === cg66.id)?.saldo_unidades) === 400 ? pass("2 maços = 400 cigarros (20 carteiras) no estoque") : bad("maço no estoque");
await rpcOk("vende 1 carteira", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: cg66.id, unidade_venda: "embalagem", quantidade: 1 }] });
await rpcOk("vende 3 soltos", "registrar_venda", { forma_pagamento: "dinheiro", itens: [{ produto_id: cg66.id, unidade_venda: "unidade", quantidade: 3 }] });
const e66 = (await rpc("estoque", {})).find((e) => e.produto_id === cg66.id);
num(e66?.saldo_unidades) === 377 && Math.abs(num(e66?.ultimo_custo_unitario) - 1) < 1e-9 ? pass("sobram 377 cigarros; custo R$ 1,00 por cigarro (R$ 200 ÷ 200)") : bad("depois das vendas", JSON.stringify(e66));
await asSuper();

console.log("\n68) ENTREGA: FRETE FORA DO CAIXA (0063)");
await as(ADMIN);
const p67 = await rpcOk("produto", "salvar_produto", { nome: "Produto entrega 67", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 20 });
await rpcOk("entrada", "registrar_movimento_estoque", { produto_id: p67.id, tipo: "entrada", quantidade: 10, custo: 10 });
const cx67 = num((await rpc("contas_pagar", {})).saldo_caixa);
const v67 = await rpcOk("venda R$ 40 + frete R$ 7, dinheiro, recebeu R$ 50", "registrar_venda", { forma_pagamento: "dinheiro", valor_recebido: 50, taxa_entrega: 7, itens: [{ produto_id: p67.id, quantidade: 2 }] });
num(v67?.total) === 40 && num(v67?.taxa_entrega) === 7 && num(v67?.troco) === 3 ? pass("total R$ 40 (sem frete), frete R$ 7 guardado, troco R$ 3") : bad("venda com frete", JSON.stringify([v67?.total, v67?.taxa_entrega, v67?.troco]));
num((await rpc("contas_pagar", {})).saldo_caixa) === Math.round((cx67 + 40) * 100) / 100 ? pass("no caixa entram só os R$ 40 (o frete não)") : bad("caixa com frete");
await rpcErr("recebido menor que produtos + frete", "registrar_venda", { forma_pagamento: "dinheiro", valor_recebido: 41, taxa_entrega: 7, itens: [{ produto_id: p67.id, quantidade: 2 }] }, /menor que o total/);
const r67 = await rpcOk("relatório de entregas do dia", "relatorio_entregas", {});
num(r67?.total_fretes) >= 7 && r67?.itens?.some((i) => i.numero_formatado === v67.numero_formatado) ? pass("relatório de entregas soma o frete") : bad("relatório entregas", JSON.stringify(r67));
await asSuper();

console.log("\n69) COMBOS E DESCONTO AUTOMÁTICO (0064)");
await as(ADMIN);
const w68 = await rpcOk("whisky", "salvar_produto", { nome: "Whisky Teste 68 1L", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 120 });
const e68 = await rpcOk("energético", "salvar_produto", { nome: "Baly Teste 68 2L", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 15 });
const g68 = await rpcOk("gelo", "salvar_produto", { nome: "Gelo Teste 68", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 5 });
await rpcOk("entrada whisky", "registrar_movimento_estoque", { produto_id: w68.id, tipo: "entrada", quantidade: 2, custo: 50 });
await rpcOk("entrada baly", "registrar_movimento_estoque", { produto_id: e68.id, tipo: "entrada", quantidade: 5, custo: 8 });
await rpcOk("entrada gelo", "registrar_movimento_estoque", { produto_id: g68.id, tipo: "entrada", quantidade: 9, custo: 1 });
const c68 = await rpcOk("salvar combo", "salvar_combo", { nome: "Combo Teste 68", grupo: "Whisky", linha: "Clássica", preco: 70, itens: [{ produto_id: w68.id, quantidade: 1 }, { produto_id: e68.id, quantidade: 1 }, { produto_id: g68.id, quantidade: 3 }] });
num(c68?.custo) === 61 && num(c68?.contribuicao) === 9 && num(c68?.disponivel) === 2 ? pass("combo: custo R$ 61, contribuição R$ 9, dá para montar 2") : bad("combo", JSON.stringify(c68));
(await one(`select count(*)::int n from produtos where id = '${c68.id}' or lower(nome) = 'combo teste 68'`)).n === 0 ? pass("combo não vira produto (não duplica)") : bad("combo virou produto");
const pdv68 = (await rpc("pdv_produtos", {})).find((x) => x.produto_id === c68.id);
pdv68?.combo === true && num(pdv68?.saldo_unidades) === 2 ? pass("PDV mostra o combo com 2 disponíveis") : bad("pdv combo", JSON.stringify(pdv68));
await rpcErr("combo dentro de combo", "salvar_combo", { nome: "Combo duplo", preco: 10, itens: [{ produto_id: c68.id, quantidade: 1 }] }, /inválido/);
await rpcErr("nome repetido", "salvar_combo", { nome: "combo teste 68", preco: 10, itens: [{ produto_id: g68.id, quantidade: 1 }] }, /Já existe/);
const v68 = await rpcOk("vender 2 combos", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c68.id, quantidade: 2 }] });
num(v68?.total) === 140 && num(v68?.itens?.[0]?.custo_unitario) === 61 && v68?.itens?.[0]?.combo_id === c68.id && v68?.itens?.[0]?.produto_id === null ? pass("venda do combo: R$ 140, custo R$ 61 cada") : bad("venda combo", JSON.stringify(v68?.itens));
const saldo68 = async (id) => num((await one(`select coalesce(sum(quantidade_unidades),0) s from estoque_movimentos where produto_id = '${id}'`)).s);
(await saldo68(w68.id)) === 0 && (await saldo68(e68.id)) === 3 && (await saldo68(g68.id)) === 3
  ? pass("estoque saiu dos produtos de dentro (whisky 0, baly 3, gelo 3)") : bad("estoque combo", [await saldo68(w68.id), await saldo68(e68.id), await saldo68(g68.id), await saldo68(c68.id)].join());
// 0085: sem estoque o combo ainda vende e o whisky fica negativo (dentro de uma transação desfeita)
await db.exec("begin");
await rpcOk("sem estoque, mais um combo ainda vende (0085)", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c68.id, quantidade: 1 }] });
(await saldo68(w68.id)) === -1 ? pass("whisky fica negativo: 0 − 1 = −1") : bad("combo sem estoque", await saldo68(w68.id));
await db.exec("rollback");
(await saldo68(w68.id)) === 0 ? pass("(transação desfeita: whisky volta a 0)") : bad("rollback combo", await saldo68(w68.id));
await rpcOk("cancelar venda do combo", "cancelar_venda", { id: v68.id, motivo: "teste de combo" });
(await saldo68(w68.id)) === 2 && (await saldo68(e68.id)) === 5 && (await saldo68(g68.id)) === 9
  ? pass("cancelar devolve os produtos de dentro") : bad("estorno combo", [await saldo68(w68.id), await saldo68(e68.id), await saldo68(g68.id), await saldo68(c68.id)].join());
const vn68 = await rpcOk("venda normal ainda funciona", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: e68.id, quantidade: 2 }] });
await rpcOk("cancelar venda normal", "cancelar_venda", { id: vn68.id, motivo: "teste normal" });
(await saldo68(e68.id)) === 5 ? pass("cancelar venda normal devolve o estoque") : bad("estorno normal");
const d68 = await rpcOk("desconto automático", "salvar_desconto_automatico", { nome: "Acima de 100", condicao: "valor", minimo: 100, desconto: 10, desconto_tipo: "valor" });
await rpcErr("desconto maior que o mínimo", "salvar_desconto_automatico", { condicao: "valor", minimo: 10, desconto: 20, desconto_tipo: "valor" }, /menor que o valor/);
(await rpc("listar_descontos_automaticos", {})).some((x) => x.id === d68.id) ? pass("regra de desconto salva e listada") : bad("listar descontos");
await rpcOk("apagar desconto", "excluir_desconto_automatico", { id: d68.id });
// promoção por produto (0083): "3 Baly por R$ 40" (normal R$ 45)
const pr83 = await rpcOk("promoção 3 por R$ 40", "salvar_promocao_produto", { produto_id: e68.id, quantidade: 3, preco: 40 });
await rpcErr("promoção mais cara que o normal", "salvar_promocao_produto", { produto_id: e68.id, quantidade: 3, preco: 45 }, /menor que 3 unidades/);
await rpcErr("promoção de 1 unidade", "salvar_promocao_produto", { produto_id: e68.id, quantidade: 1, preco: 4 }, /de 2 a 100/);
const pr83b = await rpcOk("salvar de novo troca a do mesmo produto", "salvar_promocao_produto", { produto_id: e68.id, quantidade: 3, preco: 42 });
pr83b?.id === pr83?.id && num(pr83b?.preco) === 42 ? pass("uma promoção por produto (atualiza)") : bad("promoção duplicou", JSON.stringify(pr83b));
const lp83 = await rpc("listar_promocoes_produto", { so_ativos: true });
lp83.some((x) => x.id === pr83.id && x.produto_nome === "Baly Teste 68 2L") ? pass("promoção listada com o nome do produto") : bad("listar promoções", JSON.stringify(lp83));
await rpcOk("desligar promoção", "salvar_promocao_produto", { ...pr83b, ativo: false });
(await rpc("listar_promocoes_produto", { so_ativos: true })).some((x) => x.id === pr83.id) ? bad("promoção desligada listada") : pass("promoção desligada sai da lista do PDV");
// a venda com a promoção é uma venda normal com desconto (nada muda no registrar_venda)
const vp83 = await rpcOk("venda de 3 Baly com a promoção como desconto", "registrar_venda", { forma_pagamento: "pix", desconto: 3, itens: [{ produto_id: e68.id, quantidade: 3 }] });
num(vp83?.subtotal) === 45 && num(vp83?.total) === 42 ? pass("venda: subtotal R$ 45, total R$ 42") : bad("venda promoção", JSON.stringify(vp83));
await rpcOk("cancelar venda da promoção", "cancelar_venda", { id: vp83.id, motivo: "teste promoção" });
await rpcOk("apagar promoção", "excluir_promocao_produto", { id: pr83.id });
const x68 = await rpcOk("apagar combo já vendido", "excluir_combo", { id: c68.id });
x68?.desativado === true ? pass("combo já vendido fica só desativado") : bad("excluir combo", JSON.stringify(x68));
(await rpc("pdv_produtos", {})).some((x) => x.produto_id === c68.id) ? bad("combo desativado no PDV") : pass("combo desativado sai do PDV");
await rpcOk("reativar combo", "salvar_combo", { id: c68.id, nome: "Combo Teste 68", grupo: "Whisky", linha: "Clássica", preco: 70, ativo: true, itens: [{ produto_id: w68.id, quantidade: 1 }, { produto_id: e68.id, quantidade: 1 }, { produto_id: g68.id, quantidade: 3 }] });
await asSuper();

console.log("\n70) PRODUTO DE COMBO NO EXCLUIR DE VEZ / EXCLUIR VENDA DE COMBO (0065)");
await as(ADMIN);
const s70 = await rpcOk("produto solto para excluir", "salvar_produto", { nome: "Solto Teste 70", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 3 });
const x70 = await rpcOk("excluir de vez: gelo do combo + produto solto (não dá erro)", "excluir_produtos_de_vez", { ids: [g68.id, s70.id] });
(x70?.excluidos ?? []).includes("Solto Teste 70") && (x70?.bloqueados ?? []).some((b) => b.nome === "Gelo Teste 68" && /dentro do combo Combo Teste 68/.test(b.motivo))
  ? pass("o solto sai; o gelo fica de fora com o motivo do combo") : bad("excluir de vez com combo", JSON.stringify(x70));
(await one(`select count(*)::int n from produtos where id = '${g68.id}'`)).n === 1 ? pass("gelo continua cadastrado") : bad("gelo sumiu");
const v70 = await rpcOk("vende 1 combo", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c68.id, quantidade: 1 }] });
(await saldo68(w68.id)) === 1 && (await saldo68(g68.id)) === 6 ? pass("saiu 1 whisky e 3 gelos") : bad("saida combo 70");
await rpcOk("excluir a venda do combo (0059)", "excluir_venda", { id: v70.id });
(await saldo68(w68.id)) === 2 && (await saldo68(e68.id)) === 5 && (await saldo68(g68.id)) === 9
  ? pass("excluir a venda do combo devolve os produtos de dentro") : bad("excluir venda combo", [await saldo68(w68.id), await saldo68(e68.id), await saldo68(g68.id)].join());
await asSuper();

console.log("\n71) COMBO: CUSTO, VENDA E LUCRO DE CADA PRODUTO (0066)");
await as(ADMIN);
// whisky R$ 120 (custo 50), baly R$ 15 (custo 8), gelo R$ 5 (custo 1)
const c69 = await rpcOk("combo com desconto sobre o lucro", "salvar_combo", { nome: "Combo Teste 69", grupo: "Whisky", linha: "Especial", preco: 128.5, desconto_lucro: 50, itens: [{ produto_id: w68.id, quantidade: 1 }, { produto_id: e68.id, quantidade: 1 }, { produto_id: g68.id, quantidade: 3 }] });
// venda separada 120 + 15 + 15 = 150; custo 61; lucro 89; 50% do lucro = 44,50 → 105,50
num(c69?.venda_separada) === 150 && num(c69?.lucro_separado) === 89 && num(c69?.preco_sugerido) === 105.5 && num(c69?.desconto_lucro) === 50
  ? pass("venda separada R$ 150, lucro R$ 89, com 50% de desconto no lucro: R$ 105,50") : bad("combo lucro", JSON.stringify(c69));
const i69 = c69?.itens?.find((i) => i.produto_id === g68.id);
num(i69?.custo_total) === 3 && num(i69?.venda_total) === 15 && num(i69?.lucro_total) === 12 ? pass("cada produto mostra custo, venda e lucro (gelo: 3 / 15 / 12)") : bad("item lucro", JSON.stringify(i69));
await rpcErr("mesmo produto duas vezes", "salvar_combo", { nome: "Combo repetido", preco: 10, itens: [{ produto_id: g68.id, quantidade: 1 }, { produto_id: g68.id, quantidade: 2 }] }, /duas vezes/);
const sp69 = await rpcOk("produto sem preço", "salvar_produto", { nome: "Sem preço 69", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1 });
const c69b = await rpcOk("combo com produto sem preço", "salvar_combo", { nome: "Combo Teste 69b", preco: 20, itens: [{ produto_id: sp69.id, quantidade: 1 }] });
c69b?.sem_preco === true && c69b?.sem_custo === true ? pass("combo avisa produto sem preço e sem custo") : bad("sem preço", JSON.stringify(c69b));
await asSuper();

console.log("\n72) GESTÃO DE VENDAS (0067)");
await as(ADMIN);
const g72 = await rpcOk("gestão de vendas do dia", "gestao_vendas", {});
const v72 = g72?.vendas?.find((v) => v.numero_formatado === v67.numero_formatado);
v72 && num(v72.taxa_entrega) === 7 && v72.pagamentos?.[0]?.forma === "dinheiro" && num(v72.pagamentos[0].valor) === 40 && Number.isInteger(v72.hora)
  ? pass("venda vem com pagamento, frete e hora") : bad("gestão venda", JSON.stringify(v72));
g72?.itens?.some((i) => i.venda_id === v67.id && i.categoria && num(i.subtotal) === 40) ? pass("itens vêm com categoria e valor") : bad("gestão itens");
await rpcErr("período invertido", "gestao_vendas", { de: "2026-02-01", ate: "2026-01-01" }, /antes da inicial/);
await asSuper();

console.log("\n73) PREÇO DO COMBO PELOS PREÇOS ATUAIS DOS PRODUTOS (0069)");
await as(ADMIN);
const p73 = await rpcOk("produto 73", "salvar_produto", { nome: "Whisky 73", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 100 });
await rpcOk("entrada 73", "registrar_movimento_estoque", { produto_id: p73.id, tipo: "entrada", quantidade: 5, custo: 60 });
const c73 = await rpcOk("combo com 50% do lucro", "salvar_combo", { nome: "Combo 73", preco: 80, desconto_lucro: 50, itens: [{ produto_id: p73.id, quantidade: 1 }] });
const c73b = await rpcOk("combo com preço digitado", "salvar_combo", { nome: "Combo 73 fixo", preco: 95, itens: [{ produto_id: p73.id, quantidade: 1 }] });
num(c73?.preco) === 80 && c73?.preco_automatico === true ? pass("venda 100, custo 60, 50% do lucro: combo R$ 80") : bad("combo 73", JSON.stringify(c73));
const v73a = await rpcOk("venda do combo antes", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c73.id, quantidade: 1 }] });
await rpcOk("muda o preço do produto para 120", "salvar_produto", { ...p73, preco_venda: 120 });
const l73 = (await rpc("listar_combos", {}));
num(l73.find((c) => c.id === c73.id)?.preco) === 90 && num(l73.find((c) => c.id === c73b.id)?.preco) === 95
  ? pass("combo com % acompanha (R$ 90); combo de preço digitado fica R$ 95") : bad("preço acompanha", JSON.stringify(l73.filter((c) => c.nome.startsWith("Combo 73"))));
num((await rpc("pdv_produtos", {})).find((x) => x.produto_id === c73.id)?.preco_venda) === 90 ? pass("PDV mostra R$ 90") : bad("pdv preço combo");
const v73b = await rpcOk("venda do combo depois", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c73.id, quantidade: 1 }] });
num(v73b?.total) === 90 && num((await one(`select total from vendas where id = '${v73a.id}'`)).total) === 80
  ? pass("venda nova sai por R$ 90; a venda antiga continua R$ 80") : bad("vendas combo 73");
num((await one(`select preco_venda from produtos where id = '${p73.id}'`)).preco_venda) === 120 ? pass("preço do produto continua o último salvo (R$ 120)") : bad("produto mudou");
// produto sem preço de venda dentro do combo com %: fica no preço salvo (não conta o produto como R$ 0)
const c73c = await rpcOk("combo com % e produto sem preço", "salvar_combo", { nome: "Combo 73 sem preço", preco: 130, desconto_lucro: 50, itens: [{ produto_id: p73.id, quantidade: 1 }, { produto_id: sp69.id, quantidade: 1 }] });
num(c73c?.preco) === 130 && num((await rpc("pdv_produtos", {})).find((x) => x.produto_id === c73c?.id)?.preco_venda) === 130
  ? pass("com um produto sem preço, o combo fica no preço salvo (R$ 130, não R$ 90)") : bad("combo sem preço", JSON.stringify(c73c));
await asSuper();

console.log("\n74) LIMPAR COMBOS (0070)");
await as(LEITOR);
await rpcErr("leitor não limpa combos", "limpar_combos", {}, /administrador/);
await as(ADMIN);
const antes74 = num((await one("select count(*) n from produtos")).n);
const precos74 = (await one("select sum(coalesce(preco_venda,0)) s from produtos")).s;
const r74 = await rpcOk("limpar combos", "limpar_combos", {});
num(r74?.apagados) > 0 && (await rpc("listar_combos", {})).length === 0 ? pass("todos os combos apagados") : bad("limpar", JSON.stringify(r74));
num((await one("select count(*) n from produtos")).n) === antes74 && (await one("select sum(coalesce(preco_venda,0)) s from produtos")).s === precos74 ? pass("produtos e preços iguais") : bad("produtos mudaram");
num((await one(`select total from vendas where id = '${v73b.id}'`)).total) === 90 && (await one(`select produto_nome from venda_itens where venda_id = '${v73b.id}'`)).produto_nome === "Combo 73"
  ? pass("venda de combo continua com o nome do combo") : bad("venda combo depois de limpar");
const g74 = await rpcOk("gestão depois de limpar", "gestao_vendas", {});
g74?.itens?.find((i) => i.venda_id === v73b.id)?.categoria === "COMBO"
  ? pass("na gestão a venda do combo apagado continua na categoria COMBO") : bad("categoria depois de limpar", JSON.stringify(g74?.itens?.find((i) => i.venda_id === v73b.id)));
await asSuper();

console.log("\n75) SAÍDA DE DINHEIRO DO CAIXA NO PDV (0071)");
await as(ADMIN);
const cx75 = num((await rpc("contas_pagar", {})).saldo_caixa);
const s75 = await rpcOk("saída: compra de mercadoria R$ 50", "registrar_saida_caixa", { valor: 50, motivo: "compra_mercadoria", descricao: "gelo" });
num(s75?.saldo_caixa) === Math.round((cx75 - 50) * 100) / 100 ? pass("saldo do caixa desconta a saída") : bad("saldo saída", JSON.stringify([cx75, s75]));
await rpcErr("outra saída sem motivo", "registrar_saida_caixa", { valor: 10, motivo: "outro" }, /motivo/);
await rpcErr("valor zero", "registrar_saida_caixa", { valor: 0, motivo: "servico" }, /valor/);
const l75 = await rpcOk("lista de saídas", "listar_saidas_caixa", {});
l75?.[0]?.descricao === "Compra de mercadoria: gelo" && num(l75[0].valor) === 50 ? pass("saída aparece na lista com o motivo") : bad("lista saídas", JSON.stringify(l75));
const c75 = await rpcOk("extrato do caixa", "caixa", {});
c75?.movimentos?.some((m) => m.descricao === "Compra de mercadoria: gelo" && num(m.valor) === -50) ? pass("saída aparece no extrato do caixa") : bad("extrato", JSON.stringify(c75?.movimentos?.slice(0, 3)));
const e75 = await rpcOk("desfazer a saída", "estornar_saida_caixa", { id: s75.id });
num(e75?.saldo_caixa) === cx75 ? pass("desfazer devolve o valor ao saldo") : bad("estorno saída", JSON.stringify(e75));
await rpcErr("desfazer de novo", "estornar_saida_caixa", { id: s75.id }, /já foi desfeita/);
(await rpc("listar_saidas_caixa", {}))?.[0]?.estornada === true ? pass("lista mostra a saída como desfeita") : bad("estornada");
await rpcOk("conta paga continua fora do caixa", "lancar_conta_pagar", { descricao: "Conta 75", valor_total: 30, vencimento: "2026-12-01" }).catch(() => null);
num((await rpc("contas_pagar", {})).saldo_caixa) === cx75 ? pass("contas a pagar continuam fora do saldo") : bad("contas fora");
await asSuper();

console.log("\n76) COMANDAS POR MESA (0072)");
await as(ADMIN);
const p74 = await rpcOk("produto 74", "salvar_produto", { nome: "Cerveja 74", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 8 });
await rpcOk("entrada 74", "registrar_movimento_estoque", { produto_id: p74.id, tipo: "entrada", quantidade: 10, custo: 4 });
const est74 = async () => num((await one(`select coalesce(sum(quantidade_unidades),0) s from estoque_movimentos where produto_id='${p74.id}'`)).s);
const cx74 = num((await rpc("contas_pagar", {})).saldo_caixa);
const m3 = await rpcOk("abrir comanda da mesa 3", "comanda_abrir", { mesa: 3, quem: "Ana" });
await rpcErr("mesa 3 de novo", "comanda_abrir", { mesa: 3 }, /já tem comanda aberta/);
await rpcErr("mesa que não existe", "comanda_abrir", { mesa: 99 }, /não existe/);
const nb = await rpcOk("comanda com nome livre", "comanda_abrir", { nome: "Balcão João" });
const ch = "00000000-0000-0000-0000-00000000c074";
await rpcOk("lançar 2 cervejas + 1 avulso", "comanda_adicionar_itens", { comanda_id: m3.id, quem: "Ana", itens: [{ chave: ch, produto_id: p74.id, quantidade: 2, preco_unitario: 8 }, { descricao: "Porção de amendoim", quantidade: 1, preco_unitario: 10 }] });
const rep = await rpcOk("reenviar o mesmo lançamento", "comanda_adicionar_itens", { comanda_id: m3.id, itens: [{ chave: ch, produto_id: p74.id, quantidade: 2, preco_unitario: 8 }] });
num(rep?.adicionados) === 0 ? pass("reenvio não duplica o item") : bad("duplicou", JSON.stringify(rep));
let l74 = await rpcOk("listar abertas", "comandas_listar", {});
const c3 = l74.comandas.find((c) => c.id === m3.id);
num(c3?.total) === 26 && c3.itens.length === 2 && l74.comandas.some((c) => c.nome === "Balcão João") && num(l74.qtd_mesas) === 10
  ? pass("mesa 3 com 2 itens, total R$ 26; comanda do balcão aberta; 10 mesas") : bad("listar comandas", JSON.stringify(l74));
(await est74()) === 10 && num((await rpc("contas_pagar", {})).saldo_caixa) === cx74 ? pass("comanda aberta não mexe no estoque nem no caixa") : bad("comanda mexeu");
await rpcOk("tirar o avulso", "comanda_remover_item", { item_id: c3.itens.find((i) => i.descricao === "Porção de amendoim").id });
const chv = "00000000-0000-0000-0000-00000000d074";
await rpcOk("venda do PDV com os itens da comanda", "registrar_venda", { chave_idempotencia: chv, forma_pagamento: "pix", itens: [{ produto_id: p74.id, quantidade: 2, preco_unitario: 8 }] });
await rpcOk("fechar a comanda", "comanda_fechar", { id: m3.id, venda_chave: chv });
await rpcOk("fechar de novo (fila repetida)", "comanda_fechar", { id: m3.id, venda_chave: chv });
l74 = await rpc("comandas_listar", {});
!l74.comandas.some((c) => c.id === m3.id) && (await est74()) === 8 && num((await rpc("contas_pagar", {})).saldo_caixa) === cx74 + 16
  ? pass("fechada: sai da lista; estoque e caixa só pela venda (8 un, +R$ 16)") : bad("fechar comanda");
await rpcErr("lançar em comanda fechada", "comanda_adicionar_itens", { comanda_id: m3.id, itens: [{ produto_id: p74.id, quantidade: 1, preco_unitario: 8 }] }, /fechada/);
await rpcOk("mesa 3 livre de novo", "comanda_abrir", { mesa: 3 });
await rpcErr("cancelar sem motivo", "comanda_cancelar", { id: nb.id }, /motivo/);
await rpcOk("cancelar a do balcão", "comanda_cancelar", { id: nb.id, motivo: "cliente desistiu" });
await rpcErr("mesas abaixo da aberta", "comanda_config_salvar", { qtd_mesas: 2 }, /acima de 2/);
num((await rpcOk("15 mesas", "comanda_config_salvar", { qtd_mesas: 15 }))?.qtd_mesas) === 15 ? pass("quantidade de mesas muda") : bad("config mesas");
await as(LEITOR);
await rpcErr("leitor não mexe nas mesas", "comanda_config_salvar", { qtd_mesas: 5 }, /administrador/);
await asSuper();

// produto ou combo apagado não trava por estar numa comanda: o item fica (vira "Outro" no PDV)
await as(ADMIN);
const m5 = await rpcOk("comanda da mesa 5", "comanda_abrir", { mesa: 5 });
const pa76 = await rpcOk("produto 76 (nunca vendido)", "salvar_produto", { nome: "Suco 76", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 6 });
const cb76 = await rpcOk("combo 76 (nunca vendido)", "salvar_combo", { nome: "Combo Teste 76", grupo: "Whisky", linha: "Clássica", preco: 20, itens: [{ produto_id: p74.id, quantidade: 2 }] });
await rpcOk("lançar o produto e o combo na mesa 5", "comanda_adicionar_itens", { comanda_id: m5.id, itens: [{ produto_id: pa76.id, quantidade: 1, preco_unitario: 6 }, { combo_id: cb76.id, quantidade: 1, preco_unitario: 20 }] });
await rpcOk("excluir de vez o produto que está na comanda", "excluir_produtos_de_vez", { ids: [pa76.id] });
await rpcOk("apagar o combo que está na comanda", "excluir_combo", { id: cb76.id });
const c5 = (await rpc("comandas_listar", {})).comandas.find((c) => c.id === m5.id);
await asSuper();
const r76 = await one(`select (select count(*) from produtos where id = '${pa76.id}') + (select count(*) from combos where id = '${cb76.id}') as restam`);
num(r76.restam) === 0 ? pass("produto e combo apagados mesmo estando na comanda") : bad("apagar travou", JSON.stringify(r76));
c5?.itens?.length === 2 && num(c5.total) === 26 && c5.itens.every((i) => i.produto_id === null && i.combo_id === null)
  ? pass("a comanda continua com os 2 itens (descrição e preço), sem o vínculo") : bad("itens da comanda", JSON.stringify(c5));

console.log("\n77) SAÍDA DO CAIXA COM SALDO ANTES E DEPOIS (0073)");
await as(ADMIN);
const cx77 = num((await rpc("saldo_caixa_pdv", {})).saldo);
const s77 = await rpcOk("saída de R$ 30 guarda o saldo", "registrar_saida_caixa", { valor: 30, motivo: "servico", descricao: "(PIX) frete" });
num(s77?.saldo_antes) === cx77 && num(s77?.saldo_caixa) === cx77 - 30 && num((await rpc("saldo_caixa_pdv", {})).saldo) === cx77 - 30
  ? pass("saldo antes " + cx77 + " → depois " + (cx77 - 30)) : bad("saldo da saída", JSON.stringify(s77));
const l77 = (await rpc("listar_saidas_caixa", {})).find((x) => x.id === s77.id);
num(l77?.saldo_antes) === cx77 && num(l77?.saldo_depois) === cx77 - 30 && l77.saldo_guardado ? pass("lista mostra o saldo guardado") : bad("lista saldo", JSON.stringify(l77));
await asSuper();
const idAntiga = (await one("insert into deusede.caixa_movimentos (origem, valor, descricao) values ('saida_pdv', -5, 'Outra saída: antiga') returning id")).id;
await as(ADMIN);
const antiga = (await rpc("listar_saidas_caixa", {})).find((x) => Number(x.id) === Number(idAntiga));
antiga && !antiga.saldo_guardado && num(antiga.saldo_antes) - num(antiga.saldo_depois) === 5 ? pass("saída antiga: saldo pelo extrato") : bad("saída antiga", JSON.stringify(antiga));
await rpcOk("desfazer a de R$ 30", "estornar_saida_caixa", { id: s77.id });
num((await rpc("saldo_caixa_pdv", {})).saldo) === cx77 - 5 ? pass("desfeita: saldo volta (menos a antiga de R$ 5)") : bad("estorno saldo");
await asSuper();
num((await one(`select count(*) c from deusede.caixa_saidas_saldo where movimento_id > ${s77.id}`)).c) === 1 ? pass("estorno também guarda o saldo") : bad("estorno não guardou");
await expectErr("saldo guardado não muda", "update deusede.caixa_saidas_saldo set saldo_antes = 0", /não pode ser alterado/);
await expectErr("saldo guardado não apaga", "delete from deusede.caixa_saidas_saldo", /não pode ser alterado/);
await as(LEITOR);
await rpcErr("leitor não vê o saldo pelo PDV", "saldo_caixa_pdv", {}, /acesso ao caixa/);
await asSuper();

console.log("\n79) NOME NA COMANDA DA MESA (0075)");
await as(ADMIN);
await rpcOk("libera a mesa 7", "comanda_config_salvar", { qtd_mesas: 15 });
const m78 = await rpcOk("abre a mesa 7 (sem nome)", "comanda_abrir", { mesa: 7 });
num((await rpcOk("coloca o nome João", "comanda_renomear", { id: m78.id, nome: "  João  " }))?.mesa) === 7 ? pass("continua na mesa 7") : bad("renomear mudou a mesa");
(await rpc("comandas_listar", {})).comandas.find((c) => c.id === m78.id)?.nome === "João" ? pass("lista mostra Mesa 7 · João") : bad("nome na lista");
await rpcOk("edita para Aniversário", "comanda_renomear", { id: m78.id, nome: "Aniversário" });
(await rpcOk("tira o nome", "comanda_renomear", { id: m78.id, nome: "" }))?.nome === null ? pass("mesa volta a ser só Mesa 7") : bad("tirar nome");
const b78 = await rpcOk("comanda sem mesa", "comanda_abrir", { nome: "Balcão 78" });
await rpcErr("comanda sem mesa não fica sem nome", "comanda_renomear", { id: b78.id, nome: " " }, /precisa de um nome/);
await rpcErr("nome grande demais", "comanda_renomear", { id: b78.id, nome: "x".repeat(61) }, /muito longo/);
await rpcOk("cancela a do balcão", "comanda_cancelar", { id: b78.id, motivo: "teste" });
await rpcErr("não renomeia comanda fechada", "comanda_renomear", { id: b78.id, nome: "Outro" }, /já foi fechada/);
await as(LEITOR);
await rpcErr("leitor não renomeia", "comanda_renomear", { id: m78.id, nome: "X" }, /permissão/);
await asSuper();

console.log("\n80) FECHAR O CAIXA DO DIA (0076)");
await as(ADMIN);
const pv79a = await rpcOk("prévia do dia", "caixa_fechamento_previa", {});
const p79 = await rpcOk("produto 79", "salvar_produto", { nome: "Cerveja 79", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
await rpcOk("entrada 79", "registrar_movimento_estoque", { produto_id: p79.id, tipo: "entrada", quantidade: 20, custo: 5 });
await rpcOk("venda 79 em dinheiro R$ 30", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000f079", forma_pagamento: "dinheiro", itens: [{ produto_id: p79.id, quantidade: 3, preco_unitario: 10 }] });
await rpcOk("venda 79 no PIX R$ 20", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000f179", forma_pagamento: "pix", itens: [{ produto_id: p79.id, quantidade: 2, preco_unitario: 10 }] });
await rpcOk("saída de caixa R$ 15 em dinheiro", "registrar_saida_caixa", { valor: 15, motivo: "servico", descricao: "(Dinheiro) frete" });
const pv79 = await rpc("caixa_fechamento_previa", {});
num(pv79.vendas_dinheiro) === num(pv79a.vendas_dinheiro) + 30 && num(pv79.vendas_pix) === num(pv79a.vendas_pix) + 20 && num(pv79.saidas_dinheiro) >= 15
  ? pass("prévia: dinheiro +30, PIX +20, saída aparece") : bad("prévia", JSON.stringify(pv79));
const fc79a = await rpcOk("fecha o dia: troco 50, contou 50 + dinheiro do dia", "caixa_fechar", { troco_inicial: 50, contado_dinheiro: 50 + num(pv79.vendas_dinheiro), fica_na_gaveta: 50, quem: "Matheus" });
fc79a && num(fc79a.esperado_dinheiro) === 50 + num(pv79.vendas_dinheiro) && num(fc79a.diferenca) === 0 ? pass("esperado = troco + vendas em dinheiro (a saída não entra); diferença 0") : bad("fechar", JSON.stringify(fc79a));
await rpcOk("venda depois do fechamento", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000f279", forma_pagamento: "dinheiro", itens: [{ produto_id: p79.id, quantidade: 1, preco_unitario: 10 }] });
num((await rpc("caixa_fechamento_previa", {})).vendas_depois_do_fechamento) === 1 ? pass("avisa 1 venda depois do fechamento") : bad("vendas depois");
const fc79b = await rpcOk("fecha de novo (faltaram R$ 5)", "caixa_fechar", { troco_inicial: 50, contado_dinheiro: 50 + num(pv79.vendas_dinheiro) + 10 - 5, fica_na_gaveta: 40 });
fc79b && num(fc79b.diferenca) === -5 && fc79b.historico.length === 1 ? pass("diferença −5 e o fechamento anterior fica no histórico") : bad("refechar", JSON.stringify(fc79b));
await rpcErr("fica na gaveta maior que o contado", "caixa_fechar", { troco_inicial: 0, contado_dinheiro: 10, fica_na_gaveta: 20 }, /maior que o contado/);
await rpcErr("dia que ainda não chegou", "caixa_fechar", { dia: "2099-01-01", contado_dinheiro: 0 }, /ainda não chegou/);
(await rpc("caixa_fechamentos", {})).length >= 1 ? pass("lista dos fechamentos") : bad("lista fechamentos");
await asSuper();
await expectErr("fechamento não se apaga", "delete from deusede.caixa_fechamentos", /não se apaga/);
await as(LEITOR);
await rpcErr("leitor não fecha caixa", "caixa_fechar", { contado_dinheiro: 0 }, /administrador/);
await asSuper();

console.log("\n81) CHURRASQUINHO E VENDAS BRASEIRO (0077)");
await as(ADMIN);
const cat80 = await rpcOk("catálogo do churrasquinho", "churrasquinho_catalogo", {});
cat80 && cat80.tipos.length === 4 && cat80.sabores.length === 6 && num(cat80.tipos.find((t) => t.codigo === "simples").preco) === 12 ? pass("4 tipos (Simples R$ 12…) e 6 sabores iniciais") : bad("catálogo", JSON.stringify(cat80));
const c80 = await rpcOk("muda: Simples R$ 13, novo tipo Duplo, sabor novo Picanha, tira Misto", "churrasquinho_salvar", {
  tipos: [...cat80.tipos.map((t) => ({ ...t, preco: t.codigo === "simples" ? 13 : t.preco })), { nome: "Duplo", preco: 20 }],
  sabores: [...cat80.sabores.filter((x) => x.nome !== "Misto"), { nome: "Picanha" }] });
const cat80b = await rpc("churrasquinho_catalogo", {});
num(cat80b.tipos.find((t) => t.codigo === "simples").preco) === 13 && cat80b.tipos.some((t) => t.codigo === "duplo") && !cat80b.sabores.some((x) => x.nome === "Misto") && cat80b.sabores.some((x) => x.nome === "Picanha")
  ? pass("preço novo, tipo Duplo, Picanha entra e Misto sai do PDV") : bad("salvar catálogo", JSON.stringify(cat80b));
(await rpc("churrasquinho_catalogo", { todos: true })).sabores.some((x) => x.nome === "Misto" && !x.ativo) ? pass("Misto fica guardado como desativado (nada se apaga)") : bad("desativado");
const c80c = await rpcOk("tipo novo com acento (Coração Ú)", "churrasquinho_salvar", { tipos: [...cat80b.tipos, { nome: "Coração Ú", preco: 15 }], sabores: cat80b.sabores });
c80c && c80c.tipos.some((t) => t.codigo === "coracao_u" && t.ativo) ? pass("o código do tipo novo sai sem acento (coracao_u)") : bad("código com acento", JSON.stringify(c80c?.tipos));
await rpcErr("sabor com \"·\" é recusado (separa sabor e tipo no nome da venda)", "churrasquinho_salvar", { tipos: cat80b.tipos, sabores: [{ nome: "Carne · Dupla" }] }, /não pode ter/);
await rpcErr("preço acima de R$ 1.000 é recusado com aviso", "churrasquinho_salvar", { tipos: [{ nome: "Gigante", preco: 5000 }], sabores: cat80b.sabores }, /Preço inválido/);
await rpcOk("volta o catálogo sem o tipo de teste", "churrasquinho_salvar", { tipos: cat80b.tipos, sabores: cat80b.sabores });
const antes80 = num((await rpc("braseiro_vendas_churrasquinho", {})).total);
await rpcOk("venda: 3 Churrasquinho · Carne · Simples (sem estoque, como 'Outro')", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000c080", forma_pagamento: "dinheiro",
  itens: [{ descricao: "Churrasquinho · Carne · Simples", quantidade: 3, preco_unitario: 13 }, { descricao: "espetinho completo", quantidade: 2, preco_unitario: 25 }, { descricao: "Salgadinho Churrasco", quantidade: 1, preco_unitario: 2 }] });
const v80 = await rpc("braseiro_vendas_churrasquinho", {});
num(v80.total) === antes80 + 5 ? pass("conta 3 novos + 2 antigos (o salgadinho de churrasco não entra)") : bad("contagem", JSON.stringify(v80).slice(0, 300));
v80.por_sabor.some((x) => x.sabor === "Carne" && num(x.qtd) >= 3) && v80.por_tipo.some((x) => x.tipo === "Completo" && num(x.qtd) >= 2) ? pass("separa por sabor (Carne) e por tipo (Completo)") : bad("por tipo/sabor", JSON.stringify(v80.por_tipo));
await as(LEITOR);
await rpcOk("leitor (PDV) lê o catálogo", "churrasquinho_catalogo", {});
await rpcErr("leitor não muda o catálogo", "churrasquinho_salvar", { tipos: [], sabores: [] }, /administrador/);
await asSuper();

console.log("\n82) BRASEIRO ANTIGO APAGADO (0078)");
await asSuper();
const sobra82 = await one(`select
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'deusede' and c.relkind = 'r' and c.relname like 'braseiro%' and c.relname <> 'braseiro_notas') tabelas,
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('deusede', 'public') and p.proname like 'braseiro%' and p.proname !~ '^braseiro_notas?_') funcoes,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('deusede', 'public') and p.prosrc ~* 'braseiro_(itens|vendas|insumos|movimentos|cardapio_info|pedidos)\\M') citam`);
sobra82.tabelas === 0 ? pass("nenhuma tabela do Braseiro antigo") : bad("tabelas do Braseiro", sobra82.tabelas);
sobra82.funcoes === "deusede.braseiro_vendas_churrasquinho" ? pass("das funções braseiro_* só fica a braseiro_vendas_churrasquinho (sem as públicas das entregas)") : bad("funções do Braseiro", sobra82.funcoes);
sobra82.citam === 0 ? pass("nenhuma função da DEU SEDE! cita tabela do Braseiro antigo") : bad("funções citando o Braseiro", sobra82.citam);
!(await one("select deusede.funcoes_offline() f")).f.includes("braseiro_registrar_venda_pdv") ? pass("envio sem internet sem a venda do PDV antigo do Braseiro") : bad("funcoes_offline");
await as(ADMIN);
const p82 = await rpcOk("produto para juntar", "salvar_produto", { nome: "Junta 82 origem", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1 });
const q82 = await rpcOk("produto destino", "salvar_produto", { nome: "Junta 82 destino", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1 });
await rpcOk("juntar produtos continua funcionando", "juntar_produtos", { origem_id: p82.id, destino_id: q82.id });
const x82 = await rpcOk("excluir produto de vez continua funcionando", "excluir_produtos_de_vez", { ids: [q82.id] });
x82?.excluidos?.includes("Junta 82 destino") ? pass("produto excluído") : bad("excluir de vez", JSON.stringify(x82));
await asSuper();

console.log("\n83) CHURRASQUINHO PUXA O PREÇO DO PRODUTO (0079)");
await as(ADMIN);
const es83 = await rpcOk("produto Espetinho 81 (R$ 15)", "salvar_produto", { nome: "Espetinho 81", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 15 });
const cat83 = await rpc("churrasquinho_catalogo", { todos: true });
cat83.produtos.some((x) => x.id === es83.id) ? pass("lista o espetinho para ligar") : bad("produtos para ligar", JSON.stringify(cat83.produtos));
await rpcOk("liga o tipo Simples ao Espetinho 81", "churrasquinho_salvar", { tipos: cat83.tipos.filter((t) => t.ativo).map((t) => ({ ...t, produto_id: t.codigo === "simples" ? es83.id : null })), sabores: cat83.sabores.filter((x) => x.ativo) });
let s83 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s83.preco) === 15 && s83.produto_nome === "Espetinho 81" ? pass("Simples vale R$ 15 (preço do produto)") : bad("preço do produto", JSON.stringify(s83));
await rpcOk("muda o preço do produto para R$ 16", "salvar_produto", { ...es83, preco_venda: 16 });
s83 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s83.preco) === 16 ? pass("mudou em Produtos, o churrasquinho muda junto") : bad("seguir produto", JSON.stringify(s83));
const est83 = await one(`select count(*) c from deusede.estoque_movimentos where produto_id = '${es83.id}'`);
num(est83.c) === 0 ? pass("o churrasquinho não mexe no estoque do produto") : bad("estoque mexeu");
const rep83 = await rpcOk("produto repetido Espetinho 83 (R$ 18)", "salvar_produto", { nome: "Espetinho 83 repetido", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 18 });
let c83 = await rpc("churrasquinho_catalogo", { todos: true });
const ligar83 = (cat, cod, prod) => ({ tipos: cat.tipos.filter((t) => t.ativo).map((t) => ({ ...t, preco: t.preco_proprio, produto_id: t.codigo === cod ? prod : t.produto_id })), sabores: cat.sabores.filter((x) => x.ativo) });
await rpcOk("liga o Simples ao repetido", "churrasquinho_salvar", ligar83(c83, "simples", rep83.id));
await rpcOk("junta o repetido no Espetinho 81", "juntar_produtos", { origem_id: rep83.id, destino_id: es83.id });
s83 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
s83.produto_id === es83.id && num(s83.preco) === 16 ? pass("juntar produtos leva a ligação do churrasquinho para o que fica") : bad("juntar e ligação", JSON.stringify(s83));
await rpcErr("preço próprio acima de R$ 1.000 é recusado mesmo com produto ligado", "churrasquinho_salvar", { tipos: [{ nome: "Simples", codigo: "simples", preco: 5000, produto_id: es83.id }], sabores: c83.sabores.filter((x) => x.ativo) }, /Preço inválido/);
await rpcOk("desativa o Espetinho 81", "definir_ativo", { tabela: "produtos", id: es83.id, ativo: false });
s83 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s83.preco) === num(s83.preco_proprio) && !s83.produto_nome ? pass("produto desativado: o Simples volta ao preço próprio") : bad("produto desativado", JSON.stringify(s83));
c83 = await rpc("churrasquinho_catalogo", { todos: true });
await rpcErr("não liga tipo a produto desativado", "churrasquinho_salvar", ligar83(c83, "simples", es83.id), /desativado/);
await rpcOk("tira as ligações de teste", "churrasquinho_salvar", { tipos: c83.tipos.filter((t) => t.ativo).map((t) => ({ ...t, preco: t.preco_proprio, produto_id: null })), sabores: c83.sabores.filter((x) => x.ativo) });
await asSuper();

console.log("\n84) VENDAS BRASEIRO COM O VALOR DE VENDA (0080)");
await as(ADMIN);
const antes84 = await rpcOk("Vendas Braseiro antes", "braseiro_vendas_churrasquinho", {});
const linha84 = (lista, campo, nome) => lista.find((x) => x[campo] === nome) ?? { qtd: 0, valor: 0 };
await rpcOk("venda: 2 Churrasquinho · Frango · Completo (R$ 25) + 1 espetinho simples (R$ 12), desconto R$ 5", "registrar_venda", {
  chave_idempotencia: "00000000-0000-0000-0000-00000000c084", forma_pagamento: "dinheiro", desconto: 5,
  itens: [{ descricao: "Churrasquinho · Frango · Completo", quantidade: 2, preco_unitario: 25 }, { descricao: "espetinho simples", quantidade: 1, preco_unitario: 12 }, { descricao: "Salgadinho Churrasco", quantidade: 1, preco_unitario: 3 }] });
const v84 = await rpc("braseiro_vendas_churrasquinho", {});
num(v84.total) === num(antes84.total) + 3 && num(v84.valor) === num(antes84.valor) + 62
  ? pass("quantidade +3 e valor de venda +R$ 62 (2 × 25 + 12; o salgadinho não entra)") : bad("valor total", JSON.stringify([antes84.total, antes84.valor, v84.total, v84.valor]));
num(linha84(v84.por_tipo, "tipo", "Completo").valor) === num(linha84(antes84.por_tipo, "tipo", "Completo").valor) + 50
  && num(linha84(v84.por_tipo, "tipo", "Simples").valor) === num(linha84(antes84.por_tipo, "tipo", "Simples").valor) + 12
  ? pass("por tipo: Completo +R$ 50, Simples +R$ 12") : bad("valor por tipo", JSON.stringify(v84.por_tipo));
num(linha84(v84.por_sabor, "sabor", "Frango").valor) === num(linha84(antes84.por_sabor, "sabor", "Frango").valor) + 50 ? pass("por sabor: Frango +R$ 50") : bad("valor por sabor", JSON.stringify(v84.por_sabor));
Math.abs(v84.por_dia.reduce((s, d) => s + num(d.valor), 0) - num(v84.valor)) < 0.005 ? pass("a soma dos dias bate com o total") : bad("soma por dia", JSON.stringify(v84.por_dia));
v84.itens.some((x) => x.nome === "Churrasquinho · Frango · Completo" && num(x.qtd) === 2 && num(x.preco) === 25 && num(x.valor) === 50)
  ? pass("cada venda: 2 × R$ 25 = R$ 50") : bad("item com valor", JSON.stringify(v84.itens.slice(0, 3)));
num(v84.vendas_com_desconto) === num(antes84.vendas_com_desconto) + 1 ? pass("conta a venda com desconto (o desconto não sai do valor)") : bad("vendas com desconto", JSON.stringify([antes84.vendas_com_desconto, v84.vendas_com_desconto]));
await as(LEITOR);
await rpcErr("leitor (PDV) não vê as Vendas Braseiro", "braseiro_vendas_churrasquinho", {}, /administrador/);
await asSuper();

console.log("\n85) NOTAS DE GASTOS DO BRASEIRO (0081)");
await as(ADMIN);
const g85a = await rpc("braseiro_vendas_churrasquinho", {});
const n85 = await rpcOk("lança nota de R$ 150,50 (carne)", "braseiro_nota_lancar", { fornecedor: "Açougue", numero: "123", descricao: "5 kg de alcatra", valor: 150.5, quem: "Matheus", chave_idempotencia: "00000000-0000-0000-0000-00000000b085" });
(await rpc("braseiro_nota_lancar", { descricao: "5 kg de alcatra", valor: 150.5, chave_idempotencia: "00000000-0000-0000-0000-00000000b085" })).id === n85.id ? pass("enviar 2 vezes não duplica") : bad("duplicou nota");
const g85 = await rpc("braseiro_vendas_churrasquinho", {});
num(g85.gastos) === num(g85a.gastos) + 150.5 && Math.abs(num(g85.ganho) - (num(g85.valor) - num(g85.gastos))) < 0.001 && num(g85.valor) > 0
  ? pass("gastos +150,50 e ganho = vendido − notas") : bad("ganho", JSON.stringify({ v: g85.valor, g: g85.gastos, ganho: g85.ganho }));
g85.notas.some((x) => x.id === n85.id && x.quem === "Matheus") ? pass("nota aparece com quem lançou") : bad("lista notas");
num(g85.total) === num(g85a.total) && num(g85.valor) === num(g85a.valor) && "vendas_com_desconto" in g85 && g85.itens.every((x) => "preco" in x) && g85.por_sabor.every((x) => "valor" in x)
  ? pass("continua com tudo da 0080 (quantidade, valor, desconto, preço de cada venda)") : bad("perdeu campo da 0080", JSON.stringify(Object.keys(g85)));
num(g85.por_dia.find((d) => d.dia === n85.dia)?.gastos) >= 150.5 ? pass("gastos aparecem no dia da nota") : bad("gastos do dia", JSON.stringify(g85.por_dia));
// nota num dia sem venda de churrasquinho também aparece no "Por dia"
const dia85 = (await one(`select (deusede.data_brasil(now()) - 20)::text d`)).d;
const n85b = await rpcOk("nota de 20 dias atrás", "braseiro_nota_lancar", { descricao: "carvão", valor: 30, dia: dia85 });
const d85 = (await rpc("braseiro_vendas_churrasquinho", {})).por_dia.find((d) => d.dia === dia85);
d85 && num(d85.gastos) === 30 + num(g85a.por_dia.find((d) => d.dia === dia85)?.gastos ?? 0) ? pass("dia só com nota aparece no Por dia") : bad("dia da nota", JSON.stringify(d85));
await rpcOk("cancela a nota antiga", "braseiro_nota_cancelar", { id: n85b.id, motivo: "teste" });
await rpcErr("cancelar 2 vezes", "braseiro_nota_cancelar", { id: n85b.id, motivo: "de novo" }, /já foi cancelada/);
await rpcErr("nota sem valor", "braseiro_nota_lancar", { descricao: "carvão" }, /valor final/);
await rpcErr("nota no futuro", "braseiro_nota_lancar", { descricao: "carvão", valor: 10, dia: "2099-01-01" }, /futuro/);
await rpcErr("cancelar sem motivo", "braseiro_nota_cancelar", { id: n85.id }, /motivo/);
await rpcOk("cancela a nota", "braseiro_nota_cancelar", { id: n85.id, motivo: "lançada errada" });
num((await rpc("braseiro_vendas_churrasquinho", {})).gastos) === num(g85a.gastos) ? pass("cancelada não conta no ganho") : bad("cancelada contou");
await asSuper();
await expectErr("nota não se apaga", "delete from deusede.braseiro_notas", /não se apaga/);
// rodar de novo a 0078 (apaga o Braseiro antigo) e a 0081 não mexe nas notas
await db.exec(readFileSync(new URL("0078_apagar_braseiro_antigo.sql", dir), "utf8"));
await db.exec(readFileSync(new URL("0081_braseiro_notas_gasto.sql", dir), "utf8"));
const sobra85 = await one(`select (select count(*)::int from deusede.braseiro_notas where id = '${n85.id}' and cancelada) nota,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'deusede' and p.proname in ('braseiro_nota_lancar', 'braseiro_nota_cancelar', 'braseiro_notas_sem_apagar')) funcoes`);
sobra85.nota === 1 && sobra85.funcoes === 3 ? pass("rodar a 0078 e a 0081 de novo mantém as notas e as funções") : bad("re-rodar apagou", JSON.stringify(sobra85));
await as(LEITOR);
await rpcErr("leitor não lança nota", "braseiro_nota_lancar", { descricao: "x x", valor: 1 }, /administrador/);
await asSuper();

console.log("\n86) CUSTO DO CHURRASQUINHO NA VENDA (0082)");
await as(ADMIN);
const es86 = await rpcOk("produto Espetinho 86 (custo R$ 6,50)", "salvar_produto", { nome: "Espetinho 86", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 14, custo_referencia: 6.5 });
await rpcOk("liga o Simples ao Espetinho 86", "churrasquinho_salvar", ligar83(await rpc("churrasquinho_catalogo", { todos: true }), "simples", es86.id));
const s86 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s86.custo) === 6.5 ? pass("o catálogo devolve o custo do tipo (R$ 6,50)") : bad("custo no catálogo", JSON.stringify(s86));
const v86 = await rpcOk("venda: 2 Carne Simples sem custo, 1 Frango Simples com custo R$ 4, \"espetinho 86\" digitado, 1 Completo (sem produto), 1 gelo", "registrar_venda", {
  chave_idempotencia: "00000000-0000-0000-0000-00000000c086", forma_pagamento: "dinheiro",
  itens: [
    { descricao: "Churrasquinho · Carne · Simples", quantidade: 2, preco_unitario: 14 },
    { descricao: "Churrasquinho · Frango · Simples", quantidade: 1, preco_unitario: 14, custo_unitario: 4 },
    { descricao: "espetinho 86", quantidade: 1, preco_unitario: 14 },
    { descricao: "Churrasquinho · Carne · Completo", quantidade: 1, preco_unitario: 25 },
    { descricao: "Gelo", quantidade: 1, preco_unitario: 5 },
  ] });
await asSuper();
const it86 = (await db.query(`select produto_nome, custo_unitario from deusede.venda_itens where venda_id = $1`, [v86.id])).rows;
const custo86 = (nome) => it86.find((x) => x.produto_nome === nome)?.custo_unitario ?? null;
num(custo86("Churrasquinho · Carne · Simples")) === 6.5 ? pass("churrasquinho sem custo pega o custo do produto do tipo") : bad("custo do Simples", JSON.stringify(it86));
num(custo86("Churrasquinho · Frango · Simples")) === 4 ? pass("custo mandado pelo PDV fica como veio") : bad("custo mandado", JSON.stringify(it86));
num(custo86("espetinho 86")) === 6.5 ? pass("nome do produto digitado à mão pega o custo") : bad("nome digitado", JSON.stringify(it86));
custo86("Churrasquinho · Carne · Completo") === null && custo86("Gelo") === null ? pass("tipo sem produto e item Outro comum ficam sem custo") : bad("custo indevido", JSON.stringify(it86));
num((await one(`select custo_total from deusede.vendas where id = $1`, [v86.id])).custo_total) === 23.5 ? pass("custo da venda = 2 × 6,50 + 4 + 6,50 = R$ 23,50") : bad("custo_total", JSON.stringify(await one(`select custo_total from deusede.vendas where id = $1`, [v86.id])));
await db.exec(readFileSync(new URL("0082_churrasquinho_custo.sql", dir), "utf8"));
const r86 = await one(`select (select count(*)::int from pg_trigger where tgname = 'venda_item_custo_churrasquinho') gatilhos,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(coalesce(p.proconfig, '{}'::text[])) c
    where n.nspname = 'deusede' and p.proname = 'churrasquinho_catalogo' and c ilike 'timezone=%') fuso`);
r86.gatilhos === 1 && r86.fuso === 1 ? pass("rodar a 0082 de novo: um gatilho só e o catálogo no horário de Brasília") : bad("re-rodar 0082", JSON.stringify(r86));
await as(LEITOR);
await expectErr("custo_churrasquinho não é chamada de fora", "select deusede.custo_churrasquinho('Churrasquinho · Carne · Simples')", /permission denied/i);
await as(ADMIN);
const c86 = await rpc("churrasquinho_catalogo", { todos: true });
await rpcOk("tira a ligação de teste", "churrasquinho_salvar", { tipos: c86.tipos.filter((t) => t.ativo).map((t) => ({ ...t, preco: t.preco_proprio, produto_id: null })), sabores: c86.sabores.filter((x) => x.ativo) });
await asSuper();

console.log("\n87) NENHUMA FUNÇÃO COM UPDATE/DELETE SEM WHERE (o Supabase recusa) (0084)");
{
  const fns = (await db.query("select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'deusede'")).rows;
  const ruins = [];
  for (const f of fns)
    for (const m of f.prosrc.matchAll(/\b(update\s+[\w."]+(?:\s+\w+)?\s+set\b|delete\s+from\s+[\w."]+)[^;]*;/gis))
      if (!/\bwhere\b/i.test(m[0]) && !/do\s*$/i.test(f.prosrc.slice(Math.max(0, m.index - 10), m.index))) ruins.push(`${f.proname}: ${m[0].replace(/\s+/g, " ").slice(0, 80)}`);
  ruins.length === 0 ? pass("todas as funções têm WHERE no UPDATE/DELETE") : bad("UPDATE/DELETE sem WHERE", ruins.join(" | "));
}

console.log("\n88) PDV VENDE MESMO SEM ESTOQUE: O SALDO FICA NEGATIVO (0085)");
await as(ADMIN);
{
  const p88 = await rpcOk("produto com 2 unidades (R$ 4,00)", "salvar_produto", {
    nome: "Produto Sem Estoque 88", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 4 });
  await rpcOk("entrada de 2 unidades (custo R$ 1,50)", "registrar_movimento_estoque", { produto_id: p88.id, tipo: "entrada", quantidade: 2, custo: 1.5 });
  const v88 = await rpcOk("vende 5 com saldo 2: não recusa", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p88.id, quantidade: 5 }] });
  num(v88?.total) === 20 && num(v88?.custo_total) === 7.5 ? pass("venda de R$ 20,00 com o custo da última entrada (5 × 1,50)") : bad("venda 88", JSON.stringify(v88 && [v88.total, v88.custo_total]));
  (await saldoDe(p88.id)) === -3 ? pass("estoque fica negativo: 2 − 5 = −3") : bad("saldo 88", await saldoDe(p88.id));
  const pdv88 = (await rpc("pdv_produtos", {})).find((x) => x.produto_id === p88.id);
  num(pdv88?.saldo_unidades) === -3 ? pass("PDV mostra o saldo −3") : bad("pdv 88", JSON.stringify(pdv88));
  const off88 = await rpcOk("venda feita sem internet também não é recusada no envio", "executar_offline", {
    chave: "88888888-8888-4888-8888-888888888888", funcao: "registrar_venda",
    payload: { forma_pagamento: "pix", itens: [{ produto_id: p88.id, quantidade: 1 }] } });
  off88?.id && (await saldoDe(p88.id)) === -4 ? pass("saldo −4") : bad("offline 88", await saldoDe(p88.id));
  await rpcOk("cancelar a venda devolve ao estoque", "cancelar_venda", { id: v88.id, motivo: "teste 0085" });
  (await saldoDe(p88.id)) === 1 ? pass("cancelada: −4 + 5 = 1") : bad("estorno 88", await saldoDe(p88.id));
  await rpcErr("item sem quantidade continua recusado", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p88.id, quantidade: 0 }] }, /sem quantidade/);
}
await asSuper();
{
  const r88 = await one(`select pg_get_functiondef('deusede.registrar_venda(jsonb)'::regprocedure) d,
    has_function_privilege('authenticated', 'deusede.registrar_venda(jsonb)', 'execute') auth`);
  !r88.d.includes("Estoque insuficiente") && r88.d.includes("0085") ? pass("registrar_venda sem a trava de estoque") : bad("trava ainda no registrar_venda");
  r88.auth ? pass("quem está logado continua podendo vender (permissão mantida)") : bad("permissão de registrar_venda");
  try { await db.exec(readFileSync(new URL("0085_vender_sem_estoque.sql", dir), "utf8")); bad("0085 rodou duas vezes sem avisar"); }
  catch (e) { /já removida/.test(e.message) ? pass("rodar só a 0085 de novo avisa que a trava já saiu") : bad("0085 de novo", e.message); }
}

console.log("\n89) SITE PARA OS CLIENTES (0086)");
{
  const site = async () => (await db.query("select public.deusede_site_cliente() as r")).rows[0].r;
  await as(null);
  (await site()).publicado === false ? pass("visitante: site desligado não mostra nada") : bad("site desligado mostrou");
  await expectErr("visitante não lê a configuração", "select deusede.site_config('{}'::jsonb)", /permission denied/);
  await as(LEITOR);
  await rpcErr("leitor não muda o site", "site_salvar", { nome: "X Loja" }, /administrador/);
  await as(ADMIN);
  const cfg = await rpcOk("ADM lê a configuração", "site_config", {});
  Array.isArray(cfg?.categorias) && cfg.categorias.length > 0 ? pass("configuração traz as categorias") : bad("categorias");
  await rpcErr("link do mapa sem https barrado", "site_salvar", { nome: "DEU SEDE!", mapa_link: "javascript:alert(1)" }, /https/);
  const pv = (await one("select pr.id, pr.categoria_id, pr.preco_venda from produtos pr where pr.ativo and pr.preco_venda is not null order by pr.nome limit 1"));
  const outraCat = cfg.categorias.find((c) => c.id !== pv.categoria_id && c.produtos > 0);
  await rpcOk("publica sem preço", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "(11) 99999-0000", instagram: "@deusede", mostrar_precos: false, categorias_ocultas: outraCat ? [outraCat.id] : [] });
  await as(null);
  let s1 = await site();
  s1.publicado && s1.info.whatsapp === "11999990000" && s1.info.instagram === "deusede" ? pass("visitante vê o site (WhatsApp só números, Instagram sem @)") : bad("site publicado", JSON.stringify(s1.info));
  s1.produtos.length > 0 && s1.produtos.every((x) => x.preco === null && x.preco_embalagem === null) ? pass("preço desligado: nenhum preço sai do banco") : bad("preço vazou", JSON.stringify(s1.produtos[0]));
  !outraCat || !s1.produtos.some((x) => x.categoria === outraCat.nome) ? pass("categoria escondida não aparece") : bad("categoria escondida apareceu");
  await as(ADMIN);
  await rpcOk("liga os preços", "site_salvar", { publicado: true, nome: "DEU SEDE!", mostrar_precos: true });
  await as(null);
  s1 = await site();
  s1.produtos.some((x) => x.id === pv.id && num(x.preco) === num(pv.preco_venda)) ? pass("preço ligado: mostra o preço do PDV") : bad("preço ligado");
  await expectErr("visitante não lê a tabela do site", "select * from deusede.site_info", /permission denied/);
  await as(ADMIN);
  await rpcOk("desliga o site de novo", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

console.log("\n90) FOTO E INFORMAÇÕES DOS PRODUTOS NO SITE (0087)");
{
  const site = async () => (await db.query("select public.deusede_site_cliente() as r")).rows[0].r;
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "11999990000", mostrar_precos: false, categorias_ocultas: [] });
  const lista = await rpcOk("ADM lista os produtos do site", "site_produtos_listar", {});
  const alvo = lista?.find((x) => x.no_site);
  alvo ? pass("lista traz produto que vai para o site") : bad("lista sem produto");
  const antes = await one("select count(*)::int n, sum(length(nome))::int t from produtos");
  const r1 = await rpcOk("põe foto e informação", "site_produto_salvar", { produto_id: alvo.produto_id, foto: "abc-123/foto.webp", info: "Gelada, pronta para beber", quem: "Matheus" });
  r1?.anterior == null ? pass("primeira foto: nada para apagar") : bad("anterior", JSON.stringify(r1));
  const r2 = await rpcOk("troca a foto", "site_produto_salvar", { produto_id: alvo.produto_id, foto: "def-456/nova.webp" });
  r2?.anterior === "abc-123/foto.webp" && r2.info === "Gelada, pronta para beber" ? pass("troca devolve a foto antiga e mantém a informação") : bad("troca", JSON.stringify(r2));
  await rpcErr("foto com caminho estranho barrada", "site_produto_salvar", { produto_id: alvo.produto_id, foto: "../../x.png" }, /Foto inválida/);
  const depois = await one("select count(*)::int n, sum(length(nome))::int t from produtos");
  antes.n === depois.n && antes.t === depois.t ? pass("cadastro de produtos intacto") : bad("produtos mudaram");
  await as(LEITOR);
  await rpcErr("leitor não põe foto", "site_produto_salvar", { produto_id: alvo.produto_id, info: "x" }, /administrador/);
  await as(null);
  const s1 = await site();
  const vis = s1.produtos.find((x) => x.id === alvo.produto_id);
  vis?.foto === "def-456/nova.webp" && vis.info === "Gelada, pronta para beber" && "marca" in vis && "volume" in vis ? pass("visitante vê foto, informação, marca e volume") : bad("site sem foto", JSON.stringify(vis));
  await expectErr("visitante não lê a tabela das fotos", "select * from deusede.site_produtos", /permission denied/);
  await as(ADMIN);
  const r3 = await rpcOk("tira a foto", "site_produto_salvar", { produto_id: alvo.produto_id, foto: null });
  r3?.anterior === "def-456/nova.webp" && r3.foto === null ? pass("tirar devolve a foto para apagar") : bad("tirar", JSON.stringify(r3));
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0088: RECEBER PARTE DA COMANDA — cada um paga o seu; o resto fica na mesa
{
  console.log("\n88) RECEBER PARTE DA COMANDA (0088)");
  await as(ADMIN);
  const m8 = await rpcOk("comanda da mesa 8", "comanda_abrir", { mesa: 8 });
  await rpcOk("lança 5 cervejas (2 + 3) e 1 porção", "comanda_adicionar_itens", { comanda_id: m8.id, itens: [{ produto_id: p74.id, quantidade: 2, preco_unitario: 8 }, { produto_id: p74.id, quantidade: 3, preco_unitario: 8 }, { descricao: "Porção 88", quantidade: 1, preco_unitario: 12 }] });
  const lista8 = async () => (await rpc("comandas_listar", {})).comandas.find((c) => c.id === m8.id);
  let c8 = await lista8();
  const linha3 = c8.itens.find((i) => num(i.quantidade) === 3);
  const linha2 = c8.itens.find((i) => num(i.quantidade) === 2);
  const porcao = c8.itens.find((i) => i.descricao === "Porção 88");
  const est0 = await est74();
  const v1 = "00000000-0000-0000-0000-00000000a088";
  await rpcOk("venda de 4 cervejas (parte)", "registrar_venda", { chave_idempotencia: v1, forma_pagamento: "dinheiro", itens: [{ produto_id: p74.id, quantidade: 4, preco_unitario: 8 }] });
  const r1 = await rpcOk("baixa: 3 de uma linha + 1 da outra", "comanda_baixar_itens", { id: m8.id, venda_chave: v1, itens: [{ item_id: linha3.id, quantidade: 3 }, { item_id: linha2.id, quantidade: 1 }] });
  await rpcOk("baixa de novo (fila repetida)", "comanda_baixar_itens", { id: m8.id, venda_chave: v1, itens: [{ item_id: linha3.id, quantidade: 3 }, { item_id: linha2.id, quantidade: 1 }] });
  c8 = await lista8();
  r1?.fechou === false && c8 && c8.itens.length === 2 && num(c8.itens.find((i) => i.id === linha2.id)?.quantidade) === 1 && !c8.itens.some((i) => i.id === linha3.id) && num(c8.total) === 20
    ? pass("sobra 1 cerveja e a porção (R$ 20); repetir não tira de novo") : bad("baixa parcial", JSON.stringify(c8));
  (await est74()) === est0 - 4 ? pass("estoque só pela venda (−4)") : bad("estoque baixa parcial");
  const v2 = "00000000-0000-0000-0000-00000000b088";
  await rpcErr("sem chave da venda", "comanda_baixar_itens", { id: m8.id, itens: [] }, /chave/);
  const r2 = await rpcOk("baixa do resto", "comanda_baixar_itens", { id: m8.id, venda_chave: v2, itens: [{ item_id: linha2.id, quantidade: 1 }, { item_id: porcao.id, quantidade: 1 }] });
  r2?.fechou === true && !(await lista8()) ? pass("sem itens: a comanda fecha e sai da lista") : bad("não fechou", JSON.stringify(r2));
  await rpcOk("baixa em comanda fechada não trava a fila", "comanda_baixar_itens", { id: m8.id, venda_chave: "00000000-0000-0000-0000-00000000c088", itens: [] });
  // (a seção 82 roda a 0078 de novo, que reescreve a lista; a 0088 roda de novo sem erro)
  await asSuper();
  try { await db.exec(readFileSync(new URL("0088_comanda_receber_parte.sql", dir), "utf8")); pass("0088 roda de novo sem erro"); } catch (e) { bad("0088 de novo", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  (await one(`select array_to_string(deusede.funcoes_offline(), ',') l`)).l.includes('comanda_baixar_itens') ? pass("funciona sem internet (fila)") : bad("fora da fila");
  await as(LEITOR);
  await rpcErr("leitor não recebe parte", "comanda_baixar_itens", { id: m8.id, venda_chave: v2, itens: [] }, /permissão/);
  await asSuper();
}

// 0089: CUPONS E PROMOÇÕES NO SITE — promoções do PDV e combos ativos, sem custo
{
  console.log("\n91) CUPONS E PROMOÇÕES NO SITE (0089)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0089_site_cupons_promocoes.sql", dir), "utf8")); pass("0089 roda (de novo) sem erro"); } catch (e) { bad("0089", e.message); }
  await db.exec("set search_path = deusede, public");
  const site = async () => (await db.query("select public.deusede_site_cliente() as r")).rows[0].r;
  await as(ADMIN);
  const b89 = await rpcOk("cerveja 89", "salvar_produto", { nome: "Cerveja Site 89", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 9 });
  const g89 = await rpcOk("gelo 89 (sem estoque)", "salvar_produto", { nome: "Gelo Site 89", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 5 });
  await rpcOk("entrada cerveja 89", "registrar_movimento_estoque", { produto_id: b89.id, tipo: "entrada", quantidade: 12, custo: 6 });
  const pr89 = await rpcOk("promoção 6 por R$ 48", "salvar_promocao_produto", { produto_id: b89.id, quantidade: 6, preco: 48 });
  const c89 = await rpcOk("combo 89", "salvar_combo", { nome: "Combo Site 89", grupo: "Cerveja", linha: "Clássica", preco: 60, itens: [{ produto_id: b89.id, quantidade: 6 }, { produto_id: g89.id, quantidade: 2 }] });
  await rpcOk("publica o site com preços", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "11999990000", mostrar_precos: true, categorias_ocultas: [] });
  await as(null);
  let s89 = await site();
  const pm = s89.promocoes?.find((x) => x.produto_id === b89.id);
  pm && num(pm.preco) === 48 && num(pm.preco_normal) === 54 && pm.quantidade === 6 && pm.disponivel === true
    ? pass("visitante vê a promoção: 6 por R$ 48 (normal R$ 54), tem no estoque") : bad("promoção no site", JSON.stringify(pm));
  const cb = s89.combos?.find((x) => x.id === c89.id);
  cb && num(cb.preco) === 60 && cb.grupo === "Cerveja" && cb.itens?.length === 2 && cb.disponivel === false
    ? pass("visitante vê o combo com os itens; sem gelo, aparece em falta") : bad("combo no site", JSON.stringify(cb));
  !/custo|desconto_lucro|margem|contribuicao/.test(JSON.stringify({ p: s89.promocoes, c: s89.combos })) ? pass("site não mostra custo nem margem") : bad("site expôs custo");
  await as(ADMIN);
  await rpcOk("esconde os preços", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "11999990000", mostrar_precos: false, categorias_ocultas: [] });
  await rpcOk("desliga a promoção", "salvar_promocao_produto", { ...pr89, ativo: false });
  await as(null);
  s89 = await site();
  !s89.promocoes.some((x) => x.produto_id === b89.id) ? pass("promoção desligada sai do site na hora") : bad("promoção desligada no site");
  s89.combos.find((x) => x.id === c89.id)?.preco === null ? pass("sem 'mostrar preços', o combo vai sem preço") : bad("preço do combo vazou");
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await as(null);
  s89 = await site();
  s89.publicado === false && !("combos" in s89) ? pass("site desligado não manda promoções nem combos") : bad("site desligado", JSON.stringify(s89));
  await asSuper();
}

// 0090: O QUE OS CLIENTES PROCURAM — só o termo e a hora
{
  console.log("\n92) BUSCAS DOS CLIENTES NO SITE (0090)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0090_site_buscas.sql", dir), "utf8")); pass("0090 roda (de novo) sem erro"); } catch (e) { bad("0090", e.message); }
  await db.exec("set search_path = deusede, public");
  const conta = async () => { await asSuper(); const n = (await one("select count(*)::int n from deusede.site_buscas")).n; await as(null); return n; };
  const n0 = await conta();
  await as(null);
  await db.query("select public.deusede_site_registrar_busca($1)", ["Cerveja"]);
  (await conta()) === n0 ? pass("site desligado: busca não é guardada") : bad("guardou com site desligado");
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "11999990000", mostrar_precos: true, categorias_ocultas: [] });
  await as(null);
  await db.query("select public.deusede_site_registrar_busca($1)", ["  CERVEJA   site 89 "]);
  await db.query("select public.deusede_site_registrar_busca($1)", ["cerveja site 89"]);
  await db.query("select public.deusede_site_registrar_busca($1)", ["x"]);
  await db.query("select public.deusede_site_registrar_busca($1)", ["Licor Inexistente"]);
  (await conta()) === n0 + 3 ? pass("visitante grava 3 buscas (a de 1 letra não conta)") : bad("buscas", await conta());
  await expectErr("visitante não lê as buscas", "select * from deusede.site_buscas", /permission denied/);
  await asSuper();
  const cols = (await db.query("select column_name from information_schema.columns where table_schema='deusede' and table_name='site_buscas' order by 1")).rows.map((r) => r.column_name).join(",");
  cols === "criado_em,id,termo" ? pass("só termo e hora (sem dado pessoal)") : bad("colunas", cols);
  await as(LEITOR);
  const r = await rpcOk("ADM/leitor vê o resumo", "site_buscas_resumo", { dias: 30 });
  const t1 = r?.termos?.find((x) => x.termo === "cerveja site 89");
  const t2 = r?.termos?.find((x) => x.termo === "licor inexistente");
  t1?.vezes === 2 && t1.achou === true && t2?.achou === false ? pass("resumo junta o termo (2×) e marca o que não tem produto") : bad("resumo", JSON.stringify(r));
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0091: ENTREGA E PEDIDOS PELO SITE
{
  console.log("\n93) ENTREGA E PEDIDOS PELO SITE (0091)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0091_site_entrega_pedidos.sql", dir), "utf8")); pass("0091 roda (de novo) sem erro"); } catch (e) { bad("0091", e.message); }
  await db.exec("set search_path = deusede, public");
  const pub = async (sql, params) => { await as(null); return (await db.query(sql, params)).rows[0]; };
  const enviar = (p) => db.query("select public.deusede_site_enviar_pedido($1::jsonb) as r", [JSON.stringify(p)]).then((r) => r.rows[0].r);
  const prod = await one("select id, nome, preco_venda::float8 preco, preco_venda_embalagem::float8 pe from deusede.produtos where ativo and preco_venda is not null order by nome limit 1");
  // distância: ~1,11 km por 0,01° de latitude
  const km = (await one("select deusede.distancia_km(-3.68, -53.73, -3.70, -53.73)::float8 d")).d;
  Math.abs(km - 2.22) < 0.02 ? pass(`distância em linha reta: ${km} km`) : bad("distância", km);
  const tx = (await one(`select deusede.taxa_por_distancia('[{"ate_km":3,"taxa":5},{"ate_km":5,"taxa":8}]', 4)::float8 t, deusede.taxa_por_distancia('[{"ate_km":3,"taxa":5}]', 9) f`));
  tx.t === 8 && tx.f === null ? pass("taxa pela faixa (4 km → R$ 8; fora da área → nada)") : bad("taxa", JSON.stringify(tx));

  let r = await pub("select public.deusede_site_entrega() r");
  r.r.ativo === false ? pass("site desligado: sem entrega") : bad("entrega com site desligado", JSON.stringify(r));
  await as(LEITOR);
  await rpcErr("leitor não muda a entrega", "site_entrega_salvar", { ativo: false }, /administrador/);
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, categorias_ocultas: [] });
  await rpcErr("não liga entrega sem ponto da loja", "site_entrega_salvar", { ativo: true, faixas: [{ ate_km: 3, taxa: 5 }] }, /ponto da loja/);
  await rpcErr("não deixa sem jeito de pedir", "site_entrega_salvar", { pedido_app: false, pedido_whatsapp: false }, /pelo menos um jeito/);
  const cfg = await rpcOk("ADM salva entrega (faixas fora de ordem)", "site_entrega_salvar", { ativo: true, loja_lat: -3.68, loja_lng: -53.73, faixas: [{ ate_km: 5, taxa: 8 }, { ate_km: 3, taxa: 5 }], quem: "Matheus" });
  cfg?.faixas?.[0]?.ate_km === 3 ? pass("faixas ficam em ordem de km") : bad("ordem", JSON.stringify(cfg?.faixas));
  r = await pub("select public.deusede_site_entrega() r");
  r.r.ativo === true && r.r.loja?.lat === -3.68 ? pass("visitante vê a entrega ligada e o ponto da loja") : bad("entrega pública", JSON.stringify(r));

  await as(null);
  const base = { nome: "Cliente Teste", telefone: "(93) 99999-1234", forma_pagamento: "pix", itens: [{ produto_id: prod.id, quantidade: 2 }] };
  const p1 = await enviar({ ...base, tipo: "entrega", endereco: "Rua A, 100", lat: -3.70, lng: -53.73, itens: [{ produto_id: prod.id, quantidade: 2, preco: 0.01 }] }).catch((e) => bad("pedido entrega", e.message));
  p1 && Number(p1.taxa_entrega) === 5 && Math.abs(Number(p1.subtotal) - prod.preco * 2) < 0.001 ? pass(`pedido com entrega: taxa R$ 5 (${p1.distancia_km} km) e preço do cadastro`) : bad("pedido 1", JSON.stringify(p1));
  const p2 = await enviar({ ...base, tipo: "entrega", endereco: "Sítio longe", lat: -3.80, lng: -53.73 }).then(() => null, (e) => e.message);
  /Fora da nossa área/.test(p2 ?? "") ? pass("longe demais: fora da área") : bad("fora da área", p2);
  const p3 = await enviar({ ...base, tipo: "entrega", endereco: "Rua sem GPS, 5" }).catch((e) => bad("sem gps", e.message));
  p3 && p3.taxa_entrega === null ? pass("sem localização: taxa a combinar") : bad("sem gps", JSON.stringify(p3));
  const p4 = await enviar({ ...base, tipo: "retirada", lat: 1, lng: 1 }).catch((e) => bad("retirada", e.message));
  p4 && p4.taxa_entrega === null ? pass("retirar na loja: sem taxa") : bad("retirada", JSON.stringify(p4));
  const p5 = await enviar({ ...base, tipo: "entrega", endereco: "" }).then(() => null, (e) => e.message);
  /endereço/.test(p5 ?? "") ? pass("entrega pede endereço") : bad("endereço", p5);
  const p6 = await enviar({ ...base, telefone: "123", tipo: "retirada" }).then(() => null, (e) => e.message);
  /Telefone/.test(p6 ?? "") ? pass("telefone sem DDD barrado") : bad("telefone", p6);
  await expectErr("visitante não lê a tabela de pedidos", "select * from deusede.site_pedidos", /permission denied/);
  const sit = await pub("select public.deusede_site_pedido_situacao($1) r", [p1.id]);
  sit.r?.status === "novo" ? pass("cliente acompanha o pedido pelo id") : bad("situação", JSON.stringify(sit));

  await as(SEM_PERFIL);
  const lista = await rpcOk("vendedor vê os pedidos do site", "site_pedidos_listar", { abertos: true });
  lista?.novos >= 3 ? pass(`${lista.novos} pedidos novos`) : bad("lista", JSON.stringify(lista));
  await rpcErr("retirada não 'sai para entrega'", "site_pedido_status", { id: p4.id, status: "saiu" }, /não sai/);
  await rpcErr("cancelar pede motivo", "site_pedido_status", { id: p4.id, status: "cancelado" }, /motivo/);
  await rpcOk("aceita", "site_pedido_status", { id: p1.id, status: "aceito" });
  await rpcOk("saiu para entrega", "site_pedido_status", { id: p1.id, status: "saiu" });
  await rpcOk("concluído (venda no caixa)", "site_pedido_status", { id: p1.id, status: "concluido", venda_chave: "00000000-0000-0000-0000-000000000123" });
  await rpcErr("concluído não volta", "site_pedido_status", { id: p1.id, status: "novo" }, /já foi concluído/);

  await as(ADMIN);
  await rpcOk("desliga pedido pelo app", "site_entrega_salvar", { ativo: false, pedido_app: false, pedido_whatsapp: true });
  await as(null);
  const p7 = await enviar({ ...base, tipo: "retirada" }).then(() => null, (e) => e.message);
  /desligado/.test(p7 ?? "") ? pass("pedido pelo app desligado: barrado") : bad("app desligado", p7);
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0092: MOTOBOYS
{
  console.log("\n94) MOTOBOYS (0092)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0092_motoboys.sql", dir), "utf8")); pass("0092 roda (de novo) sem erro"); } catch (e) { bad("0092", e.message); }
  await db.exec("set search_path = deusede, public");
  const pubq = async (sql, params) => { await as(null); return (await db.query(sql, params)).rows[0].r; };
  const pubErr = async (msg, sql, params, re) => { await as(null); await expectErr(msg, sql, re, params); };
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, categorias_ocultas: [] });
  await rpcOk("entrega ligada", "site_entrega_salvar", { ativo: true, pedido_app: true, loja_lat: -3.68, loja_lng: -53.73, faixas: [{ ate_km: 3, taxa: 5 }] });
  const r1 = await pubq("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ nome: "João Moto", telefone: "93 98888-0001", bairro: "Centro", tem_moto: true, tem_cnh: true })]);
  r1?.ok && !r1.ja_cadastrado ? pass("motoboy se cadastra pelo site") : bad("cadastro", JSON.stringify(r1));
  const r2 = await pubq("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ nome: "João Moto", telefone: "93988880001", bairro: "Centro" })]);
  r2?.ja_cadastrado ? pass("mesmo WhatsApp não duplica") : bad("duplicou", JSON.stringify(r2));
  await pubErr("cadastro sem bairro barrado", "select public.deusede_site_cadastrar_motoboy($1::jsonb)", [JSON.stringify({ nome: "Zé", telefone: "93988880002" })], /nome completo|bairro/);
  await as(LEITOR);
  await rpcErr("leitor não aprova motoboy", "motoboy_salvar", { nome: "X", telefone: "93988880003" }, /administrador/);
  await as(ADMIN);
  let lista = await rpcOk("ADM lista motoboys", "motoboys_listar", {});
  const joao = lista?.motoboys?.find((m) => m.telefone === "93988880001");
  joao?.status === "candidato" && joao.acesso ? pass("chega como candidato, com link") : bad("candidato", JSON.stringify(joao));
  await rpcOk("aprova o João", "motoboy_salvar", { ...joao, status: "ativo" });
  const maria = await rpcOk("cadastra a Maria pelo ADM", "motoboy_salvar", { nome: "Maria", telefone: "93988880004", status: "ativo" });
  await rpcErr("WhatsApp repetido barrado", "motoboy_salvar", { nome: "Outro", telefone: "93988880004" }, /Já existe/);
  // pedido confirmado aparece para os dois; só um pega
  const prod = await one("select id from deusede.produtos where ativo and preco_venda is not null order by nome limit 1");
  await as(null);
  const ped = (await db.query("select public.deusede_site_enviar_pedido($1::jsonb) r", [JSON.stringify({ nome: "Cliente", telefone: "93977770000", tipo: "entrega", endereco: "Rua B, 5", lat: -3.69, lng: -53.73, forma_pagamento: "pix", itens: [{ produto_id: prod.id, quantidade: 1 }] })])).rows[0].r;
  let pj = await pubq("select public.deusede_motoboy_painel($1) r", [joao.acesso]);
  pj?.disponiveis?.length === 0 ? pass("pedido NOVO ainda não aparece para motoboy") : bad("apareceu antes", JSON.stringify(pj?.disponiveis));
  await as(SEM_PERFIL);
  await rpcOk("loja confirma", "site_pedido_status", { id: ped.id, status: "aceito" });
  pj = await pubq("select public.deusede_motoboy_painel($1) r", [joao.acesso]);
  const pm = await pubq("select public.deusede_motoboy_painel($1) r", [maria.acesso]);
  pj.disponiveis.some((x) => x.id === ped.id) && pm.disponiveis.some((x) => x.id === ped.id) ? pass("confirmado: aparece para os dois") : bad("disponíveis", JSON.stringify(pj));
  !("telefone" in pj.disponiveis[0]) ? pass("antes de pegar, não mostra telefone do cliente") : bad("vazou telefone");
  await pubq("select public.deusede_motoboy_pegar($1, $2) r", [joao.acesso, ped.id]);
  await pubErr("Maria tenta pegar o mesmo", "select public.deusede_motoboy_pegar($1, $2)", [maria.acesso, ped.id], /Outro motoboy já pegou/);
  pj = await pubq("select public.deusede_motoboy_painel($1) r", [joao.acesso]);
  pj.minhas.length === 1 && pj.minhas[0].telefone === "93977770000" && pj.disponiveis.length === 0 ? pass("João vê a entrega com os dados do cliente") : bad("minhas", JSON.stringify(pj));
  await pubErr("Maria não marca a do João", "select public.deusede_motoboy_marcar($1, $2, 'entregue')", [maria.acesso, ped.id], /não está mais com você/);
  await pubq("select public.deusede_motoboy_marcar($1, $2, 'entregue') r", [joao.acesso, ped.id]);
  pj = await pubq("select public.deusede_motoboy_painel($1) r", [joao.acesso]);
  pj.hoje.entregas === 1 && Number(pj.hoje.fretes) === 5 ? pass("hoje: 1 entrega, R$ 5 de frete") : bad("hoje", JSON.stringify(pj.hoje));
  await as(SEM_PERFIL);
  const lp = await rpcOk("PDV lista com o motoboy", "site_pedidos_listar", { abertos: true });
  const pp = lp?.pedidos?.find((x) => x.id === ped.id);
  pp?.motoboy === "João Moto" && pp.entregue_em ? pass("PDV vê quem levou e que foi entregue") : bad("pdv", JSON.stringify(pp));
  lista = await rpcOk("vendedor lista motoboys", "motoboys_listar", {});
  !lista?.motoboys?.some((m) => "acesso" in m) ? pass("vendedor não vê o link dos motoboys") : bad("vendedor vê link");
  await as(ADMIN);
  lista = await rpcOk("ADM vê entregas por motoboy", "motoboys_listar", {});
  lista?.motoboys?.find((m) => m.nome === "João Moto")?.entregas === 1 ? pass("João: 1 entrega no mês") : bad("contagem", JSON.stringify(lista));
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "x", auth: "y" } };
  await pubq("select public.deusede_motoboy_push_salvar($1, $2::jsonb) r", [maria.acesso, JSON.stringify(sub)]);
  await pubq("select public.deusede_motoboy_push_salvar($1, $2::jsonb) r", [maria.acesso, JSON.stringify(sub)]);
  await asSuper();
  (await one("select count(*)::int n from deusede.motoboy_push")).n === 1 ? pass("aviso do celular guardado uma vez só") : bad("push duplicou");
  await pubErr("aviso com link estranho barrado", "select public.deusede_motoboy_push_salvar($1, $2::jsonb)", [maria.acesso, JSON.stringify({ endpoint: "http://x" })], /inválido/);
  await expectErr("visitante não lê as chaves de aviso", "select * from deusede.push_config", /permission denied/);
  await as(ADMIN);
  await rpcOk("desativa o João e troca o link", "motoboy_salvar", { ...joao, status: "inativo", novo_link: true });
  await pubErr("link antigo para de funcionar", "select public.deusede_motoboy_painel($1)", [joao.acesso], /Link inválido/);
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0096: MOTOBOY — CÓDIGO DO CADASTRO, SENHA E FOTO
{
  console.log("\n94b) MOTOBOY: CÓDIGO, SENHA E FOTO (0096)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0096_motoboy_codigo_senha_foto.sql", dir), "utf8")); pass("0096 roda (de novo) sem erro"); } catch (e) { bad("0096", e.message); }
  await db.exec("set search_path = deusede, public");
  const pubq = async (sql, params) => { await as(null); return (await db.query(sql, params)).rows[0].r; };
  const pubErr = async (msg, sql, params, re) => { await as(null); await expectErr(msg, sql, re, params); };
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, categorias_ocultas: [] });
  const c1 = await pubq("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ nome: "Pedro Rocha", telefone: "(93) 98888-0101", bairro: "Centro" })]);
  /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c1?.codigo ?? "") ? pass(`cadastro devolve o código (${c1?.codigo})`) : bad("código", JSON.stringify(c1));
  /^motoboys\/[0-9a-f-]+\/[0-9a-f-]+\.jpg$/.test(c1?.foto_caminho ?? "") ? pass("cadastro reserva o lugar da foto") : bad("foto_caminho", JSON.stringify(c1));
  const c2 = await pubq("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ nome: "Outra Pessoa", telefone: "93988880101", bairro: "Centro" })]);
  c2?.ja_cadastrado && !c2.codigo ? pass("mesmo WhatsApp de novo: não gera outro código") : bad("código repetido", JSON.stringify(c2));
  await asSuper();
  (await one("select nome from deusede.motoboys where telefone = '93988880101'")).nome === "Pedro Rocha" ? pass("quem só sabe o WhatsApp não troca os dados do cadastro") : bad("dados trocados");
  const cod = c1.codigo;
  await asSuper();
  const linha = await one("select codigo_hash, foto, foto_vaga from deusede.motoboys where telefone = '93988880101'");
  linha.codigo_hash && !linha.codigo_hash.includes(cod.replace("-", "")) ? pass("código guardado só como hash") : bad("código em texto", JSON.stringify(linha));
  let st = await pubq("select public.deusede_motoboy_consultar($1) r", [cod.toLowerCase().replace("-", " ")]);
  st?.situacao === "esperando" && st.nome === "Pedro" && !("telefone" in st) ? pass("consulta pelo código (minúsculo, com espaço): esperando aprovação, só o 1º nome") : bad("consulta", JSON.stringify(st));
  await pubErr("código errado não acha nada", "select public.deusede_motoboy_consultar($1)", ["AAAA-AAAA"], /Código não encontrado/);
  await pubErr("código curto não acha nada", "select public.deusede_motoboy_consultar($1)", [""], /Código não encontrado/);
  await pubErr("antes de aprovar não cria senha", "select public.deusede_motoboy_criar_senha($1, $2)", [cod, "segredo1"], /não foi aprovado/);
  // foto: o visitante só grava no lugar reservado
  await as(null);
  (await one("select public.deusede_motoboy_foto_liberada($1) ok", [c1.foto_caminho])).ok ? pass("lugar reservado liberado para a foto") : bad("foto não liberada");
  !(await one("select public.deusede_motoboy_foto_liberada($1) ok", ["motoboys/x/outra.jpg"])).ok ? pass("outro lugar barrado") : bad("liberou qualquer lugar");
  await pubq("select public.deusede_motoboy_foto_confirmar($1) r", [cod]);
  st = await pubq("select public.deusede_motoboy_consultar($1) r", [cod]);
  st?.tem_foto ? pass("foto confirmada no cadastro") : bad("foto", JSON.stringify(st));
  !(await one("select public.deusede_motoboy_foto_liberada($1) ok", [c1.foto_caminho])).ok ? pass("depois de confirmar, o lugar fecha") : bad("lugar continua aberto");
  // ADM vê, sem código nem senha
  await as(ADMIN);
  let lista = await rpcOk("ADM lista motoboys", "motoboys_listar", {});
  let pedro = lista?.motoboys?.find((m) => m.telefone === "93988880101");
  pedro && pedro.foto && pedro.tem_codigo && !("codigo_hash" in pedro) && !("senha_hash" in pedro) && !("foto_vaga" in pedro) ? pass("lista do ADM: foto, sem código/senha") : bad("lista", JSON.stringify(pedro));
  const salvo = await rpcOk("aprova o Pedro", "motoboy_salvar", { ...pedro, status: "ativo" });
  salvo && !("codigo_hash" in salvo) && !("senha_hash" in salvo) ? pass("salvar não devolve código/senha") : bad("salvar", JSON.stringify(salvo));
  await pubErr("foto depois de aprovado barrada", "select public.deusede_motoboy_foto_vaga($1)", [cod], /espera aprovação/);
  st = await pubq("select public.deusede_motoboy_consultar($1) r", [cod]);
  st?.situacao === "aprovado" && !st.tem_senha ? pass("consulta: aprovado, falta a senha") : bad("aprovado", JSON.stringify(st));
  await pubErr("senha curta barrada", "select public.deusede_motoboy_criar_senha($1, $2)", [cod, "123"], /pelo menos 6/);
  const cs = await pubq("select public.deusede_motoboy_criar_senha($1, $2) r", [cod, "segredo1"]);
  cs?.ok && cs.acesso === pedro.acesso ? pass("cria a senha e recebe o acesso às entregas") : bad("criar senha", JSON.stringify(cs));
  const painel = await pubq("select public.deusede_motoboy_painel($1) r", [cs.acesso]);
  painel?.nome === "Pedro Rocha" ? pass("com o acesso, abre a tela de entregas") : bad("painel", JSON.stringify(painel));
  await pubErr("senha não é criada duas vezes", "select public.deusede_motoboy_criar_senha($1, $2)", [cod, "outrasenha"], /já criou/);
  await asSuper();
  const sh = (await one("select senha_hash from deusede.motoboys where telefone = '93988880101'")).senha_hash;
  sh?.startsWith("$2") && !sh.includes("segredo1") ? pass("senha guardada só como bcrypt") : bad("senha", sh);
  // entrar com WhatsApp e senha
  let en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["+55 (93) 98888-0101", "segredo1"]);
  en?.ok && en.acesso === pedro.acesso ? pass("entra com WhatsApp (com 55) e senha") : bad("entrar", JSON.stringify(en));
  en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["93988889999", "segredo1"]);
  en?.ok === false && /incorretos/.test(en.erro) ? pass("WhatsApp desconhecido: mesma mensagem genérica") : bad("desconhecido", JSON.stringify(en));
  for (let i = 0; i < 5; i++) en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["93988880101", "errada" + i]);
  en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["93988880101", "segredo1"]);
  en?.ok === false && /15 minutos/.test(en.erro) ? pass("5 erradas: trava por 15 minutos (mesmo com a senha certa)") : bad("trava", JSON.stringify(en));
  await asSuper();
  await db.query("update deusede.motoboys set senha_bloqueio_ate = now() - interval '1 minute' where telefone = '93988880101'");
  // novo código (perdeu/esqueceu): apaga a senha e troca o link
  await as(LEITOR);
  await rpcErr("leitor não gera código", "motoboy_novo_codigo", { id: pedro.id }, /administrador/);
  await as(ADMIN);
  const nc = await rpcOk("ADM gera novo código", "motoboy_novo_codigo", { id: pedro.id, quem: "Matheus" });
  nc?.codigo && nc.codigo !== cod ? pass("novo código diferente") : bad("novo código", JSON.stringify(nc));
  await pubErr("código antigo para de funcionar", "select public.deusede_motoboy_consultar($1)", [cod], /Código não encontrado/);
  await pubErr("link antigo para de funcionar", "select public.deusede_motoboy_painel($1)", [pedro.acesso], /Link inválido/);
  en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["93988880101", "segredo1"]);
  en?.ok === false ? pass("senha antiga apagada") : bad("senha antiga", JSON.stringify(en));
  const cs2 = await pubq("select public.deusede_motoboy_criar_senha($1, $2) r", [nc.codigo, "novasenha"]);
  cs2?.ok && cs2.acesso !== pedro.acesso ? pass("cria senha nova com o código novo") : bad("senha nova", JSON.stringify(cs2));
  // desativado não entra
  await as(ADMIN);
  lista = await rpc("motoboys_listar", {});
  pedro = lista.motoboys.find((m) => m.telefone === "93988880101");
  await rpcOk("desativa o Pedro", "motoboy_salvar", { ...pedro, status: "inativo" });
  en = await pubq("select public.deusede_motoboy_entrar($1, $2) r", ["93988880101", "novasenha"]);
  en?.ok === false && /desativado/.test(en.erro) ? pass("desativado não entra") : bad("desativado", JSON.stringify(en));
  st = await pubq("select public.deusede_motoboy_consultar($1) r", [nc.codigo]);
  st?.situacao === "desativado" ? pass("consulta mostra desativado") : bad("consulta desativado", JSON.stringify(st));
  await as(SEM_PERFIL);
  lista = await rpcOk("vendedor lista motoboys", "motoboys_listar", {});
  !lista?.motoboys?.some((m) => "acesso" in m || "codigo_hash" in m || "senha_hash" in m) ? pass("vendedor não vê link, código nem senha") : bad("vendedor vê segredo");
  await as(null);
  await expectErr("visitante não gera hash de código", "select deusede.motoboy_hash_codigo('x')", /permission denied/);
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0093: SAÚDE FINANCEIRA (só leitura)
{
  console.log("\n95) SAÚDE FINANCEIRA (0093)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0093_saude_financeira.sql", dir), "utf8")); pass("0093 roda (de novo) sem erro"); } catch (e) { bad("0093", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const r = await rpcOk("ADM vê a saúde financeira", "saude_financeira", { dias: 30 });
  const chaves = ["mes_atual", "mes_anterior_ate_hoje", "por_dia", "por_mes", "pagamentos", "por_hora", "por_dia_semana", "produtos", "caixa_mes", "saidas_mes", "contas_mes", "estoque"];
  chaves.every((k) => r && k in r) ? pass("traz todos os blocos dos gráficos") : bad("blocos", JSON.stringify(Object.keys(r ?? {})));
  r?.por_dia?.length === 30 ? pass("30 dias no gráfico diário (dias sem venda = 0)") : bad("por_dia", r?.por_dia?.length);
  Number(r?.mes_atual?.faturamento) >= 0 && typeof r?.estoque?.valor !== "undefined" ? pass("totais do mês e do estoque") : bad("totais", JSON.stringify(r?.mes_atual));
  await as(null);
  await expectErr("visitante não vê o financeiro", "select deusede.saude_financeira('{}')", /permission denied/);
  await asSuper();
}

// 0098: TRAVA DE VENDA SEM LUCRO
{
  console.log("\n96b) TRAVA DE VENDA SEM LUCRO (0098)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0098_trava_venda_sem_lucro.sql", dir), "utf8")); pass("0098 roda (de novo) sem erro"); } catch (e) { bad("0098", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const p = await rpcOk("produto a R$ 10 a lata e R$ 100 a caixa c/ 12", "salvar_produto", { nome: "Lucro Teste 97", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 10, preco_venda_embalagem: 100 });
  await rpcOk("entrada de 48 latas a R$ 8", "registrar_movimento_estoque", { produto_id: p.id, tipo: "entrada", quantidade: 48, custo: 8 });
  await asSuper();
  await db.query("update deusede.produtos set custo_referencia = 8 where id = $1", [p.id]);
  await as(ADMIN);
  const SL = /ALERTA DE EMERGÊNCIA/;
  await rpcErr("preço da lata igual ao custo não salva", "salvar_produto", { ...p, custo_referencia: 8, preco_venda: 8 }, /ALERTA DE EMERGÊNCIA: preço sem lucro.*NÃO foi salvo/);
  await rpcErr("preço da caixa abaixo do custo (12 x 8 = 96) não salva", "salvar_produto", { ...p, custo_referencia: 8, preco_venda_embalagem: 90 }, SL);
  await rpcOk("preço com lucro salva", "salvar_produto", { ...p, custo_referencia: 8, preco_venda: 11 });
  await rpcErr("venda com preço digitado abaixo do custo barrada", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p.id, quantidade: 1, preco_unitario: 7 }] }, /ALERTA DE EMERGÊNCIA: venda sem lucro.*custa R\$ 8,00.*NÃO foi feita/);
  await rpcErr("venda com desconto que come o lucro barrada", "registrar_venda", { forma_pagamento: "pix", desconto: 4, itens: [{ produto_id: p.id, quantidade: 1 }] }, /desconto de R\$ 4,00/);
  await rpcOk("venda com lucro passa", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p.id, quantidade: 1, preco_unitario: 9 }] });
  await rpcOk("taxa do cartão paga pela loja não é barrada", "registrar_venda", { forma_pagamento: "credito", itens: [{ produto_id: p.id, quantidade: 1 }, { descricao: "Taxa do cartão (Crédito 4,99%) paga pela loja", quantidade: 1, preco_unitario: 0, custo_unitario: 0.55 }] });
  await rpcErr("item avulso abaixo do custo barrado", "registrar_venda", { forma_pagamento: "pix", itens: [{ descricao: "Copão avulso", quantidade: 1, preco_unitario: 5, custo_unitario: 6 }] }, SL);
  await rpcOk("item avulso sem custo passa (só o preço)", "registrar_venda", { forma_pagamento: "pix", itens: [{ descricao: "Copão avulso", quantidade: 1, preco_unitario: 5 }] });
  // atendente não vê o custo
  await asSuper();
  const antes = await one(`select papel, ativo from deusede.perfis where id = '${SEM_PERFIL}'`);
  await db.exec(`insert into deusede.perfis (id, nome, papel) values ('${SEM_PERFIL}', 'Balcão teste', 'vendedor') on conflict (id) do update set papel = 'vendedor', ativo = true`);
  await as(SEM_PERFIL);
  await expectErr("atendente vê o alerta sem o custo", `select deusede.registrar_venda($1::jsonb)`, /não cobre o custo.*chame o responsável/, [JSON.stringify({ forma_pagamento: "pix", itens: [{ produto_id: p.id, quantidade: 1, preco_unitario: 7 }] })]);
  const listaAtendente = await rpcOk("atendente consulta a lista", "itens_sem_lucro", {});
  Array.isArray(listaAtendente) && listaAtendente.length === 0 ? pass("lista vem vazia para o atendente (custo é do ADM)") : bad("lista do atendente", JSON.stringify(listaAtendente));
  await asSuper();
  if (antes) await db.query("update deusede.perfis set papel = $2, ativo = $3 where id = $1", [SEM_PERFIL, antes.papel, antes.ativo]);
  await as(ADMIN);
  // comanda
  const cm = await rpcOk("abre comanda com nome", "comanda_abrir", { nome: "Lucro 97", quem: "Teste" });
  if (cm) {
    await rpcErr("comanda: item abaixo do custo não entra", "comanda_adicionar_itens", { comanda_id: cm.id, itens: [{ produto_id: p.id, quantidade: 1, preco_unitario: 7 }] }, /NÃO foi lançado na comanda/);
    await rpcOk("comanda: item com lucro entra", "comanda_adicionar_itens", { comanda_id: cm.id, itens: [{ produto_id: p.id, quantidade: 1, preco_unitario: 11 }] });
  }
  // promoção e combo
  await rpcErr("promoção 6 por R$ 48 (custo R$ 48) não salva", "salvar_promocao_produto", { produto_id: p.id, quantidade: 6, preco: 48 }, SL);
  await rpcOk("promoção 6 por R$ 55 salva", "salvar_promocao_produto", { produto_id: p.id, quantidade: 6, preco: 55 });
  await rpcErr("combo pelo custo não salva", "salvar_combo", { nome: "Combo Lucro 97", preco: 16, itens: [{ produto_id: p.id, quantidade: 2 }] }, SL);
  const cb = await rpcOk("combo com lucro salva", "salvar_combo", { nome: "Combo Lucro 97", preco: 20, itens: [{ produto_id: p.id, quantidade: 2 }] });
  // custo subiu depois do preço: o cadastro do custo salva, a lista acusa e a venda trava
  await asSuper();
  await db.query("update deusede.produtos set custo_referencia = 12 where id = $1", [p.id]);
  pass("custo novo maior que o preço é aceito no cadastro (só a venda trava)");
  await as(ADMIN);
  const lista = await rpcOk("ADM consulta a lista", "itens_sem_lucro", {});
  const nomes = (lista ?? []).map((x) => `${x.tipo}:${x.nome}`);
  nomes.includes("produto:Lucro Teste 97") && nomes.includes("combo:Combo Lucro 97") && nomes.some((n) => n.startsWith("promocao:Lucro Teste 97"))
    ? pass("lista acusa produto, combo e promoção sem lucro") : bad("lista", JSON.stringify(nomes));
  await rpcErr("venda pelo preço do cadastro agora barrada", "registrar_venda", { forma_pagamento: "pix", itens: [{ produto_id: p.id, quantidade: 1 }] }, /custa R\$ 12,00/);
  if (cb) await rpcErr("combo sem lucro barrado no caixa", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: cb.id, quantidade: 1, preco_unitario: 20 }] }, SL);
  // site: cliente não vê custo
  await asSuper();
  await expectErr("pedido do site sem lucro barrado com mensagem neutra", "insert into deusede.site_pedidos (nome, telefone, tipo, forma_pagamento, itens, subtotal) values ('Cliente', '93900000000', 'retirada', 'pix', $1::jsonb, 11)",
    /indisponível no momento: "Lucro Teste 97"/, [JSON.stringify([{ produto_id: p.id, nome: "Lucro Teste 97", unidade_venda: "unidade", quantidade: 1, preco: 11 }])]);
  // inativo fica de fora
  await db.query("update deusede.produtos set ativo = false where id = $1", [p.id]);
  await db.query("update deusede.combos set ativo = false where nome = 'Combo Lucro 97'");
  await db.query("update deusede.promocoes_produto set ativo = false where produto_id = $1", [p.id]);
  await as(ADMIN);
  const lista2 = await rpc("itens_sem_lucro", {});
  !(lista2 ?? []).some((x) => x.nome.startsWith("Lucro Teste 97") || x.nome === "Combo Lucro 97") ? pass("inativos saem da lista") : bad("inativos", JSON.stringify(lista2));
  await asSuper();
}

// 0094: CARRINHO DO SITE COM COMBOS E PROMOÇÕES
{
  console.log("\n96) CARRINHO DO SITE COM COMBOS E PROMOÇÕES (0094)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0094_site_carrinho_combos.sql", dir), "utf8")); pass("0094 roda (de novo) sem erro"); } catch (e) { bad("0094", e.message); }
  await db.exec("set search_path = deusede, public");
  const prods = (await db.query("select id, nome, preco_venda::float8 preco from deusede.produtos where ativo and preco_venda is not null order by nome limit 2")).rows;
  const cb = await one("insert into deusede.combos (nome, preco, ativo) values ('Combo Teste Site', 55, true) returning id");
  await db.query("insert into deusede.combo_itens (combo_id, produto_id, quantidade) values ($1, $2, 1), ($1, $3, 2)", [cb.id, prods[0].id, prods[1].id]);
  const cbOff = await one("insert into deusede.combos (nome, preco, ativo) values ('Combo Desligado', 40, false) returning id");
  await db.query("insert into deusede.combo_itens (combo_id, produto_id, quantidade) values ($1, $2, 1)", [cbOff.id, prods[0].id]);
  const pm = await one("insert into deusede.promocoes_produto (produto_id, quantidade, preco, ativo) values ($1, 6, 60, true) returning id", [prods[0].id]);
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, categorias_ocultas: [] });
  await rpcOk("pedido pelo app ligado", "site_entrega_salvar", { ativo: false, pedido_app: true, pedido_whatsapp: true });
  await as(null);
  const enviar = (itens) => db.query("select public.deusede_site_enviar_pedido($1::jsonb) as r", [JSON.stringify({ nome: "Cliente Carrinho", telefone: "93966660000", tipo: "retirada", forma_pagamento: "pix", itens })]).then((r) => r.rows[0].r);
  const ped = await enviar([
    { produto_id: prods[0].id, quantidade: 2 },
    { produto_id: cb.id, tipo: "combo", quantidade: 2, preco: 1 },
    { produto_id: pm.id, tipo: "promocao", quantidade: 1 },
  ]).catch((e) => bad("pedido com combo e promoção", e.message));
  const esperado = prods[0].preco * 2 + 55 * 2 + 60;
  ped && Math.abs(Number(ped.subtotal) - esperado) < 0.001 ? pass(`carrinho com produto + 2 combos + promoção: ${ped.subtotal} (preço do banco)`) : bad("subtotal", JSON.stringify(ped) + " esperado " + esperado);
  await asSuper();
  const itens = ped ? (await one("select itens from deusede.site_pedidos where id = $1", [ped.id])).itens : [];
  const ic = itens.find((i) => i.combo);
  ic && ic.produto_id === cb.id && Number(ic.quantidade) === 2 && Number(ic.preco) === 55 ? pass("combo guardado com o id do combo (o PDV acha)") : bad("item combo", JSON.stringify(itens));
  const ip = itens.find((i) => i.promocao_id);
  ip && ip.produto_id === prods[0].id && Number(ip.quantidade) === 6 && Math.abs(Number(ip.preco) - 10) < 0.0001 ? pass("promoção vira 6 unidades a R$ 10") : bad("item promoção", JSON.stringify(itens));
  await as(null);
  const e1 = await enviar([{ produto_id: cbOff.id, tipo: "combo", quantidade: 1 }]).then(() => null, (e) => e.message);
  /combo do pedido não está mais disponível/.test(e1 ?? "") ? pass("combo desligado barrado") : bad("combo desligado", e1);
  const e2 = await enviar([{ produto_id: pm.id, tipo: "combo", quantidade: 1 }]).then(() => null, (e) => e.message);
  /combo/.test(e2 ?? "") ? pass("id de promoção como combo barrado") : bad("tipo trocado", e2);
  const e3 = await enviar([{ produto_id: prods[0].id, tipo: "brinde", quantidade: 1 }]).then(() => null, (e) => e.message);
  /Item inválido/.test(e3 ?? "") ? pass("tipo estranho barrado") : bad("tipo estranho", e3);
  await asSuper();
  await db.query("update deusede.promocoes_produto set ativo = false where id = $1", [pm.id]);
  await as(null);
  const e4 = await enviar([{ produto_id: pm.id, tipo: "promocao", quantidade: 1 }]).then(() => null, (e) => e.message);
  /promoção do pedido acabou/.test(e4 ?? "") ? pass("promoção desligada barrada") : bad("promoção desligada", e4);
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0095: FOTOS DAS NOTAS DE COMPRA
{
  console.log("\n97) FOTOS DAS NOTAS DE COMPRA (0095)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0095_fotos_notas.sql", dir), "utf8")); pass("0095 roda (de novo) sem erro"); } catch (e) { bad("0095", e.message); }
  await db.exec("set search_path = deusede, public");
  const nota = await one("select id from deusede.notas_entrada order by created_at desc limit 1");
  await as(ADMIN);
  const f1 = await rpcOk("anexa foto ligada à entrada", "documento_registrar", { nome: "Nota Barbosa", arquivo_nome: "nota.jpg", caminho: "aaaaaaaa-1111-2222-3333-444444444444/nota.jpg", tipo: "image/jpeg", tamanho: 1000, categoria: "nota_compra", nota_id: nota?.id });
  f1?.categoria === "nota_compra" ? pass("fica como nota de compra") : bad("categoria", JSON.stringify(f1));
  await rpcOk("anexa foto sem entrada", "documento_registrar", { nome: "Recibo", arquivo_nome: "r.jpg", caminho: "aaaaaaaa-1111-2222-3333-444444444445/r.jpg", categoria: "nota_compra" });
  const so = await rpcOk("lista só as notas de compra", "documentos_listar", { categoria: "nota_compra" });
  so?.length === 2 && so.every((d) => d.categoria === "nota_compra") ? pass("2 fotos de nota (documentos comuns ficam de fora)") : bad("filtro", JSON.stringify(so));
  const daNota = await rpcOk("lista as fotos de uma entrada", "documentos_listar", { nota_id: nota?.id });
  daNota?.length === 1 && daNota[0].nota_numero?.startsWith("ENT") ? pass("foto aparece na entrada (ENT-…)") : bad("da nota", JSON.stringify(daNota));
  await rpcErr("tipo estranho barrado", "documento_registrar", { nome: "X", arquivo_nome: "x.jpg", caminho: "aaaaaaaa-1111-2222-3333-444444444446/x.jpg", categoria: "outra" }, /inválido/);
  await as(LEITOR);
  await rpcErr("leitor não vê as fotos", "documentos_listar", { categoria: "nota_compra" }, /administrador/);
  await asSuper();
}

// 0097: CUSTO DO PRODUTO NO COMBO = PREÇO DE CUSTO DO CADASTRO
{
  console.log("\n98) CUSTO DO PRODUTO NO COMBO VEM DO CADASTRO (0097)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0097_combo_custo_do_cadastro.sql", dir), "utf8")); pass("0097 roda (de novo) sem erro"); } catch (e) { bad("0097", e.message); }
  await db.exec("set search_path = deusede, public");
  const cat = (await one("select id from deusede.categorias order by nome limit 1")).id;
  // gelo: cadastro R$ 2,50, última entrada (manual) R$ 3,00
  const gelo = await one("insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, custo_referencia, preco_venda) values ('Gelo Teste 95', $1, 'unidade', 1, 2.5, 5) returning id", [cat]);
  // sem custo no cadastro: vale a entrada (R$ 4,00)
  const semCad = await one("insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, preco_venda) values ('Energético Teste 95', $1, 'unidade', 1, 9) returning id", [cat]);
  await db.query("insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, custo_unitario) values ($1, 'entrada', 'entrada_manual', 10, 3), ($2, 'entrada', 'entrada_manual', 10, 4)", [gelo.id, semCad.id]);
  num((await one("select custo_referencia from deusede.produtos where id = $1", [gelo.id])).custo_referencia) === 2.5 ? pass("entrada manual não muda o cadastro (R$ 2,50)") : bad("cadastro mudou");
  const cb = await one("insert into deusede.combos (nome, preco, ativo) values ('Combo Teste 95', 30, true) returning id");
  await db.query("insert into deusede.combo_itens (combo_id, produto_id, quantidade) values ($1, $2, 2), ($1, $3, 1)", [cb.id, gelo.id, semCad.id]);
  await as(ADMIN);
  const l = (await rpc("listar_combos", {})).find((c) => c.id === cb.id);
  const ig = l?.itens?.find((i) => i.produto_id === gelo.id);
  const ie = l?.itens?.find((i) => i.produto_id === semCad.id);
  num(ig?.custo_unitario) === 2.5 && num(ig?.custo_total) === 5 ? pass("gelo no combo: R$ 2,50 cada, 2 = R$ 5,00 (não R$ 6,00 da entrada)") : bad("custo gelo", JSON.stringify(ig));
  num(ie?.custo_unitario) === 4 ? pass("sem custo no cadastro: usa a última entrada (R$ 4,00)") : bad("custo sem cadastro", JSON.stringify(ie));
  num(l?.custo) === 9 && num(l?.contribuicao) === 21 ? pass("custo do combo R$ 9,00, contribuição R$ 21,00") : bad("custo combo", JSON.stringify(l));
  await asSuper();
  await db.query("update deusede.combos set desconto_lucro = 50 where id = $1", [cb.id]);
  // venda separada 2×5 + 9 = 19; custo 9; lucro 10; 50% → 14
  num((await one("select deusede.preco_combo($1) p", [cb.id])).p) === 14 ? pass("preço automático usa o mesmo custo (R$ 14,00)") : bad("preço automático");
  num((await one("select deusede.custo_atual($1) c", [gelo.id])).c) === 3 ? pass("custo_atual (custo das vendas) continua o da entrada") : bad("custo_atual mudou");
  await db.query("delete from deusede.combo_itens where combo_id = $1", [cb.id]);
  await db.query("delete from deusede.combos where id = $1", [cb.id]);
}

// 0099: MOTOBOY — UM CADASTRO POR CELULAR E POR NOME
{
  console.log("\n99) MOTOBOY: UM CADASTRO POR CELULAR E POR NOME (0099)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0099_motoboy_cadastro_unico.sql", dir), "utf8")); pass("0099 roda sem erro"); } catch (e) { bad("0099", e.message); }
  try { await db.exec(readFileSync(new URL("0099_motoboy_cadastro_unico.sql", dir), "utf8")); pass("0099 roda de novo sem erro"); } catch (e) { bad("0099 de novo", e.message); }
  await db.exec("set search_path = deusede, public");
  const pubq = async (sql, params) => { await as(null); return (await db.query(sql, params)).rows[0].r; };
  const cad = (x) => pubq("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ bairro: "Centro", ...x })]);
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "(93) 98413-3489", mostrar_precos: true, categorias_ocultas: [] });
  const a = await cad({ nome: "José  da Conceição", telefone: "93 97777-0001" });
  a?.codigo && !a.ja_cadastrado ? pass("primeiro cadastro entra") : bad("primeiro", JSON.stringify(a));
  const b = await cad({ nome: "jose DA conceicao ", telefone: "93977770002" });
  b?.ja_cadastrado && b.motivo === "nome" && !b.codigo && b.contato === "93984133489" ? pass("mesmo nome (sem acento/maiúscula/espaço): barrado, com o WhatsApp da loja") : bad("nome repetido", JSON.stringify(b));
  const c = await cad({ nome: "Outro Nome", telefone: "(93) 97777-0001" });
  c?.ja_cadastrado && c.motivo === "telefone" && !c.codigo ? pass("mesmo WhatsApp: barrado com motivo telefone") : bad("tel repetido", JSON.stringify(c));
  await asSuper();
  num((await one("select count(*) n from deusede.motoboys where telefone in ('93977770001','93977770002')")).n) === 1 ? pass("só 1 cadastro ficou") : bad("criou repetido");
  (await one("select nome from deusede.motoboys where telefone = '93977770001'")).nome === "José da Conceição" ? pass("cadastro antigo não foi alterado") : bad("antigo mudou");
  await as(ADMIN);
  await rpcErr("ADM: nome repetido barrado ao cadastrar", "motoboy_salvar", { nome: "JOSÉ DA CONCEIÇÃO", telefone: "93977770003" }, /esse nome/);
  const d = await rpcOk("ADM cadastra outro nome", "motoboy_salvar", { nome: "Carla Souza", telefone: "93977770004", status: "ativo" });
  await rpcErr("ADM: trocar para nome que já existe barrado", "motoboy_salvar", { ...d, nome: "Jose da Conceicao" }, /esse nome/);
  await rpcOk("ADM: editar outros dados com o mesmo nome continua", "motoboy_salvar", { ...d, bairro: "Bela Vista" });
  // repetidos antigos (de antes da 0099) continuam editáveis
  await asSuper();
  await db.query("insert into deusede.motoboys (nome, telefone, origem, status) values ('Repetido Antigo', '93977770005', 'adm', 'ativo'), ('REPETIDO ANTIGO', '93977770006', 'site', 'candidato')");
  const ra = await one("select * from deusede.motoboys where telefone = '93977770006'");
  await as(ADMIN);
  await rpcOk("repetido antigo: ADM ainda aprova sem trocar o nome", "motoboy_salvar", { ...ra, status: "ativo" });
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0100: CUSTO DO COPÃO AUTOMÁTICO, PELO CUSTO DO ESTOQUE
{
  console.log("\n100) COPÃO COM CUSTO AUTOMÁTICO (0100)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0100_copao_custo_automatico.sql", dir), "utf8")); pass("0100 roda (de novo) sem erro"); } catch (e) { bad("0100", e.message); }
  await db.exec("set search_path = deusede, public");
  const prod = async (nome, custo) => (await one("insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, preco_venda, custo_referencia) values ($1, $2, 'unidade', 1, 50, $3) returning id", [nome, catBebida, custo])).id;
  const conhaque = await prod("Conhaque Copão 900", 18);
  const energetico = await prod("Energético Copão 2L", 10);
  await db.query("insert into deusede.rascunhos (usuario_id, chave, dados) values ($1, 'config:copao', $2::jsonb) on conflict (usuario_id, chave) do update set dados = excluded.dados, updated_at = now()", [ADMIN, JSON.stringify({
    tipos: [
      { id: "dreher", nome: "Dreher", preco: 10, bebida: "Conhaque", ml: 100, garrafa_ml: 900, custo: 1, bebida_produto_id: conhaque },
      { id: "sem", nome: "Sem Bebida", preco: 10, bebida: "?", ml: 100, garrafa_ml: 900, custo: 3 },
    ],
    insumos: [{ produto_id: energetico, fracao: 0.15 }, { nome: "Canudo", valor: 0.05 }],
  })]);
  const c = async (n) => (await one("select deusede.custo_copao($1) c", [n])).c;
  // 18/900*100 = 2,00 + 10*0,15 = 1,50 + 0,05 = 3,55
  num(await c("Copão · Dreher · 100 ml")) === 3.55 ? pass("custo = bebida + insumos pelo custo do cadastro/estoque") : bad("custo", String(await c("Copão · Dreher · 100 ml")));
  num(await c("Copão · dreher · 200 ml")) === 5.55 ? pass("usa os ml do nome da venda") : bad("ml do nome", String(await c("Copão · dreher · 200 ml")));
  (await c("Copão · Sem Bebida · 100 ml")) === null && (await c("copão dreher")) === null && (await c("Cerveja")) === null
    ? pass("sem bebida do estoque / nome antigo / outro item: não calcula") : bad("deveria ser nulo");
  await db.query("update deusede.produtos set custo_referencia = 27 where id = $1", [conhaque]);
  num(await c("Copão · Dreher · 100 ml")) === 4.55 ? pass("bebida subiu: custo do copão sobe junto") : bad("não acompanhou", String(await c("Copão · Dreher · 100 ml")));
  const venda = await one("select id from deusede.vendas limit 1");
  if (venda) {
    const vi = await one("insert into deusede.venda_itens (venda_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades, preco_tabela, preco_unitario, custo_unitario) values ($1, 'Copão · Dreher · 100 ml', 'unidade', 1, 2, 2, 10, 10, 1) returning custo_unitario", [venda.id]);
    num(vi.custo_unitario) === 4.55 ? pass("venda nova do copão grava o custo de hoje (não o do PDV)") : bad("venda", JSON.stringify(vi));
    const vs = await one("insert into deusede.venda_itens (venda_id, produto_nome, unidade_venda, unidades_por_item, quantidade, quantidade_unidades, preco_tabela, preco_unitario, custo_unitario) values ($1, 'Copão · Sem Bebida · 100 ml', 'unidade', 1, 1, 1, 10, 10, 3) returning custo_unitario", [venda.id]);
    num(vs.custo_unitario) === 3 ? pass("copão sem bebida do estoque: fica o custo do PDV") : bad("sem bebida", JSON.stringify(vs));
  } else bad("sem venda para testar o gatilho");
  await as(ADMIN);
  const lista = (await one("select deusede.custos_copao('{}'::jsonb) r")).r;
  lista?.find((x) => x.nome === "Dreher")?.custo === 4.55 ? pass("tela mostra o custo de hoje") : bad("tela", JSON.stringify(lista));
  await asSuper();
  await db.query("delete from deusede.rascunhos where chave = 'config:copao'");
}

// 0101: LIGAR E DESLIGAR CADA PRODUTO NO SITE DO CLIENTE
{
  console.log("\n101) SITE: LIGAR E DESLIGAR CADA PRODUTO (0101)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0101_site_produto_ligar.sql", dir), "utf8")); pass("0101 roda (de novo) sem erro"); } catch (e) { bad("0101", e.message); }
  await db.exec("set search_path = deusede, public");
  const prods = (await db.query("select id, nome from deusede.produtos where ativo and preco_venda is not null order by nome limit 2")).rows;
  const [alvo, outro] = prods;
  const linhaAntes = await one("select produto_id, foto, info, mostrar_no_site from deusede.site_produtos where produto_id = $1", [alvo.id]);
  await db.query("delete from deusede.site_produtos where produto_id = $1", [outro.id]);
  const pmAntes = await one("select quantidade, preco, ativo from deusede.promocoes_produto where produto_id = $1", [alvo.id]);
  const pm = await one("insert into deusede.promocoes_produto (produto_id, quantidade, preco, ativo) values ($1, 6, 60, true) on conflict (produto_id) do update set quantidade = 6, preco = 60, ativo = true returning id", [alvo.id]);
  const cb = await one("insert into deusede.combos (nome, preco, ativo) values ('Combo Teste 0101', 30, true) returning id");
  await db.query("insert into deusede.combo_itens (combo_id, produto_id, quantidade) values ($1, $2, 1)", [cb.id, alvo.id]);
  const site = async () => { await as(null); return (await db.query("select public.deusede_site_cliente() as r")).rows[0].r; };
  const enviar = async (itens) => { await as(null); return db.query("select public.deusede_site_enviar_pedido($1::jsonb) as r", [JSON.stringify({ nome: "Cliente 0101", telefone: "93955550101", tipo: "retirada", forma_pagamento: "pix", itens })]).then((r) => r.rows[0].r, (e) => ({ erro: e.message })); };
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, mostrar_produtos: true, categorias_ocultas: [] });
  await rpcOk("pedido pelo app ligado", "site_entrega_salvar", { ativo: false, pedido_app: true, pedido_whatsapp: true });
  const l0 = await rpcOk("ADM lista os produtos do site", "site_produtos_listar", {});
  l0?.length && l0.every((x) => x.mostrar === true) ? pass("padrão: todos ligados (com ou sem linha em site_produtos)") : bad("padrão", JSON.stringify(l0?.filter((x) => x.mostrar !== true)));
  const s0 = await site();
  s0.produtos.some((x) => x.id === alvo.id) && s0.produtos.some((x) => x.id === outro.id) && s0.promocoes.some((x) => x.id === pm.id) ? pass("antes: produto e promoção dele aparecem no site") : bad("antes", "");
  await as(ADMIN);
  await rpcOk("põe foto e informação", "site_produto_salvar", { produto_id: alvo.id, foto: "abc-123/foto.webp", info: "Gelada" });
  await rpcErr("mostrar com valor estranho barrado", "site_produto_salvar", { produto_id: alvo.id, mostrar: "nao" }, /Valor inválido/);
  await as(LEITOR);
  await rpcErr("leitor não desliga produto", "site_produto_salvar", { produto_id: alvo.id, mostrar: false }, /administrador/);
  await as(ADMIN);
  const r1 = await rpcOk("ADM desliga o produto no site", "site_produto_salvar", { produto_id: alvo.id, mostrar: false });
  r1?.mostrar === false && r1.foto === "abc-123/foto.webp" && r1.info === "Gelada" ? pass("desligar mantém foto e informação") : bad("desligar", JSON.stringify(r1));
  const l1 = await rpcOk("lista de novo", "site_produtos_listar", {});
  l1?.find((x) => x.produto_id === alvo.id)?.mostrar === false && l1.find((x) => x.produto_id === outro.id)?.mostrar === true ? pass("lista mostra desligado só o produto escolhido") : bad("lista", "");
  const s1 = await site();
  !s1.produtos.some((x) => x.id === alvo.id) && s1.produtos.some((x) => x.id === outro.id) ? pass("desligado some do site; os outros continuam") : bad("site com desligado", "");
  !s1.promocoes.some((x) => x.id === pm.id) ? pass("promoção do produto desligado some do site") : bad("promoção continua", "");
  s1.combos.some((x) => x.id === cb.id) ? pass("combos continuam como estão") : bad("combo sumiu", "");
  const e1 = await enviar([{ produto_id: alvo.id, quantidade: 1 }]);
  /não está mais disponível/.test(e1?.erro ?? "") ? pass("pedido com produto desligado barrado") : bad("pedido produto desligado", JSON.stringify(e1));
  const e2 = await enviar([{ produto_id: pm.id, tipo: "promocao", quantidade: 1 }]);
  /promoção do pedido acabou/.test(e2?.erro ?? "") ? pass("pedido com promoção do produto desligado barrado") : bad("pedido promoção desligada", JSON.stringify(e2));
  const e3 = await enviar([{ produto_id: outro.id, quantidade: 1 }]);
  e3?.numero ? pass("pedido com produto ligado continua entrando") : bad("pedido produto ligado", JSON.stringify(e3));
  await as(ADMIN);
  const r2 = await rpcOk("salvar só a informação", "site_produto_salvar", { produto_id: alvo.id, info: "Trincando" });
  r2?.mostrar === false ? pass("salvar sem 'mostrar' não religa o produto") : bad("religou sozinho", JSON.stringify(r2));
  const r3 = await rpcOk("ADM liga de novo", "site_produto_salvar", { produto_id: alvo.id, mostrar: true });
  const s2 = await site();
  r3?.mostrar === true && s2.produtos.some((x) => x.id === alvo.id) && s2.promocoes.some((x) => x.id === pm.id) ? pass("religado volta ao site com a promoção") : bad("religar", JSON.stringify(r3));
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
  await db.query("delete from deusede.site_pedidos where telefone = '93955550101'");
  await db.query("delete from deusede.combo_itens where combo_id = $1", [cb.id]);
  await db.query("delete from deusede.combos where id = $1", [cb.id]);
  if (pmAntes) await db.query("update deusede.promocoes_produto set quantidade = $2, preco = $3, ativo = $4 where id = $1", [pm.id, pmAntes.quantidade, pmAntes.preco, pmAntes.ativo]);
  else await db.query("delete from deusede.promocoes_produto where id = $1", [pm.id]);
  if (linhaAntes) await db.query("update deusede.site_produtos set foto = $2, info = $3, mostrar_no_site = $4 where produto_id = $1", [alvo.id, linhaAntes.foto, linhaAntes.info, linhaAntes.mostrar_no_site]);
  else await db.query("delete from deusede.site_produtos where produto_id = $1", [alvo.id]);
}

// 0102: CLIENTE FIEL (PONTOS)
{
  console.log("\n102) CLIENTE FIEL: PONTOS E TROCA POR LATINHA (0102)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0102_cliente_fiel_pontos.sql", dir), "utf8")); pass("0102 roda (de novo) sem erro"); } catch (e) { bad("0102", e.message); }
  await db.exec("set search_path = deusede, public");
  const TEL = "(93) 98888-1020";
  const pontos = async (t = TEL) => { await as(SEM_PERFIL); return rpc("fidelidade_cliente", { telefone: t }); };
  const site = async (t) => { await as(null); return (await db.query("select public.deusede_site_pontos($1) as r", [t])).rows[0].r; };
  const f = await one("select deusede.fone_fidelidade('5593988881020') a, deusede.fone_fidelidade('(93) 98888-1020') b, deusede.fone_fidelidade('123') c");
  f.a === "93988881020" && f.b === "93988881020" && f.c === null ? pass("WhatsApp com ou sem 55 vira o mesmo número") : bad("telefone", JSON.stringify(f));

  await as(ADMIN);
  const lata = await rpcOk("lata do prêmio a R$ 5", "salvar_produto", { nome: "Lata Prêmio 102", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 5 });
  const prod = await rpcOk("produto vendido a R$ 20", "salvar_produto", { nome: "Produto Pontos 102", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 6, preco_venda: 20 });
  await rpcOk("entrada de 10 latas a R$ 3", "registrar_movimento_estoque", { produto_id: lata.id, tipo: "entrada", quantidade: 10, custo: 3 });
  await rpcOk("entrada de 30 produtos a R$ 10", "registrar_movimento_estoque", { produto_id: prod.id, tipo: "entrada", quantidade: 30, custo: 10 });
  await asSuper();
  await db.query("update deusede.produtos set custo_referencia = 3 where id = $1", [lata.id]);
  await db.query("update deusede.produtos set custo_referencia = 10 where id = $1", [prod.id]);
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, mostrar_produtos: true, categorias_ocultas: [] });
  await rpcOk("pedido pelo app ligado", "site_entrega_salvar", { ativo: false, pedido_app: true, pedido_whatsapp: true });
  const cfg0 = await rpcOk("ADM vê o programa", "fidelidade_dados", {});
  cfg0?.config?.ativo === true && Number(cfg0.config.pontos_por_real) === 1 && cfg0.config.pontos_premio === 100 && cfg0.config.validade_dias === 90 && cfg0.config.balcao_ativo === false && cfg0.premio === null
    ? pass("padrão: ligado, 1 ponto por real, 100 pontos, 90 dias, balcão desligado, sem prêmio") : bad("padrão", JSON.stringify(cfg0?.config));
  cfg0?.sugestao?.nome ? pass(`sugere a lata mais barata: ${cfg0.sugestao.nome} (nada gravado)`) : bad("sugestão", JSON.stringify(cfg0?.sugestao));
  let sp = await site(null);
  sp.ativo === true && sp.pontos_premio === 100 && sp.saldo === undefined ? pass("site mostra as regras sem WhatsApp") : bad("site sem tel", JSON.stringify(sp));

  // pedido do site de R$ 60 (3 x R$ 20)
  await as(null);
  const ped = (await db.query("select public.deusede_site_enviar_pedido($1::jsonb) as r", [JSON.stringify({ nome: "Cliente Fiel", telefone: TEL, tipo: "retirada", forma_pagamento: "pix", itens: [{ produto_id: prod.id, quantidade: 3 }] })])).rows[0].r;
  (await pontos()).saldo === 0 ? pass("pedido sozinho não dá ponto") : bad("pedido deu ponto");
  await as(SEM_PERFIL);
  const K1 = "00000000-0000-0000-0000-00000000f102";
  const v1 = await rpcOk("venda do pedido no PDV", "registrar_venda", { chave_idempotencia: K1, forma_pagamento: "pix", cliente: "Cliente Fiel (site)", itens: [{ produto_id: prod.id, quantidade: 3 }] });
  (await pontos()).saldo === 0 ? pass("venda sem ligar ao pedido ainda não dá ponto") : bad("venda deu ponto cedo");
  await as(SEM_PERFIL);
  await rpcOk("pedido concluído com a venda", "site_pedido_status", { id: ped.id, status: "concluido", venda_chave: K1 });
  let c = await pontos();
  c.saldo === 60 && c.falta === 40 && c.pode_trocar === false && c.nome === "Cliente Fiel" ? pass("pedido virou venda: 60 pontos (faltam 40)") : bad("60 pontos", JSON.stringify(c));
  await as(SEM_PERFIL);
  await rpc("site_pedido_status", { id: ped.id, status: "concluido", venda_chave: K1 });
  (await pontos("5593988881020")).saldo === 60 ? pass("concluir de novo não dá ponto duas vezes") : bad("duplicou");
  sp = await site("93 98888-1020");
  sp.saldo === 60 && sp.falta === 40 && sp.premios === 0 && sp.nome === undefined ? pass("cliente vê 60 pontos no site (sem nome nem compras)") : bad("site com tel", JSON.stringify(sp));
  await as(null);
  await expectErr("visitante não lê a tabela de pontos", "select * from deusede.fidelidade_movimentos", /permission denied/);

  // troca
  await as(SEM_PERFIL);
  await rpcErr("sem prêmio escolhido não troca", "fidelidade_trocar", { telefone: TEL }, /Escolha o produto do prêmio/);
  await as(LEITOR);
  await rpcErr("leitor não muda o programa", "fidelidade_salvar", { pontos_premio: 50 }, /administrador/);
  await as(ADMIN);
  await rpcErr("prêmio precisa ser produto ativo", "fidelidade_salvar", { premio_produto_id: "00000000-0000-0000-0000-000000000999" }, /produto ativo/);
  const cfg1 = await rpcOk("ADM escolhe a lata e 50 pontos", "fidelidade_salvar", { premio_produto_id: lata.id, pontos_premio: 50, quem: "Matheus" });
  cfg1?.premio?.nome === "Lata Prêmio 102" && Number(cfg1.premio.custo) === 3 ? pass("prêmio salvo com o custo da lata") : bad("prêmio", JSON.stringify(cfg1?.premio));
  c = await pontos();
  c.pode_trocar === true && c.premios === 1 ? pass("PDV avisa: cliente tem 1 prêmio para trocar") : bad("aviso", JSON.stringify(c));
  sp = await site(TEL);
  sp.premios === 1 && sp.premio === "Lata Prêmio 102" ? pass("site: 'Você ganhou 1 latinha!'") : bad("site prêmio", JSON.stringify(sp));
  await asSuper();
  const vendasAntes = (await one("select count(*)::int n from deusede.vendas")).n;
  await as(SEM_PERFIL);
  const t1 = await rpcOk("atendente troca em um toque", "fidelidade_trocar", { telefone: TEL, quem: "Atendente" });
  t1?.saldo === 10 && t1.trocou === "Lata Prêmio 102" ? pass("troca baixa 50 pontos (sobram 10)") : bad("troca", JSON.stringify(t1));
  await asSuper();
  const est = await one("select sum(quantidade_unidades)::int s from deusede.estoque_movimentos where produto_id = $1", [lata.id]);
  est.s === 9 ? pass("troca baixa 1 lata do estoque") : bad("estoque", JSON.stringify(est));
  const mv = await one("select origem, motivo, custo_unitario::float8 custo from deusede.estoque_movimentos where produto_id = $1 and tipo = 'saida' order by id desc limit 1", [lata.id]);
  mv.origem === "saida_manual" && /^Prêmio cliente fiel/.test(mv.motivo) && mv.custo === 3 ? pass("saída do estoque 'Prêmio cliente fiel' com o custo") : bad("saída", JSON.stringify(mv));
  const pl = await one("select preco_venda::float8 p from deusede.produtos where id = $1", [lata.id]);
  const vendasDepois = (await one("select count(*)::int n from deusede.vendas")).n;
  pl.p === 5 && vendasDepois === vendasAntes ? pass("troca não é venda: preço da lata e vendas iguais (sem trava de lucro)") : bad("troca mexeu", JSON.stringify({ pl, vendasAntes, vendasDepois }));
  await as(SEM_PERFIL);
  await rpcErr("sem pontos suficientes não troca", "fidelidade_trocar", { telefone: TEL }, /Pontos insuficientes: o cliente tem 10/);

  // balcão
  const K2 = "00000000-0000-0000-0000-00000000f202";
  await rpcOk("venda no balcão de R$ 40", "registrar_venda", { chave_idempotencia: K2, forma_pagamento: "dinheiro", itens: [{ produto_id: prod.id, quantidade: 2 }] });
  const b1 = await rpcOk("WhatsApp na venda do balcão", "fidelidade_venda_balcao", { venda_chave: K2, telefone: TEL });
  b1?.pontos === 0 && (await pontos()).saldo === 10 ? pass("balcão desligado: não ganha ponto") : bad("balcão desligado", JSON.stringify(b1));
  await as(ADMIN);
  await rpcOk("ADM liga pontos no balcão", "fidelidade_salvar", { balcao_ativo: true });
  await as(SEM_PERFIL);
  const K3 = "00000000-0000-0000-0000-00000000f302";
  const v3 = await rpcOk("outra venda no balcão de R$ 40", "registrar_venda", { chave_idempotencia: K3, forma_pagamento: "dinheiro", itens: [{ produto_id: prod.id, quantidade: 2 }] });
  const b2 = await rpcOk("WhatsApp na venda", "fidelidade_venda_balcao", { venda_chave: K3, telefone: "5593988881020" });
  b2?.pontos === 40 && (await pontos()).saldo === 50 ? pass("balcão ligado: +40 pontos (50)") : bad("balcão ligado", JSON.stringify(b2));
  await as(SEM_PERFIL);
  const b3 = await rpc("fidelidade_venda_balcao", { venda_chave: K1, telefone: TEL });
  b3.pontos === 0 ? pass("venda do pedido do site não ganha de novo pelo balcão") : bad("dobrou", JSON.stringify(b3));
  await as(ADMIN);
  await rpcOk("cancela a venda do balcão", "cancelar_venda", { id: v3.id, motivo: "Cliente desistiu" });
  (await pontos()).saldo === 10 ? pass("venda cancelada: os 40 pontos saem") : bad("estorno", JSON.stringify(await pontos()));

  // validade
  await asSuper();
  await db.query("insert into deusede.fidelidade_movimentos (telefone, tipo, pontos, origem, validade) values ('93988881020', 'ganho', 500, 'site', deusede.data_brasil(now()) - 1)");
  (await pontos()).saldo === 10 ? pass("pontos vencidos não contam") : bad("vencido contou");
  await asSuper();
  await expectErr("histórico de pontos não se altera", "update deusede.fidelidade_movimentos set pontos = 1", /não pode ser alterado/);
  await expectErr("histórico de pontos não se apaga", "delete from deusede.fidelidade_movimentos", /não pode ser alterado/);
  const off = await one("select 'fidelidade_venda_balcao' = any (deusede.funcoes_offline()) a, 'registrar_venda' = any (deusede.funcoes_offline()) b");
  off.a && off.b ? pass("WhatsApp do balcão vai na fila sem internet (lista antiga mantida)") : bad("offline", JSON.stringify(off));
  await as(ADMIN);
  const d = await rpcOk("ADM vê clientes e trocas", "fidelidade_dados", {});
  d?.clientes?.[0]?.telefone === "93988881020" && d.clientes[0].saldo === 10 && d.trocas?.length === 1 && Number(d.trocas[0].custo) === 3 ? pass("lista de clientes com pontos e a troca com custo") : bad("dados", JSON.stringify(d));
  await rpcOk("ADM desliga o programa", "fidelidade_salvar", { ativo: false });
  sp = await site(TEL);
  sp.ativo === false ? pass("programa desligado some do site") : bad("desligado", JSON.stringify(sp));
  await as(ADMIN);
  await rpcOk("volta ao padrão", "fidelidade_salvar", { ativo: true, balcao_ativo: false, pontos_premio: 100, premio_produto_id: null });
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0102 (revisão): excluir venda tira os pontos; juntar e excluir produto não travam no prêmio
{
  console.log("\n102b) CLIENTE FIEL: EXCLUIR VENDA, JUNTAR E EXCLUIR O PRODUTO DO PRÊMIO (0102)");
  const TEL = "(93) 97777-2020";
  const saldo = async () => { await as(SEM_PERFIL); return (await rpc("fidelidade_cliente", { telefone: TEL })).saldo; };
  await as(ADMIN);
  const pa = await rpcOk("prêmio A", "salvar_produto", { nome: "Prêmio A 102b", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 5 });
  const pb = await rpcOk("prêmio B (o mesmo, repetido)", "salvar_produto", { nome: "Prêmio B 102b", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 12, preco_venda: 5 });
  const pv = await rpcOk("produto vendido a R$ 20", "salvar_produto", { nome: "Venda 102b", categoria_id: catBebida, tipo_embalagem: "caixa", unidades_por_embalagem: 6, preco_venda: 20 });
  await rpcOk("entrada de 5 do prêmio A", "registrar_movimento_estoque", { produto_id: pa.id, tipo: "entrada", quantidade: 5, custo: 3 });
  await rpcOk("entrada de 10 do vendido", "registrar_movimento_estoque", { produto_id: pv.id, tipo: "entrada", quantidade: 10, custo: 10 });
  await asSuper();
  await db.query("update deusede.produtos set custo_referencia = 3 where id = any($1::uuid[])", [[pa.id, pb.id]]);
  await db.query("update deusede.produtos set custo_referencia = 10 where id = $1", [pv.id]);
  await as(ADMIN);
  await rpcOk("prêmio A, 20 pontos, balcão ligado", "fidelidade_salvar", { premio_produto_id: pa.id, pontos_premio: 20, balcao_ativo: true });

  // excluir venda
  await as(SEM_PERFIL);
  const v1 = await rpcOk("venda de R$ 40", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000b102", forma_pagamento: "dinheiro", itens: [{ produto_id: pv.id, quantidade: 2 }] });
  await rpcOk("WhatsApp na venda", "fidelidade_venda_balcao", { venda_chave: "00000000-0000-0000-0000-00000000b102", telefone: TEL });
  (await saldo()) === 40 ? pass("venda deu 40 pontos") : bad("40 pontos", String(await saldo()));
  await as(ADMIN);
  await rpcOk("ADM exclui a venda", "excluir_venda", { id: v1.id });
  (await saldo()) === 0 ? pass("venda excluída: os 40 pontos saem") : bad("excluir venda deixou pontos", String(await saldo()));
  await asSuper();
  const est = await one("select quem from deusede.fidelidade_movimentos where venda_id = $1 and tipo = 'estorno'", [v1.id]);
  est?.quem === "Venda excluída" ? pass("estorno anotado como 'Venda excluída'") : bad("estorno", JSON.stringify(est));

  // troca, depois juntar o prêmio no repetido
  await as(SEM_PERFIL);
  await rpcOk("outra venda de R$ 40", "registrar_venda", { chave_idempotencia: "00000000-0000-0000-0000-00000000b202", forma_pagamento: "dinheiro", itens: [{ produto_id: pv.id, quantidade: 2 }] });
  await rpcOk("WhatsApp na venda", "fidelidade_venda_balcao", { venda_chave: "00000000-0000-0000-0000-00000000b202", telefone: TEL });
  const t = await rpcOk("troca 20 pontos pelo prêmio A", "fidelidade_trocar", { telefone: TEL, quem: "Atendente" });
  t?.saldo === 20 ? pass("troca feita (sobram 20)") : bad("troca", JSON.stringify(t));
  await as(ADMIN);
  await rpcOk("junta o prêmio A no B (A some)", "juntar_produtos", { origem_id: pa.id, destino_id: pb.id });
  let d = await rpcOk("ADM abre o programa", "fidelidade_dados", {});
  d?.config?.premio_produto_id === null ? pass("prêmio que sumiu fica vazio (ADM escolhe de novo)") : bad("prêmio depois de juntar", JSON.stringify(d?.config));
  d?.trocas?.some((x) => x.custo !== null && Number(x.custo) === 3) ? pass("a troca continua no histórico") : bad("troca sumiu", JSON.stringify(d?.trocas));

  // excluir de vez o produto que recebeu a troca (nunca vendido)
  await rpcOk("prêmio B", "fidelidade_salvar", { premio_produto_id: pb.id });
  const ex = await rpcOk("exclui de vez o prêmio B", "excluir_produtos_de_vez", { ids: [pb.id] });
  ex?.excluidos?.includes("Prêmio B 102b") ? pass("produto do prêmio sai sem travar nos pontos") : bad("excluir de vez", JSON.stringify(ex));
  d = await rpcOk("ADM abre o programa", "fidelidade_dados", {});
  d?.config?.premio_produto_id === null && d?.trocas?.length >= 1 ? pass("prêmio vazio e histórico guardado") : bad("depois de excluir", JSON.stringify(d?.config));
  (await saldo()) === 20 ? pass("saldo do cliente não muda (20)") : bad("saldo mudou", String(await saldo()));

  await as(ADMIN);
  await rpcOk("volta ao padrão", "fidelidade_salvar", { ativo: true, balcao_ativo: false, pontos_premio: 100, premio_produto_id: null });
  await asSuper();
}

// 0103 + 0104: PAGAR PARTE DA COMANDA POR VALOR E COMANDA QUE VIRA FIADO
{
  console.log("\n103) COMANDA: PAGAR UM VALOR (0103) E FIADO (0104)");
  await asSuper();
  for (const f of ["0103_comanda_pagar_valor.sql", "0104_comanda_fiado.sql"]) {
    try { await db.exec(readFileSync(new URL(f, dir), "utf8")); pass(`${f} roda (de novo) sem erro`); } catch (e) { bad(f, e.message); }
  }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const pc = await rpcOk("produto 103 a R$ 10", "salvar_produto", { nome: "Cerveja 103", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
  await rpcOk("entrada de 20", "registrar_movimento_estoque", { produto_id: pc.id, tipo: "entrada", quantidade: 20, custo: 5 });
  const est = async () => { await asSuper(); const r = num((await one(`select coalesce(sum(quantidade_unidades),0) s from deusede.estoque_movimentos where produto_id='${pc.id}'`)).s); await as(ADMIN); return r; };
  const caixa = async () => num((await rpc("contas_pagar", {})).saldo_caixa);
  const lista = async (id) => (await rpc("comandas_listar", {})).comandas.find((c) => c.id === id);
  const item = (n) => ({ produto_id: pc.id, quantidade: n, preco_unitario: 10 });

  // ---- pagar um valor (0103)
  const c1 = await rpcOk("comanda com nome", "comanda_abrir", { nome: "Valor 103", quem: "Ana" });
  await rpcOk("lança 3 cervejas (R$ 30)", "comanda_adicionar_itens", { comanda_id: c1.id, itens: [item(3)] });
  const est0 = await est(); const cx0 = await caixa();
  const K1 = "00000000-0000-0000-0000-0000000a0103";
  let r = await rpcOk("paga R$ 12 no PIX", "comanda_pagar_valor", { comanda_id: c1.id, forma: "pix", valor: 12, quem: "Ana", chave_idempotencia: K1 });
  num(r?.pago) === 12 && num(r?.falta) === 18 ? pass("pago 12, falta 18") : bad("pagar valor", JSON.stringify(r));
  await rpcOk("reenvio do mesmo pagamento", "comanda_pagar_valor", { comanda_id: c1.id, forma: "pix", valor: 12, chave_idempotencia: K1 });
  let l = await lista(c1.id);
  num(l?.pago) === 12 && l?.pagamentos?.length === 1 && l.pagamentos[0].forma === "pix" ? pass("reenvio não duplica; lista mostra pago 12 e o pagamento") : bad("lista pago", JSON.stringify(l));
  await rpcErr("valor maior que o que falta", "comanda_pagar_valor", { comanda_id: c1.id, forma: "dinheiro", valor: 19 }, /passa do que falta/);
  await rpcErr("sem forma", "comanda_pagar_valor", { comanda_id: c1.id, forma: "cheque", valor: 5 }, /forma de pagamento/);
  await rpcErr("valor zero", "comanda_pagar_valor", { comanda_id: c1.id, forma: "pix", valor: 0 }, /valor pago/);
  await as(LEITOR);
  await rpcErr("perfil consulta não recebe", "comanda_pagar_valor", { comanda_id: c1.id, forma: "pix", valor: 1 }, /permissão/);
  await as(ADMIN);
  (await est()) === est0 && (await caixa()) === cx0 ? pass("pagar valor não mexe no estoque nem no caixa (só na venda)") : bad("valor mexeu no estoque/caixa");
  await rpcErr("não cancela comanda com valor pago", "comanda_cancelar", { id: c1.id, motivo: "teste de cancelar" }, /Desfaça os pagamentos/);
  await rpcOk("paga mais R$ 5 em dinheiro", "comanda_pagar_valor", { comanda_id: c1.id, forma: "dinheiro", valor: 5 });
  l = await lista(c1.id);
  const g5 = l.pagamentos.find((g) => num(g.valor) === 5);
  r = await rpcOk("desfaz o de R$ 5", "comanda_desfazer_pagamento", { id: g5.id, quem: "Matheus", motivo: "lançado errado" });
  num(r?.pago) === 12 ? pass("desfeito: volta a pago 12") : bad("desfazer", JSON.stringify(r));
  await asSuper();
  const des = await one("select status, desfeito_por, motivo from deusede.comanda_pagamentos where id = $1", [g5.id]);
  des.status === "desfeito" && des.desfeito_por === "Matheus" ? pass("desfeito fica guardado (não apaga)") : bad("desfeito", JSON.stringify(des));
  await as(ADMIN);
  // fecha no PDV: a venda leva os 30 e o pagamento já tem os 12 do PIX
  const V1 = "00000000-0000-0000-0000-0000000b0103";
  await rpcOk("venda do PDV: 12 PIX (já pago) + 18 dinheiro", "registrar_venda", { chave_idempotencia: V1, forma_pagamento: "misto", pagamentos: [{ forma: "pix", valor: 12 }, { forma: "dinheiro", valor: 18 }], valor_recebido: 20, itens: [item(3)] });
  await rpcOk("fecha a comanda", "comanda_fechar", { id: c1.id, venda_chave: V1 });
  await asSuper();
  const us = await one("select count(*) filter (where status = 'usado' and venda_chave = $2)::int usados, count(*) filter (where status = 'aberto')::int abertos from deusede.comanda_pagamentos where comanda_id = $1", [c1.id, V1]);
  const vd = await one("select total::float8 total, troco::float8 troco, forma_pagamento from deusede.vendas where chave_idempotencia = $1", [V1]);
  await as(ADMIN);
  us.usados === 1 && us.abertos === 0 ? pass("comanda fechada: o pagamento vira 'usado' com a chave da venda") : bad("usado", JSON.stringify(us));
  vd.total === 30 && vd.troco === 2 && vd.forma_pagamento === "misto" ? pass("venda de R$ 30, troco R$ 2 só do dinheiro de agora") : bad("venda", JSON.stringify(vd));
  (await est()) === est0 - 3 && (await caixa()) === cx0 + 30 ? pass("estoque −3 e caixa +R$ 30 só na venda (nada cobrado duas vezes)") : bad("estoque/caixa depois", JSON.stringify({ est: await est(), cx: await caixa(), cx0 }));
  await rpcErr("não desfaz pagamento que já foi para a venda", "comanda_desfazer_pagamento", { id: l.pagamentos.find((g) => num(g.valor) === 12).id }, /já foi para uma venda/);

  // ---- fiado (0104)
  await asSuper();
  const mesaLivre = (await one("select min(m)::int m from generate_series(1, (select qtd_mesas from deusede.comanda_config where id = 1)) m where not exists (select 1 from deusede.comandas c where c.mesa = m and c.status = 'aberta')")).m;
  await as(ADMIN);
  const f1 = await rpcOk(`abre a mesa ${mesaLivre}`, "comanda_abrir", { mesa: mesaLivre });
  await rpcErr("comanda vazia não vira fiado", "comanda_virar_fiado", { id: f1.id, nome: "Seu Zé" }, /vazia/);
  await rpcOk("lança 2 cervejas (R$ 20)", "comanda_adicionar_itens", { comanda_id: f1.id, itens: [item(2)] });
  await rpcErr("fiado sem nome", "comanda_virar_fiado", { id: f1.id, nome: "  " }, /nome de quem vai pagar/);
  r = await rpcOk("vira fiado (Seu Zé, paga sexta)", "comanda_virar_fiado", { id: f1.id, nome: "Seu Zé", obs: "paga sexta", quem: "Ana" });
  r?.status === "fiado" && r?.fiado_obs === "paga sexta" && r?.fiado_por === "Ana" ? pass("comanda virou fiado com nome, obs e quem") : bad("virar fiado", JSON.stringify(r));
  r = await rpcOk("virar de novo (reenvio)", "comanda_virar_fiado", { id: f1.id, nome: "Seu Zé" });
  r?.status === "fiado" ? pass("reenvio não dá erro") : bad("reenvio fiado", JSON.stringify(r));
  const outra = await rpcOk(`mesa ${mesaLivre} fica livre para outra comanda`, "comanda_abrir", { mesa: mesaLivre });
  await rpcOk("cancela a outra", "comanda_cancelar", { id: outra.id, motivo: "só testando a mesa" });
  l = await lista(f1.id);
  l?.status === "fiado" && l.nome === "Seu Zé" && l.fiado_obs === "paga sexta" && num(l.total) === 20 ? pass("lista traz o fiado com nome, obs e total") : bad("lista fiado", JSON.stringify(l));
  await rpcErr("no fiado não se lança item", "comanda_adicionar_itens", { comanda_id: f1.id, itens: [item(1)] }, /fiado/);
  await rpcErr("fiado não fica sem nome", "comanda_renomear", { id: f1.id, nome: "" }, /precisa do nome/);
  await rpcOk("corrige o nome do fiado", "comanda_renomear", { id: f1.id, nome: "José da Silva" });
  await rpcOk("fiado: paga R$ 5 em dinheiro", "comanda_pagar_valor", { comanda_id: f1.id, forma: "dinheiro", valor: 5 });
  await rpcErr("não cancela fiado com valor pago", "comanda_cancelar", { id: f1.id, motivo: "teste" }, /Desfaça os pagamentos/);
  const est1 = await est(); const cx1 = await caixa();
  const V2 = "00000000-0000-0000-0000-0000000c0103";
  await rpcOk("recebe o fiado no PDV: 5 dinheiro (já pago) + 15 PIX", "registrar_venda", { chave_idempotencia: V2, forma_pagamento: "misto", pagamentos: [{ forma: "dinheiro", valor: 5 }, { forma: "pix", valor: 15 }], itens: [item(2)] });
  await rpcOk("fecha o fiado", "comanda_fechar", { id: f1.id, venda_chave: V2 });
  (await lista(f1.id)) === undefined && (await est()) === est1 - 2 && (await caixa()) === cx1 + 20 ? pass("fiado recebido: sai da lista; estoque −2 e caixa +R$ 20") : bad("receber fiado");
  // fiado já todo pago não vira fiado; fiado sem pagamento cancela com motivo
  const f2 = await rpcOk("outra comanda", "comanda_abrir", { nome: "Fiado 103b" });
  await rpcOk("lança 1 (R$ 10)", "comanda_adicionar_itens", { comanda_id: f2.id, itens: [item(1)] });
  await rpcOk("paga os R$ 10", "comanda_pagar_valor", { comanda_id: f2.id, forma: "pix", valor: 10 });
  await rpcErr("comanda já paga não vira fiado", "comanda_virar_fiado", { id: f2.id, nome: "Fulano" }, /já está paga/);
  const gf2 = (await lista(f2.id)).pagamentos[0];
  await rpcOk("desfaz o pagamento", "comanda_desfazer_pagamento", { id: gf2.id });
  await rpcOk("vira fiado", "comanda_virar_fiado", { id: f2.id, nome: "Fulano" });
  await rpcErr("cancelar fiado sem motivo", "comanda_cancelar", { id: f2.id }, /motivo/);
  await rpcOk("cancela o fiado com motivo", "comanda_cancelar", { id: f2.id, motivo: "pagou em outra conta" });
  (await lista(f2.id)) === undefined ? pass("fiado cancelado sai da lista") : bad("fiado cancelado");
  await asSuper();
  const tz = await one("select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'deusede' and p.proname in ('comanda_virar_fiado', 'comanda_pagar_valor', 'comanda_desfazer_pagamento') and exists (select 1 from unnest(p.proconfig) c where c ilike 'timezone=%')");
  tz.n === 3 ? pass("funções novas no horário de Brasília") : bad("timezone", JSON.stringify(tz));
}

// 0115: ORGANIZAR AS MESAS ARRASTANDO E SOLTANDO
{
  console.log("\n115) MESAS: ORDEM GUARDADA (0115)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0115_mesas_arrastar.sql", dir), "utf8")); pass("0115 roda (de novo) sem erro"); } catch (e) { bad("0115", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const antes = await rpc("comandas_listar", {});
  antes.ordem_mesas === null ? pass("sem ordem guardada: lista traz ordem_mesas = null") : bad("ordem inicial", JSON.stringify(antes.ordem_mesas));
  const comandasAntes = JSON.stringify(antes.comandas);
  await rpcOk("guarda a ordem 3, 1, 2", "comanda_mesas_ordem_salvar", { ordem: [3, 1, 2] });
  JSON.stringify((await rpc("comandas_listar", {})).ordem_mesas) === "[3,1,2]" ? pass("lista traz a ordem guardada") : bad("ordem guardada");
  JSON.stringify((await rpc("comandas_listar", {})).comandas) === comandasAntes ? pass("organizar não mexe nas comandas") : bad("comandas mudaram");
  await rpcErr("mesa repetida", "comanda_mesas_ordem_salvar", { ordem: [1, 1] }, /duas vezes/);
  await rpcErr("mesa 0", "comanda_mesas_ordem_salvar", { ordem: [0, 1] }, /inválida/);
  await rpcErr("mesa 201", "comanda_mesas_ordem_salvar", { ordem: [201] }, /inválida/);
  await rpcErr("texto no lugar da mesa", "comanda_mesas_ordem_salvar", { ordem: ["abc"] }, /inválida/);
  await rpcErr("ordem que não é lista", "comanda_mesas_ordem_salvar", { ordem: 3 }, /inválida/);
  await as(LEITOR);
  await rpcErr("leitor não organiza as mesas", "comanda_mesas_ordem_salvar", { ordem: [2, 1] }, /permissão/);
  await as(ADMIN);
  await rpcOk("volta para 1, 2, 3", "comanda_mesas_ordem_salvar", { ordem: null });
  (await rpc("comandas_listar", {})).ordem_mesas === null ? pass("ordem de sempre de novo (null)") : bad("voltar ordem");
  await asSuper();
  const tz = await one("select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'deusede' and p.proname in ('comanda_mesas_ordem_salvar', 'comandas_listar') and exists (select 1 from unnest(p.proconfig) c where c ilike 'timezone=%')");
  tz.n === 2 ? pass("funções no horário de Brasília") : bad("timezone 0115", JSON.stringify(tz));
}

// 0114: AGENDAR PEDIDO PELO SITE COM PIX PAGO ANTES
{
  console.log("\n114) AGENDAR PEDIDO COM PIX PAGO ANTES (0114)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0114_site_agendar_pedido_pix.sql", dir), "utf8")); pass("0114 roda (de novo) sem erro"); } catch (e) { bad("0114", e.message); }
  await db.exec("set search_path = deusede, public");
  // a trava contra robô conta os pedidos da última hora: os dos testes de cima ficam para trás
  await db.exec("update deusede.site_pedidos set criado_em = criado_em - interval '2 hours' where criado_em > now() - interval '1 hour'");
  const pub = async (sql, params) => { await as(null); return db.query(sql, params).then((r) => r.rows[0].r, (e) => ({ erro: e.message })); };
  const agendar = (p) => pub("select public.deusede_site_agendar_pedido($1::jsonb) r", [JSON.stringify(p)]);
  const prod = await one("select id, preco_venda::float8 preco from deusede.produtos where ativo and preco_venda is not null and coalesce((select sp.mostrar_no_site from deusede.site_produtos sp where sp.produto_id = produtos.id), true) order by nome limit 1");
  // amanhã às 19:30 em Belém
  const belem = new Date(Date.now() - 3 * 3600e3);
  const amanha = new Date(Date.UTC(belem.getUTCFullYear(), belem.getUTCMonth(), belem.getUTCDate() + 1)).toISOString().slice(0, 10);
  const longe = new Date(Date.UTC(belem.getUTCFullYear(), belem.getUTCMonth(), belem.getUTCDate() + 9)).toISOString().slice(0, 10);
  const quando = `${amanha}T19:30:00-03:00`;
  const base = { nome: "Cliente Agenda", telefone: "93944440112", tipo: "retirada", forma_pagamento: "dinheiro", itens: [{ produto_id: prod.id, quantidade: 2 }], agendado_para: quando };

  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, mostrar_produtos: true, categorias_ocultas: [] });
  await rpcOk("entrega e pedido pelo app ligados", "site_entrega_salvar", { ativo: true, pedido_app: true, pedido_whatsapp: true, loja_lat: -3.68, loja_lng: -53.73, faixas: [{ ate_km: 3, taxa: 5 }] });
  let r = await pub("select public.deusede_site_agendamento() r");
  r?.ativo === false ? pass("agendamento começa desligado") : bad("agendamento ligado de início", JSON.stringify(r));
  r = await agendar(base);
  /desligado/.test(r?.erro ?? "") ? pass("agendar com tudo desligado: barrado") : bad("agendou desligado", JSON.stringify(r));
  await as(SEM_PERFIL);
  await expectErr("vendedor não vê a chave Pix", "select deusede.site_pix_config('{}')", /administrador/);
  await as(ADMIN);
  await rpcErr("não liga sem chave Pix", "site_pix_salvar", { agendar: true, chave_tipo: "telefone", chave: "", nome: "Loja", cidade: "Uruara" }, /chave Pix/);
  await rpcErr("CPF errado barrado", "site_pix_salvar", { chave_tipo: "cpf", chave: "123" }, /11 números/);
  await rpcErr("chave aleatória errada barrada", "site_pix_salvar", { chave_tipo: "aleatoria", chave: "abc" }, /aleatória/);
  const cfg = await rpcOk("ADM liga com chave telefone", "site_pix_salvar", { agendar: true, chave_tipo: "telefone", chave: "(93) 98413-3489", nome: "Deu Sede", cidade: "Uruará", dias: 7, antecedencia_min: 60, quem: "Matheus" });
  cfg?.chave === "+5593984133489" ? pass("telefone vira +55 com DDD") : bad("chave telefone", JSON.stringify(cfg));
  r = await pub("select public.deusede_site_agendamento() r");
  r?.ativo && r.chave === "+5593984133489" && r.dias === 7 ? pass("site recebe a chave e os dias") : bad("agendamento público", JSON.stringify(r));

  r = await agendar({ ...base, agendado_para: `${amanha}T15:00:00-03:00` });
  /18h e 22h30/.test(r?.erro ?? "") ? pass("fora das 18h–22h30: barrado") : bad("15h", JSON.stringify(r));
  r = await agendar({ ...base, agendado_para: `${amanha}T19:15:00-03:00` });
  /18h e 22h30/.test(r?.erro ?? "") ? pass("só de 30 em 30 minutos") : bad("19:15", JSON.stringify(r));
  r = await agendar({ ...base, agendado_para: `${longe}T19:00:00-03:00` });
  /dia\(s\) à frente/.test(r?.erro ?? "") ? pass("longe demais: barrado") : bad("9 dias", JSON.stringify(r));
  r = await agendar({ ...base, agendado_para: new Date(Date.now() - 3600e3).toISOString() });
  /antecedência|18h/.test(r?.erro ?? "") ? pass("horário que já passou: barrado") : bad("passado", JSON.stringify(r));
  r = await agendar({ ...base, tipo: "entrega", endereco: "Rua A, 1" });
  /localização/.test(r?.erro ?? "") ? pass("entrega agendada pede a localização") : bad("entrega sem gps", JSON.stringify(r));

  const a1 = await agendar(base);
  a1?.id && a1.forma_pagamento === undefined && Number(a1.pix_valor) === Math.round(prod.preco * 2 * 100) / 100 && a1.txid === `DEUSEDE${a1.numero}` && a1.comprovante_caminho?.startsWith(`pedido-${a1.id}/`)
    ? pass(`agendado: Pix de R$ ${a1.pix_valor}, identificador ${a1.txid}`) : bad("agendar", JSON.stringify(a1));
  const a2 = await agendar({ ...base, telefone: "93944440108", tipo: "entrega", endereco: "Rua B, 2", lat: -3.70, lng: -53.73 });
  Number(a2?.pix_valor) === Math.round((prod.preco * 2 + 5) * 100) / 100 ? pass("entrega agendada: Pix já com a taxa (R$ 5)") : bad("pix com taxa", JSON.stringify(a2));
  await asSuper();
  const g1 = await one("select forma_pagamento, troco_para, agendado_para from deusede.site_pedidos where id = $1", [a1.id]);
  g1.forma_pagamento === "pix" && g1.troco_para === null && new Date(g1.agendado_para).getTime() === new Date(quando).getTime() ? pass("forma vira Pix e guarda o horário") : bad("gravado", JSON.stringify(g1));

  await as(SEM_PERFIL);
  let l = await rpcOk("PDV lista", "site_pedidos_listar", { abertos: true });
  const novos0 = l?.novos;
  const la1 = l?.pedidos?.find((x) => x.id === a1.id);
  la1 && la1.comprovante === null && !("comprovante_vaga" in la1) ? pass("PDV vê o agendado esperando comprovante (sem o lugar reservado)") : bad("lista agendado", JSON.stringify(la1));
  await rpcErr("vendedor não aceita agendado", "site_pedido_status", { id: a1.id, status: "aceito" }, /administrador/);
  await as(ADMIN);
  await rpcErr("ADM não aceita sem comprovante", "site_pedido_status", { id: a1.id, status: "aceito" }, /comprovante/);

  // comprovante: só no lugar reservado, e confirma
  const liberado = (nome) => pub("select public.deusede_site_comprovante_liberado($1) r", [nome]);
  (await liberado(a1.comprovante_caminho)) === true && (await liberado(`pedido-${a1.id}/outro`)) === false ? pass("Storage: só grava no lugar reservado") : bad("liberado");
  r = await pub("select public.deusede_site_comprovante_confirmar($1) r", [a1.id]);
  r?.ok ? pass("cliente confirma o comprovante") : bad("confirmar", JSON.stringify(r));
  (await liberado(a1.comprovante_caminho)) === false ? pass("depois de confirmar, o lugar fecha") : bad("lugar aberto");
  r = await pub("select public.deusede_site_pedido_situacao($1) r", [a1.id]);
  r?.tem_comprovante === true && r.agendado_para && Number(r.pix_valor) > 0 ? pass("cliente acompanha: agendado, com comprovante") : bad("situação", JSON.stringify(r));
  await as(SEM_PERFIL);
  l = await rpcOk("PDV lista de novo", "site_pedidos_listar", { abertos: true });
  l?.novos === novos0 + 1 ? pass("com o comprovante, o agendado conta como novo (toca no PDV)") : bad("novos", `${novos0} → ${l?.novos}`);

  await as(ADMIN);
  await rpcOk("ADM aceita o agendado com comprovante", "site_pedido_status", { id: a1.id, status: "aceito", quem: "Matheus" });
  r = await pub("select public.deusede_site_comprovante_vaga($1) r", [a1.id]);
  /já respondeu/.test(r?.erro ?? "") ? pass("depois de aceito, não troca o comprovante") : bad("vaga depois de aceito", JSON.stringify(r));
  await as(ADMIN);
  await rpcErr("recusar sem motivo", "site_pedido_status", { id: a2.id, status: "cancelado" }, /motivo/);
  await rpcOk("ADM recusa o outro (devolve o Pix no banco)", "site_pedido_status", { id: a2.id, status: "cancelado", motivo: "Pix não caiu" });

  // motoboy: agendado aceito só aparece 1 hora antes
  const a3 = await agendar({ ...base, telefone: "93944440109", tipo: "entrega", endereco: "Rua C, 3", lat: -3.69, lng: -53.73 });
  await asSuper();
  await db.query("update deusede.site_pedidos set comprovante = 'x', status = 'aceito' where id = $1", [a3.id]);
  const moto = await one("insert into deusede.motoboys (nome, telefone, status, origem) values ('Moto 0112', '93933330112', 'ativo', 'adm') returning acesso");
  let pm = await pub("select public.deusede_motoboy_painel($1) r", [moto.acesso]);
  !pm?.disponiveis?.some((x) => x.id === a3.id) ? pass("agendado para amanhã: motoboy ainda não vê") : bad("motoboy viu cedo", JSON.stringify(pm));
  r = await pub("select public.deusede_motoboy_pegar($1, $2) r", [moto.acesso, a3.id]);
  r?.erro ? pass("e não consegue pegar antes da hora") : bad("pegou cedo", JSON.stringify(r));
  await asSuper();
  await db.query("update deusede.site_pedidos set agendado_para = now() + interval '30 minutes' where id = $1", [a3.id]);
  pm = await pub("select public.deusede_motoboy_painel($1) r", [moto.acesso]);
  pm?.disponiveis?.some((x) => x.id === a3.id && x.agendado_para) ? pass("1 hora antes: aparece para o motoboy, com o horário") : bad("motoboy na hora", JSON.stringify(pm));
  await pub("select public.deusede_motoboy_pegar($1, $2) r", [moto.acesso, a3.id]);
  pm = await pub("select public.deusede_motoboy_painel($1) r", [moto.acesso]);
  pm?.minhas?.find((x) => x.id === a3.id)?.pago_antes === true ? pass("motoboy vê que já foi pago no Pix") : bad("pago antes", JSON.stringify(pm?.minhas));

  // pedido normal continua igual
  await as(null);
  const n1 = await pub("select public.deusede_site_enviar_pedido($1::jsonb) r", [JSON.stringify({ nome: "Normal", telefone: "93944440110", tipo: "retirada", forma_pagamento: "dinheiro", itens: [{ produto_id: prod.id, quantidade: 1 }] })]);
  await as(SEM_PERFIL);
  n1?.id ? await rpcOk("pedido normal: vendedor aceita como antes", "site_pedido_status", { id: n1.id, status: "aceito" }) : bad("pedido normal", JSON.stringify(n1));

  await as(ADMIN);
  await rpcOk("desliga o agendamento", "site_pix_salvar", { ...cfg, agendar: false });
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0109: CÓPIA DE SEGURANÇA
{
  console.log("\n109) CÓPIA DE SEGURANÇA (0109)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0109_copia_seguranca.sql", dir), "utf8")); pass("0109 roda de novo sem erro"); } catch (e) { bad("0109", e.message); }
  await db.exec("set search_path = deusede, public");
  const conta = {};
  for (const t of ["vendas", "venda_itens", "produtos", "caixa_movimentos", "estoque_movimentos", "notas_entrada", "comandas"]) conta[t] = (await one(`select count(*)::int n from deusede.${t}`)).n;
  await as(ADMIN);
  const c = await rpcOk("administrador faz a cópia", "copia_seguranca", {});
  Object.entries(conta).every(([t, n]) => c.tabelas[t]?.length === n) && conta.vendas > 0 ? pass("todas as linhas das tabelas principais estão na cópia") : bad("linhas", JSON.stringify(conta));
  Array.isArray(c.estoque) && c.estoque.length > 0 && c.saldo_caixa !== undefined ? pass("vem com o estoque e o saldo do momento") : bad("estoque/saldo");
  const nomes = Object.keys(c.tabelas);
  !nomes.some((t) => /^(seguranca|push_config|motoboy_push|senha_tentativas|cpe_)/.test(t)) && !/"(pin_hash|pin_sal|codigo_hash|senha_hash)"/.test(JSON.stringify(c)) ? pass("sem senhas, chaves e contas pessoais") : bad("segredo na cópia", nomes.join());
  await as(LEITOR);
  await rpcErr("quem só consulta não faz cópia", "copia_seguranca", {}, /só para administrador/);
  await asSuper();
}

// 0111: ROTINAS
{
  console.log("\n111) ROTINAS (0111)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0111_rotinas.sql", dir), "utf8")); pass("0111 roda de novo sem erro"); } catch (e) { bad("0111", e.message); }
  await db.exec("set search_path = deusede, public");
  const v = await one("select deusede.rotina_dia('2026-12-25 02:00-03')::text a, deusede.rotina_dia('2026-12-25 06:00-03')::text b, (select count(*)::int from deusede.rotina_itens) n");
  v.a === "2026-12-24" && v.b === "2026-12-25" ? pass("às 2h ainda é o dia anterior; às 6h vira") : bad("virada", JSON.stringify(v));
  v.n === 20 ? pass("rodar de novo não repete a lista") : bad("lista inicial", v.n);
  await as(ADMIN);
  let d = await rpcOk("lê as rotinas", "rotinas_dados", {});
  new Set(d.itens.map((i) => i.periodo)).size === 5 && d.itens.every((i) => !i.feito_em) ? pass("5 partes do dia, nada marcado") : bad("lista", JSON.stringify(d));
  const id = d.itens.find((i) => i.dia_semana === null).id, ver = (x) => x.itens.find((i) => i.id === id);
  await rpcOk("marca", "rotina_marcar", { id, feito: true, quem: "Matheus Luz" });
  d = await rpcOk("marca de novo", "rotina_marcar", { id, feito: true, quem: "Outro" });
  ver(d).quem === "Matheus Luz" ? pass("fica o primeiro que marcou") : bad("quem", JSON.stringify(ver(d)));
  d = await rpcOk("desmarca", "rotina_marcar", { id, feito: false });
  !ver(d).feito_em ? pass("desmarcado") : bad("desmarcar");
  await rpcOk("marca outra vez", "rotina_marcar", { id });
  await asSuper(); await db.exec("update deusede.rotina_feitos set dia = dia - 1"); await as(ADMIN);
  d = await rpcOk("dia seguinte", "rotinas_dados", {});
  !ver(d).feito_em ? pass("no dia seguinte começa limpo") : bad("dia seguinte");
  d = await rpcOk("acrescenta", "rotina_item_salvar", { periodo: "noite", texto: "  Limpar o balcão ", dia_semana: (new Date(d.dia + "T12:00Z").getUTCDay() + 1) % 7 });
  const novo = d.itens.find((i) => i.texto === "Limpar o balcão");
  novo && novo.hoje === false ? pass("item de outro dia da semana não conta hoje") : bad("dia da semana", JSON.stringify(novo));
  d = await rpcOk("muda para todo dia", "rotina_item_salvar", { id: novo.id, periodo: "final", texto: "Limpar o balcão", dia_semana: null });
  d.itens.find((i) => i.id === novo.id).hoje ? pass("agora vale hoje") : bad("mudar");
  await rpcErr("texto vazio", "rotina_item_salvar", { periodo: "noite", texto: " " }, /Escreva/);
  d = await rpcOk("tira", "rotina_item_tirar", { id });
  !ver(d) ? pass("saiu da lista") : bad("tirar");
  await rpcErr("marcar o que saiu", "rotina_marcar", { id }, /saiu da rotina/);
  await as(LEITOR);
  await rpcErr("quem só consulta não muda a lista", "rotina_item_salvar", { periodo: "noite", texto: "abc" }, /permissão/);
  await asSuper();
}

// 0108: CAIXINHAS
{
  console.log("\n108) CAIXINHAS: SEPARAR O DINHEIRO POR DIA (0108)");
  await asSuper();
  for (const f of ["0107_copao_baixa_garrafa.sql", "0108_caixinhas.sql"]) {
    try { await db.exec(readFileSync(new URL(f, dir), "utf8")); pass(`${f} roda de novo sem erro`); } catch (e) { bad(f, e.message); }
  }
  await db.exec("set search_path = deusede, public");
  // o teste não depende da data do computador: começa ontem, com o padrão
  await db.exec("delete from deusede.caixinha_retiradas; delete from deusede.caixinha_percentuais; insert into deusede.caixinha_percentuais (caixinha_id, a_partir_de, percentual) select x.id, deusede.data_brasil(now()) - 1, x.p from (values ('lucro',5),('matheus',3),('eron',3),('impostos',1),('contas',10)) x(id,p)");
  await db.exec("alter table deusede.vendas disable trigger user; insert into deusede.vendas (forma_pagamento, subtotal, total, created_at) values ('pix', 200, 200, now() - interval '1 day'), ('pix', 333.33, 333.33, now()); alter table deusede.vendas enable trigger user; insert into deusede.caixa_movimentos (origem, valor, descricao) values ('saida_pdv', 100000, 'saldo para o teste')");
  await as(ADMIN);
  const N = Number, perto = (a, b) => Math.abs(N(a) - N(b)) < 0.001;
  const K = (n) => `00000000-0000-0000-0000-000000000${n}`;
  const cx = (c, id) => c.caixinhas.find((x) => x.id === id);
  let c = await rpcOk("lê as caixinhas", "caixinha_dados", {});
  c.caixinhas.map((x) => `${x.id}:${N(x.percentual)}`).join() === "lucro:5,matheus:3,eron:3,impostos:1,contas:10" ? pass("5 caixinhas com o padrão, na ordem") : bad("padrão", JSON.stringify(c.caixinhas));
  const ontem = c.dias.find((x) => x.dia < c.hoje), hoje = c.dias.find((x) => x.dia === c.hoje);
  const cent = (v, p) => Math.round(Math.round(N(v) * 100) * p / 100 + 1e-9) / 100;
  ontem && hoje && [ontem, hoje].every((x) => x.itens.every((i) => perto(i.falta, cent(x.vendas, N(i.percentual))))) ? pass("cada caixinha separa o seu percentual das vendas do dia") : bad("percentual do dia", JSON.stringify(c.dias));
  perto(c.pendente, N(ontem.falta) + N(hoje.falta)) && perto(c.pendente, c.caixinhas.reduce((t, x) => t + N(x.pendente), 0)) ? pass("o que não foi retirado acumula; total por dia = total por caixinha") : bad("acumula", JSON.stringify(c));
  const deAntes = c.dias.filter((x) => x.dia < c.segunda).reduce((t, x) => t + N(x.falta), 0);
  perto(c.a_retirar, deAntes) && perto(c.a_retirar, c.caixinhas.reduce((t, x) => t + N(x.a_retirar), 0)) ? pass("para retirar na segunda = só as semanas que já fecharam") : bad("semana", JSON.stringify(c));
  await rpcErr("até uma data sem nada", "caixinha_retirar", { chave: K(113), forma: "pix", ate: "2020-01-01" }, /Não há nada/);
  await rpcErr("até ontem não inclui hoje", "caixinha_retirar", { chave: K(113), forma: "pix", ate: ontem.dia, valor: N(c.pendente) }, /O valor mudou/);
  await rpcErr("forma obrigatória", "caixinha_retirar", { chave: K(108) }, /dinheiro ou PIX/);
  await rpcErr("valor diferente do que a tela mostrou", "caixinha_retirar", { chave: K(108), forma: "pix", valor: 1 }, /O valor mudou/);
  const s0 = N(c.saldo_caixa), p0 = N(c.pendente), m0 = N(cx(c, "matheus").pendente), e0 = N(cx(c, "eron").pendente);
  c = await rpcOk("retira só a do Matheus", "caixinha_retirar", { chave: K(108), forma: "pix", caixinha: "matheus", valor: m0, quem: "Matheus Luz" });
  perto(c.saldo_caixa, s0 - m0) && N(cx(c, "matheus").pendente) === 0 && perto(cx(c, "eron").pendente, e0) ? pass("sai do caixa só a do Matheus; a do Eron continua pendente") : bad("só Matheus", JSON.stringify(c.caixinhas));
  /\(PIX\) Caixinha Matheus - \d\d\/\d\d a \d\d\/\d\d · por Matheus Luz/.test(c.retiradas[0].descricao) ? pass("a saída diz a forma, a caixinha e os dias") : bad("descrição", c.retiradas[0].descricao);
  const s1 = N(c.saldo_caixa);
  c = await rpcOk("toque duplo (mesma chave)", "caixinha_retirar", { chave: K(108), forma: "pix", caixinha: "matheus" });
  N(c.saldo_caixa) === s1 ? pass("toque duplo não tira de novo") : bad("toque duplo");
  await rpcErr("já retirada", "caixinha_retirar", { chave: K(109), forma: "pix", caixinha: "matheus" }, /Não há nada/);
  await rpcOk("desfaz a retirada", "estornar_saida_caixa", { id: c.retiradas[0].id });
  c = await rpcOk("lê depois de desfazer", "caixinha_dados", {});
  perto(c.saldo_caixa, s0) && perto(c.pendente, p0) && c.retiradas[0].desfeita ? pass("desfeita: volta ao caixa e fica pendente de novo") : bad("desfazer", JSON.stringify(c));
  const n0 = c.retiradas.length;
  c = await rpcOk("retira o dia de ontem inteiro", "caixinha_retirar", { chave: K(110), forma: "dinheiro", dia: ontem.dia, valor: N(ontem.falta) });
  c.retiradas.length === n0 + 5 && perto(c.pendente, hoje.falta) ? pass("uma saída separada para cada caixinha") : bad("dia inteiro", JSON.stringify(c.retiradas));
  c = await rpcOk("retira tudo", "caixinha_retirar", { chave: K(111), forma: "pix", valor: N(c.pendente) });
  N(c.pendente) === 0 && perto(c.saldo_caixa, s0 - p0) ? pass("nada pendente; saiu do caixa exatamente o total") : bad("tudo", JSON.stringify(c));
  await rpcErr("percentual inválido", "caixinha_percentuais_salvar", { percentuais: { lucro: 80, matheus: 3, eron: 3, impostos: 1, contas: 10 } }, /inválido/);
  await rpcErr("soma alta demais", "caixinha_percentuais_salvar", { percentuais: { lucro: 40, matheus: 10, eron: 10, impostos: 1, contas: 10 } }, /somam 71%/);
  c = await rpcOk("muda os percentuais", "caixinha_percentuais_salvar", { percentuais: { lucro: 10, matheus: 0, eron: 3, impostos: 1, contas: 10 } });
  N(c.dias.find((x) => x.dia === ontem.dia).itens[0].percentual) === 5 && N(cx(c, "lucro").percentual) === 10 && N(cx(c, "matheus").percentual) === 0 ? pass("vale de hoje em diante; ontem não muda") : bad("percentuais", JSON.stringify(c));
  await as(LEITOR);
  await rpcErr("quem só consulta não retira", "caixinha_retirar", { chave: K(112), forma: "pix" }, /permissão/);
  await expectErr("tabela fechada para leitura direta", "select * from deusede.caixinha_retiradas", /permission denied/);
  await asSuper();
}

// 0110: CAIXINHAS, SUBIDA E USO
{
  console.log("\n110) CAIXINHAS: SUBIDA DO LUCRO E USO (0110)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0110_caixinhas_plano.sql", dir), "utf8")); pass("0110 roda de novo sem erro"); } catch (e) { bad("0110", e.message); }
  await db.exec("set search_path = deusede, public");
  const N = Number, U = (n) => `00000000-0000-0000-0110-00000000000${n}`;
  const tri = await one("select deusede.caixinha_proximo_trimestre('2026-12-24')::text a, deusede.caixinha_proximo_trimestre('2027-01-05')::text b, deusede.caixinha_proximo_trimestre('2027-02-20')::text c");
  tri.a === "2027-04-01" && tri.b === "2027-04-01" && tri.c === "2027-07-01" ? pass("a subida começa no trimestre com 60 dias ou mais pela frente") : bad("trimestre", JSON.stringify(tri));
  // caixinha com 5 meses de uso; a retirada do lucro foi antes deste trimestre
  await db.exec("delete from deusede.caixinha_retiradas; delete from deusede.caixinha_usos; delete from deusede.caixinha_percentuais; insert into deusede.caixinha_percentuais (caixinha_id, a_partir_de, percentual) select x.id, deusede.data_brasil(now()) - 200, x.p from (values ('lucro',5),('matheus',3),('eron',3),('impostos',1),('contas',10)) x(id,p)");
  await db.exec(`with m as (insert into deusede.caixa_movimentos (origem, valor, descricao) values ('saida_pdv', -300.01, 'Caixinha teste') returning id)
    insert into deusede.caixinha_retiradas (caixinha_id, dia, valor, movimento_id, chave, criado_em) select x.c, current_date - 150, x.v, m.id, '${U(9)}', now() - interval '150 days' from m, (values ('lucro', 200.01), ('contas', 100)) x(c, v)`);
  const caixa0 = N((await one("select deusede.saldo_caixa() s")).s);
  await as(ADMIN);
  let d = await rpcOk("salva a subida: 1% até 8%", "caixinha_plano_salvar", { ativa: true, passo: 1, teto: 8 });
  const g = d.plano.degraus;
  g.map((x) => N(x.percentual)).join() === "6,7,8" && g.every((x) => /-(01|04|07|10)-01$/.test(x.dia)) ? pass("6, 7 e 8%, um degrau por trimestre") : bad("degraus", JSON.stringify(g));
  const antes = g[0].dia, segundo = g[1].dia;
  d = await rpcOk("adia 3 meses", "caixinha_plano_salvar", { ativa: true, passo: 1, teto: 8, adiar: true });
  d.plano.degraus[0].dia === segundo && antes < segundo ? pass("adiar empurra um trimestre") : bad("adiar", JSON.stringify(d.plano));
  await rpcErr("limite alto demais com as outras", "caixinha_percentuais_salvar", { percentuais: { lucro: 5, matheus: 20, eron: 20, impostos: 5, contas: 10 } }, /passam de 60%/);
  await rpcOk("muda o lucro na mão", "caixinha_percentuais_salvar", { percentuais: { lucro: 7, matheus: 3, eron: 3, impostos: 1, contas: 10 } });
  d = await rpcOk("lê o plano", "caixinha_plano_dados", {});
  d.plano.degraus.map((x) => N(x.percentual)).join() === "8" ? pass("a subida continua do novo percentual") : bad("refaz", JSON.stringify(d.plano));
  d = await rpcOk("desliga a subida", "caixinha_plano_salvar", { ativa: false, passo: 1, teto: 8 });
  d.plano.degraus.length === 0 ? pass("desligada: nenhum degrau") : bad("desligar");
  N(d.guardado.lucro) === 200.01 && N(d.guardado.contas) === 100 ? pass("mostra quanto tem em cada caixinha") : bad("guardado", JSON.stringify(d.guardado));
  d = await rpcOk("usa a de contas", "caixinha_usar", { chave: U(3), caixinha: "contas", valor: 60, descricao: "Aluguel" });
  d = await rpcOk("toque duplo", "caixinha_usar", { chave: U(3), caixinha: "contas", valor: 60, descricao: "Aluguel" });
  N(d.guardado.contas) === 40 ? pass("usa uma vez só") : bad("uso", JSON.stringify(d.guardado));
  await rpcErr("não usa mais do que tem", "caixinha_usar", { chave: U(4), caixinha: "contas", valor: 41, descricao: "Luz" }, /tem só R\$ 40,00/);
  await rpcErr("uso sem dizer com o quê", "caixinha_usar", { chave: U(4), caixinha: "contas", valor: 1 }, /com o que usou/);
  d = await rpcOk("desfaz o uso", "caixinha_uso_desfazer", { id: d.usos[0].id });
  N(d.guardado.contas) === 100 ? pass("desfeito volta para a caixinha") : bad("desfazer uso");
  await asSuper();
  N((await one("select deusede.saldo_caixa() s")).s) === caixa0 ? pass("uso não mexe no caixa") : bad("mexeu no caixa");
  await as(LEITOR);
  await rpcErr("quem só consulta não usa", "caixinha_usar", { chave: U(5), caixinha: "contas", valor: 1, descricao: "x" }, /permissão/);
  await asSuper();
}

// 0112: HORA DE ABERTURA DA VENDA NO RECIBO
{
  console.log("\n112) HORA DE ABERTURA DA VENDA NO RECIBO (0112)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0112_venda_aberta_em.sql", dir), "utf8")); pass("0112 roda de novo sem erro"); } catch (e) { bad("0112", e.message); }
  const antes = await one("select count(*)::int n, sum(total)::float8 t, count(aberta_em)::int a, max(numero) m from deusede.vendas");
  antes.a === 0 ? pass("vendas antigas ficam sem hora de abertura (nada alterado)") : bad("antigas", JSON.stringify(antes));
  await as(ADMIN);
  const pc = await rpcOk("produto 112 a R$ 10", "salvar_produto", { nome: "Cerveja 112", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
  await rpcOk("entrada de 20", "registrar_movimento_estoque", { produto_id: pc.id, tipo: "entrada", quantidade: 20, custo: 5 });
  const item = (n) => ({ produto_id: pc.id, quantidade: n, preco_unitario: 10 });
  const env = (chave, payload, feito_em = new Date().toISOString()) => ({ chave, funcao: "registrar_venda", feito_em, payload });
  // balcão: o PDV manda a hora em que o primeiro item entrou no carrinho
  const aberta = new Date(Date.now() - 25 * 60000).toISOString();
  const v1 = await rpcOk("venda de balcão aberta há 25 min", "executar_offline", env("11200000-0000-4000-8000-000000000001", { chave_idempotencia: "11200000-0000-4000-8000-0000000000a1", forma_pagamento: "pix", aberta_em: aberta, itens: [item(1)] }));
  v1 && Math.abs(new Date(v1.aberta_em) - new Date(aberta)) < 1000 && new Date(v1.created_at) > new Date(v1.aberta_em) ? pass("recibo traz a abertura e o fechamento") : bad("balcão", JSON.stringify(v1 && { a: v1.aberta_em, c: v1.created_at }));
  const v1b = await rpcOk("obter_venda depois (reimpressão)", "obter_venda", { id: v1.id });
  v1b?.aberta_em && +new Date(v1b.aberta_em) === +new Date(v1.aberta_em) ? pass("reimpressão mostra a mesma abertura") : bad("reimpressão", JSON.stringify(v1b?.aberta_em));
  // hora estranha: no futuro ou de muito tempo atrás não vale
  const v2 = await rpcOk("abertura no futuro", "executar_offline", env("11200000-0000-4000-8000-000000000002", { chave_idempotencia: "11200000-0000-4000-8000-0000000000a2", forma_pagamento: "pix", aberta_em: new Date(Date.now() + 3 * 3600000).toISOString(), itens: [item(1)] }));
  v2 && v2.aberta_em == null ? pass("abertura no futuro é ignorada") : bad("futuro", JSON.stringify(v2?.aberta_em));
  const v3 = await rpcOk("abertura com texto inválido", "executar_offline", env("11200000-0000-4000-8000-000000000003", { chave_idempotencia: "11200000-0000-4000-8000-0000000000a3", forma_pagamento: "pix", aberta_em: "ontem", itens: [item(1)] }));
  v3 && v3.aberta_em == null && num(v3.total) === 10 ? pass("texto inválido: venda passa, sem abertura") : bad("inválido", JSON.stringify(v3));
  // a hora de abertura não vaza para outra ação da mesma conexão
  const v4 = await rpcOk("venda direta sem abertura", "registrar_venda", { chave_idempotencia: "11200000-0000-4000-8000-0000000000a4", forma_pagamento: "pix", itens: [item(1)] });
  v4 && v4.aberta_em == null ? pass("venda sem a hora de abertura fica vazia") : bad("vazou", JSON.stringify(v4?.aberta_em));
  // venda feita sem internet: fechamento = hora real, abertura antes dela
  const ontem = new Date(Date.now() - 24 * 3600000);
  const v5 = await rpcOk("venda offline de ontem", "executar_offline", env("11200000-0000-4000-8000-000000000005", { chave_idempotencia: "11200000-0000-4000-8000-0000000000a5", forma_pagamento: "pix", aberta_em: new Date(ontem - 10 * 60000).toISOString(), itens: [item(1)] }, ontem.toISOString()));
  v5 && new Date(v5.aberta_em) < new Date(v5.created_at) && Math.abs(new Date(v5.created_at) - ontem) < 1000 ? pass("offline: abriu 10 min antes de fechar, ontem") : bad("offline", JSON.stringify(v5 && { a: v5.aberta_em, c: v5.created_at }));
  // comanda aberta "ontem" e fechada hoje: o recibo traz a abertura da comanda
  const c = await rpcOk("comanda", "comanda_abrir", { nome: "Comanda 112", quem: "Ana" });
  await rpcOk("lança 2", "comanda_adicionar_itens", { comanda_id: c.id, itens: [item(2)] });
  await asSuper();
  await db.query("update deusede.comandas set aberta_em = now() - interval '20 hours' where id = $1", [c.id]);
  const abertaComanda = (await one("select aberta_em from deusede.comandas where id = $1", [c.id])).aberta_em;
  await as(ADMIN);
  const VC = "11200000-0000-4000-8000-0000000000c1";
  await rpcOk("venda da comanda (PDV manda a hora de agora)", "executar_offline", env("11200000-0000-4000-8000-0000000000c2", { chave_idempotencia: VC, forma_pagamento: "pix", aberta_em: new Date().toISOString(), itens: [item(2)] }));
  await rpcOk("fecha a comanda", "comanda_fechar", { id: c.id, venda_chave: VC });
  await asSuper();
  const idC = (await one("select id from deusede.vendas where chave_idempotencia = $1", [VC])).id;
  await as(ADMIN);
  const vc = await rpcOk("reimpressão da venda da comanda", "obter_venda", { id: idC });
  vc && Math.abs(new Date(vc.aberta_em) - new Date(abertaComanda)) < 1000 ? pass("recibo mostra a hora em que a comanda foi aberta (ontem)") : bad("comanda", JSON.stringify(vc?.aberta_em));
  // receber parte: a venda da parte também mostra a abertura da comanda
  const c2 = await rpcOk("comanda 2", "comanda_abrir", { nome: "Parte 112", quem: "Ana" });
  await rpcOk("lança 3", "comanda_adicionar_itens", { comanda_id: c2.id, itens: [item(3)] });
  const l2 = (await rpc("comandas_listar", {})).comandas.find((x) => x.id === c2.id);
  const VP = "11200000-0000-4000-8000-0000000000d1";
  const vp = await rpcOk("venda de parte", "registrar_venda", { chave_idempotencia: VP, forma_pagamento: "pix", itens: [item(1)] });
  await rpcOk("baixa 1 da comanda", "comanda_baixar_itens", { id: c2.id, venda_chave: VP, itens: [{ item_id: l2.itens[0].id, quantidade: 1 }] });
  const vp2 = await rpcOk("reimpressão da parte", "obter_venda", { id: vp.id });
  vp2?.aberta_em && Math.abs(new Date(vp2.aberta_em) - new Date(l2.aberta_em)) < 1000 ? pass("parte da comanda: abertura da comanda") : bad("parte", JSON.stringify(vp2?.aberta_em));
  await asSuper();
  const velhas = await one("select count(*)::int n, sum(total)::float8 t, count(aberta_em)::int a from deusede.vendas where numero <= $1", [antes.m]);
  velhas.n === antes.n && velhas.t === antes.t && velhas.a === 0 ? pass("vendas antigas intactas (mesmos totais)") : bad("antigas mudaram", JSON.stringify(velhas));
  const conf = await one("select count(*)::int n from deusede.vendas where aberta_em is not null");
  conf.n === 3 ? pass("só as 3 vendas novas com abertura válida guardaram a hora") : bad("contagem", JSON.stringify(conf));
}

// 0113: FIADO ACEITA MAIS PRODUTOS E VOLTA PARA A COMANDA
{
  console.log("\n113) FIADO: ADICIONAR PRODUTOS E VOLTAR PARA A COMANDA (0113)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0113_fiado_adicionar_e_voltar.sql", dir), "utf8")); pass("0113 roda de novo sem erro"); } catch (e) { bad("0113", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const pr = await rpcOk("produto 113 a R$ 10", "salvar_produto", { nome: "Cerveja 113", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
  await rpcOk("entrada de 20", "registrar_movimento_estoque", { produto_id: pr.id, tipo: "entrada", quantidade: 20, custo: 5 });
  const est = async () => { await asSuper(); const r = num((await one(`select coalesce(sum(quantidade_unidades),0) s from deusede.estoque_movimentos where produto_id='${pr.id}'`)).s); await as(ADMIN); return r; };
  const caixa = async () => num((await rpc("contas_pagar", {})).saldo_caixa);
  const lista = async (id) => (await rpc("comandas_listar", {})).comandas.find((c) => c.id === id);
  const item = (n) => ({ produto_id: pr.id, quantidade: n, preco_unitario: 10 });
  await asSuper();
  const m = (await one("select min(m)::int m from generate_series(1, (select qtd_mesas from deusede.comanda_config where id = 1)) m where not exists (select 1 from deusede.comandas c where c.mesa = m and c.status = 'aberta')")).m;
  await as(ADMIN);
  const f = await rpcOk(`abre a mesa ${m}`, "comanda_abrir", { mesa: m });
  await rpcOk("lança 1", "comanda_adicionar_itens", { comanda_id: f.id, itens: [item(1)] });
  await rpcOk("vira fiado", "comanda_virar_fiado", { id: f.id, nome: "Cliente 113" });
  const e0 = await est(); const cx0 = await caixa();
  await rpcOk("lança mais 2 no fiado", "comanda_adicionar_itens", { comanda_id: f.id, itens: [item(2)] });
  let l = await lista(f.id);
  l?.status === "fiado" && num(l.total) === 30 ? pass("fiado sobe para R$ 30 e continua no fiado") : bad("fiado com mais itens", JSON.stringify(l));
  (await est()) === e0 && (await caixa()) === cx0 ? pass("adicionar no fiado não mexe no estoque nem no caixa") : bad("estoque/caixa no fiado");
  await rpcOk("paga R$ 5", "comanda_pagar_valor", { comanda_id: f.id, forma: "pix", valor: 5 });
  await as(LEITOR);
  await rpcErr("perfil consulta não tira do fiado", "comanda_voltar_do_fiado", { id: f.id }, /permissão/);
  await as(ADMIN);
  let r = await rpcOk("volta para a comanda", "comanda_voltar_do_fiado", { id: f.id });
  l = await lista(f.id);
  r?.status === "aberta" && r.mesa === m && l?.status === "aberta" && num(l.total) === 30 && num(l.pago) === 5 ? pass("voltou para a mesa com itens e pagamento") : bad("voltar", JSON.stringify(l));
  r = await rpcOk("voltar de novo (reenvio)", "comanda_voltar_do_fiado", { id: f.id });
  r?.status === "aberta" ? pass("reenvio não dá erro") : bad("reenvio voltar", JSON.stringify(r));
  await rpcOk("depois de voltar, tira item", "comanda_remover_item", { item_id: l.itens[0].id });
  // mesa ocupada: volta só com o nome
  await rpcOk("passa para o fiado de novo", "comanda_virar_fiado", { id: f.id, nome: "Cliente 113" });
  const o = await rpcOk("outra comanda ocupa a mesa", "comanda_abrir", { mesa: m });
  r = await rpcOk("volta com a mesa ocupada", "comanda_voltar_do_fiado", { id: f.id });
  r?.status === "aberta" && r.mesa === null && r.nome === "Cliente 113" ? pass("mesa ocupada: volta sem mesa, com o nome") : bad("mesa ocupada", JSON.stringify(r));
  await rpcOk("cancela a outra", "comanda_cancelar", { id: o.id, motivo: "só testando a mesa" });
  await rpcErr("comanda cancelada não volta", "comanda_voltar_do_fiado", { id: o.id }, /não está no fiado/);
  await rpcErr("comanda cancelada não recebe item", "comanda_adicionar_itens", { comanda_id: o.id, itens: [item(1)] }, /cancelada/);
  await asSuper();
  const seg = await one("select has_function_privilege('anon', 'deusede.comanda_voltar_do_fiado(jsonb)', 'execute') a, exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = 'deusede.comanda_voltar_do_fiado(jsonb)'::regprocedure and c ilike 'timezone=%') tz");
  seg.a === false && seg.tz ? pass("sem login não chama; horário de Brasília") : bad("permissão/horário", JSON.stringify(seg));
}

// 0116: RELATÓRIO DO DIA NAS CAIXINHAS (só lê)
{
  console.log("\n116) CAIXINHAS: RELATÓRIO DO DIA (0116)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0116_caixinha_relatorio_dia.sql", dir), "utf8")); pass("0116 roda (de novo) sem erro"); } catch (e) { bad("0116", e.message); }
  await db.exec("set search_path = deusede, public");
  const conta = "select (select count(*) from deusede.vendas) + (select count(*) from deusede.caixa_movimentos) + (select count(*) from deusede.caixinha_percentuais) + (select count(*) from deusede.caixinha_retiradas) n, deusede.saldo_caixa() s";
  const antes = await one(conta);
  await as(ADMIN);
  const r = await rpcOk("relatório de hoje", "caixinha_relatorio_dia", {});
  r && ["vendas", "total", "custo", "formas", "produtos", "caixinhas", "sem_custo"].every((k) => k in r) ? pass("traz vendas, custo, formas, produtos e caixinhas") : bad("campos 0116", JSON.stringify(r));
  const v = await rpcOk("relatório de um dia sem venda", "caixinha_relatorio_dia", { dia: "2001-01-01" });
  v && Number(v.vendas) === 0 && Number(v.total) === 0 && v.produtos.length === 0 ? pass("dia sem venda vem zerado") : bad("dia vazio", JSON.stringify(v));
  await asSuper();
  JSON.stringify(await one(conta)) === JSON.stringify(antes) ? pass("relatório não mexe em nada") : bad("0116 mexeu no banco");
}

// 0117: LANÇAMENTO DO SITE (estoque, horário, cigarro) E O CAMINHO INTEIRO DO PEDIDO
{
  console.log("\n117) SITE: ESTOQUE, HORÁRIO, CIGARRO E PEDIDO DE PONTA A PONTA (0117)");
  await asSuper();
  for (const f of ["0114_site_agendar_pedido_pix.sql", "0117_site_lancamento.sql"]) await db.exec(readFileSync(new URL(f, dir), "utf8"));
  try { await db.exec(readFileSync(new URL("0117_site_lancamento.sql", dir), "utf8")); pass("0117 roda (de novo) sem erro"); } catch (e) { bad("0117", e.message); }
  await db.exec("set search_path = deusede, public");
  const aberto = async (tipo, quando) => (await one("select deusede.site_aberto($1, $2::timestamptz) a", [tipo, quando])).a;
  // 2026-12-29 é terça
  for (const [tipo, q, esperado, msg] of [
    ["retirada", "2026-12-29T13:59:00-03:00", false, "terça 13:59 fechada"],
    ["retirada", "2026-12-29T14:00:00-03:00", true, "terça 14:00 aberta"],
    ["retirada", "2026-12-30T00:59:00-03:00", true, "madrugada de quarta 00:59 ainda é o expediente de terça"],
    ["retirada", "2026-12-30T01:00:00-03:00", false, "quarta 01:00 fechada"],
    ["retirada", "2027-01-02T03:59:00-03:00", true, "sexta até 03:59"],
    ["retirada", "2027-01-02T04:00:00-03:00", false, "sexta fecha às 4h"],
    ["retirada", "2027-01-03T03:30:00-03:00", true, "sábado até as 4h"],
    ["retirada", "2027-01-04T00:30:00-03:00", true, "domingo até 1h"],
    ["retirada", "2027-01-04T20:00:00-03:00", false, "segunda fechada"],
    ["entrega", "2026-12-29T17:59:00-03:00", false, "entrega 17:59 não"],
    ["entrega", "2026-12-29T23:59:00-03:00", true, "entrega 23:59 sim"],
    ["entrega", "2026-12-30T00:00:00-03:00", false, "entrega meia-noite não"],
    ["entrega", "2027-01-04T20:00:00-03:00", false, "entrega segunda não"],
  ]) (await aberto(tipo, q)) === esperado ? pass(msg) : bad(msg);

  const pub = async (sql, params) => { await as(null); return (await db.query(sql, params)).rows[0].r; };
  const enviar = (x) => pub("select public.deusede_site_enviar_pedido($1::jsonb) r", [JSON.stringify({ nome: "Cliente Virada", telefone: "93911110117", tipo: "retirada", forma_pagamento: "dinheiro", ...x })]);
  const erro = async (msg, x, re) => { const e = await enviar(x).then(() => null, (z) => z.message); re.test(e ?? "") ? pass(`${msg}  [${e}]`) : bad(msg, e); };
  const estoque = async (id, alvo) => { await asSuper(); const s = Number((await one("select coalesce(sum(quantidade_unidades),0)::float8 s from deusede.estoque_movimentos where produto_id=$1", [id])).s); if (alvo !== s) await db.query("insert into deusede.estoque_movimentos (produto_id, tipo, origem, quantidade_unidades, motivo) values ($1, 'ajuste', 'ajuste_contagem', $2, 'teste 0117')", [id, alvo - s]); };
  const relogio = async (sim) => { await asSuper(); await db.exec(`create or replace function deusede.site_aberto(p_tipo text, p_quando timestamptz default now()) returns boolean language sql stable set search_path = deusede as $$ select ${sim} $$;`); };

  await as(ADMIN);
  await rpcOk("site no ar", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "93999990000", mostrar_precos: true, categorias_ocultas: [] });
  await rpcOk("entrega ligada", "site_entrega_salvar", { ativo: true, pedido_app: true, loja_lat: -3.68, loja_lng: -53.73, faixas: [{ ate_km: 2, taxa: 5 }, { ate_km: 3, taxa: 7 }] });
  await asSuper();
  const cat = await one("select id from deusede.categorias limit 1");
  const novo = async (nome) => one("insert into deusede.produtos (nome, categoria_id, tipo_embalagem, unidades_por_embalagem, preco_venda, preco_venda_embalagem) values ($1, $2, 'caixa', 6, 5, 27) returning id", [nome, cat.id]);
  const lata = await novo("Lata teste 0117");
  const cig = await novo("Cigarro teste 0117");
  const seda = await novo("Seda teste 0117");
  for (const x of [lata, cig, seda]) await estoque(x.id, 10);
  const promo = await one("insert into deusede.promocoes_produto (produto_id, quantidade, preco) values ($1, 3, 14) returning id", [lata.id]);
  const combo = await one("insert into deusede.combos (nome, preco) values ('Combo teste 0117', 11) returning id");
  await db.query("insert into deusede.combo_itens (combo_id, produto_id, quantidade, ordem) values ($1, $2, 2, 1)", [combo.id, lata.id]);

  const site = await pub("select public.deusede_site_cliente() r");
  site.produtos.some((x) => x.id === cig.id) ? bad("cigarro apareceu no site") : pass("cigarro não aparece no site");
  const s1 = site.produtos.find((x) => x.id === lata.id);
  site.produtos.some((x) => x.id === seda.id) && Number(s1?.saldo) === 10 ? pass("acessório aparece; site recebe a quantidade (10)") : bad("saldo no site", JSON.stringify(s1));
  Number(site.combos.find((x) => x.id === combo.id)?.itens[0].saldo) === 10 && Number(site.promocoes.find((x) => x.id === promo.id)?.saldo) === 10 ? pass("combo e promoção também recebem a quantidade") : bad("saldo combo/promoção");

  await relogio(true);
  const un = (q, id = lata.id) => ({ produto_id: id, quantidade: q });
  await erro("cigarro barrado no banco", { itens: [un(1, cig.id)] }, /só no balcão/);
  await erro("11 unidades com 10 no estoque: barrado", { itens: [un(11)] }, /Só temos 10/);
  await erro("2 caixas de 6 com 10 no estoque: barrado", { itens: [{ ...un(2), embalagem: true }] }, /Só temos 10/);
  await erro("caixa + promoção + combo somam (6+3+2=11): barrado", { itens: [{ ...un(1), embalagem: true }, { tipo: "promocao", produto_id: promo.id, quantidade: 1 }, { tipo: "combo", produto_id: combo.id, quantidade: 1 }] }, /Só temos 10/);
  const cheio = await enviar({ itens: [{ ...un(1), embalagem: true }, un(2), { tipo: "combo", produto_id: combo.id, quantidade: 1 }] }).catch((e) => ({ erro: e.message }));
  cheio.numero ? pass("exatamente 10 (6+2+2): aceito") : bad("limite exato", cheio.erro);
  await estoque(lata.id, 0);
  await erro("zerou: avisa que acabou", { itens: [un(1)] }, /acabou no estoque/);
  await estoque(lata.id, 10);
  await relogio("p_tipo = 'retirada'");
  await erro("fora do horário de entrega: barrado", { tipo: "entrega", endereco: "Rua A, 1", itens: [un(1)] }, /18h à meia-noite/);
  await relogio(false);
  await erro("loja fechada: barrado", { itens: [un(1)] }, /fechada agora/);
  await relogio(true);

  // PONTA A PONTA: cliente → PDV → motoboy → cliente vê entregue → caixa
  await as(ADMIN);
  const ana = await rpcOk("motoboy Ana ativa", "motoboy_salvar", { nome: "Ana Teste 0117", telefone: "93988880117", status: "ativo" });
  const beto = await rpcOk("motoboy Beto ativo", "motoboy_salvar", { nome: "Beto Teste 0117", telefone: "93988881117", status: "ativo" });
  const ped = await enviar({ telefone: "93911110118", tipo: "entrega", endereco: "Rua B, 20 — Centro", referencia: "casa azul", lat: -3.69, lng: -53.73, troco_para: 50, itens: [un(4)] });
  Number(ped.taxa_entrega) === 5 && Number(ped.subtotal) === 20 ? pass(`pedido ${ped.numero}: R$ 20 + entrega R$ 5`) : bad("pedido", JSON.stringify(ped));
  const sit = () => pub("select public.deusede_site_pedido_situacao($1) r", [ped.id]);
  const painel = (m) => pub("select public.deusede_motoboy_painel($1) r", [m.acesso]);
  (await sit()).status === "novo" && !(await painel(ana)).disponiveis.some((x) => x.id === ped.id) ? pass("novo: cliente acompanha; motoboy ainda não vê") : bad("novo");
  await as(ADMIN);
  await rpcOk("loja confirma", "site_pedido_status", { id: ped.id, status: "aceito" });
  (await sit()).status === "aceito" && (await painel(ana)).disponiveis.some((x) => x.id === ped.id) ? pass("confirmado: cliente vê e motoboy vê") : bad("aceito");
  await pub("select public.deusede_motoboy_pegar($1, $2) r", [ana.acesso, ped.id]);
  const s2 = await sit();
  s2.status === "saiu" && s2.motoboy_pegou === true && !s2.entregue_em ? pass("Ana pegou: cliente vê que saiu") : bad("saiu", JSON.stringify(s2));
  (await pub("select public.deusede_motoboy_pegar($1, $2) r", [beto.acesso, ped.id]).then(() => "pegou", (e) => e.message)).includes("já pegou") ? pass("Beto não pega a mesma entrega") : bad("dois pegaram");
  const minha = (await painel(ana)).minhas.find((x) => x.id === ped.id);
  minha?.lat === -3.69 && Number(minha.troco_para) === 50 ? pass("Ana tem o ponto no mapa e o troco") : bad("dados da entrega", JSON.stringify(minha));
  await pub("select public.deusede_motoboy_marcar($1, $2, 'devolver') r", [ana.acesso, ped.id]);
  (await sit()).status === "aceito" && (await painel(beto)).disponiveis.some((x) => x.id === ped.id) ? pass("Ana devolveu: volta para o Beto") : bad("devolver");
  await pub("select public.deusede_motoboy_pegar($1, $2) r", [beto.acesso, ped.id]);
  await pub("select public.deusede_motoboy_marcar($1, $2, 'entregue') r", [beto.acesso, ped.id]);
  (await sit()).entregue_em ? pass("Beto entregou: cliente vê entregue na hora") : bad("entregue");
  await as(ADMIN);
  await rpcOk("loja recebe no caixa: concluído", "site_pedido_status", { id: ped.id, status: "concluido", venda_chave: "00000000-0000-0000-0000-000000000117" });
  (await sit()).status === "concluido" ? pass("cliente vê concluído") : bad("concluído");
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0118: OBSERVAÇÃO NA COMANDA
{
  console.log("\n118) COMANDA: OBSERVAÇÃO (0118)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0118_comanda_observacao.sql", dir), "utf8")); pass("0118 roda (de novo) sem erro"); } catch (e) { bad("0118", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const c = await rpcOk("abre comanda para a observação", "comanda_abrir", { nome: "Obs 118" });
  const acha = async () => (await rpc("comandas_listar", {})).comandas.find((x) => x.id === c.id);
  (await acha())?.observacao === null ? pass("comanda nova vem sem observação") : bad("observação inicial", JSON.stringify(await acha()));
  await rpcOk("escreve a observação", "comanda_observacao", { id: c.id, observacao: "  sem gelo, paga no Pix  " });
  (await acha())?.observacao === "sem gelo, paga no Pix" ? pass("lista traz a observação (sem espaços nas pontas)") : bad("observação salva", JSON.stringify(await acha()));
  await rpcErr("observação longa demais", "comanda_observacao", { id: c.id, observacao: "x".repeat(301) }, /muito longa/);
  await rpcOk("apaga a observação", "comanda_observacao", { id: c.id, observacao: "" });
  (await acha())?.observacao === null ? pass("observação vazia fica apagada") : bad("apagar observação");
  await as(LEITOR);
  await rpcErr("leitor não escreve observação", "comanda_observacao", { id: c.id, observacao: "oi" }, /permissão/);
  await as(ADMIN);
  await rpcOk("cancela a comanda de teste", "comanda_cancelar", { id: c.id, motivo: "só testando a observação" });
  await rpcErr("comanda cancelada não muda a observação", "comanda_observacao", { id: c.id, observacao: "oi" }, /fechada/);
  await asSuper();
  const seg = await one("select has_function_privilege('anon', 'deusede.comanda_observacao(jsonb)', 'execute') a, exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = 'deusede.comanda_observacao(jsonb)'::regprocedure and c ilike 'timezone=%') tz");
  seg.a === false && seg.tz ? pass("sem login não chama; horário de Brasília") : bad("permissão/horário 0118", JSON.stringify(seg));
}

// 0119: ABA CONTRATOS EM DOCUMENTOS (só acrescenta o tipo 'contrato')
{
  console.log("\n119) DOCUMENTOS: ABA CONTRATOS (0119)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0119_documentos_contratos.sql", dir), "utf8")); pass("0119 roda (de novo) sem erro"); } catch (e) { bad("0119", e.message); }
  await db.exec("set search_path = deusede, public");
  const antes = await one("select count(*) filter (where categoria = 'documento') d, count(*) filter (where categoria = 'nota_compra') n from deusede.documentos");
  await as(ADMIN);
  const c = await rpcOk("guarda um contrato", "documento_registrar", { nome: "Comodato expositores", arquivo_nome: "comodato.pdf", caminho: "bbbbbbbb-1111-2222-3333-444444444444/comodato.pdf", tipo: "application/pdf", tamanho: 2000, categoria: "contrato" });
  c && c.categoria === "contrato" ? pass("contrato fica com o tipo 'contrato'") : bad("categoria contrato", JSON.stringify(c));
  const lista = await rpcOk("lista os contratos", "documentos_listar", { categoria: "contrato" });
  lista && lista.length === 1 && lista[0].nome === "Comodato expositores" ? pass("aba Contratos mostra só o contrato") : bad("lista contratos", JSON.stringify(lista));
  const docs = await rpcOk("lista os documentos", "documentos_listar", { categoria: "documento" });
  docs && !docs.some((d) => d.categoria === "contrato") ? pass("contrato não aparece na aba Documentos") : bad("contrato vazou", JSON.stringify(docs));
  await rpcErr("tipo desconhecido não", "documento_registrar", { nome: "X", arquivo_nome: "x.pdf", caminho: "bbbbbbbb-1111-2222-3333-444444444445/x.pdf", categoria: "outro" }, /inválido/);
  await asSuper();
  const depois = await one("select count(*) filter (where categoria = 'documento') d, count(*) filter (where categoria = 'nota_compra') n from deusede.documentos");
  JSON.stringify(depois) === JSON.stringify(antes) ? pass("documentos e notas já guardados ficam como estavam") : bad("0119 mexeu nos guardados", JSON.stringify([antes, depois]));
}

// 0120: MOTOBOY — VER A SITUAÇÃO PELO NOME E WHATSAPP (ESQUECI O CÓDIGO)
{
  console.log("\n120) MOTOBOY: SITUAÇÃO SEM O CÓDIGO (0120)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0120_motoboy_situacao_sem_codigo.sql", dir), "utf8")); pass("0120 roda sem erro"); } catch (e) { bad("0120", e.message); }
  try { await db.exec(readFileSync(new URL("0120_motoboy_situacao_sem_codigo.sql", dir), "utf8")); pass("0120 roda de novo sem erro"); } catch (e) { bad("0120 de novo", e.message); }
  await db.exec("set search_path = deusede, public");
  await db.query("insert into deusede.motoboys (nome, telefone, origem, status) values ('Márcio Esquecido Souza', '93977771180', 'site', 'candidato'), ('Paula Aprovada', '93977771181', 'site', 'ativo')");
  const antes = JSON.stringify((await db.query("select * from deusede.motoboys order by id")).rows);
  const sit = async (nome, tel) => { await as(null); try { return (await db.query("select public.deusede_motoboy_situacao_por_dados($1, $2) r", [nome, tel])).rows[0].r; } catch (e) { return { erro: e.message }; } };
  const r1 = await sit("marcio esquecido  SOUZA", "(93) 97777-1180");
  r1?.situacao === "esperando" && r1.nome === "Márcio" && !("codigo" in r1) ? pass("nome sem acento/maiúscula + WhatsApp: mostra esperando, sem código") : bad("esperando", JSON.stringify(r1));
  const r2 = await sit("Paula Aprovada", "5593977771181");
  r2?.situacao === "aprovado" && r2.tem_senha === false ? pass("com 55 na frente: aprovado, sem senha") : bad("aprovado", JSON.stringify(r2));
  /Não achamos/.test((await sit("Paula Aprovada", "93977771180")).erro ?? "") ? pass("nome de um e WhatsApp de outro: não acha") : bad("cruzado");
  /Não achamos/.test((await sit("Outra Pessoa", "93977771181")).erro ?? "") ? pass("só o WhatsApp certo: não acha") : bad("só tel");
  /nome completo/.test((await sit("ab", "93977771181")).erro ?? "") ? pass("nome curto: pede o nome completo") : bad("nome curto");
  await asSuper();
  JSON.stringify((await db.query("select * from deusede.motoboys order by id")).rows) === antes ? pass("consulta não mexe em nenhum cadastro") : bad("0120 mexeu no banco");
}

// 0121: MOTOBOY — NÚMERO DA CNH NO CADASTRO
{
  console.log("\n121) MOTOBOY: NÚMERO DA CNH (0121)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0121_motoboy_cnh_numero.sql", dir), "utf8")); pass("0121 roda sem erro"); } catch (e) { bad("0121", e.message); }
  try { await db.exec(readFileSync(new URL("0121_motoboy_cnh_numero.sql", dir), "utf8")); pass("0121 roda de novo sem erro"); } catch (e) { bad("0121 de novo", e.message); }
  await db.exec("set search_path = deusede, public");
  const antes = JSON.stringify((await db.query("select id, nome, telefone, status, tem_cnh from deusede.motoboys order by id")).rows);
  (await one("select count(*) n from deusede.motoboys where cnh_numero is not null")).n == 0 ? pass("cadastros antigos ficam sem número") : bad("antigos com número");
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "(93) 98413-3489", mostrar_precos: true, categorias_ocultas: [] });
  const cad = async (x) => { await as(null); try { return (await db.query("select public.deusede_site_cadastrar_motoboy($1::jsonb) r", [JSON.stringify({ bairro: "Centro", tem_moto: true, ...x })])).rows[0].r; } catch (e) { return { erro: e.message }; } };
  /11 números/.test((await cad({ nome: "Cnh Faltando", telefone: "93977771210", tem_cnh: true })).erro ?? "") ? pass("tem CNH sem número: pede o número") : bad("sem número");
  /11 números/.test((await cad({ nome: "Cnh Curta", telefone: "93977771211", tem_cnh: true, cnh_numero: "1234" })).erro ?? "") ? pass("número curto: barrado") : bad("curto");
  const ok1 = await cad({ nome: "Cnh Certa", telefone: "93977771212", tem_cnh: true, cnh_numero: "123.456.789-01" });
  ok1?.codigo && !("cnh_numero" in ok1) ? pass("tem CNH com 11 números: cadastra (e não devolve o número)") : bad("cadastro cnh", JSON.stringify(ok1));
  const ok2 = await cad({ nome: "Sem Carteira", telefone: "93977771213", tem_cnh: false, cnh_numero: "99999999999" });
  ok2?.codigo ? pass("sem CNH: cadastra sem número") : bad("sem cnh", JSON.stringify(ok2));
  await asSuper();
  (await one("select cnh_numero from deusede.motoboys where telefone = '93977771212'")).cnh_numero === "12345678901" ? pass("número guardado só com os números") : bad("número guardado");
  (await one("select cnh_numero from deusede.motoboys where telefone = '93977771213'")).cnh_numero === null ? pass("sem CNH: número fica vazio") : bad("sem cnh guardou");
  await as(ADMIN);
  let l = await rpcOk("ADM lista motoboys", "motoboys_listar", {});
  l?.motoboys?.find((m) => m.telefone === "93977771212")?.cnh_numero === "12345678901" ? pass("ADM vê o número da CNH") : bad("ADM não vê");
  await as(SEM_PERFIL);
  l = await rpcOk("vendedor lista motoboys", "motoboys_listar", {});
  !l?.motoboys?.some((m) => "cnh_numero" in m || "acesso" in m) ? pass("vendedor não vê número da CNH nem link") : bad("vendedor vê cnh");
  await asSuper();
  const depois = JSON.stringify((await db.query("select id, nome, telefone, status, tem_cnh from deusede.motoboys where telefone not like '9397777121%' order by id")).rows);
  depois === antes ? pass("cadastros que já existiam não mudaram") : bad("0121 mexeu em cadastro antigo");
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0122: JUNTAR CONTAS (MESA, COMANDA COM NOME, FIADO) NUMA SÓ
{
  console.log("\n122) COMANDA: JUNTAR CONTAS NUMA SÓ (0122)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0122_comanda_juntar_contas.sql", dir), "utf8")); pass("0122 roda (de novo) sem erro"); } catch (e) { bad("0122", e.message); }
  await db.exec("set search_path = deusede, public");
  const contaTudo = async () => one("select (select count(*) from deusede.comanda_itens)::int itens, (select coalesce(sum(quantidade * preco_unitario), 0)::float8 from deusede.comanda_itens) valor, (select count(*) from deusede.comanda_pagamentos)::int pags, (select coalesce(sum(valor), 0)::float8 from deusede.comanda_pagamentos) pago, (select count(*) from deusede.vendas)::int vendas, (select coalesce(sum(quantidade_unidades), 0)::float8 from deusede.estoque_movimentos) est");
  await as(ADMIN);
  const pr = await rpcOk("produto 121 a R$ 10", "salvar_produto", { nome: "Cerveja 121", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 10 });
  await rpcOk("entrada de 30", "registrar_movimento_estoque", { produto_id: pr.id, tipo: "entrada", quantidade: 30, custo: 5 });
  const item = (n, preco = 10) => ({ produto_id: pr.id, quantidade: n, preco_unitario: preco });
  const lista = async () => (await rpc("comandas_listar", {})).comandas;
  const acha = async (id) => (await lista()).find((c) => c.id === id);
  await asSuper();
  const livres = (await db.query("select m::int from generate_series(1, (select qtd_mesas from deusede.comanda_config where id = 1)) m where not exists (select 1 from deusede.comandas c where c.mesa = m and c.status = 'aberta') order by m limit 2")).rows.map((r) => r.m);
  await as(ADMIN);
  const [m1, m2] = livres;
  // mesa A (2 cervejas, R$ 20) + mesa B (3 cervejas, R$ 30, R$ 8 pago no PIX, obs) + fiado (1 avulso R$ 7, obs do fiado)
  const a = await rpcOk(`abre a mesa ${m1}`, "comanda_abrir", { mesa: m1 });
  await rpcOk("lança 2 na mesa A", "comanda_adicionar_itens", { comanda_id: a.id, quem: "Ana", itens: [item(2)] });
  const b = await rpcOk(`abre a mesa ${m2} com nome`, "comanda_abrir", { mesa: m2, nome: "Carlos" });
  await rpcOk("lança 3 na mesa B", "comanda_adicionar_itens", { comanda_id: b.id, quem: "Bia", itens: [item(3)] });
  await rpcOk("mesa B paga R$ 8 no PIX", "comanda_pagar_valor", { comanda_id: b.id, forma: "pix", valor: 8 });
  await rpcOk("observação na mesa B", "comanda_observacao", { id: b.id, observacao: "sem gelo" });
  const f = await rpcOk("comanda com nome para o fiado", "comanda_abrir", { nome: "Seu Zé 121" });
  await rpcOk("lança 1 avulso de R$ 7", "comanda_adicionar_itens", { comanda_id: f.id, itens: [{ descricao: "Gelo avulso", quantidade: 1, preco_unitario: 7 }] });
  await rpcOk("vira fiado", "comanda_virar_fiado", { id: f.id, nome: "Seu Zé 121", obs: "paga sexta" });
  await asSuper();
  const itensB = (await db.query("select id, quantidade::float8 q, preco_unitario::float8 p, lancado_por, lancado_em from deusede.comanda_itens where comanda_id = $1", [b.id])).rows;
  const antes = await contaTudo();
  const cx0 = num((await (async () => { await as(ADMIN); return rpc("contas_pagar", {}); })()).saldo_caixa);

  // erros
  await rpcErr("sem contas para juntar", "comanda_juntar", { destino_id: a.id, origens: [] }, /Escolha as contas/);
  await rpcErr("não junta com ela mesma", "comanda_juntar", { destino_id: a.id, origens: [a.id] }, /ela mesma/);
  await as(LEITOR);
  await rpcErr("perfil consulta não junta", "comanda_juntar", { destino_id: a.id, origens: [b.id] }, /permissão/);
  await as(ADMIN);

  const K = "00000000-0000-0000-0000-0000000a0122";
  let r = await rpcOk("junta a mesa B e o fiado na mesa A", "comanda_juntar", { destino_id: a.id, origens: [b.id, f.id, b.id], quem: "Matheus", chave_idempotencia: K });
  r?.juntadas === 2 && num(r.total) === 57 && num(r.pago) === 8 ? pass("juntou 2 contas: total R$ 57, já pago R$ 8") : bad("juntar", JSON.stringify(r));
  r = await rpcOk("reenvio da mesma junção", "comanda_juntar", { destino_id: a.id, origens: [b.id, f.id], chave_idempotencia: K });
  r?.juntadas === 2 ? pass("reenvio não junta de novo") : bad("reenvio", JSON.stringify(r));

  const la = await acha(a.id);
  la && num(la.total) === 57 && la.itens.length === 3 && num(la.pago) === 8 && la.pagamentos.length === 1 && la.status === "aberta" && la.mesa === m1
    ? pass("mesa A fica com os 3 lançamentos, R$ 57 e o pago de R$ 8")
    : bad("destino", JSON.stringify(la));
  la?.nome === "Carlos" ? pass("mesa A sem nome fica com o nome da primeira conta juntada") : bad("nome do destino", la?.nome);
  la?.observacao === `Mesa ${m2} · Carlos: sem gelo | Seu Zé 121 (fiado): paga sexta` ? pass("observações da mesa B e do fiado vão para a mesa A") : bad("observação", la?.observacao);
  la?.juntadas?.length === 2 && la.juntadas.some((j) => j.mesa === m2 && num(j.total) === 30) && la.juntadas.some((j) => j.status === "fiado" && j.nome === "Seu Zé 121") ? pass("lista mostra de quais contas veio") : bad("juntadas na lista", JSON.stringify(la?.juntadas));
  (await acha(b.id)) === undefined && (await acha(f.id)) === undefined ? pass("mesa B e o fiado saem da lista") : bad("origens ainda na lista");

  await asSuper();
  const depois = await contaTudo();
  JSON.stringify(depois) === JSON.stringify(antes) ? pass("nenhum item ou pagamento copiado nem perdido; vendas e estoque iguais") : bad("contagem mudou", JSON.stringify([antes, depois]));
  const itensB2 = (await db.query("select id, quantidade::float8 q, preco_unitario::float8 p, lancado_por, lancado_em from deusede.comanda_itens where id = any($1::uuid[])", [itensB.map((i) => i.id)])).rows;
  JSON.stringify(itensB2) === JSON.stringify(itensB) ? pass("itens da mesa B passam com a mesma quantidade, preço, quem e hora") : bad("itens mudaram", JSON.stringify([itensB, itensB2]));
  const ob = await one("select status, juntada_por, juntada_destino_id, juntada_em is not null je, observacao, mesa from deusede.comandas where id = $1", [b.id]);
  ob.status === "juntada" && ob.juntada_por === "Matheus" && ob.juntada_destino_id === a.id && ob.je && ob.observacao === "sem gelo" && ob.mesa === m2
    ? pass("mesa B fica guardada como juntada (não apagada), com quem, quando e para onde")
    : bad("origem guardada", JSON.stringify(ob));
  const log = await one("select count(*)::int n, sum(total)::float8 t, sum(pago)::float8 pg, bool_and(jsonb_array_length(itens) >= 1) tem from deusede.comanda_juntadas where chave_idempotencia = $1", [K]);
  log.n === 2 && log.t === 37 && log.pg === 8 && log.tem ? pass("registro da junção guarda a cópia dos itens e do pago") : bad("registro", JSON.stringify(log));
  await as(ADMIN);
  num((await rpc("contas_pagar", {})).saldo_caixa) === cx0 ? pass("juntar não mexe no caixa") : bad("caixa mudou");

  // origem já juntada não junta de novo; mesa B fica livre
  await rpcErr("conta já juntada não junta de novo", "comanda_juntar", { destino_id: a.id, origens: [b.id] }, /não está aberta/);
  await rpcErr("conta juntada não vira destino", "comanda_juntar", { destino_id: b.id, origens: [a.id] }, /não está aberta/);
  await rpcErr("conta juntada não recebe item", "comanda_adicionar_itens", { comanda_id: b.id, itens: [item(1)] }, /já foi/);
  const nb = await rpcOk(`mesa ${m2} fica livre para outra comanda`, "comanda_abrir", { mesa: m2 });

  // fiado como destino: continua fiado; recebe a mesa nova
  const f2 = await rpcOk("outro fiado", "comanda_abrir", { nome: "Dona Maria 121" });
  await rpcOk("lança 1", "comanda_adicionar_itens", { comanda_id: f2.id, itens: [item(1)] });
  await rpcOk("vira fiado", "comanda_virar_fiado", { id: f2.id, nome: "Dona Maria 121" });
  await rpcOk("lança 2 na mesa nova", "comanda_adicionar_itens", { comanda_id: nb.id, itens: [item(2)] });
  r = await rpcOk("junta a mesa nova no fiado", "comanda_juntar", { destino_id: f2.id, origens: [nb.id] });
  const lf = await acha(f2.id);
  lf?.status === "fiado" && lf.nome === "Dona Maria 121" && num(lf.total) === 30 ? pass("fiado continua fiado, com o mesmo nome, e soma R$ 30") : bad("fiado destino", JSON.stringify(lf));

  // fechar a mesa A no PDV: a venda leva tudo e o pago vira "usado"
  const V = "00000000-0000-0000-0000-0000000b0122";
  const e0 = depois.est;
  await rpcOk("venda do PDV da mesa A: 8 PIX (já pago) + 49 dinheiro", "registrar_venda", { chave_idempotencia: V, forma_pagamento: "misto", pagamentos: [{ forma: "pix", valor: 8 }, { forma: "dinheiro", valor: 49 }], itens: [item(5), { descricao: "Gelo avulso", quantidade: 1, preco_unitario: 7 }] });
  await rpcOk("fecha a mesa A", "comanda_fechar", { id: a.id, venda_chave: V });
  await asSuper();
  const us = await one("select count(*) filter (where status = 'usado' and venda_chave = $2)::int u from deusede.comanda_pagamentos where comanda_id = $1", [a.id, V]);
  const e1 = num((await one("select coalesce(sum(quantidade_unidades), 0) s from deusede.estoque_movimentos")).s);
  us.u === 1 && e1 === e0 - 5 ? pass("recebida a mesa A: o pago da mesa B vira 'usado' e o estoque sai 5 só na venda") : bad("fechar juntada", JSON.stringify({ us, e0, e1 }));
  const seg = await one("select has_function_privilege('anon', 'deusede.comanda_juntar(jsonb)', 'execute') a, exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = 'deusede.comanda_juntar(jsonb)'::regprocedure and c ilike 'timezone=%') tz");
  seg.a === false && seg.tz ? pass("sem login não chama; horário de Brasília") : bad("permissão/horário 0122", JSON.stringify(seg));
  await as(ADMIN);
  await rpcOk("cancela o fiado de teste", "comanda_cancelar", { id: f2.id, motivo: "só testando juntar" });
  // vale a ordem escolhida, não a ordem do código interno: uma vez em cada ordem
  for (const [n1, n2] of [["Alfa 122", "Beta 122"], ["Beta 122", "Alfa 122"]]) {
    const dst = await rpcOk(`abre a mesa ${m1} sem nome`, "comanda_abrir", { mesa: m1 });
    const o1 = await rpcOk(`comanda ${n1}`, "comanda_abrir", { nome: n1 });
    const o2 = await rpcOk(`comanda ${n2}`, "comanda_abrir", { nome: n2 });
    await rpcOk(`junta ${n1} e ${n2}`, "comanda_juntar", { destino_id: dst.id, origens: [o1.id, o2.id] });
    const nome = (await acha(dst.id))?.nome;
    nome === n1 ? pass(`a primeira escolhida (${n1}) dá o nome`) : bad("ordem das contas", `${nome} em vez de ${n1}`);
    await rpcOk("cancela a mesa de teste", "comanda_cancelar", { id: dst.id, motivo: "só testando juntar" });
  }
  await asSuper();
}

// =====================================================================
// 0131: DESCONTO NA COMANDA
{
  console.log("\n131) COMANDA: DESCONTO (0131)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0131_comanda_desconto.sql", dir), "utf8")); pass("0131 roda (de novo) sem erro"); } catch (e) { bad("0131", e.message); }
  await db.exec("set search_path = deusede, public");
  await as(ADMIN);
  const c = await rpcOk("abre comanda para o desconto", "comanda_abrir", { nome: "Desc 131" });
  const acha = async () => (await rpc("comandas_listar", {})).comandas.find((x) => x.id === c.id);
  let l = await acha();
  l?.desconto === null && l?.desconto_tipo === null && Array.isArray(l?.juntadas) ? pass("comanda nova vem sem desconto (e a lista continua com as juntadas)") : bad("desconto inicial", JSON.stringify(l));
  await rpcOk("dá R$ 5 de desconto", "comanda_desconto", { id: c.id, desconto: 5, desconto_tipo: "valor", quem: "Kátia" });
  l = await acha();
  Number(l?.desconto) === 5 && l?.desconto_tipo === "valor" && l?.desconto_por === "Kátia" ? pass("lista traz o desconto e quem deu") : bad("desconto salvo", JSON.stringify(l));
  await rpcOk("troca para 10%", "comanda_desconto", { id: c.id, desconto: 10, desconto_tipo: "porcentagem" });
  l = await acha();
  Number(l?.desconto) === 10 && l?.desconto_tipo === "porcentagem" ? pass("desconto em %") : bad("desconto %", JSON.stringify(l));
  await rpcErr("mais de 100%", "comanda_desconto", { id: c.id, desconto: 101, desconto_tipo: "porcentagem" }, /100%/);
  await rpcErr("negativo", "comanda_desconto", { id: c.id, desconto: -1, desconto_tipo: "valor" }, /negativo/);
  await rpcErr("tipo errado", "comanda_desconto", { id: c.id, desconto: 1, desconto_tipo: "brinde" }, /inválido/);
  await rpcOk("tira o desconto (zero)", "comanda_desconto", { id: c.id, desconto: 0 });
  l = await acha();
  l?.desconto === null && l?.desconto_tipo === null && l?.desconto_por === null ? pass("desconto zero fica apagado") : bad("tirar desconto", JSON.stringify(l));
  await as(LEITOR);
  await rpcErr("leitor não dá desconto", "comanda_desconto", { id: c.id, desconto: 5 }, /permissão/);
  await as(ADMIN);
  await rpcOk("cancela a comanda de teste", "comanda_cancelar", { id: c.id, motivo: "só testando o desconto" });
  await rpcErr("comanda cancelada não muda o desconto", "comanda_desconto", { id: c.id, desconto: 5 }, /fechada/);
  await asSuper();
  const sem = await one("select count(*)::int n from deusede.comandas where desconto is not null");
  sem.n === 0 ? pass("nenhuma outra comanda ganhou desconto") : bad("comandas com desconto", JSON.stringify(sem));
  const seg = await one("select has_function_privilege('anon', 'deusede.comanda_desconto(jsonb)', 'execute') a, exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = 'deusede.comanda_desconto(jsonb)'::regprocedure and c ilike 'timezone=%') tz");
  seg.a === false && seg.tz ? pass("sem login não chama; horário de Brasília") : bad("permissão/horário 0131", JSON.stringify(seg));
}

// 0123: CADASTRO SIMPLES DO CLIENTE NO SITE
{
  console.log("\n123) CADASTRO DO CLIENTE NO SITE (0123)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0123_site_cadastro_cliente.sql", dir), "utf8")); await db.exec(readFileSync(new URL("0124_site_cliente_senha.sql", dir), "utf8")); for (let i = 0; i < 2; i++) await db.exec(readFileSync(new URL("0125_acessos.sql", dir), "utf8")); pass("0123, 0124 e 0125 rodam de novo sem erro"); } catch (e) { bad("0123 de novo", e.message); }
  await db.exec("set search_path = deusede, public");
  const cad = async (x) => { await as(null); try { return (await db.query("select public.deusede_site_cadastrar_cliente($1::jsonb) r", [JSON.stringify({ nome: "Ana Teste", telefone: "(93) 97777-0123", bairro: "Centro", idade: 30, senha: "teste123", ...x })])).rows[0].r; } catch (e) { return { erro: e.message }; } };
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  /fechado/.test((await cad({})).erro ?? "") ? pass("site desligado: não cadastra") : bad("site desligado");
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "(93) 98413-3489", mostrar_precos: true, categorias_ocultas: [] });
  for (const [x, re, t] of [[{ nome: "A" }, /nome/, "sem nome"], [{ telefone: "123" }, /WhatsApp/, "WhatsApp curto"], [{ bairro: "" }, /bairro/, "sem bairro"], [{ idade: "" }, /idade/, "sem idade"], [{ idade: "abc" }, /idade/, "idade com letra"], [{ idade: 17 }, /maiores de 18/, "menor de 18"], [{ idade: 200 }, /idade/, "idade impossível"], [{ senha: "123" }, /senha/, "senha curta"]])
    re.test((await cad(x)).erro ?? "") ? pass(`${t}: barrado`) : bad(t);
  const a = await cad({});
  const b = await cad({ nome: "Outra Pessoa", telefone: "+55 93 97777-0123", bairro: "Outro", idade: 40, senha: "outra123" });
  a?.ok === true && b?.ok === false && b.ja_cadastrado ? pass("WhatsApp repetido: avisa para entrar") : bad("resposta", JSON.stringify([a, b]));
  await asSuper();
  const l = (await db.query("select nome, telefone, bairro, idade from deusede.site_clientes")).rows;
  l.length === 1 && l[0].nome === "Ana Teste" && l[0].telefone === "93977770123" && l[0].idade === 30 ? pass("um por WhatsApp; repetir não troca os dados; menor não fica guardado") : bad("guardado", JSON.stringify(l));
  await as(ADMIN);
  const r = await rpcOk("ADM lista os clientes", "site_clientes_listar", {});
  r?.total === 1 && r.clientes[0].bairro === "Centro" ? pass("lista certa") : bad("lista", JSON.stringify(r));
  // 0124: entrar com WhatsApp e senha
  const entrar = async (t, s) => { await as(null); return (await db.query("select public.deusede_site_cliente_entrar($1, $2) r", [t, s])).rows[0].r; };
  let e = await entrar("(93) 97777-0123", "teste123");
  e.ok && e.nome === "Ana Teste" && !("senha_hash" in e) && !("idade" in e) ? pass("entra com WhatsApp e senha") : bad("entrar", JSON.stringify(e));
  (await entrar("93977770123", "outra123")).ok === false && (await entrar("93900000000", "x")).erro === (await entrar("93977770123", "x")).erro ? pass("senha errada e número sem cadastro: mesma resposta") : bad("senha errada");
  for (let i = 0; i < 3; i++) await entrar("93977770123", "errada");
  /15 minutos/.test((await entrar("93977770123", "teste123")).erro ?? "") ? pass("5 erros: trava 15 minutos") : bad("trava");
  await asSuper();
  /^\$2/.test((await one("select senha_hash h from deusede.site_clientes")).h) ? pass("senha guardada só embaralhada") : bad("hash");
  await as(SEM_PERFIL);
  await rpcErr("vendedor não libera senha", "site_cliente_nova_senha", { id: r.clientes[0].id }, /administrador/);
  await as(ADMIN);
  await rpcOk("ADM libera senha nova", "site_cliente_nova_senha", { id: r.clientes[0].id });
  (await entrar("93977770123", "teste123")).ok === false ? pass("a senha antiga para de valer") : bad("senha antiga");
  (await cad({ senha: "nova1234" })).ok && (await entrar("93977770123", "nova1234")).ok ? pass("cria outra senha e entra") : bad("senha nova");
  // 0125: acessos
  const reg = async (u, onde, ac) => { await as(u); await db.query("select public.deusede_site_registrar_acesso($1, $2)", [onde, ac]); };
  const ent = await entrar("93977770123", "nova1234");
  await asSuper();
  const mot = await one("select id, acesso, nome from deusede.motoboys where status = 'ativo' limit 1");
  const n0 = num((await one("select count(*) n from deusede.site_acessos")).n);
  await reg(null, "site", null); await reg(null, "site", ent.acesso); await reg(null, "site", ent.acesso);
  await reg(null, "site", "00000000-0000-0000-0000-000000000999"); await reg(null, "entregas", null); await reg(null, "outro", null); await reg(ADMIN, "site", null);
  if (mot) await reg(null, "entregas", mot.acesso);
  await as(ADMIN);
  const ac = await rpcOk("ADM lista os acessos", "acessos_listar", {});
  n0 === 0 && ac.totais.visitantes === 2 && ac.totais.clientes === 1 && ac.totais.motoboys === (mot ? 1 : 0) && ac.acessos.filter((x) => x.tipo === "cliente").length === 1 ? pass("visitante, cliente (1 a cada 10 min) e motoboy; administração não conta como visita") : bad("acessos", JSON.stringify(ac.totais));
  (await rpc("acessos_listar", { tipo: "cliente" })).acessos.every((x) => x.tipo === "cliente" && x.nome === "Ana Teste") ? pass("filtra só clientes") : bad("filtro acessos");
  // 0126: rastreio sem cadastro e histórico de quem entrou
  await asSuper();
  for (let i = 0; i < 2; i++) try { await db.exec(readFileSync(new URL("0126_rastreio_e_historico.sql", dir), "utf8")); pass("0126 roda sem erro"); } catch (e) { bad("0126", e.message); }
  await db.exec("create or replace function deusede.site_aberto(p_tipo text, p_quando timestamptz default now()) returns boolean language sql stable set search_path = deusede as $$ select true $$");
  const velho = await one("select count(*) filter (where rastreio is null) n, count(*) t from deusede.site_pedidos");
  num(velho.n) > 0 || num(velho.t) === 0 || pass("(pedidos de teste já nasceram com código)");
  const pv = await one("select p.id from deusede.produtos p join deusede.vw_estoque e on e.produto_id = p.id where p.ativo and p.preco_venda is not null and e.saldo_unidades >= 5 and p.nome !~* 'cigarro' limit 1");
  const pede = async (x) => { await as(null); return (await db.query("select public.deusede_site_fazer_pedido($1::jsonb) r", [JSON.stringify({ nome: "Visita 0126", telefone: "93955550126", tipo: "retirada", forma_pagamento: "pix", itens: [{ produto_id: pv.id, quantidade: 1 }], ...x })])).rows[0].r; };
  const rast = async (c) => { await as(null); return (await db.query("select public.deusede_site_rastrear($1) r", [c])).rows[0].r; };
  const sit = async (id) => { await as(null); return (await db.query("select public.deusede_site_pedido_situacao($1) r", [id])).rows[0].r; };
  const meus = async (k) => { await as(null); return (await db.query("select public.deusede_site_meus_pedidos($1) r", [k])).rows[0].r; };
  const v1 = await pede({}); const c1 = await pede({ telefone: "93977770123", acesso: ent.acesso }); const x1 = await pede({ telefone: "93955550127", acesso: "lixo" });
  /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(v1.rastreio) && v1.com_cadastro === false && c1.com_cadastro === true && x1.com_cadastro === false ? pass("sem cadastro também pede e recebe o código") : bad("fazer pedido", JSON.stringify([v1, c1, x1]));
  const t1 = await rast(v1.rastreio.toLowerCase().replace("-", " "));
  t1?.numero === v1.numero && !("nome" in t1) && !("telefone" in t1) && !("endereco" in t1) ? pass("código mostra o andamento, sem nome, telefone nem endereço") : bad("rastreio", JSON.stringify(t1));
  (await rast("ZZZZ-ZZZZ")) === null && (await rast("")) === null ? pass("código errado: nada") : bad("código errado");
  let mp = await meus(ent.acesso);
  mp.ok && mp.pedidos.length === 1 && mp.pedidos[0].numero === c1.numero ? pass("cliente vê só os pedidos dele") : bad("histórico", JSON.stringify(mp));
  (await meus("00000000-0000-0000-0000-000000000999")).ok === false ? pass("sem a chave certa: nada") : bad("chave errada");
  await as(ADMIN);
  for (const o of [v1, c1]) { await rpcOk("PDV aceita", "site_pedido_status", { id: o.id, status: "aceito" }); await rpcOk("PDV conclui", "site_pedido_status", { id: o.id, status: "concluido" }); }
  (await rast(v1.rastreio)) === null && (await sit(v1.id)) === null ? pass("PDV concluiu: o código morre") : bad("código vivo");
  mp = await meus(ent.acesso);
  mp.pedidos[0]?.status === "concluido" && (await sit(c1.id))?.status === "concluido" ? pass("com cadastro: continua no histórico") : bad("histórico concluído", JSON.stringify(mp));
  await as(ADMIN);
  await rpcOk("cancela", "site_pedido_status", { id: x1.id, status: "cancelado", motivo: "teste do rastreio" });
  (await rast(x1.rastreio))?.motivo === "teste do rastreio" ? pass("cancelado: mostra o motivo") : bad("cancelado");
  await asSuper(); await db.query("update deusede.site_pedidos set atualizado_em = now() - interval '2 days' where id = $1", [x1.id]);
  (await rast(x1.rastreio)) === null ? pass("cancelado há mais de 1 dia: morre") : bad("cancelado vivo");
  await as(SEM_PERFIL);
  await rpcErr("vendedor não vê os acessos", "acessos_listar", {}, /administrador/);
  await expectErr("ninguém lê os acessos direto", "select * from deusede.site_acessos", /permission denied/);
  await rpcErr("vendedor não vê os clientes", "site_clientes_listar", {}, /administrador/);
  await expectErr("ninguém lê a tabela direto", "select * from deusede.site_clientes", /permission denied/);
  await as(null);
  await expectErr("visitante não lê a lista", "select deusede.site_clientes_listar('{}')", /permission denied/);
  await as(ADMIN);
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
}

// 0132: CONTA JUNTADA MOSTRA CADA MESA SEPARADA
{
  console.log("\n132) COMANDA: CADA MESA SEPARADA NA CONTA JUNTADA (0132)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0132_comanda_juntar_por_mesa.sql", dir), "utf8")); pass("0132 roda (de novo) sem erro"); } catch (e) { bad("0132", e.message); }
  await db.exec("set search_path = deusede, public");
  const livres = (await db.query("select m::int from generate_series(1, (select qtd_mesas from deusede.comanda_config where id = 1)) m where not exists (select 1 from deusede.comandas c where c.mesa = m and c.status = 'aberta') order by m limit 3")).rows.map((r) => r.m);
  await as(ADMIN);
  const [m1, m2, m3] = livres;
  const it = (descricao, n, preco) => ({ descricao, quantidade: n, preco_unitario: preco });
  const x = await rpcOk(`abre a mesa ${m1}`, "comanda_abrir", { mesa: m1 });
  await rpcOk("lança Brahma na mesa X", "comanda_adicionar_itens", { comanda_id: x.id, itens: [it("Brahma 130", 2, 5)] });
  const y = await rpcOk(`abre a mesa ${m2} com nome`, "comanda_abrir", { mesa: m2, nome: "Carlos 130" });
  await rpcOk("lança Skol e gelo na mesa Y", "comanda_adicionar_itens", { comanda_id: y.id, itens: [it("Skol 130", 1, 6), it("Gelo 130", 1, 3)] });
  await asSuper();
  const idsY = (await db.query("select id::text from deusede.comanda_itens where comanda_id = $1 order by id", [y.id])).rows.map((r) => r.id);
  const idsX = (await db.query("select id::text from deusede.comanda_itens where comanda_id = $1 order by id", [x.id])).rows.map((r) => r.id);
  await as(ADMIN);
  let o = await rpcOk("sem junção: lista vazia", "comanda_mesas_origem", { comanda_id: x.id });
  Array.isArray(o) && o.length === 0 ? pass("conta sem junção não tem mesa de origem") : bad("sem junção", JSON.stringify(o));
  await rpcOk("junta a mesa Y na X", "comanda_juntar", { destino_id: x.id, origens: [y.id] });
  await asSuper();
  const antes = await one("select (select count(*) from deusede.comanda_itens)::int i, (select count(*) from deusede.comandas)::int c, (select count(*) from deusede.comanda_juntadas)::int j, (select count(*) from deusede.vendas)::int v");
  await as(ADMIN);
  o = await rpcOk("mesas de origem da X", "comanda_mesas_origem", { comanda_id: x.id });
  o?.length === 1 && o[0].mesa === m2 && o[0].nome === "Carlos 130" && o[0].origem_id === y.id && JSON.stringify([...o[0].itens_ids].sort()) === JSON.stringify(idsY)
    ? pass("diz que a mesa Y (com o nome) trouxe a Skol e o gelo")
    : bad("origem", JSON.stringify(o));
  // cadeia: X (com Y dentro) vai para a mesa Z
  const z = await rpcOk(`abre a mesa ${m3}`, "comanda_abrir", { mesa: m3 });
  await rpcOk("lança 1 na mesa Z", "comanda_adicionar_itens", { comanda_id: z.id, itens: [it("Coca 130", 1, 8)] });
  await rpcOk("junta a X na Z", "comanda_juntar", { destino_id: z.id, origens: [x.id] });
  o = await rpcOk("mesas de origem da Z", "comanda_mesas_origem", { comanda_id: z.id });
  const oy = o?.find((g) => g.origem_id === y.id);
  const ox = o?.find((g) => g.origem_id === x.id);
  o?.length === 2 && oy && ox && oy.destino_id === x.id && ox.destino_id === z.id && idsY.every((id) => oy.itens_ids.includes(id)) && idsX.every((id) => ox.itens_ids.includes(id)) && o[0].origem_id === y.id
    ? pass("cadeia: Z mostra a Y (mais antiga) e a X, cada uma com os seus itens")
    : bad("cadeia", JSON.stringify(o));
  await asSuper();
  const depois = await one("select (select count(*) from deusede.comanda_itens)::int i, (select count(*) from deusede.comandas)::int c, (select count(*) from deusede.comanda_juntadas)::int j, (select count(*) from deusede.vendas)::int v");
  depois.i === antes.i + 1 && depois.c === antes.c + 1 && depois.j === antes.j + 1 && depois.v === antes.v ? pass("consultar não mexe em nada (só a junção de teste conta)") : bad("contagem", JSON.stringify([antes, depois]));
  await as(LEITOR);
  await rpcErr("perfil consulta não vê", "comanda_mesas_origem", { comanda_id: z.id }, /acesso/);
  await asSuper();
  const seg = await one("select has_function_privilege('anon', 'deusede.comanda_mesas_origem(jsonb)', 'execute') a, exists (select 1 from pg_proc p, unnest(p.proconfig) c where p.oid = 'deusede.comanda_mesas_origem(jsonb)'::regprocedure and c ilike 'timezone=%') tz");
  seg.a === false && seg.tz ? pass("sem login não chama; horário de Brasília") : bad("permissão/horário 0132", JSON.stringify(seg));
  await as(ADMIN);
  await rpcOk("cancela a mesa de teste", "comanda_cancelar", { id: z.id, motivo: "só testando 0132" });
  await asSuper();
}

console.log("\n127) PESQUISA DE SATISFAÇÃO E ABA CLIENTES E PESQUISA (0127)");
{
  await asSuper();
  const pub0 = (await one("select publicado from deusede.site_info where id = 1"))?.publicado;
  await db.exec("update deusede.site_info set publicado = true where id = 1");
  const cli = await one("insert into deusede.site_clientes (nome, telefone, bairro, idade) values ('Cadastro 126', '93900000126', 'Centro', 30) on conflict (telefone) do update set nome = excluded.nome returning id, acesso");
  await db.query("insert into deusede.site_pedidos (nome, telefone, tipo, forma_pagamento, itens, subtotal) values ('Pedido 126', '5593900000126', 'retirada', 'pix', '[]', 10), ('Só pedido 126', '5593900000127', 'retirada', 'pix', '[]', 10)");
  const V1 = "00000000-0000-4000-8000-0000000a0126";
  const V2 = "00000000-0000-4000-8000-0000000b0126";
  await as(null);
  await expectOk("visitante abre o site (0125)", "select public.deusede_site_registrar_acesso('site', null)");
  await expectOk("cliente que entrou abre o site (0125)", "select public.deusede_site_registrar_acesso('site', $1)", [cli.acesso]);
  await expectErr("visitante não lê as notas", "select * from deusede.site_avaliacoes", /permission denied/);
  await expectErr("visitante não abre a aba", "select deusede.clientes_painel('{}'::jsonb)", /permission denied/);
  const av = async (v, e, a = null) => (await db.query("select public.deusede_site_avaliar($1, $2, $3) r", [v, e, a])).rows[0].r;
  (await av(V1, 5, cli.acesso))?.ok && (await av(V2, 9))?.ok === false && (await av(V2, 3))?.ok ? pass("estrelas de 1 a 5; 9 é recusado") : bad("avaliar");
  await av(V1, 1, cli.acesso);
  await asSuper();
  const notas = (await db.query("select estrelas, cliente_id from deusede.site_avaliacoes where visitante = any($1::uuid[]) order by estrelas", [[V1, V2]])).rows;
  notas.length === 2 && notas[0].estrelas === 3 && notas[1].estrelas === 5 && notas[1].cliente_id === cli.id && notas[0].cliente_id === null
    ? pass("pesquisa vale 1x só por aparelho; a nota de quem entrou leva o cliente")
    : bad("avaliações", JSON.stringify(notas));

  await as(ADMIN);
  (await rpc("clientes_painel", { pin: "5678" }))?.ok === false ? pass("com a senha do J. Heron, a aba não abre") : bad("J. Heron abriu a aba");
  const pa = await rpcOk("dono com a senha do Matheus abre a aba", "clientes_painel", { pin: PIN_ML });
  const c126 = pa?.clientes?.filter((c) => c.telefone === "93900000126") ?? [];
  c126.length === 1 && c126[0].bairro === "Centro" && c126[0].pedidos === 1 && c126[0].nome === "Cadastro 126" && c126[0].ultimo_acesso
    ? pass("cadastro, pedido e acesso do mesmo WhatsApp viram um cliente só")
    : bad("cliente juntado", JSON.stringify(c126));
  pa?.clientes?.some((c) => c.telefone === "93900000127" && c.pedidos === 1 && c.bairro === null) ? pass("quem só pediu pelo site também aparece") : bad("cliente só do pedido");
  pa?.por_hora?.reduce((s, h) => s + h.visitas, 0) === pa?.visitas && pa?.visitas >= 2 ? pass("horários somam as aberturas do site") : bad("horários", JSON.stringify(pa?.por_hora));
  pa?.avaliacoes?.total >= 2 && pa.avaliacoes.ultimas.some((u) => u.nome === "Cadastro 126" && u.estrelas === 5) ? pass("pesquisa: total, média e últimas notas com o nome") : bad("avaliações", JSON.stringify(pa?.avaliacoes));
  await as(OUTRO_ANTIGO);
  await rpcErr("outro login não abre a aba, nem com a senha certa", "clientes_painel", { pin: PIN_ML }, /login do dono|acesso/);
  await asSuper();
  await db.query("update deusede.site_info set publicado = $1 where id = 1", [pub0 ?? false]);
}

// 0130: INICIAR E FINALIZAR O DIA NO PDV E O RELATÓRIO "FECHAMENTO DO DIA"
{
  console.log("\n130) INICIAR E FINALIZAR O DIA (0130)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0130_expediente_abrir_dia.sql", dir), "utf8")); pass("0130 roda (de novo) sem erro"); } catch (e) { bad("0130", e.message); }
  await db.exec("set search_path = deusede, public");
  await db.exec("delete from deusede.expediente_fechamentos; delete from deusede.expediente_entradas");
  const conta = "select (select count(*) from deusede.vendas) + (select count(*) from deusede.caixa_movimentos) + (select count(*) from deusede.estoque_movimentos) n, deusede.saldo_caixa() s";
  const antes = await one(conta);
  await as(ADMIN);
  let r = await rpcOk("consulta sem início", "expediente_dados", {});
  r?.dias.length === 0 && !r.fechado_em ? pass("começa vazio") : bad("0130 vazio", JSON.stringify(r));
  await rpcErr("não finaliza sem iniciar", "expediente_fechar", { quem: "Matheus Luz" }, /não foi iniciado/);
  r = await rpcOk("inicia o dia", "expediente_marcar", { quem: "Matheus Luz" });
  const dia = r?.dia;
  const hora = r?.dias[0]?.entradas[0]?.entrada_em;
  r = await rpcOk("inicia de novo", "expediente_marcar", { quem: "Matheus Luz" });
  r?.dias[0]?.dia === dia && r.dias[0].entradas.length === 1 && r.dias[0].entradas[0].entrada_em === hora ? pass("iniciar de novo não troca a hora") : bad("0130 repetida", JSON.stringify(r));
  r = await rpcOk("outra pessoa marca", "expediente_marcar", { quem: "Atendente" });
  r?.dias[0]?.entradas.length === 2 ? pass("outra pessoa entra no mesmo dia") : bad("0130 duas pessoas", JSON.stringify(r));
  const rel = await rpcOk("relatório do dia aberto", "expediente_relatorio", { dia });
  rel && rel.finalizado === false && typeof rel.qtd_vendas === "number" && Array.isArray(rel.por_hora) && rel.madrugada ? pass("relatório mostra o dia sem finalizar") : bad("0130 relatório", JSON.stringify(rel));
  r = await rpcOk("finaliza o dia", "expediente_fechar", { quem: "Matheus Luz" });
  const fim = r?.fechado_em;
  r?.dia === dia && fim && r.dias[0].fechado_em === fim ? pass("finalizar guarda a hora") : bad("0130 fechar", JSON.stringify(r));
  r = await rpcOk("finaliza de novo", "expediente_fechar", { quem: "Atendente" });
  r?.fechado_em === fim ? pass("finalizar de novo não troca a hora") : bad("0130 fechar de novo", JSON.stringify(r));
  const rel2 = await rpcOk("relatório do dia finalizado", "expediente_relatorio", { dia });
  rel2?.finalizado === true && rel2.quem_finalizou === "Matheus Luz" && Date.parse(rel2.fim) === Date.parse(fim) ? pass("relatório vai do início até o finalizar") : bad("0130 relatório fim", JSON.stringify(rel2));
  // madrugada: iniciado 14h de um dia, a venda 2h de depois ainda é do mesmo expediente
  const ini = new Date(Date.now() - 2 * 86400000).toISOString();
  const t = await rpcOk("sem internet: inicia com a hora real", "executar_offline", { chave: "00000000-0000-4000-8000-000000000130", funcao: "expediente_marcar", payload: { quem: "Atendente" }, feito_em: ini });
  t?.dias.some((d) => d.dia !== t.dia && Date.parse(d.entradas[0].entrada_em) === Date.parse(ini)) ? pass("guarda a hora real da marcação") : bad("0130 offline", JSON.stringify(t));
  await asSuper();
  await db.exec("insert into deusede.expediente_entradas (dia, quem, entrada_em) values ('2026-11-03', 'Teste', '2026-11-03T14:00:00-03:00')");
  const dm = await one("select deusede.expediente_dia_atual('2026-11-04T05:30:00-03:00')::text d, deusede.expediente_dia_atual('2026-11-04T15:00:00-03:00')::text e");
  await db.exec("delete from deusede.expediente_entradas where quem = 'Teste'");
  dm.d === "2026-11-03" && dm.e === "2026-11-04" ? pass("5h30 da manhã ainda é o dia iniciado; no outro dia, começa outro") : bad("0130 madrugada", JSON.stringify(dm));
  await as(LEITOR);
  await rpcErr("perfil consulta não inicia o dia", "expediente_marcar", { quem: "x" }, /permissão/);
  await asSuper();
  JSON.stringify(await one(conta)) === JSON.stringify(antes) ? pass("não mexe em vendas, caixa nem estoque") : bad("0130 mexeu no banco");
  const seg = await one("select has_function_privilege('anon', 'deusede.expediente_marcar(jsonb)', 'execute') a, has_function_privilege('anon', 'deusede.expediente_relatorio(jsonb)', 'execute') r, has_table_privilege('authenticated', 'deusede.expediente_entradas', 'select') t, has_table_privilege('authenticated', 'deusede.expediente_fechamentos', 'select') f");
  !seg.a && !seg.r && !seg.t && !seg.f ? pass("sem login não usa; tabelas fechadas") : bad("0130 permissão", JSON.stringify(seg));
}

// 0128: ALERTA DE MOTOBOY NOVO (só lê)
{
  console.log("\n128) ALERTA DE MOTOBOY NOVO (0128)");
  await asSuper();
  try { await db.exec(readFileSync(new URL("0128_alerta_motoboy_novo.sql", dir), "utf8")); pass("0128 roda (de novo) sem erro"); } catch (e) { bad("0128", e.message); }
  await db.exec("set search_path = deusede, public");
  const antes = JSON.stringify((await db.query("select id, nome, telefone, status from deusede.motoboys order by id")).rows);
  await as(ADMIN);
  await rpcOk("publica o site", "site_salvar", { publicado: true, nome: "DEU SEDE!", whatsapp: "(93) 98413-3489", mostrar_precos: true, categorias_ocultas: [] });
  const n0 = (await rpcOk("ADM vê os candidatos", "motoboys_novos", {}))?.total ?? -1;
  await as(null);
  await db.query("select public.deusede_site_cadastrar_motoboy($1::jsonb)", [JSON.stringify({ nome: "Alerta Novo", telefone: "93977771280", bairro: "Aeroporto", tem_moto: true, tem_cnh: false })]);
  await as(ADMIN);
  const r = await rpcOk("ADM vê o candidato novo", "motoboys_novos", {});
  const novo = r?.motoboys?.find((m) => m.nome === "Alerta Novo");
  r?.total === n0 + 1 && novo?.bairro === "Aeroporto" && novo.criado_em ? pass("cadastro novo aparece no alerta, com bairro e hora") : bad("0128 novo", JSON.stringify(r));
  novo && !("telefone" in novo) && !("cnh_numero" in novo) && !("foto" in novo) ? pass("alerta não mostra telefone, CNH nem foto") : bad("0128 dados demais", JSON.stringify(novo));
  await as(SEM_PERFIL);
  const v = await rpcOk("vendedor chama o alerta", "motoboys_novos", {});
  v?.total === 0 && v.motoboys?.length === 0 ? pass("quem não é administrador recebe zero") : bad("0128 vendedor", JSON.stringify(v));
  await asSuper();
  await db.exec("update deusede.motoboys set status = 'ativo' where telefone = '93977771280'");
  await as(ADMIN);
  (await rpcOk("depois de aprovar", "motoboys_novos", {}))?.total === n0 ? pass("aprovado sai do alerta") : bad("0128 aprovado continua");
  await rpcOk("desliga o site", "site_salvar", { publicado: false, nome: "DEU SEDE!" });
  await asSuper();
  const seg = await one("select has_function_privilege('anon', 'deusede.motoboys_novos(jsonb)', 'execute') a");
  seg.a === false ? pass("sem login não chama") : bad("0128 permissão", JSON.stringify(seg));
  const depois = JSON.stringify((await db.query("select id, nome, telefone, status from deusede.motoboys where telefone <> '93977771280' order by id")).rows);
  depois === antes ? pass("não mexe nos cadastros que já existiam") : bad("0128 mexeu em cadastro");
}

console.log(`\nResultado: ${ok} ok, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
