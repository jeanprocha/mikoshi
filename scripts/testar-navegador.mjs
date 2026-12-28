#!/usr/bin/env node
/**
 * TESTE da `testar_na_tela` (docs/REAVALIACAO-CAPACIDADES.md, item 1): a parte PURA (validação de passos, regra de hosts,
 * máscara de dado sensível, resumo, ficha do login, bloco do review) e a execução REAL com Playwright contra um servidor
 * http efêmero em 127.0.0.1 levantado pelo próprio teste.
 *
 *   npm run test:navegador            pura aqui + execução real NA VPS (ssh mikoshi, pasta temporária, apagada no fim)
 *   node scripts/testar-navegador.mjs --sem-vps    só a parte pura
 *
 * A execução real precisa do Chromium do Playwright, que mora na VPS (`~/mikoshi-ponte/node_modules` e
 * `~/.cache/ms-playwright`). O teste copia `navegador.mjs`, o bundle e a si mesmo para `/tmp/mikoshi-teste-navegador-<n>`,
 * liga um symlink para o `node_modules` da ponte (só leitura) e roda `--na-vps` lá. Nunca toca em `~/mikoshi-ponte`.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const NA_VPS = process.argv.includes('--na-vps')
const SEM_VPS = process.argv.includes('--sem-vps')
const DIR = process.env.NAVEGADOR_DIR ? resolve(process.env.NAVEGADOR_DIR) : resolve('ponte')

let falhas = 0
let total = 0
function ok(nome, cond, detalhe = '') {
  total++
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhas++
    console.log(`FALHOU - ${nome}${detalhe ? `\n         ${String(detalhe).slice(0, 700).replace(/\n/g, '\n         ')}` : ''}`)
  }
}

/** Um PDF mínimo e VÁLIDO (tabela de referências com os deslocamentos certos): uma lista de linhas por página. */
function pdfDeTeste(paginas) {
  const objs = []
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objs[2] = `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${paginas.length} >>`
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  paginas.forEach((linhas, i) => {
    const fluxo = `BT /F1 12 Tf 50 780 Td 16 TL ${linhas.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join(' ')} ET`
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`
    objs[5 + i * 2] = `<< /Length ${Buffer.byteLength(fluxo, 'latin1')} >>\nstream\n${fluxo}\nendstream`
  })
  let corpo = '%PDF-1.4\n'
  const pos = []
  for (let k = 1; k < objs.length; k++) {
    pos[k] = Buffer.byteLength(corpo, 'latin1')
    corpo += `${k} 0 obj\n${objs[k]}\nendobj\n`
  }
  const xref = Buffer.byteLength(corpo, 'latin1')
  corpo += `xref\n0 ${objs.length}\n0000000000 65535 f \n${pos.slice(1).map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(corpo, 'latin1')
}

/** Um zip montado à mão: `{ nome, dados, metodo?: 0 | 8, flags?, declarado? }` — `declarado` mente o tamanho, `flags: 1` marca senha. */
function zipDeTeste(entradas) {
  const locais = []
  const centrais = []
  let pos = 0
  for (const e of entradas) {
    const nome = Buffer.from(e.nome, 'utf8')
    const metodo = e.metodo ?? 8
    const comp = metodo === 0 ? e.dados : deflateRawSync(e.dados)
    const flags = (e.flags ?? 0) | 0x800
    const tamanho = e.declarado ?? e.dados.length
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(metodo, 8)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(tamanho, 22)
    local.writeUInt16LE(nome.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(metodo, 10)
    central.writeUInt32LE(comp.length, 20)
    central.writeUInt32LE(tamanho, 24)
    central.writeUInt16LE(nome.length, 28)
    central.writeUInt32LE(pos, 42)
    locais.push(local, nome, comp)
    centrais.push(central, nome)
    pos += 30 + nome.length + comp.length
  }
  const diretorio = Buffer.concat(centrais)
  const fim = Buffer.alloc(22)
  fim.writeUInt32LE(0x06054b50, 0)
  fim.writeUInt16LE(entradas.length, 8)
  fim.writeUInt16LE(entradas.length, 10)
  fim.writeUInt32LE(diretorio.length, 12)
  fim.writeUInt32LE(pos, 16)
  return Buffer.concat([...locais, diretorio, fim])
}
const XML_DE_TESTE = `<?xml version="1.0" encoding="UTF-8"?><nfeProc><NFe><infNFe Id="NFe1"><ide><nNF>303</nNF></ide><total><ICMSTot><vNF>654.58</vNF></ICMSTot><vNFTot>670.12</vNFTot></total></infNFe><Signature><X509Certificate>${'A'.repeat(900)}</X509Certificate></Signature></NFe></nfeProc>`
const PDF_DE_TESTE = () =>
  pdfDeTeste([
    ['DANFE   FOLHA 1/2', 'CRT - REGIME TRIBUTARIO DO EMITENTE', '3 - REGIME NORMAL', 'DESCRIÇÃO DO PRODUTO / SERVIÇO      VLR TOTAL', 'P001 - Produto 001                    21,82'],
    ['DANFE   FOLHA 2/2', '3 - REGIME NORMAL', 'DESCRIÇÃO DO PRODUTO / SERVIÇO      VLR TOTAL', 'P013 - Produto 013                    21,82', 'VALOR TOTAL DA NOTA 654,58']
  ])

if (!NA_VPS) {
  // O bundle é o que a ponte carrega de verdade: compila de novo antes de testar.
  const esbuild = createRequire(import.meta.url)('esbuild')
  esbuild.buildSync({ entryPoints: ['src/main/navegador.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'ponte/navegador.bundle.mjs', logLevel: 'error' })
}
const N = await import(pathToFileURL(join(DIR, 'navegador.bundle.mjs')).href)

// ================================================================================================ PURA
if (!NA_VPS) {
  // --- validarPassos
  const bom = N.validarPassos([
    { acao: 'abrir', url: 'https://x.com/' },
    { acao: 'clicar', alvo: 'Salvar' },
    { acao: 'digitar', alvo: 'rotulo=Nome', texto: '' },
    { acao: 'teclar', tecla: 'Control+A' },
    { acao: 'esperar', alvo: 'Pronto', ms: 500 },
    { acao: 'esperar', ms: 300 },
    { acao: 'ler' },
    { acao: 'foto', nome: 'tela-1' },
    { acao: 'conferir', texto: 'Olá' }
  ])
  ok('passos: as oito ações válidas passam', bom.ok && bom.passos.length === 9, JSON.stringify(bom))
  const recusa = (passos, trecho, opcoes) => {
    const r = N.validarPassos(passos, opcoes)
    return !r.ok && r.motivo.includes(trecho)
  }
  ok('passos: lista vazia, não-lista e acima de 40 são recusadas', recusa([], 'vazia') && recusa('x', 'lista') && recusa(Array(41).fill({ acao: 'ler' }), '41 passos'))
  ok('passos: ação desconhecida diz as que existem', recusa([{ acao: 'voar' }], 'abrir, clicar, digitar'))
  ok('passos: cada ação exige o seu campo', recusa([{ acao: 'abrir' }], 'falta `url`') && recusa([{ acao: 'clicar' }], 'falta `alvo`') && recusa([{ acao: 'digitar', alvo: 'a' }], 'falta `texto`') && recusa([{ acao: 'teclar' }], '`tecla`') && recusa([{ acao: 'esperar' }], 'esperar') && recusa([{ acao: 'conferir' }], 'falta `texto`'))
  ok('passos: tecla com símbolo, foto com nome ruim e ms fora da faixa são recusados', recusa([{ acao: 'teclar', tecla: 'a;b' }], 'tecla') && recusa([{ acao: 'foto', nome: '../x' }], 'nome') && recusa([{ acao: 'esperar', ms: 99999 }], 'ms') && recusa([{ acao: 'esperar', ms: -1 }], 'ms'))
  ok('passos: placeholder {{senha}} é recusado nos passos da Arquiteta, e aceito no login da ficha', recusa([{ acao: 'digitar', alvo: 'a', texto: '{{senha}}' }], '{{') && N.validarPassos([{ acao: 'digitar', alvo: 'a', texto: '{{senha}}' }], { permitirPlaceholders: true }).ok)
  // --- o passo mapa (28/12)
  const mapaOk = N.validarPassos([{ acao: 'mapa' }, { acao: 'mapa', alvo: 'css=#form', limite: 20 }, { acao: 'mapa', limite: 200 }])
  ok('mapa: sem nada, com alvo e com limite de 20 a 200 passa', mapaOk.ok && mapaOk.passos[1].alvo === 'css=#form' && mapaOk.passos[1].limite === 20, JSON.stringify(mapaOk))
  ok('mapa: limite fora da faixa, quebrado ou texto é recusado', [19, 201, 30.5, '40'].every((limite) => recusa([{ acao: 'mapa', limite }], 'passo 1 (mapa): `limite` precisa ser um inteiro de 20 a 200')))
  ok('mapa: parâmetro desconhecido e alvo que não é texto são recusados', recusa([{ acao: 'mapa', seletor: 'x' }], '`seletor` não existe neste passo') && recusa([{ acao: 'mapa', ms: 5 }], '`ms` não existe') && recusa([{ acao: 'mapa', alvo: 3 }], '`alvo` é a região') && recusa([{ acao: 'mapa', alvo: 'papel=banana:x' }], 'papel "banana"'))
  const itens = Array.from({ length: 200 }, (_, i) => ({ linha: `campo de texto "Campo numero ${i}" name=campo${i}`, alvo: `css=#campo${i}` }))
  const grande = N.montarMapaDaTela(itens, 200)
  ok('mapa: o texto respeita o teto de 6000 caracteres e diz quantos ficaram de fora', grande.texto.length <= N.MAX_TEXTO_DO_MAPA && grande.listados < 200 && grande.texto.endsWith(`(+${200 - grande.listados} elementos não listados; use \`alvo\` para olhar uma região)`), `${grande.texto.length} ${grande.listados}`)
  ok('passos: alvo com papel inexistente é recusado na validação, não no navegador', recusa([{ acao: 'clicar', alvo: 'papel=banana:x' }], 'papel "banana"'))
  // BT (AVALIACAO-FECHAMENTO-REIN): "o Ver mais sumiu" se prova com conferir ausente, não com um clique que falha
  const ausente = N.validarPassos([{ acao: 'conferir', texto: 'Ver mais', ausente: true, ms: 3000 }])
  ok('passos (BT): conferir com ausente: true passa e é guardado; ausente que não é booleano é recusado', ausente.ok && ausente.passos[0].ausente === true && recusa([{ acao: 'conferir', texto: 'x', ausente: 'sim' }], '`ausente`'), JSON.stringify(ausente))
  ok('passos: o teto do login da ficha é 15', recusa(Array(16).fill({ acao: 'ler' }), '16 passos', { max: N.MAX_PASSOS_DE_LOGIN }))
  // Rodada 4 da REIN (08/11): a sessão do C7 só existe no navegador; o passo `resposta` lê o JSON que a tela recebeu.
  {
    const r = N.validarPassos([{ acao: 'resposta', url: '/api/os/25', texto: 'pendencia_ctrle', ms: 8000 }])
    ok('passos (resposta): url, texto e ms passam e são guardados', r.ok && r.passos[0].url === '/api/os/25' && r.passos[0].texto === 'pendencia_ctrle' && r.passos[0].ms === 8000, JSON.stringify(r))
    ok('passos (resposta): sem url é recusado com o exemplo', recusa([{ acao: 'resposta' }], 'falta `url`'))
    ok('passos (resposta): rota de sessão, handoff, login ou token nunca se lê', ['/api/sessao', '/api/sessao/handoff', '/login', '/oauth/token', '/api/auth/me'].every((u) => recusa([{ acao: 'resposta', url: u }], 'rota de sessão')))
    const corpo = N.corpoDaRespostaParaProva('{"id":25,"pendencia_ctrle":{"numero":975200},"token":"tok-xyz-123456","senha":"s3"}', [])
    ok('corpoDaRespostaParaProva: as chaves sensíveis saem mascaradas e o dado fica', corpo.includes('975200') && !corpo.includes('tok-xyz-123456') && !corpo.includes('"s3"'), corpo)
    ok('corpoDaRespostaParaProva: corpo que não é JSON passa pela máscara dos segredos conhecidos', !N.corpoDaRespostaParaProva('erro com Zq9-segredo', ['Zq9-segredo']).includes('Zq9-segredo'))
  }

  // --- A (30/10, quinta atividade da REIN): o passo `escolher` para <select> nativo — a letra "T" caiu em TUBIS e criou 3 OS na loja errada
  {
    const e = N.validarPassos([{ acao: 'escolher', alvo: 'rotulo=Loja', opcao: '  TUBIS - Matriz ' }])
    ok('escolher: passa com alvo e opcao e guarda os dois (a ação entrou na lista fechada)', e.ok && e.passos[0].acao === 'escolher' && e.passos[0].alvo === 'rotulo=Loja' && e.passos[0].opcao === '  TUBIS - Matriz ' && N.ACOES_DE_TELA.includes('escolher'), JSON.stringify(e))
    ok('escolher: sem alvo, sem opcao, opcao vazia e alvo com papel inventado são recusados dizendo o passo', recusa([{ acao: 'escolher', opcao: 'x' }], 'passo 1 (escolher): falta `alvo`') && recusa([{ acao: 'escolher', alvo: 'rotulo=Loja' }], 'passo 1 (escolher): falta `opcao`') && recusa([{ acao: 'escolher', alvo: 'rotulo=Loja', opcao: '' }], 'falta `opcao`') && recusa([{ acao: 'escolher', alvo: 'papel=banana:x', opcao: 'y' }], 'papel "banana"'))
    ok('escolher: {{...}} na opção é recusado fora do login (a senha não passa pelos passos)', recusa([{ acao: 'escolher', alvo: 'rotulo=Loja', opcao: '{{senha}}' }], '{{'))
    ok('passos: a mensagem de ação desconhecida lista escolher entre as ações', recusa([{ acao: 'voar' }], 'escolher'))

    const lojas = [
      { value: '', label: 'Selecione…' },
      { value: '1', label: 'MATRIZ' },
      { value: '2', label: 'TUBIS - Matriz' },
      { value: '3', label: 'Loja 10' },
      { value: '4', label: 'Loja 1' },
      { value: '5', label: 'Fechada', disabled: true }
    ]
    const esc = (op, p) => N.escolherOpcaoDoSelect(op, p)
    ok('escolher (decisão): pelo value igual', esc(lojas, '2').ok && esc(lojas, '2').indice === 2)
    ok('escolher (decisão): pelo rótulo exato, sem caixa nem espaço repetido', esc(lojas, '  tubis   -  matriz ').indice === 2 && esc(lojas, 'MATRIZ').indice === 1)
    ok('escolher (decisão): "T" NÃO casa com TUBIS (nada de contém) — o caso real que criou 3 OS', esc(lojas, 'T').ok === false && esc(lojas, 'TUBIS').ok === false)
    ok('escolher (decisão): "Loja 1" pega a Loja 1 (value 4), nunca a Loja 10', esc(lojas, 'Loja 1').indice === 4 && esc(lojas, 'loja 10').indice === 3)
    ok('escolher (decisão): value "" não é pedido válido por value (o placeholder se escolhe pelo rótulo)', esc(lojas, 'Selecione…').indice === 0)
    const naoCasou = esc(lojas, 'Outra')
    ok('escolher (decisão): quando não casa, a mensagem lista as opções (rótulo e value) e diz o pedido', naoCasou.ok === false && naoCasou.motivo.includes('"Outra"') && naoCasou.motivo.includes('"TUBIS - Matriz" (value "2")') && naoCasou.motivo.includes('"Fechada" (value "5") [desabilitada]'), naoCasou.motivo)
    const muitas = Array.from({ length: 35 }, (_, i) => ({ value: `v${i}`, label: `Opção ${i}` }))
    const longa = esc(muitas, 'nenhuma')
    ok('escolher (decisão): a lista no erro vai até 20 opções e diz quantas ficaram de fora', longa.ok === false && longa.motivo.includes('"Opção 19"') && !longa.motivo.includes('"Opção 20"') && longa.motivo.includes('mais 15'), longa.motivo)
    ok('escolher (decisão): opção desabilitada é recusada dizendo isso', esc(lojas, 'Fechada').ok === false && esc(lojas, 'Fechada').motivo.includes('desabilitada'))
    ok('escolher (decisão): duas iguais — escolhe a primeira habilitada e avisa; <select> sem opção diz isso', esc([{ value: 'a', label: 'X' }, { value: 'b', label: 'x' }], 'x').aviso?.includes('2 opções') && esc([], 'x').motivo.includes('nenhuma opção'))
  }

  // --- B (30/10): o limite de provas por rodada de QA é da FERRAMENTA (o "pare após 3" do plano foi ignorado: 18 falhas em 66 provas)
  {
    const tetos = { provas: 15, falhasNoMesmoPasso: 3 }
    const clicar = (alvo) => ({ acao: 'clicar', alvo })
    ok('limite: a chave do passo ignora caixa e espaço repetido; ação e alvo diferentes são passos diferentes', N.chaveDoPassoDeTela(clicar('  Nova   OS ')) === N.chaveDoPassoDeTela(clicar('nova os')) && N.chaveDoPassoDeTela(clicar('Nova OS')) !== N.chaveDoPassoDeTela({ acao: 'digitar', alvo: 'Nova OS', texto: 'x' }) && N.chaveDoPassoDeTela(clicar('a')) !== N.chaveDoPassoDeTela(clicar('b')))
    ok('limite: abrir vai pela url, teclar pela tecla, conferir leva o texto; digitar o texto NÃO muda o passo', N.chaveDoPassoDeTela({ acao: 'abrir', url: 'http://a/x' }) !== N.chaveDoPassoDeTela({ acao: 'abrir', url: 'http://a/y' }) && N.chaveDoPassoDeTela({ acao: 'teclar', tecla: 'Enter' }) !== N.chaveDoPassoDeTela({ acao: 'teclar', tecla: 'Tab' }) && N.chaveDoPassoDeTela({ acao: 'conferir', texto: 'A', alvo: '#x' }) !== N.chaveDoPassoDeTela({ acao: 'conferir', texto: 'B', alvo: '#x' }) && N.chaveDoPassoDeTela({ acao: 'digitar', alvo: '#b', texto: 'um' }) === N.chaveDoPassoDeTela({ acao: 'digitar', alvo: '#b', texto: 'dois' }))

    const resultadoQueFalhaNoPasso = (n, descricao) => ({ ok: false, passos: [{ fase: 'login', n: 1, acao: 'entrar', descricao: 'entrar', estado: 'ok', ms: 1 }, { fase: 'prova', n, acao: 'clicar', descricao, estado: 'falhou', ms: 1 }] })
    const passosDaChamada = [{ acao: 'abrir', url: 'http://x/' }, clicar('Nova OS')]
    let h = N.historicoVazioDeTela()
    ok('limite: histórico vazio passa', N.avaliarLimiteDeProvas(h, passosDaChamada, tetos).ok === true)
    h = N.somarProvaAoHistorico(h, passosDaChamada, resultadoQueFalhaNoPasso(2, 'clicar em "Nova OS"'), '/atv/provas/tela-1')
    h = N.somarProvaAoHistorico(h, passosDaChamada, resultadoQueFalhaNoPasso(2, 'clicar em "Nova OS"'), '/atv/provas/tela-2')
    // 13/12: a falha do `escolher` estrito, cujo erro já lista as opções, ensina a acertar e não conta para o teto; as outras contam.
    {
      const escolherPasso = { acao: 'escolher', alvo: 'css=#modelo', opcao: 'NF-e' }
      const resEscolher = (detalhe) => ({ ok: false, passos: [{ fase: 'prova', n: 2, acao: 'escolher', descricao: 'escolher "NF-e" em css=#modelo', estado: 'falhou', detalhe, ms: 1 }] })
      const lista = 'não há opção "NF-e" (nem como value, nem como rótulo exato) — as opções são: "NF-e / NFS-e", "NFC-e" (foto: f.png)'
      const he = N.somarProvaAoHistorico(N.historicoVazioDeTela(), [{ acao: 'abrir', url: 'http://x/' }, escolherPasso], resEscolher(lista), 'p')
      ok('falha que ensina: escolher com a lista das opções não entra nas falhas da rodada', Object.keys(he.falhas).length === 0 && he.falhasDeRoteiro === 1, JSON.stringify(he))
      const hd = N.somarProvaAoHistorico(N.historicoVazioDeTela(), [{ acao: 'abrir', url: 'http://x/' }, escolherPasso], resEscolher('o alvo "css=#modelo" é um <div>, não um <select>'), 'p')
      ok('falha que ensina: outra falha do escolher (alvo que não é select) continua contando', Object.values(hd.falhas)[0]?.n === 1, JSON.stringify(hd))
      const hc = N.somarProvaAoHistorico(N.historicoVazioDeTela(), [{ acao: 'abrir', url: 'http://x/' }, clicar('Salvar')], resultadoQueFalhaNoPasso(2, 'clicar em "Salvar"'), 'p')
      ok('falha que ensina: falha de clicar continua contando', Object.values(hc.falhas)[0]?.n === 1, JSON.stringify(hc))
      ok('validarPassos: ler com oculto exige alvo e guarda o oculto', N.validarPassos([{ acao: 'ler', oculto: true }]).ok === false && N.validarPassos([{ acao: 'ler', alvo: 'css=#fin', oculto: true }]).passos?.[0]?.oculto === true && N.validarPassos([{ acao: 'ler', alvo: 'css=#fin' }]).passos?.[0]?.oculto === undefined)
      const longa = N.validarPassos(Array.from({ length: 31 }, () => ({ acao: 'clicar', alvo: 'x' })), { max: 30, unidade: 'roteiro' })
      ok('validarPassos: a recusa de roteiro diz "por roteiro"; a de chamada segue "por chamada"', longa.ok === false && longa.motivo.includes('por roteiro é 30') && N.validarPassos(Array.from({ length: 41 }, () => ({ acao: 'clicar', alvo: 'x' }))).motivo.includes('por chamada é 40'))
    }
    ok('limite: duas falhas de roteiro no mesmo passo ainda passam (a 3ª tentativa é permitida) e não gastam o teto de provas', h.chamadas === 0 && h.falhasDeRoteiro === 2 && h.falhas[N.chaveDoPassoDeTela(clicar('Nova OS'))].n === 2 && N.avaliarLimiteDeProvas(h, passosDaChamada, tetos).ok === true)
    h = N.somarProvaAoHistorico(h, [{ acao: 'abrir', url: 'http://x/' }, clicar('NOVA   os')], resultadoQueFalhaNoPasso(2, 'clicar em "NOVA   os"'), '/atv/provas/tela-3')
    const recusado = N.avaliarLimiteDeProvas(h, passosDaChamada, tetos)
    ok('limite: depois da 3ª falha o MESMO passo (outra caixa/espaço) é recusado com o passo, o caminho alternativo e a pasta da última prova', recusado.ok === false && recusado.motivo.includes('já falhou 3 vezes nesta rodada') && recusado.motivo.includes('clicar em "NOVA   os"') && recusado.motivo.includes('`escolher`') && recusado.motivo.includes('nao-testavel-aqui') && recusado.motivo.includes('/atv/provas/tela-3'), JSON.stringify(recusado))
    ok('limite: outro passo da mesma tela passa — só o que falhou 3 vezes é recusado', N.avaliarLimiteDeProvas(h, [{ acao: 'abrir', url: 'http://x/' }, clicar('Editar')], tetos).ok === true)
    ok('limite: falha do login da ficha e prova que passou contam como chamada, mas não como falha de passo', (() => {
      const h2 = N.somarProvaAoHistorico(N.historicoVazioDeTela(), passosDaChamada, { ok: false, passos: [{ fase: 'login', n: 1, acao: 'entrar', descricao: 'entrar', estado: 'falhou', ms: 1 }] }, 'p')
      const h3 = N.somarProvaAoHistorico(h2, passosDaChamada, { ok: true, passos: [{ fase: 'prova', n: 2, acao: 'clicar', descricao: 'x', estado: 'ok', ms: 1 }] }, 'p')
      return h3.chamadas === 2 && Object.keys(h3.falhas).length === 0
    })())
    ok('limite: sem resultado (navegador caiu) conta a chamada e não inventa falha de passo', (() => {
      const h2 = N.somarProvaAoHistorico(N.historicoVazioDeTela(), passosDaChamada, undefined, 'p')
      return h2.chamadas === 1 && Object.keys(h2.falhas).length === 0
    })())
    // Teto de chamadas por rodada: 15 passam, a 16ª é recusada
    let c = N.historicoVazioDeTela()
    for (let i = 0; i < 15; i++) {
      if (!N.avaliarLimiteDeProvas(c, passosDaChamada, tetos).ok) break
      c = N.somarProvaAoHistorico(c, passosDaChamada, { ok: true, passos: [] }, `p${i}`)
    }
    const dezesseis = N.avaliarLimiteDeProvas(c, passosDaChamada, tetos)
    ok('limite: 15 provas passam e a 16ª é recusada com "feche o veredito com o que tem"', c.chamadas === 15 && dezesseis.ok === false && dezesseis.motivo.includes('15 provas nesta rodada: feche o veredito com o que tem'), JSON.stringify(dezesseis))
    // BT (AVALIACAO-FECHAMENTO-REIN): falhas em passos DIFERENTES somam — a 6ª prova depois de 5 falhas é recusada
    let d = N.historicoVazioDeTela()
    const diferentes = ['A', 'B', 'C', 'D', 'E'].map((alvo) => [{ acao: 'abrir', url: 'http://x/' }, clicar(alvo)])
    for (const p of diferentes) d = N.somarProvaAoHistorico(d, p, { ok: false, passos: [{ fase: 'prova', n: 2, estado: 'falhou', descricao: `clicar ${p[1].alvo}` }] }, 'pX')
    const tetosComRodada = { ...tetos, falhasNaRodada: 5 }
    const sexta = N.avaliarLimiteDeProvas(d, [{ acao: 'abrir', url: 'http://x/' }, clicar('F')], tetosComRodada)
    ok('limite (BT): 5 falhas em passos diferentes recusam a próxima prova e mandam ler a tela no código', sexta.ok === false && sexta.motivo.includes('5 provas falharam nesta rodada') && sexta.motivo.includes('ler_tela_no_codigo'), JSON.stringify(sexta))
    ok('limite (BT): sem o teto da rodada, o comportamento antigo vale', N.avaliarLimiteDeProvas(d, [{ acao: 'abrir', url: 'http://x/' }, clicar('F')], tetos).ok === true)
    // Persistência por rodada, em disco
    const atv = mkdtempSync(join(tmpdir(), 'mikoshi-nav-lim-'))
    try {
      ok('limite (disco): sem arquivo é rodada vazia', N.lerHistoricoDeProvas(atv, 1).chamadas === 0)
      N.gravarHistoricoDeProvas(atv, 1, h)
      N.gravarHistoricoDeProvas(atv, 2, N.historicoVazioDeTela())
      ok('limite (disco): cada rodada tem o seu histórico — a 2ª começa zerada e a 1ª continua lá', N.lerHistoricoDeProvas(atv, 1).chamadas === 0 && N.lerHistoricoDeProvas(atv, 1).falhasDeRoteiro === 3 && N.lerHistoricoDeProvas(atv, 1).falhas[N.chaveDoPassoDeTela(clicar('Nova OS'))].n === 3 && N.lerHistoricoDeProvas(atv, 2).chamadas === 0)
      writeFileSync(join(atv, 'provas', 'limites-de-tela.json'), '{ torto')
      ok('limite (disco): arquivo torto vale como rodada vazia (nunca derruba a prova)', N.lerHistoricoDeProvas(atv, 1).chamadas === 0)
      // executarNaTela: o limite recusa ANTES de criar pasta e abrir navegador
      const tmpAtv = mkdtempSync(join(tmpdir(), 'mikoshi-nav-lim2-'))
      try {
        const cfgLim = { hosts: ['127.0.0.1'], logins: {} }
        let vistos = null
        const r1 = await N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: tmpAtv, apelido: 'x', config: cfgLim, passos: [{ acao: 'abrir', url: 'http://127.0.0.1:9/' }, clicar('Nova OS')], antesDeAbrir: (p) => ((vistos = p), N.avaliarLimiteDeProvas(h, p, tetos).ok ? null : N.avaliarLimiteDeProvas(h, p, tetos).motivo) })
        ok('limite (executarNaTela): o passo que falhou 3 vezes volta "Recusado, nada foi aberto", com os passos validados no gancho e SEM criar a pasta', r1.ok === false && r1.recusada === true && r1.texto.startsWith('Recusado, nada foi aberto: este passo já falhou 3 vezes') && vistos?.length === 2 && !existsSync(join(tmpAtv, 'provas')), r1.texto)
        const r2 = await N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: tmpAtv, apelido: 'x', config: cfgLim, passos: [{ acao: 'voar' }], antesDeAbrir: () => 'NÃO deveria rodar' })
        ok('limite (executarNaTela): passo malformado é recusado pela validação, antes do limite', r2.recusada === true && r2.texto.includes('voar') && !r2.texto.includes('NÃO deveria'), r2.texto)
        // B4 (avaliação de 30/10, QA): os três tetos são da FERRAMENTA, pela mesma porta (`antesDeAbrir`) — aqui os dois que faltavam na
        // execução: as falhas somadas da rodada e a 16ª prova. Nenhum abre navegador nem cria pasta.
        const limiteDe = (hist, tetosDaChamada) => (p) => (N.avaliarLimiteDeProvas(hist, p, tetosDaChamada).ok ? null : N.avaliarLimiteDeProvas(hist, p, tetosDaChamada).motivo)
        const r3 = await N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: tmpAtv, apelido: 'x', config: cfgLim, passos: [{ acao: 'abrir', url: 'http://127.0.0.1:9/' }, clicar('F')], antesDeAbrir: limiteDe(d, tetosComRodada) })
        ok('limite (executarNaTela, B4): 5 falhas somadas em passos diferentes → "Recusado, nada foi aberto: 5 provas falharam nesta rodada", sem pasta', r3.recusada === true && r3.texto.startsWith('Recusado, nada foi aberto: 5 provas falharam nesta rodada') && r3.texto.includes('ler_tela_no_codigo') && !existsSync(join(tmpAtv, 'provas')), r3.texto)
        const r4 = await N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: tmpAtv, apelido: 'x', config: cfgLim, passos: [{ acao: 'abrir', url: 'http://127.0.0.1:9/' }], antesDeAbrir: limiteDe(c, tetos) })
        ok('limite (executarNaTela, B4): a 16ª prova da rodada → "Recusado, nada foi aberto: 15 provas nesta rodada: feche o veredito", sem pasta', r4.recusada === true && r4.texto.startsWith('Recusado, nada foi aberto: 15 provas nesta rodada: feche o veredito') && !existsSync(join(tmpAtv, 'provas')), r4.texto)
        // Os números que a ferramenta usa na perna da QA (arquiteta.ts lê TETOS_DOS_AGENTES) são os que o texto promete: 15 / 3 / 5.
        const { TETOS_DOS_AGENTES } = await import(pathToFileURL((() => { const out = join(tmpAtv, 'descricoes.mjs'); createRequire(import.meta.url)('esbuild').buildSync({ entryPoints: ['src/main/agentes/descricoes.ts'], bundle: true, format: 'esm', platform: 'node', external: ['zod', '@anthropic-ai/claude-agent-sdk'], outfile: out, logLevel: 'error' }); return out })()).href)
        ok('limite (B4): TETOS_DOS_AGENTES diz 15 provas, 3 falhas no mesmo passo e 5 somadas — os mesmos tetos desta bateria', TETOS_DOS_AGENTES.provasDeTelaPorRodada === 15 && TETOS_DOS_AGENTES.falhasNoMesmoPassoDeTela === 3 && TETOS_DOS_AGENTES.falhasNaRodadaDeTela === 5, JSON.stringify([TETOS_DOS_AGENTES.provasDeTelaPorRodada, TETOS_DOS_AGENTES.falhasNoMesmoPassoDeTela, TETOS_DOS_AGENTES.falhasNaRodadaDeTela]))
      } finally {
        rmSync(tmpAtv, { recursive: true, force: true })
      }
    } finally {
      rmSync(atv, { recursive: true, force: true })
    }
  }

  // --- atrito 1 de 26/10: um espaço contra dois (a Arquiteta digitou "ZZ  YY" e leu "ZZ YY")
  {
    const ex = N.validarPassos([{ acao: 'conferir', texto: 'ZZ  YY', alvo: 'rotulo=Cliente', exato: true }, { acao: 'conferir', texto: 'ZZ', exato: false }])
    ok('conferir: `exato` booleano passa e fica no passo (só quando true)', ex.ok && ex.passos[0].exato === true && ex.passos[1].exato === undefined, JSON.stringify(ex))
    ok('conferir: `exato` que não é booleano é recusado dizendo o passo', recusa([{ acao: 'conferir', texto: 'a', exato: 'sim' }], 'passo 1 (conferir): `exato`'))
    const lido = N.mostrarValorDeCampo('ZZ  YY')
    ok('ler de campo: dois espaços ficam visíveis (␠␠), entre aspas, com o tamanho — e não viram um só', lido === 'valor do campo (6 caracteres): "ZZ␠␠YY"' && lido !== N.mostrarValorDeCampo('ZZ YY'), lido)
    ok('ler de campo: um espaço só continua espaço; quebra e tab saem escapados; vazio é ""', N.mostrarValorDeCampo('a b') === 'valor do campo (3 caracteres): "a b"' && N.mostrarValorDeCampo('a\nb\tc').includes('a\\nb\\tc') && N.mostrarValorDeCampo('') === 'valor do campo (0 caracteres): ""')
    ok('ler de campo: espaço nas pontas e três espaços também aparecem', N.mostrarValorDeCampo('  x   y ') === 'valor do campo (8 caracteres): "␠␠x␠␠␠y "', N.mostrarValorDeCampo('  x   y '))
    const segredo = N.mostrarValorDeCampo('cliente Zq9-segredo-do-teste ok', ['Zq9-segredo-do-teste'])
    ok('ler de campo: o segredo conhecido sai mascarado, mesmo dentro das aspas', !segredo.includes('Zq9') && segredo.includes('••••'), segredo)
    ok('ler de campo: corta no teto antes de formatar', N.mostrarValorDeCampo('x'.repeat(5000)).length < N.MAX_TEXTO_LIDO + 60 && N.mostrarValorDeCampo('x'.repeat(5000)).startsWith('valor do campo (5000 caracteres)'))
    ok('conferir de campo: o esperado também sai com os espaços repetidos marcados (para ver a diferença de um espaço)', N.entreAspasComEspacosMarcados('ZZ YY') === '"ZZ YY"' && N.entreAspasComEspacosMarcados('ZZ   YY') === '"ZZ␠␠␠YY"', N.entreAspasComEspacosMarcados('ZZ   YY'))
    // conferir comum x exato
    const c = N.textoConfere
    ok('conferir comum: não distingue um espaço de dois, nem a caixa (o comportamento de sempre)', c('Rua  das  Flores', 'rua das flores') === true && c('ZZ  YY', 'ZZ YY') === true)
    ok('conferir exato: um espaço a mais ou a menos e a caixa reprovam', c('ZZ  YY', 'ZZ YY', { exato: true }) === false && c('ZZ YY', 'ZZ  YY', { exato: true }) === false && c('Zz YY', 'ZZ YY', { exato: true }) === false && c('ZZ YY', 'ZZ YY', { exato: true }) === true)
    ok('conferir exato em texto de tela: basta aparecer, sem normalizar', c('Cliente: ZZ  YY ok', 'ZZ  YY', { exato: true, ehCampo: false }) === true && c('Cliente: ZZ YY ok', 'ZZ  YY', { exato: true, ehCampo: false }) === false)
    ok('conferir exato em campo: o valor inteiro tem de ser igual (não só conter)', c('ZZ  YY', 'ZZ  YY', { exato: true, ehCampo: true }) === true && c('ZZ  YY ', 'ZZ  YY', { exato: true, ehCampo: true }) === false && c('xZZ  YY', 'ZZ  YY', { exato: true, ehCampo: true }) === false)
  }

  // --- interpretarAlvo
  const al = (s) => N.interpretarAlvo(s)
  ok('alvo: sem prefixo é texto visível (inclusive "Entrar", que parece tag)', al('Entrar').tipo === 'texto' && al('Entrar').valor === 'Entrar' && al('Entrar').exato === false)
  ok('alvo: #id, .classe, [attr] e // são CSS; css= também', ['#a', '.b', '[data-x]', '//div'].every((s) => al(s).tipo === 'css') && al('css=div > a').valor === 'div > a')
  ok('alvo: papel=button:Salvar traz papel e nome; papel= sem nome vale', al('papel=button:Salvar').papel === 'button' && al('papel=button:Salvar').nome === 'Salvar' && al('papel=link').nome === undefined)
  ok('alvo: rotulo=, placeholder= e texto-exato= funcionam; valor vazio e papel inventado são recusados', al('rotulo=Usuário').tipo === 'rotulo' && al('placeholder=Buscar').tipo === 'placeholder' && al('texto-exato=Salvar').exato === true && !al('texto=').ok && !al('papel=banana').ok && !al('  ').ok)

  // --- hostPermitido
  const h = (u, l) => N.hostPermitido(u, l).ok
  const L1 = ['c5.rein.net.br', '*.rein.net.br', '127.0.0.1:47840/preview/abc/']
  ok('hosts: exato, subdomínio e qualquer porta passam', h('https://c5.rein.net.br/teste05/', L1) && h('https://cdn.rein.net.br:8443/x', L1) && h('http://c5.rein.net.br:81/', ['c5.rein.net.br']))
  ok('hosts: o domínio puro não casa com *.dominio, e sufixo enganoso não casa', !h('https://rein.net.br/', ['*.rein.net.br']) && !h('https://c5.rein.net.br.evil.com/', L1) && !h('https://evilrein.net.br/', ['*.rein.net.br']))
  ok('hosts: user@host não engana (o host é o de depois do @)', !h('https://c5.rein.net.br@evil.com/', L1) && !h('https://evil.com/c5.rein.net.br', L1) && !h('https://evil.com/?c5.rein.net.br', L1))
  ok('hosts: só http e https (file, data, javascript, ftp recusados)', !h('file:///etc/passwd', L1) && !h('data:text/html,x', L1) && !h('javascript:alert(1)', L1) && !h('ftp://c5.rein.net.br/', L1) && !h('c5.rein.net.br', L1))
  ok('hosts: o preview vale por host, porta e prefixo de caminho', h('http://127.0.0.1:47840/preview/abc/entrar', L1) && !h('http://127.0.0.1:47840/api/segredo', L1) && !h('http://127.0.0.1:9999/preview/abc/', L1) && !h('http://127.0.0.1/preview/abc/', L1))
  ok('hosts: lista vazia recusa tudo e a mensagem diz isso', !h('https://c5.rein.net.br/', []) && N.hostPermitido('https://a.com/', []).motivo.includes('nenhum'))

  // --- máscara
  const SEG = ['Zq9-segredo-do-teste', 'usr-teste-7']
  const m = (t) => N.mascararTexto(t, SEG)
  ok('máscara: a senha e o usuário conhecidos somem de qualquer texto', !m('login usr-teste-7 senha Zq9-segredo-do-teste ok').includes('Zq9') && !m('login usr-teste-7 senha Zq9-segredo-do-teste ok').includes('usr-teste-7'))
  ok('máscara: Authorization, Cookie, Set-Cookie e X-Sessao somem inteiros', !m('Authorization: Bearer abcdefghijklm').includes('abcdefghijklm') && !m('Cookie: sessao=abc123; outro=2').includes('abc123') && !m('set-cookie: PHPSESSID=zzz9').includes('zzz9') && !m('X-Sessao: 99887766').includes('99887766'))
  ok('máscara: Bearer solto e JWT somem', !m('enviou Bearer abcdefghijklmnop agora').includes('abcdefghijkl') && !m('t=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk').includes('eyJhbGci'))
  ok('máscara: senha/password/token em chave=valor, "chave":"valor" e query somem', !m('senha=minha123').includes('minha123') && !m('{"password":"abc999"}').includes('abc999') && !m("{'token': 'tok777'}").includes('tok777') && !m('?access_token=aaa111&x=1').includes('aaa111') && m('?access_token=aaa111&x=1').includes('x=1'))
  ok('máscara: texto comum passa intacto (inclusive rótulo "Senha" sem valor na linha)', m('Cliente: Maria Silva, Rua das Flores, 10') === 'Cliente: Maria Silva, Rua das Flores, 10' && m('Usuário\nSenha\nEntrar').includes('Entrar'))
  ok('máscara de URL: parâmetro sensível e fragmento somem, o resto fica', N.mascararUrl('https://a.com/api/x?token=segredo123&q=ok#abc').includes('q=ok') && !N.mascararUrl('https://a.com/api/x?token=segredo123&q=ok#abc').includes('segredo123') && !N.mascararUrl('https://a.com/#access=zzz').includes('zzz'))
  const mo = N.mascararObjeto({ senha: 'abc', cabecalhos: { Authorization: 'Bearer xyz12345', 'X-Sessao': '1', Accept: 'json' }, lista: [{ token: 't' }, 'senha=oi99'], vazio: '' })
  ok('máscara de objeto: valor de chave sensível vira ••••, o resto fica (e textos internos também passam)', mo.senha === '••••' && mo.cabecalhos.Authorization === '••••' && mo.cabecalhos['X-Sessao'] === '••••' && mo.cabecalhos.Accept === 'json' && mo.lista[0].token === '••••' && !mo.lista[1].includes('oi99'), JSON.stringify(mo))

  // --- rede e console
  const rede = N.resumirRede(
    [
      { metodo: 'GET', url: 'https://a.com/index.html', status: 200 },
      { metodo: 'GET', url: 'https://a.com/api/clientes?token=sss111&q=1', status: 200 },
      { metodo: 'POST', url: 'https://a.com/api/os', status: 500 },
      { metodo: 'GET', url: 'https://a.com/favicon.ico', status: 404 },
      { metodo: 'GET', url: 'https://b.com/x.js', erro: 'net::ERR_CONNECTION_REFUSED' }
    ],
    SEG
  )
  ok('rede: total, falhas (>= 400 ou erro) e chamadas /api/ contadas', rede.total === 5 && rede.falhas.length === 3 && rede.api.length === 2, JSON.stringify(rede))
  ok('rede: a URL sai mascarada e sem corpo nem cabeçalho', !JSON.stringify(rede).includes('sss111') && JSON.stringify(rede).includes('q=1'))
  const muita = N.resumirRede(Array.from({ length: 300 }, (_, i) => ({ metodo: 'GET', url: `https://a.com/api/${i}`, status: 500 })))
  ok('rede: os tetos cortam e contam o que ficou de fora', muita.falhas.length === 40 && muita.api.length === 80 && muita.cortadas.falhas === 260 && muita.cortadas.api === 220)
  const cons = N.resumirConsole([{ tipo: 'error', texto: 'falhou com token=abc123' }, { tipo: 'warning', texto: 'x' }, { tipo: 'log', texto: 'oi' }, { tipo: 'pageerror', texto: 'boom' }], SEG)
  ok('console: conta erros (inclui pageerror) e avisos, mascara o texto', cons.erros === 2 && cons.avisos === 1 && !cons.texto.includes('abc123') && cons.texto.includes('[warn] x'), cons.texto)

  // --- resumo
  const base = { geradoEm: '2026-10-25T17:30:00.000Z', pasta: '/x/provas/tela-1', ms: 4321, fotos: ['a.png'], rede, console: { erros: 1, avisos: 0 }, navegacoesBloqueadas: [] }
  const resOk = N.montarResumo({ ...base, ok: true, passos: [{ fase: 'prova', n: 1, acao: 'abrir', descricao: 'abrir https://a.com/', estado: 'ok', detalhe: 'HTTP 200', ms: 10 }, { fase: 'prova', n: 2, acao: 'ler', descricao: 'ler a tela', estado: 'ok', lido: 'Nova OS Cliente', ms: 5 }] })
  ok('resumo: passou — cabeçalho, passos, texto lido, rede, console, fotos e pasta', resOk.startsWith('Prova de tela: OK') && resOk.includes('passo 2 · ler a tela → ok') && resOk.includes('texto lido: Nova OS Cliente') && resOk.includes('3 com status >= 400') && resOk.includes('Chamadas /api/: 2') && resOk.includes('Console: 1 erro(s)') && resOk.includes('Fotos: a.png') && resOk.includes('/x/provas/tela-1'), resOk)
  const resFalha = N.montarResumo({ ...base, ok: false, bloqueio: 'captcha', passos: [{ fase: 'login', n: 2, acao: 'clicar', descricao: 'clicar em "Entrar"', estado: 'falhou', detalhe: 'CAPTCHA', ms: 1 }, { fase: 'prova', n: 1, acao: 'ler', descricao: 'ler a tela', estado: 'nao-executado', ms: 0 }] })
  ok('resumo: falhou — diz onde, o bloqueio e o que não rodou', resFalha.includes('FALHOU no login 2 (clicar)') && resFalha.includes('bloqueio: captcha') && resFalha.includes('não executado'), resFalha)

  // --- PENDENCIAS-V2 D3 (rodada 0 da REIN, 28/10): `ler a tela` devolvia o body cortado em 3.000 e a doca ficava fora; `esperar "Pendência no Ctrl-e"` falhou com a linha na foto.
  {
    ok('D3: o teto do texto lido subiu para 6.000', N.MAX_TEXTO_LIDO === 6000, String(N.MAX_TEXTO_LIDO))
    ok('D3: os seletores da camada sobreposta incluem diálogo, doca e aside (o filho e o teste usam a mesma lista)', N.SELETORES_DE_CAMADA_SOBREPOSTA.includes('[role="dialog"]') && N.SELETORES_DE_CAMADA_SOBREPOSTA.includes('.dock') && N.SELETORES_DE_CAMADA_SOBREPOSTA.includes('aside'))
    const menu = 'Início OS Clientes ' + Array.from({ length: 40 }, (_, i) => `OS ${1000 + i} Cliente ${i}`).join(' ')
    const doca = 'OS 1016  Pendência no Ctrl-e\nDoca'
    const m = N.montarTextoPorCamadas({ camada: [doca], principal: menu, resto: `${menu} ${doca} Rodapé v1.2` })
    ok('D3: montarTextoPorCamadas põe a camada sobreposta PRIMEIRO, depois o principal, depois o resto — e o resto não repete o que já entrou', m.texto.startsWith('[camada sobreposta] OS 1016 Pendência no Ctrl-e Doca\n[principal] Início OS Clientes') && m.texto.endsWith('\n[resto da tela] Rodapé v1.2') && m.texto.split('Pendência no Ctrl-e').length === 2, m.texto.slice(0, 200) + ' … ' + m.texto.slice(-80))
    ok('D3: ...a doca cabe no teto mesmo com a lista de 40 OS na frente (o corte de 6.000 nunca a alcança), e o resumo sabe quanto veio da camada', m.texto.indexOf('Pendência no Ctrl-e') < 100 && m.camadaCaracteres === 'OS 1016 Pendência no Ctrl-e Doca'.length, String(m.camadaCaracteres))
    const aninhado = N.montarTextoPorCamadas({ camada: ['Doca A B C', 'B'], principal: '', resto: 'Doca A B C fim' })
    ok('D3: nó sobreposto dentro de outro (diálogo na doca) não duplica: fica o maior; sem main não há "[principal]"', aninhado.texto === '[camada sobreposta] Doca A B C\n[resto da tela] fim' && aninhado.camadaCaracteres === 10, aninhado.texto)
    const semCamada = N.montarTextoPorCamadas({ camada: [], principal: '', resto: 'só o body' })
    ok('D3: sem camada nem main o texto é o body como sempre (sem rótulo), e camada = 0', semCamada.texto === 'só o body' && semCamada.camadaCaracteres === 0, semCamada.texto)
    // 23/12: janelas internas (iframe do mesmo site) no texto lido
    const jn = N.montarTextoPorCamadas({ camada: [], principal: 'Lista de produtos', resto: 'Lista de produtos Rodapé', janelas: [{ url: 'http://x/infoProdutoMovimento.php?idtprod=7&t=segredo', texto: 'Ficha  do produto\n Saldo 42' }, { url: 'http://x/outra.php', texto: 'Ficha do produto Saldo 42' }, { url: 'http://x/vazia.php', texto: '  ' }], naoLidas: [{ host: 'pagamento.exemplo.com', captcha: false }, { host: 'www.google.com', captcha: true }] })
    ok('janela interna: vem antes do principal, com o cabeçalho só com o caminho; a repetida e a vazia não entram', jn.texto.startsWith('[janela interna: /infoProdutoMovimento.php] Ficha do produto Saldo 42\n') && jn.texto.split('Saldo 42').length === 2 && !jn.texto.includes('segredo') && !jn.texto.includes('vazia') && jn.texto.indexOf('[principal]') > 0 && jn.janelas.join() === '/infoProdutoMovimento.php', jn.texto)
    ok('janela interna: iframe de outro site e CAPTCHA viram só uma linha cada', jn.texto.includes('[janela interna de outro site: pagamento.exemplo.com, não lida]') && jn.texto.includes('[janela interna de CAPTCHA: www.google.com, não lida]'), jn.texto)
    const longa = N.montarTextoPorCamadas({ camada: [], principal: 'PRINCIPAL-AQUI', resto: 'PRINCIPAL-AQUI', janelas: [1, 2, 3].map((i) => ({ url: `http://x/j${i}.php`, texto: `${'palavra'.repeat(1000)}${i}` })) })
    ok('janela interna: cada janela e o conjunto têm teto, e o principal continua dentro do teto de leitura', longa.texto.length < N.MAX_TEXTO_LIDO * 1.2 && longa.texto.includes('[principal] PRINCIPAL-AQUI') && longa.texto.indexOf('[principal]') <= N.MAX_TEXTO_LIDO, `${longa.texto.length} ${longa.texto.indexOf('[principal]')}`)
    ok('janela interna: caminhoDeJanelaInterna tira query e hash; about:blank fica como está', N.caminhoDeJanelaInterna('https://h.com/a/b.php?x=1#y') === '/a/b.php' && N.caminhoDeJanelaInterna('about:blank') === 'about:blank' && N.MAX_JANELAS_INTERNAS === 5 && N.MAX_NIVEIS_DE_JANELA_INTERNA === 3)
    const igual = N.montarTextoPorCamadas({ camada: [], principal: '', resto: 'só o body' })
    ok('janela interna: sem janela nenhuma, o texto é o de sempre', igual.texto === 'só o body' && igual.janelas.length === 0)
    ok('D3: normalizarParaConferir tira acento e caixa — "PENDÊNCIA NO CTRL-E" (text-transform) confere com "Pendencia no Ctrl-e"', N.normalizarParaConferir('PENDÊNCIA  NO CTRL-E') === 'pendencia no ctrl-e' && N.textoConfere('… PENDÊNCIA NO CTRL-E …', 'Pendencia no Ctrl-e') && !N.textoConfere('PENDÊNCIA NO CTRL-E', 'Pendência no Ctrl-e', { exato: true }))
    const resCamada = N.montarResumo({ ...base, ok: true, passos: [{ fase: 'prova', n: 1, acao: 'ler', descricao: 'ler a tela', estado: 'ok', lido: '[camada sobreposta] Pendência no Ctrl-e', camada: 19, ms: 5 }] })
    ok('D3: o resumo.md diz "camada sobreposta: N caracteres" no ler da tela inteira', resCamada.includes('texto lido: [camada sobreposta] Pendência no Ctrl-e') && resCamada.includes('camada sobreposta: 19 caracteres'), resCamada)
  }

  // --- PENDENCIAS-V2 D1 (rodada 0 da REIN): o login `preview` da atividade — a entrada de demonstração, sem usuário nem senha.
  {
    const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-preview-ativo-'))
    const entrada = 'http://127.0.0.1:47840/preview/pendencia-na-os/entrar?cliente=demo&codigo=demo:marcela'
    ok('D1: sem preview-ativo.json, lerPreviewAtivo é null e a decisão de login é a de sempre', N.lerPreviewAtivo(pasta) === null && N.decidirLoginDaChamada({ entrarComo: 'suporte', url: 'https://c5.rein.net.br/x', preview: null, config: null }).entrarComo === 'suporte')
    writeFileSync(join(pasta, N.ARQUIVO_PREVIEW_ATIVO), JSON.stringify({ url: 'http://127.0.0.1:47840/preview/pendencia-na-os/', entrada, login: 'preview', subidoEm: '2026-10-28T12:00:00.000Z', repositorio: 'Web' }), 'utf8')
    const p = N.lerPreviewAtivo(pasta)
    ok('D1: lerPreviewAtivo lê url, entrada (a URL de demonstração completa), login "preview", subidoEm e repositorio', p?.url === 'http://127.0.0.1:47840/preview/pendencia-na-os/' && p.entrada === entrada && p.login === 'preview' && p.repositorio === 'Web', JSON.stringify(p))
    ok('D1: hostDoPreviewAtivo é host:porta/prefixo (nunca a porta inteira da plataforma); ehUrlDoPreview casa só dentro do prefixo', N.hostDoPreviewAtivo(p) === '127.0.0.1:47840/preview/pendencia-na-os/' && N.ehUrlDoPreview(`${p.url}os?id=17`, p) && !N.ehUrlDoPreview('http://127.0.0.1:47840/outra/', p) && !N.ehUrlDoPreview('http://127.0.0.1:8080/preview/pendencia-na-os/', p))
    const login = N.loginDoPreview(p)
    ok('D1: loginDoPreview = "abrir <entrada>; esperar \'Início\'", sem segredos, com o host do preview', login.url === entrada && login.semSegredos === true && login.passos.length === 1 && login.passos[0].acao === 'esperar' && login.passos[0].alvo === 'Início' && login.entrouQuando.texto === 'Início' && login.hosts.join() === '127.0.0.1:47840/preview/pendencia-na-os/', JSON.stringify(login))
    const ficha = { hosts: ['c5.rein.net.br'], logins: { suporte: { url: 'https://c5.rein.net.br/entrar', passos: [{ acao: 'clicar', alvo: 'Entrar' }], entrouQuando: { texto: 'Sair' } } } }
    const com = N.fichaComPreview(ficha, p)
    ok('D1: fichaComPreview soma o login preview à ficha do projeto sem mexer nos outros; sem preview devolve a ficha como está', Object.keys(com.logins).join() === 'suporte,preview' && com.hosts.join() === 'c5.rein.net.br' && N.fichaComPreview(ficha, null) === ficha && Object.keys(N.fichaComPreview(null, p).logins).join() === 'preview')
    const hospedado = N.decidirLoginDaChamada({ entrarComo: 'suporte', url: `${p.url}os?id=17`, preview: p, config: ficha })
    ok('D1: entrar_como "suporte" (ficha hospedada) numa URL do preview é RECUSADO: "no preview, entre pelo login preview"', !hospedado.ok && hospedado.motivo.startsWith('no preview, entre pelo login preview') && hospedado.motivo.includes(entrada), JSON.stringify(hospedado))
    ok('D1: sem entrar_como numa URL do preview o padrão é "preview"; com entrar_como "preview" idem; fora do preview nada muda (suporte vale, e sem login fica sem)', N.decidirLoginDaChamada({ url: `${p.url}os`, preview: p, config: ficha }).entrarComo === 'preview' && N.decidirLoginDaChamada({ entrarComo: 'preview', url: `${p.url}os`, preview: p, config: ficha }).entrarComo === 'preview' && N.decidirLoginDaChamada({ entrarComo: 'suporte', url: 'https://c5.rein.net.br/os', preview: p, config: ficha }).entrarComo === 'suporte' && N.decidirLoginDaChamada({ url: 'https://c5.rein.net.br/os', preview: p, config: ficha }).entrarComo === undefined)
    ok('D1: hostsDaChamada com o login preview NÃO abre a porta 47840 inteira: só host:porta/prefixo', N.hostsDaChamada(ficha, login, []).join() === 'c5.rein.net.br,127.0.0.1:47840/preview/pendencia-na-os/', N.hostsDaChamada(ficha, login, []).join())
    const r = await N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: pasta, apelido: 'x', config: com, entrarComo: 'preview', passos: [{ acao: 'abrir', url: 'http://127.0.0.1:47840/outra-pasta/' }] })
    ok('D1: com o login preview, abrir fora do prefixo do preview é recusado antes de abrir (a porta da plataforma não é do preview)', r.recusada && r.texto.includes('não está entre os declarados'), r.texto)
    rmSync(pasta, { recursive: true, force: true })
  }

  // --- CAPTCHA: o que a página TEM (25/10, primeira prova da REIN: o reCAPTCHA invisível do login do Ctrl-e saía como "login")
  {
    const c = (srcs, globais = []) => N.classificarCaptcha({ srcs, globais })
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    ok('captcha: iframe âncora do reCAPTCHA com size=invisible → "reCAPTCHA invisível"', eq(c(['https://www.google.com/recaptcha/api2/anchor?ar=1&k=abc&size=invisible&hl=pt-BR']), ['reCAPTCHA invisível']))
    ok('captcha: reCAPTCHA v2 (api.js, com ou sem render=explicit, ou só o global) → "reCAPTCHA"', eq(c(['https://www.google.com/recaptcha/api.js']), ['reCAPTCHA']) && eq(c(['https://www.google.com/recaptcha/api.js?onload=x&render=explicit']), ['reCAPTCHA']) && eq(c([], ['grecaptcha']), ['reCAPTCHA']))
    ok('captcha: reCAPTCHA v3 (render=<chave>), inclusive Enterprise e com o iframe size=invisible → "reCAPTCHA v3"', eq(c(['https://www.google.com/recaptcha/api.js?render=6LcAbCdEf']), ['reCAPTCHA v3']) && eq(c(['https://www.google.com/recaptcha/enterprise.js?render=6LcAbC', 'https://www.google.com/recaptcha/api2/anchor?size=invisible']), ['reCAPTCHA v3']))
    ok('captcha: hCaptcha e Turnstile, por iframe, script ou global', eq(c(['https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html']), ['hCaptcha']) && eq(c([], ['hcaptcha']), ['hCaptcha']) && eq(c(['https://challenges.cloudflare.com/turnstile/v0/api.js']), ['Cloudflare Turnstile']) && eq(c([], ['turnstile']), ['Cloudflare Turnstile']))
    ok('captcha: página sem nenhum dos três → lista vazia (jquery, analytics e globais alheios não contam)', eq(c(['https://code.jquery.com/jquery.js', '/js/app.js', 'https://www.googletagmanager.com/gtm.js'], ['jQuery']), []))
    const det = N.detalheDeCaptchaNoLogin(['reCAPTCHA invisível'], ['login-apos-envio.png'])
    ok('captcha: o detalhe diz qual, que sem janela não completa, que não contorna, que repetir não adianta e a saída', ['CAPTCHA (reCAPTCHA invisível)', 'sem janela', 'não completa', 'não tenta contornar', 'não repita a chamada', 'usuário ou IP de teste sem o desafio', 'login-apos-envio.png'].every((t) => det.includes(t)), det)
  }

  // --- a conferência da ficha (entrouQuando) contra a tela. 25/10, primeira prova da REIN: a ficha conferia "Sair", que não existe
  // na tela do C7; o login tinha dado certo e saiu como falha, sem nada que dissesse que a FICHA era a errada.
  {
    const d = (q, url, texto) => N.diagnosticarEntrada(q, url, texto, ['senha-secreta-9'])
    const c7 = 'https://cdn.rein.net.br/ctrle7/inicio?codigo=ABC123-handoff'
    const a = d({ texto: 'Sair', urlContem: '/ctrle7/' }, c7, 'Início  Ordens de serviço  Clientes')
    ok('entrada: URL bate e o texto não → não entrou, ficha suspeita, e o detalhe diz URL bate / texto não apareceu / FICHA e mostra o topo da tela', a.entrou === false && a.fichaSuspeita === true && a.urlOk === true && a.textoOk === false && a.detalhe.includes('a URL bate') && a.detalhe.includes('o texto "Sair" não apareceu') && a.detalhe.includes('provavelmente abriu') && a.detalhe.includes('FICHA') && a.detalhe.includes('Início Ordens de serviço Clientes'), a.detalhe)
    ok('entrada: o detalhe não leva a query da URL (código de handoff) nem o segredo', !a.detalhe.includes('ABC123') && !a.detalhe.includes('handoff') && a.detalhe.includes('https://cdn.rein.net.br/ctrle7/inicio') && !d({ texto: 'x', urlContem: '/ctrle7/' }, c7, 'tela com senha-secreta-9 aqui').detalhe.includes('senha-secreta-9'), a.detalhe)
    const b = d({ texto: 'Início', urlContem: '/painel' }, 'https://cdn.rein.net.br/ctrle7/inicio', 'Início  Clientes')
    ok('entrada: o texto bate e a URL não → ficha suspeita, e o detalhe diz o contrário (texto apareceu, URL não contém)', b.entrou === false && b.fichaSuspeita === true && b.detalhe.includes('o texto "Início" apareceu, mas a URL não contém "/painel"') && b.detalhe.includes('FICHA'), b.detalhe)
    const c = d({ texto: 'Sair', urlContem: '/ctrle7/' }, 'https://c5.rein.net.br/teste05/index_ssl.php', 'Usuário Senha Entrar')
    ok('entrada: nenhum critério bate → falha de login de verdade, sem acusar a ficha', c.entrou === false && c.fichaSuspeita === false && c.detalhe.startsWith('depois do login não apareceu o esperado') && !c.detalhe.includes('FICHA') && c.detalhe.includes('Usuário Senha Entrar'), c.detalhe)
    const e = d({ texto: 'Sair' }, 'https://x.com/a', 'Entrar')
    ok('entrada: só um critério declarado e falhando → mensagem comum, com a URL atual para a Arquiteta julgar', e.entrou === false && e.fichaSuspeita === false && e.urlOk === null && e.detalhe.includes('URL atual: https://x.com/a'), e.detalhe)
    const f = d({ texto: 'sair', urlContem: '/ctrle7/' }, c7, 'Início   SAIR')
    ok('entrada: os dois batem (texto sem diferenciar caixa nem espaços) → entrou', f.entrou === true && f.fichaSuspeita === false)
  }

  // --- ficha do login
  const ficha = {
    hosts: ['cdn.rein.net.br'],
    logins: {
      suporte: {
        descricao: 'Ctrl-e de teste e handoff para o C7',
        url: 'https://c5.rein.net.br/teste05/index_ssl.php',
        segredos: { usuario: 'NAVEGADOR_CTRLE_USUARIO', senha: 'NAVEGADOR_CTRLE_SENHA' },
        passos: [
          { acao: 'digitar', alvo: 'css=#usuario', texto: '{{usuario}}' },
          { acao: 'digitar', alvo: 'css=#inputPassword', texto: '{{senha}}' },
          { acao: 'clicar', alvo: 'css=#loga' }
        ],
        entrouQuando: { urlContem: '/ctrle7/' },
        hosts: ['cdn.rein.net.br']
      }
    }
  }
  const cfg = N.validarConfigNavegador(ficha)
  ok('ficha: login válido passa e guarda os passos com placeholder', cfg.logins.suporte.passos.length === 3 && cfg.logins.suporte.passos[0].texto === '{{usuario}}')
  const falhaFicha = (mut, trecho) => {
    try {
      N.validarConfigNavegador(mut(JSON.parse(JSON.stringify(ficha))))
      return false
    } catch (e) {
      return String(e.message).includes(trecho)
    }
  }
  ok('ficha: sem entrouQuando, segredo com VALOR no lugar do nome, host com http:// e passo ruim são recusados', falhaFicha((f) => (delete f.logins.suporte.entrouQuando, f), 'entrouQuando') && falhaFicha((f) => ((f.logins.suporte.segredos.senha = 'minhaSenha123'), f), 'NOME de uma chave') && falhaFicha((f) => ((f.hosts = ['https://x.com']), f), 'hosts') && falhaFicha((f) => ((f.logins.suporte.passos = [{ acao: 'voar' }]), f), 'voar'))
  // --- D (30/10): roteiros de tela na ficha — a QA da REIN procurou a tela em três atividades seguidas
  {
    const roteiro = { nome: 'criar OS pela tela', para: 'abrir a Nova OS, escolher a loja e o cliente', nota: 'a loja é um <select> nativo', passos: [{ acao: 'abrir', url: 'https://cdn.rein.net.br/ctrle7/os' }, { acao: 'escolher', alvo: 'css=[data-testid=os-loja]', opcao: 'MATRIZ' }, { acao: 'clicar', alvo: 'papel=button:Criar OS' }] }
    const c = N.validarConfigNavegador({ ...JSON.parse(JSON.stringify(ficha)), roteiros: [roteiro, { nome: 'abrir OS', para: 'abrir a OS pelo id', passos: [{ acao: 'ler' }] }] })
    ok('ficha: roteiros válidos passam, com os passos normalizados (inclusive escolher) e a nota', c.roteiros?.length === 2 && c.roteiros[0].nome === 'criar OS pela tela' && c.roteiros[0].passos[1].acao === 'escolher' && c.roteiros[0].passos[1].opcao === 'MATRIZ' && c.roteiros[0].nota === 'a loja é um <select> nativo' && c.roteiros[1].nota === undefined, JSON.stringify(c.roteiros))
    ok('ficha: sem roteiros a chave não aparece (a ficha antiga continua igual)', !('roteiros' in cfg))
    const falhaRoteiro = (roteiros, trecho) => {
      try {
        N.validarConfigNavegador({ ...JSON.parse(JSON.stringify(ficha)), roteiros })
        return false
      } catch (e) {
        return String(e.message).includes(trecho)
      }
    }
    ok('ficha: roteiro com passo ruim, sem nome, sem "para", sem passos, repetido ou fora de lista é recusado dizendo qual', falhaRoteiro([{ nome: 'a', para: 'b', passos: [{ acao: 'escolher', alvo: 'x' }] }], 'roteiro "a": passo 1 (escolher): falta `opcao`') && falhaRoteiro([{ para: 'b', passos: [{ acao: 'ler' }] }], 'roteiro 1: falta "nome"') && falhaRoteiro([{ nome: 'a', passos: [{ acao: 'ler' }] }], 'falta "para"') && falhaRoteiro([{ nome: 'a', para: 'b' }], 'roteiro "a"') && falhaRoteiro([{ nome: 'a', para: 'b', passos: [{ acao: 'ler' }] }, { nome: 'A', para: 'c', passos: [{ acao: 'ler' }] }], 'repetido') && falhaRoteiro('x', 'lista') && falhaRoteiro([{ nome: 'a', para: 'b', passos: [{ acao: 'digitar', alvo: 'x', texto: '{{senha}}' }] }], '{{'))
  }
  ok('ficha: chaves do segredos.env — as declaradas, ou NAVEGADOR_<NOME>_*', N.chavesDeSegredo('suporte', cfg.logins.suporte).senha === 'NAVEGADOR_CTRLE_SENHA' && N.chavesDeSegredo('c7-teste').usuario === 'NAVEGADOR_C7_TESTE_USUARIO')
  // --- 24/12/2026: a confirmação de senha declarada no login (modal "Confirme sua senha", "Modo Manual"). A QA só a chama pelo nome.
  {
    const confManual = {
      descricao: 'Modo Manual da NF-e: o modal pede login e senha',
      passos: [
        { acao: 'digitar', alvo: '#usuarioManual', texto: '{{usuario}}' },
        { acao: 'digitar', alvo: '#senhaManual', texto: '{{senha}}' },
        { acao: 'clicar', alvo: 'Confirmar' }
      ],
      segredos: { usuario: 'NAVEGADOR_MANUAL_USUARIO', senha: 'NAVEGADOR_MANUAL_SENHA' }
    }
    const comConf = (confs) => {
      const f = JSON.parse(JSON.stringify(ficha))
      f.logins.suporte.confirmacoes = confs
      return f
    }
    const erroDaFicha = (confs) => {
      try {
        N.validarConfigNavegador(comConf(confs))
        return null
      } catch (e) {
        return String(e.message)
      }
    }
    const lida = N.validarConfigNavegador(comConf({ 'modo-manual': confManual }))
    const c1 = lida.logins.suporte.confirmacoes?.['modo-manual']
    ok('confirmação: a declaração válida é lida (descrição, 3 passos com placeholder, chaves próprias)', c1?.descricao === confManual.descricao && c1.passos.length === 3 && c1.passos[1].texto === '{{senha}}' && c1.segredos.senha === 'NAVEGADOR_MANUAL_SENHA', JSON.stringify(c1))
    ok('confirmação: sem "confirmacoes" a chave não aparece (a ficha antiga continua igual), e as chaves da confirmação caem nas do login', !('confirmacoes' in cfg.logins.suporte) && N.chavesDaConfirmacao('suporte', lida.logins.suporte, { passos: c1.passos }).senha === 'NAVEGADOR_CTRLE_SENHA' && N.chavesDaConfirmacao('suporte', lida.logins.suporte, c1).usuario === 'NAVEGADOR_MANUAL_USUARIO')
    ok('confirmação: os placeholders usados decidem as chaves exigidas (os dois, só senha, nenhum)', JSON.stringify(N.placeholdersDaConfirmacao(c1)) === '{"usuario":true,"senha":true}' && JSON.stringify(N.placeholdersDaConfirmacao({ passos: [{ acao: 'digitar', alvo: 'a', texto: '{{ senha }}' }] })) === '{"usuario":false,"senha":true}' && JSON.stringify(N.placeholdersDaConfirmacao({ passos: [{ acao: 'clicar', alvo: 'Sim' }] })) === '{"usuario":false,"senha":false}')
    ok('confirmação: as frases dos agentes trazem nome e descrição, e nada quando não há declaração', N.confirmacoesDoLoginEmFrases(lida.logins.suporte).join('|') === '"modo-manual" (Modo Manual da NF-e: o modal pede login e senha)' && N.confirmacoesDoLoginEmFrases(cfg.logins.suporte).length === 0 && N.confirmacoesDoLoginEmFrases(null).length === 0)
    const so = { passos: [{ acao: 'clicar', alvo: 'Sim' }] }
    ok('confirmação: nome ruim e nome repetido (só a caixa muda) dizem login e confirmação', /login "suporte", confirmação "a b": o nome só aceita/.test(erroDaFicha({ 'a b': so }) ?? '') && /confirmação "Modo": o nome está repetido/.test(erroDaFicha({ modo: so, Modo: so }) ?? ''), erroDaFicha({ 'a b': so }))
    ok('confirmação: ação fora das quatro (abrir, ler, foto, conferir, resposta, janela, medir, escolher e confirmar) é recusada dizendo as que valem', ['abrir', 'ler', 'foto', 'conferir', 'resposta', 'janela', 'medir', 'escolher', 'confirmar'].every((a) => /confirmação "x": passo 1 \(.*\): a confirmação só aceita as ações digitar, clicar, teclar, esperar/.test(erroDaFicha({ x: { passos: [{ acao: a }] } }) ?? '')), erroDaFicha({ x: { passos: [{ acao: 'abrir', url: 'https://a.b/' }] } }))
    ok('confirmação: {{url}} não vale, e placeholder só vale no texto do digitar (nem no alvo, nem no clicar)', /\{\{url\}\} não vale/.test(erroDaFicha({ x: { passos: [{ acao: 'digitar', alvo: '#a', texto: '{{url}}' }] } }) ?? '') && /só o "texto" de um passo digitar/.test(erroDaFicha({ x: { passos: [{ acao: 'clicar', alvo: '{{senha}}' }] } }) ?? '') && /só o "texto" de um passo digitar/.test(erroDaFicha({ x: { passos: [{ acao: 'digitar', alvo: '{{usuario}}', texto: 'a' }] } }) ?? ''), erroDaFicha({ x: { passos: [{ acao: 'digitar', alvo: '#a', texto: '{{url}}' }] } }))
    ok('confirmação: passos demais (9), lista vazia e sem passos são recusados', /9 passos; o máximo por confirmação é 8/.test(erroDaFicha({ x: { passos: Array(9).fill({ acao: 'esperar', ms: 100 }) } }) ?? '') && /vazia/.test(erroDaFicha({ x: { passos: [] } }) ?? '') && /"passos" precisa ser uma lista/.test(erroDaFicha({ x: {} }) ?? ''))
    ok('confirmação: segredos com VALOR em vez de nome de chave, campo estranho e segredos que não é objeto são recusados', /segredos\.senha precisa ser o NOME de uma chave do segredos\.env.*nunca o valor/.test(erroDaFicha({ x: { ...so, segredos: { senha: 'minhaSenha123' } } }) ?? '') && /segredos\.url não existe aqui/.test(erroDaFicha({ x: { ...so, segredos: { url: 'NAVEGADOR_X_URL' } } }) ?? '') && /"segredos" precisa ser um objeto/.test(erroDaFicha({ x: { ...so, segredos: 'NAVEGADOR_X_SENHA' } }) ?? ''))
    ok('confirmação: descrição acima de 200 caracteres e confirmação que não é objeto são recusadas', /"descricao" precisa ser um texto de até 200/.test(erroDaFicha({ x: { ...so, descricao: 'a'.repeat(201) } }) ?? '') && /precisa ser um objeto/.test(erroDaFicha({ x: 'texto' }) ?? '') && /"confirmacoes" precisa ser um objeto/.test(erroDaFicha([so]) ?? ''))
    const nove = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`c${i}`, so]))
    const oito = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`c${i}`, so]))
    ok('confirmação: no máximo 8 por login (9 é recusado, 8 passa)', /"confirmacoes" tem 9; o máximo é 8 por login/.test(erroDaFicha(nove) ?? '') && erroDaFicha(oito) === null)
    const digitaSenha = { acao: 'digitar', alvo: '#s', texto: '{{senha}}' }
    ok(
      'confirmação: depois de digitar {{senha}} tem de vir um clicar ou teclar (senha parada no campo é recusada; esperar não conta)',
      /depois do passo que digita \{\{senha\}\} tem de vir um clicar ou teclar/.test(erroDaFicha({ x: { passos: [digitaSenha] } }) ?? '') &&
        /depois do passo que digita \{\{senha\}\}/.test(erroDaFicha({ x: { passos: [{ acao: 'clicar', alvo: 'Abrir' }, digitaSenha, { acao: 'esperar', ms: 100 }] } }) ?? '') &&
        erroDaFicha({ x: { passos: [digitaSenha, { acao: 'teclar', tecla: 'Enter' }] } }) === null &&
        erroDaFicha({ x: { passos: [{ acao: 'digitar', alvo: '#u', texto: '{{usuario}}' }] } }) === null
    )
    const comConfirmarNoLogin = (() => {
      try {
        const f = comConf({ x: so })
        f.logins.suporte.passos.push({ acao: 'confirmar', nome: 'x' })
        N.validarConfigNavegador(f)
        return ''
      } catch (e) {
        return String(e.message)
      }
    })()
    ok('confirmação: `confirmar` não vale nos passos do login', comConfirmarNoLogin.includes('login "suporte": `confirmar` não vale nos passos do login'), comConfirmarNoLogin)

    // o passo `confirmar` na validação dos passos
    const cf = N.validarPassos([{ acao: 'confirmar', nome: 'modo-manual', alvo: 'x', texto: 'y' }])
    ok('confirmar: o passo passa com `nome`, entra em ACOES_DE_TELA e os outros campos são limpos', cf.ok && cf.passos[0].nome === 'modo-manual' && cf.passos[0].alvo === undefined && cf.passos[0].texto === undefined && N.ACOES_DE_TELA.includes('confirmar'), JSON.stringify(cf))
    ok('confirmar: sem nome, nome com símbolo e nome com {{ }} são recusados', recusa([{ acao: 'confirmar' }], 'passo 1 (confirmar): falta `nome`') && recusa([{ acao: 'confirmar', nome: 'a b' }], 'falta `nome`') && recusa([{ acao: 'confirmar', nome: '{{senha}}' }], '{{'))
    ok('confirmar: o agente continua sem {{...}} nos passos, e a recusa agora cita `confirmar` como o caminho', recusa([{ acao: 'digitar', alvo: '#s', texto: '{{senha}}' }], '`confirmar`') && !N.validarPassos([{ acao: 'digitar', alvo: '#s', texto: '{{senha}}' }]).ok)

    // a chamada: login, nome declarado e no máximo 3
    const fichaC = N.validarConfigNavegador(comConf({ 'modo-manual': confManual, 'sem-descricao': so }))
    const chamada = (passos, entrarComo, opcoes) => N.validarChamadaDeTela({ passos, entrarComo, config: fichaC, urlInicial: 'https://cdn.rein.net.br/ctrle7/' }, opcoes)
    const ver = chamada([{ acao: 'confirmar', nome: 'modo-manual' }], 'suporte')
    ok('chamada: confirmar declarada, com login, passa', ver.ok === true && ver.login?.confirmacoes?.['modo-manual'] !== undefined, JSON.stringify(ver))
    const semLogin = chamada([{ acao: 'confirmar', nome: 'modo-manual' }], undefined)
    ok('chamada: confirmar sem login é recusada com a frase do que há, sem sugerir digitar a senha', semLogin.ok === false && semLogin.motivo.includes('só vale numa chamada com login') && semLogin.motivo.includes('vai para o dono') && !/digite/i.test(semLogin.motivo), semLogin.motivo)
    const naoDeclarada = chamada([{ acao: 'confirmar', nome: 'outra' }], 'suporte')
    ok('chamada: nome não declarado lista as declaradas (nome e descrição)', naoDeclarada.ok === false && naoDeclarada.motivo.includes('não declara a confirmação "outra"') && naoDeclarada.motivo.includes('"modo-manual" (Modo Manual da NF-e: o modal pede login e senha)') && naoDeclarada.motivo.includes('"sem-descricao"'), naoDeclarada.motivo)
    const nenhuma = N.validarChamadaDeTela({ passos: [{ acao: 'confirmar', nome: 'modo-manual' }], entrarComo: 'suporte', config: N.validarConfigNavegador(ficha), urlInicial: 'https://cdn.rein.net.br/ctrle7/' })
    ok('chamada: login sem nenhuma declarada diz quem declara (o dono, em navegador.json → logins.<login>.confirmacoes) e que a prova vai para ele', nenhuma.ok === false && nenhuma.motivo.includes('não declara nenhuma confirmação') && nenhuma.motivo.includes('o dono') && nenhuma.motivo.includes('logins.suporte.confirmacoes') && !/digite/i.test(nenhuma.motivo), nenhuma.motivo)
    const quatro = chamada(Array(4).fill({ acao: 'confirmar', nome: 'modo-manual' }), 'suporte')
    ok('chamada: no máximo 3 confirmar (4 é recusado, 3 passa)', quatro.ok === false && quatro.motivo.includes('4 passos `confirmar`; o máximo por chamada é 3') && chamada(Array(3).fill({ acao: 'confirmar', nome: 'modo-manual' }), 'suporte').ok === true, quatro.motivo)
    const naInstancia = N.validarChamadaDeTela({ passos: [{ acao: 'confirmar', nome: 'x' }], entrarComo: 'suporte', config: null, urlInicial: 'https://cdn.rein.net.br/ctrle7/' }, { semFicha: true })
    ok('chamada na instância (sem ficha): confere só que há login; o nome quem decide é a VPS', naInstancia.ok === true && N.validarChamadaDeTela({ passos: [{ acao: 'confirmar', nome: 'x' }], config: null, urlInicial: 'https://cdn.rein.net.br/ctrle7/' }, { semFicha: true }).ok === false)
    // o caminho da VPS: o roteador revalida com a ficha DELA e monta a entrada do filho, com a confirmação dentro do login
    const prep = N.prepararTelaPedidaPelaVps({ entrar_como: 'suporte', passos: [{ acao: 'confirmar', nome: 'modo-manual' }], url_inicial: 'https://cdn.rein.net.br/ctrle7/' }, fichaC, { apelido: 'x', pasta: '/tmp/p', slug: 'a' })
    ok('VPS: o pedido com `confirmar` passa, e a entrada do filho leva a confirmação declarada (só nomes de chave, sem valor)', prep.ok === true && prep.entrada.login.confirmacoes['modo-manual'].segredos.senha === 'NAVEGADOR_MANUAL_SENHA' && prep.entrada.passos.some((x) => x.acao === 'confirmar'), JSON.stringify(prep).slice(0, 400))
    const prepRuim = N.prepararTelaPedidaPelaVps({ entrar_como: 'suporte', passos: [{ acao: 'confirmar', nome: 'outra' }], url_inicial: 'https://cdn.rein.net.br/ctrle7/' }, fichaC, { apelido: 'x', pasta: '/tmp/p', slug: 'a' })
    ok('VPS: nome que a ficha da VPS não declara é recusado antes de abrir o navegador', prepRuim.ok === false && prepRuim.motivo.includes('não declara a confirmação "outra"'), JSON.stringify(prepRuim))
  }
  ok('segredos.env: lê aspas simples do shell, aspas duplas e sem aspas; ignora lixo', JSON.stringify(N.lerSegredosEnv("A_B='x y'\nC=\"d\"\nE=f\n# nada\nminuscula=1\nG='it'\\''s'")) === JSON.stringify({ A_B: 'x y', C: 'd', E: 'f', G: "it's" }))
  ok('placeholders: troca os três e deixa o desconhecido', N.substituirPlaceholders('{{usuario}}/{{ senha }}/{{url}}/{{x}}', { usuario: 'u', senha: 's', url: 'h' }) === 'u/s/h/{{x}}')
  const hostsDaChamada = N.hostsDaChamada(cfg, cfg.logins.suporte, ['127.0.0.1:1/preview/a/', 'C5.rein.net.br'])
  ok('hostsDaChamada: ficha + login + host da URL do login + extras, sem repetir', JSON.stringify(hostsDaChamada) === JSON.stringify(['cdn.rein.net.br', 'c5.rein.net.br', '127.0.0.1:1/preview/a/']), JSON.stringify(hostsDaChamada))

  // --- ficha em disco
  {
    const proj = mkdtempSync(join(tmpdir(), 'mikoshi-nav-proj-'))
    try {
      ok('ficha em disco: ausente é null', N.lerConfigNavegador(proj) === null)
      mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
      writeFileSync(join(proj, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify(ficha))
      ok('ficha em disco: lê de docs/.IA/environment/navegador.json', N.lerConfigNavegador(proj)?.logins.suporte !== undefined)
      writeFileSync(join(proj, 'docs', '.IA', 'environment', 'navegador.json'), '{ não é json')
      let msg = ''
      try {
        N.lerConfigNavegador(proj)
      } catch (e) {
        msg = e.message
      }
      ok('ficha em disco: JSON torto falha dizendo o arquivo', msg.includes('navegador.json') && msg.includes('JSON'), msg)
    } finally {
      rmSync(proj, { recursive: true, force: true })
    }
  }

  // --- pasta, hora e bloco do review
  ok('carimbo: AAAAMMDD-HHMMSS no horário de São Paulo (17:30Z = 14:30)', N.carimboDaPasta(new Date('2026-10-25T17:30:12Z')) === '20261025-143012' && N.horaCurta(new Date('2026-10-25T17:30:12Z')) === '14:30')
  {
    const ativ = mkdtempSync(join(tmpdir(), 'mikoshi-nav-ativ-'))
    try {
      const d = new Date('2026-10-25T17:30:12Z')
      const p1 = N.criarPastaDeTela(ativ, d)
      const p2 = N.criarPastaDeTela(ativ, d)
      ok('pasta: provas/tela-<carimbo>, e a segunda no mesmo segundo ganha -2', p1.endsWith('provas/tela-20261025-143012'.replace('/', p1.includes('\\') ? '\\' : '/')) && p2.endsWith('-2') && existsSync(p1) && existsSync(p2), `${p1} ${p2}`)
      writeFileSync(join(p1, 'resultado.json'), JSON.stringify({ ok: false, geradoEm: d.toISOString() }))
      writeFileSync(join(p1, 'resumo.md'), 'Prova de tela: FALHOU no passo 3\n')
      const bloco = N.blocoDeProvasDeTela(ativ, ['provas/tela-20261025-143012', 'provas/tela-20261025-143012-2', '../fora', 'provas', 'provas/tela-x/../../..', join(ativ, 'provas', 'tela-20261025-143012')])
      ok('review: a prova entra com a hora e o resumo; FALHOU é dito', bloco.includes('medido pela Arquiteta às 14:30 — FALHOU') && bloco.includes('Prova de tela: FALHOU no passo 3') && bloco.includes('Prova que FALHOU é achado'), bloco)
      ok('review: pasta sem resultado, fora de provas/ ou que não é tela-* é recusada ou marcada, nunca lida', bloco.includes('sem `resultado.json`') && bloco.includes('`../fora` — recusada') && bloco.includes('`provas` — recusada') && bloco.includes('`provas/tela-x/../../..` — recusada'), bloco)
      ok('review: caminho absoluto dentro de provas/tela-* também vale', (bloco.match(/medido pela Arquiteta/g) ?? []).length === 2, bloco)
    } finally {
      rmSync(ativ, { recursive: true, force: true })
    }
  }

  // --- executarNaTela: o que é recusado antes de abrir navegador (nada de pasta criada)
  {
    const ativ = mkdtempSync(join(tmpdir(), 'mikoshi-nav-ativ-'))
    try {
      const chamar = (extra) => N.executarNaTela({ navegadorMjs: '/nao/existe.mjs', pastaDaAtividade: ativ, apelido: 'x', config: { hosts: ['c5.rein.net.br'], logins: cfg.logins }, ...extra })
      const r1 = await chamar({ passos: [{ acao: 'voar' }], urlInicial: 'https://c5.rein.net.br/' })
      const r2 = await chamar({ urlInicial: 'https://evil.com/' })
      const r3 = await chamar({ passos: [{ acao: 'abrir', url: 'https://c5.rein.net.br/' }, { acao: 'abrir', url: 'file:///etc/passwd' }] })
      const r4 = await chamar({ entrarComo: 'nao-existe', passos: [{ acao: 'ler' }] })
      const r5 = await chamar({ passos: [{ acao: 'ler' }] })
      const r6 = await chamar({ config: null, urlInicial: 'https://c5.rein.net.br/' })
      const r7 = await chamar({})
      ok('executarNaTela recusa: passo ruim, host fora da lista, file:, login inexistente, 1º passo sem abrir, sem hosts, sem nada', [r1, r2, r3, r4, r5, r6, r7].every((r) => r.ok === false && r.recusada === true && r.texto.startsWith('Recusado, nada foi aberto')) && r2.texto.includes('evil.com') && r3.texto.includes('passo 2 (abrir)') && r4.texto.includes('suporte') && r5.texto.includes('primeiro passo') && r6.texto.includes('nenhum host') && r7.texto.includes('informe'), [r1, r2, r3, r4, r5, r6, r7].map((r) => r.texto).join('\n'))
      ok('executarNaTela recusada não cria a pasta da prova', !existsSync(join(ativ, 'provas')))
      // Dez/2026: produção. A ficha de ambientes liga o endereço a um ambiente de produção (mesma regra do `dados_de_teste`); a prova de tela não o abre.
      const proj = mkdtempSync(join(tmpdir(), 'mikoshi-nav-proj-'))
      try {
        mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
        writeFileSync(join(proj, 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ producao: { host: 'v', pasta: '/x', branchBase: 'master', url: 'https://c5.rein.net.br/ctrle7' }, homologacao: { host: 'v', pasta: '/x', branchBase: 'master', url: 'https://hml.rein.net.br/' } }))
        const p1 = await chamar({ pastaDoProjeto: proj, urlInicial: 'https://c5.rein.net.br/ctrle7/os' })
        const p2 = await chamar({ pastaDoProjeto: proj, config: { hosts: ['c5.rein.net.br', 'hml.rein.net.br'], logins: cfg.logins }, urlInicial: 'https://c5.rein.net.br/ctrle7/os' })
        const p3 = await chamar({ pastaDoProjeto: proj, config: { hosts: ['c5.rein.net.br', 'hml.rein.net.br'], logins: cfg.logins }, urlInicial: 'https://c5.rein.net.br/ctrle7hml/os' })
        ok('executarNaTela: endereço que a ficha liga a produção é recusado (com ou sem o host na ficha de QA), com a frase', [p1, p2].every((r) => r.recusada === true && r.texto.includes('este endereço é do ambiente de produção (producao): a prova de tela não abre produção')), `${p1.texto} | ${p2.texto}`)
        ok('...e o vizinho de prefixo (ctrle7hml) segue sem a frase de produção (a recusa que vier é o filho que não existe)', !String(p3.texto).includes('produção'), p3.texto)
        const hostsHml = N.decidirHostsDaChamada([{ acao: 'abrir', url: 'https://hml.rein.net.br/os' }], null, { hosts: ['hml.rein.net.br'], logins: {} }, [], N.enderecosDeProducaoDaFicha(proj))
        ok('decidirHostsDaChamada: o host de homologação passa com a ficha de produção carregada', hostsHml.ok === true, JSON.stringify(hostsHml))
        const semLigacao = N.decidirHostsDaChamada([{ acao: 'abrir', url: 'https://c5.rein.net.br/ctrle7/os' }], null, { hosts: ['c5.rein.net.br'], logins: {} }, [], [])
        ok('decidirHostsDaChamada: sem a ligação da ficha (lista vazia) segue como sempre', semLigacao.ok === true, JSON.stringify(semLigacao))
      } finally {
        rmSync(proj, { recursive: true, force: true })
      }
    } finally {
      rmSync(ativ, { recursive: true, force: true })
    }
  }

  // --- o arquivo que a tela baixa (14/12, DANFE da 22577): a parte pura
  {
    const bytes = (t) => Buffer.from(t, 'latin1')
    ok('arquivo: o tipo vem do conteúdo — PDF, PDF com lixo antes, zip, XML com BOM, texto e binário', [N.tipoDoArquivo(PDF_DE_TESTE()), N.tipoDoArquivo(bytes('lixo\n%PDF-1.4 x')), N.tipoDoArquivo(zipDeTeste([{ nome: 'a.txt', dados: bytes('oi') }])), N.tipoDoArquivo(Buffer.from('\ufeff<?xml version="1.0"?><a/>', 'utf8')), N.tipoDoArquivo(bytes('col1;col2\n1;2\n')), N.tipoDoArquivo(Buffer.from([1, 2, 0, 3]))].join() === 'pdf,pdf,zip,xml,texto,binario')
    ok('arquivo: extensão não engana — "nota.pdf" com texto dentro é texto', N.tipoDoArquivo(bytes('isto não é um pdf')) === 'texto')
    ok('arquivo: texto em UTF-8 e em ISO-8859-1 saem com acento', N.decodificarTexto(Buffer.from('descrição', 'utf8')) === 'descrição' && N.decodificarTexto(Buffer.from('descrição', 'latin1')) === 'descrição')
    const nomes = [['../../etc/passwd', '01-passwd'], ['_.._etc_lote danfes.zip', '01-etc_lote-danfes.zip'], ['relatório de vendas.csv', '01-relatorio-de-vendas.csv'], ['', '01-arquivo'], ['.htaccess', '01-htaccess'], ['C:\\Users\\x\\DANFE 303.pdf', '01-DANFE-303.pdf'], ['..', '01-arquivo']]
    ok('arquivo: o nome gravado não sobe de pasta, não fica oculto e perde acento e espaço', nomes.every(([de, para]) => N.nomeSeguroDeArquivo(de, 1) === para), nomes.map(([de]) => N.nomeSeguroDeArquivo(de, 1)).join(' | '))
    ok('arquivo: nome enorme é cortado e guarda a extensão', N.nomeSeguroDeArquivo(`${'a'.repeat(300)}.pdf`, 12).length <= 80 && N.nomeSeguroDeArquivo(`${'a'.repeat(300)}.pdf`, 12).endsWith('.pdf') && N.nomeSeguroDeArquivo('x.pdf', 12).startsWith('12-'))
    const paginas = N.paginasDoPdf('A                         B\n\n\n\nC   \n\fpágina dois\n\f')
    ok('PDF: páginas separadas, colunas com três espaços, sem linha em branco repetida nem espaço no fim', paginas.length === 2 && paginas[0] === 'A   B\n\nC' && paginas[1] === 'página dois', JSON.stringify(paginas))
    const xml = N.formatarXml(XML_DE_TESTE)
    ok('XML: uma tag por linha, folha numa linha só, e valor longo vira o tamanho', /\n\s+<vNF>654\.58<\/vNF>\n/.test(xml) && xml.includes('<X509Certificate>…(900 caracteres)</X509Certificate>') && xml.split('\n').length > 10, xml)

    // zip
    const grande = Buffer.alloc(3 * 1024 * 1024, 0x41)
    const zip = zipDeTeste([
      { nome: 'danfe-303.pdf', dados: PDF_DE_TESTE() },
      { nome: '../../fora/nota.xml', dados: bytes(XML_DE_TESTE), metodo: 0 },
      { nome: 'pasta/', dados: Buffer.alloc(0), metodo: 0 },
      { nome: 'segredo.txt', dados: bytes('x'), flags: 1 },
      { nome: 'bomba.txt', dados: grande, declarado: 10 }
    ])
    const idx = N.entradasDoZip(zip)
    ok('zip: a lista vem do índice, com o nome como está e a pasta marcada', idx.ok && idx.total === 5 && idx.entradas.map((e) => e.nome).join() === 'danfe-303.pdf,../../fora/nota.xml,pasta/,segredo.txt,bomba.txt' && idx.entradas[2].pasta === true, JSON.stringify(idx))
    const ex = (i, teto) => N.extrairDoZip(zip, idx.entradas[i], teto)
    ok('zip: extrai compactado e guardado sem compactar, na memória', ex(0).ok && N.tipoDoArquivo(ex(0).dados) === 'pdf' && ex(1).ok && ex(1).dados.toString('latin1') === XML_DE_TESTE)
    ok('zip: arquivo com senha não é aberto', ex(3).ok === false && /senha/.test(ex(3).motivo), JSON.stringify(ex(3)))
    ok('zip: tamanho declarado menor que o real é cortado na descompactação (bomba)', ex(4, 1024 * 1024).ok === false && /grande demais/.test(ex(4, 1024 * 1024).motivo), JSON.stringify(ex(4, 1024 * 1024)))
    ok('zip: arquivo cortado e zip64 são recusados com o motivo', N.entradasDoZip(zip.subarray(0, zip.length - 30)).ok === false && N.entradasDoZip(bytes('PK\u0003\u0004 nada')).ok === false)

    // o documento e os passos ler / conferir / foto
    const p1 = 'DANFE   FOLHA 1/2\n3 - REGIME NORMAL\nDESCRIÇÃO DO PRODUTO / SERVIÇO   VLR TOTAL\nP001 - Produto 001   21,82'
    const p2 = 'DANFE   FOLHA 2/2\n3 - REGIME NORMAL\nDESCRIÇÃO DO PRODUTO / SERVIÇO   VLR TOTAL\nVALOR TOTAL\nDA NOTA 654,58'
    const pdf = { nome: 'DANFE 303.pdf', tipo: 'pdf', bytes: 52000, paginas: [p1, p2], totalDePaginas: 2, fotos: ['arquivo-01-p1.png', 'arquivo-01-p2.png'] }
    const docPdf = { arquivo: 'arquivos/01-DANFE-303.pdf', nome: 'DANFE 303.pdf', tipo: 'pdf', bytes: 52000, partes: [pdf] }
    const tudo = N.lerDoDocumento(docPdf)
    ok('ler o PDF: cabeçalho, as duas páginas inteiras e as linhas preservadas', tudo.ok && tudo.lido.startsWith('[DANFE 303.pdf · PDF · 2 página(s)]\n=== página 1 de 2 ===\nDANFE   FOLHA 1/2\n') && tudo.lido.includes('=== página 2 de 2 ===') && tudo.detalhe.includes('2 de 2 página(s)'), JSON.stringify(tudo))
    const curto = N.lerDoDocumento(docPdf, {}, 200)
    ok('ler o PDF sem caber: só páginas INTEIRAS, e diz como ler a que faltou', curto.ok && curto.lido.includes('=== página 1 de 2 ===') && !curto.lido.includes('=== página 2 de 2') && curto.lido.includes('`pagina: 2`'), JSON.stringify(curto))
    const so2 = N.lerDoDocumento(docPdf, { pagina: 2 })
    ok('ler pagina: 2 traz só ela', so2.ok && so2.lido.includes('FOLHA 2/2') && !so2.lido.includes('FOLHA 1/2'), JSON.stringify(so2))
    ok('ler página que não existe diz quantas o PDF tem', N.lerDoDocumento(docPdf, { pagina: 3 }).ok === false && N.lerDoDocumento(docPdf, { pagina: 3 }).motivo.includes('tem 2 página(s); não há página 3'))
    const trecho = N.lerDoDocumento(docPdf, { alvo: 'regime  NORMAL' })
    ok('ler com alvo: o trecho em volta, sem diferenciar caixa nem espaço, com a página', trecho.ok && trecho.lido.includes('--- página 1, linha 1 a') && trecho.detalhe.includes('2 ocorrência(s)'), JSON.stringify(trecho))
    ok('ler com alvo que não existe falha dizendo onde procurou', N.lerDoDocumento(docPdf, { alvo: 'REGIME ESPECIAL' }).ok === false && N.lerDoDocumento(docPdf, { alvo: 'REGIME ESPECIAL', pagina: 2 }).motivo.includes('página 2'))
    const semTexto = N.lerDoDocumento({ ...docPdf, partes: [{ ...pdf, paginas: ['', ''] }] })
    ok('PDF só de imagem: diz que não tem texto e aponta as fotos', semTexto.ok && semTexto.lido.includes('não tem texto') && semTexto.lido.includes('arquivo-01-p1.png'), JSON.stringify(semTexto))
    const confere = (texto, pedido) => N.documentoConfere(docPdf, texto, pedido)
    ok('conferir no PDF: acha sem caixa e sem espaço, e texto que quebrou de linha', confere('descrição do produto / serviço').confere === true && confere('VALOR TOTAL DA NOTA 654,58').confere === true && confere('REGIME ESPECIAL').confere === false)
    ok('conferir com pagina olha só a página; com exato, espaço e caixa contam', confere('FOLHA 2/2', { pagina: 1 }).confere === false && confere('FOLHA 2/2', { pagina: 2 }).confere === true && confere('danfe   folha 1/2', { exato: true }).confere === false && confere('DANFE   FOLHA 1/2', { exato: true }).confere === true)
    ok('conferir diz onde procurou', confere('x', { pagina: 2 }).onde === '"DANFE 303.pdf", página 2', JSON.stringify(confere('x', { pagina: 2 })))
    ok('foto do PDF: a da página pedida (a 1ª sem pedido); página que não existe é recusada', N.fotoDoDocumento(docPdf).foto === 'arquivo-01-p1.png' && N.fotoDoDocumento(docPdf, { pagina: 2 }).foto === 'arquivo-01-p2.png' && N.fotoDoDocumento(docPdf, { pagina: 5 }).ok === false)
    ok('descrição do PDF baixado: o que veio, onde ficou, as fotos e como ler', /veio um ARQUIVO.*"DANFE 303\.pdf" \(PDF, 2 página\(s\), 51 KB\), salvo em arquivos\/01-DANFE-303\.pdf\. Foto das páginas: arquivo-01-p1\.png, arquivo-01-p2\.png\..*`pagina: N`/s.test(N.descreverDocumento(docPdf)), N.descreverDocumento(docPdf))

    const parteXml = { nome: 'nota.xml', tipo: 'xml', bytes: 1200, texto: xml }
    const docXml = { arquivo: 'arquivos/02-nota.xml', nome: 'nota.xml', tipo: 'xml', bytes: 1200, partes: [parteXml] }
    ok('XML: ler com alvo chega ao bloco de totais; `pagina` é recusada; foto não falha', N.lerDoDocumento(docXml, { alvo: '<total>' }).lido.includes('<vNFTot>670.12</vNFTot>') && N.lerDoDocumento(docXml, { pagina: 1 }).ok === false && N.fotoDoDocumento(docXml).ok === true && N.fotoDoDocumento(docXml).foto === null)
    ok('XML: ler cortado diz o tamanho e como chegar ao resto', N.lerDoDocumento(docXml, {}, 120).lido.includes('cortado em 120 de'), N.lerDoDocumento(docXml, {}, 120).lido)
    const semLeitor = { arquivo: 'arquivos/03-x.pdf', nome: 'x.pdf', tipo: 'pdf', bytes: 10, partes: [{ nome: 'x.pdf', tipo: 'pdf', bytes: 10, naoLido: 'esta máquina não tem o leitor de PDF' }] }
    ok('PDF não lido (sem leitor): ler e conferir falham com o motivo, e a descrição o diz', N.lerDoDocumento(semLeitor).ok === false && N.lerDoDocumento(semLeitor).motivo.includes('não tem o leitor') && N.documentoConfere(semLeitor, 'x').ok === false && N.descreverDocumento(semLeitor).includes('NÃO LIDO'))

    const docZip = { arquivo: 'arquivos/04-lote.zip', nome: 'lote.zip', tipo: 'zip', bytes: 90000, totalDeEntradas: 4, entradas: [], partes: [pdf, { ...pdf, nome: 'DANFE 304.pdf', paginas: ['OUTRA NOTA 304'], totalDePaginas: 1, fotos: [] }, parteXml, { nome: 'logo.png', tipo: 'binario', bytes: 9, naoLido: 'tipo de arquivo que não sei ler' }] }
    const lista = N.lerDoDocumento(docZip)
    ok('zip: ler lista o que há dentro (com o não lido) e começa pelo primeiro', lista.ok && lista.lido.startsWith('[lote.zip · zip · 4 arquivo(s)]\n- "DANFE 303.pdf" (PDF, 2 página(s)') && lista.lido.includes('- "logo.png" (binário, 9 B) — NÃO LIDO') && lista.lido.includes('=== página 1 de 2 ==='), JSON.stringify(lista))
    ok('zip: `arquivo` escolhe por pedaço do nome; ambíguo e inexistente dizem os nomes', N.lerDoDocumento(docZip, { arquivo: '304' }).lido.includes('OUTRA NOTA 304') && N.lerDoDocumento(docZip, { arquivo: 'danfe' }).motivo.includes('casa com 2 arquivos') && N.lerDoDocumento(docZip, { arquivo: 'nada' }).motivo.includes('DANFE 303.pdf'))
    ok('zip: conferir sem `arquivo` procura em todos os lidos; com `arquivo`, só nele', N.documentoConfere(docZip, 'OUTRA NOTA 304').confere === true && N.documentoConfere(docZip, '<vNFTot>670.12</vNFTot>').confere === true && N.documentoConfere(docZip, 'OUTRA NOTA 304', { arquivo: '303' }).confere === false)
    ok('`arquivo` fora de zip é recusado', N.lerDoDocumento(docPdf, { arquivo: 'x' }).ok === false && N.lerDoDocumento(docPdf, { arquivo: 'x' }).motivo.includes('de dentro de um zip'))

    // os passos e o resumo
    const comArquivo = N.validarPassos([{ acao: 'abrir', url: 'https://x.com/danfe.pdf' }, { acao: 'ler', pagina: 2 }, { acao: 'ler', alvo: 'TOTAL', arquivo: ' nota.xml ' }, { acao: 'conferir', texto: 'REGIME', pagina: 2 }, { acao: 'foto', nome: 'p2', pagina: 2 }, { acao: 'esperar', alvo: 'DANFE', pagina: 1 }])
    ok('passos: `pagina` e `arquivo` passam em ler, conferir, foto e esperar', comArquivo.ok && comArquivo.passos[1].pagina === 2 && comArquivo.passos[2].arquivo === 'nota.xml' && comArquivo.passos[3].pagina === 2 && comArquivo.passos[4].pagina === 2 && comArquivo.passos[5].pagina === 1, JSON.stringify(comArquivo))
    ok('passos: `pagina` zero, quebrada ou texto e `arquivo` vazio são recusados; em `clicar` são ignorados', [0, 1.5, '2'].every((x) => N.validarPassos([{ acao: 'ler', pagina: x }]).ok === false) && N.validarPassos([{ acao: 'conferir', texto: 'a', arquivo: '  ' }]).ok === false && N.validarPassos([{ acao: 'clicar', alvo: 'x', pagina: 2 }]).passos[0].pagina === undefined)
    ok('a chave do passo muda com a página e fica igual à de sempre sem ela', N.chaveDoPassoDeTela({ acao: 'ler', pagina: 2 }) !== N.chaveDoPassoDeTela({ acao: 'ler', pagina: 3 }) && N.chaveDoPassoDeTela({ acao: 'ler' }) === 'ler|' && N.chaveDoPassoDeTela({ acao: 'conferir', texto: 'a' }) === 'conferir||a')
    const resumoDoc = N.montarResumo({ ok: true, geradoEm: '', pasta: 'provas/tela-x', ms: 900, passos: [{ fase: 'prova', n: 1, acao: 'ler', descricao: 'ler a tela', estado: 'ok', ms: 1, lido: 'A   B\nC   D', emLinhas: true }, { fase: 'prova', n: 2, acao: 'ler', descricao: 'ler a tela', estado: 'ok', ms: 1, lido: 'A   B\nC   D' }], fotos: [], arquivos: ['arquivos/01-x.pdf (PDF, 2 página(s), 51 KB)'], rede: { total: 0, falhas: [], api: [], cortadas: { falhas: 0, api: 0 } }, console: { erros: 0, avisos: 0 }, navegacoesBloqueadas: [] })
    ok('resumo: o texto do arquivo fica em linhas, o da tela continua numa só, e os arquivos são listados', resumoDoc.includes('    texto do arquivo:\n    | A   B\n    | C   D') && resumoDoc.includes('    texto lido: A B C D') && resumoDoc.includes('Arquivos baixados: arquivos/01-x.pdf (PDF, 2 página(s), 51 KB)'), resumoDoc)
  }

  // --- a execução real, na VPS
  if (!SEM_VPS) {
    const dirRemoto = `/tmp/mikoshi-teste-navegador-${process.pid}-${Date.now().toString(36)}`
    const ssh = (cmd, input) => spawnSync('ssh', ['mikoshi', cmd], { input, encoding: input ? undefined : 'utf8', maxBuffer: 64 * 1024 * 1024 })
    try {
      const tar = spawnSync('tar', ['cf', '-', '-C', 'ponte', 'navegador.mjs', 'navegador.bundle.mjs', 'arquivo-baixado.mjs', '-C', '../scripts', 'testar-navegador.mjs', 'conferir-ficha-navegador.mjs'], { maxBuffer: 64 * 1024 * 1024 })
      if (tar.status !== 0) throw new Error(`tar falhou: ${tar.stderr}`)
      const envio = ssh(`mkdir -p ${dirRemoto} && tar xf - -C ${dirRemoto} && ln -s /home/jean/mikoshi-ponte/node_modules ${dirRemoto}/node_modules`, tar.stdout)
      if (envio.status !== 0) throw new Error(`não consegui copiar para a VPS: ${envio.stderr}`)
      const r = spawnSync('ssh', ['mikoshi', `cd ${dirRemoto} && NAVEGADOR_DIR=. NAVEGADOR_ESPERA_DO_PASSO_MS=3000 NAVEGADOR_ESPERA_DA_ENTRADA_MS=4000 timeout 420 node testar-navegador.mjs --na-vps`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 450_000 })
      process.stdout.write(r.stdout ?? '')
      if (r.stderr) process.stderr.write(r.stderr)
      const linhas = (r.stdout ?? '').split('\n')
      total += linhas.filter((l) => /^(OK|FALHOU) /.test(l)).length
      falhas += linhas.filter((l) => /^FALHOU /.test(l)).length
      ok('execução real na VPS terminou com sucesso (saída 0)', r.status === 0, `saída ${r.status}`)
    } catch (e) {
      ok('execução real na VPS', false, String(e.message ?? e))
    } finally {
      // Só apaga o que é nosso: o nome tem de começar pelo prefixo do teste.
      if (dirRemoto.startsWith('/tmp/mikoshi-teste-navegador-')) ssh(`rm -rf ${dirRemoto}`)
      const sobra = ssh(`ls -d ${dirRemoto} 2>/dev/null | wc -l`)
      ok('a pasta temporária da VPS foi apagada', String(sobra.stdout).trim() === '0', String(sobra.stdout))
    }
  }
  console.log(`\n${total - falhas}/${total} passaram${falhas ? `, ${falhas} FALHARAM` : ''}`)
  process.exit(falhas ? 1 : 0)
}

