#!/usr/bin/env node
/**
 * TESTE SECO de `src/main/receitaDePublicacao.ts` — PENDENCIAS-V3 1.30 (BE), 1.31 (BF) e 1.34 (BI), quinta atividade da REIN
 * (30/10): a receita de publicação como dado da ficha, o build que falta no plano, o git proibido no servidor, o backup que a
 * própria atividade criou e não apaga, o teto de escritas soltas e a pergunta ao Jean sobre o estado do servidor.
 *
 *   npm run test:receita-de-publicacao
 */
import { recusaDeCheckoutForaDaPublicacao, recusaDeFaseDeAmbienteSemAutor, backupQueOComandoApaga, backupsDoPlano, BACKUP_DE_PUBLICACAO, BUILD, buildQueFaltaNoPlano, ehGitDeEscrita, faseDeBuildQueFalta, recusaDeBuildQueFaltaNoPlano, MAX_ESCRITAS_SOLTAS_POR_FASE, perguntaSobreEstadoDoServidor, perguntaPedeAcaoNaTela, recusaDePerguntaDeAcaoNaTela, recusaDeBackupApagado, recusaDeBuildQueFalta, recusaDeEscritaSolta, recusaDePerguntaSobreOServidor, textoDaReceita, MEXE_NO_SERVIDOR, arquivosQueAReceitaNaoLeva } from '../src/main/receitaDePublicacao.ts'

let falhou = 0
function ok(nome, cond, detalhe = '') {
  if (cond) console.log(`OK   - ${nome}`)
  else {
    falhou++
    console.log(`ERRO - ${nome}${detalhe ? `\n       ${String(detalhe).slice(0, 500)}` : ''}`)
  }
}

// A receita da REIN como o Jean a ditou em 29 e 30/10.
const REIN = {
  receita: [
    'Api: enviar app, routes, config e database para <pasta>.novo; mv do atual para .pubNN e do .novo para o lugar; php artisan migrate --force, config:cache, route:cache.',
    'Web: build de produção (npm ci; VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build; COMMIT.txt) copiado para provas/; enviar para web/6.6.0.novo; mv com backup .pubNN.',
    'Conferir: GET /versao e grep do que mudou no bundle publicado; md5 das pastas contra a branch.'
  ],
  build: { Ctrle7Web: 'VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build' },
  naoTocar: ['.env', 'storage', 'vendor'],
  git: 'nunca',
  reload: 'sudo systemctl reload php8.5-fpm',
  backup: '.pub<NN>'
}

// O texto que o plano e a fase recebem.
const t = textoDaReceita('homologacao', REIN)
ok('texto da receita: cabeçalho com o ambiente, os passos numerados e as regras duras', t.startsWith('**Receita de publicação de "homologacao"') && t.includes('1. Api: enviar') && t.includes('3. Conferir') && t.includes('build ANTES de enviar, como passo `build` do plano de publicar_no_ambiente') && t.includes('git do servidor NÃO se toca') && t.includes('`.pub<NN>`') && t.includes('`.env`, `storage`, `vendor`') && t.includes('`sudo systemctl reload php8.5-fpm` é do Jean'), t)
ok('texto da receita sem regras: só os passos', !textoDaReceita('x', { receita: ['um'] }).includes('Regras:'))

