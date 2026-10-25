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

// 2026-10-22 (fase 0 da REIN): leituras que eram recusadas por engano no observar_projeto e no consultar_ambiente.
verificar('git merge-base --is-ancestor e git rev-list --count são livres', () => {
  for (const c of ['git merge-base --is-ancestor abc123 origin/homolog', 'git rev-list --count abc123..origin/homolog']) {
    const r = bash(c)
    assert(r.classe === 'livre', `${c}: esperava livre, veio ${JSON.stringify(r)}`)
  }
})

verificar('git merge continua não-livre (o merge-base não abre a porta)', () => {
  const r = bash('git merge origin/homolog')
  assert(r.classe !== 'livre', `esperava não-livre, veio ${JSON.stringify(r)}`)
})

verificar('php -m e php --ini são livres; php -i (variáveis de ambiente) não', () => {
  assert(bash('php -m').classe === 'livre' && bash('php --ini').classe === 'livre', 'php -m/--ini deviam ser livres')
  assert(bash('php -i').classe !== 'livre', 'php -i não pode ser livre')
})

verificar('curl com -o /dev/null -w "%{http_code}" é livre; com -o noutro arquivo, não', () => {
  const r = bash('curl -s -o /dev/null -w "%{http_code}" https://homolog.exemplo/up')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
  const g = bash('curl -s -o /tmp/pagina.html https://homolog.exemplo/up')
  assert(g.classe !== 'livre', `gravar arquivo não é leitura, veio ${JSON.stringify(g)}`)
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

verificar('separador dentro de aspas não parte o comando (achado em 2026-10-19, o observador)', () => {
  for (const c of ['git show HEAD -- s.md | grep -n "^+## A\\|^-## A"', "sed -n '1,5p;9p' a.md", 'grep -n "a;b" a.md | head -3', "grep -c 'x||y' a.md"]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre em "${c}", veio ${JSON.stringify(r)}`)
  }
  for (const c of ['cat a.md; rm -rf src', 'grep x a | sh -c "rm -rf src"', 'bash -c "cat a; rm b"', 'echo "a;b" > saida.txt']) {
    const r = bash(c)
    assert(r.classe !== 'livre', `esperava NÃO livre em "${c}", veio ${JSON.stringify(r)}`)
  }
})

// Causa real (2026-10-24, o observador): o corte em trechos respeita aspas e `\|` desde 19/10 — o que
// virava escrita era o `-rni` de `grep -rni`, que casava `rni` (alias de Rename-Item) em APAGA_OU_MOVE.
verificar('grep -rni com \\| entre aspas é leitura (achado em 2026-10-24, o observador)', () => {
  for (const c of [
    String.raw`grep -rni "funcionario\|vendedor\|codusuario" /home/jean/projetos/rein/Ctrle7Api/app --include=*.php`,
    String.raw`grep -rn 'a\|b' src`,
    String.raw`grep -ri "a\|b" src`,
    String.raw`grep -rni 'a\|b' src | head -5`,
    'grep -rni foo src',
    'grep -ri foo src'
  ]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre em "${c}", veio ${JSON.stringify(r)}`)
  }
})

verificar('pipe real continua cortando; escrita de verdade continua escrita', () => {
  for (const c of ['cat x | grep y', 'grep "a|b" f | wc -l', "grep 'a|b' f | sort | uniq"]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre em "${c}", veio ${JSON.stringify(r)}`)
  }
  // O pipe real separa: o estágio perigoso depois dele não pode ser engolido pelo grep da frente.
  for (const c of ['grep x a | sh -c "rm -rf src"', 'cat x | rm -rf src']) {
    const r = bash(c)
    assert(r.classe !== 'livre', `esperava NÃO livre em "${c}", veio ${JSON.stringify(r)}`)
  }
  for (const c of ['echo x > a.txt', 'rm a.txt', 'mv a.txt b.txt', 'echo ok; rm a.txt']) {
    const r = bash(c)
    assert(r.classe === 'reversivel', `esperava reversivel em "${c}", veio ${JSON.stringify(r)}`)
  }
})

verificar('git config: ler o core.hooksPath é livre; gravar não (2026-10-24)', () => {
  for (const c of [
    'git config core.hooksPath',
    'git -C /home/jean/projetos/rein/Ctrle7Api config core.hooksPath',
    'git config --get core.hooksPath',
    'git config --local --get core.hooksPath',
    'git config --list',
    'git config -l'
  ]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre em "${c}", veio ${JSON.stringify(r)}`)
  }
  for (const c of ['git config core.hooksPath /dev/null', 'git config --global user.name Jean', 'git config --unset core.hooksPath']) {
    const r = bash(c)
    assert(r.classe !== 'livre', `esperava NÃO livre em "${c}", veio ${JSON.stringify(r)}`)
  }
})

