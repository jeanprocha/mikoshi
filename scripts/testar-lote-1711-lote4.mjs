#!/usr/bin/env node
/**
 * TESTE SECO do lote 4 de 17/11, que saiu do acompanhamento ao vivo da atividade "Decisões de 17/11 da tarefa 22460" (REIN, só
 * documentação). Os comandos e os textos são os REAIS da atividade (pasta
 * `rein-2026-11-17-exec-spec-rein-decisoes-de-17-11-da-tarefa-22460-auth-guarda`):
 *
 *   node scripts/testar-lote-1711-lote4.mjs
 *
 *  (1) a palavra "suíte" num `echo` ou numa mensagem de commit não é o comando `su`;
 *  (2) a guarda das ADRs reavalia o trecho do comando COM as aspas: o `grep 'a\|b'` de depois do commit não é escrita;
 *  (3) fase de documentação, de só-comentário e de ambiente não têm "valores do teste" a cobrir na suíte;
 *  (4) a forma da linha `Status:` que a guarda das ADRs recusaria é recusada no plano, com a forma certa.
 *
 * A memória do chat sem cartão está em scripts/testar-conversa-projeto.mjs, seção (13); o custo da perna que troca de papel, em
 * scripts/testar-lote-1711-acompanhamento.mjs, 10.6.
 */
import { buildSync } from 'esbuild'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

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

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-1711-lote4-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const E = await empacotar('src/main/envelope.ts', 'envelope.mjs')
const C = await empacotar('src/main/comando.ts', 'comando.mjs')
const V = await empacotar('src/main/valoresDoTeste.ts', 'valores.mjs')
const D = await empacotar('src/main/agentes/documentacao.ts', 'documentacao.mjs')
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')

const RAIZ = '/home/jean'
const CWD = '/home/jean/projetos/rein/Ctrle7Api'
const decidir = (comando, ctx = {}) => E.decidir('Bash', { command: comando }, { raiz: RAIZ, cwd: CWD, fase: 1, ...ctx })

console.log('\n(1) "suíte" não é o comando su')
{
  // O comando do dev às 16:37:58, barrado por "mexe no sistema da máquina (serviços, pacotes, usuários) — piso permanente".
  const REAL =
    'for d in 2026-11-17 2026-11-14 2026-10-22; do echo "== $d: nomes no diff"; git diff --name-status homolog...HEAD | grep -c "$d"; echo "== $d: linhas do conteúdo do diff"; git diff homolog...HEAD | grep -c "^[+-].*$d"; done; echo "== suíte de testes com essas datas:"; grep -rln \'2026-11-17\\|2026-11-14\\|2026-10-22\' tests/ 2>/dev/null | head; echo "rc=$?"'
  ok('1.1: o comando real do dev, com "suíte de testes" num echo, passa', decidir(REAL).acao === 'liberar', JSON.stringify(decidir(REAL)))
  const texto = ['echo "a suíte passou"', 'git commit -q -m "ajusta a suíte de testes"', 'echo "as suítes da Api"', 'grep -rn "suíte" docs/', 'echo "SUÍTE: ok"']
  const barrados = texto.filter((c) => decidir(c).acao !== 'liberar')
  ok('1.2: "suíte" e "suítes" em echo, mensagem de commit e padrão de busca passam', barrados.length === 0, barrados.join(' | '))
  const comandos = ['su - root', 'su', 'sudo systemctl restart nginx', 'echo x | sudo tee /etc/x', 'doas ls', 'cd /tmp; su -c "id"', 'echo é; su -', 'SU - root', '"su" -']
  const livres = comandos.filter((c) => !/mexe no sistema da máquina/.test(String(decidir(c).motivo ?? '')))
  ok(`1.3: o comando su, sudo e doas seguem no piso permanente (${comandos.length} formas, com acento por perto e em maiúscula)`, livres.length === 0, livres.join(' | '))
  ok('1.3: o resto da regra não mudou: systemctl, apt, useradd e shutdown seguem barrados', ['systemctl stop x', 'apt install y', 'useradd z', 'shutdown -h now'].every((c) => /mexe no sistema da máquina/.test(String(decidir(c).motivo ?? ''))))
}

