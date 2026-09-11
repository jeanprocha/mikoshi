#!/usr/bin/env node
/**
 * TESTE SECO do classificador de reversibilidade (`src/main/risco.ts`).
 *
 * Nasceu de um bug real, achado em campo em 2026-09-09: o Jean pediu por voz
 * "me fala sobre a escalação da seleção brasileira", a Mikoshi tentou
 * `curl -s "https://www.google.com/search?q=..." 2>&1 | head -20` — uma
 * consulta só de leitura — e o classificador devolveu `irreversivel` com o
 * motivo "não consigo garantir que dê para desfazer este comando". Um cartão
 * de confirmação apareceu para algo que a política de reversibilidade (o que
 * dá para desfazer não deve interromper) deveria ter liberado direto. A causa
 * era a regex de `curl` em `LEITURA_PURA`: exigia URL sem aspas e sem nada
 * depois dela, então tanto as aspas (a query tinha `?` e `&`) quanto o
 * `2>&1` derrubavam o casamento. Corrigido; este arquivo prende o caso e
 * mais uma dúzia de regras existentes, para que a próxima mudança em
 * `risco.ts` não repita o mesmo furo sem que ninguém perceba (regra do
 * projeto, seção 0.3.2: o que decide comportamento não pode viver em duas
 * cabeças, e o que já foi decidido de propósito precisa ficar escrito em
 * algum lugar que roda).
 *
 * Seco quer dizer: nenhuma sessão de modelo é aberta, nenhum dólar é gasto,
 * nenhum arquivo de verdade é tocado — só a função `classificar`, pura.
 * `risco.ts` não tem nenhum import, então o bundle com esbuild (mesmo padrão
 * de `testar-envelope.mjs` e `testar-persona.mjs`) é direto.
 *
 * Rode com `npm run test:risco`.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

// dist-teste/ já está no .gitignore, reservado para saída descartável de teste
// (mesmo motivo de testar-persona.mjs: o bundle precisa morar dentro do
// repositório para o esbuild achar node_modules ao resolver um `external`).
const DIST_TESTE = join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })

function bundlar(entrada) {
  const dir = mkdtempSync(join(DIST_TESTE, 'risco-'))
  const outfile = join(dir, 'bundle.mjs')
  buildSync({
    entryPoints: [entrada],
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: EXTERNOS_DE_TESTE,
    outfile
  })
  return outfile
}

const { classificar } = await import(pathToFileURL(bundlar('src/main/risco.ts')).href)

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

/** Atalho: quase todo caso daqui é uma chamada de Bash. */
const bash = (command) => classificar('Bash', { command })

// ------------------------------------------------------------- o caso real
verificar('curl de busca com URL entre aspas e 2>&1 | head é livre (achado 2026-09-09)', () => {
  const r = bash(
    'curl -s "https://www.google.com/search?q=escalação+seleção+brasileira+2026" 2>&1 | head -20'
  )
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('curl GET simples, sem aspas, continua livre (não regrediu)', () => {
  const r = bash('curl -s https://exemplo.com/api/v1')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('curl GET com aspas e sem redirecionamento é livre', () => {
  const r = bash('curl -sIL "https://exemplo.com/status"')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('curl com -d (envia dados) continua irreversível', () => {
  const r = bash('curl -d "x=1" https://exemplo.com')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('envia dados'), `motivo errado: ${r.motivo}`)
})

// --------------------------------------------------- regras já existentes
verificar('Read é sempre livre', () => {
  const r = classificar('Read', { file_path: 'C:\\qualquer\\coisa.md' })
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('ferramenta mcp da Mikoshi liberada de propósito é livre', () => {
  const r = classificar('mcp__mikoshi__ver_a_tela', {})
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('ferramenta mcp não nomeada nasce restrita', () => {
  const r = classificar('mcp__mikoshi__ferramenta_que_ninguem_classificou', {})
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('ainda não foi liberada'), `motivo errado: ${r.motivo}`)
})

verificar('Write com file_path é reversível e guarda o caminho', () => {
  const r = classificar('Write', { file_path: 'C:\\Users\\jean\\nota.txt' })
  assert(r.classe === 'reversivel', `esperava reversivel, veio ${JSON.stringify(r)}`)
  assert(r.caminhos.includes('C:\\Users\\jean\\nota.txt'), 'não guardou o caminho certo')
})

verificar('Write sem file_path é irreversível (não sabe o que copiar)', () => {
  const r = classificar('Write', {})
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('ls é leitura pura, livre', () => {
  const r = bash('ls -la C:\\Users\\jean')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('git log é livre', () => {
  const r = bash('git -C C:\\projetos\\dkt log --oneline -5')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('git push continua irreversível sempre, sem condição (G8.8.8b)', () => {
  const r = bash('git push origin main')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('remoto'), `motivo errado: ${r.motivo}`)
})

verificar('del de um arquivo nomeado é reversível', () => {
  const r = bash('del C:\\Users\\jean\\Desktop\\rascunho.txt')
  assert(r.classe === 'reversivel', `esperava reversivel, veio ${JSON.stringify(r)}`)
})

verificar('rm -rf na raiz de um disco é irreversível', () => {
  const r = bash('rm -rf C:\\')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('format continua irreversível (formata disco)', () => {
  const r = bash('format C:')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('Format-Table não é format de disco (achado em 2026-08-26)', () => {
  const r = bash('Get-ChildItem | Format-Table')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('redirecionar para /dev/null é livre, não escrita (achado em 2026-08-31)', () => {
  const r = bash('cat arquivo.txt 2>/dev/null')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('comando desconhecido falha fechado: irreversível', () => {
  const r = bash('algumacoisaqueninguemconhece --com-flags-estranhas')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('abrir URL no navegador com start é livre', () => {
  const r = bash('start "https://youtube.com"')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('crontab -l é livre; crontab -e não é (não sabe o que muda)', () => {
  const leitura = bash('crontab -l')
  assert(leitura.classe === 'livre', `esperava livre, veio ${JSON.stringify(leitura)}`)
  const edicao = bash('crontab -e')
  assert(edicao.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(edicao)}`)
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: risco íntegro')
process.exit(falhou ? 1 : 0)
