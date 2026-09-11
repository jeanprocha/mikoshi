/**
 * G.13 §8 fase 2 (docs/G13-PALCO-NO-USO-REAL.md §8) — "baixar o documento":
 * a parte que decide NOME de arquivo, sem tocar disco nem Electron. Função
 * PURA de propósito (mesmo espírito de `shared/documentos.ts`/
 * `arquivosVps.ts#caminhoVpsValido`): o nome que chega da VPS pode trazer
 * qualquer caractere que o shell remoto aceite — `:`/`?`/`"` são válidos lá,
 * inválidos num arquivo do Windows — e só texto entra, só texto sai aqui,
 * testável por `scripts/testar-documentos.mjs` sem `fs` nem `app.getPath`.
 *
 * `nomeSeguroNoWindows` é quem `main/index.ts` chama de verdade (o despacho
 * de `vps:baixar-documento`) — vira o `defaultPath` sugerido na janela
 * "salvar como" do Windows (`app.getPath('downloads')` + este nome). Depois
 * do G.13 §8 fase 2 (decisão do Jean revista: "os downloads precisam ter a
 * janela de 'salvar como'"), `nomeLivre` saiu desse fluxo — é o Jean quem
 * escolhe pasta e nome na janela agora — mas continua aqui, exportada e
 * testada, para quem precisar de novo de um fluxo sem janela (ex.: um
 * download automático). O único jeito deste módulo tocar o disco de verdade
 * é pela função `existe` que o chamador injeta, nunca um import direto.
 */
import { extname, join } from 'path'

/** `<>:"/\\|?*` — o conjunto (além de controle) que o NTFS recusa num nome de arquivo. */
const CARACTERES_PROIBIDOS = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])

/**
 * Tira `CARACTERES_PROIBIDOS` e qualquer caractere de controle (0x00–0x1F) —
 * caractere por caractere, não regex: um `[\\x00-\\x1F]` de verdade dispara o
 * `no-control-regex` do eslint (o padrão que ele existe para pegar — string
 * mal decodificada virando regex por acidente —, mas aqui é INTENCIONAL:
 * nome de arquivo da VPS pode trazer literalmente qualquer byte).
 */
function semCaracteresProibidos(nome: string): string {
  let resultado = ''
  for (const c of nome) {
    const codigo = c.codePointAt(0) ?? 0
    if (codigo <= 0x1f) continue
    if (CARACTERES_PROIBIDOS.has(c)) continue
    resultado += c
  }
  return resultado
}

/** Nomes reservados do Windows (sem diferenciar maiúsculas) — mesmo com extensão, `CON.txt` continua sendo `CON`. */
const RESERVADOS = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9'
])

/** Bem abaixo do teto de ~255 do NTFS — sobra espaço para o `pasta\` do Windows na frente e o ` (N)` que `nomeLivre` pode acrescentar depois. */
const LIMITE_NOME = 180

const NOME_PADRAO = 'documento'

/**
 * O nome de um arquivo da VPS → um nome que o Windows aceita gravar em
 * disco, nesta ordem (item "Nome do arquivo no Windows" do plano):
 * 1. tira `<>:"/\|?*` e caracteres de controle;
 * 2. tira ponto e espaço do FIM (o Windows também recusa isso);
 * 3. prefixa `_` se o nome sem extensão for reservado (CON, PRN, …, LPT9);
 * 4. limita a 180 caracteres preservando a extensão;
 * 5. `"documento"` se sobrar vazio em qualquer passo.
 *
 * Nunca lança — todo caminho de entrada, até string vazia, devolve um nome.
 */
export function nomeSeguroNoWindows(nomeOriginal: string): string {
  let nome = typeof nomeOriginal === 'string' ? semCaracteresProibidos(nomeOriginal) : ''
  nome = nome.replace(/[ .]+$/, '')
  if (!nome) return NOME_PADRAO

  const ext = extname(nome)
  let base = ext ? nome.slice(0, -ext.length) : nome
  if (!base) base = NOME_PADRAO
  if (RESERVADOS.has(base.toUpperCase())) base = `_${base}`

  let resultado = `${base}${ext}`
  if (resultado.length > LIMITE_NOME) {
    const espacoParaBase = Math.max(1, LIMITE_NOME - ext.length)
    resultado = `${base.slice(0, espacoParaBase)}${ext}`
  }
  return resultado
}

/**
 * O primeiro `<pasta>/<nome> (N).ext` livre — como um navegador nomeia um
 * download repetido: sem colisão, devolve `<pasta>/<nome>` direto; com
 * colisão, tenta ` (1)`, ` (2)`, … até achar um caminho onde `existe`
 * devolve `false`. `existe` é injetável (síncrona) de propósito — o teste
 * seco passa um `Set` em memória; só `main/index.ts` passa `existsSync` de
 * verdade.
 */
export function nomeLivre(
  pasta: string,
  nome: string,
  existe: (caminho: string) => boolean
): string {
  const original = join(pasta, nome)
  if (!existe(original)) return original

  const ext = extname(nome)
  const base = ext ? nome.slice(0, -ext.length) : nome
  for (let n = 1; ; n++) {
    const candidato = join(pasta, `${base} (${n})${ext}`)
    if (!existe(candidato)) return candidato
  }
}

/**
 * A regra que `vps:mostrar-download` usa (`main/index.ts`): só um `destino`
 * que o main já salvou NESTA sessão pode virar `shell.showItemInFolder` —
 * qualquer outro caminho (inventado, de uma sessão anterior, ou só um chute)
 * é recusado em silêncio. O `Set` mora no main (fecha e esvazia com o app);
 * esta função é só a REGRA, pura, para `testar-documentos.mjs` provar sem
 * IPC nem Electron.
 */
export function destinoPermitido(destino: string, destinosSalvos: ReadonlySet<string>): boolean {
  return typeof destino === 'string' && destino.length > 0 && destinosSalvos.has(destino)
}