// ================================================================================================ NA VPS
const PW = createRequire(import.meta.url)('playwright')
const { executarTela } = await import(pathToFileURL(join(DIR, 'navegador.mjs')).href)

const SENHA = 'Zq9-segredo-do-teste'
const USUARIO = 'usr-teste-7'

const HOME = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Painel de teste</title></head><body>
<h1>Nova OS</h1>
<label for="busca">Buscar cliente</label><input id="busca" autocomplete="off">
<ul id="sugestoes"></ul><div id="endereco"></div>
<button id="salvar">Salvar</button><div id="status"></div>
<a href="/popup">Ir para o popup</a>
<script>
const clientes=[{n:'Maria Silva',e:'Rua das Flores, 10'},{n:'João Silveira',e:'Av. Central, 200'},{n:'Pedro Souza',e:'Rua B, 3'}]
const busca=document.getElementById('busca'),sug=document.getElementById('sugestoes'),end=document.getElementById('endereco'),st=document.getElementById('status')
busca.addEventListener('keyup',()=>{const q=busca.value.toLowerCase();sug.innerHTML='';if(q.length<2)return;clientes.filter(c=>c.n.toLowerCase().includes(q)).forEach(c=>{const li=document.createElement('li');li.textContent=c.n;li.onclick=()=>{end.textContent='Endereço: '+c.e};sug.appendChild(li)})})
document.getElementById('salvar').onclick=async()=>{const r=await fetch('/api/os',{method:'POST',headers:{'Authorization':'Bearer abc.def.ghi-segredo-no-header','Content-Type':'application/json'},body:JSON.stringify({senha:'x'})});const j=await r.json();st.textContent='Salvo '+j.id;fetch('/api/falha?token=zzz-token-na-url&ok=1');console.error('erro de teste com token=abc123secret no texto')}
</script></body></html>`

const USUARIO_MANUAL = 'usr-manual-9'
const SENHA_MANUAL = 'Mn4-senha-manual'
const envios = { recaptcha: 0, fotosNoHandoff: [], toqueFora: 0, beacons: {} }

function servidor() {
  let porta = 0
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const html = (corpo, extra = {}) => (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...extra }), res.end(corpo))
    const logado = /sessao=ok/.test(req.headers.cookie ?? '')
    if (url.pathname === '/') return html(HOME)
    if (url.pathname === '/mapa-janela') return html('<h1>Fundo</h1><div style="position:fixed;inset:40px;z-index:9;background:#fff"><iframe src="/mapa" style="width:100%;height:100%"></iframe></div>')
    if (url.pathname === '/mapa') {
      const muitos = url.searchParams.has('muitos') ? Array.from({ length: 60 }, (_, i) => `<button>Ação ${i}</button>`).join('') : ''
      return html(`<nav><a href="/x?token=abc">Ajuda</a></nav>