console.log('\n(2) a guarda das ADRs e a linha do trecho com as aspas')
{
  const adr = (n) => `${CWD}/docs/decisoes/${n}.md`
  const DA_BASE = adr('2026-11-17-apresentacao-resposta-sai-das-bases')
  const NOVAS = ['2026-11-17-api-guarda-a-resposta-do-auth-por-prazo', '2026-11-17-ctrle-monta-o-endereco-do-c7-pelo-address-do-auth', '2026-11-17-equipe-do-c7-faz-a-parte-do-ctrle-da-22460'].map((n) => `docs/decisoes/${n}.md`)
  // A lista que o dev recebe é a das ADRs que já estão na BASE (a de outra atividade); todas com `Status: aceita` no HEAD.
  const ctx = { fase: 2, adrsExistentes: [DA_BASE], lerNoHead: () => '# Decisão\n\nStatus: aceita\n\n## Contexto\n' }
  // O comando do dev às 16:41:47: git add das três ADRs novas, commit com a mensagem por heredoc e, depois, as conferências com grep.
  const REAL = `git add ${NOVAS.join(' ')} && git commit -q -F - <<'EOF'\ndocs(decisoes): alinha as ADRs de 17/11 ao texto aprovado\n\nAs três decisões de 17/11 (cache do Auth por prazo com comando de\nlimpeza, endereço do C7 pelo address do Auth, equipe do C7 fazendo a\nparte do Ctrl-e da 22460) passam a ter o texto aprovado pelo\nresponsável da Rein: o exemplo de endereço, o atualizador como quem\nlimpa a cópia do Auth e a linha de aprovação.\nEOF\ngit log --oneline -1 && echo "--- diff do commit:" && git diff --name-only HEAD~1 && echo "--- grep sem saída:" && grep -n 'atualizador do C7\\|roda em\\|muda só no Auth' docs/decisoes/2026-11-17-*.md; echo "--- contagem:" && grep -c 'Aprovado pelo responsável da Rein em 17/11/2026.' ${NOVAS.join(' ')}`
  ok('2.1: o commit real da fase 2 (add, commit e o grep com `\\|` e glob que casa a ADR da base) passa', decidir(REAL, ctx).acao === 'liberar', JSON.stringify(decidir(REAL, ctx)).slice(0, 300))
  ok('2.1: a forma curta: git add + git commit -m, e depois um grep com `|` entre aspas no glob das decisões', decidir(`git add a.md && git commit -q -m "x"\ngrep -n 'a|b' docs/decisoes/2026-11-17-*.md`, ctx).acao === 'liberar' && decidir(`git add a.md && git commit -q -m "x"; grep -c "roda em; muda" docs/decisoes/*.md`, ctx).acao === 'liberar')
  const escritas = {
    'sed -i no glob das decisões': `git add a.md && git commit -q -m "x"\nsed -i 's/a\\|b/c/' docs/decisoes/2026-11-17-*.md`,
    'redirecionamento para a ADR': `git add a.md && git commit -q -m "x"; echo 'a|b' > docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md`,
    'grep encanado num tee na ADR': `git add a.md; grep 'a|b' x.md | tee docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md`,
    'perl -pi com aspas': `git add a.md; perl -pi -e 's/aceita/x/' docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md`,
    'bash -c com redirecionamento': `git add a.md; bash -c "echo 'a|b' > docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md"`,
    'dd com of=': `git add a.md; dd if=x.md of=docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md`,
    'truncate': `git add a.md; truncate -s 0 docs/decisoes/2026-11-17-apresentacao-resposta-sai-das-bases.md`
  }
  const passaram = Object.entries(escritas).filter(([, c]) => !/ADR\) já aceita não se edita/.test(String(decidir(c, ctx).motivo ?? ''))).map(([n]) => n)
  ok(`2.2: a escrita de verdade numa ADR aceita da base segue barrada (${Object.keys(escritas).length} formas)`, passaram.length === 0, passaram.join(' | '))
  ok('2.2: o Edit no corpo da ADR da base segue barrado, e o que só troca o Status por "superada em parte por" passa', /já aceita não se edita/.test(String(E.decidir('Edit', { file_path: DA_BASE, old_string: 'corpo velho', new_string: 'corpo novo' }, { raiz: RAIZ, cwd: CWD, ...ctx }).motivo ?? '')) && E.decidir('Edit', { file_path: DA_BASE, old_string: 'Status: aceita\n\n## Contexto', new_string: 'Status: superada em parte por 2026-11-18-x.md — o item 2.\n\n## Contexto' }, { raiz: RAIZ, cwd: CWD, ...ctx }).acao !== 'estacionar')
  // a função pura
  const L = C.linhaComAspas
  ok('2.3: linhaComAspas devolve as aspas a quem tem caractere de shell e deixa o resto como está', L('grep', ['-n', 'a\\|b', 'docs/decisoes/2026-11-17-*.md']) === "grep -n 'a\\|b' 'docs/decisoes/2026-11-17-*.md'" && L('git', ['commit', '-q', '-m', 'ajusta a suíte']) === "git commit -q -m 'ajusta a suíte'" && L('ls', ['-la', 'src/main', 'ação.md', '~/x']) === 'ls -la src/main ação.md ~/x', `${L('grep', ['-n', 'a\\|b', 'docs/decisoes/2026-11-17-*.md'])} · ${L('ls', ['-la', 'src/main', 'ação.md', '~/x'])}`)
  ok("2.3: aspa simples dentro do argumento é escapada, argumento vazio vira '' e o que começa por redirecionamento fica sem aspas", L('echo', ["it's", '']) === "echo 'it'\\''s' ''" && L('ls', ['2>&1', '>saida.txt', 'x y']) === "ls 2>&1 >saida.txt 'x y'", `${L('echo', ["it's", ''])} · ${L('ls', ['2>&1', '>saida.txt', 'x y'])}`)
  const seg = C.tokenizar("grep -n 'a|b; c' arquivo.md")[0]
  ok('2.3: o leitor de comando guarda as duas linhas no trecho: a de casar regra (sem aspas) e a de reclassificar (com aspas)', seg?.linha === 'grep -n a|b; c arquivo.md' && seg?.linhaComAspas === "grep -n 'a|b; c' arquivo.md", JSON.stringify(seg))
}

