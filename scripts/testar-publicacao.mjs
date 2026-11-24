#!/usr/bin/env node
/**
 * `npm run test:publicacao` — publicação com um ok e correções de fluxo (item 5 da reavaliação de 2026-10-25,
 * docs/REAVALIACAO-CAPACIDADES.md §9 e linha 11).
 *
 * Seco: nenhum modelo, nenhum dólar, nenhum SSH de verdade. O servidor de homologação é um DUBLÊ de `ssh` (AMBIENTE_SSH_CMD,
 * o mesmo caminho dos outros testes da ponte) e o site publicado é um servidor HTTP em 127.0.0.1; os repositórios git são
 * TEMPORÁRIOS e reais. As ferramentas são as de verdade do `ponte/arquiteta.bundle.mjs` (gere antes com
 * `npx esbuild src/main/arquiteta.ts --bundle --format=esm --platform=node --external:@anthropic-ai/claude-agent-sdk --external:zod --outfile=ponte/arquiteta.bundle.mjs`,
 * senão mede o bundle velho), com o `perguntar` trocado por uma fila de respostas. O envelope contra o qual
 * `simular_guarda` é comparado é o `ENVELOPE_BUNDLE` (padrão `ponte/envelope.bundle.mjs`).
 *
 * O que prova:
 *  1. `publicar_no_ambiente` recusa ANTES de perguntar (nenhum cartão, nenhum SSH), com todos os problemas de uma vez.
 *  2. O cartão: a lista numerada exata, a pasta, o porquê, as conferências e só dois botões; só "Executar o plano" roda
 *     (texto livre, o "Executar" de comando avulso e "Não executar" não rodam nada).
 *  3. Roda em ordem e PARA no primeiro passo que falha ("não rodou" nos seguintes), sem desfazer nada, com saída e duração.
 *  4. As conferências (leitura no servidor e endereço http) rodam só com todos os passos ok e dizem se a publicação está provada.
 *  5. O plano aprovado vale uma vez; plano, ok e resultado ficam em `provas/publicacao-*` da atividade.
 *  6. `reabrir_fase`: estado, motivo, tentativa, histórico; invalida o review final e segura o `concluir_atividade`.
 *  7. `corrigir_commit`, em repositórios git reais: troca só a mensagem (mesma árvore) e recusa nos casos perigosos.
 *  8. `simular_guarda` bate com o envelope (`decidir`) nos casos conhecidos e não executa nada.
 *  8c. ADR "que já existe" é a que está na base do remoto (`origin/<base>`), não a que só está na branch da atividade — na `simular_guarda` e na função da ponte.
 *  9. As descrições e a metodologia apontam para o caminho certo.
 * 10. A origem do envio pode ser a `provas/` da atividade ativa e, no ambiente de TESTE cuja ficha tem `provaSemCartao`, os comandos de
 *     prova da lista fechada (e o envio para `<pasta de prova>/<sub>`) rodam sem cartão (itens 6 e 5 de 26/10).
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comSpecAprovada } from './apoio-spec-aprovada.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 1200).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = process.env.ARQUITETA_BUNDLE ?? join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — gere com: npx esbuild src/main/arquiteta.ts --bundle --format=esm --platform=node --external:@anthropic-ai/claude-agent-sdk --external:zod --outfile=ponte/arquiteta.bundle.mjs`)
  process.exit(1)
}

const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-publicacao-'))

// ------------------------------------------------------------------------------------------------ o servidor dublê
// ANTES de qualquer ferramenta: `ponte/ambiente.mjs` lê estas variáveis uma vez só, na carga do módulo.
const logDoSsh = join(raiz, 'ssh.log')
writeFileSync(logDoSsh, '')
const dubleSsh = join(raiz, 'ssh-duble.mjs')
writeFileSync(
  dubleSsh,
  `
  import { appendFileSync } from 'node:fs'
  const script = process.argv[process.argv.length - 1] || ''
  appendFileSync(process.env.FAKE_SSH_LOG, script + '\\n')
  if (script.includes("tar -C '")) {
    // envio: o tar chega pelo stdin; responde como o "find | wc -l" remoto
    let n = 0
    process.stdin.on('data', (d) => (n += d.length))
    process.stdin.on('end', () => {
      if (script.includes('JA_EXISTE')) { process.stderr.write('mkdir: cannot create directory: File exists\\n'); process.exit(1) }
      process.stdout.write((n > 0 ? '2' : '0') + '\\n'); process.exit(0)
    })
  } else if (script.includes('FALHA') || script.includes('reload falha-fpm')) {
    process.stderr.write('falha simulada do servidor\\n'); process.exit(3)
  } else if (script.includes('ls -1d -- ') && script.includes("6.6.0.1'.pub")) {
    // 18/11: a homologação da REIN como estava — um .pubNN, dois backups pelo commit (o velho e o deste plano) e um nome feito à mão
    const origem = (script.match(/ls -1d -- '([^']+)'\\.pub/) || [])[1] || ''
    process.stdout.write([origem + '.pub70', origem + '.pub-fcbb336', origem + '.pub-7c5ecb8', origem, origem + '.pub-backup'].join('\\n') + '\\n'); process.exit(0)
  } else if (script.includes('ls -1d -- ')) {
    // 14/11: a listagem dos backups que a ponte faz antes de limpar — três .pubNN, a própria pasta e um .anterior feito à mão
    const origem = (script.match(/ls -1d -- '([^']+)'\\.pub/) || [])[1] || ''
    process.stdout.write([origem + '.pub1', origem + '.pub2', origem + '.pub3', origem, origem + '.anterior-x'].join('\\n') + '\\n'); process.exit(0)
  } else if (script.includes('cat versao.txt')) {
    process.stdout.write('6.6.0.1\\n'); process.exit(0)
  } else if (script.includes('saida-grande.txt')) {
    // AP: uma saída de 20 KB, como a prova de 67 KB da REIN (29/10)
    let s = ''; for (let i = 0; i < 400; i++) s += 'linha ' + i + ' ' + 'x'.repeat(40) + '\\n'
    process.stdout.write('INICIO\\n' + s + 'FIM\\n'); process.exit(0)
  } else {
    process.stdout.write('feito: ' + script + '\\n'); process.exit(0)
  }
  `
)
process.env.AMBIENTE_SSH_CMD = dubleSsh
process.env.FAKE_SSH_LOG = logDoSsh
process.env.AMBIENTE_ACESSOS_DIR = join(raiz, 'acessos')
process.env.AMBIENTE_PROJETOS_JSON = join(raiz, 'acessos', 'projetos.json')
process.env.AMBIENTE_CONFERIR_LOCAL = '1'
process.env.AMBIENTE_TIMEOUT_CONFERENCIA_MS = '1500'
// O GET rápido que antecede o cartão (26/10): mais largo que o /lento (6 s) do teste da seção 4, que prova o prazo da conferência DEPOIS.
process.env.AMBIENTE_TIMEOUT_ENDERECO_ANTES_MS = '9000'
// A identidade do git para os commits que as ferramentas fazem (a `corrigir_commit` emenda pelo git de verdade).
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Teste'
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t'
const chamadasAoSsh = () => readFileSync(logDoSsh, 'utf8').split('\n').filter(Boolean)
const limparLog = () => writeFileSync(logDoSsh, '')

// O "site publicado": a raiz mostra a versão, /nao dá 404, /vai redireciona, /lento passa do tempo da conferência.
const site = createServer((req, res) => {
  if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><title>Ctrl-e 6.6.0.1</title></html>'); return }
  if (req.url === '/vai') { res.writeHead(301, { location: '/' }); res.end(); return }
  if (req.url === '/lento') { setTimeout(() => { res.writeHead(200); res.end('tarde') }, 6000); return }
  res.writeHead(404); res.end('não achei')
})
await new Promise((r) => site.listen(0, '127.0.0.1', r))
const URL_DO_SITE = `http://127.0.0.1:${site.address().port}`

const { criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)

// ------------------------------------------------------------------------------------------------ apoio
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' }).toString().trim()
const PRONTO = { escopo_de_teste: 'o que a fase mexe', teste_final: 'teste seco: nada a rodar de ponta a ponta', criterios_aceite: 'teste seco: nenhum resultado a cobrar' }
const APROVAR = { resumo: 'fases de ambiente de teste seco', decisoes: 'nenhuma decisão: é teste seco' }

const AMBIENTES = (extra = {}) =>
  JSON.stringify({
    homologacao: { host: 'h-hml', pasta: '/var/www/html/c7/web', branchBase: 'homolog', escrita: true, ...extra },
    producao: { host: 'h-prod', pasta: '/var/www/html/c7/web', branchBase: 'master' }
  })

/**
 * Um laboratório: HOME próprio (é a raiz do envelope), o projeto dentro dele, as ferramentas de verdade e um `perguntar` que
 * anota cada pergunta. O cartão de publicação (a pergunta cujas opções têm "Executar…") responde pela fila `cartoes`; o resto
 * (os gates de SPEC e plano) o Jean aprova.
 */
function laboratorio({ nome = 'rein', git: comGit = false, repositorios, ambientes = AMBIENTES() } = {}) {
  const home = mkdtempSync(join(raiz, 'lab-'))
  const proj = join(home, nome)
  mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), ambientes)
  // O que vai para o servidor: um "dist" e uma pasta com cara de segredo.
  mkdirSync(join(proj, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(proj, 'dist', 'index.html'), '<html></html>')
  writeFileSync(join(proj, 'dist', 'assets', 'index-abc.js'), 'console.log(1)')
  mkdirSync(join(proj, 'comSegredo'), { recursive: true })
  writeFileSync(join(proj, 'comSegredo', 'index.html'), 'x')
  writeFileSync(join(proj, 'comSegredo', '.env.local'), 'X=1')
  writeFileSync(join(home, 'ponte-trabalho.mjs'), "process.stdin.on('data', () => {}).on('end', () => console.log(JSON.stringify({ event: 'turno-fim', sessionId: 's', resultado: 'sem achados' })))\n")
  const perguntas = []
  const cartoes = []
  const projeto = { apelido: nome, pasta: proj, ...(repositorios ? { repositorios: repositorios(proj) } : {}) }
  const servidor = criarFerramentasArquiteta({
    home,
    base: home,
    projeto,
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      perguntas.push(p)
      if (p.opcoes?.some((o) => /^Executar/.test(o.rotulo))) return cartoes.shift() ?? { texto: 'Não executar — Nada roda' }
      return { texto: 'pode ir', aprovado: true }
    },
    avisar: () => {}
  })
  const bruto = comSpecAprovada(home, async (n, args = {}) => servidor.instance._registeredTools[n].handler(args, {}))
  const chamar = async (n, args = {}) => (await bruto(n, args)).content[0].text
  const chamarCru = async (n, args = {}) => {
    const r = await bruto(n, args)
    return { texto: r.content[0].text, erro: r.isError === true }
  }
  const pasta = () => join(home, 'atividades', readdirSync(join(home, 'atividades'))[0])
  const arquivoDoEstado = () => join(pasta(), 'atividade.json')
  const estado = () => JSON.parse(readFileSync(arquivoDoEstado(), 'utf8'))
  const gravarEstado = (mudanca) => writeFileSync(arquivoDoEstado(), JSON.stringify({ ...estado(), ...mudanca }, null, 2))
  const ferramenta = (n) => servidor.instance._registeredTools[n]
  return { home, proj, perguntas, cartoes, chamar, chamarCru, pasta, estado, gravarEstado, ferramenta, historico: () => readFileSync(join(pasta(), 'historico.md'), 'utf8'), plano: () => readFileSync(join(pasta(), 'PLAN.md'), 'utf8') }
}