// O build que falta — o plano real da quinta atividade (8 fases, a 8 de ambiente, 4 do Web, nenhuma de build).
const PLANO_REAL = [
  { nome: 'Gateway: listarProdutos na api/v1 do Ctrl-e', instrucao: 'Em app/Contracts/ClienteLegado.php…', repositorio: 'Ctrle7Api' },
  { nome: 'GET /pecas aceita a OS e devolve meta', instrucao: '…', repositorio: 'Ctrle7Api' },
  { nome: 'Busca de peça da fonte ctrle pela rota do Ctrl-e', instrucao: '…', repositorio: 'Ctrle7Api' },
  { nome: 'Web: chamada da busca de peça da OS', instrucao: 'Em src/api/catalogo.ts…', repositorio: 'Ctrle7Web' },
  { nome: 'Tela da OS: busca de peça com sugestões', instrucao: '…', repositorio: 'Ctrle7Web' },
  { nome: 'Nova OS de fonte ctrle não oferece peça', instrucao: '…', repositorio: 'Ctrle7Web' },
  { nome: 'Pontos de prova (data-testid) para a QA', instrucao: '…', repositorio: 'Ctrle7Web' },
  { nome: 'Publicar Api e Web em homologação, pedir o reload e limpar sobras', instrucao: 'Publicar a Api por troca de pastas e o Web…', tipo: 'ambiente' }
]
const falta = faseDeBuildQueFalta(PLANO_REAL, REIN)
ok('plano real da quinta atividade: falta o build do Ctrle7Web antes da fase 8', falta && falta.repositorio === 'Ctrle7Web' && falta.fasePublicacao === 8 && falta.comando === REIN.build.Ctrle7Web, JSON.stringify(falta))
ok('a recusa cita a fase de publicação, o repositório, o comando e o que acrescentar', recusaDeBuildQueFalta(falta, 'homologacao').includes('fase 8') && recusaDeBuildQueFalta(falta, 'homologacao').includes('Ctrle7Web') && recusaDeBuildQueFalta(falta, 'homologacao').includes('npm run build') && recusaDeBuildQueFalta(falta, 'homologacao').includes('sem-teste'))
const COM_BUILD = [...PLANO_REAL.slice(0, 7), { nome: 'Build do Web para produção', instrucao: 'Na pasta Ctrle7Web: npm ci; VITE_BASE=… npm run build; copiar dist/ para provas/dist-pub31/', repositorio: 'Ctrle7Web' }, PLANO_REAL[7]]
ok('com a fase de build antes da publicação: nada falta', faseDeBuildQueFalta(COM_BUILD, REIN) === null)
ok('build depois da publicação não vale', faseDeBuildQueFalta([...PLANO_REAL, COM_BUILD[7]], REIN) !== null)
ok('plano que não toca o Web: nada falta', faseDeBuildQueFalta([PLANO_REAL[0], PLANO_REAL[7]], REIN) === null)
ok('plano sem fase de publicação: nada falta', faseDeBuildQueFalta(PLANO_REAL.slice(0, 7), REIN) === null)
ok('ficha sem receita ou sem build: inerte', faseDeBuildQueFalta(PLANO_REAL, undefined) === null && faseDeBuildQueFalta(PLANO_REAL, { receita: ['x'] }) === null)

// FLUXO-V3 F2 (30/10): o build é PASSO do plano de publicação, não fase — o texto da receita diz isso, com o passo pronto para copiar.
ok('texto da receita: o build é passo `build` do plano de publicar_no_ambiente, nesta VPS, na pasta do repositório, e não fase', t.includes('roda nesta VPS, na pasta do repositório') && t.includes("{tipo:'build', repositorio:'Ctrle7Web', comando:'VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=/ctrle7/bridge/6.6.0/api/v1 npm run build'}") && t.includes('não é fase do plano da atividade') && !t.includes('fase de build no plano'), t)

