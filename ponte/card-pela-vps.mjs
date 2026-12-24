#!/usr/bin/env node
// A LEITURA DO CARD DO AZURE PEDIDA POR UMA INSTÂNCIA DO EXECUTOR, RODADA NA VPS (21/12/2026).
//
// No fim da atividade (`concluir_atividade`) a plataforma lê o card na hora: a web local monta o retrato `.md` e baixa as imagens e anexos
// (`lerCardPelaWeb`, ponte/mcp-web.mjs). A atividade que roda numa instância do notebook não alcança a web nem os arquivos da VPS: ela pede
// pelo canal do ambiente (`ponte/ambiente-por-procuracao.mjs`, função `card`) e o EXECUTOR (que roda no notebook) manda o auxiliar dele na VPS (`executor/auxiliar-vps.mjs`, operação `card-ler`) rodar esta CLI. O molde é o da
// prova de tela (`ponte/tela-pela-vps.mjs`): a VPS produz os arquivos numa área de espera, o executor copia o CONTEÚDO para a instância e só
// então grava a resposta.
//
// Uso (UMA linha de JSON no fim do stdout; saída 0 se leu ou a web recusou, 1 se nem rodou, 2 se faltou argumento):
//   node card-pela-vps.mjs ler --projeto <apelido> --card <N> --saida <pasta absoluta>
// Grava `<saida>/<N>.md` (o retrato) e `<saida>/anexos/*` (as imagens e anexos do card). O retrato cita os anexos pelo caminho ABSOLUTO da VPS;
// aqui o prefixo da pasta de anexos vira o marcador `@PASTA_DO_CARD@/anexos`, e quem recebe põe o caminho real da pasta onde a cópia caiu.
// Também classifica os comentários do card (o registro de decisões do time, `decisoes-do-time.mjs`; falhar não impede a leitura) e grava
// `<saida>/<N>.decisoes.json`, que desce junto com o retrato: a PO da atividade abre sabendo o que o time decidiu ali (21/12/2026).
// 24/12/2026: e, só quando há, `<saida>/<N>.trabalhos.json` com os trabalhos rápidos DAQUELE card (o registro do projeto mora na casa da VPS; a
// instância não a tem). Falhar nisso nunca impede a leitura; a saída ganha `trabalhos: <quantos>` só quando desceu algum.
// Saída:
//   { ok: true, leitura: { card, titulo, lidoEm, comentarios, comentariosDeOutros, anexos, leitura }, documentacao: { ligada, emDia, rodando, pendentes } }
//   (sem `arquivo`: o caminho é da VPS; `documentacao` é o estado da passada de documentação do projeto, que a instância não alcança)
//   { ok: true, recusa: { codigo, mensagem } }    a web recusou (projeto sem Azure, card desconhecido, Azure fora, web fora do ar...)
//   { ok: false, saida: <motivo> }                nem rodou (argumento torto, retrato fora de `~/tasks/<apelido>`, falha de cópia)
// NENHUMA chave nem token sai no stdout nem no stderr (o stderr fica vazio).
//
// Este módulo é solto: só importa Node e vizinhos, e NÃO faz nada ao ser importado (o implantador o importa de verdade) — só quando executado direto.
import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { lerCardPelaWeb } from './mcp-web.mjs'
import { classificarEListarDecisoes, gravarDecisoesDoCard, gravarTrabalhosDoCard, lerEstadoDaDocumentacao, TETO_DA_CLASSIFICACAO_MS, trabalhosDoCardParaDescer } from './card-na-abertura.mjs'

/** O texto que ocupa o lugar da pasta de anexos da VPS dentro do retrato copiado (o mesmo que `ambiente-por-procuracao.mjs` troca de volta). */
export const MARCADOR_DA_PASTA_DO_CARD = '@PASTA_DO_CARD@'
const APELIDO_VALIDO = /^[a-z0-9][a-z0-9-]{0,40}$/
const CARD_VALIDO = /^[0-9]{3,9}$/
/** Os mesmos tetos que o auxiliar do executor aplica à volta da pasta: o que passa disso não vai (a conta se faz aqui e lá). */
const ARQUIVO_MAXIMO = 64 * 1024 * 1024
const TOTAL_MAXIMO = 200 * 1024 * 1024
const ARQUIVOS_MAXIMO = 2000
const RETRATO_MAXIMO = 4 * 1024 * 1024

/** Uma chave da conversa (64 letras hexadecimais) nunca sai, nem dentro de uma mensagem que a web devolveu. */
const semChave = (t) => String(t ?? '').replace(/\b[0-9a-f]{64}\b/gi, '***')
const curto = (t, n) => semChave(t).replace(/\s+/g, ' ').trim().slice(0, n)

const dentroDe = (pai, filho) => filho === pai || filho.startsWith(pai.endsWith(sep) ? pai : pai + sep)

