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
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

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

const { decidir } = await import(pathToFileURL(resolve(bundle ?? 'ponte/envelope.bundle.mjs')).href)

const RAIZ = '/home/jean'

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

let falhou = 0
for (const [rotulo, [ferramenta, entrada], esperado, ctxExtra] of CASOS) {
  const d = decidir(ferramenta, entrada, { raiz: RAIZ, ...ctxExtra })
  const ok =
    esperado === 'liberar'
      ? d.acao === 'liberar'
      : esperado === 'copia'
        ? d.acao === 'liberar-com-copia'
        : d.acao === 'estacionar' && semAcento(d.motivo).includes(esperado)
  if (!ok) {
    falhou++
    console.log(
      `FALHOU  ${rotulo}\n        esperado: ${esperado}\n        veio: ${JSON.stringify(d)}`
    )
  }
}

/** Os motivos tem acento e o console do Windows nem sempre; comparar sem. */
function semAcento(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

console.log(`${CASOS.length - falhou}/${CASOS.length} casos passaram`)
if (falhou) process.exit(1)