// O build que falta NO PLANO DE PUBLICAÇÃO: a atividade tocou o Web (fases de código ok), o plano envia e não tem o passo build.
const ENVIA = [{ tipo: 'enviar' }, { tipo: 'comando' }, { tipo: 'comando' }]
// 07/11 (6.3): o passo build vale só com o comando da ficha.
const COM_PASSO_BUILD = [{ tipo: 'build', repositorio: 'Ctrle7Web', comando: REIN.build.Ctrle7Web }, ...ENVIA]
const FASES_OK_SEM_BUILD = PLANO_REAL.slice(0, 7)
const faltaNoPlano = buildQueFaltaNoPlano(ENVIA, REIN, ['Ctrle7Api', 'Ctrle7Web'], FASES_OK_SEM_BUILD)
ok('plano que envia sem o passo build do Web tocado: falta o build do Web, com o comando da ficha', faltaNoPlano && faltaNoPlano.repositorio === 'Ctrle7Web' && faltaNoPlano.comando === REIN.build.Ctrle7Web, JSON.stringify(faltaNoPlano))
ok('a recusa diz o passo exato a acrescentar, antes do primeiro "enviar", e que roda nesta VPS', recusaDeBuildQueFaltaNoPlano(faltaNoPlano, 'homologacao').includes(`{tipo:'build', repositorio:'Ctrle7Web', comando:'${REIN.build.Ctrle7Web}'}`) && recusaDeBuildQueFaltaNoPlano(faltaNoPlano, 'homologacao').includes('ANTES do primeiro "enviar"') && recusaDeBuildQueFaltaNoPlano(faltaNoPlano, 'homologacao').includes('nesta VPS') && recusaDeBuildQueFaltaNoPlano(faltaNoPlano, 'homologacao').startsWith('recusado antes de perguntar ao Jean'), recusaDeBuildQueFaltaNoPlano(faltaNoPlano, 'homologacao'))
ok('com o passo build do Web no plano: nada falta', buildQueFaltaNoPlano(COM_PASSO_BUILD, REIN, ['Ctrle7Api', 'Ctrle7Web'], FASES_OK_SEM_BUILD) === null)
ok('passo build do Web com outro comando (npm run build puro): falta o da ficha', buildQueFaltaNoPlano([{ tipo: 'build', repositorio: 'Ctrle7Web', comando: 'npm run build' }, ...ENVIA], REIN, ['Ctrle7Api', 'Ctrle7Web'], FASES_OK_SEM_BUILD)?.repositorio === 'Ctrle7Web')
ok('passo build de OUTRO repositório não vale pelo Web', buildQueFaltaNoPlano([{ tipo: 'build', repositorio: 'Ctrle7Api' }, ...ENVIA], REIN, ['Ctrle7Web'], FASES_OK_SEM_BUILD) !== null)
ok('o Web não foi tocado (só a Api): nada falta', buildQueFaltaNoPlano(ENVIA, REIN, ['Ctrle7Api'], PLANO_REAL.slice(0, 3)) === null)
ok('plano sem "enviar" (só comandos no servidor): nada falta — não há dist a enviar', buildQueFaltaNoPlano([{ tipo: 'comando' }, { tipo: 'comando' }], REIN, ['Ctrle7Web'], FASES_OK_SEM_BUILD) === null)
ok('compatibilidade com o plano antigo: uma fase de código ok que É o build do Web (régua BUILD) dispensa o passo', buildQueFaltaNoPlano(ENVIA, REIN, ['Ctrle7Web'], [...FASES_OK_SEM_BUILD, COM_BUILD[7]]) === null)
ok('fase de build de outro repositório, ou fase de ambiente com "build" no nome, não dispensa', buildQueFaltaNoPlano(ENVIA, REIN, ['Ctrle7Web'], [...FASES_OK_SEM_BUILD, { ...COM_BUILD[7], repositorio: 'Ctrle7Api' }]) !== null && buildQueFaltaNoPlano(ENVIA, REIN, ['Ctrle7Web'], [...FASES_OK_SEM_BUILD, { ...COM_BUILD[7], tipo: 'ambiente' }]) !== null)
ok('ficha sem receita ou sem build: inerte no plano também', buildQueFaltaNoPlano(ENVIA, undefined, ['Ctrle7Web'], FASES_OK_SEM_BUILD) === null && buildQueFaltaNoPlano(ENVIA, { receita: ['x'] }, ['Ctrle7Web'], FASES_OK_SEM_BUILD) === null)
ok('a régua BUILD é exportada e casa "npm run build", "vite build", "dist/" e "compilar"', BUILD instanceof RegExp && BUILD.test('npm run build') && BUILD.test('copiar dist/ para provas') && BUILD.test('Compilação do Web') && !BUILD.test('ajustar a tela da OS'))

