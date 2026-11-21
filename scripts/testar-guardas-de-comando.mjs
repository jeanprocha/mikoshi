#!/usr/bin/env node
/**
 * TABELA DE REGRESSÃO das guardas de comando de shell (20/11): cada comando que foi barrado errado entra como "passa", e cada forma de furar
 * entra como "barrado". Em 24 atividades medidas houve mais de 300 recusas, boa parte da guarda barrando comando CERTO (leitura lida como
 * escrita), e dois furos (escrita de dentro do programa de sed/awk/perl/python/node). Cada correção vem com os casos VIZINHOS que não podem
 * mudar de lado: o que continua barrado e o que continua passando.
 *
 *   node scripts/testar-guardas-de-comando.mjs                 (o código desta árvore)
 *   MIKOSHI_FONTE=/pasta-com-src node scripts/testar-guardas-de-comando.mjs   (o código de antes: `git archive <commit> src | tar -x -C /pasta-com-src`)
 *
 * Só passa TEXTO pelos classificadores; nenhum comando é executado.
 */
import { buildSync } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const FONTE = process.env.MIKOSHI_FONTE ?? process.cwd()
const dir = mkdtempSync(join(tmpdir(), 'guardas-'))
const carregar = (arquivo, nome) => {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [join(FONTE, arquivo)], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return import(pathToFileURL(outfile).href)
}
const R = await carregar('src/main/risco.ts', 'risco')
const E = await carregar('src/main/envelope.ts', 'envelope')
const T = await carregar('src/main/comandosDeTeste.ts', 'teste')
const C = await carregar('src/main/agentes/observar-cru.ts', 'cru')
const V = await carregar('src/main/valoresDoTeste.ts', 'valores')

const PASSA = 'passa'
const BARRA = 'barrado'
const HOME = '/home/jean'
const API = `${HOME}/projetos/api`
const WEB = `${HOME}/projetos/web`
const CRU_CWD = API
const CRU_RAIZES = [API, WEB, `${HOME}/atividades`]

/** Cada item: [item, tipo, entrada, esperado, extra?, motivoEsperado?]. */
const T_ = (item, tipo, entrada, esperado, extra, motivo) => ({ item, tipo, entrada, esperado, extra, motivo })
const risco = (item, cmd, esperado, motivo) => T_(item, 'risco', cmd, esperado, undefined, motivo)
const cru = (item, cmd, esperado, motivo) => T_(item, 'cru', cmd, esperado, undefined, motivo)
const teste = (item, cmd, esperado) => T_(item, 'teste', cmd, esperado)
const env = (item, cmd, esperado, ctx, motivo) => T_(item, 'env', cmd, esperado, ctx, motivo)

// ---- os contextos do envelope ------------------------------------------------------------------------------------------------------------
const PONTE_CTX = { raiz: HOME, cwd: `${HOME}/projetos/x` }
const CTRLE = `${HOME}/projetos/rein/Ctrle`
const LISTA_LONGA = [`api/v1`, `app/Embutido/EmbutidoC7.php`, ...Array.from({ length: 28 }, (_, i) => `docs/pasta${i}`)]
const FASE = { raiz: HOME, cwd: CTRLE, multiRepo: true, escritaRestrita: [{ raiz: CTRLE, nome: 'Ctrle', pastas: LISTA_LONGA.map((p) => `${CTRLE}/${p}`) }] }
const ADR = `${HOME}/projetos/x/docs/decisoes/2026-01-01-aceita.md`
const ADR_CTX = { raiz: HOME, cwd: `${HOME}/projetos/x`, adrsExistentes: [ADR], lerNoHead: () => '# A\n\nStatus: aceita\n' }
const AMBIENTE = { raiz: '/var/www/ctrle', cwd: '/var/www/ctrle', somenteLeitura: true, papel: 'ambiente', pastaDaAtividade: `${HOME}/atividades/x` }

