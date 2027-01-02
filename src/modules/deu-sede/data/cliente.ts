import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabaseClient";
import { bancoLocal } from "@/modules/deu-sede/data/bancoLocal";
import { apagarCopias, guardarCopia, precisaCopiar } from "@/modules/deu-sede/data/copiaSeguranca";
import type { ResumoCopia } from "@/modules/deu-sede/domain/copiaSeguranca";
import {
  aplicarPendencias,
  ehErroDeRede,
  ErroRede,
  FilaOffline,
  FUNCOES_OFFLINE,
  LEITURAS_INICIAIS,
  novoArmazenamento,
  PendenteOffline,
  sessaoGuardada,
  type ItemFila,
} from "@/modules/deu-sede/data/offline";

// Toda conversa com o banco passa por aqui: uma função SQL (RPC) do
// esquema "deusede", que recebe e devolve JSON. Com Supabase configurado
// vai para o Supabase; sem, vai para o banco de teste no navegador.
export type FuncaoRPC =
  | "meu_acesso"
  | "cadastros"
  | "historico_produto"
  | "movimentos_produto"
  | "resumo_fornecedor"
  | "salvar_categoria"
  | "salvar_produto"
  | "salvar_fornecedor"
  | "salvar_fornecedor_produto"
  | "definir_ativo"
  | "empresa"
  | "salvar_empresa"
  | "gerar_pedidos"
  | "listar_pedidos"
  | "obter_pedido"
  | "mudar_status_pedido"
  | "atualizar_pedido"
  | "editar_itens_pedido"
  | "renomear_pedido"
  | "registrar_recebimento"
  | "concluir_pedido"
  | "listar_recebimentos"
  | "painel"
  | "relatorio_financeiro"
  | "relatorio_fornecedores"
  | "relatorio_produtos"
  | "relatorio_pedidos"
  | "estoque"
  | "resumo_estoque"
  | "movimentos_estoque"
  | "registrar_entrada_nota"
  | "listar_entradas_nota"
  | "obter_entrada_nota"
  | "registrar_movimento_estoque"
  | "pdv_produtos"
  | "registrar_venda"
  | "cancelar_venda"
  | "alterar_pagamento_venda"
  | "obter_venda"
  | "listar_vendas"
  | "resumo_vendas"
  | "importar_produtos"
  | "excluir_produtos"
  | "config_senha"
  | "verificar_senha"
  | "salvar_seguranca"
  | "contas_pagar"
  | "obter_conta_pagar"
  | "lancar_conta_pagar"
  | "pagar_parcela"
  | "estornar_parcela"
  | "cancelar_conta_pagar"
  | "movimentar_caixa"
  | "caixa"
  | "painel_financeiro"
  | "avisos"
  | "registrar_atividade"
  | "listar_atividades"
  | "obter_rascunho"
  | "salvar_rascunho"
  | "apagar_rascunho"
  | "custos_copao"
  | "definir_compra_avulsa"
  | "relatorio_entregas"
  | "gestao_vendas"
  | "excluir_combo"
  | "limpar_combos"
  | "registrar_saida_caixa"
  | "estornar_saida_caixa"
  | "listar_saidas_caixa"
  | "saldo_caixa_pdv"
  | "comandas_listar"
  | "comanda_abrir"
  | "comanda_adicionar_itens"
  | "comanda_remover_item"
  | "comanda_cancelar"
  | "comanda_fechar"
  | "comanda_baixar_itens"
  | "comanda_config_salvar"
  | "comanda_renomear"
  | "comanda_pagar_valor"
  | "comanda_desfazer_pagamento"
  | "comanda_virar_fiado"
  | "comanda_mesas_ordem_salvar"
  | "comanda_desconto"
  | "comanda_voltar_do_fiado"
  | "comanda_observacao"
  | "comanda_juntar"
  | "comanda_mesas_origem"
  | "caixa_fechamento_previa"
  | "caixa_fechar"
  | "caixa_fechamentos"
  | "churrasquinho_catalogo"
  | "churrasquinho_salvar"
  | "braseiro_vendas_churrasquinho"
  | "braseiro_nota_lancar"
  | "braseiro_nota_cancelar"
  | "site_config"
  | "site_salvar"
  | "site_produtos_listar"
  | "site_produto_salvar"
  | "site_buscas_resumo"
  | "site_entrega_config"
  | "site_entrega_salvar"
  | "site_pix_config"
  | "site_pix_salvar"
  | "site_pedidos_listar"
  | "site_pedido_status"
  | "fidelidade_dados"
  | "fidelidade_salvar"
  | "fidelidade_cliente"
  | "fidelidade_trocar"
  | "fidelidade_venda_balcao"
  | "saude_financeira"
  | "caixinha_dados"
  | "caixinha_retirar"
  | "caixinha_percentuais_salvar"
  | "caixinha_plano_dados"
  | "caixinha_plano_salvar"
  | "caixinha_usar"
  | "caixinha_uso_desfazer"
  | "caixinha_relatorio_dia"
  | "site_clientes_listar"
  | "acessos_listar"
  | "site_cliente_nova_senha"
  | "motoboys_listar"
  | "motoboy_salvar"
  | "motoboy_novo_codigo"
  | "motoboys_novos"
  | "listar_combos"
  | "salvar_combo"
  | "listar_descontos_automaticos"
  | "salvar_desconto_automatico"
  | "excluir_desconto_automatico"
  | "listar_promocoes_produto"
  | "salvar_promocao_produto"
  | "excluir_promocao_produto"
  | "itens_sem_lucro"
  | "excluir_venda"
  | "excluir_pedidos"
  | "excluir_entrada_nota"
  | "juntar_produtos"
  | "excluir_produtos_de_vez"
  | "documentos_listar"
  | "documento_registrar"
  | "documento_excluir"
  | "devolver_pedido_correcao"
  | "definir_consumo_interno"
  | "entrar_operador"
  | "listar_operadores"
  | "trocar_senha_operador"
  | "recados"
  | "salvar_recado"
  | "responder_recado"
  | "marcar_recado"
  | "recados_nao_lidos"
  | "informacoes_adm"
  | "salvar_informacao_adm"
  | "excluir_informacao_adm"
  | "cp_dados"
  | "cp_salvar_categoria"
  | "cp_excluir_categoria"
  | "cp_salvar_fornecedor"
  | "cp_salvar_produto"
  | "cp_lancar_precos"
  | "cp_excluir_preco"
  | "relatorio_consumo_pessoal"
  | "cpe_dados"
  | "cpe_salvar_lancamento"
  | "cpe_marcar_pago"
  | "cpe_excluir_lancamento"
  | "cpe_salvar_categoria"
  | "cpe_excluir_categoria"
  | "clientes_painel"
  | "copia_seguranca"
  | "rotinas_dados"
  | "rotina_marcar"
  | "rotina_item_salvar"
  | "rotina_item_tirar"
  | "expediente_dados"
  | "expediente_marcar"
  | "expediente_fechar"
  | "expediente_relatorio";

