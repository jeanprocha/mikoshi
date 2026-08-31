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
  // Documenta um buraco ANTIGO, que este trabalho achou e nao consertou: o
  // extrairCaminhos do risco.ts descarta token que comeca com "/" (heranca das
  // chaves do Windows, tipo `/s`), entao caminho absoluto do Linux nunca vira
  // alvo de copia — a remocao passa, so que sem lixeira. E buraco na PROMESSA
  // de guardar o original, nao na permissao; consertar mudaria tambem o
  // caminho local, onde hoje isso vira cartao para o Jean.
  [
    'buraco conhecido: rm com caminho absoluto passa SEM copia',
    bash('rm /home/jean/lixo.txt'),
    'liberar'
  ],
  ['chao: til expande para a home remota', bash('ls ~/projetos'), 'liberar'],

  ['fora do chao: cat /etc/hosts', bash('cat /etc/hosts'), 'esta fora de /home/jean'],
  [
    'fora do chao: escrever em /tmp',
    ['Write', { file_path: '/tmp/x', content: 'y' }],
    'esta fora de /home/jean'
  ],
  ['fora do chao: subir com ../', bash('cat ../../etc/hosts'), 'sobe para fora'],
  // Outro achado antigo nao consertado: as regras de piso casam a PALAVRA em
  // qualquer posicao, entao `passwd` dentro de `/etc/passwd` dispara a regra de
  // usuarios. Estaciona certo, pelo motivo errado — e o mesmo formato afeta
  // `ssh`/`rsync` citados como argumento (`grep ssh vigia.log`). Consertar pede
  // ancorar em posicao de comando, que e cirurgia maior que estas duas.
  [
    'buraco conhecido: /etc/passwd casa a regra de usuarios, nao a de caminho',
    bash('cat ../../etc/passwd'),
    'mexe no sistema'
  ],

  // ------------------------------------------------------------ o piso, §5.3
  ['piso: git push', bash('git push origin develop'), 'so o Jean empurra'],
  ['piso: git -C <pasta> push', bash('git -C /home/jean/projetos/dkt push'), 'so o Jean empurra'],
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
    'so o Jean empurra',
    { somenteLeitura: true }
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
  ['cron: sudo crontab -l ainda e sudo', bash('sudo crontab -l'), 'mexe no sistema']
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
