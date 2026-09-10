#!/usr/bin/env node
/**
 * TESTE SECO do migrador da persona (`scripts/persona.mjs`, 2026-09-10).
 *
 * Seco quer dizer: HOME falso (um diretório temporário, nunca `~/Mikoshi`
 * de verdade), nenhuma rede, nenhuma sessão de modelo. `scripts/persona.mjs`
 * exporta as funções puras (`compararComVivo`, `montarTextoComSecoesNovas`,
 * `diffPersona`, `aplicarPersona`, `formatarDiff`) exatamente para dar de
 * testar sem passar pelo CLI — mesma ideia de `testar-persona.mjs` importar
 * `src/main/persona.ts` bundlado em vez de rodar o processo inteiro.
 *
 * O que prova, em ordem (um bloco por item do pedido, Entrega 3):
 *
 *  1. Seção nova (a semente tem, o vivo não tem) é acrescentada.
 *  2. Seção que existe nos dois com texto diferente NUNCA é tocada.
 *  3. Seção idêntica não duplica.
 *  4. `--diff` (`diffPersona`) não altera nada: o arquivo vivo, byte a
 *     byte, antes e depois de chamar.
 *  5. O backup é criado ANTES da escrita (a cópia existe, com o conteúdo de
 *     antes, depois que `aplicarPersona` retorna).
 *  6. `--secao` aplica só a seção nomeada, nenhuma outra.
 *  7. Vivo vazio ou vivo ausente caem no comportamento de semeadura que já
 *     existia (`carregarPersona`).
 *
 * Rode com `npm run test:persona-migrador`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'

const {
  compararComVivo,
  montarTextoComSecoesNovas,
  diffPersona,
  aplicarPersona,
  formatarDiff,
  listarSecoes
} = await import(pathToFileURL(join(process.cwd(), 'scripts', 'persona.mjs')).href)

let falhou = 0
function verificar(nome, fn) {
  try {
    fn()
    console.log(`OK   - ${nome}`)
  } catch (err) {
    falhou++
    console.log(`ERRO - ${nome}`)
    console.log(`       ${err.message}`)
  }
}
function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem)
}

/** Uma semente pequena e fixa, para os testes não dependerem do texto real de ponte/persona.md. */
const SEMENTE = `# Persona de teste

## Como ela chama o Jean

Ela o chama de "Jean".

## Seção compartilhada

Texto da semente para a seção compartilhada.

## Seção nova da semente

Esta seção só existe na semente.
`

/** Monta um HOME falso com semente + (opcionalmente) vivo, devolve os diretórios. */
function montarAmbiente(vivoTexto) {
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-persona-migrador-'))
  const sementeDir = join(raiz, 'ponte')
  const vivoDir = join(raiz, 'home', 'Mikoshi')
  mkdirSync(sementeDir, { recursive: true })
  mkdirSync(vivoDir, { recursive: true })
  writeFileSync(join(sementeDir, 'persona.md'), SEMENTE, 'utf8')
  if (vivoTexto !== undefined) {
    writeFileSync(join(vivoDir, 'persona.md'), vivoTexto, 'utf8')
  }
  return { raiz, sementeDir, vivoDir }
}

function limpar(raiz) {
  rmSync(raiz, { recursive: true, force: true })
}

// --------------------------------------------------- 1. seção nova é acrescentada
{
  const VIVO = `## Como ela chama o Jean

Ela o chama de "chefia", editei eu mesmo.

## Seção compartilhada

Texto da semente para a seção compartilhada.
`
  const { raiz, sementeDir, vivoDir } = montarAmbiente(VIVO)
  try {
    verificar('seção nova (só na semente) é acrescentada ao vivo', () => {
      const resultado = aplicarPersona(vivoDir, sementeDir)
      assert(resultado.modo === 'aplicado', `modo inesperado: ${resultado.modo}`)
      assert(
        resultado.aplicadas.length === 1 && resultado.aplicadas[0] === 'Seção nova da semente',
        `aplicadas inesperado: ${JSON.stringify(resultado.aplicadas)}`
      )
      const textoFinal = readFileSync(join(vivoDir, 'persona.md'), 'utf8')
      assert(
        textoFinal.includes('## Seção nova da semente') &&
          textoFinal.includes('Esta seção só existe na semente.'),
        'a seção nova não apareceu no arquivo vivo'
      )
      assert(textoFinal.startsWith(VIVO), 'o texto original não é mais um prefixo do texto final')
    })
  } finally {
    limpar(raiz)
  }
}

