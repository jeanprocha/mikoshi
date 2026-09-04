#!/usr/bin/env node
/**
 * Semeia (ou REARMA) o laboratório da Mikoshi na VPS.
 *
 * O laboratório é onde ela treina: um CLI de tarefas em Node puro, sem banco,
 * sem rede e sem VPN, com quatro camadas separadas de propósito para que uma
 * tarefa de teste possa pedir mudança em UMA delas e a evidência ser óbvia no
 * diff. A decisão do Jean (2026-09-03) foi criar do zero em vez de duplicar o
 * DKT, e a razão é a frase dele: *"temos a disponibilidade de criar tasks com as
 * complexidades que desejamos"*. Uma cópia do DKT daria a complexidade que ele
 * tem — legado PHP, ODBC, VPN — e não a que se quer exercitar.
 *
 * ## Por que a semente mora no repositório
 *
 * `laboratorio/` aqui é a verdade; `~/projetos/laboratorio` na VPS é a cópia de
 * trabalho. Isso é o que torna **rearmar** possível: depois de um teste que
 * mexeu em tudo, `--rearmar` devolve o projeto ao estado zero em segundos, e o
 * teste seguinte mede o método em vez de medir a sujeira do anterior. É a mesma
 * lição que o benchmark cobrou caro (§6.8: a rodada 2 herdou estado da 1 pela
 * `.IA`, que o git não vê).
 *
 * A tag `base` marca o estado zero. `--rearmar` volta para ela e apaga o resto,
 * INCLUSIVE a `.IA/`, que é ignorada pelo git e por isso não volta sozinha —
 * pela quarta vez neste projeto, cópia nova de repositório é cópia sem memória.
 *
 *   node scripts/semear-laboratorio.mjs             cria se não existir
 *   node scripts/semear-laboratorio.mjs --rearmar   volta ao estado zero
 */
import { execFileSync } from 'child_process'
import { readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative, sep } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
/**
 * A semente e o repositorio `mikoshi-laboratorio`, IRMAO deste na pasta do Jean
 * (e em github.com/jeanprocha/mikoshi-laboratorio).
 *
 * Ele nao mora dentro deste repositorio de proposito: e projeto proprio, com
 * historia propria, como qualquer projeto em que ela vai trabalhar. E a VPS nao
 * tem remoto configurado — `git push` esta no piso permanente do envelope (§5.3),
 * entao ela nunca empurraria nada de la; dar credencial do GitHub a uma maquina
 * que roda agente autonomo seria custo sem beneficio.
 */
const SEMENTE = process.env.MIKOSHI_LAB || join(RAIZ, '..', 'mikoshi-laboratorio')
const HOST = process.env.MIKOSHI_EVAL_HOST || 'mikoshi'
const DESTINO = '/home/jean/projetos/laboratorio'
const rearmar = process.argv.includes('--rearmar')

function ssh(comando, entrada) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, comando], {
    input: entrada ?? '',
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  }).trim()
}

/** Todos os arquivos da semente, com caminho POSIX — o `sep` do Windows não atravessa. */
function arquivos(dir, base = dir) {
  const saida = []
  for (const nome of readdirSync(dir)) {
    if (nome === '.git' || nome === 'node_modules') continue
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho, base))
    else saida.push(relative(base, caminho).split(sep).join('/'))
  }
  return saida
}

/**
 * Manda o projeto inteiro como UM tar em base64 pelo stdin.
 *
 * Um `scp` por arquivo seria uma conexão por arquivo, e montar o `tar` do lado
 * de cá exigiria tar no Windows. Base64 pelo stdin é feio e atravessa qualquer
 * shell sem citação em camada — que é onde este projeto mais erra (§6.2).
 */
function enviar() {
  const lista = arquivos(SEMENTE)
  const partes = lista.map((rel) => ({
    rel,
    conteudo: readFileSync(join(SEMENTE, rel), 'utf8')
  }))
  const pacote = Buffer.from(JSON.stringify(partes), 'utf8').toString('base64')
  const script = `
set -e
mkdir -p ${DESTINO}
cd ${DESTINO}
node -e '
const fs=require("fs"), path=require("path");
let b="";process.stdin.on("data",d=>b+=d).on("end",()=>{
  const partes=JSON.parse(Buffer.from(b.trim(),"base64").toString("utf8"));
  for (const p of partes) {
    const alvo=path.join(process.cwd(), p.rel);
    fs.mkdirSync(path.dirname(alvo),{recursive:true});
    fs.writeFileSync(alvo,p.conteudo,"utf8");
  }
  console.log(partes.length+" arquivos");
});'
`
  return ssh(script, pacote)
}

