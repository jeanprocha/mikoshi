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
const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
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

// 25/10: o -w ficou aberto a "qualquer formato entre aspas", e o formato do curl tem duas saídas que não são texto:
// `@arquivo` LÊ o formato de um arquivo (imprime o `.env` sem o piso ver o nome) e `%output{arquivo}` ESCREVE num arquivo.
verificar('curl com -o /dev/null e -w: as formas de status são livres; -w @arquivo, -w %output{} e -o arquivo não', () => {
  for (const c of [
    "curl -s -o /dev/null -w '%{http_code}\\n' https://homolog.exemplo/up",
    'curl -sS -o /dev/null -w "%{http_code} %{time_total}" "https://homolog.exemplo/up?x=1"',
    'curl -s -w "%{http_code}" -o /dev/null https://homolog.exemplo/up 2>&1',
    'curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8080/up'
  ]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre: ${c} -> ${JSON.stringify(r)}`)
  }
  for (const c of [
    'curl -s -o /dev/null -w "@.env" https://homolog.exemplo/up',
    'curl -s -o /dev/null -w "@/etc/passwd" https://homolog.exemplo/up',
    "curl -s -o /dev/null -w '@formato.txt' https://homolog.exemplo/up",
    'curl -s -o /dev/null -w "%output{/tmp/x}" https://homolog.exemplo/up',
    'curl -s -o /dev/null -w "%{http_code}%output{>>/tmp/x}" https://homolog.exemplo/up',
    'curl -s -o pagina.html https://homolog.exemplo/up',
    'curl -s -o /dev/nullx https://homolog.exemplo/up',
    'curl -s -o /dev/null -o /tmp/x https://homolog.exemplo/up'
  ]) {
    const r = bash(c)
    assert(r.classe !== 'livre', `não pode ser livre: ${c} -> ${JSON.stringify(r)}`)
  }
})

// 26/10 (atividades da REIN): o curl de leitura com --max-time/-i foi recusado ("não é reconhecido como leitura"), e
// `curl -sI` passava. O tempo e o cabeçalho de resposta não escrevem; `-k`, `-H`, `-O`, `-o arquivo`, `-T`, `-d`, `-F`, `-X
// POST` continuam fora.
verificar('curl de leitura aceita --max-time/-m/--connect-timeout/-i/-L (casos reais de 26/10); -k, -H, -O e escrita não', () => {
  for (const c of [
    "curl -s -o /dev/null -w '%{http_code}\\n' --max-time 10 https://homolog.exemplo/up",
    'curl -i -s --max-time 10 https://homolog.exemplo/up',
    'curl -sI https://homolog.exemplo/up',
    'curl -m 5 -s https://homolog.exemplo/up',
    'curl --connect-timeout 3 --max-time 10.5 -sL https://homolog.exemplo/up',
    'curl --include --silent --location https://homolog.exemplo/up',
    'curl -s -i -L -m 8 "https://homolog.exemplo/up?x=1&y=2" 2>&1'
  ]) {
    const r = bash(c)
    assert(r.classe === 'livre', `esperava livre: ${c} -> ${JSON.stringify(r)}`)
  }
  for (const c of [
    'curl -k -s https://homolog.exemplo/up',
    'curl -sk https://homolog.exemplo/up',
    'curl -H "Authorization: Bearer abc" https://homolog.exemplo/up',
    'curl -s -H "Accept: text/html" https://homolog.exemplo/up',
    'curl -O https://homolog.exemplo/f.sh',
    'curl -O /dev/null https://homolog.exemplo/f.sh',
    'curl --max-time https://homolog.exemplo/up',
    'curl --max-time 10; rm x https://homolog.exemplo/up',
    'curl -s -o /tmp/pagina.html --max-time 10 https://homolog.exemplo/up',
    'curl -T arq.txt https://homolog.exemplo/up',
    'curl -s -d x=1 --max-time 10 https://homolog.exemplo/up',
    'curl -F a=@b --max-time 10 https://homolog.exemplo/up',
    'curl -X POST --max-time 10 https://homolog.exemplo/up',
    'curl -X DELETE -i https://homolog.exemplo/up',
    'curl --upload-file x --max-time 10 https://homolog.exemplo/up',
    'curl --data-binary @x -i https://homolog.exemplo/up',
    "curl -s -o /dev/null -w '@x' --max-time 10 https://homolog.exemplo/up",
    "curl -s -o /dev/null -w '%output{x}' --max-time 10 https://homolog.exemplo/up"
  ]) {
    const r = bash(c)
    assert(r.classe !== 'livre', `não pode ser livre: ${c} -> ${JSON.stringify(r)}`)
  }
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

// ------------------------------------------------- 2026-10-25: as leituras que a reavaliação da semana listou
// Cada par é "o que passa" e o vizinho perigoso que CONTINUA barrado. `livre` aqui é o que o revisor, o observador e a
// consulta de ambiente (que só podem o que é `livre`) conseguem rodar.
const comoLivre = (cmd, opcoes) => classificar('Bash', { command: cmd }, opcoes).classe === 'livre'
const LEITURAS_DE_25_10 = [
  // identidade, máscara, resumo de arquivo, versões
  'id', 'id -un', 'id jean', 'groups', 'groups jean', 'getent group docker', 'getent group', 'umask', 'umask -S',
  'md5sum a.php', 'sha256sum /home/jean/x.tgz', 'sha1sum "a b.txt"', 'cksum a b', 'sha256sum a | cut -c1-8',
  'node --version', 'npm --version', 'php --version', 'npm -v', 'composer --version', 'python3 --version', 'docker --version', 'git --version',
  // php -l: qualquer caminho
  'php -l a.php', 'php -l /home/jean/projetos/x/app/Models/A.php', 'php -l ~/x.php', 'php -l "a b.php"', "php -l 'app/A.php'", 'php -l a.php b.php', 'php -l ../x.php',
  // git de consulta
  'git grep -n foo', 'git grep -n foo -- "*.php"', 'git -C /x grep foo', 'git ls-tree HEAD', 'git ls-tree -r --name-only HEAD app',
  'git tag', 'git tag --list', 'git tag -l', "git tag -l 'v*'", 'git tag -n', 'git tag --contains abc123', 'git tag --sort=-creatordate', 'git tag --points-at HEAD',
  'git branch', 'git branch -a', 'git branch -r', 'git branch -vv', 'git branch --list', "git branch --list 'feat/*'", 'git branch --show-current',
  'git branch --contains abc123', 'git branch -a --contains abc123', 'git branch --merged', 'git branch --no-merged develop', 'git branch --sort=-committerdate', 'git -C /x branch --show-current',
  'git remote', 'git remote -v', 'git remote show origin', 'git remote get-url origin',
  // docker de listagem
  'docker images', 'docker images -a', 'docker images --digests', 'docker image ls', 'docker image list', 'docker image inspect foo:latest',
  'docker ps', 'docker ps -a', 'docker ps -q', 'docker ps --latest', 'docker ps -a --format "{{.Names}}"', 'docker ps --filter "status=running"', 'docker ps -n 5',
  'docker images --format "{{.Repository}}:{{.Tag}}"', 'docker image inspect --format "{{.Id}}" foo',
  // composições só de leitura
  'cd /home/jean/projetos/x && git log --oneline | head -5', 'cd /x && git status && git diff --stat | tail -3',
  "find . -name '*.php' | xargs grep -n foo", "find . -name '*.php' -print0 | xargs -0 grep -ln foo", "find . -name '*.php' | xargs -n 1 -P 4 wc -l",
  "find . -name '*.php' -exec grep -n foo {} +", "find . -type f -exec grep -l foo {} \\;", "find . -name '*.log' -exec tail -n 1 {} \\;",
  "find . -type f | head -5", "find . -name x -exec md5sum {} +",
  // laços de leitura
  'for f in a b; do cat $f; done', 'for f in *.php; do php -l "$f"; done', 'for f in a b; do echo "== $f"; wc -l "$f"; done',
  'for f in a b; do echo "== $f"; wc -l "$f"; done | head -5', 'for f in $(ls); do md5sum $f; done', 'for f in a b; do for g in c; do cat $f $g; done; done',
  'for f in a b; do git -C $f log -1 --oneline; done', 'for f in a b; do cat $f 2>/dev/null; done', 'for f in a; do wc -l $f; done 2>&1',
  'for f in a b\ndo\n  cat $f\ndone'
]
for (const cmd of LEITURAS_DE_25_10) {
  verificar(`2026-10-25: leitura passa como livre — ${cmd.replace(/\n/g, '\\n')}`, () => {
    assert(comoLivre(cmd), `esperava livre, veio ${JSON.stringify(classificar('Bash', { command: cmd }))}`)
  })
}

const VIZINHOS_PERIGOSOS = [
  // máscara, identidade e hash que escrevem
  'umask 077', 'umask 022', 'id; rm x', 'id > saida', 'md5sum a > b', 'sha256sum a | tee b', 'node script.js', 'npm install --version x', 'node -v; rm x',
  'php -l -r "system(1);"', 'php -l a.php; rm b', 'php -l a.php > b', 'php -r "x();"',
  // git: o mesmo verbo, a forma que escreve
  'git branch nova', 'git branch -d x', 'git branch -D x', 'git branch -m a b', 'git branch -c a b', 'git branch --set-upstream-to=origin/x', 'git branch -u origin/x',
  'git branch --delete x', 'git branch --edit-description', 'git branch -f x HEAD', 'git branch --contains abc nova', 'git branch -a nova',
  'git tag v1', 'git tag -d v1', 'git tag -a v1 -m x', 'git tag -f v1', 'git tag v1 abc123', 'git tag --delete v1',
  'git remote add x url', 'git remote remove x', 'git remote rm x', 'git remote rename a b', 'git remote set-url origin x', 'git remote set-head origin -a', 'git remote update', 'git remote prune origin',
  'git diff --output=saida', 'git log --output=saida', 'git show --output=saida', 'git grep -O"touch x" foo', 'git grep --open-files-in-pager=sh foo',
  'git fetch', 'git fetch origin', 'git fetch origin 6.6.0', 'git pull', 'git merge x', 'git checkout x', 'git reset --soft HEAD~1', 'git commit -m x', 'git stash',
  // docker: o que não é listagem
  'docker rm x', 'docker rmi x', 'docker run x', 'docker exec x ls', 'docker inspect foo', 'docker image rm x', 'docker image prune', 'docker image pull x', 'docker image build .',
  'docker ps -q | xargs docker rm', 'docker ps -a --format x -x', 'docker ps foo', 'docker system prune', 'docker images; docker rm x', 'docker -H tcp://x:2375 ps',
  // find / sed / xargs com forma que escreve
  'find . -delete', "find . -name '*.log' -delete", 'find . -exec touch {} \\;', 'find . -exec sh -c "x" {} \\;', 'find . -fprint saida', 'find . -fls saida', 'find . -ok rm {} \\;', 'find . -exec grep foo {} \\; -delete',
  'sed -n -i s/a/b/ f', 'sed -ni s/a/b/ f', "sed -n '/foo/w saida' f", "sed -n 's/a/b/w saida' f", 'sed -n --in-place s/a/b/ f',
  'xargs rm', 'ls | xargs rm', "ls | xargs -I{} sh -c 'cat {}'", 'ls | xargs sh -c x', 'ls | xargs', 'cat lista | xargs touch', 'ls | xargs git branch -D',
  // laços que escrevem, redirecionam ou escondem escrita
  'for f in *; do rm $f; done', 'for f in a; do cat $f > out; done', 'for f in a; do cat $f >> out; done', 'for f in a; do echo $(touch x); done',
  'for f in $(rm x); do cat $f; done', 'for f in a; do cat $f; done > out', 'for f in a; do git branch -D $f; done', 'for f in a; do touch $f; done',
  'for f in a; do cat $f; done; rm x', 'for f in a; do cat $f', 'for f in a; do cat $f; done | tee out', 'for f in a; do mv $f $f.bak; done', 'for f in a; do sed -i s/a/b/ $f; done',
  'for f in a; do cat $f; do touch x; done', 'for f in `rm x`; do cat $f; done', 'for f in a; do cat `touch x`; done', 'for f in $(echo $(touch x)); do cat $f; done',
  'for f in a; do find . -delete; done', 'for f in a; do for g in c; do touch $g; done; done', 'for f in a; do php -l -r x; done', 'for f in a; do umask 077; done', 'for ((i=0;i<3;i++)); do cat a; done'
]
for (const cmd of VIZINHOS_PERIGOSOS) {
  verificar(`2026-10-25: o vizinho perigoso continua barrado — ${cmd.replace(/\n/g, '\\n')}`, () => {
    const r = classificar('Bash', { command: cmd })
    assert(r.classe !== 'livre', `esperava não-livre, veio ${JSON.stringify(r)}`)
  })
}

// `git fetch` só é leitura quando o chamador liga a opção (repositório SÓ LEITURA / de escrita restrita).
for (const cmd of ['git fetch', 'git fetch origin', 'git fetch origin 6.6.0.1', 'git fetch origin feat/x', 'git fetch --all', 'git fetch --prune origin', 'git -C /x/Core fetch origin 6.6.0', 'git fetch origin 6.6.0 6.6.1']) {
  verificar(`2026-10-25: git fetch com a opção do repositório só leitura é livre — ${cmd}`, () => {
    assert(comoLivre(cmd, { gitFetch: true }), `esperava livre, veio ${JSON.stringify(classificar('Bash', { command: cmd }, { gitFetch: true }))}`)
    assert(!comoLivre(cmd), 'sem a opção, git fetch não é consulta')
  })
}
for (const cmd of [
  'git fetch origin a:b', 'git fetch origin +a', 'git fetch origin refs/heads/*:refs/heads/*', 'git fetch https://x/y.git', 'git fetch ../outro', 'git fetch ext::sh', 'git fetch --upload-pack=x origin',
  'git fetch --depth=1 origin', 'git fetch -f origin a', 'git fetch --force origin', 'git fetch origin; git pull', 'git fetch && git merge x', 'git fetch origin > saida', 'git pull', 'git pull origin x',
  'git merge origin/x', 'git checkout x', 'git reset --hard origin/x', 'git push origin x', 'git branch -d x', 'git branch -m a b', 'git tag nova', 'git fetch -c core.x=y', 'git -c core.pager=sh fetch'
]) {
  verificar(`2026-10-25: mesmo com a opção, o vizinho de git fetch continua barrado — ${cmd}`, () => {
    assert(!comoLivre(cmd, { gitFetch: true }), `esperava não-livre, veio ${JSON.stringify(classificar('Bash', { command: cmd }, { gitFetch: true }))}`)
  })
}

// PENDENCIAS-V3 1.27 (BB, prova da P2b, 29/10): o techlead quis medir o reload do php-fpm e conferir o md5 das pastas no ar.
for (const cmd of [
  'ps -o pid,lstart,cmd -C php-fpm8.5 | head -5',
  'ps -eo pid,lstart,cmd | grep php-fpm | grep -v grep',
  'ps aux | grep php-fpm',
  'ps -o pid,lstart,comm -C php-fpm8.5',
  'LC_ALL=C find app routes config database/migrations -type f -name "*.php" -print0 | sort -z | xargs -0 md5sum | cut -c1-32 | md5sum',
  'LC_ALL=C find app -type f -name "*.php" | LC_ALL=C sort | xargs md5sum | cut -c1-32 | md5sum',
  'TZ=UTC date',
  'GIT_PAGER=cat git log -1 --oneline'
]) {
  verificar(`BB: leitura com ps ou com prefixo NOME=valor é livre — ${cmd}`, () => {
    const r = bash(cmd)
    assert(r.classe === 'livre', `esperava livre, veio ${JSON.stringify(r)}`)
  })
}
for (const cmd of ['ps e', 'ps eww', 'ps auxe', 'ps -o pid,environ', 'ps -eo pid,environ -C php-fpm8.5']) {
  verificar(`BB: ps que lê o ambiente dos processos continua irreversível — ${cmd}`, () => {
    const r = bash(cmd)
    assert(r.classe === 'irreversivel' && r.motivo.includes('ps com'), `esperava irreversivel pelo ps, veio ${JSON.stringify(r)}`)
  })
}
// 14/11 (E2): `X=1` e `A=b B=c` SOZINHOS saíram desta lista de propósito — atribuição sozinha não sai do shell e passou a ser
// leitura (ver o bloco do E2 abaixo). O prefixo continua sem transformar escrita em leitura, e o nome perigoso entrou aqui.
for (const cmd of ['LC_ALL=C rm -rf app', 'FOO=bar mv a b', 'PATH=/x', 'LD_PRELOAD=/x/y.so', 'PATH=/x:$PATH ls']) {
  verificar(`BB: o prefixo não transforma escrita em leitura — ${cmd}`, () => {
    const r = bash(cmd)
    assert(r.classe !== 'livre', `esperava não-livre, veio ${JSON.stringify(r)}`)
  })
}

// ====================================================================================================================
// 14/11 (ponto 5 da avaliação da semana, docs/AVALIACAO-PONTO-5-FERRAMENTAS.md §1): o classificador de leitura — E2, E4, E5,
// E6 e o furo do `awk 'BEGIN{system(…)}'`. Cada regra com o que passa a ser leitura e o vizinho que continua não sendo.
// ====================================================================================================================
const LEITURAS_DE_14_11 = [
  // E2: atribuição sozinha (literal, variável ou substituição de leitura)
  'F=api/v1/x.php', 'X=1', 'A=b B=c', "N=3 M='a b'", 'R=$(git rev-parse --show-toplevel)', 'F=api/v1/x.php; wc -l "$F"; sort -k2 "$F" | md5sum', 'X=foo; echo $X', 'Y="$X/a"',
  'GIT_PAGER=cat git log -1 --oneline', 'PAGER= git log -1', 'TZ=UTC date', 'LC_ALL=C sort a',
  // E4: >, <, mv, rm dentro de aspas são texto
  'grep -rn "mv " src', 'grep -rn "rm -rf" docs', 'grep -n "a > b" src/x.ts', 'grep -n "<template>" src/App.vue', "grep -n 'x >> y' a", 'grep -n "a\\" > b" x',
  "awk '$3 > 100 {print $1}' a.txt", "awk -F, '{print ($2 > 5)}' a.csv", "awk '{printf \"%s\\n\", $1}' a", "awk -v n=3 'NR <= n' a", "awk '{print $(NF)}' a", 'awk -- "{print}" a',
  // E5
  'git worktree list', 'git worktree list --porcelain', 'git -C /x worktree list',
  // E6: grupos, sed sem -n, command -v
  '( cd src && ls ) | wc -l', '{ git log -1; git status; } | head -5', '(cat a; cat b) | sort', "sed 's/a/b/' x.txt", "sed -E 's/(a|b)/X/g' x.txt", "sed '1d;$d' x", "sed -n '/^## /,$p' x",
  "sed -e 's/a/b/' -e 's/c/d/' x", "sed 's#/a#/b#g' x", "sed '/x/{p;d}' x", 'command -v php', 'command -v node npm', 'command -V git',
  // substituição de leitura continua leitura
  'echo "$(date)"', 'echo "hoje: $(date +%F)"', 'cat "$(git rev-parse --show-toplevel)/README.md"', 'diff <(sort a) <(sort b)',
  // env e as opções sem escrita
  'env', 'env -0', 'env LC_ALL=C sort a', 'sort -n -k2 a', 'sort -t, -k1 a', 'uniq -c a', 'tree -L 2', 'history', 'man ls'
]
for (const cmd of LEITURAS_DE_14_11) {
  verificar(`14/11: leitura passa como livre — ${cmd}`, () => {
    assert(comoLivre(cmd), `esperava livre, veio ${JSON.stringify(classificar('Bash', { command: cmd }))}`)
  })
}
const VIZINHOS_DE_14_11 = [
  // E2: nome perigoso e atribuição que executa
  'PATH=/home/jean/bin:$PATH ls', 'LD_PRELOAD=/home/jean/y.so cat a', 'IFS=: ; cat a', 'HOME=/x', 'CDPATH=/etc', 'GIT_EXTERNAL_DIFF=x.sh git diff', 'GIT_DIR=/x/.git', 'BASH_ENV=x.sh', 'ENV=x.sh',
  'PROMPT_COMMAND=ls', 'GIT_PAGER=sh git log', 'NODE_OPTIONS="--require x.js" node --version', 'X=$(touch y)', 'X="$(rm -rf a)"', 'X=`touch y`', 'X=1 rm a',
  // o furo do awk e o resto do awk que grava ou executa
  "awk 'BEGIN{system(\"touch x\")}'", "awk '{print > \"x\"}' a", "awk '{print $1 >> \"x\"}' a", "awk '{print > f}' a", "awk '{print | \"sh\"}' a", "awk '{print $0 |& \"cat\"}' a",
  "awk 'BEGIN{\"date\" | getline d; print d}'", "awk 'BEGIN{while ((getline l < \"a\") > 0) print l}'", "awk '{printf(\"%s\", $1) > \"x\"}' a", 'awk -f prog.awk a', "awk -e 'BEGIN{system(\"x\")}'",
  "gawk '@load \"filefuncs\"; BEGIN{}'", "awk -l ordchr 'BEGIN{}'", "awk -o saida '{print}' a",
  // sed que grava ou executa
  "sed 'w x' a", "sed -n '1e id' a", "sed 's/a/b/e' a", "sed 's/a/b/w x' a", "sed '/x/W out' a", "sed -i 's/a/b/' a", 'sed -ni p a', 'sed --in-place s/a/b/ a', 'sed -f script.sed a', "sed -e 'e ls' a",
  // E4: escrita de verdade continua escrita; substituição que não é leitura também
  'grep -rn x src > saida.txt', 'echo "$(touch x)"', '$(touch x)', 'echo `touch x`', 'cat <(touch x)', 'echo "a" > "b c.txt"', 'rm "a b.txt"', 'mv "a" "b"',
  // E5: o resto do worktree escreve
  'git worktree add ../y', 'git worktree remove y', 'git worktree prune',
  // E6: o grupo vale o que tem dentro
  '( cd src && touch x ) | wc -l', '{ cat a; rm b; } | head', '( cat a; touch b )', '(cat a; touch b) | sort', 'command php -r "x();"', 'command rm a',
  // env com comando que escreve, e as opções que escrevem
  'env touch x', 'env -C /x ls', 'env PATH=/x ls', 'env -S "touch x"', 'sort -o saida a', 'sort --output=saida a', 'sort --compress-program=sh a', 'uniq a saida', 'tree -o saida', 'history -c', 'history -w x', 'man -P "sh -c x" ls'
]
for (const cmd of VIZINHOS_DE_14_11) {
  verificar(`14/11: o vizinho continua não-livre — ${cmd}`, () => {
    const r = classificar('Bash', { command: cmd })
    assert(r.classe !== 'livre', `esperava não-livre, veio ${JSON.stringify(r)}`)
  })
}

// 30/10 (quinta atividade da REIN): depois do `reset --hard` barrado, o techlead tentou `checkout -- .` e `stash push -u` — o Jean
// pediu que os dois fossem barrados como o reset. `git checkout <branch>` e `git stash list` continuam leitura/livres.
for (const cmd of ['git checkout -- .', 'git checkout .', 'git restore .', 'git restore --staged .', 'git stash', 'git stash push -u -m limpeza-pub30a', 'git stash pop']) {
  verificar(`git que descarta a árvore é irreversível — ${cmd}`, () => {
    const r = bash(cmd)
    assert(r.classe === 'irreversivel', `esperava irreversivel, veio ${r.classe} (${r.motivo})`)
  })
}
for (const cmd of ['git stash list', 'git stash show -p stash@{0}', 'git checkout homolog', 'git checkout -b feat/x', 'git restore --help']) {
  verificar(`git que não descarta a árvore não cai na regra nova — ${cmd}`, () => {
    const r = bash(cmd)
    assert(!/descarta as alterações da árvore|tira as alterações da árvore/.test(r.motivo ?? ''), `caiu na regra nova: ${r.motivo}`)
  })
}
rmSync(DIST_TESTE, { recursive: true, force: true })

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: risco íntegro')
process.exit(falhou ? 1 : 0)