// --------------------------------------- 2. seção existente com texto diferente não é tocada
{
  const VIVO = `## Como ela chama o Jean

Ela o chama de "chefia", editei eu mesmo.

## Seção compartilhada

Texto DIFERENTE, escrito pelo Jean por conta própria.
`
  const { raiz, sementeDir, vivoDir } = montarAmbiente(VIVO)
  try {
    verificar('compararComVivo marca seção divergente como "diferente"', () => {
      const sementeTexto = readFileSync(join(sementeDir, 'persona.md'), 'utf8')
      const comparacao = compararComVivo(sementeTexto, VIVO)
      const s = comparacao.find((c) => c.titulo === 'Seção compartilhada')
      assert(s?.status === 'diferente', `status inesperado: ${s?.status}`)
    })

    verificar('--aplicar nunca toca seção que existe nos dois com texto diferente', () => {
      const resultado = aplicarPersona(vivoDir, sementeDir)
      assert(resultado.modo === 'aplicado', `modo inesperado: ${resultado.modo}`)
      // Só a seção realmente nova entra — "Seção compartilhada" divergente fica de fora.
      assert(
        !resultado.aplicadas.includes('Seção compartilhada'),
        'a seção divergente foi tratada como aplicável'
      )
      const textoFinal = readFileSync(join(vivoDir, 'persona.md'), 'utf8')
      assert(
        textoFinal.includes('Texto DIFERENTE, escrito pelo Jean por conta própria.'),
        'o texto divergente do Jean sumiu'
      )
      assert(
        !textoFinal.includes('Texto da semente para a seção compartilhada.'),
        'o texto da semente vazou para dentro da seção divergente'
      )
      // A seção divergente aparece só UMA vez (não duplicou por baixo).
      const ocorrencias = textoFinal.split('## Seção compartilhada').length - 1
      assert(ocorrencias === 1, `"Seção compartilhada" apareceu ${ocorrencias} vez(es)`)
    })
  } finally {
    limpar(raiz)
  }
}

// -------------------------------------------------------- 3. seção idêntica não duplica
{
  const VIVO = `## Como ela chama o Jean

Ela o chama de "Jean".

## Seção compartilhada

Texto da semente para a seção compartilhada.

## Seção nova da semente

Esta seção só existe na semente.
`
  const { raiz, sementeDir, vivoDir } = montarAmbiente(VIVO)
  try {
    verificar('seção idêntica nos dois não duplica e não é "aplicada"', () => {
      const resultado = aplicarPersona(vivoDir, sementeDir)
      assert(resultado.modo === 'nada-a-fazer', `modo inesperado: ${resultado.modo} (esperava nada-a-fazer, já está tudo igual)`)
      const textoFinal = readFileSync(join(vivoDir, 'persona.md'), 'utf8')
      assert(textoFinal === VIVO, 'o arquivo vivo mudou mesmo sem nada de novo para aplicar')
      const ocorrencias = textoFinal.split('## Seção compartilhada').length - 1
      assert(ocorrencias === 1, `"Seção compartilhada" apareceu ${ocorrencias} vez(es)`)
    })
  } finally {
    limpar(raiz)
  }
}

// ---------------------------------------------- 4. --diff não altera nada (byte a byte)
{
  const VIVO = `## Como ela chama o Jean

Ela o chama de "chefia".

## Seção compartilhada

Texto DIFERENTE do Jean.
`
  const { raiz, sementeDir, vivoDir } = montarAmbiente(VIVO)
  try {
    verificar('diffPersona não escreve nada (arquivo idêntico antes e depois)', () => {
      const vivoPath = join(vivoDir, 'persona.md')
      const antes = readFileSync(vivoPath, 'utf8')
      const resultado = diffPersona(vivoDir, sementeDir)
      const depois = readFileSync(vivoPath, 'utf8')
      assert(antes === depois, 'o arquivo vivo mudou depois de um --diff')
      // E a formatação (que também só lê) não lança nem escreve nada.
      const texto = formatarDiff(resultado, vivoPath, join(sementeDir, 'persona.md'))
      assert(typeof texto === 'string' && texto.length > 0, 'formatarDiff não devolveu texto')
      assert(readFileSync(vivoPath, 'utf8') === antes, 'formatarDiff alterou o arquivo vivo')
      assert(texto.includes('Seção nova da semente'), 'o diff não menciona a seção nova')
      assert(texto.includes('diferente'), 'o diff não sinaliza a seção divergente')
    })
  } finally {
    limpar(raiz)
  }
}

