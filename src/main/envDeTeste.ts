/**
 * O `.env` de TESTE do repositório, gerado pela PLATAFORMA — nunca por um agente.
 *
 * Decisão do Jean (2026-10-25): a suíte da Api da REIN (Laravel) rodava sem `.env` e "passava" com ~1.240 avisos em 1.273
 * testes; os erros reais se perdiam no meio deles. Os agentes não podem criar `.env` (o piso do envelope barra qualquer
 * arquivo desse nome, e está certo: é onde mora segredo). Então quem cria é o código da Mikoshi, ao iniciar/assumir a
 * atividade, a partir do que o PROJETO declara no `ambientes.json` (`envDeTeste`: o arquivo base versionado e os valores a
 * sobrescrever). Sem segredo nenhum: o base é o `.env.example` do repositório e os valores são de teste.
 *
 * Regras (cada uma tem teste em scripts/testar-env-de-teste.mjs):
 *  - só cria se `.env` NÃO existe — o do Jean, ou um já gerado, nunca é tocado (a criação é `wx`, atômica);
 *  - confere que `.env` está IGNORADO pelo git do repositório antes de criar: um `.env` que o git enxerga seria commitado
 *    por um `git add -A` de fase. Se não está, não cria e avisa;
 *  - o conteúdo nunca vai para log, evento nem mensagem — só "gerado .env de teste em <repo>";
 *  - permissão 600;
 *  - `APP_KEY` vazio no base ganha `base64:<32 bytes aleatórios>` (o formato do Laravel).
 *
 * Puro de Electron e do SDK: roda no bundle da Arquiteta, na VPS.
 */
import { randomBytes } from 'crypto'
import { closeSync, constants, lstatSync, openSync, readFileSync, rmSync, writeSync } from 'fs'
import { isAbsolute, relative, resolve } from 'path'
import { spawnSync } from 'child_process'
import { lerAmbientes, type Ambiente } from './ambientes'

/** O base é um `.env.example`: poucos KB. Passou disto, não é o arquivo que a gente espera. */
const LIMITE_DO_BASE_BYTES = 256 * 1024

export type ResultadoDoEnvDeTeste =
  | { resultado: 'gerado'; linha: string }
  | { resultado: 'ja-existe' }
  | { resultado: 'aviso'; linha: string }

/** O texto do `.env` a partir do base: valores aplicados no lugar (ou ao fim) e `APP_KEY` vazio preenchido. Puro, para testar sem disco. */
export function montarEnvDeTeste(base: string, valores: Record<string, string> = {}, gerarChave: () => string = chaveDoLaravel): string {
  const linhas = base.split(/\r?\n/)
  if (linhas.length && linhas[linhas.length - 1] === '') linhas.pop()
  const aplicados = new Set<string>()
  const saida = linhas.map((linha) => {
    const m = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(linha)
    if (!m) return linha
    const chave = m[2]
    if (Object.prototype.hasOwnProperty.call(valores, chave)) {
      aplicados.add(chave)
      return `${chave}=${formatarValor(valores[chave])}`
    }
    // Só o APP_KEY VAZIO ganha chave: um que o base já traga preenchido é decisão do base.
    if (chave === 'APP_KEY' && /^\s*(?:""|'')?\s*$/.test(m[3])) return `APP_KEY=${gerarChave()}`
    return linha
  })
  for (const [chave, valor] of Object.entries(valores)) {
    if (!aplicados.has(chave)) saida.push(`${chave}=${formatarValor(valor)}`)
  }
  return `${saida.join('\n')}\n`
}

/** O formato de chave do Laravel (`php artisan key:generate`): `base64:` + 32 bytes. */
function chaveDoLaravel(): string {
  return `base64:${randomBytes(32).toString('base64')}`
}

/** Valor simples vai cru; o resto entre aspas simples (sem interpolação nem escape no dotenv) ou, se tiver aspa simples, entre duplas escapadas. */
function formatarValor(valor: string): string {
  if (/^[A-Za-z0-9_./:@+,=%-]*$/.test(valor)) return valor
  if (!valor.includes("'")) return `'${valor}'`
  return `"${valor.replace(/(["\\$])/g, '\\$1')}"`
}

function existe(caminho: string): boolean {
  try {
    lstatSync(caminho)
    return true
  } catch {
    return false
  }
}

