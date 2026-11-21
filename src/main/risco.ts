/**
 * Classifica uma chamada de ferramenta pela REVERSIBILIDADE do efeito.
 *
 * Regra do Jean: o que dá para desfazer não deve interromper — basta guardar
 * o original antes. O que é permanente precisa da autorização dele.
 *
 * Princípio de projeto: falha fechada. Comando que não sabemos classificar é
 * tratado como irreversível e vira pedido de confirmação. Errar pedindo demais
 * custa um clique; errar liberando demais custa um arquivo.
 */

export type Classe =
  /** Só observa. Passa direto. */
  | { classe: 'livre' }
  /** Altera algo que sabemos copiar antes. Passa direto, com backup. */
  | { classe: 'reversivel'; caminhos: string[]; motivo: string }
  /** Permanente ou de efeito externo. Exige confirmação do Jean. */
  | { classe: 'irreversivel'; motivo: string }

const FERRAMENTAS_LIVRES = new Set([
  'Read',
  'Glob',
  'Grep',
  'WebSearch',
  'WebFetch',
  'TodoWrite',
  'ToolSearch',
  'NotebookRead'
])

/**
 * Ferramentas próprias da Mikoshi que só OBSERVAM ou mexem na memória dela.
 *
 * Lista explícita, e não um `startsWith('mcp__mikoshi__')`: enquanto todas as
 * ferramentas dela eram sentidos de leitura, o prefixo bastava — mas assim
 * que entrou o controle de mouse e teclado, a regra por prefixo passaria a
 * liberar cliques e digitação sem nenhuma confirmação. Nomear uma a uma faz
 * ferramenta nova nascer restrita, que é o comportamento certo.
 */
const FERRAMENTAS_MIKOSHI_LIVRES = new Set([
  'mcp__mikoshi__ouvir_o_pc',
  'mcp__mikoshi__ver_a_tela',
  'mcp__mikoshi__janela_ativa',
  'mcp__mikoshi__copias_de_seguranca',
  'mcp__mikoshi__restaurar_arquivo',
  'mcp__mikoshi__lembrar',
  'mcp__mikoshi__esquecer',
  'mcp__mikoshi__anotar_procedimento',
  // Abrir e agendar: reversível por natureza — fecha a janela, cancela o
  // lembrete. Ficaram de fora quando foram criadas e pediam confirmação a
  // cada uso; só apareceu quando o roteiro mediu o comportamento real.
  'mcp__mikoshi__abrir_no_navegador',
  'mcp__mikoshi__abrir_arquivo',
  'mcp__mikoshi__criar_lembrete',
  'mcp__mikoshi__listar_lembretes',
  'mcp__mikoshi__cancelar_lembrete',
  // Registro de projetos (G.7): escreve só em ~/Mikoshi/projetos/ (fora de
  // qualquer repo) e a verificação por SSH é leitura pura.
  'mcp__mikoshi__registrar_projeto',
  'mcp__mikoshi__listar_projetos',
  // Onboarding só lê o projeto (SSH/scp) e escreve em ~/Mikoshi/projetos/ —
  // nunca no próprio projeto.
  'mcp__mikoshi__onboarding_projeto',
  // historico_do_projeto/ler_atividade (G.12.2, docs/G12-MEMORIA-DO-TRABALHO.md):
  // uma ida SSH cada, sempre `cat`/`tail` de ~/atividades e ~/backlog — leitura
  // pura, mesmo argumento de consultar_ambiente. `apelido` e `slug` passam por
  // regex estrita (historicoProjeto.ts) antes de qualquer comando remoto ser
  // montado, então não há texto de modelo cru no shell.
  'mcp__mikoshi__historico_do_projeto',
  'mcp__mikoshi__ler_atividade',
  // estado_do_trabalho (G.22): sincroniza a atividade viva, `cat` do arquivo
  // da pergunta e `tmux has-session` — leitura; o único efeito é recolocar o
  // cartão da pergunta na tela quando o app estava fora de sincronia.
  'mcp__mikoshi__estado_do_trabalho',
  // Assuntos (G.19, docs/G19-ASSUNTOS.md): só escrevem em ~/Mikoshi/assuntos/ —
  // fora de qualquer repo, e o fechamento chama o Haiku para resumir, nunca um comando.
  'mcp__mikoshi__abrir_assunto',
  'mcp__mikoshi__fechar_assunto',
  'mcp__mikoshi__memoria_da_categoria',
  'mcp__mikoshi__renomear_assunto',
  'mcp__mikoshi__mover_assunto',
  // Só envia um sinal de parada — nunca escreve nem executa nada.
  'mcp__mikoshi__interromper_trabalho',
  // Escreve só em ~/Mikoshi/projetos/; a sessão remota que ela orquestra já
  // passa pelo mesmo canUseTool/risco.ts de qualquer sessão de trabalho.
  'mcp__mikoshi__discovery_projeto',
  // O CICLO DE ATIVIDADES SAIU DAQUI, e as nove entradas que ficaram no lugar
  // dele foram removidas em 2026-09-08.
  //
  // `iniciar_atividade`, `registrar_atividade`, `definir_fases`,
  // `aprovar_plano`, `marcar_fase`, `concluir_atividade`,
  // `cancelar_atividade`, `executar_fase` e `observar_projeto` eram
  // ferramentas da Mikoshi local no G.7.6. Na 8.4b (commit 507e00e) o ciclo
  // migrou para a VPS e elas viraram `mcp__arquiteta__*`, declaradas em
  // `src/main/arquiteta.ts` e liberadas pela lista `permitidas` da
  // `ponte/ponte-arquiteta.mjs` — não por este arquivo. Os nove nomes
  // continuaram aqui por dois meses liberando ferramentas que não existiam
  // mais.
  //
  // Nada quebrou, porque a entrada de uma ferramenta inexistente não é
  // consultada por ninguém. É justamente esse o problema: lista que não tem
  // quem confira só é lida quando alguém procura outra coisa. Quem achou foi
  // o `scripts/verificar-ferramentas.mjs`, na primeira vez que ele rodou —
  // ele existia desde sempre e não estava no `package.json`.

  // consultar_ambiente (Fase 3 do G.8.8a): é leitura por desenho, e dupla
  // trava igual ao observar_projeto — `comandoRemotoPermitido`/`guardaSql`
  // (src/main/ambientes.ts) recusam antes de qualquer SSH ou SQL rodar contra
  // homologação/produção, servidores COMPARTILHADOS do DKT.
  'mcp__mikoshi__consultar_ambiente',
  // Trabalhar num projeto não é livre por si: a sessão lá dentro roda o
  // MESMO classificador, e cada ação dela pede confirmação se for
  // irreversível. Pedir permissão duas vezes (para abrir e para agir) só
  // ensinaria o Jean a clicar sem ler.
  'mcp__mikoshi__trabalhar_no_projeto',
  // Entregar à arquiteta (8.4b) segue o mesmo argumento, e mais forte: a
  // sessão que ela abre na VPS passa ação por ação pelo envelope
  // (docs/G8-MIKOSHI-SERVIDOR.md §5), que é mais estrito que o cartão. E
  // responder é só levar a fala do Jean até lá — não executa nada.
  //
  // Faltavam nesta lista, e o teste de aceite da 8.4b pegou: a entrega caía
  // em "ferramenta mcp desconhecida" e era negada, então o caminho principal
  // do modo trabalho não saía do lugar. A trava por prefixo funcionou como
  // desenhada (ferramenta nova nasce restrita); o que faltou foi nomeá-las.
  'mcp__mikoshi__entregar_a_arquiteta',
  'mcp__mikoshi__responder_a_arquiteta',
  // Controle do PC: o consentimento destas é por TAREFA, dentro do próprio
  // serviço (computador.ts) — uma confirmação abre uma sessão limitada, em vez
  // de um cartão por clique, o que tornaria o recurso inutilizável. Elas não
  // são livres de verdade; quem as libera é o gate de sessão.
  'mcp__mikoshi__mover_mouse',
  'mcp__mikoshi__rolar_tela',
  'mcp__mikoshi__clicar',
  'mcp__mikoshi__digitar',
  'mcp__mikoshi__teclar',
  // A própria abertura de sessão pergunta ao Jean; classificá-la como
  // irreversível faria o app perguntar duas vezes pela mesma coisa.
  'mcp__mikoshi__controlar_o_pc',

  // A CABINE (docs/G9-CABINE.md, item 9.2 — Fase 3 do G.9): o computador
  // DELA na VPS, não o do Jean. Livres pelo MESMO argumento de
  // `mover_mouse`/`clicar`/`digitar`/`teclar` acima — mas aqui a trava não é
  // uma sessão que o Jean autoriza uma vez: é o DAEMON (`ponte/cabine.mjs`)
  // reconhecendo, a cada clique, se o alvo parece "enviar/publicar/pagar"
  // (§5) e recusando digitar segredo sozinho — e `cabine.ts` (o cliente)
  // mostra o cartão de confirmação só quando o daemon pede. Ferramenta livre
  // não quer dizer sem trava; quer dizer que a trava não é UM cartão por
  // chamada.
  'mcp__mikoshi__ver_cabine',
  'mcp__mikoshi__navegar_na_cabine',
  'mcp__mikoshi__clicar_na_cabine',
  'mcp__mikoshi__digitar_na_cabine',
  'mcp__mikoshi__teclar_na_cabine',
  'mcp__mikoshi__rolar_cabine',
  'mcp__mikoshi__ler_pagina_da_cabine',
  'mcp__mikoshi__abas_da_cabine',

  // INICIATIVA (docs/G9-CABINE.md, item 9.6 — Fase 6 do G.9): as duas
  // ferramentas nascem livres pelo mesmo motivo de `lembrar`/`esquecer`
  // acima — só escrevem no diário dela (`~/Mikoshi/iniciativas/`), nunca no
  // mundo. `anotar_iniciativa` é o registro de algo que ela já fez; pedir
  // confirmação para CONTAR o que fez (depois do fato) não protegeria nada,
  // só ensinaria o Jean a clicar sem ler. `guardar_para_a_volta` é ainda
  // mais inofensiva: só enfileira texto para ela mesma contar depois.
  'mcp__mikoshi__anotar_iniciativa',
  'mcp__mikoshi__guardar_para_a_volta',

  // Falar com o Claude Code que o Jean já tem aberto (investigação de
  // 2026-09-09, docs do relatório da tarefa): `listar_sessoes_claude_code`
  // só roda `claude agents --json` — leitura pura, mesmo argumento de
  // `listar_projetos`. `enviar_ao_claude_code` fica de propósito FORA desta
  // lista: ela entrega uma mensagem numa sessão de agente com plenos
  // poderes na máquina do Jean (lê, edita, roda comando — o que qualquer
  // sessão do Claude Code faz), e isso não tem como desfazer. Sem entrada
  // aqui, cai no padrão de `classificar` (linha abaixo: ferramenta
  // `mcp__mikoshi__` desconhecida = irreversível) e sempre pede o cartão de
  // confirmação, mostrando o texto exato — que é o comportamento certo, e
  // não um esquecimento.
  'mcp__mikoshi__listar_sessoes_claude_code',

  // buscar_no_google (2026-09-09, docs do incidente do Athletico Paranaense):
  // leitura pura, mesmo argumento de WebSearch/WebFetch em FERRAMENTAS_LIVRES
  // — consulta a serper.dev e devolve o resultado; nunca escreve nada, nem
  // aqui nem do lado de fora. Nativa (não é custom em ~/Mikoshi/ferramentas/)
  // porque é capacidade permanente da Mikoshi, não algo que ela inventou em
  // runtime — por isso mora aqui, versionada e classificada, como qualquer
  // outra ferramenta desta lista.
  'mcp__mikoshi__buscar_no_google'
])

const FERRAMENTAS_DE_ARQUIVO = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

/**
 * Os pseudo-dispositivos do POSIX: `/dev/null` e a família.
 *
 * Eles PARECEM caminho absoluto e não são lugar nenhum. `2>/dev/null` descarta
 * saída; `/dev/urandom` é uma torneira de bytes; `/dev/stdout` é o canal que já
 * está aberto. Nenhum deles guarda nada, então não há original para a lixeira
 * copiar antes nem chão do qual eles saiam.
 *
 * Achado em campo (2026-08-31, duas sessões diferentes): `2>/dev/null`
 * estacionava com o motivo *"/dev/null está fora de /home/jean"* — a lição 1 da
 * §2.1 de novo, com outra roupa. E antes disso ele já custava aqui: como o
 * `REDIRECIONA` capturava `/dev/null` como alvo, um `cat x 2>/dev/null` virava
 * `reversivel` em vez de `livre`, o que num revisor (que só pode o que é
 * `livre`) barrava o comando mesmo com o piso resolvido.
 *
 * Lista FECHADA e sem o flag `i`, de propósito: é o que separa o idioma de
 * shell do disco de verdade. `/dev/sda`, `/dev/mapper/...` e qualquer nome que
 * não esteja aqui continuam sendo caminho — e escrever neles segue no
 * `IRREVERSIVEL` abaixo. Nomes de dispositivo no Linux são minúsculos;
 * `/dev/NULL` não existe, e tratá-lo como se existisse seria abrir a exceção
 * para algo que não é o idioma.
 */