console.log('\n(3) valores do teste: fase de documentação não tem suíte')
{
  // O campo "teste" da fase 1, como a Arquiteta o escreveu (começo).
  const TESTE =
    'Na Ctrle7Api, contra a homolog:\n- `git diff --name-status homolog...HEAD` → exatamente 6 linhas: A dos 3 arquivos novos de docs/decisoes/2026-11-17-*, M de docs/README.md, M de 2026-11-14-uma-instalacao-por-versao-para-todas-as-bases.md e M de 2026-10-22-rotas-do-c7-no-ctrle-sao-escritas-por-nos.md (C5, C3: a 2026-11-14-ctrle-acha… não aparece).\n- `grep -n \'^Status: aceita$\' docs/decisoes/2026-11-17-api-guarda*` → 3 linhas (C1).'
  const comoCodigo = V.valoresParaConferir({ teste: TESTE, instrucao: 'x' })
  // 20/11: a data de dentro de um CAMINHO (`docs/decisoes/2026-11-17-*`) deixou de contar como valor (é nome de pasta/arquivo); as datas soltas seguem.
  ok('3.1: (controle) numa fase de código esse texto rende as datas soltas como valores a cobrir, e foi isso que o dev recebeu; a de dentro de caminho não', ['2026-11-14', '2026-10-22'].every((d) => comoCodigo.includes(d)) && !comoCodigo.includes('2026-11-17'), comoCodigo.join(' '))
  ok('3.1: na fase de documentação não há valor nenhum a conferir', V.valoresParaConferir({ teste: TESTE, instrucao: 'x', documentacao: true }).length === 0)
  ok('3.2: o mesmo para a fase de só-comentário e a de ambiente; medição e sem-teste seguem dispensadas', V.valoresParaConferir({ teste: TESTE, so_comentario: true }).length === 0 && V.valoresParaConferir({ teste: TESTE, tipo: 'ambiente' }).length === 0 && V.valoresParaConferir({ teste: TESTE, medicao: true }).length === 0 && V.valoresParaConferir({ teste: TESTE, testeDecidido: { situacao: 'sem-teste' } }).length === 0)
  ok('3.2: sem valores, o aviso ao dev e ao techlead não existe', V.avisoDeValoresAusentes(V.valoresAusentesDoDiff(V.valoresParaConferir({ teste: TESTE, documentacao: true }), '+++ b/x\n+linha')) === null)
}

