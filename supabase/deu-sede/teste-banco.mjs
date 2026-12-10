// Testa as migrações do DEU SEDE! (supabase/deu-sede/*.sql) num Postgres
// local (PGlite), com um "auth" e uma tabela da Agenda simulados como no
// Supabase. Não precisa de internet nem do banco real.
//   npm run test:deu-sede
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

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
const db = new PGlite();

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
await rpcErr("estoque insuficiente na hora do envio: recusado, nada gravado", "executar_offline", {
  chave: "77777777-7777-4777-8777-77777777777a", funcao: "registrar_venda",
  payload: { forma_pagamento: "pix", itens: [{ produto_id: prodOff.id, quantidade: 100 }] } }, /Estoque insuficiente/);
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

console.log("\n35) BRASEIRO: cardápio na nuvem (0027)");
await as(ADMIN);
const card0 = await rpcOk("lê o cardápio", "braseiro_cardapio", {});
const nCard = card0?.length ?? 0;
nCard === 18 ? pass("cardápio inicial real: 11 espetos, 2 extras e 5 combos") : bad("cardápio inicial", nCard);
card0?.[0]?.categoria === "espetinhos" && card0?.at(-1)?.categoria === "combos"
  ? pass("na ordem: espetinhos primeiro, combos por último") : bad("ordem do cardápio", JSON.stringify(card0?.map((i) => i.categoria)));
card0?.filter((i) => i.formatos).length === 10 ? pass("10 sabores vendidos em formatos (pão de alho só avulso)") : bad("sabores com formato", card0?.filter((i) => i.formatos).length);

const novoBr = await rpcOk("cadastra item novo", "braseiro_salvar_item", {
  nome: "  Espetinho de cupim ", descricao: "Cupim no bafo", categoria: "espetinhos", preco: 12.5, desenho: "carne" });
novoBr?.nome === "Espetinho de cupim" && num(novoBr?.preco) === 12.5 && novoBr?.esgotado === false
  ? pass("item novo gravado (nome sem espaços sobrando, R$ 12,50)") : bad("item novo", JSON.stringify(novoBr));
const editBr = await rpcOk("altera preço e marca esgotado", "braseiro_salvar_item", {
  id: novoBr.id, nome: "Espetinho de cupim", descricao: "Cupim no bafo", categoria: "espetinhos", preco: 13, desenho: "carne", esgotado: true });
num(editBr?.preco) === 13 && editBr?.esgotado === true && editBr?.id === novoBr.id ? pass("alteração gravada no mesmo item") : bad("alteração", JSON.stringify(editBr));
(await rpc("braseiro_cardapio", {})).length === nCard + 1 ? pass("o cardápio ganha 1 item") : bad("cardápio depois de cadastrar");

await rpcErr("nome curto é recusado", "braseiro_salvar_item", { nome: "x", categoria: "bebidas", preco: 5, desenho: "agua" }, /nome/);
await rpcErr("categoria inválida é recusada", "braseiro_salvar_item", { nome: "Teste", categoria: "sobremesas", preco: 5, desenho: "agua" }, /categoria/);
await rpcErr("preço negativo é recusado", "braseiro_salvar_item", { nome: "Teste", categoria: "bebidas", preco: -1, desenho: "agua" }, /preço/);
await rpcErr("sem preço é recusado", "braseiro_salvar_item", { nome: "Teste", categoria: "bebidas", desenho: "agua" }, /preço/);
await rpcErr("desenho inválido é recusado", "braseiro_salvar_item", { nome: "Teste", categoria: "bebidas", preco: 5, desenho: "pizza" }, /desenho/);
await rpcErr("alterar item que não existe", "braseiro_salvar_item", { id: "00000000-0000-0000-0000-000000000999", nome: "Teste", categoria: "bebidas", preco: 5, desenho: "agua" }, /não encontrado/);

await as(LEITOR);
(await rpc("braseiro_cardapio", {})).length === nCard + 1 ? pass("perfil consulta lê o cardápio") : bad("consulta não lê");
await rpcErr("perfil consulta não altera o cardápio", "braseiro_salvar_item", { nome: "Teste", categoria: "bebidas", preco: 5, desenho: "agua" }, /administrador ou comprador/);
await rpcErr("perfil consulta não apaga item", "braseiro_excluir_item", { id: novoBr.id }, /administrador ou comprador/);
await expectErr("nem grava direto na tabela", "insert into deusede.braseiro_itens (nome, categoria, preco) values ('Direto', 'bebidas', 1)", /permission denied/);
await as(SEM_PERFIL);
(await rpc("braseiro_cardapio", {})).length === 0 ? pass("login sem perfil no DEU SEDE! não vê o cardápio") : bad("sem perfil vê o cardápio");

await as(ADMIN);
const exBr = await rpcOk("apaga o item", "braseiro_excluir_item", { id: novoBr.id });
exBr?.excluido === true && (await rpc("braseiro_cardapio", {})).length === nCard ? pass("item apagado, cardápio volta ao tamanho de antes") : bad("apagar item");
await rpcErr("apagar de novo avisa", "braseiro_excluir_item", { id: novoBr.id }, /não encontrado/);
await asSuper();

console.log("\n36) BRASEIRO: PDV do churrasquinho, bebidas vão para a DEU SEDE! (0031)");
await as(ADMIN);
const cardPdv = await rpc("braseiro_cardapio", {});
const carne = cardPdv.find((i) => i.categoria === "espetinhos" && !i.esgotado);
const farofa = cardPdv.find((i) => i.categoria === "acompanhamentos" && !i.esgotado);
const bebBr = cardPdv.find((i) => i.categoria === "bebidas");
const refriBr = await rpcOk("bebida da DEU SEDE! (refrigerante lata R$ 6,00)", "salvar_produto", {
  nome: "Refri Lata Braseiro Teste", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 6 });
await rpcOk("10 latas no estoque da DEU SEDE!", "registrar_movimento_estoque", { produto_id: refriBr.id, tipo: "entrada", quantidade: 10, custo: 3 });
const painelAntes = await rpc("braseiro_painel", { dias: 30 });
const chavePdv = "88888888-8888-4888-8888-888888888881";
const vPdv = await rpcOk("venda: 2 espetinhos + 1 farofa + 3 refrigerantes", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: chavePdv, forma_pagamento: "pix",
  itens: [{ item_id: carne.id, quantidade: 2 }, { item_id: farofa.id, quantidade: 1 }],
  bebidas: [{ produto_id: refriBr.id, unidade_venda: "unidade", quantidade: 3 }] });
const totalChurrasco = Math.round((num(carne.preco) * 2 + num(farofa.preco)) * 100) / 100;
num(vPdv?.braseiro?.total) === totalChurrasco ? pass(`venda do Braseiro só com churrasquinho e acompanhamento (R$ ${totalChurrasco})`) : bad("total do Braseiro", JSON.stringify(vPdv?.braseiro));
num(vPdv?.bebidas?.total) === 18 && vPdv?.bebidas?.cliente === "Churrasquinho (Braseiro)"
  ? pass("bebidas viram venda da DEU SEDE! de R$ 18,00, cliente \"Churrasquinho (Braseiro)\"") : bad("venda das bebidas", JSON.stringify(vPdv?.bebidas && [vPdv.bebidas.total, vPdv.bebidas.cliente]));
new RegExp(`^Vendida no churrasquinho \\(Braseiro\\) — comanda #${vPdv?.braseiro?.numero}$`).test(vPdv?.bebidas?.observacoes ?? "")
  ? pass("observação de controle: \"Vendida no churrasquinho (Braseiro) — comanda #N\"") : bad("observação", vPdv?.bebidas?.observacoes);
(await saldoDe(refriBr.id)) === 7 ? pass("baixa no estoque da DEU SEDE!: 10 − 3 = 7") : bad("estoque da bebida", await saldoDe(refriBr.id));
(await one("select count(*)::int n from deusede.caixa_movimentos where venda_id = $1 and origem = 'venda' and valor = 18", [vPdv?.bebidas?.id])).n === 1
  ? pass("R$ 18,00 das bebidas entram no caixa da DEU SEDE!") : bad("caixa da DEU SEDE!");
await asSuper();
(await one("select venda_bebidas_id::text v from deusede.braseiro_vendas where id = $1", [vPdv?.braseiro?.id]))?.v === vPdv?.bebidas?.id
  ? pass("comanda do Braseiro ligada à venda das bebidas") : bad("ligação comanda/bebidas");
await as(ADMIN);
const painelDepois = await rpc("braseiro_painel", { dias: 30 });
Math.round((num(painelDepois.vendas) - num(painelAntes.vendas)) * 100) / 100 === totalChurrasco
  ? pass("painel do Braseiro soma só o churrasquinho e o acompanhamento (sem as bebidas)") : bad("painel do Braseiro", [painelAntes.vendas, painelDepois.vendas]);
await rpc("braseiro_registrar_venda_pdv", { chave_idempotencia: chavePdv, forma_pagamento: "pix",
  itens: [{ item_id: carne.id, quantidade: 2 }], bebidas: [{ produto_id: refriBr.id, quantidade: 3 }] });
