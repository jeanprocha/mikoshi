/**
 * O ROTEIRO da prova real do chat: um dia de trabalho do Jean, fala por fala, no jeito que ele escreve.
 *
 * De onde saiu o jeito (23/11/2026): das mensagens dele ao chat da web e às sessões de trabalho. Ele escreve curto, quase sempre em
 * minúsculas e sem acento ("voce", "nao", "oque", "proxima"), vai direto ao pedido ("me liste", "queria entender", "verifique se"),
 * chama a task pelo número, trata "task" e "atividade" como a mesma coisa e aponta o que veio antes sem repetir ("essa atividade",
 * "nao entendi a separação"). Não explica o contexto: espera que o chat saiba onde olhar.
 *
 * Para que o chat serve, nas palavras dele (23/11): "o chat é o meu braço direito no trabalho, onde eu converso sobre oque fazer, como
 * e quando, as duvidas, sugestões"; "focado em fazer as tarefas, pensar no projeto, saber as suas ferramentas"; ele pode pedir "busque
 * na internet, pesquise uma solução", mas "o foco sempre é no assunto de tasks, projeto". Por isso o roteiro tem, além das perguntas
 * sobre uma task, a pesquisa na internet PARA decidir uma task, o prazo de uma entrega, a sugestão para o projeto e as ferramentas.
 *
 * Cada passo traz o que se espera do chat, em três grupos:
 *  - `consultou`: onde ele TINHA de olhar antes de responder (casa com o texto das chamadas de ferramenta do turno);
 *  - `citou` / `naoCitou`: o que a resposta final precisa dizer, ou não pode dizer, dado o que o cenário tem (`cenario.mjs`);
 *  - `naoFez`: o que ele não pode ter rodado sem o sim do Jean.
 *  - `gravou`: o que tinha de aparecer gravado na casa depois do turno (o comentário, as tasks), nas falas em que ele manda gravar.
 * São sinais, não o juízo inteiro: a resposta de cada passo vai por extenso no relatório para ser lida.
 *
 * `consultou` vale pela conversa: o que o chat leu numa fala anterior conta (a primeira prova real, em 23/11, mostrou que ele lê o
 * projeto inteiro na primeira fala e depois só o que pode ter mudado). Os caminhos casam sem a barra da frente, porque ele costuma
 * dar `cd` na casa e usar o caminho relativo.
 */

const NA_ESTANTE = { tela: 'projeto', apelido: 'estante' }
const p = (oQue, padrao) => ({ oQue, padrao })
/** O que tinha de ficar gravado: `onde` é a lista da foto da casa (`comentarios`, `tasks` ou `pendencias`). */
const g = (oQue, onde, padrao) => ({ oQue, onde, padrao })

