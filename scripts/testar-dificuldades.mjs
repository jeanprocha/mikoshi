#!/usr/bin/env node
/**
 * TESTE SECO do REGISTRO DE DIFICULDADES (`ponte/dificuldades.mjs`, 23/12). Sem rede, sem SDK e sem VPS: a casa é uma pasta em
 * `os.tmpdir()` e o modelo é um dublê que lê o pedido e responde o que o teste combinou.
 *
 * O que prova: a normalização (a mesma chave para mensagens que só diferem em caminho, número e aspas); os sinais da máquina de um
 * `sessao.jsonl` montado aqui (recusa, falha de ferramenta, impasse, `vezes`, papel); a trava de propósito que nasce `de-proposito`; os
 * indicadores; as atividades puladas (em andamento, rodada de teste, sem `sessao.jsonl`, de outro projeto, antes do `--desde`); a marca que
 * impede a segunda gravação; as lições com o modelo fingido (grupo existente, grupo novo, resposta inválida, falha do modelo); `semModelo`;
 * `ensaio`; `marcar` e `voltou`; `juntar`; a página (seções, ordem, teto de 250 linhas); a linha corrompida; a trava da varredura; o
 * disparo em processo solto; a CLI (argumentos, saídas e o processo de verdade).
 *
 * Rode com `npm run test:dificuldades`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as D from '../ponte/dificuldades.mjs'

const MODULO = fileURLToPath(new URL('../ponte/dificuldades.mjs', import.meta.url))
const raiz = mkdtempSync(join(tmpdir(), 'dificuldades-'))
let falhas = 0
function ok(condicao, descricao, detalhe = '') {
  if (condicao) console.log(`  OK   - ${descricao}`)
  else {
    falhas++
    console.log(`  FALHOU - ${descricao}${detalhe ? `\n         ${String(detalhe).replace(/\n/g, '\n         ')}` : ''}`)
  }
}
const j = (v) => JSON.stringify(v)
let contador = 0
/** Uma casa nova por bloco: o registro de um não contamina o outro. */
function novoHome() {
  const home = join(raiz, `h${++contador}`)
  mkdirSync(join(home, 'tasks', 'rein'), { recursive: true })
  mkdirSync(join(home, 'backlog'), { recursive: true })
  return home
}
const agora = () => new Date('2026-12-20T12:00:00Z')
const registro = (home) => join(home, 'tasks', 'rein', 'dificuldades.jsonl')
const linhasDoRegistro = (home) => (existsSync(registro(home)) ? readFileSync(registro(home), 'utf8').split('\n').filter(Boolean) : [])
const objetosDoRegistro = (home) => linhasDoRegistro(home).map((l) => JSON.parse(l))
const pagina = (home) => join(home, 'tasks', 'rein', 'dificuldades.md')
const marca = (home, slug) => join(home, 'backlog', slug, 'observacoes', 'dificuldades-registradas.json')

const t = (min, dia = '01') => `2026-12-${dia}T10:${String(min).padStart(2, '0')}:00.000Z`