function main() {
  const existe = ssh(`test -d ${DESTINO}/.git && echo sim || echo nao`) === 'sim'

  if (existe && !rearmar) {
    console.log(`o laboratório já existe em ${HOST}:${DESTINO}`)
    console.log('use --rearmar para devolvê-lo ao estado zero')
    console.log(ssh(`cd ${DESTINO} && git log --oneline -1 && git status --short | head -5`))
    return
  }

  if (existe && rearmar) {
    /**
     * A `.IA` e ARQUIVADA antes de sumir, e nao simplesmente apagada.
     *
     * Ela mora dentro do projeto e nao e versionada (decisao da G.8 §0.3,
     * reconfirmada pelo Jean em 2026-09-04), entao o `git clean -fdx` do reset
     * leva junto o conhecimento duravel que a arquiteta escreveu durante o
     * exercicio — e no primeiro aceite ela escreveu coisa boa de verdade
     * ("filtrar tambem e reordenar").
     *
     * Resetar a `.IA` continua certo: exercicio que herda a memoria do anterior
     * mede a memoria herdada, que e a contaminacao que o benchmark ja cobrou
     * caro (§6.8). O que estava errado era o conhecimento MORRER no reset. Ele
     * passa a ser arquivado com carimbo, para eu poder ler depois e decidir o
     * que merece subir para a SEMENTE — que e onde conhecimento duravel de
     * verdade deve viver, para o proximo exercicio ja nascer com ele.
     */
    const carimbo = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const destinoIA = `/home/jean/laboratorio-ia/${carimbo}`
    const arquivou = ssh(
      `if [ -d ${DESTINO}/.IA ]; then mkdir -p ${destinoIA} && cp -a ${DESTINO}/.IA ${destinoIA}/ && echo ${destinoIA}; else echo NADA; fi`
    )
    if (arquivou !== 'NADA') console.log(`.IA do exercício anterior arquivada em ${arquivou}`)

    // `git clean -fdx` com o `-x` de propósito: sem ele a `.IA/` (ignorada)
    // sobreviveria com as anotações do teste anterior, e o teste seguinte
    // começaria com memória que não é dele.
    // `checkout master` e nao `checkout base`: `base` e TAG, e checar tag
    // deixa o repositorio em HEAD destacado. O commit que a proxima atividade
    // fizer nasceria orfao — recuperavel so pelo reflog, e ninguem procura
    // reflog seis meses depois. Quem achou foi a propria arquiteta, no primeiro
    // aceite do laboratorio, e ela recusou consertar por conta: mover branch e
    // merge, e merge nao e decisao dela.
    ssh(`cd ${DESTINO} && git checkout -q master && git reset -q --hard base && git clean -qfdx`)
    console.log('árvore devolvida à tag `base`')
  }

  console.log(enviar())

  if (!existe) {
    ssh(
      `cd ${DESTINO} && git init -q . && git config user.email lab@mikoshi && git config user.name laboratorio && ` +
        `printf '.IA/\\n.tarefas.json\\n' > .git/info/exclude && ` +
        `git add -A && git commit -q -m 'estado zero do laboratorio' && git tag -f base`
    )
    console.log('repositório criado, tag `base` marcada')
  } else {
    // Depois do rearmar os arquivos voltam idênticos ao commit `base`, então
    // não há o que commitar — e é assim que se sabe que o rearmar funcionou.
    const sujo = ssh(`cd ${DESTINO} && git status --short`)
    /**
     * A tag `base` AVANCA quando a semente avanca.
     *
     * O laboratorio evolui com os exercicios — foi o desenho do Jean ao propo-lo
     * ("criamos um projeto do zero e vamos evoluindo ele nos testes"). Um
     * exercicio bem sucedido e promovido para a semente, e o estado zero passa a
     * inclui-lo: o proximo comeca de onde o anterior parou em vez de
     * redescobrir o que ja se sabe.
     *
     * Sem isto, `--rearmar` reenviaria a semente nova sobre um `base` velho e a
     * arvore ficaria eternamente suja em relacao a tag — parecendo trabalho
     * pendente que nao existe.
     */
    if (!sujo) {
      console.log('árvore idêntica ao estado zero')
    } else {
      ssh(
        `cd ${DESTINO} && git add -A && git commit -q -m 'estado zero atualizado a partir da semente' && git tag -f base`
      )
      console.log('a semente avançou: commit novo e tag `base` movida')
    }
  }

  console.log(ssh(`cd ${DESTINO} && node testar.mjs`))
}

main()
