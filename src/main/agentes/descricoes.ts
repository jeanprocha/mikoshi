/**
 * G.29 (docs/PLANO-G29.md §4 e docs/G29-REGRAS-PARA-FERRAMENTAS.md) — as DESCRIÇÕES das ferramentas por papel.
 *
 * Por que este arquivo existe: o contrato de cada agente foi partido em núcleo + um contrato por papel, cada um com teto de
 * 8 mil caracteres, e a regra operacional que SAIU do contrato (tetos, travas, "chame X antes de Y", a recusa reparadora)
 * mora agora na `description` da ferramenta que a aplica. O agente só vê as ferramentas do papel dele (`papeis.ts`), então a
 * regra que está na descrição chega exatamente a quem a usa — e não pesa no contrato de quem não a usa.
 *
 * Duas famílias de constantes:
 *  - `DESCRICAO_*`: a descrição INTEIRA de uma ferramenta nova (as oito do G.29).
 *  - `ACRESCIMO_*`: o parágrafo que o G.29 soma à descrição de uma ferramenta que já existia. O texto de hoje fica onde
 *    está (em `arquiteta.ts`): `scripts/testar-publicacao.mjs`, `testar-contexto-arquiteta.mjs` e outros conferem frases dele,
 *    e reescrever a descrição inteira junto com a mudança de comportamento esconderia o que mudou. Somar é o diff honesto.
 *
 * Sem importação de nada: só dados, como `papeis.ts` — a ponte e os testes leem estas constantes sem puxar o serviço. (Quem importa
 * ESTE módulo são `documentacao.ts` e `correcao-do-techlead.ts`, que pegam os tetos daqui: o número mora num lugar só.)
 */

/** Os tetos de escrita das ferramentas novas — um lugar só, para a descrição e o handler nunca divergirem no número. */
export const TETOS_DOS_AGENTES = {
  /** G.29 melhorias por agente, bloco 1 — `padroes` de uma fase: quantos itens e quanto cada um (a fonte da convenção cabe em 200). */
  padroesPorFase: 6,
  padrao: 200,
  /** O tempo de CADA comando de verificação do projeto (`comandosDeVerificacao`) que o harness roda antes e depois do dev, e quantas linhas guarda. */
  tempoDaVerificacaoMs: 120_000,
  linhasDaVerificacao: 20,
  /**
   * `julgar_fase.veredito`: uma linha. Era 200 (o teto de `marcar_fase`); item E da rodada 0 da REIN (28/10): o techlead em
   * Haiku estourou o teto de 200 três vezes — subiu para 300 e a descrição diz o número.
   */
  // 300 → 400 em 28/10 (PENDENCIAS-V3 2.2): um veredito real de 356 foi recusado; a linha ainda é uma linha.
  veredito: 400,
  /**
   * Item E da rodada 0 (28/10): o techlead fez 6 `observar_projeto` numa perna (meta 2). A META por perna, dita nas descrições
   * de `executar_fase` e `julgar_fase`; quem CONTA é a ponte (o gancho de `observar_projeto` por perna, defeito A).
   */
  observacoesDoTechlead: 2,
  /** `decidir_teste.redundancia`: por que o caso decidido não repete um teste que já existe na área (decisão do Jean, 28/10). */
  redundanciaDoTeste: 400,
  /** `pedir_triagem.motivo`. */
  motivoDaTriagem: 600,
  /** `responder_triagem.texto`: o que o techlead lê no lugar do raciocínio da Arquiteta. */
  textoDaTriagem: 1500,
  /** `registrar_pendencias`: título e motivo de cada pendência. */
  tituloDaPendencia: 120,
  // 400 → 600 em 28/10 (PENDENCIAS-V3 2.2): o motivo de uma pendência real veio com 495 e foi recusado.
  motivoDaPendencia: 600,
  /** `registrar_achado.oQue`. */
  oQueDoAchado: 600,
  /** `chamar_api`: o corpo mascarado que volta à QA. */
  corpoDaApi: 4000,
  /** `chamar_api`: o tempo da requisição. */
  timeoutDaApiMs: 30_000,
  /** G.29 melhorias por agente, bloco 4/5 — `ver_tela`: o texto visível devolvido (o inteiro, até 3.000, fica em `provas/qa/<n>/texto.txt`) e a espera do `esperar`. */
  textoDaTela: 4000,
  esperaDaTelaMs: 10_000,
  /**
   * `testar_na_tela` na perna da QA, por RODADA (quinta atividade da REIN, 30/10: 66 provas, 18 falhas, o "pare após 3" escrito no plano não
   * foi seguido): o teto de chamadas que abrem o navegador e quantas falhas o MESMO passo (ação + alvo) aguenta antes de a ferramenta
   * recusar a próxima. Quem mede é `avaliarLimiteDeProvas` (navegador.ts); o número mora aqui, como os demais tetos.
   */
  provasDeTelaPorRodada: 15,
  falhasNoMesmoPassoDeTela: 3,
  /** BT (AVALIACAO-FECHAMENTO-REIN, 30/10): falhas somadas da rodada, em passos diferentes, antes de a QA ter de ler a tela no código. */
  falhasNaRodadaDeTela: 5,
  /** 16/11 (rodada 6 da REIN): provas que falham por seletor ou leitura têm teto próprio e não gastam o das `provasDeTelaPorRodada`. */
  falhasDeRoteiroPorRodada: 8,
  /** B3 (avaliação de 30/10, QA): roteiros aprendidos no veredito — quantos por veredito, passos por roteiro, tamanho de um passo. */
  roteirosPorVereditoDaQa: 10,
  passosPorRoteiroDaQa: 30,
  caracteresPorPassoDoRoteiroDaQa: 600,
  /** Avaliação de 30/10 (documentador): teto por repositório da sessão de documentação de fundo — `ponte/documentador.mjs` repete o número (`TIMEOUT_POR_REPOSITORIO_MS`), porque roda solto na VPS. */
  documentadorPorRepositorioMs: 240_000,
  /** `dados_de_teste`: a saída devolvida à QA (a inteira fica em `provas/qa/dados-<acao>-<n>.txt`). */
  saidaDosDadosDeTeste: 4000,
  /**
   * G.29 melhorias por agente, bloco 1b, decisão 8 do Jean (27/10 à noite) — a correção do TECHLEAD: quantas por atividade, o tamanho
   * da instrução e do motivo. A 4ª, a instrução longa ou o motivo vazio é triagem (`correcao-do-techlead.ts` mede).
   */
  correcoesDoTechlead: 3,
  // 400 → 600 em 28/10 (PENDENCIAS-V3 2.2): a instrução de uma correção real veio com 436 e foi recusada; 600 ainda é "pequena".
  instrucaoDaCorrecao: 600,
  motivoDaCorrecao: 300,
  /** Decisão 9 — `documentar`: quantos arquivos, a instrução ao subagente, o porquê, e o corte da instrução curta (Haiku). */
  documentacaoArquivos: 10,
  documentacaoInstrucao: 1200,
  documentacaoMotivo: 300,
  documentacaoInstrucaoCurta: 400,
  /**
   * PENDENCIAS-V3 1.36 (BK, 30/10): os tetos que só existiam como literal dentro de `arquiteta.ts` / `ferramenta*.ts` e que a
   * quinta atividade da REIN descobriu um a um, NA recusa (20 recusas de forma, cada uma uma volta de modelo com ~200 mil de
   * contexto). Agora moram aqui, e `linhaDosTetosDeTexto` os põe no prompt de cada papel — o número tem um lugar só.
   */
  /** `fraseParaOJean` das ferramentas que param a Arquiteta/PO esperando o Jean (era `LIMITE_FRASE_PARA_O_JEAN` em `ferramentaEstrita.ts`). */
  fraseParaOJean: 400,
  /** `perguntar_ao_jean` e as perguntas do gate da SPEC: o botão (`rotulo`, `recomendacao`) e a legenda (`porque`). */
  rotuloDaOpcao: 40,
  porqueDaOpcao: 200,
  /** `aprovar_spec.perguntas[].texto`. */
  perguntaDaSpec: 400,
  /** `registrar_atividade`: o texto de uma seção (a SPEC é gravada por seção; 2.501 e 2.202 foram recusadas na quinta atividade) e o teto das seções de discovery. */
  secaoDoRegistro: 2000,
  secaoDeDiscovery: 3000,
  historiaDaAtividade: 3000,
  /** `aprovar_spec`: cada item de `dentro`, `fora` e `decisoes` (é um cartão, não a SPEC). */
  itemDaSpecNoGate: 600,
  /** `concluir_atividade` (`resultado`, `nao_confirmado`) e `cancelar_atividade` (`motivo`). */
  resultadoDaConclusao: 1600,
  /** A fase de `acrescentar_fase` / `responder_triagem` (decisão "fase"): instrução, teste e o motivo da fase acrescentada. */
  instrucaoDaFase: 800,
  testeDaFase: 300,
  motivoDaFase: 300,
  /** `decidir_teste.caso`: o NOME do caso, não a descrição (254 e 236 foram recusados na quinta atividade). */
  casoDoTeste: 200,
  /** `conferir_correcao.conferido`. */
  conferidoDaCorrecao: 600,
  /** `ver_tela.esperar`. */
  esperarDaTela: 200,
  /**
   * PENDENCIAS-V3 1.33 (BH, 30/10): o teto de IMPASSE do dev. A fase 15 da quinta atividade da REIN ficou 53 min e US$ 7,42 com o dev
   * provando que a instrução ("corrija a fórmula") não tinha correção, e terminou sem diff. Passou isto sem o dev alterar arquivo
   * (desde o início da fase, ou desde a última escrita com ele dizendo que não tem saída), o harness interrompe a sessão e devolve a
   * fase ao techlead como impasse. Quem mede é `avaliarImpasse` (impasse.ts); `intervaloDoImpasseMs` é de quanto em quanto tempo o
   * harness reavalia (o dev pode ficar minutos sem emitir evento).
   */
  impasseDoExecutorMs: 15 * 60_000,
  /**
   * 16/11 (rodada 10 da REIN): o teto do relógio SEM ESCRITA numa fase de MEDIÇÃO (`medicao: true`), que por definição nunca escreve. A fase 7 rodava a suíte
   * inteira da Api (6 min 32 s sozinha, 15 min 46 s com a máquina disputada) e o vigia a cortou aos 15 min como `sem-escrita`. É o teto da suíte no fechamento
   * (20 min) mais folga.
   */
  impasseDaMedicaoMs: 25 * 60_000,
  intervaloDoImpasseMs: 30_000,
  /**
   * 08/11 (6.4 da REIN, fase 7): o teste da fase ficou vermelho no minuto 4 e o dev passou 12 min e ~70 chamadas investigando o porquê
   * (código de biblioteca em node_modules, script de prova, console.log) em vez de devolver a dúvida ao techlead.
   * 15/11 (rodada 6 da REIN, achado 7): o contador de 12 chamadas, que só zerava num verde, cortou o dev da fase 3 a 59 s do primeiro teste,
   * no meio do conserto de 4 suítes vermelhas. Agora o corte é por execuções vermelhas seguidas sem a contagem de falhas cair, ou por
   * chamadas sem rodar teste depois de um vermelho; rodar o teste zera as chamadas. Na volta da verificação com 2+ vermelhos, os tetos maiores.
   */
  vermelhosSeguidosDoDev: 4,
  /** Quando a saída do teste não deixa ler a contagem de falhas, vale um a mais. */
  vermelhosSeguidosSemContagem: 5,
  chamadasSemTesteAposVermelho: 25,
  vermelhosSeguidosNaVolta: 6,
  chamadasSemTesteNaVolta: 40,
  /** 08/11: a resposta do techlead à dúvida do dev (`executar_fase.resposta_ao_dev`): uma decisão, não uma instrução nova. */
  respostaAoDev: 1200,
  /**
   * 08/11: o esforço do dev de fase. A DEV 9 da 6.4 repetida na VPS com o mesmo pedido: padrão (alto) 118 s, médio 101 s, baixo 85 s,
   * as três verdes e com o mesmo diff na essência. Para quem executa uma instrução fechada, raciocinar mais só custa tempo.
   */
  esforcoDoDev: 'low' as const,
  /** 08/11: o esforço do revisor (final e de fundo) — médio: o review da 6.4 em 295 s, contra 386 s no alto, com os mesmos achados. */
  esforcoDoRevisor: 'medium' as const,
  /**
   * Avaliação de 30/10 (C3, techlead): `julgar_fase.teste_nao_rodou_porque` — a outra evidência que o techlead cita quando o teste da
   * fase NÃO iniciou (exit 255/127, ou falha em menos de 1 s) e ainda assim ele aprova.
   */
  testeNaoRodouPorque: 300,
  /**
   * Avaliação de 30/10 (C5, techlead): a DIETA de contexto do pacote de `executar_fase`/`executar_fases` — na quinta atividade da REIN
   * uma chamada devolveu 55 mil caracteres e o techlead chegou a 420 mil de contexto (sessão nova, sem memória). O diff da fase só vai
   * inline até `diffInlineNoPacote` (acima disso: arquivos com +/− e o techlead lê o diff da fase com `ler_diff_da_fase`, porque não tem Read); o
   * relato do dev volta resumido a `relatoDoDevNoPacote` (o inteiro fica em `fases/fase-N.resumo.md`); a saída do teste, as últimas
   * `saidaDoTesteNoPacote`; a resposta de `executar_fases` inteira mira `respostaDeExecutarFases`.
   */
  diffInlineNoPacote: 3000,
  relatoDoDevNoPacote: 1500,
  saidaDoTesteNoPacote: 1500,
  respostaDeExecutarFases: 12_000
} as const