export const PSEUDO_DISPOSITIVO =
  /^\/dev\/(?:null|zero|full|random|urandom|tty|std(?:in|out|err)|fd\/\d+)$/

/**
 * Comandos que apenas leem: liberados sem cópia.
 *
 * `crontab -l` entra aqui com a forma inteira, e não como `crontab` solto: o
 * `-l` só IMPRIME a tabela, enquanto `-e`, `-r` e `crontab <arquivo>` instalam
 * ou apagam agendamento. Sem ele, um revisor — que só pode o que é `livre` —
 * ficava sem conferir o cron mesmo depois de o piso do envelope liberar
 * (visto em campo em 2026-08-31: a imprecisão do documento sobre o cron
 * sobreviveu à rodada porque ninguém conseguiu olhar).
 *
 * `curl` de GET NÃO mora aqui: tem sintaxe própria (aspas na URL, `2>&1`
 * opcional) que colide com o `\b` que fecha esta lista inteira — ver
 * `CURL_LEITURA` mais abaixo, com o achado de campo que motivou a separação.
 */
// Os `artisan` de leitura aceitam argumento (2026-10-21): `config:show <chave>`,
// `route:list --name=…`, `migrate:status --path=…`, `about --only=…`. Antes só a
// forma sem argumento era `livre`, e o `config:show` nunca passava — mas sem a
// chave ele nem roda. Que chave de config pode ser lida (segredo não) é regra do
// envelope (`configShowExpoeSegredo`), não daqui.
//
// `php -l` (2026-10-25): a regra de 22/10 só aceitava `[\w./-]+`, e o caminho com `~`, aspas, espaço ou variável de
// laço (`php -l "$f"`) caía fora; agora é qualquer caminho, um ou vários, desde que não comece com `-` (`php -l -r
// "<código>"` é execução, não checagem de sintaxe). Em que PASTA o arquivo pode estar é regra do chão do envelope
// (raiz + `leituraExtra`), não daqui: o `php -l` em si só lê.
const ARG_LEITURA = String.raw`(?:"[^"]*"|'[^']*'|[^\s|;&<>\`()]+)`
const ARQ_PHP_L = String.raw`(?:"[^"\-][^"]*"|'[^'\-][^']*'|[^\s|;&<>\`()\-][^\s|;&<>\`()]*)`
// 14/11 (ponto 5 da avaliação da semana, E6): `sed` entra sem o `-n` — sem `-i` e sem os comandos que gravam ou executam (`w`, `W`,
// `e`), ele só imprime, e quem decide isso é `ehSedLeitura`, palavra por palavra (2 bloqueios do observador na semana).
const LEITURA_PURA = new RegExp(
  String.raw`^(?:ls|dir|pwd|cd|cat|type|head|tail|find|findstr|grep|rg|wc|echo|whoami|hostname|date|which|where|tree|du|df|ps|top|env|printenv|man|help|history|stat|file|diff|sort|uniq|awk|sed|jq|cut|tr|basename|dirname|realpath|readlink|crontab\s+(?:-u\s+\S+\s+)?-l)\b`,
  'i'
)

// O `php` saiu do LEITURA_PURA (2026-10-25) por causa do `\b` que fecha aquela lista: depois de uma ASPA de fechamento,
// no fim da string, não há fronteira de palavra — o mesmo defeito que separou o `curl` (ver CURL_LEITURA) — e
// `php -l "a b.php"` nunca casava. Aqui a forma inteira fecha com `$` e não precisa do `\b`.
const PHP_LEITURA = new RegExp(
  String.raw`^php\s+(?:-v|--version|-m|--ini|-l(?:\s+${ARQ_PHP_L})+|artisan\s+(?:about(?:\s+--only=[\w,-]+)?|--version|list|env|route:list(?:\s+--[\w-]+(?:=[\w:./*-]+)?)*|config:show\s+[\w.-]+|migrate:status(?:\s+--[\w-]+(?:=[\w:./-]+)?)*))\s*$`,
  'i'
)

/**
 * Leituras de forma EXATA (2026-10-25, reavaliação das atividades da semana, item 8): comandos que só imprimem
 * identidade, versão ou um resumo de arquivo e que o `LEITURA_PURA` (prefixo + `\b`) não pode abrigar — `id.sh`,
 * `umask 077` ou `groups` colados num prefixo virariam leitura por acidente. Aqui cada forma fecha com `$`:
 *  - `id`, `groups` (com ou sem usuário), `getent group [nome]`: quem é quem, nada mais;
 *  - `umask` SEM argumento (e `umask -S`): `umask 077` MUDA a máscara da sessão e fica de fora;
 *  - `md5sum`/`sha256sum`/`cksum`/`b2sum` de arquivo: leem e imprimem o resumo (o `-c` só confere uma lista);
 *  - `<programa> --version` (e o `-v`/`-V` que cada um aceita): o ambiente de execução é a pergunta mais comum do
 *    observador antes de qualquer teste, e `node --version`/`npm --version` estacionavam.
 */
// 14/11 (E6): `command -v <nome>` (e `-V`) só diz onde o programa está — `command <prog>` sem a opção EXECUTA, e fica de fora.
const LEITURA_EXATA = new RegExp(
  String.raw`^(?:(?:id|groups)(?:\s+-[a-zA-Z]+)*(?:\s+[\w.-]+)?|umask(?:\s+-S)?|getent\s+group(?:\s+[\w.-]+)?|(?:md5sum|sha(?:1|224|256|384|512)sum|b2sum|cksum)(?:\s+${ARG_LEITURA})*|(?:node|npm|npx|pnpm|yarn|php|composer|git|docker|python3?|pip3?)\s+--version|(?:node|npm|npx|pnpm|yarn|php|docker)\s+-v|(?:python3?|composer)\s+-V|command\s+-[vV](?:\s+[\w.+-]+)+)\s*$`
)

const CMDLETS_LEITURA =
  /^(?:Get-\w+|Test-Path|Select-\w+|Where-Object|Measure-\w+|Format-\w+|Out-String|Resolve-Path|Split-Path|Join-Path|Convert(?:From|To)-\w+|Compare-Object|Write-(?:Output|Host))\b/i

/**
 * Subcomandos de git que só consultam. `git commit`, por exemplo, fica fora.
 *
 * As opções GLOBAIS (`-C <pasta>`, `--git-dir=`, `--no-pager`…) podem vir
 * antes do subcomando e não mudam o efeito — sem aceitá-las, `git -C /x log`
 * caía no "não sei desfazer" e virava confirmação (achado no primeiro teste
 * da VPS, 2026-08-30: travou a sessão os 10 min inteiros do timeout). Isso
 * importa mais no modo remoto, onde `-C <pasta>` é a forma preferida por não
 * depender do `cwd` do túnel. Só opções que apenas apontam ONDE operar entram
 * aqui — `-c <cfg>` fica de fora de propósito, porque configuração injetada
 * na linha de comando muda o que o subcomando faz (`git -c core.pager=sh log`
 * executa `sh`).
 *
 * SEM o flag `i`, e é por isso: com ele, `-C` casaria também o `-c` minúsculo
 * e a exclusão acima viraria letra morta. O custo é `Git Status` com maiúscula
 * cair em confirmação — o lado certo de errar.
 *
 * `check-ignore` entrou em 2026-09-05, e ele é o exemplo mais claro do que
 * custa uma classificação faltando. O comando só RESPONDE se um caminho está
 * ignorado — não escreve, não muda índice, não toca no `.gitignore`. Faltando
 * aqui, ele não era `livre`, e por isso o `observar_projeto` (que só executa o
 * que é `livre`) o recusava; o contrato da arquiteta contornava mandando ela
 * ler o `.gitignore` e o `.git/info/exclude` com `cat` — uma cicatriz do
 * classificador escrita no método, entre parênteses, como se fosse natural.
 * Qualquer argumento serve: o pior que `check-ignore` faz é imprimir "sim".
 */
//
// `branch`, `remote` e `tag` SAÍRAM daqui (2026-10-25) e viraram `ehGitListagem`, mais abaixo: o regex deixava `git
// branch -d x`, `git branch nova`, `git remote add …` e `git remote set-url …` passarem como "só consulta" — numa
// sessão só de leitura, e num repositório SÓ LEITURA, isso era escrita liberada. Entraram `grep` e `ls-tree`
// (a reavaliação da semana os listou como leitura barrada).
// 14/11 (ponto 5 da avaliação da semana, E5): `git worktree list` só lista (7 bloqueios do revisor e do observador na semana);
// `add`, `remove`, `prune`, `move` e `lock` continuam fora.
const GIT_LEITURA =
  /^git\s+(?:(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|--git-dir=\S+|--work-tree=\S+|--no-pager|--no-replace-objects|-P)\s+)*(?:status|log|diff|show|rev-parse|describe|blame|ls-files|ls-tree|ls-remote|grep|shortlog|check-ignore|config\s+(?:--(?:local|global|system|worktree)\s+)*(?:--get\b|--list\b|-l\b|[A-Za-z][\w.-]*\s*$)|count-objects|merge-base|rev-list|cat-file|worktree\s+list)\b/

/**
 * O que faz um `git` de consulta ESCREVER ou EXECUTAR: `--output=<arquivo>` (diff/log gravam o resultado no arquivo) e
 * o `-O<pager>`/`--open-files-in-pager` do `git grep` (roda o comando que vier). Sem isto, `git diff --output=x`
 * passava por consulta.
 */
const GIT_LEITURA_COM_EFEITO = /\s(?:--output(?:=|\s)|-O|--open-files-in-pager|--batch-command|--textconv|--filters)/

/**
 * `git cat-file` entrou em GIT_LEITURA (20/11): `-t`, `-s`, `-e`, `-p`, `<tipo> <objeto>`, `--batch` e `--batch-check` só IMPRIMEM o objeto — nenhuma
 * forma grava (quem cria objeto é `hash-object -w`, `mktree`…, que seguem fora). Casos reais barrados: `git cat-file -t <sha>` e
 * `git cat-file blob <sha> | md5sum`, para provar que o arquivo do commit é o do disco. Ficam de fora, em GIT_LEITURA_COM_EFEITO,
 * `--batch-command` (aceita comandos pela entrada, a superfície que ninguém conferiu) e `--textconv`/`--filters` (rodam programa
 * configurado no repositório): na dúvida, barra.
 */

/**
 * Comando sem efeito nenhum: `true`, `false` e `:` (o `true` no fim de `(a | grep -c x; true)` é para o subshell sair com 0 sem
 * esconder o resto). Forma EXATA, ancorada nas duas pontas: `true.sh`, `true x` ou `:foo` não casam — um script com esse nome roda.
 */
const SEM_EFEITO = /^(?:true|false|:)$/

/**
 * Abrir um endereço no navegador — `start "https://..."` ou
 * `start chrome "https://..."`.
 *
 * Fechar a aba desfaz: pelo critério de reversibilidade, não deveria
 * interromper o Jean (na prática interrompia, e ele teve que clicar
 * "Permitir" só para abrir o YouTube). Deliberadamente estreito: só `start`
 * ou `Start-Process`, só com um endereço http(s), e no máximo um nome de
 * navegador conhecido antes dele. `start qualquer-coisa.exe` continua
 * pedindo confirmação, porque aí é execução de programa arbitrário.
 */
const ABRE_URL_NO_NAVEGADOR =
  /^(?:start|Start-Process)\s+(?:""\s+)?(?:(?:chrome|msedge|firefox|brave|opera|iexplore|explorer)\s+)?["']?https?:\/\/[^\s"';|&]+["']?\s*$/i

/**
 * `curl` de GET: só observa uma URL, mesmo argumento já usado para liberar
 * `WebFetch`/`WebSearch` de cara (nem passam pelo classificador). Regex
 * PRÓPRIA, fora de `LEITURA_PURA`, por dois motivos:
 *
 * 1. Sintaxe: a URL pode vir entre aspas (comum, porque a query tem `?` e
 *    `&`, que o shell interpretaria sem elas) e pode ter um `2>&1` no fim.
 * 2. O `\b` que fecha `LEITURA_PURA` quebra bem no meio dessa sintaxe: uma
 *    aspa de fechamento é não-palavra, e não-palavra seguida do fim da
 *    string NÃO é fronteira de palavra — então `curl -sIL "https://x"`, sem
 *    nada depois da aspa, reprovava o `\b` mesmo com o resto do casamento
 *    certo.
 *
 * Achado em campo em 2026-09-09: o Jean pediu por voz "me fala sobre a
 * escalação da seleção brasileira", a Mikoshi tentou `curl -s
 * "https://www.google.com/search?q=..." 2>&1 | head -20`, e o classificador
 * devolveu "não consigo garantir que dê para desfazer este comando" para uma
 * consulta só de leitura — o `$` de então exigia URL sem aspas e nada depois
 * dela. Escrevendo o teste de regressão (`scripts/testar-risco.mjs`) apareceu
 * o segundo problema, do `\b`: o caso real passava porque o `2>&1` termina em
 * dígito (fronteira por acaso), mas `curl -sIL "https://x"` sozinho não.
 *
 * `-d`/`-X POST`/`--upload-file` etc. continuam fora: são pegos antes, na
 * lista `IRREVERSIVEL`.
 *
 * `-o /dev/null` e `-w <formato>` (21/10, 0.1d da REIN: `curl -s -o /dev/null -w "%{http_code}" <url>` é a forma de
 * conferir o status sem baixar o corpo; liberado em 22/10) entram só nessa forma: `-o` para QUALQUER outro arquivo
 * continua escrita. O formato do `-w` tem duas saídas que o tornam mais que texto (25/10): `@arquivo` LÊ o formato de um
 * arquivo (`-w "@.env"` imprimia o segredo sem o piso ver o nome) e `%output{arquivo}` ESCREVE num arquivo — nenhum dos
 * dois entra.
 */
