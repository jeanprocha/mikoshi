#!/usr/bin/env node
/**
 * TESTE SECO do `ponte/cabine.sh` (docs/G9-CABINE.md, item 9.2).
 *
 * Seco quer dizer: nenhuma VPS é tocada, nenhum pacote é instalado. O que dá
 * para provar sem SSH é sintaxe (o script pelo menos não está quebrado) e
 * texto (as decisões de segurança do plano — só 127.0.0.1, instalação não
 * interativa — estão escritas no arquivo, não só na cabeça de quem o
 * escreveu). O que só a VPS de verdade prova (Xvfb sobe, x11vnc conecta,
 * unidade sobrevive a reboot) fica para o relatório desta etapa, feito à mão
 * por SSH — não dá para fixture-ar systemd.
 *
 * A sintaxe é conferida com o Bash de verdade (`bash -n`), não por um parser
 * nosso: um parser de shell escrito à mão erraria exatamente os casos raros
 * que valeriam a pena pegar. No Windows isso é o Git Bash — se não existir
 * nesta máquina, o teste AVISA e não falha por isso (é ambiente, não é o
 * script que está errado).
 *
 *   npm run test:cabine-sh
 */
import { existsSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const CAMINHO = resolve('ponte/cabine.sh')

let total = 0
let falhou = 0
const conferir = (rotulo, ok, detalhe) => {
  total++
  if (!ok) {
    falhou++
    console.log(`FALHOU  ${rotulo}${detalhe ? `\n        ${detalhe}` : ''}`)
  }
}

if (!existsSync(CAMINHO)) {
  console.log(`FALHOU  ${CAMINHO} não existe`)
  process.exit(1)
}
const texto = readFileSync(CAMINHO, 'utf8')

// ------------------------------------------------------------ sintaxe (bash -n)
//
// Caminhos candidatos, em ordem: `bash` do PATH (Git Bash costuma entrar
// aqui quando o shell é ele mesmo), e o caminho fixo da instalação padrão do
// Git for Windows — a mesma dobradinha que o preâmbulo do plano recomenda.
const CANDIDATOS_BASH = ['bash', 'C:\\Program Files\\Git\\bin\\bash.exe']
let bashUsado = null
for (const candidato of CANDIDATOS_BASH) {
  try {
    execFileSync(candidato, ['-n', CAMINHO], { stdio: 'pipe' })
    bashUsado = candidato
    break
  } catch (err) {
    if (err.code === 'ENOENT') continue // este candidato não existe aqui
    conferir('sintaxe: bash -n cabine.sh', false, String(err.stderr || err))
    bashUsado = candidato
    break
  }
}
if (bashUsado) {
  conferir(`sintaxe: bash -n aprova o script (usando ${bashUsado})`, true)
} else {
  console.log(
    'AVISO   nenhum bash encontrado nesta máquina — pulando bash -n (instale Git Bash para cobrir isto)'
  )
}

// --------------------------------------------------------- só 127.0.0.1 nos binds
//
// `0.0.0.0` não pode aparecer em lugar nenhum — seria a cabine ouvindo a
// internet. E toda ocorrência de `-listen` (a flag do x11vnc) precisa ter
// `127` na MESMA linha — sem isso, um `-listen` sem endereço bindaria em
// todas as interfaces por padrão do próprio x11vnc, o que é exatamente o
// buraco que este teste existe para pegar antes da VPS.
conferir('bind: "0.0.0.0" não aparece em lugar nenhum', !texto.includes('0.0.0.0'))

const linhasComListen = texto
  .split('\n')
  .filter((linha) => !/^\s*#/.test(linha) && /(^|[^a-zA-Z-])-listen(?![a-zA-Z0-9])/.test(linha))
for (const linha of linhasComListen) {
  conferir(`bind: "-listen" vem com 127 na mesma linha`, linha.includes('127'), linha.trim())
}
conferir('bind: existe pelo menos um "-listen 127" (x11vnc)', linhasComListen.length > 0)
// x11vnc/libvncserver nesta distro abrem [::]:5900 (todas as interfaces
// IPv6) por dentro da própria inicialização do -rfbport, e nem -no6 nem
// -noipv6 nem -listen6 fecham esse socket de verdade (achado ao vivo na
// VPS, 2026-09-09 — ver "o buraco do IPv6" em cabine.sh). A defesa que
// sobra é a lista de permissão -allow, aplicada no handshake do VNC — sem
// ela, qualquer IPv6 da internet conseguiria falar com a cabine.
conferir(
  'bind: x11vnc restringe quem conecta com -allow 127.0.0.1,::1 (o socket IPv6 não fecha sozinho)',
  /x11vnc.*-allow 127\.0\.0\.1,::1/.test(texto)
)

// ------------------------------------------------------------- subcomandos
for (const sub of ['instalar', 'subir', 'descer', 'status', 'medir']) {
  conferir(`subcomando "${sub}" existe no case`, new RegExp(`^\\s*${sub}\\)`, 'm').test(texto))
  conferir(`subcomando "${sub}" tem uma função cmd_${sub}`, texto.includes(`cmd_${sub}`))
}

// -------------------------------------------------- instalação não interativa
conferir(
  '"instalar" usa DEBIAN_FRONTEND=noninteractive',
  /DEBIAN_FRONTEND=noninteractive/.test(texto)
)
// E precisa estar ANTES do primeiro apt-get, senão a variável não protege nada.
{
  const posVar = texto.indexOf('DEBIAN_FRONTEND=noninteractive')
  const posApt = texto.indexOf('apt-get install')
  conferir(
    'DEBIAN_FRONTEND=noninteractive vem antes do apt-get install',
    posVar !== -1 && posApt !== -1 && posVar < posApt
  )
}

// -------------------------------------------------------- o que o plano pede
conferir('usa Xvfb', texto.includes('Xvfb'))
conferir('usa openbox (WM leve)', texto.includes('openbox'))
conferir('usa x11vnc', texto.includes('x11vnc'))
conferir('usa websockify/novnc', texto.includes('websockify') && texto.includes('novnc'))
conferir(
  'perfil do Chromium em ~/cabine/perfil',
  texto.includes('cabine/perfil') || texto.includes('CABINE_DIR')
)
conferir('perfil recebe chmod 700', /chmod 700/.test(texto))
conferir(
  'instala o Chromium via Playwright (--with-deps)',
  /playwright install chromium --with-deps/.test(texto)
)
conferir('unidades systemd --user (não systemctl sem --user)', texto.includes('systemctl --user'))
// Só linhas de CÓDIGO importam aqui — um comentário que fala "systemctl
// start" em prosa (para explicar o comportamento) não é uma chamada real.
const linhasDeCodigoComSystemctl = texto
  .split('\n')
  .filter((linha) => !/^\s*#/.test(linha) && /systemctl/.test(linha))
conferir(
  'não usa "systemctl " global (sem --user) para as unidades da cabine',
  linhasDeCodigoComSystemctl.every((linha) => /systemctl --user/.test(linha))
)
conferir('resolução 1600x900', texto.includes('1600x900'))
conferir('DISPLAY :9', texto.includes(':9'))
conferir(
  'habilita linger (sobreviver a reboot sem sessão logada)',
  /loginctl enable-linger/.test(texto)
)
conferir('"medir" imprime JSON', /printf .*\{.*\}/.test(texto))

console.log(`${total - falhou}/${total} conferências passaram`)
if (falhou) process.exit(1)