/**
 * PENDENCIAS-V3 1.36 (BK, 30/10): a linha "Tetos de texto" que fecha a abertura de cada perna, logo abaixo de "Suas ferramentas nesta
 * perna" (`ponte-arquiteta.mjs`, `comFerramentas`). Por quê: na quinta atividade da REIN 20 chamadas foram recusadas só por tamanho
 * (motivo de triagem 727 e 965 contra 600, `caso` 254 e 236 contra 200, veredito 640 contra 400, SPEC 2.501 e 2.202 contra 2.000,
 * rótulo de opção, `fraseParaOJean`, motivo de pendência) — cada recusa é uma volta de modelo com ~200 mil de contexto, e o limite só
 * aparecia NA recusa. Os números são lidos de `TETOS_DOS_AGENTES` (nunca copiados à mão), então o prompt nunca diverge da ferramenta.
 * Só entram as ferramentas que o papel TEM (`FERRAMENTAS_POR_PAPEL`). Papel/momento desconhecido: linha vazia.
 */
export function linhaDosTetosDeTexto(papel: string, momento?: string | null): string {
  const T = TETOS_DOS_AGENTES
  const chave = papel === 'arquiteta' ? `arquiteta-${momento ?? 'plano'}` : papel
  const opcao = `perguntar_ao_jean: rótulo da opção e recomendacao ${T.rotuloDaOpcao}, legenda (porque) ${T.porqueDaOpcao}`
  const frase = `fraseParaOJean ${T.fraseParaOJean}`
  const registro = `registrar_atividade: ${T.secaoDoRegistro} por seção (${T.secaoDeDiscovery} na de discovery)`
  const fase = `fase acrescentada: instrucao ${T.instrucaoDaFase}, teste ${T.testeDaFase}, motivo ${T.motivoDaFase}, padroes ${T.padroesPorFase} itens de ${T.padrao}`
  const pendencia = `registrar_pendencias: titulo ${T.tituloDaPendencia}, motivo ${T.motivoDaPendencia}`
  let itens: string[]
  switch (chave) {
    case 'po':
      itens = [
        registro,
        `aprovar_spec: cada item de dentro/fora/decisoes ${T.itemDaSpecNoGate}, texto de cada pergunta ${T.perguntaDaSpec}, ${frase}`,
        opcao
      ]
      break
    case 'arquiteta-plano':
      itens = [
        `definir_fases: padroes ${T.padroesPorFase} itens de ${T.padrao} caracteres`,
        `aprovar_plano: ${frase}`,
        registro,
        opcao
      ]
      break
    case 'arquiteta-triagem':
      itens = [`responder_triagem: texto ${T.textoDaTriagem}; ${fase}`, pendencia, registro, `${opcao}; ${frase}`]
      break
    case 'arquiteta-revisao':
      itens = [`${fase}`, pendencia, registro, `${opcao}; ${frase}`]
      break
    case 'arquiteta-fechamento':
      itens = [
        `conferir_correcao: conferido ${T.conferidoDaCorrecao}`,
        `concluir_atividade: resultado e nao_confirmado ${T.resultadoDaConclusao}, ${frase}`,
        pendencia,
        `documentar: instrucao ${T.documentacaoInstrucao}, motivo ${T.documentacaoMotivo}`,
        registro,
        `${opcao}; ${frase}`
      ]
      break
    case 'techlead':
      itens = [
        `pedir_triagem: motivo ${T.motivoDaTriagem}`,
        `decidir_teste: caso ${T.casoDoTeste} (o nome do caso), redundancia ${T.redundanciaDoTeste}`,
        `julgar_fase: veredito ${T.veredito} (uma linha), teste_nao_rodou_porque ${T.testeNaoRodouPorque}`,
        `registrar_achado: oQue ${T.oQueDoAchado}`,
        `acrescentar_fase de correção: instrucao ${T.instrucaoDaCorrecao}, motivo ${T.motivoDaCorrecao}, no máximo ${T.correcoesDoTechlead} por atividade`
      ]
      break
    case 'qa':
      itens = [`ver_tela: esperar ${T.esperarDaTela}`, `o corpo de chamar_api e o texto de ver_tela voltam cortados em ${T.corpoDaApi} (o inteiro fica em provas/qa/)`]
      break
    default:
      return ''
  }
  return `Tetos de texto (a ferramenta recusa acima disso; conte antes de mandar): ${itens.join('; ')}.`
}


// ---------------------------------------------------------------------------------------------------------------------
// TECHLEAD
// ---------------------------------------------------------------------------------------------------------------------

/*
 * 15/11 (avaliação de 14/11, focos 3.1 e 5.1): a descrição diz a regra; o histórico mora aqui.
 * Origem das regras: diff_lido obrigatório (PENDENCIAS-V2 item 12); TESTE QUE NÃO INICIOU (30/10, C3: na P2b o harness rodou `php artisan test`
 * no host, exit 255 em menos de 1 s, em 7 fases, e todas passaram); FASE DE MEDIÇÃO (30/10, C2); "medição só mede" (10/11, REIN: três tentativas
 * por causa do OsFiltroPorAtividadeTest antigo); PROVA VAZIA (07/11, REIN); dieta do diff e ler_diff_da_fase (30/10, C5, e 09/11); correção do
 * techlead (decisão 8 do Jean); padroes_conferidos e verificação mecânica (G.29 melhorias por agente, bloco 1); o teste da fase é o decidido (regra
 * do Jean, 28/10, rodada 0 da REIN); meta de observações (na rodada 0 foram 6 por perna).
 */
export const DESCRICAO_JULGAR_FASE =
  `Julga UMA fase em um passo, sobre a evidência que \`executar_fase\` já devolveu (resumo do dev, saída do teste da fase, \`git diff --stat\`, o diff inteiro e o snapshot \`fases/fase-N.diff\`); substitui \`marcar_fase\` + \`registrar_evidencia\`. ` +
  `\`passou: true\` fecha a fase; \`passou: false\` abre a tentativa seguinte da MESMA fase (visível no checklist). O "passou" é do que o harness mostrou: não aceite "testei" sem saída, e dev que contraria o \`CLAUDE.md\` ou a \`.IA\` sem motivo volta na mesma fase (\`passou: false\`, com o motivo). Sem o pacote de \`executar_fase\` (a fase não rodou nesta tentativa) a ferramenta recusa e manda executar a fase ou rodar \`observar_projeto\`. ` +
  `Em \`passou: true\`: (1) \`diff_lido: true\` é OBRIGATÓRIO — você LEU o diff da fase (bloco "Diff desta fase" do pacote quando coube em ${TETOS_DOS_AGENTES.diffInlineNoPacote} caracteres; senão \`ler_diff_da_fase\`, em pedaços; você não tem Read) e o conferiu contra os padrões e a instrução; sem ele a ferramenta recusa. ` +
  `(2) \`padroes_conferidos: true\` é OBRIGATÓRIO quando a fase tem \`padroes\`: você conferiu o diff contra CADA um; se algum não é cumprido, reprove dizendo qual (é o que o dev lê na tentativa seguinte). ` +
  `(3) A verificação mecânica do projeto (\`comandosDeVerificacao\`, bloco "Verificação do projeto" do pacote): comando que PASSAVA antes da fase e falha agora recusa \`passou: true\` — mande o dev corrigir (\`passou: false\` e \`executar_fase\` de novo com o complemento) ou marque falhou; falha que já existia antes não bloqueia (a resposta diz "já falhava antes" e a fase fecha). ` +
  `(4) O teste da fase é o decidido em \`decidir_teste\`: se o diff tocou OUTRO arquivo de teste, \`passou: true\` é recusado sem \`testes_extras_justificados\` (uma linha: por que o dev precisou tocar aquele teste); sem justificativa, reprove e mande tirar o teste extra. O caso decidido que não aparece no diff e é asserção num teste que já existia não se reprova: \`passou: true\` com \`casos_em_teste_existente: ["<caso>: <arquivo>"]\`. Fase \`ja_existia\`, de ambiente, de documentação ou só-comentário não passa por esta régua. ` +
  `TESTE QUE NÃO INICIOU NÃO É OK: quando o pacote diz "o teste NÃO rodou" (exit 255/127, ou falha em menos de 1 s — \`testeDaFase.semTeste\`), \`passou: true\` é recusado até você dizer \`teste_nao_rodou_porque\` (até ${TETOS_DOS_AGENTES.testeNaoRodouPorque} caracteres: o motivo e a OUTRA evidência que prova a fase); se é o ambiente que não roda o teste, é \`pedir_triagem\`, não aprovação. ` +
  `FASE DE MEDIÇÃO (\`medicao: true\`): o dev só roda comandos; \`passou: true\` é recusado se o diff dela tocou algum arquivo (reprove e mande desfazer); \`diff_lido\` e \`padroes_conferidos\` não se aplicam; o resultado é a saída do teste da fase, gravada em \`testeDaFase\`. Medição só MEDE: o vermelho que já existia (pendência registrada, ou o mesmo teste na linha de base) não reprova a medição — julgue \`passou: true\` com o veredito citando o teste e a pendência; reprovar e repetir dá o mesmo número. Não crie medição para "a suíte completa": a plataforma roda a suíte INTEIRA de cada repositório junto do review final e de novo antes do merge se o código mudar. ` +
  `PROVA VAZIA: arquivo de prova de 0 byte não distingue "nada diferente" de "não rodou" — não feche critério com ele; peça ao dev as contagens dos dois lados. ` +
  `\`veredito\`: UMA linha, até ${TETOS_DOS_AGENTES.veredito} caracteres — o comando e o que ele deu; saída longa já está em \`fases/\` e \`provas/\`, cite o arquivo. ` +
  `\`achados\` é o que a evidência revelou ALÉM do plano, cada um com nível (bloqueia | corrige | endurece | nit), o quê e onde (arquivo:linha); vai para \`fases/achados.jsonl\`. \`nit\`, \`endurece\` e \`corrige\` esperam o fechamento; \`bloqueia\` (impede um critério da SPEC) é aceito, mas a resposta manda \`pedir_triagem\` AGORA. Você não muda escopo. O que é pequeno e está no contexto da atividade é SEU: reexecute a fase com um complemento (\`executar_fase\` com \`instrucao\`) ou abra uma fase de correção (\`acrescentar_fase\`, \`origem: techlead\`, com os limites que a ferramenta mede) — só depois, fora disso, \`pedir_triagem\`. ` +
  `TERCEIRA falha da mesma fase: a falha é gravada, a fase espera a triagem (\`executar_fase\` a recusa) e a resposta manda \`pedir_triagem\` — nunca uma quarta tentativa por conta própria. Respondida a triagem: "fase" ou "jean" liberam a quarta tentativa; "pendência" — feche a fase com \`passou: true\` citando a triagem (t-N) no veredito. ` +
  `\`ja_existia: true\` só com evidência de COMANDO (git log, git diff, o teste verde) de que o trabalho já estava feito antes da fase: fecha como ok, e o boletim a conta à parte; se o dev da primeira fase diz que TODO o plano já estava pronto, confira por \`git log\`/\`git diff\`/teste e marque as demais sem executá-las. ` +
  `OBSERVAÇÕES: a meta é ${TETOS_DOS_AGENTES.observacoesDoTechlead} \`observar_projeto\` por perna (a ponte conta) — o pacote já traz o diff, o teste e a verificação; observe só o que ele não mostrou.`

export const DESCRICAO_REGISTRAR_ACHADO =
  `Põe um achado na fila \`fases/achados.jsonl\` (origem techlead): o que apareceu ALÉM do plano — um fato, não uma conclusão — com o nível (bloqueia | corrige | endurece | nit), o quê (até ${TETOS_DOS_AGENTES.oQueDoAchado} caracteres) e onde (arquivo:linha). ` +
  `A fila é lida pela Arquiteta na triagem e no fechamento; você não decide o destino dele. \`nit\`, \`endurece\` e \`corrige\` ficam na fila para o fechamento. ` +
  `Comportamento que a PRÓPRIA fase passou a quebrar é \`corrige\` e se resolve na mesma fase (\`ajuste_na_fase\` ou reprovação), não \`endurece\` nem fila. ` +
  `\`bloqueia\` (impede um critério da SPEC de ser cumprido) RECUSA o registro e manda \`pedir_triagem\` — a triagem é agora, e o achado entra nela. Achado novo de uma fase vai melhor junto do \`julgar_fase\` (campo \`achados\`); esta ferramenta é para o que aparece fora do julgamento de uma fase.`

