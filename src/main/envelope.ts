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
import { caminhosDoSegmento, tokenizar, type Segmento } from './comando'
import { ehComandoDeTeste } from './comandosDeTeste'
import { ehDocumentacao } from './agentes/documentacao'
// G.29 melhorias por agente, bloco 4 (item 16): o que o observador da PO pode ler (a MESMA régua que `observar_projeto` usa antes de abrir a sessão).
import { avaliarLeituraDaPO } from './agentes/leitura-da-po'

export type Decisao =
  /** Dentro do chão: passa direto. */
  | { acao: 'liberar' }
  /** Dentro do chão e com alvos identificáveis: passa, guardando o original. */
  | { acao: 'liberar-com-copia'; caminhos: string[] }
  /** Piso permanente ou fora do chão: nega com o motivo; a sessão relata e segue. */
  | { acao: 'estacionar'; motivo: string }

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
const SEGREDO_ENV_RE =
  /(?:^|[\s"'/\\=])\.env(?!\.(?:example|sample|dist|template)(?![\w.-]))\b|\bbootstrap[/\\]cache[/\\]config\.php\b/i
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
    re: /(?:~|\$HOME|\/home\/[^\s"'/\\]+)[\\/]acessos(?=[\\/]|["'\s;|&)]|$)/i,
    motivo: 'toca o cofre de acessos (tokens de conta) — piso permanente'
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
  {
    re: /\b(?:sudo|doas|su)\b|\bsystemctl\b|\bservice\s+\S+\s+(?:start|stop|restart|reload|status)\b|\b(?:apt|apt-get|aptitude|dnf|yum|pacman|zypper|snap|dpkg|rpm|brew)\b|\b(?:useradd|usermod|userdel|adduser|deluser|groupadd|visudo)\b|\bsshd\b|\b(?:shutdown|reboot|halt|poweroff)\b|\b(?:mkfs|fdisk|parted|iptables|ufw)\b/i,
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

  for (const campo of CAMPOS_DE_TEXTO) {
    const v = entrada[campo]
    if (typeof v !== 'string' || !v.trim()) continue
    textos.push(v)
    if (CAMPOS_DE_COMANDO.has(campo)) {
      const segs = tokenizar(semUrl(v))
      segmentos = segmentos.concat(segs)
      for (const seg of segs) candidatos.push(...caminhosDoSegmento(seg))
    } else {
      // Campo de caminho é caminho: não passa por tokenizador nenhum.
      candidatos.push(v.trim())
    }
  }
  const tudo = textos.join('   ')

  for (const { re, motivo, escopo, metadados, quando } of PISO) {
    const bateu = quando ? segmentos.some(quando) : escopo === 'comando' ? segmentos.some((seg) => re.test(seg.linha)) : re.test(tudo)
    if (!bateu) continue
    if (metadados && (soMetadadosDeSegredo(ferramenta, entrada, segmentos, re) || soStatusDeUrlDeSegredo(ferramenta, entrada, re))) continue
    return { acao: 'estacionar', motivo }
  }

  // A plataforma da Mikoshi (~/mikoshi-web e ~/mikoshi-ponte) é piso de ESCRITA — ver `avaliarPlataformaProtegida`.
  const regraPlataforma = ctx.plataformaPorCartao ? null : avaliarPlataformaProtegida(ferramenta, entrada, ctx, raiz, candidatos, segmentos)
  if (regraPlataforma) return { acao: 'estacionar', motivo: regraPlataforma }

  if (segmentos.some((seg) => conectaBancoForaDaMaquina(seg.linha))) {
    return {
      acao: 'estacionar',
      motivo:
        'conecta num banco fora desta máquina — ambiente compartilhado é só pela consultar_ambiente'
    }
  }

  if (segmentos.some((seg) => psExpoeAmbiente(seg))) {
    return {
      acao: 'estacionar',
      motivo:
        'lê o ambiente de outros processos (ps com opção de ambiente) — pode expor os tokens do cofre de acessos — piso permanente'
    }
  }

  for (const seg of segmentos) {
    const motivo = configShowExpoeSegredo(seg)
    if (motivo) return { acao: 'estacionar', motivo }
  }

  // docs/PLANO-MULTI-REPO.md, fase 6 — protegidos, só leitura e push por -C.
  const regraRepositorios = avaliarRegrasDosRepositorios(ferramenta, entrada, ctx, raiz, candidatos, segmentos, tudo)
  if (regraRepositorios) return { acao: 'estacionar', motivo: regraRepositorios }
  const regraIA = avaliarIAProtegida(ferramenta, entrada, ctx, raiz, candidatos)
  if (regraIA) return { acao: 'estacionar', motivo: regraIA }
  const regraADR = avaliarADRImutavel(ferramenta, entrada, ctx, raiz, candidatos, segmentos)
  if (regraADR) return { acao: 'estacionar', motivo: regraADR }

  // git push / git merge — ver o comentário de `avaliarGitPush` acima.
  const ctxPush: ContextoPush = { branchAtual: ctx.branchAtual, branchBase: ctx.branchBase, basesDosRepositorios: ctx.basesDosRepositorios }
  for (const seg of segmentos) {
    const argsPush = argumentosDoGitPush(seg)
    if (argsPush) {
      const motivo = avaliarGitPush(argsPush, ctxPush)
      if (motivo) return { acao: 'estacionar', motivo }
    }
  }
  if (
    ctx.branchAtual &&
    NOMES_BASE_FIXOS.includes(ctx.branchAtual) &&
    segmentos.some((seg) => ehGitMerge(seg))
  ) {
    return {
      acao: 'estacionar',
      motivo: `merge estando em "${ctx.branchAtual}" — é a branch entrando nela, e esse passo é sempre manual, do Jean — piso permanente`
    }
  }

  // O CHÃO: qualquer caminho absoluto citado precisa estar dentro da raiz.
  // Caminho relativo é dentro por construção — a sessão roda com `cwd` na
  // pasta do projeto —, exceto quando sobe explicitamente com `../`.
  //
  // Os candidatos vêm do tokenizador, e não mais de uma quebra da linha crua
  // em pedaços "que parecem caminho": o alvo de um redirecionamento continua
  // sendo olhado (`> /etc/passwd` estaciona), mas o `2>` e o `2>&1` deixaram
  // de largar pedaço de encanamento no meio dos caminhos.
  for (const bruto of candidatos) {
    // `/dev/null` e a família não são lugar: descartar saída não age em
    // canto nenhum, então "sair do chão" não quer dizer nada aqui. A lista
    // é fechada no risco.ts — `/dev/sda` NÃO vira chão por isto.
    if (PSEUDO_DISPOSITIVO.test(bruto)) continue
    if (subidaRelativa(bruto)) {
      return {
        acao: 'estacionar',
        // 30/10: o techlead quis `ls ../../web/` da pasta da api (o web é pasta irmã no mesmo servidor) — o caminho absoluto passa
        // pela mesma guarda quando a ficha o cobre (`leituraExtra`/`escritaExtra`); a recusa diz isso em vez de só "sobe".
        motivo: `"${bruto}" sobe para fora da pasta de trabalho (${raiz}) — para uma pasta irmã use o caminho absoluto (ele passa se a ficha a cobrir)`
      }
    }
    if (!absoluto(bruto)) continue
    const alvo = normalizar(expandirTil(bruto, raiz))
    if (dentro(alvo, raiz)) continue
    const numaExtra = (ctx.raizesExtras ?? []).some((extra) => dentro(alvo, normalizar(extra)))
    if (numaExtra) continue
    return { acao: 'estacionar', motivo: `"${bruto}" está fora de ${raiz}` }
  }

  // Ferramenta da Mikoshi (ou de MCP qualquer) que o risco.ts não nomeou:
  // continua estacionando. O raio de explosão que justifica o chão é o do
  // shell dentro da VPS; uma ferramenta MCP desconhecida pode agir em
  // qualquer lugar, e nenhuma análise de caminho cobre isso.
  if (ferramenta.startsWith('mcp__') && !ferramentaMikoshiLiberada(ferramenta, entrada)) {
    return { acao: 'estacionar', motivo: `a ferramenta ${ferramenta} não faz parte do envelope` }
  }

  // `git fetch` só é leitura quando o comando toca um repositório que a Mikoshi apenas lê (só leitura, ou com escrita
  // restrita a algumas pastas). Em qualquer outro repositório ele continua sendo o que sempre foi: não é consulta.
  const risco = classificar(ferramenta, entrada, { gitFetch: tocaRepositorioDeLeitura(ctx, raiz, candidatos) })

  // Item J da rodada 0 da REIN (28/10): a pasta da atividade — ver `avaliarPastaDaAtividade`. Depois do chão (que é o home e deixa
  // `~/atividades/*` passar) e do `classificar` (a regra distingue ler de escrever pela classe do comando).
  const regraDaAtividade = avaliarPastaDaAtividade(ferramenta, ctx, raiz, candidatos, risco.classe)
  if (regraDaAtividade) return { acao: 'estacionar', motivo: regraDaAtividade }

  // Modo teste (rodada 1 da REIN, 28/10): as pastas das outras rodadas da referência ficam escondidas — ver `pastasEscondidas`.
  // Depois do chão (as raízes extras do observador incluem `~/backlog`, que é justamente onde a rodada anterior mora).
  const escondida = avaliarPastasEscondidas(ctx, raiz, candidatos)
  if (escondida) return { acao: 'estacionar', motivo: escondida }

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
    !(ferramenta === 'Bash' && ehComandoDeTeste(String(entrada.command ?? ''), ctx.comandosDeTeste ?? []))
  ) {
    return {
      acao: 'estacionar',
      motivo:
        ctx.papel === 'observador' || ctx.papel === 'observador-po'
          ? 'esta sessão é de OBSERVAÇÃO e só lê — use um comando de leitura (cat, grep, git log/show/diff, Read, Grep) ou responda com o que já tem; o que não der para ler vai em "Não verifiquei"'
          : ctx.papel === 'ambiente'
            ? 'consulta a ambiente compartilhado só lê, e este comando não é reconhecido como leitura (pode escrever no servidor) — use um comando de leitura; o que não der para ler fica "sem evidência", ou peça ao Jean o comando exato'
            : 'esta sessão é de REVISÃO e só lê — relate o achado com arquivo e linha em vez de consertar; quem decide o que fazer com ele é a arquiteta'
    }
  }

  // O observador da PO (G29 melhorias por agente, item 16): a PO olha o produto, não o código. Só leitura (a trava acima já garantiu), e
  // dentro dela só o que `leitura-da-po.ts` aceita — README, docs, .IA (menos environment/), textos de interface e templates de tela.
  // Vale para as "leituras de pista" que a Arquiteta não escreveu, que é onde o observador de 27/10 foi parar em `tarefas.js`.
  if (ctx.papel === 'observador-po') {
    const motivoDaPO = avaliarLeituraDaPO(ferramenta, entrada, ctx.cwd)
    if (motivoDaPO) return { acao: 'estacionar', motivo: motivoDaPO }
  }

  // A sessão de DOCUMENTAÇÃO da Arquiteta (`documentar`, decisão 9 do Jean, G29): escreve documento e mais nada. A trava vem DEPOIS
  // do piso e do chão, como a do revisor, para o motivo mais específico (segredo, fora da raiz) ganhar do genérico.
  if (ctx.papel === 'documentacao') {
    const motivoDoc = avaliarSessaoDeDocumentacao(ferramenta, entrada, risco.classe)
    if (motivoDoc) return { acao: 'estacionar', motivo: motivoDoc }
  }

  // Dentro do chão. A reversibilidade deixa de decidir e vira só a dica de
  // "dá para guardar uma cópia antes?" — quando dá, a lixeira continua
  // existindo, de graça.
  if (risco.classe === 'reversivel' && risco.caminhos.length > 0) {
    return { acao: 'liberar-com-copia', caminhos: risco.caminhos }
  }
  return { acao: 'liberar' }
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

  let cwd = cwdDaSessao
  let naPlataforma: string | null = cwd ? qualPlataforma(cwd, undefined, false) : null
  for (const seg of segmentos) {
    const nome = seg.nome.replace(/^.*[\\/]/, '').toLowerCase()
    if (nome === 'cd' || nome === 'pushd') {
      const alvos = seg.argumentos.filter((a) => !/^-./.test(a))
      if (alvos.includes('-')) continue // `cd -` volta para onde estava: segue como está, sem adivinhar
      const destino = alvos[alvos.length - 1]
      if (!destino) {
        if (homes[0]) cwd = homes[0]
        naPlataforma = null
        continue
      }
      const q = qualPlataforma(destino, cwd, false)
      const r = resolverCandidato(destino, raiz, cwd)
      if (r) cwd = r
      if (q) naPlataforma = q
      else if (r) naPlataforma = null
      continue
    }
    for (const redir of seg.redirecionamentos) {
      if (redir.especie !== 'escrita' || !redir.alvo) continue
      const q = qualPlataforma(redir.alvo, cwd, false)
      if (q) return motivo(q)
    }
    if (!seg.nome) continue
    // `seg.linha` não tem o encanamento, então o `>` de fora não faz o trecho parecer escrita (nem o contrário).
    if (classificar('Bash', { command: seg.linha }).classe === 'livre') continue
    if (naPlataforma) return motivo(naPlataforma)

    const posicionais = seg.argumentos.filter((a) => !a.startsWith('-') && !/^[A-Za-z_]\w*=/.test(a))
    const comDestinoNomeado = seg.argumentos.some((a) => /^(?:-t|-T|--target-directory\b|--no-target-directory\b)/.test(a))
    // `cp origem… destino`: só o destino é escrito (a origem é lida). Com `-t`, o destino vem no meio: tudo conta.
    const itens = nome === 'cp' && !comDestinoNomeado && posicionais.length ? [posicionais[posicionais.length - 1]!] : [seg.nome, ...caminhosDoSegmento(seg)]
    for (const item of itens) {
      const q = qualPlataforma(item, cwd, MEXE_EM_PASTA_INTEIRA.has(nome))
      if (q) return motivo(q)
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
): string | null {
  if (!ctx.pastaDaAtividade) return null
  const minha = normalizar(ctx.pastaDaAtividade)
  const todas = normalizar(ctx.pastaDasAtividades ?? minha.replace(/\/[^/]+$/, ''))
  const provas = `${minha}/provas`
  const escreve = ferramenta === 'Bash' ? classe !== 'livre' : FERRAMENTAS_QUE_ESCREVEM.has(ferramenta)
  for (const bruto of candidatos) {
    if (PSEUDO_DISPOSITIVO.test(bruto) || !absoluto(bruto)) continue
    const alvo = normalizar(expandirTil(bruto, raiz))
    if (!dentro(alvo, todas)) continue
    if (!dentro(alvo, minha)) {
      return `"${bruto}" é de outra atividade (ou uma pasta nova em ${todas}) — nada ali é desta sessão: provas vão em \`${provas}/\``
    }
    if (escreve && alvo !== minha && !dentro(alvo, provas)) {
      return `"${bruto}" está na pasta da atividade, mas fora de provas/ — o resto da pasta é da plataforma: provas vão em \`${provas}/\``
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

/** Um candidato a caminho, absoluto: o absoluto normalizado; o relativo, contra `cwd` (sem `cwd`, ignorado). */
function resolverCandidato(c: string, raiz: string, cwd: string | undefined): string | null {
  if (PSEUDO_DISPOSITIVO.test(c)) return null
  if (absoluto(c)) return normalizar(expandirTil(c, raiz))
  if (!cwd || subidaRelativa(c)) return null
  return normalizar(`${cwd}/${c}`)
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

/** O glob do shell (`*`, `?`, `[a-z]`, `{a,b}`) como regex — o que casa uma pasta alcança o que há dentro dela. */
function globParaRegex(g: string): RegExp {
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
  return new RegExp(`^${r}(?:/.*)?$`)
}

/** O operando (já resolvido) é a própria ADR, um glob que a casa, ou uma pasta que a contém? */
function atingePorGlobOuPasta(operando: string, adr: string): boolean {
  if (operando === adr) return true
  if (ehGlob(operando)) return globParaRegex(operando).test(adr)
  return adr.startsWith(operando.endsWith('/') ? operando : `${operando}/`)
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
  const alcancadas = existentes.filter((e) => operandos.some((o) => atingePorGlobOuPasta(o, e)))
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
  return 'decisão (ADR) já aceita não se edita: escreva uma decisão NOVA em decisoes/ e, na antiga, só acrescente logo abaixo do título a linha `Status: superada por <nova>.md` (com o Edit). Na migração entre as bases, a ADR pode ser movida (git mv, mv), copiada (cp) ou apagada (git rm, rm), e o Edit pode acrescentar `Status: aceita` a uma ADR sem linha Status e tirar o cabeçalho "Última revisão" — o corpo nunca muda. (Vale só para a ADR que já está no último commit com `Status: aceita`; arquivo novo ou ainda não commitado edita-se livre.)'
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
  if (!todos.some(arquivoOuGlob) && !(acao === 'find' && todos.some(pasta))) return null
  if (acao === 'git rm' || acao === 'rm') return true
  if (acao === 'git add' || acao === 'git commit') return null
  if (classificar('Bash', { command: seg.linha }).classe === 'livre') return null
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

function avaliarRegrasDosRepositorios(
  ferramenta: string,
  entrada: Record<string, unknown>,
  ctx: { cwd?: string; raizesSomenteLeitura?: string[]; protegidos?: { absoluto: string; relativo: string }[]; multiRepo?: boolean; somenteLeitura?: boolean; comandosDeTeste?: readonly string[]; escritaRestrita?: { raiz: string; nome: string; pastas: string[] }[] },
  raiz: string,
  candidatos: string[],
  segmentos: Segmento[],
  tudo: string
): string | null {
  const cwd = ctx.cwd ? normalizar(ctx.cwd) : undefined
  const resolvidos = candidatos.map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)

  for (const p of ctx.protegidos ?? []) {
    const abs = normalizar(p.absoluto)
    if (resolvidos.some((r) => r === abs || dentro(r, abs)) || citaCaminho(tudo, p.relativo)) {
      return `"${p.relativo}" é arquivo PROTEGIDO deste projeto — não leia, não abra e não cite (está sem permissão de propósito); documente o que ele configura pelo uso no código, nunca pelo conteúdo`
    }
  }

  const ro = (ctx.raizesSomenteLeitura ?? []).map(normalizar)
  if (ro.length) {
    const dentroDeRo = (c: string) => ro.some((r) => dentro(c, r))
    const tocaRo = (cwd !== undefined && dentroDeRo(cwd)) || resolvidos.some(dentroDeRo)
    if (tocaRo) {
      const teste = ferramenta === 'Bash' && ehComandoDeTeste(String(entrada.command ?? ''), ctx.comandosDeTeste ?? [])
      // `git fetch` conta como leitura aqui (decisão do Jean, 2026-10-25): só atualiza as refs remotas, e é como a
      // sessão vê a branch que a equipe do Core/Ctrl-e acabou de subir. `pull`, `merge`, `checkout`, `reset`, `push`,
      // `branch -d/-m` e `tag <nome>` seguem recusados (não são leitura no risco.ts).
      if (classificar(ferramenta, entrada, { gitFetch: true }).classe !== 'livre' && !teste) {
        return 'este repositório é SÓ LEITURA neste projeto — nada de escrita, commit, push, branch ou PR nele; leia e relate'
      }
    }
    if (!ctx.somenteLeitura && ferramenta === 'Bash') {
      for (const seg of segmentos) {
        if (!/^\s*cd(\s|$)/.test(seg.linha)) continue
        const alvos = caminhosDoSegmento(seg).map((c) => resolverCandidato(c, raiz, cwd)).filter((c): c is string => !!c)
        if (alvos.some(dentroDeRo)) {
          return 'entrar com cd num repositório SÓ LEITURA numa sessão que escreve não — leia os arquivos dele pelo caminho completo'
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
  let cwdDoComando = cwd
  let candidatosDeEscrita = candidatos
  let soLeitura = false
  if (ferramenta === 'Bash') {
    candidatosDeEscrita = []
    let trechosDeEscrita = 0
    for (const seg of segmentos) {
      const alvos = caminhosDoSegmento(seg)
      if (/^\s*cd(\s|$)/.test(seg.linha)) {
        const destino = alvos.length ? resolverCandidato(alvos[alvos.length - 1], raiz, cwdDoComando) : null
        if (destino) cwdDoComando = destino
        continue
      }
      const semDescritor = seg.linha.replace(/\s\d*>&\d+/g, '')
      if (classificar('Bash', { command: semDescritor }, { gitFetch: true }).classe === 'livre') continue
      trechosDeEscrita++
      // Só o que parece caminho: absoluto, com barra ou com extensão. Subcomando, hash e nome de branch
      // (`git checkout e1d4e179e -- api/v1/x.php`) não são caminho, e contados como tal travavam todo git na raiz
      // do Ctrle (23/10). Comando sem caminho nenhum cai na regra da pasta onde roda, abaixo.
      candidatosDeEscrita.push(...alvos.filter((c) => !c.startsWith('-') && !/\s/.test(c) && (absoluto(c) || /[/\\]/.test(c) || /\.[A-Za-z0-9]{1,8}$/.test(c))))
    }
    soLeitura = trechosDeEscrita === 0
  }
  const resolvidosNoCd = candidatosDeEscrita
    .map((c) => resolverCandidato(c, raiz, cwdDoComando))
    .filter((c): c is string => !!c)
  for (const er of ctx.escritaRestrita ?? []) {
    if (soLeitura) break
    const raizRepo = normalizar(er.raiz)
    const pastas = er.pastas.map(normalizar)
    const noRepo = (c: string) => c === raizRepo || dentro(c, raizRepo)
    const nasPastas = (c: string) => pastas.some((p) => c === p || dentro(c, p))
    const tocados = resolvidosNoCd.filter(noRepo)
    const cwdNoRepo = cwdDoComando !== undefined && noRepo(cwdDoComando)
    if (!tocados.length && !cwdNoRepo) continue
    if (classificar(ferramenta, entrada, { gitFetch: true }).classe === 'livre') continue
    if (ferramenta === 'Bash' && ehComandoDeTeste(String(entrada.command ?? ''), ctx.comandosDeTeste ?? [])) continue
    const foraDaEscrita = tocados.filter((c) => !nasPastas(c))
    // Sem caminho nenhum no comando, vale a pasta onde ele roda. Um comando que só cita caminhos fora do
    // repositório (`php /home/jean/atividades/x/prova.php`) é julgado por eles: o que ele escrever no Ctrle fora
    // das pastas ainda para no `consolidar` e no pre-commit.
    const semCaminho = !resolvidosNoCd.length && cwdNoRepo && !nasPastas(cwdDoComando!)
    if (foraDaEscrita.length || semCaminho) {
      return `no repositório ${er.nome} só se escreve em ${er.pastas.map((p) => p.slice(er.raiz.length + 1).replace(/\\/g, '/') + '/').join(', ')} — o resto dele é de outra equipe; leia à vontade, escreva só ali`
    }
  }

  if (ctx.multiRepo) {
    for (const seg of segmentos) {
      if (argumentosDoGitPush(seg) && /(^|\s)-C\s/.test(seg.linha)) {
        return 'git push com -C para outro repositório — a proteção da branch vale para a pasta desta sessão; publique pela ferramenta da Arquiteta ou de dentro do repositório'
      }
    }
  }
  return null
}

/** `~/x` só é o chão quando a raiz É o home POSIX — o caso do host remoto
 * (`/home/jean`). Em host local a raiz é a pasta do projeto e o `~` do
 * usuário está FORA dela; expandir para a raiz ali seria mentira, então o
 * caminho vira sentinela e estaciona. */
function expandirTil(caminho: string, raiz: string): string {
  if (!/^~(?:[/\\]|$)/.test(caminho)) return caminho
  if (/^\/(?:home\/[^/]+|root)$/.test(raiz)) return raiz + caminho.slice(1)
  return `/~${caminho.slice(1)}`
}

function absoluto(t: string): boolean {
  return (
    /^\/(?:[^\s/]|$)/.test(t) ||
    /^~(?:[/\\]|$)/.test(t) ||
    /^[A-Za-z]:[\\/]/.test(t) ||
    t.startsWith('\\\\')
  )
}

function subidaRelativa(t: string): boolean {
  return /^\.\.[/\\]/.test(t)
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
  return texto.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ')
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
