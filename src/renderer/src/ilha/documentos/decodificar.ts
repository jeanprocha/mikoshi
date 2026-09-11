/**
 * Decodificação de base64 (item 6 do plano, §8): `atob` → `Uint8Array` para
 * quem precisa dos bytes crus (imagem, pdf, docx); `TextDecoder('utf-8')` por
 * cima disso para quem precisa de texto (markdown, código, json, csv, html).
 * Função pura, sem nada de React — usada por todo visualizador de
 * `documentos/visualizadores/`.
 */

export function base64ParaBytes(base64: string): Uint8Array {
  const binario = atob(base64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

export function base64ParaTexto(base64: string): string {
  return new TextDecoder('utf-8').decode(base64ParaBytes(base64))
}