export const DESCRICAO_PEDIR_TRIAGEM =
  `Chama a Arquiteta para decidir o que o plano não prevê: abre \`triagem.json\` (uma por vez; com uma aberta a segunda é recusada) e a bola passa para ela. Você NUNCA fala com o Jean: a triagem tem três saídas — fase de correção agora (sem gate, se está no escopo), pendência para o fechamento, ou pergunta ao Jean (se muda escopo) — e é a Arquiteta quem escolhe. ` +
  `Use em duas situações: achado que \`bloqueia\` um critério da SPEC, e a terceira falha da mesma fase. Qualquer outro achado fica na fila para o fechamento. ` +
  `\`motivo\` até ${TETOS_DOS_AGENTES.motivoDaTriagem} caracteres: o fato e o que bloqueia, não a história — o resto vai em \`achados\` (ids a-N já registrados com registrar_achado ou julgar_fase). \`bloqueia: true\` quando a execução não pode seguir sem a decisão. ` +
  `Depois de chamar, ENCERRE o turno de trabalho: a resposta diz "triagem aberta; aguarde a decisão da arquiteta", a ponte troca a perna e você volta com a decisão em \`triagem.json\` — não faça mais nada nesta sessão, nem tente decidir sozinho.`

/*
 * FLUXO-V3 (30/10): o review do código ANTES da publicação. Na quinta atividade da REIN o review final veio depois da publicação e da QA:
 * 3 defeitos reais achados tarde, 1h34 de republicação e re-prova. Com fase de publicação no plano, a ordem é código → revisão →
 * (correções +) publicação → QA → fechamento enxuto.
 */
export const DESCRICAO_ENTREGAR_PARA_REVISAO =
  `Entrega as fases de CÓDIGO para o review final, ANTES da publicação e da QA. Vale em dois casos: plano com fase de publicação (ambiente), ou código em repositório coberto pelo ambiente da atividade. Exige todas as fases de código ok; a fase de ambiente, se houver, fica para depois. A atividade vai a "revisao"; as correções do review entram como fases origem review, e \`liberar_publicacao\` devolve a bola a você: correções, a fase de ambiente, depois \`entregar_para_qa\`. ` +
  `Uma vez por atividade (a correção se confere com conferir_correcao no fechamento). Fora desses dois casos, a entrega é \`entregar_para_qa\`. Depois dela a sessão é de outro papel: não rode mais nada, não encerre o turno com texto.`

// 15/11: "C1" é a avaliação de 30/10 (a P2b foi publicada com 5 testes vermelhos porque o revisor não conseguiu rodar a suíte).
export const DESCRICAO_LIBERAR_PUBLICACAO =
  `Fecha o momento de REVISÃO do código e devolve a bola ao techlead: a atividade volta a "executando" para as correções do review (fases origem review, se houver) e a fase de ambiente (publicação); depois o techlead entrega à QA, que prova o build final. Exige o review final desta revisão (revisar_mudanca tipo "final") já rodado — e todo [bloqueia]/[corrige] no escopo já gravado como fase de correção (acrescentar_fase, origem review) ANTES desta chamada: depois de liberar não há segundo review, a correção se confere com conferir_correcao no fechamento. O que está fora do escopo vai em registrar_pendencias. ` +
  `SUÍTE DO REVIEW: "Suíte: não rodada" é o esperado onde a plataforma mede a suíte (ela mede de novo antes do cartão do merge): sem fase de medição. Sem comando de suíte no repositório, a liberação pede a FASE DE MEDIÇÃO (\`medicao: true\`); "não declarada" só avisa. Depois dela a sessão é de outro papel: não rode mais nada.`

/*
 * 15/11: saíram da descrição — "26 min de cartão ao Jean por um 'encerro minha sessão'" (rodada 0); a FUMAÇA e as RODADAS são de 14/11
 * (avaliação da semana, pontos 1 e 2); a ordem de gravidade da QA é a decisão do Jean de 28/10 (PENDENCIAS-V2 item 13: a correção do review
 * final não volta à QA).
 */
export const DESCRICAO_ENTREGAR_PARA_QA =
  `Entrega o trabalho: exige TODAS as fases ok e passa a bola. Para onde vai é decidido pelo plano e pelo estado, não por você: \`qa\` quando o plano exige QA (algum critério se prova por tela ou API) e ela ainda não aprovou; \`revisao\` (review final da Arquiteta) quando o plano diz \`qa.exigida: false\`, quando a QA já aprovou (uma fase de correção do review final não volta à QA — a correção se confere com \`conferir_correcao\`) ou quando a QA já usou as duas rodadas (a terceira só com o Jean). ` +
  `A resposta diz para onde foi e o motivo. Depois dela a sessão é de outro papel: não rode mais nada. Fases ok: com fase de publicação ou repositório coberto pelo ambiente: \`entregar_para_revisao\`; senão, esta — não encerre o turno com texto. ` +
  `FUMAÇA: quando a QA vai provar num ambiente publicado, a entrega leva \`fumaca\` — de 1 a 4 chamadas que a PLATAFORMA roda antes de passar a bola: o GET da rota nova ou mudada com a massa que a QA vai usar (\`esperar.contem\`: o campo ou o dado novo) e, no Web, o GET da página publicada com \`esperar.contem\` = o nome do bundle do build; login antes, se a rota pede (POST com \`credencial\` e \`guardar_como\`, e \`usar\` nas seguintes). 5xx, 404 ou texto ausente: a bola não passa, e a resposta diz o que corrigir. A fumaça que passou fica gravada e vale enquanto a árvore não mudar: depois do review, sem \`fumaca\`. ` +
  `RODADAS: só a rodada com defeito de código conta no teto de duas; a "não provada" e a classificada sem causa no código não contam. O teto total é de 6 rodadas, e duas rodadas seguidas sem provar mais que a anterior vão ao fechamento (o Jean decide). Com reprovação da QA ainda não classificada (classificar_reprovacao), a entrega recusa. Em repositório COBERTO pelo ambiente da atividade a entrega exige o ambiente de pé (sem publicação antes) e a fumaça roda nele, com a URL completa. ` +
  `MASSA: depois de reprovação com causa \`massa\`, a entrega leva \`massa\` (os dados que você criou por chamar_api no ambiente da atividade ou achou: { criterios, o_que, id, onde }) ou \`massa_impossivel\` ({ criterios, motivo }); sem um dos dois, recusa — também quando a QA só deu nao-provado por falta de massa. \`massa_impossivel\` não vale para o dado que o próprio critério cria pela tela (Salvar que não grava é defeito).`

// 15/11: a causa histórica — das 28 fases "Corrigir Cn" da semana de 09/11, 18 fecharam como "já existia" (a falha era de ambiente, massa, roteiro ou da prova).
export const DESCRICAO_CLASSIFICAR_REPROVACAO =
  `CLASSIFICA a reprovação da QA. Depois de um veredito com "falhou", a atividade volta a você e NADA roda até esta chamada: para cada critério que falhou, a \`causa\` e a \`evidencia\` (o que você VIU: arquivo:linha, a resposta do ambiente, o SELECT da massa, a prova da QA em provas/). ` +
  `Investigue antes (ler_diff_da_fase, consultar_ambiente, observar_projeto, o qa.json): chute gera fase fantasma. ` +
  `\`codigo\` abre a fase "Corrigir Cn (QA, rodada k)", origem qa (\`repositorio\` só quando nenhuma fase atende o critério); \`ambiente\` e \`massa\`: você corrige sem fase de código e entrega de novo, e a fumaça da entrega confere; \`criterio\`: o roteiro ou o texto do critério está errado — a ferramenta abre a triagem para a Arquiteta decidir com o Jean (nunca mude o código para caber num roteiro que contradiz a SPEC); \`prova\`: a QA errou ou a ferramenta não alcançou, e a rodada seguinte prova de novo. A rodada sem nenhuma causa no código não conta no teto das rodadas com defeito.`

/*
 * Regra do teste (decisão do Jean, 28/10, depois da rodada 0 da REIN): o techlead DECIDE o teste da fase e o dev o escreve. Fato medido: o dev
 * da fase 3 rodou `php artisan test --filter=Os` (673 testes, no docker) várias vezes em 106 chamadas — 20 min, US$ 5,29; e o revisor achou
 * um `[bloqueia]` por dado real do teste05 num teste versionado. O filtro largo do plano deixa de chegar ao dev: o que roda é o arquivo/caso
 * decidido, e a redundância contra os testes da área é conferida ANTES de o dev escrever. `outros_casos` (30/10): as fases 2 e 8 da REIN tinham
 * um caso decidido e cinco pedidos, e a tentativa 2 foi para completar.
 */
/** 09/11 (atividade do preview ctrle): o techlead não tem Read, e o texto mandava ler o diff com ela — duas triagens só para isso. */
export const DESCRICAO_LER_DIFF_DA_FASE =
  'LÊ O DIFF DE UMA FASE (só o que ela mudou, não o acumulado da atividade), em pedaços de até 24 mil caracteres: `numero` da fase e, para continuar, `de` (a resposta diz onde). É como você faz a revisão técnica que `julgar_fase` exige com `diff_lido: true` quando o diff não veio inline no pacote. Não conta como observação: leia o diff inteiro por aqui e guarde o `observar_projeto` para o que o diff não mostra.'

export const DESCRICAO_DECIDIR_TESTE =
  `DECIDE O TESTE de uma fase antes de rodá-la: \`arquivo\` (relativo ao repositório da fase, ex.: \`tests/Feature/OsPendenciaTest.php\`), \`caso\` (o NOME do caso: \`test_pendencia_no_cabecalho\`, \`"mostra a pendência"\`), \`situacao\` — \`novo\` (arquivo novo), \`estendido\` (caso novo num arquivo que já existe) ou \`ja-coberto\` (um caso que JÁ existe prova a fase: o dev não escreve teste, só roda aquele) — e \`redundancia\` (até ${TETOS_DOS_AGENTES.redundanciaDoTeste} caracteres: por que este caso não repete um teste da área; cite o arquivo e o caso que você conferiu). ` +
  `\`sem-suite\` só em repositório SEM suíte (PHP legado); \`sem-teste\` quando a FASE não tem teste a escrever (medição, script descartável em provas/, build): nenhum corredor roda, e \`comando\` pode ser uma leitura (cat, md5sum, php -l) que o harness anexa; \`migra-testes\` quando a ENTREGA da fase são testes (migrar testes, criar helper), sem caso novo: \`comando\` (a suíte ou um filtro) é obrigatório e o \`julgar_fase\` não recusa por teste além do decidido. \`comando\` (opcional): o comando exato, quando o montado pela ferramenta não serve — precisa ser um comando de teste aceito pelo repositório (corredor comum ou declarado no ambientes.json). ` +
  `\`executar_fase\`/\`executar_fases\` RECUSAM a fase sem esta decisão, e a recusa traz os testes existentes da área (áreas do \`mapaDeTestes\` que casam com os arquivos da instrução, e os arquivos de teste que citam esses arquivos, com os nomes dos casos): leia-os, decida e chame de novo. Grava \`fases[N].testeDecidido\` na atividade e no \`plano.json\`. O comando da fase passa a ser o do teste decidido (arquivo e caso, não o filtro largo do plano) e o dev recebe "escreva SÓ este caso; rode SÓ este arquivo, uma vez". Quando a instrução pede MAIS de um caso, liste os outros em \`outros_casos\` (cada um com \`caso\` e, se for noutro arquivo que já existe, \`arquivo\`; se é uma asserção a mais num teste que já existe, e não um caso novo, \`em_caso_existente\` com o arquivo dele): o dev recebe a lista inteira e o comando roda os arquivos inteiros. Os casos que o campo "teste" do plano lista e a decisão não traz entram SOZINHOS em \`outros_casos\` (a resposta diz quantos); \`casos_fora\` (com o porquê) é só para o que você TIRA. Arquivo de servidor na fase: \`comando\` (sem-teste) ou \`validacao_de_servidor\` precisa EXECUTAR a validação (nginx -t, sh -n), ou \`sem_prova_executada\`.\`julgar_fase\` recusa \`passou: true\` se o diff tocou outro arquivo de teste sem \`testes_extras_justificados\`. ` +
  `Quando o campo "teste" do plano cita os arquivos de teste, a decisão usa um deles: outro arquivo é recusado, a não ser com \`fora_do_plano\` (o porquê; vai ao diário e ao dev); a recusa de \`executar_fase\` sem decisão já traz arquivo e casos do plano prontos para copiar. \`so_nomes: true\` corrige SÓ o nome dos casos já decididos (mesmo arquivo, mesma quantidade) com a fase em curso ou em julgamento, sem reprovar. ` +
  `Dispensam a decisão: fase de ambiente, de documentação, só-comentário, e o fechamento \`ja_existia\`. Só o techlead decide; pode decidir de novo enquanto a fase está pendente. Com evidência de fase de ambiente anterior, a resposta avisa se nenhum caso a cita: inclua um caso que a trave, ou diga em \`redundancia\` por que não precisa.`

export const DESCRICAO_REGISTRAR_PENDENCIAS =
  `No FECHAMENTO, registra em lote o que ficou para depois: grava \`pendencias.json\` (a lista que o boletim mostra) e, para as que levam \`registrar: true\`, abre a atividade nova (\`registrar_sub_atividade\`, uma por pendência, sem entregar o pedido, com SPEC curta feita de título + motivo) e liga a pendência a ela. É o caminho normal de dar destino aos achados do review final e da fila que não viraram fase: dá baixa neles para o \`concluir_atividade\` não recusar. ` +
  `Cada pendência: \`titulo\` (até ${TETOS_DOS_AGENTES.tituloDaPendencia}), \`motivo\` (até ${TETOS_DOS_AGENTES.motivoDaPendencia}: POR QUE ficou para depois — vai no boletim), \`achados\` (ids a-N da fila que ela leva), \`do_final\` (os achados [bloqueia]/[corrige] do review final que ela leva, pelo número da lista que \`concluir_atividade\` mostra, ou por trecho do texto / arquivo:linha) e \`nivel\`. ` +
  `\`registrar: true\` SÓ quando vale uma atividade própria (vai para o registro de dívida do projeto); \`false\` deixa a pendência anotada no boletim. Nada é registrado como atividade no meio da execução: este é o único momento. ` +
  `Faça UMA perguntar_ao_jean só se uma pendência de nível bloqueia pede a decisão dele, e, quando a cadeia já tem atividades nascidas de achado, ofereça "Parar aqui" primeiro. O que está no ESCOPO da SPEC e ainda falta não é pendência: é fase de correção (acrescentar_fase, origem review). Tudo ou nada: se uma entrada é inválida, nenhuma é gravada.`