//
// Opções de TEMPO e de CABEÇALHO de resposta (26/10, atividades da REIN): o observador de ambiente foi recusado em
// `curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 <url>` e em `curl -i -s --max-time 10 <url>` — só o
// `--max-time` era desconhecido, e `curl -sI <url>` passava. Entram `--max-time`/`-m` e `--connect-timeout` (só um
// número depois), `-i`/`--include` (imprime os cabeçalhos junto do corpo), `-L`/`--location` e `-s`/`-S` por extenso.
// NÃO entram, de propósito: `-k` (desliga a verificação do certificado — não escreve, mas confiar numa conexão sem
// certificado é decisão do Jean) e `-H` (cabeçalho livre: `-H "Authorization: Bearer …"` mandaria credencial para fora, e
// separar o de autenticação do inofensivo é adivinhar — na dúvida, fora). Continuam escrita `-o <arquivo>`, `-O`,
// `-T`, `-d`/`--data*`, `-X <método que escreve>`, `-F` e `-w @arquivo`/`%output{}`.
//
// SEM o flag `i` (26/10): com ele o `-o` casava também o `-O` maiúsculo — `curl -O /dev/null https://x/f.sh` (o `-O`
// grava `f.sh` na pasta atual e o `/dev/null` vira "outra URL") passava por leitura. Só o nome do programa e o esquema
// da URL ignoram a caixa, escritos à mão abaixo.
const CURL_LEITURA = new RegExp(
  String.raw`^[cC][uU][rR][lL](?:\s+-[sSiIL]+|\s+--(?:silent|show-error|include|location|head)|\s+(?:-m|--max-time|--connect-timeout)\s+\d+(?:\.\d+)?|\s+(?:-o|--output)\s+/dev/null|\s+(?:-w|--write-out)\s+(?:"(?!@)(?:(?!%output)[^"])*"|'(?!@)(?:(?!%output)[^'])*'))*\s+["']?[hH][tT][tT][pP][sS]?://[^\s"']+["']?\s*(?:2>&1)?$`
)

/**
 * `curl` que só devolve o STATUS de uma URL — a forma de conferir que um arquivo de segredo NÃO está exposto sem lê-lo
 * (26/10, REIN: "o `.env` do site responde 404?" não tinha como ser conferido, porque `curl -s -o /dev/null -w
 * '%{http_code}' https://…/.env` batia no piso de segredo só por CITAR o nome). O corpo vai para `/dev/null` e o `-w`
 * imprime apenas `%{http_code}`/`%{size_download}`: nada do conteúdo chega a quem pediu.
 *
 * É estreito de propósito, palavra por palavra, e devolve false na dúvida:
 *  - recebe as PALAVRAS do trecho (nome + argumentos, aspas já tiradas — `Segmento` de comando.ts): o formato do `-w`
 *    pode ter espaço, e juntar tudo numa linha perderia onde ele acaba. O alvo é UMA URL http(s) (caminho local não
 *    conta), na última posição; redirecionamento (`2>&1`) quem chama confere;
 *  - TEM `-o /dev/null` E `-w '<formato>'`; o formato só pode ter `%{http_code}` e `%{size_download}` (nenhum outro `%`,
 *    nem `@arquivo`) mais texto solto sem `%`;
 *  - as demais opções são só silêncio/redirecionamento/tempo (`-s`, `-S`, `-L`, `--max-time N`…). Qualquer outra — `-v`,
 *    `-i`/`-I`/`--head`, `-D`, `--trace*`, `-H`, `-k`, um segundo `-o` — recusa, porque devolveria cabeçalho, rastro ou
 *    conteúdo.
 * `curl -s https://…/.env` (sem `-o /dev/null`) NÃO passa: foi o caso de 26/10 e continua recusado.
 */
export function ehCurlSoStatusDeUrl(p: string[]): boolean {
  if (p.length < 6 || p[0] !== 'curl') return false
  if (!/^https?:\/\/\S+$/i.test(p[p.length - 1]!)) return false
  let nulo = false
  let formato = false
  const meio = p.slice(1, -1)
  for (let i = 0; i < meio.length; i++) {
    const a = meio[i]!
    if (/^-[sSL]+$/.test(a) || a === '--silent' || a === '--show-error' || a === '--location') continue
    if (a === '-m' || a === '--max-time' || a === '--connect-timeout') {
      if (!/^\d+(?:\.\d+)?$/.test(meio[++i] ?? '')) return false
      continue
    }
    if (a === '-o' || a === '--output') {
      if (nulo || meio[++i] !== '/dev/null') return false
      nulo = true
      continue
    }
    if (a === '-w' || a === '--write-out') {
      if (formato) return false
      const f = meio[++i]
      if (f === undefined || f.startsWith('@')) return false
      // Tirados os dois campos permitidos, não pode sobrar nenhum `%` (`%{url_effective}`, `%header{}`, `%output{}`…).
      if (/%/.test(f.replace(/%\{(?:http_code|size_download)\}/g, ''))) return false
      formato = true
      continue
    }
    return false
  }
  return nulo && formato
}

/**
 * Programas que só ABREM uma janela para ver/editar algo.
 *
 * Abrir o Bloco de Notas com um arquivo é reversível — fecha a janela e
 * acabou —, então não faz sentido interromper o Jean para confirmar (decisão
 * dele, 2026-08-22). A lista é de nomes conhecidos, não de "qualquer
 * executável": `algumprograma.exe` continua pedindo confirmação, porque aí é
 * execução de programa arbitrário.
 *
 * Atenção ao efeito colateral: chamados assim pelo shell, esses programas só
 * retornam quando a janela FECHA, o que trava o turno da Mikoshi. Por isso
 * `tornarNaoBloqueante` reescreve o comando antes de executar, e o prompt
 * manda usar `abrir_arquivo` em vez do shell.
 */
const PROGRAMAS_GRAFICOS =
  /^(?:notepad|notepad\+\+|wordpad|write|mspaint|calc|explorer|chrome|msedge|firefox|brave|opera|code|excel|winword|powerpnt|acrobat|vlc|mpc-hc)(?:\.exe)?\s/i

/**
 * Reescreve um comando que abre programa gráfico para não bloquear o turno.
 *
 * `notepad "a.txt"` vira `start "" notepad "a.txt"`: o `start` devolve o
 * controle na hora, em vez de esperar a janela fechar. O primeiro `""` é o
 * título da janela — sem ele, o `start` trataria o caminho entre aspas como
 * título e não abriria nada.
 *
 * Devolve null quando não há nada a reescrever.
 */
export function tornarNaoBloqueante(comando: string): string | null {
  const limpo = comando.trim()
  if (!PROGRAMAS_GRAFICOS.test(limpo)) return null
  // Só reescreve comando simples: com pipe/encadeamento, mexer no texto
  // poderia mudar o sentido do resto.
  if (/[|;&]|&&/.test(limpo)) return null
  return `start "" ${limpo}`
}

/**
 * PowerShell chama métodos estáticos do .NET com `[Tipo]::Metodo(...)` — ex.:
 * `[Environment]::GetFolderPath('Desktop')` para achar a área de trabalho
 * real (pode estar redirecionada pelo OneDrive). Sem isto, toda consulta
 * assim caía em "não sei avaliar" e virava confirmação por nada.
 *
 * Allow-list por verbo, não por tipo: [Environment]::SetEnvironmentVariable
 * e [System.IO.File]::Delete/WriteAllText usam o MESMO `[Tipo]::` mas
 * mutam — por isso só o prefixo (Get/Read/Exists/Test/Is/Combine/Parse/
 * ToString) entra aqui; Set/Write/Delete/Create/Move/Copy/Remove/Start
 * ficam de fora e continuam pedindo confirmação.
 */
