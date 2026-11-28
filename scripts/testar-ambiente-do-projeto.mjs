/**
 * A saúde do ambiente de teste por projeto (`src/main/ambienteDoProjeto.ts`, 28/11).
 *
 * Na semana de 22 a 27/11 o ambiente da atividade não subiu em 5 atividades por causa do ambiente (4 vezes o programa ausente na imagem do
 * contêiner, 1 vez o dump do banco), e cada atividade descobriu sozinha. Aqui se prova: (1) a classificação da falha pelo texto, conservadora;
 * (2) a memória por projeto, que continua a sequência da mesma causa e some quando o ambiente sobe; (3) os textos que a plataforma mostra.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'ambiente-do-projeto-'))
const saida = join(dir, 'ambienteDoProjeto.mjs')
buildSync({ entryPoints: ['src/main/ambienteDoProjeto.ts'], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: saida, logLevel: 'error' })
const A = await import(pathToFileURL(saida).href)

// As formas do texto como a plataforma as recebe (a do programa ausente vem cortada em 260 caracteres pelo evento do pré-aquecimento).
const SEM_PROGRAMA =
  'o comando saiu (código 1) antes de ficar pronto: [preview] não subiu: docker exec lab-preview-4079942-1795640136295 empacotador install --no-interaction --no-progress saiu com código 127 · OCI runtime exec failed: exec failed: unable to start container process: exec: "empacotador": executable file not found in $PATH'
const SEM_PROGRAMA_CORTADO = SEM_PROGRAMA.slice(0, 215)
const DUMP = 'o comando saiu (código 1) antes de ficar pronto: WARNING: option --ssl-verify-server-cert is disabled, because of an insecure passwordless login. · [preview] não subiu: mariadb-dump da base de origem saiu com erro'

console.log('(1) a classificação da falha de subida: do ambiente só o que vem do docker, do dump, da rede e da máquina')
{
  const c = A.classificarFalhaDeSubida(SEM_PROGRAMA)
  ok('programa ausente na imagem (o exec do docker não acha): do ambiente, com o nome do programa, e repetir não adianta', c.doAmbiente && c.causa === 'ferramenta-ausente' && c.ferramenta === 'empacotador' && c.repetirNaoAdianta === true, JSON.stringify(c))
  const cortado = A.classificarFalhaDeSubida(SEM_PROGRAMA_CORTADO)
  ok('o mesmo texto cortado antes do "executable file not found": ainda é ferramenta ausente, e o nome sai do docker exec', !SEM_PROGRAMA_CORTADO.includes('executable file') && cortado.causa === 'ferramenta-ausente' && cortado.ferramenta === 'empacotador', JSON.stringify(cortado))
  const dump = A.classificarFalhaDeSubida(DUMP)
  ok('dump do banco de origem que falhou: do ambiente, e pode ser passageiro (repetir uma vez vale)', dump.doAmbiente && dump.causa === 'copia-do-banco' && dump.repetirNaoAdianta === false, JSON.stringify(dump))
  ok('imagem que não existe na máquina', A.classificarFalhaDeSubida("Unable to find image 'lab-php:latest' locally · pull access denied for lab-php").causa === 'imagem')
  ok('docker fora do ar ou disco cheio: da máquina', A.classificarFalhaDeSubida('Cannot connect to the Docker daemon at unix:///var/run/docker.sock').causa === 'maquina' && A.classificarFalhaDeSubida('write /var/lib/docker/tmp/x: no space left on device').causa === 'maquina')
  ok('sem rede para baixar dependência: do ambiente e passageiro', A.classificarFalhaDeSubida('curl: (6) Could not resolve host: repo.exemplo.test').causa === 'rede' && A.classificarFalhaDeSubida('Could not resolve host: x').repetirNaoAdianta === false)
  // O que NÃO pode virar "do ambiente": o script que a própria atividade quebrou imprime coisa parecida.
  const doCodigo = [
    'o comando saiu (código 1) antes de ficar pronto: sh: 1: vitee: not found · npm ERR! code ELIFECYCLE',
    'o comando saiu (código 127) antes de ficar pronto: bash: empacotar-tudo: command not found',
    'o comando saiu (código 1) antes de ficar pronto: PHP Parse error: syntax error, unexpected token ";" in app/Http/Kernel.php on line 12',
    'o comando saiu (código 1) antes de ficar pronto: [preview] não subiu: a Api respondeu 500 em /saude',
    'passou de 360 s e ainda estava montando'
  ]
  const errados = doCodigo.filter((t) => A.classificarFalhaDeSubida(t).doAmbiente)
  ok(`${doCodigo.length} falhas que podem ser do código da atividade NÃO são classificadas como do ambiente`, errados.length === 0, errados.join(' | '))
  ok('a parada que a própria plataforma pediu nunca é falha do ambiente, nem antes do código', !A.classificarFalhaDeSubida('pedido de parar (reinício)', { antesDoCodigo: true }).doAmbiente)
  const antes = A.classificarFalhaDeSubida(doCodigo[3], { antesDoCodigo: true })
  ok('texto desconhecido ANTES de qualquer fase de código (pré-aquecimento no ok do plano): é do ambiente, causa "antes-do-codigo"', antes.doAmbiente && antes.causa === 'antes-do-codigo' && antes.repetirNaoAdianta === false, JSON.stringify(antes))
  ok('texto vazio, nulo ou torto não quebra e não classifica', [undefined, null, '', 42].every((t) => A.classificarFalhaDeSubida(t).doAmbiente === false))
}

console.log('\n(2) a memória por projeto: grava só o que é do ambiente, continua a sequência da mesma causa e some quando sobe')
{
  const home = mkdtempSync(join(dir, 'casa-'))
  ok('sem arquivo: nenhum ambiente fora', A.ambienteDoProjetoFora(home, 'lab') === null && !existsSync(A.arquivoDoAmbienteDoProjeto(home)))
  const naoGrava = A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-25T17:40:00.000Z', atividade: 'lab-a0', motivo: 'sh: 1: vitee: not found' })
  ok('falha que pode ser do código da atividade NÃO entra na memória do projeto', naoGrava === null && A.ambienteDoProjetoFora(home, 'lab') === null)
  const r1 = A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-25T17:48:00.000Z', atividade: 'lab-a1', motivo: SEM_PROGRAMA })
  ok('a primeira falha do ambiente grava: desde = em, 1 vez, a atividade', r1?.desde === '2026-11-25T17:48:00.000Z' && r1.vezes === 1 && r1.atividades.join() === 'lab-a1' && r1.ferramenta === 'empacotador' && r1.motivo.length <= 400, JSON.stringify(r1))
  A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-25T18:08:00.000Z', atividade: 'lab-a1', motivo: SEM_PROGRAMA })
  const r3 = A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-26T18:09:00.000Z', atividade: 'lab-a2', motivo: SEM_PROGRAMA_CORTADO })
  ok('a mesma causa em outra atividade continua a sequência: desde não muda, 3 vezes, 2 atividades, a última por último', r3.desde === '2026-11-25T17:48:00.000Z' && r3.em === '2026-11-26T18:09:00.000Z' && r3.vezes === 3 && r3.atividades.join() === 'lab-a1,lab-a2' && r3.atividade === 'lab-a2', JSON.stringify(r3))
  ok('o que se lê é o que foi gravado, e outro projeto não vê nada', A.ambienteDoProjetoFora(home, 'lab')?.vezes === 3 && A.ambienteDoProjetoFora(home, 'outro') === null)
  const outra = A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-27T02:00:00.000Z', atividade: 'lab-a3', motivo: DUMP })
  ok('outra causa começa uma sequência nova (desde, vezes e atividades recomeçam)', outra.causa === 'copia-do-banco' && outra.desde === '2026-11-27T02:00:00.000Z' && outra.vezes === 1 && outra.atividades.join() === 'lab-a3', JSON.stringify(outra))
  const apagado = A.registrarSubidaDoAmbienteDoProjeto(home, 'lab')
  ok('o ambiente subiu: o registro some, e a função devolve o que havia', apagado?.causa === 'copia-do-banco' && A.ambienteDoProjetoFora(home, 'lab') === null)
  ok('subir de novo sem nada guardado não faz nada', A.registrarSubidaDoAmbienteDoProjeto(home, 'lab') === null)
  const muitas = Array.from({ length: 15 }, (_, i) => A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: `2026-11-28T10:${String(i).padStart(2, '0')}:00.000Z`, atividade: `lab-b${i}`, motivo: SEM_PROGRAMA })).at(-1)
  ok('a lista de atividades tem teto (12, as mais novas), e a contagem de vezes segue inteira', muitas.atividades.length === 12 && muitas.atividades.at(-1) === 'lab-b14' && muitas.atividades[0] === 'lab-b3' && muitas.vezes === 15, JSON.stringify(muitas.atividades))
  ok('falha antes do código com texto desconhecido entra na memória, como "antes-do-codigo"', A.registrarFalhaDoAmbienteDoProjeto(home, 'outro', { em: '2026-11-28T11:00:00.000Z', atividade: 'outro-a1', motivo: 'o comando saiu (código 3): erro que ninguém viu antes', antesDoCodigo: true })?.causa === 'antes-do-codigo')
  ok('sem apelido nada é gravado', A.registrarFalhaDoAmbienteDoProjeto(home, '', { em: '2026-11-28T11:00:00.000Z', atividade: 'x', motivo: SEM_PROGRAMA }) === null)
  // Arquivo torto não derruba ninguém: vale como vazio, e a próxima gravação o refaz.
  writeFileSync(A.arquivoDoAmbienteDoProjeto(home), '{ isto não é json')
  ok('arquivo corrompido: lê como vazio, sem lançar', A.ambienteDoProjetoFora(home, 'lab') === null)
  A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-28T12:00:00.000Z', atividade: 'lab-c1', motivo: SEM_PROGRAMA })
  ok('...e a gravação seguinte refaz o arquivo', JSON.parse(readFileSync(A.arquivoDoAmbienteDoProjeto(home), 'utf8')).lab.vezes === 1)
  writeFileSync(A.arquivoDoAmbienteDoProjeto(home), JSON.stringify({ lab: { causa: 'ferramenta-ausente' }, velho: ['x'] }))
  ok('registro sem os campos obrigatórios vale como nenhum', A.ambienteDoProjetoFora(home, 'lab') === null && A.ambienteDoProjetoFora(home, 'velho') === null)
}

console.log('\n(3) os textos: o aviso cedo (contexto e cartão do plano) e a saída dita na recusa da subida')
{
  const home = mkdtempSync(join(dir, 'casa-textos-'))
  ok('sem falha guardada o aviso é vazio (o contexto e o cartão ficam como eram)', A.avisoDoAmbienteDoProjeto(null) === '')
  A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-25T17:48:00.000Z', atividade: 'lab-a1', motivo: SEM_PROGRAMA })
  const r = A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-26T18:09:00.000Z', atividade: 'lab-a2', motivo: SEM_PROGRAMA })
  const aviso = A.avisoDoAmbienteDoProjeto(r)
  ok(
    'o aviso diz desde quando, a causa em palavras, quantas vezes e em quantas atividades, que é do ambiente, e o conserto',
    aviso.includes('não sobe** desde 2026-11-25 17:48Z') && aviso.includes('falta o programa `empacotador` dentro do contêiner') && aviso.includes('2 subidas falhas em 2 atividades, a última em lab-a2') && aviso.includes('do ambiente, não do código') && aviso.includes('instalar `empacotador` na imagem'),
    aviso
  )
  ok('...e não manda desistir: a plataforma tenta uma vez no ok do plano e apaga o aviso se subir', aviso.includes('tenta subir uma vez no ok do plano e apaga este aviso se der certo') && aviso.includes('fica sem prova executada e sem QA'), aviso)
  const passageiro = A.avisoDoAmbienteDoProjeto(A.registrarFalhaDoAmbienteDoProjeto(home, 'lab', { em: '2026-11-27T02:00:00.000Z', atividade: 'lab-a3', motivo: DUMP }))
  ok('causa que costuma passar sozinha: o aviso diz que pode ter sido passageiro, no singular', passageiro.includes('Pode ter sido passageiro') && passageiro.includes('1 subida falha em 1 atividade') && !passageiro.includes('sem QA'), passageiro)
  const c = A.classificarFalhaDeSubida(SEM_PROGRAMA)
  const saida1 = A.saidaDaFalhaDoAmbiente(c, r)
  ok(
    'a saída da recusa: é do ambiente, é a mesma falha desde tal hora, NÃO subir de novo, a escolha é do dono e cada papel sabe como levá-la a ele',
    saida1.includes('Isto é do AMBIENTE, não do código da atividade') && saida1.includes('É a mesma falha desde 2026-11-25 17:48Z') && saida1.includes('NÃO chame subir_preview outra vez') && saida1.includes('Techlead: pedir_triagem (bloqueia: true)') && saida1.includes('Arquiteta: pergunte a ele agora (perguntar_ao_jean)') && saida1.includes('A escolha é do Jean: provar pelo código ou esperar o conserto'),
    saida1
  )
  const primeira = A.saidaDaFalhaDoAmbiente(c, { ...r, vezes: 1, atividades: ['lab-a1'] })
  ok('na primeira falha não há histórico a citar', !primeira.includes('É a mesma falha') && primeira.includes('NÃO chame subir_preview outra vez'), primeira)
  const dump = A.saidaDaFalhaDoAmbiente(A.classificarFalhaDeSubida(DUMP), null)
  ok('causa passageira: tentar UMA vez mais e parar se repetir', dump.includes('tente subir_preview UMA vez mais') && dump.includes('pedir_triagem'), dump)
  ok('falha que não é do ambiente não ganha saída nenhuma (a mensagem de sempre fica como era)', A.saidaDaFalhaDoAmbiente(A.classificarFalhaDeSubida('sh: 1: vitee: not found'), null) === '')
  ok('toda causa tem frase e conserto', ['ferramenta-ausente', 'copia-do-banco', 'imagem', 'rede', 'maquina', 'antes-do-codigo', 'desconhecida'].every((causa) => A.fraseDaCausa({ causa }).length > 10 && A.consertoDaCausa({ causa }).length > 10))
}

console.log(`\n${total - falhas}/${total} passaram`)
process.exit(falhas ? 1 : 0)
