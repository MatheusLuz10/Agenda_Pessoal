// MOTOBOY (0096): código do cadastro, situação e senha.
// O código tem 8 letras/números sem os parecidos (0/O, 1/I) e aparece
// como K7QM-2XPA. O banco aceita com ou sem traço, maiúsculo ou minúsculo.

export const ALFABETO_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const SENHA_MINIMA = 6;
export const SENHA_MAXIMA = 72;

/** Só as letras e números do código, em maiúsculas (até 8). */
export function limparCodigo(texto: string): string {
  return texto
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

/** Mostra o código como XXXX-XXXX (enquanto a pessoa digita também). */
export function formatarCodigo(texto: string): string {
  const c = limparCodigo(texto);
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export function codigoCompleto(texto: string): boolean {
  const c = limparCodigo(texto);
  return c.length === 8 && [...c].every((l) => ALFABETO_CODIGO.includes(l));
}

/** Erro da senha nova (ou null se está boa). */
export function erroSenhaNova(senha: string, repetida: string): string | null {
  if (senha.length < SENHA_MINIMA) return `A senha precisa ter pelo menos ${SENHA_MINIMA} letras ou números.`;
  if (senha.length > SENHA_MAXIMA) return `A senha pode ter até ${SENHA_MAXIMA} letras ou números.`;
  if (senha !== repetida) return "As duas senhas não são iguais.";
  return null;
}

export type SituacaoMotoboy = "esperando" | "aprovado" | "recusado" | "desativado";

export interface ConsultaMotoboy {
  nome: string;
  situacao: SituacaoMotoboy;
  tem_senha: boolean;
  tem_foto: boolean;
}

export const TEXTO_SITUACAO: Record<SituacaoMotoboy, { titulo: string; texto: string }> = {
  esperando: {
    titulo: "Esperando aprovação",
    texto: "A loja ainda vai olhar o seu cadastro. Volte aqui mais tarde com o mesmo código.",
  },
  aprovado: {
    titulo: "Aprovado!",
    texto: "Seu cadastro foi aprovado. Crie sua senha para entrar nas entregas.",
  },
  recusado: {
    titulo: "Cadastro não aprovado",
    texto: "A loja não aprovou o cadastro agora. Fale com a loja no WhatsApp se tiver dúvida.",
  },
  desativado: {
    titulo: "Acesso desativado",
    texto: "Seu acesso às entregas está desativado. Fale com a loja.",
  },
};

// ---------- cadastro repetido (0099): botão "Falar com o administrador"
/** WhatsApp da loja quando o site não tem um configurado. */
export const WHATSAPP_ADM_PADRAO = "93984133489";

export type MotivoRepetido = "telefone" | "nome";

/** Link do WhatsApp do administrador, com a mensagem pronta. */
export function linkFalarAdm(contato: string | null | undefined, motivo: MotivoRepetido | undefined, nome: string, telefone: string): string {
  const d = (contato ?? "").replace(/\D/g, "") || WHATSAPP_ADM_PADRAO;
  const numero = d.length <= 11 ? `55${d}` : d;
  const oque = motivo === "nome" ? "esse nome" : "esse WhatsApp";
  const texto =
    `Olá! Tentei me cadastrar como motoboy no site da DEU SEDE!, mas já existe cadastro com ${oque}.` +
    ` Nome: ${nome.trim().replace(/\s+/g, " ")}. WhatsApp: ${telefone.trim()}.`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

/** Aviso de app novo: link para o motoboy chamar o administrador. */
export const TEXTO_APP_NOVO = "App novo da Deu Sede! Se algo não funcionar, fale com o administrador pelo botão abaixo.";
export function linkAjudaAdm(nome?: string | null): string {
  const quem = nome?.trim() ? ` Sou ${nome.trim().split(/\s+/)[0]}, motoboy.` : " Sou motoboy.";
  const texto = `Olá!${quem} Algo no app da DEU SEDE! não funcionou:`;
  return `https://wa.me/55${WHATSAPP_ADM_PADRAO}?text=${encodeURIComponent(texto)}`;
}

/** 0118: aprovado que perdeu o código pede um novo à loja (para criar a senha). */
export function linkPedirCodigo(nome?: string | null): string {
  const quem = nome?.trim() ? `Sou ${nome.trim().split(/\s+/)[0]}, motoboy` : "Sou motoboy";
  const texto = `Olá! ${quem} aprovado na DEU SEDE!. Perdi o código do cadastro e preciso de um código novo para criar minha senha.`;
  return `https://wa.me/55${WHATSAPP_ADM_PADRAO}?text=${encodeURIComponent(texto)}`;
}