// Funções que vieram em migrações recentes: o erro diz qual arquivo falta rodar.
const MIGRACAO_DA_FUNCAO: Partial<Record<FuncaoRPC, string>> = {
  cpe_dados: "0044_contas_pessoais.sql",
  cpe_salvar_lancamento: "0044_contas_pessoais.sql",
  cpe_marcar_pago: "0044_contas_pessoais.sql",
  cpe_excluir_lancamento: "0044_contas_pessoais.sql",
  cpe_salvar_categoria: "0044_contas_pessoais.sql",
  cpe_excluir_categoria: "0044_contas_pessoais.sql",
  clientes_painel: "0127_pesquisa_clientes.sql",
  excluir_produtos_de_vez: "0049_excluir_produto_de_vez.sql",
  juntar_produtos: "0057_juntar_produtos.sql",
  excluir_entrada_nota: "0058_excluir_entrada_nota.sql",
  excluir_venda: "0059_excluir_venda.sql",
  excluir_pedidos: "0060_excluir_pedidos.sql",
  relatorio_entregas: "0063_entrega_frete.sql",
  gestao_vendas: "0067_gestao_vendas.sql",
  excluir_combo: "0068_combo_nao_e_produto.sql",
  limpar_combos: "0070_limpar_combos.sql",
  listar_combos: "0069_preco_combo_pelos_produtos.sql",
  salvar_combo: "0068_combo_nao_e_produto.sql",
  registrar_saida_caixa: "0071_saida_caixa_pdv.sql",
  estornar_saida_caixa: "0071_saida_caixa_pdv.sql",
  listar_saidas_caixa: "0071_saida_caixa_pdv.sql",
  saldo_caixa_pdv: "0073_saida_caixa_saldo.sql",
  comandas_listar: "0072_comandas_mesas.sql",
  comanda_abrir: "0072_comandas_mesas.sql",
  comanda_adicionar_itens: "0072_comandas_mesas.sql",
  comanda_remover_item: "0072_comandas_mesas.sql",
  comanda_cancelar: "0072_comandas_mesas.sql",
  comanda_fechar: "0072_comandas_mesas.sql",
  comanda_baixar_itens: "0088_comanda_receber_parte.sql",
  comanda_config_salvar: "0072_comandas_mesas.sql",
  comanda_renomear: "0075_comanda_nome.sql",
  comanda_pagar_valor: "0103_comanda_pagar_valor.sql",
  comanda_desfazer_pagamento: "0103_comanda_pagar_valor.sql",
  comanda_virar_fiado: "0104_comanda_fiado.sql",
  comanda_mesas_ordem_salvar: "0115_mesas_arrastar.sql",
  comanda_desconto: "0131_comanda_desconto.sql",
  comanda_voltar_do_fiado: "0113_fiado_adicionar_e_voltar.sql",
  comanda_observacao: "0118_comanda_observacao.sql",
  comanda_juntar: "0122_comanda_juntar_contas.sql",
  comanda_mesas_origem: "0132_comanda_juntar_por_mesa.sql",
  caixa_fechamento_previa: "0076_fechar_caixa.sql",
  caixa_fechar: "0076_fechar_caixa.sql",
  caixa_fechamentos: "0076_fechar_caixa.sql",
  churrasquinho_catalogo: "0077_churrasquinho.sql",
  churrasquinho_salvar: "0084_churrasquinho_salvar_where.sql",
  braseiro_vendas_churrasquinho: "0077_churrasquinho.sql",
  braseiro_nota_lancar: "0081_braseiro_notas_gasto.sql",
  braseiro_nota_cancelar: "0081_braseiro_notas_gasto.sql",
  site_config: "0086_site_clientes.sql",
  site_salvar: "0086_site_clientes.sql",
  site_produtos_listar: "0087_site_fotos_produtos.sql",
  site_produto_salvar: "0087_site_fotos_produtos.sql",
  site_buscas_resumo: "0090_site_buscas.sql",
  site_entrega_config: "0091_site_entrega_pedidos.sql",
  site_entrega_salvar: "0091_site_entrega_pedidos.sql",
  site_pix_config: "0114_site_agendar_pedido_pix.sql",
  site_pix_salvar: "0114_site_agendar_pedido_pix.sql",
  site_pedidos_listar: "0091_site_entrega_pedidos.sql",
  site_pedido_status: "0091_site_entrega_pedidos.sql",
  fidelidade_dados: "0102_cliente_fiel_pontos.sql",
  fidelidade_salvar: "0102_cliente_fiel_pontos.sql",
  fidelidade_cliente: "0102_cliente_fiel_pontos.sql",
  fidelidade_trocar: "0102_cliente_fiel_pontos.sql",
  fidelidade_venda_balcao: "0102_cliente_fiel_pontos.sql",
  saude_financeira: "0093_saude_financeira.sql",
  copia_seguranca: "0109_copia_seguranca.sql",
  rotinas_dados: "0111_rotinas.sql",
  rotina_marcar: "0111_rotinas.sql",
  rotina_item_salvar: "0111_rotinas.sql",
  rotina_item_tirar: "0111_rotinas.sql",
  expediente_dados: "0130_expediente_abrir_dia.sql",
  expediente_marcar: "0130_expediente_abrir_dia.sql",
  expediente_fechar: "0130_expediente_abrir_dia.sql",
  expediente_relatorio: "0130_expediente_abrir_dia.sql",
  caixinha_dados: "0108_caixinhas.sql",
  caixinha_retirar: "0108_caixinhas.sql",
  caixinha_percentuais_salvar: "0108_caixinhas.sql",
  caixinha_plano_dados: "0110_caixinhas_plano.sql",
  caixinha_plano_salvar: "0110_caixinhas_plano.sql",
  caixinha_usar: "0110_caixinhas_plano.sql",
  caixinha_uso_desfazer: "0110_caixinhas_plano.sql",
  caixinha_relatorio_dia: "0116_caixinha_relatorio_dia.sql",
  acessos_listar: "0125_acessos.sql",
  site_clientes_listar: "0123_site_cadastro_cliente.sql",
  site_cliente_nova_senha: "0124_site_cliente_senha.sql",
  motoboys_listar: "0092_motoboys.sql",
  motoboy_salvar: "0092_motoboys.sql",
  motoboy_novo_codigo: "0096_motoboy_codigo_senha_foto.sql",
  motoboys_novos: "0128_alerta_motoboy_novo.sql",
  listar_descontos_automaticos: "0064_combos_e_desconto_automatico.sql",
  salvar_desconto_automatico: "0064_combos_e_desconto_automatico.sql",
  excluir_desconto_automatico: "0064_combos_e_desconto_automatico.sql",
  listar_promocoes_produto: "0083_promocao_produto.sql",
  salvar_promocao_produto: "0083_promocao_produto.sql",
  excluir_promocao_produto: "0083_promocao_produto.sql",
  itens_sem_lucro: "0098_trava_venda_sem_lucro.sql",
  relatorio_consumo_pessoal: "0047_consumo_pessoal_antigos.sql",
  documentos_listar: "0095_fotos_notas.sql",
  documento_registrar: "0119_documentos_contratos.sql",
  documento_excluir: "0048_documentos.sql",
  devolver_pedido_correcao: "0052_devolver_pedido.sql",
  definir_consumo_interno: "0046_consumo_interno.sql",
  editar_itens_pedido: "0040_editar_itens_pedido.sql",
  renomear_pedido: "0041_nome_do_pedido.sql",
  cp_dados: "0037_comparar_precos.sql",
  cp_salvar_categoria: "0037_comparar_precos.sql",
  cp_excluir_categoria: "0037_comparar_precos.sql",
  cp_salvar_fornecedor: "0037_comparar_precos.sql",
  cp_salvar_produto: "0037_comparar_precos.sql",
  cp_lancar_precos: "0037_comparar_precos.sql",
  cp_excluir_preco: "0037_comparar_precos.sql",
  registrar_venda: "0024_corrigir_baixa_vendas_estoque.sql",
  alterar_pagamento_venda: "0046_alterar_pagamento_venda.sql",
  listar_vendas: "0009_pdv.sql",
  resumo_vendas: "0009_pdv.sql",
  excluir_produtos: "0013_excluir_produtos.sql",
  contas_pagar: "0016_financeiro.sql",
  obter_conta_pagar: "0016_financeiro.sql",
  lancar_conta_pagar: "0016_financeiro.sql",
  pagar_parcela: "0016_financeiro.sql",
  estornar_parcela: "0016_financeiro.sql",
  cancelar_conta_pagar: "0016_financeiro.sql",
  movimentar_caixa: "0016_financeiro.sql",
  caixa: "0016_financeiro.sql",
  painel_financeiro: "0016_financeiro.sql",
  avisos: "0016_financeiro.sql",
  registrar_atividade: "0017_registros.sql",
  listar_atividades: "0017_registros.sql",
  obter_rascunho: "0019_nota_guardada.sql",
  salvar_rascunho: "0019_nota_guardada.sql",
  apagar_rascunho: "0019_nota_guardada.sql",
  entrar_operador: "0035_operadores.sql",
  listar_operadores: "0035_operadores.sql",
  trocar_senha_operador: "0035_operadores.sql",
  recados: "0036_avisos_admins.sql",
  salvar_recado: "0036_avisos_admins.sql",
  responder_recado: "0036_avisos_admins.sql",
  marcar_recado: "0036_avisos_admins.sql",
  recados_nao_lidos: "0036_avisos_admins.sql",
  informacoes_adm: "0036_avisos_admins.sql",
  salvar_informacao_adm: "0036_avisos_admins.sql",
  excluir_informacao_adm: "0036_avisos_admins.sql",
  definir_compra_avulsa: "0025_compra_avulsa_opcional.sql",
};

