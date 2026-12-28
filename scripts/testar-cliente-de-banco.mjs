/**
 * O cliente de banco nunca lê a configuração do usuário (revisão de ataque, dez/2026).
 *
 * O agente da VPS roda com o MESMO usuário do sistema que a ponte e pode escrever `~/.my.cnf`. A ponte chamava o cliente com
 * `--defaults-extra-file`, que SOMA ao `~/.my.cnf`: um `init-command="DELETE …"` ali rodava sem guarda nenhuma, inclusive antes do
 * `START TRANSACTION READ ONLY` do `consultar_ambiente`. Com `--defaults-file` (primeiro argumento) o cliente só lê o arquivo da ponte.
 *
 * Esta suíte PROVA isso num MariaDB 10.6 de verdade: numa pasta HOME falsa há um `.my.cnf` com `init-command` que cria um banco.
 *  - com `--defaults-extra-file` o comando RODA (o furo existia);
 *  - com `--defaults-file` o comando NÃO roda (o conserto vale).
 * Pulada, sem falhar, quando não há docker ou a imagem `mariadb:10.6` local. O contêiner é descartável, tem rótulo próprio e sai no fim.
 * Também confere, no código da ponte, que nenhuma chamada do cliente usa o `--defaults-extra-file`.
 *
 *   npm run test:cliente-de-banco
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${String(detalhe).slice(0, 600)}` : ''}`)
  }
}

// --- 1. O código: a chamada do cliente na ponte usa --defaults-file, primeiro, e a pasta do usuário fica de fora.
const fonte = readFileSync(new URL('../ponte/ambiente.mjs', import.meta.url), 'utf8')
const codigo = fonte.split('\n').filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l)).join('\n')
conferir('ponte/ambiente.mjs: nenhuma chamada usa --defaults-extra-file', !/defaults-extra-file/.test(codigo))
conferir('ponte/ambiente.mjs: o cliente recebe --defaults-file como PRIMEIRO argumento', /execFileP\(MARIADB_CMD, \[`--defaults-file=\$\{arq\}`,/.test(codigo))
conferir('ponte/ambiente.mjs: o cliente recebe --binary-mode e --skip-reconnect', /execFileP\(MARIADB_CMD, \[[^\]]*'--binary-mode', '--skip-reconnect'/.test(codigo))
conferir('ponte/ambiente.mjs: MYSQL_HOME e MYSQL_TEST_LOGIN_FILE fixados na pasta temporária', /MYSQL_HOME: pasta/.test(codigo) && /MYSQL_TEST_LOGIN_FILE/.test(codigo))

// --- 2. O banco de verdade.
const IMAGEM = 'mariadb:10.6'
const ROTULO = 'mikoshi-teste=cliente-de-banco'
const docker = (args, opcoes = {}) => spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000, ...opcoes })

const temDocker = docker(['info', '--format', '{{.ServerVersion}}']).status === 0
const temImagem = temDocker && docker(['image', 'inspect', IMAGEM]).status === 0
if (!temImagem) {
  console.log(`PULADO  prova com o banco de verdade: ${temDocker ? `a imagem ${IMAGEM} não está no docker local` : 'sem docker'}`)
} else {
  const casa = mkdtempSync(join(tmpdir(), 'mikoshi-casa-falsa-'))
  const nome = `mikoshi-teste-cliente-${process.pid}`
  const limpar = () => {
    docker(['rm', '-f', nome])
    rmSync(casa, { recursive: true, force: true })
  }
  process.on('exit', limpar)
  try {
    // A "casa" do agente: um `.my.cnf` que roda um comando na conexão. O arquivo da ponte (a senha) fica ao lado, como na ponte.
    writeFileSync(join(casa, '.my.cnf'), '[client]\ninit-command="CREATE DATABASE IF NOT EXISTS marca_do_my_cnf"\n')
    writeFileSync(join(casa, 'cliente.cnf'), '[client]\nhost=127.0.0.1\nport=3306\nuser="root"\npassword="teste-cliente"\nconnect-timeout=10\n', { mode: 0o600 })
    chmodSync(casa, 0o755)
    for (const f of ['.my.cnf', 'cliente.cnf']) chmodSync(join(casa, f), 0o644)

    const sobe = docker([
      'run', '-d', '--rm', '--pull=never', '--label', ROTULO, '--name', nome,
      '-e', 'MARIADB_ROOT_PASSWORD=teste-cliente', '-v', `${casa}:/casa-falsa`, IMAGEM
    ])
    conferir('o contêiner descartável sobe', sobe.status === 0, sobe.stderr)
    if (sobe.status === 0) {
      // O `mariadb` do contêiner, como o agente o chamaria: HOME aponta para a casa falsa (é de onde o cliente lê o ~/.my.cnf).
      const cliente = (argumentos, sql) =>
        docker(['exec', '-e', 'HOME=/casa-falsa', nome, 'mariadb', ...argumentos, '-B', '-N', '-e', sql])
      const pronto = () => cliente(['--defaults-file=/casa-falsa/cliente.cnf'], 'SELECT 1').status === 0
      let esperou = 0
      while (!pronto() && esperou < 60) {
        spawnSync('sleep', ['1'])
        esperou++
      }
      conferir('o banco aceita conexão', pronto(), `esperou ${esperou}s`)

      const marca = () => cliente(['--defaults-file=/casa-falsa/cliente.cnf'], "SHOW DATABASES LIKE 'marca_do_my_cnf'").stdout.trim()
      const apagarMarca = () => cliente(['--defaults-file=/casa-falsa/cliente.cnf'], 'DROP DATABASE IF EXISTS marca_do_my_cnf')

      conferir('ponto de partida: a marca não existe', marca() === '', marca())

      // O furo: --defaults-extra-file SOMA ao ~/.my.cnf, e o init-command roda.
      cliente(['--defaults-extra-file=/casa-falsa/cliente.cnf'], 'SELECT 1')
      conferir('COM --defaults-extra-file o init-command do ~/.my.cnf RODA (o furo que existia)', marca() === 'marca_do_my_cnf', `marca=${marca()}`)
      apagarMarca()
      conferir('a marca foi apagada para a prova seguinte', marca() === '', marca())

      // O conserto: --defaults-file, primeiro, só lê o arquivo da ponte. Com o ambiente que a ponte fixa (MYSQL_HOME, login file).
      const r = docker([
        'exec', '-e', 'HOME=/casa-falsa', '-e', 'MYSQL_HOME=/casa-falsa', '-e', 'MYSQL_TEST_LOGIN_FILE=/casa-falsa/sem-mylogin.cnf',
        nome, 'mariadb', '--defaults-file=/casa-falsa/cliente.cnf', '-B', '-e', 'SELECT 1 AS ok'
      ])
      conferir('COM --defaults-file a consulta funciona', r.status === 0 && /ok\n1/.test(r.stdout), r.stderr)
      conferir('COM --defaults-file o init-command do ~/.my.cnf NÃO roda', marca() === '', `marca=${marca()}`)

      // As travas contra comando do cliente no texto: a consulta normal (com barra dentro de aspas) passa, o `\!` não é obedecido.
      const travado = (sql) => cliente(['--defaults-file=/casa-falsa/cliente.cnf', '--binary-mode', '--skip-reconnect'], sql)
      const legitima = travado("SELECT 'a\\\\b'")
      conferir('COM as travas a consulta com barra dentro de aspas funciona', legitima.status === 0, legitima.stderr)
      const comando = travado('SELECT 1 \\! true')
      conferir('COM as travas o cliente não obedece a barra invertida: o texto vai ao servidor, que recusa', comando.status !== 0, comando.stdout + comando.stderr)

      // E o `.my.cnf` falso estava mesmo ao alcance do cliente (senão a prova acima não provaria nada).
      const mostra = docker(['exec', '-e', 'HOME=/casa-falsa', nome, 'mariadb', '--print-defaults'])
      conferir('o ~/.my.cnf falso está no caminho de leitura do cliente (a prova mede algo)', /init-command=CREATE DATABASE IF NOT EXISTS marca_do_my_cnf/.test(mostra.stdout + mostra.stderr), mostra.stdout + mostra.stderr)
    }
  } finally {
    limpar()
    process.removeListener('exit', limpar)
  }
}

try {
  // O contêiner não pode ter ficado para trás.
  const sobrou = execFileSync('docker', ['ps', '-aq', '--filter', `label=${ROTULO}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  conferir('nenhum contêiner de teste ficou para trás', sobrou === '', sobrou)
} catch {
  // sem docker: nada a conferir
}

console.log(`${total - falhou}/${total} casos passaram`)
if (falhou) process.exit(1)