const CHAMADA_ESTATICA_LEITURA =
  /^\[[\w.]+\]::(?:Get|Read|Exists|Test|Is|TryParse|Parse|Combine|ToString)\w*\s*\(/i

/**
 * Efeitos que nenhuma cópia local desfaz: saem da máquina, mexem no sistema
 * ou destroem em escala. Precisam do Jean.
 */
const IRREVERSIVEL: Array<{ re: RegExp; motivo: string }> = [
  // `git push` continua IRREVERSÍVEL aqui, sem condição — revisado em
  // G8.8.8b (2026-09-08) e mantido de propósito. Esta lista alimenta o
  // cartão de confirmação do caminho LOCAL (Windows do Jean, sessão avulsa):
  // ele decide na hora, então "pergunte sempre" continua certo — a exceção
  // que a G8.8.8b abriu é só no `envelope.ts`, para a sessão REMOTA e
  // autônoma da VPS, que não tem ninguém para perguntar (docs/G8-MIKOSHI-
  // SERVIDOR.md §5.7). As duas regras respondem perguntas diferentes: aqui é
  // "isto precisa do clique dele?" (sim, sempre, no Windows); lá é "isto está
  // dentro do que esta atividade pode fazer sozinha?" (às vezes, e agora
  // depende do destino).
  { re: /\bgit\s+push\b/i, motivo: 'publica commits num repositório remoto' },
  { re: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f)/i, motivo: 'descarta alterações sem cópia' },
  // Quinta atividade da REIN (30/10): a guarda barrou `reset --hard` no servidor, e o techlead tentou em seguida `git checkout -- .`
  // e `git stash push -u` — o mesmo efeito (a árvore volta sem cópia conferida; o stash some num `drop`). O Jean pediu que os dois
  // fossem barrados como o reset. `git checkout <branch>` e `git stash list/show` não casam: só o que descarta a árvore.
  { re: /\bgit\s+(?:checkout|restore)\s+(?:--\s+)?(?:\.|\*|:\/)(?:\s|$)/i, motivo: 'descarta as alterações da árvore sem cópia' },
  { re: /\bgit\s+restore\s+(?:--worktree|--staged|-W|-S)\b/i, motivo: 'descarta as alterações da árvore sem cópia' },
  { re: /\bgit\s+stash\b(?!\s+(?:list|show)\b)/i, motivo: 'tira as alterações da árvore (stash) — some num drop, sem cópia conferida' },
  { re: /\bnpm\s+(?:publish|unpublish)\b/i, motivo: 'publica pacote' },
  {
    re: /\b(?:npm|pnpm|yarn|pip|winget|choco|scoop)\s+(?:install|add|uninstall|remove)\b/i,
    motivo: 'instala ou remove programas'
  },
  {
    re: /\b(?:Install|Uninstall|Update)-(?:Package|Module|WindowsFeature)\b/i,
    motivo: 'mexe em programas do sistema'
  },
  {
    re: /\breg(?:\.exe)?\s+(?:add|delete|import)\b|\bSet-ItemProperty\b.*HK(?:LM|CU)|New-ItemProperty\b.*HK/i,
    motivo: 'altera o registro do Windows'
  },
  {
    re: /\b(?:Stop|Start|Restart|Set)-Service\b|\bsc(?:\.exe)?\s+(?:config|delete|stop|start)\b/i,
    motivo: 'mexe em serviços do Windows'
  },
  {
    re: /\b(?:shutdown|Restart-Computer|Stop-Computer|logoff)\b/i,
    motivo: 'desliga ou reinicia o computador'
  },
  // (?!-\w) exclui os cmdlets Format-Table/Format-List/Format-Wide/Format-Custom
  // do PowerShell — só exibem, não formatam disco. Achado testando a 7.8.5
  // (2026-08-26): "Get-ChildItem | Format-Table" pedia confirmação como se
  // fosse `format C:`. E (?<![-\w]) com (?!=) exclui a OPÇÃO `--format=…`
  // (`git log --format=%h`, `docker ps --format`): o observador da Arquiteta
  // teve 8 leituras recusadas por isso em 2026-10-19, todas `git log`.
  { re: /(?<![-\w])format(?!-\w)\b(?!=)|\bdiskpart\b|\bmkfs\b/i, motivo: 'formata disco' },
  { re: /\bClear-RecycleBin\b/i, motivo: 'esvazia a lixeira do Windows' },
  {
    re: /\b(?:Invoke-WebRequest|Invoke-RestMethod|curl|wget)\b[^|]*-(?:Method|X)\s*(?:POST|PUT|PATCH|DELETE)/i,
    motivo: 'envia dados para fora'
  },
  {
    re: /\bcurl\b[^|]*(?:-d|--data|-F|--form|-T|--upload-file)\b/i,
    motivo: 'envia dados para fora'
  },
  { re: /\bSend-(?:MailMessage|SmtpMail)\b/i, motivo: 'envia e-mail' },
  { re: /\b(?:ssh|scp|rsync)\b/i, motivo: 'age em outra máquina' },
  { re: /\bdocker\s+(?:push|rm|rmi|system\s+prune)\b/i, motivo: 'apaga ou publica imagens' },
  {
    re: /\b(?:Set-ExecutionPolicy|icacls|takeown|net\s+user|net\s+localgroup)\b/i,
    motivo: 'altera segurança do sistema'
  },
  { re: /\b(?:schtasks|Register-ScheduledTask)\b/i, motivo: 'cria tarefa agendada' },
  { re: />\s*(?:\/dev\/sd|\\\\\.\\PhysicalDrive)/i, motivo: 'escreve direto no disco' },

  // --- O cofre de acessos (G.22) e o ambiente de processo. Mesmo motivo e
  // mesmas formas do bloco equivalente em `envelope.ts` (o piso da sessão
  // remota) — este arquivo é também o classificador que `observar_projeto`
  // (arquiteta.ts) chama DIRETO, sem passar pelo envelope, então a mesma
  // trava precisa existir aqui de novo, ou `observar_projeto` conseguiria
  // `cat ~/acessos/...` classificando como leitura pura.
  {
    re: /(?:~|\$HOME|\/home\/[^\s"'/\\]+)[\\/]acessos(?=[\\/]|["'\s;|&)]|$)/i,
    motivo: 'toca o cofre de acessos (tokens de conta)'
  },
  {
    re: /\/proc\/(?:\d+|\*|self)\/environ\b/i,
    motivo: 'lê o ambiente de outro processo (pode expor os tokens do cofre de acessos)'
  },
  { re: /\bdocker\s+inspect\b/i, motivo: 'lê o ambiente de um contêiner inteiro (docker inspect)' },
  {
    re: /\bdocker\s+exec\b[\s\S]*\b(?:env|printenv)\b/i,
    motivo: 'lê o ambiente de dentro de um contêiner (docker exec ... env)'
  }
]

/**
 * `ps` com opção de AMBIENTE — mesma regra e mesma ambiguidade do
 * `psExpoeAmbiente` em `envelope.ts` (ver o comentário lá para o raciocínio
 * completo): a letra `e` do estilo BSD, SEM hífen na frente do grupo de
 * opções (`aux` → `auxe`, `eww`, o `e` sozinho), ou a palavra `environ` num
 * argumento (`-o pid,environ`). O `-e` do estilo GNU/UNIX (`ps -ef`, `ps -e`)
 * continua liberado — é "todos os processos", não ambiente.
 *
 * Este arquivo não tokeniza a linha como `comando.ts` faz para o envelope —
 * por isso a separação de trechos aqui é mais simples (`;`, `&`, quebra de
 * linha), o suficiente para achar onde um `ps` começa e onde o trecho dele
 * termina, sem reimplementar o tokenizador inteiro só para isto.
 */
// PENDENCIAS-V3 1.27 (BB, prova da P2b, 29/10): a forma antiga olhava TUDO depois do `ps`, inclusive os estágios seguintes do
// pipe — `ps -eo pid,lstart,cmd | grep php-fpm` e `ps -o pid,lstart,cmd -C php-fpm8.5 | head -5` caíam por causa do `grep` e do
// `head` (palavras com "e"), e o techlead não pôde medir o reload do php-fpm. Agora só o estágio do `ps` conta, e nele: o
// `environ` em qualquer argumento (`-o environ`, `-o pid,environ`) ou a opção BSD solta com "e" no PRIMEIRO argumento
// (`ps e`, `ps eww`, `ps auxe`). `-e`/`-eo` (todos os processos), `-C`, `aux` e `-o pid,lstart,cmd` são leitura.
function psComOpcaoDeAmbiente(comando: string): boolean {
  for (const trecho of comando.split(/[;&\n]+/)) {
    for (const estagio of trecho.split('|')) {
      const m = estagio.trim().match(/^ps\b(.*)$/i)
      if (!m) continue
      const args = m[1].split(/\s+/).filter(Boolean)
      if (args.some((arg) => /environ/i.test(arg))) return true
      // Opção BSD solta com "e" (`e`, `eww`, `auxe`): palavra só de letras que não é o VALOR da opção anterior
      // (`-C php-fpm8.5`, `-o user`, `-u jean`, `-p 12`) — assim `ps -C node` e `ps -o user` seguem leitura.
      const recebeValor = /^-(?:C|p|u|U|g|G|t|s|q|o|O|-pid|-ppid|-user|-group|-tty|-sid|-format|-sort|-cols|-rows|-width|-lines|-quick-pid)$/
      for (let i = 0; i < args.length; i++) {
        const arg = args[i]!
        if (!/^[a-zA-Z]+$/.test(arg) || !arg.includes('e')) continue
        if (i > 0 && recebeValor.test(args[i - 1]!)) continue
        return true
      }
    }
  }
  return false
}

/**
 * PENDENCIAS-V3 1.27 (BB): `LC_ALL=C find … | sort | xargs md5sum` era "irreversível" só pelo prefixo `LC_ALL=C` — a mesma linha
 * com `env LC_ALL=C sort` passava. Atribuições de ambiente na frente de um comando (`NOME=valor cmd …`) não mudam o que o
 * comando é: saem antes de classificar o trecho como leitura. Só prefixo seguido de comando; `a=b` sozinho não é leitura.
 */
const PREFIXO_DE_AMBIENTE = /^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s"']*)\s+)+(?=\S)/

/**
 * 14/11 (ponto 5 da avaliação da semana, E2): as variáveis que mudam QUEM é executado ou O QUE o shell e os programas carregam —
 * `PATH=/x:$PATH ls` roda o `ls` que estiver em /x, `LD_PRELOAD=/x/y.so cat a` injeta código no `cat`, `IFS` muda como o shell
 * corta as palavras, `HOME`/`CDPATH` mudam para onde `~` e `cd` levam, `GIT_*` (`GIT_EXTERNAL_DIFF`, `GIT_SSH_COMMAND`,
 * `GIT_CONFIG_PARAMETERS`…) executam comando no git, `BASH_ENV`/`ENV`/`PROMPT_COMMAND`/`PS4` executam no shell, e os `*OPT*`/`*PATH`
 * dos interpretadores carregam código. Atribuí-las nunca é leitura — nem sozinha (`PATH=/x`), nem na frente de um comando de leitura
 * (até aqui o prefixo saía sem olhar o nome, e `PATH=/x:$PATH ls` passava como `ls`). Exceção: `GIT_PAGER`/`PAGER` vazios ou `cat`,
 * que só DESLIGAM o paginador (a forma que o techlead usa: `GIT_PAGER=cat git log`).
 */
const NOME_PERIGOSO =
  /^(?:PATH|LD_\w*|DYLD_\w*|IFS|HOME|CDPATH|GIT_\w*|BASH_ENV|BASH_\w*|ENV|PROMPT_COMMAND|PS4|SHELLOPTS|BASHOPTS|SHELL|NODE_OPTIONS|NODE_PATH|PYTHON\w*|PERL5\w*|PERLLIB|RUBYOPT|RUBYLIB|PAGER|MANPAGER|LESSOPEN|LESSCLOSE|EDITOR|VISUAL)$/
const PAGINADOR_DESLIGADO = /^(?:GIT_)?PAGER=(?:cat|""|'')?$/

function atribuicaoPerigosa(atribuicao: string): boolean {
  const nome = atribuicao.slice(0, atribuicao.indexOf('='))
  return NOME_PERIGOSO.test(nome) && !PAGINADOR_DESLIGADO.test(atribuicao)
}

/** O trecho sem as atribuições do prefixo (`LC_ALL=C sort`), ou `null` quando alguma delas é de nome perigoso (E2). */
function semPrefixoDeAmbiente(trecho: string): string | null {
  const prefixo = PREFIXO_DE_AMBIENTE.exec(trecho)?.[0] ?? ''
  if (prefixo && (palavrasDeShell(prefixo) ?? []).some(atribuicaoPerigosa)) return null
  return trecho.slice(prefixo.length)
}

/**
 * 14/11 (E2): o trecho é SÓ atribuição (`F=api/v1/x.php`, `N=3 M='a b'`, `R=$(git rev-parse --show-toplevel)`)? Numa sessão só
 * de leitura isso é leitura: nada sai do shell. Vale quando todo valor é literal, ou referência a variável, ou substituição de
 * comando que é leitura — e nenhum nome é perigoso (`NOME_PERIGOSO`). `null` quando o trecho tem um comando.
 */
function atribuicaoSoltaSoLeitura(t: string, opcoes: OpcoesRisco): boolean | null {
  const palavras: string[] = []
  let i = 0
  while (i < t.length) {
    const m = /^[A-Za-z_]\w*\+?=/.exec(t.slice(i))
    if (!m) return null
    let j = i + m[0].length
    let aspa: string | null = null
    let nivel = 0
    for (; j < t.length; j++) {
      const c = t[j]!
      if (aspa) {
        if (c === '\\' && aspa === '"') j++
        else if (c === aspa) aspa = null
        continue
      }
      if (c === '\\') {
        j++
        continue
      }
      if (c === "'" || c === '"') aspa = c
      else if (c === '(') nivel++
      else if (c === ')') nivel--
      else if (nivel === 0 && /\s/.test(c)) break
      else if (nivel === 0 && /[;&|<>`]/.test(c)) return null
    }
    if (aspa || nivel !== 0) return null
    palavras.push(t.slice(i, j))
    i = j
    while (i < t.length && /\s/.test(t[i]!)) i++
  }
  if (!palavras.length) return null
  return palavras.every((p) => !atribuicaoPerigosa(p.replace('+=', '=')) && substituicoesSaoLeitura(p.slice(p.indexOf('=') + 1), opcoes))
}

/** Apagar/mover arquivos: reversível SE conseguirmos identificar os alvos. */
// O `(?<![\w-])` é o que impede uma OPÇÃO de virar comando (2026-10-24, o observador): em
// `grep -rni "a\|b" <pasta>` o `-rni` casava `\brni\b` (alias de Rename-Item), e o `-ri` de
// `grep -ri` casava `ri` (alias de Remove-Item) — a leitura saía como "apaga, move ou sobrescreve".
// Comando de verdade não vem colado a um hífen simples; o `--rm` do `docker run --rm` (hífen duplo)
// segue casando como antes, para não mudar a classe dos comandos de docker já decididos.
const APAGA_OU_MOVE =
  /(?<!\w)(?<!(?<!-)-)(?:rm|del|erase|unlink|Remove-Item|ri|rd|rmdir|mv|move|Move-Item|mi|Rename-Item|rni)\b/i

/**
 * Alvos perigosos demais para tratar como reversível.
 *
 * São dois testes porque a âncora difere: raiz de disco só conta como alvo
 * quando é o token inteiro, enquanto uma pasta de sistema conta em qualquer
 * posição — `C:\Windows` não tem espaço antes de `\Windows`.
 */
const ALVO_RAIZ = /(?:^|\s)(?:[a-z]:[\\/]?(?=\s|$)|[\\/](?=\s|$)|~[\\/]?(?=\s|$)|\*(?=\s|$))/i

const ALVO_SISTEMA =
  /(?:[\\/]|^|\s)(?:Windows|Program Files(?:\s*\(x86\))?|System32|ProgramData|AppData[\\/]Roaming[\\/]Microsoft|etc|usr|bin|sbin|boot|var[\\/]log)(?:[\\/]|\s|$)|\$env:(?:SystemRoot|windir|ProgramFiles|ProgramData)|%(?:SystemRoot|windir|ProgramFiles)%/i

/** Redirecionamento que sobrescreve arquivo: reversível se soubermos o alvo. */
const REDIRECIONA = />\s*(?!>)\s*["']?([^\s"'|;&]+)/

/**
 * Opções de contexto da classificação. Hoje uma só: `gitFetch`.
 *
 * `git fetch` só atualiza as refs REMOTAS (`refs/remotes/*`) e os objetos do próprio `.git` — não mexe em árvore de
 * trabalho, em branch local nem em commit. Nos repositórios que a Mikoshi só LÊ (o Core, e o Ctrl-e onde só se
 * escreve em `api/v1`) a sessão precisa dele para ver a branch que a equipe acabou de subir (decisão do Jean,
 * 2026-10-25), e esse é o único contexto em que o envelope liga a opção. Fora dali `git fetch` segue como sempre foi:
 * não é consulta.
 */
export type OpcoesRisco = { gitFetch?: boolean }

export function classificar(
  ferramenta: string,
  entrada: Record<string, unknown>,
  opcoes: OpcoesRisco = {}
): Classe {
  if (FERRAMENTAS_MIKOSHI_LIVRES.has(ferramenta)) return { classe: 'livre' }
  if (FERRAMENTAS_LIVRES.has(ferramenta)) return { classe: 'livre' }
  // Ferramenta da Mikoshi que não está na lista (inclusive as que ela mesma
  // criar): trata como irreversível até ser nomeada de propósito.
  if (ferramenta.startsWith('mcp__')) {
    return { classe: 'irreversivel', motivo: `ferramenta ${ferramenta} ainda não foi liberada` }
  }

  if (FERRAMENTAS_DE_ARQUIVO.has(ferramenta)) {
    const caminho = typeof entrada.file_path === 'string' ? entrada.file_path : null
    const notebook = typeof entrada.notebook_path === 'string' ? entrada.notebook_path : null
    const alvo = caminho ?? notebook
    if (!alvo) return { classe: 'irreversivel', motivo: 'não identifiquei o arquivo alvo' }
    return {
      classe: 'reversivel',
      caminhos: [alvo],
      motivo: ferramenta === 'Write' ? 'escreve um arquivo' : 'edita um arquivo'
    }
  }

  const comando =
    typeof entrada.command === 'string'
      ? entrada.command
      : typeof entrada.script === 'string'
        ? entrada.script
        : null

  if (comando !== null) return classificarComando(comando, opcoes)

  return { classe: 'irreversivel', motivo: `não sei avaliar a ferramenta ${ferramenta}` }
}

/**
 * 21/11: os programas que só leem ou imprimem texto (o conjunto fechado em que a palavra entre aspas é dado, não comando). Conjunto NOVO (não havia um de nomes: o `LEITURA_PURA` é regex): o
 * `ehLeitura` já julga cada trecho adiante; aqui só se decide se o texto entre aspas pode ser mascarado para a regra do formatar.
 */
const PROGRAMAS_DE_TEXTO = new Set(['awk', 'gawk', 'mawk', 'grep', 'egrep', 'fgrep', 'rg', 'echo', 'printf', 'cat', 'head', 'tail', 'sort', 'uniq', 'wc', 'cut', 'tr', 'ls', 'test', '[', 'read', 'true', 'false', ':', 'cd', 'git', 'done', 'fi'])
/** `git` só entra com subcomando de leitura desta lista (o `-c alias.x=!…` e o `core.pager` executam o texto entre aspas). */
const GIT_DE_TEXTO = new Set(['ls-files', 'log', 'show', 'diff', 'status', 'grep', 'rev-parse', 'cat-file', 'branch', 'rev-list', 'merge-base'])
function gitSoDeTexto(palavras: string[], trecho: string): boolean {
  if (trecho.includes('!')) return false
  let k = 1
  for (; k < palavras.length; k++) {
    const a = palavras[k]!
    if (a === '-C') k++
    else if (a === '--no-pager' || a === '-P' || a === '--no-optional-locks') continue
    else break
  }
  return GIT_DE_TEXTO.has(palavras[k] ?? '')
}
function soProgramasDeTexto(comando: string): boolean {
  // `2>&1` e `&>` não são separadores; o `&` sozinho (segundo plano) é.
  const neutro = comando.replace(/(\d*)>&(\d*|-)/g, '$1>_').replace(/&>/g, '>_')
  const trechos = dividirForaDeAspas(neutro, ['&&', '||', ';', '\n', '|', '&']).map((t) => t.trim()).filter(Boolean)
  if (!trechos.length) return false
  for (const trecho of trechos) {
    let t = trecho
    for (let n = 0; n < 4; n++) t = t.replace(/^(?:do|then|else|elif|if|while|until|!)\s+/, '')
    if (/^for\s+\w+\s+in\b/.test(t)) continue
    const palavras = palavrasDeShell(t)
    if (!palavras) return false
    // prefixo `X=1 cmd`: vale o comando depois das atribuições (uma atribuição sozinha não roda nada)
    let i = 0
    while (i < palavras.length && /^[A-Za-z_]\w*=/.test(palavras[i]!)) i++
    if (i >= palavras.length) continue
    const programa = palavras[i]!
    if (!PROGRAMAS_DE_TEXTO.has(programa)) return false
    // O que EXECUTA o texto entre aspas fica de fora: `awk` com `system`, pipe dentro do programa (`print | "cmd"`, `"cmd" | getline`, `|&`) ou
    // `-f`; `sed` nem entra no conjunto (`1e cmd` e a flag `e` do `s` executam); `git` só com subcomando de leitura e sem `-c`/`!`.
    if (/^(?:g|m)?awk$/.test(programa) && /\||\bsystem\b|(?:^|\s)-f\b|--file/.test(t)) return false
    if (programa === 'git' && !gitSoDeTexto(palavras.slice(i), t)) return false
  }
  return true
}

function classificarComando(comando: string, opcoes: OpcoesRisco = {}): Classe {
  const limpo = comando.trim()
  if (!limpo) return { classe: 'irreversivel', motivo: 'comando vazio' }

  // Sempre checar o irreversível primeiro: um trecho perigoso em qualquer
  // ponto da linha contamina o comando inteiro.
  // 21/11: a palavra "format" ENTRE ASPAS é texto quando o comando só roda programas que leem ou imprimem (o `print "FORMAT:", t` de um awk de
  // conferência de formato levou "formata disco" em sessão de revisão). Lista de PERMISSÃO, não de negação: qualquer programa fora do conjunto
  // fechado (`su -c`, `ssh host "…"`, `watch`, `python -c`, `docker exec`, `nohup sh -c`…), ou trecho de nome indeterminável, deixa o texto CRU.
  const foraDeAspas = soProgramasDeTexto(limpo) ? mascararAspas(limpo) : limpo
  for (const { re, motivo } of IRREVERSIVEL) {
    if (re.test(motivo === 'formata disco' ? foraDeAspas : limpo)) return { classe: 'irreversivel', motivo }
  }
  if (psComOpcaoDeAmbiente(limpo)) {
    return {
      classe: 'irreversivel',
      motivo:
        'lê o ambiente de outros processos (ps com opção de ambiente) — pode expor os tokens do cofre de acessos'
    }
  }

  // 14/11 (ponto 5 da avaliação da semana, E4): o que roda por substituição (`$(…)`, crase, `<(…)`) vale o que vale o comando de
  // dentro — inclusive DENTRO de aspas duplas, onde o shell também o executa. Até aqui `echo "$(touch x)"` e `$(touch x)` sozinho
  // passavam como leitura (o `echo` e o "literal" mandavam), e só o `rm`/`mv` lá dentro era pego, por acaso, pelo APAGA_OU_MOVE —
  // que agora deixa de olhar o que está entre aspas.
  if (!substituicoesSaoLeitura(limpo, opcoes)) {
    return { classe: 'irreversivel', motivo: 'executa por substituição ($(…), crase ou <(…)) um comando que não é leitura' }
  }

  // Um comando composto vale pelo pedaço mais arriscado. O pipe simples NÃO
  // separa aqui: `($f | Measure-Object)` é uma expressão só, e quebrá-la
  // deixava pedaços sem sentido que caíam no "não sei avaliar".
  const partes = dividirForaDeAspas(limpo, ['&&', '||', ';', '\n'])
    .map((p) => p.trim())
    .filter(Boolean)

  const caminhos: string[] = []
  let houveEscrita = false

  for (let i = 0; i < partes.length; i++) {
    // Laço `for x in …; do <leitura>; done` (2026-10-25): vira leitura quando o laço INTEIRO é de leitura. Se não for,
    // nada é consumido e as partes seguem pelo caminho de sempre (o `rm` dentro do laço continua sendo recusado).
    const laco = lerLacoDeLeitura(partes, i, opcoes)
    if (laco) {
      i = laco.fim
      continue
    }
    const parte = partes[i]!
    const soLeitura = ehLeitura(parte, opcoes)

    // Redirecionar para `/dev/null` e companhia é DESCARTAR saída, não
    // escrever arquivo: não há original para a lixeira guardar antes, e
    // contar como escrita fazia `cat x 2>/dev/null` sair como `reversivel`
    // com `/dev/null` na lista de cópias. Cair fora do `if` devolve o trecho
    // à análise normal — inclusive ao ramo de remoção, que assim volta a ver
    // os alvos de verdade de um `rm a.txt 2>/dev/null`.
    // 14/11 (E4): `>`, `mv` e `rm` DENTRO de aspas são texto (`grep -n "a > b"`, `grep -rn "mv " src`) — 9 leituras do revisor e do
    // observador barradas na semana. A busca é no trecho com as aspas mascaradas; o alvo, lido do original na mesma posição. O que
    // entre aspas ESCREVE de verdade (o `print > "x"` do awk, o `w` do sed) é pego por `ehAwkLeitura`/`ehSedLeitura`.
    const mascarada = mascararAspas(parte)
    const redirecionado = mascarada.match(REDIRECIONA)
    const alvoDoRedirecionamento = redirecionado ? (REDIRECIONA.exec(parte.slice(redirecionado.index))?.[1] ?? redirecionado[1]!) : null
    if (alvoDoRedirecionamento !== null && !PSEUDO_DISPOSITIVO.test(alvoDoRedirecionamento)) {
      houveEscrita = true
      caminhos.push(alvoDoRedirecionamento)
      continue
    }

    if (APAGA_OU_MOVE.test(mascarada)) {
      if (ALVO_RAIZ.test(parte) || ALVO_SISTEMA.test(parte)) {
        return { classe: 'irreversivel', motivo: 'apaga em caminho crítico ou por curinga amplo' }
      }
      if (/-Recurse\b|\s-r\b|\s-rf\b|\s-fr\b|\/s\b/i.test(parte)) {
        return { classe: 'irreversivel', motivo: 'apaga uma árvore inteira de arquivos' }
      }
      // Dentro de laço ou bloco não dá para saber quais arquivos serão
      // atingidos — os alvos vêm de variáveis resolvidas só na execução.
      if (/\{|\b(?:foreach|for|while|ForEach-Object)\b/i.test(parte)) {
        return {
          classe: 'irreversivel',
          motivo: 'apaga dentro de um laço, sem lista fixa de arquivos'
        }
      }
      houveEscrita = true
      caminhos.push(...extrairCaminhos(parte))
      continue
    }

    if (!soLeitura) {
      // Qualquer outra coisa: não conseguimos provar que dá para desfazer.
      return {
        classe: 'irreversivel',
        motivo: 'não consigo garantir que dê para desfazer este comando'
      }
    }
  }

  if (!houveEscrita) return { classe: 'livre' }
  if (caminhos.length === 0) {
    return { classe: 'irreversivel', motivo: 'não identifiquei quais arquivos seriam afetados' }
  }
  return { classe: 'reversivel', caminhos, motivo: 'apaga, move ou sobrescreve arquivos' }
}

/**
 * Um trecho é leitura pura?
 *
 * PowerShell real quase nunca começa com o cmdlet: costuma vir atribuído a
 * uma variável (`$x = Get-...`), dentro de um laço, ou como literal solto de
 * saída. Sem reconhecer essas formas, quase todo diagnóstico legítimo virava
 * pedido de confirmação e o Jean acabava aprovando no automático — o que
 * corrói justamente o valor de perguntar.
 */
/**
 * Divide `texto` nos separadores que estão FORA de aspas (2026-10-19). Partir
 * em `|` ou `;` sem olhar as aspas quebrava `grep -n "a\|b" x | head` e
 * `sed -n '1,5p;9p' x` em pedaços sem sentido, e leitura legítima do
 * observador da Arquiteta era recusada. Cada pedaço segue com o texto
 * original, aspas e tudo: nada do que está dentro delas some da análise.
 * Aspas duplas aceitam `\"` por dentro; não é um parser de shell completo.
 */
function dividirForaDeAspas(texto: string, separadores: string[]): string[] {
  const pedacos: string[] = []
  let atual = ''
  let aspa: string | null = null
  // 14/11 (ponto 5 da avaliação da semana, E6): grupos `( … )`, `{ …; }` e substituições `$( … )` não se cortam por dentro — o
  // `( cd src && ls ) | wc -l` virava os pedaços `( cd src` e `ls ) | wc -l`, e nenhum dos dois era leitura (5 bloqueios na semana).
  // O grupo inteiro é julgado depois pelo que tem dentro (`ehLeitura` → `classificarComando`).
  const pilha: string[] = []
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa) {
      atual += c
      if (aspa === '"' && c === '\\' && i + 1 < texto.length) atual += texto[++i]
      else if (c === aspa) aspa = null
      continue
    }
    if (c === '"' || c === "'") {
      aspa = c
      atual += c
      continue
    }
    // `find … -exec cmd {} \;`: o `\;` é o FIM do -exec, não um separador de comandos. Só vale como token solto (espaço
    // antes e depois/fim): `dir C:\;` do Windows, em que a barra é parte do caminho, continua separando.
    if (c === '\\' && texto[i + 1] === ';' && (i === 0 || /\s/.test(texto[i - 1]!)) && (i + 2 >= texto.length || /\s/.test(texto[i + 2]!))) {
      atual += c + texto[++i]
      continue
    }
    if (c === '(') pilha.push('(')
    else if (c === ')' && pilha[pilha.length - 1] === '(') pilha.pop()
    else if (c === '{' && /\s/.test(texto[i + 1] ?? '') && grupoAbreAqui(texto, i)) pilha.push('{')
    else if (c === '}' && pilha[pilha.length - 1] === '{' && /[\s;]/.test(texto[i - 1] ?? ' ')) pilha.pop()
    const sep = pilha.length ? undefined : separadores.find((s) => texto.startsWith(s, i))
    if (sep) {
      pedacos.push(atual)
      atual = ''
      i += sep.length - 1
      continue
    }
    atual += c
  }
  pedacos.push(atual)
  return pedacos
}

/**
 * O `{` em `i` abre um grupo de comandos (e não é `${x}`, `{a,b}`, `{}` do find nem o bloco do PowerShell depois de `)`)? Só
 * quando está onde começa um comando: no início, depois de `;`, `&`, `|`, `(`, `{`, de quebra de linha, ou de `then`/`do`/`else`.
 */
function grupoAbreAqui(texto: string, i: number): boolean {
  const antes = texto.slice(0, i).replace(/[ \t]+$/, '')
  return !antes || /[;&|({\n]$/.test(antes) || /(?:^|\s)(?:then|do|else)$/.test(antes)
}

/**
 * 14/11 (E4): o texto com o que está entre aspas (e o caractere escapado por `\`) trocado por `x`, do MESMO tamanho — para procurar
 * redirecionamento e remoção só no que o shell interpreta, e ler o alvo do original na mesma posição.
 */
function mascararAspas(texto: string): string {
  let saida = ''
  let aspa: string | null = null
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa) {
      if (aspa === '"' && c === '\\' && i + 1 < texto.length) {
        saida += 'xx'
        i++
      } else if (c === aspa) {
        aspa = null
        saida += c
      } else saida += 'x'
      continue
    }
    if (c === '\\' && i + 1 < texto.length) {
      saida += 'xx'
      i++
      continue
    }
    if (c === '"' || c === "'") aspa = c
    saida += c
  }
  return saida
}

/**
 * 14/11 (E4): os comandos que o texto roda por substituição — `$(…)` (fora de aspas simples, inclusive dentro de aspas duplas),
 * crase e `<(…)`/`>(…)`. `null` quando uma delas não fecha (não sei o que roda). No PowerShell a crase é escape e a barra não é:
 * quando o texto tem cara de cmdlet (`Get-Item`), só o `$(…)` conta.
 */
function substituicoesDe(texto: string): string[] | null {
  const saida: string[] = []
  const powerShell = /\b[A-Z][a-z]+-[A-Z][A-Za-z]+\b/.test(texto)
  let aspa: string | null = null
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa === "'") {
      if (c === "'") aspa = null
      continue
    }
    if (c === '\\' && !powerShell) {
      i++
      continue
    }
    if (c === "'" && !aspa) {
      aspa = "'"
      continue
    }
    if (c === '"') {
      aspa = aspa === '"' ? null : '"'
      continue
    }
    const processo = (c === '<' || c === '>') && !aspa
    if ((c === '$' || processo) && texto[i + 1] === '(') {
      // `$((…))` é aritmética: não roda comando; um `$(` lá dentro é achado na sequência da varredura.
      if (c === '$' && texto[i + 2] === '(') {
        i += 2
        continue
      }
      const fim = fechaParentese(texto, i + 1)
      if (fim < 0) return null
      saida.push(texto.slice(i + 2, fim))
      i = fim
      continue
    }
    if (c === '`' && !powerShell) {
      let f = i + 1
      while (f < texto.length && texto[f] !== '`') f += texto[f] === '\\' ? 2 : 1
      if (f >= texto.length) return null
      saida.push(texto.slice(i + 1, f))
      i = f
    }
  }
  return saida
}

/** O `)` que fecha o `(` em `abre`, pulando aspas e escapes; -1 quando não fecha. */
function fechaParentese(texto: string, abre: number): number {
  let nivel = 0
  let aspa: string | null = null
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa) {
      if (aspa === '"' && c === '\\') i++
      else if (c === aspa) aspa = null
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === "'" || c === '"') aspa = c
    else if (c === '(') nivel++
    else if (c === ')' && --nivel === 0) return i
  }
  return -1
}

/** 14/11 (E4): todo comando que o texto roda por substituição é leitura? (Ver `substituicoesDe`.) */
function substituicoesSaoLeitura(texto: string, opcoes: OpcoesRisco): boolean {
  const internas = substituicoesDe(texto)
  return internas !== null && internas.every((s) => classificarComando(s, opcoes).classe === 'livre')
}

function ehLeitura(trecho: string, opcoes: OpcoesRisco = {}): boolean {
  // 14/11 (ponto 5 da avaliação da semana, E2): atribuição sozinha (`F=api/v1/x.php`, `R=$(git rev-parse --show-toplevel)`) não
  // muda nada fora do shell — 22 bloqueios do revisor e do observador na semana. Menos os nomes perigosos (`NOME_PERIGOSO`). Vem
  // antes do corte do prefixo, que leria o `R=$(git ` como prefixo de um comando `rev-parse …)`.
  const atribuicaoSolta = atribuicaoSoltaSoLeitura(trecho.trim(), opcoes)
  if (atribuicaoSolta !== null) return atribuicaoSolta

  const semPrefixo = semPrefixoDeAmbiente(trecho.trim())
  // 14/11 (E2): `PATH=/x:$PATH ls`, `LD_PRELOAD=/x/y.so cat a` — o prefixo de nome perigoso faz do `ls` outro programa.
  if (semPrefixo === null) return false
  let t = semPrefixo
  if (!t) return true

  // Literal solto de saída: 'CONTAS:', "Arquivos: {0}"
  if (/^["'][^"']*["']\s*$/.test(t)) return true

  // Atribuição: $x = ..., $x += ...
  const atribuicao = t.match(/^\$\w+\s*(?:=|\+=)\s*(.+)$/s)
  if (atribuicao) t = atribuicao[1].trim()

  // Laço ou bloco: vale o conteúdo entre chaves.
  const bloco = t.match(
    /^(?:foreach|for|while|if|ForEach-Object|Where-Object)\b[\s\S]*?\{([\s\S]*)\}\s*$/i
  )
  if (bloco) {
    const cabecalho = t.slice(0, t.indexOf('{'))
    // O cabeçalho não pode esconder operação perigosa.
    if (APAGA_OU_MOVE.test(cabecalho)) return false
    return bloco[1]
      .split(/;|\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .every((p) => ehLeitura(p, opcoes))
  }

  // Encadeamento: cada estágio precisa ser de leitura. 14/11 (E6): o corte é fora de grupos, então `( cd src && ls ) | wc -l`
  // chega aqui como `( cd src && ls )` e `wc -l`.
  const estagios = dividirForaDeAspas(t, ['|'])
  if (estagios.length > 1) {
    return estagios
      .map((p) => p.trim())
      .filter(Boolean)
      .every((p) => ehLeitura(p, opcoes))
  }

  // Parênteses de subexpressão do PowerShell — ($f | Measure-Object).Count — e (14/11, E6) o subshell `( a; b )` e o grupo
  // `{ a; b; }` do bash: valem o que vale o que está dentro, julgado por inteiro (cada trecho pela mesma régua, com a busca de
  // escrita e de remoção). Antes o conteúdo era lido como UM comando, e o prefixo de leitura do primeiro (`cd`) bastava.
  const sub = t.match(/^\(([\s\S]*)\)(?:\.\w+|\[\d+\])?\s*$/) ?? t.match(/^\{\s([\s\S]*?)\s*\}\s*$/)
  if (sub) return classificarComando(sub[1]!, opcoes).classe === 'livre'

  // Expressão pura (`$_.Attributes.value__ -band 0x400000`, `$a.UserEmail`):
  // não invoca nada. Só vale como leitura se não houver cmdlet nem comando
  // escondido — e o perigoso já foi barrado antes, no nível da parte.
  if (/^[$@]/.test(t) && !/\b[A-Za-z]\w*-\w+\b/.test(t) && !/[<>]/.test(mascararAspas(t))) return true

  // Comandos que o prefixo de LEITURA_PURA aceitaria inteiros mas têm uma FORMA que escreve ou executa: cada um decide
  // pelos argumentos. `find -delete`/`-exec touch`, `sed -n -i` e `xargs` (que só vale se o que ele roda for leitura).
  // `2>&1` e `2>/dev/null` no fim do estágio só descartam ou juntam a saída: não mudam o que o comando é. Sem tirá-los,
  // `php artisan config:show ctrle.url 2>&1` e `git branch -a 2>&1` (a forma que o observador escreve) não casavam
  // com as formas exatas abaixo, que fecham com `$` ou olham palavra por palavra.
  t = t.replace(/(?:\s+\d*>&\d+|\s+\d*>\s*\/dev\/null)+\s*$/, '')
  const primeira = t.match(/^[\w.-]+/)?.[0]?.toLowerCase()
  if (primeira === 'find') return ehFindLeitura(t, opcoes)
  if (primeira === 'sed' && !ehSedLeitura(t)) return false
  // 14/11 (E4): o furo do `awk 'BEGIN{system("touch x")}'`, que passava como leitura para o observador.
  if (primeira && /^(?:awk|gawk|mawk|nawk)$/.test(primeira) && !ehAwkLeitura(t)) return false
  if (primeira === 'xargs') return ehXargsLeitura(t, opcoes)
  if (primeira === 'env') return ehEnvLeitura(t, opcoes)
  if (primeira && !leituraSemOpcaoQueEscreve(primeira, t)) return false
  if (primeira === 'git' && GIT_LEITURA_COM_EFEITO.test(t)) return false

  return (
    LEITURA_PURA.test(t) ||
    PHP_LEITURA.test(t) ||
    LEITURA_EXATA.test(t) ||
    CMDLETS_LEITURA.test(t) ||
    GIT_LEITURA.test(t) ||
    SEM_EFEITO.test(t) ||
    (primeira === 'git' && ehGitListagem(t, opcoes)) ||
    (primeira === 'docker' && ehDockerListagem(t)) ||
    CHAMADA_ESTATICA_LEITURA.test(t) ||
    ABRE_URL_NO_NAVEGADOR.test(t) ||
    CURL_LEITURA.test(t) ||
    PROGRAMAS_GRAFICOS.test(t) ||
    // `start "" notepad "a.txt"` — a forma já reescrita, que também precisa
    // ser reconhecida quando o comando volta a passar pelo classificador.
    PROGRAMAS_GRAFICOS.test(t.replace(/^start\s+""\s+/i, ''))
  )
}

/**
 * Quebra um trecho de shell em palavras, respeitando aspas e `\` (as aspas saem; o conteúdo fica). `null` quando as
 * aspas não fecham — quem chama trata como "não sei", que é recusar. Não é um shell: não expande nada, e `$f` fica
 * como o texto `$f`.
 */
function palavrasDeShell(texto: string): string[] | null {
  const palavras: string[] = []
  let atual = ''
  let tem = false
  let aspa: string | null = null
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspa) {
      if (c === aspa) aspa = null
      else if (aspa === '"' && c === '\\' && i + 1 < texto.length) atual += texto[++i]
      else atual += c
      continue
    }
    if (c === '"' || c === "'") {
      aspa = c
      tem = true
      continue
    }
    if (c === '\\' && i + 1 < texto.length) {
      atual += texto[++i]
      tem = true
      continue
    }
    if (/\s/.test(c)) {
      if (atual || tem) palavras.push(atual)
      atual = ''
      tem = false
      continue
    }
    atual += c
    tem = true
  }
  if (aspa) return null
  if (atual || tem) palavras.push(atual)
  return palavras
}

/** O inverso de `palavrasDeShell` para um pedaço que volta a ser analisado como texto: palavra com cara de sintaxe vai entre aspas. */
function rejuntar(palavras: string[]): string {
  return palavras
    .map((p) => (/^[\w@%+=:,./{}$~-]+$/.test(p) ? p : /'/.test(p) ? `"${p.replace(/(["\\])/g, '\\$1')}"` : `'${p}'`))
    .join(' ')
}

/**
 * `find` é leitura enquanto só ANDA e imprime. `-delete`, `-fprint*`/`-fls` (gravam arquivo) e `-ok` (executa depois
 * de perguntar) não são; e o `-exec`/`-execdir` vale o que o comando de dentro vale (2026-10-25): `find . -name '*.php'
 * -exec grep -n foo {} +` é leitura, `find . -exec touch {} \;` não. Até hoje o `LEITURA_PURA` aceitava `find` com
 * qualquer cauda, e só o `rm`/`mv` dentro do `-exec` era pego (pelo `APAGA_OU_MOVE`).
 */
function ehFindLeitura(t: string, opcoes: OpcoesRisco): boolean {
  const p = palavrasDeShell(t)
  if (!p || p[0]?.toLowerCase() !== 'find') return false
  if (p.some((a) => /^-(?:delete|fprint0?|fprintf|fls|ok|okdir)$/.test(a))) return false
  for (let i = 1; i < p.length; i++) {
    if (p[i] !== '-exec' && p[i] !== '-execdir') continue
    const fim = p.findIndex((a, k) => k > i && (a === ';' || a === '+'))
    if (fim < 0 || fim === i + 1) return false
    if (!ehLeitura(rejuntar(p.slice(i + 1, fim)), opcoes)) return false
    i = fim
  }
  return true
}

/**
 * `sed -n` só imprime — a menos que escreva: `-i`/`--in-place` (inclusive colado em outras letras, `-ni`) edita o
 * arquivo, e o comando `w <arquivo>` (ou a flag `w` do `s///`) grava. O `LEITURA_PURA` aceitava tudo o que começasse
 * com `sed -n`.
 */
//
// 14/11 (ponto 5 da avaliação da semana, E4 e E6): com o `sed` sem `-n` entrando como leitura, a busca do `w` por texto não basta —
// `sed -n '1e id' a` (o comando `e` EXECUTA a linha), `sed 's/x/y/e'` (a flag `e` executa o resultado) e `sed 'W x'` passavam. Agora
// o script é lido comando a comando (`scriptSedSoLeitura`): `w`, `W`, `e` e as flags `w`/`e` do `s` não são leitura; `-i`/`--in-place`
// (inclusive colado, `-ni`) edita; `-f arquivo` traz um script que não se vê, e também fica de fora.
function ehSedLeitura(t: string): boolean {
  const p = palavrasDeShell(t)
  if (!p) return false
  const scripts: string[] = []
  const soltos: string[] = []
  let explicito = false
  for (let i = 1; i < p.length; i++) {
    const a = p[i]!
    if (a === '--') {
      soltos.push(...p.slice(i + 1))
      break
    }
    if (a === '-e' || a === '--expression') {
      scripts.push(p[++i] ?? '')
      explicito = true
      continue
    }
    if (a.startsWith('--expression=')) {
      scripts.push(a.slice('--expression='.length))
      explicito = true
      continue
    }
    if (a.startsWith('--')) {
      if (/^--(?:in-place|file)\b/.test(a)) return false
      if (a === '--line-length') i++
      continue
    }
    if (a.startsWith('-') && a.length > 1) {
      for (let k = 1; k < a.length; k++) {
        const c = a[k]!
        if (c === 'i' || c === 'f') return false
        if (c === 'e') {
          scripts.push(k < a.length - 1 ? a.slice(k + 1) : (p[++i] ?? ''))
          explicito = true
          break
        }
        if (c === 'l') {
          if (k === a.length - 1) i++
          break
        }
      }
      continue
    }
    soltos.push(a)
  }
  if (!explicito) {
    if (!soltos.length) return false
    scripts.push(soltos[0]!)
  }
  return scripts.every(scriptSedSoLeitura)
}

/**
 * 14/11 (E4): o script do `sed` só imprime? Lido comando a comando — endereço (`3`, `$`, `/re/`, `\%re%`, `a,b`, `a,+n`, `~`, `!`) e
 * comando: `s`/`y` com os delimitadores e as flags, `a`/`i`/`c`/`r`/`R` com o texto até o fim da linha, rótulos de `b`/`t`/`T`/`:`. `w`,
 * `W`, `e` e as flags `w`/`e` do `s` gravam ou executam: não. Comando que não reconheço também não (o lado certo de errar).
 */
function scriptSedSoLeitura(s: string): boolean {
  let i = 0
  const n = s.length
  const ateFimDaLinha = (): void => {
    while (i < n && s[i] !== '\n') {
      if (s[i] === '\\' && s[i + 1] === '\n') i++
      i++
    }
  }
  const delimitada = (d: string): boolean => {
    while (i < n) {
      if (s[i] === '\\') {
        i += 2
        continue
      }
      if (s[i] === d) {
        i++
        return true
      }
      if (s[i] === '\n') return false
      i++
    }
    return false
  }
  const endereco = (): boolean | null => {
    const c = s[i]
    if (c !== undefined && /\d/.test(c)) {
      while (i < n && /[\d~]/.test(s[i]!)) i++
      return true
    }
    if (c === '$') {
      i++
      return true
    }
    if (c === '/' || c === '\\') {
      const d = c === '/' ? '/' : s[i + 1]
      i += c === '/' ? 1 : 2
      if (!d || !delimitada(d)) return null
      while (i < n && /[IM]/.test(s[i]!)) i++
      return true
    }
    return false
  }
  while (i < n) {
    while (i < n && /[\s;]/.test(s[i]!)) i++
    if (i >= n) break
    if (s[i] === '#') {
      ateFimDaLinha()
      continue
    }
    if (s[i] === '}') {
      i++
      continue
    }
    const e1 = endereco()
    if (e1 === null) return false
    if (e1) {
      while (s[i] === ' ' || s[i] === '\t') i++
      if (s[i] === ',') {
        i++
        while (s[i] === ' ' || s[i] === '\t') i++
        if (s[i] === '+' || s[i] === '~') {
          i++
          while (i < n && /\d/.test(s[i]!)) i++
        } else if (!endereco()) return false
      }
    }
    while (s[i] === ' ' || s[i] === '\t' || s[i] === '!') i++
    const c = s[i++]
    if (c === undefined) return true
    if (c === '{') continue
    if (c === 'w' || c === 'W' || c === 'e') return false
    if (c === 's' || c === 'y') {
      const d = s[i]
      if (!d || d === '\n' || d === '\\') return false
      i++
      if (!delimitada(d) || !delimitada(d)) return false
      if (c === 'y') continue
      while (i < n && !/[;\n}]/.test(s[i]!)) {
        const f = s[i]!
        if (f === 'w' || f === 'W' || f === 'e') return false
        if (!/[gpiImM0-9 \t]/.test(f)) return false
        i++
      }
      continue
    }
    if ('aicrR'.includes(c)) {
      ateFimDaLinha()
      continue
    }
    if (c === ':' || c === 'b' || c === 't' || c === 'T' || c === 'v') {
      while (i < n && !/[;\n}]/.test(s[i]!)) i++
      continue
    }
    if ('qQlL'.includes(c)) {
      while (i < n && /[\d \t]/.test(s[i]!)) i++
      continue
    }
    if ('=dDgGhHnNpPxzF'.includes(c)) continue
    return false
  }
  return true
}

/**
 * 14/11 (ponto 5 da avaliação da semana, E4): o `awk` só lê? Até aqui o `LEITURA_PURA` aceitava qualquer `awk`, e `awk
 * 'BEGIN{system("touch x")}'` passava como leitura para o observador. Não é leitura: script em arquivo (`-f`), extensão (`-l`,
 * `@load`), `-E`, as opções que gravam arquivo (`-o`, `-p`, `-d`), e no script `system(`, `| getline` (roda comando), `getline <`,
 * `|&` (coprocesso) e a saída de `print`/`printf` mandada a arquivo ou comando (`> "x"`, `>> f`, `| "sort"`). Comparar com `>` fora
 * de um `print` (`$3 > 100`) e dentro de parênteses (`print ($1 > 5)`) continua leitura.
 */
function ehAwkLeitura(t: string): boolean {
  const p = palavrasDeShell(t)
  if (!p) return false
  const scripts: string[] = []
  let i = 1
  for (; i < p.length; i++) {
    const a = p[i]!
    if (a === '--') {
      i++
      break
    }
    if (a === '-F' || a === '-v' || a === '--field-separator' || a === '--assign') {
      i++
      continue
    }
    if (/^-[Fv]./.test(a) || /^--(?:field-separator|assign)=/.test(a)) continue
    if (a === '-e' || a === '--source') {
      scripts.push(p[++i] ?? '')
      continue
    }
    if (a.startsWith('--source=')) {
      scripts.push(a.slice('--source='.length))
      continue
    }
    if (/^-(?:[bcPrsSMNOtn]+|-(?:posix|traditional|sandbox|re-interval|characters-as-bytes|non-decimal-data|optimize|lint|bignum|use-lc-numeric))$/.test(a)) continue
    if (a.startsWith('-') && a !== '-') return false
    break
  }
  if (!scripts.length) {
    if (i >= p.length) return false
    scripts.push(p[i]!)
  }
  return scripts.every(scriptAwkSoLeitura)
}

function scriptAwkSoLeitura(s: string): boolean {
  if (/\bsystem\s*\(/.test(s) || /\|\s*&|\|\s*getline\b/.test(s) || /\bgetline\b[^;{}\n]*</.test(s) || /@(?:load|include)\b/.test(s)) return false
  for (const m of s.matchAll(/\bprintf?\b/g)) {
    let nivel = 0
    let texto = false
    for (let i = m.index! + m[0].length; i < s.length; i++) {
      const c = s[i]!
      if (texto) {
        if (c === '\\') i++
        else if (c === '"') texto = false
        continue
      }
      if (c === '"') texto = true
      else if (c === '(') nivel++
      else if (c === ')') {
        if (nivel === 0) break
        nivel--
      } else if (c === ';' || c === '}' || c === '\n') break
      else if (nivel === 0 && (c === '>' || c === '|')) return false
    }
  }
  return true
}

/**
 * 14/11 (E2): `env` sozinho (ou com `-0`) só imprime o ambiente; `env [-i] [-u NOME] [NOME=valor…] <comando>` vale o que vale o
 * comando — até aqui o `LEITURA_PURA` aceitava qualquer `env`, e `env touch x` passava como leitura. Atribuição de nome perigoso
 * (`env PATH=/x ls`) e as opções que mudam a pasta ou quebram a linha em comando (`-C`, `-S`) não são leitura.
 */
function ehEnvLeitura(t: string, opcoes: OpcoesRisco): boolean {
  const p = palavrasDeShell(t)
  if (!p || p[0]?.toLowerCase() !== 'env') return false
  let i = 1
  while (i < p.length) {
    const a = p[i]!
    if (a === '-0' || a === '--null' || a === '-i' || a === '--ignore-environment' || a === '-' || a.startsWith('--unset=')) i++
    else if (a === '-u') i += 2
    else if (a.startsWith('-')) return false
    else if (/^[A-Za-z_]\w*=/.test(a)) {
      if (atribuicaoPerigosa(a)) return false
      i++
    } else break
  }
  const resto = p.slice(i)
  return !resto.length || ehLeitura(rejuntar(resto), opcoes)
}

/**
 * 14/11: comandos do `LEITURA_PURA` com uma opção que GRAVA arquivo ou executa — `sort -o saida`, `sort --compress-program=sh`,
 * `uniq entrada saida`, `tree -o saida`, `history -w`/`-c`, `man -P <paginador>` (o paginador é um comando). O resto da forma
 * continua leitura.
 */
function leituraSemOpcaoQueEscreve(comando: string, t: string): boolean {
  if (comando !== 'sort' && comando !== 'uniq' && comando !== 'tree' && comando !== 'history' && comando !== 'man') return true
  const p = palavrasDeShell(t)
  if (!p) return false
  const args = p.slice(1)
  if (comando === 'sort') return !args.some((a) => /^--(?:output|compress-program)(?:=|$)/.test(a) || /^-[a-zA-Z]*o/.test(a))
  if (comando === 'tree') return !args.some((a) => a === '-o' || a.startsWith('--output'))
  if (comando === 'history') return args.every((a) => /^\d+$/.test(a))
  if (comando === 'man') return !args.some((a) => /^-[a-zA-Z]*[PHX]/.test(a) || /^--(?:pager|html|gxditview|preprocessor|config-file)\b/.test(a))
  // uniq [opções] [entrada [saída]]: o segundo argumento solto é o arquivo que ele grava
  let soltos = 0
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '-f' || a === '-s' || a === '-w') i++
    else if (!a.startsWith('-') || a === '-') soltos++
  }
  return soltos <= 1
}