function mensagemDeErro(e: unknown, fn?: FuncaoRPC): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/schema must be one of/i.test(msg) || /Invalid schema/i.test(msg)) {
    return 'O esquema "deusede" ainda não foi liberado no Supabase (Project Settings → Data API → Exposed schemas).';
  }
  if (/Could not find the function/i.test(msg) || /does not exist/i.test(msg)) {
    const arquivo = fn && MIGRACAO_DA_FUNCAO[fn];
    if (arquivo) return `Falta atualizar o banco do DEU SEDE! no Supabase: rode o arquivo supabase/deu-sede/${arquivo} no SQL Editor.`;
    return "O banco do DEU SEDE! ainda não foi instalado no Supabase: rode os arquivos de supabase/deu-sede no SQL Editor.";
  }
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Sem conexão com o servidor. Verifique a internet e tente de novo.";
  // o banco (0098) escreve este aviso em maiúsculas; na tela segue o padrão do app
  return msg.replace("ALERTA DE EMERGÊNCIA", "Alerta de emergência").replace(/\bNÃO\b/g, "não").replace(/([.!?] )não\b/g, "$1Não");
}

export async function chamar<T>(fn: FuncaoRPC, payload: object = {}): Promise<T> {
  try {
    if (supabase) return await chamarSupabase<T>(fn, payload);
    const db = await bancoLocal();
    const r = await db.query<{ r: T }>(`select deusede.${fn}($1::jsonb) as r`, [JSON.stringify(payload)]);
    return r.rows[0].r;
  } catch (e) {
    if (e instanceof PendenteOffline) throw e;
    throw new Error(mensagemDeErro(e, fn), { cause: e });
  }
}