console.log('\n(4) a forma do Status da ADR, conferida no plano')
{
  // Os passos 4 e 5 da instrução da fase 1, como a Arquiteta os escreveu.
  const INSTRUCAO =
    'Só em docs/decisoes/ e docs/README.md da Ctrle7Api.\n4. Em docs/decisoes/2026-11-14-uma-instalacao-por-versao-para-todas-as-bases.md mude SÓ a linha 3 para: "Status: aceita; superada em parte por 2026-11-17-api-guarda-a-resposta-do-auth-por-prazo.md — a consulta ao Auth a cada pedido e o Auth primeiro, com a cópia só como contingência."\n5. Em docs/decisoes/2026-10-22-rotas-do-c7-no-ctrle-sao-escritas-por-nos.md mude SÓ a linha 3 para: "Status: aceita; superada em parte por 2026-11-17-equipe-do-c7-faz-a-parte-do-ctrle-da-22460.md — a `api/v1` como única parte do Ctrl-e onde o time do C7 escreve."'
  const CERTA = INSTRUCAO.replace(/Status: aceita; superada/g, 'Status: superada')
  const r = D.recusaDaFormaDoStatusDaAdr('fase 1', { nome: 'Gravar as três decisões', instrucao: INSTRUCAO })
  ok('4.1: a instrução real da fase 1 é recusada, cita o trecho e diz as duas formas que a guarda aceita', typeof r === 'string' && r.includes('fase 1 ("Gravar as três decisões")') && r.includes('Status: aceita; superada em parte por 2026-11-17-api-guarda') && r.includes('`Status: superada por <nova>.md`') && r.includes('`Status: superada em parte por <nova>.md — <o trecho que caiu>`'), String(r))
  ok('4.1: a mesma instrução na forma da guarda passa', D.recusaDaFormaDoStatusDaAdr('fase 1', { nome: 'x', instrucao: CERTA }) === null)
  const passam = ['Crie a decisão com "Status: aceita".', 'A nova nasce `Status: proposta`.', 'grep -n \'^Status: aceita$\' docs/decisoes/2026-11-17-*', 'Troque por `Status: superada por 2026-11-17-x.md`.', 'O status foi aceito; a superada é a de 14/11.']
  ok('4.2: Status de decisão NOVA, grep do teste e a forma certa não acionam', passam.every((t) => D.recusaDaFormaDoStatusDaAdr('fase 1', { nome: 'x', instrucao: t, teste: t }) === null), passam.filter((t) => D.recusaDaFormaDoStatusDaAdr('f', { nome: 'x', instrucao: t }) !== null).join(' | '))
  const recusam = ['mude para "Status: aceita, superada em parte por x.md"', 'Status: aceita (superada em parte por x.md)', 'ponha `Status: substituída por x.md`', 'Status: revogada', 'no teste: `Status: obsoleta`']
  ok('4.2: outras formas que a guarda também recusaria (vírgula, parêntese, substituída, revogada, obsoleta) acionam, no texto da instrução ou do teste', recusam.every((t, i) => D.recusaDaFormaDoStatusDaAdr('fase 1', i === 4 ? { nome: 'x', teste: t } : { nome: 'x', instrucao: t }) !== null))

  // o plano de verdade: definir_fases e acrescentar_fase recusam; na forma certa, a recusa some
  const home = mkdtempSync(join(dir, 'home-'))
  const pastaProjeto = join(home, 'projetos', 'lab')
  for (const r of ['Ctrle7Api', 'Ctrle7Web']) mkdirSync(join(pastaProjeto, r), { recursive: true })
  mkdirSync(join(pastaProjeto, 'docs', '.IA'), { recursive: true }) // a atividade só abre em projeto que já tem a base de conhecimento
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: pastaProjeto, repositorios: [{ nome: 'Ctrle7Api', pasta: join(pastaProjeto, 'Ctrle7Api') }, { nome: 'Ctrle7Web', pasta: join(pastaProjeto, 'Ctrle7Web') }] }, aoMudar: () => {} })
  const aberta = svc.iniciar('Decisões de 17/11 da tarefa 22460', 'Gravar em docs/decisoes as três respostas de 17/11 e marcar o Status das decisões antigas superadas em parte.')
  const at = svc.obterAtiva()
  if (!at) throw new Error(`a atividade do teste não abriu: ${JSON.stringify(aberta)}`)
  at.exigeOkSpec = false
  svc.salvar(at)
  const fase = (instrucao) => ({ nome: 'Gravar as três decisões de 17/11 e o README', instrucao, teste: '`git diff --name-status homolog...HEAD` mostra 6 linhas', depende: [], repositorio: 'Ctrle7Api', documentacao: true })
  const definir = (instrucao) => svc.definirFases([fase(instrucao)], 'o diff tem 6 arquivos', 'as três decisões estão gravadas', true, 'o diff')
  const errada = definir(INSTRUCAO)
  ok('4.3: o definir_fases com a instrução real é recusado pela forma do Status, antes de a fase existir', errada.ok === false && /A guarda das decisões só deixa a linha `Status:`/.test(errada.mensagem) && errada.mensagem.startsWith('fase 1 ('), errada.mensagem)
  const certa = definir(CERTA)
  ok('4.3: com a forma da guarda o mesmo plano é aceito', certa.ok === true, String(certa.mensagem))
  const fonte = (await import('node:fs')).readFileSync(join(process.cwd(), 'src', 'main', 'atividades.ts'), 'utf8')
  ok('4.3: a fase acrescentada passa pela mesma conferência', /recusaDaFormaDoStatusDaAdr\(`fase acrescentada \$\{i \+ 1\}`, f\)/.test(fonte) && /recusaDaFormaDoStatusDaAdr\(`fase \$\{i \+ 1\}`, f\)/.test(fonte))
}

rmSync(dir, { recursive: true, force: true })
if (falhas) {
  console.log(`\n${falhas} falha(s) de ${total}`)
  process.exit(1)
}
console.log(`\ntudo certo (${total})`)
process.exit(0)