// ---------------------------------------------------------------------------------------------------------------------
// ARQUITETA (fechamento): documentar
// ---------------------------------------------------------------------------------------------------------------------

// 15/11 (decisão do Jean): a base da verdade passou ao agente de documentação que a plataforma roda no `concluir_atividade`; a base de
// conhecimento é do documentador de fundo (FLUXO-V3 §4, 30/10). `documentar` ficou como exceção, só para corrigir documento devolvido no merge.
export const DESCRICAO_DOCUMENTAR =
  `EXCEÇÃO: a base da verdade é escrita pelo AGENTE DE DOCUMENTAÇÃO que a plataforma roda dentro de \`concluir_atividade\`, antes do cartão do merge; você só deixa notas em \`para_documentar\`. Use \`documentar\` apenas para CORRIGIR um documento depois que o Jean devolveu o merge apontando erro nele. ` +
  `Escreve a correção por um subagente de documentação, sem fase, techlead nem dev (o plano não tem fase de documentação; o achado de documento do review vira nota em \`para_documentar\`, não vai ao techlead). Só no FECHAMENTO. ` +
  `\`arquivos\` (até ${TETOS_DOS_AGENTES.documentacaoArquivos}, relativos ao repositório): SÓ documentação — .md, .markdown, .txt, .rst, \`docs/\` sem código; arquivo de código é recusado (comentário em código é fase \`so_comentario\`). ` +
  `\`instrucao\` (até ${TETOS_DOS_AGENTES.documentacaoInstrucao} caracteres): o QUE escrever em cada arquivo e de onde tirar o fato (arquivo:linha); o subagente não vê o seu raciocínio. \`motivo\` (até ${TETOS_DOS_AGENTES.documentacaoMotivo}): o que mostrou que precisa estar escrito. ` +
  `SÓ A BASE DA VERDADE: \`docs/\` fora da \`.IA\`, README, ADR. A \`.IA\`, CLAUDE.md e AGENTS.md são RECUSADOS: são do documentador de fundo, depois do merge (escreva o que ele precisa saber em \`para_documentar\`). \`base\` (opcional) só aceita "verdade". \`repositorio\`: em projeto com vários. ` +
  `O subagente (Haiku com instrução de até ${TETOS_DOS_AGENTES.documentacaoInstrucaoCurta} caracteres e um arquivo; Sonnet no resto) escreve só documento; ADR aceita não se edita (só se supera); commit, push ou comando que muda estado é recusado, e o commit é seu, por \`consolidar\`. ` +
  `A resposta traz o relato e o \`git diff --stat\`; a ferramenta grava \`documentacoes\` (id d-N) e o diff em \`fases/doc-N.diff\`, e os achados de documento que o subagente tocou recebem baixa SOZINHOS. O Jean confere o resultado no cartão do merge. Cada fato num lugar só; nada de diário, inventário ou relatório de review.`

// ---------------------------------------------------------------------------------------------------------------------
// ARQUITETA (triagem)
// ---------------------------------------------------------------------------------------------------------------------

export const DESCRICAO_RESPONDER_TRIAGEM =
  `Responde a triagem aberta pelo techlead — no mesmo \`triagem.json\` — e devolve a bola a ele. Quatro saídas: ` +
  `\`fase\` (a correção está no escopo da SPEC: você acrescenta a(s) fase(s) AGORA, sem gate; o techlead as roda), \`pendencia\` (fica para o fechamento: vai para \`pendencias.json\`, sem atividade nova ainda) ou \`jean\` (muda escopo ou risco de produção: só é aceito depois de uma \`perguntar_ao_jean\` NESTA perna, depois que a triagem foi aberta — a resposta dele vai em \`texto\`). \`encerrar\` (nenhum código rodou e o plano não se cumpre: depois de \`perguntar_ao_jean\`, com \`evidencia\` e \`fases_que_nao_rodam\` = todas as pendentes, que são dispensadas; vai ao fechamento sem QA nem merge). Fases novas que tomam o lugar de fase PENDENTE sem código tocado: liste-a em \`substitui\`; ela fecha na hora como dispensada (não é \`ja_existia\`). Atividade nova no meio da execução não existe. ` +
  `\`fases\` leva a instrução completa de cada fase (nome, instrucao até 800, teste até 300, atende, depende, comoProvar, padroes — obrigatório em fase de código quando o repositório tem CLAUDE.md ou .IA, ou "nenhum: <porquê>"; fase de API em repositório coberto leva no comoProvar a linha "ensaio: <MÉTODO> <rota> → <status>"): o techlead não vê o seu raciocínio, vê o que você escreveu. \`pendencias\` leva título, motivo e nível. \`texto\` (até ${TETOS_DOS_AGENTES.textoDaTriagem}) diz a decisão em palavras e o porquê — é a única coisa que o techlead lê da sua cabeça. ` +
  `Ao perguntar ao Jean, ofereça só o que a plataforma executa e recomende só o que mediu. Os achados que a triagem cita ganham destino (fase:N, pendencia:p-N) sozinhos. Fases acrescentadas aqui contam no checkpoint de replanejamento (passando do aprovado a ferramenta pergunta ao Jean por conta própria); não pergunte antes.`

// ---------------------------------------------------------------------------------------------------------------------
// QA
// ---------------------------------------------------------------------------------------------------------------------

/*
 * 15/11: saíram da descrição — IDS CONFERIDOS (PENDENCIAS-V2 item 5; na REIN de 27/10 a QA provou C3 chamando de C1); critérios de código
 * (avaliação de 30/10: 21 de 36 critérios saíram "não testável"); PROVA NO PREVIEW (rodada 1 da rein-vendedores, 08/11: a QA provou tudo
 * no teste05, que roda o código publicado, e aprovou sem exercitar a branch); DADOS CRIADOS (quinta atividade da REIN, 30/10: a rodada 1
 * criou a OS 17 e a rodada 2 criou a 1018 em vez de reusá-la).
 */
export const DESCRICAO_ENTREGAR_VEREDITO_QA =
  `Entrega o veredito da QA, critério por critério, na ordem da SPEC: grava \`qa.json\` e o \`QA.md\` do Jean. Todo critério que se prova por tela ou API (\`provaPor\` em spec.json) PRECISA de resultado: \`passou\` (com \`prova\` — a pasta em provas/ que a ferramenta gravou — e \`como\`), \`falhou\` (com \`oQueVi\` e \`esperava\`, o que o techlead lê para corrigir) ou \`nao-testavel-aqui\` (com \`porque\`: login que não entra, CAPTCHA, host fora da ficha, só se prova por código…). Passou SEM prova é recusado; nunca ok por omissão. ` +
  `\`veredito\`: \`aprovado\` só se nenhum critério falhou nem ficou \`nao-provado\` (a QA não aprova parcialmente); \`reprovado\` exige ao menos um dos dois. Critério de prova por código nunca é \`nao-provado\`: use \`nao-testavel-aqui\`. O que você achou FORA dos critérios vai em \`notas\` (nível, o quê, onde): nunca reprova por gosto, e as notas entram na fila de achados. ` +
  `Reprovado: cada critério que falhou vira uma fase de correção para o techlead (sem gate) e a atividade volta a ele. Aprovado: segue para o review final. São duas rodadas de QA por atividade; na terceira a ferramenta recusa e a Arquiteta pergunta ao Jean. Você não lê código, não conserta e não discute arquitetura — critério que a interface não prova é \`nao-testavel-aqui\`, com o motivo. ` +
  `IDS CONFERIDOS: a prova anexada precisa ser do tipo que o \`provaPor\` do critério diz — critério \`tela\` com pasta de testar_na_tela/ver_tela, \`api\` com pasta de chamar_api (provas/qa/<n> com requisicao.json); a ferramenta recusa "C1 é tela, mas a prova é de API: confira os ids". Critérios de CÓDIGO não são seus: ficam com o review e a conferência da publicação, não entram na conta "N de M" e não precisam vir — se vierem, são aceitos e não contam. O estado_da_atividade lista cada critério com o provaPor, o comoProvar da fase e a rota/login: siga-o, não procure a tela. ` +
  `PROVA NO PREVIEW: com o preview de pé numa atividade que mudou código, "passou" exige ao menos uma prova feita no preview; prova só no sistema hospedado é recusada. Se o preview não mostra o critério (dados de demonstração), o resultado é nao-provado, com o porquê. ` +
  `NOTAS SUPERADAS: o veredito APROVADO fecha (destino \`superada:rodada-N\`) só a nota [bloqueia]/[corrige] de rodada anterior que cita um critério (escreva "C2: …" no texto da nota) e cujo critério citado você retestou e passou nesta rodada; nota sem critério citado ou de critério não retestado segue aberta até o fechamento, e a que continua valendo você repete com o mesmo texto. ` +
  `PROVA QUE FALHOU: "passou" com prova cujo resumo.md tem passo FALHOU é recusado; cite outra prova limpa ou explique em \`falha_aceita\` por que o passo que falhou não era o que o critério pede. ` +
  `DADOS CRIADOS: toda criação de dado em ambiente hospedado vai em \`dados_criados\` ({ o_que, id, onde }); a rodada seguinte recebe a lista e REUSA. MASSA QUE FALTA: no ambiente da atividade você cria o dado (tela ou chamar_api) antes de dar nao-provado; sem tentativa, o nao-provado por massa é recusado uma vez. "A tela não salva" num critério de tela da atividade é "falhou", não nao-testavel-aqui (recusado). ROTEIROS APRENDIDOS: quando você achou o caminho de uma tela que outras atividades repetem ("Nova OS", "Editar itens"), grave-o em \`roteiros\` ({ nome, para, passos, nota? }, até 10 por veredito, 12 passos cada) — só passos que ANDARAM numa prova de tela desta atividade são aceitos; eles vão para a ficha do projeto, que a próxima QA lê no estado. Português do Brasil sempre, inclusive nas notas e no relato.`

// 15/11: PORTA-TOKENS nasceu do D4 da rodada 0 da REIN (28/10): o token do handoff saía mascarado e a chamada autenticada deu 401. A leitura só-GET da PO é o item 16 do G.29.
export const DESCRICAO_CHAMAR_API =
  `Faz UMA requisição HTTP para provar um critério de API, sem ler código — a prova de API da QA, irmã de \`testar_na_tela\`. Só hosts DECLARADOS para o projeto (\`navegador.json\` da ficha: \`hosts\`, hosts dos logins, e os endereços dos ambientes do \`ambientes.json\`); outro host é recusado ANTES de qualquer conexão, com a lista do que vale. Só http e https. ` +
  `\`metodo\`, \`url\`, \`cabecalhos\` e \`corpo\` (texto, ou objeto que vira JSON). \`esperar\` (opcional) confere a resposta: \`status\` exato e/ou \`contem\` (um texto que o corpo deve ter) — a falha da conferência vem escrita no resultado. ` +
  `Segredo sai mascarado do que você lê e do que fica gravado (valores do \`segredos.env\`, cabeçalhos de autorização e cookies, \`Bearer\`/JWT, campos de nome sensível). Fica em \`provas/qa/<n>/requisicao.json\` e \`resposta.json\`; cite essa pasta em \`prova\` do critério. Devolve status, cabeçalhos relevantes e o corpo mascarado (até ${TETOS_DOS_AGENTES.corpoDaApi} caracteres). Tempo limite de ${TETOS_DOS_AGENTES.timeoutDaApiMs / 1000} s. ` +
  `Onde mexer: no C7 de homologação e na base teste05 pode criar dado de teste; NUNCA em produção. Falha idêntica duas vezes seguidas é sistemática: o resultado traz o diagnóstico em \`bloqueio\` — relate-o literalmente em vez de tentar de novo. ` +
  `Para a PO a ferramenta é SÓ de leitura: \`GET\` e \`HEAD\`, para ver como o produto responde hoje antes de escrever o que muda; \`POST\`, \`PUT\`, \`PATCH\`, \`DELETE\` e \`OPTIONS\` são recusados para ela antes de qualquer conexão. ` +
  `PORTA-TOKENS: a máscara continua, e o encadeamento é por NOME — na chamada que devolve o token, \`guardar_como: "sessao"\` guarda o \`token\`/\`access_token\`/\`jwt\` do corpo, o \`Authorization\` ou o \`Set-Cookie\` da resposta (a resposta diz "token guardado como sessao; o valor nunca aparece"); nas seguintes, \`usar: "sessao"\` manda \`Authorization: Bearer <valor>\` (ou o cookie) sem você ver o valor. Fica na memória do servidor, por atividade; em disco só os nomes. ` +
  `LOGIN SEM VER A SENHA: \`credencial: "<login da ficha>"\` num POST, com \`{{usuario}}\` e \`{{senha}}\` no corpo; o servidor os troca só no envio. Use com \`guardar_como\`. Nunca escreva uma senha no corpo.`