(await saldoDe(refriBr.id)) === 7 && (await rpc("braseiro_vendas", { dias: 30 })).itens.filter((v) => v.id === vPdv?.braseiro?.id).length === 1
  ? pass("clique repetido em finalizar não duplica nada") : bad("venda duplicada");
const soBeb = await rpcOk("venda só de bebida (sem churrasquinho)", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "88888888-8888-4888-8888-888888888882", forma_pagamento: "dinheiro", bebidas: [{ produto_id: refriBr.id, quantidade: 1 }] });
soBeb?.braseiro === null && num(soBeb?.bebidas?.total) === 6 && /^Vendida no churrasquinho \(Braseiro\)$/.test(soBeb?.bebidas?.observacoes ?? "")
  ? pass("só bebida: tudo vai para a DEU SEDE!, nada no Braseiro") : bad("só bebida", JSON.stringify(soBeb));
if (bebBr) await rpcErr("bebida antiga do cardápio do Braseiro é recusada no PDV", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "88888888-8888-4888-8888-888888888883", itens: [{ item_id: bebBr.id, quantidade: 1 }] }, /estoque da DEU SEDE/);
await asSuper();
const nVendasBr = (await one("select count(*)::int n from deusede.braseiro_vendas")).n;
await as(ADMIN);
await rpcErr("falta bebida no estoque: nada é gravado", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "88888888-8888-4888-8888-888888888884", forma_pagamento: "pix",
  itens: [{ item_id: carne.id, quantidade: 1 }], bebidas: [{ produto_id: refriBr.id, quantidade: 100 }] }, /Estoque insuficiente/);
await asSuper();
(await one("select count(*)::int n from deusede.braseiro_vendas")).n === nVendasBr ? pass("nem o espetinho fica registrado") : bad("venda pela metade");
await as(ADMIN);
await rpcErr("venda vazia", "braseiro_registrar_venda_pdv", { chave_idempotencia: "88888888-8888-4888-8888-888888888885" }, /Adicione itens/);
const cancBr = await rpcOk("cancela a comanda", "braseiro_cancelar_venda", { id: vPdv?.braseiro?.id, motivo: "Cliente desistiu" });
cancBr?.status === "cancelada" && (await one("select status from deusede.vendas where id = $1", [vPdv?.bebidas?.id]))?.status === "cancelada"
  ? pass("cancelar a comanda cancela também as bebidas na DEU SEDE!") : bad("cancelamento", cancBr?.status);
(await saldoDe(refriBr.id)) === 9 ? pass("bebidas voltam ao estoque da DEU SEDE!: 6 + 3 = 9") : bad("estoque após cancelar", await saldoDe(refriBr.id));
const offPdv = await rpcOk("venda do churrasquinho feita sem internet chega depois", "executar_offline", {
  chave: "88888888-8888-4888-8888-888888888886", funcao: "braseiro_registrar_venda_pdv", feito_em: new Date().toISOString(),
  payload: { chave_idempotencia: "88888888-8888-4888-8888-888888888887", forma_pagamento: "pix", itens: [{ item_id: carne.id, quantidade: 1 }], bebidas: [{ produto_id: refriBr.id, quantidade: 1 }] } });
offPdv?.braseiro?.id && offPdv?.bebidas?.id ? pass("envio sem internet aceita a venda do churrasquinho") : bad("offline Braseiro", JSON.stringify(offPdv));
await as(LEITOR);
await rpcErr("perfil consulta não vende no churrasquinho", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "88888888-8888-4888-8888-888888888888", itens: [{ item_id: carne.id, quantidade: 1 }] }, /permissão/);
await asSuper();

console.log("\n37) BRASEIRO: painel do Controle com comanda cancelada");
await as(ADMIN);
const r2x37 = (v) => Math.round(Number(v) * 100) / 100;
// as contas da tela "Controle" (BraseiroControle.tsx), a partir do banco
const tela37 = async () => {
  const pn = await rpc("braseiro_painel", { dias: 30 });
  const vd = await rpc("braseiro_vendas", { dias: 30 });
  const gs = await rpc("braseiro_gastos", { dias: 30 });
  return {
    receita: r2x37(vd.total_vendas),
    comandas: num(vd.quantidade_vendas),
    custo: r2x37(num(pn.custo_vendido) - num(vd.custo_cancelado)),
    lucro: r2x37(num(pn.lucro_estimado) - num(vd.total_cancelado) + num(vd.custo_cancelado) - num(gs.total)),
    desperdicio: r2x37(pn.desperdicio),
    gastos: r2x37(gs.total),
    bruto: r2x37(pn.vendas),
  };
};
const carne37 = await rpcOk("item do teste: espetinho de R$ 9,00", "braseiro_salvar_item", { nome: "Espetinho do painel", categoria: "espetinhos", preco: 9, desenho: "carne" });
const ins37 = await rpcOk("insumo do teste (picanha, em gramas)", "braseiro_salvar_insumo", { nome: "Picanha do painel", tipo: "carne", unidade: "g", minimo: 0 });
await rpcOk("compra 1 kg por R$ 50,00 (R$ 0,05/g)", "braseiro_registrar_compra", { insumo_id: ins37.id, quantidade: 1000, valor_total: 50 });
await rpcOk("receita: espetinho de carne usa 100 g", "braseiro_salvar_receita", { item_id: carne37.id, insumo_id: ins37.id, quantidade: 100 });
const beb37 = await one(`select p.id from deusede.produtos p join deusede.vw_estoque e on e.produto_id = p.id
  where p.ativo and e.saldo_unidades >= 1 order by p.nome limit 1`);
const antes37 = await tela37();

const vA37 = await rpcOk("comanda A: 2 espetinhos + 1 bebida", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: crypto.randomUUID(), forma_pagamento: "pix",
  itens: [{ item_id: carne37.id, quantidade: 2 }],
  bebidas: beb37 ? [{ produto_id: beb37.id, unidade_venda: "unidade", quantidade: 1, preco_unitario: 5 }] : [] });
await rpcOk("comanda B: 1 espetinho", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: crypto.randomUUID(), forma_pagamento: "dinheiro", itens: [{ item_id: carne37.id, quantidade: 1 }] });
await rpcOk("desperdício de 50 g (R$ 2,50)", "braseiro_movimentar_insumo", { insumo_id: ins37.id, tipo: "desperdicio", quantidade: 50 });
await rpcOk("gasto de R$ 25,00 (carvão)", "braseiro_registrar_gasto", { chave_idempotencia: crypto.randomUUID(), categoria: "carvao", descricao: "Carvão do painel", valor: 25 });
const meio37 = await tela37();
const d1x37 = { receita: r2x37(meio37.receita - antes37.receita), custo: r2x37(meio37.custo - antes37.custo), lucro: r2x37(meio37.lucro - antes37.lucro), comandas: meio37.comandas - antes37.comandas };
d1x37.receita === 27 && d1x37.custo === 15 && d1x37.lucro === -15.5 && d1x37.comandas === 2
  ? pass("antes de cancelar: +R$ 27,00 de vendas, custo +R$ 15,00, lucro -R$ 15,50 (27 - 15 - 2,50 - 25), 2 comandas")
  : bad("painel antes de cancelar", JSON.stringify(d1x37));

await rpcOk("cancela a comanda A", "braseiro_cancelar_venda", { id: vA37.braseiro.id, motivo: "Teste do painel" });
const depois37 = await tela37();
const d2x37 = { receita: r2x37(depois37.receita - antes37.receita), custo: r2x37(depois37.custo - antes37.custo), lucro: r2x37(depois37.lucro - antes37.lucro), comandas: depois37.comandas - antes37.comandas };
d2x37.receita === 9 && d2x37.custo === 5 && d2x37.lucro === -23.5 && d2x37.comandas === 1
  ? pass("depois de cancelar A: a tela mostra só a B (vendas +R$ 9,00, custo +R$ 5,00, lucro -R$ 23,50, 1 comanda)")
  : bad("painel depois de cancelar", JSON.stringify(d2x37));
r2x37(depois37.desperdicio - antes37.desperdicio) === 2.5 && r2x37(depois37.gastos - antes37.gastos) === 25
  ? pass("desperdício e gastos não mudam com o cancelamento") : bad("desperdício/gastos", JSON.stringify(depois37));
