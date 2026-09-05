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

import { classificar, PSEUDO_DISPOSITIVO } from './risco'
import { caminhosDoSegmento, tokenizar, type Segmento } from './comando'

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
 * O PISO da §5.3: nunca liberado, nem com plano aprovado, nem dentro do chão.
 *
 * Ordem importa só para a QUALIDADE do motivo — `sudo systemctl restart ssh`
 * casa com "sistema" e com "outra máquina"; queremos o primeiro.
 */
const PISO: Array<{ re: RegExp; motivo: string; escopo?: Escopo }> = [
  // --- Segredos. Primeiro da lista de propósito: `~/.ssh` casaria com a
  // regra de "age em outra máquina" e o motivo sairia errado. Estes estão
  // DENTRO de /home/jean e continuam proibidos pela regra de segredo, não
  // pela de caminho (§5.3): "o corpo é dela; as chaves não são dela para ler".
  {
    re: /(?:^|[\s"'/\\=])\.env\b|[/\\]\.ssh\b|\.credentials\.json\b|\bid_(?:rsa|dsa|ecdsa|ed25519)\b|\.pem\b|[/\\]\.netrc\b|[/\\]\.npmrc\b|[/\\]\.aws[/\\]credentials\b/i,
    motivo: 'toca segredo (.env, chave SSH ou credencial) — piso permanente'
  },

  // --- Publicação.
  {
    re: new RegExp(String.raw`\b${GIT_GLOBAIS}(?:push|svn\s+dcommit)\b`, 'i'),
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

  for (const { re, motivo, escopo } of PISO) {
    const bateu = escopo === 'comando' ? segmentos.some((seg) => re.test(seg.linha)) : re.test(tudo)
    if (bateu) return { acao: 'estacionar', motivo }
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
        motivo: `"${bruto}" sobe para fora da pasta de trabalho (${raiz})`
      }
    }
    if (!absoluto(bruto)) continue
    if (!dentro(normalizar(expandirTil(bruto, raiz)), raiz)) {
      return { acao: 'estacionar', motivo: `"${bruto}" está fora de ${raiz}` }
    }
  }

  // Ferramenta da Mikoshi (ou de MCP qualquer) que o risco.ts não nomeou:
  // continua estacionando. O raio de explosão que justifica o chão é o do
  // shell dentro da VPS; uma ferramenta MCP desconhecida pode agir em
  // qualquer lugar, e nenhuma análise de caminho cobre isso.
  if (ferramenta.startsWith('mcp__') && !ferramentaMikoshiLiberada(ferramenta, entrada)) {
    return { acao: 'estacionar', motivo: `a ferramenta ${ferramenta} não faz parte do envelope` }
  }

  const risco = classificar(ferramenta, entrada)

  // A trava do revisor vem DEPOIS do piso e do chão, não antes: o motivo mais
  // específico é o que ajuda quem lê o JSONL, e "toca segredo" explica melhor
  // que "esta sessão só lê".
  if (ctx.somenteLeitura && risco.classe !== 'livre') {
    return {
      acao: 'estacionar',
      motivo:
        'esta sessão é de REVISÃO e só lê — relate o achado com arquivo e linha em vez de consertar; quem decide o que fazer com ele é a arquiteta'
    }
  }

  // Dentro do chão. A reversibilidade deixa de decidir e vira só a dica de
  // "dá para guardar uma cópia antes?" — quando dá, a lixeira continua
  // existindo, de graça.
  if (risco.classe === 'reversivel' && risco.caminhos.length > 0) {
    return { acao: 'liberar-com-copia', caminhos: risco.caminhos }
  }
  return { acao: 'liberar' }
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