// git no servidor.
for (const c of ['git reset --hard HEAD', 'git reset --hard origin/homolog', 'git checkout -- .', 'git stash push -u -m limpeza', 'git pull --ff-only origin homolog', 'git fetch origin', 'cd x && git clean -fd']) ok(`git de escrita: ${c}`, ehGitDeEscrita(c))
for (const c of ['git log --oneline -1', 'git status --short', 'git show HEAD:config/versao.php', 'git diff --stat', 'git rev-parse HEAD', 'git branch --show-current', 'ls -la', 'cat .git/HEAD']) ok(`leitura, não é git de escrita: ${c}`, !ehGitDeEscrita(c))

// Os backups do plano real (11 passos) e o `rm` deles.
const PASSOS = [
  { tipo: 'comando', comando: 'mv /var/www/html/ctrle7/api/6.6.0/app /var/www/html/ctrle7/api/6.6.0/app.pub30a' },
  { tipo: 'comando', comando: 'mv /var/www/html/ctrle7/api/6.6.0/app.novo /var/www/html/ctrle7/api/6.6.0/app' },
  { tipo: 'comando', comando: 'mv /var/www/html/ctrle7/web/6.6.0 /var/www/html/ctrle7/web/6.6.0.pub30a' },
  { tipo: 'enviar', origem: 'Ctrle7Web/dist', destino: '/var/www/html/ctrle7/web/6.6.0.novo' },
  { tipo: 'comando', comando: 'php artisan migrate --force' },
  { tipo: 'comando', comando: 'mv /srv/x/atual /srv/x/anterior-2026-10-30' }
]
const backups = backupsDoPlano(PASSOS)
ok('backupsDoPlano: só os destinos de mv com cara de backup', JSON.stringify(backups) === JSON.stringify(['/var/www/html/ctrle7/api/6.6.0/app.pub30a', '/var/www/html/ctrle7/web/6.6.0.pub30a']), JSON.stringify(backups))
ok('BACKUP_DE_PUBLICACAO casa .pub30a, .anterior, .anterior-x, .bak e não casa .novo nem a pasta no ar', BACKUP_DE_PUBLICACAO.test('x.pub30a') && BACKUP_DE_PUBLICACAO.test('6.6.0.anterior') && BACKUP_DE_PUBLICACAO.test('6.6.0.anterior-2026-10-30') && BACKUP_DE_PUBLICACAO.test('app.bak') && !BACKUP_DE_PUBLICACAO.test('app.novo') && !BACKUP_DE_PUBLICACAO.test('/var/www/html/ctrle7/web/6.6.0'))
ok('o rm do plano de 01:10 (o Web de antes da atividade) é pego', backupQueOComandoApaga('rm -rf /var/www/html/ctrle7/web/6.6.0.pub30a', backups) === '/var/www/html/ctrle7/web/6.6.0.pub30a')
ok('rm relativo (cd na pasta do ambiente) também é pego pelo fim do caminho', backupQueOComandoApaga('rm -rf app.pub30a', backups) === '/var/www/html/ctrle7/api/6.6.0/app.pub30a')
ok('só apagar conta: mv por cima do backup (plano repetido) passa; rm de sobra antiga (pub29b) passa; ls não é apagar', backupQueOComandoApaga('mv /var/www/html/ctrle7/web/6.6.0 /var/www/html/ctrle7/web/6.6.0.pub30a', backups) === null && backupQueOComandoApaga('rm -rf /var/www/html/ctrle7/api/6.6.0/app.pub29b', backups) === null && backupQueOComandoApaga('ls /var/www/html/ctrle7/web/6.6.0.pub30a', backups) === null)
ok('a recusa diz que é o volta-atrás e quando se apaga', recusaDeBackupApagado('/x/app.pub30a').includes('volta-atrás') && recusaDeBackupApagado('/x/app.pub30a').includes('publicação SEGUINTE'))

// Escritas soltas.
ok('teto de escritas soltas é 2 e a recusa manda para o plano com passos enviar/comando', MAX_ESCRITAS_SOLTAS_POR_FASE === 2 && recusaDeEscritaSolta('homologacao', 2, 'envio').includes('publicar_no_ambiente') && recusaDeEscritaSolta('homologacao', 2, 'envio').includes('"enviar"'))

