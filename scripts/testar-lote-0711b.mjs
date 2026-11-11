#!/usr/bin/env node
/**
 * `node scripts/testar-lote-0711b.mjs` — as funções do lote da avaliação da 6.3 da REIN (07/11, Nova OS com o endereço principal).
 * Seco: nenhum modelo, nenhum git, nenhum servidor. Os textos são os da atividade, encurtados.
 *
 *  1. Fase de publicação sem o build EXATO da ficha é recusada no plano; com o comando literal, passa.
 *  2. Plano de publicação (publicar_no_ambiente): o passo `build` precisa do comando da ficha, não basta existir.
 *  3. QA dispensada com critério de tela/API e host: recusada, a menos que o Jean tenha sido perguntado sobre a QA.
 *  4. Casos da instrução na forma "quatro casos: (a) …; (b) …" entram no pacote do techlead.
 *  5. Fase aberta pelo review que fecha sem mudar arquivo: recusada até a triagem.
 *  6. O sha lido de `cat …/6.6.0.commit` conta como commit no ar.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dirBundle = mkdtempSync(join(DIST_TESTE, 'lote-0711b-'))
function bundlar(entrada, nome) {
  const outfile = join(dirBundle, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}
const R = await import(bundlar('src/main/receitaDePublicacao.ts', 'receita'))
const V = await import(bundlar('src/main/valoresDoTeste.ts', 'valores'))
const T = await import(bundlar('src/main/agentes/ferramentas-triagem.ts', 'triagem'))
const L = await import(bundlar('src/main/agentes/ferramentas-techlead.ts', 'techlead'))
const Q = await import(bundlar('src/main/arquiteta.ts', 'arquiteta'))

const BUILD = 'VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build'
const PUBLICACOES = {
  homologacao: { receita: ['build', 'enviar para .novo', 'mv'], build: { Ctrle7Web: BUILD }, git: 'nunca' },
  teste05: { receita: ['enviar', 'mv'] }
}
const CODIGO = [
  { numero: 1, nome: 'Pré-seleção do endereço principal', repositorio: 'Ctrle7Web', instrucao: 'No Ctrle7Web…' },
  { numero: 2, nome: 'Marca "Principal" no chip', repositorio: 'Ctrle7Web', instrucao: 'No Ctrle7Web…' }
]
const PUBLICA_SEM = {
  numero: 3,
  tipo: 'ambiente',
  nome: 'Publicar a branch do site na homologação',
  instrucao: 'Build na VPS pelo script `build` do package.json; envio do dist/ para /var/www/html/ctrle7/web/6.6.0.novo; troca com mv.'
}
const PUBLICA_COM = { ...PUBLICA_SEM, instrucao: `(1) build com as duas variáveis, literal:   ${BUILD.replace(' npm', '  npm')}; (2) envia o dist/ para 6.6.0.novo; (6) troca com mv.` }

console.log('1. build da ficha na fase de publicação')
{
  const falta = R.buildDaFichaQueFaltaNaPublicacao([...CODIGO, PUBLICA_SEM], PUBLICACOES, 'rein')
  ok('o plano 2 da 6.3 (build sem as variáveis) é apontado, com o comando literal', falta.length === 1 && falta[0].includes('fase 3') && falta[0].includes(BUILD), falta.join('\n'))
  ok('a recusa diz o porquê e manda escrever o comando', /EXATO da ficha/.test(R.recusaDoBuildDaFichaNaPublicacao(falta)))
  ok('com o comando literal (espaços a mais não contam), nada falta', R.buildDaFichaQueFaltaNaPublicacao([...CODIGO, PUBLICA_COM], PUBLICACOES, 'rein').length === 0)
  ok('repositório que o plano não muda não exige build', R.buildDaFichaQueFaltaNaPublicacao([{ ...CODIGO[0], repositorio: 'Ctrle7Api' }, PUBLICA_SEM], PUBLICACOES, 'rein').length === 0)
  ok('fase que não cita ambiente não é adivinhada', R.buildDaFichaQueFaltaNaPublicacao([...CODIGO, { ...PUBLICA_SEM, nome: 'Publicar o site', instrucao: 'publicar o build' }], PUBLICACOES, 'rein').length === 0)
  ok('fase de ambiente que não publica (só leitura) não exige build', R.buildDaFichaQueFaltaNaPublicacao([...CODIGO, { ...PUBLICA_SEM, nome: 'Conferir a homologação', instrucao: 'Na homologação, só leitura: md5sum dos arquivos.' }], PUBLICACOES, 'rein').length === 0)
  ok('acrescentar_fase: as fases de código de antes contam (contexto)', R.buildDaFichaQueFaltaNaPublicacao([PUBLICA_SEM], PUBLICACOES, 'rein', 3, CODIGO).length === 1)
  ok('projeto de uma pasta: a fase sem repositório é o apelido', R.buildDaFichaQueFaltaNaPublicacao([{ numero: 1, nome: 'x', instrucao: 'y' }, PUBLICA_SEM], { homologacao: { receita: ['a'], build: { lab: 'npm run build -- --base=/x/' } } }, 'lab').length === 1)
}

console.log('2. o passo build do plano de publicação usa o comando da ficha')
{
  const p = { receita: ['build'], build: { Ctrle7Web: BUILD } }
  const enviar = { tipo: 'enviar' }
  ok('passo build com `npm run build` puro: falta o da ficha', !!R.buildQueFaltaNoPlano([{ tipo: 'build', repositorio: 'Ctrle7Web', comando: 'npm run build' }, enviar], p, ['Ctrle7Web'], []))
  ok('com o comando da ficha (e um md5 do dist/ ao lado), nada falta', R.buildQueFaltaNoPlano([{ tipo: 'build', repositorio: 'Ctrle7Web', comando: BUILD }, { tipo: 'build', repositorio: 'Ctrle7Web', comando: 'find dist -type f -exec md5sum {} +' }, enviar], p, ['Ctrle7Web'], []) === null)
}

console.log('3. QA dispensada com critério de tela')
{
  const spec = { criterios: [{ id: 'C1', provaPor: 'tela' }, { id: 'C4', provaPor: 'api' }, { id: 'C9', provaPor: 'codigo' }] }
  const motivo = 'O caminho já provado no projeto é o da 6.2: aceite em tela em atividade seguinte'
  const r = T.decidirQa(spec, true, { exigida: false, motivo })
  ok('plano 1 da 6.3 (sem QA, com host e critério de tela): recusado', !r.ok && /C1, C4/.test(r.erro) && /perguntar_ao_jean/.test(r.erro), JSON.stringify(r))
  ok('depois de o Jean ser perguntado sobre a QA: aceito', T.decidirQa(spec, true, { exigida: false, motivo }, { jeanDispensouAQa: true }).ok)
  ok('sem host para provar: dispensa aceita (como antes)', T.decidirQa(spec, false, { exigida: false, motivo }).ok)
  ok('só critério de código: dispensa aceita', T.decidirQa({ criterios: [{ id: 'C9', provaPor: 'codigo' }] }, true, { exigida: false, motivo }).ok)
  ok('pergunta sobre a QA respondida conta', T.jeanFoiPerguntadoSobreAQa([{ resumo: 'Posso fechar sem QA e provar na tela depois?', resposta: 'Pode' }]))
  ok('pergunta de outro assunto não conta', !T.jeanFoiPerguntadoSobreAQa([{ resumo: 'Qual cliente usar?', resposta: '380' }]))
  ok('pergunta sem resposta não conta', !T.jeanFoiPerguntadoSobreAQa([{ resumo: 'Sem QA?', resposta: ' ' }]))
}

console.log('4. casos da instrução rotulados')
{
  const f1 =
    'Acrescentar em `src/composables/os/useClienteDaOs.test.ts`, no padrão do caso já existente em `:67-82`, quatro casos: (a) cliente com 3 endereços em que o `principal: true` é o SEGUNDO da lista -> o id desse segundo; (b) cliente com 2 endereços, todos `principal: false` -> o id do primeiro; (c) cliente com `enderecos: []` -> `usarEnderecoNovo` true; (d) partindo de (a), chamar `selecionarEndereco(<id>)` -> esse id. Se as fixtures já existentes passarem a precisar do campo, acrescente `principal: false` nelas.'
  const c = V.casosDaInstrucao(f1)
  ok('os quatro casos da fase 1 da 6.3, um por rótulo', c.length === 4, JSON.stringify(c))
  ok('"partindo de (a)" fica dentro do (d), não vira item', c[3]?.startsWith('partindo de (a)'), c[3])
  ok('o último item para na frase nova ("Se as fixtures…")', !/fixtures/.test(c[3] ?? ''), c[3])
  ok('numerados (1) (2) também', V.casosDaInstrucao('Teste com dois casos: (1) vazio -> erro; (2) cheio -> ok.').length === 2)
  ok('"cobrindo:" continua valendo', V.casosDaInstrucao('casos cobrindo: vazio dá erro; cheio dá ok').length === 2)
  ok('citação solta de "(a)" sem lista não inventa caso', V.casosDaInstrucao('Corrija o caso (a) do arquivo.').length === 0)
}

console.log('5. fase do review que fecha sem mudar arquivo')
{
  const pasta = mkdtempSync(join(DIST_TESTE, 'lote-0711b-ativ-'))
  const fase = { numero: 4, nome: 'Corrigir o caso de teste que diz cobrir a edição de OS', origem: 'review', estado: 'em-curso', tentativa: 1, teste: 'npm test', observacoesNaTentativa: 1 }
  const ctx = (f) => ({ validarTetos: () => null, atividades: { obterAtiva: () => ({ pasta, fases: [f] }) } })
  const args = { numero: 4, passou: true, ja_existia: true, diff_lido: true, padroes_conferidos: true, veredito: 'Diff vazio: o título já descreve o que ele prova.' }
  const r = L.julgarFase(ctx(fase), args)
  ok('ja_existia numa fase do review: recusado, manda pedir_triagem', !r.ok && /pedir_triagem/.test(r.texto) && /review final/.test(r.texto), r.texto)
  const r2 = L.julgarFase(ctx({ ...fase }), { ...args, ja_existia: false })
  ok('sem ja_existia e sem arquivo tocado: recusado também', !r2.ok && /pedir_triagem/.test(r2.texto), r2.texto)
  let r3
  try {
    r3 = L.julgarFase(ctx({ ...fase, arquivosTocados: ['src/componentes/os/TabelaItensOs.test.ts'] }), { ...args, ja_existia: false })
  } catch (e) {
    r3 = { ok: false, texto: `(seguiu adiante: ${e.message})` }
  }
  ok('com arquivo tocado, esta regra não barra', !/aberta pelo review final/.test(r3?.texto ?? ''), r3?.texto)
  let r4
  try {
    r4 = L.julgarFase(ctx({ ...fase, origem: 'plano' }), args)
  } catch (e) {
    r4 = { ok: false, texto: `(seguiu adiante: ${e.message})` }
  }
  ok('fase do plano com ja_existia: esta regra não barra', !/aberta pelo review final/.test(r4?.texto ?? ''), r4?.texto)
}

console.log('6. commit no ar lido de arquivo')
{
  ok('`cat …/6.6.0.commit` conta', Q.commitNoArDasConferencias([{ rotulo: '`cat /var/www/html/ctrle7/web/6.6.0.commit`', estado: 'rodou', saida: 'a6d75fe55\n(texto "a6d75fe55": encontrado)' }]) === 'a6d75fe55')
  ok('`git log -1` continua contando', Q.commitNoArDasConferencias([{ rotulo: 'git log -1 --oneline', estado: 'rodou', saida: 'abc1234 msg' }]) === 'abc1234 msg')
  ok('um `cat` de outro arquivo não conta', Q.commitNoArDasConferencias([{ rotulo: 'cat /etc/hostname', estado: 'rodou', saida: 'deadbeef' }]) === undefined)
}

console.log(`\n${total - falhas}/${total} ok`)
process.exit(falhas ? 1 : 0)