// ------------------------------------------------- 5. backup criado antes de escrever
{
  const VIVO = `## Como ela chama o Jean

Ela o chama de "chefia".
`
  const { raiz, sementeDir, vivoDir } = montarAmbiente(VIVO)
  try {
    verificar('aplicarPersona faz backup do vivo antes de escrever', () => {
      const backupDir = join(vivoDir, 'backup')
      assert(!existsSync(backupDir), 'já existia uma pasta de backup antes do teste')

      const resultado = aplicarPersona(vivoDir, sementeDir)
      assert(resultado.modo === 'aplicado', `modo inesperado: ${resultado.modo}`)
      assert(existsSync(backupDir), 'a Lixeira não criou a pasta de backup')
      assert(resultado.backup && existsSync(resultado.backup), 'o caminho do backup não existe em disco')

      // A cópia guardada tem o CONTEÚDO DE ANTES da escrita, não o de depois.
      const conteudoBackup = readFileSync(resultado.backup, 'utf8')
      assert(conteudoBackup === VIVO, 'o backup não bate com o conteúdo de antes de aplicar')

      const indice = join(backupDir, 'index.jsonl')
      assert(existsSync(indice), 'a Lixeira não escreveu o índice do backup')
    })
  } finally {
    limpar(raiz)
  }
}

// -------------------------------------------------------- 6. --secao aplica só a nomeada
{
  const SEMENTE_DUAS_NOVAS = `# Persona de teste

## Como ela chama o Jean

Ela o chama de "Jean".

## Primeira seção nova

Conteúdo da primeira.

## Segunda seção nova

Conteúdo da segunda.
`
  const VIVO = `## Como ela chama o Jean

Ela o chama de "chefia".
`
  const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-persona-migrador-'))
  const sementeDir = join(raiz, 'ponte')
  const vivoDir = join(raiz, 'home', 'Mikoshi')
  mkdirSync(sementeDir, { recursive: true })
  mkdirSync(vivoDir, { recursive: true })
  writeFileSync(join(sementeDir, 'persona.md'), SEMENTE_DUAS_NOVAS, 'utf8')
  writeFileSync(join(vivoDir, 'persona.md'), VIVO, 'utf8')
  try {
    verificar('--secao aplica só a seção nomeada, nenhuma outra', () => {
      const resultado = aplicarPersona(vivoDir, sementeDir, 'Segunda seção nova')
      assert(resultado.modo === 'aplicado', `modo inesperado: ${resultado.modo}`)
      assert(
        resultado.aplicadas.length === 1 && resultado.aplicadas[0] === 'Segunda seção nova',
        `aplicadas inesperado: ${JSON.stringify(resultado.aplicadas)}`
      )
      const textoFinal = readFileSync(join(vivoDir, 'persona.md'), 'utf8')
      assert(textoFinal.includes('Conteúdo da segunda.'), 'a seção nomeada não foi aplicada')
      assert(!textoFinal.includes('Conteúdo da primeira.'), 'uma seção não nomeada foi aplicada também')
    })
  } finally {
    limpar(raiz)
  }
}