/** O que a CLI gasta no total: o canal que a chama (`TIMEOUT_DO_CARD_MS`) mata aos 300 s, então a classificação só usa o que sobra de 270 s. */
const ORCAMENTO_DA_CLI_MS = 270_000

/**
 * Lê o card pela web, copia o retrato e os anexos para `saida`, classifica o card e devolve o objeto que a CLI imprime. Nunca lança.
 * `lerCard` (a web), `casa`, `classificar` (`null` = não classifica) e `estadoDaDocumentacao` só a suíte troca.
 */
export async function lerCardParaPasta({ apelido, card, saida, casa = homedir(), lerCard, classificar = classificarEListarDecisoes, estadoDaDocumentacao = lerEstadoDaDocumentacao }) {
  const inicio = Date.now()
  const nao = (motivo) => ({ ok: false, saida: curto(motivo, 400) })
  if (typeof apelido !== 'string' || !APELIDO_VALIDO.test(apelido)) return nao('o apelido do projeto é inválido')
  if (typeof card !== 'string' || !CARD_VALIDO.test(card)) return nao('o número do card tem de ter de 3 a 9 dígitos')
  if (typeof saida !== 'string' || !isAbsolute(saida) || resolve(saida) !== saida.replace(/\/+$/, '') || saida === '/') return nao('a pasta de saída precisa ser um caminho absoluto, sem ".." nem "."')

  const leitor = lerCard ?? lerCardPelaWeb({ casa })
  let r
  try {
    r = await leitor(apelido, Number(card))
  } catch (e) {
    // `lerCardPelaWeb` nunca lança; uma troca de teste ou um erro inesperado não derruba a CLI sem a linha de JSON.
    return nao(`a leitura do card falhou por dentro (${e instanceof Error ? e.message : String(e)})`)
  }
  if (!r || typeof r !== 'object') return nao('a leitura do card não devolveu um resultado')
  // A web recusou (ou não respondeu): o código e a mensagem chegam como a ponte da VPS os receberia, para o passo do fecho decidir igual nas duas pistas.
  if (r.ok !== true) {
    return { ok: true, recusa: { codigo: curto(r.codigo || 'erro-da-web', 80), mensagem: curto(r.mensagem || 'a web recusou a leitura do card sem dizer o motivo', 400) } }
  }

  // O retrato tem de morar em `~/tasks/<apelido>/`: o caminho vem da web, mas quem o lê aqui copia para fora da VPS, e link para fora não segue.
  let raizDasTasks
  let caminhoDoRetrato
  try {
    raizDasTasks = realpathSync(join(casa, 'tasks', apelido))
    if (typeof r.arquivo !== 'string' || !r.arquivo || !isAbsolute(r.arquivo)) throw new Error('sem caminho')
    caminhoDoRetrato = realpathSync(r.arquivo)
    if (!dentroDe(raizDasTasks, caminhoDoRetrato) || !statSync(caminhoDoRetrato).isFile()) throw new Error('fora')
  } catch {
    return nao('o retrato do card não está em tasks/<apelido> desta VPS')
  }

  let retrato
  try {
    if (statSync(caminhoDoRetrato).size > RETRATO_MAXIMO) return nao('o retrato do card passa de 4 MB')
    retrato = readFileSync(caminhoDoRetrato, 'utf8')
  } catch (e) {
    return nao(`não consegui ler o retrato do card (${e instanceof Error ? e.message : String(e)})`)
  }

  // Só os arquivos DESTE card, da pasta que a web escreve: resolvidos um a um (link ou arquivo que sai dela não é copiado).
  const pastaDosAnexos = join(casa, 'tasks', apelido, 'referencia-do-azure', 'anexos', card)
  const prefixos = new Set([resolve(pastaDosAnexos)])
  let anexosReais = null
  try {
    anexosReais = realpathSync(pastaDosAnexos)
    if (!dentroDe(raizDasTasks, anexosReais)) anexosReais = null
    else prefixos.add(anexosReais)
  } catch {
    // sem pasta de anexos: o card não tem imagem nem anexo baixado
  }

  try {
    mkdirSync(saida, { recursive: true, mode: 0o700 })
    // O resultado de uma leitura anterior na mesma pasta não pode passar por este.
    rmSync(join(saida, 'anexos'), { recursive: true, force: true })
    mkdirSync(join(saida, 'anexos'), { mode: 0o700 })
    let total = 0
    let n = 0
    if (anexosReais) {
      for (const e of readdirSync(anexosReais, { withFileTypes: true })) {
        // Nome de arquivo do servidor: simples (a web grava `[A-Za-z0-9._-]`) e nunca começando por ponto.
        if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,200}$/.test(e.name) || e.name.includes('..')) continue
        const origem = join(anexosReais, e.name)
        const st = lstatSync(origem)
        if (st.isSymbolicLink() || !st.isFile() || st.size > ARQUIVO_MAXIMO) continue
        if (!dentroDe(anexosReais, realpathSync(origem))) continue
        if (n + 1 > ARQUIVOS_MAXIMO || total + st.size > TOTAL_MAXIMO) break
        copyFileSync(origem, join(saida, 'anexos', e.name))
        total += st.size
        n++
      }
    }
    // O retrato cita o arquivo pelo caminho absoluto da VPS: o prefixo vira o marcador (com a `/` junto, para o card 123 não pegar o 1234).
    let texto = retrato
    for (const prefixo of [...prefixos].sort((a, b) => b.length - a.length)) texto = texto.split(`${prefixo}/`).join(`${MARCADOR_DA_PASTA_DO_CARD}/anexos/`)
    writeFileSync(join(saida, `${card}.md`), texto, { encoding: 'utf8', mode: 0o600 })
  } catch (e) {
    return nao(`não consegui copiar o card para a pasta de saída (${e instanceof Error ? e.message : String(e)})`)
  }

  // As decisões do time do card: o que o registro já tinha mais o que a classificação acrescenta agora. Nunca impede a leitura: sem o arquivo, a
  // PO abre dizendo que a lista não pôde ser feita, e a guarda do `aprovar_spec` não existe sem ele.
  if (classificar) {
    try {
      const teto = Math.min(TETO_DA_CLASSIFICACAO_MS, Math.max(15_000, ORCAMENTO_DA_CLI_MS - (Date.now() - inicio)))
      const c = await classificar({ home: casa, apelido, card, textoDoRetrato: retrato, tetoMs: teto })
      gravarDecisoesDoCard(saida, card, c.decisoes, { classificacao: c.classificacao })
    } catch {
      // sem o arquivo de decisões: o resto da leitura vale
    }
  }
  let trabalhos = 0
  try {
    trabalhos = gravarTrabalhosDoCard(saida, card, trabalhosDoCardParaDescer({ home: casa, apelido, card }))
  } catch {
    // sem o arquivo: a atividade abre como abria, sem os trabalhos do card
  }
  let documentacao = null
  try {
    documentacao = await estadoDaDocumentacao(casa, apelido)
  } catch {
    documentacao = null
  }

  const naoLidos = Array.isArray(r.anexos?.naoLidos) ? r.anexos.naoLidos.slice(0, 200).map((x) => ({ nome: curto(x?.nome, 200), motivo: curto(x?.motivo, 200) })) : []
  return {
    ok: true,
    leitura: {
      card: Number(r.card) || Number(card),
      titulo: curto(r.titulo, 500),
      lidoEm: curto(r.lidoEm, 60),
      comentarios: Number(r.comentarios) || 0,
      comentariosDeOutros: Number(r.comentariosDeOutros) || 0,
      anexos: { lidos: Number(r.anexos?.lidos) || 0, naoLidos },
      leitura: r.leitura === 'incompleta' ? 'incompleta' : 'completa'
    },
    ...(documentacao ? { documentacao } : {}),
    ...(trabalhos > 0 ? { trabalhos } : {})
  }
}