/**
 * `xargs <comando>` vale o que o comando vale. As opções do próprio xargs (`-0`, `-r`, `-n 5`, `-I{}`, `-P 4`…)
 * saem do caminho; `xargs sh -c …` e `xargs rm` caem em "não é leitura" pelo comando de dentro.
 */
function ehXargsLeitura(t: string, opcoes: OpcoesRisco): boolean {
  const p = palavrasDeShell(t)
  if (!p || p[0]?.toLowerCase() !== 'xargs') return false
  let i = 1
  while (i < p.length && p[i]!.startsWith('-')) {
    // opções curtas que levam valor no token seguinte; as demais (`-0`, `-r`, `-t`, `-I{}`, `--null`…) são um token só
    i += /^-[nPILdsEa]$/.test(p[i]!) ? 2 : 1
  }
  const resto = p.slice(i)
  return resto.length > 0 && ehLeitura(rejuntar(resto), opcoes)
}

/**
 * Laço `for x in <lista>; do <corpo>; done` de LEITURA (2026-10-25). Até aqui o código recusava todo laço do shell
 * pelo mesmo motivo do `rm` dentro de laço: o alvo vem de variável, e não dá para saber o que será atingido. Esse
 * motivo é sobre ESCREVER — num laço cujo corpo inteiro é leitura (`for f in a b; do wc -l "$f"; done`) o alvo da
 * variável só decide O QUE é lido, e o que lê não precisa de cópia nem de ok. Então o laço passa quando TODAS as
 * condições valem: a lista e o corpo não têm substituição de comando que não seja leitura; cada comando do corpo é
 * leitura; nenhum redireciona para arquivo (`> x`); nenhum apaga ou move; e o `done` só é seguido, no máximo, de um
 * pipe de leitura. O laço que escreve não entra aqui e segue exatamente o caminho antigo (`for f in *; do rm $f; done`
 * continua irreversível).
 *
 * Devolve onde o laço termina (índice da parte `done`) ou `null` quando não é um laço de leitura reconhecido.
 */