/** `.env` está ignorado pelo git deste repositório? (`git check-ignore`: 0 = ignorado, 1 = visível, 128 = não é repositório.) */
function envIgnoradoPeloGit(pasta: string): boolean {
  const r = spawnSync('git', ['-C', pasta, 'check-ignore', '-q', '.env'], { stdio: 'ignore', timeout: 15_000 })
  return r.status === 0
}

/**
 * Gera `<pasta>/.env` a partir do `envDeTeste` do ambiente. Não lança: o que não deu vira `aviso` (o `.env` ausente é o estado
 * de antes, não pode derrubar o início da atividade).
 */
export function gerarEnvDeTeste(pasta: string, nome: string, spec: NonNullable<Ambiente['envDeTeste']>): ResultadoDoEnvDeTeste {
  const aviso = (motivo: string): ResultadoDoEnvDeTeste => ({
    resultado: 'aviso',
    linha: `⚠ ${nome}: não gerei o .env de teste — ${motivo}; os testes rodam sem ele (com avisos que escondem erro real)`
  })
  const destino = resolve(pasta, '.env')
  if (existe(destino)) return { resultado: 'ja-existe' }

  if (!envIgnoradoPeloGit(pasta)) {
    return aviso('o `.env` não está ignorado pelo git deste repositório (ou a pasta não é um repositório); criar um `.env` visível ao git arriscaria ele ser commitado')
  }

  // O base é um arquivo do repositório: caminho relativo, dentro da pasta e arquivo comum (nada de link para fora).
  const caminhoDoBase = resolve(pasta, spec.base)
  const rel = relative(resolve(pasta), caminhoDoBase)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || isAbsolute(spec.base)) return aviso(`o base \`${spec.base}\` precisa ser um arquivo dentro do repositório`)
  let texto: string
  try {
    const st = lstatSync(caminhoDoBase)
    if (!st.isFile()) return aviso(`o base \`${spec.base}\` não é um arquivo comum`)
    if (st.size > LIMITE_DO_BASE_BYTES) return aviso(`o base \`${spec.base}\` é grande demais para um .env.example`)
    texto = readFileSync(caminhoDoBase, 'utf8')
  } catch {
    return aviso(`o base \`${spec.base}\` não existe no repositório`)
  }

  try {
    // `wx` é a garantia do "nunca sobrescreve": se alguém criou o `.env` entre a checagem e aqui, a abertura falha em vez de pisar nele.
    const fd = openSync(destino, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600)
    try {
      writeSync(fd, montarEnvDeTeste(texto, spec.valores))
    } catch (err) {
      // Escrita pela metade: apaga o que acabou de criar, para a próxima tentativa não achar um `.env` truncado e dar como pronto.
      closeSync(fd)
      rmSync(destino, { force: true })
      throw err
    }
    closeSync(fd)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') return { resultado: 'ja-existe' }
    // A mensagem do fs só traz caminho e código, nunca conteúdo.
    return aviso(`não consegui gravar o arquivo (${(err as NodeJS.ErrnoException)?.code ?? 'erro de escrita'})`)
  }
  return { resultado: 'gerado', linha: `gerado .env de teste em ${nome}` }
}

/**
 * O ponto de chamada da plataforma (início/assumir da atividade, depois de os clones serem atualizados): para cada repositório
 * do projeto que declara `envDeTeste` no `ambientes.json`, gera o `.env` se ainda não existe. Devolve as linhas para o aviso de
 * clones da atividade (só `gerado` e `aviso`; `.env` que já existia é silêncio). `ambiente` é o da atividade, quando há; sem
 * ele vale o primeiro ambiente do arquivo que declara `envDeTeste` (mesma régua dos comandos de teste, que são do projeto).
 * Repositório sem `ambientes.json` ou sem o campo: nada a fazer, nada a avisar.
 */
export function prepararEnvDeTesteDosClones(alvos: ReadonlyArray<{ nome: string; pasta: string }>, ambiente?: string): string[] {
  const linhas: string[] = []
  for (const { nome, pasta } of alvos) {
    let spec: Ambiente['envDeTeste']
    try {
      const ambientes = lerAmbientes(pasta)
      spec = (ambiente ? ambientes[ambiente]?.envDeTeste : undefined) ?? Object.values(ambientes).find((a) => a.envDeTeste)?.envDeTeste
    } catch {
      continue
    }
    if (!spec) continue
    const r = gerarEnvDeTeste(pasta, nome, spec)
    if (r.resultado !== 'ja-existe') linhas.push(r.linha)
  }
  return linhas
}