const DEUS_OK = 'Executar o plano — Roda exatamente estes passos, nesta ordem, uma vez, e depois as conferências.'
const PASSOS_BONS = [
  { tipo: 'enviar', origem: 'dist', destino: '/var/www/html/c7/web/6.6.0.novo' },
  { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' },
  { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }
]
const CONFERIR_BOM = [
  { comando: 'cat versao.txt', esperado_texto: '6.6.0.1' },
  { url: `${URL_DO_SITE}/`, esperado_texto: 'Ctrl-e', esperado_status: 200 }
]
const PORQUE = 'Publica a versão 6.6.0.1 do site em homologação, trocando a pasta no ar de uma vez.'

try {
  // ============================================================================================ 1
  console.log('\n1) publicar_no_ambiente: a guarda recusa ANTES de perguntar, com tudo de uma vez')
  {
    const L = laboratorio()
    const recusa = async (rotulo, args, trecho) => {
      limparLog()
      const antes = L.perguntas.length
      const r = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM, ...args })
      ok(`${rotulo}: recusa sem perguntar e sem tocar o servidor`, r.erro && r.texto.includes('recusado antes de perguntar') && L.perguntas.length === antes && chamadasAoSsh().length === 0, r.texto)
      ok(`${rotulo}: diz qual e por quê`, trecho.every((t) => r.texto.includes(t)), r.texto)
      return r.texto
    }
    await recusa('passo com ";"', { passos: [PASSOS_BONS[0], { tipo: 'comando', comando: 'mv a b; rm -rf c' }] }, ['passo 2', 'um passo por ok'])
    await recusa('passo que toca segredo', { passos: [PASSOS_BONS[0], { tipo: 'comando', comando: 'cat .env' }] }, ['passo 2', 'segredo'])
    await recusa('caminho fora da pasta do ambiente', { passos: [PASSOS_BONS[0], { tipo: 'comando', comando: 'mv 6.6.0 /etc/nginx/x' }] }, ['passo 2'])
    await recusa('ambiente sem "escrita"', { ambiente: 'producao' }, ['não aceita escrita'])
    await recusa('ambiente que não existe', { ambiente: 'homolog' }, ['não existe', 'homologacao'])
    await recusa('envio de pasta com cara de segredo', { passos: [{ tipo: 'enviar', origem: 'comSegredo', destino: '/var/www/html/c7/web/x.novo' }, PASSOS_BONS[1]] }, ['passo 1', 'segredo'])
    await recusa('envio para fora da pasta do ambiente', { passos: [{ tipo: 'enviar', origem: 'dist', destino: '/etc/nginx/site' }, PASSOS_BONS[1]] }, ['passo 1'])
    await recusa('origem que não existe', { passos: [{ tipo: 'enviar', origem: 'nao-existe', destino: '/var/www/html/c7/web/x.novo' }, PASSOS_BONS[1]] }, ['passo 1'])
    await recusa('dois envios para o mesmo destino', { passos: [PASSOS_BONS[0], PASSOS_BONS[0]] }, ['passo 2', 'passo 1 já cria'])
    await recusa('nenhum passo', { passos: [] }, ['0 passo(s)', 'de 1 a 25'])
    await recusa('conferência por comando sem o que esperar', { conferir: [{ comando: 'cat versao.txt' }] }, ['conferência 1', 'esperado_vazio'])
    await recusa('mais de 25 passos', { passos: Array.from({ length: 26 }, (_, i) => ({ tipo: 'comando', comando: `touch a${i}` })) }, ['26 passo(s)'])
    await recusa('passo com os dois formatos misturados', { passos: [{ tipo: 'comando', comando: 'touch a', destino: '/x' }, PASSOS_BONS[1]] }, ['passo 1', 'não leva origem nem destino'])
    await recusa('envio sem destino', { passos: [{ tipo: 'enviar', origem: 'dist' }, PASSOS_BONS[1]] }, ['passo 1', 'origem'])
    await recusa('mais de cinco conferências', { conferir: Array.from({ length: 6 }, () => ({ comando: 'cat versao.txt' })) }, ['6 conferências'])
    await recusa('conferência por leitura que escreve', { conferir: [{ comando: 'rm versao.txt', esperado_texto: 'x' }] }, ['conferência 1'])
    await recusa('conferência por endereço sem o que esperar', { conferir: [{ url: `${URL_DO_SITE}/` }] }, ['conferência 1', 'esperado_texto'])
    await recusa('conferência com os dois (comando e url)', { conferir: [{ comando: 'cat versao.txt', url: `${URL_DO_SITE}/`, esperado_texto: 'x' }] }, ['conferência 1', 'exatamente um'])
    await recusa('conferência por endereço que não é http', { conferir: [{ url: 'ftp://exemplo.com/x', esperado_texto: 'x' }] }, ['conferência 1'])
    delete process.env.AMBIENTE_CONFERIR_LOCAL
    await recusa('conferência por endereço da própria máquina', { conferir: [{ url: 'http://127.0.0.1:9/x', esperado_status: 200 }] }, ['conferência 1', 'desta própria máquina'])
    await recusa('conferência com usuário e senha no endereço', { conferir: [{ url: 'https://u:s@exemplo.com/', esperado_status: 200 }] }, ['conferência 1', 'usuário nem senha'])
    process.env.AMBIENTE_CONFERIR_LOCAL = '1'
    const varios = await recusa(
      'três problemas juntos',
      { passos: [{ tipo: 'comando', comando: 'cat .env' }, PASSOS_BONS[1], { tipo: 'comando', comando: 'touch a && touch b' }], conferir: [{ comando: 'rm x', esperado_texto: 'x' }] },
      ['passo 1', 'passo 3', 'conferência 1']
    )
    ok('os problemas vêm um por linha, para corrigir o plano numa volta só', (varios.match(/^- /gm) ?? []).length >= 3, varios)
    ok('nada foi perguntado em nenhuma das recusas', L.perguntas.length === 0)
    // 04/11 (item 9): o passo de enfeite (`php artisan --version`) só existia porque o mínimo era 2.
    limparLog()
    L.cartoes.push({ texto: 'Não executar — Nada roda' })
    const umPasso = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [PASSOS_BONS[1]], conferir: CONFERIR_BOM })
    ok('um passo só chega ao cartão', !umPasso.erro && umPasso.texto.includes('NÃO aprovou'), umPasso.texto)
    L.perguntas.length = 0

    // 26/10 (REIN), atrito 3a: ambiente com escritaExtra (a pasta do Web) — o relativo de mv/cp/rm/ln cairia em <pasta>.
    const E = laboratorio({ ambientes: AMBIENTES({ pasta: '/var/www/html/c7/api', escritaExtra: ['/var/www/html/c7/web'] }) })
    const recusaE = async (rotulo, passos, trechos) => {
      limparLog()
      const r = await E.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos, conferir: CONFERIR_BOM })
      ok(`escritaExtra, ${rotulo}: recusa sem perguntar e sem tocar o servidor`, r.erro && r.texto.includes('recusado antes de perguntar') && E.perguntas.length === 0 && chamadasAoSsh().length === 0, r.texto)
      ok(`escritaExtra, ${rotulo}: diz onde os comandos rodam e pede caminho absoluto para a escritaExtra`, trechos.every((t) => r.texto.includes(t)), r.texto)
    }
    const envio = { tipo: 'enviar', origem: 'dist', destino: '/var/www/html/c7/web/6.6.0.novo' }
    await recusaE('mv relativo (o caso real)', [envio, { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' }, { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }], ['passo 2', 'os comandos rodam em /var/www/html/c7/api', 'caminho absoluto', '/var/www/html/c7/web', '`6.6.0`'])
    await recusaE('mv com um lado só relativo, rm e cp relativos', [envio, { tipo: 'comando', comando: 'mv /var/www/html/c7/web/6.6.0 antigo' }, { tipo: 'comando', comando: 'rm -rf velho' }, { tipo: 'comando', comando: 'cp -a /var/www/html/c7/web/6.6.0 copia' }], ['passo 2', 'passo 3', 'passo 4'])
    await recusaE('ln -sfn com o NOME do link relativo', [envio, { tipo: 'comando', comando: 'ln -sfn /var/www/html/c7/web/6.6.0.novo atual' }], ['passo 2', '`atual`'])
    // O que continua valendo: absoluto, ~ e variável não são relativos; o alvo relativo de um link simbólico é relativo ao link.
    limparLog()
    E.cartoes.push({ texto: 'Não executar — Nada roda' })
    const absoluto = await E.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [envio, { tipo: 'comando', comando: 'mv /var/www/html/c7/web/6.6.0 /var/www/html/c7/web/6.6.0.anterior' }, { tipo: 'comando', comando: 'ln -sfn 6.6.0.novo /var/www/html/c7/web/atual' }, { tipo: 'comando', comando: 'chmod -R g+w 6.6.0' }], conferir: CONFERIR_BOM })
    ok('escritaExtra: caminho absoluto passa até o cartão (o alvo relativo de ln -s e comandos fora de mv/cp/rm/ln não contam)', !absoluto.erro && absoluto.texto.includes('NÃO aprovou') && E.perguntas.some((p) => p.opcoes?.some((o) => o.rotulo === 'Executar o plano')) && chamadasAoSsh().length === 0, absoluto.texto)
    // Sem escritaExtra o relativo só pode cair em <pasta> e continua valendo (PASSOS_BONS, as seções 2 a 5).
    const semExtra = laboratorio()
    semExtra.cartoes.push({ texto: 'Não executar — Nada roda' })
    const relativoSemExtra = await semExtra.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('sem escritaExtra: mv relativo continua valendo', !relativoSemExtra.erro && relativoSemExtra.texto.includes('NÃO aprovou'), relativoSemExtra.texto)

    // 26/10 (REIN), atrito 3b: a conferência por endereço que nem responde é recusada ANTES do cartão.
    const fechado = createServer()
    await new Promise((r) => fechado.listen(0, '127.0.0.1', r))
    const portaFechada = fechado.address().port
    await new Promise((r) => fechado.close(r))
    const naoResponde = await recusa('conferência por endereço que não responde (porta fechada)', { conferir: [{ url: `http://127.0.0.1:${portaFechada}/ctrle7/6.6.0/`, esperado_status: 200 }] }, ['conferência 1', 'o endereço não responde', 'fora da VPN'])
    ok('o endereço que não responde não abriu cartão', !L.perguntas.some((p) => p.opcoes?.some((o) => /^Executar/.test(o.rotulo))), naoResponde)
    // Qualquer status é resposta: o 404 (site ainda sem a versão) passa até o cartão; quem prova a versão é a conferência de depois.
    L.cartoes.push({ texto: 'Não executar — Nada roda' })
    const quatrocentos = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: [{ url: `${URL_DO_SITE}/nao`, esperado_status: 404 }] })
    ok('endereço que responde 404 antes da publicação passa até o cartão (a recusa é só para "sem status")', !quatrocentos.erro && quatrocentos.texto.includes('NÃO aprovou'), quatrocentos.texto)
  }

  // ============================================================================================ 2
  console.log('\n2) o cartão e o ok: só o botão "Executar o plano" roda')
  {
    const L = laboratorio()
    limparLog()
    const respostas = [
      'pode ir',
      'sim, executa',
      'executar o plano',
      'Executar — Roda exatamente este comando, uma vez, no servidor.',
      'Executar o plano',
      'Não executar — Nada roda; a Arquiteta segue sem este plano ou propõe outro.',
      'Executar o planos — mais um'
    ]
    for (const texto of respostas) L.cartoes.push({ texto, aprovado: true })
    const resultados = []
    for (let i = 0; i < respostas.length; i++) {
      limparLog()
      const r = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
      resultados.push({ texto: respostas[i], r, ssh: chamadasAoSsh().length })
    }
    for (const { texto, r, ssh } of resultados) {
      ok(`"${texto.slice(0, 40)}" não roda nada`, ssh === 0 && r.texto.includes('NÃO aprovou') && !r.erro, `${ssh} chamadas — ${r.texto.slice(0, 200)}`)
    }
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const aprovado = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('o clique em "Executar o plano" roda', !aprovado.erro && aprovado.texto.includes('rodaram, com o ok do Jean') && chamadasAoSsh().length > 0, aprovado.texto.slice(0, 300))
    L.cartoes.push({ texto: `${DEUS_OK}. pode seguir mesmo` })
    const comComplemento = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('o botão com o complemento do Jean também vale (a web emenda o texto depois do porquê)', !comComplemento.erro, comComplemento.texto.slice(0, 200))

    const cartao = L.perguntas[0]
    ok('o cartão é uma pergunta com exatamente dois botões, nesta ordem', cartao.tipo === 'pergunta' && JSON.stringify(cartao.opcoes.map((o) => o.rotulo)) === JSON.stringify(['Executar o plano', 'Não executar']), JSON.stringify(cartao.opcoes))
    ok('o cartão traz a lista numerada exata, na ordem', cartao.texto.includes('1. ENVIAR a pasta `dist` desta VPS (2 arquivo(s)') && cartao.texto.includes('para `/var/www/html/c7/web/6.6.0.novo` no servidor') && cartao.texto.indexOf('2. `mv 6.6.0 6.6.0.anterior`') > cartao.texto.indexOf('1. ENVIAR') && cartao.texto.indexOf('3. `mv 6.6.0.novo 6.6.0`') > cartao.texto.indexOf('2. `mv'), cartao.texto)
    ok('o cartão traz o ambiente, a pasta do ambiente e o porquê', cartao.texto.includes('"homologacao"') && cartao.texto.includes('/var/www/html/c7/web') && cartao.texto.includes(`Por quê: ${PORQUE}`), cartao.texto)
    ok('o cartão traz as conferências (leitura e endereço, com o que esperar)', cartao.texto.includes('1. no servidor (só leitura): `cat versao.txt` — deve conter "6.6.0.1"') && cartao.texto.includes(`2. no site: ${URL_DO_SITE}/ — deve responder 200 e conter "Ctrl-e"`), cartao.texto)
    ok('o cartão diz que só o botão roda, que para no primeiro erro e que repetir pede ok novo', cartao.texto.includes('Só o botão "Executar o plano"') && cartao.texto.includes('PARA ali') && cartao.texto.includes('repetir o plano pede um ok novo'), cartao.texto)
    ok('a frase curta fala de 3 passos e do ambiente', /3 passos/.test(cartao.frase) && cartao.frase.includes('homologacao') && cartao.frase.length < 240, cartao.frase)
    console.log(`\n--- o cartão como o Jean o vê ---\n${cartao.texto}\n[ ${cartao.opcoes.map((o) => o.rotulo).join(' ]  [ ')} ]\n---\n`)
  }

  // ============================================================================================ 3
  console.log('\n3) roda em ordem, PARA no primeiro passo que falha e não desfaz nada')
  {
    const L = laboratorio()
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const passos = [
      { tipo: 'enviar', origem: 'dist', destino: '/var/www/html/c7/web/6.6.0.novo' },
      { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' },
      { tipo: 'comando', comando: 'touch FALHA' },
      { tipo: 'comando', comando: 'mv 6.6.0.novo 6.6.0' }
    ]
    const r = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos, conferir: CONFERIR_BOM })
    const chamadas = chamadasAoSsh()
    ok('o resultado é erro (a publicação não aconteceu)', r.erro, r.texto)
    ok('o SSH recebeu os três primeiros passos, na ordem, e nada do quarto', chamadas.length === 3 && chamadas[0].includes("tar -C '/var/www/html/c7/web/6.6.0.novo'") && chamadas[1].endsWith("&& mv 6.6.0 6.6.0.anterior") && chamadas[2].endsWith('&& touch FALHA'), JSON.stringify(chamadas))
    ok('diz onde parou e quantos rodaram', r.texto.includes('O plano PAROU no passo 3') && r.texto.includes('Rodaram 2 de 4') && r.texto.includes('1 não rodaram'), r.texto)
    ok('por passo: rodou, rodou, FALHOU, NÃO RODOU', /1\. rodou \(\d+,\d s\)/.test(r.texto) && /2\. rodou \(/.test(r.texto) && /3\. FALHOU \(/.test(r.texto) && /4\. NÃO RODOU/.test(r.texto), r.texto)
    ok('a saída do passo que falhou aparece', r.texto.includes('falha simulada do servidor'), r.texto)
    ok('a saída do envio aparece (quantos arquivos chegaram)', r.texto.includes('enviados 2 arquivo(s)'), r.texto)
    ok('diz o que ficou feito e o que não, e que nada foi desfeito sozinho', r.texto.includes('Nada foi desfeito sozinho') && r.texto.includes('Ficou FEITO no servidor: passo 1, passo 2') && r.texto.includes('Ficou por fazer: passo 3, passo 4'), r.texto)
    ok('as conferências não rodam e a resposta diz que a publicação não está provada', r.texto.includes('As conferências NÃO rodaram porque um passo falhou') && !chamadas.some((c) => c.includes('cat versao.txt')), r.texto)
    ok('o plano que já rodou não vale de novo (a resposta pede ok novo)', r.texto.includes('pede um ok novo'), r.texto)

    // Falha logo no primeiro passo: todos os outros "não rodaram".
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const primeiro = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [{ tipo: 'enviar', origem: 'dist', destino: '/var/www/html/c7/web/JA_EXISTE' }, PASSOS_BONS[1], PASSOS_BONS[2]] })
    ok('falha no passo 1: os outros dois "NÃO RODOU" e o SSH só viu o envio', primeiro.erro && /1\. FALHOU/.test(primeiro.texto) && /2\. NÃO RODOU/.test(primeiro.texto) && /3\. NÃO RODOU/.test(primeiro.texto) && chamadasAoSsh().length === 1 && primeiro.texto.includes('File exists'), primeiro.texto)
    // 24/11 (task 22462): plano que para depois de um `mv` para `.pub`: o resultado nomeia a pasta que ficou e não apaga nada.
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const comPub = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [{ tipo: 'enviar', origem: 'dist', destino: '/var/www/html/c7/web/6.6.0.novo' }, { tipo: 'comando', comando: 'mv /var/www/html/c7/web/6.6.0 /var/www/html/c7/web/6.6.0.pub9' }, { tipo: 'comando', comando: 'touch FALHA' }], conferir: CONFERIR_BOM })
    ok('passo que falha depois do mv para .pub: o resultado diz que a `.pub9` ficou no servidor e que sai na próxima publicação completa; nada foi apagado', comPub.erro && comPub.texto.includes('que ficaram no servidor') && comPub.texto.includes('6.6.0.pub9') && !comPub.texto.includes('apagadas pela plataforma') && !chamadasAoSsh().some((l) => l.includes('rm -rf')), comPub.texto)
  }

  // ============================================================================================ 4
  console.log('\n4) as conferências depois da publicação')
  {
    const L = laboratorio()
    const publicar = async (conferir, cartao = DEUS_OK) => {
      L.cartoes.push({ texto: cartao })
      limparLog()
      const r = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir })
      return { ...r, chamadas: chamadasAoSsh() }
    }
    const boa = await publicar(CONFERIR_BOM)
    ok('todos os passos e as duas conferências passam: provada, e não é erro', !boa.erro && boa.texto.includes('Todas as conferências passaram: a publicação está provada'), boa.texto)
    ok('a conferência por leitura rodou DEPOIS dos três passos, na pasta do ambiente', boa.chamadas.length === 4 && boa.chamadas[3] === "cd '/var/www/html/c7/web' && cat versao.txt", JSON.stringify(boa.chamadas))
    ok('o resultado de cada conferência vem com o que viu (6.6.0.1 e HTTP 200 com o texto)', boa.texto.includes('6.6.0.1') && boa.texto.includes('HTTP 200 (esperado 200) — confere') && boa.texto.includes('texto "Ctrl-e": encontrado'), boa.texto)

    const textoErrado = await publicar([{ comando: 'cat versao.txt', esperado_texto: '6.7.0' }])
    ok('conferência cujo texto não bate: os passos rodaram, a publicação NÃO está provada e é erro', textoErrado.erro && textoErrado.texto.includes('MAS alguma conferência FALHOU') && textoErrado.texto.includes('texto "6.7.0": NÃO encontrado'), textoErrado.texto)
    const statusErrado = await publicar([{ url: `${URL_DO_SITE}/nao`, esperado_status: 200 }])
    ok('endereço que dá 404 onde se esperava 200: falha, com o começo da resposta', statusErrado.erro && statusErrado.texto.includes('HTTP 404 (esperado 200) — NÃO confere') && statusErrado.texto.includes('começo da resposta: não achei'), statusErrado.texto)
    const semStatus = await publicar([{ url: `${URL_DO_SITE}/nao`, esperado_texto: 'Ctrl-e' }])
    ok('sem esperado_status vale só 2xx: o 404 falha mesmo sem texto a comparar', semStatus.erro && semStatus.texto.includes('(esperado 2xx) — NÃO confere'), semStatus.texto)
    const redirecionamento = await publicar([{ url: `${URL_DO_SITE}/vai`, esperado_status: 301 }])
    ok('o redirecionamento não é seguido: quem espera 301 recebe 301', !redirecionamento.erro && redirecionamento.texto.includes('HTTP 301 (esperado 301) — confere'), redirecionamento.texto)
    const lento = await publicar([{ url: `${URL_DO_SITE}/lento`, esperado_status: 200 }])
    ok('endereço que não responde no prazo: falha dizendo o prazo, sem pendurar', lento.erro && lento.texto.includes('não respondeu em 1500ms'), lento.texto)
    const naoVazia = await publicar([{ comando: 'cat versao.txt', esperado_vazio: true }])
    ok('esperado_vazio com saída: falha e diz por quê', naoVazia.erro && naoVazia.texto.includes('deveria ser vazia'), naoVazia.texto)
    const leituraFalha = await publicar([{ comando: 'cat FALHA.txt', esperado_texto: 'x' }])
    ok('conferência por leitura que sai com erro: falha', leituraFalha.erro && leituraFalha.texto.includes('falha simulada do servidor'), leituraFalha.texto)
    const semConferir = await publicar(undefined)
    ok('sem conferir: roda, mas a resposta avisa que nada prova a publicação', !semConferir.erro && semConferir.texto.includes('Nenhuma conferência foi declarada'), semConferir.texto)
  }

  // ============================================================================================ 5
  console.log('\n5) o plano vale uma vez, e a prova fica na pasta da atividade')
  {
    const L = laboratorio()
    await L.chamar('iniciar_atividade', { tipo: 'verificacao', porte: 'pequeno', titulo: 'Publicar o site', objetivo: 'publicar a versão 6.6.0.1 em homologação' })
    L.cartoes.push({ texto: DEUS_OK }, { texto: 'Não executar — Nada roda; a Arquiteta segue sem este plano ou propõe outro. Ainda não: o Marcelo está testando.' })
    limparLog()
    const primeira = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    const aposAprovado = chamadasAoSsh().length
    const segunda = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('repetir o MESMO plano pergunta de novo (o ok da primeira não vale para a segunda)', L.perguntas.filter((p) => p.opcoes?.some((o) => o.rotulo === 'Executar o plano')).length === 2, `${L.perguntas.length} perguntas`)
    ok('a segunda, recusada pelo Jean, não rodou nada', segunda.texto.includes('NÃO aprovou') && chamadasAoSsh().length === aposAprovado, segunda.texto)

    const provas = join(L.pasta(), 'provas')
    const pastas = existsSync(provas) ? readdirSync(provas).filter((n) => n.startsWith('publicacao-')) : []
    ok('duas pastas de prova (uma por plano, mesmo o recusado)', pastas.length === 2, JSON.stringify(pastas))
    const textos = pastas.map((n) => readFileSync(join(provas, n, 'publicacao.md'), 'utf8'))
    const doAprovado = textos.find((t) => t.includes('Aprovado: o plano rodou'))
    const doRecusado = textos.find((t) => t.includes('NÃO aprovado: nada rodou'))
    ok('a prova do aprovado guarda o plano exato, a resposta literal do Jean e o resultado de cada passo e conferência', !!doAprovado && doAprovado.includes('3. `mv 6.6.0.novo 6.6.0`') && doAprovado.includes(DEUS_OK) && doAprovado.includes('### 1. rodou') && doAprovado.includes('### 3. rodou') && doAprovado.includes('## Conferências') && doAprovado.includes('HTTP 200'), doAprovado)
    ok('a prova do recusado guarda o plano e o que o Jean disse', !!doRecusado && doRecusado.includes('o Marcelo está testando') && !doRecusado.includes('## Resultado'), doRecusado)
    ok('a resposta diz onde a prova ficou', primeira.texto.includes('publicacao.md') && primeira.texto.includes('provas'), primeira.texto)
  }

  // ============================================================================================ 6
  console.log('\n6) reabrir_fase: a mesma fase volta, com o motivo; o review final deixa de valer')
  {
    const L = laboratorio()
    const fase = (nome, depende = []) => ({ nome, instrucao: `teste seco: ${nome}`, teste: 'nada a testar, é teste seco', depende, tipo: 'ambiente' })
    const semAtividade = await L.chamar('reabrir_fase', { numero: 1, motivo: 'a fase deixou o site sem a versão nova' })
    ok('sem atividade: recusa', semAtividade.includes('sem atividade ativa'), semAtividade)
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Reabrir', objetivo: 'provar a reabertura de fase' })
    await L.chamar('definir_fases', { fases: [fase('primeira'), fase('segunda', [1]), fase('terceira', [1, 2])], ...PRONTO })
    const antesDoPlano = await L.chamar('reabrir_fase', { numero: 1, motivo: 'a fase deixou o site sem a versão nova' })
    ok('antes do plano aprovado: recusa (a atividade não está em execução)', antesDoPlano.includes('só se reabre fase com o plano aprovado'), antesDoPlano)
    await L.chamar('aprovar_plano', APROVAR)
    // Uma fase de ambiente se cumpre com a prova do Jean: pergunta, resposta, e só então o veredito (a observação conta).
    let rodada = 0
    const PERGUNTAS_DO_JEAN = ['A tela inicial do site mostra a versão nova no rodapé?', 'O botão de entrar abre o formulário sem erro de console?', 'Depois de sair e voltar, a sessão continua aberta?', 'O relatório de OS lista os clientes na ordem certa?', 'A busca por cliente devolve o endereço completo?', 'Os totais do painel batem com a planilha do Marcelo?', 'O cadastro de equipamento salva e reaparece na lista?']
    const fecharFase = async (n, executar = true) => {
      if (executar) await L.chamar('executar_fase', { numero: n })
      // Perguntas bem diferentes entre si: a Arquiteta recusa a dúvida repetida (mesmas primeiras palavras, ou 70% das palavras iguais).
      await L.chamar('perguntar_ao_jean', { pergunta: PERGUNTAS_DO_JEAN[rodada++] ?? `Pergunta avulsa ${rodada}`, fraseParaOJean: 'Bate com o esperado?' })
      const veredito = await L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `a fase ${n} bateu com o que o Jean viu (rodada ${rodada})`, achados: 'nada' })
      ok(`(apoio) a fase ${n} fechou ok`, veredito.includes('fase concluída'), veredito)
    }
    await L.chamar('executar_fase', { numero: 1 })
    const emCurso = await L.chamar('reabrir_fase', { numero: 1, motivo: 'a fase deixou o site sem a versão nova' })
    ok('fase em curso: recusa e manda fechar com marcar_fase', emCurso.includes('está "em-curso"') && emCurso.includes('marcar_fase'), emCurso)
    await fecharFase(1, false)
    const pendente = await L.chamar('reabrir_fase', { numero: 2, motivo: 'a fase deixou o site sem a versão nova' })
    ok('fase que não está ok (pendente): recusa', pendente.includes('está "pendente", não "ok"'), pendente)
    const inexistente = await L.chamar('reabrir_fase', { numero: 9, motivo: 'a fase deixou o site sem a versão nova' })
    ok('fase que não existe: recusa', inexistente.includes('não existe a fase 9'), inexistente)
    const semMotivo = await L.chamar('reabrir_fase', { numero: 1, motivo: '   curto ' })
    ok('motivo curto demais: recusa e diz o que falta', semMotivo.includes('"motivo"') && L.estado().fases[0].estado === 'ok', semMotivo)
    await fecharFase(2)

    const r = await L.chamarCru('reabrir_fase', { numero: 1, motivo: 'o review da fase 2 mostrou que a fase 1 gravou a versão no arquivo errado' })
    const f1 = L.estado().fases[0]
    ok('reabrir: ok, e a resposta cita a fase, a tentativa e o executar_fase', !r.erro && r.texto.includes('reaberta: pendente, tentativa 2') && r.texto.includes('executar_fase'), r.texto)
    ok('no estado: pendente, tentativa somada, sem a hora de conclusão', f1.estado === 'pendente' && f1.tentativa === 2 && f1.concluidaEm === undefined, JSON.stringify(f1))
    ok('no estado: o motivo registrado na fase', f1.reaberturas?.length === 1 && f1.reaberturas[0].motivo.includes('arquivo errado'), JSON.stringify(f1.reaberturas))
    ok('o historico.md e o PLAN.md contam a reabertura e o motivo', L.historico().includes('Fase 1 · reaberta') && L.historico().includes('arquivo errado') && L.plano().includes('Fase 1 · reaberta') && L.plano().includes('arquivo errado'))
    ok('a resposta lista as fases que dependem dela e continuam ok', r.texto.includes('As fases 2 dependem dela'), r.texto)
    ok('sem review final ainda: nada foi invalidado', L.estado().reviewFinalInvalidado === undefined)
    const executarDeNovo = await L.chamar('executar_fase', { numero: 1 })
    ok('a fase reaberta pode ser executada de novo (como a que falhou)', !executarDeNovo.toLowerCase().includes('já está concluída') && L.estado().fases[0].estado === 'em-curso', executarDeNovo.slice(0, 200))
    const outraEmCurso = await L.chamar('reabrir_fase', { numero: 2, motivo: 'a fase 2 depende da 1 que acabou de mudar' })
    ok('com outra fase em curso: recusa (as duas escreveriam na mesma árvore)', outraEmCurso.includes('em curso') && outraEmCurso.includes('antes de reabrir outra'), outraEmCurso)
    await fecharFase(1, false)
    await fecharFase(3)

    // O review final roda de verdade (sessão falsa); depois uma fase é reaberta.
    const final = await L.chamar('revisar_mudanca', { foco: 'a atividade inteira', caminhos: ['docs/.IA/state/session.md'], tipo: 'final' })
    ok('o review final rodou e foi registrado', L.estado().primeiroReviewFinalEm !== undefined && /review final/i.test(final), final.slice(0, 300))
    const r2 = await L.chamarCru('reabrir_fase', { numero: 3, motivo: 'o Jean testou no app e a terceira fase não gravou nada' })
    ok('reabrir depois do final: avisa que o final deixou de valer', !r2.erro && r2.texto.includes('review final que já tinha rodado deixa de valer'), r2.texto)
    ok('no estado: o review final fica invalidado, com a fase e o motivo', L.estado().reviewFinalInvalidado?.fase === 3 && L.estado().reviewFinalInvalidado.motivo.includes('não gravou nada'), JSON.stringify(L.estado().reviewFinalInvalidado))
    await fecharFase(3)
    const concluirArgs = { resultado: 'as três fases fecharam e o site publicou', consolidacao: 'nada a commitar: teste seco sem repositório', nao_confirmado: 'nada', fraseParaOJean: 'Terminei a atividade de teste.' }
    const barrado = await L.chamarCru('concluir_atividade', concluirArgs)
    ok('com todas as fases ok de novo, concluir_atividade AINDA recusa: o final não viu a correção', barrado.erro && barrado.texto.includes('foi reaberta depois do review final') && barrado.texto.includes('revisar_mudanca'), barrado.texto)
    ok('a atividade segue aberta', L.estado().estado === 'executando')
    const segundoFinal = await L.chamar('revisar_mudanca', { foco: 'a atividade inteira, depois da correção da fase 3', caminhos: ['docs/.IA/state/session.md'], tipo: 'final' })
    ok('o segundo review final roda (a regra "não há segundo final" não prende uma reabertura)', !segundoFinal.includes('não há segundo final') && L.estado().totalReviewsFinais === 2, segundoFinal.slice(0, 300))
    ok('o final novo limpa a invalidação', L.estado().reviewFinalInvalidado === undefined)
    const liberado = await L.chamarCru('concluir_atividade', concluirArgs)
    ok('e então concluir_atividade passa: a atividade vai para o backlog', !liberado.erro && /concluída/.test(liberado.texto) && existsSync(join(L.home, 'backlog')) && readdirSync(join(L.home, 'backlog')).length === 1, liberado.texto.slice(0, 400))
  }

  // ============================================================================================ 6b
  // 25/10 à noite (REIN, fase 4 "Publicar o Web em homologação"): a Arquiteta rodou publicar_no_ambiente com a fase ainda
  // PENDENTE; o marcar_fase 'ok' foi recusado ("não está em curso"), ela abriu a fase com executar_fase e o marcar_fase foi recusado
  // de novo ("sem ter olhado o projeto nesta tentativa"). Agora a ferramenta de ambiente abre a fase de ambiente que é a próxima.
  console.log('\n6b) a ferramenta de ambiente abre sozinha a fase de ambiente que é a próxima pendente')
  {
    const L = laboratorio()
    const fase = (nome, depende = [], extra = {}) => ({ nome, instrucao: `teste seco: ${nome}`, teste: 'nada a testar, é teste seco', depende, tipo: 'ambiente', ...extra })
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Fase de ambiente', objetivo: 'provar a abertura automática da fase de ambiente' })
    await L.chamar('definir_fases', { fases: [fase('conferir a versão'), fase('publicar o site', [1]), fase('limpar a sobra', [1, 2]), fase('última', [3])], ...PRONTO })
    await L.chamar('aprovar_plano', APROVAR)
    const f = (n) => L.estado().fases[n - 1]
    const marcar = (n) => L.chamar('marcar_fase', { numero: n, resultado: 'ok', evidencia: `a fase ${n} foi provada pela ferramenta de ambiente`, achados: 'nada' })

    // Antes de qualquer chamada: nenhuma fase aberta. Uma recusa (nada rodou) NÃO abre a fase.
    const recusada = await L.chamarCru('consultar_ambiente', { ambiente: 'homolog', tipo: 'comando', texto: 'cat versao.txt' })
    ok('consulta a um ambiente que não existe (nada foi consultado): a fase 1 NÃO é aberta', recusada.erro && f(1).estado === 'pendente', JSON.stringify(f(1)))
    const telaRecusada = await L.chamarCru('testar_na_tela', { passos: [{ acao: 'ler' }] })
    ok('prova de tela recusada (nada foi aberto): a fase 1 continua pendente e a resposta não fala de fase aberta', f(1).estado === 'pendente' && !telaRecusada.texto.includes('ABRIU'), telaRecusada.texto.slice(0, 300))
    const semAbertura = await marcar(1)
    ok('sem a abertura, o marcar_fase ok é recusado: "não está em curso" (o caso de 25/10)', semAbertura.includes('não está em curso'), semAbertura)

    // consultar_ambiente (a leitura que deu certo) abre a fase 1 e conta como observação dela.
    const consulta = await L.chamarCru('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'cat versao.txt' })
    ok('consultar_ambiente: devolve a leitura e diz que a fase 1 foi aberta (tentativa 1)', !consulta.erro && consulta.texto.includes('6.6.0.1') && consulta.texto.includes('A fase 1 "conferir a versão" é de AMBIENTE e estava pendente') && consulta.texto.includes('ABRIU — tentativa 1'), consulta.texto)
    ok('a fase 1 ficou em curso, na tentativa 1, com a observação contada', f(1).estado === 'em-curso' && f(1).tentativa === 1 && f(1).observacoesNaTentativa === 1, JSON.stringify(f(1)))
    const segunda = await L.chamarCru('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'cat versao.txt' })
    ok('uma segunda chamada com a fase já em curso não abre nada e não repete o aviso (e a fase 2, que depende da 1, segue pendente)', !segunda.texto.includes('ABRIU') && f(2).estado === 'pendente' && f(1).observacoesNaTentativa === 2, segunda.texto)
    const veredito1 = await marcar(1)
    ok('marcar_fase ok da fase 1 passa de primeira', veredito1.includes('fase concluída'), veredito1)

    // publicar_no_ambiente (a publicação de 25/10) abre a fase 2, depois do ok do Jean.
    L.cartoes.push({ texto: DEUS_OK })
    const publicada = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('publicar_no_ambiente: a publicação roda e a resposta diz que a fase 2 foi aberta', !publicada.erro && publicada.texto.includes('A fase 2 "publicar o site" é de AMBIENTE e estava pendente') && publicada.texto.includes('ABRIU — tentativa 1'), publicada.texto.slice(-500))
    ok('a fase 2 ficou em curso com a observação da publicação', f(2).estado === 'em-curso' && f(2).observacoesNaTentativa === 1, JSON.stringify(f(2)))
    const veredito2 = await marcar(2)
    ok('marcar_fase ok da fase 2 passa de primeira (era o que 25/10 recusava duas vezes)', veredito2.includes('fase concluída'), veredito2)

    // O plano recusado antes do cartão (guarda) não toca a fase 3.
    const planoRecusado = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [PASSOS_BONS[0], { tipo: 'comando', comando: 'cat .env' }], conferir: CONFERIR_BOM })
    ok('plano recusado pela guarda (nada rodou): a fase 3 continua pendente', planoRecusado.erro && f(3).estado === 'pendente', JSON.stringify(f(3)))
    // O Jean recusa o cartão: nada rodou, a fase 3 também continua pendente.
    const naoAprovado = await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('plano que o Jean não aprovou (nada rodou): a fase 3 continua pendente', f(3).estado === 'pendente' && naoAprovado.texto.includes('NÃO aprovou'), naoAprovado.texto.slice(0, 200))

    // executar_no_ambiente (um comando avulso) abre a fase 3; a fase 4 só vem depois que a 3 fechar.
    L.cartoes.push({ texto: 'Executar — Roda exatamente este comando, uma vez, no servidor.' })
    const avulso = await L.chamarCru('executar_no_ambiente', { ambiente: 'homologacao', comando: 'touch limpeza.ok', porque: 'Limpa a sobra da publicação anterior em homologação.' })
    ok('executar_no_ambiente: roda e diz que a fase 3 foi aberta', !avulso.erro && avulso.texto.includes('A fase 3 "limpar a sobra" é de AMBIENTE') && f(3).estado === 'em-curso' && f(4).estado === 'pendente', avulso.texto.slice(-400))
    await marcar(3)
    L.cartoes.push({ texto: 'Executar — Roda exatamente este comando, uma vez, no servidor.' })
    const envio = await L.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: 'dist', destino: '/var/www/html/c7/web/6.6.1.novo', porque: 'Envia o build para a pasta nova da homologação.' })
    ok('enviar_ao_ambiente: envia e diz que a fase 4 foi aberta', !envio.erro && envio.texto.includes('A fase 4 "última" é de AMBIENTE') && f(4).estado === 'em-curso', envio.texto.slice(-400))
  }
  {
    // Controles: a próxima pendente é de CÓDIGO (não abre), ou está bloqueada por dependência (não abre).
    const L = laboratorio()
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Fase de código primeiro', objetivo: 'a fase de ambiente só abre quando é a próxima' })
    await L.chamar('definir_fases', { fases: [
      { nome: 'mexer no código', instrucao: 'teste seco: mexer no código', teste: 'nada a testar, é teste seco', depende: [] },
      { nome: 'publicar', instrucao: 'teste seco: publicar', teste: 'nada a testar, é teste seco', depende: [1], tipo: 'ambiente' }
    ], ...PRONTO })
    await L.chamar('aprovar_plano', APROVAR)
    const consulta = await L.chamarCru('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'cat versao.txt' })
    const fases = L.estado().fases
    ok('a próxima pendente é de CÓDIGO: a consulta não abre fase nenhuma e não fala de fase aberta', !consulta.texto.includes('ABRIU') && fases[0].estado === 'pendente' && fases[1].estado === 'pendente', JSON.stringify(fases.map((x) => x.estado)))
  }
  {
    const L = laboratorio()
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Fase de ambiente bloqueada', objetivo: 'a dependência não satisfeita impede a abertura' })
    // A fase 1 (código) está pendente e a 2 (ambiente) depende dela: a primeira pendente é a de código, então nada abre.
    await L.chamar('definir_fases', { fases: [
      { nome: 'mexer no código', instrucao: 'teste seco: mexer no código', teste: 'nada a testar, é teste seco', depende: [] },
      { nome: 'ambiente que espera', instrucao: 'teste seco: ambiente', teste: 'nada a testar, é teste seco', depende: [1], tipo: 'ambiente' }
    ], ...PRONTO })
    await L.chamar('aprovar_plano', APROVAR)
    await L.chamar('executar_fase', { numero: 1 }) // a fase 1 fica em curso (a ponte do executor é de mentira)
    const consulta = await L.chamarCru('consultar_ambiente', { ambiente: 'homologacao', tipo: 'comando', texto: 'cat versao.txt' })
    ok('fase de ambiente cuja dependência ainda não está ok: não abre (a fase 1 segue em curso e a 2 pendente)', !consulta.texto.includes('ABRIU') && L.estado().fases[1].estado === 'pendente', JSON.stringify(L.estado().fases.map((x) => x.estado)))
  }

  // ============================================================================================ 7
  console.log('\n7) corrigir_commit: troca só a mensagem, e só onde é seguro')
  {
    /** Projeto git com remoto de verdade: `homolog` publicada, e `feat/x` com UM commit de mensagem errada, ainda local. */
    const montarGit = () => {
      const L = laboratorio({ git: true })
      const remoto = join(L.home, 'remoto.git')
      git(L.home, 'init', '-q', '--bare', '-b', 'homolog', remoto)
      git(L.proj, 'init', '-q', '-b', 'homolog')
      writeFileSync(join(L.proj, '.gitignore'), 'docs/.IA/environment/\nhook-saida.txt\n')
      writeFileSync(join(L.proj, 'a.txt'), 'um\n')
      git(L.proj, 'add', '.')
      git(L.proj, 'commit', '-q', '-m', 'base')
      git(L.proj, 'remote', 'add', 'origin', remoto)
      git(L.proj, 'push', '-q', 'origin', 'homolog')
      git(L.proj, 'checkout', '-q', '-b', 'feat/x')
      writeFileSync(join(L.proj, 'b.txt'), 'dois\n')
      git(L.proj, 'add', 'b.txt')
      git(L.proj, 'commit', '-q', '-m', 'fix(test): mensagem ERRADA')
      return L
    }
    const L = montarGit()
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Emendar', objetivo: 'provar a emenda da mensagem', ambiente: 'homologacao' })
    L.gravarEstado({ branch: 'feat/x' })
    const cabeca = () => git(L.proj, 'rev-parse', 'HEAD')
    const arvore = () => git(L.proj, 'rev-parse', 'HEAD^{tree}')
    const mensagemAtual = () => git(L.proj, 'log', '-1', '--format=%B')
    const cabecaDe = (branch) => git(L.proj, 'rev-parse', branch)

    const antes = cabeca()
    const arvoreAntes = arvore()
    const autorAntes = git(L.proj, 'log', '-1', '--format=%an <%ae> %aI')

    // recusas que não mudam nada
    writeFileSync(join(L.proj, 'a.txt'), 'um mudado\n')
    git(L.proj, 'add', 'a.txt')
    const noIndex = await L.chamarCru('corrigir_commit', { mensagem: 'fix(test): mensagem certa' })
    ok('algo no index: recusa dizendo o que está lá', noIndex.erro && noIndex.texto.includes('há coisa no index (a.txt)') && cabeca() === antes && mensagemAtual().includes('ERRADA'), noIndex.texto)
    git(L.proj, 'reset', '-q')
    writeFileSync(join(L.proj, 'a.txt'), 'um\n')

    git(L.proj, 'checkout', '-q', 'homolog')
    const baseAntes = cabecaDe('homolog')
    const naBase = await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa' })
    ok('estando na base do ambiente: recusa, protegida, e nenhuma branch muda', naBase.erro && naBase.texto.includes('protegida') && cabecaDe('homolog') === baseAntes && cabecaDe('feat/x') === antes, naBase.texto)
    git(L.proj, 'checkout', '-q', '-b', 'develop')
    ok('em develop: recusa, protegida', (await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa' })).texto.includes('protegida'))
    git(L.proj, 'checkout', '-q', '-b', 'feat/outra', 'feat/x')
    const outraBranch = await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa' })
    ok('estando em outra branch que não a da atividade: recusa', outraBranch.erro && outraBranch.texto.includes('a da atividade é "feat/x"'), outraBranch.texto)
    git(L.proj, 'checkout', '-q', 'feat/x')

    // o último commit não é desta atividade: a branch da atividade está na base, sem commit à frente
    git(L.proj, 'branch', 'feat/vazia', 'homolog')
    L.gravarEstado({ branch: 'feat/vazia' })
    git(L.proj, 'checkout', '-q', 'feat/vazia')
    const naoEDela = await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa' })
    ok('último commit já está na base (não é desta atividade): recusa', naoEDela.erro && naoEDela.texto.includes('não é desta atividade') && git(L.proj, 'log', '-1', '--format=%s') === 'base', naoEDela.texto)
    git(L.proj, 'checkout', '-q', 'feat/x')
    L.gravarEstado({ branch: 'feat/x' })

    // merge
    git(L.proj, 'checkout', '-q', '-b', 'feat/m', 'homolog')
    writeFileSync(join(L.proj, 'm.txt'), 'm\n')
    git(L.proj, 'add', 'm.txt')
    git(L.proj, 'commit', '-q', '-m', 'm')
    git(L.proj, 'checkout', '-q', 'feat/x')
    git(L.proj, 'checkout', '-q', '-b', 'feat/com-merge', 'feat/x')
    git(L.proj, 'merge', '-q', '--no-ff', '-m', 'merge ERRADO', 'feat/m')
    L.gravarEstado({ branch: 'feat/com-merge' })
    const mergeAntes = cabeca()
    const doMerge = await L.chamarCru('corrigir_commit', { mensagem: 'merge: certo' })
    ok('último commit é um merge: recusa', doMerge.erro && doMerge.texto.includes('é um merge') && cabeca() === mergeAntes, doMerge.texto)
    git(L.proj, 'checkout', '-q', 'feat/x')
    L.gravarEstado({ branch: 'feat/x' })

    L.gravarEstado({ branch: undefined })
    const sem =await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa' })
    ok('atividade sem branch registrada: recusa', sem.erro && sem.texto.includes('não tem branch criada'), sem.texto)
    L.gravarEstado({ branch: 'feat/x' })

    // hook de commit: roda (nunca --no-verify) e, se mexer no conteúdo, a emenda é desfeita
    const hook = join(L.proj, '.git', 'hooks', 'pre-commit')
    writeFileSync(hook, '#!/bin/sh\necho rodou >> "$(git rev-parse --git-dir)/hook-rodou"\nif [ -f .acrescenta-no-hook ]; then echo extra > hook-extra.txt; git add hook-extra.txt; fi\nexit 0\n')
    chmodSync(hook, 0o755)
    writeFileSync(join(L.proj, '.git', 'info', 'exclude'), '.acrescenta-no-hook\n')
    writeFileSync(join(L.proj, '.acrescenta-no-hook'), '1\n')
    const comHookRuim = await L.chamarCru('corrigir_commit', { mensagem: 'fix(test): mensagem certa' })
    ok('um hook que acrescenta arquivo à emenda: a emenda é desfeita, com o porquê', comHookRuim.erro && comHookRuim.texto.includes('mudou o CONTEÚDO') && cabeca() === antes && arvore() === arvoreAntes && mensagemAtual().includes('ERRADA'), `${comHookRuim.texto}\n${cabeca()} vs ${antes}`)
    ok('depois de desfeita, o index não guarda o arquivo do hook', git(L.proj, 'diff', '--cached', '--name-only') === '')
    rmSync(join(L.proj, '.acrescenta-no-hook'))
    rmSync(join(L.proj, 'hook-extra.txt'), { force: true })

    // o caso feliz — com uma mudança só no working tree (não no index), que a emenda não leva
    writeFileSync(join(L.proj, 'a.txt'), 'um, mexido depois\n')
    const feliz = await L.chamarCru('corrigir_commit', { mensagem: 'fix(test): mensagem certa\n\nCom corpo, em duas linhas.\n' })
    ok('mensagem trocada: ok, com o antes e o depois', !feliz.erro && feliz.texto.includes('Antes: fix(test): mensagem ERRADA') && feliz.texto.includes('Agora: fix(test): mensagem certa') && feliz.texto.includes('só a mensagem mudou'), feliz.texto)
    ok('o HEAD mudou de hash e agora tem a mensagem nova inteira (com corpo)', cabeca() !== antes && mensagemAtual().startsWith('fix(test): mensagem certa') && mensagemAtual().includes('Com corpo, em duas linhas.'), mensagemAtual())
    ok('a árvore do commit é IDÊNTICA (git rev-parse HEAD^{tree})', arvore() === arvoreAntes, `${arvore()} vs ${arvoreAntes}`)
    ok('o autor é o mesmo e continua um commit só à frente da base', git(L.proj, 'log', '-1', '--format=%an <%ae> %aI') === autorAntes && git(L.proj, 'rev-list', '--count', 'homolog..HEAD') === '1')
    ok('a mudança só no working tree não entrou na emenda e não se perdeu', readFileSync(join(L.proj, 'a.txt'), 'utf8') === 'um, mexido depois\n' && git(L.proj, 'show', '--name-only', '--format=', 'HEAD') === 'b.txt', git(L.proj, 'show', '--name-only', '--format=', 'HEAD'))
    ok('o hook de commit RODOU na emenda (nunca --no-verify)', existsSync(join(L.proj, '.git', 'hook-rodou')))
    writeFileSync(join(L.proj, 'a.txt'), 'um\n')
    rmSync(hook)

    // publicado: o commit sai (push) e a emenda passa a ser recusada — pelos três olhares
    const emendado = cabeca()
    git(L.proj, 'push', '-q', '-u', 'origin', 'feat/x')
    const publicado = await L.chamarCru('corrigir_commit', { mensagem: 'fix: outra vez' })
    ok('commit já publicado (branch remota o contém): recusa', publicado.erro && publicado.texto.includes('já foi publicado') && publicado.texto.includes('origin/feat/x') && cabeca() === emendado, publicado.texto)
    git(L.proj, 'update-ref', '-d', 'refs/remotes/origin/feat/x')
    const rastroApagado = await L.chamarCru('corrigir_commit', { mensagem: 'fix: outra vez' })
    ok('mesmo sem o rastro local da branch remota, o upstream/origin ainda denunciam o publicado', rastroApagado.erro && /upstream|origin já tem/.test(rastroApagado.texto) && cabeca() === emendado, rastroApagado.texto)
    git(L.proj, 'branch', '--unset-upstream')
    const soNoOrigin = await L.chamarCru('corrigir_commit', { mensagem: 'fix: outra vez' })
    ok('sem rastro nem upstream, só o que o origin diz agora: recusa', soNoOrigin.erro && soNoOrigin.texto.includes('o origin já tem este commit') && cabeca() === emendado, soNoOrigin.texto)

    // cabeça nova, local, depois do publicado: a emenda volta a valer só para ela
    writeFileSync(join(L.proj, 'c.txt'), 'tres\n')
    git(L.proj, 'add', 'c.txt')
    git(L.proj, 'commit', '-q', '-m', 'outro commit local')
    const novoLocal = await L.chamarCru('corrigir_commit', { mensagem: 'feat: terceiro, com a mensagem certa' })
    ok('um commit novo, ainda local, em cima do publicado: a emenda vale só para ele', !novoLocal.erro && git(L.proj, 'log', '-1', '--format=%s') === 'feat: terceiro, com a mensagem certa' && git(L.proj, 'log', '-2', '--format=%H').split('\n')[1] === emendado, novoLocal.texto)

    // pasta só: "repositorio" não existe
    const comRepo = await L.chamarCru('corrigir_commit', { mensagem: 'fix: certa', repositorio: 'api' })
    ok('projeto de uma pasta só: "repositorio" é recusado', comRepo.erro && comRepo.texto.includes('uma pasta só'), comRepo.texto)
    const sozinha = await L.chamarCru('corrigir_commit', { mensagem: 'x' })
    ok('mensagem curta demais: o texto de erro explica', sozinha.erro || /mensagem/.test(sozinha.texto), sozinha.texto)
  }

  console.log('\n7b) corrigir_commit num projeto com vários repositórios')
  {
    const repositorios = (proj) => [
      { nome: 'api', pasta: join(proj, 'api'), branchBase: 'homolog' },
      { nome: 'ref', pasta: join(proj, 'ref'), branchBase: 'homolog', somenteLeitura: true, protegidos: ['config/segredo.php'] }
    ]
    const L = laboratorio({ repositorios })
    for (const nome of ['api', 'ref']) {
      const p = join(L.proj, nome)
      mkdirSync(p, { recursive: true })
      git(p, 'init', '-q', '-b', 'homolog')
      writeFileSync(join(p, 'README.md'), `# ${nome}\n`)
      git(p, 'add', '.')
      git(p, 'commit', '-q', '-m', 'base')
    }
    // 07/11: a abertura leva todo clone limpo à base (decisão do Jean); a branch da atividade nasce DEPOIS dela, como na vida real.
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Emendar multi', objetivo: 'emendar no repositório certo' })
    const api = join(L.proj, 'api')
    git(api, 'checkout', '-q', '-b', 'feat/multi')
    writeFileSync(join(api, 'x.txt'), 'x\n')
    git(api, 'add', 'x.txt')
    git(api, 'commit', '-q', '-m', 'feat: ERRADA')
    git(join(L.proj, 'ref'), 'checkout', '-q', '-b', 'feat/multi')
    writeFileSync(join(L.proj, 'ref', 'y.txt'), 'y\n')
    git(join(L.proj, 'ref'), 'add', 'y.txt')
    git(join(L.proj, 'ref'), 'commit', '-q', '-m', 'ref: ERRADA')
    L.gravarEstado({ branches: { api: 'feat/multi', ref: 'feat/multi' } })
    const refAntes = git(join(L.proj, 'ref'), 'rev-parse', 'HEAD')
    const semRepo = await L.chamarCru('corrigir_commit', { mensagem: 'feat: certa' })
    ok('sem "repositorio": recusa e lista os que commitam (sem o só leitura)', semRepo.erro && semRepo.texto.includes('diga em qual') && semRepo.texto.includes('api') && !/ref/.test(semRepo.texto.split('qual')[1] ?? ''), semRepo.texto)
    const soLeitura = await L.chamarCru('corrigir_commit', { mensagem: 'ref: certa', repositorio: 'ref' })
    ok('repositório só leitura: recusa, e o commit dele não muda', soLeitura.erro && soLeitura.texto.includes('só leitura') && git(join(L.proj, 'ref'), 'rev-parse', 'HEAD') === refAntes, soLeitura.texto)
    const inexistente = await L.chamarCru('corrigir_commit', { mensagem: 'feat: certa', repositorio: 'fantasma' })
    ok('repositório que não existe: recusa com a lista', inexistente.erro && inexistente.texto.includes('api, ref'), inexistente.texto)
    const arvoreApi = git(api, 'rev-parse', 'HEAD^{tree}')
    const certa = await L.chamarCru('corrigir_commit', { mensagem: 'feat: certa', repositorio: 'api' })
    ok('no repositório certo: troca a mensagem, com o nome dele, árvore idêntica', !certa.erro && certa.texto.startsWith('api: ') && git(api, 'log', '-1', '--format=%s') === 'feat: certa' && git(api, 'rev-parse', 'HEAD^{tree}') === arvoreApi, certa.texto)
    ok('o outro repositório não foi tocado', git(join(L.proj, 'ref'), 'rev-parse', 'HEAD') === refAntes)
  }

  // ============================================================================================ 8
  console.log('\n8) simular_guarda: bate com o envelope e não executa nada')
  {
    const { decidir } = await import(pathToFileURL(resolve(process.env.ENVELOPE_BUNDLE ?? 'ponte/envelope.bundle.mjs')).href)
    const ambientes = AMBIENTES({ comandosDeTeste: ['node conferir.mjs'] })
    const L = laboratorio({ ambientes })
    git(L.proj, 'init', '-q', '-b', 'feat/x')
    writeFileSync(join(L.proj, 'a.txt'), 'um\n')
    writeFileSync(join(L.proj, '.gitignore'), 'docs/.IA/environment/\n')
    git(L.proj, 'add', '.')
    git(L.proj, 'commit', '-q', '-m', 'base')
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Simular', objetivo: 'provar a simulação da guarda', ambiente: 'homologacao' })
    // As caixas que a ponte monta, escritas à mão aqui (a conta que a simulação faz por dentro, conferida por fora).
    const IA = [join(L.proj, 'docs', '.IA'), join(L.proj, '.IA'), join(L.proj, 'CLAUDE.md'), join(L.proj, 'AGENTS.md')]
    const ctxBase = { raiz: L.home, comandosDeTeste: [], branchBase: 'homolog' }
    const esperado = {
      executor: { ...ctxBase, somenteLeitura: false, protegerIA: IA, cwd: L.proj },
      documentacao: { ...ctxBase, somenteLeitura: false },
      revisor: { ...ctxBase, somenteLeitura: true, comandosDeTeste: ['node conferir.mjs'] },
      observador: { raiz: L.home, somenteLeitura: true, papel: 'observador', comandosDeTeste: ['node conferir.mjs'], raizesExtras: [join(L.home, 'atividades'), join(L.home, 'backlog')] }
    }
    const confere = async (rotulo, papel, entradaDaFerramenta, ferramenta, entrada, esperaAcao, ctxExtra = {}) => {
      const antes = chamadasAoSsh().length
      const sim = await L.chamarCru('simular_guarda', { papel, ...entradaDaFerramenta })
      const direto = decidir(ferramenta, entrada, { ...esperado[papel], ...ctxExtra })
      const nomeDaAcao = (a) => (a === 'estacionar' ? 'estacionar' : a)
      ok(`${rotulo}: a simulação diz o mesmo que o envelope (${direto.acao})`, !sim.erro && sim.texto.includes(`**${nomeDaAcao(direto.acao)}**`) && (direto.acao !== 'estacionar' || sim.texto.includes(direto.motivo)) && (direto.acao !== 'liberar-com-copia' || direto.caminhos.every((c) => sim.texto.includes(c))), `${sim.texto}\n---\nenvelope: ${JSON.stringify(direto)}`)
      if (esperaAcao) ok(`${rotulo}: e é "${esperaAcao}" mesmo`, direto.acao === esperaAcao, JSON.stringify(direto))
      ok(`${rotulo}: não executou nada`, chamadasAoSsh().length === antes && sim.texto.includes('NADA foi executado'))
      return sim
    }
    await confere('observador lendo o git', 'observador', { comando: 'git log --oneline -3' }, 'Bash', { command: 'git log --oneline -3' }, 'liberar')
    await confere('revisor tentando apagar', 'revisor', { comando: 'rm -rf src' }, 'Bash', { command: 'rm -rf src' }, 'estacionar')
    await confere('revisor rodando o comando de teste do ambiente', 'revisor', { comando: 'node conferir.mjs' }, 'Bash', { command: 'node conferir.mjs' }, 'liberar')
    await confere('observador rodando o comando de teste do ambiente', 'observador', { comando: 'node conferir.mjs' }, 'Bash', { command: 'node conferir.mjs' }, 'liberar')
    const caminhoIA = join(L.proj, 'docs', '.IA', 'decisoes', '2026-10-26-x.md')
    const naIA = await confere('executor escrevendo na .IA numa fase comum', 'executor', { caminho: caminhoIA }, 'Write', { file_path: caminhoIA }, 'estacionar')
    ok('a recusa da .IA diz que a fase de documentação é o caminho', naIA.texto.includes('fase de documentação') || /\.IA/.test(naIA.texto), naIA.texto)
    await confere('fase de documentação escrevendo na .IA', 'documentacao', { caminho: caminhoIA }, 'Write', { file_path: caminhoIA })
    const docs = await L.chamarCru('simular_guarda', { papel: 'documentacao', caminho: caminhoIA })
    ok('na fase de documentação a .IA não é recusada', docs.texto.includes('**liberar') && docs.texto.includes('a .IA está liberada'), docs.texto)
    await confere('executor com git push para a base do ambiente', 'executor', { comando: 'git push origin HEAD:homolog' }, 'Bash', { command: 'git push origin HEAD:homolog' }, 'estacionar', { branchAtual: 'feat/x' })
    await confere('executor com git push --force', 'executor', { comando: 'git push --force origin feat/x' }, 'Bash', { command: 'git push --force origin feat/x' }, 'estacionar', { branchAtual: 'feat/x' })
    await confere('executor com git push sem branch', 'executor', { comando: 'git push' }, 'Bash', { command: 'git push' }, 'estacionar', { branchAtual: 'feat/x' })
    await confere('executor editando um arquivo comum', 'executor', { caminho: join(L.proj, 'a.txt'), ferramenta: 'Edit', texto_antigo: 'um', texto_novo: 'dois' }, 'Edit', { file_path: join(L.proj, 'a.txt'), old_string: 'um', new_string: 'dois' }, undefined)
    await confere('executor tocando um segredo', 'executor', { comando: 'cat .env' }, 'Bash', { command: 'cat .env' }, 'estacionar')
    await confere('executor saindo do chão', 'executor', { comando: 'ls /etc' }, 'Bash', { command: 'ls /etc' }, 'estacionar')

    // Um comando que ESCREVERIA nunca roda: a simulação só pergunta.
    const marca = join(L.proj, 'pwned-pela-simulacao')
    const nada = await L.chamarCru('simular_guarda', { papel: 'executor', comando: `touch ${marca}` })
    ok('um comando que escreve é só decidido, nunca executado', !nada.erro && !existsSync(marca), nada.texto)
    const branchLida = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'git push origin feat/x' })
    ok('o contexto mostra a branch atual lida do git, e a base protegida do ambiente', branchLida.texto.includes('branch atual: feat/x') && branchLida.texto.includes('base protegida: homolog'), branchLida.texto)
    const semGit = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'ls' })
    ok('comando que não é push/merge: a branch nem é lida', semGit.texto.includes('não lida (o comando não é push/merge)'), semGit.texto)

    // Entrada inválida
    const dois = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'ls', caminho: '/x' })
    ok('comando e caminho juntos: erro', dois.erro && dois.texto.includes('exatamente um'), dois.texto)
    const nenhum = await L.chamarCru('simular_guarda', { papel: 'executor' })
    ok('nem comando nem caminho: erro', nenhum.erro && nenhum.texto.includes('exatamente um'), nenhum.texto)
    const edicaoNoShell = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'ls', ferramenta: 'Edit' })
    ok('"ferramenta" com comando de shell: erro', edicaoNoShell.erro, edicaoNoShell.texto)
    const repoEmPastaSo = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'ls', repositorio: 'api' })
    ok('"repositorio" num projeto de uma pasta só: erro', repoEmPastaSo.erro && repoEmPastaSo.texto.includes('uma pasta só'), repoEmPastaSo.texto)
  }

  console.log('\n8b) simular_guarda num projeto com vários repositórios')
  {
    const { decidir } = await import(pathToFileURL(resolve(process.env.ENVELOPE_BUNDLE ?? 'ponte/envelope.bundle.mjs')).href)
    const repositorios = (proj) => [
      { nome: 'api', pasta: join(proj, 'api'), branchBase: 'homolog' },
      { nome: 'ref', pasta: join(proj, 'ref'), branchBase: 'homolog', somenteLeitura: true, protegidos: ['config/segredo.php'] }
    ]
    const L = laboratorio({ repositorios })
    for (const nome of ['api', 'ref']) mkdirSync(join(L.proj, nome, 'config'), { recursive: true })
    const ref = join(L.proj, 'ref')
    const regras = { multiRepo: true, raizesSomenteLeitura: [ref], protegidos: [{ absoluto: join(ref, 'config/segredo.php'), relativo: 'config/segredo.php' }], escritaRestrita: [] }
    const IA = [join(L.proj, 'docs', '.IA'), join(L.proj, '.IA'), join(L.proj, 'CLAUDE.md'), join(L.proj, 'AGENTS.md'), join(L.proj, 'api', 'docs', '.IA'), join(L.proj, 'api', '.IA'), join(L.proj, 'api', 'CLAUDE.md'), join(L.proj, 'api', 'AGENTS.md'), join(ref, 'docs', '.IA'), join(ref, '.IA'), join(ref, 'CLAUDE.md'), join(ref, 'AGENTS.md')]
    const par = async (rotulo, args, ferramenta, entrada, ctx, esperaAcao) => {
      const sim = await L.chamarCru('simular_guarda', args)
      const direto = decidir(ferramenta, entrada, ctx)
      ok(`${rotulo}: a simulação diz o mesmo que o envelope (${direto.acao})`, !sim.erro && sim.texto.includes(`**${direto.acao}**`) && (direto.acao !== 'estacionar' || sim.texto.includes(direto.motivo)), `${sim.texto}\n---\nenvelope: ${JSON.stringify(direto)}`)
      if (esperaAcao) ok(`${rotulo}: e é "${esperaAcao}" mesmo`, direto.acao === esperaAcao, JSON.stringify(direto))
      return sim
    }
    await par('executor escrevendo no repositório só leitura', { papel: 'executor', repositorio: 'ref', caminho: join(ref, 'x.txt') }, 'Write', { file_path: join(ref, 'x.txt') }, { raiz: L.home, somenteLeitura: true, comandosDeTeste: [], ...regras, cwd: ref }, 'estacionar')
    await par('executor lendo o arquivo protegido do só leitura', { papel: 'executor', repositorio: 'ref', comando: 'cat config/segredo.php' }, 'Bash', { command: 'cat config/segredo.php' }, { raiz: L.home, somenteLeitura: true, comandosDeTeste: [], ...regras, cwd: ref }, 'estacionar')
    await par('executor escrevendo no repositório que commita', { papel: 'executor', repositorio: 'api', caminho: join(L.proj, 'api', 'src.txt') }, 'Write', { file_path: join(L.proj, 'api', 'src.txt') }, { raiz: L.home, somenteLeitura: false, comandosDeTeste: [], branchBase: 'homolog', ...regras, protegerIA: IA, cwd: join(L.proj, 'api') }, 'liberar-com-copia')
    const semRepo = await L.chamarCru('simular_guarda', { papel: 'executor', comando: 'ls', repositorio: 'fantasma' })
    ok('repositório que não existe: recusa com a lista', semRepo.erro && semRepo.texto.includes('api, ref'), semRepo.texto)
  }

  // ============================================================================================ 8c
  console.log('\n8c) ADR "que já existe" é a que está na BASE do remoto, não a que só está na branch da atividade (REIN, 26/10)')
  {
    // O caso real: a ADR `Status: aceita` foi escrita numa branch de atividade; o review achou erros, o Jean recusou o merge, e a
    // atividade nova (`partir_de` nessa branch) precisa corrigi-la antes de ela chegar à base. No HEAD ela existe; na base, não.
    const ADR_REL = 'docs/decisoes/2026-10-24-busca-leve-de-cliente.md'
    const ADR_TXT = '# Busca leve de cliente\n\nStatus: aceita\n\n## Contexto\n\nUsamos a busca A.\n'
    // `naBase`: a ADR já está em origin/homolog; senão, só num commit da branch da atividade. `comRemoto: false`: clone sem `origin`.
    const montarRepo = (dir, { naBase = false, comRemoto = true, base = 'homolog' } = {}) => {
      mkdirSync(join(dir, 'docs', 'decisoes'), { recursive: true })
      git(dir, 'init', '-q', '-b', base)
      writeFileSync(join(dir, '.gitignore'), 'docs/.IA/environment/\n')
      writeFileSync(join(dir, 'a.txt'), 'um\n')
      if (naBase) writeFileSync(join(dir, ADR_REL), ADR_TXT)
      git(dir, 'add', '.')
      git(dir, 'commit', '-q', '-m', 'base')
      if (comRemoto) {
        const remoto = `${dir}-remoto.git`
        mkdirSync(remoto, { recursive: true })
        git(remoto, 'init', '-q', '--bare')
        git(dir, 'remote', 'add', 'origin', remoto)
        git(dir, 'push', '-q', 'origin', base)
      }
      git(dir, 'checkout', '-q', '-b', 'feat/doc')
      if (!naBase) {
        writeFileSync(join(dir, ADR_REL), ADR_TXT)
        git(dir, 'add', '.')
        git(dir, 'commit', '-q', '-m', 'a ADR da atividade')
      }
      return join(dir, ADR_REL)
    }
    const corpo = { ferramenta: 'Edit', texto_antigo: 'Usamos a busca A.', texto_novo: 'Usamos a busca B.' }
    const soStatus = { ferramenta: 'Edit', texto_antigo: '# Busca leve de cliente\n\nStatus: aceita\n', texto_novo: '# Busca leve de cliente\n\nStatus: superada por 2026-11-01-outra.md\n' }

    // ---- simular_guarda (a cópia em arquiteta.ts), num laboratório de verdade com o ambiente "homologacao" (base homolog)
    const simular = async (rotulo, opcoes, { estaciona, naLista }, edicao = corpo) => {
      const L = laboratorio()
      const adr = montarRepo(L.proj, opcoes)
      await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Corrigir a ADR', objetivo: 'corrigir a ADR antes do merge', ambiente: 'homologacao' })
      const sim = await L.chamarCru('simular_guarda', { papel: 'documentacao', caminho: adr, ...edicao })
      ok(`${rotulo}: ${estaciona ? 'a edição é recusada' : 'a edição passa'}`, !sim.erro && sim.texto.includes('**estacionar**') === estaciona, sim.texto)
      ok(`${rotulo}: o contexto conta ${naLista ? '1 ADR existente na base' : 'nenhuma ADR existente'}`, naLista ? sim.texto.includes('1 ADR(s) existente(s) na base') : !sim.texto.includes('ADR(s) existente(s)'), sim.texto)
      return sim
    }
    await simular('simular_guarda, ADR só na branch da atividade (origin/homolog não a tem)', { naBase: false }, { estaciona: false, naLista: false })
    await simular('simular_guarda, ADR já em origin/homolog, corpo', { naBase: true }, { estaciona: true, naLista: true })
    await simular('simular_guarda, ADR já em origin/homolog, só a linha Status', { naBase: true }, { estaciona: false, naLista: true }, soStatus)
    await simular('simular_guarda, sem a ref origin/homolog no clone: vale o HEAD de antes', { naBase: false, comRemoto: false }, { estaciona: true, naLista: true })

    // ---- a cópia da ponte (ponte-trabalho.mjs): a função roda dentro de um processo que não se importa, então sai do texto
    const fonte = readFileSync(join(process.cwd(), 'ponte', 'ponte-trabalho.mjs'), 'utf8').replace(/\r\n/g, '\n')
    const ini = fonte.indexOf('function adrsQueJaEstavamNoGit')
    const fim = fonte.indexOf('\n}\n', ini) + 2
    ok('a função da ponte foi achada no fonte', ini > 0 && fim > ini)
    // o teste injeta os nomes abaixo por new Function; sem conferir o import, um nome que faltava no topo da ponte
    // passava aqui e derrubava toda fase de documentação de verdade (26/10: `resolve is not defined`)
    const importDoPath = (/^import \{([^}]*)\} from 'path'$/m.exec(fonte) ?? [])[1] ?? ''
    ok('a ponte importa de path tudo o que a função usa', ['dirname', 'relative', 'resolve', 'sep'].every((n) => new RegExp(`\\b${n}\\b`).test(importDoPath)))
    const daPonte = (branchBaseArg) => new Function('execFileSync', 'existsSync', 'dirname', 'relative', 'resolve', 'sep', 'branchBaseArg', `${fonte.slice(ini, fim)}\nreturn adrsQueJaEstavamNoGit`)(execFileSync, existsSync, dirname, relative, resolve, sep, branchBaseArg)

    const so = join(raiz, 'adr-so-na-branch')
    const naBase = join(raiz, 'adr-na-base')
    const semRef = join(raiz, 'adr-sem-ref')
    const adrSo = montarRepo(so, { naBase: false })
    const adrBase = montarRepo(naBase, { naBase: true })
    const adrSemRef = montarRepo(semRef, { naBase: false, comRemoto: false })
    const adrFora = join(raiz, 'adr-fora-do-git', ADR_REL)
    mkdirSync(dirname(adrFora), { recursive: true })
    writeFileSync(adrFora, ADR_TXT)
    const mesma = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    const r = (x) => JSON.stringify(x)

    let lista = daPonte(undefined)([adrSo], { [so]: 'homolog' })
    ok('ponte, com o mapa: ADR só na branch da atividade sai da lista (edita-se)', mesma(lista, []), r(lista))
    lista = daPonte('homolog')([adrSo])
    ok('ponte, sem o mapa: a base do ambiente (branchBaseArg) faz o mesmo', mesma(lista, []), r(lista))
    lista = daPonte(undefined)([adrBase], { [naBase]: 'homolog' })
    ok('ponte: ADR que já está em origin/homolog fica na lista (imutável)', mesma(lista, [adrBase]), r(lista))
    lista = daPonte(undefined)([adrSemRef], { [semRef]: 'homolog' })
    ok('ponte: sem a ref origin/homolog no clone, vale o HEAD (a ADR commitada fica na lista)', mesma(lista, [adrSemRef]), r(lista))
    lista = daPonte(undefined)([adrSo])
    ok('ponte: sem base conhecida em lugar nenhum, vale o HEAD', mesma(lista, [adrSo]), r(lista))
    lista = daPonte(undefined)([adrSo], { [so]: 'base-que-nao-existe' })
    ok('ponte: base declarada que não existe no remoto cai no HEAD', mesma(lista, [adrSo]), r(lista))
    lista = daPonte('homolog')([adrSo], {})
    ok('ponte: mapa presente sem a pasta dela não herda a base do repositório da fase (HEAD)', mesma(lista, [adrSo]), r(lista))
    lista = daPonte(undefined)([adrFora], { [raiz]: 'homolog' })
    ok('ponte: fora de um repositório git a lista fica como veio', mesma(lista, [adrFora]), r(lista))
    // vários repositórios, cada um com a sua base: a mesma ADR só na branch de um e já na base do outro
    lista = daPonte('homolog')([adrSo, adrBase], { [so]: 'homolog', [naBase]: 'homolog' })
    ok('ponte, dois repositórios: só a que já está na base do próprio repositório continua imutável', mesma(lista, [adrBase]), r(lista))
  }

  // ============================================================================================ 9
  console.log('\n9) as descrições e a metodologia apontam para o caminho certo')
  {
    const L = laboratorio()
    const descricao = (n) => L.ferramenta(n).description ?? ''
    ok('executar_no_ambiente diz que publicação com mais de um passo vai por publicar_no_ambiente', descricao('executar_no_ambiente').includes('publicar_no_ambiente') && descricao('executar_no_ambiente').includes('mais de um passo'), descricao('executar_no_ambiente').slice(-400))
    ok('enviar_ao_ambiente diz o mesmo e não manda mais a troca para outro cartão', descricao('enviar_ao_ambiente').includes('publicar_no_ambiente') && !descricao('enviar_ao_ambiente').includes('é outro passo, por executar_no_ambiente'), descricao('enviar_ao_ambiente').slice(-500))
    ok('publicar_no_ambiente descreve o método: pasta nova, troca de um passo só, conferir sempre', /\.novo/.test(descricao('publicar_no_ambiente')) && descricao('publicar_no_ambiente').includes('.anterior') && descricao('publicar_no_ambiente').includes('SEMPRE `conferir`'), descricao('publicar_no_ambiente').slice(-900))
    const metodologia = readFileSync(join(process.cwd(), 'ponte', 'metodologia.md'), 'utf8')
    ok('metodologia: o método da publicação (pasta nova, troca de um passo, conferir)', metodologia.includes('`publicar_no_ambiente`') && metodologia.includes('<destino>.novo') && metodologia.includes('.anterior') && metodologia.includes('declare sempre `conferir`'))
    ok('metodologia: reabrir_fase, corrigir_commit e simular_guarda', metodologia.includes('`reabrir_fase`') && metodologia.includes('`corrigir_commit(') && metodologia.includes('`simular_guarda`'))
    const juiz = readFileSync(join(process.cwd(), 'ponte', 'juiz.mjs'), 'utf8')
    ok('o juiz conta a publicação como chamada de ambiente e sabe que reabrir_fase não é desvio', /enviar_ao_ambiente\|publicar_no_ambiente\|testar_na_tela/.test(juiz) && juiz.includes('reabrir_fase (uma fase ok volta a pendente'))
    const ponte = readFileSync(join(process.cwd(), 'ponte', 'ponte-arquiteta.mjs'), 'utf8')
    ok('as quatro ferramentas estão na lista do ciclo da ponte', ['publicar_no_ambiente', 'corrigir_commit', 'reabrir_fase', 'simular_guarda'].every((n) => ponte.includes(`'${n}'`)))
  }
  // ============================================================================================ 10
  // Decisão do Jean (26/10): provar duas rotas no teste05 custou 38 cartões e várias voltas (o script de prova nasce em
  // `provas/` da atividade, fora do projeto, e `enviar_ao_ambiente` só aceitava origem dentro do projeto).
  console.log('\n10) provas/ da atividade como origem do envio, e comandos de prova sem cartão no ambiente de teste')
  {
    const PROVA = '/home/atualizador/mikoshi-prova'
    const FICHA = AMBIENTES({ pasta: '/var/www/html/teste05', branchBase: '6.6.0.1', escritaExtra: [PROVA], leituraExtra: [PROVA], provaSemCartao: { pasta: PROVA } })
    const cartoesPedidos = (L) => L.perguntas.filter((p) => p.opcoes?.some((o) => /^Executar/.test(o.rotulo))).length
    const BRANCH = 'mikoshi/rein-prova-x'

    const L = laboratorio({ ambientes: FICHA })
    await L.chamar('iniciar_atividade', { tipo: 'verificacao', porte: 'pequeno', titulo: 'Provar a rota', objetivo: 'provar duas rotas no ambiente de teste' })
    L.gravarEstado({ branch: BRANCH, branches: { rein: BRANCH } })
    const provas = join(L.pasta(), 'provas')
    mkdirSync(join(provas, 'rota-x'), { recursive: true })
    writeFileSync(join(provas, 'rota-x', 'prova.php'), '<?php echo 1;')
    mkdirSync(join(L.pasta(), 'fora'), { recursive: true })
    writeFileSync(join(L.pasta(), 'fora', 'x.php'), '<?php')
    const executar = (comando) => L.chamarCru('executar_no_ambiente', { ambiente: 'homologacao', comando, porque: 'Prova a rota no ambiente de teste, sem mexer em mais nada.' })

    // --- item 6: a origem do envio
    limparLog()
    const antes = cartoesPedidos(L)
    const envioProva = await L.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: join(provas, 'rota-x'), destino: `${PROVA}/rota-x`, porque: 'Envia o script de prova para a pasta de prova do ambiente.' })
    ok(
      'enviar_ao_ambiente: origem em provas/ da atividade + destino <pasta de prova>/<sub> vai SEM cartão',
      !envioProva.erro && envioProva.texto.startsWith('Enviado sem cartão (destino de prova pré-aprovado pela ficha de "homologacao").') && cartoesPedidos(L) === antes && chamadasAoSsh().some((l) => l.includes(`tar -C '${PROVA}/rota-x'`)),
      envioProva.texto
    )
    const envioCartao = await L.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: join(provas, 'rota-x'), destino: '/var/www/html/teste05/rota-y', porque: 'Envia o script de prova para dentro do site de teste.' })
    ok('enviar_ao_ambiente: origem em provas/ com destino FORA da pasta de prova aceita a origem, mas pede o cartão de sempre', cartoesPedidos(L) === antes + 1 && envioCartao.texto.includes('NÃO aprovou'), envioCartao.texto)
    L.cartoes.push({ texto: 'Executar — Envia exatamente esta pasta para este destino, uma vez.' })
    const envioAprovado = await L.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: join(provas, 'rota-x'), destino: '/var/www/html/teste05/rota-z', porque: 'Envia o script de prova para dentro do site de teste.' })
    ok('enviar_ao_ambiente: com o ok do Jean a resposta segue a de sempre', !envioAprovado.erro && envioAprovado.texto.startsWith('Enviado, com o ok do Jean.'), envioAprovado.texto)
    const pedidosAntesDaRecusa = cartoesPedidos(L)
    const foraDeProvas = await L.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: join(L.pasta(), 'fora'), destino: `${PROVA}/outra`, porque: 'Envia uma pasta que não é a provas/ da atividade.' })
    ok(
      'enviar_ao_ambiente: pasta da atividade que não é provas/ é recusada ANTES do cartão, e a recusa cita a provas/ da atividade',
      foraDeProvas.erro && foraDeProvas.texto.includes('recusado antes de perguntar') && foraDeProvas.texto.includes('provas/') && cartoesPedidos(L) === pedidosAntesDaRecusa,
      foraDeProvas.texto
    )

    // --- item 6, no plano de publicação
    limparLog()
    L.cartoes.push({ texto: DEUS_OK })
    const plano = await L.chamarCru('publicar_no_ambiente', {
      ambiente: 'homologacao',
      porque: PORQUE,
      passos: [
        { tipo: 'enviar', origem: join(provas, 'rota-x'), destino: `${PROVA}/rota-w` },
        { tipo: 'comando', comando: `rm -rf ${PROVA}/velho` }
      ],
      conferir: [{ comando: 'cat versao.txt', esperado_texto: '6.6.0.1' }]
    })
    ok('publicar_no_ambiente: o passo de envio aceita a origem em provas/ da atividade (e continua pedindo o cartão do plano)', !plano.erro && cartoesPedidos(L) === pedidosAntesDaRecusa + 1 && chamadasAoSsh().some((l) => l.includes(`tar -C '${PROVA}/rota-w'`)), plano.texto)

    // --- item 5: os comandos de prova
    for (const cmd of [
      'git fetch origin',
      `git fetch origin ${BRANCH}`,
      `git checkout -B ${BRANCH} origin/${BRANCH}`,
      '__base__',
      `git pull --ff-only origin ${BRANCH}`,
      `php ${PROVA}/rota-x/prova.php --rota=api/v1/os 2>&1`,
      `rm -rf ${PROVA}/rota-x`
    ]) {
      const comando = cmd === '__base__' ? 'git checkout 6.6.0.1' : cmd
      limparLog()
      const pedidos = cartoesPedidos(L)
      const r = await executar(comando)
      ok(
        `executar_no_ambiente: \`${comando}\` roda sem cartão`,
        !r.erro && r.texto.startsWith('Rodou sem cartão (comando de prova pré-aprovado pela ficha de "homologacao").') && cartoesPedidos(L) === pedidos && chamadasAoSsh().some((l) => l.includes(`cd '/var/www/html/teste05' && ${comando}`)),
        r.texto
      )
    }
    // --- o que continua pedindo cartão (ou nem chega nele)
    for (const [rotulo, comando] of [
      ['branch que não é da atividade nem a base', 'git checkout master'],
      ['pull sem --ff-only', `git pull origin ${BRANCH}`],
      ['rm -rf da própria pasta de prova', `rm -rf ${PROVA}`],
      ['php fora da pasta de prova', 'php /var/www/html/teste05/x/prova.php'],
      ['php com argumento perigoso', `php ${PROVA}/rota-x/prova.php --a=$(id)`]
    ]) {
      limparLog()
      const pedidos = cartoesPedidos(L)
      const r = await executar(comando)
      const pediuOCartao = cartoesPedidos(L) === pedidos + 1 && r.texto.includes('NÃO aprovou')
      const recusouAntes = r.erro && r.texto.includes('recusado antes de perguntar') && cartoesPedidos(L) === pedidos
      ok(`executar_no_ambiente: ${rotulo} não roda sem cartão (pede o ok ou é recusado antes)`, (pediuOCartao || recusouAntes) && !r.texto.startsWith('Rodou sem cartão') && chamadasAoSsh().length === 0, r.texto)
    }
    limparLog()
    const corrente = await executar('git fetch origin && ls')
    ok('executar_no_ambiente: corrente com "&&" segue recusada pela guarda, antes de qualquer cartão', corrente.erro && corrente.texto.includes('recusado antes de perguntar') && chamadasAoSsh().length === 0, corrente.texto)
    // AO (REIN, 29/10): o techlead pediu quatro cartões de "ESCRITA" para `git log -1`, `cat` e `grep` — leitura. O que a guarda
    // de leitura aceita roda sem cartão, pelo caminho de consultar_ambiente, e a resposta diz qual é a ferramenta certa.
    for (const comando of ['git log -1 --oneline', 'cat versao.txt', `grep -E "status|numtemp" ${PROVA}/rota-x/saida.txt`]) {
      limparLog()
      const pedidos = cartoesPedidos(L)
      const r = await executar(comando)
      ok(
        `executar_no_ambiente: \`${comando}\` é leitura — roda sem cartão e ensina consultar_ambiente`,
        !r.erro && r.texto.startsWith('Era LEITURA: rodou sem cartão, como consultar_ambiente') && cartoesPedidos(L) === pedidos && chamadasAoSsh().some((l) => l.includes(comando)),
        r.texto
      )
    }
    // AP (REIN, 29/10): saída maior que 8 KB vai inteira para provas/ambiente/ da atividade e a resposta traz cabeça, cauda e o caminho.
    {
      limparLog()
      const grande = await executar(`cat ${PROVA}/rota-x/saida-grande.txt`)
      const pastaAmbiente = join(L.pasta(), 'provas', 'ambiente')
      const arquivos = existsSync(pastaAmbiente) ? readdirSync(pastaAmbiente) : []
      const gravado = arquivos.length === 1 ? readFileSync(join(pastaAmbiente, arquivos[0]), 'utf8') : ''
      ok(
        'executar_no_ambiente: saída de 20 KB vai INTEIRA para provas/ambiente/<hora>-<comando>.txt, e a resposta traz cabeça, cauda e o caminho',
        !grande.erro && grande.texto.includes('INICIO') && grande.texto.includes('FIM') && grande.texto.includes('A saída INTEIRA está em') && grande.texto.includes(join(pastaAmbiente, arquivos[0] ?? '?')) && grande.texto.length < 7000 && gravado.includes('linha 399') && gravado.startsWith('# homologacao'),
        `${grande.texto.slice(0, 300)} … arquivos: ${arquivos.join(', ')}`
      )
    }

    // --- sem a ficha, o cartão de sempre (inclusive no mesmo comando)
    const S = laboratorio({ ambientes: AMBIENTES({ pasta: '/var/www/html/teste05', branchBase: '6.6.0.1', escritaExtra: [PROVA] }) })
    S.cartoes.push({ texto: 'Não executar — Nada roda' })
    const semFicha = await S.chamarCru('executar_no_ambiente', { ambiente: 'homologacao', comando: 'git fetch origin', porque: 'Sem provaSemCartao na ficha este continua pedindo o cartão.' })
    ok('ambiente sem provaSemCartao na ficha: `git fetch origin` pede o cartão', cartoesPedidos(S) === 1 && semFicha.texto.includes('NÃO aprovou'), semFicha.texto)

    // --- sem atividade ativa: nada extra (nem origem em provas/, nem branch de atividade)
    const N = laboratorio({ ambientes: FICHA })
    N.cartoes.push({ texto: 'Não executar — Nada roda' })
    const semAtividade = await N.chamarCru('enviar_ao_ambiente', { ambiente: 'homologacao', origem: join(N.home, 'qualquer', 'provas', 'x'), destino: `${PROVA}/x`, porque: 'Sem atividade ativa não há provas/ de onde enviar.' })
    ok('sem atividade ativa: origem fora do projeto é recusada, dizendo que só o projeto vale', semAtividade.erro && semAtividade.texto.includes('sem atividade ativa') && cartoesPedidos(N) === 0, semAtividade.texto)
    const baseSemAtividade = await N.chamarCru('executar_no_ambiente', { ambiente: 'homologacao', comando: 'git checkout 6.6.0.1', porque: 'Devolve o ambiente à base, sem atividade ativa.' })
    const branchSemAtividade = await N.chamarCru('executar_no_ambiente', { ambiente: 'homologacao', comando: `git checkout ${BRANCH}`, porque: 'Sem atividade ativa a branch da atividade não vale.' })
    ok('sem atividade ativa: a base do ambiente segue sem cartão e qualquer outra branch pede o cartão', baseSemAtividade.texto.startsWith('Rodou sem cartão') && cartoesPedidos(N) === 1 && branchSemAtividade.texto.includes('NÃO aprovou'), `${baseSemAtividade.texto}\n---\n${branchSemAtividade.texto}`)

    // --- as descrições
    const descricao = (n) => L.ferramenta(n).description ?? ''
    ok('enviar_ao_ambiente: a descrição diz que a origem pode ser provas/ da atividade e fala do envio sem cartão', descricao('enviar_ao_ambiente').includes('`provas/` da atividade') && descricao('enviar_ao_ambiente').includes('provaSemCartao') && descricao('enviar_ao_ambiente').includes('Enviado sem cartão'), descricao('enviar_ao_ambiente').slice(-700))
    ok('executar_no_ambiente: a descrição lista os comandos de prova sem cartão', descricao('executar_no_ambiente').includes('provaSemCartao') && descricao('executar_no_ambiente').includes('git pull --ff-only origin') && descricao('executar_no_ambiente').includes('Rodou sem cartão'), descricao('executar_no_ambiente').slice(-900))
  }

  // ============================================================================================ 11
  // FLUXO-V3 F2 (30/10): o build DENTRO do plano de publicação — passo `build`, nesta VPS, na pasta do repositório, com o
  // comando exato da receita da ficha (`publicacao.build`). Antes era uma fase do dev no plano da atividade: um ciclo inteiro
  // (decidir teste, executor, julgar) para um `npm run build`, e na quinta atividade da REIN ela faltou e a QA provou um build velho.
  console.log('\n11) o passo build do plano de publicação (FLUXO-V3 F2)')
  {
    // Comandos inofensivos declarados na ficha de teste: o "build" do web imprime a pasta em que rodou e a variável da plataforma.
    const BUILD_OK = `node -e "console.log('build ok em ' + process.cwd() + ' ' + process.env.MIKOSHI_PLANO_BUILD)"`
    const BUILD_RUIM = `node -e "console.error('faltou dependencia'); process.exit(2)"`
    const FICHA_BUILD = (build) => AMBIENTES({ publicacao: { receita: ['build do web; enviar dist para web/6.6.0.novo; trocar com mv'], build } })
    const repositorios = (proj) => [
      { nome: 'api', pasta: join(proj, 'api'), branchBase: 'homolog' },
      { nome: 'web', pasta: join(proj, 'web'), branchBase: 'homolog' }
    ]
    const novoLab = () => {
      const L = laboratorio({ ambientes: FICHA_BUILD({ web: BUILD_OK, api: BUILD_RUIM }), repositorios })
      for (const nome of ['api', 'web']) {
        const p = join(L.proj, nome)
        mkdirSync(p, { recursive: true })
        git(p, 'init', '-q', '-b', 'homolog')
        writeFileSync(join(p, 'README.md'), `# ${nome}\n`)
        git(p, 'add', '.')
        git(p, 'commit', '-q', '-m', 'base')
      }
      return L
    }
    const cartoesPedidos = (L) => L.perguntas.filter((p) => p.opcoes?.some((o) => /^Executar/.test(o.rotulo))).length
    const ultimoCartao = (L) => L.perguntas.filter((p) => p.opcoes?.some((o) => /^Executar/.test(o.rotulo))).at(-1)
    const PASSO_BUILD = { tipo: 'build', repositorio: 'web', comando: BUILD_OK }
    const publicar = (L, passos) => L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos, conferir: CONFERIR_BOM })

    // --- a guarda da ponte, direto (é a mesma que a ferramenta chama): o comando, a receita, o mapa, a ordem
    const { avaliarPlano, executarPlano } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
    const L = novoLab()
    const mapa = { web: join(L.proj, 'web'), api: join(L.proj, 'api') }
    const aval = (passos, opcoes) => avaliarPlano(L.proj, 'homologacao', passos, [], [], opcoes)
    const aceito = aval([PASSO_BUILD, ...PASSOS_BONS], { repositorios: mapa })
    ok('avaliarPlano: passo build com o comando exato da receita é aceito; o item traz repositório, comando, pasta e o rótulo', aceito.ok && aceito.itens[0].tipo === 'build' && aceito.itens[0].repositorio === 'web' && aceito.itens[0].comando === BUILD_OK && aceito.itens[0].pasta === mapa.web && aceito.itens[0].rotulo === `build web: \`${BUILD_OK}\`` && aceito.itens.length === 4, JSON.stringify(aceito))
    const outroComando = aval([{ ...PASSO_BUILD, comando: 'npm run build' }, ...PASSOS_BONS], { repositorios: mapa })
    ok('avaliarPlano: comando diferente do da receita é recusado, citando o da ficha', !outroComando.ok && outroComando.problemas.some((p) => p.includes('passo 1') && p.includes('EXATAMENTE o da receita') && p.includes(BUILD_OK)), JSON.stringify(outroComando.problemas))
    const semReceita = aval([{ tipo: 'build', repositorio: 'outro', comando: 'x' }, ...PASSOS_BONS], { repositorios: { ...mapa, outro: mapa.web } })
    ok('avaliarPlano: repositório sem build na receita é recusado, listando os que a receita tem', !semReceita.ok && semReceita.problemas.some((p) => p.includes('não declara build para outro') && p.includes('web, api')), JSON.stringify(semReceita.problemas))
    const depoisDoEnvio = aval([PASSOS_BONS[0], PASSO_BUILD, PASSOS_BONS[1]], { repositorios: mapa })
    ok('avaliarPlano: build DEPOIS de um enviar é recusado (o envio do dist pressupõe o build)', !depoisDoEnvio.ok && depoisDoEnvio.problemas.some((p) => p.includes('passo 2') && p.includes('ANTES do primeiro "enviar" (passo 1)')), JSON.stringify(depoisDoEnvio.problemas))
    const semMapa = aval([PASSO_BUILD, ...PASSOS_BONS])
    ok('avaliarPlano: sem o mapa de repositórios o passo build é recusado dizendo isso', !semMapa.ok && semMapa.problemas.some((p) => p.includes('passo 1') && p.includes('não recebeu o mapa dos repositórios')), JSON.stringify(semMapa.problemas))
    const foraDoMapa = aval([{ ...PASSO_BUILD, repositorio: 'api', comando: BUILD_RUIM }, ...PASSOS_BONS], { repositorios: { web: mapa.web } })
    ok('avaliarPlano: repositório fora do mapa é recusado com a lista dos que existem', !foraDoMapa.ok && foraDoMapa.problemas.some((p) => p.includes('"api" não é deste projeto') && p.includes('web')), JSON.stringify(foraDoMapa.problemas))
    const pastaSumiu = aval([PASSO_BUILD, ...PASSOS_BONS], { repositorios: { ...mapa, web: join(L.proj, 'nao-existe') } })
    ok('avaliarPlano: pasta do repositório que não existe nesta VPS é recusada', !pastaSumiu.ok && pastaSumiu.problemas.some((p) => p.includes('não existe nesta VPS')), JSON.stringify(pastaSumiu.problemas))
    const semCampos = aval([{ tipo: 'build' }, ...PASSOS_BONS], { repositorios: mapa })
    ok('avaliarPlano: build sem repositório/comando é recusado', !semCampos.ok && semCampos.problemas.some((p) => p.includes('falta "repositorio" ou "comando"')), JSON.stringify(semCampos.problemas))
    const tipoErrado = aval([{ tipo: 'compilar' }, ...PASSOS_BONS], { repositorios: mapa })
    ok('avaliarPlano: a lista de tipos agora inclui "build"', !tipoErrado.ok && tipoErrado.problemas.some((p) => p.includes('"comando", "enviar" ou "build"')), JSON.stringify(tipoErrado.problemas))

    // --- executarPlano: o build roda nesta VPS, na pasta do repositório, com a saída capturada; falhou, o plano para
    limparLog()
    const rodou = await executarPlano(L.proj, 'homologacao', [PASSO_BUILD, ...PASSOS_BONS], [], [], { repositorios: mapa })
    ok('executarPlano: o build roda (estado "rodou", ok) na pasta do repositório, com MIKOSHI_PLANO_BUILD=1, e os passos seguintes rodam', rodou.ok && rodou.passos[0].tipo === 'build' && rodou.passos[0].estado === 'rodou' && rodou.passos[0].ok && rodou.passos[0].saida.includes(`build ok em ${mapa.web} 1`) && rodou.passos.slice(1).every((p) => p.estado === 'rodou'), JSON.stringify(rodou.passos))
    ok('executarPlano: o build não passa pelo ssh (roda nesta máquina); os outros passos sim', !chamadasAoSsh().some((l) => l.includes('node -e')) && chamadasAoSsh().length >= 3, chamadasAoSsh().join('\n'))
    limparLog()
    const falhou = await executarPlano(L.proj, 'homologacao', [{ tipo: 'build', repositorio: 'api', comando: BUILD_RUIM }, PASSO_BUILD, ...PASSOS_BONS], [], [], { repositorios: mapa })
    ok('executarPlano: build que falha (exit 2) PARA o plano — saída com o erro e o exit code, os seguintes "nao-rodou", nada vai ao servidor', !falhou.ok && falhou.passos[0].estado === 'falhou' && !falhou.passos[0].ok && falhou.passos[0].saida.includes('faltou dependencia') && falhou.passos[0].saida.includes('exit code 2') && falhou.passos.slice(1).every((p) => p.estado === 'nao-rodou') && chamadasAoSsh().length === 0, JSON.stringify(falhou.passos))

    // --- a ferramenta: a guarda do build que falta, o cartão, a resposta e a prova
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Publicar com build', objetivo: 'provar o passo build do plano de publicação' })
    // A fase de ambiente aqui NÃO casa a régua PUBLICA de propósito: o teste é do plano de publicação, não do regime de review.
    await L.chamar('definir_fases', { fases: [
      { nome: 'tela da OS no web', instrucao: 'teste seco: mexer no web', teste: 'nada a testar, é teste seco', depende: [], repositorio: 'web' },
      { nome: 'colocar o web novo no ar', instrucao: 'teste seco: um plano com a receita', teste: 'nada a testar, é teste seco', depende: [1], tipo: 'ambiente' }
    ], ...PRONTO })
    await L.chamar('aprovar_plano', APROVAR)
    const mudarFases = (mudar) => L.gravarEstado({ fases: mudar(L.estado().fases) })
    mudarFases((fases) => fases.map((f) => (f.numero === 1 ? { ...f, estado: 'ok' } : f)))
    const pedidos0 = cartoesPedidos(L)
    const semBuild = await publicar(L, PASSOS_BONS)
    ok('publicar_no_ambiente: a atividade tocou o web, a receita exige o build e o plano envia sem o passo build → recusa reparadora ANTES do cartão, com o passo exato', semBuild.erro && semBuild.texto.startsWith('recusado antes de perguntar ao Jean') && semBuild.texto.includes(`{tipo:'build', repositorio:'web', comando:'${BUILD_OK}'}`) && semBuild.texto.includes('ANTES do primeiro "enviar"') && cartoesPedidos(L) === pedidos0 && chamadasAoSsh().length === 0, semBuild.texto)
    const malFormado = await publicar(L, [{ ...PASSO_BUILD, origem: 'dist' }, ...PASSOS_BONS])
    ok('passo build com origem é mal formado (recusa de formato, antes da ponte)', malFormado.erro && malFormado.texto.includes('mal formado') && malFormado.texto.includes('"build" não leva origem nem destino') && cartoesPedidos(L) === pedidos0, malFormado.texto)
    const soComandos = await publicar(L, [PASSOS_BONS[1], PASSOS_BONS[2]])
    ok('plano sem "enviar" (só a troca no servidor) não exige o passo build: vai ao cartão', !soComandos.texto.includes('não faz o build') && cartoesPedidos(L) === pedidos0 + 1 && soComandos.texto.includes('NÃO aprovou'), soComandos.texto)
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const comBuild = await publicar(L, [PASSO_BUILD, ...PASSOS_BONS])
    const cartao = ultimoCartao(L)
    ok('o cartão do Jean mostra o passo 1 como BUILD nesta VPS, com a pasta e o comando da receita, e que nada vai ao servidor nele', cartao.texto.includes(`1. BUILD de web nesta VPS (pasta \`${mapa.web}\`, nada vai ao servidor): \`${BUILD_OK}\` — o comando da receita da ficha`) && cartao.texto.includes('São 4 passos'), cartao.texto)
    ok('a resposta traz o build como "rodou", com a saída (pasta do repositório, MIKOSHI_PLANO_BUILD=1), e os 4 passos rodaram', !comBuild.erro && comBuild.texto.includes('Os 4 passos rodaram') && comBuild.texto.includes(`1. rodou`) && comBuild.texto.includes(`build web: \`${BUILD_OK}\``) && comBuild.texto.includes(`build ok em ${mapa.web} 1`), comBuild.texto)
    const pastasDeProva = readdirSync(join(L.pasta(), 'provas')).filter((d) => d.startsWith('publicacao-')).sort()
    const prova = readFileSync(join(L.pasta(), 'provas', pastasDeProva.at(-1), 'publicacao.md'), 'utf8')
    ok('a prova gravada (publicacao.md) tem o passo build e a saída dele', prova.includes('BUILD de web nesta VPS') && prova.includes('build ok em'), prova.slice(0, 800))
    // Compatibilidade com o plano antigo: uma fase de código já ok que É o build do web dispensa o passo.
    mudarFases((fases) => [...fases, { ...fases[0], numero: 3, nome: 'build do web para produção', instrucao: 'na pasta web: npm run build; copiar dist/ para provas/', estado: 'ok', repositorio: 'web' }])
    const pedidos1 = cartoesPedidos(L)
    const comFaseDeBuild = await publicar(L, PASSOS_BONS)
    ok('com uma fase de código ok que é o build do web, o plano sem passo build vai ao cartão (o plano antigo continua valendo)', !comFaseDeBuild.texto.includes('não faz o build') && cartoesPedidos(L) === pedidos1 + 1 && comFaseDeBuild.texto.includes('NÃO aprovou'), comFaseDeBuild.texto)
    mudarFases((fases) => fases.filter((f) => f.numero !== 3))
    // O build que falha, pela ferramenta: o plano para, nada vai ao servidor, a resposta diz isso.
    L.cartoes.push({ texto: DEUS_OK })
    limparLog()
    const parou = await publicar(L, [{ tipo: 'build', repositorio: 'api', comando: BUILD_RUIM }, PASSO_BUILD, ...PASSOS_BONS])
    ok('build que falha: a resposta diz que o plano PAROU no passo 1, que o build falhou nesta VPS sem tocar o servidor, com a saída do erro; nada passou pelo ssh', parou.erro && parou.texto.includes('O plano PAROU no passo 1') && parou.texto.includes('O build falhou NESTA VPS: nada foi enviado nem rodado no servidor') && parou.texto.includes('faltou dependencia') && parou.texto.includes('1. FALHOU') && parou.texto.includes('2. NÃO RODOU') && chamadasAoSsh().length === 0, parou.texto)

    // --- projeto de uma pasta só: o apelido do projeto é o nome do repositório, e qualquer fase de código ok o toca
    const U = laboratorio({ ambientes: FICHA_BUILD({ rein: BUILD_OK }) })
    await U.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Publicar com build, uma pasta', objetivo: 'provar o passo build num projeto de uma pasta só' })
    await U.chamar('definir_fases', { fases: [
      { nome: 'tela da OS', instrucao: 'teste seco: mexer no código', teste: 'nada a testar, é teste seco', depende: [] },
      { nome: 'colocar o site novo no ar', instrucao: 'teste seco: um plano com a receita', teste: 'nada a testar, é teste seco', depende: [1], tipo: 'ambiente' }
    ], ...PRONTO })
    await U.chamar('aprovar_plano', APROVAR)
    U.gravarEstado({ fases: U.estado().fases.map((f) => (f.numero === 1 ? { ...f, estado: 'ok' } : f)) })
    const umaPastaSemBuild = await publicar(U, PASSOS_BONS)
    ok('uma pasta só: fase de código ok toca "rein" (o apelido) e o plano sem build é recusado com o passo a acrescentar', umaPastaSemBuild.erro && umaPastaSemBuild.texto.includes(`{tipo:'build', repositorio:'rein', comando:'${BUILD_OK}'}`) && cartoesPedidos(U) === 0, umaPastaSemBuild.texto)
    U.cartoes.push({ texto: DEUS_OK })
    const umaPastaComBuild = await publicar(U, [{ tipo: 'build', repositorio: 'rein', comando: BUILD_OK }, ...PASSOS_BONS])
    ok('uma pasta só: o passo build "rein" roda na pasta do projeto', !umaPastaComBuild.erro && umaPastaComBuild.texto.includes(`build ok em ${U.proj} 1`) && ultimoCartao(U).texto.includes(`1. BUILD de rein nesta VPS (pasta \`${U.proj}\``), umaPastaComBuild.texto)

    // --- as descrições
    const descricao = (n) => L.ferramenta(n).description ?? ''
    ok('publicar_no_ambiente: a descrição diz que o build é passo do plano, onde roda e a regra da receita', descricao('publicar_no_ambiente').includes("{tipo:'build', repositorio, comando}") && descricao('publicar_no_ambiente').includes('NESTA VPS, na pasta do repositório') && descricao('publicar_no_ambiente').includes('EXATAMENTE igual ao da ficha') && descricao('publicar_no_ambiente').includes('Não crie fase de build'), descricao('publicar_no_ambiente').slice(-1200))
  }
  // ============================================================================================ 04/11
  console.log('\n04/11) publicação aprovada no ok do plano, nos ambientes marcados na ficha')
  {
    const L = laboratorio({ ambientes: AMBIENTES({ publicaNoOkDoPlano: true }) })
    const cartoes = () => L.perguntas.filter((p) => p.opcoes?.some((o) => /^Executar/.test(o.rotulo))).length
    const plano = () => L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    L.cartoes.push({ texto: 'Não executar — Nada roda' })
    await plano()
    ok('sem atividade aprovada: o plano ainda pede o cartão', cartoes() === 1)
    await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Publicar no ok do plano', objetivo: 'provar a publicação sem cartão' })
    await L.chamar('definir_fases', { fases: [{ nome: 'colocar no ar', instrucao: 'teste seco: um plano', teste: 'nada a testar, é teste seco', depende: [], tipo: 'ambiente' }], ...PRONTO })
    await L.chamar('aprovar_plano', APROVAR)
    const gate = L.perguntas.find((p) => p.tipo === 'gate-plano')
    ok('o cartão do plano diz que as publicações rodam sem novo cartão', gate?.texto.includes('as publicações em homologacao rodam sem novo cartão'), gate?.texto)
    limparLog()
    const antes = cartoes()
    const r = await plano()
    ok('com o plano aprovado: roda sem cartão, com os passos e as conferências', cartoes() === antes && !r.erro && r.texto.includes('Os 3 passos rodaram'), r.texto)
    ok('a prova registra de onde veio o ok', readdirSync(join(L.pasta(), 'provas')).some((d) => d.startsWith('publicacao-')))
    const emProducao = await L.chamarCru('publicar_no_ambiente', { ambiente: 'producao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    ok('ambiente sem a marca continua sem passe', cartoes() === antes && emProducao.erro, emProducao.texto)
  }

  // ============================================================================================ 04/11
  console.log('\n04/11) reload automático: só com a marca da ficha, o comando exato, antes das conferências')
  {
    const receita = (reload, extra = {}) => AMBIENTES({ publicaNoOkDoPlano: true, publicacao: { receita: ['um passo'], reload, reloadAutomatico: true, ...extra } })
    const montar = async (ambientes) => {
      const L = laboratorio({ ambientes })
      await L.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Reload automático', objetivo: 'provar o reload sem cartão' })
      await L.chamar('definir_fases', { fases: [{ nome: 'colocar no ar', instrucao: 'teste seco: um plano', teste: 'nada a testar, é teste seco', depende: [], tipo: 'ambiente' }], ...PRONTO })
      await L.chamar('aprovar_plano', APROVAR)
      return L
    }
    const plano = (L) => L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: PASSOS_BONS, conferir: CONFERIR_BOM })
    {
      const L = await montar(receita('sudo systemctl reload php8.5-fpm'))
      limparLog()
      const r = await plano(L)
      const ssh = chamadasAoSsh()
      const iReload = ssh.findIndex((l) => l.includes('sudo -n systemctl reload php8.5-fpm'))
      const iConferencia = ssh.findIndex((l) => l.includes('cat versao.txt'))
      ok('o reload roda com sudo -n, depois dos passos e antes das conferências', iReload > 0 && iConferencia > iReload, ssh.join(' | '))
      ok('e mede os processos do PHP em seguida', ssh[iReload + 1]?.includes('ps -o pid,lstart,comm -C php-fpm8.5'), ssh.join(' | '))
      ok('a resposta conta o reload e nada fica pendente', r.texto.includes('Reload automático em "homologacao"') && !L.estado().reloadsPendentes, r.texto)
    }
    {
      const L = await montar(receita('sudo systemctl reload falha-fpm'))
      const r = await plano(L)
      ok('se o reload falha: a publicação conta, o reload fica pendente e volta a ser do Jean', r.texto.includes('O reload automático falhou') && L.estado().reloadsPendentes?.homologacao === 'sudo systemctl reload falha-fpm', r.texto)
    }
    {
      const L = await montar(receita('sudo systemctl reload php8.5-fpm; rm -rf /'))
      limparLog()
      await plano(L)
      ok('comando fora da forma exata não roda sozinho', !chamadasAoSsh().some((l) => l.includes('sudo')), chamadasAoSsh().join(' | '))
      ok('e fica pendente, como antes', !!L.estado().reloadsPendentes?.homologacao)
    }
    {
      const L = await montar(AMBIENTES({ publicaNoOkDoPlano: true, publicacao: { receita: ['um passo'], reload: 'sudo systemctl reload php8.5-fpm' } }))
      limparLog()
      await plano(L)
      ok('sem a marca na ficha: nenhum sudo, e o reload fica pendente', !chamadasAoSsh().some((l) => l.includes('sudo')) && !!L.estado().reloadsPendentes?.homologacao)
    }
    {
      const L = await montar(receita('sudo systemctl reload php8.5-fpm'))
      limparLog()
      await L.chamarCru('publicar_no_ambiente', { ambiente: 'homologacao', porque: PORQUE, passos: [{ tipo: 'comando', comando: 'chmod -R g+w 6.6.0' }], conferir: CONFERIR_BOM })
      ok('plano que não troca código não faz reload', !chamadasAoSsh().some((l) => l.includes('sudo')), chamadasAoSsh().join(' | '))
    }
  }

  // ============================================================================================ 14/11
  // REIN, task 22462: a receita guarda um backup por publicação, mas ninguém apagava os anteriores (20 na web, 33 na api). A ponte
  // limpa os `<pasta>.pubNN`. 24/11 (quarta vez): nenhum `.pub` fica no servidor (nem o recém-criado, nem os da atividade), e a limpeza
  // roda assim que todos os passos rodam, sem esperar as conferências; passo que falha não apaga nada.
  console.log('\n14/11 e 24/11) a ponte apaga todas as pastas .pub da troca, sem depender das conferências')
  {
    const { backupsPubDoPlano, backupsVelhos, executarPlano } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
    const W = '/var/www/html/c7/web'
    const criados = backupsPubDoPlano(
      [
        { tipo: 'comando', comando: `mv ${W}/6.6.0 ${W}/6.6.0.pub3` },
        { tipo: 'comando', comando: 'mv app app.pub7b' },
        { tipo: 'comando', comando: `mv ${W}/6.6.0.novo ${W}/6.6.0` },
        { tipo: 'comando', comando: 'mv 6.6.0 6.6.0.anterior' },
        { tipo: 'comando', comando: `mv ${W}/a ${W}/b.pub1` },
        { tipo: 'enviar', origem: 'dist', destino: `${W}/6.6.0.novo` }
      ],
      W
    )
    ok(
      'backupsPubDoPlano: só o `mv X X.pubNN` conta (absoluto ou relativo à pasta); .novo, .anterior, outro nome e envio não',
      JSON.stringify(criados) === JSON.stringify([{ origem: `${W}/6.6.0`, backup: `${W}/6.6.0.pub3` }, { origem: `${W}/app`, backup: `${W}/app.pub7b` }]),
      JSON.stringify(criados)
    )
    const velhos = backupsVelhos([`${W}/6.6.0.pub1`, `${W}/6.6.0.pub2/`, `${W}/6.6.0.pub3`, `${W}/6.6.0`, `${W}/6.6.0.anterior-x`, `${W}/6.6.0.pubx`, `${W}/6.6.01.pub1`, '(sem saída)'], `${W}/6.6.0`, [`${W}/6.6.0.pub3`, `${W}/6.6.0.pub2`])
    ok('backupsVelhos: sai só o `.pubNN` que não fica; nunca a pasta no ar, o .anterior feito à mão, nome parecido ou lixo da saída', JSON.stringify(velhos) === JSON.stringify([`${W}/6.6.0.pub1`]), JSON.stringify(velhos))

    const L = laboratorio()
    const PASSOS_PUB = [
      { tipo: 'enviar', origem: 'dist', destino: `${W}/6.6.0.novo` },
      { tipo: 'comando', comando: `mv ${W}/6.6.0 ${W}/6.6.0.pub3` },
      { tipo: 'comando', comando: `mv ${W}/6.6.0.novo ${W}/6.6.0` }
    ]
    limparLog()
    const r = await executarPlano(L.proj, 'homologacao', PASSOS_PUB, [{ comando: 'cat versao.txt', esperadoTexto: '6.6.0.1' }], [], { repositorios: {}, backupsProtegidos: [`${W}/6.6.0.pub2`] })
    const rm = chamadasAoSsh().filter((l) => l.includes('rm -rf'))
    ok(
      '(iii) executarPlano (durante a atividade, com `backupsProtegidos` ignorado): apaga pub1, pub2 e pub3 — nem o recém-criado nem o protegido ficam; o .anterior-x feito à mão fica',
      r.ok && r.limpeza?.ok && JSON.stringify(r.limpeza.apagados) === JSON.stringify([`${W}/6.6.0.pub1`, `${W}/6.6.0.pub2`, `${W}/6.6.0.pub3`]) && rm.length === 1 && rm[0].endsWith(`rm -rf -- '${W}/6.6.0.pub1' '${W}/6.6.0.pub2' '${W}/6.6.0.pub3'`),
      `${JSON.stringify(r.limpeza)}\n${chamadasAoSsh().join('\n')}`
    )
    limparLog()
    const conferenciaFalha = await executarPlano(L.proj, 'homologacao', PASSOS_PUB, [{ comando: 'cat versao.txt', esperadoTexto: '9.9.9' }], [], { repositorios: {} })
    const iRm = chamadasAoSsh().findIndex((l) => l.includes('rm -rf'))
    ok(
      '(i) todos os passos rodaram e a conferência falha: os .pub são apagados mesmo assim (a troca foi feita) e a limpeza roda antes da conferência',
      !conferenciaFalha.ok && conferenciaFalha.limpeza?.ok && conferenciaFalha.limpeza.apagados.length === 3 && iRm >= 0 && iRm < chamadasAoSsh().findIndex((l) => l.includes('cat versao.txt')),
      chamadasAoSsh().join('\n')
    )
    limparLog()
    const passoFalha = await executarPlano(
      L.proj,
      'homologacao',
      [PASSOS_PUB[0], PASSOS_PUB[1], { tipo: 'comando', comando: 'touch FALHA' }, PASSOS_PUB[2]],
      [{ comando: 'cat versao.txt', esperadoTexto: '6.6.0.1' }],
      [],
      { repositorios: {} }
    )
    ok(
      '(ii) passo que falha: nada é apagado nem listado (a .pub pode ser a única cópia servível) e a conferência não roda',
      !passoFalha.ok && !passoFalha.limpeza && passoFalha.passos[2].estado === 'falhou' && !chamadasAoSsh().some((l) => l.includes('rm -rf') || l.includes('ls -1d')),
      chamadasAoSsh().join('\n')
    )
    limparLog()
    const semPub = await executarPlano(L.proj, 'homologacao', PASSOS_BONS, [], [], { repositorios: {} })
    ok('plano sem backup .pub (o .anterior dos testes antigos): nenhuma listagem nem limpeza', semPub.ok && !semPub.limpeza && !chamadasAoSsh().some((l) => l.includes('ls -1d') || l.includes('rm -rf')), chamadasAoSsh().join('\n'))
  }

  // ============================================================================================ 18/11
  // REIN, task 22462 de novo: o plano depois do merge (`aposMerge`) nomeia o backup pelo commit (`.pub-7c5ecb8`), e a limpeza só
  // reconhecia `.pub<número>` — nada mais saía, e a homologação juntou 22 backups.
  console.log('\n18/11) a limpeza reconhece também o backup pelo commit (.pub-<sha>)')
  {
    const { backupsPubDoPlano, backupsVelhos, executarPlano } = await import(pathToFileURL(join(process.cwd(), 'ponte', 'ambiente.mjs')).href)
    const W = '/var/www/html/c7/web'
    const criados = backupsPubDoPlano(
      [
        { tipo: 'comando', comando: `mv ${W}/6.6.0.1 ${W}/6.6.0.1.pub-7c5ecb8` },
        { tipo: 'comando', comando: 'mv app app.pub-7c5ecb8-b' },
        { tipo: 'comando', comando: 'mv config config.pub-backup' },
        { tipo: 'comando', comando: 'mv routes routes.pub-7c5e' }
      ],
      W
    )
    ok(
      'backupsPubDoPlano: `.pub-<commit>` e a republicação `-b` contam; nome feito à mão e commit curto demais não',
      JSON.stringify(criados) === JSON.stringify([{ origem: `${W}/6.6.0.1`, backup: `${W}/6.6.0.1.pub-7c5ecb8` }, { origem: `${W}/app`, backup: `${W}/app.pub-7c5ecb8-b` }]),
      JSON.stringify(criados)
    )
    const velhos = backupsVelhos(
      [`${W}/app.pub70`, `${W}/app.pub-fcbb336`, `${W}/app.pub-7c5ecb8`, `${W}/app.pub-7c5ecb8-b/`, `${W}/app`, `${W}/app.pub-backup`, `${W}/app.pub-7c5e`, `${W}/apps.pub-fcbb336`],
      `${W}/app`,
      [`${W}/app.pub-7c5ecb8-b`]
    )
    ok(
      'backupsVelhos: saem o .pubNN e os .pub-<commit> velhos; ficam o deste plano, a pasta no ar, o nome feito à mão e o de outra pasta',
      JSON.stringify(velhos) === JSON.stringify([`${W}/app.pub70`, `${W}/app.pub-fcbb336`, `${W}/app.pub-7c5ecb8`]),
      JSON.stringify(velhos)
    )

    const L = laboratorio()
    const PASSOS_SHA = [
      { tipo: 'enviar', origem: 'dist', destino: `${W}/6.6.0.1.novo` },
      { tipo: 'comando', comando: `mv ${W}/6.6.0.1 ${W}/6.6.0.1.pub-7c5ecb8` },
      { tipo: 'comando', comando: `mv ${W}/6.6.0.1.novo ${W}/6.6.0.1` }
    ]
    limparLog()
    const r = await executarPlano(L.proj, 'homologacao', PASSOS_SHA, [{ comando: 'cat versao.txt', esperadoTexto: '6.6.0.1' }], [], { repositorios: {} })
    const rm = chamadasAoSsh().filter((l) => l.includes('rm -rf'))
    ok(
      'executarPlano com backup pelo commit: apaga o .pub70, o .pub-fcbb336 e o .pub-7c5ecb8 deste plano; só o .pub-backup feito à mão fica',
      r.ok && r.limpeza?.ok && JSON.stringify(r.limpeza.apagados) === JSON.stringify([`${W}/6.6.0.1.pub70`, `${W}/6.6.0.1.pub-fcbb336`, `${W}/6.6.0.1.pub-7c5ecb8`]) && rm.length === 1,
      `${JSON.stringify(r.limpeza)}\n${chamadasAoSsh().join('\n')}`
    )

    // 24/11: `semBackupAoFim` e `backupsProtegidos` não existem mais — nenhum caminho mantém `.pub`. Passados por um chamador antigo, são ignorados.
    limparLog()
    const antigo = await executarPlano(L.proj, 'homologacao', PASSOS_SHA, [{ comando: 'cat versao.txt', esperadoTexto: '6.6.0.1' }], [], { repositorios: {}, backupsProtegidos: [`${W}/6.6.0.1.pub70`], semBackupAoFim: false })
    ok('opções antigas (`backupsProtegidos`, `semBackupAoFim: false`) não seguram nenhum .pub', antigo.ok && antigo.limpeza?.apagados.length === 3, JSON.stringify(antigo.limpeza))

    limparLog()
    const falhaComConferencia = await executarPlano(L.proj, 'homologacao', PASSOS_SHA, [{ comando: 'cat versao.txt', esperadoTexto: 'outra' }], [], { repositorios: {} })
    ok('depois do merge, conferência que falha: os .pub saem do mesmo jeito (backup é o git)', !falhaComConferencia.ok && falhaComConferencia.limpeza?.apagados.length === 3, JSON.stringify(falhaComConferencia.limpeza))
  }
} finally {
  site.closeAllConnections?.()
  site.close()
  rmSync(raiz, { recursive: true, force: true })
}

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHARAM` : ''}`)
process.exit(falhas ? 1 : 0)