// ---------------------------------------------------------------------
// Supabase com modo offline (ver data/offline.ts)
// ---------------------------------------------------------------------
const armazenamento = novoArmazenamento();

/**
 * Ao "Sair": apaga do aparelho as cópias dos dados (modo sem internet), as
 * senhas guardadas para conferir sem internet e quem estava usando.
 * Os envios que ainda esperam internet NÃO são apagados.
 */
export async function limparDadosDoAparelho() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i) ?? "";
      if (k.startsWith("deusede:pin-offline:") || k.startsWith("deusede:operadores-offline:") || k === "deusede:operador") localStorage.removeItem(k);
    }
    sessionStorage.removeItem("deusede:autorizacao");
    sessionStorage.removeItem("deusede:desbloqueado-ate");
  } catch {
    /* sem armazenamento */
  }
  await armazenamento.limparLeituras().catch(() => undefined);
  await apagarCopias().catch(() => undefined);
}
const usuarioId = () => usuarioAtual ?? sessaoGuardada()?.user.id ?? null;
const chaveLeitura = (fn: string, payload: object) => `${usuarioId() ?? "-"}|${fn}|${JSON.stringify(payload)}`;

async function rpcSupabase<T>(fn: string, payload: unknown): Promise<T> {
  let resposta;
  try {
    resposta = await supabase!.schema("deusede").rpc(fn, { p: payload });
  } catch (e) {
    throw new ErroRede((e as Error)?.message ?? "sem internet");
  }
  const { data, error, status } = resposta;
  if (error) {
    if (ehErroDeRede(error, status)) throw new ErroRede(error.message);
    throw error;
  }
  return data as T;
}

let semEnvioOffline = false; // banco ainda sem a migração 0026

/** Envia uma ação da fila: uma vez só por chave, com a data em que aconteceu. */
async function enviarItem(item: Pick<ItemFila, "chave" | "fn" | "payload" | "feito_em">): Promise<unknown> {
  if (!semEnvioOffline) {
    try {
      return await rpcSupabase("executar_offline", { chave: item.chave, funcao: item.fn, payload: item.payload, feito_em: item.feito_em });
    } catch (e) {
      const msg = (e as Error)?.message ?? "";
      if (!(/Could not find the function|does not exist/i.test(msg) && /executar_offline/.test(msg))) {
        if (e instanceof ErroRede) throw e;
        throw new Error(mensagemDeErro(e, item.fn as FuncaoRPC), { cause: e });
      }
      semEnvioOffline = true; // segue pelo caminho antigo (sem proteção contra repetição)
    }
  }
  try {
    return await rpcSupabase(item.fn, item.payload);
  } catch (e) {
    if (e instanceof ErroRede) throw e;
    throw new Error(mensagemDeErro(e, item.fn as FuncaoRPC), { cause: e });
  }
}