const lista37 = (await rpc("braseiro_vendas", { dias: 30 })).itens;
lista37.find((v) => v.id === vA37.braseiro.id)?.status === "cancelada" ? pass("a comanda A aparece como cancelada no histórico") : bad("histórico");
if (beb37) {
  const vendaBeb = await one("select status from deusede.vendas where id = $1", [vA37.braseiro.venda_bebidas_id]);
  vendaBeb?.status === "cancelada" ? pass("a bebida da comanda A foi cancelada na DEU SEDE!") : bad("bebida não cancelada", JSON.stringify(vendaBeb));
}
console.log("\n38) BRASEIRO: preparo do dia, custos, perda e histórico (0032)");
await as(ADMIN);
const alcatra = await rpcOk("insumo carne com 10% de perda", "braseiro_salvar_insumo", { nome: "Alcatra Preparo", tipo: "carne", unidade: "g", perda_pct: 10 });
num(alcatra?.perda_pct) === 10 ? pass("perda de 10% guardada no insumo") : bad("perda do insumo", alcatra?.perda_pct);
const farinha = await rpcOk("insumo do tipo ingrediente (farinha)", "braseiro_salvar_insumo", { nome: "Farinha Preparo", tipo: "ingrediente", unidade: "g" });
await rpcErr("perda de 100% é recusada", "braseiro_salvar_insumo", { nome: "Carne X", tipo: "carne", unidade: "g", perda_pct: 100 }, /perda/);
await rpcOk("receita: espetinho leva 100 g de alcatra", "braseiro_salvar_receita", { item_id: carne.id, insumo_id: alcatra.id, quantidade: 100 });
await rpcOk("receita: farofa leva 50 g de farinha", "braseiro_salvar_receita", { item_id: farofa.id, insumo_id: farinha.id, quantidade: 50 });
const cfg = await rpcOk("salva custos: R$ 0,50 por espeto, R$ 30 de carvão, margem 60%", "braseiro_salvar_config_custos", { extra_por_espeto: 0.5, carvao_por_dia: 30, margem_pct: 60 });
num(cfg?.extra_por_espeto) === 0.5 && num(cfg?.carvao_por_dia) === 30 && num(cfg?.margem_pct) === 60 ? pass("configuração dos custos lida de volta") : bad("config custos", JSON.stringify(cfg));
await rpcErr("margem de 100% é recusada", "braseiro_salvar_config_custos", { margem_pct: 100 }, /margem/);
const histAntes = await rpc("braseiro_preparos", { dias: 7 });
const vendCarne = (h) => (h?.vendidos ?? []).filter((v) => v.item_id === carne.id).reduce((s, v) => s + num(v.quantidade), 0);
const chavePrep = "77777777-7777-4777-8777-777777777771";
const prep = await rpcOk("salva o preparo: 40 espetinhos + 10 farofas, compra de 5 kg de alcatra por R$ 200", "braseiro_salvar_preparo", {
  chave_idempotencia: chavePrep, custo_total: 250,
  itens: [{ item_id: carne.id, quantidade: 40, custo_unitario: 5.69 }, { item_id: farofa.id, quantidade: 10, custo_unitario: 0.4 }, { item_id: carne.id, quantidade: 0 }],
  compras: [{ insumo_id: alcatra.id, quantidade: 5000, valor_total: 200 }, { insumo_id: farinha.id, quantidade: 0, valor_total: 0 }],
  extra_por_espeto: 0.5, carvao: 30 });
prep?.itens?.length === 2 && num(prep?.receita_prevista) === Math.round((40 * num(carne.preco_simples ?? carne.preco) + 10 * num(farofa.preco)) * 100) / 100
  ? pass("preparo guardado com 2 itens e a receita prevista pelo preço do cardápio") : bad("preparo", JSON.stringify(prep));
num(prep?.compras?.[0]?.quantidade_util) === 4500 ? pass("compra entra no estoque sem a perda: 5 kg − 10% = 4,5 kg") : bad("quantidade útil", JSON.stringify(prep?.compras));
const estPrep = (await rpc("braseiro_estoque", {})).find((i) => i.id === alcatra.id);
num(estPrep?.saldo) === 4500 && Math.abs(num(estPrep?.custo_ultimo) * 1000 - 44.44) < 0.01
  ? pass("estoque da alcatra 4.500 g, custo R$ 44,44/kg útil (R$ 200 ÷ 4,5 kg)") : bad("estoque alcatra", JSON.stringify(estPrep));
const prep2 = await rpcOk("mesmo preparo enviado de novo", "braseiro_salvar_preparo", { chave_idempotencia: chavePrep, custo_total: 250, itens: [{ item_id: carne.id, quantidade: 40 }], compras: [{ insumo_id: alcatra.id, quantidade: 5000, valor_total: 200 }] });
const estPrep2 = (await rpc("braseiro_estoque", {})).find((i) => i.id === alcatra.id);
prep2?.id === prep?.id && num(estPrep2?.saldo) === 4500 ? pass("não duplica o preparo nem a compra") : bad("idempotência do preparo", [prep2?.id, estPrep2?.saldo]);
await rpcErr("preparo sem quantidade", "braseiro_salvar_preparo", { chave_idempotencia: "77777777-7777-4777-8777-777777777772", custo_total: 0, itens: [{ item_id: carne.id, quantidade: 0 }] }, /pelo menos um item/);
const vPrep = await rpcOk("vende 3 espetinhos + 1 farofa (sem farinha no estoque)", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "77777777-7777-4777-8777-777777777773", forma_pagamento: "dinheiro",
  itens: [{ item_id: carne.id, quantidade: 3 }, { item_id: farofa.id, quantidade: 1 }] });
vPrep?.braseiro?.id ? pass("falta de insumo no Braseiro não trava a venda") : bad("venda travada", JSON.stringify(vPrep));
const est3 = await rpc("braseiro_estoque", {});
num(est3.find((i) => i.id === alcatra.id)?.saldo) === 4200 && num(est3.find((i) => i.id === farinha.id)?.saldo) === -50
  ? pass("baixa pela receita: alcatra 4.500 − 300 g; farinha fica −50 g (aparece no controle)") : bad("baixa de insumos", JSON.stringify(est3.map((i) => [i.nome, i.saldo])));
const histDepois = await rpc("braseiro_preparos", { dias: 7 });
histDepois?.preparos?.some((x) => x.id === prep?.id) && vendCarne(histDepois) - vendCarne(histAntes) === 3
  ? pass("histórico traz o preparo e os 3 espetinhos vendidos no dia") : bad("histórico", [vendCarne(histAntes), vendCarne(histDepois)]);
const novoPreco = await rpcOk("define o preço sugerido do espetinho (R$ 14,50)", "braseiro_definir_preco", { item_id: carne.id, preco: 14.5 });
num(novoPreco?.preco) === 14.5 ? pass("preço do cardápio trocado") : bad("preço", novoPreco?.preco);
await as(LEITOR);
await rpcErr("perfil consulta não salva preparo", "braseiro_salvar_preparo", { chave_idempotencia: "77777777-7777-4777-8777-777777777774", custo_total: 0, itens: [{ item_id: carne.id, quantidade: 1 }] }, /Só administrador/);
await rpcErr("perfil consulta não muda preço", "braseiro_definir_preco", { item_id: carne.id, preco: 1 }, /Só administrador/);
(await rpc("braseiro_preparos", {}))?.sem_acesso === true ? pass("perfil consulta não vê o histórico de custos") : bad("histórico aberto ao leitor");
await as(ADMIN);
await rpcOk("apaga o preparo", "braseiro_excluir_preparo", { id: prep?.id });
await asSuper();

console.log("\n39) BRASEIRO: cardápio real, formatos e combos (0033)");
await as(ADMIN);
const card39 = await rpc("braseiro_cardapio", {});
const bov = card39.find((i) => i.nome === "Carne bovina");
const fra = card39.find((i) => i.nome === "Medalhão de frango");
const casal = card39.find((i) => i.nome === "Casal");
const dupla = card39.find((i) => i.nome === "Jantinha Dupla");
const cobDobro = card39.find((i) => i.nome === "Coberto em Dobro");
bov?.formatos && num(bov.preco_simples) === 10 && num(bov.preco_jantinha) === 22 && num(bov.preco_coberto) === 13
  ? pass("Carne bovina: simples R$ 10, jantinha R$ 22, coberto R$ 13") : bad("preços da carne bovina", JSON.stringify(bov));
casal?.composicao?.length === 3 ? pass("combo Casal com 2 jantinhas, pão de alho e 2 bebidas") : bad("composição do Casal", JSON.stringify(casal?.composicao));
const fmts = await rpc("braseiro_formatos", {});
fmts.length === 6 && fmts.find((f) => f.codigo === "jantinha")?.receita?.length === 6
  ? pass("6 formatos; a jantinha leva arroz, mandioca, farofa, vinagrete, molho e marmitex") : bad("formatos", JSON.stringify(fmts.map((f) => [f.codigo, f.receita.length])));
const est39 = async (nome) => num((await rpc("braseiro_estoque", {})).find((i) => i.nome === nome)?.saldo);
const arroz0 = await est39("Arroz pronto"), carne0 = await est39("Carne bovina (alcatra)"), palha0 = await est39("Batata palha"), pao0 = await est39("Pão de alho (unidade)");
const refri39 = await rpcOk("bebida da DEU SEDE! para os combos (R$ 6,00)", "salvar_produto", {
  nome: "Refri Combo Teste", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 6 });
await rpcOk("10 latas no estoque", "registrar_movimento_estoque", { produto_id: refri39.id, tipo: "entrada", quantidade: 10, custo: 3 });
const v39 = await rpcOk("venda: carne bovina jantinha + coberto alho + combo Casal", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "99999999-9999-4999-8999-999999999991", forma_pagamento: "pix",
  itens: [
    { item_id: bov.id, quantidade: 1, formato: "jantinha" },
    { item_id: fra.id, quantidade: 1, formato: "coberto_alho" },
    { item_id: casal.id, quantidade: 1, escolhas: [{ item_id: bov.id, formato: "jantinha", quantidade: 1 }, { item_id: fra.id, formato: "jantinha", quantidade: 1 }],
      bebidas: [{ produto_id: refri39.id, quantidade: 2 }] },
  ] });
