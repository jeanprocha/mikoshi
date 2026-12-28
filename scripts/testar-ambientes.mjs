/**
 * A suite do modelo de ambientes do DKT (docs/G8.8-AMBIENTE-DKT.md,
 * docs/G8.8-LEVANTAMENTO.md — Fase 2 do plano G.8.8a).
 *
 * Mesmo princípio do `testar-envelope.mjs`: o alvo é o BUNDLE
 * (`ponte/ambientes.bundle.mjs`), não o `.ts` — é o bundle que vai para a VPS
 * pela ponte, e o `ambientes.ts` embrulha o `envelope.ts` inteiro dentro
 * (`comandoRemotoPermitido` chama `decidir` de lá), então rodar contra o
 * bundle também prova que os dois compilam juntos.
 *
 * Fixture: uma pasta de projeto TEMPORÁRIA, com `.IA/environment/
 * ambientes.json` e `.env.ambientes` de mentira — nunca os valores reais do
 * DKT (que, na data desta suíte, ainda nem existem — ver G8.8-LEVANTAMENTO.md
 * §4/§6).
 *
 *   npm run test:ambientes
 */
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const bundle = process.env.AMBIENTES_BUNDLE
if (!bundle) {
  execSync('npm run --silent build:ponte:ambientes', { stdio: 'inherit' })
}

const { lerAmbientes, lerCredenciais, guardaSql, comandoRemotoPermitido, comandoRemotoDeEscrita, caminhosRelativosDeEscrita } = await import(
  pathToFileURL(resolve(bundle ?? 'ponte/ambientes.bundle.mjs')).href
)

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${detalhe}` : ''}`)
  }
}

