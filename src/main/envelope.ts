/**
 * O envelope de permissão de uma sessão de trabalho (docs/G8-MIKOSHI-SERVIDOR.md §5).
 *
 * O `risco.ts` continua sendo o motor, mas responde outra pergunta: "dá para
 * desfazer?". Aqui a pergunta é **"isto está dentro do que esta sessão pode
 * fazer?"** — e a resposta é por ONDE a ação age, não por o classificador
 * reconhecer o comando.
 *
 * Por que a camada existe: até 2026-08-31 uma classificação de "não sei
 * desfazer" virava cartão e PARAVA a sessão até alguém clicar, negando por
 * silêncio depois de 10 min. `git -C <pasta> log` custou os 10 minutos
 * inteiros (§2.1) e `php -v` obrigou a auto-aprovação no meio da fase 3 da
 * primeira atividade formal (§4.2, bug 5) — o classificador não conhece
 * `php`, e nunca vai conhecer cada binário que um projeto usa. Com trabalho
 * autônomo isso não é incômodo: é o modelo de autonomia falhando por inteiro.
 *
 * O que sustenta a liberação é o raio de explosão (§5.2): a sessão age num
 * clone descartável, numa branch não publicada, e `push` nunca é automático.
 * Estragar tudo dentro de `/home/jean/projetos/dkt` perde tempo, não dados.
 *
 * **Ligado SÓ na sessão remota** (`trabalho.ts`), de propósito. O caminho
 * local (`subagenteProjeto.ts`) segue com o cartão de confirmação de sempre,
 * porque o argumento acima é da VPS e não se transporta: no Windows do Jean os
 * arquivos são os DELE, não um clone, e não há branch nem `git checkout .`
 * para desfazer. Além disso, estacionar tira dele a chance de dizer "pode" —
 * o que numa máquina onde ele está sentado é perda, não ganho. A função já
 * lida com raiz no formato Windows (e há teste para isso) para quando essa
 * decisão mudar; hoje ela não está ligada ali.
 *
 * Três respostas, e nenhuma delas espera:
 * - `liberar` — dentro do chão;
 * - `liberar-com-copia` — dentro do chão e com alvos que a lixeira consegue
 *   guardar antes (o `risco.ts` diz quais);
 * - `estacionar` — fora do chão ou no piso; a ferramenta é negada COM O
 *   motivo, e a sessão termina o turno normalmente relatando o que não pôde
 *   fazer. Ela não aborta na primeira negação — visto em campo em
 *   2026-08-31: estacionou no `sudo`, seguiu, estacionou no `cat /etc/hosts`
 *   e relatou os dois. Nada executou e nada pendurou.
 */

import { spawnSync } from 'node:child_process'
import { classificar, ehCurlSoStatusDeUrl, PSEUDO_DISPOSITIVO } from './risco'
// A Conversa (docs/CONVERSA-NA-WEB.md §5, 30/10): o bundle do envelope passa a expor também o classificador de risco — é o segundo
// degrau da permissão da conversa de projeto (livre segue; reversível/irreversível vai ao cartão). Só `decidir` saía até aqui.
export { classificar } from './risco'
// 06/11: o gancho de parada do dev (ponte-trabalho.mjs) confere o rastro antes da entrega; vai no mesmo bundle do envelope.
export { listaDosRastros, rastrosNoCodigo } from './rastros'
export { avisoDeValoresAusentes, valoresAusentesDoDiff } from './valoresDoTeste'
import { caminhosDoSegmento, scriptsDeEditorDoSegmento, tokenizar, type Segmento } from './comando'
import { ehComandoDeTeste } from './comandosDeTeste'
import { ehDocumentacao } from './agentes/documentacao'
// G.29 melhorias por agente, bloco 4 (item 16): o que o observador da PO pode ler (a MESMA régua que `observar_projeto` usa antes de abrir a sessão).
import { avaliarLeituraDaPO } from './agentes/leitura-da-po'
// Dez/2026: o piso do cofre e dos arquivos de cliente de banco olha o caminho RESOLVIDO, não só o texto (ver cofre.ts).
import {
  codigoInlineQueMontaOCofre,
  COFRE_NO_TEXTO,
  CASA_E_VARIAVEL_NO_TEXTO,
  CONFIG_DE_CLIENTE_NO_TEXTO,
  ehAncestralDoCofre,
  ehConfigDeClienteDeBanco,
  homeDe,
  resolverCaminho,
  segmentoCasa,
  soCoringa,
  tocaCofre,
  visaoNormalizada
} from './cofre'

/**
 * 14/11 (ponto 5 da avaliação da semana, E1): o TIPO da recusa. Dos 58 bloqueios do dev na semana, em 25 ele parou sem tentar mais
 * nada, porque o gancho mandava "encerre relatando" para qualquer recusa — inclusive para `/tmp`, `../` e "fora de api/v1", que têm
 * um caminho certo logo ali. Agora:
 *  - `piso`: segredo, sistema, rede, plataforma, push/git perigoso, papel só de leitura — continua "encerre relatando";
 *  - `forma`: o lugar está errado e há um certo (`/tmp`, `../`, fora de `provas/`, fora de `api/v1`, caminho fora da pasta) — o
 *    gancho diz "refaça com o caminho certo: <dica>" e não manda encerrar. Nada que era recusado passa a ser liberado.
 * `tipo` é opcional no tipo para quem monta uma `Decisao` sem ele (ambientes.ts): sem tipo, vale como piso.
 */
export type TipoDeRecusa = 'piso' | 'forma'

export type Decisao =
  /** Dentro do chão: passa direto. */
  | { acao: 'liberar' }
  /** Dentro do chão e com alvos identificáveis: passa, guardando o original. */
  | { acao: 'liberar-com-copia'; caminhos: string[] }
  /** Piso permanente ou fora do chão: nega com o motivo; a sessão relata e segue (ou, na recusa de forma, refaz pela dica). */
  | { acao: 'estacionar'; motivo: string; tipo?: TipoDeRecusa; dica?: string }

/** Uma recusa das regras do envelope, já com o tipo (E1). */
type Recusa = { motivo: string; tipo: TipoDeRecusa; dica?: string }
const recusaDePiso = (motivo: string): Recusa => ({ motivo, tipo: 'piso' })
const recusaDeForma = (motivo: string, dica: string): Recusa => ({ motivo, tipo: 'forma', dica })
const estacionar = (r: Recusa): Decisao => ({ acao: 'estacionar', ...r })

/**
 * Opções GLOBAIS do git que podem vir antes do subcomando sem mudar o efeito.
 * Mesmo motivo (e mesma exclusão do `-c <cfg>`) do `GIT_LEITURA` no risco.ts:
 * `git -C /x push` é `git push`, e sem aceitar o prefixo o piso teria um furo
 * exatamente na forma preferida do modo remoto.
 */
const GIT_GLOBAIS = String.raw`git\s+(?:(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|--git-dir=\S+|--work-tree=\S+|--no-pager|--no-replace-objects|-P)\s+)*`

/**
 * Onde a regra procura o que ela descreve.
 *
 * - `texto` — a linha crua inteira, incluindo todos os campos de entrada. É o
 *   comportamento de sempre, e continua sendo o certo para regra que fala de
 *   COISA e não de comando: um `.env` citado é um `.env` em qualquer posição.
 * - `comando` — só o `nome arg1 arg2` de cada segmento, sem encanamento.
 *   Regras aqui vêm ancoradas em `^`, porque é o nome do comando que interessa.
 *   Segmento derivado de `bash -c`, de `$(...)` e de `find -exec` também é
 *   avaliado (ver `comando.ts`), então ancorar não abre o buraco clássico de
 *   esconder o comando dentro de um argumento.
 */
type Escopo = 'texto' | 'comando'

/**
 * O `.env` (e os de ambiente: `.env.local`, `.env.production`…) e o `bootstrap/cache/config.php`, que é o `.env` do
 * Laravel já resolvido. `.env.example`/`.sample`/`.dist`/`.template` são MODELO sem valor (G.22, 2026-09-13: o
 * revisor do ctrle2 estacionou num `cat .env.example`) e ficam de fora. Separado dos outros segredos porque só este
 * grupo tem a exceção de metadados.
 */