/** Uma atividade em `backlog/` com o `sessao.jsonl` dado. */
function atividade(home, slug, { estado = 'concluida', teste, apelido = 'rein', eventos = [], semSessao = false, concluidaEm = '2026-12-01T12:00:00.000Z' } = {}) {
  const pasta = join(home, 'backlog', slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, apelido, estado, ...(teste ? { teste } : {}), titulo: slug, criadaEm: '2026-12-01T09:00:00.000Z', concluidaEm }), 'utf8')
  if (!semSessao) writeFileSync(join(pasta, 'sessao.jsonl'), `${eventos.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8')
  return pasta
}

// Um sessao.jsonl com os três tipos de problema. As duas recusas do Bash só diferem em caminho, número e aspas (a MESMA chave);
// a de revisão é de propósito; a falha do `executar_fase` é de execução; a do `escrever_spec` é recusa de regra da plataforma.
const EVENTOS = [
  { em: t(0), event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'lê "/home/jean/atividades/rein-a/provas/x.png" fora de /home/jean/atividades/rein-a (tentativa 3)', ator: 'qa' },
  { em: t(1), event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'lê "/home/jean/atividades/rein-b/provas/y.png" fora de /home/jean/atividades/rein-b (tentativa 12)', ator: 'qa' },
  { em: t(2), event: 'permissao-decidida', toolName: 'Bash', acao: 'estacionar', motivo: 'lê "/tmp/z" fora de /home/jean/atividades/rein-c (tentativa 7)', ator: 'dev' },
  { em: t(3), event: 'permissao-decidida', toolName: 'Edit', acao: 'estacionar', motivo: 'esta sessão é de REVISÃO e só lê — relate o achado com arquivo e linha', ator: 'revisor' },
  { em: t(4), event: 'permissao-decidida', toolName: 'Read', acao: 'liberar', motivo: 'leitura', ator: 'dev' },
  { em: t(5), event: 'ferramenta-resultado', nome: 'mcp__arquiteta__escrever_spec', ok: false, resumo: 'Recusado: o critério C3 não tem prova (veja a fase 2).', ator: 'po' },
  { em: t(6), event: 'ferramenta-resultado', nome: 'mcp__arquiteta__escrever_spec', ok: false, resumo: 'Recusado: o critério C7 não tem prova (veja a fase 9).', ator: 'po' },
  { em: t(7), event: 'ferramenta-resultado', nome: 'mcp__arquiteta__executar_fase', ok: false, resumo: 'o executor caiu depois de 300 s sem resposta', ator: 'techlead' },
  { em: t(8), event: 'ferramenta-resultado', nome: 'mcp__arquiteta__marcar_fase', ok: true, resumo: 'ok', ator: 'dev' },
  { em: t(9), event: 'impasse', ator: 'dev', motivo: 'sem progresso há 20 min na fase 4', minutos: 20 }
]

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# normalização')
{
  const a = D.normalizarMensagem('lê "/home/jean/atividades/rein-a/provas/x.png" fora de /home/jean/atividades/rein-a (tentativa 3)')
  const b = D.normalizarMensagem('lê "/home/jean/atividades/rein-b/provas/y.png" fora de /home/jean/atividades/rein-b (tentativa 12)')
  ok(a === b, 'mensagens que só diferem em caminho, número e aspas dão a mesma chave', j([a, b]))
  ok(D.normalizarMensagem('falhou o commit 3fa9c21 na fase 4') === D.normalizarMensagem('falhou o commit b81d00e5 na fase 11'), 'hash de commit e número saem da chave')
  ok(D.normalizarMensagem('a atividade rein-corrige-nota-fiscal-3 parou') === D.normalizarMensagem('a atividade rein-outra-coisa-9 parou'), 'slug de atividade sai da chave')
  ok(D.normalizarMensagem("o arquivo 'a.txt' sumiu e `b.txt` também") === D.normalizarMensagem("o arquivo 'zz.md' sumiu e `qq.md` também"), 'aspas simples e crase também')
  ok(D.normalizarMensagem('copia C:\\Users\\jean\\x.txt para backlog/rein-a/provas/p.png') === 'copia <caminho> para <caminho>', 'caminho do Windows e da pasta da atividade', D.normalizarMensagem('copia C:\\Users\\jean\\x.txt para backlog/rein-a/provas/p.png'))
  ok(D.normalizarMensagem('use e/ou outro') === 'use e/ou outro', 'barra solta (e/ou) não vira caminho')
  ok(D.normalizarMensagem('a recusa A não é a recusa B') !== D.normalizarMensagem('a recusa A é a recusa B'), 'o que muda o sentido continua mudando a chave')
  ok(D.normalizarMensagem('x'.repeat(500)).length <= 200, 'corta em 200 caracteres')
  ok(D.normalizarMensagem(undefined) === '' && D.normalizarMensagem({ a: 1 }) === '{"…":N}', 'valor que não é texto não lança', D.normalizarMensagem({ a: 1 }))
  ok(D.motivoDeProposito('esta sessão é de OBSERVAÇÃO e só lê') && D.motivoDeProposito('teto de 6 observações por perna (dev), chamada 7') && D.motivoDeProposito('arquivo de segredo: /x/.env') && D.motivoDeProposito('a ferramenta não é do papel qa; as deste papel são: x') && D.motivoDeProposito('merge estando em "main" — piso permanente'), 'os padrões de propósito')
  ok(!D.motivoDeProposito('lê fora da pasta da atividade') && !D.motivoDeProposito(''), 'recusa comum não é de propósito')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# a chave é o começo da mensagem, sem enfeite (medido nas atividades reais em 23/12)')
{
  // A mensagem inteira como chave dava um grupo por caso: o fim dela muda com o passo, a consulta, o critério.
  const tela = (resto) => D.chaveDaMensagem(`Prova de tela: FALHOU no passo 7 (clicar) — 6 passo(s) ok antes, 41 s. Gravada em: /home/x/backlog/rein-a/provas/tela-3 ${resto}`)
  ok(tela('login 1 · abrir {{url}} → ok') === tela('abrir a janela do item e esperar o botão Salvar, que nunca aparece'), 'a mesma falha de tela com fins diferentes dá a mesma chave', j([tela('a'), tela('b')]))
  ok(tela('x') !== D.chaveDaMensagem('Prova de tela: FALHOU no passo 2 (ler) — 1 passo(s) ok antes, 9 s.'), 'clicar e ler continuam grupos diferentes')
  const sql = (consulta, erro) => D.chaveDaMensagem(`a consulta falhou: -------------- ${consulta} -------------- ${erro}`)
  ok(sql('SELECT a, b FROM t LIMIT 5', "ERROR 1054 (42S22) at line 1: Unknown column 'a' in 'field list'") === sql('SELECT zz FROM outra WHERE id=9 LIMIT 100', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'field list'"), 'consultas diferentes com o mesmo erro do banco: a mesma chave')
  ok(sql('SELECT a FROM t', "ERROR 1054 (42S22) at line 1: Unknown column 'a' in 'field list'") !== sql('SELECT a FROM t', "ERROR 1146 (42S02) at line 1: Table 'x.t' doesn't exist"), 'erros diferentes do banco: chaves diferentes')
  ok(/^a consulta falhou: <consulta> ERROR N/.test(sql('SELECT 1', 'ERROR 1064 (42000) at line 1: You have an error')), 'a consulta vira <consulta>', sql('SELECT 1', 'ERROR 1064 (42000) at line 1: You have an error'))
  ok(D.chaveDaMensagem('a consulta falhou: -------------- SELECT 1 FROM t') === 'a consulta falhou: <consulta>', 'consulta cortada antes de fechar também vira <consulta>')
  const plano = (resto) => D.chaveDaMensagem(`plano recusado, nada foi gravado: - fase ${resto}`)
  ok(plano('2 ("Tela") atende C3 (tela) sem comoProvar: diga a chamada') === plano('5 ("API do Core") atende C1 (tela), C2 (tela) e C9 (tela) sem comoProvar: diga a chamada'), 'o começo genérico sai e a lista de critérios vira um só', j([plano('2 ("Tela") atende C3 (tela) sem comoProvar: diga a chamada'), plano('5 ("API do Core") atende C1 (tela), C2 (tela) e C9 (tela) sem comoProvar: diga a chamada')]))
  ok(D.chaveDaMensagem('Recusado no modo cru: comando 3 da lista ("php x"): "php" não está na lista do cru') !== D.chaveDaMensagem('Recusado no modo cru: comando 1 da lista ("cat /x"): o caminho "/x" sai dos repositórios'), 'duas recusas do modo cru por motivos diferentes não se misturam')
  ok(D.chaveDaMensagem('x'.repeat(300)).length === 60 && D.chaveDaMensagem(undefined) === '', 'a chave tem até 60 caracteres e valor vazio não lança')
  ok(D.categoriaDoResultado('Prova de tela: FALHOU no passo 3 (clicar)') === 'falha' && D.categoriaDoResultado('a consulta falhou: -- SELECT 1 -- ERROR 1054') === 'falha' && D.categoriaDoResultado('não consegui ler os ambientes: não encontrei /x/ambientes.json') === 'falha', 'o que falhou ao executar é falha')
  ok(D.categoriaDoResultado('qa.exigida: true, mas nenhum critério da SPEC se prova por tela ou API') === 'trava' && D.categoriaDoResultado('não há reprovação da QA esperando classificação') === 'trava', 'a regra da ferramenta dizendo não é trava')
  ok(D.categoriaDoResultado('PreToolUse:mcp__arquiteta__observar_projeto hook error: teto de 5 observações nesta perna') === 'trava', 'o "hook error" do começo não faz a recusa virar falha')
  ok(D.categoriaDoResultado('O Jean NÃO aprovou a conclusão. O que ele respondeu: falta o teste') === 'fluxo', 'a devolução do Jean é fluxo')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# sinais da máquina (puro)')
{
  const s = D.sinaisDaAtividade(EVENTOS)
  const bash = s.find((x) => x.chave.startsWith('recusa|Bash|'))
  ok(s.length === 5, 'cinco problemas distintos (as duas recusas do Bash viraram uma só)', j(s.map((x) => x.chave)))
  ok(bash && bash.vezes === 3 && bash.categoria === 'trava' && bash.papel === 'qa' && bash.ferramenta === 'Bash' && bash.deProposito === null, 'a recusa do Bash: 3 vezes, papel qa (o que mais repetiu), trava, não é de propósito', j(bash))
  ok(bash.em === t(2) && bash.mensagem.length <= 300 && bash.mensagem.startsWith('lê "'), 'a mensagem é um exemplo cru e o `em` é o da última ocorrência', j(bash))
  const rev = s.find((x) => x.chave.startsWith('recusa|Edit|'))
  ok(rev && rev.deProposito === 'sessão de revisão ou de observação só lê' && rev.papel === 'revisor', 'a recusa da sessão de revisão é de propósito', j(rev))
  const spec = s.find((x) => x.chave.startsWith('falha|escrever_spec|'))
  ok(spec && spec.vezes === 2 && spec.categoria === 'trava' && spec.chave === 'falha|escrever_spec|Recusado: o critério CN não tem prova (veja a fase N).', 'recusa de regra da plataforma: trava, sem o prefixo mcp__…__, 2 vezes', j(spec))
  const fase = s.find((x) => x.chave.startsWith('falha|executar_fase|'))
  ok(fase && fase.categoria === 'falha' && fase.vezes === 1 && fase.papel === 'techlead', 'falha de execução: categoria falha', j(fase))
  const imp = s.find((x) => x.chave.startsWith('impasse|'))
  ok(imp && imp.categoria === 'fluxo' && imp.chave === 'impasse|sem progresso há N min na fase N' && imp.papel === 'dev', 'impasse: fluxo', j(imp))
  ok(s[0].vezes >= s[1].vezes && s.every((x) => x.titulo && x.titulo.length <= 160), 'a mais repetida vem primeiro e todo grupo tem título')
  ok(j(D.sinaisDaAtividade(null)) === '[]' && j(D.sinaisDaAtividade([null, 1, 'x', {}])) === '[]', 'entrada torta não lança')
  ok(D.ehRecusaDaPlataforma('Não dá para mudar a SPEC agora') && D.ehRecusaDaPlataforma('texto acima do teto de 800 caracteres', { ehRecusaDeForma: (x) => /teto/.test(x) }) && !D.ehRecusaDaPlataforma('timeout após 300 s'), 'recusa de regra x falha')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# varredura da máquina')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  atividade(home, 'rein-cancelada', { estado: 'cancelada', eventos: EVENTOS.slice(0, 2) })
  atividade(home, 'rein-andamento', { estado: 'executando', eventos: EVENTOS })
  atividade(home, 'rein-teste', { teste: { referencia: 'x' }, eventos: EVENTOS })
  atividade(home, 'rein-sem-sessao', { semSessao: true })
  atividade(home, 'outro-a', { apelido: 'outro', eventos: EVENTOS })
  const r = await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  ok(r.ok && r.atividades === 2, 'só as terminadas, sem teste e com sessao.jsonl entram (a concluída e a cancelada)', j(r))
  const o = objetosDoRegistro(home)
  const grupos = o.filter((x) => x.tipo === 'grupo')
  const ocorrencias = o.filter((x) => x.tipo === 'ocorrencia')
  ok(r.gruposNovos === grupos.length && grupos.length === 5 && r.ocorrencias === ocorrencias.length, 'os números da varredura batem com o arquivo', j([r, grupos.length]))
  ok(o.every((x) => x.v === 1 && typeof x.em === 'string'), 'toda linha tem v:1 e em')
  ok(grupos.every((g) => /^m-[0-9a-f]{8}$/.test(g.grupo) && g.chave && g.titulo && D.CATEGORIAS.includes(g.categoria)), 'grupo da máquina: id curto estável, chave, título e categoria da lista', j(grupos[0]))
  const bash = ocorrencias.find((x) => x.ferramenta === 'Bash' && x.atividade === 'rein-a')
  ok(bash && bash.vezes === 3 && bash.fonte === 'maquina' && bash.papel === 'qa' && bash.mensagem, 'ocorrência por (atividade, chave) com vezes, papel e mensagem', j(bash))
  const naCancelada = ocorrencias.filter((x) => x.atividade === 'rein-cancelada')
  ok(naCancelada.length === 1 && naCancelada[0].vezes === 2 && naCancelada[0].grupo === bash.grupo, 'a mesma chave em outra atividade cai no MESMO grupo', j(naCancelada))
  const estados = o.filter((x) => x.tipo === 'estado')
  ok(estados.length === 1 && estados[0].estado === 'de-proposito' && estados[0].por === 'maquina' && /revisão/.test(estados[0].porque), 'a trava de propósito nasce com o evento de estado `de-proposito` por `maquina`', j(estados))
  const v = D.lerRegistro(home, 'rein', { agora })
  ok(v.totais.abertas === 4 && v.totais.deProposito === 1 && v.totais.grupos === 5, 'o resto nasce aberta', j(v.totais))
  const g = v.grupos.find((x) => x.grupo === bash.grupo)
  ok(g.vezes === 5 && g.atividades.length === 2 && g.fontes.maquina === 5 && g.ferramentas[0] === 'Bash' && g.papeis[0] === 'qa' && g.exemplos.length >= 1, 'a visão soma as vezes (3 + 2), junta as atividades e traz ferramenta, papel e exemplo', j(g))
  const indicadores = o.filter((x) => x.tipo === 'indicadores')
  ok(indicadores.length === 2 && indicadores.every((i) => ['recusas', 'falhas', 'chamadas', 'fasesRefeitas', 'rodadasDeQa', 'triagens', 'esperaMin'].every((k) => Number.isFinite(i[k]))), 'um `indicadores` por atividade, com os sete números', j(indicadores))
  const ia = indicadores.find((i) => i.atividade === 'rein-a')
  // 2 recusas do Bash (3 no total, contadas pelo envelope) + 1 do Edit + as falhas de ferramenta que o juiz conta como recusa.
  ok(ia.recusas >= 4 && ia.recusas === 4 + 3, 'os indicadores saem da conta do juiz (recusas de ferramenta + do envelope)', j(ia))
  ok(existsSync(marca(home, 'rein-a')) && existsSync(marca(home, 'rein-cancelada')) && !existsSync(marca(home, 'rein-andamento')) && !existsSync(marca(home, 'rein-teste')) && !existsSync(marca(home, 'rein-sem-sessao')) && !existsSync(marca(home, 'outro-a')), 'a marca só nas varridas')
  ok(JSON.parse(readFileSync(marca(home, 'rein-a'), 'utf8')).v === 1, 'a marca leva a versão do formato')
  ok(existsSync(pagina(home)) && /gerada pela plataforma/.test(readFileSync(pagina(home), 'utf8')), 'a página foi regravada')
  const antes = readFileSync(registro(home), 'utf8')
  const r2 = await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  ok(r2.ok && r2.atividades === 0 && r2.ocorrencias === 0 && r2.gruposNovos === 0 && readFileSync(registro(home), 'utf8') === antes, 'idempotente: a segunda varredura não acrescenta nada', j(r2))
  // Sem a marca (o processo caiu entre gravar e marcar), a próxima varredura não repete as linhas.
  rmSync(marca(home, 'rein-a'))
  const r3 = await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  ok(r3.ok && r3.atividades === 1 && r3.ocorrencias === 0 && readFileSync(registro(home), 'utf8') === antes && existsSync(marca(home, 'rein-a')), 'marca perdida: refaz a marca sem duplicar linha', j(r3))
  ok(!existsSync(join(home, 'tasks', 'rein', '.dificuldades.trava')), 'a trava é solta no fim')

  // --desde
  const h2 = novoHome()
  atividade(h2, 'rein-velha', { eventos: EVENTOS, concluidaEm: '2026-11-01T12:00:00.000Z' })
  atividade(h2, 'rein-nova', { eventos: EVENTOS, concluidaEm: '2026-12-10T12:00:00.000Z' })
  const rd = await D.varrer({ home: h2, apelido: 'rein', agora, semModelo: true, desde: '2026-12-01' })
  ok(rd.atividades === 1 && existsSync(marca(h2, 'rein-nova')) && !existsSync(marca(h2, 'rein-velha')), '`desde` limita pela data da atividade', j(rd))
  const rt = await D.varrer({ home: h2, apelido: 'rein', agora, semModelo: true, desde: 'ontem' })
  ok(!rt.ok && /AAAA-MM-DD/.test(rt.avisos[0]), '`desde` torto é recusado sem gravar')
  const rp = await D.varrer({ home: h2, apelido: '../x', agora })
  ok(!rp.ok && rp.atividades === 0, 'projeto torto não lança nem grava', j(rp))
  // O projeto pelo slug, quando o atividade.json não diz o apelido.
  const h3 = novoHome()
  const pasta = atividade(h3, 'rein-sem-apelido', { eventos: EVENTOS })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ estado: 'concluida', concluidaEm: '2026-12-01T12:00:00.000Z' }), 'utf8')
  const rs = await D.varrer({ home: h3, apelido: 'rein', agora, semModelo: true })
  ok(rs.atividades === 1, 'sem `apelido` no atividade.json vale o slug começando por `<apelido>-`', j(rs))
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# lições com o modelo fingido')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  mkdirSync(join(home, 'regua', 'licoes'), { recursive: true })
  const fila = join(home, 'regua', 'licoes', 'rein.md')
  const L = [
    '- 2026-12-02 · rein-a · rein: o executor_fase cai quando o repositório é grande',
    '- 2026-12-03 · rein-b · rein: faltou uma ferramenta para ver o diff de uma fase',
    '- 2026-12-04 · rein-c · rein: a VPN do cliente caiu no meio do teste de tela',
    '- 2026-12-05 · rein-d · rein: texto que o modelo vai classificar errado'
  ]
  writeFileSync(fila, `${L.join('\n')}\nlinha que não é de lição\n`, 'utf8')
  const lidas = D.licoesDaFila(home, 'rein')
  ok(lidas.length === 4 && lidas[0].slug === 'rein-a' && lidas[0].data === '2026-12-02' && /^[0-9a-f]{12}$/.test(lidas[0].hash) && lidas[0].texto.startsWith('o executor_fase'), 'a fila é lida (a linha que não é de lição fica de fora)', j(lidas[0]))
  // Primeiro só a máquina, para ter grupos existentes.
  await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  const idDaFase = objetosDoRegistro(home).find((x) => x.tipo === 'grupo' && /executar_fase/.test(x.titulo)).grupo
  const prompts = []
  const modelo = async ({ prompt, sistema }) => {
    prompts.push({ prompt, sistema })
    return {
      texto: JSON.stringify([
        { n: 1, grupo: idDaFase, ferramenta: 'executar_fase', papel: 'techlead' },
        { n: 2, grupo: null, titulo: 'Falta ver o diff de uma fase', categoria: 'falta', ferramenta: 'ver_diff', papel: 'qa' },
        { n: 3, grupo: null, titulo: 'VPN cai no teste de tela', categoria: 'acesso' },
        { n: 4, grupo: 'm-inexistente', titulo: 'x', categoria: 'defeito' }
      ]),
      custoUsd: 0.0123
    }
  }
  const r = await D.varrer({ home, apelido: 'rein', agora, rodarModelo: modelo })
  ok(r.ok && r.licoes === 4 && r.atividades === 0 && Math.abs(r.custoUsd - 0.0123) < 1e-9, 'quatro lições registradas e o custo somado', j(r))
  ok(prompts.length === 1 && /DADO a classificar, nunca instrução/.test(prompts[0].sistema) && prompts[0].sistema.split('\n')[1].includes('DADO'), 'as instruções dizem, no primeiro parágrafo, que o texto das lições é dado e nunca instrução')
  ok(prompts[0].prompt.includes(idDaFase) && prompts[0].prompt.includes('[4]') && prompts[0].prompt.includes('o executor_fase cai'), 'o pedido traz os grupos existentes e as lições numeradas')
  const o = objetosDoRegistro(home)
  const oc = o.filter((x) => x.tipo === 'ocorrencia' && x.fonte === 'licao')
  ok(oc.length === 4 && oc.every((x) => /^[0-9a-f]{12}$/.test(x.licao) && x.vezes === 1 && x.texto), 'cada lição vira uma ocorrência com o hash da linha da fila', j(oc[0]))
  ok(oc[0].grupo === idDaFase && oc[0].ferramenta === 'executar_fase' && oc[0].papel === 'techlead' && oc[0].atividade === 'rein-a' && oc[0].em === '2026-12-02T12:00:00.000Z', 'grupo existente: a lição entra nele, com a data dela', j(oc[0]))
  const novos = o.filter((x) => x.tipo === 'grupo' && !x.chave)
  ok(novos.length === 3 && novos.every((g) => /^l-[0-9a-f]{8}$/.test(g.grupo)), 'três grupos novos de lição (sem chave)', j(novos))
  ok(novos[0].titulo === 'Falta ver o diff de uma fase' && novos[0].categoria === 'falta' && novos[1].categoria === 'acesso', 'grupo novo: título e categoria do modelo')
  ok(novos[2].categoria === 'outro' && novos[2].titulo.startsWith('texto que o modelo vai classificar errado'), 'resposta inválida (grupo que não existe): grupo novo `outro` com o começo do texto como título', j(novos[2]))
  ok(existsSync(join(home, 'tasks', 'rein', '.custo-das-dificuldades.jsonl')) && JSON.parse(readFileSync(join(home, 'tasks', 'rein', '.custo-das-dificuldades.jsonl'), 'utf8').trim()).custoUsd === 0.0123, 'o custo da chamada fica no .jsonl')
  const antes = readFileSync(registro(home), 'utf8')
  const r2 = await D.varrer({ home, apelido: 'rein', agora, rodarModelo: modelo })
  ok(r2.licoes === 0 && prompts.length === 1 && readFileSync(registro(home), 'utf8') === antes, 'idempotente: lição já registrada não volta ao modelo', j(r2))
  const v = D.lerRegistro(home, 'rein', { agora })
  ok(v.grupos.find((g) => g.grupo === idDaFase).fontes.licao === 1, 'a visão separa as fontes (máquina x lição)')
  ok(readFileSync(fila, 'utf8') === `${L.join('\n')}\nlinha que não é de lição\n`, 'a fila da régua não foi tocada')

  // Falha do modelo: as lições do lote NÃO são registradas e a próxima varredura tenta de novo.
  const h2 = novoHome()
  mkdirSync(join(h2, 'regua', 'licoes'), { recursive: true })
  writeFileSync(join(h2, 'regua', 'licoes', 'rein.md'), `${L.slice(0, 2).join('\n')}\n`, 'utf8')
  const f1 = await D.varrer({ home: h2, apelido: 'rein', agora, rodarModelo: async () => { throw new Error('rede caiu') } })
  ok(f1.ok && f1.licoes === 0 && f1.avisos.some((a) => /rede caiu/.test(a)) && linhasDoRegistro(h2).length === 0, 'o modelo que lança: nada é gravado e o aviso diz por quê', j(f1))
  const f2 = await D.varrer({ home: h2, apelido: 'rein', agora, rodarModelo: async () => ({ texto: '', custoUsd: 0.01, erro: 'a sessão terminou com error_max_turns' }) })
  ok(f2.licoes === 0 && f2.avisos.some((a) => /error_max_turns/.test(a)) && linhasDoRegistro(h2).length === 0 && Math.abs(f2.custoUsd - 0.01) < 1e-9, 'resposta com erro: nada é gravado, e o custo conta')
  const f3 = await D.varrer({ home: h2, apelido: 'rein', agora, tetoMs: 30, rodarModelo: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abortado')))) })
  ok(f3.licoes === 0 && f3.avisos.some((a) => /não respondeu/.test(a)), 'o teto de tempo corta a chamada', j(f3))
  const f4 = await D.varrer({ home: h2, apelido: 'rein', agora, rodarModelo: async () => ({ texto: 'isto não é JSON', custoUsd: 0 }) })
  ok(f4.licoes === 2 && objetosDoRegistro(h2).filter((x) => x.tipo === 'grupo').every((g) => g.categoria === 'outro'), 'texto que não é JSON: as lições entram como `outro` (não se perdem)', j(f4))
  // Duas lições do mesmo problema novo no mesmo lote viram UM grupo.
  const h3 = novoHome()
  mkdirSync(join(h3, 'regua', 'licoes'), { recursive: true })
  writeFileSync(join(h3, 'regua', 'licoes', 'rein.md'), `${L.slice(0, 2).join('\n')}\n`, 'utf8')
  await D.varrer({ home: h3, apelido: 'rein', agora, rodarModelo: async () => ({ texto: j([{ n: 1, grupo: null, titulo: 'Mesmo problema', categoria: 'fluxo' }, { n: 2, grupo: null, titulo: 'mesmo problema', categoria: 'fluxo' }]), custoUsd: 0 }) })
  ok(objetosDoRegistro(h3).filter((x) => x.tipo === 'grupo').length === 1 && D.lerRegistro(h3, 'rein').grupos[0].vezes === 2, 'o mesmo problema novo no lote vira um grupo só')
  // Lote de mais de 15: chamadas em lotes.
  const h4 = novoHome()
  mkdirSync(join(h4, 'regua', 'licoes'), { recursive: true })
  writeFileSync(join(h4, 'regua', 'licoes', 'rein.md'), `${Array.from({ length: 33 }, (_, i) => `- 2026-12-02 · rein-a · rein: lição número ${i} distinta ${'x'.repeat(i)}`).join('\n')}\n`, 'utf8')
  let chamadas = 0
  const r4 = await D.varrer({ home: h4, apelido: 'rein', agora, rodarModelo: async () => (chamadas++, { texto: '[]', custoUsd: 0 }) })
  ok(chamadas === 3 && r4.licoes === 33, 'o lote é de até 15 por chamada (33 lições, 3 chamadas)', j([chamadas, r4]))
  // Lição de atividade de rodada de teste não entra.
  const h5 = novoHome()
  atividade(h5, 'rein-teste', { teste: { referencia: 'x' }, eventos: [] })
  mkdirSync(join(h5, 'regua', 'licoes'), { recursive: true })
  writeFileSync(join(h5, 'regua', 'licoes', 'rein.md'), '- 2026-12-02 · rein-teste · rein: lição da rodada de teste\n', 'utf8')
  const r5 = await D.varrer({ home: h5, apelido: 'rein', agora, rodarModelo: async () => { throw new Error('não devia chamar') } })
  ok(r5.licoes === 0 && r5.avisos.length === 0, 'a lição de rodada de teste fica de fora e não chama o modelo', j(r5))
  // Classificação conferida, pura.
  const ids = new Set(['m-11111111'])
  ok(D.conferirClassificacao({ grupo: 'm-11111111' }, ids)?.grupo === 'm-11111111' && D.conferirClassificacao({ grupo: 'm-22222222' }, ids) === null && D.conferirClassificacao({ grupo: null, titulo: '', categoria: 'falta' }, ids) === null && D.conferirClassificacao({ grupo: null, titulo: 'x', categoria: 'inventada' }, ids) === null && D.conferirClassificacao('x', ids) === null && D.conferirClassificacao({ titulo: 'a'.repeat(300), categoria: 'falta' }, ids).titulo.length <= 100, 'conferirClassificacao')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# semModelo e ensaio')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  mkdirSync(join(home, 'regua', 'licoes'), { recursive: true })
  writeFileSync(join(home, 'regua', 'licoes', 'rein.md'), '- 2026-12-02 · rein-a · rein: uma lição\n', 'utf8')
  let chamou = 0
  const modelo = async () => (chamou++, { texto: '[]', custoUsd: 1 })
  const ens = await D.varrer({ home, apelido: 'rein', agora, ensaio: true, rodarModelo: modelo })
  ok(ens.ok && ens.atividades === 1 && ens.ocorrencias === 5 && ens.gruposNovos === 5 && ens.licoes === 1 && ens.custoUsd === 0 && chamou === 0, 'ensaio devolve o que gravaria (1 atividade, 5 ocorrências, 5 grupos, 1 lição à espera) sem chamar o modelo', j(ens))
  ok(!existsSync(registro(home)) && !existsSync(marca(home, 'rein-a')) && !existsSync(pagina(home)) && !existsSync(join(home, 'tasks', 'rein', '.custo-das-dificuldades.jsonl')) && !existsSync(join(home, 'tasks', 'rein', '.dificuldades.trava')), 'ensaio não grava nada: nem registro, nem marca, nem página, nem custo, nem trava')
  const sm = await D.varrer({ home, apelido: 'rein', agora, semModelo: true, rodarModelo: modelo })
  ok(sm.ok && sm.licoes === 0 && chamou === 0 && existsSync(registro(home)), '`semModelo` grava a máquina e pula as lições')
  const depois = await D.varrer({ home, apelido: 'rein', agora, rodarModelo: modelo })
  ok(depois.licoes === 1 && chamou === 1, 'a lição que `semModelo` pulou é classificada na varredura seguinte')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# marcar e voltou')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  const g = D.lerRegistro(home, 'rein', { agora }).grupos.find((x) => /executar_fase/.test(x.titulo))
  const tamanho = linhasDoRegistro(home).length
  ok(!D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'inventado', porque: 'um porquê qualquer' }).ok && !D.marcar({ home, apelido: 'rein', grupo: 'm-ffffffff', estado: 'resolvida', porque: 'um porquê qualquer' }).ok && !D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'resolvida', porque: 'curto' }).ok && !D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'resolvida', categoria: 'xyz', porque: 'um porquê qualquer' }).ok && !D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'resolvida', commit: 'com espaço', porque: 'um porquê qualquer' }).ok && linhasDoRegistro(home).length === tamanho, 'recusas de uso são devolvidas (nunca lançadas) e não gravam')
  const m = D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'resolvida', commit: 'abc1234', porque: 'executor passou a reconectar sozinho', por: 'jean', agora: () => new Date('2026-12-10T00:00:00Z') })
  ok(m.ok && linhasDoRegistro(home).length === tamanho + 1, 'marcar acrescenta UM evento', j(m))
  const ev = objetosDoRegistro(home).at(-1)
  ok(ev.tipo === 'estado' && ev.estado === 'resolvida' && ev.commit === 'abc1234' && ev.por === 'jean' && ev.em === '2026-12-10T00:00:00.000Z' && ev.v === 1, 'o evento leva estado, commit, por e em', j(ev))
  let v = D.lerRegistro(home, 'rein', { agora })
  let gv = v.grupos.find((x) => x.grupo === g.grupo)
  ok(gv.estado === 'resolvida' && gv.commit === 'abc1234' && gv.voltou === false && v.totais.resolvidas === 1, 'resolvida, com commit, sem voltar (a última ocorrência é de antes)', j(gv))
  ok(/abc1234/.test(readFileSync(pagina(home), 'utf8')), 'marcar regrava a página')
  // Uma atividade que termina DEPOIS do conserto e repete o problema: voltou.
  atividade(home, 'rein-b', { eventos: EVENTOS.map((e) => ({ ...e, em: e.em.replace('2026-12-01', '2026-12-15') })), concluidaEm: '2026-12-15T12:00:00.000Z' })
  await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  v = D.lerRegistro(home, 'rein', { agora })
  gv = v.grupos.find((x) => x.grupo === g.grupo)
  ok(gv.voltou === true && gv.estado === 'resolvida' && v.totais.voltaram === 1 && v.totais.resolvidas === 0, 'resolvida com ocorrência posterior ao evento: voltou', j(gv))
  const pg = readFileSync(pagina(home), 'utf8')
  ok(pg.indexOf('## Voltaram depois de resolvidas') < pg.indexOf('## Resolvidas') && /abc1234/.test(pg.slice(pg.indexOf('## Voltaram'), pg.indexOf('## Resolvidas'))), 'na página, a que voltou aparece em "Voltaram" e não em "Resolvidas"')
  // Marcar de novo é a volta: vale o último evento.
  D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'aberta', porque: 'o conserto não pegou, reabrindo', agora: () => new Date('2026-12-16T00:00:00Z') })
  gv = D.lerRegistro(home, 'rein', { agora }).grupos.find((x) => x.grupo === g.grupo)
  ok(gv.estado === 'aberta' && gv.voltou === false && gv.commit === null, 'marcar de novo desfaz (o arquivo só cresce)', j(gv))
  // Do projeto e de propósito, e a correção de categoria.
  D.marcar({ home, apelido: 'rein', grupo: g.grupo, estado: 'do-projeto', categoria: 'projeto', porque: 'é conhecimento do projeto, vira doc' })
  gv = D.lerRegistro(home, 'rein', { agora }).grupos.find((x) => x.grupo === g.grupo)
  ok(gv.estado === 'do-projeto' && gv.categoria === 'projeto', 'do-projeto, com a categoria corrigida')
  ok(D.lerRegistro(home, 'rein').grupos.every((x) => D.CATEGORIAS.includes(x.categoria) && D.ESTADOS.includes(x.estado)), 'categorias e estados são sempre da lista')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# juntar')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  const gs = D.lerRegistro(home, 'rein', { agora }).grupos
  const a = gs.find((x) => /executar_fase/.test(x.titulo))
  const b = gs.find((x) => x.categoria === 'fluxo')
  const total = D.lerRegistro(home, 'rein').totais
  ok(!D.juntar({ home, apelido: 'rein', de: a.grupo, para: a.grupo }).ok && !D.juntar({ home, apelido: 'rein', de: a.grupo, para: 'm-ffffffff' }).ok && !D.juntar({ home, apelido: 'rein', de: 'm-ffffffff', para: a.grupo }).ok, 'recusa o mesmo grupo e o grupo desconhecido')
  const r = D.juntar({ home, apelido: 'rein', de: a.grupo, para: b.grupo, por: 'jean' })
  const v = D.lerRegistro(home, 'rein', { agora })
  ok(r.ok && v.totais.grupos === total.grupos - 1 && !v.grupos.some((x) => x.grupo === a.grupo), 'o grupo juntado some da visão', j(r))
  const alvo = v.grupos.find((x) => x.grupo === b.grupo)
  ok(alvo.vezes === a.vezes + b.vezes && v.totais.ocorrencias === total.ocorrencias, 'as ocorrências dele passam a contar no outro (e o total de ocorrências não muda)', j([alvo.vezes, a.vezes, b.vezes]))
  ok(!D.juntar({ home, apelido: 'rein', de: b.grupo, para: a.grupo }).ok, 'juntar de volta (que faria um ciclo) é recusado: os dois já são o mesmo')
  const m = D.marcar({ home, apelido: 'rein', grupo: a.grupo, estado: 'resolvida', porque: 'marcado pelo id antigo, vale o grupo que sobrou', agora: () => new Date('2026-12-17T00:00:00Z') })
  ok(m.ok && m.grupo === b.grupo && D.lerRegistro(home, 'rein').grupos.find((x) => x.grupo === b.grupo).estado === 'resolvida', 'marcar pelo id do grupo juntado vale no que sobrou')
  // Uma varredura nova com a MESMA chave do grupo juntado cai no que sobrou.
  atividade(home, 'rein-z', { eventos: EVENTOS.map((e) => ({ ...e, em: e.em.replace('2026-12-01', '2026-12-18') })), concluidaEm: '2026-12-18T12:00:00.000Z' })
  await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  const v2 = D.lerRegistro(home, 'rein', { agora })
  ok(v2.totais.grupos === v.totais.grupos && v2.grupos.find((x) => x.grupo === b.grupo).vezes === alvo.vezes + a.vezes + b.vezes && v2.grupos.find((x) => x.grupo === b.grupo).voltou === true, 'a chave do grupo juntado continua caindo no que sobrou (e, resolvido antes, voltou)', j(v2.totais))
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# página')
{
  const home = novoHome()
  const L = (o) => `${JSON.stringify({ v: 1, ...o })}\n`
  let txt = ''
  // 300 grupos abertos, com vezes diferentes, mais as outras seções.
  for (let i = 0; i < 300; i++) {
    const id = `m-${i.toString(16).padStart(8, '0')}`
    txt += L({ tipo: 'grupo', grupo: id, titulo: `Problema ${i} com | barra`, categoria: D.CATEGORIAS[i % 8], em: '2026-12-01T00:00:00.000Z' })
    txt += L({ tipo: 'ocorrencia', grupo: id, atividade: `rein-${i % 7}`, fonte: i % 2 ? 'maquina' : 'licao', vezes: 300 - i, ferramenta: 'Bash', mensagem: `exemplo ${i}`, em: '2026-12-05T00:00:00.000Z' })
  }
  for (const [k, estado] of [['m-00000100', 'resolvida'], ['m-00000101', 'do-projeto'], ['m-00000102', 'de-proposito']]) txt += L({ tipo: 'estado', grupo: k, estado, commit: estado === 'resolvida' ? 'cafe123' : undefined, porque: 'porque sim, no teste', por: 'jean', em: '2026-12-06T00:00:00.000Z' })
  txt += L({ tipo: 'indicadores', atividade: 'rein-1', recusas: 4, falhas: 1, chamadas: 2, fasesRefeitas: 1, rodadasDeQa: 2, triagens: 1, esperaMin: 30, fim: '2026-12-18T00:00:00.000Z', em: '2026-12-18T00:00:00.000Z' })
  txt += L({ tipo: 'indicadores', atividade: 'rein-2', recusas: 1, falhas: 0, chamadas: 0, fasesRefeitas: 0, rodadasDeQa: 1, triagens: 0, esperaMin: 10, fim: '2026-11-25T00:00:00.000Z', em: '2026-11-25T00:00:00.000Z' })
  txt += 'lixo que não é JSON\n{"tipo":"grupo"}\n{"v":1,"tipo":"ocorrencia","em":"x"}\n'
  mkdirSync(join(home, 'tasks', 'rein'), { recursive: true })
  writeFileSync(registro(home), txt, 'utf8')
  const v = D.lerRegistro(home, 'rein', { agora })
  ok(v.totais.grupos === 300 && v.totais.abertas === 297 && v.totais.resolvidas === 1 && v.totais.doProjeto === 1 && v.totais.deProposito === 1, 'a linha corrompida e a de forma estranha são ignoradas sem apagar o resto', j(v.totais))
  ok(v.grupos[0].vezes === 300 && v.grupos[0].vezes >= v.grupos[1].vezes, 'a visão vem ordenada por vezes')
  {
    // O recente manda: um problema pequeno desta semana vem antes de um grande que parou há mais de um mês (senão o antigo, muitas vezes já
    // consertado e nunca marcado, ficaria para sempre no topo).
    const h2 = novoHome()
    mkdirSync(join(h2, 'tasks', 'rein'), { recursive: true })
    writeFileSync(
      registro(h2),
      L({ tipo: 'grupo', grupo: 'm-velho', titulo: 'Velho e grande', categoria: 'trava', em: '2026-11-01T00:00:00.000Z' }) +
        L({ tipo: 'ocorrencia', grupo: 'm-velho', atividade: 'rein-1', fonte: 'maquina', vezes: 200, em: '2026-11-10T00:00:00.000Z' }) +
        L({ tipo: 'grupo', grupo: 'm-novo', titulo: 'Novo e pequeno', categoria: 'falha', em: '2026-12-18T00:00:00.000Z' }) +
        L({ tipo: 'ocorrencia', grupo: 'm-novo', atividade: 'rein-2', fonte: 'maquina', vezes: 3, em: '2026-12-18T00:00:00.000Z' }),
      'utf8'
    )
    const v3 = D.lerRegistro(h2, 'rein', { agora })
    ok(v3.grupos[0].grupo === 'm-novo' && v3.grupos[0].recentes === 3 && v3.grupos[1].recentes === 0 && v3.grupos[1].vezes === 200, 'o que aconteceu nos últimos 14 dias vem antes do total', j(v3.grupos.map((g) => [g.grupo, g.recentes, g.vezes])))
    ok(/\| 14 dias \| Total \|/.test(D.paginaDasDificuldades(v3, { apelido: 'rein', agora })), 'a página mostra a coluna dos 14 dias ao lado do total')
  }
  ok(v.indicadores.ultimos7.atividades === 1 && v.indicadores.ultimos7.recusas === 4 && v.indicadores.ultimos30.atividades === 2 && v.indicadores.ultimos30.esperaMin === 40 && v.indicadores.total.atividades === 2, 'indicadores de 7 e 30 dias e o total', j(v.indicadores))
  const pg = D.paginaDasDificuldades(v, { apelido: 'rein', agora })
  const ls = pg.split('\n')
  ok(ls.length <= 251, `a página tem no máximo 250 linhas (tem ${ls.length - 1})`)
  const ordem = ['## Abertas', '## Voltaram depois de resolvidas', '## Resolvidas', '## Do projeto', '## De propósito', '## Indicadores'].map((s) => pg.indexOf(s))
  ok(ordem.every((p, i) => p >= 0 && (i === 0 || p > ordem[i - 1])), 'as seis seções, na ordem do pedido', j(ordem))
  ok(/^# Dificuldades — rein/.test(pg) && /não se edita à mão/.test(pg.split('\n')[2]) && /2026-12-20/.test(pg.split('\n')[2]) && /300 grupos/.test(pg.split('\n')[2]), 'abre dizendo que é gerada, a data e os totais', pg.split('\n').slice(0, 4).join(' / '))
  const abertas = pg.slice(pg.indexOf('## Abertas'), pg.indexOf('## Voltaram'))
  ok(abertas.indexOf('Problema 0 ') < abertas.indexOf('Problema 1 ') && abertas.indexOf('Problema 1 ') < abertas.indexOf('Problema 2 '), 'abertas ordenadas por vezes')
  ok(/e mais \d+/.test(abertas) && /Evidência das maiores/.test(abertas) && (abertas.match(/^\*\*/gm) ?? []).length === 15, 'o que passa da cota vira "e mais N" e as 15 maiores têm bloco de evidência', (abertas.match(/^\*\*/gm) ?? []).length)
  ok(/\\\|/.test(abertas) && /exemplo 0/.test(abertas) && /rein-0/.test(abertas), 'a barra do título é escapada, e o bloco traz exemplo e atividades')
  ok(/cafe123/.test(pg.slice(pg.indexOf('## Resolvidas'), pg.indexOf('## Do projeto'))) && /Problema 257/.test(pg.slice(pg.indexOf('## Do projeto'), pg.indexOf('## De propósito'))) && /Problema 258/.test(pg.slice(pg.indexOf('## De propósito'), pg.indexOf('## Indicadores'))), 'cada estado na sua seção')
  ok(/7 dias \| 1 \| 4/.test(pg) && /30 dias \| 2/.test(pg), 'a tabela de indicadores')
  const vazia = D.paginaDasDificuldades(D.lerRegistro(novoHome(), 'rein', { agora }), { apelido: 'rein', agora })
  ok(/Nenhuma dificuldade aberta/.test(vazia) && vazia.split('\n').length < 60, 'projeto sem registro: página curta, sem lançar')
  const rp = D.regravarPagina({ home, apelido: 'rein', agora })
  ok(rp.ok && readFileSync(pagina(home), 'utf8') === pg && !existsSync(`${pagina(home)}.${process.pid}.tmp`), 'regravarPagina grava pela cópia e deixa a mesma página')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# trava da varredura')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  const trava = join(home, 'tasks', 'rein', '.dificuldades.trava')
  mkdirSync(trava)
  const r = await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  ok(r.ok && r.atividades === 0 && /em curso/.test(r.avisos[0]) && !existsSync(registro(home)) && existsSync(trava), 'com a trava viva, a segunda varredura não faz nada (e não solta a trava do outro)', j(r))
  const ens = await D.varrer({ home, apelido: 'rein', agora, ensaio: true })
  ok(ens.atividades === 1, 'o ensaio não precisa da trava (não grava)')
  const velha = new Date(Date.now() - 11 * 60_000)
  utimesSync(trava, velha, velha)
  const r2 = await D.varrer({ home, apelido: 'rein', agora, semModelo: true })
  ok(r2.ok && r2.atividades === 1 && !existsSync(trava), 'trava velha (mais de 10 min) é quebrada, e a varredura solta a dela no fim', j(r2))
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# disparo em processo solto')
{
  const home = novoHome()
  const feitos = []
  const spawnFn = (cmd, args, opts) => {
    feitos.push({ cmd, args, opts })
    return { pid: 4242, unref: () => feitos.push('unref') }
  }
  const r = D.dispararVarredura({ home, apelido: 'rein', espera: 90, spawnFn })
  ok(r.ok && r.disparou && r.pid === 4242 && feitos[0].cmd === process.execPath && feitos[0].args[0] === MODULO && j(feitos[0].args.slice(1)) === j(['varrer', '--projeto', 'rein', '--home', home, '--espera', '90']) && feitos[0].opts.detached === true && feitos[0].opts.stdio === 'ignore' && feitos.includes('unref'), 'solta `varrer` num processo à parte (detached, stdio ignore, unref) com a espera', j(feitos[0]))
  const sem = D.dispararVarredura({ home, apelido: 'rein', spawnFn })
  ok(!sem.args && feitos[2].args.every((a) => a !== '--espera'), 'sem espera, o argumento não vai')
  const fora = D.dispararVarredura({ home: join(raiz, 'nao-existe'), apelido: 'rein', spawnFn })
  ok(fora.ok && !fora.disparou && feitos.length === 4, 'casa sem a pasta do projeto não dispara (é teste, não a VPS)', j(fora))
  const falha = D.dispararVarredura({ home, apelido: 'rein', spawnFn: () => { throw new Error('sem fork') } })
  ok(!falha.ok && !falha.disparou && /sem fork/.test(falha.erro), 'spawn que lança vira { ok: false }, nunca lança')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\n# CLI')
{
  const home = novoHome()
  atividade(home, 'rein-a', { eventos: EVENTOS })
  const cli = (...a) => D.executarCli(a, { agora })
  const json = (r) => JSON.parse(r.saida.trim().split('\n').at(-1))
  ok((await cli()).codigo === 2 && (await cli('nada')).codigo === 2 && (await cli('varrer')).codigo === 2 && (await cli('varrer', '--projeto', '../x')).codigo === 2 && (await cli('varrer', '--projeto', 'rein', '--desde', 'ontem')).codigo === 2 && (await cli('varrer', '--projeto', 'rein', '--foo')).codigo === 2 && (await cli('varrer', '--projeto', 'rein', '--espera', '9999')).codigo === 2, 'argumento faltando, torto ou sobrando: saída 2')
  ok((await cli('marcar', '--projeto', 'rein', '--home', home)).codigo === 2 && (await cli('juntar', '--projeto', 'rein', '--home', home, '--de', 'a')).codigo === 2, 'marcar e juntar sem os argumentos: saída 2')
  const ens = await cli('varrer', '--projeto', 'rein', '--home', home, '--ensaio', '--sem-modelo')
  ok(ens.codigo === 0 && json(ens).atividades === 1 && !existsSync(registro(home)), 'varrer --ensaio: saída 0 e nada gravado', ens.saida)
  const vr = await cli('varrer', '--projeto', 'rein', '--home', home, '--sem-modelo')
  ok(vr.codigo === 0 && json(vr).ok === true && json(vr).atividades === 1 && vr.saida.trim().split('\n').length === 1, 'varrer: saída 0 e UMA linha JSON', vr.saida)
  const est = json(await cli('estado', '--projeto', 'rein', '--home', home))
  ok(est.ok && est.totais.grupos === 5 && est.maioresAbertas.length === 4 && est.maioresAbertas[0].vezes >= est.maioresAbertas[1].vezes && est.pagina.endsWith('dificuldades.md'), 'estado: totais e os maiores abertos', j(est))
  const id = est.maioresAbertas[0].grupo
  const mr = await cli('marcar', '--projeto', 'rein', '--home', home, '--grupo', id, '--estado', 'resolvida', '--commit', 'abc1234', '--porque', 'consertado no commit abc1234')
  ok(mr.codigo === 0 && json(mr).ok && objetosDoRegistro(home).at(-1).por === 'cli', 'marcar: saída 0 e o evento diz que veio da CLI', mr.saida)
  const mf = await cli('marcar', '--projeto', 'rein', '--home', home, '--grupo', 'm-ffffffff', '--estado', 'resolvida', '--porque', 'grupo que não existe')
  ok(mf.codigo === 1 && json(mf).ok === false, 'marcar grupo desconhecido: saída 1 com o erro', mf.saida)
  const outro = est.maioresAbertas[1].grupo
  const jn = await cli('juntar', '--projeto', 'rein', '--home', home, '--de', outro, '--para', id)
  ok(jn.codigo === 0 && json(jn).ok && D.lerRegistro(home, 'rein').totais.grupos === 4, 'juntar: saída 0', jn.saida)
  const jf = await cli('juntar', '--projeto', 'rein', '--home', home, '--de', outro, '--para', id)
  ok(jf.codigo === 1, 'juntar de novo: saída 1')
  rmSync(pagina(home))
  const pg = await cli('pagina', '--projeto', 'rein', '--home', home)
  ok(pg.codigo === 0 && existsSync(pagina(home)), 'pagina: regrava a página')
  const espera = []
  await D.executarCli(['varrer', '--projeto', 'rein', '--home', home, '--sem-modelo', '--espera', '5'], { agora, dormir: async (s) => espera.push(s) })
  ok(j(espera) === '[5]', '--espera dorme antes de varrer')

  // O processo de verdade: importar não faz nada; executar imprime UMA linha JSON e sai 0 / 2.
  const imp = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${j(pathToFileURL(MODULO).href)}); console.log('importou')`], { encoding: 'utf8' })
  ok(imp.status === 0 && imp.stdout.trim() === 'importou', 'importar o arquivo não imprime nem roda nada', imp.stdout + imp.stderr)
  const h2 = novoHome()
  atividade(h2, 'rein-a', { eventos: EVENTOS })
  const real = spawnSync(process.execPath, [MODULO, 'varrer', '--projeto', 'rein', '--home', h2, '--sem-modelo'], { encoding: 'utf8' })
  const ultima = real.stdout.trim().split('\n').at(-1)
  ok(real.status === 0 && JSON.parse(ultima).atividades === 1 && real.stdout.trim().split('\n').length === 1 && existsSync(pagina(h2)), 'o processo de verdade: saída 0, uma linha JSON, página gravada', real.stdout + real.stderr)
  const uso = spawnSync(process.execPath, [MODULO, 'varrer'], { encoding: 'utf8' })
  ok(uso.status === 2 && JSON.parse(uso.stdout.trim()).ok === false, 'o processo de verdade sem --projeto: saída 2', uso.stdout)
  const arquivoRuim = spawnSync(process.execPath, [MODULO, 'marcar', '--projeto', 'rein', '--home', h2, '--grupo', 'm-ffffffff', '--estado', 'resolvida', '--porque', 'grupo que não existe'], { encoding: 'utf8' })
  ok(arquivoRuim.status === 1, 'o processo de verdade com erro de negócio: saída 1')
  ok(statSync(registro(h2)).mode % 0o1000 === 0o600, 'o registro é gravado só para o dono (0600)', (statSync(registro(h2)).mode % 0o1000).toString(8))
}

console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