/**
 * 21/11: o `while read p` (e `until`) também abre laço de leitura, inclusive depois de um pipe de leitura (`grep -o x f | sort -u | while read p`) —
 * a forma que o revisor escreve para conferir uma lista de caminhos. Só a condição `read` ou um comando de leitura vale.
 */
const ABRE_FOR = /^(?:do\s+)?for\s+\w+\s+in\b/
const ABRE_WHILE = /(?:^|\|\s*)(?:do\s+)?(?:while|until)\s/
const abreLaco = (parte: string): boolean => ABRE_FOR.test(parte) || ABRE_WHILE.test(parte)
function cabecalhoDeWhileSoLe(parte: string, opcoes: OpcoesRisco): boolean {
  const estagios = dividirForaDeAspas(parte, ['|']).map((e) => e.trim())
  const ultimo = estagios.pop() ?? ''
  const m = /^(?:do\s+)?(?:while|until)\s+(.+)$/s.exec(ultimo)
  if (!m || /[<>]/.test(mascararAspas(parte).replace(/\d*>\s*\/dev\/null|\d*>&\d/g, ''))) return false
  const cond = m[1]!.trim()
  const condicaoOk = /^read(?:\s+-[A-Za-z]+)*(?:\s+[A-Za-z_]\w*)*$/.test(cond) || ehLeitura(cond, opcoes)
  return condicaoOk && estagios.every((e) => ehLeitura(e, opcoes) && substituicoesSoDeLeitura(e, opcoes))
}