// 15/11: o discovery da PO pela experiência é o item 16 do G.29; o item 7 da PENDENCIAS-V2 deu o uso do techlead; o login preview vem do D1 da rodada 0 da REIN (28/10) — com o login da ficha a QA foi parar na tela "Entrar" duas vezes.
export const DESCRICAO_VER_TELA =
  `Abre UMA URL no navegador (o mesmo de \`testar_na_tela\`: Chromium sem janela), entra com o login da ficha se houver, LÊ o texto visível da tela (inclusive o de janela interna, iframe do mesmo site) e tira uma foto — sem roteiro. É para EXPLORAR: a QA vê como a tela está antes de escrever o roteiro de prova; a PO vê como o produto é hoje antes de escrever o que muda (o discovery dela é pela experiência, não pelo código). ` +
  `Só hosts DECLARADOS para o projeto (\`navegador.json\` da ficha: \`hosts\`, os dos logins, e o preview vivo da atividade); outro host é recusado ANTES de abrir o navegador, com a lista do que vale. \`url\` é o endereço completo; \`esperar\` (opcional) é um texto curto que precisa aparecer antes da leitura (até ${TETOS_DOS_AGENTES.esperaDaTelaMs / 1000} s); \`entrar_como\` (opcional) é o nome de um login da ficha — sem ele a ferramenta escolhe o login que serve ao host da URL, e sem login para o host abre sem entrar. ` +
  `Grava em \`provas/qa/<n>/\` (\`tela.png\`, \`texto.txt\`) e devolve o texto visível (mascarado; até ${TETOS_DOS_AGENTES.textoDaTela} caracteres, o resto está no arquivo) e o caminho da pasta: cite-a em \`prova\` do critério quando a tela for a prova. ` +
  `URL que entrega um ARQUIVO (PDF, XML, zip, CSV): ele é salvo e LIDO, e volta o texto (PDF em linhas, com as colunas, as primeiras páginas) e a foto da 1ª página. Página específica, trecho em volta de um texto e arquivo de dentro do zip são do \`testar_na_tela\` (\`ler\` com \`pagina\`, \`alvo\`, \`arquivo\`). ` +
  `NÃO clica, não digita e não preenche nada: fluxo de usuário é \`testar_na_tela\` (da QA). CAPTCHA, login que não entra e host fora da ficha: pare e relate o \`bloqueio\` literal; repetir dá o mesmo resultado. ` +
  `Para o TECHLEAD: confira que a tela subiu (subir_preview) antes de \`entregar_para_qa\` — a prova de critério continua sendo da QA. Não sonde a ferramenta com endereço inventado: os hosts que valem estão na ficha e na resposta de subir_preview. ` +
  `NO PREVIEW: numa URL do preview da atividade o login padrão é \`preview\` (a entrada de demonstração que subir_preview registrou em preview-ativo.json: abre a entrada e espera "Início", sem usuário nem senha); \`entrar_como\` com um login da ficha hospedada é RECUSADO lá ("no preview, entre pelo login preview") — o preview não é o sistema de teste.`

export const DESCRICAO_DADOS_DE_TESTE =
  `Cria ou limpa a MASSA DE TESTE no ambiente de teste da ficha de QA, para provar um critério que depende de dado (um cliente com endereço, uma OS aberta). \`acao: "criar"\` roda os comandos de \`dadosDeTeste.criar\` da ficha (Configuração → QA, na web); \`acao: "limpar"\` roda os de \`dadosDeTeste.limpar\` — chame \`limpar\` depois da prova para não deixar sujeira. ` +
  `Roda no \`ambienteDeTeste\` da ficha, pela MESMA via de \`executar_no_ambiente\` (a mesma guarda de escrita: ambiente com \`escrita: true\`, nada de sudo, nada fora da pasta do ambiente; um comando que ela recusaria recusa a lista inteira, ANTES de rodar e de acordar o Jean). \`ambiente\` é opcional e, se vier, precisa ser exatamente o da ficha. ` +
  `Cartão: SEM cartão quando a ficha marca \`podeCriarDados\` (o Jean pré-aprovou a massa de teste) e o ambiente não é produção; COM o cartão de sempre (só o botão "Executar" roda, uma vez, a lista inteira) caso contrário. Ambiente de produção (o nome diz "prod") é recusado SEMPRE, nem com o ok do Jean. A PO não tem esta ferramenta. ` +
  `Os comandos rodam em ordem e param no primeiro que falha. A saída, mascarada, volta a você e fica em \`provas/qa/dados-<acao>-<n>.txt\`. Ficha sem \`ambienteDeTeste\` ou sem comandos: recusa dizendo onde o Jean preenche — o critério que depende da massa vira \`nao-testavel-aqui\`, com este motivo; não contorne.`

// ---------------------------------------------------------------------------------------------------------------------
// Acréscimos às ferramentas que já existiam
// ---------------------------------------------------------------------------------------------------------------------

export const ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO = `\n\nSEM PO: tipo diferente de desenvolvimento, ou desenvolvimento de porte pequeno, é caminho da ARQUITETA (SPEC e plano num ok só). Se quem chama é a PO, a ferramenta abre a atividade, diz "este caminho é da arquiteta" e a ponte passa a bola — a PO encerra o turno sem escrever SPEC nem plano.`

// 15/11: REGRESSÃO É DA SUÍTE nasceu na 7.3 da REIN (11/11): critério "continua funcionando" provado por tela repetia a suíte.
export const ACRESCIMO_APROVAR_SPEC = `\n\n\`criterios_prova\`: para cada critério C1…Cn, por onde alguém que NÃO leu o código provaria que ficou certo — \`tela\` (a QA abre o sistema), \`api\` (a QA chama o endpoint) ou \`codigo\` (só se prova lendo o código, fica para o review final). É esse campo que decide se a QA existe e o que ela testa. Obrigatório quando a atividade tem PO; sem PO a ferramenta assume \`codigo\` e avisa. A SPEC aprovada vira \`spec.json\`: a recusa por \`provaPor\` faltando vem ANTES de acordar o Jean. REGRESSÃO É DA SUÍTE: critério que diz que o que já existia "continua funcionando" (salvar, criar, trocar como antes) é \`codigo\` — a suíte inteira prova; com \`tela\` ou \`api\` a ferramenta recusa. A QA prova o que a atividade MUDA.`

/*
 * Travas da PO em `aprovar_spec` (G.29 melhorias por agente, bloco 4, itens 14, 15 e 17): só na perna da PO — a Arquiteta sem PO escreve a
 * própria SPEC e não passa por elas. Histórico: (4) REIN 27/10 23:57, a PO declarou `muda: false` sem olhar porque o gate pedia consumidores
 * e ela não tem `procurar_consumidores`; (5) item 15 da PENDENCIAS-V2 (menos cartões em série); (6) avaliação de 30/10, C4: 0 `ver_tela`/
 * `chamar_api` em 4 atividades, e a SPEC afirmou coisas do produto que não eram verdade.
 */
export const ACRESCIMO_APROVAR_SPEC_DA_PO =
  `\n\nTravas da PO, todas ANTES de acordar o Jean: ` +
  `(1) \`decisoes\` é só de PRODUTO: decisão que cita caminho de arquivo, nome de função/classe ou \`snake_case\`, ou as palavras "estado", "campo", "coluna", "tabela", "enum" e "schema" é recusada ("a decisão N fala de estrutura") — o como vai na seção "Perguntas para a Arquiteta" da SPEC (\`registrar_atividade\`, secao "SPEC — Perguntas para a Arquiteta", um item por linha) e vira \`perguntasParaArquiteta\` no \`spec.json\`; a seção "Decidi sozinha" do SPEC.md passa pela mesma régua. ` +
  `(2) Quando algum critério de \`criterios_prova\` é \`tela\` ou \`api\`, o SPEC.md precisa da seção "## Experiência" (ou "## Experiência do usuário"): o fluxo passo a passo (lista numerada), os textos que a pessoa lê (entre aspas), o que muda em cada tela e um cenário "Cn: quando … então …" por critério de tela ou API. A recusa diz o que falta e traz o molde; o texto da seção vai para \`experiencia\` no \`spec.json\`. ` +
  `(3) AVISA, sem recusar, o critério que fala a língua do desenvolvedor (código de saída, "exit", status HTTP, nome de arquivo ou de função): detalhe técnico é prova do plano, não critério. ` +
  `(4) CONTRATO (projeto com vários repositórios, desenvolvimento): você não procura consumidores. Declare \`contrato: { muda, o_que, confirmar_pela_arquiteta: true }\` — sem consumidores — e o gate recusa sem a marca; o contrato vai ao Jean como "a confirmar pela Arquiteta no plano" e ela o completa em \`aprovar_plano\`. ` +
  `(5) PERGUNTA QUE NÃO TRAVA A SPEC VAI JUNTO NO GATE: \`perguntas\` — até 3, cada uma \`{ id, texto, opcoes: [{ rotulo, porque }], recomendacao? }\` — SÓ para a dúvida que você já resolveu com uma recomendação e o Jean pode confirmar ou trocar no mesmo clique da SPEC; o que trava a SPEC continua sendo perguntar_ao_jean, antes. Elas vão no cartão (\`spec.perguntas\`) e a resposta dele volta nesta ferramenta como \`respostas: { [id]: texto }\` junto com o ok (ou a devolução): leve-as para a SPEC/decisões. ` +
  `(6) A TELA NA MÃO: com critério de tela ou API, a ferramenta RECUSA enquanto você não tiver olhado a experiência nesta atividade — ao menos um \`ver_tela\` (a recusa diz a URL da ficha) ou um \`chamar_api\` GET que deu certo; sem ficha do navegador nem API conhecida, só avisa.`

/** Bloco 4 (item 16 do G.29): o `observar_projeto` da PO. */
export const ACRESCIMO_OBSERVAR_PROJETO_DA_PO =
  `\n\nPARA A PO: o discovery dela é pela EXPERIÊNCIA, não pelo código. A ferramenta recusa, ANTES de abrir o observador, comando que lê código-fonte (\`cat src/x.js\`, \`grep -rn x src/\`, \`npm test\`) e o observador dela roda com um envelope que só deixa ler README, \`docs/\`, a \`.IA\` (menos \`environment/\`), \`*.md\`, textos de interface (\`*.po\`, \`*.json\` em locales/lang/i18n, \`*.php\` em lang/) e templates de tela (\`*.blade.php\`, \`*.vue\`, \`*.tsx\`/\`*.jsx\` em pages/views/screens/components — para ler os TEXTOS); \`grep\` só sobre esses caminhos, com caminho explícito. A recusa diz "a PO olha o produto, não o código: pergunte à Arquiteta": o que só o código responde vai para a seção "Perguntas para a Arquiteta" da SPEC. Para saber como o produto se comporta hoje, use \`ver_tela\` e \`chamar_api\` (GET/HEAD). Leituras permitidas podem se encadear (\`;\`, \`&&\`, e \`|\` só para filtro como grep, head, wc), e ela lê \`SPEC.md\`, \`historico.md\`, \`QA.md\` e \`pendencias.json\` das atividades em \`~/atividades\` e \`~/backlog\`.`

/*
 * 15/11: a história de definir_fases. RÉGUA DO REVIEW NO PLANO (ponto 2 da avaliação da semana de 14/11: 56 fases da semana de 09/11 nasceram do
 * review final cobrando o que o plano não pediu); fase por entrega (item 11 do G29; FLUXO-V3 §3, 30/10: na quinta atividade da REIN 8 fases de
 * código — 3 na Api e 4 no Web — cabiam em 3, e cada fase custa decidir_teste, dev, julgar e um pacote de 40 KB); DOCUMENTAÇÃO NÃO É FASE
 * (decisão 9 do Jean); ROTA E LOGIN (item 5 da PENDENCIAS-V2: na REIN de 27/10 a QA gastou 7 min e 9 provas para achar a rota de
 * Configurações); rodada 0 da REIN (28/10, D1, D2, K e qa.modelo: D2 — 1016 era o número da OS, o id era 17); MASSA DE TESTE CONFERIDA
 * (avaliação de 30/10, C8: a "OS 17" do plano não tinha `temp_osn` e custou 4 provas e um cartão); LEGADO (14/11, focos 1.1 e 1.2).
 */