num(v39?.braseiro?.total) === 22 + 14 + (58 - 12) ? pass("Braseiro recebe R$ 82,00: jantinha 22 + coberto 14 + combo 58 − 12 das bebidas") : bad("total Braseiro", v39?.braseiro?.total);
num(v39?.bebidas?.total) === 12 ? pass("as 2 bebidas do combo vão para a DEU SEDE! (R$ 12,00)") : bad("bebidas do combo", v39?.bebidas?.total);
(await saldoDe(refri39.id)) === 8 ? pass("bebidas do combo saem do estoque da DEU SEDE!") : bad("estoque refri", await saldoDe(refri39.id));
r2x37(arroz0 - (await est39("Arroz pronto"))) === 360 ? pass("arroz: 3 jantinhas × 120 g = 360 g") : bad("baixa arroz", arroz0 - (await est39("Arroz pronto")));
r2x37(carne0 - (await est39("Carne bovina (alcatra)"))) === 200 ? pass("carne bovina: 2 espetos × 100 g (o do combo também)") : bad("baixa carne", carne0 - (await est39("Carne bovina (alcatra)")));
r2x37(palha0 - (await est39("Batata palha"))) === 20 && r2x37(pao0 - (await est39("Pão de alho (unidade)"))) === 1
  ? pass("coberto alho baixa 20 g de batata palha; o pão de alho do combo baixa 1") : bad("baixa coberto/pão");
const hist39 = await rpc("braseiro_preparos", { dias: 1 });
const vendBov = (hist39.vendidos ?? []).filter((x) => x.item_id === bov.id).reduce((a, x) => a + num(x.quantidade), 0);
vendBov >= 2 ? pass("histórico conta os espetos de carne bovina vendidos, inclusive no combo") : bad("vendidos no histórico", vendBov);
(hist39.consumo ?? []).some((c) => num(c.quantidade) > 0) ? pass("histórico traz o consumo de insumos das vendas") : bad("consumo no histórico");
const vendasLista39 = (await rpc("braseiro_vendas", { dias: 1 })).itens.find((x) => x.id === v39?.braseiro?.id);
vendasLista39?.itens?.some((i) => /Carne bovina · Jantinha completa/.test(i.nome)) ? pass("a linha mostra sabor e formato (Carne bovina · Jantinha completa)") : bad("nome da linha", JSON.stringify(vendasLista39?.itens));

await rpcErr("combo sem escolher os sabores", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "99999999-9999-4999-8999-999999999992", itens: [{ item_id: dupla.id, quantidade: 1, escolhas: [{ item_id: bov.id, formato: "jantinha", quantidade: 1 }] }] }, /sabores do combo/);
await rpcErr("combo com bebida faltando", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "99999999-9999-4999-8999-999999999993", itens: [{ item_id: casal.id, quantidade: 1,
    escolhas: [{ item_id: bov.id, formato: "jantinha", quantidade: 2 }], bebidas: [{ produto_id: refri39.id, quantidade: 1 }] }] }, /bebidas do combo/);
await rpcOk("coberto em dobro: um de alho e um verde", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "99999999-9999-4999-8999-999999999994", itens: [{ item_id: cobDobro.id, quantidade: 1,
    escolhas: [{ item_id: bov.id, formato: "coberto_alho", quantidade: 1 }, { item_id: fra.id, formato: "coberto_verde", quantidade: 1 }] }] });
const pao = card39.find((i) => i.nome === "Pão de alho");
await rpcErr("formato inválido", "braseiro_registrar_venda_pdv", { chave_idempotencia: "99999999-9999-4999-8999-999999999995", itens: [{ item_id: bov.id, quantidade: 1, formato: "pizza" }] }, /Formato inválido/);
const v39b = await rpcOk("pão de alho (sem formato) sai pelo preço dele", "braseiro_registrar_venda_pdv", { chave_idempotencia: "99999999-9999-4999-8999-999999999996", itens: [{ item_id: pao.id, quantidade: 2 }] });
num(v39b?.braseiro?.total) === 12 ? pass("2 pães de alho = R$ 12,00") : bad("pão de alho", v39b?.braseiro?.total);
const preco39 = await rpcOk("muda só o preço da jantinha da carne bovina", "braseiro_definir_preco", { item_id: bov.id, preco_jantinha: 23.5 });
num(preco39?.preco_jantinha) === 23.5 && num(preco39?.preco_simples) === 10 ? pass("jantinha R$ 23,50; o resto fica igual") : bad("preço de formato", JSON.stringify(preco39));
const farofaIns = (await rpc("braseiro_estoque", {})).find((i) => i.nome === "Farofa pronta");
await rpcOk("muda a farofa do espetinho simples para 40 g", "braseiro_salvar_formato_receita", { formato: "simples", insumo_id: farofaIns.id, quantidade: 40 });
num((await rpc("braseiro_formatos", {})).find((f) => f.codigo === "simples").receita.find((r) => r.insumo_id === farofaIns.id)?.quantidade) === 40
  ? pass("receita do formato atualizada") : bad("receita do formato");
await rpcErr("combo com parte inválida", "braseiro_salvar_item", { nome: "Combo X", categoria: "combos", preco: 10, desenho: "combo", composicao: [{ tipo: "espeto", formato: "pizza", quantidade: 1 }] }, /Formato inválido/);
const ref39 = await rpcOk("preço de referência do insumo (R$ 15/kg)", "braseiro_salvar_insumo", { id: farofaIns.id, nome: farofaIns.nome, tipo: farofaIns.tipo, unidade: farofaIns.unidade, minimo: 0, custo_referencia: 0.015 });
num(ref39?.custo_referencia) === 0.015 ? pass("preço de referência guardado") : bad("referência", ref39?.custo_referencia);
const prep39 = await rpcOk("preparo com espetos e acompanhamentos em kg", "braseiro_salvar_preparo", {
  chave_idempotencia: "99999999-9999-4999-8999-999999999997", custo_total: 100,
  itens: [{ item_id: bov.id, quantidade: 30, custo_unitario: 4.5 }], insumos: [{ insumo_id: farofaIns.id, quantidade: 2000, custo_unitario: 0.012 }] });
prep39?.insumos?.[0]?.quantidade && num(prep39.receita_prevista) === 300
  ? pass("preparo guarda os acompanhamentos e prevê a receita pelo espetinho simples (30 × R$ 10)") : bad("preparo 0033", JSON.stringify(prep39));
await as(LEITOR);
(await rpc("braseiro_formatos", {})).length === 6 ? pass("perfil consulta lê os formatos (para o PDV)") : bad("formatos para leitor");
await rpcErr("perfil consulta não muda receita de formato", "braseiro_salvar_formato_receita", { formato: "simples", insumo_id: farofaIns.id, quantidade: 1 }, /Só administrador/);
await asSuper();

console.log("\n40) BRASEIRO: gerenciar vendas e relatório completo (0034)");
await as(ADMIN);
const hoje40 = (await one("select (now() at time zone 'America/Sao_Paulo')::date::text d")).d;
const periodo40 = { de: hoje40, ate: hoje40 };
const r40 = (v) => Math.round(Number(v) * 100) / 100;
const formaRel = (rel, f) => num(rel.por_forma.find((x) => x.forma === f)?.total ?? 0);
const rel40a = await rpcOk("relatório de hoje antes da venda", "braseiro_relatorio", periodo40);
const v40 = await rpcOk("venda: 2 carne bovina simples + combo Casal com 2 bebidas, no dinheiro", "braseiro_registrar_venda_pdv", {
  chave_idempotencia: "40404040-4040-4040-8040-404040404041", forma_pagamento: "dinheiro",
  itens: [
    { item_id: bov.id, quantidade: 2, formato: "simples" },
    { item_id: casal.id, quantidade: 1, escolhas: [{ item_id: bov.id, formato: "jantinha", quantidade: 2 }], bebidas: [{ produto_id: refri39.id, quantidade: 2 }] },
  ] });
num(v40?.braseiro?.total) === 66 ? pass("comanda de R$ 66,00 (2 × R$ 10 + combo R$ 58 − R$ 12 das bebidas)") : bad("total da comanda", v40?.braseiro?.total);

const lista40 = await rpcOk("lista as vendas de hoje", "braseiro_listar_vendas", periodo40);
const linha40 = lista40?.itens?.find((x) => x.id === v40?.braseiro?.id);
const casal40 = linha40?.itens?.find((i) => /^Casal/.test(i.nome));
linha40?.itens?.length === 2 && casal40?.combo?.length === 2
  ? pass("a comanda traz 2 linhas; o combo traz o que foi escolhido (jantinhas e pão de alho)") : bad("itens da comanda", JSON.stringify(linha40?.itens));