export const filaOffline = supabase
  ? new FilaOffline({
      armazenamento,
      transporte: enviarItem,
      usuario: usuarioId,
      aoEnviar: () => invalidar(),
      online: typeof navigator === "undefined" ? true : navigator.onLine,
    })
  : null;

async function pinGuardado(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`deu-sede|${usuarioId() ?? "-"}|${pin}`);
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const CHAVE_PIN = () => `deusede:pin-offline:${usuarioId() ?? "-"}`;
// senhas por pessoa (0035): quem entrou com internet neste aparelho, para conferir sem internet
const CHAVE_OPERADORES = () => `deusede:operadores-offline:${usuarioId() ?? "-"}`;
function lerOperadoresOffline(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_OPERADORES()) ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

// Gravações nunca usam resposta guardada (as da fila passam por executar).
const ESCRITAS = new Set<string>([
  // cópia de segurança (0109): só com internet; tem o seu próprio lugar no aparelho
  "copia_seguranca",
  // rotinas (0111): marca só com internet
  "rotina_marcar",
  "rotina_item_salvar",
  "rotina_item_tirar",
  // site para os clientes (0086): grava só com internet
  "site_salvar",
  "site_produto_salvar",
  "site_cliente_nova_senha",
  // cliente fiel (0102): mudar o programa e trocar pontos só com internet
  // (a troca confere o saldo na hora)
  "fidelidade_salvar",
  "fidelidade_trocar",
  // contas pessoais (0044): nunca ficam guardadas no aparelho (nem a leitura)
  "cpe_dados",
  "cpe_salvar_lancamento",
  "cpe_marcar_pago",
  "cpe_excluir_lancamento",
  "cpe_salvar_categoria",
  "cpe_excluir_categoria",
  // aba Clientes e pesquisa (0127): telefones de clientes nunca ficam guardados no aparelho
  "clientes_painel",
  // editar produtos de pedido (0040): mexe em Contas a pagar, só com internet
  "editar_itens_pedido",
  "renomear_pedido",
  // comparar preços (0037): grava só com internet
  "cp_salvar_categoria",
  "cp_excluir_categoria",
  "cp_salvar_fornecedor",
  "cp_salvar_produto",
  "cp_lancar_precos",
  "cp_excluir_preco",
  ...FUNCOES_OFFLINE,
  "salvar_seguranca",
  "salvar_rascunho",
  "apagar_rascunho",
  "registrar_atividade",
  // cardápio do BRASEIRO: grava só com internet (sem fila)
  "salvar_combo",
  "excluir_combo",
  "limpar_combos",
  "estornar_saida_caixa",
  "comanda_abrir",
  "comanda_adicionar_itens",
  "comanda_remover_item",
  "comanda_cancelar",
  "comanda_config_salvar",
  "comanda_renomear",
  // pagar parte da comanda por valor (0103): só com internet
  "comanda_pagar_valor",
  "comanda_desfazer_pagamento",
  // comanda vira fiado (0104): só com internet
  "comanda_virar_fiado",
  // organizar as mesas (0115): só com internet
  "comanda_mesas_ordem_salvar",
  "comanda_voltar_do_fiado",
  // observação da comanda (0118): só com internet
  "comanda_observacao",
  // juntar contas (0122): só com internet
  "comanda_juntar",
  // desconto na comanda (0131): só com internet
  "comanda_desconto",
  "caixa_fechar",
  "churrasquinho_salvar",
  // notas de gastos do BRASEIRO (0081): só com internet
  "braseiro_nota_lancar",
  "braseiro_nota_cancelar",
  "salvar_desconto_automatico",
  "excluir_desconto_automatico",
  "salvar_promocao_produto",
  "excluir_promocao_produto",
  "excluir_venda",
  "excluir_pedidos",
  "excluir_entrada_nota",
  "juntar_produtos",
  "excluir_produtos_de_vez",
  "documento_registrar",
  "documento_excluir",
  "devolver_pedido_correcao",
  "definir_consumo_interno",
  "trocar_senha_operador",
  "salvar_recado",
  "responder_recado",
  "marcar_recado",
  "salvar_informacao_adm",
  "excluir_informacao_adm",
]);