function lerLacoDeLeitura(partes: string[], inicio: number, opcoes: OpcoesRisco): { fim: number } | null {
  if (!abreLaco(partes[inicio] ?? '')) return null
  let nivel = 0
  let fim = -1
  for (let k = inicio; k < partes.length; k++) {
    // `do for g in c`: o `do` do laço de fora vem colado no `for` do laço de dentro
    if (abreLaco(partes[k]!)) nivel++
    else if (/^done\b/.test(partes[k]!)) {
      nivel--
      if (nivel === 0) {
        fim = k
        break
      }
    }
  }
  if (fim < 0) return null
  const cabecalho = partes[inicio]!
  if (ABRE_FOR.test(cabecalho) ? !substituicoesSoDeLeitura(cabecalho, opcoes) || /[<>]/.test(cabecalho) : !cabecalhoDeWhileSoLe(cabecalho, opcoes)) return null
  const cauda = partes[fim]!.replace(/^done\b/, '').trim()
  if (cauda) {
    // `done | head` ou `done 2>&1`: só pipe de leitura e descarte de erro
    const semDescritor = cauda.replace(/^\s*\d?>&\d\s*/, '')
    if (semDescritor && !(semDescritor.startsWith('|') && ehLeitura(semDescritor.slice(1), opcoes))) return null
  }
  const dentro = partes.slice(inicio + 1, fim)
  if (!dentro.length || !/^do\b/.test(dentro[0]!)) return null
  const corpo = [dentro[0]!.replace(/^do\b/, '').trim(), ...dentro.slice(1)].filter(Boolean)
  return corpoSoDeLeitura(corpo, opcoes) ? { fim } : null
}

