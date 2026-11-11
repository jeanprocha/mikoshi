#!/usr/bin/env node
/**
 * TESTE SECO das preferências CONVERSA (G.14 onda 3, docs/G14-AUDITORIA.md
 * §11; docs/G14-REVISAO-DO-FRONTEND.md §2 item 7) e, desde G.19
 * (docs/G19-ASSUNTOS.md §2.7), dos três números de ASSUNTOS — tudo em
 * `src/main/preferencias.ts`. Só a lógica PURA (leitura/escrita de
 * `~/Mikoshi/preferencias.json` numa pasta TEMPORÁRIA, nunca a de verdade, e
 * a precedência das env vars), sem subir o Electron — isso fica para o Jean
 * testar no app, ver o roteiro no fim de docs/G14-REVISAO-DO-FRONTEND.md.
 *
 * O que prova, em ordem:
 *  1. Arquivo ausente → `PreferenciasService.atual()` devolve o padrão
 *     (`versao: 2`, os três de assuntos, e `modelo/especulacao/backchannel`
 *     de sempre).
 *  2. `definir()` grava no disco — uma instância NOVA, apontando para o
 *     MESMO caminho, lê o que a primeira gravou (não é só cache em memória).
 *  3. `definir()` parcial: só o campo passado muda; os outros ficam como
 *     estavam (mesmo depois de várias chamadas em sequência) — inclusive os
 *     três de assuntos.
 *  4. Arquivo corrompido (JSON quebrado) → cai no padrão inteiro, sem lançar.
 *  5. Arquivo com um campo de tipo errado → só AQUELE campo cai no padrão;
 *     os vizinhos válidos são preservados (migração campo a campo, não
 *     tudo-ou-nada).
 *  6. Arquivo com `versao` diferente de 2, mas campos válidos → os campos
 *     válidos são aproveitados mesmo assim (migração é por CAMPO, não trava
 *     no número da versão — decisão registrada no comentário de `migrar()`).
 *  6b. Migração de verdade v1 → v2: um arquivo de versão 1 (sem os três
 *      campos de assuntos) preserva modelo/especulacao/backchannel e ganha
 *      os três novos no padrão.
 *  6c. Faixas dos três números de assuntos (1–5, 2–120, 1–60): dentro da
 *      faixa é preservado, fora cai no padrão daquele campo, fração trunca.
 *  7. Precedência das env vars: `MIKOSHI_MODEL`/`MIKOSHI_ESPECULACAO`/
 *     `MIKOSHI_BACKCHANNEL` definidas vencem a preferência gravada;
 *     ausentes, a preferência gravada vale; `camposTravadosPorEnv()` bate
 *     com o que está de fato definido no ambiente.
 *
 * Rode com `npm run test:preferencias`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBuild = mkdtempSync(join(DIST_TESTE, 'preferencias-'))

function bundlar(entrada, nome) {
  const outfile = join(dirBuild, `${nome}.mjs`)
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    // `fs`/`node:fs` continuam nativos — só o módulo em si é bundlado.
    external: ['node:fs', 'fs', ...EXTERNOS_DE_TESTE],
    outfile,
    logLevel: 'error'
  })
  return outfile
}

const { PreferenciasService, camposTravadosPorEnv, modeloEfetivo, especulacaoEfetiva, backchannelEfetivo } =
  await import(pathToFileURL(bundlar('src/main/preferencias.ts', 'preferencias')).href)

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}

// Pasta TEMPORÁRIA para o arquivo real — nunca `~/Mikoshi` de verdade.
const dirDados = mkdtempSync(join(DIST_TESTE, 'dados-'))
const caminho = join(dirDados, 'preferencias.json')

const PADRAO = {
  versao: 2,
  assuntosAbertosMax: 3,
  assuntoOciosoMin: 10,
  assuntosRecentesDias: 7,
  modelo: 'auto',
  especulacao: true,
  backchannel: true,
  atalhoCtrlEspaco: 'comandos',
  arquitetaNoChat: 'marcos'
}

console.log('\n1. arquivo ausente → padrão')
{
  const svc = new PreferenciasService(caminho)
  ok(JSON.stringify(svc.atual()) === JSON.stringify(PADRAO), 'atual() devolve o padrão inteiro')
  ok(!existsSync(caminho), 'ler não cria o arquivo sozinho')
}

console.log('\n2. definir() grava — uma instância NOVA lê o que a primeira gravou')
{
  const svc1 = new PreferenciasService(caminho)
  const resultado = svc1.definir({ modelo: 'opus' })
  ok(resultado.modelo === 'opus', 'definir() devolve o novo estado')
  ok(existsSync(caminho), 'o arquivo foi criado')
  const bruto = JSON.parse(readFileSync(caminho, 'utf8'))
  ok(bruto.modelo === 'opus' && bruto.versao === 2, 'o JSON gravado tem o campo certo e versao:2')

  const svc2 = new PreferenciasService(caminho)
  ok(svc2.atual().modelo === 'opus', 'uma instância nova, mesmo caminho, lê "opus" do disco')
  ok(svc2.atual().especulacao === true, 'os campos não tocados continuam no padrão')
  ok(svc2.atual().assuntosAbertosMax === 3, 'assuntosAbertosMax não tocado continua no padrão (3)')
}

console.log('\n3. definir() parcial — só o campo passado muda')
{
  const svc = new PreferenciasService(caminho)
  svc.definir({ modelo: 'sonnet' })
  svc.definir({ especulacao: false })
  const atual = svc.atual()
  ok(atual.modelo === 'sonnet', 'modelo da chamada anterior sobrevive')
  ok(atual.especulacao === false, 'especulacao muda com a chamada parcial')
  ok(atual.backchannel === true, 'backchannel, nunca tocado, continua no padrão')

  svc.definir({ backchannel: false })
  const final = svc.atual()
  ok(
    final.modelo === 'sonnet' && final.especulacao === false && final.backchannel === false,
    'as três chamadas parciais em sequência não se apagam umas às outras'
  )

  svc.definir({ assuntosAbertosMax: 5 })
  svc.definir({ assuntoOciosoMin: 20 })
  const comAssuntos = svc.atual()
  ok(
    comAssuntos.assuntosAbertosMax === 5 && comAssuntos.assuntoOciosoMin === 20 && comAssuntos.assuntosRecentesDias === 7,
    'os três de assuntos aceitam set parcial cada um, sem apagar os vizinhos'
  )
  ok(
    comAssuntos.modelo === 'sonnet' && comAssuntos.especulacao === false && comAssuntos.backchannel === false,
    'e não apagam o que já estava definido nos campos de CONVERSA'
  )
}

console.log('\n4. JSON quebrado → padrão inteiro, sem lançar')
{
  writeFileSync(caminho, '{modelo: "opus" — isto não é JSON', 'utf8')
  let lancou = false
  let svc
  try {
    svc = new PreferenciasService(caminho)
  } catch {
    lancou = true
  }
  ok(!lancou, 'o construtor não lança com JSON quebrado')
  ok(JSON.stringify(svc?.atual()) === JSON.stringify(PADRAO), 'atual() volta ao padrão inteiro')
}

console.log('\n5. um campo de tipo errado cai no padrão DAQUELE campo, só')
{
  writeFileSync(
    caminho,
    JSON.stringify({
      versao: 2,
      assuntosAbertosMax: 4,
      assuntoOciosoMin: '10',
      assuntosRecentesDias: 14,
      modelo: 'haiku',
      especulacao: 'sim',
      backchannel: false
    }),
    'utf8'
  )
  const svc = new PreferenciasService(caminho)
  const atual = svc.atual()
  ok(atual.modelo === 'haiku', 'modelo (válido) é preservado')
  ok(atual.especulacao === true, 'especulacao (string, tipo errado) cai no padrão (true)')
  ok(atual.backchannel === false, 'backchannel (válido) é preservado')
  ok(atual.assuntosAbertosMax === 4, 'assuntosAbertosMax (válido) é preservado')
  ok(atual.assuntoOciosoMin === 10, 'assuntoOciosoMin (string, tipo errado) cai no padrão (10)')
  ok(atual.assuntosRecentesDias === 14, 'assuntosRecentesDias (válido) é preservado')
}

console.log('\n6. valor de modelo desconhecido cai no padrão; versao diferente não trava a migração')
{
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 7, modelo: 'gpt-5', especulacao: false, backchannel: true }),
    'utf8'
  )
  const svc = new PreferenciasService(caminho)
  const atual = svc.atual()
  ok(atual.versao === 2, 'a versão gravada de volta é sempre 2 (a única que este app entende)')
  ok(atual.modelo === 'auto', '"gpt-5" não é um ModeloPreferido válido — cai em "auto"')
  ok(atual.especulacao === false, 'especulacao (válida) é aproveitada mesmo com versao:7 no arquivo')
  ok(atual.backchannel === true, 'backchannel (válido) idem — migração é por campo, não por versão')
  ok(
    atual.assuntosAbertosMax === 3 && atual.assuntoOciosoMin === 10 && atual.assuntosRecentesDias === 7,
    'sem os três campos de assuntos no arquivo antigo: caem todos no padrão'
  )
}

console.log('\n6b. migração de verdade v1 → v2: preserva modelo/especulacao/backchannel, ganha os três novos no padrão')
{
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 1, modelo: 'opus', especulacao: false, backchannel: false }),
    'utf8'
  )
  const svc = new PreferenciasService(caminho)
  const atual = svc.atual()
  ok(atual.versao === 2, 'versão migrada para 2')
  ok(
    atual.modelo === 'opus' && atual.especulacao === false && atual.backchannel === false,
    'os três campos de v1 são preservados intactos'
  )
  ok(
    atual.assuntosAbertosMax === 3 && atual.assuntoOciosoMin === 10 && atual.assuntosRecentesDias === 7,
    'os três novos de assuntos nascem no padrão'
  )
}

console.log('\n6c. faixas dos três números de assuntos (1–5, 2–120, 1–60)')
{
  writeFileSync(
    caminho,
    JSON.stringify({
      versao: 2,
      assuntosAbertosMax: 0,
      assuntoOciosoMin: 121,
      assuntosRecentesDias: 61,
      modelo: 'auto',
      especulacao: true,
      backchannel: true
    }),
    'utf8'
  )
  let atual = new PreferenciasService(caminho).atual()
  ok(atual.assuntosAbertosMax === 3, 'assuntosAbertosMax=0 (abaixo de 1): cai no padrão')
  ok(atual.assuntoOciosoMin === 10, 'assuntoOciosoMin=121 (acima de 120): cai no padrão')
  ok(atual.assuntosRecentesDias === 7, 'assuntosRecentesDias=61 (acima de 60): cai no padrão')

  writeFileSync(
    caminho,
    JSON.stringify({
      versao: 2,
      assuntosAbertosMax: 5,
      assuntoOciosoMin: 2,
      assuntosRecentesDias: 1,
      modelo: 'auto',
      especulacao: true,
      backchannel: true
    }),
    'utf8'
  )
  atual = new PreferenciasService(caminho).atual()
  ok(atual.assuntosAbertosMax === 5, 'assuntosAbertosMax=5 (limite de cima): preservado')
  ok(atual.assuntoOciosoMin === 2, 'assuntoOciosoMin=2 (limite de baixo): preservado')
  ok(atual.assuntosRecentesDias === 1, 'assuntosRecentesDias=1 (limite de baixo): preservado')

  const svcFracao = new PreferenciasService(caminho)
  svcFracao.definir({ assuntosAbertosMax: 3.9 })
  ok(svcFracao.atual().assuntosAbertosMax === 3, 'fração trunca (3.9 → 3), não arredonda')
}

console.log('\n7. sem env, a preferência gravada é a que vale')
{
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 1, modelo: 'haiku', especulacao: false, backchannel: false }),
    'utf8'
  )
  const svc = new PreferenciasService(caminho)
  ok(
    modeloEfetivo(svc.atual()) === 'claude-haiku-4-5',
    'modelo "haiku" gravado, sem env → modeloEfetivo() resolve o nome do modelo de verdade'
  )
}

console.log('\n8. precedência das env vars')
{
  // Recomeça do zero para não herdar o "haiku" do bloco 7 anterior.
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 1, modelo: 'auto', especulacao: false, backchannel: false }),
    'utf8'
  )
  const svc = new PreferenciasService(caminho)

  ok(modeloEfetivo(svc.atual()) === null, 'sem env e "auto": modeloEfetivo() é null (o roteador decide)')
  ok(especulacaoEfetiva(svc.atual()) === false, 'sem env: especulacaoEfetiva() lê a preferência gravada (false)')
  ok(backchannelEfetivo(svc.atual()) === false, 'sem env: backchannelEfetivo() lê a preferência gravada (false)')

  const antes = {
    MIKOSHI_MODEL: process.env.MIKOSHI_MODEL,
    MIKOSHI_ESPECULACAO: process.env.MIKOSHI_ESPECULACAO,
    MIKOSHI_BACKCHANNEL: process.env.MIKOSHI_BACKCHANNEL
  }
  try {
    process.env.MIKOSHI_MODEL = 'claude-opus-5'
    process.env.MIKOSHI_ESPECULACAO = '1'
    process.env.MIKOSHI_BACKCHANNEL = '1'

    ok(
      modeloEfetivo(svc.atual()) === 'claude-opus-5',
      'MIKOSHI_MODEL definida vence a preferência gravada ("auto")'
    )
    ok(
      especulacaoEfetiva(svc.atual()) === true,
      'MIKOSHI_ESPECULACAO=1 vence a preferência gravada (false)'
    )
    ok(
      backchannelEfetivo(svc.atual()) === true,
      'MIKOSHI_BACKCHANNEL=1 vence a preferência gravada (false)'
    )

    const travados = camposTravadosPorEnv()
    ok(
      travados.modelo && travados.especulacao && travados.backchannel,
      'camposTravadosPorEnv() marca os três como travados'
    )

    process.env.MIKOSHI_ESPECULACAO = '0'
    ok(especulacaoEfetiva(svc.atual()) === false, 'MIKOSHI_ESPECULACAO=0 desliga, mesmo != a preferência')
  } finally {
    // Devolve o ambiente exatamente como estava — outro teste seco rodando
    // no mesmo processo (ou logo depois, no mesmo `npm run`) não pode herdar
    // uma env var que este arquivo setou de propósito.
    for (const [chave, valor] of Object.entries(antes)) {
      if (valor === undefined) delete process.env[chave]
      else process.env[chave] = valor
    }
  }

  const travadosLimpos = camposTravadosPorEnv()
  ok(
    !travadosLimpos.modelo && !travadosLimpos.especulacao && !travadosLimpos.backchannel,
    'sem nenhuma das três env vars, camposTravadosPorEnv() devolve os três livres'
  )
}

console.log('\n9. atalhoCtrlEspaco (G.20 §4 — Decisão do Jean, docs/G20-AJUSTES-DE-INTERFACE.md §4)')
{
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 1, modelo: 'auto', especulacao: true, backchannel: true }),
    'utf8'
  )
  const semCampo = new PreferenciasService(caminho).atual()
  ok(semCampo.atalhoCtrlEspaco === 'comandos', 'arquivo de antes deste campo (ausente): cai em "comandos", o padrão')

  const svc = new PreferenciasService(caminho)
  svc.definir({ atalhoCtrlEspaco: 'falar' })
  ok(svc.atual().atalhoCtrlEspaco === 'falar', 'definir() aceita "falar" no set parcial')
  ok(svc.atual().modelo === 'auto', 'definir() parcial de atalhoCtrlEspaco não mexe nos vizinhos')

  writeFileSync(
    caminho,
    JSON.stringify({ versao: 2, modelo: 'auto', especulacao: true, backchannel: true, atalhoCtrlEspaco: 'push-to-talk' }),
    'utf8'
  )
  const invalido = new PreferenciasService(caminho).atual()
  ok(invalido.atalhoCtrlEspaco === 'comandos', 'valor inválido ("push-to-talk", de uma ideia anterior) cai no padrão')

  writeFileSync(
    caminho,
    JSON.stringify({ versao: 2, modelo: 'auto', especulacao: true, backchannel: true, atalhoCtrlEspaco: 'falar' }),
    'utf8'
  )
  const preservado = new PreferenciasService(caminho).atual()
  ok(preservado.atalhoCtrlEspaco === 'falar', '"falar" gravado no disco é preservado pela migração')
}

console.log('\n10. arquitetaNoChat (G.24 §3.E, docs/G24-ANALISE-DE-USO-E-UX.md §3.E — "o filtro de fala da Arquiteta")')
{
  writeFileSync(
    caminho,
    JSON.stringify({ versao: 1, modelo: 'auto', especulacao: true, backchannel: true }),
    'utf8'
  )
  const semCampo = new PreferenciasService(caminho).atual()
  ok(semCampo.arquitetaNoChat === 'marcos', 'arquivo de antes deste campo (ausente): cai em "marcos", o padrão pedido')

  const svc = new PreferenciasService(caminho)
  svc.definir({ arquitetaNoChat: 'tudo' })
  ok(svc.atual().arquitetaNoChat === 'tudo', 'definir() aceita "tudo" no set parcial')
  ok(svc.atual().modelo === 'auto', 'definir() parcial de arquitetaNoChat não mexe nos vizinhos')

  writeFileSync(
    caminho,
    JSON.stringify({ versao: 2, modelo: 'auto', especulacao: true, backchannel: true, arquitetaNoChat: 'so-marcos' }),
    'utf8'
  )
  const invalido = new PreferenciasService(caminho).atual()
  ok(invalido.arquitetaNoChat === 'marcos', 'valor inválido ("so-marcos") cai no padrão')

  writeFileSync(
    caminho,
    JSON.stringify({ versao: 2, modelo: 'auto', especulacao: true, backchannel: true, arquitetaNoChat: 'tudo' }),
    'utf8'
  )
  const preservadoChat = new PreferenciasService(caminho).atual()
  ok(preservadoChat.arquitetaNoChat === 'tudo', '"tudo" gravado no disco é preservado pela migração')
}

rmSync(dirBuild, { recursive: true, force: true })
rmSync(dirDados, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