/** `--nome valor` de uma lista de argumentos; `null` quando algo sobra, falta ou repete. */
function argumentos(lista, nomes) {
  const achados = {}
  for (let i = 0; i < lista.length; i += 2) {
    const nome = lista[i]
    if (!nome?.startsWith('--') || !nomes.includes(nome.slice(2)) || achados[nome.slice(2)] !== undefined || lista[i + 1] === undefined) return null
    achados[nome.slice(2)] = lista[i + 1]
  }
  return nomes.every((n) => achados[n] !== undefined) ? achados : null
}

async function main() {
  // Esta é a VPS: `MIKOSHI_ACAO_BASE` herdado (de um shell de atividade) não pode desviar nada daqui.
  delete process.env.MIKOSHI_ACAO_BASE
  delete process.env.MIKOSHI_EXECUTOR
  const [, , subcomando, ...resto] = process.argv
  const a = subcomando === 'ler' ? argumentos(resto, ['projeto', 'card', 'saida']) : null
  let resultado
  let codigo = null
  // `MIKOSHI_CARD_CLASSIFICAR=nao` só existe para a suíte: sem ele a CLI chama o modelo de verdade (a chave do Claude Code da VPS).
  if (a) resultado = await lerCardParaPasta({ apelido: a.projeto, card: a.card, saida: a.saida, ...(process.env.MIKOSHI_CARD_CLASSIFICAR === 'nao' ? { classificar: null } : {}) })
  else {
    resultado = { ok: false, saida: 'uso: card-pela-vps.mjs ler --projeto <apelido> --card <N> --saida <pasta absoluta>' }
    codigo = 2
  }
  process.stdout.write(`${JSON.stringify(resultado)}\n`)
  process.exit(codigo ?? (resultado.ok ? 0 : 1))
}

// Só dispara a CLI quando o arquivo é executado diretamente: o implantador (e o teste) o importam e nada acontece.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