num(linha40?.bebidas?.total) === 12 && /^VEN-/.test(linha40?.bebidas?.numero_formatado ?? "")
  ? pass(`as bebidas vendidas junto aparecem na comanda (${linha40?.bebidas?.numero_formatado}, R$ 12,00)`) : bad("bebidas da comanda", JSON.stringify(linha40?.bebidas));
num(linha40?.custo) > 0 ? pass("a comanda mostra o custo dos itens pelas receitas") : bad("custo da comanda", linha40?.custo);

const rel40b = await rpc("braseiro_relatorio", periodo40);
r40(rel40b.resumo.total - rel40a.resumo.total) === 66 && rel40b.resumo.comandas - rel40a.resumo.comandas === 1
  ? pass("relatório: +R$ 66,00 vendidos e +1 comanda") : bad("relatório vendido", [rel40a.resumo.total, rel40b.resumo.total]);
r40(rel40b.resumo.bebidas_total - rel40a.resumo.bebidas_total) === 12 ? pass("relatório separa as bebidas (+R$ 12,00, vão para a DEU SEDE!)") : bad("bebidas no relatório", [rel40a.resumo.bebidas_total, rel40b.resumo.bebidas_total]);
num(rel40b.resumo.espetos) - num(rel40a.resumo.espetos) === 5 ? pass("espetos vendidos: +5 (2 simples, 2 jantinhas do combo e o pão de alho)") : bad("espetos", [rel40a.resumo.espetos, rel40b.resumo.espetos]);
const fmt40 = (rel, f, campo) => num(rel.por_formato.find((x) => x.formato === f)?.[campo] ?? 0);
fmt40(rel40b, "simples", "quantidade") - fmt40(rel40a, "simples", "quantidade") === 2 && fmt40(rel40b, "jantinha", "em_combos") - fmt40(rel40a, "jantinha", "em_combos") === 2
  ? pass("por formato: +2 simples e +2 jantinhas dentro de combo") : bad("por formato", JSON.stringify(rel40b.por_formato));
const casalRel = (rel) => num(rel.por_item.find((x) => x.nome === "Casal")?.receita ?? 0);
r40(casalRel(rel40b) - casalRel(rel40a)) === 46 ? pass("por item: o combo Casal soma R$ 46,00") : bad("Casal no relatório", [casalRel(rel40a), casalRel(rel40b)]);
r40(formaRel(rel40b, "dinheiro") - formaRel(rel40a, "dinheiro")) === 66 ? pass("por forma: +R$ 66,00 no dinheiro") : bad("por forma", JSON.stringify(rel40b.por_forma));
const somaLista40 = r40(lista40.itens.filter((x) => x.status === "concluida").reduce((s, x) => s + num(x.total), 0));
somaLista40 === r40(rel40b.resumo.total) ? pass("o total do relatório bate com a soma da lista de vendas") : bad("relatório x lista", [somaLista40, rel40b.resumo.total]);
const s40 = rel40b.resumo;
r40(s40.lucro) === r40(num(s40.total) - num(s40.custo) - num(s40.desperdicio) - num(s40.consumo_proprio) - num(s40.gastos))
  ? pass("lucro estimado = vendido − custo − desperdício − consumo próprio − gastos") : bad("conta do lucro", JSON.stringify(s40));
r40(rel40b.por_dia.reduce((s, d) => s + num(d.total), 0)) === r40(s40.total) && rel40b.por_dia.length === 1
  ? pass("vendas por dia somam o total do período") : bad("por dia", JSON.stringify(rel40b.por_dia));
const sem40 = await rpc("braseiro_relatorio", { de: hoje40, ate: (await one("select ($1::date + 6)::text d", [hoje40])).d });
sem40.por_dia.length === 7 ? pass("período de 7 dias traz os 7 dias (os sem venda com zero)") : bad("dias do período", sem40.por_dia.length);

const alt40 = await rpcOk("troca o pagamento da comanda para Pix", "braseiro_alterar_pagamento", { id: v40.braseiro.id, forma_pagamento: "pix" });
alt40?.forma_pagamento === "pix" && alt40?.alteracoes?.length === 1 && alt40.alteracoes[0].de === "dinheiro" && alt40.alteracoes[0].para === "pix"
  ? pass("comanda agora no Pix, com a troca anotada (dinheiro → pix)") : bad("troca de pagamento", JSON.stringify(alt40));
await asSuper();
(await one("select forma_pagamento f from deusede.vendas where id = $1", [v40.bebidas.id]))?.f === "pix"
  ? pass("as bebidas da comanda também passam para Pix na DEU SEDE!") : bad("pagamento das bebidas");
await as(ADMIN);
const rel40c = await rpc("braseiro_relatorio", periodo40);
r40(formaRel(rel40c, "pix") - formaRel(rel40b, "pix")) === 66 && r40(formaRel(rel40b, "dinheiro") - formaRel(rel40c, "dinheiro")) === 66
  ? pass("relatório: os R$ 66,00 saem do dinheiro e vão para o Pix") : bad("por forma depois da troca", JSON.stringify(rel40c.por_forma));
const alt40b = await rpc("braseiro_alterar_pagamento", { id: v40.braseiro.id, forma_pagamento: "pix" });
alt40b?.alteracoes?.length === 1 ? pass("trocar para a mesma forma não anota de novo") : bad("troca repetida", alt40b?.alteracoes?.length);
await rpcErr("forma de pagamento inválida", "braseiro_alterar_pagamento", { id: v40.braseiro.id, forma_pagamento: "fiado" }, /Forma de pagamento inválida/);
await rpcErr("período com a data final antes da inicial", "braseiro_relatorio", { de: hoje40, ate: "2000-01-01" }, /data final/);
await rpcErr("período maior que 1 ano", "braseiro_listar_vendas", { de: "2020-01-01", ate: "2026-01-01" }, /até 1 ano/);
await as(LEITOR);
(await rpc("braseiro_listar_vendas", periodo40))?.sem_acesso === true && (await rpc("braseiro_relatorio", periodo40))?.sem_acesso === true
  ? pass("perfil consulta não vê as vendas nem o relatório do Braseiro") : bad("vendas abertas ao leitor");
await rpcErr("perfil consulta não troca pagamento", "braseiro_alterar_pagamento", { id: v40.braseiro.id, forma_pagamento: "dinheiro" }, /Só administrador/);
await as(ADMIN);
await rpcOk("cancela a comanda", "braseiro_cancelar_venda", { id: v40.braseiro.id, motivo: "Teste do relatório" });
await rpcErr("comanda cancelada não troca pagamento", "braseiro_alterar_pagamento", { id: v40.braseiro.id, forma_pagamento: "dinheiro" }, /cancelada/);
const rel40d = await rpc("braseiro_relatorio", periodo40);
r40(rel40d.resumo.total) === r40(rel40a.resumo.total) && rel40d.resumo.canceladas - rel40a.resumo.canceladas === 1 && r40(rel40d.resumo.total_cancelado - rel40a.resumo.total_cancelado) === 66
  ? pass("cancelada sai do vendido e aparece em canceladas (1 · R$ 66,00)") : bad("relatório depois de cancelar", JSON.stringify(rel40d.resumo));
r40(rel40d.resumo.bebidas_total) === r40(rel40a.resumo.bebidas_total) ? pass("as bebidas canceladas saem do relatório") : bad("bebidas depois de cancelar", [rel40a.resumo.bebidas_total, rel40d.resumo.bebidas_total]);
(await rpc("braseiro_listar_vendas", periodo40)).itens.find((x) => x.id === v40.braseiro.id)?.motivo_cancelamento === "Teste do relatório"
  ? pass("a lista mostra a comanda cancelada com o motivo") : bad("motivo na lista");
await asSuper();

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
const cpIns = await rpcOk("insumo do Braseiro", "braseiro_salvar_insumo", { nome: "Picanha consumo teste", tipo: "carne", unidade: "g" });
await rpcOk("compra 1 kg por R$ 60", "braseiro_registrar_compra", { insumo_id: cpIns.id, quantidade: 1000, valor_total: 60 });
await rpcOk("J. Heron consome 200 g no Braseiro", "braseiro_movimentar_insumo", { insumo_id: cpIns.id, tipo: "consumo_proprio", quantidade: 200, motivo: "Consumo pessoal — J. Heron" });
const rel = await rpc("relatorio_consumo_pessoal", {});
const doGelo = rel.itens.filter((x) => x.produto === "Gelo consumo teste");
const doBr = rel.itens.find((x) => x.produto === "Picanha consumo teste");
doGelo.length === 2 && doGelo.every((x) => num(x.custo_unitario) === 8 && num(x.preco_venda_unitario) === 15)
  ? pass("DEU SEDE!: só o consumo pessoal (sem a perda), custo da última entrada R$ 8 e venda R$ 15") : bad("itens DEU SEDE", JSON.stringify(doGelo));
num(doGelo.find((x) => /e J\. Heron/.test(x.motivo))?.quantidade) === 1 ? pass("guarda quem consumiu (os dois)") : bad("quem consumiu");
doBr && num(doBr.quantidade) === 200 && Math.abs(num(doBr.custo_unitario) - 0.06) < 1e-6 && doBr.origem === "braseiro"
  ? pass("Braseiro: 200 g a R$ 0,06/g") : bad("item Braseiro", JSON.stringify(doBr));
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