// A pergunta sobre o estado do servidor (a de 00:07:49 de 30/10) e as que não são.
const P1 = 'A fase 8 precisa publicar o Web em homologação com o código da branch busca-de-peça (commit e8fd8af em origin/homolog, sem mudança desde lá). O dist/ em /var/www/html/ctrle7/web/6.6.0 existe e está atualizado para esse commit? Ou preciso gerar um dist/ novo?'
const O1 = [{ rotulo: 'dist/ está OK, use o que tem', porque: 'A publicação anterior já deixou o dist/ pronto' }, { rotulo: 'Gerar dist/ novo nesta atividade', porque: '…' }, { rotulo: 'Conferir no servidor', porque: 'Você acessa o servidor remoto; confira se o dist/ está em e8fd8af e me volta a resposta' }]
ok('a pergunta do dist/ é sobre o estado do servidor', perguntaSobreEstadoDoServidor(P1, O1) !== null, String(perguntaSobreEstadoDoServidor(P1, O1)))
ok('só a opção "Conferir no servidor — você acessa" já basta', perguntaSobreEstadoDoServidor('Qual caminho prefere para o Ver mais?', [{ rotulo: 'Conferir no servidor', porque: 'Você acessa o servidor remoto e me diz' }]) !== null)
ok('decisão de contrato não é pergunta sobre o servidor', perguntaSobreEstadoDoServidor('A fase 15 precisa corrigir tem_mais. Qual das três você aprova: campo na resposta, parâmetro novo ou Cache?', [{ rotulo: 'Adicionar campo à resposta', porque: 'GET /pecas devolve meta.itensNestaPagina' }, { rotulo: 'Front envia itens carregados', porque: '…' }]) === null)
ok('pergunta de escopo não é pergunta sobre o servidor', perguntaSobreEstadoDoServidor('Troco o select por um campo de busca com sugestões, como o de cliente?', [{ rotulo: 'Campo de busca, como o de cliente', porque: '…' }, { rotulo: 'Manter o select', porque: '…' }]) === null)
ok('a recusa manda medir com consultar_ambiente e cita o ambiente', recusaDePerguntaSobreOServidor('está atualizado', ['homologacao', 'teste05']).includes('consultar_ambiente') && recusaDePerguntaSobreOServidor('x', ['homologacao']).includes('"homologacao"'))

// Rodada 4 da REIN (08/11): a Arquiteta pediu ao Jean para criar uma OS na tela, com a opção "Criei".
const P4 = 'O que eu conferi: a última OS é a 1026. Por isso C4 e C5 só se provam com uma OS nova.\n\nRoteiro:\n1) Entre no site do C7 de homologação como Suporte.\n2) Abra Ordens de serviço → Nova OS.\n\nVocê cria a OS agora?'
const F4 = 'A arquiteta do REIN precisa que você crie uma OS de teste no site do C7 de homologação e diga o número dela.'
ok('a pergunta da rodada 4 pede ação na tela (pelo texto, pela frase e pela opção "Criei")', perguntaPedeAcaoNaTela(P4, F4, []) !== null && perguntaPedeAcaoNaTela('Como seguimos?', F4, []) !== null && perguntaPedeAcaoNaTela('Como seguimos?', undefined, [{ rotulo: 'Criei (número no campo outro)' }]) !== null)
ok('pergunta de produto sobre a tela não é pedido de ação', perguntaPedeAcaoNaTela('Quando você cria uma OS, o que espera ver no cabeçalho?', 'Pergunta sobre o cabeçalho da OS.', [{ rotulo: 'Número e loja', porque: 'x' }, { rotulo: 'Só o número', porque: 'y' }]) === null)
ok('decisão de seguir sem a prova não é pedido de ação', perguntaPedeAcaoNaTela('Sem a OS, C1 fica sem prova. Como seguimos?', 'Preciso de uma decisão sua.', [{ rotulo: 'Seguir sem OS nova', porque: 'a' }, { rotulo: 'Parar a atividade', porque: 'b' }]) === null)
ok('em produção a regra não se aplica (lá ninguém cria dado de teste)', perguntaPedeAcaoNaTela('Preciso que você crie a OS na produção e diga o número.', undefined, []) === null)
ok('a recusa diz que a QA opera a tela, cita o login e o dados_de_teste', recusaDePerguntaDeAcaoNaTela('Criei', ['suporte']).includes('testar_na_tela') && recusaDePerguntaDeAcaoNaTela('Criei', ['suporte']).includes('"suporte"') && recusaDePerguntaDeAcaoNaTela('Criei', ['suporte']).includes('dados_de_teste'))

