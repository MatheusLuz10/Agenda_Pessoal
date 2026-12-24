// PIX "COPIA E COLA" (BR Code estático, padrão EMV do Banco Central) para o
// pedido agendado do site (0112): leva a chave da loja, o valor exato e um
// identificador do pedido (DEUSEDE + número). O mesmo texto vira o QR Code.

export interface DadosPix {
  chave: string;
  nome: string;
  cidade: string;
  valor: number;
  /** identificador (só letras e números, até 25) */
  txid?: string;
}

/** Tira acento e o que o padrão não aceita; maiúsculas; corta no tamanho. */
export function textoPix(s: string, max: number): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max)
    .trim();
}

const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, "0")}${valor}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como pede o padrão. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function pixCopiaECola(d: DadosPix): string {
  const txid = (d.txid ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const conta = campo("00", "br.gov.bcb.pix") + campo("01", d.chave.trim());
  const corpo =
    campo("00", "01") +
    campo("26", conta) +
    campo("52", "0000") +
    campo("53", "986") +
    (d.valor > 0 ? campo("54", d.valor.toFixed(2)) : "") +
    campo("58", "BR") +
    campo("59", textoPix(d.nome, 25) || "LOJA") +
    campo("60", textoPix(d.cidade, 15) || "BRASIL") +
    campo("62", campo("05", txid)) +
    "6304";
  return corpo + crc16(corpo);
}