console.log("\n49) BRASEIRO: cardápio do cliente pelo QR code (0045)");
await as(null); // visitante sem login
const pub49 = (await expectOk("visitante sem login abre o cardápio", "select public.braseiro_cardapio_cliente() as r"))?.rows[0].r;
(pub49?.itens?.length ?? 0) > 0 && pub49.itens.every((i) => i.categoria !== "bebidas") ? pass("mostra os itens do Braseiro (sem as bebidas antigas)") : bad("itens públicos", pub49?.itens?.length);
const chaves49 = JSON.stringify(pub49);
!/custo|saldo|produto_estoque|updated_by|bebidas_no_cardapio/.test(chaves49) ? pass("não mostra custo, estoque nem dados internos") : bad("dado interno no cardápio público");
await rpcErr("visitante não altera as informações", "braseiro_salvar_cardapio_info", { horario: "x" }, /permission denied|administrador/);
await rpcErr("visitante não marca esgotado", "braseiro_definir_esgotado", { id: pub49?.itens?.[0]?.id, esgotado: true }, /permission denied|administrador/);
await expectErr("visitante não lê a tabela direto", "select * from deusede.braseiro_cardapio_info", /permission denied/);
await as(LEITOR);
await rpcErr("leitor não altera as informações", "braseiro_salvar_cardapio_info", { horario: "x" }, /administrador/);
await asSuper();
// uma bebida com preço de venda para marcar no cardápio
const beb49 = (await db.query(`select id from deusede.produtos where ativo and (preco_venda is not null or preco_venda_embalagem is not null) order by nome limit 1`)).rows[0];
beb49 ? pass("há produto da DEU SEDE! com preço de venda para o cardápio") : bad("sem produto com preço de venda");
await as(ADMIN);
const cfg49 = await rpcOk("admin salva horário, endereço, WhatsApp e marca só uma bebida", "braseiro_salvar_cardapio_info", {
  horario: "Qui a dom, 18h às 23h", endereco: "Rua Teste, 10 - Uruará", whatsapp: "93999990000", recado: "Aceitamos Pix", bebidas_no_cardapio: beb49 ? [beb49.id] : [] });
cfg49?.horario === "Qui a dom, 18h às 23h" && cfg49?.bebidas_no_cardapio?.length === (beb49 ? 1 : 0) ? pass("informações guardadas") : bad("config", JSON.stringify(cfg49));
const item49 = pub49?.itens?.[0];
await rpcOk("marca um item como esgotado hoje", "braseiro_definir_esgotado", { id: item49?.id, esgotado: true });
await as(null);
const pub49b = (await expectOk("visitante abre de novo", "select public.braseiro_cardapio_cliente() as r"))?.rows[0].r;
pub49b?.info?.whatsapp === "93999990000" && pub49b?.info?.recado === "Aceitamos Pix" ? pass("topo do cardápio com as informações novas") : bad("info pública", JSON.stringify(pub49b?.info));
pub49b?.itens?.find((i) => i.id === item49?.id)?.esgotado === true ? pass("item aparece como esgotado") : bad("esgotado");
pub49b?.bebidas?.length === 1 && pub49b.bebidas[0].id === beb49?.id ? pass("só a bebida marcada aparece no cardápio") : bad("bebidas do cardápio", JSON.stringify(pub49b?.bebidas?.map((b) => b.nome)));
await as(ADMIN);
await rpcOk("volta o item", "braseiro_definir_esgotado", { id: item49?.id, esgotado: false });
await rpcOk("desmarca todas as bebidas", "braseiro_salvar_cardapio_info", { bebidas_no_cardapio: [] });
await as(null);
const pub49c = (await expectOk("visitante abre de novo", "select public.braseiro_cardapio_cliente() as r"))?.rows[0].r;
pub49c?.bebidas?.length === 0 && (pub49c?.itens?.length ?? 0) > 0 ? pass("sem bebida marcada: nenhuma bebida, os espetinhos continuam") : bad("cardápio sem bebidas", JSON.stringify(pub49c?.bebidas?.length));
await as(ADMIN);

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

console.log("\n54) SALDO DO CAIXA SÓ DO PDV; CONTAS A PAGAR FORA DO CAIXA (0050)");
await as(ADMIN);
const cx54 = async () => num((await rpc("contas_pagar", {})).saldo_caixa);
await asSuper();
const vendasPdv54 = num((await one("select coalesce(sum(valor), 0) n from deusede.caixa_movimentos where origem in ('venda', 'estorno_venda')")).n);
const outros54 = (await one("select count(*)::int n from deusede.caixa_movimentos where origem not in ('venda', 'estorno_venda')")).n;
await as(ADMIN);
let s54 = await cx54();
Math.abs(s54 - vendasPdv54) < 0.005 && outros54 > 0 ? pass(`saldo = só as vendas do PDV (R$ ${s54.toFixed(2)}); pagamentos, troco e retiradas antigos ficam fora`) : bad("saldo só PDV", JSON.stringify([s54, vendasPdv54, outros54]));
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
(await cx54()) === s54 ? pass("movimento manual não entra no saldo do caixa") : bad("manual no caixa", await cx54());
await rpcOk("cancela a venda", "cancelar_venda", { id: v54.id, motivo: "Teste 54" });
(await cx54()) === Math.round((s54 - 20) * 100) / 100 ? pass("venda cancelada no PDV sai do caixa") : bad("cancelar venda", await cx54());
const ext54 = await rpcOk("extrato do caixa", "caixa", {});
(ext54?.movimentos ?? []).every((m) => m.origem === "vendas") && num(ext54.saldo) === (await cx54()) ? pass("extrato do caixa só com as vendas do PDV") : bad("extrato", JSON.stringify(ext54?.movimentos?.slice(0, 3)));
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
await rpcErr("sem estoque para mais um combo", "registrar_venda", { forma_pagamento: "pix", itens: [{ combo_id: c68.id, quantidade: 1 }] }, /Estoque insuficiente de "Whisky Teste 68/);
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

console.log("\n74) COMANDAS POR MESA (0072)");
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

console.log("\n76) SAÍDA DO CAIXA COM SALDO ANTES E DEPOIS (0073)");
await as(ADMIN);
const cx76 = num((await rpc("saldo_caixa_pdv", {})).saldo);
const s76 = await rpcOk("saída de R$ 30 guarda o saldo", "registrar_saida_caixa", { valor: 30, motivo: "servico", descricao: "(PIX) frete" });
num(s76?.saldo_antes) === cx76 && num(s76?.saldo_caixa) === cx76 - 30 && num((await rpc("saldo_caixa_pdv", {})).saldo) === cx76 - 30
  ? pass("saldo antes " + cx76 + " → depois " + (cx76 - 30)) : bad("saldo da saída", JSON.stringify(s76));
const l76 = (await rpc("listar_saidas_caixa", {})).find((x) => x.id === s76.id);
num(l76?.saldo_antes) === cx76 && num(l76?.saldo_depois) === cx76 - 30 && l76.saldo_guardado ? pass("lista mostra o saldo guardado") : bad("lista saldo", JSON.stringify(l76));
await asSuper();
const idAntiga = (await one("insert into deusede.caixa_movimentos (origem, valor, descricao) values ('saida_pdv', -5, 'Outra saída: antiga') returning id")).id;
await as(ADMIN);
const antiga = (await rpc("listar_saidas_caixa", {})).find((x) => Number(x.id) === Number(idAntiga));
antiga && !antiga.saldo_guardado && num(antiga.saldo_antes) - num(antiga.saldo_depois) === 5 ? pass("saída antiga: saldo pelo extrato") : bad("saída antiga", JSON.stringify(antiga));
await rpcOk("desfazer a de R$ 30", "estornar_saida_caixa", { id: s76.id });
num((await rpc("saldo_caixa_pdv", {})).saldo) === cx76 - 5 ? pass("desfeita: saldo volta (menos a antiga de R$ 5)") : bad("estorno saldo");
await asSuper();
num((await one(`select count(*) c from deusede.caixa_saidas_saldo where movimento_id > ${s76.id}`)).c) === 1 ? pass("estorno também guarda o saldo") : bad("estorno não guardou");
await expectErr("saldo guardado não muda", "update deusede.caixa_saidas_saldo set saldo_antes = 0", /não pode ser alterado/);
await expectErr("saldo guardado não apaga", "delete from deusede.caixa_saidas_saldo", /não pode ser alterado/);
await as(LEITOR);
await rpcErr("leitor não vê o saldo pelo PDV", "saldo_caixa_pdv", {}, /acesso ao caixa/);
await asSuper();

console.log("\n77) ENTREGAS DO BRASEIRO: PEDIDO DO CLIENTE E MOTOBOYS (0074)");
const pub = async (fn, payload) => (await db.query(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(payload ?? {})])).rows[0].r;
const pubOk = async (msg, fn, payload) => { try { const r = await pub(fn, payload); pass(msg); return r; } catch (e) { bad(msg, "-> " + e.message); return null; } };
const pubErr = (msg, fn, payload, pattern) => expectErr(msg, `select public.${fn}($1::jsonb)`, pattern, [JSON.stringify(payload ?? {})]);
await as(ADMIN);
await rpcOk("config: taxa R$ 5 cliente, R$ 7 motoboy, crédito 5%", "braseiro_entregas_salvar_config", { aceitando: true, retirada_endereco: "Rua do Braseiro, 10", retirada_lat: -3.4, retirada_lng: -53.7, taxa_cliente: 5, taxa_motoboy: 7, acrescimo_debito_pct: 2, acrescimo_credito_pct: 5 });
await asSuper();
const espeto77 = (await one("select id, preco_simples from deusede.braseiro_itens where formatos and preco_simples is not null and not esgotado limit 1"));
await as(null); // cliente sem login
const card77 = await pubOk("cliente vê o cardápio do pedido (sem login)", "braseiro_pedido_cardapio", {});
card77 && card77.itens.length > 0 && card77.itens.every((i) => ["espetinhos", "acompanhamentos"].includes(i.categoria)) && num(card77.taxa_entrega) === 5 && card77.retirada.endereco === "Rua do Braseiro, 10"
  ? pass("cardápio: só comida, taxa e local de retirada") : bad("cardápio do pedido", JSON.stringify(card77)?.slice(0, 200));