function corpoSoDeLeitura(partes: string[], opcoes: OpcoesRisco): boolean {
  for (let i = 0; i < partes.length; i++) {
    const laco = lerLacoDeLeitura(partes, i, opcoes)
    if (laco) {
      i = laco.fim
      continue
    }
    // 21/11: o `if`/`elif`/`else`/`then` do corpo (`if git ls-files --error-unmatch "$p"; then :; elif …; then echo …; else echo …; fi`) é só a
    // palavra de controle na frente do comando, que segue julgado pela mesma régua; `:` e `fi` não fazem nada.
    let parte = partes[i]!
    for (let n = 0; n < 4; n++) parte = parte.replace(/^(?:do|then|else|elif|if|!)\s+/, '')
    parte = parte.trim()
    if (!parte || parte === ':' || parte === 'fi' || parte === 'then' || parte === 'else' || parte === 'do') continue
    // 14/11 (E4): o que está entre aspas é texto — a mesma máscara de `classificarComando`.
    const mascarada = mascararAspas(parte)
    const redirecionado = mascarada.match(REDIRECIONA)
    const alvo = redirecionado ? (REDIRECIONA.exec(parte.slice(redirecionado.index))?.[1] ?? redirecionado[1]!) : null
    if (alvo !== null && !PSEUDO_DISPOSITIVO.test(alvo)) return false
    if (APAGA_OU_MOVE.test(mascarada)) return false
    if (!substituicoesSoDeLeitura(parte, opcoes) || !ehLeitura(parte, opcoes)) return false
  }
  return true
}

/** Toda `$(…)` e crase do texto é leitura (e não sobra nenhuma aninhada demais para eu ler). */
function substituicoesSoDeLeitura(texto: string, opcoes: OpcoesRisco): boolean {
  let resto = texto
  for (let n = 0; n < 8; n++) {
    const m = /\$\(([^()]*)\)|`([^`]*)`/.exec(resto)
    if (!m) break
    if (classificarComando(m[1] ?? m[2] ?? '', opcoes).classe !== 'livre') return false
    resto = resto.replace(m[0], 'X')
  }
  return !/\$\(|`/.test(resto)
}

/**
 * As formas de `git branch`, `git tag` e `git remote` que só LISTAM, e o `git fetch` onde ele é leitura.
 *
 * Whitelist de opções, porque nesses três subcomandos o mesmo verbo lista ou escreve conforme o argumento: `git
 * branch` lista, `git branch nova` cria, `git branch -d x` apaga; `git tag` lista, `git tag v1` cria; `git remote
 * -v` lista, `git remote add`/`set-url` reescrevem a configuração. Uma palavra solta só é aceita como VALOR de uma
 * opção que pede valor (`--contains abc`) ou como PADRÃO depois de `-l`/`--list` (`git tag -l 'v*'`); fora disso é
 * criação, e recusa.
 */
function ehGitListagem(t: string, opcoes: OpcoesRisco): boolean {
  const p = palavrasDeShell(t)
  if (!p || p[0] !== 'git') return false
  let i = 1
  // as mesmas opções globais do GIT_LEITURA (o `-c <cfg>` fica de fora de propósito)
  while (i < p.length) {
    if (p[i] === '-C') i += 2
    else if (/^(?:--git-dir=|--work-tree=)\S+$/.test(p[i]!) || ['--no-pager', '--no-replace-objects', '-P'].includes(p[i]!)) i += 1
    else break
  }
  const sub = p[i]
  const args = p.slice(i + 1)
  if (sub === 'branch') {
    return listagemGit(args, {
      semValor: /^(?:-[arvli]+|--all|--remotes|--verbose|--list|--ignore-case|--show-current|--column|--no-column|--color|--color=\w+|--no-color|--no-abbrev|--abbrev=\d+|--omit-empty)$/,
      comValor: ['--contains', '--no-contains', '--points-at', '--sort', '--format'],
      valorOpcional: ['--merged', '--no-merged']
    })
  }
  if (sub === 'tag') {
    return listagemGit(args, {
      semValor: /^(?:-n\d*|-l|-i|--list|--ignore-case|--column|--no-column|--color|--color=\w+|--no-color|--omit-empty)$/,
      comValor: ['--sort', '--format'],
      valorOpcional: ['--contains', '--no-contains', '--points-at', '--merged', '--no-merged']
    })
  }
  if (sub === 'remote') {
    if (!args.length || (args.length === 1 && /^(?:-v|--verbose)$/.test(args[0]!))) return true
    if (args[0] === 'show') return args.slice(1).every((a, k) => (k === 0 && a === '-n') || /^[\w][\w.-]*$/.test(a))
    if (args[0] === 'get-url') return args.slice(1).every((a) => /^(?:--push|--all|[\w][\w.-]*)$/.test(a))
    return false
  }
  if (sub === 'fetch' && opcoes.gitFetch) return fetchSoDeRefsRemotas(args)
  return false
}

function listagemGit(
  args: string[],
  regras: { semValor: RegExp; comValor: string[]; valorOpcional: string[] }
): boolean {
  let listando = false
  let soltas = 0
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    const [nome] = a.split('=')
    if (a === '-l' || a === '--list' || (/^-[a-z]+$/.test(a) && a.includes('l'))) listando = true
    if (regras.semValor.test(a)) continue
    if (a.includes('=') && (regras.comValor.includes(nome!) || regras.valorOpcional.includes(nome!))) continue
    if (regras.comValor.includes(a)) {
      if (i + 1 >= args.length) return false
      i++
      continue
    }
    if (regras.valorOpcional.includes(a)) {
      if (i + 1 < args.length && !args[i + 1]!.startsWith('-')) i++
      continue
    }
    if (a.startsWith('-')) return false
    soltas++
  }
  return soltas === 0 || listando
}

/**
 * `git fetch` que só atualiza as refs remotas: sem argumento, ou `<remoto> [<ref>…]` com nome simples. Sem `origem:destino`
 * (o destino pode ser uma branch LOCAL), sem `+` (força), sem URL ou caminho como remoto (`ext::…` executa comando), e só
 * as opções de ruído/escopo da lista abaixo (`--upload-pack=…` e companhia ficam de fora).
 */
function fetchSoDeRefsRemotas(args: string[]): boolean {
  const posicionais = args.filter((a) => !a.startsWith('-'))
  if (args.some((a) => a.startsWith('-') && !/^(?:-q|--quiet|-v|--verbose|--all|--tags|--no-tags|--prune|-p)$/.test(a))) return false
  if (posicionais.length && !/^[\w][\w.-]*$/.test(posicionais[0]!)) return false
  return posicionais.slice(1).every((r) => /^[\w][\w./@-]*$/.test(r))
}

/**
 * `docker` de LISTAGEM: `ps`, `images`, `image ls`/`list` e `image inspect` (2026-10-25). Só opções de filtro e de
 * formato; `docker inspect` (de CONTÊINER, que traz o ambiente inteiro com os tokens do cofre) continua no piso e no
 * IRREVERSIVEL. O `image inspect` mostra a configuração da IMAGEM — o `ENV` de build, não o ambiente de execução do
 * contêiner onde moram os tokens —, e foi liberado a pedido do Jean para conferir qual imagem de teste existe.
 */
function ehDockerListagem(t: string): boolean {
  const p = palavrasDeShell(t)
  if (!p || p[0] !== 'docker') return false
  let resto: string[]
  let posicionais: boolean
  if (p[1] === 'ps') {
    resto = p.slice(2)
    posicionais = false
  } else if (p[1] === 'images') {
    resto = p.slice(2)
    posicionais = true
  } else if (p[1] === 'image' && (p[2] === 'ls' || p[2] === 'list' || p[2] === 'inspect')) {
    resto = p.slice(3)
    posicionais = true
  } else return false
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i]!
    if (/^(?:-[aqsl]+|--all|--quiet|--no-trunc|--digests|--size|--latest)$/.test(a)) continue
    if (/^(?:--format|--filter|--last)=/.test(a) || /^-n\d+$/.test(a)) continue
    if (/^(?:--format|-f|--filter|-n|--last)$/.test(a)) {
      if (i + 1 >= resto.length) return false
      i++
      continue
    }
    if (a.startsWith('-')) return false
    if (!posicionais) return false
  }
  return true
}

/** Extrai os alvos de um comando de remoção/movimentação. */
function extrairCaminhos(parte: string): string[] {
  const achados: string[] = []
  // Aspas primeiro (caminhos com espaço), depois tokens soltos.
  for (const m of parte.matchAll(/["']([^"']+)["']/g)) achados.push(m[1])

  const semAspas = parte.replace(/["'][^"']*["']/g, ' ')
  for (const token of semAspas.split(/\s+/).slice(1)) {
    if (/^\$|^\{|^\(/.test(token)) continue // variável ou expressão: não dá para resolver
    // `2>/dev/null` grudado no fim de um `rm` não é alvo, é descarte de saída
    // — e tem barra, então passaria pelo teste de "parece caminho" abaixo.
    if (token.includes('>')) continue
    // Só o que se parece com caminho. Sem isto, palavras soltas do comando
    // ("in", "}", o próprio nome do cmdlet) viravam "alvos" e faziam uma
    // remoção impossível de copiar passar como reversível.
    if (!/[\\/]|\.\w{1,8}$/.test(token)) continue
    achados.push(token)
  }
  return achados.filter((c) => !c.includes('*'))
}