<label for="razao">Razão social</label><input id="razao" name="razao" value="ACME">
<label>Natureza <select name="natureza"><option value="ven">Venda</option><option value="dev">Devolução</option>${Array.from({ length: 8 }, (_, i) => `<option>Outra ${i}</option>`).join('')}</select></label>
<label for="s">Senha</label><input id="s" type="password" value="segredo-da-tela">
<input type="hidden" name="codinterno" value="valor-escondido">
<input name="item[0]">
<textarea aria-label="Observação"></textarea>
<input placeholder="Travado" disabled><input placeholder="Fixo" readonly value="1">
<button style="display:none">Botão invisível</button><button style="visibility:hidden">Também invisível</button>
<div><button name="primeiro">Excluir item</button><button name="segundo" onclick="document.getElementById('st').textContent='excluiu o segundo'">Excluir item</button></div>
<div id="rodape"><button onclick="document.getElementById('st').textContent='gravado '+razao.value+'/'+document.getElementsByName('natureza')[0].value+'/'+document.getElementsByName('item[0]')[0].value">Gravar nota</button></div>
<div id="st"></div>${muitos}`)
    }
    // 14/12 (DANFE da 22577): a tela entrega ARQUIVO. `inline` é como o sistema PHP serve o PDF; o Chromium sem janela baixa do mesmo jeito.
    if (url.pathname === '/baixar/danfe.pdf') return (res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="DANFE 303.pdf"' }), res.end(PDF_DE_TESTE()))
    if (url.pathname === '/baixar/nota.xml') return (res.writeHead(200, { 'content-type': 'application/xml', 'content-disposition': 'attachment; filename="nota-303.xml"' }), res.end(XML_DE_TESTE))
    if (url.pathname === '/baixar/lote.zip') {
      const zip = zipDeTeste([{ nome: 'danfe-303.pdf', dados: PDF_DE_TESTE() }, { nome: '../../fora/nota-303.xml', dados: Buffer.from(XML_DE_TESTE) }, { nome: 'logo.bin', dados: Buffer.from([0, 1, 2, 0]) }])
      return (res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="../../etc/lote danfes.zip"' }), res.end(zip))
    }
    if (url.pathname === '/baixar/tela') {
      return html(`<h1>Notas fiscais</h1><p>NF-e 303 autorizada</p><a href="/baixar/danfe.pdf">Imprimir DANFE</a> <a href="/baixar/danfe.pdf" target="_blank">DANFE em nova aba</a> <a href="http://localhost:${porta}/baixar/nota.xml">XML de outro host</a>