const base77 = { cliente_nome: "Ana Cliente", cliente_whatsapp: "(93) 99999-1234", destino_texto: "casa azul", destino_lat: -3.41, destino_lng: -53.71 };
await pubErr("sem localização não pede", "braseiro_pedido_criar", { ...base77, chave_idempotencia: "00000000-0000-0000-0000-0000000c7701", destino_lat: null, itens: [{ item_id: espeto77.id, formato: "simples", quantidade: 1 }], pagamento: "entrega", forma: "dinheiro" }, /Adicionar local/);
await pubErr("preço vem do banco: item que não existe", "braseiro_pedido_criar", { ...base77, chave_idempotencia: "00000000-0000-0000-0000-0000000c7702", itens: [{ item_id: "00000000-0000-0000-0000-000000000000", quantidade: 1 }], pagamento: "entrega", forma: "dinheiro" }, /não está mais no cardápio/);
const pd1 = await pubOk("pedido 1: 2 simples, crédito na entrega", "braseiro_pedido_criar", { ...base77, chave_idempotencia: "00000000-0000-0000-0000-0000000c7703", itens: [{ item_id: espeto77.id, formato: "simples", quantidade: 2, preco_unitario: 0.01 }], pagamento: "entrega", forma: "credito" });
const sub77 = num(espeto77.preco_simples) * 2;
pd1 && num(pd1.total) === Math.round((sub77 + 5) * 1.05 * 100) / 100 ? pass("total = itens + taxa + 5% do crédito (o preço enviado pelo cliente é ignorado)") : bad("total pedido 1", JSON.stringify(pd1));
const pd1b = await pub("braseiro_pedido_criar", { ...base77, chave_idempotencia: "00000000-0000-0000-0000-0000000c7703", itens: [{ item_id: espeto77.id, formato: "simples", quantidade: 2 }], pagamento: "entrega", forma: "credito" });
pd1b.id === pd1.id ? pass("enviar duas vezes não duplica") : bad("duplicou pedido");
const pd2 = await pubOk("pedido 2: PIX antecipado", "braseiro_pedido_criar", { ...base77, chave_idempotencia: "00000000-0000-0000-0000-0000000c7704", itens: [{ item_id: espeto77.id, formato: "simples", quantidade: 1 }], pagamento: "antecipado", forma: "pix" });
(await pub("braseiro_pedido_acompanhar", { id: pd1.id, token: pd1.token })).status === "recebido" ? pass("cliente acompanha: recebido") : bad("acompanhar");
await pubErr("sem o token do pedido não vê", "braseiro_pedido_acompanhar", { id: pd1.id, token: "00000000-0000-0000-0000-000000000001" }, /não encontrado/);
// motoboys
const mb1 = await pubOk("motoboy 1 se cadastra", "braseiro_motoboy_cadastrar", { nome: "João Moto", whatsapp: "93 98888-0001", placa: "abc1d23", pin: "1234" });
const mb2 = await pubOk("motoboy 2 se cadastra", "braseiro_motoboy_cadastrar", { nome: "Zé Moto", whatsapp: "93 98888-0002", placa: "xyz", pin: "4321" });
await pubErr("mesmo WhatsApp de novo", "braseiro_motoboy_cadastrar", { nome: "Outro", whatsapp: "93988880001", pin: "1111" }, /já tem cadastro/);
(await pub("braseiro_motoboy_entregas", { token: mb1.token })).abertas.length === 0 ? pass("pendente não vê corridas") : bad("pendente viu corridas");
await pubErr("pendente não aceita corrida", "braseiro_motoboy_aceitar", { token: mb1.token, pedido_id: pd1.id }, /esperando a aprovação/);
for (let k = 0; k < 5; k++) await pub("braseiro_motoboy_entrar", { whatsapp: "93988880002", pin: "0000" });
await pubErr("5 PINs errados: trava", "braseiro_motoboy_entrar", { whatsapp: "93988880002", pin: "4321" }, /Muitas tentativas/);
const mb1b = await pubOk("motoboy 1 entra com o PIN", "braseiro_motoboy_entrar", { whatsapp: "(93) 98888-0001", pin: "1234" });
await as(ADMIN);
let pn77 = await rpc("braseiro_entregas_painel", {});
const ids77 = Object.fromEntries(pn77.entregadores.map((e) => [e.nome, e.id]));
await rpcOk("aprova o João", "braseiro_entregas_motoboy", { id: ids77["João Moto"], status: "aprovado" });
await rpcOk("aprova o Zé", "braseiro_entregas_motoboy", { id: ids77["Zé Moto"], status: "aprovado" });
await rpcOk("aceita o pedido 1 (taxa padrão do motoboy)", "braseiro_entregas_pedido", { id: pd1.id, acao: "aceitar" });
await rpcErr("PIX antecipado não aceita antes de confirmar", "braseiro_entregas_pedido", { id: pd2.id, acao: "aceitar" }, /PIX caiu/);
await rpcOk("confirma o PIX", "braseiro_entregas_pedido", { id: pd2.id, acao: "confirmar_pix" });
await rpcOk("aceita o pedido 2 com taxa R$ 9", "braseiro_entregas_pedido", { id: pd2.id, acao: "aceitar", taxa_motoboy: 9 });
await as(null);
let lst77 = await pub("braseiro_motoboy_entregas", { token: mb1b.token });
lst77.abertas.length === 2 && num(lst77.abertas[0].taxa_motoboy) === 7 && !lst77.abertas[0].cliente_whatsapp && lst77.retirada.endereco === "Rua do Braseiro, 10"
  ? pass("João vê 2 corridas abertas, com a taxa e a retirada, sem os dados do cliente") : bad("lst77 aberta", JSON.stringify(lst77).slice(0, 300));
await pubOk("Zé propõe R$ 12 às 20h no pedido 2 (token do cadastro)", "braseiro_motoboy_propor", { token: mb2.token, pedido_id: pd2.id, valor: 12, horario: "20h" });
const ac77 = await pubOk("João aceita o pedido 1", "braseiro_motoboy_aceitar", { token: mb1b.token, pedido_id: pd1.id });
ac77 && ac77.cliente_whatsapp === "93999991234" ? pass("na corrida, o motoboy vê o cliente e os itens") : bad("corrida aceita", JSON.stringify(ac77));
lst77 = await pub("braseiro_motoboy_entregas", { token: mb1b.token });
lst77.minha?.id === pd1.id && lst77.abertas.length === 0 ? pass("app trava na corrida: não vê outras") : bad("trava", JSON.stringify(lst77).slice(0, 200));
await pubErr("não pega outra antes de terminar", "braseiro_motoboy_aceitar", { token: mb1b.token, pedido_id: pd2.id }, /Termine a sua corrida/);
await pubErr("finalizar na entrega sem dizer como recebeu", "braseiro_motoboy_finalizar", { token: mb1b.token, pedido_id: pd1.id }, /como o cliente pagou/);
await pubOk("João finaliza (recebeu no crédito)", "braseiro_motoboy_finalizar", { token: mb1b.token, pedido_id: pd1.id, recebido_forma: "credito" });
lst77 = await pub("braseiro_motoboy_entregas", { token: mb1b.token });
!lst77.minha && lst77.abertas.length === 1 && num(lst77.ganho_hoje) === 7 ? pass("liberado: vê a próxima; ganho do dia R$ 7") : bad("liberar", JSON.stringify(lst77).slice(0, 200));
(await pub("braseiro_pedido_acompanhar", { id: pd1.id, token: pd1.token })).status === "entregue" ? pass("cliente vê entregue") : bad("cliente entregue");
await as(ADMIN);
pn77 = await rpc("braseiro_entregas_painel", {});
const pp2 = pn77.pedidos.find((x) => x.id === pd2.id);
const prp77 = pp2?.propostas?.[0];
prp77 && num(prp77.valor) === 12 && prp77.horario === "20h" ? pass("ADM vê a proposta do Zé") : bad("proposta", JSON.stringify(pp2?.propostas));
if (prp77) await rpcOk("escolhe a proposta do Zé", "braseiro_entregas_escolher_proposta", { proposta_id: prp77.id });
pn77 = await rpc("braseiro_entregas_painel", {});
const pp2b = pn77.pedidos.find((x) => x.id === pd2.id);
pp2b.status === "em_entrega" && num(pp2b.taxa_motoboy) === 12 && pp2b.entregador?.nome === "Zé Moto" && pp2b.horario_combinado === "20h" ? pass("corrida do Zé por R$ 12 às 20h") : bad("escolher proposta", JSON.stringify(pp2b).slice(0, 300));
await rpcOk("devolve a corrida para a lista", "braseiro_entregas_pedido", { id: pd2.id, acao: "devolver" });
await rpcErr("recusar sem motivo", "braseiro_entregas_pedido", { id: pd2.id, acao: "cancelar" }, /motivo/);
await rpcOk("cancela com motivo", "braseiro_entregas_pedido", { id: pd2.id, acao: "cancelar", motivo: "cliente desistiu" });
await rpcOk("bloqueia o Zé", "braseiro_entregas_motoboy", { id: ids77["Zé Moto"], status: "bloqueado" });
await as(LEITOR);
await rpcErr("leitor não vê o painel de entregas", "braseiro_entregas_painel", {}, /administrador/);
await as(null);
await expectErr("cliente não lê a tabela de pedidos direto", "select * from deusede.braseiro_pedidos", /permission denied/);
await expectErr("cliente não chama função do ADM", "select deusede.braseiro_entregas_painel('{}')", /permission denied/);
await asSuper();