// A fase 9 da triagem t-1 (git no servidor, sem "publicar") agora é pega; a correção de código que cita homologação, não.
const FASE_9 = 'Limpar a árvore suja de homolog\nEm `/var/www/html/ctrle7/api/6.6.0` (repositório Ctrle7Api, branch homolog), descartar as mudanças não commitadas de publicações anteriores (`git reset --hard HEAD`) e atualizar para o topo de homolog (`git pull --ff-only origin homolog`).'
ok('MEXE_NO_SERVIDOR casa a fase 9 de 30/10', MEXE_NO_SERVIDOR.test(FASE_9))
ok('MEXE_NO_SERVIDOR casa "git pull … origin/homolog" e um caminho /srv/', MEXE_NO_SERVIDOR.test('Rode git pull no servidor de homologação') && MEXE_NO_SERVIDOR.test('Confira em /srv/app/atual se o arquivo existe'))
ok('MEXE_NO_SERVIDOR não casa correção de código que cita homologação, nem caminho desta VPS', !MEXE_NO_SERVIDOR.test('Bug: GerarPendenciaDaOs chama o Ctrl-e sem o X-Sessao. A QA viu em homologação. Corrija o gateway e rode git log para citar o commit.') && !MEXE_NO_SERVIDOR.test('Copie dist/ para /home/jean/atividades/x/provas/dist-pub31/ sem commitar') && !MEXE_NO_SERVIDOR.test('git checkout -b feat/x a partir de develop e abra o PR'))

// 05/11 (6.1 da REIN)
const PROVA = { nome: 'Prova crua', tipo: 'ambiente', instrucao: 'Fase de AMBIENTE. 1) Escreva UM arquivo PHP, provas/provar-enderecos.php na pasta desta atividade. Mande-o ao teste05 com enviar_ao_ambiente.' }
ok('fase de ambiente que manda escrever arquivo sem autor é recusada', recusaDeFaseDeAmbienteSemAutor('fase 2', PROVA, [{ instrucao: 'Crie api/v1/recursos/Enderecos.php' }])?.includes('provar-enderecos.php'))
ok('com fase anterior que escreve o arquivo, passa', recusaDeFaseDeAmbienteSemAutor('fase 2', PROVA, [{ instrucao: 'Escreva provas/provar-enderecos.php' }]) === null)
ok('outra fase de ambiente não conta como autora', recusaDeFaseDeAmbienteSemAutor('fase 2', PROVA, [{ tipo: 'ambiente', instrucao: 'provar-enderecos.php' }]) !== null)
ok('publicar, criar pasta e fase de código não são recusados', recusaDeFaseDeAmbienteSemAutor('f', { nome: 'P', tipo: 'ambiente', instrucao: 'Publique a api/v1 e rode php -l em Enderecos.php' }, []) === null && recusaDeFaseDeAmbienteSemAutor('f', { nome: 'P', tipo: 'ambiente', instrucao: 'Crie a pasta nova no servidor' }, []) === null && recusaDeFaseDeAmbienteSemAutor('f', { nome: 'P', instrucao: 'Escreva o arquivo a.php' }, []) === null)
const PUBL = [{ nome: 'Publicar no teste05', tipo: 'ambiente', instrucao: 'publicar_no_ambiente' }]
const BR = ['feat/x']
ok('checkout da branch da atividade num plano com publicação é recusado', recusaDeCheckoutForaDaPublicacao('git checkout -B feat/x origin/feat/x', PUBL, BR)?.includes('publicar_no_ambiente'))
ok('voltar à base passa', recusaDeCheckoutForaDaPublicacao('git checkout -B 6.6.0.1 origin/6.6.0.1', PUBL, BR) === null)
ok('git fetch passa, e plano sem publicação segue com a prova sem cartão', recusaDeCheckoutForaDaPublicacao('git fetch origin feat/x', PUBL, BR) === null && recusaDeCheckoutForaDaPublicacao('git checkout -B feat/x origin/feat/x', [{ nome: 'Código', instrucao: 'x' }], BR) === null)