/** Os motivos têm acento e o console do Windows nem sempre; comparar sem. */
function semAcento(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

// ------------------------------------------------------------- a fixture
const projeto = mkdtempSync(join(tmpdir(), 'ambientes-dkt-'))
mkdirSync(join(projeto, '.IA', 'environment'), { recursive: true })

const AMBIENTES_JSON = {
  homologacao: {
    host: 'dkt-homologacao',
    pasta: '/var/www/br',
    branchBase: 'develop',
    banco: { credencial: 'HOMOLOGACAO_DB' },
    leituraExtra: ['/var/log/nginx']
  },
  producao: {
    host: 'dkt-producao',
    pasta: '/var/www/br',
    branchBase: 'master',
    leituraExtra: ['/var/log/nginx']
  }
}
writeFileSync(
  join(projeto, '.IA', 'environment', 'ambientes.json'),
  JSON.stringify(AMBIENTES_JSON, null, 2)
)
writeFileSync(
  join(projeto, '.env.ambientes'),
  [
    'VPN_USUARIO=sfa_gw',
    'VPN_SENHA=segredo-de-mentira',
    'HOMOLOGACAO_DB_HOST=db-fixture',
    'HOMOLOGACAO_DB_PORT=1433',
    'HOMOLOGACAO_DB_NAME=SFA_WEB_DESENV_FIXTURE',
    'HOMOLOGACAO_DB_USER=usuario-fixture',
    'HOMOLOGACAO_DB_PASS=senha-fixture-nao-e-real',
    '# comentário e linha em branco abaixo não quebram o parser',
    ''
  ].join('\n')
)

try {
  // --------------------------------------------------------- lerAmbientes
  {
    const ambientes = lerAmbientes(projeto)
    conferir(
      'lerAmbientes: le homologacao e producao',
      ambientes.homologacao?.host === 'dkt-homologacao' && ambientes.producao?.branchBase === 'master',
      JSON.stringify(ambientes)
    )
    conferir(
      'lerAmbientes: producao sem banco (so leitura, sem consulta SQL direta)',
      ambientes.producao.banco === undefined
    )
    conferir(
      'lerAmbientes: homologacao carrega o nome da credencial, nao o valor',
      ambientes.homologacao.banco?.credencial === 'HOMOLOGACAO_DB'
    )
    conferir(
      'lerAmbientes: leituraExtra chega como lista',
      Array.isArray(ambientes.homologacao.leituraExtra) &&
        ambientes.homologacao.leituraExtra[0] === '/var/log/nginx'
    )
  }

  // pasta sem ambientes.json: erro claro em PT-BR, nao excecao muda
  {
    const semArquivo = mkdtempSync(join(tmpdir(), 'ambientes-vazio-'))
    try {
      lerAmbientes(semArquivo)
      conferir('lerAmbientes: pasta sem arquivo lanca erro', false, 'nao lancou')
    } catch (e) {
      conferir(
        'lerAmbientes: pasta sem arquivo lanca erro claro',
        /não encontrei/.test(e.message) && /ambientes\.json/.test(e.message),
        e.message
      )
    }
    rmSync(semArquivo, { recursive: true, force: true })
  }

  // schema invalido: falta campo obrigatorio
  {
    const invalido = mkdtempSync(join(tmpdir(), 'ambientes-invalido-'))
    mkdirSync(join(invalido, '.IA', 'environment'), { recursive: true })
    writeFileSync(
      join(invalido, '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({ homologacao: { host: 'x' } })
    )
    try {
      lerAmbientes(invalido)
      conferir('lerAmbientes: schema invalido lanca erro', false, 'nao lancou')
    } catch (e) {
      conferir(
        'lerAmbientes: schema invalido aponta o campo que falta',
        /pasta/.test(e.message),
        e.message
      )
    }
    rmSync(invalido, { recursive: true, force: true })
  }

  // --------------------------------------------------------- lerCredenciais
  {
    const cred = lerCredenciais(projeto)
    conferir(
      'lerCredenciais: le todas as chaves esperadas',
      cred.VPN_USUARIO === 'sfa_gw' &&
        cred.VPN_SENHA === 'segredo-de-mentira' &&
        cred.HOMOLOGACAO_DB_HOST === 'db-fixture' &&
        cred.HOMOLOGACAO_DB_PORT === '1433' &&
        cred.HOMOLOGACAO_DB_NAME === 'SFA_WEB_DESENV_FIXTURE' &&
        cred.HOMOLOGACAO_DB_USER === 'usuario-fixture' &&
        cred.HOMOLOGACAO_DB_PASS === 'senha-fixture-nao-e-real',
      'faltou alguma chave (valores nao impressos de proposito)'
    )
    // Nota: este teste NUNCA imprime os valores lidos, so compara booleano —
    // "nunca exibir valor de segredo" vale ate na propria suite.
  }
  {
    const semEnv = mkdtempSync(join(tmpdir(), 'ambientes-sem-env-'))
    try {
      lerCredenciais(semEnv)
      conferir('lerCredenciais: sem .env.ambientes lanca erro', false, 'nao lancou')
    } catch (e) {
      conferir(
        'lerCredenciais: sem .env.ambientes lanca erro claro',
        /não encontrei/.test(e.message) && /\.env\.ambientes/.test(e.message),
        e.message
      )
    }
    rmSync(semEnv, { recursive: true, force: true })
  }

  // --------------------------------------------------------------- guardaSql
  //
  // Endurecida na revisão de 2026-09-07 (docs/G8.8-AMBIENTE-DKT.md): a
  // credencial de homologação é db_owner (escrita plena), então esta guarda
  // deixou de ser cinto de segurança redundante e passou a ser a única
  // trava. Um caso por regra nova, junto dos antigos.
  {
    const casos = [
      // --- aceitos: TOP presente no SELECT final, sem nada proibido
      ['SELECT TOP 10 * FROM portal_updates', true],
      ['  select top 5 id, nome from usuarios  ', true],
      ['WITH cte AS (SELECT 1 AS x) SELECT TOP 5 * FROM cte', true],
      ['SELECT DISTINCT TOP 20 nome FROM usuarios', true],
      // --- já cobertos antes desta revisão
      ['DELETE FROM usuarios', false],
      ['SELECT 1; DROP TABLE usuarios', false],
      ['EXEC xp_cmdshell \'dir\'', false],
      ['UPDATE usuarios SET nome = 1', false],
      ['', false],
      // --- sem TOP: agora recusado (antes era aceito)
      ['SELECT id, nome FROM usuarios', false],
      ['WITH cte AS (SELECT 1 AS x) SELECT * FROM cte', false],
      // --- TOP só dentro de subconsulta não conta para o SELECT final
      ['SELECT * FROM usuarios WHERE id IN (SELECT TOP 5 id FROM outros)', false],
      // --- comentário de linha
      ['SELECT TOP 10 * FROM usuarios -- comentario', false],
      // --- comentário de bloco
      ['SELECT TOP 10 /* comentario */ * FROM usuarios', false],
      // --- INTO cria tabela
      ['SELECT TOP 10 * INTO nova_tabela FROM usuarios', false],
      // --- ; em posição final (não só no meio)
      ['SELECT TOP 10 * FROM usuarios;', false],
      // --- palavras novas da lista ampliada
      ['SELECT TOP 10 * FROM usuarios WHERE nome = MERGE', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = GRANT', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = REVOKE', false],
      ['SELECT TOP 10 nome, DENY FROM usuarios', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = BACKUP', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = RESTORE', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = SHUTDOWN', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = RECONFIGURE', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = DBCC', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = KILL', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = WAITFOR', false],
      ['SELECT TOP 10 * FROM OPENROWSET(\'x\', \'y\', \'z\')', false],
      ['SELECT TOP 10 * FROM OPENQUERY(linkedserver, \'select 1\')', false],
      ['SELECT TOP 10 * FROM OPENDATASOURCE(\'x\', \'y\')', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = BULK', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = CREATE', false],
      ['SELECT TOP 10 * FROM usuarios WHERE nome = USE', false],
      // --- tamanho máximo
      [`SELECT TOP 10 ${'a'.repeat(4100)} FROM usuarios`, false]
    ]
    for (const [query, esperadoOk] of casos) {
      const r = guardaSql(query)
      conferir(
        `guardaSql: ${JSON.stringify(query.length > 80 ? query.slice(0, 80) + '…' : query)} -> ${esperadoOk ? 'aceita' : 'recusa'}`,
        r.ok === esperadoOk,
        JSON.stringify(r).slice(0, 300)
      )
    }
    // --- dialeto MariaDB/MySQL (a ficha da tela, 2026-10-21): LIMIT no fim em vez de TOP
    const casosMariadb = [
      ['SELECT COUNT(*) AS n FROM os3_tipo_os LIMIT 1', true],
      ["SELECT (SELECT COUNT(*) FROM cadgeral WHERE tipocadgeral LIKE '%C%') c LIMIT 1", true],
      ['SELECT id FROM t ORDER BY id LIMIT 10 OFFSET 20', true],
      ['SELECT id FROM t LIMIT 5, 10', true],
      ['SELECT CAST(x AS CHAR CHARACTER SET utf8mb4) FROM t LIMIT 1', true],
      ['SELECT id FROM t', false],
      ['SELECT TOP 10 id FROM t', false],
      ['SELECT * FROM t WHERE id IN (SELECT id FROM u LIMIT 5)', false],
      ['SELECT id FROM t # comentario', false],
      ["SELECT LOAD_FILE('/etc/passwd') LIMIT 1", false],
      ['SELECT SLEEP(30) LIMIT 1', false],
      ["SELECT BENCHMARK(1000000, MD5('x')) LIMIT 1", false],
      ["SELECT GET_LOCK('x', 10) LIMIT 1", false],
      ['SELECT id FROM t LOCK IN SHARE MODE LIMIT 1', false],
      ['SELECT id FROM t FOR UPDATE LIMIT 1', false],
      ["SELECT id INTO OUTFILE '/tmp/x' FROM t LIMIT 1", false],
      ['SELECT user, authentication_string FROM mysql.user LIMIT 5', false],
      ['SELECT * FROM `mysql`.`user` LIMIT 5', false],
      ['SELECT 1 LIMIT 1; DROP TABLE t', false],
      ['DELETE FROM t LIMIT 1', false]
    ]
    for (const [query, esperadoOk] of casosMariadb) {
      const r = guardaSql(query, 'mariadb')
      conferir(
        `guardaSql mariadb: ${JSON.stringify(query.slice(0, 80))} -> ${esperadoOk ? 'aceita' : 'recusa'}`,
        r.ok === esperadoOk,
        JSON.stringify(r).slice(0, 300)
      )
    }
    // Barra invertida fora de aspas é comando do cliente `mariadb`, não SQL; dentro de aspas é texto.
    for (const [query, esperadoOk] of [
      ['SELECT 1 \\r SELECT 2 LIMIT 1', false],
      ['SELECT 1 \\! true LIMIT 1', false],
      ['SELECT 1 \\. arquivo LIMIT 1', false],
      ['SELECT 1\\g SELECT 2 LIMIT 1', false],
      // com NO_BACKSLASH_ESCAPES o texto fecha na segunda aspa e a barra fica fora
      ["SELECT 'a\\' \\! true' LIMIT 1", false],
      ['SELECT `a\\` \\! true LIMIT 1', false],
      ["SELECT id FROM t WHERE nome = 'a\\\\b' LIMIT 1", true],
      ["SELECT id FROM t WHERE nome = 'it\\'s' LIMIT 1", true],
      ['SELECT "linha\\n" AS x LIMIT 1', true]
    ]) {
      const r = guardaSql(query, 'mariadb')
      conferir(`guardaSql mariadb (barra): ${JSON.stringify(query)} -> ${esperadoOk ? 'aceita' : 'recusa'}`, r.ok === esperadoOk, JSON.stringify(r))
    }
    conferir('guardaSql: sem dialeto continua SQL Server (TOP obrigatório)', guardaSql('SELECT id FROM t LIMIT 1').ok === false)

    // Cada recusa tem que vir com motivo específico, nunca genérico.
    const generico = guardaSql('DELETE FROM x')
    conferir(
      'guardaSql: motivo de recusa nunca é genérico ("recusado" cru)',
      generico.ok === false && generico.motivo !== 'recusado' && generico.motivo.length > 10,
      JSON.stringify(generico)
    )
  }

  // ------------------------------------------------- comandoRemotoPermitido
  {
    const homolog = lerAmbientes(projeto).homologacao
    const casos = [
      ['cat .env', 'estacionar', 'toca segredo'],
      ['sudo tail -n 50 storage/logs/laravel.log', 'estacionar', 'mexe no sistema'],
      ['rm storage/logs/laravel.log', 'estacionar', null],
      ['tail -n 200 storage/logs/laravel.log', 'liberar', null],
      ['php artisan about', 'liberar', null],
      // config:show virou leitura (2026-10-21), com a trava de segredo junto
      ['php artisan config:show fonte.dados', 'liberar', null],
      ['php artisan config:show app.env', 'liberar', null],
      ['php artisan config:show database.connections.mysql.collation', 'liberar', null],
      ['php artisan config:show filesystems.disks.s3.bucket', 'liberar', null],
      ['php artisan config:show fonte', 'estacionar', 'grupo inteiro'],
      ['php artisan config:show app.key', 'estacionar', 'chave de segredo'],
      ['php artisan config:show app.previous_keys', 'estacionar', 'chave de segredo'],
      ['php artisan config:show filesystems.disks.s3.secret', 'estacionar', 'chave de segredo'],
      ['php artisan config:show database.connections.mysql', 'estacionar', 'folha conhecida'],
      ['php artisan config:show database.connections.mysql.url', 'estacionar', 'folha conhecida'],
      ['cat bootstrap/cache/config.php', 'estacionar', 'toca segredo'],
      ['grep APP_ENV bootstrap/cache/config.php', 'estacionar', 'toca segredo'],
      ['php artisan route:list --name=api', 'liberar', null],
      ['php artisan migrate:status --path=database/migrations', 'liberar', null],
      ['php artisan about --only=environment', 'liberar', null],
      // 2026-10-22: leituras que a fase 0 da REIN viu recusadas por engano
      ['php artisan config:show filesystems.anexos', 'liberar', null],
      ['php artisan config:show logging.channels.daily.level', 'liberar', null],
      ['php artisan config:show services.mailgun', 'estacionar', 'folha conhecida'],
      ['php artisan config:show mail.mailers.smtp', 'estacionar', 'folha conhecida'],
      // 26/10 (REIN): padrão de grep começando em "/" foi lido como caminho (guarda do consultar_ambiente e da publicação)
      ["grep -c '/ctrle7/6.6.0/' index.html", 'liberar', null],
      ["grep -o '/ctrle7/[^\"]*' index.html", 'liberar', null],
      ["grep -c '/ctrle7/6.6.0/' /var/www/html/c7/web/6.6.0/index.html", 'estacionar', 'fora de'],
      ["grep -rn --include '*.js' -e '/assets/' -e '/ctrle7/' .", 'liberar', null],
      ['php -m', 'liberar', null],
      ['php --ini', 'liberar', null],
      ['php -i', 'estacionar', null],
      ['curl -s -o /dev/null -w "%{http_code}" https://homolog.exemplo/up', 'liberar', null],
      ['curl -s -o /tmp/pagina.html https://homolog.exemplo/up', 'estacionar', null],
      ['git merge-base --is-ancestor abc123 origin/homolog', 'liberar', null],
      ['git rev-list --count abc123..origin/homolog', 'liberar', null],
      // a recusa por "não é leitura" diz o papel certo, e não "sessão de REVISÃO"
      ['php artisan migrate', 'estacionar', 'consulta a ambiente compartilhado'],
      ["php artisan tinker --execute=\"echo config('app.env');\"", 'estacionar', null]
    ]
    for (const [comandoTeste, esperadoAcao, trechoMotivo] of casos) {
      const d = comandoRemotoPermitido(homolog, comandoTeste)
      const acaoOk = esperadoAcao === 'liberar' ? d.acao === 'liberar' : d.acao === 'estacionar'
      const motivoOk = trechoMotivo ? d.acao === 'estacionar' && semAcento(d.motivo).includes(trechoMotivo) : true
      conferir(
        `comandoRemotoPermitido: "${comandoTeste}" -> ${esperadoAcao}`,
        acaoOk && motivoOk,
        JSON.stringify(d)
      )
    }
  }

  // ------------------------------------------------- comandoRemotoDeEscrita
  // A escrita em homologação (2026-10-21): só com `escrita: true`, um passo por
  // ok, o piso de sempre e o chão em `pasta` + `escritaExtra`.
  {
    const base = { host: 'h', pasta: '/var/www/html/c7/api', branchBase: 'homolog' }
    const comEscrita = { ...base, escrita: true, escritaExtra: ['/var/www/html/c7/web'] }
    const casos = [
      [base, 'chmod g+s storage/logs', 'estacionar', 'nao aceita escrita'],
      [comEscrita, 'chmod g+s storage/logs', 'liberar', null],
      [comEscrita, 'rm -rf /var/www/html/c7/web/6.6.0.anterior-f129eb5', 'liberar', null],
      [comEscrita, 'chmod g+s storage && chmod g+s storage/logs', 'estacionar', 'um passo por ok'],
      [comEscrita, 'chmod g+s storage; rm x', 'estacionar', 'um passo por ok'],
      [comEscrita, 'cat .env', 'estacionar', 'toca segredo'],
      [comEscrita, 'sudo systemctl reload nginx', 'estacionar', 'mexe no sistema'],
      [comEscrita, 'chown atualizador storage', 'estacionar', null],
      [comEscrita, 'cp storage/x /etc/nginx/sites-available/y', 'estacionar', 'fora de']
    ]
    for (const [amb, cmd, esperado, trecho] of casos) {
      const d = comandoRemotoDeEscrita(amb, cmd)
      const acaoOk = esperado === 'liberar' ? d.acao !== 'estacionar' : d.acao === 'estacionar'
      const motivoOk = trecho ? d.acao === 'estacionar' && semAcento(d.motivo).includes(trecho) : true
      conferir(`comandoRemotoDeEscrita: "${cmd}"${amb.escrita ? '' : ' (sem escrita)'} -> ${esperado}`, acaoOk && motivoOk, JSON.stringify(d))
    }
  }

  // ------------------------------------------------- caminhosRelativosDeEscrita (26/10, REIN)
  // Num ambiente COM escritaExtra, o relativo de mv/cp/rm/ln cairia em <pasta> (os comandos rodam com `cd '<pasta>' && …`).
  {
    const base = { host: 'h', pasta: '/var/www/html/c7/api', branchBase: 'homolog', escrita: true }
    const comExtra = { ...base, escritaExtra: ['/var/www/html/c7/web'] }
    const casos = [
      [comExtra, 'mv 6.6.0 6.6.0.anterior', ['6.6.0', '6.6.0.anterior']],
      [comExtra, 'mv /var/www/html/c7/web/6.6.0 /var/www/html/c7/web/6.6.0.anterior', []],
      [comExtra, 'mv /var/www/html/c7/web/6.6.0 antigo', ['antigo']],
      [comExtra, 'rm -rf -- velho /var/www/html/c7/web/x', ['velho']],
      [comExtra, 'cp -a ./a /var/www/html/c7/web/b', ['./a']],
      [comExtra, 'ln -sfn 6.6.0.novo /var/www/html/c7/web/atual', []],
      [comExtra, 'ln -sfn /var/www/html/c7/web/6.6.0.novo atual', ['atual']],
      [comExtra, 'mv ~/x $HOME/y', []],
      [comExtra, 'chmod -R g+w 6.6.0', []],
      [comExtra, 'VAR=1 rm velho', ['velho']],
      [base, 'mv 6.6.0 6.6.0.anterior', []]
    ]
    for (const [amb, cmd, esperado] of casos) {
      const r = caminhosRelativosDeEscrita(amb, cmd)
      conferir(`caminhosRelativosDeEscrita: "${cmd}"${amb.escritaExtra ? '' : ' (sem escritaExtra)'} -> [${esperado.join(', ')}]`, JSON.stringify(r) === JSON.stringify(esperado), JSON.stringify(r))
    }
  }

  // escrita só aceita true/false
  {
    const ruim = mkdtempSync(join(tmpdir(), 'ambientes-escrita-'))
    mkdirSync(join(ruim, '.IA', 'environment'), { recursive: true })
    writeFileSync(join(ruim, '.IA', 'environment', 'ambientes.json'), JSON.stringify({ h: { host: 'x', pasta: '/p', branchBase: 'b', escrita: 'sim' } }))
    try {
      lerAmbientes(ruim)
      conferir('lerAmbientes: escrita que não é booleano é recusada', false, 'nao lancou')
    } catch (e) {
      conferir('lerAmbientes: escrita que não é booleano é recusada', /escrita/.test(e.message), e.message)
    }
    rmSync(ruim, { recursive: true, force: true })
  }

  // publicacao (PENDENCIAS-V3 1.31, 30/10): a receita de publicação como dado da ficha.
  {
    const dir = mkdtempSync(join(tmpdir(), 'ambientes-publicacao-'))
    mkdirSync(join(dir, '.IA', 'environment'), { recursive: true })
    const arq = join(dir, '.IA', 'environment', 'ambientes.json')
    const base = { host: 'x', pasta: '/p', branchBase: 'b' }
    const receita = { receita: ['Api por troca de pastas', 'Web por build e troca de pasta'], build: { Ctrle7Web: 'npm run build' }, naoTocar: ['.env', 'storage'], git: 'nunca', reload: 'sudo systemctl reload php8.5-fpm', backup: '.pub<NN>' }
    writeFileSync(arq, JSON.stringify({ h: { ...base, publicacao: receita }, so: { ...base, publicacao: { receita: ['um passo'] } }, sem: base }))
    const lidos = lerAmbientes(dir)
    conferir('lerAmbientes: publicacao é lida inteira', JSON.stringify(lidos.h.publicacao) === JSON.stringify(receita), JSON.stringify(lidos.h.publicacao))
    conferir('lerAmbientes: publicacao só com receita fica só com receita', JSON.stringify(lidos.so.publicacao) === JSON.stringify({ receita: ['um passo'] }), JSON.stringify(lidos.so.publicacao))
    conferir('lerAmbientes: sem publicacao o campo nem existe', !('publicacao' in lidos.sem), JSON.stringify(lidos.sem))
    for (const [nome, ruim, re] of [
      ['receita vazia', { receita: [] }, /receita/],
      ['receita que não é lista', { receita: 'texto' }, /receita/],
      ['git que não é "nunca"', { receita: ['x'], git: 'sempre' }, /git/],
      ['build que não é objeto', { receita: ['x'], build: ['npm run build'] }, /build/],
      ['reload vazio', { receita: ['x'], reload: ' ' }, /reload/]
    ]) {
      writeFileSync(arq, JSON.stringify({ h: { ...base, publicacao: ruim } }))
      try {
        lerAmbientes(dir)
        conferir(`lerAmbientes: publicacao com ${nome} é recusada`, false, 'nao lancou')
      } catch (e) {
        conferir(`lerAmbientes: publicacao com ${nome} é recusada`, re.test(e.message), e.message)
      }
    }
    rmSync(dir, { recursive: true, force: true })
  }

  // comandosDeVerificacao (2026-10-25): campo irmão de comandosDeTeste, lido do mesmo ambientes.json
  {
    const dir = mkdtempSync(join(tmpdir(), 'ambientes-verificacao-'))
    mkdirSync(join(dir, '.IA', 'environment'), { recursive: true })
    const arq = join(dir, '.IA', 'environment', 'ambientes.json')
    const base = { host: 'x', pasta: '/p', branchBase: 'b' }
    writeFileSync(arq, JSON.stringify({ h: { ...base, comandosDeVerificacao: ['npm run types:check', 'npm run lint'] }, sem: base }))
    const lidos = lerAmbientes(dir)
    conferir('lerAmbientes: comandosDeVerificacao é lido como veio', JSON.stringify(lidos.h.comandosDeVerificacao) === JSON.stringify(['npm run types:check', 'npm run lint']), JSON.stringify(lidos.h))
    conferir('lerAmbientes: sem comandosDeVerificacao o campo nem existe (nada muda)', !('comandosDeVerificacao' in lidos.sem), JSON.stringify(lidos.sem))
    writeFileSync(arq, JSON.stringify({ h: { ...base, comandosDeVerificacao: 'npm run lint' } }))
    try {
      lerAmbientes(dir)
      conferir('lerAmbientes: comandosDeVerificacao que não é lista é recusado', false, 'nao lancou')
    } catch (e) {
      conferir('lerAmbientes: comandosDeVerificacao que não é lista é recusado', /comandosDeVerificacao/.test(e.message), e.message)
    }
    rmSync(dir, { recursive: true, force: true })
  }

  // ------------------------------------------------------- ponte/ambiente.mjs
  //
  // Dublês de `ssh`, `php` e `sudo` no PATH — nunca a rede real, nunca o
  // vpn.sh de verdade (que precisa de `snx`/systemd, inexistentes nesta
  // máquina de desenvolvimento). O que se prova aqui é o CÓDIGO desta ponte:
  // truncamento, timeout, e que nenhum segredo sai por stdout/stderr/JSON —
  // não o comportamento de rede real, que só existe na VPS (ver relatório).
  {
    const fakesDir = mkdtempSync(join(tmpdir(), 'ambiente-dubles-'))

    /**
     * Escreve um dublê `<nome>.mjs`. Não é executado direto (nem POSIX nem
     * Windows tratam `.mjs` como executável) — `ambiente.mjs` reconhece a
     * extensão e roda com `node <caminho> <args...>` sozinho
     * (`normalizarComando`), o que funciona igual nos dois SOs sem depender
     * de PATH, PATHEXT nem shebang.
     */
    function criarDuble(nome, corpoJs) {
      const caminho = join(fakesDir, `${nome}.mjs`)
      writeFileSync(caminho, corpoJs)
      return caminho
    }

    // ssh: o script (último argv) manda no comportamento — nunca o host, que
    // nem existe de verdade (ambientes.json da fixture usa hosts de mentira).
    const caminhoSsh = criarDuble(
      'ssh',
      `
      const script = process.argv[process.argv.length - 1] || ''
      if (script.includes("tar -C '")) {
        // enviar_ao_ambiente: o tar chega pelo stdin; o dublê conta os bytes e responde como o "wc -l" remoto.
        let n = 0
        process.stdin.on('data', (d) => (n += d.length))
        process.stdin.on('end', () => {
          if (script.includes('JA_EXISTE')) { process.stderr.write("mkdir: cannot create directory: File exists\\n"); process.exit(1) }
          process.stdout.write((n > 0 ? '2' : '0') + '\\n'); process.exit(0)
        })
      } else if (script === 'hostname') { process.stdout.write('fake-host\\n'); process.exit(0)
      } else if (script.includes('FAKESSH_LENTO')) {
        setTimeout(() => { process.stdout.write('nunca deveria sair\\n'); process.exit(0) }, 5000)
      } else if (script.includes('FAKESSH_GRANDE')) {
        process.stdout.write('L'.repeat(300000), () => process.exit(0))
      } else if (script.includes('FAKESSH_FALHA')) {
        process.stderr.write('falha simulada do dublê\\n'); process.exit(3)
      } else {
        process.stdout.write('SAIDA: ' + script + '\\n'); process.exit(0)
      }
      `
    )

    // php: argv = [node, php-fake.mjs, consulta.php, pastaProjeto, credencial, queryBase64].
    // Nunca lê .env.ambientes de verdade — só decide pelo conteúdo da query,
    // decodificada, que já passou pela guardaSql antes de chegar aqui.
    const caminhoPhp = criarDuble(
      'php',
      `
      const queryB64 = process.argv[5] || ''
      const query = Buffer.from(queryB64, 'base64').toString('utf8')
      function responder(obj) { process.stdout.write(JSON.stringify(obj) + '\\n') }
      if (query.includes('FAKEPHP_LENTO')) {
        setTimeout(() => { responder({ ok: true, linhas: [], truncado: false }); process.exit(0) }, 5000)
      } else if (query.includes('FAKEPHP_FALHA')) {
        responder({ ok: false, erro: 'a consulta falhou (dublê)' }); process.exit(1)
      } else if (query.includes('FAKEPHP_MUITAS_LINHAS')) {
        const linhas = Array.from({ length: 600 }, (_, i) => ({ n: i }))
        responder({ ok: true, linhas: linhas.slice(0, 500), truncado: true })
      } else {
        responder({ ok: true, linhas: [{ ok: 1 }], truncado: false })
      }
      `
    )

    // mariadb: argv = [--defaults-file=<cnf>, -B, -e, <script>, <base>] (o `--defaults-file` PRIMEIRO: substitui o ~/.my.cnf do usuário). Registra no FAKE_LOG o
    // que recebeu (sem a senha), prova que a senha só está no arquivo de opções e responde em TSV, como o `-B`.
    const caminhoMariadb = criarDuble(
      'mariadb',
      `
      import { appendFileSync, readFileSync } from 'node:fs'
      const args = process.argv.slice(2)
      const cnf = (args.find((a) => a.startsWith('--defaults-file=')) || '').slice('--defaults-file='.length)
      const opcoes = cnf ? readFileSync(cnf, 'utf8') : ''
      const senhaNoArgv = args.some((a) => a.includes('S3nh4-Fake'))
      const script = args[args.indexOf('-e') + 1] || ''
      if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, 'mariadb base=' + args[args.length - 1] + ' senhaNoCnf=' + opcoes.includes('S3nh4-Fake') + ' senhaNoArgv=' + senhaNoArgv + ' defaultsFilePrimeiro=' + args[0].startsWith('--defaults-file=') + ' mysqlHome=' + (process.env.MYSQL_HOME ? 'fixado' : 'solto') + ' travas=' + (args.includes('--binary-mode') && args.includes('--skip-reconnect')) + ' script=' + script + '\\n')
      if (script.includes('FAKEMARIADB_FALHA')) { process.stderr.write("ERROR 1045 (28000): Access denied, eco da senha S3nh4-Fake'x\\n"); process.exit(1) }
      process.stdout.write('tipos_os\\tnome\\tvazio\\n4\\tcom\\\\ttab\\tNULL\\n'); process.exit(0)
      `
    )

    // sudo: só existe para `vpn.sh subir`/`descer` (nunca `estado`, que roda
    // sem sudo). Desde a Fase 4 `vpn.sh subir` não recebe credencial nenhuma
    // por STDIN (o `/etc/snx-rs/dkt.conf` da VPS já tem usuário/senha
    // embutidos) — o dublê só confirma que NADA chega por STDIN e responde
    // "conectada"/"desconectada" conforme o subcomando (último argv).
    const caminhoSudo = criarDuble(
      'sudo',
      `
      import { appendFileSync } from 'node:fs'
      let entrada = ''
      process.stdin.on('data', (d) => (entrada += d))
      process.stdin.on('end', () => {
        const subcomando = process.argv[process.argv.length - 1] || ''
        // Registro de quem chamou: prova que projeto que não é o DKT nunca toca a VPN dele.
        if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, 'sudo ' + subcomando + '\\n')
        if (process.env.FAKE_SUDO_FALHA === '1') {
          process.stderr.write('nao consegui conectar (dublê)\\n')
          process.exit(1)
        }
        // Prova que NENHUM byte chega por STDIN nesta chamada (Fase 4: sem
        // credencial nenhuma passando por aqui).
        if (entrada.length > 0) {
          process.stderr.write('dublê recebeu ' + entrada.length + ' byte(s) por STDIN — nao deveria receber nenhum\\n')
          process.exit(1)
        }
        process.stdout.write((subcomando === 'descer' ? 'desconectada' : 'conectada') + ' (dublê)\\n')
        process.exit(0)
      })
      `
    )

    // Timeouts encurtados só para o teste do relógio não segurar a suíte —
    // o valor de produção (60s) é o default quando a variável não existe. TEM
    // que ser setada ANTES do import: `ambiente.mjs` lê a env var uma vez só,
    // na carga do módulo (ESM é avaliado uma vez e fica em cache).
    process.env.AMBIENTE_TIMEOUT_COMANDO_MS = '2000'
    // Caminho ABSOLUTO dos dublês, não PATH: esta máquina de desenvolvimento
    // (Windows) já tem `sudo.exe` (nativo do Windows 11) e `ssh.exe`
    // (Git/OpenSSH) de verdade, então um dublê PATH-based perderia sempre
    // para eles. Apontar direto para o dublê é o que sobra — `ambiente.mjs`
    // reconhece a extensão `.mjs` e roda com `node` (`normalizarComando`),
    // então nem precisa de PATHEXT nem de shell (ver relatório da Fase 3).
    process.env.AMBIENTE_SUDO_CMD = caminhoSudo
    process.env.AMBIENTE_SSH_CMD = caminhoSsh
    process.env.AMBIENTE_PHP_CMD = caminhoPhp
    process.env.AMBIENTE_MARIADB_CMD = caminhoMariadb

    // A VPN por projeto (2026-10-21): fichas de acesso e lista de projetos de
    // mentira. A fixture acima é o DKT (sem ficha: a snx-rs de sempre); entram
    // um projeto openvpn3 (o caso da REIN), um sem VPN e um de ficha estragada.
    const acessos = mkdtempSync(join(tmpdir(), 'ambiente-acessos-'))
    const fakeLog = join(fakesDir, 'chamadas.log')
    const novoProjeto = (nome) => {
      const pasta = mkdtempSync(join(tmpdir(), `ambiente-${nome}-`))
      mkdirSync(join(pasta, 'docs', '.IA', 'environment'), { recursive: true })
      writeFileSync(
        join(pasta, 'docs', '.IA', 'environment', 'ambientes.json'),
        JSON.stringify({ homologacao: { host: `${nome}-homologacao`, pasta: '/var/www/html/c7', branchBase: 'homolog' } })
      )
      return pasta
    }
    const projetoOpenvpn = novoProjeto('rein')
    const projetoSemVpn = novoProjeto('semvpn')
    const projetoFichaRuim = novoProjeto('fichaRuim')
    const projetoPerfilRuim = novoProjeto('perfilRuim')
    const ficha = (apelido, conteudo) => {
      mkdirSync(join(acessos, apelido, 'vpn'), { recursive: true })
      writeFileSync(join(acessos, apelido, 'vpn', 'config.json'), conteudo)
    }
    ficha('rein', JSON.stringify({ tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] }))
    ficha('fichaRuim', '{ isto não é json')
    ficha('perfilRuim', JSON.stringify({ tipo: 'openvpn3', perfil: 'um perfil; rm -rf /' }))
    const projetosJson = join(acessos, 'projetos.json')
    writeFileSync(
      projetosJson,
      JSON.stringify([
        { apelido: 'dkt', pasta: projeto },
        { apelido: 'rein', pasta: projetoOpenvpn },
        { apelido: 'semvpn', pasta: projetoSemVpn },
        { apelido: 'fichaRuim', pasta: projetoFichaRuim },
        { apelido: 'perfilRuim', pasta: projetoPerfilRuim }
      ])
    )
    // openvpn3: `estado` diz "de pé." só com FAKE_OPENVPN3_DE_PE=1; `subir` falha com FAKE_OPENVPN3_FALHA=1.
    const caminhoOpenvpn3 = criarDuble(
      'openvpn3',
      `
      import { appendFileSync } from 'node:fs'
      const [perfil, acao] = process.argv.slice(2)
      if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, 'openvpn3 ' + perfil + ' ' + acao + '\\n')
      if (acao === 'estado') { process.stdout.write('VPN ' + perfil + ': ' + (process.env.FAKE_OPENVPN3_DE_PE === '1' ? 'de pé.' : 'fora.') + '\\n'); process.exit(0) }
      if (acao === 'subir' && process.env.FAKE_OPENVPN3_FALHA === '1') { process.stderr.write('VPN ' + perfil + ': não conectou em 60 s (dublê)\\n'); process.exit(1) }
      process.stdout.write('VPN ' + perfil + ': ' + acao + ' (dublê)\\n'); process.exit(0)
      `
    )
    process.env.AMBIENTE_ACESSOS_DIR = acessos
    process.env.AMBIENTE_PROJETOS_JSON = projetosJson
    process.env.AMBIENTE_OPENVPN3_SH = caminhoOpenvpn3
    process.env.FAKE_LOG = fakeLog
    /** As chamadas de VPN feitas dentro de `fn` (openvpn3 e sudo), em ordem. */
    const chamadasDuranteA = async (fn) => {
      writeFileSync(fakeLog, '')
      const r = await fn()
      const linhas = readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean)
      return { r, linhas }
    }

    // Um projeto sem VPN com escrita ligada em homologação (avaliarEscrita/comandoEscrita).
    const projetoEscrita = mkdtempSync(join(tmpdir(), 'ambiente-escrita-'))
    mkdirSync(join(projetoEscrita, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(
      join(projetoEscrita, 'docs', '.IA', 'environment', 'ambientes.json'),
      JSON.stringify({
        homologacao: { host: 'escrita-homologacao', pasta: '/var/www/html/c7/api', branchBase: 'homolog', escrita: true },
        producao: { host: 'escrita-producao', pasta: '/var/www/html/c7/api', branchBase: 'master' }
      })
    )

    // A pasta que vai para o ambiente (um "dist"), e uma com cara de segredo dentro.
    mkdirSync(join(projetoEscrita, 'dist', 'assets'), { recursive: true })
    writeFileSync(join(projetoEscrita, 'dist', 'index.html'), '<html></html>')
    writeFileSync(join(projetoEscrita, 'dist', 'assets', 'index-abc.js'), 'console.log(1)')
    mkdirSync(join(projetoEscrita, 'comSegredo'), { recursive: true })
    writeFileSync(join(projetoEscrita, 'comSegredo', 'index.html'), 'x')
    writeFileSync(join(projetoEscrita, 'comSegredo', '.env.local'), 'X=1')

    const { estado, vpnSubir, vpnDescer, comando, sql, vpnDoProjeto, avaliarEscrita, comandoEscrita, avaliarEnvio, enviarParaAmbiente, avaliarPlano, comandoDeProvaSemCartao, envioDeProvaSemCartao, fonteDoBanco, prefixosDoBancoNoTexto } = await import(
      pathToFileURL(resolve('ponte/ambiente.mjs')).href
    )

    try {
      // --- 05/11: o aviso do teto não some quando há saída parcial
      {
        const { textoDaSaida } = await import(pathToFileURL(resolve('ponte/ambiente.mjs')).href)
        conferir(
          'textoDaSaida: com saída parcial, o aviso do teto vem no fim; sem saída, só o aviso; sem matar, a saída',
          textoDaSaida('linha 1', true, 300000).endsWith('(o comando não terminou em 300000ms e foi morto: a saída acima é parcial)') &&
            textoDaSaida('', true, 300000) === '(o comando não terminou em 300000ms e foi morto)' &&
            textoDaSaida('linha 1', false, 300000) === 'linha 1' &&
            textoDaSaida('', false, 300000) === '(sem saída)',
          textoDaSaida('linha 1', true, 300000)
        )
      }
      // --- comando(): sucesso passa direto e prova o `cd` para a pasta do ambiente
      {
        const r = await comando(projeto, 'homologacao', 'tail -n 200 storage/logs/laravel.log')
        conferir(
          'ambiente.mjs comando(): sucesso — passa pela VPN (dublê) e roda por SSH (dublê)',
          r.ok === true && r.saida.includes('/var/www/br') && r.saida.includes('tail -n 200'),
          JSON.stringify(r)
        )
      }

      // --- comando(): recusado pelo envelope ANTES de qualquer SSH/VPN
      {
        const r = await comando(projeto, 'homologacao', 'cat .env')
        conferir(
          'ambiente.mjs comando(): recusado (.env) nunca chega a subir VPN nem a rodar SSH',
          r.ok === false && semAcento(r.saida).includes('recusado') && semAcento(r.saida).includes('toca segredo'),
          JSON.stringify(r)
        )
      }

      // --- comando(): ambiente inexistente
      {
        const r = await comando(projeto, 'inexistente', 'echo oi')
        conferir(
          'ambiente.mjs comando(): ambiente desconhecido devolve mensagem clara com as opcoes',
          r.ok === false && r.saida.includes('inexistente') && r.saida.includes('homologacao'),
          JSON.stringify(r)
        )
      }

      // --- comando(): saída truncada em 200 KB, mantendo o FIM
      {
        const r = await comando(projeto, 'homologacao', 'echo FAKESSH_GRANDE')
        const cabe = Buffer.byteLength(r.saida, 'utf8') <= 200 * 1024
        conferir(
          'ambiente.mjs comando(): saida grande vem truncada, cabendo no limite de 200 KB',
          r.truncado === true && cabe,
          `bytes=${Buffer.byteLength(r.saida, 'utf8')} truncado=${r.truncado}`
        )
      }

      // --- comando(): timeout não trava a suíte e devolve mensagem clara
      {
        const antes = Date.now()
        const r = await comando(projeto, 'homologacao', 'echo FAKESSH_LENTO')
        const duracao = Date.now() - antes
        conferir(
          'ambiente.mjs comando(): comando que nao termina a tempo e cortado, sem travar',
          r.ok === false && duracao < 5000 && /2000ms|não terminou/.test(r.saida),
          `duracao=${duracao}ms saida=${JSON.stringify(r.saida).slice(0, 200)}`
        )
      }

      // --- sql(): sucesso devolve as linhas do banco (dublê do php)
      {
        const r = await sql(projeto, 'homologacao', 'SELECT TOP 1 * FROM portal_updates')
        conferir(
          'ambiente.mjs sql(): sucesso devolve as linhas em JSON',
          r.ok === true && r.saida.includes('"ok":1'),
          JSON.stringify(r)
        )
      }

      // --- sql(): recusado pela guarda ANTES de rodar o php
      {
        const r = await sql(projeto, 'homologacao', 'DELETE FROM usuarios')
        conferir(
          'ambiente.mjs sql(): recusado por guardaSql nunca chega a rodar o php',
          r.ok === false && semAcento(r.saida).includes('recusado'),
          JSON.stringify(r)
        )
      }

      // --- sql(): ambiente sem banco (produção)
      {
        const r = await sql(projeto, 'producao', 'SELECT 1')
        conferir(
          'ambiente.mjs sql(): ambiente sem banco (producao) recusa com mensagem clara',
          r.ok === false && semAcento(r.saida).includes('nao tem banco'),
          JSON.stringify(r)
        )
      }

      // --- sql(): resultado grande vem marcado truncado (o php dublê já corta em 500)
      {
        const r = await sql(projeto, 'homologacao', "SELECT TOP 600 'FAKEPHP_MUITAS_LINHAS' AS marca")
        conferir('ambiente.mjs sql(): resultado com mais de 500 linhas vem truncado', r.truncado === true, JSON.stringify(r))
      }

      // --- O SEGREDO NUNCA APARECE NA SAÍDA ---
      //
      // Desde a Fase 4 `vpnSubir()` não lê mais VPN_USUARIO/VPN_SENHA (o
      // `/etc/snx-rs/dkt.conf` da VPS já tem as duas embutidas) — o dublê de
      // sudo nem aceita bytes por STDIN (falha se receber algo, ver acima).
      // Este bloco confere, ainda assim, que a fixture "segredo-de-mentira"
      // (que existe em `.env.ambientes` só porque `lerCredenciais` é uma
      // função genérica testada à parte) nunca escapa em NENHUM resultado.
      {
        const resultados = await Promise.all([
          vpnSubir(),
          comando(projeto, 'homologacao', 'tail -n 5 storage/logs/laravel.log'),
          sql(projeto, 'homologacao', 'SELECT 1')
        ])
        const tudo = JSON.stringify(resultados)
        conferir(
          'ambiente.mjs: o segredo (VPN_SENHA) nunca aparece em nenhuma saida',
          !tudo.includes('segredo-de-mentira'),
          '(nao mostrando o valor aqui de proposito, so o veredito)'
        )
        conferir(
          'ambiente.mjs vpnSubir(): dublê de sudo confirma "conectada" sem receber nada por stdin',
          resultados[0].ok === true && resultados[0].saida.includes('conectada'),
          JSON.stringify(resultados[0])
        )
      }

      // --- vpnDescer(): também passa pelo dublê de sudo, sem argumento nenhum de credencial
      {
        const r = await vpnDescer()
        conferir('ambiente.mjs vpnDescer(): roda o dublê de sudo e devolve ok', r.ok === true, JSON.stringify(r))
      }

      // --- comando()/sql(): ao fim de uma operação, a VPN é derrubada de
      // novo (Fase 4 — "sobe, opera, desce, sempre"). Neste ambiente de
      // teste `vpn.sh estado` (chamado direto, sem dublê) sempre falha, e
      // `comVpn` trata isso como "não estava de pé" — então o dublê de
      // `descer` É chamado ao fim de toda operação. Não dá para observar o
      // efeito de rede real aqui (não existe de verdade nesta máquina); o
      // que se prova é que a chamada de derrubada acontece e não quebra o
      // resultado da operação (ver relatório para a prova ao vivo na VPS).
      {
        const r = await comando(projeto, 'homologacao', 'php artisan about')
        conferir(
          'ambiente.mjs comando(): ciclo sobe-opera-desce nao quebra o resultado da operacao',
          r.ok === true,
          JSON.stringify(r)
        )
      }

      // --- vpnSubir(): quando o "sudo"/vpn.sh falha, o motivo chega e nada trava
      {
        process.env.FAKE_SUDO_FALHA = '1'
        const r = await comando(projeto, 'homologacao', 'echo oi')
        delete process.env.FAKE_SUDO_FALHA
        conferir(
          'ambiente.mjs comando(): VPN que nao sobe barra o comando com mensagem clara (sem tentar SSH)',
          r.ok === false && semAcento(r.saida).includes('VPN nao subiu'),
          JSON.stringify(r)
        )
      }

      // --- estado(): a checagem de VPN usa `vpn.sh estado` DIRETO (sem
      // sudo, sem override — só `subir`/`descer` passam por
      // AMBIENTE_SUDO_CMD). Nesta máquina de desenvolvimento não há
      // `snx`/systemd nem como rodar um `.sh` — não há como fingir isso de
      // forma honesta sem a VPS de verdade (ver relatório). O que se prova
      // aqui é que essa falha REAL não derruba a chamada nem vaza stack cru.
      {
        const r = await estado(projeto)
        conferir(
          'ambiente.mjs estado(): VPN "caida" (sem vpn.sh real nesta máquina) nao derruba a chamada',
          r.ok === true && typeof r.saida === 'string' && r.saida.length > 0,
          r.saida
        )
        conferir(
          'ambiente.mjs estado(): lista os dois ambientes do ambientes.json',
          r.saida.includes('homologacao') && r.saida.includes('producao'),
          r.saida
        )
        // Regressão real encontrada na VPS (2026-09-07): o "ping" interno ao
        // banco (`estado()` chamando `sqlSemVpn` com uma consulta fixa)
        // esqueceu de levar TOP depois que guardaSql passou a exigi-lo — a
        // guarda rejeitava a PRÓPRIA consulta de saúde do estado(). O dublê
        // de php aceita qualquer coisa que não contenha os marcadores
        // especiais, então este caso prova que a consulta interna SOBREVIVE
        // à guarda (nunca aparece como "recusado:" na saída de homologacao).
        conferir(
          'ambiente.mjs estado(): o ping interno ao banco nao e recusado pela propria guardaSql',
          !r.saida.includes('homologacao.banco: não responde — recusado'),
          r.saida
        )
      }

      // ------------------------------------------- a VPN é a do projeto (2026-10-21)
      {
        const tipos = [projeto, projetoOpenvpn, projetoSemVpn, projetoFichaRuim, projetoPerfilRuim].map(
          (p) => vpnDoProjeto(p).tipo
        )
        conferir(
          'vpnDoProjeto: DKT sem ficha = snx-rs; openvpn3 pela ficha; sem ficha = nenhuma; ficha estragada ou perfil ruim = invalida',
          JSON.stringify(tipos) === JSON.stringify(['snx-rs', 'openvpn3', 'nenhuma', 'invalida', 'invalida']),
          JSON.stringify(tipos)
        )
        conferir('vpnDoProjeto: o perfil do openvpn3 vem da ficha', vpnDoProjeto(projetoOpenvpn).perfil === 'ReinVPN')
      }

      // openvpn3 fora: sobe a do projeto, roda, derruba — e a do DKT nunca é tocada
      {
        const { r, linhas } = await chamadasDuranteA(() => comando(projetoOpenvpn, 'homologacao', 'git rev-parse HEAD'))
        conferir(
          'comando() openvpn3, VPN fora: estado, subir e descer da VPN do projeto, nesta ordem',
          r.ok === true && JSON.stringify(linhas) === JSON.stringify(['openvpn3 ReinVPN estado', 'openvpn3 ReinVPN subir', 'openvpn3 ReinVPN descer']),
          JSON.stringify({ r, linhas })
        )
        conferir('comando() openvpn3: o SSH rodou na pasta do ambiente', r.saida.includes('/var/www/html/c7'), r.saida)
        conferir('comando() openvpn3: a VPN do DKT (sudo vpn.sh) nunca e chamada', !linhas.some((l) => l.startsWith('sudo')), JSON.stringify(linhas))
      }

      // openvpn3 já de pé (o Jean ligou à mão): nem subir nem descer, para não encurtar a janela dele
      {
        process.env.FAKE_OPENVPN3_DE_PE = '1'
        const { r, linhas } = await chamadasDuranteA(() => comando(projetoOpenvpn, 'homologacao', 'git rev-parse HEAD'))
        delete process.env.FAKE_OPENVPN3_DE_PE
        conferir(
          'comando() openvpn3, VPN ja de pe: so confere o estado — sem subir (que rearmaria o desligamento) e sem descer',
          r.ok === true && JSON.stringify(linhas) === JSON.stringify(['openvpn3 ReinVPN estado']),
          JSON.stringify({ r, linhas })
        )
      }

      // openvpn3 que não sobe: o motivo chega e o SSH não roda
      {
        process.env.FAKE_OPENVPN3_FALHA = '1'
        const { r, linhas } = await chamadasDuranteA(() => comando(projetoOpenvpn, 'homologacao', 'git rev-parse HEAD'))
        delete process.env.FAKE_OPENVPN3_FALHA
        conferir(
          'comando() openvpn3 que nao sobe: "VPN nao subiu" com o motivo, sem SSH',
          r.ok === false && semAcento(r.saida).includes('VPN nao subiu') && r.saida.includes('não conectou') && !r.saida.includes('/var/www'),
          JSON.stringify({ r, linhas })
        )
      }

      // projeto sem VPN: nenhuma chamada de VPN, o SSH roda direto
      {
        const { r, linhas } = await chamadasDuranteA(() => comando(projetoSemVpn, 'homologacao', 'git rev-parse HEAD'))
        conferir(
          'comando() projeto sem ficha (nao e o DKT): nenhuma VPN e chamada, nem a do DKT',
          r.ok === true && linhas.length === 0,
          JSON.stringify({ r, linhas })
        )
      }

      // ficha estragada ou perfil inválido: recusa, nunca cai na VPN do DKT
      for (const [rotulo, pasta] of [
        ['ficha que nao e JSON', projetoFichaRuim],
        ['perfil com caractere fora do aceito', projetoPerfilRuim]
      ]) {
        const { r, linhas } = await chamadasDuranteA(() => comando(pasta, 'homologacao', 'git rev-parse HEAD'))
        conferir(
          `comando() ${rotulo}: recusa sem chamar VPN nenhuma nem SSH`,
          r.ok === false && semAcento(r.saida).includes('VPN nao subiu') && linhas.length === 0 && !r.saida.includes('/var/www'),
          JSON.stringify({ r, linhas })
        )
      }

      // o DKT continua igual: sem ficha, a snx-rs pelo sudo
      {
        const { r, linhas } = await chamadasDuranteA(() => comando(projeto, 'homologacao', 'git rev-parse HEAD'))
        conferir(
          'comando() DKT (sem ficha): segue subindo e derrubando a snx-rs pelo sudo, sem tocar no openvpn3',
          r.ok === true && JSON.stringify(linhas) === JSON.stringify(['sudo subir', 'sudo descer']),
          JSON.stringify({ r, linhas })
        )
      }

      // ------------------------------------- a escrita com ok (2026-10-21)
      {
        const p = avaliarEscrita(projetoEscrita, 'homologacao', 'chmod g+s storage/logs')
        conferir('avaliarEscrita: comando aceito devolve host e pasta para o cartão do Jean', p.ok === true && p.pasta === '/var/www/html/c7/api', JSON.stringify(p))
        const prod = avaliarEscrita(projetoEscrita, 'producao', 'chmod g+s storage/logs')
        conferir('avaliarEscrita: producao sem "escrita" recusa antes de perguntar', prod.ok === false && semAcento(prod.motivo).includes('nao aceita escrita'), JSON.stringify(prod))
        const { r, linhas } = await chamadasDuranteA(() => comandoEscrita(projetoEscrita, 'homologacao', 'chmod g+s storage/logs'))
        conferir(
          'comandoEscrita: roda por SSH na pasta do ambiente, sem VPN neste projeto',
          r.ok === true && r.saida.includes("cd '/var/www/html/c7/api' && chmod g+s storage/logs") && linhas.length === 0,
          JSON.stringify({ r, linhas })
        )
        // enviar_ao_ambiente: a guarda antes de perguntar
        const destinoOk = '/var/www/html/c7/api/site.novo'
        const ok = avaliarEnvio(projetoEscrita, 'homologacao', 'dist', destinoOk)
        conferir('avaliarEnvio: pasta do projeto para destino novo dentro da pasta do ambiente', ok.ok === true && ok.arquivos === 2, JSON.stringify(ok))
        for (const [rotulo, args, trecho] of [
          ['destino relativo', ['dist', 'site.novo'], 'caminho absoluto'],
          ['destino fora da pasta do ambiente', ['dist', '/etc/nginx/site'], 'fora de'],
          ['origem fora do projeto', ['../fora', destinoOk], 'fora do projeto'],
          ['origem com .env dentro', ['comSegredo', destinoOk], 'segredo'],
          ['origem que não existe', ['naoexiste', destinoOk], 'nao existe']
        ]) {
          const r = avaliarEnvio(projetoEscrita, 'homologacao', ...args)
          conferir(`avaliarEnvio: ${rotulo} recusa`, r.ok === false && semAcento(r.motivo).includes(trecho), JSON.stringify(r))
        }
        const semEscrita = avaliarEnvio(projetoEscrita, 'producao', 'dist', destinoOk)
        conferir('avaliarEnvio: ambiente sem "escrita" recusa', semEscrita.ok === false && semAcento(semEscrita.motivo).includes('nao aceita escrita'), JSON.stringify(semEscrita))
        const enviado = await enviarParaAmbiente(projetoEscrita, 'homologacao', 'dist', destinoOk)
        conferir('enviarParaAmbiente: o tar chega ao destino pelo SSH (dublê)', enviado.ok === true && enviado.saida.includes('enviados 2 arquivo(s)'), JSON.stringify(enviado))
        const jaExiste = await enviarParaAmbiente(projetoEscrita, 'homologacao', 'dist', '/var/www/html/c7/api/JA_EXISTE')
        conferir('enviarParaAmbiente: destino que já existe falha no mkdir, sem sobrescrever', jaExiste.ok === false && jaExiste.saida.includes('File exists'), JSON.stringify(jaExiste))

        const recusado = await comandoEscrita(projetoEscrita, 'homologacao', 'cat .env')
        conferir('comandoEscrita: a guarda roda de novo e recusa sem SSH', recusado.ok === false && semAcento(recusado.saida).includes('recusado') && !recusado.saida.includes('SAIDA'), JSON.stringify(recusado))
      }

      // ------------------------------------- origem do envio em provas/ e comandos de prova sem cartão (2026-10-26, itens 6 e 5)
      {
        const PROVA = '/home/atualizador/mikoshi-prova'
        const FICHA_TESTE = {
          host: 'escrita-homologacao',
          pasta: '/var/www/html/teste05',
          branchBase: '6.6.0.1',
          escrita: true,
          leituraExtra: [PROVA],
          escritaExtra: [PROVA],
          provaSemCartao: { pasta: PROVA }
        }
        const projetoComFicha = (ambientes) => {
          const dir = mkdtempSync(join(tmpdir(), 'ambiente-prova-'))
          mkdirSync(join(dir, 'docs', '.IA', 'environment'), { recursive: true })
          writeFileSync(join(dir, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify(ambientes))
          return dir
        }
        const projetoProva = projetoComFicha({ teste05: FICHA_TESTE })
        const atividade = mkdtempSync(join(tmpdir(), 'ambiente-atividade-'))
        mkdirSync(join(atividade, 'provas', 'rota-x'), { recursive: true })
        writeFileSync(join(atividade, 'provas', 'rota-x', 'prova.php'), '<?php echo 1;')
        mkdirSync(join(atividade, 'provas', 'vazia'), { recursive: true })
        mkdirSync(join(atividade, 'fora'), { recursive: true })
        writeFileSync(join(atividade, 'fora', 'x.php'), '<?php')
        mkdirSync(join(atividade, 'provas', 'segredo'), { recursive: true })
        writeFileSync(join(atividade, 'provas', 'segredo', '.env'), 'X=1')
        const extras = [join(atividade, 'provas')]
        const destinoProva = `${PROVA}/rota-x`

        try {
          // --- item 6: a origem pode ser a provas/ da atividade ativa
          const comExtra = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'provas', 'rota-x'), destinoProva, extras)
          conferir('avaliarEnvio: origem em provas/ da atividade aceita com a raiz extra', comExtra.ok === true && comExtra.arquivos === 1, JSON.stringify(comExtra))
          const semExtra = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'provas', 'rota-x'), destinoProva)
          conferir(
            'avaliarEnvio: a mesma origem sem a raiz extra é recusada, e a recusa cita a provas/ da atividade',
            semExtra.ok === false && semAcento(semExtra.motivo).includes('fora do projeto') && semExtra.motivo.includes('provas/'),
            JSON.stringify(semExtra)
          )
          const foraDaExtra = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'fora'), destinoProva, extras)
          conferir('avaliarEnvio: pasta da atividade que não é provas/ continua recusada', foraDaExtra.ok === false && semAcento(foraDaExtra.motivo).includes('fora do projeto'), JSON.stringify(foraDaExtra))
          const subindo = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'provas', '..', 'fora'), destinoProva, extras)
          conferir('avaliarEnvio: ".." para sair de provas/ é recusado', subindo.ok === false, JSON.stringify(subindo))
          const relativaExtra = avaliarEnvio(projetoProva, 'teste05', 'provas/rota-x', destinoProva, ['provas'])
          conferir('avaliarEnvio: raiz extra relativa é ignorada (só absoluta vale)', relativaExtra.ok === false, JSON.stringify(relativaExtra))
          const vazia = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'provas', 'vazia'), destinoProva, extras)
          conferir('avaliarEnvio: pasta vazia em provas/ segue recusada', vazia.ok === false && semAcento(vazia.motivo).includes('vazia'), JSON.stringify(vazia))
          const comSegredo = avaliarEnvio(projetoProva, 'teste05', join(atividade, 'provas', 'segredo'), destinoProva, extras)
          conferir('avaliarEnvio: a regra de segredo vale na provas/ também', comSegredo.ok === false && semAcento(comSegredo.motivo).includes('segredo'), JSON.stringify(comSegredo))
          const enviadoDaProva = await enviarParaAmbiente(projetoProva, 'teste05', join(atividade, 'provas', 'rota-x'), destinoProva, extras)
          conferir('enviarParaAmbiente: reavalia com a raiz extra e envia (dublê)', enviadoDaProva.ok === true && enviadoDaProva.saida.includes('enviados 1 arquivo(s)'), JSON.stringify(enviadoDaProva))
          const enviadoSemExtra = await enviarParaAmbiente(projetoProva, 'teste05', join(atividade, 'provas', 'rota-x'), destinoProva)
          conferir('enviarParaAmbiente: sem a raiz extra recusa sem tocar o servidor', enviadoSemExtra.ok === false && semAcento(enviadoSemExtra.saida).includes('recusado'), JSON.stringify(enviadoSemExtra))
          const plano = [
            { tipo: 'enviar', origem: join(atividade, 'provas', 'rota-x'), destino: destinoProva },
            { tipo: 'comando', comando: `rm -rf ${PROVA}/antiga` }
          ]
          const planoSem = avaliarPlano(projetoProva, 'teste05', plano, [])
          const planoCom = avaliarPlano(projetoProva, 'teste05', plano, [], extras)
          conferir(
            'avaliarPlano: o passo de envio vale com a raiz extra e é recusado sem ela',
            planoCom.ok === true && planoSem.ok === false && planoSem.problemas.some((p) => p.includes('passo 1') && semAcento(p).includes('fora do projeto')),
            JSON.stringify({ planoCom, planoSem })
          )

          // --- item 5: os cinco padrões aceitos
          const BRANCHES = ['mikoshi/rein-x']
          const sem = (cmd) => comandoDeProvaSemCartao(projetoProva, 'teste05', cmd, BRANCHES)
          for (const cmd of [
            'git fetch origin',
            'git fetch origin mikoshi/rein-x',
            'git fetch origin 6.6.0.1',
            'git checkout -B mikoshi/rein-x origin/mikoshi/rein-x',
            'git checkout mikoshi/rein-x',
            'git checkout 6.6.0.1',
            'git pull --ff-only origin mikoshi/rein-x',
            'git pull --ff-only origin 6.6.0.1',
            `php ${PROVA}/rota-x/prova.php`,
            `php ${PROVA}/rota-x/prova.php --rota=api/v1/os --modo=teste --verbose`,
            `php ${PROVA}/rota-x/prova.php --nome=João --email=a@b.com --pct=10%+2 2>&1`,
            // 14/11 (ponto 5): o kit de prova a dois ou três níveis de pasta, e com argumento posicional simples.
            `php ${PROVA}/atividade-x/kit-teste05/ler-api.php --rota=clientes/12`,
            `php ${PROVA}/a/b/c/prova.php`,
            `php ${PROVA}/x/prova.php solto C1 2>&1`,
            `rm -rf ${PROVA}/rota-x`,
            `rm -rf ${PROVA}/rota-x/`
          ]) {
            const r = sem(cmd)
            conferir(`comandoDeProvaSemCartao: aceita ${cmd}`, r.semCartao === true, JSON.stringify(r))
          }
          // --- recusados: cada um volta ao cartão de sempre (semCartao false), com motivo
          for (const [rotulo, cmd] of [
            ['corrente com ";"', 'git fetch origin; ls'],
            ['corrente com "&&"', 'git fetch origin && ls'],
            ['corrente com "||"', 'git fetch origin || ls'],
            ['pipe', 'git fetch origin | cat'],
            ['crase', 'git fetch origin `id`'],
            ['substituição $()', 'git fetch origin $(id)'],
            ['redirecionamento', 'git fetch origin > /tmp/x'],
            ['branch fora da lista (checkout)', 'git checkout master'],
            ['branch fora da lista (pull)', 'git pull --ff-only origin master'],
            ['branch fora da lista (fetch)', 'git fetch origin master'],
            ['pull sem --ff-only', 'git pull origin mikoshi/rein-x'],
            ['checkout -B com origem de outra branch', 'git checkout -B mikoshi/rein-x origin/master'],
            ['checkout com opção', 'git checkout -f'],
            ['branch com ".."', 'git checkout mikoshi/../x'],
            ['rm -rf da própria pasta de prova', `rm -rf ${PROVA}`],
            ['rm -rf da própria pasta de prova com barra', `rm -rf ${PROVA}/`],
            ['rm -rf com ".."', `rm -rf ${PROVA}/../x`],
            ['rm -rf do ".." dentro da pasta', `rm -rf ${PROVA}/..`],
            ['rm -rf de dois níveis', `rm -rf ${PROVA}/a/b`],
            ['rm -rf com glob', `rm -rf ${PROVA}/*`],
            ['rm -rf fora da pasta de prova', 'rm -rf /var/www/html/teste05/app'],
            ['rm -r sem -f', `rm -r ${PROVA}/rota-x`],
            ['php fora da pasta de prova', 'php /var/www/html/teste05/x/prova.php'],
            ['php com ".." para sair', `php ${PROVA}/x/../../y/prova.php`],
            ['php direto na pasta, sem subdiretório', `php ${PROVA}/prova.php`],
            ['php de arquivo que não é .php', `php ${PROVA}/x/prova.txt`],
            ['php de quatro níveis de pasta', `php ${PROVA}/a/b/c/d/prova.php`],
            ['php com ".." no meio do caminho', `php ${PROVA}/a/../b/prova.php`],
            ['php com ".." num argumento posicional', `php ${PROVA}/x/prova.php ../../etc/passwd`],
            ['php com argumento posicional começando por "-"', `php ${PROVA}/x/prova.php -d`],
            ['php com $( no argumento', `php ${PROVA}/x/prova.php --a=$(id)`],
            ['php com crase no argumento', `php ${PROVA}/x/prova.php --a=\`id\``],
            ['php com aspas simples', `php ${PROVA}/x/prova.php --a='x'`],
            ['php com aspas duplas', `php ${PROVA}/x/prova.php --a="x y"`],
            ['php com redirecionamento', `php ${PROVA}/x/prova.php --a=1 > /tmp/x`],
            ['php com o sufixo repetido', `php ${PROVA}/x/prova.php 2>&1 2>&1`],
            ['php com ";"', `php ${PROVA}/x/prova.php; ls`],
            ['php com valor absoluto fora da raiz (a guarda de sempre recusa o caminho)', `php ${PROVA}/x/prova.php --rota=/api/v1/os`],
            ['comando qualquer', 'ls -la']
          ]) {
            const r = sem(cmd)
            conferir(`comandoDeProvaSemCartao: recusa ${rotulo}`, r.semCartao === false && typeof r.motivo === 'string' && r.motivo.length > 0, JSON.stringify({ cmd, r }))
          }
          conferir(
            'comandoDeProvaSemCartao: sem branches da atividade, só a base do ambiente passa',
            comandoDeProvaSemCartao(projetoProva, 'teste05', 'git checkout 6.6.0.1').semCartao === true &&
              comandoDeProvaSemCartao(projetoProva, 'teste05', 'git checkout mikoshi/rein-x').semCartao === false
          )

          // --- a ficha manda: sem ela, ou inválida, o recurso fica desligado (cartão de sempre), nunca erro
          const fichas = {
            'ambiente de nome "producao" (mesmo com escrita e provaSemCartao)': { producao: FICHA_TESTE },
            'ficha sem provaSemCartao': { teste05: { ...FICHA_TESTE, provaSemCartao: undefined } },
            'ficha sem escrita': { teste05: { ...FICHA_TESTE, escrita: false } },
            'provaSemCartao.pasta fora do escritaExtra': { teste05: { ...FICHA_TESTE, provaSemCartao: { pasta: '/home/atualizador/outra' } } },
            'provaSemCartao.pasta relativa': { teste05: { ...FICHA_TESTE, provaSemCartao: { pasta: 'mikoshi-prova' } } },
            'provaSemCartao.pasta com ".."': { teste05: { ...FICHA_TESTE, provaSemCartao: { pasta: `${PROVA}/../x` } } },
            'provaSemCartao.pasta igual à pasta do ambiente': { teste05: { ...FICHA_TESTE, provaSemCartao: { pasta: '/var/www/html/teste05' } } },
            'provaSemCartao que não é objeto': { teste05: { ...FICHA_TESTE, provaSemCartao: 'sim' } },
            'provaSemCartao.pasta que não é texto': { teste05: { ...FICHA_TESTE, provaSemCartao: { pasta: 7 } } },
            'sem escritaExtra (a pasta de prova não está em lugar nenhum permitido)': { teste05: { ...FICHA_TESTE, escritaExtra: undefined } }
          }
          for (const [rotulo, ambientes] of Object.entries(fichas)) {
            const dir = projetoComFicha(ambientes)
            try {
              const nome = Object.keys(ambientes)[0]
              const a = comandoDeProvaSemCartao(dir, nome, 'git fetch origin', BRANCHES)
              const b = comandoDeProvaSemCartao(dir, nome, `rm -rf ${PROVA}/rota-x`, BRANCHES)
              const c = envioDeProvaSemCartao(dir, nome, destinoProva)
              conferir(`prova sem cartão desligada: ${rotulo}`, a.semCartao === false && b.semCartao === false && c.semCartao === false, JSON.stringify({ a, b, c }))
            } finally {
              rmSync(dir, { recursive: true, force: true })
            }
          }
          const naoExiste = comandoDeProvaSemCartao(projetoProva, 'inexistente', 'git fetch origin', BRANCHES)
          conferir('comandoDeProvaSemCartao: ambiente que não existe devolve semCartao false', naoExiste.semCartao === false && !!naoExiste.motivo, JSON.stringify(naoExiste))
          const semFicha = comandoDeProvaSemCartao(join(atividade, 'fora'), 'teste05', 'git fetch origin', BRANCHES)
          conferir('comandoDeProvaSemCartao: projeto sem ambientes.json devolve semCartao false, sem lançar', semFicha.semCartao === false, JSON.stringify(semFicha))

          // --- o envio para <pasta de prova>/<sub>
          const envioOk = envioDeProvaSemCartao(projetoProva, 'teste05', destinoProva)
          conferir('envioDeProvaSemCartao: destino <pasta de prova>/<sub> vai sem cartão', envioOk.semCartao === true, JSON.stringify(envioOk))
          for (const [rotulo, destino] of [
            ['a própria pasta de prova', PROVA],
            ['dois níveis', `${PROVA}/a/b`],
            ['com ".."', `${PROVA}/../x`],
            ['fora da pasta de prova', '/var/www/html/teste05/rota-x'],
            ['com barra no fim', `${PROVA}/rota-x/`]
          ]) {
            const r = envioDeProvaSemCartao(projetoProva, 'teste05', destino)
            conferir(`envioDeProvaSemCartao: recusa destino ${rotulo}`, r.semCartao === false && !!r.motivo, JSON.stringify({ destino, r }))
          }
        } finally {
          rmSync(projetoProva, { recursive: true, force: true })
          rmSync(atividade, { recursive: true, force: true })
        }
      }

      // ------------------------------------- o banco da ficha da tela (2026-10-21)
      {
        const segredos = (apelido, linhas) => {
          mkdirSync(join(acessos, apelido), { recursive: true })
          writeFileSync(join(acessos, apelido, 'segredos.env'), linhas.join('\n') + '\n')
        }
        // O formato que a tela grava: aspa simples do shell, com uma aspa escapada dentro da senha.
        segredos('rein', [
          "HML_DB_HOST='10.0.0.7'",
          "HML_DB_PORTA='3306'",
          "HML_DB_BASE='teste05'",
          "HML_DB_USUARIO='leitor'",
          "HML_DB_SENHA='S3nh4-Fake'\\''x'",
          "HML_DB_TIPO='mariadb'",
          "PROD_DB_HOST='10.0.0.9'",
          "PROD_DB_BASE='prod'",
          "PROD_DB_USUARIO='u'",
          "PROD_DB_SENHA='p'",
          // 23/12: o segundo banco da homologação (Core). `homologacao`/`HML_` seguem no principal; `HML_CORE_` só alcança este.
          "HML_CORE_DB_HOST='10.0.0.8'",
          "HML_CORE_DB_BASE='core05'",
          "HML_CORE_DB_USUARIO='leitor-core'",
          "HML_CORE_DB_SENHA='S3nh4-Core'",
          "HML_CORE_DB_TIPO='mariadb'"
        ])
        // Dois secundários e nenhum principal: sem o nome exato a ferramenta não sabe qual usar.
        segredos('perfilRuim', ["HML_ERP_DB_HOST='c'", "HML_ERP_DB_BASE='b'", "HML_ERP_DB_USUARIO='u'", "HML_ERP_DB_SENHA='s'", "HML_CORE_DB_HOST='d'", "HML_CORE_DB_BASE='e'", "HML_CORE_DB_USUARIO='u'", "HML_CORE_DB_SENHA='s'"])
        segredos('fichaRuim', ["DEV_DB_HOST='a'", "DEV_DB_BASE='b'", "DEV_DB_USUARIO='u'", "DEV_DB_SENHA='s'"])

        const fonte = fonteDoBanco(projetoOpenvpn, 'homologacao', {})
        conferir(
          'fonteDoBanco: homologacao sem banco no ambientes.json usa o HML_DB_* da ficha, em MariaDB',
          fonte.ok === true && fonte.dialeto === 'mariadb' && fonte.credencial.base === 'teste05' && fonte.credencial.senha === "S3nh4-Fake'x",
          JSON.stringify({ ...fonte, credencial: fonte.credencial && { ...fonte.credencial, senha: '(oculta)' } })
        )
        conferir(
          'fonteDoBanco: banco.credencial no ambientes.json continua o caminho do DKT (SQL Server)',
          fonteDoBanco(projeto, 'homologacao', { banco: { credencial: 'X' } }).dialeto === 'sqlserver'
        )
        const prod = fonteDoBanco(projetoOpenvpn, 'producao', {})
        conferir('fonteDoBanco: producao nunca usa a ficha, mesmo com PROD_DB_* salvo', prod.ok === false && prod.ausente === true, JSON.stringify(prod))
        const ambiguo = fonteDoBanco(projetoPerfilRuim, 'homologacao', {})
        conferir(
          'fonteDoBanco: dois bancos secundários e nenhum principal recusa e diz os nomes exatos que servem',
          ambiguo.ok === false && ambiguo.ausente === false && ambiguo.motivo.includes('HML_CORE_, HML_ERP_') && !ambiguo.motivo.includes('deixe um só'),
          JSON.stringify(ambiguo)
        )
        const erpExato = fonteDoBanco(projetoPerfilRuim, 'HML_ERP_', {})
        conferir('fonteDoBanco: o nome exato do secundário (HML_ERP_) resolve o conjunto certo', erpExato.ok === true && erpExato.credencial.base === 'b', JSON.stringify({ ok: erpExato.ok, motivo: erpExato.motivo }))

        // 23/12: dois conjuntos na ficha da `rein` (HML_DB_* e HML_CORE_DB_*): o nome decide.
        for (const nome of ['homologacao', 'HML_', 'hml']) {
          const f = fonteDoBanco(projetoOpenvpn, nome, {})
          conferir(`fonteDoBanco: com HML_DB_* e HML_CORE_DB_* na ficha, "${nome}" usa o principal (teste05)`, f.ok === true && f.credencial.base === 'teste05', JSON.stringify({ ok: f.ok, motivo: f.motivo }))
        }
        const core = fonteDoBanco(projetoOpenvpn, 'HML_CORE_', {})
        conferir('fonteDoBanco: "HML_CORE_" usa só o conjunto do Core (core05, host e usuário dele)', core.ok === true && core.credencial.base === 'core05' && core.credencial.host === '10.0.0.8' && core.credencial.usuario === 'leitor-core', JSON.stringify({ ok: core.ok, motivo: core.motivo }))
        for (const nome of ['HML_NADA_', 'DEV_CORE_', 'PROD_CORE_', 'HML_PROD_', 'hml_core_', 'HML_CORE', 'HML__']) {
          const f = fonteDoBanco(projetoOpenvpn, nome, {})
          conferir(`fonteDoBanco: "${nome}" não vira banco`, f.ok === false && f.ausente === true, JSON.stringify({ ok: f.ok, ausente: f.ausente, motivo: f.motivo }))
        }
        // Só um secundário e nenhum principal (o que funcionava antes): "HML_" ainda o usa.
        segredos('perfilRuim', ["HML_X_DB_HOST='h'", "HML_X_DB_BASE='bx'", "HML_X_DB_USUARIO='u'", "HML_X_DB_SENHA='s'"])
        const soUm = fonteDoBanco(projetoPerfilRuim, 'homologacao', {})
        conferir('fonteDoBanco: só HML_X_DB_* na ficha, "homologacao" ainda funciona', soUm.ok === true && soUm.credencial.base === 'bx', JSON.stringify({ ok: soUm.ok, motivo: soUm.motivo }))
        segredos('perfilRuim', ["HML_ERP_DB_HOST='c'", "HML_ERP_DB_BASE='b'", "HML_ERP_DB_USUARIO='u'", "HML_ERP_DB_SENHA='s'", "HML_CORE_DB_HOST='d'", "HML_CORE_DB_BASE='e'", "HML_CORE_DB_USUARIO='u'", "HML_CORE_DB_SENHA='s'"])
        // Os nomes que a ficha lista: base primeiro, depois os secundários; só com HOST preenchido; produção nunca.
        const listados = prefixosDoBancoNoTexto(
          ["HML_CORE_DB_HOST='h'", "DEV_DB_HOST='d'", "HML_DB_HOST='x'", "PROD_DB_HOST='p'", "HML_ERP_DB_HOST=", "HML_FISCAL_DB_HOST='f'", 'DEV_CORE_DB_BASE=b'].join('\n')
        )
        conferir('prefixosDoBancoNoTexto: lista HML_, DEV_ e os secundários com HOST (base primeiro, ordem estável), sem PROD_ nem HOST vazio', JSON.stringify(listados) === JSON.stringify(['HML_', 'DEV_', 'HML_CORE_', 'HML_FISCAL_']), JSON.stringify(listados))
        conferir(
          'prefixosDoBancoNoTexto: sem o principal e com um só secundário lista os dois (o base ainda funciona)',
          JSON.stringify(prefixosDoBancoNoTexto("HML_CORE_DB_HOST='h'")) === JSON.stringify(['HML_', 'HML_CORE_'])
        )
        conferir(
          'prefixosDoBancoNoTexto: sem o principal e com vários secundários não lista o base (ele recusaria)',
          JSON.stringify(prefixosDoBancoNoTexto("HML_CORE_DB_HOST='h'\nHML_ERP_DB_HOST='h'")) === JSON.stringify(['HML_CORE_', 'HML_ERP_'])
        )
        const soDev = fonteDoBanco(projetoFichaRuim, 'homologacao', {})
        conferir(
          'fonteDoBanco: banco salvo só em Desenvolvimento não vale para homologacao, e a mensagem diz onde configurar',
          soDev.ok === false && soDev.ausente === true && soDev.motivo.includes('Homologação') && soDev.motivo.includes('HML_DB_*'),
          JSON.stringify(soDev)
        )

        // `bancoDaFicha` (26/10): o teste05 usa o banco da homologação, mas o nome dele não diz isso. A chave vem do JSON
        // CRU (`lerAmbientes` a descarta), então o teste escreve o ambientes.json do projeto e o restaura no fim.
        {
          const arq = join(projetoOpenvpn, 'docs', '.IA', 'environment', 'ambientes.json')
          const original = readFileSync(arq, 'utf8')
          const base = { host: 'x', pasta: '/var/www', branchBase: 'homolog' }
          const com = (ambientes) => writeFileSync(arq, JSON.stringify({ homologacao: base, ...ambientes }))
          try {
            com({ teste05: base, 'teste05-hml': { ...base, bancoDaFicha: 'HML_' }, 'teste05-dev': { ...base, bancoDaFicha: 'DEV_' } })
            const semChave = fonteDoBanco(projetoOpenvpn, 'teste05', {})
            conferir(
              'fonteDoBanco: ambiente sem prefixo pelo nome e sem bancoDaFicha segue sem banco, e a mensagem sugere a chave',
              semChave.ok === false && semChave.ausente === true && semChave.motivo.includes('bancoDaFicha') && semChave.motivo.includes('"HML_"'),
              JSON.stringify(semChave)
            )
            const comHml = fonteDoBanco(projetoOpenvpn, 'teste05-hml', {})
            conferir(
              'fonteDoBanco: bancoDaFicha "HML_" dá ao teste05 o banco HML_DB_* da ficha (o da homologação)',
              comHml.ok === true && comHml.dialeto === 'mariadb' && comHml.credencial.base === 'teste05' && comHml.credencial.host === '10.0.0.7',
              JSON.stringify({ ...comHml, credencial: comHml.credencial && { ...comHml.credencial, senha: '(oculta)' } })
            )
            const comDev = fonteDoBanco(projetoOpenvpn, 'teste05-dev', {})
            conferir(
              'fonteDoBanco: bancoDaFicha "DEV_" procura o DEV_DB_* (aqui não há) e diz que é na aba Desenvolvimento',
              comDev.ok === false && comDev.ausente === true && comDev.motivo.includes('Desenvolvimento') && comDev.motivo.includes('DEV_DB_*'),
              JSON.stringify(comDev)
            )
            // Qualquer outro valor é ignorado (o chamador não escolhe prefixo arbitrário, PROD_ menos ainda).
            for (const lixo of ['PROD_', 'hml_', 'HML', 'HML_ ', 'ERP_', '', 1, true, null, ['HML_']]) {
              com({ 'teste05-lixo': { ...base, bancoDaFicha: lixo } })
              const r = fonteDoBanco(projetoOpenvpn, 'teste05-lixo', {})
              conferir(`fonteDoBanco: bancoDaFicha ${JSON.stringify(lixo)} é ignorado (sem banco)`, r.ok === false && r.ausente === true, JSON.stringify(r))
            }
            // O nome manda quando dá um prefixo; e nome com "prod" nunca tem banco, nem pela chave.
            com({ homologacao: { ...base, bancoDaFicha: 'DEV_' }, producao: { ...base, bancoDaFicha: 'HML_' }, 'prod-teste05': { ...base, bancoDaFicha: 'HML_' } })
            const nomeManda = fonteDoBanco(projetoOpenvpn, 'homologacao', {})
            conferir('fonteDoBanco: o nome "homologacao" manda sobre bancoDaFicha "DEV_" (continua HML_)', nomeManda.ok === true && nomeManda.credencial.base === 'teste05', JSON.stringify(nomeManda))
            for (const nome of ['producao', 'prod-teste05']) {
              const r = fonteDoBanco(projetoOpenvpn, nome, {})
              conferir(
                `fonteDoBanco: "${nome}" nunca tem banco, mesmo com bancoDaFicha "HML_"`,
                r.ok === false && r.ausente === true && !r.motivo.includes('bancoDaFicha'),
                JSON.stringify(r)
              )
            }
            // Sem a ficha do ambiente no ambientes.json (nome que não existe lá), a chave não aparece do nada.
            const inexistente = fonteDoBanco(projetoOpenvpn, 'naoexiste', {})
            conferir('fonteDoBanco: ambiente que não está no ambientes.json segue sem banco', inexistente.ok === false && inexistente.ausente === true, JSON.stringify(inexistente))
          } finally {
            writeFileSync(arq, original)
          }
        }

        const { r, linhas } = await chamadasDuranteA(() =>
          sql(projetoOpenvpn, 'homologacao', 'SELECT COUNT(*) AS tipos_os FROM os3_tipo_os LIMIT 1')
        )
        const chamada = linhas.find((l) => l.startsWith('mariadb')) ?? ''
        conferir(
          'sql() pela ficha: devolve as linhas em JSON, com tab desescapado e NULL como null',
          r.ok === true && r.saida === JSON.stringify([{ tipos_os: '4', nome: 'com\ttab', vazio: null }]),
          JSON.stringify(r)
        )
        conferir(
          'sql() pela ficha: a senha vai no arquivo de opções, nunca no argv',
          chamada.includes('senhaNoCnf=true') && chamada.includes('senhaNoArgv=false'),
          chamada
        )
        conferir(
          'sql() pela ficha: o cliente não lê configuração do usuário (--defaults-file primeiro, MYSQL_HOME fixado)',
          chamada.includes('defaultsFilePrimeiro=true') && chamada.includes('mysqlHome=fixado') && chamada.includes('travas=true'),
          chamada
        )
        conferir(
          'sql() pela ficha: a consulta roda dentro de START TRANSACTION READ ONLY, na base da ficha',
          chamada.includes('base=teste05') && chamada.includes('START TRANSACTION READ ONLY; SELECT COUNT(*)') && chamada.includes('; ROLLBACK'),
          chamada
        )
        conferir(
          'sql() pela ficha: sobe e derruba a VPN do projeto em volta da consulta',
          JSON.stringify(linhas.filter((l) => l.startsWith('openvpn3'))) ===
            JSON.stringify(['openvpn3 ReinVPN estado', 'openvpn3 ReinVPN subir', 'openvpn3 ReinVPN descer']),
          JSON.stringify(linhas)
        )
        // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): sem LIMIT no MariaDB, a ferramenta acrescenta `LIMIT 100` e roda — a consulta com limite
        // passa de novo pela guarda inteira; o que recusava por outro motivo continua recusado antes da VPN.
        const semLimit = await chamadasDuranteA(() => sql(projetoOpenvpn, 'homologacao', 'SELECT COUNT(*) FROM os3_tipo_os'))
        conferir(
          'sql() pela ficha (BT): sem LIMIT no MariaDB, o LIMIT 100 é acrescentado, a consulta roda e a saída diz isso',
          semLimit.r.saida.startsWith('(LIMIT 100 acrescentado no fim') && semLimit.linhas.some((l) => l.includes('SELECT COUNT(*) FROM os3_tipo_os LIMIT 100')),
          JSON.stringify(semLimit)
        )
        const escrita = await chamadasDuranteA(() => sql(projetoOpenvpn, 'homologacao', 'DELETE FROM os3_tipo_os'))
        conferir(
          'sql() pela ficha (BT): recusa por outro motivo continua recusa, antes de subir a VPN (o LIMIT não conserta escrita)',
          escrita.r.ok === false && escrita.r.saida.startsWith('recusado:') && escrita.linhas.length === 0,
          JSON.stringify(escrita)
        )
        // 23/12: o segundo banco pelo nome exato consulta a base do Core, e escrever nele continua recusado pela mesma guarda, antes da VPN.
        const noCore = await chamadasDuranteA(() => sql(projetoOpenvpn, 'HML_CORE_', 'SELECT COUNT(*) AS tipos_os FROM os3_tipo_os LIMIT 1'))
        conferir(
          'sql() em HML_CORE_: consulta a base do Core (core05) e não a do principal',
          noCore.r.ok === true && noCore.linhas.some((l) => l.startsWith('mariadb') && l.includes('base=core05')),
          JSON.stringify(noCore)
        )
        for (const comando of ['DELETE FROM os3_tipo_os', 'UPDATE os3_tipo_os SET nome = 1', "INSERT INTO os3_tipo_os VALUES (1)", 'SELECT 1 LIMIT 1; DELETE FROM os3_tipo_os']) {
          const w = await chamadasDuranteA(() => sql(projetoOpenvpn, 'HML_CORE_', comando))
          conferir(`sql() em HML_CORE_: escrita "${comando.slice(0, 20)}" recusada pela guarda, sem subir a VPN`, w.r.ok === false && w.r.saida.startsWith('recusado:') && w.linhas.length === 0, JSON.stringify(w))
        }
        const falha = await sql(projetoOpenvpn, 'homologacao', "SELECT 'FAKEMARIADB_FALHA' LIMIT 1")
        conferir(
          'sql() pela ficha: erro do cliente chega sem a senha',
          falha.ok === false && falha.saida.includes('Access denied') && !falha.saida.includes('S3nh4-Fake'),
          JSON.stringify(falha)
        )
        const est = await estado(projetoOpenvpn)
        conferir('estado(): o ping ao banco da ficha usa LIMIT e responde', est.saida.includes('homologacao.banco: responde'), est.saida)
        // Num projeto sem VPN: o do perfilRuim nem chega ao banco (a VPN dele é inválida).
        segredos('semvpn', ["HML_ERP_DB_HOST='c'", "HML_ERP_DB_BASE='b'", "HML_ERP_DB_USUARIO='u'", "HML_ERP_DB_SENHA='s'", "HML_CORE_DB_HOST='d'", "HML_CORE_DB_BASE='e'", "HML_CORE_DB_USUARIO='u'", "HML_CORE_DB_SENHA='s'"])
        const estAmbiguo = await estado(projetoSemVpn)
        conferir(
          'estado(): ficha errada aparece com o motivo, em vez de sumir',
          estAmbiguo.saida.includes('homologacao.banco:') && estAmbiguo.saida.includes('HML_CORE_, HML_ERP_'),
          estAmbiguo.saida
        )
      }
    } finally {
      rmSync(projetoEscrita, { recursive: true, force: true })
      delete process.env.AMBIENTE_ACESSOS_DIR
      delete process.env.AMBIENTE_PROJETOS_JSON
      delete process.env.AMBIENTE_OPENVPN3_SH
      delete process.env.FAKE_LOG
      for (const p of [acessos, projetoOpenvpn, projetoSemVpn, projetoFichaRuim, projetoPerfilRuim]) rmSync(p, { recursive: true, force: true })
      delete process.env.AMBIENTE_TIMEOUT_COMANDO_MS
      delete process.env.AMBIENTE_SUDO_CMD
      delete process.env.AMBIENTE_SSH_CMD
      delete process.env.AMBIENTE_PHP_CMD
      delete process.env.AMBIENTE_MARIADB_CMD
      delete process.env.FAKE_SUDO_FALHA
      rmSync(fakesDir, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(projeto, { recursive: true, force: true })
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