console.log("\n78) NOME NA COMANDA DA MESA (0075)");
await as(ADMIN);
await rpcOk("libera a mesa 5", "comanda_config_salvar", { qtd_mesas: 15 });
const m78 = await rpcOk("abre a mesa 5 (sem nome)", "comanda_abrir", { mesa: 5 });
num((await rpcOk("coloca o nome João", "comanda_renomear", { id: m78.id, nome: "  João  " }))?.mesa) === 5 ? pass("continua na mesa 5") : bad("renomear mudou a mesa");
(await rpc("comandas_listar", {})).comandas.find((c) => c.id === m78.id)?.nome === "João" ? pass("lista mostra Mesa 5 · João") : bad("nome na lista");
await rpcOk("edita para Aniversário", "comanda_renomear", { id: m78.id, nome: "Aniversário" });
(await rpcOk("tira o nome", "comanda_renomear", { id: m78.id, nome: "" }))?.nome === null ? pass("mesa volta a ser só Mesa 5") : bad("tirar nome");
const b78 = await rpcOk("comanda sem mesa", "comanda_abrir", { nome: "Balcão 78" });
await rpcErr("comanda sem mesa não fica sem nome", "comanda_renomear", { id: b78.id, nome: " " }, /precisa de um nome/);
await rpcErr("nome grande demais", "comanda_renomear", { id: b78.id, nome: "x".repeat(61) }, /muito longo/);
await rpcOk("cancela a do balcão", "comanda_cancelar", { id: b78.id, motivo: "teste" });
await rpcErr("não renomeia comanda fechada", "comanda_renomear", { id: b78.id, nome: "Outro" }, /já foi fechada/);
await as(LEITOR);
await rpcErr("leitor não renomeia", "comanda_renomear", { id: m78.id, nome: "X" }, /permissão/);
await asSuper();

console.log("\n79) FECHAR O CAIXA DO DIA (0076)");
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

console.log("\n80) CHURRASQUINHO E VENDAS BRASEIRO (0077)");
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

console.log("\n81) CHURRASQUINHO PUXA O PREÇO DO PRODUTO (0078)");
await as(ADMIN);
const es81 = await rpcOk("produto Espetinho 81 (R$ 15)", "salvar_produto", { nome: "Espetinho 81", categoria_id: catBebida, tipo_embalagem: "unidade", unidades_por_embalagem: 1, preco_venda: 15 });
const cat81 = await rpc("churrasquinho_catalogo", { todos: true });
cat81.produtos.some((x) => x.id === es81.id) ? pass("lista o espetinho para ligar") : bad("produtos para ligar", JSON.stringify(cat81.produtos));
await rpcOk("liga o tipo Simples ao Espetinho 81", "churrasquinho_salvar", { tipos: cat81.tipos.filter((t) => t.ativo).map((t) => ({ ...t, produto_id: t.codigo === "simples" ? es81.id : null })), sabores: cat81.sabores.filter((x) => x.ativo) });
let s81 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s81.preco) === 15 && s81.produto_nome === "Espetinho 81" ? pass("Simples vale R$ 15 (preço do produto)") : bad("preço do produto", JSON.stringify(s81));
await rpcOk("muda o preço do produto para R$ 16", "salvar_produto", { ...es81, preco_venda: 16 });
s81 = (await rpc("churrasquinho_catalogo", {})).tipos.find((t) => t.codigo === "simples");
num(s81.preco) === 16 ? pass("mudou em Produtos, o churrasquinho muda junto") : bad("seguir produto", JSON.stringify(s81));
const est81 = await one(`select count(*) c from deusede.estoque_movimentos where produto_id = '${es81.id}'`);
num(est81.c) === 0 ? pass("o churrasquinho não mexe no estoque do produto") : bad("estoque mexeu");
await asSuper();

console.log("\n82) NOTAS DE GASTOS DO BRASEIRO (0079)");
await as(ADMIN);
const g82a = await rpc("braseiro_vendas_churrasquinho", {});
const n82 = await rpcOk("lança nota de R$ 150,50 (carne)", "braseiro_nota_lancar", { fornecedor: "Açougue", numero: "123", descricao: "5 kg de alcatra", valor: 150.5, quem: "Matheus", chave_idempotencia: "00000000-0000-0000-0000-00000000b082" });
(await rpc("braseiro_nota_lancar", { descricao: "5 kg de alcatra", valor: 150.5, chave_idempotencia: "00000000-0000-0000-0000-00000000b082" })).id === n82.id ? pass("enviar 2 vezes não duplica") : bad("duplicou nota");
const g82 = await rpc("braseiro_vendas_churrasquinho", {});
num(g82.gastos) === num(g82a.gastos) + 150.5 && Math.abs(num(g82.ganho) - (num(g82.valor_vendido) - num(g82.gastos))) < 0.001 && num(g82.valor_vendido) > 0
  ? pass("gastos +150,50 e ganho = vendido − notas") : bad("ganho", JSON.stringify({ v: g82.valor_vendido, g: g82.gastos, ganho: g82.ganho }));
g82.notas.some((x) => x.id === n82.id && x.quem === "Matheus") ? pass("nota aparece com quem lançou") : bad("lista notas");
await rpcErr("nota sem valor", "braseiro_nota_lancar", { descricao: "carvão" }, /valor final/);
await rpcErr("nota no futuro", "braseiro_nota_lancar", { descricao: "carvão", valor: 10, dia: "2099-01-01" }, /futuro/);
await rpcErr("cancelar sem motivo", "braseiro_nota_cancelar", { id: n82.id }, /motivo/);
await rpcOk("cancela a nota", "braseiro_nota_cancelar", { id: n82.id, motivo: "lançada errada" });
num((await rpc("braseiro_vendas_churrasquinho", {})).gastos) === num(g82a.gastos) ? pass("cancelada não conta no ganho") : bad("cancelada contou");
await asSuper();
await expectErr("nota não se apaga", "delete from deusede.braseiro_notas", /não se apaga/);
await as(LEITOR);
await rpcErr("leitor não lança nota", "braseiro_nota_lancar", { descricao: "x x", valor: 1 }, /administrador/);
await asSuper();

console.log("\n83) NENHUMA FUNÇÃO COM UPDATE/DELETE SEM WHERE (o Supabase recusa) (0080)");
{
  const fns = (await db.query("select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'deusede'")).rows;
  const ruins = [];
  for (const f of fns)
    for (const m of f.prosrc.matchAll(/\b(update\s+[\w."]+(?:\s+\w+)?\s+set\b|delete\s+from\s+[\w."]+)[^;]*;/gis))
      if (!/\bwhere\b/i.test(m[0]) && !/do\s*$/i.test(f.prosrc.slice(Math.max(0, m.index - 10), m.index))) ruins.push(`${f.proname}: ${m[0].replace(/\s+/g, " ").slice(0, 80)}`);
  ruins.length === 0 ? pass("todas as funções têm WHERE no UPDATE/DELETE") : bad("UPDATE/DELETE sem WHERE", ruins.join(" | "));
}

console.log("\n84) SITE PARA OS CLIENTES (0081)");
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

console.log("\n85) FOTO E INFORMAÇÕES DOS PRODUTOS NO SITE (0082)");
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

console.log(`\nResultado: ${ok} ok, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