async function chamarSupabase<T>(fn: FuncaoRPC, payload: object): Promise<T> {
  const fila = filaOffline!;
  const k = chaveLeitura(fn, payload);
  if (ESCRITAS.has(fn)) {
    try {
      const r = await rpcSupabase<T>(fn, payload);
      fila.marcarOnline(true);
      if (fn === "salvar_seguranca") {
        // a resposta é a nova configuração da senha: vale para o modo offline
        void armazenamento.gravarLeitura(chaveLeitura("config_senha", {}), { dados: r, em: Date.now() }).catch(() => undefined);
        const novo = String((payload as { pin_novo?: string }).pin_novo ?? "");
        if (novo) pinGuardado(novo).then((h) => localStorage.setItem(CHAVE_PIN(), h)).catch(() => undefined);
      }
      return r;
    } catch (e) {
      if (e instanceof ErroRede) {
        fila.marcarOnline(false);
        throw new Error("Sem conexão com o servidor. Verifique a internet e tente de novo.", { cause: e });
      }
      throw e;
    }
  }
  try {
    const dados = await rpcSupabase<T>(fn, payload);
    fila.marcarOnline(true);
    fila.marcarDadosGuardados(null);
    if (fn === "verificar_senha") {
      const pin = String((payload as { pin?: string }).pin ?? "");
      if ((dados as { ok?: boolean })?.ok) pinGuardado(pin).then((h) => localStorage.setItem(CHAVE_PIN(), h)).catch(() => undefined);
    } else if (fn === "entrar_operador") {
      const r = dados as { ok?: boolean; operador?: unknown };
      if (r?.ok && r.operador) {
        const pin = String((payload as { pin?: string }).pin ?? "");
        void pinGuardado(pin)
          .then((h) => {
            // a mesma pessoa só fica com a senha mais nova
            const id = (r.operador as { id?: string }).id;
            const m = Object.fromEntries(Object.entries(lerOperadoresOffline()).filter(([, o]) => (o as { id?: string })?.id !== id));
            m[h] = r.operador;
            localStorage.setItem(CHAVE_OPERADORES(), JSON.stringify(m));
          })
          .catch(() => undefined);
      }
    } else {
      void armazenamento.gravarLeitura(k, { dados, em: Date.now() }).catch(() => undefined);
    }
    return aplicarPendencias(fn, dados, fila.ler().pendentes);
  } catch (e) {
    if (!(e instanceof ErroRede)) throw e;
    fila.marcarOnline(false);
    if (fn === "verificar_senha") {
      // sem internet: confere com a senha usada da última vez neste aparelho
      const guardado = localStorage.getItem(CHAVE_PIN());
      if (!guardado) throw new Error("Sem internet: a senha ainda não foi usada neste aparelho com internet.", { cause: e });
      const ok = (await pinGuardado(String((payload as { pin?: string }).pin ?? ""))) === guardado;
      return { ok, definida: true } as T;
    }
    if (fn === "entrar_operador") {
      // sem internet: só quem já entrou com internet neste aparelho
      const m = lerOperadoresOffline();
      if (!Object.keys(m).length) throw new Error("Sem internet: as senhas ainda não foram usadas neste aparelho com internet.", { cause: e });
      const op = m[await pinGuardado(String((payload as { pin?: string }).pin ?? ""))];
      return (op ? { ok: true, operador: op } : { ok: false }) as T;
    }
    const guardada = await armazenamento.lerLeitura(k).catch(() => undefined);
    if (!guardada) {
      throw new Error("Sem internet, e esta tela ainda não foi aberta neste aparelho com internet. Abra-a uma vez com internet para ela funcionar offline.", { cause: e });
    }
    fila.marcarDadosGuardados(guardada.em);
    return aplicarPendencias(fn, guardada.dados as T, fila.ler().pendentes);
  }
}

/** Gravação com modo offline: sem internet, vai para a fila do aparelho. */
async function executarSupabase<T>(fn: FuncaoRPC, payload: object): Promise<T> {
  const fila = filaOffline!;
  if (!FUNCOES_OFFLINE.has(fn)) return chamar<T>(fn, payload);
  const chave = crypto.randomUUID();
  // o que já está na fila vai primeiro (mantém a ordem das ações)
  await fila.carregar();
  if (fila.ler().pendentes.length && navigator.onLine) await fila.sincronizar();
  if (!navigator.onLine || fila.ler().pendentes.length) {
    const item = await fila.enfileirar(fn, payload, chave);
    throw new PendenteOffline(item);
  }
  try {
    const r = (await enviarItem({ chave, fn, payload, feito_em: new Date().toISOString() })) as T;
    fila.marcarOnline(true);
    return r;
  } catch (e) {
    if (!(e instanceof ErroRede)) throw e;
    // a internet caiu: guarda com a MESMA chave (se a ação chegou ao banco,
    // o reenvio devolve a mesma resposta, sem gravar de novo)
    fila.marcarOnline(false);
    const item = await fila.enfileirar(fn, payload, chave);
    throw new PendenteOffline(item);
  }
}

/** Guarda as telas principais no aparelho logo depois do login. */
let preparado = false;
export function prepararOffline() {
  if (!supabase || preparado || !navigator.onLine) return;
  preparado = true;
  void (async () => {
    for (const [fn, payload] of LEITURAS_INICIAIS) await chamar(fn as FuncaoRPC, payload).catch(() => undefined);
    await copiarSePrecisar();
  })();
}

/** De quem são as cópias deste aparelho. */
export const usuarioDaCopia = () => usuarioId() ?? "local";

let copiando: Promise<ResumoCopia> | null = null;
/** Baixa todas as tabelas e guarda no aparelho (0109). */
export function fazerCopiaSeguranca(): Promise<ResumoCopia> {
  return (copiando ??= (async () => {
    const usuario = usuarioDaCopia();
    return guardarCopia(usuario, await chamar("copia_seguranca"));
  })().finally(() => {
    copiando = null;
  }));
}

