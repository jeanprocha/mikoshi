#!/usr/bin/env node
// O PÓS-FECHAMENTO de uma atividade que rodou numa instância do executor (marco 2).
//
// Por que existe: dentro da instância a ponte não tem a VPS (tasks, régua, chat do projeto), e o que ela gravaria lá morreria com
// a instância. Então o documentador, quando vê `MIKOSHI_EXECUTOR`, deixa tudo na pasta da atividade (`pendencias.json`,
// `observacoes/licoes.md`, `observacoes/recado-ao-chat.md`). Quando a pasta chega à VPS (`<raiz>/backlog/<slug>`), o executor chama
// este comando UMA vez e ele faz, aqui, o que a ponte deixou de fazer:
//   1. as pendências (`pendencias.json`) viram sobras registradas, pela mesma regra e a mesma marca do documentador;
//   2. as lições (`observacoes/licoes.md`) entram na fila da régua (`<raiz>/regua/licoes/<apelido>.md`) sem repetir;
//   3. o recado ao projeto é entregue se o projeto tem chat (o mesmo código do documentador, com a mesma marca de entrega);
//   4. `observacoes/ia-em-conflito.md` (o executor a cria quando não consegue devolver um arquivo de documentação) vira UMA pendência;
//   5. nos projetos com a chave `documentacaoPorPassada`: a atividade entra na fila da PASSADA DE DOCUMENTAÇÃO e o corredor dela é disparado solto
//      (`ponte/passada-de-documentacao.mjs`); este passo só enfileira e volta na hora, porque o teto do pós-fechamento é de 180 s.
//   6) o registro de dificuldades: a varredura do projeto (`ponte/dificuldades.mjs varrer`) é solta num processo à parte, para toda atividade que
//      não é rodada de teste. Só registra aqui que disparou; o que ela grava (e se falha) nunca muda o resultado deste comando.
// Idempotente: cada passo tem a sua marca ou confere o que já existe, então rodar duas vezes não duplica nada. Nunca lança: o erro
// vira `{ ok: false, erro }` e a saída é diferente de zero. Imprime UMA linha JSON.
//
//   node pos-fechamento.mjs <slug> [--home <raiz>]

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SLUG_DE_ATIVIDADE } from './chave-da-sessao.mjs'
import { registrarSobras, tasksAtivas } from './tasks.mjs'

const lerJson = (caminho) => {
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}
const lerTexto = (caminho) => {
  try {
    return readFileSync(caminho, 'utf8')
  } catch {
    return ''
  }
}

/** Os arquivos em conflito, do texto que o executor deixou: um por linha (com ou sem marcador de lista); o resto vira o texto cru. */
export function arquivosEmConflito(texto) {
  const linhas = String(texto ?? '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(?:[-*]\s+|\d+[.)]\s+)/, '')
        .replace(/^`(.+)`$/, '$1')
        .trim()
    )
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('<!--'))
  return [...new Set(linhas)].slice(0, 30)
}

/**
 * `raiz` é a casa da plataforma (o `~` da VPS); `subirChat` e `agora` só o teste troca. Devolve o objeto do contrato; nunca lança.
 */