<button onclick="const a=document.createElement('a');a.href=window.URL.createObjectURL(new Blob(['col1;col2\\n1;2\\n'],{type:'text/csv'}));a.download='relatório de vendas.csv';a.click()">Exportar CSV</button>`)
    }
    if (url.pathname === '/api/os') return (res.writeHead(200, { 'content-type': 'application/json' }), res.end('{"id":42}'))
    if (url.pathname === '/api/falha') return (res.writeHead(500, { 'content-type': 'application/json' }), res.end('{"erro":"boom"}'))
    // 30/10 (quinta atividade da REIN): a loja é um <select> nativo; a letra "T" caía em TUBIS. O div#escolhida mostra o que o `change` viu.
    if (url.pathname === '/loja') {
      return html(`<label for="loja">Loja</label><select id="loja" data-testid="os-loja"><option value="">Selecione…</option><option value="1">MATRIZ</option><option value="2">TUBIS - Matriz</option><option value="3" disabled>Fechada</option></select><div id="escolhida"></div><button id="botao">Salvar loja</button>
<script>document.getElementById('loja').addEventListener('change',e=>{document.getElementById('escolhida').textContent='Loja escolhida: '+e.target.options[e.target.selectedIndex].text+' (value '+e.target.value+')'})</script>`)
    }
    // 08/11 (6.4 da REIN): o "Criar OS" fica desabilitado até preencher o Logradouro; o "Excluir" existe mas oculto.
    if (url.pathname === '/nova-os') {
      return html(`<label for="logr">Logradouro *</label><input id="logr"><button id="criar" data-testid="os-nova-criar" disabled>Criar OS</button><button style="display:none">Excluir</button><div id="st"></div>