/** Automática: a cada 12 horas, com internet. Falha não atrapalha a tela (tenta de novo depois). */
async function copiarSePrecisar() {
  try {
    if (navigator.onLine && usuarioId() && (await precisaCopiar(usuarioDaCopia()))) await fazerCopiaSeguranca();
  } catch {
    /* sem permissão, sem internet ou sem espaço: a cópia anterior continua */
  }
}

if (supabase && typeof window !== "undefined") {
  window.addEventListener("online", () => filaOffline!.marcarOnline(true));
  window.addEventListener("offline", () => filaOffline!.marcarOnline(false));
  // depois que o módulo terminou de carregar (sabe quem está logado)
  setTimeout(() => void filaOffline!.carregar().then(() => filaOffline!.sincronizar()), 0);
  setInterval(() => {
    if (filaOffline!.ler().pendentes.length && navigator.onLine) void filaOffline!.sincronizar();
  }, 20000);
  // o PDV fica aberto o dia todo: confere a cópia de segurança a cada hora
  setInterval(() => void copiarSePrecisar(), 3600_000);
}

// ---------------------------------------------------------------------
// Atualização das telas: depois de qualquer gravação, todas as consultas
// abertas recarregam. Também recarrega ao voltar para a aba (ex.: algo
// foi alterado em outro aparelho).
// ---------------------------------------------------------------------
let versao = 0;
/** muda a cada recarga (geral ou de uma função só): faz as telas olharem de novo */
let mudancas = 0;
/** recarga de UMA função (ex.: comandas de outro aparelho), sem recarregar as outras telas */
const versaoDaFuncao = new Map<string, number>();
const ouvintes = new Set<() => void>();
const cache = new Map<string, Promise<unknown>>();

export function invalidar() {
  versao++;
  mudancas++;
  cache.clear();
  ouvintes.forEach((f) => f());
}

/** Recarrega só as consultas desta função (as outras telas ficam como estão). */
export function recarregarConsulta(fn: FuncaoRPC) {
  versaoDaFuncao.set(fn, (versaoDaFuncao.get(fn) ?? 0) + 1);
  for (const k of [...cache.keys()]) if (k.includes(`|${fn}|`)) cache.delete(k);
  mudancas++;
  ouvintes.forEach((f) => f());
}

// ---------------------------------------------------------------------
// AO VIVO entre aparelhos: quem grava numa comanda avisa os outros
// aparelhos (canal "broadcast" do Supabase, sem tabela nova e sem dado de
// venda no aviso: só "as comandas mudaram"). Quem recebe recarrega só as
// comandas. Outras abas do mesmo aparelho também ficam sabendo.
// ---------------------------------------------------------------------
export type AssuntoAoVivo = "comandas" | "pedidos_site";
const FUNCOES_DO_ASSUNTO: Record<AssuntoAoVivo, FuncaoRPC[]> = { comandas: ["comandas_listar", "comanda_mesas_origem"], pedidos_site: ["site_pedidos_listar"] };
type Canal = ReturnType<NonNullable<typeof supabase>["channel"]>;
let canalAoVivo: Canal | null = null;
let abasAoVivo: BroadcastChannel | null = null;

function aoReceberAviso(assunto: string) {
  for (const fn of FUNCOES_DO_ASSUNTO[assunto as AssuntoAoVivo] ?? []) recarregarConsulta(fn);
}

function ligarAoVivo() {
  if (typeof window === "undefined") return;
  if (!abasAoVivo && "BroadcastChannel" in window) {
    abasAoVivo = new BroadcastChannel("deusede-ao-vivo");
    abasAoVivo.onmessage = (e) => aoReceberAviso(String(e.data?.assunto ?? ""));
  }
  if (!canalAoVivo && supabase) {
    canalAoVivo = supabase.channel("deusede-ao-vivo", { config: { broadcast: { self: false } } });
    canalAoVivo.on("broadcast", { event: "mudou" }, (m) => aoReceberAviso(String((m.payload as { assunto?: string } | undefined)?.assunto ?? "")));
    canalAoVivo.subscribe();
  }
}

/** Avisa os outros aparelhos (e abas) que algo deste assunto mudou. */
export function avisarAoVivo(assunto: AssuntoAoVivo) {
  ligarAoVivo();
  try {
    abasAoVivo?.postMessage({ assunto });
  } catch {
    /* sem aviso entre abas */
  }
  void canalAoVivo?.send({ type: "broadcast", event: "mudou", payload: { assunto } }).catch(() => undefined);
}

/**
 * Tela "ao vivo": recarrega quando outro aparelho avisa e, por garantia,
 * a cada `segundos` enquanto a tela está visível.
 */
export function useAoVivo(assunto: AssuntoAoVivo, segundos = 5) {
  useEffect(() => {
    ligarAoVivo();
    const conferir = () => {
      if (document.visibilityState === "visible" && navigator.onLine) aoReceberAviso(assunto);
    };
    const t = setInterval(conferir, segundos * 1000);
    window.addEventListener("focus", conferir);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", conferir);
    };
  }, [assunto, segundos]);
}