export async function posFechamento({ raiz, slug, subirChat, agora = () => new Date(), dispararPassada = null, dispararDificuldades = null }) {
  const saida = { ok: false, registradas: [], licoes: 0, recado: false }
  try {
    if (typeof slug !== 'string' || !SLUG_DE_ATIVIDADE.test(slug))
      return { ...saida, erro: `slug inválido: ${JSON.stringify(slug)}` }
    const pasta = join(raiz, 'backlog', slug)
    if (!existsSync(pasta)) return { ...saida, erro: `a pasta da atividade não está em ${pasta}` }
    const doc = await import(new URL('./documentador.mjs', import.meta.url).href)
    const ativ = lerJson(join(pasta, 'atividade.json')) ?? {}
    let cabecalho = null
    try {
      cabecalho = doc.lerParaDocumentar(lerTexto(join(pasta, 'observacoes', 'para-documentar.md')))
    } catch {
      /* sem o arquivo: vale o atividade.json e o slug */
    }
    const apelido = doc.apelidoDaAtividade({ ...ativ, ...(cabecalho ?? {}) }, slug)
    const erros = []

    // 1) sobras. Rodada de teste não mexe na memória de verdade do projeto (a mesma regra do recado do documentador).
    if (!ativ.teste) {
      const pendencias = doc.pendenciasDoArquivo(lerTexto(join(pasta, 'pendencias.json')))
      const r = doc.registrarSobrasDaPasta({
        home: raiz,
        pasta,
        apelido,
        slug,
        sobras: pendencias,
        agora
      })
      if (!r.ok) erros.push(`as pendências não foram registradas: ${r.erro}`)
      else saida.registradas.push(...r.ids)

      // 4) o conflito da documentação: UMA pendência, com a marca própria para a segunda rodada não criar outra.
      const emConflito = lerTexto(join(pasta, 'observacoes', 'ia-em-conflito.md'))
      const marcaDoConflito = join(pasta, 'observacoes', 'ia-em-conflito-registrado.json')
      if (emConflito.trim() && !existsSync(marcaDoConflito)) {
        const arquivos = arquivosEmConflito(emConflito)
        const titulo = String(ativ.titulo ?? cabecalho?.titulo ?? slug)
          .replace(/\s+/g, ' ')
          .trim()
        const sobra = {
          titulo: `Documentação em conflito na atividade "${titulo}"`.slice(0, 150),
          motivo:
            `O executor não conseguiu devolver estes arquivos de documentação à VPS porque mudaram aqui enquanto a atividade rodava: ${arquivos.join('; ')}. A versão da atividade está em observacoes/ia-em-conflito.md, na pasta dela (${pasta}). Resolve-se comparando as duas versões e gravando a que vale.`.slice(
              0,
              1500
            ),
          nivel: 'corrige'
        }
        // Fora do contrato das tasks a pendência não nasce (a mesma regra das sobras): o texto segue na pasta da atividade.
        if (tasksAtivas({ home: raiz, apelido })) {
          const r2 = registrarSobras({ home: raiz, apelido, slug, sobras: [sobra], agora: agora() })
          if (!r2.ok)
            erros.push(`o conflito da documentação não virou pendência: ${String(r2.erro)}`)
          else {
            const ids = (r2.criadas ?? []).map((c) => c.id)
            saida.registradas.push(...ids)
            mkdirSync(join(pasta, 'observacoes'), { recursive: true })
            writeFileSync(
              marcaDoConflito,
              `${JSON.stringify({ em: agora().toISOString(), ids })}\n`,
              'utf8'
            )
          }
        }
      }
    }

    // 2) lições: as linhas já vêm no formato da fila (`- AAAA-MM-DD · slug · repositório: texto`); só entram as que ainda não estão lá.
    const linhasDeLicao = lerTexto(join(pasta, 'observacoes', 'licoes.md'))
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.startsWith('- '))
    if (linhasDeLicao.length) {
      const pastaDaFila = join(raiz, 'regua', 'licoes')
      mkdirSync(pastaDaFila, { recursive: true })
      // O nome do arquivo sai da MESMA conta do documentador (`gravarLicoes`: só o cabeçalho e o slug, sem o `atividade.json`),
      // para a fila da régua do projeto ser uma só, vinda da ponte local ou do pós-fechamento.
      saida.licoes = doc.acrescentarLinhasNovas(
        join(pastaDaFila, `${doc.apelidoDaAtividade(cabecalho, slug)}.md`),
        linhasDeLicao
      )
    }

    // 3) recado ao projeto: o código do documentador, com `pastaDasConversas` explícita para nunca cair no `~` de outro usuário.
    const eventos = []
    const { entregarRecadoAoProjeto } = doc.iniciarDocumentador({
      home: raiz,
      emitir: (e) => eventos.push(e),
      pastaDasConversas: join(raiz, 'mikoshi-ponte', 'conversas'),
      agora,
      ...(subirChat ? { subirChat } : {}),
      rodarSessao: async () => {
        throw new Error('o pós-fechamento não roda sessão de documentação')
      }
    })
    entregarRecadoAoProjeto({ slug, pasta })
    const evento = eventos.find((e) => e.event === 'recado-ao-projeto')
    saida.recado = evento?.enfileirado === true
    // Sobras que o ramo "sem chat" do recado registrou (não deveriam sobrar aqui: o passo 1 já as registrou e deixou a marca).
    for (const id of evento?.pendenciasRegistradas ?? [])
      if (!saida.registradas.includes(id)) saida.registradas.push(id)

    // 5) a passada de documentação. A marca na pasta da atividade faz a segunda rodada não enfileirar de novo (e nunca disparar duas vezes).
    // Rodada de teste não documenta nada (a mesma regra do documentador de fundo).
    if (!ativ.teste) {
      try {
        const passada = await import(new URL('./passada-de-documentacao.mjs', import.meta.url).href)
        const marcaDaPassada = join(pasta, 'observacoes', 'passada-enfileirada.json')
        if (passada.documentacaoPorPassada(raiz, apelido, null) && !existsSync(marcaDaPassada)) {
          const disparar = dispararPassada ?? passada.enfileirarEDispararPassada
          const r = disparar({ home: raiz, apelido, slug, agora })
          saida.passada = { enfileirada: !!r?.enfileirado, disparou: !!r?.disparou }
          if (r?.ok === false) erros.push(`a passada de documentação não foi enfileirada: ${r.erro ?? '?'}`)
          else {
            mkdirSync(join(pasta, 'observacoes'), { recursive: true })
            writeFileSync(marcaDaPassada, `${JSON.stringify({ em: agora().toISOString(), enfileirada: !!r?.enfileirado, disparou: !!r?.disparou })}\n`, 'utf8')
          }
        }
      } catch (e) {
        erros.push(`a passada de documentação falhou ao enfileirar: ${String(e?.message || e).slice(0, 200)}`)
      }
    }

    // 6) o registro de dificuldades. Fora do `erros` de propósito: é rastro para entender a plataforma depois, e uma falha dele não pode fazer
    // o executor tratar o fechamento da atividade como falho. MIKOSHI_SEM_FUNDO=1 (as simulações e as suítes) desliga, como em todo fundo.
    if (!ativ.teste && (dispararDificuldades || process.env.MIKOSHI_SEM_FUNDO !== '1')) {
      try {
        const dif = await import(new URL('./dificuldades.mjs', import.meta.url).href)
        const r = (dispararDificuldades ?? dif.dispararVarredura)({ home: raiz, apelido, slug, agora })
        saida.dificuldades = { disparou: !!r?.disparou }
      } catch {
        saida.dificuldades = { disparou: false }
      }
    }

    return erros.length ? { ...saida, ok: false, erro: erros.join(' | ') } : { ...saida, ok: true }
  } catch (err) {
    return { ...saida, ok: false, erro: String(err?.message || err).slice(0, 400) }
  }
}

function argumentos(argv) {
  const o = { slug: undefined, raiz: process.env.MIKOSHI_HOME || homedir() }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--home') o.raiz = argv[++i]
    else if (!a.startsWith('--') && o.slug === undefined) o.slug = a
    else return { erro: `argumento desconhecido: ${a}` }
  }
  if (typeof o.slug !== 'string' || !o.slug) return { erro: 'diga o nome (slug) da atividade' }
  if (typeof o.raiz !== 'string' || !o.raiz) return { erro: '--home: falta a pasta' }
  return o
}

// Só roda quando é o arquivo executado: importado (pela suíte e pelo implantador, que importa todo .mjs que mudou) não faz nada.
let rodandoDireto = false
try {
  rodandoDireto =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  // sem argv[1] ou caminho inexistente: é importação
}
if (rodandoDireto) {
  const o = argumentos(process.argv.slice(2))
  const r = o.erro
    ? { ok: false, registradas: [], licoes: 0, recado: false, erro: o.erro }
    : await posFechamento({ raiz: o.raiz, slug: o.slug })
  console.log(JSON.stringify(r))
  process.exit(r.ok ? 0 : 1)
}
