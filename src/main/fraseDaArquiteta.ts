/**
 * G.15 (d), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5 — "a Arquiteta escreve a
 * frase".
 *
 * Decisão do Jean (2026-09-11): "aceito o aviso da Arquiteta sem passar pelo
 * modelo — e não tem como ajustar isso nela? Sempre que ela for entrar numa
 * fase que precisa de ação minha, ela já gera a frase que precisa ser passada
 * para mim." Até aqui, toda pergunta/aviso da arquiteta virava um turno
 * SINTÉTICO (`[arquiteta:...]`, `aoPerguntar`/`aoAvisar` em index.ts) que
 * pagava a mesma distribuição de latência de um turno de voz de verdade —
 * mediana ~2,3-2,7s, p90 pode passar de 5s (§1.C/§2 item 2 do documento) — só
 * para parafrasear um aviso de template. A frase agora nasce na ferramenta
 * (`fraseParaOJean`, arquiteta.ts) e viaja pronta; o que falta cobrir são os
 * casos em que ela NÃO vem: sessão num bundle anterior a esta mudança, ou um
 * aviso que nunca teve modelo redigindo (`parada`, escrito pelo vigia;
 * `conflito`, escrito em código dentro de `executar_fases`).
 *
 * Este arquivo é o pedaço PURO desse desenho — sem Electron, sem SSH, para
 * ser exercitado sozinho (`npm run test:aviso-direto`), no mesmo espírito de
 * `costura.ts`/`especulacao.ts`. `index.ts` (`aoPerguntar`/`aoAvisar`,
 * `linhaDeContexto`) só CHAMA o que está aqui.
 */

/**
 * Os seis tipos que passam pela arquiteta e podem precisar de uma frase — a
 * união exata de `Pergunta['tipo']` e `Aviso['tipo']` em arquiteta.ts (sem os
 * `vigia-*` de `AvisoDaArquiteta`/trabalho.ts: aqueles nunca tiveram modelo
 * nenhum redigindo no instante do aviso — são a triagem dos vigias, um
 * assunto à parte — e continuam pelo caminho de sempre, ver o comentário de
 * `aoAvisar` em index.ts).
 */
export type TipoDeFraseDaArquiteta =
  | 'gate-plano'
  | 'pergunta'
  | 'concluida'
  | 'cancelada'
  | 'parada'
  | 'conflito'

/**
 * O banco de frases fixas, por tipo — nunca chama o modelo (é exatamente o
 * que esta etapa elimina). Várias por tipo para não soar sempre igual;
 * `{apelido}` é substituído pelo apelido do projeto, sempre presente em toda
 * frase (é o mínimo que o Jean precisa para saber QUAL arquiteta está
 * falando, já que várias podem rodar ao mesmo tempo).
 *
 * Usado só como FALLBACK: quando `Pergunta.frase`/`Aviso.frase` não vem — uma
 * sessão presa a um bundle anterior a esta etapa (item 5 do §5, compatibilidade),
 * ou um tipo que nunca teve `fraseParaOJean` para começo de conversa
 * (`parada`, `conflito`).
 */
const BANCO_DE_FRASES: Record<TipoDeFraseDaArquiteta, readonly string[]> = {
  'gate-plano': [
    'A arquiteta do {apelido} terminou o plano e está esperando o seu ok.',
    'Plano pronto no projeto {apelido} — a arquiteta quer o seu sinal antes de seguir.',
    'A arquiteta do {apelido} parou no gate do plano, esperando por você.'
  ],
  pergunta: [
    'A arquiteta do {apelido} tem uma pergunta e só você responde.',
    'Preciso de você: a arquiteta do {apelido} está parada com uma dúvida.',
    'A arquiteta do {apelido} parou esperando uma decisão sua.'
  ],
  concluida: [
    'A arquiteta do {apelido} concluiu a atividade.',
    'Boa notícia — a arquiteta do {apelido} terminou o que estava fazendo.',
    'A atividade do projeto {apelido} foi concluída.'
  ],
  cancelada: [
    'A arquiteta do {apelido} cancelou a atividade.',
    'A atividade do projeto {apelido} foi cancelada, sem concluir.',
    'A arquiteta do {apelido} parou a atividade — não foi para frente desta vez.'
  ],
  parada: [
    'A arquiteta do {apelido} está parada, sem progresso.',
    'Vale dar uma olhada: a arquiteta do {apelido} não anda há um tempo.',
    'A arquiteta do {apelido} travou em algum ponto — sem sinal de progresso.'
  ],
  conflito: [
    'Duas fases do projeto {apelido} colidiram no merge — a arquiteta já está resolvendo.',
    'A arquiteta do {apelido} encontrou um conflito entre duas fases que pareciam independentes.',
    'Um conflito no merge do projeto {apelido}, mas a arquiteta segue tratando sozinha.'
  ]
}