// Troca de usuário (sair e entrar com outro login na mesma aba): nada do
// login anterior pode continuar na tela, nem "quem sou eu" (meu_acesso) —
// senão o login de pedidos herdava o menu do administrador.
let usuarioAtual: string | null | undefined;
let geracaoUsuario = 0;
supabase?.auth.onAuthStateChange((_evento, sessao) => {
  const id = sessao?.user?.id ?? null;
  if (id && navigator.onLine) setTimeout(prepararOffline, 1500);
  if (usuarioAtual !== undefined && id !== usuarioAtual) {
    geracaoUsuario++;
    setTimeout(() => void filaOffline?.carregar(), 0);
    // fora do aviso do Supabase (ele segura a sessão enquanto avisa)
    setTimeout(invalidar, 0);
  }
  usuarioAtual = id;
});

function assinar(f: () => void) {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}

/** Grava e avisa as telas para recarregarem. Sem internet (banco real), vai para a fila do aparelho. */
// Registro de cada gravação (quem usava e quem autorizou): a senha avisa aqui.
type OuvinteGravacao = (fn: FuncaoRPC, payload: object, situacao: "gravado" | "na_fila") => void;
let ouvinteGravacao: OuvinteGravacao | null = null;
export function aoGravar(f: OuvinteGravacao | null) {
  ouvinteGravacao = f;
}

// Trava antes de gravar: sem administrador logado, a senha avisa aqui e pede a
// senha de um administrador. false = não grava.
type PorteiroGravacao = (fn: FuncaoRPC, payload: object) => Promise<boolean>;
let porteiroGravacao: PorteiroGravacao | null = null;
export function antesDeGravar(f: PorteiroGravacao | null) {
  porteiroGravacao = f;
}

/** Erro de quem desistiu de digitar a senha: a tela não precisa mostrar como falha. */
export class GravacaoNaoAutorizada extends Error {
  constructor() {
    super("Alteração não feita: precisa da senha de um administrador.");
    this.name = "GravacaoNaoAutorizada";
  }
}

export async function executar<T>(fn: FuncaoRPC, payload: object = {}): Promise<T> {
  if (porteiroGravacao && !(await porteiroGravacao(fn, payload))) throw new GravacaoNaoAutorizada();
  try {
    const r = supabase ? await executarSupabase<T>(fn, payload) : await chamar<T>(fn, payload);
    try {
      ouvinteGravacao?.(fn, payload, "gravado");
    } catch {
      /* o registro nunca atrapalha a gravação */
    }
    return r;
  } catch (e) {
    if (e instanceof PendenteOffline) {
      try {
        ouvinteGravacao?.(fn, payload, "na_fila");
      } catch {
        /* idem */
      }
    }
    throw e;
  } finally {
    invalidar();
    // comanda mudou: os outros aparelhos recarregam na hora
    if (fn.startsWith("comanda")) avisarAoVivo("comandas");
  }
}

interface Estado<T> {
  /** consulta (função + parâmetros), sem a versão */
  base: string;
  /** base + versão dos dados */
  chave: string;
  dados?: T;
  erro?: string;
}

/** Consulta com cache compartilhado entre componentes. `null` = não consultar. */
export function useConsulta<T>(fn: FuncaoRPC, payload: object | null = {}) {
  useSyncExternalStore(assinar, () => mudancas);
  const v = `${versao}.${versaoDaFuncao.get(fn) ?? 0}`;
  const parametros = payload === null ? null : JSON.stringify(payload);
  // com o usuário na chave, a troca de login não mostra dados do anterior
  const base = parametros === null ? "" : `${geracaoUsuario}|${fn}|${parametros}`;
  const chave = base ? `${v}|${base}` : "";
  const [estado, setEstado] = useState<Estado<T>>({ base: "", chave: "" });

  useEffect(() => {
    if (!chave || parametros === null) return;
    let vivo = true;
    let promessa = cache.get(chave) as Promise<T> | undefined;
    if (!promessa) {
      promessa = chamar<T>(fn, JSON.parse(parametros));
      cache.set(chave, promessa);
      promessa.catch(() => cache.delete(chave));
    }
    promessa.then(
      (dados) => vivo && setEstado({ base, chave, dados }),
      // falha ao RECARREGAR a mesma consulta (ex.: rede oscilou na conferência de 5 s das comandas):
      // guarda os dados anteriores junto com o erro, em vez de esvaziar a tela até a próxima conferência
      (e: Error) => vivo && setEstado((ant) => ({ base, chave, erro: e.message, dados: ant.base === base ? ant.dados : undefined })),
    );
    return () => {
      vivo = false;
    };
  }, [fn, base, chave, parametros]);

  const mesmaConsulta = estado.base === base;
  return {
    // enquanto recarrega a MESMA consulta, mantém os dados anteriores na tela
    dados: mesmaConsulta ? estado.dados : undefined,
    erro: estado.chave === chave ? estado.erro : undefined,
    carregando: !!chave && estado.chave !== chave,
  };
}

/** Recarrega tudo quando a aba volta a ficar visível. */
export function useRecarregarAoVoltar() {
  useEffect(() => {
    const aoMudar = () => {
      if (document.visibilityState === "visible") invalidar();
    };
    document.addEventListener("visibilitychange", aoMudar);
    return () => document.removeEventListener("visibilitychange", aoMudar);
  }, []);
}