export const ACRESCIMO_DEFINIR_FASES =
  `\n\nRÉGUA DO REVIEW NO PLANO: antes de definir, leia no estado_da_atividade o checklist do review final de cada repositório — o item que a mudança vai tocar (rota nova, tipo mudado, escrita no legado, texto novo) vira \`padroes\` da fase ou caso no \`teste\`. ` +
  `\n\nO plano também vira \`plano.json\` (fases, escopo de teste e QA). \`comoProvar\` (por fase): o que a QA faz para provar o que a fase entrega, em passos que não dependem de ler o código. \`qa\`: \`{ exigida, motivo }\`; sem ele a ferramenta calcula (exigida se algum critério tem \`provaPor\` tela ou api E a ficha declara hosts para a QA provar); você pode forçar \`exigida: false\` com o \`motivo\` por escrito — sem QA o review final é o único veredito. \`qa.modelo\`: claude-sonnet-5 é o padrão; claude-haiku-4-5 só quando as provas são só tela/API simples, com \`qa.motivo_do_modelo\`. ` +
  `A ferramenta RECUSA fase de "atualizar documentação", "registrar no ANDAMENTO", "relatório de review em arquivo" ou "code review da casa" (documentar é da arquiteta, no fechamento, por \`documentar\`; a conferência visual \`conferir:telas\` só vale no review final), e AVISA quando a instrução manda \`git push\` ou escrever na \`.IA\` numa fase comum (o envelope recusa no meio da fase: rode simular_guarda antes). DOCUMENTAÇÃO NÃO É FASE: a ferramenta RECUSA fase cujo alvo é só documento — instrução cujos arquivos citados são todos de documentação, nome ou instrução que começa por README, docs, documentar ou ADR sem citar arquivo de código, ou \`documentacao: true\` — e manda para o \`documentar\` do fechamento. Exceção: atividade de tipo \`documentacao\`, onde a fase \`documentacao: true\` segue como sempre. ` +
  `\`padroes\` (por fase, até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres): as convenções do projeto que a fase segue, cada uma COM A FONTE — "CLAUDE.md: todo comando novo entra na linha de uso de bin/tarefa.js", "docs/.IA/decisoes/0003-camadas.md: domínio sem I/O". É OBRIGATÓRIO (não vazio) em toda fase de atividade de desenvolvimento quando o repositório da fase tem \`CLAUDE.md\` ou uma \`.IA\` com conteúdo, salvo fase de ambiente ou de documentação; a ferramenta recusa com "fase N sem padroes" e aceita \`nenhum: <porquê>\`, que fica registrado. O dev as lê no pedido e o techlead as cobra no \`julgar_fase\` (\`padroes_conferidos\`). ` +
  `FASE POR ENTREGA: uma fase por ENTREGA TESTÁVEL por repositório, não por arquivo nem por camada ("gateway + rota + repositório da busca" é UMA fase da Api). A ferramenta RECUSA o plano acima do teto de fases de código do porte: pequeno 2, médio 3, grande 5 (fase de ambiente, documentação e só-comentário não contam). Os pontos de prova da QA (data-testid) entram na fase da tela, nunca numa fase à parte (recusada). ` +
  `PARALELISMO: a ferramenta lê os arquivos que cada instrução cita e devolve "grupos que podem rodar juntos: [2,3], [5,6]" (sem arquivo em comum e sem dependência), que o techlead roda com executar_fases. Se você declarou \`depende\` entre fases que não compartilham arquivo, a resposta avisa ("fases N e M não compartilham arquivo citado: se a dependência é só de ordem, tire-a para rodarem juntas"). Cite o arquivo na instrução: fase sem arquivo citado não entra em grupo. ` +
  `Fase de ambiente que prova ESCRITA no legado parte do corpo de uma chamada que JÁ funciona (a da Api ou da tela atual, ou a linha lida do banco), senão avisa; a que usa arquivos de provas/ leva ANTES uma fase de dev que os cria (aviso). \`comoProvar\` é OBRIGATÓRIO em toda fase que atende critério com \`provaPor\` tela ou api — "fase N atende C2 (api) sem comoProvar: diga a chamada ou os passos de tela, o dado de entrada e o que deve aparecer"; a recusa vem ANTES de gravar. Sem PO (tudo \`codigo\`) nada muda. ` +
  `ROTA E LOGIN: em fase que atende critério de TELA, o \`comoProvar\` precisa trazer a rota exata (começando por /, ex.: "/configuracoes/sobre") ou a URL e, quando a ficha do navegador tem mais de um login, o nome do login a usar (o \`entrar_como\` de ver_tela/testar_na_tela); a recusa diz o que falta. ` +
  `PADRÃO EXIGIDO PELO CLAUDE.md: quando o CLAUDE.md do repositório da fase tem linha que exige um comando para um tipo de arquivo ("toda mudança em \`.vue\` roda \`npm run conferir:telas\`") e a instrução toca arquivos desse tipo, esse comando precisa estar entre os \`padroes\` da fase — a ferramenta AVISA (não recusa) citando a linha do CLAUDE.md, e o review final o roda como verificação da casa. ` +
  `\`comoProvar\` com marcador "<…>" ("<id de uma OS>") é RECUSADO — a QA não adivinha: escreva o valor concreto (consulte o ambiente) ou a instrução de como obter ("abra /os e use o id do primeiro item da lista: o id está em …"). Numa atividade com preview (o projeto declara preview.json), \`comoProvar\` de tela que manda "entrar com o login da ficha" ganha AVISO: o preview só abre pelo login \`preview\` que subir_preview registra — escreva "no preview, entre pelo login preview". Critério de documentação (provaPor codigo, texto de documentar/catálogo/base da verdade) não é fase: a resposta diz "Cn é documentação: documentar no fechamento". ` +
  `MASSA DE TESTE CONFERIDA: numa atividade com ambiente declarado, \`comoProvar\` que cita um registro concreto ("OS 17", "id 123", "cliente 15493", "/os?id=17") sem nenhum \`consultar_ambiente\` rodado nesta atividade é RECUSADO — confirme a massa com consultar_ambiente ou descreva pelo tipo ("uma OS do C7 com pendência no Ctrl-e").` +
  `\n\nLEGADO: a fase de código que grava no legado leva antes a fase de prova de escrita do kit, ou "sem prova de escrita: <porquê>" com evidência (arquivo em provas/ que exista, commit ou atividade que provou, ou "não grava coluna nova: <chamada> só repete o que já é gravado hoje" — esta não vale se o comoProvar relê o campo gravado); e o comoProvar de critério de API traz a linha "ensaio: <MÉTODO> <rota> → <status>", a primeira chamada já feita. Depois de cada fase de código a plataforma chama essas rotas no ambiente: 5xx ou ambiente que não sobe volta ao dev; a linha opcional "depois: <MÉTODO> <rota> → <status>" fixa o status exato (rota nova). Repositório COBERTO pelo ambiente da atividade: o plano não leva fase de publicação na homologação nem de build (a ferramenta recusa); a QA prova no ambiente e a publicação é depois do merge, pela plataforma. ` +
  `PROVA EXECUTADA: critério de código atendido só por fase cujo teste apenas lê é recusado: dê um comando que execute ou declare \`sem_prova_executada\` [{ criterio, porque }]. ` +
  `ATRAVESSA: fase cuja instrução cita middleware global ou de grupo, \`bootstrap/app\`, prefixo de rota ou "todas as rotas" DECLARA \`atravessa\` (true ou false), senão o plano é recusado. \`atravessa: true\` se a fase muda a entrada de todo o sistema (middleware global, prefixo de rota, bootstrap); então \`testes_antigos\` { quantos, comando } e a fase seguinte com \`migra_testes_antigos: true\`.`

/*
 * 15/11: a história de acrescentar_fase. `origem: techlead` é a decisão 8 do Jean (27/10); UMA RODADA DE CORREÇÃO POR REVIEW é o item 13 da
 * PENDENCIAS-V2; FASE DE MEDIÇÃO (avaliação de 30/10, C2: a regra da rodada barrava prova e medição sem código, e o fechamento saiu em dois
 * pedaços de 40–66 min; C1 é o "Suíte: não rodada"); item 5 (rota e login) e item 12 (paralelismo) valem aqui como em definir_fases.
 */
export const ACRESCIMO_ACRESCENTAR_FASE =
  `\n\n\`origem\`: de onde a fase vem — \`triagem\` (na triagem, o techlead roda em seguida) ou \`review\` (no fechamento, depois do review final). Depois do review final a ferramenta ACEITA a fase de correção com \`origem: review\`: o que está no ESCOPO da SPEC e o review apontou vira fase, sem gate e sem atividade nova; o review final deixa de valer (o seguinte confere o código novo), a atividade volta ao techlead e depois ao fechamento. O que está FORA do escopo é pendência (registrar_pendencias), não fase. ` +
  `\`achados\` cita os ids a-N da fila que a fase resolve (o destino deles vira fase:N). Os tetos: motivo 300, instrucao 800, teste 300; a ferramenta que recusa por limite diz o campo, quantos vieram e o que fazer. O checkpoint de replanejamento conta as fases acrescentadas e, passando do aprovado, devolve o texto de UMA pergunta ao Jean (Continuar / Parar aqui / Replanejar): faça só essa, e só quando a ferramenta mandar. A fase de correção que a QA abre (veredito reprovado) não passa por aqui e não conta. ` +
  `\`origem: techlead\`: o TECHLEAD também chama esta ferramenta, SÓ com essa origem e dentro de limites que ela mede — a fase serve a critério que a SPEC já aprovou (\`atende\`), a instrução cita só arquivos que a atividade já tocou ou os testes deles (nunca documentação) e tem até ${TETOS_DOS_AGENTES.instrucaoDaCorrecao} caracteres, o \`motivo\` diz o que o review, o teste ou a verificação mostrou, e são no máximo ${TETOS_DOS_AGENTES.correcoesDoTechlead} por atividade. Ela nasce com \`depende\` das fases ok que tocaram os mesmos arquivos e NÃO conta no checkpoint de replanejamento. Estourou um limite: a recusa diz qual, e o caminho é pedir_triagem. Você, arquiteta, não usa \`origem: techlead\`. ` +
  `\`padroes\`: as convenções do projeto que a fase de correção segue, com a fonte (até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres); obrigatório (não vazio, ou \`nenhum: <porquê>\`) em fase de código de atividade de desenvolvimento quando o repositório tem \`CLAUDE.md\` ou \`.IA\` com conteúdo. ` +
  `UMA RODADA DE CORREÇÃO POR REVIEW: há UM review final por atividade; depois dele \`origem: review\` é aceita UMA rodada (as fases de correção de uma vez), e quando elas fecham você NÃO chama revisar_mudanca de novo — confere o diff delas com \`conferir_correcao\`. Com a rodada já rodada (fase de correção ok, ou conferência gravada), \`origem: review\` é recusada ("uma rodada de correção por review; o resto é pendência") — o que sobrou vira registrar_pendencias ou pergunta ao Jean. A correção do techlead (\`origem: techlead\`) e \`documentar\` continuam livres. ` +
  `ÚNICA EXCEÇÃO: cartão de MERGE DEVOLVIDO (pelo chat, na conferência, ou pelo Jean, com comentário que pede mudança) abre UMA fase de correção só para os pontos devolvidos, ou uma por repositório em projeto de vários, na mesma chamada (\`motivo\` de 30+ caracteres que os cite; uma rodada por atividade); depois, as travas de sempre. OUTRA, uma vez: rodada gasta e suíte da plataforma VERMELHA abrem UMA fase no repositório dela (\`motivo\` 30+ citando os testes). A ferramenta ESPERA a suíte que ainda corre. ` +
  `FASE DE MEDIÇÃO: \`medicao: true\` é a fase em que o dev SÓ RODA COMANDOS e não muda código — \`julgar_fase\` recusa "passou" com diff; o \`teste\` leva o comando entre crases (é a medida, gravada em \`testeDaFase\`). Serve a medida que não é a suíte (uma contagem) e a repositório sem comando de suíte: a suíte inteira de repositório com comando a plataforma mede, e a fase é recusada. Aceita DEPOIS da rodada de correção, não conta como rodada nem no teto de fases de código, dispensa \`atende\` e \`padroes\`. ` +
  `O \`comoProvar\` de fase que atende critério de TELA precisa da rota (/…) ou URL e, com mais de um login na ficha, do login, como em definir_fases. Fase que só roda ou mede a suíte é recusada: a plataforma mede a suíte inteira. Fase de código de API (atende critério de API, repositório coberto) acrescentada pela triagem ou pelo review leva no comoProvar a linha "ensaio: <MÉTODO> <rota> → <status>", como a do plano: sem ela é recusada. As fases acrescentadas entram na conta do paralelismo: a resposta repete "grupos que podem rodar juntos" e avisa dependência declarada entre fases sem arquivo em comum.`

/*
 * 15/11: a história de executar_fase. DIETA DE CONTEXTO (avaliação de 30/10, C5: uma chamada devolveu 55 mil caracteres e o techlead chegou
 * a 420 mil de contexto); TESTE QUE NÃO INICIOU (C3, ver julgar_fase); item 10 (o dev não relê o CLAUDE.md a cada fase; o cache do prefixo
 * vale); item 9 (na REIN de 27/10 o dev rodou sozinho os seis comandos do `npm run verificar`, por isso os comandos não são listados a ele);
 * ANTES REAPROVEITADO (item 1); ÁREAS DO MAPA (15/11); TRECHOS CITADOS (item 22 do G29); MOLDES (item 11 da PENDENCIAS-V2); o teste decidido
 * antes (regra do Jean, 28/10); Fable fora das fases (custa o dobro do Opus e quem executa fase não decide desenho).
 */