// ------------------------------------------ 7. vivo vazio/ausente cai na semeadura
{
  // 7a. vivo AUSENTE
  {
    const { raiz, sementeDir, vivoDir } = montarAmbiente(undefined)
    try {
      verificar('vivo ausente: aplicarPersona semeia (mesmo caminho de carregarPersona)', () => {
        assert(!existsSync(join(vivoDir, 'persona.md')), 'o vivo já existia, teste inválido')
        const resultado = aplicarPersona(vivoDir, sementeDir)
        assert(resultado.modo === 'semeadura', `modo inesperado: ${resultado.modo}`)
        const textoFinal = readFileSync(join(vivoDir, 'persona.md'), 'utf8')
        assert(textoFinal === SEMENTE, 'o vivo semeado não bate com a semente')
        // Semeadura não é "aplicar seção" — não deveria mexer em backup.
        assert(!existsSync(join(vivoDir, 'backup')), 'semeadura criou backup sem necessidade')
      })

      verificar('vivo ausente: diffPersona sinaliza semVivo, sem tentar comparar', () => {
        const outroVivoDir = join(raiz, 'home2', 'Mikoshi')
        mkdirSync(outroVivoDir, { recursive: true })
        const resultado = diffPersona(outroVivoDir, sementeDir)
        assert(resultado.semVivo === true, 'diffPersona não sinalizou vivo ausente')
        assert(!existsSync(join(outroVivoDir, 'persona.md')), 'diffPersona criou o arquivo vivo (deveria só ler)')
      })
    } finally {
      limpar(raiz)
    }
  }

  // 7b. vivo VAZIO
  {
    const { raiz, sementeDir, vivoDir } = montarAmbiente('   \n\n  ')
    try {
      verificar('vivo vazio (só espaço em branco): aplicarPersona semeia', () => {
        const vivoPath = join(vivoDir, 'persona.md')
        const antesEmDisco = readFileSync(vivoPath, 'utf8')
        const resultado = aplicarPersona(vivoDir, sementeDir)
        assert(resultado.modo === 'semeadura', `modo inesperado: ${resultado.modo}`)
        // O TEXTO devolvido (o que a Mikoshi usa para falar) é a semente —
        // mas `carregarPersona` NUNCA reescreve um vivo que já existe em
        // disco, nem quando ele está vazio (comentário de persona.ts: o
        // Jean pode ter esvaziado de propósito para "resetar", e o próximo
        // texto que ele escrever ali é que deve valer). O migrador reusa
        // esse comportamento tal como é — não força uma cópia por cima.
        assert(resultado.texto === SEMENTE, 'o texto devolvido não bate com a semente')
        assert(readFileSync(vivoPath, 'utf8') === antesEmDisco, 'o arquivo vazio em disco foi reescrito')
      })

      verificar('vivo vazio: diffPersona sinaliza vivoVazio', () => {
        const outroRaiz = mkdtempSync(join(tmpdir(), 'mikoshi-persona-migrador-'))
        const outroSementeDir = join(outroRaiz, 'ponte')
        const outroVivoDir = join(outroRaiz, 'home', 'Mikoshi')
        mkdirSync(outroSementeDir, { recursive: true })
        mkdirSync(outroVivoDir, { recursive: true })
        writeFileSync(join(outroSementeDir, 'persona.md'), SEMENTE, 'utf8')
        writeFileSync(join(outroVivoDir, 'persona.md'), '\n', 'utf8')
        try {
          const resultado = diffPersona(outroVivoDir, outroSementeDir)
          assert(resultado.vivoVazio === true, 'diffPersona não sinalizou vivo vazio')
        } finally {
          limpar(outroRaiz)
        }
      })
    } finally {
      limpar(raiz)
    }
  }
}

// --------------------------------------------- extra: montarTextoComSecoesNovas isolada
{
  verificar('montarTextoComSecoesNovas: novoTexto sempre começa com o vivo original (prefixo byte a byte)', () => {
    const vivo = 'texto do Jean sem newline no fim'
    const comparacao = [
      { titulo: 'X', status: 'nova', sementeCorpo: 'conteúdo X', vivoCorpo: '' },
      { titulo: 'Y', status: 'diferente', sementeCorpo: 'conteúdo Y semente', vivoCorpo: 'conteúdo Y vivo' }
    ]
    const { novoTexto, aplicadas } = montarTextoComSecoesNovas(vivo, comparacao)
    assert(novoTexto.startsWith(vivo), 'o texto original não é mais um prefixo')
    assert(aplicadas.length === 1 && aplicadas[0] === 'X', 'aplicou algo além da seção "nova"')
    assert(!novoTexto.includes('conteúdo Y semente'), 'a seção "diferente" foi aplicada por engano')
  })

  verificar('listarSecoes enumera as seções da semente na ordem do arquivo', () => {
    const secoes = listarSecoes(SEMENTE)
    assert(
      secoes.map((s) => s.titulo).join('|') ===
        ['Como ela chama o Jean', 'Seção compartilhada', 'Seção nova da semente'].join('|'),
      `ordem/títulos inesperados: ${JSON.stringify(secoes.map((s) => s.titulo))}`
    )
  })
}

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: migrador da persona íntegro')
process.exit(falhou ? 1 : 0)