// 20/11 (lacuna 3 do fim de atividade): a receita enviava app, routes, config e database; a atividade mudou bootstrap/app.php e o servidor ficou com o antigo.
const PASSOS_API = [
  { tipo: 'enviar', origem: 'Ctrle7Api/app', destino: '/srv/api/app.novo' },
  { tipo: 'enviar', origem: 'Ctrle7Api/routes', destino: '/srv/api/routes.novo' },
  { tipo: 'enviar', origem: 'Ctrle7Api/config', destino: '/srv/api/config.novo' },
  { tipo: 'enviar', origem: 'Ctrle7Api/database', destino: '/srv/api/database.novo' },
  { tipo: 'comando', comando: 'php artisan config:cache' }
]
const ND = (arquivos, passos = PASSOS_API, repo = 'Ctrle7Api') => arquivosQueAReceitaNaoLeva(arquivos, passos, repo)
ok('lacuna 3: bootstrap/app.php irmão de app/ que a receita não envia aparece', JSON.stringify(ND(['app/Http/X.php', 'bootstrap/app.php'])) === '["bootstrap/app.php"]', JSON.stringify(ND(['app/Http/X.php', 'bootstrap/app.php'])))
ok('lacuna 3: tudo sob uma origem enviada (inclusive a própria origem): nada', ND(['app/A.php', 'routes/api.php', 'config/x.php', 'database/migrations/1.php']).length === 0)
ok('lacuna 3: teste e documento nunca contam, nem sob pasta irmã', ND(['tests/Feature/XTest.php', 'bootstrap/cache/ATest.php', 'docs/README.md', 'resources/leia.md', 'storage/a.spec.js']).length === 0)
ok('lacuna 3: origem com barras do Windows, ./ e barra final casa igual', ND(['bootstrap/app.php', 'app/B.php'], [{ tipo: 'enviar', origem: '.\\Ctrle7Api\\app\\' }]).join() === 'bootstrap/app.php')
ok('lacuna 3: origem absoluta do clone casa pelo nome do repositório', ND(['bootstrap/app.php', 'app/B.php'], [{ tipo: 'enviar', origem: '/home/x/projetos/Ctrle7Api/app' }]).join() === 'bootstrap/app.php')
ok('lacuna 3: arquivo solto na raiz e pasta com ponto (.github) não contam (ruído)', ND(['composer.json', '.github/workflows/a.yml', '.env.example']).length === 0)
ok('lacuna 3: com passo de build do repositório o build leva tudo: nada', ND(['bootstrap/app.php'], [...PASSOS_API, { tipo: 'build', repositorio: 'Ctrle7Api', comando: 'x' }]).length === 0)
ok('lacuna 3: build de OUTRO repositório não cobre este', ND(['bootstrap/app.php'], [...PASSOS_API, { tipo: 'build', repositorio: 'Ctrle7Web', comando: 'x' }]).join() === 'bootstrap/app.php')
ok('lacuna 3: sem passo de envio (nada declarado) ou sem arquivos: nada a comparar', ND(['bootstrap/app.php'], [{ tipo: 'comando', comando: 'x' }]).length === 0 && ND([]).length === 0)
ok('lacuna 3: origem aninhada (web/dist) só olha irmãos dentro de web/', ND(['web/outro/x.js', 'web/dist/a.js', 'api/z.php'], [{ tipo: 'enviar', origem: 'Ctrle7Web/web/dist' }], 'Ctrle7Web').join() === 'web/outro/x.js')

console.log(falhou ? `\n${falhou} verificação(ões) falharam` : '\nOK: receita de publicação íntegra')
process.exit(falhou ? 1 : 0)