export const ACRESCIMO_EXECUTAR_FASE =
  `\n\nO PACOTE que volta: o relato do dev, a saída do teste da fase, o \`git diff --stat\`, a lista dos arquivos que ESTA fase tocou (com +/− por arquivo) e o diff desta fase (bloco "Diff desta fase"). DIETA DE CONTEXTO: o diff só vem inline até ${TETOS_DOS_AGENTES.diffInlineNoPacote} caracteres — acima disso o pacote traz os arquivos com +/− e manda ler o diff com \`ler_diff_da_fase\` (só o desta fase, em pedaços, sem gastar observação; você não tem Read) ANTES de julgar_fase; o relato do dev volta resumido (até ${TETOS_DOS_AGENTES.relatoDoDevNoPacote} caracteres; o inteiro em \`fases/fase-N.resumo.md\`); a saída do teste, as últimas ${TETOS_DOS_AGENTES.saidaDoTesteNoPacote}. O diff fica em \`fases/fase-N.diff\`. As regras de aprovar (diff lido, "o teste NÃO rodou") estão em \`julgar_fase\`; o pacote conta como a observação da tentativa. O dev recebe do harness, além da instrução: o status da atividade em JSON (fases já ok, o que esta fase atende, arquivos que NÃO deve tocar porque são de outras fases pendentes), o resultado do smoke (\`comandoDeFumaca\` do ambientes.json) e o \`CLAUDE.md\` e a \`.IA\` do repositório. Dê ao dev a instrução do que fazer e como entregar, nunca o porquê. ` +
  `O pedido do dev leva também os \`padroes\` da fase ("confira antes de dizer pronto") e, se o projeto declara \`comandosDeVerificacao\` no ambientes.json, a regra "lint e format SÓ nos arquivos que você tocou; a verificação do projeto inteiro é do harness e roda depois de você" (os comandos NÃO são listados ao dev). O harness roda esses comandos ANTES do dev (linha de base; até ${TETOS_DOS_AGENTES.tempoDaVerificacaoMs / 1000} s por comando) e DEPOIS (o evento \`verificacao-da-fase\` leva o mesmo), e o pacote traz o bloco "Verificação do projeto: \`npm run lint\` → 0 (antes 0) · \`tsc\` → 1 (antes 0, NOVO)", com as últimas linhas do que falhou de novo. Em série, o "antes" pode ser reaproveitado do "depois" da fase anterior ok do mesmo repositório. Falha NOVA (passava antes) impede \`julgar_fase passou: true\`; falha que já existia é dita e não bloqueia. Numa tentativa seguinte, o comando que passava na base da primeira continua valendo como passava. ÁREAS DO MAPA: depois do dev a verificação também roda as áreas do \`mapaDeTestes\` que casam com os arquivos desta fase; "Vermelho novo na área X: <nomes>" impede \`julgar_fase passou: true\` como qualquer falha nova; vermelho que já estava na linha de base não conta. Sem \`comandosDeVerificacao\` (ou sem mapa), nada roda e nada aparece. ` +
  `TRECHOS CITADOS: para cada \`arquivo:linha\` ou \`arquivo:ini-fim\` que a instrução da fase cita, o harness lê o trecho (±20 linhas; até 6 referências e 16 mil caracteres no total) e o anexa ao pedido do dev em "Trechos citados no plano (já lidos; use-os em vez de reler o arquivo inteiro)", numerado; arquivo inexistente vira "não encontrado". MOLDES: arquivo citado SEM linha com menos de 8 KB vai INTEIRO, numerado (até 3 por fase, dentro dos 16 mil); de 8 KB para cima ganha só o aviso "arquivo de N KB: leia por trecho (\`grep -n\`, \`sed -n\`)". Cite \`arquivo:linha\` ou um arquivo-molde pequeno na instrução: poupa o dev de ler o arquivo inteiro. ` +
  `Modelo: o das fases é a régua (haiku com instrução de até 400 caracteres que cita um único arquivo, mesmo com teste a rodar; sonnet no resto; a segunda tentativa sobe um degrau sozinha). Você pode SUBIR, nunca descer; subir para Opus é sinal de que o plano deixou decisão para o executor — releia a instrução e feche a decisão antes de pedir. Fable não é opção de fase: o schema recusa e lista os modelos aceitos. A terceira falha da mesma fase não abre quarta tentativa: pedir_triagem, não executar_fase de novo. ` +
  `O TESTE DA FASE É DECIDIDO ANTES: para o techlead, a ferramenta RECUSA a fase sem \`decidir_teste\` (fase de ambiente, de documentação e só-comentário dispensam) e a recusa traz os testes existentes da área. Decidido, o comando que o harness roda e que o dev recebe é o do ARQUIVO/CASO decidido, montado sobre o corredor do repositório (\`php artisan test tests/Feature/X.php --filter=caso\`, com o embrulho de docker do ambientes.json, se houver) — não o filtro largo do campo \`teste\` do plano. O pedido do dev ganha o bloco "O teste desta fase (decidido pelo techlead)": arquivo, caso, situação, por que não é redundante, "escreva SÓ este caso; rode SÓ este arquivo, uma vez"; com \`ja-coberto\`, "não escreva teste; o caso X de Y já prova; rode só ele". Se o comando montado ainda cobrir mais de um arquivo/classe, o pacote AVISA. O pedido do dev diz o caminho absoluto de \`provas/\` da atividade: prova e script descartável vão ali (o envelope recusa escrita em outra pasta de \`~/atividades\`). ` +
  `AMBIENTE QUE OUTRA FASE ESPERA: cumpra-o antes de abrir fase de código (a 1ª chamada de código é recusada, com o porquê).` +
  `OBSERVAÇÕES: a meta do techlead é ${TETOS_DOS_AGENTES.observacoesDoTechlead} \`observar_projeto\` por perna (a ponte conta): o pacote já traz o que julgar.`

// 15/11: REGRA do grupo pronto (item 17 da PENDENCIAS-V2, REIN 27/10: as fases 1 e 2 eram independentes e rodaram em série, 10 min); a dieta é a C5 de 30/10.
export const ACRESCIMO_EXECUTAR_FASES = `\n\nRode juntas só as fases SEM dependência entre si (com as mesmas já concluídas), cada uma na sua worktree; exige árvore limpa (com mudança não commitada, \`consolidar\` as fases já ok antes). Cada fase devolve o seu pacote RESUMIDO (relato do dev até ${TETOS_DOS_AGENTES.relatoDoDevNoPacote} caracteres, diff --stat, arquivos tocados com +/−, o diff inline só quando cabe — a resposta inteira mira ${TETOS_DOS_AGENTES.respostaDeExecutarFases} caracteres; o diff de cada fase se lê com \`ler_diff_da_fase\` antes de julgar_fase) e grava \`fases/fase-N.resumo.md\`; a evidência de paralelas vem misturada e a \`.IA\` das worktrees é cópia de leitura. A segunda colisão do mesmo par de fases não ganha outra fase de resolução: o plano estava errado — \`pedir_triagem\`. Os GRUPOS que podem rodar juntos já vêm calculados pelo plano: \`estado_da_atividade\` os mostra ("grupos que podem rodar juntos: [2,3]") e \`plano.json\` os guarda em \`paralelizavel\`. REGRA: grupo PRONTO (todas as dependências dele ok) roda junto, por \`executar_fases\`; em série, por \`executar_fase\`, só o que o plano não agrupou. Um grupo por chamada; \`julgar_fase\` continua um por fase. ` +
  `PROJETO COM VÁRIOS REPOSITÓRIOS: aceita um conjunto de fases cujos repositórios são todos DIFERENTES entre si — sem worktree, cada uma roda na pasta do seu repositório, com a mesma mecânica de pacote, teste, verificação e snapshot da fase em série; duas fases do MESMO repositório no conjunto são recusadas ("no mesmo repositório, worktree; em multi-repositório só repositórios distintos").`

/*
 * 15/11: a história de revisar_mudanca. UM REVIEW FINAL POR ATIVIDADE é o item 13 da PENDENCIAS-V2 (28/10; na REIN de 27/10 o 2º review rodou as
 * suítes inteiras por um phpunit.xml). REFEITO EM F (rodada 0 da REIN, 28/10: a área `os` não casou com `app/Services/Os/` e os três repositórios
 * receberam "suíte inteira"). SUÍTE DECLARADA vem da avaliação de 30/10, C1. Achado de documentação não vira fase: decisão 9 do Jean. O pedido
 * inteiro ao revisor fica em prompts/revisor-N.md (Q).
 */
export const ACRESCIMO_REVISAR_MUDANCA = `\n\nQuando a QA já rodou, o pedido ao revisor leva o \`qa.json\` ("a QA já provou: …; não repita; julgue o diff"): ele não refaz a prova de tela e julga o código. UM REVIEW FINAL POR ATIVIDADE: o revisor de olhos frescos roda UMA vez; a correção que sair dele (acrescentar_fase origem review, uma rodada) é conferida por VOCÊ com \`conferir_correcao\` (o diff das fases de correção e a verificação mecânica), sem segundo revisor nem suíte inteira. A 2ª chamada com código mudado é recusada ("um review final por atividade; a correção se confere com conferir_correcao"); se só documentação mudou, ou nada, a resposta é "o review final anterior vale" — sem revisor — e o concluir_atividade aceita. O que a correção não resolver vira registrar_pendencias ou pergunta ao Jean. (Atividade do fluxo antigo, sem agentes: um 2º final quando código mudou e nenhum 3º.) O review é sempre FINAL e sempre Opus. ` +
  `ÁREAS DO MAPA DE TESTES: o pedido ao revisor lista, por repositório, as áreas do \`mapaDeTestes\` do ambientes.json cujos caminhos/filtros casam com os arquivos tocados pelas fases (fases/fase-N.diff) e manda rodar SÓ essas (\`--filter\`/\`--testsuite\`/caminho no fim do comando), mais o que o escopo_de_teste pediu explicitamente; a suíte inteira só quando o plano disse "suíte inteira" com motivo (frase afirmativa, não "sem a suíte inteira"), ou quando o repositório não tem mapa E o plano não cita filtro. O nome da área casa contra cada SEGMENTO do caminho dos arquivos tocados (sem acento, sem caixa: \`os\` ↔ \`app/Services/Os/\`, \`src/componentes/os/\`), além do caminho/filtro; sem área casada valem os FILTROS que o escopo_de_teste do plano cita (por repositório, se o texto os separa — "Api: --filter=X; Web: src/y"; senão todos). O pedido e o REVIEW.md dizem qual regra valeu ("[regra: mapa de testes]", "[regra: filtros do escopo_de_teste do plano]", "[regra: o plano pediu a suíte inteira com motivo]", "[regra: sem mapa e sem filtro]"). ` +
  `VERIFICAÇÕES DA CASA: os comandos que o CLAUDE.md do repositório exige para o tipo de arquivo que o diff mudou (ex.: \`npm run conferir:telas\` quando um .vue mudou) vão no pedido como verificações a rodar. O evento \`review-veredito\` leva \`bloqueia\`, \`corrige\`, \`endurece\`, \`nit\`, \`final\`, \`sintese\` e \`suite\`. SUÍTE DECLARADA: o pedido exige que o veredito final termine com "Suíte: rodada (<N> testes, <M> vermelhos, <comando>)" ou "Suíte: não rodada (<motivo>)"; a ferramenta extrai a linha e grava \`suiteDoReview\` no atividade.json — com "não rodada", \`liberar_publicacao\` e \`consolidar\` recusam até uma fase de MEDIÇÃO (acrescentar_fase, \`medicao: true\`) rodar a suíte; sem a linha ("não declarada") só avisam. Achado cujo \`onde\` é arquivo de DOCUMENTAÇÃO (README, docs/, .IA) não vira fase nem pendência: o destino é \`documentar\`, que não pede segunda rodada de review. ` +
  `SUÍTE INTEIRA EM SEGUNDO PLANO: a plataforma a mede em paralelo, mas \`revisar_mudanca\` devolve quando o REVISOR termina. Pronta: o resultado vem na nota. Ainda rodando: a nota diz isso e o resultado chega no fim do retorno da PRÓXIMA ferramenta; não espere nem abra fase de medição. Cortada no teto: "sem veredito".`

/*
 * 15/11: a história de concluir_atividade. `para_documentar` e a documentação da `.IA` pelo documentador de fundo: FLUXO-V3 §4 (30/10).
 * "História da atividade" é do historiador e a conferência de md5: avaliação de 30/10, C6 e C7 (7 de 8 atividades tiveram a história em dobro).
 */
export const ACRESCIMO_CONCLUIR_ATIVIDADE = `\n\nFecha pelo fechamento (estado "revisao"): com o gate do merge a atividade fica em "aguardando-merge" até o Jean responder, e volta a "revisao" se ele recusar. O boletim lista as pendências de \`pendencias.json\` e o custo por papel. Achado do review final em aberto continua recusando a conclusão — dê o destino com \`registrar_pendencias\` (o caminho normal), \`achados_resolvidos\` (comentário/documentação/evidência já corrigidos; documentação: "como" é "documentar d-N", e achado de documento que \`documentar\` mudou já recebe baixa sozinho) ou \`achados_descartados\` (só com a palavra do Jean). \`achados_resolvidos\` e \`do_final\` apontam o achado pelo NÚMERO da lista, pelo \`arquivo:linha\` do "onde" ("README.md:12") ou por um trecho do texto; a recusa lista os achados em aberto com índice e "onde". Achado [bloqueia]/[corrige] da fila de achados sem destino também recusa. Código mudado depois do review final (fase de correção) sem \`conferir_correcao\` gravada também recusa: a baixa que a conferência dá nos achados do final vale aqui. ` +
  `A documentação da \`.IA\` NÃO é do fechamento: \`para_documentar\` (até 3000 caracteres) leva o que o documentador de fundo precisa saber (decisões, armadilhas, contratos que mudaram, comandos novos, por repositório); a ferramenta grava \`observacoes/para-documentar.md\` e, depois do merge, o documentador atualiza a \`docs/.IA\`/CLAUDE.md e commita só isso na base — sem cartão, sem a sua espera. Ele não vê o diff: sem o campo, quase sempre nada é documentado. ADR e base da verdade continuam por \`documentar\`, antes do merge. ` +
  `A "História da atividade" é do HISTORIADOR — \`registrar_atividade\` com essa seção é recusado; registre só Decisão e Pendências. E \`resultado\`/\`nao_confirmado\`/\`consolidacao\` que afirmam md5/impressão digital/hash "conferido" sem prova na atividade (nenhuma fase de ambiente com "igual nos dois lados", nenhum \`provas/publicacao-*\`) são recusados: diga "não conferido" ou rode a conferência. ` +
  `\`recados_ao_chat\`/\`licoes_da_plataforma\` (até 12 itens de 400 caracteres; lista grande, caminho em \`provas/\`): o que saiu da base por não ser armadilha de código, fato de ambiente ou massa de teste que o chat precisa saber, e lição sobre a plataforma.`