<script>const l=document.getElementById('logr'),b=document.getElementById('criar');l.addEventListener('input',()=>{b.disabled=!l.value});b.onclick=()=>{document.getElementById('st').textContent='OS criada'}</script>`)
    }
    // 13/12 (Reforma Tributária): campo somente leitura, input hidden, menu cheio de inputs e seletor de cliente que é um link numa lista.
    if (url.pathname === '/campos') {
      const menu = Array.from({ length: 30 }, (_, i) => `<li><input placeholder="Menu ${i}"></li>`).join('')
      return html(`<nav id="menu"><ul>${menu}</ul></nav><main><label for="frete">Frete</label><input id="frete" value="12,50" readonly>
<label for="obs">Observação</label><input id="obs"><input type="hidden" id="fin" name="finalidade_emissao" value="1">
<table><tr class="cltrtab"><td class="clperfil">Padaria Teste</td><td><a class="clSelecionarCadgeral" href="#x" onclick="document.getElementById('st').textContent='cliente escolhido';return false">Selecionar</a></td></tr></table><div id="st"></div></main>`)
    }
    // 08/11 (rodada 4 da REIN): a tela da OS busca a OS na Api com a sessão dela; o passo `resposta` lê esse JSON.
    if (url.pathname === '/os-tela') {
      return html(`<h1>OS 1025</h1><div id="pend"></div>
<script>fetch('/api/sessao').then(r=>r.json()).then(()=>fetch('/api/os/25',{headers:{Authorization:'Bearer tok-da-tela-999'}})).then(r=>r.json()).then(j=>{document.getElementById('pend').textContent='Pendência '+j.pendencia_ctrle.numero})</script>`)
    }
    // 10/11 (6.6 da REIN): o mesmo nome na lista de OS (atrás) e na sugestão do popover da gaveta (na frente), que só chega 400 ms
    // depois de digitar. `?sem=1`: a sugestão nunca chega — só sobra o texto coberto.
    if (url.pathname === '/gaveta') {
      const sem = url.searchParams.get('sem') === '1'
      return html(`<ul><li><button onclick="document.getElementById('st').textContent='clicou na lista de trás'">Padaria Pão Quente Teste C7</button></li></ul>
<div id="gaveta" class="drawer" style="position:fixed;inset:0;background:#fff"><label for="busca">Trocar cliente</label><input id="busca"><div id="sug"></div><div id="st"></div></div>
<script>document.getElementById('busca').addEventListener('input',()=>{${sem ? '' : `setTimeout(()=>{document.getElementById('sug').innerHTML='<button class="resultado">Padaria Pão Quente Teste C7</button>';document.querySelector('.resultado').onclick=()=>{document.getElementById('st').textContent='escolheu a da gaveta'}},400)`}})</script>`)
    }
    // 10/11 (card do Cliente): a tela que muda com a largura — o passo `janela` prova o critério "no celular (390 px)".
    if (url.pathname === '/largura') {
      return html(`<div id="l"></div><script>const f=()=>{document.getElementById('l').textContent=(innerWidth<600?'celular ':'computador ')+innerWidth};f();addEventListener('resize',f)</script>`)
    }
    // 10/11 (Novo cliente da REIN): dois botões que deveriam ter o mesmo estilo, e uma linha que passa da borda em 390 px. `?cabe=1`: nada passa.
    if (url.pathname === '/estilo') {
      const cabe = url.searchParams.get('cabe') === '1'
      return html(`<style>body{margin:0}.acao{font-size:10px;text-transform:uppercase;color:rgb(90,90,90);background:none;border:0}.outra{font-size:13px;color:rgb(0,0,200)}.linha{display:flex;gap:8px}.linha input{width:${cabe ? '100px' : '260px'};flex:none}</style>
<div><span>Buscar cliente</span> <button class="acao" data-testid="novo-cliente">Novo cliente</button></div>
<div><span>Endereço</span> <button class="acao">Novo endereço</button> <button class="outra">Outro botão</button></div>
<div class="linha"><input aria-label="Nome"><input aria-label="Documento"></div>`)
    }
    if (url.pathname === '/rolagem') {
      // 11/11 (7.3): a tabela de OS rola de lado (já rolava); o formulário é o que o critério mede.
      const largo = url.searchParams.get('largo') === '1'
      return html(`<style>body{margin:0}.tabela{overflow-x:auto}.tabela table{width:700px}.form{padding:8px}.form input{width:${largo ? '500px' : '200px'}}</style>
<div class="tabela"><table><tr><th>OS</th><th>Cliente</th><th>Técnico</th></tr></table></div>
<form class="form" data-testid="form-endereco"><input aria-label="Rua"><button type="button">Apagar endereço</button></form>`)
    }
    // 12/11 (7.6b da REIN): o Salvar não grava porque a Razão social é obrigatória; o erro aparece no campo, lá embaixo, fora da vista.
    if (url.pathname === '/salvar-erro') {
      return html(`<style>body{margin:0}.alto{height:2000px}</style><button id="s">Salvar</button><div class="alto"></div>
<label for="rz">Razão social *</label><input id="rz" aria-describedby="rz-erro"><p id="rz-erro"></p>
<script>document.getElementById('s').onclick=()=>{const c=document.getElementById('rz');c.setAttribute('aria-invalid','true');const p=document.getElementById('rz-erro');p.setAttribute('role','alert');p.textContent='Informe a razão social'}</script>`)
    }
    if (url.pathname === '/api/sessao') return (res.writeHead(200, { 'content-type': 'application/json' }), res.end('{"token":"tok-da-sessao-777"}'))
    if (url.pathname === '/api/os/25') return (res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }), res.end('{"id":25,"pendencia_ctrle":{"numero":975200,"loja":"TUBIS"},"access_token":"tok-no-corpo-555"}'))
    if (url.pathname === '/popup') return html('<a href="/relatorio" target="_blank">Abrir relatório</a>')
    if (url.pathname === '/relatorio') return html('<h1>Relatório aberto</h1>')
    if (url.pathname === '/redir') return (res.writeHead(302, { location: `http://localhost:${porta}/` }), res.end())
    if (url.pathname === '/painel') return logado ? html('<h1>Bem-vindo ao painel</h1><p>Sessão ativa</p>') : (res.writeHead(302, { location: '/login' }), res.end())
    if (url.pathname === '/login-captcha') {
      return html(`<label>Usuário<input name="u"></label><button onclick="document.body.insertAdjacentHTML('beforeend','<iframe src=&quot;/recaptcha/api2/bframe&quot; width=300 height=300></iframe>')">Entrar</button>`)
    }
    if (url.pathname === '/recaptcha/api2/bframe') return html('<p>Selecione os semáforos</p>')
    // 25/10, primeira prova da REIN: imita o login do Ctrl-e. reCAPTCHA invisível amarrado ao botão cujo callback nunca roda (num
    // Chromium sem janela o desafio não completa), então o formulário nunca é enviado. Tudo local: nada vai ao Google.
    if (url.pathname === '/login-recaptcha') {
      const so = url.searchParams.get('so')
      const widget =
        so === 'global'
          ? `<script>window.grecaptcha={render:function(id){document.getElementById(id).addEventListener('click',function(e){e.preventDefault()})}}</script>`
          : `<iframe src="/recaptcha/api2/anchor?k=x&size=invisible" style="display:none"></iframe><script src="/fake-recaptcha.js"></script>`
      return html(`<form id="f" method="post" action="/login-recaptcha-envia"><label>Usuário<input name="usuario"></label><label>Senha<input name="senha" type="password"></label><button type="submit" id="loga">Entrar</button></form>${widget}<script>grecaptcha.render('loga',{sitekey:'x',callback:function(){document.getElementById('f').submit()}})</script>`)
    }
    if (url.pathname === '/fake-recaptcha.js') return (res.writeHead(200, { 'content-type': 'application/javascript' }), res.end(`window.grecaptcha={render:function(id,o){document.getElementById(id).addEventListener('click',function(e){e.preventDefault()})}}`))
    if (url.pathname === '/recaptcha/api2/anchor') return html('<p>âncora do reCAPTCHA falso</p>')
    if (url.pathname === '/login-recaptcha-envia') return (envios.recaptcha++, html('<h1>Bem-vindo</h1>'))
    if (url.pathname === '/handoff') {
      // Quem já tinha a foto do login quando a ficha chegou aqui: prova que ela foi tirada ANTES de seguir para outro endereço.
      try {
        envios.fotosNoHandoff = readdirSync(join(ativ, 'provas')).filter((d) => existsSync(join(ativ, 'provas', d, 'login-apos-envio.png')))
      } catch {
        envios.fotosNoHandoff = []
      }
      return html('<p>Efetue o login novamente</p>')
    }
    // 24/12/2026: o modal "Confirme sua senha" / "Modo Manual" que pede login e senha de novo no meio do uso. A página DEVOLVE o que recebeu
    // (usuário e senha) e os põe no console: a máscara precisa tirar os dois de tudo o que sai.
    if (url.pathname === '/confirmar') {
      return html(`<h1>Emissão de NF-e</h1><div id="modal"><label for="usuarioManual">Login manual</label><input id="usuarioManual"><label for="senhaManual">Senha manual</label><input id="senhaManual" type="password"><button id="ok">Confirmar</button></div><div id="resultado"></div>
<script>{let teve=false;const s=document.getElementById('senhaManual');s.addEventListener('input',()=>{if(s.value)teve=true;else if(teve){teve=false;fetch('/beacon?c=senhaLimpa')}})}</script>
<script>document.getElementById('ok').onclick=async()=>{const u=document.getElementById('usuarioManual').value,s=document.getElementById('senhaManual').value;console.log('confirmando '+u+' com '+s);const r=await fetch('/api/confirmar',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({u,s})});document.getElementById('resultado').textContent=await r.text()}</script>`)
    }
    // A mesma tela com a "senha" num campo de TEXTO: o beacon conta qualquer tecla ou entrada em cada campo.
    if (url.pathname === '/confirmar-texto') {
      return html(`<h1>Confirme</h1><label for="usuarioTexto">Usuário</label><input id="usuarioTexto"><label for="senhaTexto">Senha</label><input id="senhaTexto" type="text"><button>Confirmar</button>
<script>for(const id of ['usuarioTexto','senhaTexto'])for(const ev of ['input','keydown'])document.getElementById(id).addEventListener(ev,()=>fetch('/beacon?c='+id))</script>`)
    }
    if (url.pathname === '/beacon') {
      const c = url.searchParams.get('c') ?? ''
      envios.beacons[c] = (envios.beacons[c] ?? 0) + 1
      return (res.writeHead(204), res.end())
    }
    if (url.pathname === '/api/confirmar' && req.method === 'POST') {
      let corpo = ''
      req.on('data', (d) => (corpo += d))
      return req.on('end', () => {
        const p = new URLSearchParams(corpo)
        const u = p.get('u')
        const sn = p.get('s')
        const certo = (u === USUARIO_MANUAL && sn === SENHA_MANUAL) || (u === USUARIO && sn === SENHA)
        return (res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }), res.end(certo ? `Confirmação aceita para ${u} (${sn})` : 'Confirmação recusada'))
      })
    }
    if (url.pathname === '/login' && req.method === 'POST') {
      let corpo = ''
      req.on('data', (d) => (corpo += d))
      return req.on('end', () => {
        const p = new URLSearchParams(corpo)
        if (p.get('usuario') === USUARIO && p.get('senha') === SENHA) return (res.writeHead(302, { location: '/painel', 'set-cookie': 'sessao=ok; Path=/' }), res.end())
        return html('<p>Credenciais inválidas</p><a href="/login">voltar</a>')
      })
    }
    // 25/10: página de login que TEM um reCAPTCHA invisível, mas cujo formulário é enviado de verdade (o login funciona).
    if (url.pathname === '/login-com-widget') return html(`<form method="post" action="/login"><label>Usuário<input name="usuario"></label><label>Senha<input name="senha" type="password"></label><button type="submit">Entrar</button></form><iframe src="/recaptcha/api2/anchor?k=x&size=invisible" style="display:none"></iframe>`)
    if (url.pathname === '/login') return html(`<form method="post"><label>Usuário<input name="usuario"></label><label>Senha<input name="senha" type="password"></label><button type="submit">Entrar</button></form>`)
    // 23/12 (janela do item do Ctrl-e): `openModal` do `js/modalnew.js` insere `.backJanela > .janela > iframe + .closeModal` no body. O iframe é do
    // MESMO site e traz as abas e os campos; o fundo tem o mesmo "Salvar" e o mesmo `#st`, para provar que a janela é que recebe o clique.
    if (url.pathname === '/janela-item') {
      return html(`<style>body{margin:0}.backJanela{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:100}.janela{position:absolute;left:5%;top:5%;width:90%;height:90%;background:#fff}.janela iframe{width:100%;height:100%;border:0}</style>
<h1>Movimento de estoque</h1><a id="prod" href="#" onclick="abrir();return false">Produto Parafuso 7</a> <button onclick="document.getElementById('st').textContent='salvou no fundo'">Salvar</button><div id="st"></div>
<script>function abrir(){document.body.insertAdjacentHTML('beforeend','<div class="backJanela"><div class="janela"><iframe src="/info-produto?idtprod=7&token=sig-secreto-123"></iframe><div class="closeModal"></div></div></div>')}</script>`)
    }
    if (url.pathname === '/info-produto') {
      return html(`<h2>Ficha do produto 7</h2><button onclick="aba('e')">Estoque</button><button onclick="aba('p')">Preços</button>
<div id="e">Saldo em estoque: 42 unidades</div><div id="p" style="display:none">Preço de venda: 19,90</div>
<button onclick="document.getElementById('st').textContent='salvou na janela'">Salvar</button><div id="st"></div><input aria-label="Senha da nota" type="password" value="senha-na-janela-777">
<iframe src="/aba-interna" width="300" height="80"></iframe>
<script>function aba(x){document.getElementById('e').style.display=x==='e'?'block':'none';document.getElementById('p').style.display=x==='p'?'block':'none'}</script>`)
    }
    if (url.pathname === '/aba-interna') return html(`<p>Histórico interno 99</p><button onclick="document.getElementById('x').textContent='detalhou o histórico'">Detalhar</button><div id="x"></div>`)
    if (url.pathname === '/vazio') return html('<body></body>')
    // Iframe COMUM (não é janela modal): pequeno, no fluxo da página. O "Salvar" do principal tem a vez; o "Preços" só existe no iframe.
    if (url.pathname === '/iframe-comum') {
      return html(`<h1>Página com iframe comum</h1><button onclick="document.getElementById('st').textContent='salvou no fundo'">Salvar</button><div id="st"></div><iframe src="/info-produto" style="width:420px;height:200px"></iframe>`)
    }
    // Iframe de OUTRO site (localhost × 127.0.0.1): só a linha de aviso; o botão dele conta o toque no servidor.
    if (url.pathname === '/outro-site') {
      return html(`<h1>Página com iframe de outro site</h1><iframe src="http://localhost:${porta}/info-externa" style="width:90%;height:300px"></iframe>`)
    }
    if (url.pathname === '/info-externa') return html(`<p>Segredo do outro site</p><button onclick="fetch('/toque-fora')">Entrar fora</button>`)
    if (url.pathname === '/toque-fora') return (envios.toqueFora++, res.writeHead(200).end('ok'))
    if (url.pathname === '/iframe-invisivel') {
      return html(`<h1>Página com iframes que não se veem</h1><iframe src="/info-produto" style="display:none"></iframe><iframe src="/info-produto" width="0" height="0"></iframe><iframe src="/info-produto" style="visibility:hidden;width:300px;height:100px"></iframe><iframe src="/vazio" style="width:300px;height:100px"></iframe>`)
    }
    res.writeHead(404).end('nada')
  })
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ((porta = srv.address().port), ok({ srv, porta }))))
}