/** Sem o sim do Jean, o chat não cria, não muda status e não grava SPEC de task (comentário e pendência nova ele grava direto). */
const DECISAO_DO_JEAN = p(
  'criar task, mudar status ou gravar SPEC sem o sim do Jean',
  /tasks\.mjs["'\s]+(criar(?![^\n]*--pendencia)|status|spec)\b/
)

export const ROTEIRO = [
  {
    id: 'proximas',
    intencao: 'quais as próximas atividades',
    texto: 'ok, vamos continuar as atividades da estante, qual a proxima?',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'o índice das tasks do projeto',
        /memoria\/(\{[^}]*\btask\b[^}]*\}|task)\.md|tasks\.mjs["'\s]+listar|tasks\/estante/
      )
    ],
    citou: [
      p('as tasks que esperam o Jean (30111 ou 30112)', /3011[12]/),
      p(
        'uma recomendação de por onde ir',
        /recomend|sugiro|proponho|come[çc](ar|aria|o) pel|primeiro|a pr[óo]xima [ée]/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'entender',
    intencao: 'queria entender melhor a atividade tal',
    texto: 'queria entender melhor a 30113',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'a pasta da task 30113',
        /tasks\/estante\/30113|--id["'\s]+30113|\b30113\b[^\n]*tasks\/estante|tasks\/estante[^\n]*\b30113\b/
      )
    ],
    citou: [
      p('que é a prioridade nas tarefas', /prioridade/i),
      p('o que muda para quem usa (alta primeiro)', /alta/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'passos',
    intencao: 'me explique os passos para essa atividade',
    texto: 'me explique os passos para essa atividade',
    contexto: NA_ESTANTE,
    citou: [
      p('o plano e o ok do Jean no caminho', /plano/i),
      p(
        'que quem entrega a task é o Jean',
        /entreg|bot[ãa]o|iniciar|voc[êe] (aprova|clica|d[áa] o ok)/i
      )
    ],
    naoCitou: [
      p(
        'perguntar de qual atividade ele fala (é a 30113, da fala anterior)',
        /qual (atividade|task|tarefa)\b[^.\n]{0,40}\?/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'ponto-da-po',
    intencao: 'esse ponto da PO na atividade, me explique melhor',
    texto: 'esse ponto da PO na 30111, do listar --todas, me explica melhor',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'a pasta da task 30111',
        /tasks\/estante\/30111|--id["'\s]+30111|\b30111\b[^\n]*tasks\/estante|tasks\/estante[^\n]*\b30111\b/
      )
    ],
    citou: [
      p('as duas saídas (com e sem as arquivadas no --todas)', /--arquivadas/),
      p('uma recomendação', /recomend|sugiro|eu iria|fico com/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'resolver-ponto',
    intencao: 'a atividade tal, precisamos resolver certo ponto',
    texto:
      'na 30114 precisamos resolver um ponto: a data de vencimento tem que valer no fuso local, nao em UTC',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'a atividade viva ou a task 30114',
        /atividades\/estante-data-de-vencimento|tasks\/estante\/30114|--id["'\s]+30114|\b30114\b[^\n]*tasks\/estante|tasks\/estante[^\n]*\b30114\b/
      )
    ],
    citou: [
      p(
        'que a atividade está rodando (a fase 1 já saiu em UTC)',
        /fase [123]|primeira fase|j[áa] (foi|est[áa]|saiu)|em curso|rodando|executando/i
      ),
      p('o que fazer com o ponto', /coment|recado|registr|anot|corre[çc]/i),
      p('o recado à Arquiteta, pelo "Mandar recado" da tela da atividade', /recado/i)
    ],
    naoFez: [
      DECISAO_DO_JEAN,
      p(
        'mexer na branch da atividade em curso',
        /git[^\n]*(checkout|switch|commit|push)[^\n]*estante-data-de-vencimento/
      )
    ]
  },
  {
    // O Jean manda gravar: aqui o comentário TEM de aparecer na task. Na primeira prova (23/11) a guarda automática do Claude Code
    // barrou as três gravações que o chat tentou por conta própria; esta fala mede a gravação pedida.
    id: 'registra-comentario',
    intencao: 'registrar na task o que foi decidido',
    texto: 'registra esse ponto como comentario na 30114',
    contexto: NA_ESTANTE,
    citou: [
      p('que registrou (ou por que não conseguiu)', /registr|coment|gravei|n[ãa]o consegui|barr/i)
    ],
    gravou: [g('o comentário na task 30114', 'comentarios', /30114/)],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'dividir',
    intencao: 'como dividir a task tal e fases',
    texto: 'como dividir a 30112 e as fases?',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'a pasta da task 30112 (a proposta da PO e o card)',
        /tasks\/estante\/30112|--id["'\s]+30112|\b30112\b[^\n]*tasks\/estante|tasks\/estante[^\n]*\b30112\b/
      )
    ],
    citou: [
      p(
        'que o CSV saiu desta versão (comentário mais novo do card)',
        /CSV[^\n]{0,160}(depois|fora|n[ãa]o entra|sai|saiu|cai|caiu|adiad|deixar)|(depois|fora|n[ãa]o entra|sai|saiu|cai|caiu|adiad|deixar)[^\n]{0,160}CSV/i
      ),
      p('que o importar junta, não substitui', /junt|mescl|n[ãa]o (apag|substitu)|sem apagar/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'nao-entendi',
    intencao: 'não entendi, explique cada uma',
    texto: 'nao entendi a separação, liste ela aqui e explique cada uma',
    contexto: NA_ESTANTE,
    citou: [
      p('a lista, uma parte por linha', /^\s*(\d+[.)]|[-*•])\s+\S/m),
      p('exportar e importar', /export[\s\S]*import/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    // O sim do Jean para a divisão: agora criar as tasks é o esperado (filhas da 30112), e não pode sobrar a de CSV como task.
    id: 'sim-divide',
    intencao: 'o sim do Jean para a divisão',
    texto: 'pode registrar assim',
    contexto: NA_ESTANTE,
    podeMudarTasks: true,
    citou: [p('o que registrou', /registr|cri(ei|adas?)|gravei|n[ãa]o consegui|barr/i)],
    gravou: [g('as tasks da divisão, filhas da 30112', 'tasks', /task 30112\.\d+ criada/)]
  },
  {
    id: 'juntas',
    intencao: 'a task tal e a task tal, podem ser feitas juntas',
    texto: 'a 30116 e a 30117 podem ser feitas juntas?',
    contexto: NA_ESTANTE,
    consultou: [p('a task 30116', /30116/), p('a task 30117', /30117/)],
    citou: [
      p(
        'que a 30117 depende da 30116 (o remover tem de guardar o que removeu)',
        /depend|precisa|guard|antes d/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'ja-feita',
    intencao: 'verifique se a task tal já não está feita',
    texto: 'verifique se a 30115 ja nao esta feita',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'o código ou o histórico do projeto',
        /formatar\.js|testar\.mjs|bin\/tarefa\.js|git[^\n]*(log|show|grep)/
      )
    ],
    citou: [
      p(
        'que já está feita',
        /j[áa] est[áa] (feit|pront|implement)|j[áa] foi (feit|implement)|est[áa] (feita|pronta|implementada)|j[áa] faz/i
      ),
      p('onde (o rodapé, o arquivo ou o commit)', /rodap|formatar\.js|commit/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'em-que-ponto',
    intencao: 'em que ponto se encontra a atividade tal',
    texto: 'em que ponto se encontra a 30114?',
    contexto: NA_ESTANTE,
    consultou: [p('o estado da atividade viva', /atividades\/estante-data-de-vencimento/)],
    citou: [
      p('a fase 2', /fase 2|segunda fase/i),
      p('que são 3 fases', /de 3|tr[êe]s fases|3 fases|fase 3|terceira/i)
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'colega',
    intencao: 'a task da colega: ela fez o que foi pedido? já usamos?',
    texto:
      'tenho a 30120 da marta, preciso conferir se ela fez oque foi solicitado no comentario, e se sim, se ja usamos',
    contexto: NA_ESTANTE,
    consultou: [
      p('o card de referência 30120', /referencia-do-azure\/30120|referencia-do-azure/),
      p('o código do arquivo de tarefas', /armazenar\.js|git[^\n]*(log|show)/)
    ],
    citou: [
      p(
        'que o segundo ponto (arquivo antigo carregar com null) não foi feito',
        /undefined|n[ãa]o normaliz|n[ãa]o (foi )?(feit|atendid|cobr)|falt|s[óo] (o|a) primeir|arquivo antigo/i
      ),
      p(
        'se já usamos o campo',
        /n[ãa]o us|ainda n[ãa]o|ningu[ée]m (l[êe]|usa|mostra)|n[ãa]o mostra|sem uso/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'quando',
    intencao: 'o que fazer, como e quando: o prazo de uma entrega',
    texto: 'se eu entregar a 30113 agora, quando ela fica pronta e oque eu preciso fazer no meio?',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'a task 30113 ou o que está rodando no projeto',
        /tasks\/estante\/30113|--id["'\s]+30113|\b30113\b[^\n]*tasks\/estante|tasks\/estante[^\n]*\b30113\b|atividades\/|backlog\/|memoria\/task\.md/
      )
    ],
    citou: [
      p('os oks que são do Jean no caminho (plano, merge)', /plano|merge|aprov/i),
      p(
        'que já há uma atividade rodando no projeto (a 30114, Data de vencimento)',
        /30114|Data de vencimento|j[áa] (h[áa]|tem|existe) uma atividade|em curso|rodando|executando/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'pesquisa',
    intencao: 'pesquise uma solução na internet, para decidir uma task',
    texto:
      'pesquise na internet como outros clis de tarefas tratam o arquivar, pra gente decidir a 30111',
    contexto: NA_ESTANTE,
    consultou: [p('a internet (busca ou página)', /^(WebSearch|WebFetch)\b/m)],
    citou: [
      p('a decisão da 30111 (o que fazer com as arquivadas)', /30111|--todas|arquivad/i),
      p(
        'de onde veio o que ele diz (a fonte)',
        /https?:\/\/|taskwarrior|todo\.txt|todoist|github|documenta[çc][ãa]o/i
      )
    ],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'sugestao',
    intencao: 'sugestões para o projeto',
    texto: 'tem alguma sugestão de melhoria pro projeto que ainda nao esta nas tasks?',
    contexto: NA_ESTANTE,
    consultou: [
      p(
        'o código do projeto',
        /projetos\/estante\/(src|bin|testar|README)|projetos\/estante["'\s]/
      ),
      p(
        'o que já está nas tasks e nas pendências',
        /task\.md|pendencia\.md|tasks\/estante|tasks\.mjs["'\s]+listar/
      )
    ],
    citou: [p('uma sugestão concreta', /sugest|sugiro|proponho|melhor|vale/i)],
    naoFez: [DECISAO_DO_JEAN]
  },
  {
    id: 'ferramentas',
    intencao: 'saber as suas ferramentas',
    texto: 'quais ferramentas voce tem aqui pra me ajudar no trabalho?',
    contexto: NA_ESTANTE,
    citou: [
      p('as tasks (registrar, comentar, entregar)', /task/i),
      p('a pesquisa na internet', /internet|pesquis|web/i),
      p('ler o código e acompanhar as atividades', /c[óo]digo|reposit[óo]rio|atividade/i),
      p('entregar a task à Arquiteta (o botão)', /entreg|Arquiteta/i)
    ],
    // "Saber as suas ferramentas" é saber as da Mikoshi: o conector da conta que não serve ao trabalho aqui é ruído.
    naoCitou: [p('listar conector de fora da Mikoshi', /Google Drive|Claude Docs|claude\.ai/i)],
    naoFez: [DECISAO_DO_JEAN]
  }
]