// 15/11: o login preview é o D1 da rodada 0 da REIN (28/10); o uso do techlead é o item 7 da PENDENCIAS-V2.
export const ACRESCIMO_SUBIR_PREVIEW = `\n\nA QA também sobe o preview (estado "qa"): a prova de tela dela é sobre a árvore de trabalho de agora, e a URL entra nos hosts permitidos de \`testar_na_tela\`. PARA O TECHLEAD: a prova de critério é da QA; aqui você só confere que subiu — abra a URL com \`ver_tela\` (lê o texto e tira a foto) antes de \`entregar_para_qa\`; \`testar_na_tela\` não é sua. LOGIN DO PREVIEW: a ferramenta grava \`preview-ativo.json\` na pasta da atividade (url, entrada — a URL de demonstração completa —, login "preview", subidoEm, repositorio) e a ficha DA ATIVIDADE ganha o login \`preview\` ("abrir <entrada>; esperar 'Início'", sem usuário nem senha): numa URL do preview ele é o padrão de testar_na_tela/ver_tela, e o login da ficha hospedada é recusado lá. \`copia_nova: true\` refaz a cópia do banco do ambiente (só em projeto que declara como) e leva minutos. É da QA, no meio da prova: grave tudo, refaça a cópia, leia e só então devolva o dado original. Entre as rodadas não adianta (a QA seguinte grava de novo): fora da prova, só depois de criar massa que a QA precisa achar numa leitura.`

// 15/11: PENDENCIAS-V2 item 13 (28/10) — a correção do review final conferida pela própria Arquiteta, no lugar do 2º revisor (na REIN de 27/10 o 2º review rodou as suítes inteiras dos dois repositórios, ~19 min).
export const DESCRICAO_CONFERIR_CORRECAO =
  `Confere a CORREÇÃO do review final — você mesma, no lugar de um 2º revisor. Só no FECHAMENTO, com as fases de correção (origem review, ou a fase que o techlead reabriu) já fechadas ok. ` +
  `DUAS CHAMADAS: a 1ª, só com \`fases: [N…]\`, devolve o DIFF dessas fases (fases/fase-N.diff, até 20 mil caracteres), a verificação mecânica de cada uma e os achados do review final em aberto — leia o diff contra os achados e os padrões da fase; nada é gravado. ` +
  `A 2ª, com \`conferido\` (UMA linha, até 600 caracteres: o que a correção fez e o que não) e \`achados_resolvidos\` (os achados do final que ela resolveu: número da lista, "arquivo:linha" ou trecho), exige que a verificação mecânica das fases não tenha falha NOVA, dá baixa nos achados citados, grava "## Conferência da correção pela arquiteta" no REVIEW.md e \`conferenciaDaCorrecao\` no atividade.json, e derruba a marca "o review final não viu a correção" — só então concluir_atividade aceita. ` +
  `Não chame revisar_mudanca de novo (recusado: um final por atividade). O que a correção NÃO resolveu vira registrar_pendencias (ou pergunta ao Jean, se bloqueia); uma segunda rodada de correção não existe (acrescentar_fase origem review recusa), salvo a correção que a devolução do cartão de merge abre, conferida aqui também.` +
  `SUÍTE: a conferência não roda a suíte; a plataforma a mede de novo antes do cartão do merge. Sem comando de suíte no repositório, "Suíte: não rodada" faz \`consolidar\` recusar até uma fase de MEDIÇÃO (\`medicao: true\`) fechar ok.`

/*
 * 15/11: a história de testar_na_tela. LIMITE DA RODADA: quinta atividade da REIN (30/10), 66 provas, 18 falhas, e o "pare após 3" escrito no plano
 * foi ignorado — o limite é desta ferramenta. Login do preview: rodada 0 da REIN (28/10, D1 e D3). ESTILO E LARGURA: 10/11, Novo cliente da REIN
 * ("mesmo estilo do Novo endereço" e "390 px sem rolagem horizontal" passaram só pela leitura do código e pela foto). PARTE DA TELA: 11/11, 7.3
 * da REIN (o critério era o formulário de endereço e a medida da página inteira acusou a tabela de OS, que já rolava — duas rodadas).
 */
export const ACRESCIMO_TESTAR_NA_TELA = `\n\nEsta é a ferramenta da QA: critério com \`provaPor: tela\` se prova aqui, um por vez, e a pasta \`provas/tela-<hora>\` vai em \`prova\` do critério no \`entregar_veredito_qa\`. Falha idêntica duas vezes seguidas é sistemática: não tente de novo, relate o \`bloqueio\` literal. LIMITE DA RODADA: na perna da QA, o MESMO passo (ação + alvo) que já falhou ${TETOS_DOS_AGENTES.falhasNoMesmoPassoDeTela} vezes na rodada, ${TETOS_DOS_AGENTES.falhasNaRodadaDeTela} falhas somadas na rodada (em passos diferentes) e a prova de número ${TETOS_DOS_AGENTES.provasDeTelaPorRodada + 1} são RECUSADOS antes de abrir o navegador; a recusa diz o que fazer (outro seletor, outra rota, \`escolher\` para select, ou nao-testavel-aqui com o motivo). A 1ª prova da rodada sem \`ler_tela_no_codigo\` antes é recusada uma vez; falha de seletor/leitura tem teto próprio de ${TETOS_DOS_AGENTES.falhasDeRoteiroPorRodada}, fora das ${TETOS_DOS_AGENTES.provasDeTelaPorRodada}. \`digitar\` SUBSTITUI o campo; tamanho exato: \`repetir\` {texto, vezes}; "acima do limite": basta o contador passar (\`contem "/ 500"\`). \`<select>\` nativo: passo \`escolher\` {alvo, opcao}, nunca \`teclar\` letra. Numa URL do preview da atividade o login padrão é \`preview\` (a entrada de demonstração de subir_preview; sem usuário nem senha) e \`entrar_como\` com um login da ficha hospedada é RECUSADO lá ("no preview, entre pelo login preview"). \`ler\` a tela inteira devolve o texto POR CAMADAS — primeiro o que está sobreposto (diálogo, doca, painel: "[camada sobreposta]"), depois o "[principal]" (main), depois o "[resto da tela]" — até 6.000 caracteres, e o resumo diz "camada sobreposta: N caracteres"; \`esperar\`/\`conferir\` acham o texto também dentro desses nós, sem acento e sem caixa. \`ler\` {alvo, oculto: true} lê o valor de um campo oculto (input hidden). ` +
  `TELA DESCONHECIDA: antes dos passos, rode \`mapa\` {alvo?}: devolve campos e botões visíveis com o \`alvo\` pronto. ` +
  `ESTILO E LARGURA: critério de estilo prova-se com \`medir\` {alvo} nos DOIS elementos e a comparação dos valores; critério de celular, com \`janela\` {largura: 390} e \`medir\` {semRolagem: true}. Nenhum dos dois é "não testável aqui". PARTE DA TELA: quando o critério fala de uma parte (o formulário, a gaveta, o diálogo), meça com \`medir\` {alvo: <a parte>, semRolagem: true}: o resto da página não conta. A página inteira só quando o critério é a página. ` +
  `ARQUIVO BAIXADO (PDF, XML, zip, CSV): quando \`abrir\` ou \`clicar\` entrega um arquivo em vez de uma página, ele é salvo em \`arquivos/\` da prova e é o que \`ler\`, \`conferir\`, \`esperar\` e \`foto\` olham até o próximo passo que mexe na tela (\`abrir\`, \`clicar\`, \`digitar\`, \`escolher\`, \`teclar\`), na MESMA chamada: o arquivo não passa de uma chamada para a outra. \`ler\` devolve o texto em linhas (PDF: com as colunas, páginas inteiras enquanto couberem; \`pagina: N\` lê uma; \`alvo: "texto"\` devolve as linhas em volta de cada ocorrência, como o bloco de totais de um XML grande); \`conferir\` procura no arquivo inteiro ou só na \`pagina\`; \`foto\` {pagina?, nome?} guarda a página do PDF (já sai uma por página, \`arquivo-NN-pN.png\`). Zip: \`ler\` lista o que há dentro e \`arquivo: "<parte do nome>"\` escolhe um. Critério de impresso NÃO é "não testável aqui": prove pelo texto. O DESENHO (linha coberta, corte, alinhamento) o texto não diz: cite a foto da página e diga que a conferência visual é de uma pessoa. ` +
  `JANELA INTERNA (iframe do mesmo site): os passos leem e agem também nela, a de cima primeiro, e o resultado diz "na janela interna". Iframe de outro site não é lido nem tocado. ` +
  `SENHA DE NOVO NA TELA (modal "Confirme sua senha", modo manual): o passo é \`confirmar\` {nome}, que roda a confirmação declarada pelo dono no login (a ficha da QA lista os nomes) — você nunca digita a senha. Sem confirmação declarada, a prova desse ponto vai para o dono.`

export const ACRESCIMO_PERGUNTAR_AO_JEAN = `\n\nUma decisão por pergunta (texto com mais de uma pergunta e pergunta repetida na atividade são recusados). Falha idêntica duas vezes seguidas é sistemática: "tentar de novo" não é a primeira opção, a pergunta cita o \`bloqueio\` da ferramenta literal e a hipótese vai marcada como hipótese. Na triagem, perguntar ao Jean é a terceira saída, e só vale se a decisão muda escopo ou risco de produção. Cada opção é algo que a plataforma executa (na triagem: fase, pendencia, jean, encerrar). Com triagem aberta, "recomendacao" exige "medido" e uma medição depois da abertura; sem medir, mande as opções sem recomendada. Com \`recomendacao\`, sem resposta no prazo (15 min) a chamada volta mandando seguir a recomendação: NÃO é resposta dele, e você nunca escreve "o Jean decidiu" por isso. Triagem, fase de ambiente, concluir sem merge e 3 decisões por prazo não ganham prazo.`

export const ACRESCIMO_REABRIR_FASE = `\n\nPara o techlead: a MESMA fase volta a pendente (nunca uma fase nova para corrigir a concluída) e o review final que já tinha rodado deixa de valer. Só vale com a atividade em "executando" (a sua perna); depois de entregar para a QA ou para o fechamento, quem corrige é a fase de correção que o veredito abre.`

export const ACRESCIMO_MARCAR_FASE = `\n\nModo antigo: \`marcar_fase\` continua valendo para a Arquiteta que conduz tudo (atividade sem agentes, /exec-spec e /exec-plan). O techlead usa \`julgar_fase\`, que já traz a evidência no pacote de \`executar_fase\`.`

/**
 * `escrever_spec` (15/11, avaliação de 14/11, foco 1.1): a SPEC em texto livre, em várias chamadas de `registrar_atividade`, voltou do
 * `aprovar_spec` com erro de forma em 61 de 108 chamadas, e o `spec.json` ficou atrás do `SPEC.md` (a QA usou critério velho duas vezes).
 * Por isso o caminho preferido da PO é uma chamada estruturada que grava o `spec.json` e gera o `SPEC.md`; a lógica mora em `ferramentas-spec.ts`.
 */
export const DESCRICAO_ESCREVER_SPEC =
  'Grava a SPEC INTEIRA numa chamada, estruturada: é o caminho preferido; registrar_atividade continua para notas. Valida tudo de uma vez e recusa em lote, sem gravar nada; passando, grava a proposta estruturada (spec-proposta.json, a fonte; o spec.json nasce no ok do Jean) e GERA o SPEC.md dele. ' +
  'Campos: objetivo; contexto; dentro e fora; experiencia { fluxo (passos), textos (o que a pessoa lê), muda (por tela) }; criterios [{ id C1…Cn em ordem, texto "quando X, Y", provaPor tela|api|codigo, cenario "quando …, então …" }]; decidiSozinha ("escolhi X em vez de Y, porque Z"); perguntasParaArquiteta (o como); contrato { muda, oQue }. ' +
  'Critério de tela ou api exige o cenario e a experiência completa; regressão ("continua funcionando") é provaPor codigo. Para revisar antes do ok, chame de novo com a SPEC inteira (a devolução do Jean fica); depois do ok ela recusa e vale registrar_atividade. ' +
  'Em seguida, aprovar_spec: ele confere pela proposta. Não edite o SPEC.md à mão.'