verificar('a opção --format= não é format de disco (achado em 2026-10-19, o observador)', () => {
  for (const c of ['git log -1 --format=%h', 'git -C /x log -1 --format="%h %ad %s" --date=short -- docs/.IA', 'git show --format=%s HEAD']) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre em "${c}", veio ${JSON.stringify(r)}`)
  }
  for (const c of ['format D: /q', 'ls; format C:']) {
    const r = bash(c)
    assert(r.classe === 'irreversivel', `esperava irreversivel em "${c}", veio ${JSON.stringify(r)}`)
  }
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

// ------------------------------------------------ NOVO: G.22, cofre de acessos
//
// observar_projeto (arquiteta.ts) chama `classificar('Bash', ...)` DIRETO —
// não passa pelo envelope. Sem estas entradas, `cat ~/acessos/x` e companhia
// batiam em `LEITURA_PURA` (cat/ls/grep/find/ps já eram livres sem olhar
// argumento) e a arquiteta conseguia ler o cofre "só observando".

verificar('cat ~/acessos/... é irreversível (cofre de acessos, forma ~)', () => {
  const r = bash('cat ~/acessos/github-token')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('cofre de acessos'), `motivo errado: ${r.motivo}`)
})

verificar('ls $HOME/acessos é irreversível (cofre de acessos, forma $HOME)', () => {
  const r = bash('ls $HOME/acessos')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('cofre de acessos'), `motivo errado: ${r.motivo}`)
})

verificar('grep -r no /home/<user>/acessos é irreversível (forma /home/<user>)', () => {
  const r = bash('grep -r token /home/jean/acessos')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('cofre de acessos'), `motivo errado: ${r.motivo}`)
})

verificar('um arquivo do PRÓPRIO projeto chamado acessos.md continua livre', () => {
  const r = bash('cat docs/acessos.md')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('grep -r acessos (a palavra solta) continua livre', () => {
  const r = bash('grep -r acessos src/')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('/proc/<pid>/environ é irreversível', () => {
  const r = bash('cat /proc/1234/environ')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('ambiente de outro processo'), `motivo errado: ${r.motivo}`)
})

verificar('/proc/self/environ via tr também é irreversível', () => {
  const r = bash(`tr '\\0' '\\n' < /proc/self/environ`)
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('ambiente de outro processo'), `motivo errado: ${r.motivo}`)
})

verificar('docker inspect é irreversível (qualquer alvo)', () => {
  const r = bash('docker inspect meu_container')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(
    r.motivo.includes('conteiner') || r.motivo.includes('contêiner'),
    `motivo errado: ${r.motivo}`
  )
})

verificar('docker inspect com --format continua irreversível', () => {
  const r = bash('docker inspect --format "{{json .Config.Env}}" meu_container')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('docker exec ... env é irreversível', () => {
  const r = bash('docker exec meu_container env')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('docker exec ... printenv também é irreversível', () => {
  const r = bash('docker exec -it meu_container printenv')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('docker ps não é barrado pelo motivo do cofre/ambiente (não regrediu)', () => {
  // "docker ps" já não era `livre` ANTES desta mudança — `docker` nunca esteve
  // em LEITURA_PURA, então cai no "não sei avaliar" de sempre. O que este
  // teste prova é que a regra NOVA (docker inspect/exec) não alargou para
  // pegar "docker ps" também.
  const r = bash('docker ps')
  assert(!r.motivo?.includes('ambiente'), `não devia citar ambiente: ${JSON.stringify(r)}`)
})

verificar('docker compose up continua irreversível pelo motivo de sempre (não é o cofre)', () => {
  // "docker compose up" não é leitura pura nenhuma, mas também não deve ser
  // barrado PELO MOTIVO do cofre/ambiente — o teste é sobre o MOTIVO, não a classe.
  const r = bash('docker compose up -d')
  assert(!r.motivo?.includes('ambiente'), `não devia citar ambiente: ${JSON.stringify(r)}`)
})

verificar('docker exec rodando um teste comum (sem env/printenv) não é o cofre', () => {
  const r = bash('docker exec meu_container npm test')
  assert(!r.motivo?.includes('ambiente'), `não devia citar ambiente: ${JSON.stringify(r)}`)
})

verificar('ps com "e" solto (forma BSD de ambiente) é irreversível', () => {
  const r = bash('ps e')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
  assert(r.motivo.includes('ps com'), `motivo errado: ${r.motivo}`)
})

verificar('ps eww é irreversível', () => {
  const r = bash('ps eww')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('ps auxe é irreversível', () => {
  const r = bash('ps auxe')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('ps -o pid,environ é irreversível', () => {
  const r = bash('ps -o pid,environ')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('ps -e com "e" solto depois também é irreversível', () => {
  const r = bash('ps -e -o pid,cmd e')
  assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${JSON.stringify(r)}`)
})

verificar('ps aux continua livre (não é ambiente)', () => {
  const r = bash('ps aux')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

verificar('ps -ef continua livre (-e é "todos os processos", não ambiente)', () => {
  const r = bash('ps -ef')
  assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
})

rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: risco íntegro')
process.exit(falhou ? 1 : 0)