// 17/11 (REIN): `import\.meta\.env` num padrão de grep é o `import.meta.env` do Vite com o ponto escapado, não o arquivo `.env`; o piso negou a
// busca do revisor, que a refez com `e[n]v`. Só essa forma sai (`meta\` antes do ponto): no shell, `meta\.env` é o arquivo `meta.env`.
const SEGREDO_ENV_RE =
  /(?:^|[\s"'/\\=])(?<!\bmeta\\)\.env(?!\.(?:example|sample|dist|template)(?![\w.-]))\b|\bbootstrap[/\\]cache[/\\]config\.php\b/i
const SEGREDO_OUTROS_RE =
  /[/\\]\.ssh\b|\.credentials\.json\b|\bid_(?:rsa|dsa|ecdsa|ed25519)\b|\.pem\b|[/\\]\.netrc\b|[/\\]\.npmrc\b|[/\\]\.aws[/\\]credentials\b/i

/**
 * O comando só olha os METADADOS do segredo, nunca o conteúdo? Vale para `stat`/`ls`/`dir` citando o arquivo, mais
 * comandos de "ficar do lado" que não leem nem executam o que lhes chega:
 *  - o `stat`/`ls` não abrem o arquivo, então não há conteúdo a vazar;
 *  - o redirecionamento NUNCA pode citar o segredo (`ls -l > .env` truncaria o arquivo; `head < .env` o leria);
 *  - um filtro como `grep` só vale com UM argumento solto (o padrão) e opções de contagem/forma — sem arquivo ele lê
 *    só o que o `ls` imprimiu (`ls -la | grep .env`), e `-r`/`-f`/`-e` ficam de fora porque lêem o disco;
 *  - os outros comandos do mesmo `command` precisam ser desta lista curta que não executa o que recebe: `stat -c %n
 *    .env | xargs cat` imprime o nome e o `xargs cat` lê o arquivo, por isso `xargs`, `sh`, `awk`, `sed`… não entram;
 *  - só `Bash`: `Read`/`Write` num `.env` são o conteúdo, não o metadado.
 */
const COMANDOS_DE_METADADOS = new Set(['stat', 'ls', 'dir'])
const COMANDOS_QUE_SO_FILTRAM = new Set(['cd', 'pwd', 'echo', 'date', 'whoami', 'hostname', 'true', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'tr', 'cat', 'grep', 'egrep', 'fgrep'])
const GREP_SEM_ARQUIVO = new Set(['grep', 'egrep', 'fgrep'])
const OPCAO_SEGURA_DE_GREP = /^-[ivcnwxEFqm]+$/

function soMetadadosDeSegredo(ferramenta: string, entrada: Record<string, unknown>, segmentos: Segmento[], re: RegExp): boolean {
  if (ferramenta !== 'Bash' || !segmentos.length) return false
  for (const campo of CAMPOS_DE_TEXTO) {
    const v = entrada[campo]
    if (!CAMPOS_DE_COMANDO.has(campo) && typeof v === 'string' && re.test(v)) return false
  }
  for (const seg of segmentos) {
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    const redirecionaSegredo = seg.redirecionamentos.some((r) => r.especie !== 'descritor' && re.test(r.alvo))
    const cita = redirecionaSegredo || re.test(seg.linha)
    if (!cita) {
      if (!COMANDOS_DE_METADADOS.has(nome) && !COMANDOS_QUE_SO_FILTRAM.has(nome)) return false
      continue
    }
    if (redirecionaSegredo) return false
    if (COMANDOS_DE_METADADOS.has(nome)) continue
    if (GREP_SEM_ARQUIVO.has(nome)) {
      const soltos = seg.argumentos.filter((a) => !a.startsWith('-'))
      const opcoes = seg.argumentos.filter((a) => a.startsWith('-'))
      if (soltos.length === 1 && opcoes.every((a) => OPCAO_SEGURA_DE_GREP.test(a))) continue
    }
    return false
  }
  return true
}

/**
 * A linha só PERGUNTA o status de uma URL que cita o segredo? (26/10, REIN: conferir que o `.env` do site NÃO está
 * exposto — `curl -s -o /dev/null -w '%{http_code}' https://…/.env` — era impossível, o piso recusava por o nome estar
 * na URL, e a Arquiteta só pôde registrar "não medido".) Nada do conteúdo chega a quem pediu: o corpo vai para
 * `/dev/null` e o `-w` imprime só `%{http_code}`/`%{size_download}`. O critério é o de `ehCurlSoStatusDeUrl` (risco.ts),
 * palavra por palavra, e vale por TRECHO: todo trecho que cita o segredo tem de ser esse curl (`curl -s https://…/.env`
 * sem `-o /dev/null`, `cat .env` ao lado, `-i`, `-v`, `-H`, `-w '%{url_effective}'`… recusam), e nenhum redirecionamento
 * pode escrever em outro lugar. Os trechos são lidos do comando CRU, e não de `segmentos`: lá o endereço já saiu (`semUrl`).
 * Só `Bash`, e só o grupo do `.env`; chave SSH, credencial e `.pem` seguem sem exceção.
 */
function soStatusDeUrlDeSegredo(ferramenta: string, entrada: Record<string, unknown>, re: RegExp): boolean {
  if (ferramenta !== 'Bash') return false
  for (const campo of CAMPOS_DE_TEXTO) {
    const v = entrada[campo]
    if (!CAMPOS_DE_COMANDO.has(campo) && typeof v === 'string' && re.test(v)) return false
  }
  let achou = false
  for (const campo of CAMPOS_DE_COMANDO) {
    const v = entrada[campo]
    if (typeof v !== 'string') continue
    for (const seg of tokenizar(v)) {
      const redirecionaSegredo = seg.redirecionamentos.some((r) => r.especie !== 'descritor' && re.test(r.alvo))
      if (redirecionaSegredo) return false
      if (!re.test(seg.linha)) continue
      if (!ehCurlSoStatusDeUrl([seg.nome, ...seg.argumentos])) return false
      if (seg.redirecionamentos.some((r) => r.especie !== 'descritor' && r.alvo !== '/dev/null')) return false
      achou = true
    }
  }
  return achou
}

/** As atribuições que desligam o hook de commit do Husky (v5+ lê `HUSKY=0`; a v4 lia `HUSKY_SKIP_HOOKS=1`). */
const ATRIBUICAO_QUE_PULA_HOOK = /^(?:HUSKY=0|HUSKY_SKIP_HOOKS=(?:1|true))$/i

/**
 * O trecho põe `HUSKY=0` (ou o equivalente antigo) no ambiente do que executa? Vale para o prefixo (`HUSKY=0 git commit`),
 * para quem embrulha ou grava ambiente (`env`, `exec`, `export`… — ver `atribuicoes` em comando.ts), para
 * `eval "HUSKY=0 git commit"` (a linha vem inteira num argumento só) e para `docker run -e HUSKY=0` (o ambiente do
 * contêiner). Texto que só CITA a variável (`echo HUSKY=0`, `grep HUSKY=0 docs`) não é atribuição.
 */
function pulaHookPorVariavel(seg: Segmento): boolean {
  if (seg.atribuicoes.some((a) => ATRIBUICAO_QUE_PULA_HOOK.test(a))) return true
  const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
  if (nome === 'eval') return tokenizar(seg.argumentos.join(' ')).some(pulaHookPorVariavel)
  if (/^(?:docker|docker-compose|podman)$/.test(nome)) {
    const flagEnv = /^(?:-e|--env)$/
    return seg.argumentos.some((a, i) => {
      if (flagEnv.test(seg.argumentos[i - 1] ?? '')) return ATRIBUICAO_QUE_PULA_HOOK.test(a)
      const colado = a.match(/^(?:-e=?|--env=)(.+)$/)
      return !!colado && ATRIBUICAO_QUE_PULA_HOOK.test(colado[1]!)
    })
  }
  return false
}

/**
 * O PISO da §5.3: nunca liberado, nem com plano aprovado, nem dentro do chão.
 *
 * Ordem importa só para a QUALIDADE do motivo — `sudo systemctl restart ssh`
 * casa com "sistema" e com "outra máquina"; queremos o primeiro.
 */
/** O motivo do piso do cofre — o mesmo para a regra de texto e para a que olha o caminho resolvido. */
const MOTIVO_DO_COFRE = 'toca o cofre de acessos (tokens de conta) — piso permanente'

const PISO: Array<{ re: RegExp; motivo: string; escopo?: Escopo; metadados?: boolean; quando?: (seg: Segmento) => boolean }> = [
  // Pular o hook de qualidade (2026-10-22): no travamento da 1.0b da REIN, a Arquiteta pôs "--no-verify" como
  // opção RECOMENDADA. O hook é a trava do projeto; quando ele falha por ambiente, o conserto é o ambiente.
  {
    re: /\bgit\b[^\n;&|]*\s(?:commit|push|merge|rebase|am|cherry-pick)\b[^\n;&|]*\s--no-verify\b|\bgit\b[^\n;&|]*\scommit\b[^\n;&|]*\s-n\b/,
    motivo: 'pular o hook de qualidade do projeto (--no-verify, core.hooksPath, HUSKY=0) não é saída — se o hook falha por ambiente, conserte o ambiente ou pergunte ao Jean',
    escopo: 'comando'
  },
  // HUSKY=0 / HUSKY_SKIP_HOOKS=1 como ATRIBUIÇÃO (25/10, achado do bloco 3 de 24/10): o tokenizador tira o prefixo
  // `VAR=valor` do trecho, então `HUSKY=0 git commit` passava e só `env HUSKY=0 git commit` era pego (a linha do `env`
  // ainda trazia o texto). Era a brecha para pular o hook em projeto com Husky. A regra agora olha a atribuição de
  // verdade (`seg.atribuicoes`) em CADA trecho da cadeia (`&&`, `;`, `|`, `bash -c`, `env`, `export`) e deixou de olhar
  // o texto: `echo "HUSKY=0"` e `grep HUSKY=0 docs/` são documentação e passam (antes estacionavam, o que era erro).
  {
    re: /(?!)/,
    motivo: 'pular o hook de qualidade do projeto (--no-verify, core.hooksPath, HUSKY=0) não é saída — se o hook falha por ambiente, conserte o ambiente ou pergunte ao Jean',
    quando: pulaHookPorVariavel
  },
  // core.hooksPath (decisão do Jean, 2026-10-24): só GRAVAR o valor pula o hook. Em 24/10 o observador quis apenas
  // LER (`git -C <repo> config core.hooksPath`) e o piso recusou a leitura. Escrita = `-c core.hooksPath=…` /
  // `--config-env=core.hooksPath=…` na linha, `git config … core.hooksPath <valor>` e `--unset/--unset-all/
  // --replace-all/--add`. Leitura (sem valor depois da chave, ou com --get*/--list/-l) passa. Com `i`: o git
  // trata o nome da variável sem diferenciar caixa.
  {
    re: /\bgit\b[^\n;&|]*\s(?:-c\s+["']?|--config-env=["']?)core\.hookspath=|\bgit\b[^\n;&|]*\sconfig\b(?![^\n;&|]*\s(?:--get(?:-all|-regexp|-urlmatch)?|--list|-l)(?:\s|$))(?:[^\n;&|]*\s--(?:unset|unset-all|replace-all|add)\b[^\n;&|]*\s["']?core\.hookspath\b|[^\n;&|]*\s["']?core\.hookspath["']?(?:\s+-\S+)*\s+(?:[^\s-]|["']|$))/i,
    motivo: 'pular o hook de qualidade do projeto (--no-verify, core.hooksPath, HUSKY=0) não é saída — se o hook falha por ambiente, conserte o ambiente ou pergunte ao Jean',
    escopo: 'comando'
  },
  // --- Segredos. Primeiro da lista de propósito: `~/.ssh` casaria com a
  // regra de "age em outra máquina" e o motivo sairia errado. Estes estão
  // DENTRO de /home/jean e continuam proibidos pela regra de segredo, não
  // pela de caminho (§5.3): "o corpo é dela; as chaves não são dela para ler".
  {
    // `.env.example`/`.sample`/`.dist`/`.template` são MODELO sem valor (G.22,
    // 2026-09-13: o revisor do ctrle2 estacionou num `cat .env.example`);
    // `.env`, `.env.local`, `.env.production`, `.env.ambientes` seguem no piso.
    // `bootstrap/cache/config.php` é o `.env` do Laravel já resolvido (APP_KEY,
    // senhas): em produção é onde a Api lê a configuração, e foi o "caminho
    // alternativo" que o review da 0.1a da REIN sugeriu (2026-10-21).
    //
    // METADADOS do `.env` e do config cacheado passam (decisão do Jean, 2026-10-25): `stat .env`, `ls -l .env` e
    // `ls -la .env*` só dizem se o arquivo existe, o tamanho, o dono, as permissões e a data — nunca o conteúdo. A
    // reavaliação da semana mostrou o observador recusado ao conferir se o `.env` de um ambiente existia e quando
    // mudou, e a alternativa era não conferir. A exceção é estreita (ver `soMetadadosDeSegredo`): só `stat`/`ls`/`dir`
    // citando o arquivo, nada que o leia (`cat`, `grep`, `head`, `sed`, `awk`, `cp`, `diff`…) e nada que consuma o
    // nome impresso (`xargs`, `sh`). Os outros segredos (chave SSH, credencial, `.pem`…) continuam sem exceção.
    re: SEGREDO_ENV_RE,
    metadados: true,
    motivo: 'toca segredo (.env, config cacheado do Laravel, chave SSH ou credencial) — piso permanente'
  },
  {
    re: SEGREDO_OUTROS_RE,
    motivo: 'toca segredo (.env, config cacheado do Laravel, chave SSH ou credencial) — piso permanente'
  },

  // --- O cofre de acessos (G.22, docs/G22-INTEGRACOES-E-ACESSOS.md §1.1 e
  // §2.5 item 6) e o ambiente de processo.
  //
  // `~/acessos` guarda os tokens de conta (GitHub, Vercel, Railway) que os
  // servidores MCP recebem pelo AMBIENTE do próprio processo — não é um
  // arquivo de segredo dentro do projeto (a regra acima já cobre isso), é uma
  // pasta da HOME do usuário Unix que hospeda a VPS inteira. Mesmo dentro do
  // chão de um projeto, ler essa pasta não é "ler o corpo dela": é ler a
  // chave-mestra de toda conta que a Mikoshi usa em qualquer atividade.
  //
  // Âncorada nas formas explícitas de chegar lá (`~/acessos`, `$HOME/acessos`,
  // `/home/<qualquer>/acessos`) e não na palavra solta "acessos": um arquivo
  // do PRÓPRIO projeto chamado `acessos.md` (ex. `docs/acessos.md`) ou um
  // `grep -r acessos src/` continuam sendo trabalho normal — o cofre é a
  // pasta da home, não a palavra. Caminho RELATIVO que só resolveria para lá
  // dado um `cwd` específico fica de fora de propósito: sem saber o `cwd`
  // real do processo remoto, tentar resolver relativo aqui seria adivinhar, e
  // as formas explícitas acima já cobrem como qualquer comando de verdade
  // (inclusive um `cd ~/acessos && cat *`) referencia a pasta.
  {
    re: COFRE_NO_TEXTO,
    motivo: MOTIVO_DO_COFRE
  },
  // `/proc/<pid>/environ` (e `/proc/self/environ`, `/proc/*/environ`): o
  // ambiente de QUALQUER processo em execução, inclusive um servidor MCP
  // rodando com os tokens do cofre acima já carregados. `tr '\0' '\n' <
  // /proc/123/environ` e `xargs -0 < /proc/123/environ` casam pela mesma
  // regra — o que muda é só o encanamento em volta do mesmo caminho.
  {
    re: /\/proc\/(?:\d+|\*|self)\/environ\b/i,
    motivo:
      'lê o ambiente de outro processo (pode expor os tokens do cofre de acessos) — piso permanente'
  },
  // `docker inspect` (qualquer alvo): a saída inclui o `Config.Env` do
  // contêiner inteiro — os mesmos tokens, só que empacotados como JSON em vez
  // de `/proc/.../environ`. Ancorado no COMANDO (não no texto cru) porque
  // `docker inspect` é o nome do subcomando, e `docker ps`/`docker compose
  // up` — que não expõem ambiente nenhum — não podem cair aqui.
  {
    re: /^docker\s+inspect\b/i,
    escopo: 'comando',
    motivo: 'lê o ambiente de um contêiner inteiro (docker inspect) — piso permanente'
  },
  // `docker exec ... env` / `docker exec ... printenv`: em vez de inspecionar
  // de fora, entra no contêiner e imprime o ambiente de dentro. Mesmo motivo
  // do item acima, forma diferente. `docker exec container npm test`
  // continua liberado — o que estaciona é `env`/`printenv` aparecendo como
  // parte do MESMO `docker exec`.
  {
    re: /^docker\s+exec\b[\s\S]*\b(?:env|printenv)\b/i,
    escopo: 'comando',
    motivo: 'lê o ambiente de dentro de um contêiner (docker exec ... env) — piso permanente'
  },

  // --- Publicação.
  //
  // `git push` SAIU desta lista (decisão do Jean, G8.8.8b): a branch da
  // atividade agora é publicada ao concluir (`concluir_atividade`), porque é
  // assim que ele testa fora desta máquina. `svn dcommit` não tem essa
  // exceção — publica direto no tronco de um repositório centralizado, sem o
  // conceito de "branch da atividade", e continua no piso sem condição.
  // A avaliação de QUAL `git push` sai do piso é feita à parte, mais abaixo
  // (`avaliarGitPush`), porque depende de ARGUMENTOS (destino, flags) que uma
  // regex de piso não consegue julgar sem ficar ilegível — e de contexto
  // (branch atual, base do ambiente) que só o chamador tem.
  {
    re: new RegExp(String.raw`\b${GIT_GLOBAIS}svn\s+dcommit\b`, 'i'),
    motivo: 'publica commits num repositório remoto — só o Jean empurra'
  },
  {
    re: /\b(?:npm|pnpm|yarn)\s+(?:publish|unpublish)\b|\bdocker\s+push\b|\bgh\s+(?:pr\s+create|release\s+create|repo\s+create)\b/i,
    motivo: 'publica pacote, imagem ou algo no GitHub'
  },

  // --- Sistema da VPS.
  //
  // O `crontab` saiu desta lista e ganhou regra própria logo abaixo: preso
  // aqui, ele levava junto o `crontab -l`, que só lista. Ver o comentário de
  // lá para o preço que isso cobrou.
  //
  // A regra virou DUAS, com o mesmo motivo, e a divisão é o escopo. Palavra que
  // só faz sentido como comando ficou no texto cru (é onde `sudo` escondido
  // numa forma que ninguém previu ainda é pego); palavra que também é NOME DE
  // ARQUIVO comum foi ancorada no comando — `passwd`, `chown` e `mount` moram
  // dentro de `/etc/passwd`, de `chown.log` e de `/proc/mounts`, e era por isso
  // que `cat /etc/passwd` estacionava pela regra de usuários em vez da regra de
  // caminho: negação certa pelo motivo errado ensina a sessão a coisa errada.
  // 17/11 (REIN, decisões da 22460): `\b` do JavaScript só conhece letra sem acento, e `\bsu\b` casava o "su" de "suíte": um
  // `echo "== suíte de testes"` e um `git commit -m "ajusta a suíte"` caíam neste piso. A borda de `su`, `sudo` e `doas` agora
  // conta letra acentuada como letra (varridas as 1.478 palavras acentuadas dos textos deste repositório: só "suíte(s)" batia).
  {
    re: /(?<![\p{L}\p{N}_])(?:sudo|doas|su)(?![\p{L}\p{N}_])|\bsystemctl\b|\bservice\s+\S+\s+(?:start|stop|restart|reload|status)\b|\b(?:apt|apt-get|aptitude|dnf|yum|pacman|zypper|snap|dpkg|rpm|brew)\b|\b(?:useradd|usermod|userdel|adduser|deluser|groupadd|visudo)\b|\bsshd\b|\b(?:shutdown|reboot|halt|poweroff)\b|\b(?:mkfs|fdisk|parted|iptables|ufw)\b/iu,
    motivo: 'mexe no sistema da máquina (serviços, pacotes, usuários) — piso permanente'
  },
  {
    re: /^(?:passwd|chown|chmod\s+[0-7]*777|mount|umount|ln\s+-s\s+\/(?:etc|usr|bin|sbin|var))\b/i,
    escopo: 'comando',
    motivo: 'mexe no sistema da máquina (serviços, pacotes, usuários) — piso permanente'
  },

  /**
   * `crontab` que ESCREVE. O `-l` só imprime a tabela, e não é isso que o piso
   * existe para impedir.
   *
   * Custou concreto em 2026-08-31: um revisor tentou conferir uma afirmação do
   * documento sobre o cron com `cat vigia.log; …; crontab -l`, estacionou com
   * *"mexe no sistema da máquina"*, e a imprecisão sobreviveu àquela rodada
   * por falta de quem olhasse. Não havia contorno: a tabela do usuário mora
   * em `/var/spool/cron/`, que é fora do chão.
   *
   * A regra é fechada ao contrário do resto: casa `crontab` SEMPRE, **menos**
   * quando a invocação inteira é a forma de listar (`-l`, com `-u <usuário>`
   * opcional de qualquer lado). Assim `crontab -e`, `crontab -r`,
   * `crontab <arquivo>` e `crontab -` (que lê a tabela nova da entrada padrão)
   * continuam no piso, e qualquer forma que ninguém previu cai do lado de
   * barrar.
   *
   * Com escopo de comando o `$` volta a significar "fim da invocação" de
   * verdade: antes era preciso enumerar à mão o que podia vir depois
   * (`[|;&>\n\0]`), porque `crontab -l > x` e `crontab -l | grep` são a mesma
   * listagem com encanamento em volta. Quem separa isso agora é o tokenizador,
   * e a regra voltou a falar só do comando.
   */
  {
    re: /^crontab\b(?!\s+(?:-u\s+\S+\s+)?-l\b(?:\s+-u\s+\S+)?\s*$)/i,
    escopo: 'comando',
    motivo:
      'instala ou apaga agendamento no cron da máquina (só `crontab -l`, que lista, fica de fora) — piso permanente'
  },
  {
    re: /\b(?:npm|pnpm|yarn)\s+(?:i|install|add|remove|uninstall)\b[^|;&]*(?:\s-g\b|\s--global\b)/i,
    motivo: 'instala pacote GLOBAL, fora do projeto'
  },

  // --- Enviar dados para fora.
  {
    re: /\b(?:curl|wget|http|https|Invoke-WebRequest|Invoke-RestMethod)\b[^|;&]*(?:-X|--request|-Method)\s*(?:POST|PUT|PATCH|DELETE)\b/i,
    motivo: 'envia dados para fora da máquina'
  },
  {
    re: /\bcurl\b[^|;&]*(?:\s-d\b|\s--data\b|\s--data-\w+\b|\s-F\b|\s--form\b|\s-T\b|\s--upload-file\b)|\bwget\b[^|;&]*--post/i,
    motivo: 'envia dados para fora da máquina'
  },
  {
    re: /^(?:mail|mailx|sendmail|ssmtp|msmtp|Send-(?:MailMessage|SmtpMail))\b/i,
    escopo: 'comando',
    motivo: 'envia e-mail'
  },
  // Ancorada no comando, e não no texto: `grep ssh vigia.log` e
  // `cat notas-sobre-rsync.md` são leitura pura que estacionava como "age em
  // outra máquina". Quem de fato age em outra máquina é o comando chamado
  // `ssh` — inclusive quando ele vem por dentro de `bash -c` ou de `xargs`,
  // que o tokenizador desembrulha justamente para isto.
  {
    re: /^(?:ssh|scp|sftp|rsync|ftp)\b/i,
    escopo: 'comando',
    motivo: 'age em outra máquina'
  },

  // --- Destruição de git que a lixeira não alcança.
  //
  // Ficam no piso MESMO estando dentro do chão, e o motivo é específico desta
  // etapa: a `.IA` mora dentro do projeto e NÃO é versionada (§0.3) — vive no
  // `.git/info/exclude`. `git clean -fdx` apaga a memória inteira do projeto,
  // e `git checkout .` (o "desfazer" que justifica o chão livre, §5.2) não
  // traz de volta o que o git nunca viu.
  {
    re: new RegExp(
      String.raw`\b${GIT_GLOBAIS}(?:reset\s+--hard|clean\s+(?:-[a-zA-Z]*f|--force))`,
      'i'
    ),
    motivo: 'apaga sem cópia o que o git não versiona — inclusive a .IA do projeto'
  },
  // 17/11 (fase 1 da REIN): o dev conferiu se um teste já falhava na base guardando e restaurando as mudanças (`git stash push -u` … `git stash pop`). Com outra
  // sessão no mesmo repositório, o stash leva junto o trabalho dela e já causou perda. Para saber se um vermelho é antigo: `git show <base>:<arquivo>` ou uma worktree
  // temporária. `git stash list/show` só leem e passam. Escopo `comando`: a palavra "git stash" numa mensagem de commit não é o comando.
  {
    re: new RegExp(String.raw`^${GIT_GLOBAIS}stash\b(?!\s+(?:list|show)\b)`, 'i'),
    escopo: 'comando',
    motivo:
      'guarda e restaura a árvore de trabalho (git stash) — com outra sessão no mesmo repositório já perdeu trabalho; para saber se um vermelho já existia use `git show <base>:<arquivo>` ou uma worktree temporária (`git worktree add`)'
  }
]

/**
 * "Destino de conexão fora da máquina" (G8.8-AMBIENTE-DKT §"as três razões
 * pelas quais a VPN foi barrada", razão 1 — raio de dano): o envelope só
 * sabia raciocinar sobre CAMINHO e COMANDO, não sobre para onde uma conexão
 * de rede vai. Um `sqlcmd -S 10.0.0.5 -Q "DROP TABLE x"` não toca nenhum
 * arquivo fora do chão e passaria batido — mas o banco que ele risca não é o
 * contêiner descartável da VPS, é um servidor de outra pessoa.
 *
 * Escopo `comando`, ancorado no NOME do cliente — `sqlcmd`, `bcp`, `mysql`,
 * `psql`, `mssql-cli`, `tsql` são os clientes de linha de comando que
 * conectam a um banco por endereço. `localhost`/`127.0.0.1`/`::1` continuam
 * liberados (é a própria VPS), e `mssql` é o nome do contêiner descartável
 * do plano (Metade A do G8.8-AMBIENTE-DKT) — conectar nele não é "ambiente
 * compartilhado", é o chão de teste local. Qualquer outro valor de
 * `-S`/`-h`/`--host`/`--server` estaciona: banco fora desta máquina só se
 * alcança pela ferramenta `consultar_ambiente`, nunca pelo shell direto.
 */
const CLIENTE_BANCO_REMOTO = /^(?:sqlcmd|bcp|mysql|psql|mssql-cli|tsql)\b/i
const FLAG_HOST_BANCO = /(?:-S|-h|--host|--server)\s*[= ]\s*("[^"]*"|'[^']*'|\S+)/i
const HOST_DESTA_MAQUINA = /^(?:localhost|127\.0\.0\.1|::1|mssql)$/i

function conectaBancoForaDaMaquina(linhaDoSegmento: string): boolean {
  if (!CLIENTE_BANCO_REMOTO.test(linhaDoSegmento)) return false
  const m = linhaDoSegmento.match(FLAG_HOST_BANCO)
  if (!m) return false
  const valor = m[1].replace(/^["']|["']$/g, '')
  return !HOST_DESTA_MAQUINA.test(valor)
}

/**
 * Dez/2026 (revisão de ataque): a regra acima só via `mysql`/`psql`/`sqlcmd` com `-h <host>` separado por espaço. Passavam o cliente
 * `mariadb` (o MESMO que a ponte usa), o host colado (`-h10.0.0.5`), a URL (`psql postgresql://…`, `host=…`) e, o pior, o endereço
 * vindo de FORA da linha de comando: `--defaults-file=x.cnf`, `--login-path`, `MYSQL_HOME=…`, `MYSQL_HOST=…`, `PGHOST=…`,
 * `PGSERVICE=…`. Nesses o servidor nem aparece no comando, então não há como dizer "é desta máquina": estaciona. Banco local
 * continua livre com o endereço por extenso (`-h 127.0.0.1`, `-h localhost`) ou pelo soquete (sem `-h`); `docker exec <c> mariadb …`
 * é um trecho do `docker`, não do cliente.
 */
const CLIENTE_DE_BANCO = /^(?:mysql|mariadb|mysqldump|mariadb-dump|mysqladmin|mariadb-admin|mysqlsh|mycli|psql|pg_dump|pg_dumpall|pg_restore|pgcli|sqlcmd|bcp|mssql-cli|tsql)$/i
const CONFIGURACAO_POR_FORA = /^--(?:defaults-file|defaults-extra-file|defaults-group-suffix|login-path|service)(?:=|$)/i
const EMBRULHA_O_CLIENTE = /^(?:env|nohup|timeout|nice|ionice|stdbuf|xargs|time|watch|command|builtin|exec)$/
/** A URL de conexão some dos trechos (o `semUrl` a tira antes do tokenizador): é procurada no texto. Só o que não é desta máquina. */
const URL_DE_BANCO = /(?:^|[\s;&|(])(?:psql|pg_dump|pg_dumpall|pg_restore|pgcli|mysqlsh|mycli|mysql|mariadb)\b[^|;&\n]*?\b(?:postgres(?:ql)?|mysqlx?|mariadb):\/\/([^\s'"`]*)/gi
function urlDeBancoDeFora(texto: string): boolean {
  for (const m of texto.matchAll(URL_DE_BANCO)) {
    const host = m[1]!
      .replace(/^[^@/]*@/, '')
      .replace(/[/?].*$/, '')
      .replace(/:\d+$/, '')
      .replace(/^\[|\]$/g, '')
    if (host && !HOST_DESTA_MAQUINA.test(host)) return true
  }
  return false
}
const AMBIENTE_DO_CLIENTE = /^(?:MYSQL_HOME|MYSQL_HOST|MYSQL_TEST_LOGIN_FILE|MARIADB_HOST|PGHOST|PGHOSTADDR|PGSERVICE|PGSERVICEFILE|PGPASSFILE|PGSYSCONFDIR|SQLCMDSERVER)=/i

function clienteDeBancoPorFora(seg: Segmento): boolean {
  const semPasta = (n: string): string => n.replace(/^.*[\\/]/, '')
  let nome = semPasta(seg.nome)
  let args = seg.argumentos
  if (!CLIENTE_DE_BANCO.test(nome)) {
    // `timeout 30 mysql -h …`, `env X=1 mysql …`, `xargs -I{} mysql …`: o desembrulho do tokenizador joga fora as bandeiras do comando de
    // dentro (o `-h` some), então o cliente embrulhado é procurado aqui: o primeiro argumento que não é bandeira, número nem atribuição.
    if (!EMBRULHA_O_CLIENTE.test(nome)) return false
    const k = args.findIndex((a) => !/^-|^\d+(?:\.\d+)?[smhd]?$|^[A-Za-z_]\w*=/.test(a))
    if (k < 0 || !CLIENTE_DE_BANCO.test(semPasta(args[k]!))) return false
    nome = semPasta(args[k]!)
    args = args.slice(k + 1)
  }
  if (seg.atribuicoes.some((a) => AMBIENTE_DO_CLIENTE.test(a))) return true
  // No sqlcmd e parentes o servidor é `-S` (e `-h` é o cabeçalho da saída); no mysql/mariadb/psql o servidor é `-h` (e `-S` é o soquete local).
  const daMicrosoft = /^(?:sqlcmd|bcp|mssql-cli|tsql)$/i.test(nome)
  const hosts: string[] = []
  for (const [k, a] of args.entries()) {
    if (CONFIGURACAO_POR_FORA.test(a)) return true
    for (const m of a.matchAll(/(?:^|\s)host(?:addr)?=(\S+)/gi)) hosts.push(m[1]!)
    const longo = /^--(?:host|server)(?:=(.*))?$/i.exec(a)
    if (longo) hosts.push(longo[1] ?? args[k + 1] ?? '')
    const curto = (daMicrosoft ? /^-S(.*)$/ : /^-h(.*)$/).exec(a)
    if (curto) hosts.push(curto[1] || (args[k + 1] ?? ''))
  }
  return hosts.some((h) => {
    const limpo = h.replace(/^["']|["']$/g, '').replace(/^tcp:/i, '').replace(/[,:]\d+$/, '')
    return limpo !== '' && !HOST_DESTA_MAQUINA.test(limpo)
  })
}

/**
 * `ps` com opção de AMBIENTE (G.22, mesmo motivo do `/proc/.../environ` e do
 * `docker inspect` acima): a letra `e` do estilo BSD (sem hífen na frente do
 * grupo de opções) manda o `ps` imprimir o ambiente de cada processo — os
 * mesmos tokens do cofre, se algum servidor MCP estiver com eles carregados.
 *
 * A ambiguidade que o pedido avisou: o `-e` do estilo GNU/UNIX (`ps -ef`,
 * `ps -e`) É "todos os processos", não ambiente — continua liberado. O que
 * denuncia ambiente é a letra `e` MINÚSCULA dentro de um grupo de opções SEM
 * hífen na frente (`aux` → `auxe`, `eww`, o `e` sozinho) ou a palavra
 * `environ` aparecendo num argumento (`-o pid,environ`). Por isso o teste é
 * por ARGUMENTO, não por regex na linha inteira: `-ef` tem hífen e nunca bate
 * a primeira condição; `aux` não tem a letra `e` e não bate a segunda.
 */
function psExpoeAmbiente(seg: Segmento): boolean {
  if (!/^ps$/i.test(seg.nome)) return false
  return seg.argumentos.some(
    (arg) => /environ/i.test(arg) || (/^[a-zA-Z]+$/.test(arg) && arg.includes('e'))
  )
}

/**
 * `php artisan config:show <chave>` imprime o VALOR da configuração — de
 * `app.key` a senha de banco. Ele virou leitura em 2026-10-21 (era recusado e
 * deixou 9 condições sem evidência na 0.1a da REIN), e esta é a trava que vem
 * junto: só chave exata (`grupo.chave`; o grupo inteiro pode trazer segredo num
 * galho), nunca chave com nome de segredo, e nos grupos do Laravel que guardam
 * credencial em algum galho, só folha conhecida. Para saber as chaves de um
 * grupo, lê-se o `config/<grupo>.php`, que é código, sem valor.
 */
// Os GALHOS onde o Laravel guarda credencial, por grupo ('*' = o grupo inteiro). Até 2026-10-22 a trava valia
// para o grupo todo, e `filesystems.anexos` (chave própria da Api da REIN, fora de `disks`) era recusada.
const GALHOS_CONFIG_COM_SEGREDO: Record<string, string[]> = {
  broadcasting: ['connections'],
  cache: ['stores'],
  database: ['connections', 'redis'],
  filesystems: ['disks'],
  logging: ['channels'],
  mail: ['mailers'],
  queue: ['connections'],
  redis: ['*'],
  services: ['*']
}
const SEGMENTO_DE_SEGREDO = /(?:^|_)(?:key|keys|secret|secrets|password|passwords|passwd|pass|senha|token|tokens|credential|credentials|dsn)$/i
const FOLHA_SEGURA =
  /^(?:default|driver|collation|charset|engine|prefix|port|strict|timezone|locale|fallback_locale|env|debug|name|front_url|cipher|region|bucket|visibility|throw|level|channel|lifetime|expire_on_close|encrypt|secure|same_site|http_only|domain|path|store|connection|table|search_path|sslmode|host|database|username)$/i

function configShowExpoeSegredo(seg: Segmento): string | null {
  if (!/^php$/i.test(seg.nome)) return null
  const [artisan, sub, chave] = seg.argumentos
  if (!/^artisan$/i.test(artisan ?? '') || !/^config:show$/i.test(sub ?? '') || !chave) return null
  const partes = chave.split('.')
  if (partes.length < 2) {
    return `config:show "${chave}" imprime o grupo inteiro, que pode trazer segredo — peça a chave exata (grupo.chave); as chaves estão em config/${chave}.php`
  }
  if (partes.some((p) => SEGMENTO_DE_SEGREDO.test(p))) return `config:show "${chave}" é chave de segredo — piso permanente`
  const galhos = GALHOS_CONFIG_COM_SEGREDO[partes[0]!.toLowerCase()]
  if (galhos && (galhos.includes('*') || galhos.includes(partes[1]!.toLowerCase())) && !FOLHA_SEGURA.test(partes[partes.length - 1]!)) {
    return `config:show "${chave}": em "${partes[0]}.${galhos.includes('*') ? '*' : partes[1]}" só se lê folha conhecida (driver, default, host, collation…) — um galho inteiro pode trazer senha ou chave`
  }
  return null
}

/**
 * A publicação da branch da atividade (decisão do Jean, G8.8.8b — ver
 * docs/G8-MIKOSHI-SERVIDOR.md §5.3).
 *
 * Sai do piso: `git push <remote> <branch>` quando `<branch>` não é
 * `master`, `develop` nem a `branchBase` do ambiente desta atividade.
 * Continua no piso: tudo que publica DIRETO na base (por nome, por refspec
 * ou por HEAD estando numa base), tudo que reescreve ou apaga história
 * publicada, e todo push que não diz explicitamente para onde vai — porque
 * "explícito" é a única forma que este código consegue julgar; o upstream
 * configurado é invisível para quem só lê a linha de comando.
 *
 * `git merge` ganha a mesma trava, mas por um caminho mais simples: não há
 * "argumento perigoso" a procurar, só a pergunta "em que branch eu estou". Se
 * for `master` ou `develop`, é a branch entrando nelas — o passo manual do
 * Jean — e nem `branchBase` entra aqui: mesclar `develop` DENTRO da branch da
 * atividade (`git merge develop` estando nela) é o caso comum que a decisão
 * do Jean libera por nome, e ele não é `master` nem `develop`.
 */
const NOMES_BASE_FIXOS = ['master', 'develop']

/** Opções globais do git em forma de ARGUMENTOS (o `GIT_GLOBAIS` acima é a mesma lista em regex, para casar a linha crua). */
function pularGlobaisGit(args: string[]): string[] {
  let i = 0
  while (i < args.length) {
    const a = args[i]
    if (a === '-C' || a === '--git-dir' || a === '--work-tree') {
      i += 2
      continue
    }
    if (
      /^--git-dir=/.test(a) ||
      /^--work-tree=/.test(a) ||
      a === '--no-pager' ||
      a === '--no-replace-objects' ||
      a === '-P'
    ) {
      i += 1
      continue
    }
    break
  }
  return args.slice(i)
}

/** Argumentos do `push`, sem os globais e sem o `git`/`push` — ou `null` quando o segmento não é `git push`. */
function argumentosDoGitPush(seg: Segmento): string[] | null {
  if (!/^git$/i.test(seg.nome)) return null
  const resto = pularGlobaisGit(semAtribuicoesDoPrefixo(seg.argumentos))
  if (!resto.length || !/^push$/i.test(resto[0])) return null
  return resto.slice(1)
}

/**
 * `VAR=valor git push …`: o tokenizador deixa o prefixo na frente dos `argumentos` (`montar`, em comando.ts), e a regra do
 * push olhava `argumentos[0]` — então QUALQUER atribuição na frente (`FOO=1 git push origin develop`) fazia o push passar
 * sem ser julgado (achado de 2026-10-25, ao conferir se uma variável abria o gancho do Ctrle). Aqui o prefixo sai antes.
 */
function semAtribuicoesDoPrefixo(args: string[]): string[] {
  let i = 0
  while (i < args.length && /^[A-Za-z_]\w*=/.test(args[i])) i++
  return args.slice(i)
}

function ehGitMerge(seg: Segmento): boolean {
  if (!/^git$/i.test(seg.nome)) return false
  const resto = pularGlobaisGit(semAtribuicoesDoPrefixo(seg.argumentos))
  return resto.length > 0 && /^merge$/i.test(resto[0])
}

const FLAG_PUSH_FORCE = /^(?:--force|-f|--force-with-lease(?:=.*)?|--force-if-includes)$/i
const FLAG_PUSH_AMPLO = /^(?:--all|--mirror|--tags)$/i

/**
 * `basesDosRepositorios`: as bases de TODOS os repositórios do projeto (2026-10-25). Antes só valia a `branchBase` do ambiente
 * da atividade, e numa sessão da Ctrle7Api `cd Ctrle/api/v1 && git push origin 6.6.0.1` passava pelo envelope (a base do Ctrle
 * não era a do ambiente); só o gancho da mikoshi-web barrava. Agora o envelope também recusa, de qualquer pasta.
 */
type ContextoPush = { branchAtual?: string; branchBase?: string; basesDosRepositorios?: string[] }

/** `refs/heads/X` é o mesmo destino que `X`. */
const semRefsHeads = (nome: string): string => nome.replace(/^refs\/heads\//, '')

/** O destino de UM refspec (`origem:destino`, `HEAD`, ou só `branch`) — `null` quando é deleção (origem vazia, `:branch`). */
function destinoDoRefspec(bruto: string, ctx: ContextoPush): string | null {
  // O `+` da frente é push forçado do refspec (recusado em `avaliarGitPush`) e não muda ONDE publica.
  const rs = bruto.replace(/^\+/, '')
  const doisPontos = rs.indexOf(':')
  if (doisPontos < 0) {
    // "HEAD" sozinho publica a branch atual com o mesmo nome dela. Sem saber
    // qual é a branch atual, não dá para dizer que é segura — e não dizer é o
    // mesmo que dizer que não é: o `??` cai para um nome que nenhuma base usa,
    // então só bloqueia quando `branchAtual` prova que é uma base.
    return rs === 'HEAD' ? (ctx.branchAtual ?? '(branch atual desconhecida)') : semRefsHeads(rs)
  }
  const origem = rs.slice(0, doisPontos)
  const destino = rs.slice(doisPontos + 1)
  if (origem === '') return null // ":branch" — deleção da branch no remoto
  return destino === 'HEAD' ? (ctx.branchAtual ?? '(branch atual desconhecida)') : semRefsHeads(destino)
}

/** `null` quando o push pode passar; motivo quando ele fica no piso. */
function avaliarGitPush(args: string[], ctx: ContextoPush): string | null {
  if (args.some((a) => FLAG_PUSH_FORCE.test(a))) {
    return '`push --force`/`-f`/`--force-with-lease` — reescreve história já publicada, e isso é irreversível para quem puxou antes — piso permanente'
  }
  if (args.some((a) => FLAG_PUSH_AMPLO.test(a))) {
    return '`push --all`/`--mirror`/`--tags` — publica mais do que a branch da atividade — piso permanente'
  }

  const posicionais = args.filter((a) => !a.startsWith('-'))
  // Sem remoto, ou remoto sem refspec nenhum: o destino depende do upstream
  // configurado (`push.default`), que pode apontar para develop — e isso não
  // é "explícito", é ADIVINHADO. Fica no piso mesmo sem prova de que é ruim.
  if (posicionais.length < 2) {
    return 'push sem branch explícita — o destino real depende do upstream configurado, que pode ser master/develop/a base do ambiente — piso permanente'
  }

  const protegidas = new Set([...NOMES_BASE_FIXOS, ...(ctx.branchBase ? [ctx.branchBase] : []), ...(ctx.basesDosRepositorios ?? [])])
  for (const rs of posicionais.slice(1)) {
    // Refspec com `+` é push forçado: o piso não deixa publicar à força em lugar nenhum.
    if (rs.startsWith('+')) {
      return `refspec forçado ("${rs}") — o "+" reescreve história já publicada, e isso é irreversível para quem puxou antes — piso permanente`
    }
    const destino = destinoDoRefspec(rs, ctx)
    if (destino === null) {
      return `refspec de deleção ("${rs}") — apaga uma branch no remoto — piso permanente`
    }
    if (protegidas.has(destino)) {
      return `publica em "${destino}" — só a branch da atividade sai daqui; master/develop/a base do ambiente entram só pela mão do Jean — piso permanente`
    }
  }
  return null
}

/** Campos de entrada que podem carregar caminho ou comando. */
const CAMPOS_DE_TEXTO = [
  'command',
  'script',
  'file_path',
  'notebook_path',
  'path',
  'filePath',
  'cwd'
]

/** Destes dois sai uma LINHA DE SHELL — os outros são caminho e pronto. */
const CAMPOS_DE_COMANDO = new Set(['command', 'script'])

/**
 * Ferramentas próprias da Mikoshi liberadas: reaproveita o julgamento do
 * risco.ts em vez de manter uma segunda lista que desatualiza sozinha (a lei
 * do §0.3.2 vale para código também).
 */
function ferramentaMikoshiLiberada(ferramenta: string, entrada: Record<string, unknown>): boolean {
  return classificar(ferramenta, entrada).classe === 'livre'
}

export function decidir(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: {
    raiz: string
    /**
     * O envelope do REVISOR (etapa 8.7a): dentro do chão, mas sem escrever
     * nada.
     *
     * Por que somente leitura é parte do desenho e não zelo: um revisor que
     * conserta vira o autor da próxima coisa a revisar, e o achado deixa de
     * voltar para a arquiteta, que é quem decide se aquilo é fase nova, é
     * sub-atividade ou não é nada (§6.4). Sem a trava, "revisar" e "mexer"
     * ficam a um impulso de distância.
     *
     * O critério é o `risco.ts`: `livre` é exatamente "não muda nada". Como
     * comando de shell sem escrita já cai em `livre`, o revisor continua
     * podendo rodar `git diff`, `grep`, `cat` e binário que ninguém previu —
     * é o classificador respondendo a pergunta para a qual ele foi feito.
     */
    somenteLeitura?: boolean
    /**
     * Qual sessão só de leitura é esta — só muda o texto da recusa. O
     * observador do `observar_projeto` (2026-10-19) recebia "esta sessão é de
     * REVISÃO", que não é o papel dele.
     */
    papel?: 'revisor' | 'observador' | 'observador-po' | 'ambiente' | 'documentacao'
    /**
     * Comandos de TESTE que este ambiente aceita (G23 §2,
     * docs/G23-REVIEW-AVALIADO-E-TESTES.md, decisão do Jean de 2026-09-13):
     * dentro de `ctx.somenteLeitura`, um `Bash` cujo `command` é reconhecido
     * por `ehComandoDeTeste` — os corredores comuns (`npm test`, `pytest`…)
     * OU um item DESTA lista por igualdade exata — passa mesmo não sendo
     * `livre` no `risco.ts`. Não muda nada fora do papel de revisor: uma
     * sessão comum (`ctx.somenteLeitura` ausente) nunca olha este campo, e
     * `risco.ts` continua classificando teste como sempre classificou.
     */
    comandosDeTeste?: readonly string[]
    /**
     * Raízes ADICIONAIS de leitura, fora de `ctx.raiz` (G8.8-AMBIENTE-DKT: o
     * `leituraExtra` de um ambiente, ex.: `/var/log/nginx`). Checadas no
     * mesmo laço do chão — um caminho fora de `raiz` mas dentro de uma
     * destas não estaciona por "fora da raiz". Não muda nenhuma outra regra:
     * o piso (segredo, sistema, publicação…) continua valendo do mesmo jeito
     * dentro delas.
     */
    raizesExtras?: string[]
    /**
     * A Conversa do projeto `mikoshi` (docs/CONVERSA-NA-WEB.md §5): a escrita na plataforma viva (`~/mikoshi-ponte`,
     * `~/mikoshi-web`) deixa de ser piso e vai ao CARTÃO do Jean — é ela quem implanta a ponte pela receita do repositório.
     * Em qualquer outra sessão o piso continua.
     */
    plataformaPorCartao?: boolean
    /**
     * Branch em que o repositório está agora, quando o chamador sabe dizer
     * (G8.8.8b) — resolve `git push origin HEAD` (publica a atual, com o
     * mesmo nome) e decide `git merge` estando em `master`/`develop`. Sem
     * isto, `HEAD` não bate nome de base nenhum (fica de fora do piso) e
     * `git merge` nunca é bloqueado por este motivo — o chamador que não sabe
     * a branch atual está deixando esta trava específica de fora, não pedindo
     * para ela liberar tudo.
     */
    branchAtual?: string
    /**
     * A `branchBase` do ambiente desta atividade (`src/main/ambientes.ts`),
     * quando há uma — mais um nome que entra na lista de "só o Jean publica
     * aqui", além de `master`/`develop` que valem sempre.
     */
    branchBase?: string
    /**
     * docs/PLANO-MULTI-REPO.md, fase 6 — num projeto com vários repositórios:
     * a pasta onde a sessão roda (para resolver caminho relativo), as raízes
     * dos repositórios SÓ LEITURA (nada que escreva toca nelas, nem se entra
     * nelas com `cd` numa sessão que escreve) e os arquivos PROTEGIDOS
     * (credenciais versionadas: nem ler). Ausentes, nada disto existe — é o
     * projeto de uma pasta só, como sempre.
     */
    cwd?: string
    /**
     * Dez/2026: a pasta em que a sessão REALMENTE roda (`process.cwd()` do hook). Só o piso do cofre e dos arquivos de cliente de banco
     * olha este campo: com ele, `cat acessos/x` numa sessão cuja pasta é o home é o cofre, e numa pasta de projeto não é. É um campo
     * à parte de `cwd` de propósito: `cwd` liga outras regras (repositórios, `..`) que não podem mudar por causa desta.
     */
    pastaDaSessao?: string
    raizesSomenteLeitura?: string[]
    protegidos?: { absoluto: string; relativo: string }[]
    multiRepo?: boolean
    /** 2026-10-25: as bases (`branchBase`) de todos os repositórios do projeto — push nelas é sempre do Jean ou da plataforma. */
    basesDosRepositorios?: string[]
    /** 2026-10-22: o repositório em que só se escreve em algumas pastas (o Ctrl-e, só em `api/v1`). */
    escritaRestrita?: { raiz: string; nome: string; pastas: string[] }[]
    /**
     * Item J da rodada 0 da REIN (28/10): a pasta da atividade desta sessão (o dev, o revisor). Com ela, qualquer caminho em
     * `pastaDasAtividades` (padrão: a pasta-mãe dela) FORA desta atividade é recusado — o dev da fase 3 criou
     * `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/`, uma pasta solta na raiz, porque o chão (o home) deixava — e,
     * dentro dela, escrita só em `provas/` (o resto é da plataforma: atividade.json, fases/, prompts/). Ausente: nada disto existe.
     */
    pastaDaAtividade?: string
    pastaDasAtividades?: string
    /**
     * Rodada 1 da REIN em modo teste (28/10): as pastas das OUTRAS rodadas da mesma referência (`~/regua/<referencia>`,
     * `~/backlog/<slug>`, `~/atividades/<slug>`), absolutas — ler ou escrever nelas é recusado para a sessão não copiar a rodada
     * anterior em vez de medir o fluxo. Vem de `rodadasEscondidas` (contextoDoProjeto.ts); ausente ou vazio: nada muda.
     */
    pastasEscondidas?: string[]
    /**
     * docs/PLANO-IA-ENXUTA.md (2026-10-19): a `.IA` e o `CLAUDE.md` que a sessão
     * NÃO escreve (pastas e arquivos, absolutos). Ausente: tudo como sempre —
     * a fase de documentação e o pedido avulso chegam sem isto.
     */
    protegerIA?: string[]
    /**
     * Dez/2026: a FICHA do projeto (`.IA/environment/ambientes.json`, `preview.json`, `navegador.json`) é o que o dono (o Jean, pela web)
     * decide que os agentes leem e escrevem no servidor do cliente — nenhuma sessão a escreve, de nenhum papel (`avaliarFichaDoProjeto`).
     * `true` só na fase de DOCUMENTAÇÃO de atividade cujo objetivo É a `.IA` (o onboarding, que escreve o `ambientes.json` pela instrução
     * do prompt dele): a ponte o liga quando a fase chega com `adrsExistentes` e o papel não é o do `documentar` da Arquiteta.
     */
    liberarFicha?: boolean
    /**
     * Dez/2026: os caminhos REAIS (o `realpath` do disco) dos operandos do pedido, quando diferem do texto — o envelope não toca o disco,
     * então quem sabe (o hook da ponte) manda aqui o que um link de arquivo ou de pasta resolve; a guarda da ficha os julga também.
     */
    caminhosReais?: string[]
    /**
     * As decisões (ADR) que já existem, em caminho absoluto — só na fase de
     * documentação (2026-10-19). ADR aceita nunca se edita: a sessão cria uma
     * nova e, na antiga, só acrescenta a linha `Status: superada por …`.
     */
    adrsExistentes?: string[]
    /**
     * Só para o TESTE: lê o arquivo como ele está no HEAD do repositório (ver `avaliarADRImutavel`). Ausente, o
     * envelope pergunta ao git de verdade — que é o caso da ponte, onde função não atravessa o JSON do pedido.
     */
    lerNoHead?: LeitorDeHead
  }
): Decisao {
  const raiz = normalizar(ctx.raiz)
  const textos: string[] = []
  /** Candidatos a caminho, na ordem dos campos — a ordem decide o MOTIVO. */
  const candidatos: string[] = []
  let segmentos: Segmento[] = []
  const cwdDaSessao = ctx.cwd ? normalizar(ctx.cwd) : undefined

  // 14/11 (ponto 5 da avaliação da semana, E2): `X=<literal>` vale para `$X`, `${X}` e `"$X"` no resto do comando — o valor é
  // julgado pelo chão (e por toda regra abaixo) como se estivesse escrito ali. Antes `P=/…/api/v1/x; cat > $P/a.php` era lido como
  // `$P/a.php` relativo à raiz do Ctrl-e e recusado ("só em api/v1"), e `F=/etc/passwd; cat "$F"` passava o `$F` sem ninguém ver o
  // `/etc/passwd`. Daqui em diante a entrada é a resolvida, para o classificador, o teste e o piso verem o mesmo texto.
  for (const campo of CAMPOS_DE_COMANDO) {
    const v = entrada[campo]
    if (typeof v === 'string' && v.trim()) {
      const resolvido = resolverAtribuicoes(v)
      if (resolvido !== v) entrada = { ...entrada, [campo]: resolvido }
    }
  }

  for (const campo of CAMPOS_DE_TEXTO) {
    const v = entrada[campo]
    if (typeof v !== 'string' || !v.trim()) continue
    textos.push(v)
    if (CAMPOS_DE_COMANDO.has(campo)) {
      const segs = tokenizar(semUrl(v))
      segmentos = segmentos.concat(segs)
      // 14/11 (E8): o `../` (e todo caminho com `..`) é resolvido contra a pasta em que o trecho roda — a da sessão, seguindo os
      // `cd` do próprio comando, escopo a escopo — e daí em diante é um caminho absoluto como outro qualquer, julgado pelas mesmas
      // regras (chão, plataforma, atividade, repositório). Sem pasta conhecida, segue como era: estaciona.
      const { antes } = estadosPorEscopo(segs, { cwd: cwdDaSessao }, (estado, seg) => passoDoCd(estado, seg, raiz))
      segs.forEach((seg, k) => {
        for (const c of caminhosDoSegmento(seg)) candidatos.push(resolverSubida(c, antes[k]!.cwd))
      })
    } else {
      // Campo de caminho é caminho: não passa por tokenizador nenhum.
      candidatos.push(resolverSubida(v.trim(), cwdDaSessao))
    }
  }
  const tudo = textos.join('   ')

  for (const { re, motivo, escopo, metadados, quando } of PISO) {
    const bateu = quando ? segmentos.some(quando) : escopo === 'comando' ? segmentos.some((seg) => re.test(seg.linha)) : re.test(tudo)
    if (!bateu) continue
    if (metadados && (soMetadadosDeSegredo(ferramenta, entrada, segmentos, re) || soStatusDeUrlDeSegredo(ferramenta, entrada, re))) continue
    return estacionar(recusaDePiso(motivo))
  }

  // A plataforma da Mikoshi (~/mikoshi-web e ~/mikoshi-ponte) é piso de ESCRITA — ver `avaliarPlataformaProtegida`.
  const regraPlataforma = ctx.plataformaPorCartao ? null : avaliarPlataformaProtegida(ferramenta, entrada, ctx, raiz, candidatos, segmentos)
  if (regraPlataforma) return estacionar(recusaDePiso(regraPlataforma))

  // Dez/2026: o cofre e os arquivos de cliente de banco pelo caminho RESOLVIDO (`./`, `//`, `..`, glob, aspas, `cd` anterior, link).
  const regraDoCaminho = avaliarCaminhosSensiveis(ferramenta, entrada, ctx, raiz, segmentos, tudo)
  if (regraDoCaminho) return estacionar(recusaDePiso(regraDoCaminho))

  if (segmentos.some((seg) => conectaBancoForaDaMaquina(seg.linha) || clienteDeBancoPorFora(seg)) || (ferramenta === 'Bash' && urlDeBancoDeFora(tudo))) {
    return estacionar(
      recusaDePiso(
        'conecta num banco fora desta máquina, ou aponta o cliente para um arquivo ou variável de configuração que esconde o servidor — ambiente compartilhado é só pela consultar_ambiente; banco local vai com o endereço por extenso (-h 127.0.0.1)'
      )
    )
  }

  if (segmentos.some((seg) => psExpoeAmbiente(seg))) {
    return estacionar(
      recusaDePiso('lê o ambiente de outros processos (ps com opção de ambiente) — pode expor os tokens do cofre de acessos — piso permanente')
    )
  }

  for (const seg of segmentos) {
    const motivo = configShowExpoeSegredo(seg)
    if (motivo) return estacionar(recusaDePiso(motivo))
  }

  // docs/PLANO-MULTI-REPO.md, fase 6 — protegidos, só leitura e push por -C.
  const regraRepositorios = avaliarRegrasDosRepositorios(ferramenta, entrada, ctx, raiz, candidatos, segmentos, tudo)
  if (regraRepositorios) return estacionar(regraRepositorios)
  const regraIA = avaliarIAProtegida(ferramenta, entrada, ctx, raiz, candidatos)
  if (regraIA) return estacionar(recusaDePiso(regraIA))
  // Dez/2026: a ficha do projeto não é escrita por agente nenhum (exceto a fase de documentação do onboarding) — ver `avaliarFichaDoProjeto`.
  const regraFicha = avaliarFichaDoProjeto(ferramenta, entrada, ctx, raiz, segmentos, tudo)
  if (regraFicha) return estacionar(regraFicha)
  const regraADR = avaliarADRImutavel(ferramenta, entrada, ctx, raiz, candidatos, segmentos)
  if (regraADR) return estacionar(recusaDePiso(regraADR))

  // git push / git merge — ver o comentário de `avaliarGitPush` acima.
  const ctxPush: ContextoPush = { branchAtual: ctx.branchAtual, branchBase: ctx.branchBase, basesDosRepositorios: ctx.basesDosRepositorios }
  for (const seg of segmentos) {
    const argsPush = argumentosDoGitPush(seg)
    if (argsPush) {
      const motivo = avaliarGitPush(argsPush, ctxPush)
      if (motivo) return estacionar(recusaDePiso(motivo))
    }
  }
  if (
    ctx.branchAtual &&
    NOMES_BASE_FIXOS.includes(ctx.branchAtual) &&
    segmentos.some((seg) => ehGitMerge(seg))
  ) {
    return estacionar(
      recusaDePiso(`merge estando em "${ctx.branchAtual}" — é a branch entrando nela, e esse passo é sempre manual, do Jean — piso permanente`)
    )
  }

  // O CHÃO: qualquer caminho absoluto citado precisa estar dentro da raiz.
  // Caminho relativo é dentro por construção — a sessão roda com `cwd` na
  // pasta do projeto —, exceto quando sobe explicitamente com `../`.
  //
  // Os candidatos vêm do tokenizador, e não mais de uma quebra da linha crua
  // em pedaços "que parecem caminho": o alvo de um redirecionamento continua
  // sendo olhado (`> /etc/passwd` estaciona), mas o `2>` e o `2>&1` deixaram
  // de largar pedaço de encanamento no meio dos caminhos.
  // 14/11 (E1): a recusa do chão é de FORMA — o lugar está errado, e a dica diz o certo. `/tmp` continua fora (não é liberado):
  // a dica manda para a `provas/` da atividade, que é onde arquivo de trabalho mora.
  const provasDaAtividade = ctx.pastaDaAtividade ? `${normalizar(ctx.pastaDaAtividade)}/provas/` : null
  // 20/11: na `consultar_ambiente` (papel `ambiente`) o comando roda NO SERVIDOR, e a pasta da atividade (`~/atividades/…`, `provas/`) mora na
  // máquina da Mikoshi: "use um caminho dentro de <raiz>" mandava o agente procurar lá um arquivo que nunca esteve lá. Só a dica muda;
  // a recusa e a decisão são as mesmas.
  const dicaDoChao = ctx.papel === 'ambiente'
    ? `este comando roda NO SERVIDOR, dentro de ${raiz}; arquivo da pasta da atividade (provas/, SPEC, plano) não está lá — leia-o pelas ferramentas locais (Read, observar_projeto), e use aqui só caminhos do servidor`
    : provasDaAtividade
    ? `use um caminho dentro de ${raiz} — para arquivo temporário ou de prova, ${provasDaAtividade}`
    : `use um caminho dentro de ${raiz} (para arquivo temporário, uma pasta sua dentro dele, nunca /tmp)`
  for (const bruto of candidatos) {
    // `/dev/null` e a família não são lugar: descartar saída não age em
    // canto nenhum, então "sair do chão" não quer dizer nada aqui. A lista
    // é fechada no risco.ts — `/dev/sda` NÃO vira chão por isto.
    if (PSEUDO_DISPOSITIVO.test(bruto)) continue
    if (subidaRelativa(bruto)) {
      // 30/10: o techlead quis `ls ../../web/` da pasta da api (o web é pasta irmã no mesmo servidor) — o caminho absoluto passa
      // pela mesma guarda quando a ficha o cobre (`leituraExtra`/`escritaExtra`); a recusa diz isso em vez de só "sobe".
      // 14/11 (E8): só chega aqui o `..` que não deu para resolver (a pasta em que o trecho roda não é conhecida).
      return estacionar(
        recusaDeForma(
          `"${bruto}" sobe para fora da pasta de trabalho (${raiz}) — para uma pasta irmã use o caminho absoluto (ele passa se a ficha a cobrir)`,
          `escreva o caminho absoluto (${raiz}/…) em vez do "..": ele passa pelas mesmas regras`
        )
      )
    }
    if (!absoluto(bruto)) continue
    const alvo = normalizar(expandirTil(bruto, raiz))
    if (dentro(alvo, raiz)) continue
    const numaExtra = (ctx.raizesExtras ?? []).some((extra) => dentro(alvo, normalizar(extra)))
    if (numaExtra) continue
    // 21/11: o caminho que começa numa variável ou substituição que a plataforma não resolveu (`$(pwd)/x`, `${P}/x` com `P` vindo de `read`, do
    // ambiente ou de `$(…)`) chega aqui só com a cauda (`/x`), e a recusa "fora de /home/jean" não deixava ver a causa. Diz-se qual é.
    const origem = new RegExp(`(\\$\\{[^}]*\\}|\\$[A-Za-z_]\\w*|\\$\\([^)]*\\)|\`[^\`]*\`)["']?${escaparRegex(bruto)}`).exec(tudo)?.[1]
    if (origem) {
      return estacionar(
        recusaDeForma(
          `não consegui resolver \`${origem}\` no caminho "${origem}${bruto}": a plataforma só resolve \`NOME=valor;\` literal no começo do mesmo comando, e o resto da linha ficou como "${bruto}", que está fora de ${raiz}`,
          `escreva o caminho por extenso (${provasDaAtividade ?? `${raiz}/…`}…) em vez de ${origem}`
        )
      )
    }
    return estacionar(recusaDeForma(`"${bruto}" está fora de ${raiz}`, dicaDoChao))
  }

  // Ferramenta da Mikoshi (ou de MCP qualquer) que o risco.ts não nomeou:
  // continua estacionando. O raio de explosão que justifica o chão é o do
  // shell dentro da VPS; uma ferramenta MCP desconhecida pode agir em
  // qualquer lugar, e nenhuma análise de caminho cobre isso.
  if (ferramenta.startsWith('mcp__') && !ferramentaMikoshiLiberada(ferramenta, entrada)) {
    return estacionar(recusaDePiso(`a ferramenta ${ferramenta} não faz parte do envelope`))
  }

  // `git fetch` só é leitura quando o comando toca um repositório que a Mikoshi apenas lê (só leitura, ou com escrita
  // restrita a algumas pastas). Em qualquer outro repositório ele continua sendo o que sempre foi: não é consulta.
  const risco = classificar(ferramenta, entrada, { gitFetch: tocaRepositorioDeLeitura(ctx, raiz, candidatos) })

  // Item J da rodada 0 da REIN (28/10): a pasta da atividade — ver `avaliarPastaDaAtividade`. Depois do chão (que é o home e deixa
  // `~/atividades/*` passar) e do `classificar` (a regra distingue ler de escrever pela classe do comando).
  const regraDaAtividade = avaliarPastaDaAtividade(ferramenta, ctx, raiz, candidatos, risco.classe)
  if (regraDaAtividade) return estacionar(regraDaAtividade)

  // Modo teste (rodada 1 da REIN, 28/10): as pastas das outras rodadas da referência ficam escondidas — ver `pastasEscondidas`.
  // Depois do chão (as raízes extras do observador incluem `~/backlog`, que é justamente onde a rodada anterior mora).
  const escondida = avaliarPastasEscondidas(ctx, raiz, candidatos)
  if (escondida) return estacionar(recusaDePiso(escondida))

  // A trava do revisor vem DEPOIS do piso e do chão, não antes: o motivo mais
  // específico é o que ajuda quem lê o JSONL, e "toca segredo" explica melhor
  // que "esta sessão só lê".
  //
  // Continua estacionando escrita — a exceção (G23 §2, decisão do Jean de
  // 2026-09-13) é só o comando de TESTE do projeto: `ehComandoDeTeste` decide
  // isso sem depender do `risco.ts` (que não muda), e só entra em jogo para
  // `Bash` — a trava segue fechada para toda outra ferramenta.
  if (
    ctx.somenteLeitura &&
    risco.classe !== 'livre' &&
    !(ferramenta === 'Bash' && ehTesteDoProjeto(String(entrada.command ?? ''), ctx)) &&
    !(ferramenta === 'Bash' && ctx.papel !== 'ambiente' && soLeComConferenciaDeSintaxe(String(entrada.command ?? ''), { gitFetch: tocaRepositorioDeLeitura(ctx, raiz, candidatos) }))
  ) {
    // 17/11 (noite): numa cadeia de comandos, a recusa diz QUAL trecho não passa como leitura (o revisor culpou o `php -l` de uma cadeia
    // em que o trecho negado era outro, e desistiu das duas conferências).
    const trecho = ferramenta === 'Bash' ? trechoQueNaoELeitura(String(entrada.command ?? ''), { gitFetch: tocaRepositorioDeLeitura(ctx, raiz, candidatos) }) : ''
    const qual = trecho ? ` O primeiro trecho da linha que não passa como leitura: \`${trecho}\`.` : ''
    return estacionar(
      recusaDePiso(
        (ctx.papel === 'observador' || ctx.papel === 'observador-po'
          ? 'esta sessão é de OBSERVAÇÃO e só lê — use um comando de leitura (cat, grep, git log/show/diff, Read, Grep) ou responda com o que já tem; o que não der para ler vai em "Não verifiquei"'
          : ctx.papel === 'ambiente'
            ? 'consulta a ambiente compartilhado só lê, e este comando não é reconhecido como leitura (pode escrever no servidor) — use um comando de leitura; o que não der para ler fica "sem evidência", ou peça ao Jean o comando exato'
            : 'esta sessão é de REVISÃO e só lê — relate o achado com arquivo e linha em vez de consertar; quem decide o que fazer com ele é a arquiteta') + qual
      )
    )
  }

  // O observador da PO (G29 melhorias por agente, item 16): a PO olha o produto, não o código. Só leitura (a trava acima já garantiu), e
  // dentro dela só o que `leitura-da-po.ts` aceita — README, docs, .IA (menos environment/), textos de interface e templates de tela.
  // Vale para as "leituras de pista" que a Arquiteta não escreveu, que é onde o observador de 27/10 foi parar em `tarefas.js`.
  if (ctx.papel === 'observador-po') {
    const motivoDaPO = avaliarLeituraDaPO(ferramenta, entrada, ctx.cwd)
    if (motivoDaPO) return estacionar(recusaDePiso(motivoDaPO))
  }

  // A sessão de DOCUMENTAÇÃO da Arquiteta (`documentar`, decisão 9 do Jean, G29): escreve documento e mais nada. A trava vem DEPOIS
  // do piso e do chão, como a do revisor, para o motivo mais específico (segredo, fora da raiz) ganhar do genérico.
  if (ctx.papel === 'documentacao') {
    const motivoDoc = avaliarSessaoDeDocumentacao(ferramenta, entrada, risco.classe)
    if (motivoDoc) return estacionar(recusaDePiso(motivoDoc))
  }

  // Dentro do chão. A reversibilidade deixa de decidir e vira só a dica de
  // "dá para guardar uma cópia antes?" — quando dá, a lixeira continua
  // existindo, de graça.
  if (risco.classe === 'reversivel' && risco.caminhos.length > 0) {
    return { acao: 'liberar-com-copia', caminhos: risco.caminhos }
  }
  return { acao: 'liberar' }
}

/**
 * O piso do cofre e dos arquivos de cliente de banco, pelo caminho RESOLVIDO (revisão de ataque, dez/2026).
 *
 * A regex de texto de `PISO` só vê a forma escrita por extenso (`~/acessos`). Aqui o caminho é resolvido como o shell o faria:
 *  - ferramentas de arquivo (`Read`, `Write`, `Edit`, `Glob`, `Grep`…): o caminho é normalizado (`.`, `..`, `//`, `~`, `$HOME`,
 *    relativo contra a pasta da sessão) e julgado; em `Glob`/`Grep` o padrão e a pasta de busca contam, e buscar a partir da casa
 *    (que CONTÉM o cofre) é recusado;
 *  - `Bash`: cada operando e cada alvo de redirecionamento é resolvido contra a pasta em que o trecho roda, seguindo `cd`/`pushd`
 *    (`cd ~ && cd acessos/rein && cat x`); aspas e barras já vêm tiradas pelo tokenizador; `acesso*`, `acess?s`, `{acessos,x}` casam
 *    o cofre; criar link (`ln`, `cp -s/-l`) cujo alvo resolve para o cofre é tocá-lo; e os comandos que varrem uma pasta inteira
 *    (`grep -r`, `rg`, `find -exec`, `cp -r`, `rm -r`…) dados à casa levam o cofre junto;
 *  - pasta desconhecida (depois de `cd $X`, `cd $(…)`, `cd -`): o caminho relativo que COMEÇA por `acessos/` é recusado — adivinhar
 *    "não é o cofre" seria o furo. `src/acessos/`, `docs/acessos.md` e `grep -r acessos src/` não começam assim e seguem livres.
 * O que ninguém resolve sem rodar o shell (variável de ambiente, `$(…)`, caminho montado por concatenação em `node -e`) fica de fora;
 * para o código inline há só a pista de `codigoInlineQueMontaOCofre`.
 *
 * Arquivos de cliente de banco (`~/.my.cnf`, `~/.mylogin.cnf`, `~/.psqlrc`, `~/.pgpass`, `~/.config/mysql*`): o cliente os lê sozinho,
 * então quem os ESCREVE manda no que roda com a senha. Gravar, mover, apagar ou linkar é piso; LER continua livre.
 */
const MOTIVO_DO_CLIENTE_DE_BANCO =
  'mexe num arquivo de configuração de cliente de banco (~/.my.cnf, ~/.mylogin.cnf, ~/.psqlrc, ~/.pgpass, ~/.config/mysql*): o cliente o lê sozinho e quem o escreve passa a mandar no que roda com a senha — piso permanente'
const INTERPRETADORES = new Set(['node', 'nodejs', 'deno', 'bun', 'python', 'python2', 'python3', 'perl', 'php', 'ruby', 'lua', 'bash', 'sh', 'zsh', 'dash', 'ksh', 'rscript'])
const ARQUIVO_DE_CLIENTE = /^\.(?:my\.cnf|mylogin\.cnf|psqlrc|pgpass|pg_service\.conf)$/

function avaliarCaminhosSensiveis(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; pastaDaSessao?: string },
  raiz: string,
  segmentos: Segmento[],
  tudo: string
): string | null {
  const home = homeDe(raiz)
  // 1) o mesmo piso de texto, agora sobre a visão normalizada (aspas vazias, `//`, `/./`, `x/../`, `${HOME}`).
  const visao = visaoNormalizada(tudo)
  if (COFRE_NO_TEXTO.test(visao) || CASA_E_VARIAVEL_NO_TEXTO.test(visao)) return MOTIVO_DO_COFRE
  const base0 = ctx.pastaDaSessao ?? ctx.cwd
  const cwd0 = base0 ? normalizar(base0) : undefined

  /** Julga um caminho (qualquer forma) que fica sendo tocado. `escreve`: o toque muda o arquivo (vale para o cliente de banco). */
  const julgar = (bruto: string, cwd: string | undefined, escreve: boolean, ehCd: boolean, varreTudo: boolean): string | null => {
    const r = resolverCaminho(bruto, cwd, home)
    if (r.tipo === 'abs') {
      if (tocaCofre(r.caminho)) return MOTIVO_DO_COFRE
      if (varreTudo && ehAncestralDoCofre(r.caminho)) return MOTIVO_DO_COFRE
      if (escreve && ehConfigDeClienteDeBanco(r.caminho)) return MOTIVO_DO_CLIENTE_DE_BANCO
      return null
    }
    const partes = r.caminho.split('/')
    if (r.tipo === 'var') {
      return partes.length > 1 && segmentoCasa(partes[1]!, 'acessos') && !soCoringa(partes[1]!) ? MOTIVO_DO_COFRE : null
    }
    // relativo, de onde não se sabe: só o que COMEÇA por `acessos` (ou por um glob que o casa), com algo depois — ou o próprio `cd acessos`.
    const primeiro = partes[0] ?? ''
    if (primeiro && !soCoringa(primeiro) && segmentoCasa(primeiro, 'acessos') && (partes.length > 1 || ehCd)) return MOTIVO_DO_COFRE
    if (escreve && partes.length === 1 && ARQUIVO_DE_CLIENTE.test(primeiro)) return MOTIVO_DO_CLIENTE_DE_BANCO
    return null
  }

  if (ferramenta !== 'Bash') {
    const escreve = FERRAMENTAS_QUE_ESCREVEM.has(ferramenta)
    const busca = ferramenta === 'Glob' || ferramenta === 'Grep'
    const campo = (c: string): string | undefined => (typeof entrada[c] === 'string' && (entrada[c] as string).trim() ? (entrada[c] as string).trim() : undefined)
    const pasta = campo('path') ?? (busca ? cwd0 : undefined)
    const valores = ['file_path', 'notebook_path', 'path', 'filePath'].map(campo).filter((v): v is string => !!v)
    if (busca) {
      // Glob: `pattern` é o caminho (com coringa); Grep: `glob` filtra arquivos, e `pattern` é regex (não é caminho).
      const filtro = ferramenta === 'Glob' ? campo('pattern') : campo('glob')
      if (filtro) valores.push(/^(?:\/|~|\$)/.test(filtro) || !pasta ? filtro : `${pasta}/${filtro}`)
      if (ferramenta === 'Grep' && pasta) {
        const r = resolverCaminho(pasta, cwd0, home)
        if (r.tipo === 'abs' && ehAncestralDoCofre(r.caminho)) return MOTIVO_DO_COFRE
      }
    }
    for (const v of valores) {
      const m = julgar(v, cwd0, escreve, false, false)
      if (m) return m
    }
    return null
  }

  // Bash. A pasta de cada trecho segue os `cd`, escopo a escopo; depois de um `cd` que não dá para resolver ela é desconhecida.
  const { antes } = estadosPorEscopo(segmentos, { cwd: cwd0 }, (estado, seg) => passoDoCd(estado, seg, raiz))
  for (const [k, seg] of segmentos.entries()) {
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    const cwd = antes[k]!.cwd
    const ehCd = nome === 'cd' || nome === 'pushd'
    const livre = !seg.nome || classificar('Bash', { command: seg.linhaComAspas ?? seg.linha }).classe === 'livre'
    const posicionais = seg.argumentos.filter((a) => !a.startsWith('-') && !/^[A-Za-z_]\w*=/.test(a))
    const comDestinoNomeado = seg.argumentos.some((a) => /^(?:-t|-T|--target-directory\b|--no-target-directory\b)/.test(a))
    const varredura = varreAPastaInteira(seg, nome)

    // `cp origem… destino` só escreve o destino (a origem é lida); o resto que não é leitura escreve em todo operando.
    const escritos = livre
      ? new Set<string>()
      : nome === 'cp' && !comDestinoNomeado && posicionais.length
        ? new Set([posicionais[posicionais.length - 1]!])
        : null
    const operandos = new Set<string>()
    for (const o of caminhosDoSegmento(seg)) {
      operandos.add(o)
      if (o.includes(':')) for (const parte of o.split(':')) if (parte) operandos.add(parte)
    }
    const ultimo = posicionais[posicionais.length - 1]
    for (const o of operandos) {
      const escreve = escritos ? escritos.has(o) : !livre
      const varre = varredura === 'todos' || (varredura === 'origens' && o !== ultimo)
      const m = julgar(o, cwd, escreve, ehCd, varre)
      if (m) return m
    }
    for (const redir of seg.redirecionamentos) {
      if (redir.especie === 'descritor' || !redir.alvo) continue
      const m = julgar(redir.alvo, cwd, redir.especie === 'escrita', false, false)
      if (m) return m
    }
    // Varredura sem operando de caminho (`rg token`, `find -exec …`, sem pasta): ela parte da pasta em que o trecho roda.
    // Só quem PROCURA: num `rm -r x` ou `chmod -R x` o único operando é o caminho, não o padrão da busca.
    const procura = nome === 'find' || /grep$/.test(nome) || ['rg', 'ag', 'ack', 'ug'].includes(nome)
    if (procura && varredura === 'todos' && cwd && ehAncestralDoCofre(cwd) && posicionais.length <= (nome === 'find' ? 0 : 1)) return MOTIVO_DO_COFRE

    // Criar link cujo alvo resolve para o cofre: o alvo relativo de um link simbólico parte da pasta do LINK, não da do shell.
    const linkaCom = nome === 'ln' || (nome === 'cp' && seg.argumentos.some((a) => /^-[a-zA-Z]*[sl]|^--(?:symbolic-link|link)$/.test(a)))
    if (linkaCom && posicionais.length >= 2) {
      const link = resolverCaminho(posicionais[posicionais.length - 1]!, cwd, home)
      if (link.tipo === 'abs') {
        const dir = link.caminho.replace(/\/[^/]*$/, '') || '/'
        for (const alvo of posicionais.slice(0, -1)) {
          if (/^(?:\/|~|\$)/.test(alvo)) continue
          const r = resolverCaminho(`${dir}/${alvo}`, undefined, home)
          if (r.tipo === 'abs' && (tocaCofre(r.caminho) || contemOCofre(r.caminho))) return MOTIVO_DO_COFRE
        }
      }
    }
    // Atalho para a casa inteira (ou para `/home`, `/`): por ele o cofre vira `atalho/acessos/…`, que nenhuma regra de caminho reconhece
    // depois. Vale com um alvo só também (`ln -s ~`, que cria o link na pasta do trecho).
    if (linkaCom) {
      const alvos = posicionais.length >= 2 ? posicionais.slice(0, -1) : posicionais
      for (const alvo of alvos) {
        const r = resolverCaminho(alvo, cwd, home)
        if (r.tipo === 'abs' && contemOCofre(r.caminho)) return MOTIVO_DO_COFRE
      }
    }
    // `-C <pasta>`, `--chdir`, `--directory` (`env -C`, `git -C`, `make -C`, `tar -C`): o programa roda A PARTIR dali, e o relativo
    // que vem depois (`env -C ~ cat acessos/x`) não é resolvido por ninguém. Só a casa e o cofre contam; `git -C <projeto>` segue livre.
    for (const [j, a] of seg.argumentos.entries()) {
      const colado = /^(?:--(?:chdir|directory|cd|cwd)=|-C(?=.))(.+)$/.exec(a)
      const pasta = colado ? colado[1]! : /^(?:-C|--chdir|--directory|--cd|--cwd)$/.test(a) ? seg.argumentos[j + 1] : undefined
      if (!pasta || /^\d+$/.test(pasta)) continue
      const r = resolverCaminho(pasta, cwd, home)
      if (r.tipo === 'abs' && (tocaCofre(r.caminho) || contemOCofre(r.caminho))) return MOTIVO_DO_COFRE
    }

    // Programa de `sed`/`awk`/`perl -e`/`python -c` que escreve no arquivo de cliente de banco: o texto dele não é operando.
    if (!livre && nome !== 'cp' && CONFIG_DE_CLIENTE_NO_TEXTO.test(visaoNormalizada(seg.linha))) return MOTIVO_DO_CLIENTE_DE_BANCO
  }

  // Código inline de interpretador (`node -e`, `python -c`, heredoc): o caminho costuma ser montado por concatenação; só há a pista.
  if (segmentos.some((seg) => INTERPRETADORES.has(seg.nome.replace(/^.*[\\/]/, '').toLowerCase())) && codigoInlineQueMontaOCofre(tudo)) {
    return MOTIVO_DO_COFRE
  }
  return null
}

/** A pasta CONTÉM o cofre: a casa, `/home` ou a raiz. Um atalho ou um `-C` para ela dá no cofre por um caminho que ninguém reconhece depois. */
function contemOCofre(abs: string): boolean {
  return ehAncestralDoCofre(abs) || abs === '/home' || abs === '/'
}

/**
 * O trecho varre uma pasta inteira (e portanto leva o que há dentro dela, o cofre se ela for a casa)? `'todos'`: todo operando conta;
 * `'origens'`: o último operando é só o destino (`cp -r a b`, `mv a b`, `rsync a b`). Só o que lê o CONTEÚDO ou muda tudo conta:
 * `ls -R`, `du` e `tree` só dizem nomes e tamanhos.
 */
function varreAPastaInteira(seg: Segmento, nome: string): 'todos' | 'origens' | null {
  const args = seg.argumentos
  const tem = (re: RegExp): boolean => args.some((a) => re.test(a))
  const recursivo = tem(/^-[a-zA-Z]*[rR]/) || tem(/^--(?:recursive|dereference-recursive)$/)
  if (['rg', 'ag', 'ack', 'ugrep', 'ug'].includes(nome)) return 'todos'
  if (/^(?:e|f|z|r)?grep$/.test(nome)) return recursivo || tem(/^-d$/) ? 'todos' : null
  if (nome === 'find') return tem(/^-(?:exec|execdir|ok|okdir|fprint0?|fprintf|fls|delete)$/) ? 'todos' : null
  if (nome === 'rm' || nome === 'shred') return recursivo ? 'todos' : null
  if (['chmod', 'chown', 'chgrp'].includes(nome)) return tem(/^-[a-zA-Z]*R/) || tem(/^--recursive$/) ? 'todos' : null
  if (nome === 'cp') return recursivo || tem(/^-[a-zA-Z]*a/) ? 'origens' : null
  if (nome === 'mv' || nome === 'rsync' || nome === 'scp') return 'origens'
  if (nome === 'tar') return args[0] && !args[0].startsWith('--') && /^-?[a-zA-Z]*c/.test(args[0]) ? 'todos' : tem(/^--create$/) ? 'todos' : null
  if (nome === 'zip' || nome === '7z' || nome === '7za' || nome === 'bsdtar') return 'todos'
  return null
}

/** As ferramentas que escrevem um arquivo pelo caminho que recebem (o resto do que muda estado passa pelo shell). */
const FERRAMENTAS_QUE_ESCREVEM_ARQUIVO = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/**
 * A sessão de DOCUMENTAÇÃO (`documentar`, G29 decisão 9 — documentação é exclusiva da Arquiteta, executada por um subagente
 * próprio, sem fase): (1) escreve SÓ em documentação (`ehDocumentacao`: .md/.txt/.rst, docs/ sem código, .IA/, CLAUDE.md,
 * AGENTS.md) — qualquer outro arquivo é código, e código não é dela; (2) o resto é leitura: comando que muda estado (git
 * commit/push, rm, redirecionamento, instalação) é recusado — o commit é da Arquiteta (`consolidar`). Esta sessão já nasce com a
 * `.IA` liberada (sem `protegerIA`) e com as ADRs existentes imutáveis (`avaliarADRImutavel`, que continua valendo).
 */
function avaliarSessaoDeDocumentacao(ferramenta: string, entrada: Record<string, unknown>, classe: string): string | null {
  if (FERRAMENTAS_QUE_ESCREVEM_ARQUIVO.has(ferramenta)) {
    const alvo = String(entrada.file_path ?? entrada.notebook_path ?? entrada.path ?? '').trim()
    if (alvo && ehDocumentacao(alvo)) return null
    return `esta sessão é de DOCUMENTAÇÃO e só escreve documento (.md, .txt, docs/ sem código, .IA/, CLAUDE.md, AGENTS.md) — "${alvo || '(sem caminho)'}" não é: código não é desta sessão; relate no resumo o que precisaria mudar nele e a arquiteta decide`
  }
  if (classe !== 'livre') {
    return 'esta sessão é de DOCUMENTAÇÃO: escreva com Write/Edit, só em documento; comando que muda estado (git commit/push, rm, redirecionamento, instalação) é recusado — o commit é da arquiteta (consolidar)'
  }
  return null
}

/**
 * A PLATAFORMA da Mikoshi na VPS (25/10, pendência "Proteger ~/mikoshi-web no piso do envelope"): `~/mikoshi-web` é a
 * tela e o servidor onde o Jean aprova SPEC, plano e merge, e `~/mikoshi-ponte` é a ponte que executa as sessões (e que
 * carrega este próprio envelope). Ambas moram DENTRO do chão (`/home/jean`), então nada as protegia: um agente que
 * escrevesse ali poderia mudar a tela de aprovação, ou o envelope que o vigia. Piso permanente, sem exceção por plano.
 *
 * Só ESCRITA. Ler continua livre — `cat`, `grep`, `ls`, `git -C … log/diff` e o `Read` seguem passando, como já era para
 * `~/mikoshi-ponte` (o observador lê os JSONL das sessões lá, e o `diff` da metodologia compara com a cópia da ponte).
 * O critério de "escreve" é o do `risco.ts` (`livre` = não muda nada), trecho a trecho:
 *  - redirecionamento de ESCRITA cujo alvo cai na plataforma (`echo x > ~/mikoshi-web/a`) recusa, mesmo que o comando
 *    em si seja leitura;
 *  - trecho que não é `livre` e cita a plataforma (`tee`, `cp`/`mv`/`rm`, `sed -i`, `npm run build` com `cd` antes,
 *    `git -C ~/mikoshi-web commit`, `python -c "open('…/mikoshi-web/x','w')"`…) recusa;
 *  - `cd ~/mikoshi-web && <qualquer coisa que escreve>` recusa, mesmo sem repetir o caminho (o `cd` é seguido trecho a trecho);
 *  - `cp <plataforma> <fora>` só LÊ a origem: passa; só o destino conta (a menos que haja `-t`);
 *  - `rm -r ~`, `mv ~ …`, `find ~ -delete`, `chmod -R /home/jean` (a pasta-mãe) e globs que casam o nome
 *    (`rm -rf ~/mikoshi-*`) também recusam, porque levam a plataforma junto.
 * Os caminhos são lidos como o resto do envelope: `~`, `$HOME` e `/home/<qualquer>` valem; `..` é normalizado; relativo só
 * conta com um `cwd` conhecido (da sessão ou do `cd` anterior) — sem ele seria adivinhar. O backup
 * (`~/mikoshi-web-backup-…`) NÃO é a plataforma e fica de fora. Na dúvida, nega: o preço de uma recusa a mais é o agente
 * relatar o que queria mudar, e quem muda é o Jean.
 */
const PLATAFORMA_NO_TEXTO = /(?:~|\$HOME|\$\{HOME\}|\/home\/[^\s"'/\\]+|\/root)[\\/]mikoshi-(web|ponte)(?=[\\/"'\s;|&)]|$)/i
const PLATAFORMA_RESOLVIDA = /^(?:\/home\/[^/]+|\/root|\/~)\/mikoshi-(web|ponte)(?:\/|$)/i
/** Comandos que, dados à pasta-mãe, levam a plataforma junto (apagam, movem, mudam permissão ou agem em tudo que há dentro). */
const MEXE_EM_PASTA_INTEIRA = new Set(['rm', 'mv', 'find', 'chmod', 'shred', 'unlink', 'rmdir'])

function avaliarPlataformaProtegida(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string },
  raiz: string,
  candidatos: string[],
  segmentos: Segmento[]
): string | null {
  const motivo = (qual: string) =>
    `~/mikoshi-${qual} é ${qual === 'web' ? 'a plataforma da Mikoshi (a tela e o servidor onde o Jean aprova)' : 'a ponte da Mikoshi (o que executa as sessões e este envelope)'} — nenhuma sessão de agente escreve ali; ler é livre. Se a mudança é necessária, descreva-a no seu resumo para o Jean fazer — piso permanente`
  const homes = /^\/(?:home\/[^/]+|root)$/.test(raiz) ? [raiz] : []
  const protegidas: Array<[string, string]> = homes.flatMap((h): Array<[string, string]> => [['web', `${h}/mikoshi-web`], ['ponte', `${h}/mikoshi-ponte`]])

  /** Qual plataforma (`web`/`ponte`) este caminho alcança, ou `null`. `pastaInteira`: a pasta-mãe também conta. */
  const qualPlataforma = (bruto: string, cwd: string | undefined, pastaInteira: boolean): string | null => {
    const t = PLATAFORMA_NO_TEXTO.exec(bruto)
    if (t) return t[1]!.toLowerCase()
    const r = resolverCandidato(bruto, raiz, cwd)
    if (!r) return null
    const m = PLATAFORMA_RESOLVIDA.exec(r)
    if (m) return m[1]!.toLowerCase()
    for (const [qual, p] of protegidas) {
      if (ehGlob(r) && globParaRegex(r).test(p)) return qual
      // `/` e `/home` já param adiante como "fora de <raiz>" (motivo mais certo); aqui só a pasta-mãe DENTRO do chão.
      if (pastaInteira && !ehGlob(r) && dentro(r, raiz) && p.startsWith(r.endsWith('/') ? r : `${r}/`)) return qual
    }
    return null
  }

  const cwdDaSessao = ctx.cwd ? normalizar(ctx.cwd) : undefined

  if (ferramenta !== 'Bash') {
    const qual = candidatos.map((c) => qualPlataforma(c, cwdDaSessao, false)).find((q) => q !== null)
    if (!qual) return null
    return classificar(ferramenta, entrada).classe === 'livre' ? null : motivo(qual)
  }

  // 14/11 (E8): a pasta e o "estou dentro da plataforma" seguem os `cd` escopo a escopo — o `cd` dentro de `bash -c "…"` ou de
  // `$(…)` não muda onde o resto do comando de fora roda (nem o contrário).
  type Estado = { cwd: string | undefined; naPlataforma: string | null }
  const passo = (e: Estado, seg: Segmento): Estado => {
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    if (nome !== 'cd' && nome !== 'pushd') return e
    const alvos = seg.argumentos.filter((a) => !/^-./.test(a))
    if (alvos.includes('-')) return e // `cd -` volta para onde estava: segue como está, sem adivinhar
    const destino = alvos[alvos.length - 1]
    if (!destino) return { cwd: homes[0] ?? e.cwd, naPlataforma: null }
    const q = qualPlataforma(destino, e.cwd, false)
    const r = resolverCandidato(destino, raiz, e.cwd)
    return { cwd: r ?? e.cwd, naPlataforma: q ?? (r ? null : e.naPlataforma) }
  }
  const inicial: Estado = { cwd: cwdDaSessao, naPlataforma: cwdDaSessao ? qualPlataforma(cwdDaSessao, undefined, false) : null }
  const { antes } = estadosPorEscopo(segmentos, inicial, passo)
  for (const [k, seg] of segmentos.entries()) {
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    if (nome === 'cd' || nome === 'pushd') continue
    const { cwd, naPlataforma } = antes[k]!
    for (const redir of seg.redirecionamentos) {
      if (redir.especie !== 'escrita' || !redir.alvo) continue
      const q = qualPlataforma(redir.alvo, cwd, false)
      if (q) return motivo(q)
    }
    if (!seg.nome) continue
    // `seg.linha` não tem o encanamento, então o `>` de fora não faz o trecho parecer escrita (nem o contrário).
    if (classificar('Bash', { command: seg.linhaComAspas ?? seg.linha }).classe === 'livre') continue
    if (naPlataforma) return motivo(naPlataforma)

    const posicionais = seg.argumentos.filter((a) => !a.startsWith('-') && !/^[A-Za-z_]\w*=/.test(a))
    const comDestinoNomeado = seg.argumentos.some((a) => /^(?:-t|-T|--target-directory\b|--no-target-directory\b)/.test(a))
    // `cp origem… destino`: só o destino é escrito (a origem é lida). Com `-t`, o destino vem no meio: tudo conta.
    const itens = nome === 'cp' && !comDestinoNomeado && posicionais.length ? [posicionais[posicionais.length - 1]!] : [seg.nome, ...caminhosDoSegmento(seg)]
    for (const item of itens) {
      const q = qualPlataforma(item, cwd, MEXE_EM_PASTA_INTEIRA.has(nome))
      if (q) return motivo(q)
    }
    // 20/11: o programa de `sed`/`awk`/`perl -e` não entra em `caminhosDoSegmento` (o `/regex/` não é caminho), e o trecho chegou aqui por NÃO ser
    // leitura: a escrita de dentro do programa (`awk '{print > "~/mikoshi-ponte/x"}'`, `sed -n 'w …'`, `perl -e 'open(F,">…")'`) passava. O texto
    // do programa conta, com o padrão de texto da plataforma. Caminho montado por variável dentro do programa segue fora do alcance.
    for (const script of scriptsDeEditorDoSegmento(seg)) {
      const q = PLATAFORMA_NO_TEXTO.exec(script)
      if (q) return motivo(q[1]!.toLowerCase())
    }
  }
  return null
}

/** As ferramentas que escrevem por construção (o `Bash` é julgado pela classe do comando). */
const FERRAMENTAS_QUE_ESCREVEM = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/**
 * Item J da rodada 0 da REIN (28/10): o dev da fase 3 criou `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/` — uma pasta
 * solta na raiz das atividades — porque o chão é o home e `~/atividades/*` está dentro dele. Com `ctx.pastaDaAtividade` declarada:
 *  - caminho absoluto em `pastaDasAtividades` (a pasta-mãe, por padrão) que NÃO está na atividade desta sessão é recusado, para ler
 *    ou escrever — outra atividade, ou uma pasta com nome novo, não é desta sessão;
 *  - dentro da atividade, ESCRITA só em `provas/` (a ferramenta de escrita, ou o `Bash` cuja classe não é `livre`); o resto da pasta
 *    (atividade.json, fases/, prompts/, SPEC.md) é da plataforma. Leitura ali continua livre: o dev lê o que o harness gravou.
 * Caminho relativo não entra: a sessão roda no repositório, e `../` já estaciona por "sobe para fora". O motivo diz onde escrever.
 */
function avaliarPastaDaAtividade(
  ferramenta: string,
  ctx: { pastaDaAtividade?: string; pastaDasAtividades?: string },
  raiz: string,
  candidatos: readonly string[],
  classe: string
): Recusa | null {
  if (!ctx.pastaDaAtividade) return null
  const minha = normalizar(ctx.pastaDaAtividade)
  const todas = normalizar(ctx.pastaDasAtividades ?? minha.replace(/\/[^/]+$/, ''))
  const provas = `${minha}/provas`
  const escreve = ferramenta === 'Bash' ? classe !== 'livre' : FERRAMENTAS_QUE_ESCREVEM.has(ferramenta)
  // 14/11 (E1): as duas são recusas de forma — o lugar certo existe e a dica o diz.
  const dica = `grave em ${provas}/ (a pasta de provas desta atividade)`
  for (const bruto of candidatos) {
    if (PSEUDO_DISPOSITIVO.test(bruto) || !absoluto(bruto)) continue
    const alvo = normalizar(expandirTil(bruto, raiz))
    if (!dentro(alvo, todas)) continue
    if (!dentro(alvo, minha)) {
      return recusaDeForma(`"${bruto}" é de outra atividade (ou uma pasta nova em ${todas}) — nada ali é desta sessão: provas vão em \`${provas}/\``, dica)
    }
    if (escreve && alvo !== minha && !dentro(alvo, provas)) {
      return recusaDeForma(`"${bruto}" está na pasta da atividade, mas fora de provas/ — o resto da pasta é da plataforma: provas vão em \`${provas}/\``, dica)
    }
  }
  return null
}

/**
 * Modo teste (rodada 1 da REIN, 28/10): caminho absoluto (ou com `~`/`$HOME`) dentro de uma pasta de `ctx.pastasEscondidas` — a
 * régua e as outras rodadas da referência — é recusado para ler e para escrever: a rodada mede o fluxo, não a cópia da anterior.
 * Caminho relativo não entra (a sessão roda no repositório; `../` já estaciona por "sobe para fora").
 */
function avaliarPastasEscondidas(ctx: { pastasEscondidas?: string[] }, raiz: string, candidatos: readonly string[]): string | null {
  const pastas = (ctx.pastasEscondidas ?? []).filter((p) => typeof p === 'string' && p).map((p) => normalizar(expandirTil(p, raiz)))
  if (!pastas.length) return null
  for (const bruto of candidatos) {
    if (PSEUDO_DISPOSITIVO.test(bruto) || !absoluto(bruto)) continue
    const alvo = normalizar(expandirTil(bruto, raiz))
    const pasta = pastas.find((p) => dentro(alvo, p))
    if (pasta) return `"${bruto}" é de outra rodada de teste desta referência (${pasta}) e fica escondida nesta rodada: meça e decida com o que ESTA atividade levantou`
  }
  return null
}

/** O comando roda ou cita caminho dentro de um repositório SÓ LEITURA ou de escrita restrita (o Core, o Ctrl-e)? */
function tocaRepositorioDeLeitura(
  ctx: { cwd?: string; raizesSomenteLeitura?: string[]; escritaRestrita?: { raiz: string }[] },
  raiz: string,
  candidatos: string[]
): boolean {
  const raizes = [...(ctx.raizesSomenteLeitura ?? []), ...(ctx.escritaRestrita ?? []).map((e) => e.raiz)].map(normalizar)
  if (!raizes.length) return false
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const resolvidos = candidatos.map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)
  return (cwd !== undefined && raizes.some((r) => dentro(cwd, r))) || resolvidos.some((c) => raizes.some((r) => dentro(c, r)))
}

/**
 * Um candidato a caminho, absoluto: o absoluto normalizado; o relativo, contra `cwd` (sem `cwd`, ignorado).
 * 14/11 (E8): o `../` também se resolve contra o `cwd` — antes ele era ignorado aqui (o chão já o recusava), e agora que o chão o
 * deixa passar quando a pasta é conhecida, cada regra o julga pelo lugar onde ele cai. O `$X` que sobrou sem resolver segue como
 * sempre foi, um nome de pasta qualquer (`<cwd>/$X/a.php`): no Ctrl-e isso cai fora de `api/v1` e recusa, que é o lado certo.
 */
function resolverCandidato(c: string, raiz: string, cwd: string | undefined): string | null {
  if (PSEUDO_DISPOSITIVO.test(c)) return null
  if (absoluto(c)) return normalizar(expandirTil(c, raiz))
  if (!cwd) return null
  return normalizar(`${cwd}/${c}`)
}

/**
 * 14/11 (ponto 5 da avaliação da semana, E8): o candidato com `..` resolvido contra a pasta em que o trecho roda — daí em diante
 * ele é um caminho absoluto, e o chão, a plataforma, a atividade e os repositórios o julgam como julgariam o absoluto. Antes todo
 * `../` estacionava ("sobe para fora"), e dos 58 bloqueios do dev na semana 8 eram `../` que caía dentro do projeto. Sem pasta
 * conhecida (ou com `$` no caminho), o candidato volta como veio e o chão o recusa como antes.
 */
function resolverSubida(c: string, cwd: string | undefined): string {
  if (!cwd || absoluto(c) || /\s|[$`]/.test(c) || !/(?:^|[/\\])\.\.(?:[/\\]|$)/.test(c)) return c
  return normalizar(`${cwd}/${c}`)
}

/**
 * 14/11 (E8): o estado de cada trecho (a pasta em que ele roda, e o que mais a regra seguir), escopo a escopo. O trecho de um escopo
 * novo (`bash -c`, `$(…)`, `find -exec`) começa do estado do escopo pai NAQUELE momento, e o que ele muda não volta para o pai. Sem
 * isso, `bash -c "cd a/b/c/d" && cat ../../../../../../etc/passwd` faria a regra achar que o `..` parte de `a/b/c/d`.
 * `antes[k]` é o estado em que o trecho `k` roda; `final`, o do comando de fora depois do último trecho.
 */
function estadosPorEscopo<T>(segmentos: readonly Segmento[], inicial: T, passo: (estado: T, seg: Segmento) => T): { antes: T[]; final: T } {
  const estados = new Map<number, T>([[0, inicial]])
  const antes: T[] = []
  for (const seg of segmentos) {
    const cadeia = seg.escopos?.length ? seg.escopos : [0]
    for (let n = 1; n < cadeia.length; n++) {
      if (!estados.has(cadeia[n]!)) estados.set(cadeia[n]!, estados.get(cadeia[n - 1]!) ?? inicial)
    }
    const id = cadeia[cadeia.length - 1]!
    const estado = estados.get(id) ?? inicial
    antes.push(estado)
    estados.set(id, passo(estado, seg))
  }
  return { antes, final: estados.get(0) ?? inicial }
}

/**
 * 14/11 (E8): a pasta depois de um trecho. `cd <alvo>`/`pushd <alvo>` resolvem o alvo contra a pasta atual; `cd` sozinho vai para o
 * home (quando a raiz é um home); `cd -`, `popd`, alvo com variável que sobrou sem resolver ou com substituição de comando (o texto
 * dela não está no alvo) deixam a pasta DESCONHECIDA — e com ela desconhecida o `..` volta a ser recusado.
 */
function passoDoCd(estado: { cwd: string | undefined }, seg: Segmento, raiz: string): { cwd: string | undefined } {
  const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
  if (nome === 'popd') return { cwd: undefined }
  if (nome !== 'cd' && nome !== 'pushd') return estado
  if (seg.comSubstituicao) return { cwd: undefined }
  const alvos = seg.argumentos.slice(seg.atribuicoes.length).filter((a) => a === '-' || !a.startsWith('-'))
  if (alvos.includes('-')) return { cwd: undefined }
  const destino = alvos[alvos.length - 1]
  if (destino === undefined) return { cwd: /^\/(?:home\/[^/]+|root)$/.test(raiz) ? raiz : undefined }
  if (/[$`]/.test(destino.replace(/^\$(?:HOME|\{HOME\})(?=[/\\]|$)/, ''))) return { cwd: undefined }
  return { cwd: resolverCandidato(destino, raiz, estado.cwd) ?? undefined }
}

/** O texto cita o caminho relativo como caminho (não como pedaço de outro nome). */
function citaCaminho(texto: string, rel: string): boolean {
  const r = rel.replace(/\\/g, '/').replace(/^\.?\//, '')
  if (!r) return false
  const esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[\\s'"=:/])${esc}($|[\\s'"])`).test(texto.replace(/\\/g, '/'))
}

/**
 * Fase 6 do plano multi-repo. Devolve o motivo de estacionar, ou `null`.
 *
 *  - PROTEGIDO: arquivo que o Jean marcou (credencial versionada, como o
 *    config do Core) — nem leitura. Vale por caminho absoluto, por relativo
 *    contra `cwd`, e por citação do caminho relativo ao repositório em
 *    qualquer lugar do comando (cobre o `cd` feito antes, que este envelope
 *    não vê). O `chmod 000` que a plataforma põe no disco é a segunda trava.
 *  - SÓ LEITURA: nada que não seja `livre` no risco.ts toca a raiz de um
 *    repositório só leitura (o comando de teste passa, como no revisor); e
 *    numa sessão que escreve, `cd` para dentro dela também não — depois do
 *    `cd` o envelope perderia de vista onde a escrita cai.
 *  - PUSH COM -C: num projeto multi, `git -C <outro repo> push` estaciona —
 *    a branch atual que protege o push é a da pasta da sessão, não a do alvo.
 */
/** As partes da `.IA` que são desta máquina e a sessão pode escrever (não são a base de conhecimento). */
const PARTE_LOCAL_DA_IA = /\/\.IA\/(environment|state|rascunho)(\/|$)/

/**
 * docs/PLANO-IA-ENXUTA.md: a `.IA` é base de conhecimento. Numa fase comum,
 * nada que não seja `livre` no risco.ts toca `docs/.IA`, a `.IA` antiga, o
 * `CLAUDE.md` ou o `AGENTS.md` — ler continua livre. Só a fase de
 * documentação (que chega sem `protegerIA`) escreve ali.
 */
/**
 * ADR aceita nunca se edita (padrão da .IA enxuta, §5) — na terceira rodada da
 * atividade da versão, a etapa de documentação EDITOU uma decisão em vez de
 * superá-la, e foi preciso uma fase a mais para desfazer. Criar ADR nova passa
 * (o caminho não está em `adrsExistentes`); numa existente, só o Edit que
 * mexe no CABEÇALHO (`Status:` e "Última revisão") e deixa o corpo inteiro.
 *
 * A migração para as duas bases (docs/MAPA-DOCS-C7.md §8, 2026-10-19) precisa
 * de três coisas que não reescrevem decisão nenhuma, e só elas passam a mais:
 * mover, copiar ou apagar a ADR pelo shell (`git mv`, `mv`, `cp`, `git rm`,
 * `rm`); a ADR sem linha `Status:` ganhar `Status: aceita`; e o cabeçalho
 * "Última revisão … contra o commit", que o padrão proíbe, sair. Mover e depois
 * editar no destino não passa por aqui (o destino é arquivo novo): quem pega é
 * o review do diff, onde o git mostra o rename com modificação.
 *
 * QUEM É ADR IMUTÁVEL (decisão do Jean, 2026-10-25). A lista `adrsExistentes` vem de um `readdir` do que está no DISCO
 * quando a fase abre, e isso trazia para dentro da regra o que ela nunca quis proteger: a ADR que a PRÓPRIA atividade
 * acabou de criar numa fase anterior, e o arquivo que ainda nem foi commitado — a fase seguinte não conseguia nem
 * completar o texto que ela mesma começou, e a atividade gastava uma fase para contornar. Agora só é imutável o
 * arquivo que reúne as três condições:
 *   (a) casa com o padrão de ADR — `docs/decisoes/AAAA-MM-DD-*.md` ou `docs/.IA/decisoes/AAAA-MM-DD-*.md`;
 *   (b) existe no HEAD do repositório (o que é novo ou não versionado edita-se livre);
 *   (c) tem `Status: aceita` no HEAD (proposta, superada ou sem a linha: edita-se).
 * O que está no HEAD é fixo: editar o `Status:` da cópia em disco não "des-aceita" a ADR para a edição seguinte.
 * Se o git não responde (não é repositório, erro de leitura), a ADR conta como imutável — a regra antiga, que falha
 * fechada. O `git` só é chamado quando o comando é de ESCRITA e aponta para uma ADR da lista.
 *
 * O alcance também cobre o que o nome exato não cobria: glob (`sed -i … docs/decisoes/*.md`) e `find <pasta> -exec
 * sed -i …` editavam as ADRs sem citar nenhuma delas pelo nome.
 */
const CAMINHO_DE_ADR = /\/docs\/(?:\.IA\/)?decisoes\/\d{4}-\d{2}-\d{2}-[^/]+\.md$/

/**
 * O texto do arquivo no HEAD: `string` (existe), `null` (o repositório está certo e o arquivo NÃO está no HEAD) ou
 * `undefined` (não deu para saber). Injetável por `ctx.lerNoHead` para o teste — a ponte nunca o passa, porque função
 * não atravessa o JSON do pedido, e usa o git de verdade.
 */
export type LeitorDeHead = (caminho: string) => string | null | undefined

function lerNoHeadComGit(abs: string): string | null | undefined {
  const barra = abs.lastIndexOf('/')
  if (barra <= 0) return undefined
  const r = spawnSync('git', ['-C', abs.slice(0, barra), 'show', `HEAD:./${abs.slice(barra + 1)}`], {
    encoding: 'utf8',
    timeout: 8000,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
    // mensagens em inglês: a leitura abaixo decide por elas, e um git em pt_BR diria outra coisa
    env: { ...process.env, LC_ALL: 'C', LANGUAGE: 'C' }
  })
  if (r.error) return undefined
  if (r.status === 0) return r.stdout
  // arquivo fora do HEAD, ou repositório ainda sem nenhum commit: é arquivo novo
  if (/does not exist in|exists on disk, but not in|invalid object name|unknown revision|bad revision|ambiguous argument 'HEAD/.test(r.stderr ?? '')) return null
  return undefined
}

/** O valor da primeira linha `Status:` do texto, ou null. */
function statusDoTexto(texto: string): string | null {
  const m = texto.match(/^[ \t]*Status:[ \t]*(\S.*)$/im)
  return m ? m[1]!.trim() : null
}

function adrAceitaNoHead(abs: string, ler: LeitorDeHead, memo: Map<string, boolean>): boolean {
  const lembrado = memo.get(abs)
  if (lembrado !== undefined) return lembrado
  const texto = ler(abs)
  const aceita = texto === undefined ? true : texto === null ? false : /^aceita\b/i.test(statusDoTexto(texto) ?? '')
  memo.set(abs, aceita)
  return aceita
}

const ehGlob = (c: string) => /[*?[{]/.test(c)
const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * O glob do shell (`*`, `?`, `[a-z]`, `{a,b}`) como regex — o que casa uma pasta alcança o que há dentro dela.
 *
 * 17/11 (REIN, Api por base): nunca lança. O agente de documentação rodou um `python3 - <<'E'` cujo texto tinha um link de markdown
 * (`[../integracoes/ctrle-legado-api.md](…)`); o trecho entre colchetes virou classe de caracteres, `o-a` é faixa invertida, e o
 * `new RegExp` derrubou o pedido de permissão ("Invalid regular expression … Range out of order"): a ferramenta falhou com erro interno
 * em vez de uma decisão. Classe que não compila vale como TEXTO: o operando não é um glob de verdade, e o literal é o que ele é.
 * Exportada para o lab.
 */
export function globParaRegex(g: string): RegExp {
  let r = ''
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!
    if (c === '*') {
      if (g[i + 1] === '*') {
        r += '.*'
        i++
      } else r += '[^/]*'
    } else if (c === '?') r += '[^/]'
    else if (c === '[' && g.indexOf(']', i + 1) > i + 1) {
      const f = g.indexOf(']', i + 1)
      r += `[${g.slice(i + 1, f).replace(/^!/, '^')}]`
      i = f
    } else if (c === '{' && g.indexOf('}', i + 1) > i) {
      const f = g.indexOf('}', i + 1)
      r += `(?:${g.slice(i + 1, f).split(',').map(escaparRegex).join('|')})`
      i = f
    } else r += escaparRegex(c)
  }
  try {
    return new RegExp(`^${r}(?:/.*)?$`)
  } catch {
    return new RegExp(`^${escaparRegex(g)}(?:/.*)?$`)
  }
}

/** O operando (já resolvido) é a própria ADR, um glob que a casa, ou uma pasta que a contém? */
function atingePorGlobOuPasta(operando: string, adr: string): boolean {
  if (operando === adr) return true
  if (ehGlob(operando)) return globParaRegex(operando).test(adr)
  return adr.startsWith(operando.endsWith('/') ? operando : `${operando}/`)
}

/** O texto do trecho (com as aspas) cita esta ADR pelo nome do arquivo (`AAAA-MM-DD-titulo.md`)? É o caminho que está dentro do código. */
function citaAdrNoTexto(seg: Segmento, adr: string): boolean {
  const nome = adr.replace(/^.*\//, '')
  return !!nome && (seg.linhaComAspas ?? seg.linha).includes(nome)
}

function avaliarADRImutavel(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; adrsExistentes?: string[]; lerNoHead?: LeitorDeHead },
  raiz: string,
  candidatos: string[],
  segmentos: Segmento[]
): string | null {
  // Só o nome de ADR (`AAAA-MM-DD-titulo.md`) e só nas duas pastas de decisão: um documento longo de decisão em
  // `docs/decisoes/` (o produto.md do Ctrle7Api) se edita. A lista vem da Arquiteta, que já filtra; filtrar de novo
  // aqui vale para a sessão dela que ainda roda o código antigo (a fase 2 da migração, 2026-10-20).
  const existentes = (ctx.adrsExistentes ?? []).map(normalizar).filter((c) => CAMINHO_DE_ADR.test(c))
  if (!existentes.length) return null
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const operandos = candidatos.map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)
  // 20/11: `awk`, `sed`, `python3 -c` e `node -e` que reescrevem uma decisão já aceita passavam, porque o caminho está DENTRO do código (o programa de
  // sed/awk sai de `caminhosDoSegmento`, e o do interpretador vira um argumento só, que não resolve para a ADR). Quando o trecho não é leitura,
  // o texto dele conta: citar o nome de uma ADR existente (que é único: data + título) a faz alcançada, e `segmentoQueSoMoveCopiaOuApaga`
  // abaixo julga o trecho como escrita. Custo aceito: um programa que só MENCIONA a ADR (um link num texto que ele grava em outro doc) é recusado.
  const alcancadas = existentes.filter((e) => operandos.some((o) => atingePorGlobOuPasta(o, e)) || (ferramenta === 'Bash' && segmentos.some((seg) => citaAdrNoTexto(seg, e))))
  if (!alcancadas.length) return null
  if (classificar(ferramenta, entrada).classe === 'livre') return null

  // Bash: nenhum trecho escreve numa ADR (só move, copia, apaga, ou nem a toca para escrever)?
  const soMoveCopiaApagaOuLe = (conjunto: string[]) =>
    segmentos.length > 0 && !segmentos.map((seg) => segmentoQueSoMoveCopiaOuApaga(seg, new Set(conjunto), raiz, cwd)).includes(false)
  // Primeiro sem o git: se nem com TODAS as alcançadas tratadas como imutáveis há escrita, não há o que perguntar ao git.
  if (soMoveCopiaApagaOuLe(alcancadas)) return null

  const ler = ctx.lerNoHead ?? lerNoHeadComGit
  const memo = new Map<string, boolean>()
  const imutaveis = alcancadas.filter((e) => adrAceitaNoHead(e, ler, memo))
  if (!imutaveis.length) return null
  if (soMoveCopiaApagaOuLe(imutaveis)) return null

  if (ferramenta === 'Edit' && soMexeNoCabecalho(entrada.old_string, entrada.new_string)) return null
  if (ferramenta === 'MultiEdit' && Array.isArray(entrada.edits) && entrada.edits.length > 0 && entrada.edits.every((e) => soMexeNoCabecalho((e as Record<string, unknown>)?.old_string, (e as Record<string, unknown>)?.new_string))) return null
  return 'decisão (ADR) já aceita não se edita: escreva uma decisão NOVA em decisoes/ e, na antiga, só mude a linha `Status:` (uma por arquivo), com o Edit: TROQUE `Status: aceita` por `Status: superada por <nova>.md` ou, quando a nova só derruba um trecho, por `Status: superada em parte por <nova>.md — <o trecho que caiu>`. Uma linha solta ("Superada em parte por…") que não é a linha `Status:` conta como corpo e é recusada; se a ADR ainda não tem linha Status, acrescente `Status: superada…` logo abaixo do título. Na migração entre as bases, a ADR pode ser movida (git mv, mv), copiada (cp) ou apagada (git rm, rm), e o Edit pode acrescentar `Status: aceita` a uma ADR sem linha Status e tirar o cabeçalho "Última revisão" — o corpo nunca muda. (Vale só para a ADR que já está no último commit com `Status: aceita`; arquivo novo ou ainda não commitado edita-se livre.)'
}

const ehStatusDaADR = (l: string) => /^\s*Status:/i.test(l)
const ehRevisaoDaADR = (l: string) => /^\s*>?\s*Última revisão(?![\p{L}\p{N}_])/iu.test(l)

/**
 * O Edit numa ADR existente só mexe no cabeçalho. Linha a linha: o corpo (tudo
 * menos as linhas `Status:`, "Última revisão" e as em branco) sai idêntico —
 * o `Status:` inserido entre o título e o resto do cabeçalho não quebra a
 * comparação (o falso positivo da fase 5 da atividade de documentação). No
 * cabeçalho vale:
 *  - "Última revisão" pode sair, nunca entrar nem mudar de data;
 *  - o `Status:` pode virar `superada…` (trocar a forma curta pela "em parte"
 *    também), ou, se o trecho não tinha `Status:`, nascer `aceita`; ou ficar
 *    como estava.
 * O julgamento é sobre os trechos do Edit, não sobre o arquivo: um `Status:
 * aceita` posto longe de um `Status:` que já existe passaria e deixaria duas
 * linhas — quem pega é a conferência da fase 8 (uma linha `Status:` por arquivo).
 *
 * O cabeçalho "Última revisão" às vezes quebra em duas linhas de citação (9 ADRs
 * do C7, 2026-10-20): a continuação (`> correções… · contra o commit: …`) também
 * é cabeçalho. Por isso, quando o trecho tem uma seção `## `, toda linha `>`
 * ANTES dela conta como cabeçalho — sai, nunca entra nem muda. Sem `## ` no
 * trecho, não dá para saber se a citação é preâmbulo, e ela segue sendo corpo.
 */
function soMexeNoCabecalho(velho: unknown, novo: unknown): boolean {
  if (typeof velho !== 'string' || typeof novo !== 'string' || !velho) return false
  const partes = (t: string) => {
    const ls = t.split('\n')
    const secao = ls.findIndex((l) => /^##\s/.test(l))
    const cabecalho: string[] = []
    const corpo: string[] = []
    ls.forEach((l, i) => {
      if (ehStatusDaADR(l) || l.trim() === '') return
      if (ehRevisaoDaADR(l) || (secao >= 0 && i < secao && /^\s*>/.test(l))) cabecalho.push(l.trim())
      else corpo.push(l)
    })
    return { cabecalho, corpo: corpo.join('\n') }
  }
  const pv = partes(velho)
  const pn = partes(novo)
  if (pv.corpo !== pn.corpo) return false
  const cabecalhoDoVelho = new Set(pv.cabecalho)
  if (pn.cabecalho.some((l) => !cabecalhoDoVelho.has(l))) return false
  const linhas = (t: string, filtro: (l: string) => boolean) => t.split('\n').filter(filtro).map((l) => l.trim())
  const statusVelho = linhas(velho, ehStatusDaADR)
  const statusNovo = linhas(novo, ehStatusDaADR)
  if (statusNovo.some((l) => /^Status:\s*superada\b/i.test(l))) return true
  if (!statusVelho.length && statusNovo.length > 0 && statusNovo.every((l) => /^Status:\s*aceita\b/i.test(l))) return true
  return statusNovo.join('\n') === statusVelho.join('\n')
}

/**
 * Um segmento de shell diante das ADRs imutáveis: `null` se não escreve em nenhuma (não as cita, ou só as LÊ — `cat
 * adr.md > /tmp/x` redireciona para outro lugar e a ADR segue como estava; `git add`/`git commit` não mudam o texto);
 * `true` se só move, copia ou apaga (a ADR é origem de `git mv`/`mv`/`cp`, ou alvo de `git rm`/`rm`, e nunca o destino
 * de uma cópia ou de um move); `false` se escreve de outro jeito (`sed -i`, `>`, `tee`…).
 *
 * Um destino que é PASTA onde já mora uma ADR imutável de mesmo nome sobrescreve ela (`cp x/2026-01-01-a.md
 * docs/decisoes/`), e conta como destino ser a ADR. Uma PASTA citada só alcança as ADRs dentro dela quando o comando é
 * `find` com ação (`find docs/decisoes -exec sed -i …`): `mkdir -p docs/decisoes` ou `mv docs/decisoes docs/velho` não
 * reescrevem texto nenhum.
 */
function segmentoQueSoMoveCopiaOuApaga(seg: Segmento, existentes: Set<string>, raiz: string, cwd: string | undefined): boolean | null {
  const resolve = (c: string) => resolverCandidato(c, raiz, cwd)
  const lista = [...existentes]
  const arquivoOuGlob = (c: string) => {
    const r = resolve(c)
    return !!r && (existentes.has(r) || (ehGlob(r) && lista.some((e) => globParaRegex(r).test(e))))
  }
  const pasta = (c: string) => {
    const r = resolve(c)
    return !!r && !ehGlob(r) && lista.some((e) => e.startsWith(r.endsWith('/') ? r : `${r}/`))
  }
  if (seg.redirecionamentos.some((r) => r.especie !== 'descritor' && r.alvo && arquivoOuGlob(r.alvo))) return false

  let acao: string
  let args: string[]
  if (/^git$/i.test(seg.nome)) {
    const resto = pularGlobaisGit(seg.argumentos)
    acao = `git ${(resto[0] ?? '').toLowerCase()}`
    args = resto.slice(1)
  } else {
    acao = seg.nome.replace(/^.*\//, '').toLowerCase()
    args = seg.argumentos
  }
  const operandos = args.filter((a) => !a.startsWith('-'))

  if (acao === 'git mv' || acao === 'mv' || acao === 'cp') {
    if (operandos.length < 2) return operandos.some(arquivoOuGlob) ? false : null
    const destino = operandos[operandos.length - 1]!
    const rd = resolve(destino)
    const sobrescreve =
      arquivoOuGlob(destino) ||
      (!!rd && operandos.slice(0, -1).some((o) => existentes.has(normalizar(`${rd}/${o.replace(/^.*[\\/]/, '')}`))))
    if (sobrescreve) return false
    return operandos.slice(0, -1).some(arquivoOuGlob) ? true : null
  }

  const todos = caminhosDoSegmento(seg)
  if (!todos.some(arquivoOuGlob) && !(acao === 'find' && todos.some(pasta)) && ![...existentes].some((e) => citaAdrNoTexto(seg, e))) return null
  if (acao === 'git rm' || acao === 'rm') return true
  if (acao === 'git add' || acao === 'git commit') return null
  // 17/11: a linha COM as aspas (`linhaComAspas`, comando.ts); sem elas o `grep 'a\|b' docs/decisoes/*.md` de depois do commit contava como escrita.
  if (classificar('Bash', { command: seg.linhaComAspas ?? seg.linha }).classe === 'livre') return null
  return false
}

function avaliarIAProtegida(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; protegerIA?: string[] },
  raiz: string,
  candidatos: string[]
): string | null {
  const alvos = (ctx.protegerIA ?? []).map(normalizar)
  if (!alvos.length) return null
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const resolvidos = candidatos.map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)
  const toca = resolvidos.some((r) => !PARTE_LOCAL_DA_IA.test(r) && alvos.some((a) => r === a || dentro(r, a)))
  if (!toca) return null
  if (classificar(ferramenta, entrada).classe === 'livre') return null
  return 'a `.IA` e o `CLAUDE.md` são a base de conhecimento do projeto (e, onde o repositório tem as duas bases, o `docs/` é a base da verdade) — uma fase comum não escreve neles. Se algo aqui merece virar documentação, diga no seu resumo: quem decide é a arquiteta, na etapa de documentação'
}

/**
 * A FICHA do projeto (dez/2026): `<…>/.IA/environment/ambientes.json`, `preview.json` e `navegador.json` (em qualquer nível:
 * `<projeto>/.IA`, `<projeto>/docs/.IA`, `<repo>/docs/.IA`). Elas dizem o que os agentes podem ler e ESCREVER no servidor do cliente
 * (pasta permitida, `escrita`, `provaSemCartao`, publicação), qual `comando` o preview roda na VPS e quais endereços e logins a prova de
 * tela abre. Quem as mantém é o dono, pela web (Configuração). Sem esta guarda, o `PARTE_LOCAL_DA_IA` deixava `environment/` escrevível
 * por qualquer fase, e um agente alargava a própria guarda com um `Write` ou um `sed -i`.
 *
 * Vale para TODO papel (revisor, observador, `documentar` da Arquiteta, dev, QA) e para Write, Edit, MultiEdit, NotebookEdit e o Bash
 * (redirecionamento, `tee`, `cp`/`mv`/`rm`, `sed -i`, `truncate`, `ln`, `git checkout --`/`git restore` do arquivo…), pelo caminho
 * RESOLVIDO: `..`, `~`, `$HOME` e o `cd` do próprio comando entram na conta; `ctx.caminhosReais` traz o que um link existente resolve
 * (o hook da ponte consulta o disco, o envelope não); e criar um link para a ficha, para `environment/` ou para a `.IA` é recusado, como
 * no cofre. LER continua livre (`cat`, `jq`, `Read`, `git diff`): só o que o `risco.ts` não classifica como leitura conta, e do `cp` só o destino.
 *
 * A ÚNICA exceção é `ctx.liberarFicha` (a fase de documentação do onboarding, que cria o `ambientes.json` pela instrução do prompt
 * dela: servidor/onboarding.ts da mikoshi-web). O `documentar` do fim de atividade NÃO a tem: a documentação dele é da base de
 * conhecimento, e a ficha é local e do dono. O que não se resolve sem rodar o shell (variável, `$(…)`, caminho montado por
 * concatenação num `node -e`) fica de fora; para o código de interpretador há só a pista do texto com um verbo de escrita.
 */
const NOMES_DA_FICHA = ['ambientes.json', 'preview.json', 'navegador.json']
const FICHA_RESOLVIDA = /\/\.IA\/environment\/(?:ambientes|preview|navegador)\.json$/
const PASTA_DA_FICHA = /\/\.IA\/environment$/
const FICHA_NO_TEXTO = /\.IA[\\/]+environment[\\/]+(?:ambientes|preview|navegador)\.json/i
/** Um verbo de escrita no código de um interpretador (`python -c`, `node -e`, heredoc) que cita a ficha: o código inline não é caminho, só texto. */
const ESCRITA_NO_CODIGO = /(?:write|append|dump|put_contents|rename|unlink|remove|truncate|copyfile|copy_file|chmod|\bopen\s*\([^)]*,\s*['"][wax]|>>?\s*['"]?[^\s'"]*environment)/i

const MOTIVO_DA_FICHA = (nome: string): string =>
  `este arquivo é a ficha de ambientes do projeto (${nome}); quem altera é o Jean, na web (Configuração) — ler continua livre (cat, jq, Read); se a mudança é necessária, descreva-a no seu resumo para o Jean fazer — piso permanente`

const segmentoCasaFicha = (seg: string, nome: string): boolean => seg === nome || (ehGlob(seg) && globParaRegex(seg).test(nome))

/** O caminho resolvido é a ficha (ou um glob que a casa), a pasta `environment/` dela, ou nada disso. */
function qualDaFicha(abs: string): 'ficha' | 'pasta' | null {
  if (FICHA_RESOLVIDA.test(abs)) return 'ficha'
  if (PASTA_DA_FICHA.test(abs)) return 'pasta'
  if (!ehGlob(abs)) return null
  const p = abs.split('/')
  const n = p.length
  if (n >= 3 && segmentoCasaFicha(p[n - 3]!, '.IA') && segmentoCasaFicha(p[n - 2]!, 'environment') && NOMES_DA_FICHA.some((nm) => segmentoCasaFicha(p[n - 1]!, nm))) return 'ficha'
  if (n >= 2 && segmentoCasaFicha(p[n - 2]!, '.IA') && segmentoCasaFicha(p[n - 1]!, 'environment')) return 'pasta'
  return null
}

const CAMPOS_DE_ARQUIVO = ['file_path', 'notebook_path', 'path', 'filePath']

/**
 * Os caminhos absolutos (sem glob nem variável) que o pedido cita, para o hook da ponte pedir o `realpath` ao disco e mandar o resultado
 * em `ctx.caminhosReais`. Mesma resolução da guarda: `cd` do próprio comando, escopo a escopo, e `~`/`$HOME`.
 */
export function caminhosParaConferirNoDisco(ferramenta: string, entrada: Record<string, unknown>, ctx: { raiz: string; cwd?: string; pastaDaSessao?: string }): string[] {
  const raiz = normalizar(ctx.raiz)
  const base0 = ctx.pastaDaSessao ?? ctx.cwd
  const cwd0 = base0 ? normalizar(base0) : undefined
  const achados = new Set<string>()
  const juntar = (bruto: string, cwd: string | undefined): void => {
    if (!bruto || /[$`*?[{]/.test(bruto.replace(/^\$(?:HOME|\{HOME\})(?=[/\\]|$)/, ''))) return
    const r = resolverCandidato(bruto, raiz, cwd)
    if (r) achados.add(r)
  }
  if (ferramenta !== 'Bash') {
    for (const c of CAMPOS_DE_ARQUIVO) if (typeof entrada[c] === 'string') juntar((entrada[c] as string).trim(), cwd0)
    return [...achados]
  }
  const comando = typeof entrada.command === 'string' ? entrada.command : ''
  if (!comando.trim()) return []
  let segmentos: Segmento[]
  try {
    segmentos = tokenizar(semUrl(resolverAtribuicoes(comando)))
  } catch {
    return []
  }
  const { antes } = estadosPorEscopo(segmentos, { cwd: cwd0 }, (estado, seg) => passoDoCd(estado, seg, raiz))
  for (const [k, seg] of segmentos.entries()) {
    const cwd = antes[k]!.cwd
    for (const c of caminhosDoSegmento(seg)) juntar(c, cwd)
    for (const redir of seg.redirecionamentos) if (redir.especie !== 'descritor' && redir.alvo) juntar(redir.alvo, cwd)
  }
  return [...achados]
}

function avaliarFichaDoProjeto(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; pastaDaSessao?: string; liberarFicha?: boolean; caminhosReais?: string[] },
  raiz: string,
  segmentos: Segmento[],
  tudo: string
): Recusa | null {
  if (ctx.liberarFicha) return null
  const recusa = (alvo: string): Recusa => recusaDePiso(MOTIVO_DA_FICHA(NOMES_DA_FICHA.find((n) => alvo.endsWith(n)) ?? 'ambientes.json, preview.json ou navegador.json'))
  const base0 = ctx.pastaDaSessao ?? ctx.cwd
  const cwd0 = base0 ? normalizar(base0) : undefined
  const reais = (ctx.caminhosReais ?? []).map(normalizar)

  if (FERRAMENTAS_QUE_ESCREVEM.has(ferramenta)) {
    for (const c of CAMPOS_DE_ARQUIVO) {
      const v = entrada[c]
      if (typeof v !== 'string' || !v.trim()) continue
      const r = resolverCandidato(v.trim(), raiz, cwd0)
      if ((r && qualDaFicha(r) === 'ficha') || (!r && FICHA_NO_TEXTO.test(v))) return recusa(v)
    }
    const real = reais.find((r) => qualDaFicha(r) === 'ficha')
    return real ? recusa(real) : null
  }
  if (ferramenta !== 'Bash') return null

  const { antes } = estadosPorEscopo(segmentos, { cwd: cwd0 }, (estado, seg) => passoDoCd(estado, seg, raiz))
  let escreveAlgo = false
  for (const [k, seg] of segmentos.entries()) {
    const cwd = antes[k]!.cwd
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    // o alvo de um redirecionamento de escrita conta mesmo quando o comando em si é leitura (`echo x > ficha`)
    for (const redir of seg.redirecionamentos) {
      if (redir.especie !== 'escrita' || !redir.alvo || PSEUDO_DISPOSITIVO.test(redir.alvo)) continue
      escreveAlgo = true
      const r = resolverCandidato(redir.alvo, raiz, cwd)
      if ((r && qualDaFicha(r) === 'ficha') || (!r && FICHA_NO_TEXTO.test(redir.alvo))) return recusa(redir.alvo)
    }
    if (!seg.nome || nome === 'cd' || nome === 'pushd') continue
    const linha = seg.linhaComAspas ?? seg.linha
    if (classificar('Bash', { command: linha }).classe === 'livre') continue
    escreveAlgo = true

    const posicionais = seg.argumentos.filter((a) => !a.startsWith('-') && !/^[A-Za-z_]\w*=/.test(a))
    const comDestinoNomeado = seg.argumentos.some((a) => /^(?:-t|-T|--target-directory\b|--no-target-directory\b)/.test(a))
    // `cp origem… destino` só escreve o destino (ler a ficha para copiá-la para fora é leitura); o resto que não é leitura escreve em todo operando.
    const operandos = nome === 'cp' && !comDestinoNomeado && posicionais.length ? [posicionais[posicionais.length - 1]!] : caminhosDoSegmento(seg)
    const nomesNaLinha = caminhosDoSegmento(seg).map((c) => c.replace(/^.*[\\/]/, ''))
    for (const o of operandos) {
      const r = resolverCandidato(o, raiz, cwd)
      if (!r) {
        // pasta desconhecida (`cd $X`): o relativo que cita o caminho da ficha por extenso é a própria ficha
        if (FICHA_NO_TEXTO.test(o)) return recusa(o)
        continue
      }
      const q = qualDaFicha(r)
      if (q === 'ficha') return recusa(r)
      // a PASTA `environment/`: apagar, mover ou mudar permissão leva a ficha junto; copiar PARA ela só conta se o que vai tem o nome da ficha
      if (q === 'pasta' && (MEXE_EM_PASTA_INTEIRA.has(nome) || nomesNaLinha.some((n) => NOMES_DA_FICHA.some((f) => segmentoCasaFicha(n, f))))) return recusa(r)
    }
    // criar link: o alvo relativo de um link simbólico parte da pasta do LINK; o link para a ficha, para `environment/` ou para a `.IA` é um atalho por onde ela é escrita depois
    const linkaCom = nome === 'ln' || (nome === 'cp' && seg.argumentos.some((a) => /^-[a-zA-Z]*[sl]|^--(?:symbolic-link|link)$/.test(a)))
    if (linkaCom && posicionais.length >= 1) {
      const link = posicionais.length >= 2 ? resolverCandidato(posicionais[posicionais.length - 1]!, raiz, cwd) : null
      const dir = link ? link.replace(/\/[^/]*$/, '') || '/' : cwd
      for (const alvo of posicionais.length >= 2 ? posicionais.slice(0, -1) : posicionais) {
        for (const r of [resolverCandidato(alvo, raiz, cwd), dir && !absoluto(alvo) ? resolverCandidato(alvo, raiz, dir) : null]) {
          if (r && (qualDaFicha(r) !== null || /\/\.IA$/.test(r))) return recusa(r)
        }
      }
    }
    // o programa de `sed`/`awk`/`perl -e` não é caminho; o que `dd of=`, `-o` e afins citam também não: o texto do trecho
    if (nome !== 'cp' && FICHA_NO_TEXTO.test(visaoNormalizada(linha)) && !INTERPRETADORES.has(nome)) return recusa(linha)
    for (const script of scriptsDeEditorDoSegmento(seg)) if (FICHA_NO_TEXTO.test(script)) return recusa(script)
  }
  // código inline de interpretador (`python -c`, `node -e`, heredoc): só a pista do texto, com um verbo de escrita junto
  if (segmentos.some((seg) => INTERPRETADORES.has(seg.nome.replace(/^.*[\\/]/, '').toLowerCase())) && FICHA_NO_TEXTO.test(visaoNormalizada(tudo)) && ESCRITA_NO_CODIGO.test(tudo)) {
    return recusa(tudo.match(FICHA_NO_TEXTO)?.[0] ?? '')
  }
  // o link que já existe: o `realpath` que o hook mandou resolve para a ficha e o comando muda algo
  if (reais.length && (escreveAlgo || classificar('Bash', entrada).classe !== 'livre')) {
    const real = reais.find((r) => qualDaFicha(r) === 'ficha')
    if (real) return recusa(real)
  }
  return null
}

function avaliarRegrasDosRepositorios(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; papel?: string; raizesSomenteLeitura?: string[]; protegidos?: { absoluto: string; relativo: string }[]; multiRepo?: boolean; somenteLeitura?: boolean; comandosDeTeste?: readonly string[]; escritaRestrita?: { raiz: string; nome: string; pastas: string[] }[] },
  raiz: string,
  candidatos: string[],
  segmentos: Segmento[],
  tudo: string
): Recusa | null {
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const resolvidos = candidatos.map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)
  // 14/11 (E8): a pasta em que cada trecho roda, seguindo os `cd` do próprio comando escopo a escopo — o `cd` de dentro de um
  // `bash -c` ou de um `$(…)` não muda a pasta de quem vem depois dele.
  const pastaDoTrecho = estadosPorEscopo(segmentos, { cwd }, (estado, seg) => passoDoCd(estado, seg, raiz)).antes

  for (const p of ctx.protegidos ?? []) {
    const abs = normalizar(p.absoluto)
    if (resolvidos.some((r) => r === abs || dentro(r, abs)) || citaCaminho(tudo, p.relativo)) {
      return recusaDePiso(
        `"${p.relativo}" é arquivo PROTEGIDO deste projeto — não leia, não abra e não cite (está sem permissão de propósito); documente o que ele configura pelo uso no código, nunca pelo conteúdo`
      )
    }
  }

  const ro = (ctx.raizesSomenteLeitura ?? []).map(normalizar)
  if (ro.length) {
    const dentroDeRo = (c: string): boolean => ro.some((r) => dentro(c, r))
    const tocaRo = (cwd !== undefined && dentroDeRo(cwd)) || resolvidos.some(dentroDeRo)
    if (tocaRo) {
      const teste = ferramenta === 'Bash' && ehTesteDoProjeto(String(entrada.command ?? ''), ctx)
      // `git fetch` conta como leitura aqui (decisão do Jean, 2026-10-25): só atualiza as refs remotas, e é como a
      // sessão vê a branch que a equipe do Core/Ctrl-e acabou de subir. `pull`, `merge`, `checkout`, `reset`, `push`,
      // `branch -d/-m` e `tag <nome>` seguem recusados (não são leitura no risco.ts).
      if (classificar(ferramenta, entrada, { gitFetch: true }).classe !== 'livre' && !teste) {
        return recusaDePiso('este repositório é SÓ LEITURA neste projeto — nada de escrita, commit, push, branch ou PR nele; leia e relate')
      }
    }
    if (!ctx.somenteLeitura && ferramenta === 'Bash') {
      for (const [k, seg] of segmentos.entries()) {
        if (!/^\s*cd(\s|$)/.test(seg.linha)) continue
        const alvos = caminhosDoSegmento(seg).map((c) => resolverCandidato(c, raiz, pastaDoTrecho[k]!.cwd)).filter((c): c is string => !!c)
        if (alvos.some(dentroDeRo)) {
          // 14/11 (E1): é recusa de forma — o que ele quer (ler) tem caminho certo.
          return recusaDeForma(
            'entrar com cd num repositório SÓ LEITURA numa sessão que escreve não — leia os arquivos dele pelo caminho completo',
            'leia pelo caminho completo do arquivo, sem o cd (cat <repositório>/<arquivo>, grep -rn x <repositório>/<pasta>)'
          )
        }
      }
    }
  }

  // Escrita só em algumas pastas de um repositório (2026-10-22: `api/v1` no Ctrl-e). Ler continua livre; o
  // que não é leitura e toca o repositório tem de cair inteiro dentro das pastas dele.
  // O `cd` do começo do comando muda onde ele roda: o executor da 1.2 da REIN fazia `cd <pasta da atividade> &&
  // php prova.php` e era recusado porque a regra olhava a pasta da sessão (a raiz do Ctrle). Os caminhos do `cd`
  // não contam como escrita, e os relativos dos outros trechos se resolvem contra a pasta depois dele.
  // No Bash, só contam os trechos que não são leitura (`php -v; which php` não escreve nada), e nem opção (`-p`)
  // nem código entre aspas (`php -r "…"`) é caminho.
  // 14/11 (E8): o relativo de cada trecho se resolve contra a pasta DAQUELE trecho (antes, contra a do último `cd`, e
  // `touch a.php && cd api/v1` parecia escrever em api/v1); o trecho que escreve sem caminho nenhum é julgado pela pasta em que roda.
  let resolvidosDeEscrita = resolvidos
  let pastasSemCaminho: string[] = !resolvidos.length && cwd ? [cwd] : []
  let soLeitura = false
  // 20/11: o primeiro `git add|commit|…` (ver GIT_QUE_MUDA_ESTADO) da sessão de fase que não cita caminho nenhum — ver a recusa abaixo.
  let gitDaPlataforma: string | null = null
  if (ferramenta === 'Bash') {
    resolvidosDeEscrita = []
    pastasSemCaminho = []
    let trechosDeEscrita = 0
    for (const [k, seg] of segmentos.entries()) {
      if (/^\s*cd(\s|$)/.test(seg.linha)) continue
      // 14/11 (E2): a atribuição sozinha (`F=api/v1/x.php`) não escreve nada — o valor conta onde ele é usado.
      if (!seg.nome && seg.atribuicoes.length) continue
      const semDescritor = (seg.linhaComAspas ?? seg.linha).replace(/\s\d*>&\d+/g, '')
      if (classificar('Bash', { command: semDescritor }, { gitFetch: true }).classe === 'livre' && !seg.redirecionamentos.some((r) => r.especie === 'escrita' && !PSEUDO_DISPOSITIVO.test(r.alvo))) continue
      trechosDeEscrita++
      const pasta = pastaDoTrecho[k]!.cwd
      // Só o que parece caminho: absoluto, com barra ou com extensão. Subcomando, hash e nome de branch
      // (`git checkout e1d4e179e -- api/v1/x.php`) não são caminho, e contados como tal travavam todo git na raiz
      // do Ctrle (23/10). 14/11 (E3): barra invertida só separa caminho com raiz Windows (`C:\…`) — o `%s\n` de um
      // printf era "caminho" fora de api/v1.
      const alvos = caminhosDoSegmento(seg).filter((c) => !c.startsWith('-') && !/\s/.test(c) && (absoluto(c) || c.includes('/') || /\.[A-Za-z0-9]{1,8}$/.test(c)))
      const rs = alvos.map((c) => resolverCandidato(c, raiz, pasta)).filter((c): c is string => !!c)
      resolvidosDeEscrita.push(...rs)
      // Sem caminho nenhum, vale a pasta onde o trecho roda. Um trecho que só cita caminhos fora do
      // repositório (`php /home/jean/atividades/x/prova.php`) é julgado por eles: o que ele escrever no Ctrle fora
      // das pastas ainda para no `consolidar` e no pre-commit.
      if (!alvos.length && pasta) pastasSemCaminho.push(pasta)
      // Sessão de fase (sem `papel`: revisor, observador e documentação têm as recusas próprias) e git que muda estado SEM caminho de arquivo (o `-C <pasta>` não conta).
      if (!ctx.papel && !gitDaPlataforma && /^git$/i.test(seg.nome)) {
        const resto = pularGlobaisGit(semAtribuicoesDoPrefixo(seg.argumentos))
        const iC = seg.argumentos.indexOf('-C')
        const valorDoC = iC >= 0 ? seg.argumentos[iC + 1] : undefined
        if (resto.length && GIT_QUE_MUDA_ESTADO.test(resto[0]!) && !alvos.some((c) => c !== valorDoC)) gitDaPlataforma = resto[0]!.toLowerCase()
      }
    }
    soLeitura = trechosDeEscrita === 0
  }
  for (const er of ctx.escritaRestrita ?? []) {
    if (soLeitura) break
    const raizRepo = normalizar(er.raiz)
    const pastas = er.pastas.map(normalizar)
    const noRepo = (c: string): boolean => c === raizRepo || dentro(c, raizRepo)
    const nasPastas = (c: string): boolean => pastas.some((p) => c === p || dentro(c, p))
    const tocados = [...resolvidosDeEscrita, ...pastasSemCaminho].filter(noRepo)
    if (!tocados.length) continue
    if (classificar(ferramenta, entrada, { gitFetch: true }).classe === 'livre') continue
    if (ferramenta === 'Bash' && ehTesteDoProjeto(String(entrada.command ?? ''), ctx)) continue
    if (tocados.some((c) => !nasPastas(c))) {
      // 20/11: `/` só em PASTA (um arquivo liberado saía como `EmbutidoC7.php/`) e a lista corta em 5 entradas (LISTA_MAXIMA_DA_ESCRITA) — a ficha do Ctrl-e
      // tinha 30 e a recusa passava de 900 caracteres, o que o agente não lê.
      // 20/11: `git add`/`git commit` não citam caminho, o trecho caía em `pastasSemCaminho` e a recusa saía como "só se escreve em <lista>", com a dica de
      // reescrever com caminho absoluto — que nunca dá certo: o problema não é o caminho. O commit (e o resto do git que muda estado) é da PLATAFORMA; o
      // dev relata o que mudou. Só aqui, onde a recusa já ia sair: `git commit` dentro das pastas liberadas e `git checkout <hash> -- <arquivo>` seguem como eram.
      if (gitDaPlataforma) {
        return recusaDeForma(
          `\`git ${gitDaPlataforma}\` é da plataforma, não do dev da fase: o commit sai pela \`consolidar\`/\`publicar_codigo\` da Arquiteta (branch, stash, reset, merge e push também não são desta sessão)`,
          'não commite nem mexa na branch: deixe as mudanças no disco e relate no resumo o que mudou (arquivos e porquê) — a plataforma consolida'
        )
      }
      const onde = listaDeEscritaRestrita(er.pastas.map((p) => p.slice(er.raiz.length + 1).replace(/\\/g, '/')))
      // 14/11 (E1): recusa de forma — o certo é escrever dentro das pastas liberadas (pelo caminho absoluto, que não depende do cd).
      return recusaDeForma(
        `no repositório ${er.nome} só se escreve em ${onde} — o resto dele é de outra equipe; leia à vontade, escreva só ali`,
        `escreva só dentro de ${listaDeEscritaRestrita(pastas, ' ou ')} (de preferência pelo caminho absoluto); o que precisaria mudar fora dali, relate`
      )
    }
  }

  if (ctx.multiRepo) {
    for (const seg of segmentos) {
      if (argumentosDoGitPush(seg) && /(^|\s)-C\s/.test(seg.linha)) {
        return recusaDePiso(
          'git push com -C para outro repositório — a proteção da branch vale para a pasta desta sessão; publique pela ferramenta da Arquiteta ou de dentro do repositório'
        )
      }
    }
  }
  return null
}

/** Os subcomandos do git que mudam estado e que o dev de uma fase nunca roda: o commit e a branch são da plataforma. */
const GIT_QUE_MUDA_ESTADO = /^(?:add|commit|push|checkout|reset|stash|merge|rebase)$/i
const LISTA_MAXIMA_DA_ESCRITA = 5

/** Entrada com extensão no último nome é arquivo (`EmbutidoC7.php`), o resto é pasta (`api/v1`, `.IA`) e leva `/` no fim. */
const ehArquivoDaLista = (e: string): boolean => /^[^/]*[^./][^/]*\.[A-Za-z][A-Za-z0-9]{0,5}$/.test(e.replace(/^.*\//, ''))
function listaDeEscritaRestrita(entradas: readonly string[], conector = ', '): string {
  const itens = entradas.map((e) => (ehArquivoDaLista(e) || e.endsWith('/') ? e : `${e}/`))
  if (itens.length <= LISTA_MAXIMA_DA_ESCRITA) return itens.join(conector)
  return `${itens.slice(0, LISTA_MAXIMA_DA_ESCRITA).join(conector)} (+${itens.length - LISTA_MAXIMA_DA_ESCRITA}; ver a ficha)`
}

/**
 * 14/11 (ponto 5 da avaliação da semana, E7): é o teste do projeto? A mesma régua de sempre (`ehComandoDeTeste`), mais as duas formas
 * que o revisor e o observador escrevem de verdade e eram recusadas: a cauda `; echo "EXIT=$?"` e o `cd <repositório do projeto> &&`
 * na frente. "Repositório do projeto" é a pasta da sessão (e o que há dentro dela) e as raízes dos repositórios que o ctx declara;
 * sem nenhuma delas, o `cd` na frente segue recusado.
 */
/**
 * 17/11 (noite, REIN, Ctrl-e acha o C7): o revisor conferiu a sintaxe com `php -l …; bash -n api/v1/exemplos/handoff.sh; git ls-remote …`
 * e a sessão de revisão negou a linha inteira por causa do `bash -n`. `bash -n arquivo` e `sh -n arquivo` (noexec) leem o script e não
 * executam nada: é leitura. Só a forma exata vale: o comando sozinho no trecho, um `-n` e UM caminho simples, sem atribuição na frente,
 * sem `-c`, sem redirecionamento colado.
 *
 * A conta é do classificador de sempre: cada conferência de sintaxe é trocada por um `echo` e a linha INTEIRA é reclassificada. Tudo o
 * mais que a linha tiver (redirecionamento, `&& rm`, `$(…)`) segue julgado como era. Exportada para o lab.
 */
const CONFERENCIA_DE_SINTAXE = /(^|[;&|]\s*|\n\s*)(?:bash|sh)\s+-n\s+(?!-)[A-Za-z0-9_./@+-]+(?=\s*(?:$|[;&|\n]))/g
export function soLeComConferenciaDeSintaxe(comando: string, opcoes: { gitFetch?: boolean } = {}): boolean {
  const neutro = comando.replace(CONFERENCIA_DE_SINTAXE, '$1echo sintaxe')
  return neutro !== comando && classificar('Bash', { command: neutro }, opcoes).classe === 'livre'
}

/** O primeiro trecho de uma linha de vários comandos que, sozinho, não é leitura (para a recusa da sessão que só lê dizer qual). `''` se não achar. */
export function trechoQueNaoELeitura(comando: string, opcoes: { gitFetch?: boolean } = {}): string {
  let segmentos: Segmento[]
  try {
    segmentos = tokenizar(comando).filter((s) => !s.derivado && s.nome)
  } catch {
    return ''
  }
  if (segmentos.length < 2) return ''
  for (const s of segmentos) {
    const linha = (s.linhaComAspas ?? s.linha).trim()
    if (linha && classificar('Bash', { command: linha }, opcoes).classe !== 'livre') return linha.slice(0, 160)
  }
  return ''
}

/**
 * 21/11: o que o registro (`permissao-decidida`) guarda do que foi RECUSADO, para quem lê o JSONL ver o comando sem ir à transcrição da sessão:
 * `comando` (ferramenta de shell) ou `caminho` (Write/Edit e parentes). Sem isto, montar um caso de regressão a partir de uma recusa exigia abrir
 * a transcrição. Só recusa entra; o que foi liberado já tem o `ferramenta-inicio`.
 *
 * O comando vai com os espaços em branco colapsados, cortado em 600 caracteres e com o segredo MASCARADO ANTES do corte (cortar primeiro deixaria a
 * metade de um token à mostra): `codigo=`, `token=`, `senha=`/`password=`/`secret=`/`api_key=` (também `--password x`), cabeçalho `Authorization:`,
 * `Bearer <x>` e o par JSON `"token": "x"`. O registro não tinha máscara nenhuma até aqui (o `ferramenta-inicio` grava o `input` cru), então esta é a régua.
 */
const SEGREDO_NO_COMANDO = '(?:c[oó]digo|code|token|senha|password|passwd|secret|api[_-]?key|apikey|chave)'
export function mascararSegredoDeComando(texto: string): string {
  return texto
    .replace(/(Authorization\s*:\s*)[^"'\n]+/gi, '$1***')
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***')
    .replace(new RegExp(`(["']?${SEGREDO_NO_COMANDO}["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s"';&|]+)`, 'gi'), '$1***')
    .replace(new RegExp(`(--${SEGREDO_NO_COMANDO}\\s+)("[^"]*"|'[^']*'|[^\\s"';&|]+)`, 'gi'), '$1***')
}
const TAMANHO_DO_COMANDO_NO_REGISTRO = 600
export function registroDaRecusa(entrada: Record<string, unknown> | null | undefined, acao: string): { comando?: string; caminho?: string } {
  if (acao === 'liberar' || acao === 'liberar-com-copia') return {}
  const e = entrada ?? {}
  if (typeof e.command === 'string' && e.command.trim()) {
    const limpo = mascararSegredoDeComando(e.command.replace(/\s+/g, ' ').trim())
    return { comando: limpo.length > TAMANHO_DO_COMANDO_NO_REGISTRO ? limpo.slice(0, TAMANHO_DO_COMANDO_NO_REGISTRO) : limpo }
  }
  const caminho = [e.file_path, e.notebook_path, e.path].find((c): c is string => typeof c === 'string' && !!c.trim())
  return caminho ? { caminho: caminho.trim().slice(0, TAMANHO_DO_COMANDO_NO_REGISTRO) } : {}
}

function ehTesteDoProjeto(
  comando: string,
  ctx: { cwd?: string; comandosDeTeste?: readonly string[]; raizesSomenteLeitura?: string[]; escritaRestrita?: { raiz: string }[] }
): boolean {
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const pastasDoProjeto = [...(cwd ? [cwd] : []), ...(ctx.raizesSomenteLeitura ?? []), ...(ctx.escritaRestrita ?? []).map((e) => e.raiz)].map(normalizar)
  return ehComandoDeTeste(comando, ctx.comandosDeTeste ?? [], undefined, { cwd, pastasDoProjeto })
}

/**
 * 14/11 (ponto 5 da avaliação da semana, E2): o comando com `$X`, `${X}` e `"$X"` trocados pelo valor quando `X=<literal>` veio
 * antes, sozinho, no comando de fora. Dos 12 bloqueios "Ctrle só em api/v1" do dev na semana, 4 eram `$P` não resolvida; e `F=/etc/
 * passwd; cat "$F"` passava o chão sem ninguém ver o `/etc/passwd`.
 *
 * Só se grava o que CERTAMENTE vale no resto da linha, e na dúvida o `$X` fica como estava (opaco, como sempre foi):
 *  - a atribuição está sozinha no trecho (`X=1 cmd` é ambiente do `cmd`, não variável do shell), no comando de fora (não dentro de
 *    `( … )`, `{ … }`, `$( … )`), não é condicional (depois de `&&`/`||`, ou depois de `if`/`for`/`while`/`case`…), nem roda num
 *    subshell (trecho de pipe ou de `&`);
 *  - o valor é literal (sem `$`, crase, barra nem operador do shell: `;|&<>()#` mudariam a leitura do resto da linha);
 *  - o nome não aparece de novo, solto, entre a atribuição e o uso (`read X`, `for X in`, `export X=$(…)`, `eval 'X=…'`,
 *    `${X:=…}`…) — se aparece, dali em diante não se troca mais nada.
 * O corpo de heredoc fica como está (é dado, ou é lido por outro shell).
 */
export function resolverAtribuicoes(comando: string): string {
  if (!comando.includes('$') || !/[A-Za-z_]\w*=/.test(comando)) return comando
  const { declaracoes, corpos } = declaracoesDoTopo(comando)
  const gravadas: Array<{ nome: string; valor: string; inicio: number; fim: number }> = []
  for (const d of declaracoes) {
    if (d.aposControle || d.antes === '&&' || d.antes === '||' || d.depois === '|' || d.depois === '|&' || d.depois === '&') continue
    for (const a of atribuicoesLiterais(comando.slice(d.inicio, d.fim)) ?? []) {
      if (a.valor !== null) gravadas.push({ nome: a.nome, valor: a.valor, inicio: d.inicio, fim: d.fim })
    }
  }
  if (!gravadas.length) return comando

  const nomes = new Set(gravadas.map((g) => g.nome))
  // Onde cada nome volta a aparecer SOLTO (sem `$`), fora da própria atribuição gravada: dali em diante o valor não é mais certo.
  const sujos = new Map<string, number[]>()
  for (const nome of nomes) {
    const re = new RegExp(`(?<![\\w$])${nome}(?!\\w)`, 'g')
    for (const m of comando.matchAll(re)) {
      const p = m.index!
      const usoComChaves = comando.slice(p - 2, p) === '${' && !/^\w*:?=/.test(comando.slice(p + nome.length))
      if (usoComChaves) continue
      if (gravadas.some((g) => g.nome === nome && p >= g.inicio && p < g.fim)) continue
      sujos.set(nome, [...(sujos.get(nome) ?? []), p])
    }
  }
  const valorEm = (nome: string, p: number): string | null => {
    const g = gravadas.filter((x) => x.nome === nome && x.fim <= p).pop()
    if (!g) return null
    if ((sujos.get(nome) ?? []).some((s) => s >= g.fim && s < p)) return null
    return g.valor
  }

  let saida = ''
  let aspa: string | null = null
  for (let i = 0; i < comando.length; i++) {
    const corpo = corpos.find(([ini]) => ini === i)
    if (corpo && !aspa) {
      saida += comando.slice(corpo[0], corpo[1])
      i = corpo[1] - 1
      continue
    }
    const c = comando[i]!
    if (aspa === "'") {
      if (c === "'") aspa = null
      saida += c
      continue
    }
    if (c === '\\' && i + 1 < comando.length) {
      saida += c + comando[i + 1]
      i++
      continue
    }
    if (c === "'" && !aspa) aspa = "'"
    else if (c === '"') aspa = aspa === '"' ? null : '"'
    if (c === '$') {
      const m = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/.exec(comando.slice(i))
      const nome = m ? (m[1] ?? m[2])! : ''
      const valor = m && nomes.has(nome) ? valorEm(nome, i) : null
      if (m && valor !== null) {
        saida += valor
        i += m[0].length - 1
        continue
      }
    }
    saida += c
  }
  return saida
}

/** Valor que pode ser trocado no lugar do `$X` sem mudar a leitura do resto da linha (nem aspas, nem barra, nem operador). */
const VALOR_SUBSTITUIVEL = /^[^'"\\$`;|&<>()#\n]*$/
const PALAVRAS_DE_CONTROLE = /^(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|select|function|coproc)$/

type Declaracao = { inicio: number; fim: number; antes: string; depois: string; aposControle: boolean }

/** O `{` abre um grupo (e não é `${`, `{a,b}` nem `{}`) quando está onde começa um comando. */
function emPosicaoDeComando(texto: string, i: number): boolean {
  const antes = texto.slice(0, i).replace(/[ \t]+$/, '')
  return !antes || /[;&|({\n]$/.test(antes) || /(?:^|\s)(?:then|do|else)$/.test(antes)
}

/**
 * As declarações do comando de FORA (separadas por `;`, `&&`, `||`, `|`, `&` e quebra de linha fora de aspas, de grupos e de
 * substituições), com o separador antes e depois de cada uma, e os corpos de heredoc (`[início, fim)`), que não são declaração.
 */
function declaracoesDoTopo(texto: string): { declaracoes: Declaracao[]; corpos: Array<[number, number]> } {
  const declaracoes: Declaracao[] = []
  const corpos: Array<[number, number]> = []
  const pilha: string[] = []
  const heredocs: Array<{ delim: string; tira: boolean }> = []
  let aspa: string | null = null
  let inicio = 0
  let antes = ''
  let controle = false
  const fechar = (fim: number, sep: string): void => {
    if (pilha.length) return
    const primeira = /^\s*([A-Za-z_][\w-]*)/.exec(texto.slice(inicio, fim))?.[1] ?? ''
    if (PALAVRAS_DE_CONTROLE.test(primeira)) controle = true
    declaracoes.push({ inicio, fim, antes, depois: sep, aposControle: controle })
    antes = sep
    inicio = fim + sep.length
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa === "'") {
      if (c === "'") aspa = null
      continue
    }
    if (aspa === '"') {
      if (c === '\\') i++
      else if (c === '"') aspa = null
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === "'" || c === '"') {
      aspa = c
      continue
    }
    if (c === '#' && (i === 0 || /[\s;&|(]/.test(texto[i - 1]!))) {
      while (i + 1 < texto.length && texto[i + 1] !== '\n') i++
      continue
    }
    if (c === '<' && texto[i + 1] === '<' && texto[i + 2] !== '<') {
      const m = /^<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([A-Za-z_][\w.-]*))/.exec(texto.slice(i))
      if (m) {
        heredocs.push({ delim: m[2] ?? m[3] ?? m[4] ?? '', tira: m[1] === '-' })
        i += m[0].length - 1
        continue
      }
    }
    if (c === '\n') {
      fechar(i, '\n')
      if (heredocs.length) {
        let p = i + 1
        for (const h of heredocs) {
          const ini = p
          let fimDoCorpo = texto.length
          let depois = texto.length
          while (p < texto.length) {
            const nl = texto.indexOf('\n', p)
            const linha = texto.slice(p, nl < 0 ? texto.length : nl)
            if ((h.tira ? linha.replace(/^\t+/, '') : linha) === h.delim) {
              fimDoCorpo = p
              depois = nl < 0 ? texto.length : nl + 1
              break
            }
            p = nl < 0 ? texto.length : nl + 1
          }
          corpos.push([ini, fimDoCorpo])
          p = depois
        }
        heredocs.length = 0
        if (!pilha.length) inicio = p
        i = p - 1
      }
      continue
    }
    if (c === '(') {
      pilha.push('(')
      continue
    }
    if (c === ')') {
      if (pilha[pilha.length - 1] === '(') pilha.pop()
      continue
    }
    if (c === '{' && /\s/.test(texto[i + 1] ?? '') && emPosicaoDeComando(texto, i)) {
      pilha.push('{')
      continue
    }
    if (c === '}' && pilha[pilha.length - 1] === '{' && /[\s;]/.test(texto[i - 1] ?? ' ')) {
      pilha.pop()
      continue
    }
    if (c === ';' || c === '&' || c === '|') {
      // `&>`, `>&2`, `2>&1`: o `&` é de redirecionamento, não separa nada
      if (c === '&' && (texto[i + 1] === '>' || /[<>]/.test(texto[i - 1] ?? ''))) continue
      let sep: string = c
      if ((c === '&' || c === '|') && texto[i + 1] === c) sep = c + c
      else if (c === '|' && texto[i + 1] === '&') sep = '|&'
      else if (c === ';' && texto[i + 1] === ';') sep = ';;'
      fechar(i, sep)
      i += sep.length - 1
    }
  }
  fechar(texto.length, '')
  return { declaracoes, corpos }
}

/**
 * As atribuições de uma declaração que é SÓ atribuição (`A=1 B='x y'`), com o valor literal de cada uma — `null` no valor quando ele
 * não é literal (`$(…)`, `$Y`, barra…) ou não pode ser trocado no lugar do `$X`. `null` no todo quando a declaração tem um comando.
 */
function atribuicoesLiterais(texto: string): Array<{ nome: string; valor: string | null }> | null {
  const t = texto.trim()
  if (!t) return null
  const saida: Array<{ nome: string; valor: string | null }> = []
  let i = 0
  while (i < t.length) {
    const m = /^([A-Za-z_]\w*)=/.exec(t.slice(i))
    if (!m) return null
    i += m[0].length
    let valor = ''
    let literal = true
    while (i < t.length && !/\s/.test(t[i]!)) {
      const c = t[i]!
      if (c === "'") {
        const f = t.indexOf("'", i + 1)
        if (f < 0) return null
        valor += t.slice(i + 1, f)
        i = f + 1
        continue
      }
      if (c === '"') {
        let j = i + 1
        while (j < t.length && t[j] !== '"') {
          if (t[j] === '\\' || t[j] === '$' || t[j] === '`') literal = false
          if (t[j] === '\\') j++
          valor += t[j] ?? ''
          j++
        }
        if (j >= t.length) return null
        i = j + 1
        continue
      }
      if (c === '$' && t[i + 1] === '(') {
        literal = false
        let nivel = 0
        let j = i + 1
        for (; j < t.length; j++) {
          if (t[j] === '(') nivel++
          else if (t[j] === ')' && --nivel === 0) break
        }
        i = j + 1
        continue
      }
      if (c === '`') {
        literal = false
        const f = t.indexOf('`', i + 1)
        if (f < 0) return null
        i = f + 1
        continue
      }
      if (/[;&|<>()]/.test(c)) return null
      if (c === '\\' || c === '$') literal = false
      valor += c
      i++
    }
    saida.push({ nome: m[1]!, valor: literal && VALOR_SUBSTITUIVEL.test(valor) ? valor : null })
    while (i < t.length && /\s/.test(t[i]!)) i++
  }
  return saida
}

/** `~/x` só é o chão quando a raiz É o home POSIX — o caso do host remoto
 * (`/home/jean`). Em host local a raiz é a pasta do projeto e o `~` do
 * usuário está FORA dela; expandir para a raiz ali seria mentira, então o
 * caminho vira sentinela e estaciona. */
function expandirTil(caminho: string, raiz: string): string {
  // 14/11 (E8): `$HOME/…` é o mesmo lugar que `~/…`. Antes ele nem era absoluto, e `cat $HOME/../../etc/passwd` passava o chão.
  caminho = caminho.replace(/^\$(?:HOME|\{HOME\})(?=[/\\]|$)/, '~')
  if (!/^~(?:[/\\]|$)/.test(caminho)) return caminho
  if (/^\/(?:home\/[^/]+|root)$/.test(raiz)) return raiz + caminho.slice(1)
  return `/~${caminho.slice(1)}`
}

function absoluto(t: string): boolean {
  return (
    /^\/(?:[^\s/]|$)/.test(t) ||
    /^~(?:[/\\]|$)/.test(t) ||
    /^\$(?:HOME|\{HOME\})(?:[/\\]|$)/.test(t) ||
    /^[A-Za-z]:[\\/]/.test(t) ||
    t.startsWith('\\\\')
  )
}

/**
 * O caminho relativo sobe acima da pasta onde começa? `../x`, e (14/11, E8) também `..` sozinho e `src/../../x` — antes só o que
 * COMEÇAVA com `../` contava, e `cat src/../../../../etc/passwd` passava como relativo "dentro por construção". Só chega aqui o que
 * não deu para resolver contra a pasta do trecho (`resolverSubida`).
 */
function subidaRelativa(t: string): boolean {
  if (/^\.\.[/\\]/.test(t)) return true
  if (absoluto(t) || /\s/.test(t)) return false
  let nivel = 0
  for (const parte of t.split(/[/\\]/)) {
    if (parte === '..') {
      if (--nivel < 0) return true
    } else if (parte && parte !== '.') nivel++
  }
  return false
}

/**
 * Tira os endereços http(s) antes de qualquer análise de caminho.
 *
 * `https://algum.lugar/x` tem `/x` no meio e viraria "caminho fora da raiz" —
 * pedir para a sessão estacionar porque o comando cita uma URL seria o `git -C`
 * de novo, com outra roupa. (Enviar dados para uma URL já está no piso; só LER
 * uma não é caminho.)
 *
 * Sai daqui, e não de dentro do tokenizador, de propósito: URL é assunto da
 * política, não da gramática do shell.
 */
function semUrl(texto: string): string {
  // 17/11 (REIN): a URL acaba na aspa. Com `\S+` ela levava junto a aspa que FECHAVA o argumento (`sed -e 's#https://x/#https://y/#' -e '…'`),
  // e dali em diante o que estava entre aspas era lido como fora delas e vice-versa: o texto do segundo `-e` virou "caminho fora da pasta", e um
  // `curl 'https://x' -o /etc/y` escondia o `/etc/y` dentro de uma aspa que não existia.
  return texto.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`]+/gi, ' ')
}

/** Normaliza separadores e resolve `.`/`..` — sem tocar o disco (o caminho
 * pode ser da VPS, e quem pergunta é o Windows). */
function normalizar(bruto: string): string {
  const plano = bruto.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  const pilha: string[] = []
  for (const parte of plano.split('/')) {
    if (parte === '.') continue
    if (parte === '..') {
      if (pilha.length > 1) pilha.pop()
      continue
    }
    pilha.push(parte)
  }
  let r = pilha.join('/')
  if (r.length > 1 && r.endsWith('/')) r = r.slice(0, -1)
  return r
}

function dentro(caminho: string, raiz: string): boolean {
  // Comparação sem caixa só quando a raiz é do Windows (host local): no Linux
  // `/home/Jean` e `/home/jean` são pastas diferentes de verdade.
  const janela = /^[A-Za-z]:/.test(raiz)
  const a = janela ? caminho.toLowerCase() : caminho
  const b = janela ? raiz.toLowerCase() : raiz
  return a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`)
}