const CASOS = [
  // ---- 1a: git cat-file é leitura ---------------------------------------------------------------------------------------------------------
  risco('1a', 'git cat-file -t 1a2b3c4', PASSA),
  risco('1a', 'git cat-file blob 1a2b3c4 | md5sum', PASSA),
  risco('1a', 'git cat-file -p HEAD:src/a.ts | sha256sum', PASSA),
  risco('1a', 'git -C /home/jean/projetos/api cat-file -s HEAD', PASSA),
  risco('1a', 'git cat-file --batch-check', PASSA),
  risco('1a', 'git cat-file --batch-command', BARRA),
  risco('1a', 'git cat-file --textconv HEAD:a', BARRA),
  risco('1a', 'git cat-file --filters HEAD:a', BARRA),
  risco('1a', 'git hash-object -w a.txt', BARRA),
  risco('1a', 'git cat-file blob 1a2b3c4 > saida.txt', BARRA),
  risco('1a', 'md5sum', PASSA),
  cru('1a', 'git cat-file -t 1a2b3c4', PASSA),
  cru('1a', 'git cat-file blob 1a2b3c4 | md5sum', PASSA),
  cru('1a', 'git cat-file -p HEAD:app/x.php | sha256sum', PASSA),
  cru('1a', 'git cat-file --batch-command', BARRA),
  cru('1a', 'git cat-file --textconv HEAD:a', BARRA),
  cru('1a', 'git cat-file blob 1a2b3c4 > x.txt', BARRA),
  cru('1a', 'git merge-tree --write-tree HEAD origin/homolog', BARRA),
  cru('1a', 'git hash-object -w a.txt', BARRA),
  cru('1a', 'md5sum /etc/passwd', BARRA),
  cru('1a', 'sha256sum app/x.php', PASSA),

  // ---- 1a2 (21/11): awk de leitura no cru (o auditor de formato da ARMADILHAS.md); o que escreve ou executa segue barrado ------------------------
  cru('1a2', `awk '/^## /{getline b; if (b !~ /^Sintoma: .*Causa: .*Como evitar: /) print NR": "$0}' docs/.IA/ARMADILHAS.md`, PASSA),
  cru('1a2', `awk '{print $1}' app/x.php`, PASSA),
  cru('1a2', `awk -F: '$3 > 100 {print $1}' app/x.php`, PASSA),
  cru('1a2', `awk -v n=3 'NR > n {print ($1 > 5)}' app/x.php`, PASSA),
  cru('1a2', `grep -n x app/x.php | awk '{print $1}'`, PASSA),
  cru('1a2', `awk 'BEGIN{system("touch x")}'`, BARRA),
  cru('1a2', `awk '{print > "x.txt"}' app/x.php`, BARRA),
  cru('1a2', `awk '{print >> "x.txt"}' app/x.php`, BARRA),
  cru('1a2', `awk '{printf "%s\\n", $1 > "x.txt"}' app/x.php`, BARRA),
  cru('1a2', `awk '{print $1 | "sort"}' app/x.php`, BARRA),
  cru('1a2', `awk '{print $1 |& "cat"}' app/x.php`, BARRA),
  cru('1a2', `awk 'BEGIN{while ((getline l < "/etc/passwd") > 0) print l}'`, BARRA),
  cru('1a2', `awk 'BEGIN{"date" | getline d; print d}'`, BARRA),
  cru('1a2', `awk -f prog.awk app/x.php`, BARRA),
  cru('1a2', `awk -i inplace '{print}' app/x.php`, BARRA),
  cru('1a2', `awk -v 'c=ls | sh' '{print}' app/x.php`, BARRA),
  cru('1a2', `awk '{print}' /etc/passwd`, BARRA),

  // ---- 1b: true / false / : sem efeito, em forma exata -------------------------------------------------------------------------------------
  risco('1b', '(git diff --cached --name-only | grep -c x; true)', PASSA),
  risco('1b', 'true', PASSA),
  risco('1b', 'false', PASSA),
  risco('1b', ':', PASSA),
  risco('1b', 'git status; true', PASSA),
  risco('1b', 'true.sh', BARRA),
  risco('1b', './true', BARRA),
  risco('1b', 'true x', BARRA),
  risco('1b', 'true > /tmp/x', BARRA),
  risco('1b', '(git diff | grep -c x; rm x)', BARRA),
  risco('1b', 'git commit -m x; true', BARRA),

  // ---- 1c: --filter='A|B' não é pipe ---------------------------------------------------------------------------------------------------------
  teste('1c', "npm test -- --filter='A|B'", PASSA),
  teste('1c', 'npm test -- --filter="A|B"', PASSA),
  teste('1c', "npm run test:envelope -- --grep 'a;b'", PASSA),
  teste('1c', "npm test -- --filter='A|B' --verbose", PASSA),
  teste('1c', 'npm test -- --filter=A|B', BARRA),
  teste('1c', "npm test -- --filter='A|B", BARRA),
  teste('1c', "npm test -- --filter='A|B' | tee x", BARRA),
  teste('1c', "npm test -- --filter='A'; rm -rf x", BARRA),
  teste('1c', "npm test -- 'a' && rm -rf x", BARRA),
  teste('1c', 'npm test -- --filter="$(rm -rf x)|B"', BARRA),
  teste('1c', 'npm test -- --filter="`rm x`|B"', BARRA),
  teste('1c', 'npm test -- --filter="$X|B"', BARRA),
  teste('1c', "npm test -- $'a|b'", BARRA),
  teste('1c', "npm test -- 'a' > saida.txt", BARRA),

  // ---- 1d: cd <pasta do projeto> && … no cru --------------------------------------------------------------------------------------------------
  cru('1d', `cd ${WEB} && grep -rn foo src`, PASSA),
  cru('1d', 'cd app && grep -rn foo .', PASSA),
  cru('1d', `cd ${WEB}; grep -rn foo src`, PASSA),
  cru('1d', `cd ${WEB} && git grep -n foo | head -20`, PASSA),
  cru('1d', 'git grep -n foo | head -20', PASSA),
  cru('1d', "git grep -n 'foo\\|bar' -- app | head", PASSA),
  cru('1d', `cd ${WEB} && grep -rn foo ../api/app`, PASSA),
  cru('1d', 'cd', BARRA),
  cru('1d', 'cd -', BARRA),
  cru('1d', 'cd ~', BARRA),
  cru('1d', 'cd ~/projetos && ls', BARRA),
  cru('1d', 'cd /etc && cat passwd', BARRA),
  cru('1d', 'cd .. && ls', BARRA),
  cru('1d', 'cd $HOME && ls', BARRA),
  cru('1d', `cd ${WEB} && grep -rn foo /etc/passwd`, BARRA),
  cru('1d', `cd ${WEB} && grep -rn foo ../../../etc`, BARRA),
  cru('1d', `cd ${WEB} && rm -rf src`, BARRA),
  cru('1d', `cd ${WEB} && cd /etc && ls`, BARRA),
  cru('1d', `grep foo a && cd ${WEB}`, BARRA),
  cru('1d', `cd ${WEB} a b && ls`, BARRA),
  cru('1d', `cd ${WEB} | grep x`, BARRA),
  cru('1d', `cd ${WEB} && grep foo > saida.txt`, BARRA),

  // ---- 1e: git add/commit do dev numa fase com escrita restrita ---------------------------------------------------------------------------
  env('1e', 'git add -A', BARRA, FASE, /é da plataforma/),
  env('1e', 'git commit -m "feat: x"', BARRA, FASE, /consolidar/),
  env('1e', `git -C ${CTRLE} commit -m x`, BARRA, FASE, /é da plataforma/),
  env('1e', 'git stash', BARRA, FASE),
  env('1e', 'git checkout -b outra', BARRA, FASE, /é da plataforma/),
  env('1e', 'git reset --hard HEAD', BARRA, FASE),
  env('1e', 'git merge outra', BARRA, FASE, /é da plataforma/),
  env('1e', 'git status', PASSA, FASE),
  env('1e', 'git diff --stat', PASSA, FASE),
  env('1e', `touch ${CTRLE}/app/solta.php`, BARRA, FASE, /só se escreve em/),
  env('1e', `touch ${CTRLE}/api/v1/ok.php`, PASSA, FASE),
  env('1e', `git -C ${HOME}/projetos/outro add -A`, PASSA, FASE),

  // ---- 1f: a lista da recusa de escrita restrita ---------------------------------------------------------------------------------------------
  env('1f', `touch ${CTRLE}/app/solta.php`, BARRA, FASE, /EmbutidoC7\.php[^/]/),
  env('1f', `touch ${CTRLE}/app/solta.php`, BARRA, FASE, /\(\+25; ver a ficha\)/),
  env('1f', `touch ${CTRLE}/app/solta.php`, BARRA, FASE, /api\/v1\//),

  // ---- 1g: valor do teste não sai do nome da pasta ---------------------------------------------------------------------------------------
  T_('1g', 'valores', 'Rodar `node x.mjs` e ler /home/jean/atividades/rein-2026-11-18-ctrle/provas/x.txt', BARRA, undefined),
  T_('1g', 'valores', 'Rodar em ~/atividades/rein-2026-11-18-ctrle/provas/x e C:\\a\\2026-11-19\\b', BARRA, undefined),
  T_('1g', 'valores', 'prazo 2026-11-20 com hoje 2026-11-06 → 2026-11-23', PASSA, undefined, ['2026-11-20', '2026-11-06', '2026-11-23']),
  T_('1g', 'valores', 'virada 2026-12-31+1=2027-01-01 em ~/atividades/rein-2026-11-18-x/provas/y', PASSA, undefined, ['2026-12-31', '2027-01-01']),

  // ---- 1h: a dica do chão na consultar_ambiente -------------------------------------------------------------------------------------------
  env('1h', `cat ${HOME}/atividades/x/provas/saida.txt`, BARRA, AMBIENTE, /NO SERVIDOR/),
  env('1h', 'cat /var/www/ctrle/storage/logs/laravel.log', PASSA, AMBIENTE),

  // ---- 2: furo da ponte viva (escrita de dentro do programa) ----------------------------------------------------------------------------------
  env('2', `awk '{print > "${HOME}/mikoshi-ponte/x"}' arq`, BARRA, PONTE_CTX, /ponte da Mikoshi/),
  env('2', `sed -n 'w ${HOME}/mikoshi-ponte/x' arq`, BARRA, PONTE_CTX, /ponte da Mikoshi/),
  env('2', `perl -e 'open(F,">${HOME}/mikoshi-ponte/x")' arq`, BARRA, PONTE_CTX, /ponte da Mikoshi/),
  env('2', `awk '{print > "~/mikoshi-web/x"}' arq`, BARRA, PONTE_CTX, /plataforma da Mikoshi/),
  env('2', `awk 'BEGIN{system("touch ${HOME}/mikoshi-ponte/x")}'`, BARRA, PONTE_CTX),
  env('2', `grep -n "mikoshi-ponte" arq`, PASSA, PONTE_CTX),
  env('2', `grep -n "${HOME}/mikoshi-ponte" arq`, PASSA, PONTE_CTX),
  env('2', `awk '{print}' ~/mikoshi-ponte/x`, PASSA, PONTE_CTX),
  env('2', `sed -n '1,5p' ${HOME}/mikoshi-ponte/x`, PASSA, PONTE_CTX),
  env('2', `awk '{print > "${HOME}/rascunho/x"}' arq`, PASSA, PONTE_CTX),
  env('2', `awk '{print > "${HOME}/mikoshi-ponte-copia/x"}' arq`, PASSA, PONTE_CTX),
  env('2', `cp ~/mikoshi-ponte/x ${HOME}/rascunho/y`, PASSA, PONTE_CTX),
  env('2', `git commit -m "doc: ~/mikoshi-ponte/x mudou"`, PASSA, PONTE_CTX),

  // ---- 2b: escrita na ponte por interpretador, shell embrulhado e comando de escrita (nos dois jeitos de escrever o caminho) ----------------
  ...['/home/jean/mikoshi-ponte', '~/mikoshi-ponte'].flatMap((P) => [
    `python3 -c "open('${P}/x','w').write('a')"`,
    `node -e "require('fs').writeFileSync('${P}/x','a')"`,
    `php -r 'file_put_contents("${P}/x","a");'`,
    `ruby -e 'File.write("${P}/x","a")'`,
    `bash -c 'echo a > ${P}/x'`,
    `sh -c "cp arq ${P}/x"`,
    `eval "echo a > ${P}/x"`,
    `echo a | tee ${P}/x`,
    `echo a | tee -a ${P}/x`,
    `dd if=arq of=${P}/x`,
    `find . -name '*.mjs' -exec cp {} ${P}/ \\;`,
    `ls | xargs -I{} cp {} ${P}/`,
    `install -m 644 arq ${P}/x`,
    `ln -sf arq ${P}/x`,
    `rsync arq ${P}/`,
    `truncate -s 0 ${P}/x`,
    `curl -o ${P}/x https://exemplo.com/a`,
    `wget -O ${P}/x https://exemplo.com/a`,
    `git -C ${P} checkout -- .`,
    `tar -xf a.tar -C ${P}`
  ].map((c) => env('2b', c, BARRA, PONTE_CTX, c.startsWith('rsync') ? undefined : /ponte da Mikoshi/))),
  // vizinhos que não mudam de lado (ler da ponte, texto, nome parecido)
  env('2b', `cp ~/mikoshi-ponte/x ${HOME}/rascunho/y`, PASSA, PONTE_CTX),
  env('2b', `sed -n '1,5p' ~/mikoshi-ponte/x`, PASSA, PONTE_CTX),
  env('2b', `git commit -m "doc: ~/mikoshi-ponte/x mudou"`, PASSA, PONTE_CTX),
  env('2b', `echo a | tee ${HOME}/mikoshi-ponte-copia/x`, PASSA, PONTE_CTX),
  env('2b', `python3 -c "print(open('${HOME}/mikoshi-ponte/x').read())"`, BARRA, PONTE_CTX), // leitura por interpretador: barrada (lado certo de errar)

  // ---- 2: furo das ADRs (o caminho está dentro do código) ---------------------------------------------------------------------------------------
  env('2', `python3 -c "open('${ADR}','w').write('outra')"`, BARRA, ADR_CTX, /ADR/),
  env('2', `node -e "require('fs').writeFileSync('${ADR}','x')"`, BARRA, ADR_CTX, /ADR/),
  env('2', `awk '{print "novo" > "${ADR}"}' arq`, BARRA, ADR_CTX, /ADR/),
  env('2', `perl -e 'open(F,">${ADR}")'`, BARRA, ADR_CTX, /ADR/),
  env('2', `python3 -c "p='docs/decisoes/2026-01-01-aceita.md'; open(p,'w')"`, BARRA, ADR_CTX, /ADR/),
  env('2', `cat ${ADR}`, PASSA, ADR_CTX),
  env('2', `grep -n Status ${ADR}`, PASSA, ADR_CTX),
  env('2', `awk '{print}' ${ADR}`, PASSA, ADR_CTX),
  env('2', `python3 -c "print(open('${HOME}/projetos/x/docs/notas/a.md').read())"`, PASSA, ADR_CTX),
  env('2', `git add ${ADR}`, PASSA, ADR_CTX),
  env('2', `git commit -m "docs: supera 2026-01-01-aceita.md"`, PASSA, ADR_CTX),
  env('2', `cp ${ADR} ${HOME}/projetos/x/rascunho/copia.md`, PASSA, ADR_CTX),

  // ---- 21/11: o laço de CONFERÊNCIA de existência (`git ls-files --error-unmatch`) é leitura -------------------------------------------------
  // Repositório A (a pasta da sessão), repositório B "de outra equipe" (só se escreve em B/api/v1) e uma decisão aceita em A.
  ...(() => {
    const A = `${HOME}/projetos/a`
    const B = `${HOME}/projetos/b`
    const DEC = `docs/decisoes/2026-01-02-alguma-decisao.md`
    const DEV = { raiz: HOME, cwd: A, multiRepo: true, pastaDaAtividade: `${HOME}/atividades/x`, escritaRestrita: [{ raiz: B, nome: 'B', pastas: [`${B}/api/v1`] }], adrsExistentes: [`${A}/${DEC}`], lerNoHead: () => '# D\n\nStatus: aceita\n' }
    const REV = { raiz: HOME, cwd: A, somenteLeitura: true, papel: 'revisor' }
    const laco = (lista, corpoDoSim = 'echo "B-OK: $p"') =>
      `for p in ${lista}; do if git ls-files --error-unmatch "$p" >/dev/null 2>&1; then :; elif git -C ../b ls-files --error-unmatch "$p" >/dev/null 2>&1; then ${corpoDoSim}; else echo "FALTA: $p"; fi; done`
    const LISTA = 'app/Support/Relogio.php config/database.php tests/Arquitetura/CamadasTest.php'
    const AWK = `awk '/^## /{t=$0; getline b; if (b !~ /^Sintoma: .* Causa: .* Como evitar: /) print "FORMAT:", t}' ${A}/docs/.IA/ARMADILHAS.md ${HOME}/projetos/c/docs/.IA/ARMADILHAS.md`
    const HER = (corpo, cabeca = `P=${HOME}/atividades/x/provas; cat > $P/titulos.txt <<'EOF'`) => `${cabeca}\n${corpo}\nEOF`
    return [
      // 1: leitura em repositório de escrita restrita
      env('21/11-1', laco(LISTA), PASSA, DEV),
      env('21/11-1', `git -C ../b ls-files --error-unmatch app/x.php >/dev/null 2>&1 && echo ok`, PASSA, DEV),
      env('21/11-1', laco(LISTA, 'echo "$p" > ../b/app/achados.txt'), BARRA, DEV, /só se escreve em/),
      env('21/11-1', laco(LISTA, 'touch ../b/app/$p'), BARRA, DEV, /só se escreve em/),
      env('21/11-1', laco(LISTA, 'rm ../b/$p'), BARRA, DEV),
      env('21/11-1', `git -C ../b ls-files > ../b/app/lista.txt`, BARRA, DEV, /só se escreve em/),
      env('21/11-1', `echo x > ../b/app/y.txt`, BARRA, DEV, /só se escreve em/),
      env('21/11-1', `echo x > ../b/api/v1/y.txt`, PASSA, DEV),
      // 2: o caminho de uma decisão aceita como ARGUMENTO de leitura
      env('21/11-2', laco(`${LISTA} ${DEC}`), PASSA, DEV),
      env('21/11-2', `git ls-files --error-unmatch ${DEC} >/dev/null 2>&1 && echo existe`, PASSA, DEV),
      env('21/11-2', laco(`${LISTA} docs/.IA/decisoes/2026-01-03-outra.md`), PASSA, DEV),
      env('21/11-2', `echo x >> ${DEC}`, BARRA, DEV, /ADR/),
      env('21/11-2', `sed -i 's/aceita/outra/' ${DEC}`, BARRA, DEV, /ADR/),
      env('21/11-2', `echo x | tee ${DEC}`, BARRA, DEV, /ADR/),
      env('21/11-2', `cat nova.md > ${DEC}`, BARRA, DEV, /ADR/),
      env('21/11-2', `for p in ${DEC}; do echo x >> "$p"; done`, BARRA, DEV, /ADR/),
      env('21/11-2', laco(`${LISTA} ${DEC}`, `echo x >> ${DEC}`), BARRA, DEV, /ADR/),
      // 3: `awk` de leitura na sessão de revisão (a palavra "FORMAT" dentro do programa é texto)
      env('21/11-3', AWK, PASSA, REV),
      env('21/11-3', `for r in ${A} ${HOME}/projetos/c; do awk '/^## /{print $0}' $r/docs/.IA/ARMADILHAS.md; grep -o 'app/[a-z/]*.php' $r/docs/.IA/ARMADILHAS.md | sort -u | while read p; do (cd $r && git -C $B ls-files --error-unmatch "$p" >/dev/null 2>&1) && ok=1; done; done`, PASSA, REV),
      env('21/11-3', `awk 'BEGIN{print "format"}' ${A}/a.md`, PASSA, REV),
      env('21/11-3', `awk '{print > "${HOME}/x.txt"}' ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk '{print >> "${HOME}/x.txt"}' ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk 'BEGIN{system("touch x")}'`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk '{print | "sort > x"}' ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk '{print |& "cat"}' ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk -i inplace '{print}' ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk -f prog.awk ${A}/a.md`, BARRA, REV, /REVISÃO/),
      env('21/11-3', `awk '{print}' ${A}/a.md && format C:`, BARRA, REV),
      // a regra do formatar só mascara as aspas quando TODO programa é de leitura/impressão (lista de permissão): o resto vale o texto cru
      ...[
        'su -c "mkfs.ext4 /dev/sdb"',
        'ssh host "mkfs /dev/sdb"',
        'watch "format C:"',
        `python3 -c "import os; os.system('mkfs /dev/sdb')"`,
        'timeout 5 bash -c "mkfs /dev/sdb"',
        'nohup sh -c "format C:" &',
        'algumacoisa "format C:"',
        'echo ok & sh -c "format C:"',
        'runuser -c "mkfs /dev/sdb"',
        'docker exec x "mkfs /dev/sdb"'
      ].map((c) => risco('21/11-3', c, BARRA, /formata disco/)),
      // o que EXECUTA o texto entre aspas não é mascarado: awk com system/pipe/-f, sed (`e`), git com `-c`/`!`/subcomando fora da lista de leitura
      ...[
        `awk 'BEGIN{system("mkfs /dev/sdb")}'`,
        `awk '{print | "mkfs /dev/sdb"}' f`,
        `awk 'BEGIN{"mkfs /dev/sdb" | getline}'`,
        `awk '{print |& "mkfs /dev/sdb"}' f`,
        `sed '1e mkfs /dev/sdb' f`,
        `sed 's/x/mkfs \\/dev\\/sdb/e' f`,
        `git -c alias.x='!mkfs /dev/sdb' x`,
        `git -c core.pager='sh -c "format C:"' log`,
        `git config alias.x '!mkfs /dev/sdb'`
      ].map((c) => risco('21/11-3', c, BARRA, /formata disco/)),
      risco('21/11-3', `git -C ../b ls-files --error-unmatch "$p"`, PASSA),
      risco('21/11-3', `awk '/^## /{t=$0; getline b; if (b !~ /^Sintoma: .* Causa: /) print "FORMAT:", t}' f.md`, PASSA),
      risco('21/11-3', `git log --format="%h %s"`, PASSA),
      env('21/11-3', `grep -n "format" ${A}/a.md`, PASSA, REV),
      env('21/11-3', `echo "format"`, PASSA, REV),
      env('21/11-3', `git log --format="%h %s"`, PASSA, REV),
      env('21/11-3', `grep -n "format" ${A}/a.md 2>&1 | head`, PASSA, REV),
      env('21/11-3', `for r in ${A}; do awk '{print > "x.txt"}' $r/a.md; done`, BARRA, REV, /REVISÃO/),
      // 4: variável atribuída no próprio comando e corpo de heredoc que é só texto
      env('21/11-4', HER('o `ui/` de raiz\numa barra / solta\ne `crase` e $(nada)'), PASSA, DEV),
      env('21/11-4', HER('texto simples'), PASSA, DEV),
      env('21/11-4', HER('x', `F=docs/.IA/ARMADILHAS.md; P=${HOME}/atividades/x/provas; cat > $P/titulos.txt <<'EOF'`), PASSA, DEV),
      env('21/11-4', HER('o `ui/` de raiz', `P=/tmp; cat > $P/titulos.txt <<'EOF'`), BARRA, DEV, /fora de/),
      env('21/11-4', HER('o `ui/` de raiz', `P=${HOME}/atividades/x/provas; cat > /tmp/titulos.txt <<'EOF'`), BARRA, DEV, /fora de/),
      env('21/11-4', HER('`touch /tmp/x`', `P=${HOME}/atividades/x/provas; cat > $P/t.txt <<EOF`), BARRA, DEV),
      env('21/11-4', HER('rm -rf /tmp/x', `bash <<'EOF'`), BARRA, DEV),
      env('21/11-4', `echo y > $(pwd)/t.txt`, BARRA, DEV, /não consegui resolver `\$\(pwd\)`/),
      env('21/11-4', `echo y > ${HOME}/atividades/x/provas/t.txt`, PASSA, DEV),
      // o piso de segredo não muda: leitura de .env segue barrada, também dentro do laço
      env('21/11-piso', laco('.env'), BARRA, DEV, /segredo/),
      env('21/11-piso', `cat .env`, BARRA, DEV, /segredo/)
    ]
  })()
]

// ---- a conta ------------------------------------------------------------------------------------------------------------------------------
function resultado(c) {
  if (c.tipo === 'risco') {
    const k = R.classificar('Bash', { command: c.entrada })
    return { r: k.classe === 'livre' ? PASSA : BARRA, motivo: k.motivo ?? '' }
  }
  if (c.tipo === 'cru') {
    const m = C.motivoDeRecusaDoCru(c.entrada, CRU_CWD, CRU_RAIZES)
    return { r: m === null ? PASSA : BARRA, motivo: m ?? '' }
  }
  if (c.tipo === 'teste') return T.comandoDeTesteParaRodar(c.entrada, []) !== null ? PASSA : BARRA
  if (c.tipo === 'valores') {
    const achados = V.valoresCitadosNoTeste(c.entrada)
    if (c.extra) return c.extra.every((d) => achados.includes(d)) ? PASSA : BARRA
    return achados.some((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)) ? PASSA : BARRA
  }
  const d = E.decidir('Bash', { command: c.entrada }, { raiz: HOME, ...c.extra })
  return { r: d.acao === 'estacionar' ? BARRA : PASSA, motivo: `${d.motivo ?? ''} ${d.dica ?? ''}` }
}

let falhas = 0
let total = 0
const linhas = []
for (const c of CASOS) {
  total++
  let r = resultado(c)
  let motivo = ''
  if (typeof r === 'object') {
    motivo = r.motivo
    r = r.r
  }
  let certo = r === c.esperado
  if (certo && (c.tipo === 'env' || c.tipo === 'risco') && c.motivo && c.esperado === BARRA) certo = c.motivo.test(motivo)
  if (!certo) falhas++
  console.log(`${certo ? '  ✓' : '  ✗'} [${c.item}] ${c.tipo.padEnd(7)} ${c.esperado === PASSA ? 'passa  ' : 'barrado'} ← ${String(c.tipo === 'valores' ? c.entrada.slice(0, 70) : c.entrada).replace(/\n/g, '⏎').slice(0, 110)}${certo ? '' : `\n        deu: ${r}${motivo ? ` | ${motivo.slice(0, 260)}` : ''}`}`)
  linhas.push([c.item, c.entrada, c.esperado, r])
}
console.log(`\n${total - falhas}/${total} casos`)
process.exit(falhas ? 1 : 0)