/**
 * Sorteia uma frase do banco para `tipo`, com o apelido já embutido — NUNCA
 * vazia (todo tipo tem pelo menos uma entrada; ver `BANCO_DE_FRASES`).
 *
 * `aleatorio` é injetado (padrão `Math.random`) só para o teste seco poder
 * fixar a escolha sem depender de sorte — mesmo truque de `especulacao.ts`.
 */
export function sortearFraseDoBanco(
  tipo: TipoDeFraseDaArquiteta,
  apelido: string,
  aleatorio: () => number = Math.random
): string {
  const opcoes = BANCO_DE_FRASES[tipo]
  const indice = Math.min(opcoes.length - 1, Math.max(0, Math.floor(aleatorio() * opcoes.length)))
  return opcoes[indice].replace('{apelido}', apelido)
}

/**
 * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de
 * entrega") — a frase falada de uma conclusão usa só a LINHA 1 (`pronto`) e
 * o CUSTO (`custoTempo`) do boletim, nunca as quatro linhas inteiras: a voz
 * continua curta, como sempre foi (G.15 §5) — as outras duas linhas
 * (`doPlano`/`naoConfirmado`) são para quem abrir a Linha do Tempo, não para
 * o ouvido.
 *
 * Hoje isto é só um fallback MELHOR que o banco fixo — `fraseParaOJean`
 * (o campo que `concluir_atividade` já exige, redigido pela própria
 * arquiteta) é o caminho normal, e `boletim` só existe quando `frase`
 * também existe (as duas nasceram juntas nesta etapa). Fica pronto para o
 * dia em que `aoAvisar` (index.ts) quiser um fallback mais informativo que
 * `sortearFraseDoBanco` quando, por algum motivo, `frase` faltar mas
 * `boletim` não.
 */
export function fraseDoBoletim(
  boletim: { pronto: string; custoTempo: string },
  apelido: string
): string {
  return `A arquiteta do ${apelido} concluiu: ${boletim.pronto} — ${boletim.custoTempo}.`
}

/**
 * G.15 (d) item 2: fala na hora, ou represa para quando o discreto acabar —
 * a MESMA régua que os lembretes já seguem (`onMudancaDiscreto`/
 * `falarRepresados`, index.ts): em reunião/tela cheia a voz espera, o resto
 * (nota no chat, card AVISOS) aparece na hora do mesmo jeito.
 *
 * Extraído puro (em vez de embutido em `aoPerguntar`/`aoAvisar`) porque é
 * uma decisão, e decisão sem teste sozinho é decisão que só se prova lendo
 * o app — ver a nota de `linhaDoPulso` em trabalho.ts sobre o mesmo motivo.
 * `mudo` não entra aqui: `falar()` (index.ts) já o checa por conta própria,
 * nos dois braços (falar direto ou depois de represar) — dobrar a checagem
 * aqui seria o segundo lugar decidindo a mesma coisa (§0.3.2).
 */
export function canalDeFala(discreto: boolean): 'falar' | 'represar' {
  return discreto ? 'represar' : 'falar'
}

/** Uma pergunta aberta, já achatada para o que a linha de contexto precisa (item 3). */
export type PerguntaAbertaParaContexto = {
  apelido: string
  tipo: 'gate-plano' | 'pergunta'
  texto: string
}

/** Teto do texto de cada pergunta aberta na linha de contexto — curto de propósito, é só o gancho para o modelo reconhecer o assunto. */
export const TETO_TEXTO_PERGUNTA_ABERTA = 600

/**
 * G.15 (d) item 3: a linha extra do system prompt (`linhaDeContexto`,
 * index.ts) enquanto houver pergunta/gate aberto — assim o modelo já chega
 * sabendo, no PRÓXIMO turno, sem gastar um turno síncrono só para descobrir
 * (o mesmo raciocínio do item 2, olhando do lado do modelo em vez do lado da
 * voz). Vazia sem nada aberto — soma nada ao prompt no caso comum.
 *
 * Uma linha por pergunta aberta (pode haver mais de um projeto esperando ao
 * mesmo tempo) — junta por espaço, como o resto de `linhaParaTurno`
 * (contexto.ts) já faz com os blocos que ela mesma monta.
 */
export function linhaDePerguntaAberta(abertas: readonly PerguntaAbertaParaContexto[]): string {
  if (!abertas.length) return ''
  return abertas
    .map(
      (p) =>
        `PERGUNTA ABERTA da arquiteta do ${p.apelido} (${p.tipo}): ${p.texto.slice(0, TETO_TEXTO_PERGUNTA_ABERTA)}. Se o Jean responder a isto, chame responder_a_arquiteta.`
    )
    .join(' ')
}