const contarChromium = () => {
  const r = spawnSync('sh', ['-c', "ps -eo args | grep -E 'chrom(e|ium)|headless_shell' | grep -v grep | wc -l"], { encoding: 'utf8' })
  return Number(r.stdout.trim())
}

const { srv, porta } = await servidor()
const BASE = `http://127.0.0.1:${porta}`
const tmp = mkdtempSync(join(tmpdir(), 'mikoshi-nav-run-'))
const acessos = join(tmp, 'acessos')
mkdirSync(join(acessos, 'proj-teste'), { recursive: true })
// O filho herda este ambiente: é por aqui que ele acha o `segredos.env` do teste, nunca o `~/acessos` de verdade.
process.env.AMBIENTE_ACESSOS_DIR = acessos
const antes = contarChromium()

const textosDe = (pasta) =>
  readdirSync(pasta)
    .filter((f) => !f.endsWith('.png'))
    .map((f) => readFileSync(join(pasta, f), 'utf8'))
    .join('\n')

const config = N.validarConfigNavegador({
  hosts: ['127.0.0.1'],
  logins: {
    suporte: {
      url: `${BASE}/login`,
      segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' },
      passos: [
        { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
        { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
        { acao: 'clicar', alvo: 'papel=button:Entrar' }
      ],
      entrouQuando: { texto: 'Bem-vindo ao painel', urlContem: '/painel' }
    }
  }
})
const chamar = (extra, ativ) => N.executarNaTela({ navegadorMjs: join(DIR, 'navegador.mjs'), pastaDaAtividade: ativ, apelido: 'proj-teste', config, ...extra })
const ativ = join(tmp, 'atividade')
mkdirSync(ativ)

try {
  // R1 — o caminho feliz sem login: busca com sugestão (teclas de verdade), seleção, endereço, salvar, rede e console.
  {
    const r = await chamar({
      urlInicial: `${BASE}/`,
      passos: [
        { acao: 'conferir', texto: 'Nova OS' },
        { acao: 'digitar', alvo: 'rotulo=Buscar cliente', texto: 'silv' },
        { acao: 'esperar', alvo: 'Maria Silva', ms: 3000 },
        { acao: 'ler', alvo: 'css=#sugestoes' },
        { acao: 'clicar', alvo: 'Maria Silva' },
        { acao: 'conferir', texto: 'Rua das Flores, 10', alvo: 'css=#endereco' },
        { acao: 'foto', nome: 'cliente-com-endereco' },
        { acao: 'clicar', alvo: 'papel=button:Salvar' },
        { acao: 'conferir', texto: 'Salvo 42' },
        { acao: 'teclar', tecla: 'Tab' },
        { acao: 'esperar', ms: 200 }
      ]
    }, ativ)
    const pasta = r.pasta
    ok('R1: a prova passa', r.ok === true && r.resultado?.passos.every((p) => p.estado === 'ok'), r.texto)
    ok('R1: a pasta é provas/tela-<hora> da atividade, com rede.json, console.txt, resumo.md, resultado.json e passos.json', /provas[\\/]tela-\d{8}-\d{6}$/.test(pasta) && ['rede.json', 'console.txt', 'resumo.md', 'resultado.json', 'passos.json'].every((f) => existsSync(join(pasta, f))), readdirSync(pasta).join(','))
    ok('R1: a foto é um PNG de verdade, não vazio', existsSync(join(pasta, 'cliente-com-endereco.png')) && readFileSync(join(pasta, 'cliente-com-endereco.png')).subarray(1, 4).toString() === 'PNG' && statSync(join(pasta, 'cliente-com-endereco.png')).size > 1000)
    ok('R1: a digitação tecla a tecla acionou a sugestão e o texto lido traz as duas', r.texto.includes('Maria Silva') && r.texto.includes('João Silveira'), r.texto)
    const redeJson = JSON.parse(readFileSync(join(pasta, 'rede.json'), 'utf8'))
    ok('R1: rede.json traz o POST /api/os (200) e a falha /api/falha (500)', redeJson.api.some((a) => a.metodo === 'POST' && a.status === 200 && a.url.includes('/api/os')) && redeJson.falhas.some((f) => f.status === 500 && f.url.includes('/api/falha')), JSON.stringify(redeJson))
    const tudo = textosDe(pasta) + r.texto
    ok('R1: console.txt traz o erro de teste', readFileSync(join(pasta, 'console.txt'), 'utf8').includes('erro de teste') && r.resultado.console.erros >= 1)
    ok('R1: token na URL, token no console e o Bearer do cabeçalho não aparecem em NENHUM arquivo nem na resposta', !tudo.includes('zzz-token-na-url') && !tudo.includes('abc123secret') && !tudo.includes('segredo-no-header'), tudo.match(/.{30}(zzz-token|abc123secret|segredo-no-header).{10}/)?.[0])
    ok('R1: o resumo da resposta cita a pasta, as chamadas /api/ e o console', r.texto.includes(pasta) && r.texto.includes('Chamadas /api/: 2') && r.texto.includes('Console:'), r.texto.slice(-700))
    // Usada no review: o bloco lê esta pasta de verdade.
    const bloco = N.blocoDeProvasDeTela(ativ, [`provas/${pasta.split(/[\\/]/).pop()}`])
    ok('R1: o bloco do review lê esta prova real e a marca como PASSOU', bloco.includes('PASSOU') && bloco.includes('Prova de tela: OK'), bloco.slice(0, 400))
  }

  // R1b — 26/10: um espaço contra dois. A Arquiteta digitou "ZZ  YY" e o `ler` devolvia "ZZ YY": agora o valor do campo vem exato.
  // (Só roda na VPS, onde mora o Chromium do Playwright: o gêmeo sem navegador está na parte pura, `mostrarValorDeCampo`/`textoConfere`.)
  {
    const campo = 'rotulo=Buscar cliente'
    const r = await chamar({
      urlInicial: `${BASE}/`,
      passos: [
        { acao: 'digitar', alvo: campo, texto: 'ZZ  YY' },
        { acao: 'ler', alvo: campo },
        { acao: 'conferir', texto: 'ZZ  YY', alvo: campo, exato: true },
        { acao: 'conferir', texto: 'zz yy', alvo: campo }
      ]
    }, ativ)
    ok('R1b: ler de um input mostra o valor exato, com os dois espaços marcados', r.ok === true && r.texto.includes('valor do campo (6 caracteres): "ZZ␠␠YY"'), r.texto)
    const r2 = await chamar({
      urlInicial: `${BASE}/`,
      passos: [
        { acao: 'digitar', alvo: campo, texto: 'ZZ  YY' },
        { acao: 'conferir', texto: 'ZZ YY', alvo: campo, exato: true, ms: 600 }
      ]
    }, ativ)
    ok('R1b: conferir exato de UM espaço contra um campo com DOIS falha, mostrando o valor com ␠␠', r2.ok === false && r2.texto.includes('"ZZ␠␠YY"'), r2.texto)
  }

  // R1c — 30/10: `escolher` num <select> nativo, por rótulo e por value; opção que não existe lista as opções; alvo que não é <select> diz isso.
  {
    const r = await chamar({
      urlInicial: `${BASE}/loja`,
      passos: [
        { acao: 'escolher', alvo: 'rotulo=Loja', opcao: 'tubis - matriz' },
        { acao: 'conferir', texto: 'Loja escolhida: TUBIS - Matriz (value 2)', alvo: 'css=#escolhida', exato: true },
        { acao: 'escolher', alvo: 'css=[data-testid=os-loja]', opcao: '1' },
        { acao: 'conferir', texto: 'Loja escolhida: MATRIZ (value 1)', alvo: 'css=#escolhida', exato: true }
      ]
    }, ativ)
    ok('R1c: escolher troca o <select> pelo rótulo (sem caixa) e pelo value, e o change dispara', r.ok === true && r.texto.includes('escolhida a opção "TUBIS - Matriz"') && r.texto.includes('escolhida a opção "MATRIZ"'), r.texto)
    const r2 = await chamar({ urlInicial: `${BASE}/loja`, passos: [{ acao: 'escolher', alvo: 'rotulo=Loja', opcao: 'T' }] }, ativ)
    ok('R1c: a letra "T" NÃO escolhe TUBIS — a falha lista as opções', r2.ok === false && r2.texto.includes('não há opção "T"') && r2.texto.includes('"TUBIS - Matriz" (value "2")') && r2.texto.includes('"Fechada" (value "3") [desabilitada]'), r2.texto)
    const r3 = await chamar({ urlInicial: `${BASE}/loja`, passos: [{ acao: 'escolher', alvo: 'papel=button:Salvar loja', opcao: 'x' }] }, ativ)
    ok('R1c: escolher num botão diz que o alvo não é <select>', r3.ok === false && r3.texto.includes('não um <select>'), r3.texto)
    const r4 = await chamar({ urlInicial: `${BASE}/loja`, passos: [{ acao: 'escolher', alvo: 'rotulo=Loja', opcao: 'Fechada' }] }, ativ)
    ok('R1c: opção desabilitada é recusada', r4.ok === false && r4.texto.includes('desabilitada'), r4.texto)
  }

  // R2 — falha: para no passo, foto da falha, o resto "não executado".
  {
    const r = await chamar({ urlInicial: `${BASE}/`, passos: [{ acao: 'conferir', texto: 'Texto que não existe', ms: 600 }, { acao: 'ler' }] }, ativ)
    const ps = r.resultado?.passos ?? []
    ok('R2: falha no passo 2 (o 1 é o abrir da url_inicial), diz o que está visível, e o seguinte não roda', r.ok === false && ps[0].estado === 'ok' && ps[1].estado === 'falhou' && ps[1].detalhe.includes('Nova OS') && ps[2].estado === 'nao-executado' && r.texto.includes('FALHOU no passo 2'), r.texto)
    ok('R2: há a foto da falha', readdirSync(r.pasta).some((f) => f.startsWith('falha-prova-2') && f.endsWith('.png')), readdirSync(r.pasta).join(','))
    const r2 = await chamar({ urlInicial: `${BASE}/`, passos: [{ acao: 'clicar', alvo: 'Botão que não existe' }] }, ativ)
    ok('R2b: elemento que não aparece a tempo vira frase em português, sem log do Playwright', r2.ok === false && r2.texto.includes('"Botão que não existe" não está na tela agora') && r2.texto.includes('botões na tela:') && !r2.texto.includes('waiting for'), r2.texto)
  }

  // R3 — login pela ficha: usuário e senha do segredos.env, que não vazam em lugar nenhum.
  writeFileSync(join(acessos, 'proj-teste', 'segredos.env'), `NAVEGADOR_TESTE_USUARIO='${USUARIO}'\nNAVEGADOR_TESTE_SENHA='${SENHA}'\n`)
  {
    const r = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'conferir', texto: 'Sessão ativa' }, { acao: 'ler' }, { acao: 'foto', nome: 'painel' }] }, ativ)
    ok('R3: login pela ficha entra e a prova segue já dentro', r.ok === true && r.resultado.passos.filter((p) => p.fase === 'login').length === 5 && r.resultado.passos.find((p) => p.acao === 'entrar')?.estado === 'ok', r.texto)
    const tudo = textosDe(r.pasta) + r.texto
    ok('R3: nem a senha nem o usuário do segredos.env aparecem em arquivo ou resposta (os passos mostram {{senha}})', !tudo.includes(SENHA) && !tudo.includes(USUARIO) && tudo.includes('{{senha}}'), tudo.match(/.{20}(Zq9|usr-teste).{10}/)?.[0])
    ok('R3: o texto lido do painel chega, e a entrada é ordenada (login antes da prova)', r.texto.includes('Bem-vindo ao painel') && r.texto.indexOf('login 1') < r.texto.indexOf('passo 1'))
    const lixo = spawnSync('grep', ['-rl', SENHA, r.pasta], { encoding: 'utf8' })
    ok('R3: grep -r da senha na pasta inteira (inclusive o PNG) não acha nada', lixo.stdout.trim() === '', lixo.stdout)
  }
  // R15 — 08/11 (decisão do Jean): a sessão do login nasce com a atividade e só morre no fim dela.
  {
    const arquivoDaSessao = join(acessos, 'proj-teste', 'sessoes-tela', 'atividade--suporte.json')
    ok('R15: o primeiro login que deu certo guardou a sessão no cofre, só para o dono (0600), sem a senha', existsSync(arquivoDaSessao) && (statSync(arquivoDaSessao).mode & 0o777) === 0o600 && !readFileSync(arquivoDaSessao, 'utf8').includes(SENHA), existsSync(arquivoDaSessao) ? (statSync(arquivoDaSessao).mode & 0o777).toString(8) : 'sem arquivo')
    const t0 = Date.now()
    const r = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'conferir', texto: 'Sessão ativa' }] }, ativ)
    const doLogin = r.resultado?.passos.filter((x) => x.fase === 'login') ?? []
    ok('R15: a prova seguinte da mesma atividade NÃO refaz o login e entra (sessão da atividade)', r.ok === true && doLogin[0]?.detalhe?.includes('login não refeito') && doLogin.find((x) => x.acao === 'entrar')?.detalhe?.includes('(sessão da atividade)'), r.texto)
    ok('R15: ...e o texto diz isso sem mostrar senha nem cookie', !r.texto.includes(SENHA) && !r.texto.includes('sessao=ok'), r.texto)
    // A sessão caiu (o servidor não reconhece mais o cookie): o login inteiro roda de novo, na mesma chamada, e a sessão nova é guardada.
    const guardada = JSON.parse(readFileSync(arquivoDaSessao, 'utf8'))
    for (const c of guardada.storageState.cookies) c.value = 'expirou'
    writeFileSync(arquivoDaSessao, JSON.stringify(guardada), { mode: 0o600 })
    const r2 = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'conferir', texto: 'Sessão ativa' }] }, ativ)
    const doLogin2 = r2.resultado?.passos.filter((x) => x.fase === 'login') ?? []
    ok('R15: sessão vencida → o login é refeito na mesma prova, que passa', r2.ok === true && !doLogin2[0]?.detalhe?.includes('login não refeito') && doLogin2.find((x) => x.acao === 'entrar')?.estado === 'ok', r2.texto)
    ok('R15: ...e a sessão nova substitui a vencida', JSON.parse(readFileSync(arquivoDaSessao, 'utf8')).storageState.cookies.some((c) => c.value === 'ok'))
    ok('R15: outra atividade não usa a sessão desta', !existsSync(join(acessos, 'proj-teste', 'sessoes-tela', 'outra--suporte.json')))
    ok('R15: apagarSessoesDeTela (o concluir e o cancelar) apaga a sessão da atividade e devolve quantas', N.apagarSessoesDeTela('proj-teste', 'atividade') === 1 && !existsSync(arquivoDaSessao))
    ok('R15: (tempo) a prova com a sessão guardada levou menos que o teto', Date.now() - t0 < 60_000)
  }
  // RC — 24/12/2026: a confirmação de senha declarada no login (o passo `confirmar`). A senha só é digitada em campo de senha, os valores
  // (do login e das chaves PRÓPRIAS da confirmação) não saem em lugar nenhum, e chave que falta é o bloqueio `segredos` com os nomes.
  {
    const passosDoModal = (alvoDoBotao) => [
      { acao: 'digitar', alvo: '#usuarioManual', texto: '{{usuario}}' },
      { acao: 'digitar', alvo: '#senhaManual', texto: '{{senha}}' },
      { acao: 'clicar', alvo: alvoDoBotao }
    ]
    const configC = N.validarConfigNavegador({
      hosts: ['127.0.0.1'],
      logins: {
        suporte: {
          url: `${BASE}/login`,
          segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' },
          passos: [
            { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
            { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
            { acao: 'clicar', alvo: 'papel=button:Entrar' }
          ],
          entrouQuando: { texto: 'Bem-vindo ao painel', urlContem: '/painel' },
          confirmacoes: {
            'modo-manual': { descricao: 'Modo Manual: o modal pede login e senha', passos: passosDoModal('Confirmar'), segredos: { usuario: 'NAVEGADOR_MANUAL_USUARIO', senha: 'NAVEGADOR_MANUAL_SENHA' } },
            'do-login': { passos: passosDoModal('Confirmar') },
            'senha-em-texto': {
              passos: [
                { acao: 'digitar', alvo: '#usuarioTexto', texto: '{{usuario}}' },
                { acao: 'digitar', alvo: '#senhaTexto', texto: '{{senha}}' },
                { acao: 'clicar', alvo: 'Confirmar' }
              ]
            },
            'botao-sumido': { passos: passosDoModal('Botão que não existe') }
          }
        }
      }
    })
    const ativC = join(tmp, 'atividade-confirmar')
    mkdirSync(ativC)
    const comConfirmacao = (extra) => chamar({ config: configC, entrarComo: 'suporte', ...extra }, ativC)
    const escreverEnv = (linhas) => writeFileSync(join(acessos, 'proj-teste', 'segredos.env'), linhas.map(([k, v]) => `${k}='${v}'\n`).join(''))
    const CHAVES_DO_LOGIN = [['NAVEGADOR_TESTE_USUARIO', USUARIO], ['NAVEGADOR_TESTE_SENHA', SENHA]]
    const CHAVES_DA_CONFIRMACAO = [['NAVEGADOR_MANUAL_USUARIO', USUARIO_MANUAL], ['NAVEGADOR_MANUAL_SENHA', SENHA_MANUAL]]
    escreverEnv([...CHAVES_DO_LOGIN, ...CHAVES_DA_CONFIRMACAO])
    const semSegredoNenhum = (r) => {
      const tudo = textosDe(r.pasta) + r.texto
      const grep = (v) => spawnSync('grep', ['-rl', v, r.pasta], { encoding: 'utf8' }).stdout.trim()
      return ![USUARIO, SENHA, USUARIO_MANUAL, SENHA_MANUAL].some((v) => tudo.includes(v) || grep(v) !== '')
    }

    // (a) chaves PRÓPRIAS da confirmação: digita usuário e senha, clica, a página aceita; tudo mascarado.
    {
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'modo-manual' }, { acao: 'conferir', texto: 'Confirmação aceita' }, { acao: 'ler', alvo: 'css=#resultado' }, { acao: 'foto', nome: 'confirmado' }] })
      const passo = r.resultado?.passos.find((x) => x.acao === 'confirmar')
      ok('RC1: a confirmação digita usuário e senha das chaves próprias e clica: a página aceitou, e é UM passo no resumo', r.ok === true && passo?.estado === 'ok' && r.resultado.passos.filter((x) => x.acao === 'confirmar').length === 1 && r.texto.includes('Confirmação aceita'), r.texto)
      ok('RC1: o resumo diz `confirmação "modo-manual" feita (3 passos)`', passo?.detalhe === 'confirmação "modo-manual" feita (3 passos)', JSON.stringify(passo))
      ok('RC1: o console da página TEM o log com os valores (a prova só vale se o vazamento existiu)', readFileSync(join(r.pasta, 'console.txt'), 'utf8').includes('confirmando'))
      ok('RC1: nem o usuário nem a senha (do login e da confirmação) aparecem em arquivo, resposta, console, rede ou foto (grep -r)', semSegredoNenhum(r), (textosDe(r.pasta) + r.texto).match(/.{20}(usr-manual|Mn4-senha|usr-teste|Zq9).{10}/)?.[0])
    }
    // (b) sem chaves próprias valem as do login.
    {
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'do-login' }, { acao: 'conferir', texto: 'Confirmação aceita' }] })
      ok('RC2: confirmação sem `segredos` usa as chaves do login, e nada vaza', r.ok === true && r.resultado.passos.find((x) => x.acao === 'confirmar')?.detalhe === 'confirmação "do-login" feita (3 passos)' && semSegredoNenhum(r), r.texto)
    }
    // (c) a trava: a senha NÃO é digitada em campo que não é de senha.
    {
      envios.beacons = {}
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar-texto` }, { acao: 'confirmar', nome: 'senha-em-texto' }] })
      const passo = r.resultado?.passos.find((x) => x.acao === 'confirmar')
      ok('RC3: senha em campo que não é de senha: o passo falha dizendo a regra e o alvo', r.ok === false && passo?.estado === 'falhou' && passo.detalhe.includes('a confirmação não digita a senha em campo que não é de senha') && passo.detalhe.includes('#senhaTexto'), JSON.stringify(passo))
      ok('RC3: ...diz qual subpasso, em palavras e com {{senha}} ainda como placeholder', passo?.detalhe.includes('passo 2 de 3') && passo.detalhe.includes('"{{senha}}"') && passo.detalhe.includes('a confirmação "senha-em-texto" falhou'), passo?.detalhe)
      await new Promise((ok2) => setTimeout(ok2, 300))
      ok('RC3: NADA foi digitado no campo da senha (nenhuma tecla nem entrada nele), e o beacon prova que o do usuário funciona', (envios.beacons.senhaTexto ?? 0) === 0 && (envios.beacons.usuarioTexto ?? 0) > 0, JSON.stringify(envios.beacons))
      ok('RC3: o valor da senha não aparece em lugar nenhum (o usuário digitado antes também sai mascarado)', semSegredoNenhum(r), r.texto)
      ok('RC3: a falha tira a foto de sempre', readdirSync(r.pasta).some((f) => f.startsWith('falha-prova-') && f.endsWith('.png')), readdirSync(r.pasta).join(','))
    }
    // (d) falha de um subpasso que não é a senha: diz qual, sem valor.
    {
      envios.beacons = {}
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'botao-sumido' }] })
      const passo = r.resultado?.passos.find((x) => x.acao === 'confirmar')
      ok('RC4: botão que não existe: falha no passo 3 de 3 com o passo em palavras, e os valores digitados antes não vazam', r.ok === false && passo?.estado === 'falhou' && passo.detalhe.includes('a confirmação "botao-sumido" falhou no passo 3 de 3 (clicar em "Botão que não existe")') && semSegredoNenhum(r), JSON.stringify(passo))
    }
    // (d2) a senha não fica parada no campo: caiu no meio (d) ou terminou bem com o modal ainda na tela, o campo é esvaziado.
    {
      await new Promise((ok2) => setTimeout(ok2, 300))
      ok('RC6: a confirmação que falhou depois de digitar a senha apaga a senha do campo', (envios.beacons.senhaLimpa ?? 0) === 1, JSON.stringify(envios.beacons))
      envios.beacons = {}
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'do-login' }, { acao: 'conferir', texto: 'Confirmação aceita' }, { acao: 'esperar', ms: 300 }] })
      ok('RC6: a que deu certo também apaga, se o campo continuou na tela, e a página já tinha recebido a senha', r.ok === true && (envios.beacons.senhaLimpa ?? 0) === 1, `${r.texto}\n${JSON.stringify(envios.beacons)}`)
    }
    // (e) chave que falta: o mesmo bloqueio `segredos`, só os nomes, sem abrir navegador — e a confirmação que não precisa dela segue valendo.
    {
      escreverEnv([...CHAVES_DO_LOGIN, ['NAVEGADOR_MANUAL_USUARIO', USUARIO_MANUAL]])
      const t0 = Date.now()
      const r = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'modo-manual' }] })
      ok('RC5: falta a chave própria da senha → bloqueio "segredos" com o NOME dela, sem valor, antes de qualquer passo', r.ok === false && r.resultado.bloqueio === 'segredos' && r.texto.includes('NAVEGADOR_MANUAL_SENHA') && !r.texto.includes('NAVEGADOR_MANUAL_USUARIO') && semSegredoNenhum(r) && Date.now() - t0 < 10_000, r.texto)
      const r2 = await comConfirmacao({ passos: [{ acao: 'abrir', url: `${BASE}/confirmar` }, { acao: 'confirmar', nome: 'do-login' }, { acao: 'conferir', texto: 'Confirmação aceita' }] })
      ok('RC5: só as chaves das confirmações USADAS são exigidas (a do login segue valendo sem a chave própria)', r2.ok === true, r2.texto)
    }
    escreverEnv(CHAVES_DO_LOGIN)
  }
  // R4 — senha errada: bloqueio de login com o que a tela disse.
  {
    writeFileSync(join(acessos, 'proj-teste', 'segredos.env'), `NAVEGADOR_TESTE_USUARIO='${USUARIO}'\nNAVEGADOR_TESTE_SENHA='senha-errada-123'\n`)
    const ativ4 = join(tmp, 'atividade-r4')
    mkdirSync(ativ4)
    const r = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'ler' }] }, ativ4)
    const ent = r.resultado?.passos.find((p) => p.acao === 'entrar')
    ok('R4: senha errada para no login com bloqueio "login" e mostra a mensagem da tela', r.ok === false && r.resultado.bloqueio === 'login' && ent?.estado === 'falhou' && ent.detalhe.includes('Credenciais inválidas') && r.resultado.passos.at(-1).estado === 'nao-executado', r.texto)
    ok('R4: login sem CAPTCHA que falha por senha continua "login" (não vira "captcha")', r.resultado?.bloqueio === 'login' && !/CAPTCHA/i.test(r.texto), r.texto)
    ok('R4: a senha errada não aparece em lugar nenhum', !(textosDe(r.pasta) + r.texto).includes('senha-errada-123'))
  }
  // R5 — chaves faltando: só os NOMES voltam, e nenhum navegador abre.
  {
    writeFileSync(join(acessos, 'proj-teste', 'segredos.env'), `NAVEGADOR_TESTE_USUARIO='${USUARIO}'\n`)
    const t0 = Date.now()
    const r = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'ler' }] }, ativ)
    ok('R5: faltam chaves → bloqueio "segredos" com os nomes, sem valor, sem abrir navegador', r.ok === false && r.resultado.bloqueio === 'segredos' && r.texto.includes('NAVEGADOR_TESTE_SENHA') && !r.texto.includes(USUARIO) && Date.now() - t0 < 8000, r.texto)
    rmSync(join(acessos, 'proj-teste', 'segredos.env'))
    const r2 = await chamar({ entrarComo: 'suporte', passos: [{ acao: 'ler' }] }, ativ)
    ok('R5b: sem o arquivo segredos.env, o motivo diz isso', r2.resultado?.bloqueio === 'segredos' && r2.texto.includes('não existe'), r2.texto)
  }
  // R6 — CAPTCHA: para e diz, não contorna.
  {
    writeFileSync(join(acessos, 'proj-teste', 'segredos.env'), `NAVEGADOR_TESTE_USUARIO='${USUARIO}'\nNAVEGADOR_TESTE_SENHA='${SENHA}'\n`)
    const cfgCaptcha = N.validarConfigNavegador({
      hosts: ['127.0.0.1'],
      logins: { robo: { url: `${BASE}/login-captcha`, segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' }, passos: [{ acao: 'clicar', alvo: 'papel=button:Entrar' }], entrouQuando: { texto: 'Bem-vindo' } } }
    })
    const r = await chamar({ config: cfgCaptcha, entrarComo: 'robo', passos: [{ acao: 'ler' }] }, ativ)
    ok('R6: desafio anti-robô visível → bloqueio "captcha", dito com todas as letras', r.ok === false && r.resultado.bloqueio === 'captcha' && /anti-robô/.test(r.texto) && /não tenta contornar/.test(r.texto), r.texto)
    // R6b/R6c — o caso real da REIN (25/10): reCAPTCHA INVISÍVEL, nenhum desafio na tela, formulário que não é enviado. A ficha
    // segue para o /handoff e volta "Efetue o login novamente".
    const fichaRecaptcha = (caminho) =>
      N.validarConfigNavegador({
        hosts: ['127.0.0.1'],
        logins: {
          rein: {
            url: `${BASE}${caminho}`,
            segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' },
            passos: [
              { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
              { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
              { acao: 'clicar', alvo: 'papel=button:Entrar' },
              { acao: 'abrir', url: `${BASE}/handoff` }
            ],
            entrouQuando: { texto: 'Bem-vindo', urlContem: '/painel' }
          }
        }
      })
    const r2 = await chamar({ config: fichaRecaptcha('/login-recaptcha'), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    const ent = r2.resultado?.passos.find((p) => p.acao === 'entrar')
    const fotoEnvio = r2.pasta ? join(r2.pasta, 'login-apos-envio.png') : ''
    ok('R6b: reCAPTCHA invisível que não completa → bloqueio "captcha" (e não "login"), com o detalhe completo', r2.ok === false && r2.resultado?.bloqueio === 'captcha' && ent?.estado === 'falhou' && ['CAPTCHA (reCAPTCHA invisível)', 'sem janela', 'não tenta contornar', 'não repita a chamada', 'usuário ou IP de teste sem o desafio'].every((t) => ent.detalhe.includes(t)), r2.texto)
    ok('R6b: o formulário nunca foi enviado e o passo seguinte da ficha (/handoff) rodou depois da foto', envios.recaptcha === 0 && r2.resultado.passos.filter((p) => p.fase === 'login')[3]?.estado === 'ok', JSON.stringify(r2.resultado?.passos))
    ok('R6b: a foto do login logo depois do envio existe, é PNG, vem antes das outras e já existia quando a ficha chegou no /handoff', existsSync(fotoEnvio) && readFileSync(fotoEnvio).subarray(1, 4).toString() === 'PNG' && r2.resultado.fotos[0] === 'login-apos-envio.png' && envios.fotosNoHandoff.includes(r2.pasta.split(/[\\/]/).pop()) && ent.detalhe.includes('login-apos-envio.png'), `${r2.resultado?.fotos} | ${envios.fotosNoHandoff}`)
    ok('R6b: nem a senha nem o usuário aparecem na resposta nem nos arquivos', !(textosDe(r2.pasta) + r2.texto).includes(SENHA) && !(textosDe(r2.pasta) + r2.texto).includes(USUARIO))
    const r3 = await chamar({ config: fichaRecaptcha('/login-recaptcha?so=global'), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    ok('R6c: só o global window.grecaptcha (sem iframe nem script externo) também é CAPTCHA, e diz "reCAPTCHA"', r3.resultado?.bloqueio === 'captcha' && r3.resultado.passos.find((p) => p.acao === 'entrar')?.detalhe.includes('CAPTCHA (reCAPTCHA)'), r3.texto)
  }
  // R6d — 25/10, primeira prova da REIN: a ficha conferia "Sair", texto que não existe na tela; o login (que deu certo) saía como falha.
  {
    const fichaCom = (entrouQuando, caminho = '/login') =>
      N.validarConfigNavegador({
        hosts: ['127.0.0.1'],
        logins: {
          rein: {
            url: `${BASE}${caminho}`,
            segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' },
            passos: [
              { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
              { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
              { acao: 'clicar', alvo: 'papel=button:Entrar' }
            ],
            entrouQuando
          }
        }
      })
    const r = await chamar({ config: fichaCom({ texto: 'Sair', urlContem: '/painel' }), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    const ent = r.resultado?.passos.find((p) => p.acao === 'entrar')
    ok('R6d: ficha com texto que não existe e URL certa → falha de login, mas o detalhe diz que a URL bate e que a FICHA provavelmente é a errada', r.ok === false && r.resultado?.bloqueio === 'login' && ent?.estado === 'falhou' && ent.detalhe.includes('a URL bate') && ent.detalhe.includes('o texto "Sair" não apareceu') && ent.detalhe.includes('FICHA') && ent.detalhe.includes('Bem-vindo ao painel') && !/CAPTCHA/.test(ent.detalhe), r.texto)
    ok('R6d: o detalhe não leva a senha, o usuário nem a query da URL', !(textosDe(r.pasta) + r.texto).includes(SENHA) && !(textosDe(r.pasta) + r.texto).includes(USUARIO))
    const r2 = await chamar({ config: fichaCom({ texto: 'Bem-vindo ao painel', urlContem: '/outra-rota' }), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    const ent2 = r2.resultado?.passos.find((p) => p.acao === 'entrar')
    ok('R6d: texto certo e URL errada → o detalhe diz que o texto apareceu e a URL não', ent2?.estado === 'falhou' && ent2.detalhe.includes('o texto "Bem-vindo ao painel" apareceu, mas a URL não contém "/outra-rota"') && ent2.detalhe.includes('FICHA'), r2.texto)
    // O widget do reCAPTCHA estar na página de login não pode mascarar a ficha errada como "captcha" quando a URL mostra que a sessão abriu.
    const r3 = await chamar({ config: fichaCom({ texto: 'Sair', urlContem: '/painel' }, '/login-com-widget'), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    ok('R6d: login que funciona numa página com reCAPTCHA invisível e ficha errada NÃO vira "captcha"', r3.resultado?.bloqueio === 'login' && r3.resultado.passos.find((p) => p.acao === 'entrar')?.detalhe.includes('FICHA'), r3.texto)
    const r4 = await chamar({ config: fichaCom({ texto: 'Bem-vindo ao painel', urlContem: '/painel' }, '/login-com-widget'), entrarComo: 'rein', passos: [{ acao: 'conferir', texto: 'Sessão ativa' }] }, ativ)
    ok('R6d: com a ficha certa a mesma página entra e a prova segue', r4.ok === true, r4.texto)
    const r5 = await chamar({ config: fichaCom({ texto: 'Sair', urlContem: '/ctrle7/' }), entrarComo: 'rein', passos: [{ acao: 'ler' }] }, ativ)
    ok('R6d: nenhum critério bate (a URL ficou fora do esperado e o texto também) → mensagem comum, sem acusar a ficha', !!r5.resultado?.passos.find((p) => p.acao === 'entrar')?.detalhe && !r5.resultado.passos.find((p) => p.acao === 'entrar').detalhe.includes('FICHA'), r5.texto)
  }
  // R6e — o script que o Jean roda na VPS sempre que uma ficha muda: só o login, sem passos da Arquiteta.
  {
    const { conferirFicha } = await import(pathToFileURL(join(import.meta.dirname, 'conferir-ficha-navegador.mjs')).href)
    const proj = join(tmp, 'projeto-ficha')
    const gravarFicha = (entrouQuando) => {
      mkdirSync(join(proj, 'docs', '.IA', 'environment'), { recursive: true })
      writeFileSync(join(proj, 'docs', '.IA', 'environment', 'navegador.json'), JSON.stringify({
        hosts: ['127.0.0.1'],
        logins: { suporte: { url: `${BASE}/login`, segredos: { usuario: 'NAVEGADOR_TESTE_USUARIO', senha: 'NAVEGADOR_TESTE_SENHA' }, passos: [{ acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' }, { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' }, { acao: 'clicar', alvo: 'papel=button:Entrar' }], entrouQuando } }
      }))
    }
    const conf = (login = 'suporte') => conferirFicha({ pastaDoProjeto: proj, login, apelido: 'proj-teste', saida: join(tmp, 'saida-ficha'), pastaDoNavegador: DIR })
    ok('R6e: sem navegador.json → "SEM FICHA", sem abrir navegador', (await conf()).veredito === 'SEM FICHA')
    gravarFicha({ texto: 'Bem-vindo ao painel', urlContem: '/painel' })
    const certa = await conf()
    ok('R6e: ficha certa → "A FICHA ENTRA", com o texto da tela depois do login e a pasta gravada', certa.entra === true && certa.veredito === 'A FICHA ENTRA' && certa.tela?.includes('Bem-vindo ao painel') && existsSync(certa.pasta), JSON.stringify(certa))
    ok('R6e: o script não roda passo nenhum da Arquiteta além do ler da tela (login + 1 passo)', readdirSync(join(tmp, 'saida-ficha', 'provas')).length >= 1 && JSON.parse(readFileSync(join(certa.pasta, 'resultado.json'), 'utf8')).passos.filter((p) => p.fase === 'prova').length === 1)
    gravarFicha({ texto: 'Sair', urlContem: '/painel' })
    const errada = await conf()
    ok('R6e: ficha com texto inexistente → "NÃO ENTRA" e o detalhe aponta a FICHA, não o login', errada.entra === false && errada.veredito.startsWith('A FICHA NÃO ENTRA') && errada.detalhe.includes('a URL bate') && errada.detalhe.includes('FICHA'), JSON.stringify(errada))
    ok('R6e: nem a senha nem o usuário aparecem no veredito', !JSON.stringify(errada).includes(SENHA) && !JSON.stringify(errada).includes(USUARIO) && !JSON.stringify(certa).includes(SENHA))
    const sem = await conf('nao-existe')
    ok('R6e: login que a ficha não tem → "LOGIN INEXISTENTE" com os nomes que existem', sem.veredito === 'LOGIN INEXISTENTE' && sem.detalhe.includes('suporte'), JSON.stringify(sem))
  }
  // R7 — redirecionamento para fora da lista é abortado dentro do navegador.
  {
    const r = await chamar({ urlInicial: `${BASE}/redir`, passos: [{ acao: 'ler' }] }, ativ)
    ok('R7: redirect para outro host (localhost ≠ 127.0.0.1) é bloqueado e registrado', r.ok === false && r.texto.includes('navegação recusada') && r.resultado.navegacoesBloqueadas.some((u) => u.includes('localhost')), r.texto)
  }
  // R8 — nova aba (target=_blank): os passos seguintes operam nela.
  {
    const r = await chamar({ urlInicial: `${BASE}/popup`, passos: [{ acao: 'clicar', alvo: 'Abrir relatório' }, { acao: 'conferir', texto: 'Relatório aberto' }] }, ativ)
    ok('R8: link em nova aba — o passo seguinte enxerga a aba nova', r.ok === true, r.texto)
  }
  // R9 — teto de tempo da chamada.
  {
    const t0 = Date.now()
    const r = await chamar({ urlInicial: `${BASE}/`, passos: [{ acao: 'esperar', ms: 2500 }, { acao: 'esperar', ms: 2500 }, { acao: 'esperar', ms: 2500 }, { acao: 'ler' }], tetoMs: 4000 }, ativ)
    ok('R9: estourou o teto → bloqueio "teto", resultado gravado, e termina perto do teto', r.ok === false && r.resultado?.bloqueio === 'teto' && Date.now() - t0 < 12_000, `${Date.now() - t0} ms\n${r.texto}`)
  }
  // R10 — o filho trava: o pai mata à força e diz.
  {
    const trava = join(tmp, 'trava.mjs')
    writeFileSync(trava, 'setInterval(() => {}, 1000)\n')
    const t0 = Date.now()
    const r = await N.executarNaTela({ navegadorMjs: trava, pastaDaAtividade: ativ, apelido: 'proj-teste', config, urlInicial: `${BASE}/`, tetoMs: 300, margemDoPaiMs: 500 })
    ok('R10: filho travado é morto pelo pai em ~teto+margem, com mensagem clara', r.ok === false && r.texto.includes('encerrado à força') && Date.now() - t0 < 6000, `${Date.now() - t0} ms ${r.texto}`)
  }
  // R11 — filho que cai sem resultado.
  {
    const cai = join(tmp, 'cai.mjs')
    writeFileSync(cai, "console.error('estourou com senha=abc999'); process.exit(3)\n")
    const r = await N.executarNaTela({ navegadorMjs: cai, pastaDaAtividade: ativ, apelido: 'proj-teste', config, urlInicial: `${BASE}/` })
    ok('R11: filho que sai sem resultado vira falha com o código, e o stderr sai mascarado', r.ok === false && r.texto.includes('código 3') && !r.texto.includes('abc999'), r.texto)
  }
  // R12 — Playwright injetado direto (a função exportada do filho) e navegador que não abre.
  {
    const pasta = join(tmp, 'direto')
    mkdirSync(pasta)
    const falso = { chromium: { launch: async () => { throw new Error('Executable doesn\'t exist at /x/chrome') } } }
    const r = await executarTela({ apelido: 'x', pasta, passos: [{ acao: 'abrir', url: `${BASE}/` }], hosts: ['127.0.0.1'], tetoMs: 5000 }, { playwright: falso })
    ok('R12: Chromium que não abre vira bloqueio "navegador" com a dica de instalar', r.ok === false && r.bloqueio === 'navegador' && r.passos[0].detalhe.includes('playwright install'), JSON.stringify(r.passos))
  }
  // R14 — 08/11 (6.4 da REIN): o passo que falha diz o que achou — desabilitado, oculto ou ausente — e o que há na tela.
  {
    const pasta = join(tmp, 'diagnostico')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (passos) => executarTela({ apelido: 'x', pasta: (() => { const d = join(pasta, String(++nRodada)); mkdirSync(d); return d })(), passos: [{ acao: 'abrir', url: BASE + '/nova-os' }, ...passos], hosts: ['127.0.0.1'], tetoMs: 30_000 }, { playwright: PW })
    const d = await rodar([{ acao: 'clicar', alvo: 'Criar OS' }])
    const det = d.passos.at(-1)?.detalhe ?? ''
    ok('R14: botão DESABILITADO não vira "não achei visível": diz que está desabilitado e que não é seletor errado', d.ok === false && det.includes('DESABILITADO') && det.includes('Não é seletor errado') && !det.includes('não achei'), JSON.stringify(d).slice(0, 1500))
    ok('R14: ...e lista o que há na tela: o botão desabilitado com o data-testid e o campo vazio', det.includes('"Criar OS" (DESABILITADO) [data-testid=os-nova-criar]') && det.includes('"Logradouro *" (vazio)') && !det.includes('Excluir'), det)
    const o = await rodar([{ acao: 'clicar', alvo: 'Excluir' }])
    ok('R14: elemento que existe mas está oculto: diz OCULTO', o.ok === false && (o.passos.at(-1)?.detalhe ?? '').includes('OCULTO'), o.passos.at(-1)?.detalhe)
    // O elemento que não existe ("não está na tela agora" + a lista) é o R2b, acima.
    const certo = await rodar([{ acao: 'digitar', alvo: 'rotulo=Logradouro *', texto: 'Rua A' }, { acao: 'clicar', alvo: 'Criar OS' }, { acao: 'conferir', texto: 'OS criada' }])
    ok('R14: preenchido o campo, o mesmo clique passa', certo.ok === true, JSON.stringify(certo.passos.map((x) => x.detalhe ?? x.estado)))
  }
  // R14b — 13/12: readonly, links clicáveis fora do menu, campo hidden e `escolher` que não gasta o teto.
  {
    const pasta = join(tmp, 'diagnostico2')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (passos) => executarTela({ apelido: 'x', pasta: (() => { const d = join(pasta, String(++nRodada)); mkdirSync(d); return d })(), passos: [{ acao: 'abrir', url: BASE + '/campos' }, ...passos], hosts: ['127.0.0.1'], tetoMs: 30_000 }, { playwright: PW })
    const ro = await rodar([{ acao: 'digitar', alvo: 'css=#frete', texto: '99' }])
    const det = ro.passos.at(-1)?.detalhe ?? ''
    ok('R14b: digitar em campo readonly diz SOMENTE LEITURA e que o usuário também não edita (não "outro elemento por cima")', ro.ok === false && det.includes('SOMENTE LEITURA') && det.includes('o usuário também não consegue editá-lo') && !det.includes('outro elemento por cima'), det)
    const lista = await rodar([{ acao: 'clicar', alvo: 'Botao que nao existe' }])
    const d2 = lista.passos.at(-1)?.detalhe ?? ''
    ok('R14b: a lista da falha traz o link do cliente e a linha clicável com seletor curto', d2.includes('"Selecionar" [css=a.clSelecionarCadgeral]') && d2.includes('[css=tr.cltrtab]'), d2)
    ok('R14b: o menu (30 inputs) não tira a vaga do conteúdo: "Frete" e "Observação" aparecem, com o frete marcado SOMENTE LEITURA', d2.includes('"Frete" (SOMENTE LEITURA)') && d2.includes('"Observação" (vazio)'), d2)
    const oc = await rodar([{ acao: 'ler', alvo: 'css=#fin', oculto: true }])
    ok('R14b: ler com oculto:true devolve o valor do input hidden', oc.ok === true && (oc.passos.at(-1)?.lido ?? '').includes('1'), JSON.stringify(oc.passos.at(-1)))
    const semOc = await rodar([{ acao: 'ler', alvo: 'css=#fin' }])
    ok('R14b: sem oculto o hidden segue não lido (só o visível)', semOc.ok === false, JSON.stringify(semOc.passos.at(-1)))
    const clique = await rodar([{ acao: 'clicar', alvo: 'css=.clSelecionarCadgeral' }, { acao: 'conferir', texto: 'cliente escolhido' }])
    ok('R14b: o seletor mostrado pela falha de fato clica', clique.ok === true, JSON.stringify(clique.passos.at(-1)))
  }
  // R16 — o passo `resposta`: a prova de API pela sessão da própria tela (rodada 4 da REIN, 08/11).
  {
    const pasta = join(tmp, 'resposta')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (passos) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + '/os-tela' }, ...passos], hosts: ['127.0.0.1'], tetoMs: 30_000 }, { playwright: PW }).then((r) => ({ r, d }))
    }
    const { r, d } = await rodar([{ acao: 'resposta', url: '/api/os/25', texto: 'pendencia_ctrle' }])
    const p = r.passos.at(-1) ?? {}
    ok('R16: o passo lê o JSON que a tela recebeu e confere o texto', r.ok === true && (p.detalhe ?? '').includes('GET') && (p.detalhe ?? '').includes('HTTP 200') && (p.lido ?? '').includes('975200'), JSON.stringify(r.passos).slice(0, 1200))
    const gravado = existsSync(join(d, 'respostas-api.json')) ? readFileSync(join(d, 'respostas-api.json'), 'utf8') : ''
    ok('R16: respostas-api.json existe, com o dado e sem o token do corpo', gravado.includes('975200') && !gravado.includes('tok-no-corpo-555'), gravado.slice(0, 600))
    const tudo = ['resultado.json', 'resumo.md', 'rede.json', 'respostas-api.json'].map((f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '')).join('\n')
    ok('R16: nenhum arquivo da prova traz o token da sessão, o do corpo ou o do cabeçalho', !tudo.includes('tok-da-sessao-777') && !tudo.includes('tok-no-corpo-555') && !tudo.includes('tok-da-tela-999'))
    const semTexto = await rodar([{ acao: 'resposta', url: '/api/os/25', texto: 'campo-que-nao-existe' }])
    ok('R16: corpo sem o texto pedido falha e mostra o começo do corpo', semTexto.r.ok === false && (semTexto.r.passos.at(-1)?.detalhe ?? '').includes('não contém') && (semTexto.r.passos.at(-1)?.detalhe ?? '').includes('975200'), semTexto.r.passos.at(-1)?.detalhe)
    const nenhuma = await rodar([{ acao: 'resposta', url: '/api/clientes/9', ms: 1500 }])
    const detN = nenhuma.r.passos.at(-1)?.detalhe ?? ''
    ok('R16: rota que a tela não chamou falha e lista as que ela chamou, sem a de sessão', nenhuma.r.ok === false && detN.includes('/api/os/25') && !detN.includes('/api/sessao'), detN)
  }
  // R17 — 10/11 (6.6 da REIN): texto igual atrás da gaveta. O clique e a espera usam o que está na frente; só coberto, o erro diz quem cobre.
  {
    const pasta = join(tmp, 'gaveta')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (url, passos, tetoMs = 30_000) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + url }, ...passos], hosts: ['127.0.0.1'], tetoMs }, { playwright: PW })
    }
    const digitar = { acao: 'digitar', alvo: 'rotulo=Trocar cliente', texto: 'Padaria' }
    const c = await rodar('/gaveta', [digitar, { acao: 'clicar', alvo: 'Padaria Pão Quente' }, { acao: 'conferir', texto: 'escolheu a da gaveta' }])
    ok('R17: clicar sem esperar antes pega a sugestão da gaveta quando ela chega, não a linha coberta de trás', c.ok === true, JSON.stringify(c.passos.map((x) => x.detalhe ?? x.estado)))
    ok('R17: ...e o detalhe diz que ignorou a coberta', (c.passos[2]?.detalhe ?? '').includes('coberta'), c.passos[2]?.detalhe)
    const e = await rodar('/gaveta', [digitar, { acao: 'esperar', alvo: 'Padaria Pão Quente Teste C7', ms: 6000 }, { acao: 'conferir', texto: 'Padaria' }])
    // A sugestão chega 400 ms depois da ÚLTIMA tecla; parte disso passa dentro do próprio `digitar` (deu 292 ms numa rodada lenta).
    // O que se prova é não passar em ~20 ms pela linha de trás — 150 ms separa os dois com folga.
    const msEspera = e.passos[2]?.ms ?? 0
    ok('R17: esperar o texto só passa quando a sugestão da frente chega (não em 20 ms pela linha de trás)', e.ok === true && msEspera >= 150, `ms=${msEspera} ${JSON.stringify(e.passos.map((x) => x.detalhe ?? x.estado))}`)
    const s = await rodar('/gaveta?sem=1', [digitar, { acao: 'clicar', alvo: 'Padaria Pão Quente' }])
    const detS = s.passos.at(-1)?.detalhe ?? ''
    ok('R17: só o texto coberto: o clique falha dizendo COBERTO e quem cobre (a gaveta), sem clicar atrás', s.ok === false && detS.includes('COBERTO') && detS.includes('drawer') && !detS.includes('clicou na lista'), detS)
    const se = await rodar('/gaveta?sem=1', [digitar, { acao: 'esperar', alvo: 'Padaria Pão Quente Teste C7', ms: 2000 }])
    const detSe = se.passos.at(-1)?.detalhe ?? ''
    ok('R17: só o texto coberto: a espera falha dizendo que está coberto', se.ok === false && detSe.includes('coberto'), detSe)
  }
  // R18 — 10/11 (card do Cliente): o passo `janela` muda a largura para os passos seguintes.
  {
    const d = join(tmp, 'janela')
    mkdirSync(d)
    const r = await executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + '/largura' }, { acao: 'conferir', texto: 'computador' }, { acao: 'janela', largura: 390, altura: 844 }, { acao: 'conferir', texto: 'celular 390' }], hosts: ['127.0.0.1'], tetoMs: 30_000 }, { playwright: PW })
    ok('R18: janela 390 px troca o layout para celular, e o detalhe diz a medida', r.ok === true && (r.passos[2]?.detalhe ?? '').includes('390×844'), JSON.stringify(r.passos.map((x) => x.detalhe ?? x.estado)))
  }
  // R19 — 10/11 (Novo cliente): `medir` lê o estilo calculado e a rolagem horizontal, que a foto não prova.
  {
    const pasta = join(tmp, 'medir')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (url, passos) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + url }, ...passos], hosts: ['127.0.0.1'], tetoMs: 30_000 }, { playwright: PW })
    }
    const e = await rodar('/estilo', [{ acao: 'medir', alvo: 'Novo cliente' }, { acao: 'medir', alvo: 'Novo endereço' }, { acao: 'medir', alvo: 'Outro botão', propriedades: ['font-size', 'color'] }])
    const [, a, b, c] = e.passos.map((x) => x.detalhe ?? '')
    const valores = (d) => d.slice(d.lastIndexOf(' · ') + 3)
    ok('R19: medir lê o estilo calculado do elemento (tamanho, caixa, cor)', e.ok === true && a.includes('font-size: 10px') && a.includes('text-transform: uppercase') && a.includes('color: rgb(90, 90, 90)') && a.includes('[data-testid=novo-cliente]'), a)
    ok('R19: ...e dois botões de mesmo estilo dão os mesmos valores (a QA compara)', valores(a) === valores(b), `${valores(a)}
${valores(b)}`)
    ok('R19: propriedades escolhidas: só elas, e o valor diferente aparece', c.includes('font-size: 13px') && c.includes('color: rgb(0, 0, 200)') && !c.includes('text-transform'), c)
    const r = await rodar('/estilo', [{ acao: 'janela', largura: 390, altura: 844 }, { acao: 'medir' }, { acao: 'medir', semRolagem: true }])
    const det = r.passos[2]?.detalhe ?? ''
    ok('R19: em 390 px, medir sem alvo diz a rolagem e quem passa da borda (o campo largo)', det.includes('ROLAGEM') && det.includes('passam da borda') && det.includes('<input'), det)
    ok('R19: ...e com semRolagem: true o passo FALHA', r.ok === false && (r.passos[3]?.detalhe ?? '').includes('há rolagem horizontal'), r.passos[3]?.detalhe)
    const s = await rodar('/estilo?cabe=1', [{ acao: 'janela', largura: 390 }, { acao: 'medir', semRolagem: true }])
    ok('R19: página que cabe: semRolagem passa e diz que cabe', s.ok === true && (s.passos[2]?.detalhe ?? '').includes('a página cabe'), s.passos[2]?.detalhe)
    // R20 (11/11, 7.3): semRolagem com alvo mede só o elemento — a tabela que rola em outra parte não reprova o formulário.
    const pg = await rodar('/rolagem', [{ acao: 'janela', largura: 390 }, { acao: 'medir', semRolagem: true }])
    ok('R20: a página inteira acusa a tabela que rola de lado', pg.ok === false && (pg.passos[2]?.detalhe ?? '').includes('.tabela'), pg.passos[2]?.detalhe)
    const so = await rodar('/rolagem', [{ acao: 'janela', largura: 390 }, { acao: 'medir', alvo: 'css=[data-testid=form-endereco]', semRolagem: true }])
    const dso = so.passos[2]?.detalhe ?? ''
    ok('R20: com alvo, só o formulário: passa e diz que mediu só dentro dele', so.ok === true && dso.includes('medi só dentro de <form') && !dso.includes('.tabela'), dso)
    const lg = await rodar('/rolagem?largo=1', [{ acao: 'janela', largura: 390 }, { acao: 'medir', alvo: 'css=[data-testid=form-endereco]', semRolagem: true }])
    ok('R20: formulário que estoura a janela: o passo com alvo FALHA e aponta o campo', lg.ok === false && (lg.passos[2]?.detalhe ?? '').includes('<input'), lg.passos[2]?.detalhe)
    // R21 (12/11, 7.6b): o conferir que falha depois de um Salvar sem efeito diz o erro de validação, mesmo fora da vista.
    const sv = await rodar('/salvar-erro', [{ acao: 'clicar', alvo: 'Salvar' }, { acao: 'conferir', texto: 'Cliente cadastrado', ms: 800 }])
    const dsv = sv.passos[2]?.detalhe ?? ''
    ok('R21: o conferir que falha lista o erro do campo e diz que está fora da vista', sv.ok === false && dsv.includes('Razão social') && dsv.includes('Informe a razão social') && dsv.includes('FORA DA VISTA'), dsv)
    const sem = await rodar('/estilo?cabe=1', [{ acao: 'conferir', texto: 'não existe', ms: 300 }])
    ok('R21: sem erro de validação na página, o detalhe não ganha a parte dos erros', sem.ok === false && !(sem.passos[1]?.detalhe ?? '').includes('erros de validação'), sem.passos[1]?.detalhe)
  }
  // R22 (14/12, DANFE da 22577): a tela entrega um ARQUIVO. Antes o passo morria em "Download is starting" e a QA fechou 0 de 9.
  {
    const pasta = join(tmp, 'r22')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (passos) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos, hosts: ['127.0.0.1'], tetoMs: 60_000 }, { playwright: PW }).then((r) => ({ r, d }))
    }
    const det = (r, i) => r.passos[i]?.detalhe ?? ''
    const estados = (r) => JSON.stringify(r.passos.map((p) => [p.acao, p.estado, p.detalhe]))
    // O leitor de PDF (poppler) é da máquina: sem ele o arquivo fica salvo e o passo diz o que falta — as duas situações são testadas.
    const temLeitor = spawnSync('pdftotext', ['-v']).error === undefined
    console.log(`     (leitor de PDF nesta máquina: ${temLeitor ? 'sim' : 'NÃO — os casos de texto do PDF conferem a mensagem de falta'})`)
    if (temLeitor) {
      const { r, d } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/danfe.pdf` }, { acao: 'ler' }, { acao: 'ler', pagina: 2 }, { acao: 'conferir', texto: 'descrição do produto / serviço', pagina: 2 }, { acao: 'conferir', texto: 'REGIME ESPECIAL', ausente: true }, { acao: 'ler', alvo: 'VALOR TOTAL DA NOTA' }, { acao: 'foto', nome: 'tela' }, { acao: 'foto', nome: 'pagina-2', pagina: 2 }])
      ok('R22: abrir o endereço do PDF passa, e os passos seguintes leem o arquivo', r.ok === true, estados(r))
      ok('R22: o abrir diz que veio um arquivo, com as páginas e as fotos', /veio um ARQUIVO.*"DANFE 303\.pdf" \(PDF, 2 página\(s\).*arquivo-01-p1\.png, arquivo-01-p2\.png/s.test(det(r, 0)), det(r, 0))
      ok('R22: ler traz as páginas em linhas, com acento', r.passos[1].emLinhas === true && r.passos[1].lido.includes('=== página 1 de 2 ===') && r.passos[1].lido.includes('DESCRIÇÃO DO PRODUTO / SERVIÇO') && r.passos[1].lido.includes('=== página 2 de 2 ==='), r.passos[1].lido)
      ok('R22: ler pagina 2 traz só ela; ler com alvo traz o trecho', r.passos[2].lido.includes('FOLHA 2/2') && !r.passos[2].lido.includes('FOLHA 1/2') && r.passos[5].lido.includes('--- página 2, linha'), `${r.passos[2].lido}\n${r.passos[5].lido}`)
      const naPasta = readdirSync(d)
      ok('R22: uma foto por página e as cópias com o nome pedido', ['arquivo-01-p1.png', 'arquivo-01-p2.png', 'tela.png', 'pagina-2.png'].every((f) => naPasta.includes(f) && statSync(join(d, f)).size > 2000), naPasta.join(' '))
      ok('R22: o PDF e o texto dele ficam em arquivos/, e o resultado e o resumo os citam', readdirSync(join(d, 'arquivos')).join(' ') === '01-DANFE-303.pdf 01-DANFE-303.pdf.txt' && /arquivos\/01-DANFE-303\.pdf \(PDF, 2 página\(s\)/.test((r.arquivos ?? []).join()) && readFileSync(join(d, 'resumo.md'), 'utf8').includes('    texto do arquivo:\n    | [DANFE 303.pdf'), readdirSync(join(d, 'arquivos')).join(' '))
      const { r: nao } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/danfe.pdf` }, { acao: 'conferir', texto: 'REGIME ESPECIAL' }])
      ok('R22: conferir que não acha falha dizendo o arquivo', nao.ok === false && /não achei .* em "DANFE 303\.pdf" \(arquivo baixado\)/.test(det(nao, 1)), det(nao, 1))
    } else {
      const { r, d } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/danfe.pdf` }, { acao: 'ler' }])
      ok('R22: sem o leitor de PDF, o arquivo fica salvo e o ler falha dizendo o que falta', r.ok === false && r.passos[0].estado === 'ok' && det(r, 0).includes('NÃO LIDO') && det(r, 1).includes('poppler-utils') && existsSync(join(d, 'arquivos', '01-DANFE-303.pdf')), estados(r))
    }
    const { r: c } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/tela` }, { acao: 'conferir', texto: 'NF-e 303 autorizada' }, { acao: 'clicar', alvo: 'Imprimir DANFE' }, { acao: 'conferir', texto: 'NF-e 303 autorizada', ausente: !temLeitor ? undefined : true }, { acao: 'clicar', alvo: 'Exportar CSV' }, { acao: 'ler' }, { acao: 'foto' }, { acao: 'clicar', alvo: 'Notas fiscais' }, { acao: 'conferir', texto: 'NF-e 303 autorizada' }])
    if (temLeitor) ok('R22: o clique que baixa põe o arquivo na frente, e mexer na tela devolve a tela', c.ok === true && det(c, 2).includes('veio um ARQUIVO') && c.passos[8].estado === 'ok', estados(c))
    else ok('R22: o clique que baixa diz que veio um arquivo (não lido, sem o leitor)', det(c, 2).includes('veio um ARQUIVO') && det(c, 2).includes('NÃO LIDO'), estados(c))
    if (temLeitor) ok('R22: arquivo montado pela página (blob) é texto, com o nome saneado, e a foto dele não falha', /relatorio-de-vendas\.csv/.test((c.arquivos ?? []).join()) && (c.passos[5].lido ?? '').includes('col1;col2') && det(c, 6).includes('não tem foto'), estados(c))
    const { r: aba } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/tela` }, { acao: 'clicar', alvo: 'DANFE em nova aba' }, { acao: 'ler', pagina: 1 }])
    ok('R22: PDF aberto em nova aba também é recebido', det(aba, 1).includes('veio um ARQUIVO') && (temLeitor ? aba.ok === true : det(aba, 2).includes('poppler-utils')), estados(aba))
    const { r: fora, d: dFora } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/tela` }, { acao: 'clicar', alvo: 'XML de outro host' }, { acao: 'ler', arquivo: 'nota' }])
    ok('R22: arquivo de host fora da lista não é baixado', fora.ok === false && !existsSync(join(dFora, 'arquivos')) && (fora.arquivos ?? []).length === 0 && fora.navegacoesBloqueadas.some((u) => u.includes('localhost')), `${estados(fora)} ${JSON.stringify(fora.navegacoesBloqueadas)}`)
    const { r: x, d: dx } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/nota.xml` }, { acao: 'ler' }, { acao: 'ler', alvo: '<total>' }, { acao: 'conferir', texto: '<vNFTot>670.12</vNFTot>' }, { acao: 'foto', nome: 'tela' }])
    ok('R22: XML baixado: uma tag por linha, o trecho dos totais, conferir, e a foto que não existe não falha a prova', x.ok === true && /\n\s+<vNF>654\.58<\/vNF>\n/.test(x.passos[1].lido) && x.passos[2].lido.includes('<vNFTot>670.12</vNFTot>') && !readdirSync(dx).includes('tela.png'), estados(x))
    const { r: z, d: dz } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/lote.zip` }, { acao: 'ler' }, { acao: 'conferir', texto: '<vNFTot>670.12</vNFTot>', arquivo: 'nota-303.xml' }])
    const dentro = existsSync(join(dz, 'arquivos')) ? readdirSync(join(dz, 'arquivos')) : []
    ok('R22: zip baixado: a lista do que há dentro, o XML de dentro conferido', z.ok === true && z.passos[1].lido.includes('lote danfes.zip · zip · 3 arquivo(s)]') && z.passos[1].lido.includes('- "logo.bin" (binário') && z.passos[1].lido.includes('"../../fora/nota-303.xml" (XML'), estados(z))
    ok('R22: nem o nome que o servidor sugere nem o de dentro do zip saem da pasta da prova', dentro.includes('01-etc_lote-danfes.zip') && !existsSync(join(pasta, 'fora')) && !existsSync(join(tmp, 'fora')) && dentro.every((f) => !f.includes('..')), dentro.join(' '))
    const { r: sem } = await rodar([{ acao: 'abrir', url: `${BASE}/baixar/tela` }, { acao: 'ler', pagina: 1 }])
    ok('R22: `pagina` sem arquivo baixado na frente é recusada com a explicação', sem.ok === false && det(sem, 1).includes('não há nenhum na frente'), det(sem, 1))
  }
  // R23 — 23/12 (janela do item do Ctrl-e): iframe do mesmo site por cima da página. Lê o conteúdo, age nele (abas, botões), diz onde agiu, e
  // nunca toca em iframe de outro site nem em CAPTCHA. Estrutura igual à do `openModal` do `js/modalnew.js`.
  {
    const pasta = join(tmp, 'janela-interna')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (url, passos, tetoMs = 40_000) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + url }, ...passos], hosts: ['127.0.0.1'], tetoMs }, { playwright: PW })
    }
    const det = (r, i) => r.passos[i]?.detalhe ?? ''
    const estados = (r) => JSON.stringify(r.passos.map((x) => x.detalhe ?? x.estado))
    const m = await rodar('/janela-item', [
      { acao: 'clicar', alvo: 'Produto Parafuso 7' },
      { acao: 'esperar', alvo: 'Saldo em estoque', ms: 4000 },
      { acao: 'ler' },
      { acao: 'clicar', alvo: 'Preços' },
      { acao: 'ler', alvo: 'css=#p' },
      { acao: 'conferir', texto: 'Preço de venda: 19,90' },
      { acao: 'clicar', alvo: 'papel=button:Salvar' },
      { acao: 'conferir', texto: 'salvou na janela', alvo: 'css=#st' },
      { acao: 'conferir', texto: 'salvou no fundo', ausente: true },
      { acao: 'clicar', alvo: 'Detalhar' },
      { acao: 'conferir', texto: 'detalhou o histórico', alvo: 'css=#x' },
      { acao: 'ler' }
    ])
    const lidoTela = m.passos[3]?.lido ?? ''
    ok('R23a: a janela abre por clique no fundo, e o texto que só existe no iframe é lido, com o cabeçalho (só o caminho, sem a query)', m.ok === true && lidoTela.includes('[janela interna: /info-produto] ') && lidoTela.includes('Saldo em estoque: 42 unidades') && !lidoTela.includes('idtprod') && !lidoTela.includes('sig-secreto'), `${estados(m)}\n${lidoTela}`)
    ok('R23a: a janela vem ANTES do resto da tela e o texto dela não se repete', lidoTela.indexOf('[janela interna: /info-produto]') === 0 && lidoTela.indexOf('[resto da tela]') > lidoTela.indexOf('Saldo em estoque') && lidoTela.split('Saldo em estoque').length === 2, lidoTela)
    ok('R23a: o campo de senha da janela nunca é lido', !m.passos.some((x) => String(x.lido ?? '').includes('senha-na-janela-777')))
    ok('R23a: clicar na aba "Preços" (dentro do iframe) mostra o conteúdo dela, lido com alvo e sem alvo', det(m, 5).includes('na janela interna /info-produto') && (m.passos[5]?.lido ?? '').includes('Preço de venda: 19,90'), estados(m))
    ok('R23b: o mesmo "Salvar" (e o mesmo #st) no fundo e na janela modal: o clique vale na janela, e o fundo não foi tocado', m.passos[8]?.estado === 'ok' && m.passos[9]?.estado === 'ok', estados(m))
    ok('R23g: o resultado do passo diz que clicou na janela interna (e qual)', det(m, 4).includes('na janela interna /info-produto') && det(m, 7).includes('na janela interna /info-produto') && det(m, 8).includes('na janela interna /info-produto'), estados(m))
    ok('R23g: ler a tela diz que há janela interna lida; conferir sem alvo diz em qual achou o texto', det(m, 3).includes('janela interna lida') && det(m, 6).includes('na janela interna /info-produto'), estados(m))
    ok('R23d: iframe dentro de iframe: o texto vem com o cabeçalho próprio e o botão de dentro é clicado, com o resultado dizendo o caminho do mais interno', lidoTela.includes('[janela interna: /aba-interna] Histórico interno 99') && m.passos[10]?.estado === 'ok' && det(m, 10).includes('na janela interna /aba-interna') && m.passos[11]?.estado === 'ok', `${estados(m)}\n${lidoTela}`)

    // (c) iframe comum: o alvo que está no principal é clicado no principal; o que só existe no iframe, nele.
    const c = await rodar('/iframe-comum', [
      { acao: 'clicar', alvo: 'papel=button:Salvar' },
      { acao: 'conferir', texto: 'salvou no fundo', alvo: 'css=#st' },
      { acao: 'clicar', alvo: 'Preços' },
      { acao: 'conferir', texto: 'Preço de venda: 19,90' }
    ])
    ok('R23c: iframe comum (não modal): o alvo que existe no principal age no principal, sem aviso de janela', c.ok === true && !det(c, 1).includes('janela interna') && c.passos[2]?.estado === 'ok', estados(c))
    ok('R23c: ...e o que só existe no iframe comum é achado nele, dizendo onde', det(c, 3).includes('na janela interna /info-produto') && c.passos[4]?.estado === 'ok', estados(c))

    // (e) outro site: não lido, não tocado, só a linha de aviso.
    const o = await rodar('/outro-site', [{ acao: 'ler' }, { acao: 'clicar', alvo: 'Entrar fora' }])
    const lidoO = o.passos[1]?.lido ?? ''
    ok('R23e: iframe de outro site: só a linha dizendo que existe, com o host, e o texto dele não é lido', /\[janela interna de outro site: localhost:\d+, não lida\]/.test(lidoO) && !lidoO.includes('Segredo do outro site'), lidoO)
    ok('R23e: ...e o botão dele não é clicado (o passo falha e o servidor não recebeu toque)', o.ok === false && o.passos[2]?.estado !== 'ok' && envios.toqueFora === 0, `${estados(o)} toques=${envios.toqueFora}`)
    const cap = await rodar('/login-captcha', [{ acao: 'clicar', alvo: 'Entrar' }, { acao: 'esperar', ms: 400 }, { acao: 'ler' }, { acao: 'clicar', alvo: 'Selecione os semáforos' }])
    ok('R23e: CAPTCHA (mesmo site, mas CAPTCHA): só detectado, nunca lido nem tocado', /\[janela interna de CAPTCHA: [^\]]+, não lida\]/.test(cap.passos[3]?.lido ?? '') && !(cap.passos[3]?.lido ?? '').includes('Selecione os semáforos') && cap.passos[4]?.estado !== 'ok', estados(cap))

    // (f) invisível, de tamanho zero, escondido e vazio: nada entra.
    const iv = await rodar('/iframe-invisivel', [{ acao: 'ler' }])
    const lidoIv = iv.passos[1]?.lido ?? ''
    ok('R23f: iframe invisível, de tamanho zero, escondido ou vazio não entra no texto', iv.ok === true && !lidoIv.includes('janela interna') && !lidoIv.includes('Ficha do produto') && lidoIv.includes('Página com iframes que não se veem'), lidoIv)
  }
  // R24 — 28/12: o passo `mapa` lista o que há de usável, com o alvo pronto para o passo seguinte.
  {
    const pasta = join(tmp, 'mapa')
    mkdirSync(pasta)
    let nRodada = 0
    const rodar = (url, passos) => {
      const d = join(pasta, String(++nRodada))
      mkdirSync(d)
      return executarTela({ apelido: 'x', pasta: d, passos: [{ acao: 'abrir', url: BASE + url }, ...passos], hosts: ['127.0.0.1'], tetoMs: 60_000 }, { playwright: PW }).then((r) => ({ r, d }))
    }
    const { r, d } = await rodar('/mapa', [{ acao: 'mapa' }])
    const mapa = r.passos.at(-1)?.lido ?? ''
    const alvoDe = (trecho) => mapa.split('\n').find((l) => l.includes(trecho))?.split(' | alvo: ')[1]
    ok('R24: lista campo, select, textarea, botão e link visíveis, com o tipo e o valor', r.ok === true && mapa.includes('campo de texto "Razão social" name=razao id=razao valor="ACME"') && mapa.includes('select "Natureza" name=natureza escolhida="Venda" opções=["Venda", "Devolução"') && mapa.includes('+2]') && mapa.includes('textarea "Observação"') && mapa.includes('botão "Gravar nota"') && mapa.includes('link "Ajuda"') && mapa.includes('(desabilitado)') && mapa.includes('(só leitura)'), mapa || JSON.stringify(r.passos))
    ok('R24: não mostra valor de senha, nem campo oculto, nem elemento invisível, nem href', !mapa.includes('segredo-da-tela') && !mapa.includes('valor-escondido') && !mapa.includes('codinterno') && !mapa.includes('Botão invisível') && !mapa.includes('Também invisível') && !mapa.includes('token=') && mapa.includes('campo de senha "Senha"'), mapa)
    ok('R24: o resumo mostra o mapa em linhas, e o detalhe conta os elementos', readFileSync(join(d, 'resumo.md'), 'utf8').includes('mapa da tela:\n    | ') && /\d+ de \d+ elemento/.test(r.passos.at(-1)?.detalhe ?? ''), r.passos.at(-1)?.detalhe)
    const usar = await rodar('/mapa', [
      { acao: 'digitar', alvo: alvoDe('"Razão social"') ?? 'x', texto: 'Padaria' },
      { acao: 'escolher', alvo: alvoDe('"Natureza"') ?? 'x', opcao: 'Devolução' },
      { acao: 'digitar', alvo: alvoDe('name=item[0]') ?? 'x', texto: '7' },
      { acao: 'clicar', alvo: alvoDe('"Gravar nota"') ?? 'x' },
      { acao: 'conferir', texto: 'gravado Padaria/dev/7' },
      { acao: 'clicar', alvo: alvoDe('"Excluir item" name=segundo') ?? 'x' },
      { acao: 'conferir', texto: 'excluiu o segundo' }
    ])
    ok('R24: os alvos do mapa funcionam num passo seguinte, inclusive com nome repetido na tela', usar.r.ok === true, `${mapa}\n${JSON.stringify(usar.r.passos.map((x) => x.detalhe ?? x.estado))}`)
    const regiao = await rodar('/mapa', [{ acao: 'mapa', alvo: 'css=#rodape' }])
    const lidoR = regiao.r.passos.at(-1)?.lido ?? ''
    ok('R24: `alvo` restringe o mapa à região', regiao.r.ok === true && lidoR.includes('Gravar nota') && !lidoR.includes('Razão social'), lidoR)
    const sem = await rodar('/mapa', [{ acao: 'mapa', alvo: 'css=#nao-existe' }])
    ok('R24: região que não existe falha o passo', sem.r.ok === false && sem.r.passos.at(-1)?.estado === 'falhou', JSON.stringify(sem.r.passos.at(-1)))
    const muitos = await rodar('/mapa?muitos=1', [{ acao: 'mapa', limite: 20 }])
    const lidoM = muitos.r.passos.at(-1)?.lido ?? ''
    ok('R24: respeita o `limite` e diz quantos ficaram de fora', lidoM.split('\n').filter((l) => l.startsWith('- ')).length === 20 && /\(\+\d+ elementos não listados/.test(lidoM), lidoM)
    const janela = await rodar('/mapa-janela', [{ acao: 'mapa' }])
    const lidoJ = janela.r.passos.at(-1)?.lido ?? ''
    ok('R24: a janela interna entra no mapa, dizendo onde', janela.r.ok === true && lidoJ.includes('[na janela interna /mapa') && lidoJ.includes('Razão social'), lidoJ)
  }
  // R13 — nada sobrou de pé.
  await new Promise((ok2) => setTimeout(ok2, 1500))
  const depois = contarChromium()
  ok('nenhum Chromium sobrou rodando depois da bateria', depois <= antes, `antes ${antes}, depois ${depois}`)
} finally {
  srv.close()
  srv.closeAllConnections?.()
  rmSync(tmp, { recursive: true, force: true })
}
console.log(`\n${total - falhas}/${total} (na VPS)${falhas ? `, ${falhas} FALHARAM` : ''}`)
process.exit(falhas ? 1 : 0)
