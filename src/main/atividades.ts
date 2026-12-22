import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import type { DecisaoPorPrazo } from './agentes/prazo-da-pergunta'
import { dirname, join } from 'path'
import { conferirRepositorioDaFase, RAIZ_DO_PROJETO, repositorioPorNome, type RepositorioDoProjeto } from './repositorios'
import { PARTES_LOCAIS_DA_IA, pastaIA } from './pastaIA'
import { extrairCriterios } from './criterios'
import { textoDoContrato, TITULO_DA_SECAO_DO_CONTRATO, type ContratoDaSpec, type ProcuraDeConsumidores } from './consumidores'
import type { Boletim, ResumoAtividade } from '../shared/types'
// G.29: só TIPOS dos módulos de agentes (apagados na compilação) — o serviço de atividades não leva a máquina de papéis para dentro
// do bundle da VPS; quem decide o papel é a ponte (`papelAtual`), e aqui só o que o estado precisa gravar.
import type { Papel } from './agentes/papeis'
import type { Pendencia, QaJson, TesteJson } from './agentes/estado'
import { listarAchados, marcarDestinoDoAchado } from './agentes/estado'
import { ehDuvidaDoDev, type ImpassePersistido } from './agentes/impasse'
import { lembrarVermelhosAceitos, vermelhosAceitos } from './vermelhosDaSuite'
import { ambientesForaDaBase, limparAmbienteForaDaBase, marcarAmbienteForaDaBase, type AmbienteForaDaBase } from './ambientesForaDaBase'
import { ehDocumentacao, mudancaDeCodigoDesdeOFinal, recusaDaFormaDoStatusDaAdr } from './agentes/documentacao'
import { recusaDeSqlSemSchema, tabelasSemSchemaConsultado } from './sqlSchema'
import { lerAmbientes } from './ambientes'
import { dataBrasilia, diaMesBrasilia, horaBrasilia } from './horaBrasilia'

/**
 * PENDENCIAS-V2 item 13 (decisão do Jean, 28/10, "só duas revisões"): UM review final por atividade na atividade conduzida por
 * agentes — o revisor de olhos frescos roda uma vez; a correção que sair dele é lida pela PRÓPRIA Arquiteta (`conferir_correcao`,
 * com o diff das fases de correção e a verificação mecânica), sem segundo revisor nem suíte inteira. Na REIN de 27/10 os dois
 * reviews (suítes completas dos dois repositórios, duas vezes) custaram ~19 min, e a segunda rodada era por um `phpunit.xml`.
 * Antes (G29 item 13) eram duas rodadas; o que sobra depois da correção vira `registrar_pendencias` ou pergunta ao Jean.
 */
export const LIMITE_DE_REVIEWS_FINAIS = 1
/**
 * A atividade LEGADA (sem `agente`: a Arquiteta conduz tudo, `/exec-spec`, `/exec-plan`) segue a regra de antes — o 2º final roda
 * depois de uma fase reaberta ou acrescentada com código, e não há 3º. Ela não tem `conferir_correcao`, então o limite de 1 a
 * deixaria sem como cobrir a correção. `limiteDeReviewsFinais(a)` escolhe.
 */
export const LIMITE_DE_REVIEWS_FINAIS_LEGADO = 2
export const limiteDeReviewsFinais = (a: Pick<Atividade, 'agente'> | null | undefined): number => (a?.agente ? LIMITE_DE_REVIEWS_FINAIS : LIMITE_DE_REVIEWS_FINAIS_LEGADO)

/**
 * Os estados que uma fase REALMENTE tem no disco — e são estes três.
 *
 * **`falhou` morava aqui e saiu** (2026-09-05, pela mesma régua de 31/08 que
 * tirou `review` e `consolidacao` de `EstadoAtividade`: estado declarado que
 * nenhuma linha atribui é uma segunda história sobre o ciclo, contada ao lado
 * do código e livre para discordar dele, §0.3.2).
 *
 * Nenhum `atividade.json` jamais teve uma fase `falhou`: `marcarFase` com
 * veredito de falha grava `pendente` e incrementa `tentativa` — de propósito,
 * porque falha aqui NÃO avança, ela reabre a mesma fase (G7.6 §1, "a tentativa
 * nova aparece, não se esconde"). Quem quiser saber que algo quebrou pergunta a
 * `tentativa`, que é o registro verdadeiro, e lê a evidência no `historico.md`.
 *
 * **Por que remover em vez de passar a gravar.** Gravar seria mudança de
 * comportamento — uma fase `falhou` não é `pendente`, então `podeExecutarFase`,
 * `fasesProntas` e `jaRodou` teriam de aprender o estado novo — e não há
 * demanda: ninguém reclamou de não conseguir distinguir o que `tentativa` já
 * distingue. Entre um tipo que mente e uma reforma sem pedido, a mudança menor
 * é o tipo parar de mentir.
 *
 * O veredito de `marcarFase` continua sendo `'ok' | 'falhou'`: aquilo é a
 * ENTRADA (o julgamento da arquiteta sobre a evidência), não o estado gravado.
 * Confundir as duas coisas é exatamente o que fez alguém declarar este valor.
 */
export type EstadoFase = 'pendente' | 'em-curso' | 'ok'

/**
 * G.28 §3 E5 — um critério de aceite numerado da SPEC ("## Como saber que
 * ficou certo"/"### Como saber que ficou certo"): `id` é `C1`, `C2`…
 * (explícito, ou por posição quando a SPEC não numerou — mesma regra de
 * `extrairCriterios`, que mora em `criterios.ts`: os dois bundles — o do
 * Windows (`documentosAprovados.ts`) e o da VPS (este módulo) — importam a
 * mesma função, desde 25/10, quando as duas cópias já tinham divergido.).
 */
export type Criterio = { id: string; texto: string }

/**
 * 14/11 (ponto 3, mudança 3): um comentário do Jean num cartão. `cartao` é o rótulo do cartão; `gate` só nos três oks (o comentário de uma
 * devolução fica atendido quando o Jean aprova o mesmo ok revisto). `atendido.como` é quem/como cumpriu, dito pela plataforma ou pela
 * Arquiteta no fechamento (`comentarios_atendidos`).
 */
export type ComentarioDoJean = {
  id: string
  em: string
  cartao: string
  texto: string
  gate?: 'gate-spec' | 'gate-plano' | 'gate-merge' | 'gate-conclusao'
  atendido?: { em: string; como: string }
}

/** Os comentários do Jean sem destino, para o fechamento e o cartão do merge. */
export const comentariosEmAberto = (a: Pick<Atividade, 'comentariosDoJean'>): ComentarioDoJean[] => (a.comentariosDoJean ?? []).filter((c) => !c.atendido)

/** A lista do cartão do merge: os atendidos (com o como) e os em aberto. `''` sem comentário nenhum. */
export function blocoDosComentariosDoJean(lista: readonly ComentarioDoJean[] | undefined): string {
  const todos = lista ?? []
  if (!todos.length) return ''
  const curto = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
  const linha = (c: ComentarioDoJean): string =>
    `- ${c.id} (${c.cartao}): "${curto(c.texto.replace(/\s+/g, ' ').trim(), 220)}"${c.atendido ? ` → ${curto(c.atendido.como, 200)}` : ''}`
  const abertos = todos.filter((c) => !c.atendido)
  const feitos = todos.filter((c) => c.atendido)
  return (
    `\n\n**O que você escreveu nos cartões desta atividade** (${feitos.length} atendido${feitos.length === 1 ? '' : 's'}, ${abertos.length} em aberto):` +
    (abertos.length ? `\n_Em aberto:_\n${abertos.map(linha).join('\n')}` : '') +
    (feitos.length ? `\n_Atendidos:_\n${feitos.map(linha).join('\n')}` : '')
  )
}

/**
 * G.29 melhorias por agente, bloco 1 — o que o harness mediu com os `comandosDeVerificacao` do projeto (lint, typecheck, format…)
 * antes e depois do dev de uma fase. `nova_falha`: algum comando que PASSAVA antes da fase falha depois dela — é o que
 * `julgar_fase` não deixa fechar como ok. `novas` e `antigas` são as duas listas (falha da fase × falha que o projeto já tinha).
 */
export type VerificacaoDaFase = {
  nova_falha: boolean
  /** Uma linha: "`npm run lint` → 0 (antes 0) · `tsc` → 1 (antes 0, NOVO)". */
  resumo: string
  novas?: { comando: string; codigo: number }[]
  antigas?: { comando: string; codigo: number }[]
  /** 20/11: o ensaio de API não rodou por causa do AMBIENTE (o motivo medido pela plataforma). Não entra em `novas`; a QA e o fechamento leem daqui. */
  ensaio_ambiente?: string
}

/**
 * Avaliação de 30/10 (C3, executor/techlead): o TESTE DA FASE que o harness rodou ao fim de uma tentativa — comando, código, duração e as
 * últimas linhas (até 600 caracteres). Antes só vivia na resposta de `executar_fase`; agora `julgar_fase` e a fase de medição (C1/C2) o
 * leem do `atividade.json`. `semTeste`: o teste NÃO INICIOU — exit 255 ou 127, ou saída diferente de 0 em menos de 1 s (na P2b o harness
 * rodou `php artisan test` no host, exit 255 em < 1 s, em 7 fases, e o techlead julgou "passou"); com ela `julgar_fase` recusa
 * `passou: true` até o techlead dizer `teste_nao_rodou_porque` com outra evidência. Campo próprio, e não parte de `verificacao`: a
 * verificação só existe com `comandosDeVerificacao` declarados, e o teste da fase existe em todo projeto.
 */
/**
 * `cortadoNoTeto` (17/11, REIN, Api por base): o processo do teste foi morto no teto de tempo. A saída é parcial e o código de saída
 * é o do corte, não o do teste: não vale como "falhou" nem como "passou" (a suíte de 317 s cortada aos 300 s chegou ao techlead
 * como "saiu 1", e ele gastou 11 min e duas observações procurando o teste vermelho que não existia).
 */
export type TesteDaFase = { comando: string; codigo: number; ms: number; saida?: string; semTeste?: boolean; cortadoNoTeto?: boolean }

/**
 * G.29 melhorias por agente, bloco 1b (decisão 9 do Jean, 27/10): uma documentação feita pela Arquiteta no fechamento, por
 * `documentar` — um subagente próprio, SEM fase. Fica em `Atividade.documentacoes`, com o snapshot do que mudou em
 * `fases/doc-N.diff`; o custo entra em `custoFasesUsd`. O que a base da verdade (`docs/` fora da `.IA`) exige continua passando pelo
 * ok do Jean no merge: o commit (`consolidar`) leva os arquivos, e o cartão do merge lista os de `docs/` à parte.
 */
export type DocumentacaoFeita = {
  /** `d-1`, `d-2`… — a ordem em que foram feitas. */
  id: string
  em: string
  arquivos: string[]
  /**
   * 17/11 (REIN): o que o diff mostrou que o subagente de fato MUDOU. `arquivos` é o pedido; o cartão do merge lista `mudados`, senão um
   * item decidido e não escrito aparecia como escrito. Ausente em registro antigo (vale `arquivos`).
   */
  mudados?: string[]
  instrucao: string
  /** O que o review, o teste ou a decisão mostrou que precisa estar escrito (até 300 caracteres). */
  motivo: string
  base: 'verdade' | 'conhecimento'
  /** O relato do subagente de documentação. */
  resumo: string
  custoUsd: number
  /** `fases/doc-N.diff`, relativo à pasta da atividade. */
  diff: string
  modelo?: string
  /** 15/11 (rodada 2 da REIN): `agente` = escrita pelo agente de documentação da base da verdade (concluir_atividade); ausente = `documentar` da Arquiteta. */
  origem?: 'agente'
}

/** Arquivos que NÃO são código do repositório: a prova e o registro da própria atividade (a fase de kit/prova escreve em provas/). */
export const RE_ARQUIVO_DA_ATIVIDADE = /^(\.\/)?(provas|observacoes|fases)\//

/**
 * 16/11 (rodada 8, item C): na rodada 7 o techlead pediu triagem dizendo "não tenho ferramenta para dispensar fase". A recusa por fase pendente aponta o caminho:
 * fase que não vai rodar por decisão da triagem é dispensada pela Arquiteta; `ja_existia` é só para o que já estava pronto antes da atividade.
 */
const CAMINHO_DA_FASE_QUE_NAO_VAI_RODAR =
  'Se a fase NÃO vai rodar por decisão da triagem, quem a dispensa é a Arquiteta (responder_triagem com "substitui", ou "encerrar" quando nenhum código rodou); ja_existia é só para o que já estava pronto antes da atividade.'

export type Fase = {
  /**
   * IDENTIDADE, não posição — e isso é a trava da etapa 8.5.
   *
   * A ordem de execução é a ordem do array; o número nunca é reatribuído. Uma
   * fase acrescentada no meio ganha o próximo número livre e fica onde deve
   * rodar, o que deixa a lista com números fora de sequência (1, 2, 6, 3…) e é
   * o preço combinado: renumerar é reescrever fase já concluída, e aí o
   * checklist passa a mentir sobre o que a arquiteta julgou
   * (docs/G8-MIKOSHI-SERVIDOR.md §6.4).
   */
  numero: number
  nome: string
  instrucao: string
  /**
   * 06/11 (quarta atividade teste): a instrução do plano aprovado, guardada no primeiro disparo. A reexecução com complemento
   * troca `instrucao` pelo complemento, e a lista de casos que o plano pedia sumia do pacote do techlead (o caso da linha de uso
   * da fase 2 da `duplicar` só o review achou).
   */
  instrucaoDoPlano?: string
  /**
   * Como julgar que a fase passou — campo, não recomendação.
   *
   * A metodologia sempre exigiu teste por fase, mas era prosa: o `PLAN.md`
   * nascia com "_a definir_" e ninguém era obrigado a preencher (visto no 1º
   * teste ponta a ponta da 8.1b, onde as cinco fases ficaram sem teste até o
   * Jean cobrar). Aqui vira trilho, como o resto das travas desta classe.
   */
  teste: string
  /**
   * De quais fases esta depende — números, e é o que decide o que roda junto
   * (etapa 8.7c).
   *
   * Antes da 8.7c a ordem da lista ERA a dependência: a fase só podia começar
   * se a anterior estivesse `ok`. Isso serializa tudo, inclusive o que não tem
   * relação nenhuma — e serializa por acidente, porque ninguém nunca declarou
   * que havia relação. Aqui a dependência passa a ser afirmação explícita da
   * arquiteta, e por isso **verificável**: se duas fases declaradas
   * independentes colidem no merge, o plano estava errado.
   *
   * Vazio significa "não depende de nada" e é o que libera o paralelo. O
   * contrato manda declarar a dependência na dúvida, porque os dois erros têm
   * preços muito diferentes: serializar demais custa tempo, paralelizar de
   * menos não custa nada.
   */
  depende: number[]
  /**
   * Em qual repositório a fase trabalha, quando o projeto tem vários
   * (docs/PLANO-MULTI-REPO.md, fase 2): o executor roda com `cwd` nele, o teste
   * da fase roda nele e os comandos de teste aceitos vêm do `ambientes.json`
   * dele. Ausente em projeto de uma pasta só.
   */
  repositorio?: string
  /**
   * docs/PLANO-IA-ENXUTA.md (2026-10-19): fase de DOCUMENTAÇÃO — a única que
   * o envelope do executor deixa escrever em `docs/.IA` e no `CLAUDE.md`. Nasce
   * na etapa DOCUMENTAR do review, ou numa atividade cujo objetivo é a `.IA`.
   */
  documentacao?: boolean
  /**
   * Decisão do Jean (2026-10-24): fase de AJUSTE SÓ DE COMENTÁRIO, para achado do review final que aponta comentário
   * errado em código que a própria atividade mudou (caso real: um comentário dizia "fase 1 desta atividade" — corrigir
   * isso gerou uma atividade inteira, com gate, review e merge). Só nasce por `acrescentar_fase`, depois do final, e
   * não reabre review nem conta na régua do terceiro final. Não é palavra da Arquiteta: ao fechar a fase,
   * `marcar_fase` confere no diff que só comentário mudou (`conferirSoComentario`, `arquiteta.ts`).
   */
  so_comentario?: boolean
  /**
   * 26/10 (REIN, aviso de sessão expirada): os arquivos que uma fase `so_comentario` MUDOU, medidos pela plataforma ao
   * fechá-la "ok" (`conferirSoComentario`). É o que deixa o `concluir_atividade` reconhecer, sozinho, que um achado de
   * comentário do review final já foi corrigido (`resolverAchadosDeComentario`), em vez de exigir uma atividade nova.
   */
  arquivosDeComentario?: string[]
  /**
   * 2026-10-22 (fase 0 da REIN): fase de AMBIENTE — sem executor. O trabalho é
   * da própria Arquiteta, nas ferramentas de ambiente (consultar, executar,
   * enviar), ou do Jean com ela (uma prova no navegador). Antes não existia: o
   * plano exigia fase de executor, e ela inventava fase de conferência só para
   * cumprir a regra, enquanto o corpo da atividade ficava fora de fase.
   */
  tipo?: 'ambiente'
  /**
   * Avaliação de 30/10 (C2, Arquiteta): fase de MEDIÇÃO — o dev só roda comandos (a suíte inteira, uma contagem) e não muda código;
   * `julgar_fase` recusa `passou: true` se o diff dela não está vazio. Nasce por `acrescentar_fase` DEPOIS da rodada de correção do
   * review (a regra "uma rodada por review" não a barra: ela não corrige nada), não conta no teto de fases de código do porte nem
   * como rodada, e o resultado do teste dela (`testeDaFase`) é o que libera `liberar_publicacao`/`consolidar` quando o
   * revisor declarou "Suíte: não rodada" (C1). Ausente = fase comum.
   */
  medicao?: boolean
  /**
   * 16/11 (Api por base, D1): a fase muda a ENTRADA de todas as rotas ou de todo o sistema (middleware global ou de grupo inteiro, prefixo de
   * rota, bootstrap, autenticação/sessão de todos os pedidos, conexão de banco de todos os pedidos). Uma fase assim quebrou 123 testes antigos
   * e a fase 2 virou um mutirão de 80 min. Com `true`, o plano traz `testesAntigos` e uma fase PRÓPRIA logo depois (`migraTestesAntigos`).
   * Ausente = o plano não declarou (fase de antes disto, ou sem palavra de entrada global na instrução); `false` = declarou que não atravessa.
   */
  atravessa?: boolean
  /** 16/11 (D1): esta fase é a que migra os testes antigos por um apoio central (um helper único) depois de uma fase `atravessa`. */
  migraTestesAntigos?: boolean
  /**
   * G.28 §3 E5 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3, "SPEC com
   * critérios testáveis e rastreabilidade fase → critério") — quais
   * `Atividade.criterios[].id` esta fase deixa observável (`- atende: C1,
   * C3` no PLAN.md). `[]` é `nada` — só para fase de infraestrutura, cujo
   * porquê vai na `instrucao`, não aqui. Ausente = fase gravada antes desta
   * mudança (equivale a `[]`, sem forçar reescrita do que já existe).
   */
  atende?: string[]
  estado: EstadoFase
  /** Sobe a cada nova tentativa da MESMA fase (docs/G7.6-ATIVIDADES.md §1: "a tentativa nova aparece, não se esconde"). */
  tentativa: number
  evidencia?: string
  /**
   * Quando esta fase nasceu, se ela NÃO estava no plano aprovado (2026-09-04).
   *
   * Ausente = fase original, o que torna o campo retrocompatível por
   * construção: atividade gravada antes desta mudança continua válida e lê como
   * "tudo original", que é a verdade sobre ela.
   *
   * POR QUE GRAVAR EM VEZ DE INFERIR. O número já denuncia o acréscimo quando a
   * fase entra no MEIO (a lista fica 1, 2, 6, 3…), e por um tempo foi de graça
   * deduzir dali. Só que a inferência falha justamente no caso comum: acrescentar
   * no fim de um plano de 3 fases dá `numero 4` na posição 4, indistinguível de
   * um plano que sempre teve 4. Metade da deriva era invisível — e é a metade
   * que mais acontece.
   *
   * Para que serve: o Jean aprova um plano de 3 fases e a atividade pode fechar
   * com 7. Cinco das nove fases do aceite do laboratório nasceram assim, e ele
   * não soube de nenhuma. Isto não é gate novo — o item 4 do contrato manda
   * acrescentar quando o teste revela trabalho, e está certo. É o número
   * aparecendo no pulso e na conclusão, enquanto ainda dá para intervir.
   */
  acrescentadaEm?: string
  /**
   * Quantas vezes a arquiteta OLHOU o projeto desde que esta tentativa começou
   * (2026-09-05, item 6 de docs/PONTOS-FRACOS-ARQUITETA.md).
   *
   * A EVIDÊNCIA que pediu o campo: a densidade de observação por veredito cai
   * conforme a atividade cresce. Na última suíte, os casos curtos deram 11
   * observações por veredito (`review-cego`), 7 (`paralelo`), 6,5
   * (`review-defeito`); os longos deram 3,5 (`gate`), 3,5
   * (`paralelo-conflito`), 2,8 (o de duas atividades). Ou seja: quanto mais
   * longa a atividade, MENOS ela olha antes de julgar — exatamente o inverso do
   * que o risco pede.
   *
   * A PESQUISA (arXiv 2604.11978; 2603.29231): *"mesmo uma taxa de erro pequena
   * por passo se acumula ao longo de passos dependentes, levando agentes de
   * desempenho confiável em tarefas curtas a falha quase sistemática em
   * horizontes longos"*. A defesa medida é supervisão DENSA, passo a passo, com
   * verificação estilo checklist por subobjetivo. O checklist já existe aqui: é
   * o campo `teste` de cada fase. O que faltava era a trava — `marcarFase` com
   * veredito `'ok'` recusa enquanto isto for zero.
   *
   * POR QUE NO DISCO, e não numa variável da sessão. A sessão da arquiteta pode
   * cair e ser retomada pelo vigia no meio de uma fase; um contador em memória
   * voltaria zerado e a trava recusaria um veredito legítimo — falso positivo na
   * retomada, que é justamente a hora em que ninguém quer discutir com a
   * ferramenta. Aqui ele atravessa a queda junto com o resto do estado.
   *
   * POR TENTATIVA, e não por fase: `marcarFaseEmCurso` zera. Uma fase que falhou
   * e voltou é trabalho NOVO, e a evidência da tentativa anterior já foi julgada
   * — reaproveitá-la é exatamente o "julgou sem olhar" que o campo existe para
   * impedir.
   *
   * Ausente conta como zero: fase gravada antes desta mudança nunca ficou
   * `em-curso` sob a trava, e quando ficar `marcarFaseEmCurso` a inicializa.
   */
  observacoesNaTentativa?: number
  /**
   * G.25 §8 alavanca 5 (docs/G25-LENTIDAO-DA-ARQUITETA.md §7, "sessão
   * reaproveitada"): o `sessionId` do executor que rodou esta fase — para a
   * fase SEGUINTE retomar a MESMA sessão quando `depende` a incluir e o
   * modelo bater, poupando os 4-7s de nascimento e a releitura dos mesmos
   * arquivos (medido no §1 do documento). Gravado por
   * `gravarSessionIdDaFase`, chamada por `executar_fase` (arquiteta.ts)
   * depois que o executor volta. Ausente = fase que ainda não rodou, ou
   * rodou antes desta etapa.
   */
  sessionId?: string
  /**
   * O modelo com que esta fase rodou — junto com `sessionId`, é o que deixa
   * a fase seguinte decidir se pode retomar (mesmo modelo) ou precisa de
   * sessão nova (modelo mudou, e retomar misturaria o contexto de um modelo
   * dentro do turno de outro).
   */
  modelo?: string
  /**
   * G.25 §8 alavanca 6/G.28 §3 E9 — o MOTIVO da escolha de `modelo`
   * (`modeloSugeridoParaFase`, `arquiteta.ts`): "sugerido (instrução com
   * menos de 400 caracteres e um único arquivo)", "sugerido (padrão)", "2ª
   * tentativa, subiu um degrau", ou "pedido pela Arquiteta, acima do
   * sugerido". G.25 §15 item 1 (rodada 4i, item d1): documentação (.md/.txt)
   * deixou de bastar sozinha para Haiku — só entra aqui se também for curta e
   * de um arquivo só. Gravado junto com `modelo` — ausente é fase que rodou
   * antes desta mudança.
   */
  modeloMotivo?: string
  /**
   * G.25 §10 item 8 (rodada 4d) — HH:MM em que esta fase foi marcada `ok`
   * (`marcarFase`, abaixo). Existe para a recusa reparadora de uma SEGUNDA
   * chamada `marcar_fase(numero, 'ok')` na mesma fase citar quando ela
   * fechou ("a fase N já está ok (marcada às HH:MM) — siga"), em vez de só
   * dizer que já está ok sem dar o quando. Ausente = fase que nunca chegou a
   * `ok`, ou fechou antes desta etapa.
   */
  concluidaEm?: string
  /**
   * 30/10 (REIN, PENDENCIAS-V3 1.32 / BG): a MESMA hora de `concluidaEm`, em ISO. O "HH:MM" não compara com a hora da última
   * publicação no ambiente (índice de escritas, em ISO): a regra de `publicacaoNoAr.ts` precisa saber se esta fase de código foi
   * julgada ok DEPOIS do que está no ar. Gravado onde `concluidaEm` é, apagado na reabertura. Ausente = fase ok de antes do campo.
   */
  concluidaEmIso?: string
  /**
   * G.25 §12 item 2 (rodada 4f) — HH:MM em que esta TENTATIVA entrou
   * `em-curso` (`marcarFaseEmCurso`, abaixo). Existe para a recusa de
   * `executar_fase` numa fase já em curso dizer DESDE QUANDO ("a fase N está
   * em curso desde HH:MM"), em vez de só dizer que está em curso — o caso
   * medido em §12 foi o Jean/a arquiteta sem saber se a tentativa travou ou
   * só está demorando. Sobrescrito a cada nova tentativa (mesma regra de
   * `observacoesNaTentativa`); ausente = fase que nunca ficou `em-curso` sob
   * esta etapa.
   */
  emCursoDesde?: string
  /** O mesmo instante, em ISO: a referência de `arquivos_mudados` no `julgar_fase` (09/11). */
  emCursoDesdeIso?: string
  /** 09/11: fase de correção da QA que a triagem substituiu por outras (`fases_da_qa`): não roda; fecha com julgar_fase ja_existia. */
  substituidaPor?: number[]
  /**
   * 16/11 (rodada 7 da REIN): a fase que a triagem "encerrar sem código" DISPENSOU — não rodou e não vai rodar. O estado fica `ok` (e não um estado novo) de
   * propósito: o grafo, o "pode rodar agora", a entrega, a medição e a web só conhecem pendente/em-curso/ok, e um quarto estado quebraria quem lê. `ja_existia`
   * significa outra coisa (o que a fase pedia já estava pronto) e mentiria aqui. Quem precisa distinguir lê este campo.
   */
  dispensada?: { motivo: string; triagem: string; em: string }
  /** 14/11 (ponto 2): quantas vezes a fase reabriu por achado num arquivo dela, sem gastar tentativa (`julgar_fase` com `ajuste_na_fase`). */
  ajustesNaFase?: number
  /**
   * 15/11 (avaliação das rodadas da REIN, 1.5): a reprovação por ajuste (`julgar_fase` passou: false + ajuste_na_fase) deixa o recado voltar à
   * sessão GUARDADA do dev (`executar_fase` com `resposta_ao_dev`), sem tentativa nova. A marca vale até a volta usá-la ou uma tentativa nova abrir.
   */
  voltaNaSessao?: boolean
  /** Quantas voltas na sessão guardada a tentativa já teve (teto 2, `conferirVoltaNaSessao`); zerado quando uma tentativa nova abre. */
  voltasNaSessao?: number
  /**
   * G.25 §10 item 9 (rodada 4d) — `'ja-existia'` quando o executor relatou
   * (e a arquiteta confirmou com evidência) que esta fase já estava pronta
   * ANTES de começar — código de outra atividade, ou fora do ciclo. Gravado
   * por `marcarFase` quando `marcar_fase` recebe `ja_existia: true`; a fase
   * ainda passa pela trava de evidência normal (§6 — "já existia" também
   * precisa de prova, não é atalho). Usado por `contagemDeriva`/`boletim`
   * para contar essas fases À PARTE das entregues nesta atividade — "3
   * aprovadas" quando as 3 já existiam é o defeito que este campo existe
   * para impedir. Ausente = fase entregue de verdade nesta atividade.
   *
   * **G.29 (PLANO-G29 §2): o campo ganhou um segundo assunto — DE ONDE a fase veio —, no mesmo nome porque a plataforma web
   * já tipa `origem` na fase.** `'plano'` (o plano que o Jean aprovou), `'qa'` (fase de correção aberta pelo veredito da QA),
   * `'review'` (correção aberta pela Arquiteta depois do review final) e `'triagem'` (acréscimo decidido na triagem). Os dois
   * assuntos nunca colidem: `'ja-existia'` só nasce em `marcarFase`, sobre uma fase que o plano já tinha, e as outras só
   * nascem em `acrescentarFases`/`definirFases`. Ausente continua sendo "fase original" — o campo é retrocompatível.
   */
  origem?: 'ja-existia' | 'plano' | 'qa' | 'review' | 'triagem' | 'techlead'
  /**
   * 17/11 (Laboratório): a fase de origem `review` que a Arquiteta acrescentou no fechamento ANTES de o review final rodar (estado `revisao`,
   * `primeiroReviewFinalEm` ainda vazio). Ela não é "a rodada de correção do review" — o review ainda não tinha achado nada —, então
   * `rodadaDeCorrecaoDoReviewJaRodou` não a conta; senão o [bloqueia] do review final ficava sem conserto. Ausente (fase antiga ou acrescentada
   * depois do review) = vale como sempre valeu.
   */
  anteriorAoReview?: boolean
  /**
   * 17/11 (Laboratório): a junção das fases em paralelo (ou o merge que colidiu e foi desfeito) disse que esta fase NÃO trouxe mudança para a
   * branch da atividade. `julgar_fase` com `passou: true` é recusado enquanto o marcador estiver aqui — o techlead aprovou duas fases pelo hash
   * de commits que ficaram só nos ramos `mikoshi-fase-N`. Cai quando a fase roda de novo (`marcarFaseEmCurso`).
   */
  naoEntregou?: { motivo: string; em: string }
  /**
   * G.29: como a QA prova o que esta fase entrega (a seção "como provar" do plano, por critério). Só descreve — quem
   * prova é a QA, pela interface, sem ler o código. Ausente = fase sem prova pela interface.
   */
  comoProvar?: string
  /**
   * G.29 melhorias por agente, bloco 1 (docs/G29-MELHORIAS-POR-AGENTE.md §2 item 2): as convenções do projeto que esta fase
   * segue, cada uma com a fonte ("CLAUDE.md: …", "docs/.IA/decisoes/0003-camadas.md: …", "como bin/tarefa.js faz com o comando
   * prazo: …"), ou `nenhum: <porquê>`. O dev lê no pedido ("confira antes de dizer pronto") e o techlead cobra em `julgar_fase`
   * (`padroes_conferidos`). Obrigatório em fase de desenvolvimento quando o repositório da fase tem convenções escritas (ver
   * `temConvencoesEscritas`); fase gravada antes disto não o tem e continua válida.
   */
  padroes?: string[]
  /**
   * G.29 melhorias por agente, bloco 1: a verificação mecânica do projeto desta TENTATIVA (zerada em `marcarFaseEmCurso`,
   * gravada por `executar_fase` depois do dev). Ausente = o projeto não declara `comandosDeVerificacao`, ou a fase não rodou.
   */
  verificacao?: VerificacaoDaFase
  /** 14/11 (ponto 5): a última tentativa que falhou — o veredito do techlead vai no pedido da tentativa seguinte. */
  ultimaFalha?: { tentativa: number; veredito: string; em: string }
  /** Avaliação de 30/10 (C3): o teste da fase desta TENTATIVA (zerado em `marcarFaseEmCurso`, gravado por `executar_fase` depois do dev). */
  testeDaFase?: TesteDaFase
  /** 04/11: o teste da tentativa anterior saiu vermelho. Sem isto, a nova tentativa é por texto, guarda ou ajuste e não sobe de modelo sozinha. */
  testeAnteriorFalhou?: boolean
  /**
   * Decisão do Jean (2026-10-26, item 5 da reavaliação): cada vez que `reabrir_fase` voltou esta fase de `ok` para
   * pendente, com o motivo que a Arquiteta deu. Caso real: um achado novo mostrou que uma fase fechada estava errada, e
   * como `marcar_fase` não desfaz um `ok`, a Arquiteta abria uma fase NOVA para corrigir a concluída — o plano crescia e
   * a fase original continuava dizendo "passou". Cada reabertura soma uma `tentativa`, como a fase que falhou: o
   * checklist mostra a tentativa nova, não esconde. Ausente = nunca foi reaberta.
   */
  reaberturas?: { em: string; motivo: string }[]
  /**
   * G.29 (simulação local): a TERCEIRA falha de uma fase conduzida pelo techlead. Antes, `julgar_fase(passou:false)` recusava e
   * a fase ficava `em-curso` na tentativa 3 — e, depois da triagem decidir "fase", o techlead não conseguia rodá-la de novo
   * (`executar_fase` mandava `marcar_fase`, que ele não tem). Agora a falha é GRAVADA (a fase volta a `pendente` com a
   * tentativa somada) e a fase fica marcada: `executar_fase` a recusa até a triagem ser respondida. `responder_triagem`
   * (qualquer decisão) limpa o `aguardaTriagem`; a decisão "fase"/"jean" libera a quarta tentativa, e "pendência" fecha a fase
   * com `julgar_fase passou:true` citando a triagem. Ausente = a fase não espera triagem.
   */
  aguardaTriagem?: boolean
  /**
   * Quando a fase foi marcada com `aguardaTriagem` (ISO). Sobrevive ao `aguardaTriagem` limpo: é a âncora que compara com
   * `triagem.resposta.em` (só uma resposta POSTERIOR à marca libera a fase) e a prova de que o fechamento por "pendência" é desta
   * fase. Some quando a fase roda de novo ou fecha.
   */
  aguardaTriagemDesde?: string
  /**
   * PENDENCIAS-V3 1.33 (BH, 30/10): o dev desta tentativa bateu no teto de impasse (15 min sem alterar arquivo) ou terminou escrevendo
   * "IMPASSE: …". Gravada por `executar_fase` (`gravarImpasseDaFase`). Com ela, `julgar_fase passou:false` NÃO abre a tentativa seguinte
   * sozinha: a fase fica `aguardaTriagem` (como na terceira falha) e a próxima tentativa só roda depois da triagem respondida — e sem
   * subir o modelo (impasse não é falta de capacidade do modelo). Some quando a fase roda de novo ou fecha.
   */
  impasse?: ImpassePersistido
  /**
   * G.29 melhorias por agente, bloco 1b: os arquivos que ESTA fase tocou, medidos pelo harness no pacote do techlead
   * (`arquivosTocadosNaFase`). É com isto que a correção do techlead sabe de que fases ela depende (as `ok` que tocaram os mesmos
   * arquivos) e o que a atividade já mexeu (`correcao-do-techlead.ts`). Ausente = a fase rodou sem pacote (modo antigo).
   */
  arquivosTocados?: string[]
  /**
   * Regra do teste (decisão do Jean, 28/10, depois da rodada 0 da REIN): o TECHLEAD decide o teste da fase ANTES de o dev rodar —
   * arquivo, caso, situação e a redundância conferida contra os testes da área (`decidir_teste`). Fato medido: o dev da fase 3
   * rodou `php artisan test --filter=Os` (673 testes, no docker) várias vezes em 106 chamadas, 20 min, US$ 5,29. Com isto gravado,
   * `executar_fase` aceita a fase, o comando do teste passa a ser o do arquivo/caso decidido, e `julgar_fase` cobra que o diff não
   * tocou outro arquivo de teste. Ausente = fase que dispensa (ambiente, documentação, só-comentário) ou ainda não decidida.
   */
  testeDecidido?: TesteDecidido
}

/** O teste de uma fase, decidido pelo techlead (`decidir_teste`). Gravado também em `plano.json` (`fases[N].testeDecidido`). */
/** 16/11 (A1/A2/A3): um critério de código sem prova executada na máquina da plataforma; `por` diz quem declarou, `fase` a fase do techlead (A2). */
export type SemProvaExecutada = {
  /** Vazio quando a declaração é sobre um arquivo e não se sabe de qual critério ele depende (17/11): o bloco mostra só o arquivo. */
  criterio: string
  porque: string
  por: 'arquiteta' | 'techlead'
  fase?: number
  /**
   * 17/11: o arquivo de servidor a que a declaração do techlead se refere (`Dockerfile`). Na atividade do CLI de tarefas a fase 4 declarou
   * "C1, C2, C3, C4, C5, C9" (todos os critérios da fase) por UM Dockerfile: o Jean lia seis critérios sem prova e a declaração era sobre um arquivo.
   */
  arquivo?: string
}

export type TesteDecidido = {
  /** Relativo ao repositório da fase: `tests/Feature/OsPendenciaTest.php`, `src/x.test.ts`. */
  arquivo: string
  /** O nome do caso: `test_pendencia_no_cabecalho`, `"mostra a pendência"`. */
  caso: string
  /**
   * `novo` (arquivo novo), `estendido` (caso novo num arquivo existente), `ja-coberto` (um caso que já existe prova a fase: o dev
   * não escreve teste) ou `sem-suite` (repositório sem suíte: `arquivo` é o de código que a fase prova; o comando, se houver, é `php -l`).
   */
  situacao: 'novo' | 'estendido' | 'ja-coberto' | 'sem-suite' | 'sem-teste' | 'migra-testes'
  /** Por que o caso não repete um teste que já existe na área (até `TETOS_DOS_AGENTES.redundanciaDoTeste`). */
  redundancia: string
  /** O comando exato, quando o techlead o deu (aceito pelo repositório); sem ele, `executar_fase` monta sobre o corredor. */
  comando?: string
  /**
   * BM (AVALIACAO-FECHAMENTO-REIN, 30/10): os outros casos que a MESMA fase pede (a fase 2 pedia cinco, a 8 pedia dois). Com um
   * caso só o dev lia "escreva SÓ este caso", escrevia um e a tentativa 2 completava os outros (~US$ 1,60 e 6 min por fase).
   * Com `outros`, o dev recebe a lista inteira e o comando roda os arquivos inteiros, sem filtro de caso.
   */
  /**
   * `ou` (17/11): o plano pôs o caso num cabeçalho com mais de um arquivo ("Em Entrar.test.ts/useEntrar.test.ts: …"); o caso fica em `arquivo` e
   * os outros arquivos do cabeçalho ficam aqui. O dev lê "ou em …" e o comando da fase roda todos.
   */
  outros?: { arquivo: string; caso: string; emCasoExistente?: boolean; ou?: string[] }[]
  /** 14/11 (ponto 2): o que o techlead deixou de fora dos casos do plano, e por quê (`casos_fora`) — o review lê em vez de cobrar de novo. */
  casosFora?: string
  /** 15/11 (avaliação de 14/11, 4.1): o porquê de o arquivo decidido não ser um dos que o plano cita (`fora_do_plano`); vai ao diário e ao dev. */
  foraDoPlano?: string
  /** 16/11 (A2): a validação de servidor (nginx -t, sh -n…) que o dev roda junto do teste quando a fase toca arquivo de servidor; o harness não a roda. */
  validacaoDeServidor?: string
  /** Quando foi decidido (ISO) e em que tentativa da fase. */
  em: string
  tentativa: number
}

export type EstadoAtividade =
  /**
   * Nasceu de um achado de OUTRO objetivo e está esperando a vez (etapa 8.5).
   *
   * Existe por causa da trava de uma atividade ativa por projeto: o achado
   * aparece no meio de outra atividade, e sequestrar a atividade em curso para
   * caber nele é justamente o que a §4.1 proíbe. "Registrar sem iniciar"
   * guarda o trabalho com pasta, SPEC e vínculo — e `obterAtiva` ignora este
   * estado, então a trava continua valendo sem exceção nenhuma.
   */
  | 'registrada'
  /**
   * 2026-10-22: a plataforma (mikoshi-web) abriu a atividade no instante em que
   * o Jean enviou o pedido, antes de a Arquiteta ler qualquer coisa. Conta como
   * ativa: a pergunta feita antes da SPEC já tem dona, e a tela mostra a
   * atividade na hora. `iniciar` ASSUME esta (mesma pasta, mesmo slug) em vez de
   * criar outra; um pedido que era só uma pergunta fecha como respondido
   * (a ponte cuida disso no fim do turno).
   */
  | 'recebida'
  | 'spec'
  /**
   * G.29 (PLANO-G29 §2): a SPEC tem o ok do Jean e a Arquiteta escreve o plano. Só existe quando a atividade tem PO
   * (`Atividade.comPo`): `aprovarSpec` leva `spec → plano`, e `definirFases` leva `plano → aguardando-ok`. Sem PO (SPEC e
   * plano num ok só) a atividade continua em `spec` até o `definirFases`, como sempre foi.
   *
   * **Isto REVERTE a decisão de 2026-09-05 abaixo ("`plano` saiu"), e o motivo daquela decisão continua valendo: o
   * estado só entra porque agora há quem o atribua** (`aprovarSpec`) **e quem o consuma** (`definirFases`, `papelAtual`).
   * O defeito que a régua de 31/08 apontava — estado declarado que nenhuma linha atribui — é o que o teste seco
   * `testar-agentes-estado.mjs` confere para os quatro estados novos.
   */
  | 'plano'
  | 'aguardando-ok'
  /**
   * Plano aprovado, fases rodando — e é aqui que a atividade fica até fechar.
   *
   * **`review` e `consolidacao` moravam aqui e saíram** (2026-08-31): eram
   * estados declarados e INALCANÇÁVEIS — nenhuma linha do código atribuía
   * nenhum dos dois a `a.estado`, então só se chegava neles editando o
   * `atividade.json` à mão. E chegar era uma armadilha: `acrescentarFases` os
   * aceitava e respondia "a atividade segue em executando", enquanto
   * `podeExecutarFase` os recusava. A fase nova entrava, não rodava, `concluir`
   * recusava por fase pendente, e a arquiteta (certa) se negava a marcar `ok`
   * um trabalho que não aconteceu. Fim de linha, sem saída.
   *
   * Sumiram em vez de virarem transições de verdade porque review e
   * consolidação **não são estados, são passos** — os itens 5 e 6 do contrato,
   * feitos com o plano aprovado e as fases andando. Um estado que ninguém
   * atinge é uma segunda história sobre o ciclo, contada ao lado do código e
   * livre para discordar dele (§0.3.2). Se um dia a dock precisar mostrar "ela
   * está revisando", isso é feature nova e nasce com quem a escreva.
   *
   * **`plano` sobreviveu àquela limpeza e saiu em 2026-09-05**, pela mesma
   * régua e sem novidade nenhuma: `grep "'plano'"` achava a declaração, a
   * guarda do `definirFases` — e mais nada. Nenhuma linha jamais o atribuiu, o
   * disco nunca o viu, e o ciclo real vai de `spec` direto para
   * `aguardando-ok`, que é `definirFases` gravando o plano. Ele não era um
   * estado: era o NOME de um passo, o mesmo engano de review e consolidação.
   *
   * Isto não é capricho de tipo — é a §0.3.2 outra vez. Um estado inalcançável
   * convida a chegar nele à mão, e aí a atividade cai numa combinação que
   * ninguém testou (foi assim que `review`/`consolidacao` fechavam a saída:
   * aceitos por uma ferramenta, recusados pela outra).
   *
   * **G.29 atualiza os dois parágrafos acima, sem desmenti-los:** `plano` volta como estado (ver o comentário dele) porque
   * agora é atribuído e lido; `review` continua NÃO sendo estado — o review final é um passo da Arquiteta —, mas o
   * ESTADO `revisao` (abaixo) é outra coisa: é "a bola está com a Arquiteta do fechamento", atribuído por
   * `entregarParaQa`/`registrarVereditoQa` e lido por `papelAtual`. Quem quiser saber em que passo do review ela está
   * continua perguntando ao `REVIEW.md`, não ao estado.
   */
  | 'executando'
  /** G.29: todas as fases `ok` e `plano.qa.exigida` — a QA prova os critérios pela interface (`entregarParaQa` → `registrarVereditoQa`). */
  | 'qa'
  /** G.29: fases (e QA, quando houve) prontas — a Arquiteta do fechamento faz o review final, consolida, documenta e conclui. Uma fase de correção (`acrescentarFases`, `origem: 'review'`) devolve a atividade a `executando`. */
  | 'revisao'
  /** G.29: o gate do merge está aberto, esperando o Jean. Antes disto o estado durante o gate não era gravado (continuava `executando`). */
  | 'aguardando-merge'
  | 'concluida'
  | 'cancelada'

/**
 * O `atende` como a Arquiteta o escreve (26/10, REIN): o PLAN.md mostra "atende: nada" e ela devolveu esse mesmo "nada" — como
 * texto solto ou como item da lista (`["nada"]`), que virava "declara atender NADA, que não é um critério desta SPEC". "nada"
 * (e "nenhum"/"-") é `[]` em qualquer forma; texto com vírgulas é a lista (`"C1, C3"`). `undefined` segue `undefined`: o campo
 * ausente tem regra própria (obrigatório com critérios, salvo documentação, so_comentario e ambiente).
 */
/**
 * PENDENCIAS-V3 1.20 (AU, P2b da REIN, 29/10): a fase que manda PUBLICAR no servidor (um verbo de publicação e, na mesma frase, o
 * servidor/homologação/produção/"no ar") sem `tipo: 'ambiente'` ia ao dev, que não tem ferramenta de ambiente — a fase 20 perdeu uma
 * tentativa ("ferramenta de ambiente negada") e o techlead publicou por fora. Uma frase: sem ponto nem quebra de linha entre o verbo e
 * o alvo, para "corrija o bug que a QA viu em homologação" não casar.
 */
export const MANDA_PUBLICAR_NO_SERVIDOR = /\b(?:re)?(?:publi(?:que|car|ca|cação|cacao)|envi(?:e|ar)|copi(?:e|ar)|sub(?:a|ir)|implant(?:e|ar))\b[^.\n]{0,100}\b(?:servidor|homologa[çc][ãa]o|produ[çc][ãa]o|no ar)\b/i
// BF (1.31): `MEXE_NO_SERVIDOR` e `recusaDeFaseQueMexeNoServidor` moram em `receitaDePublicacao.ts` (puro, testável sem esta classe).
export { MEXE_NO_SERVIDOR, faseMexeNoServidor, recusaDeFaseQueMexeNoServidor } from './receitaDePublicacao'
import { MEXE_NO_SERVIDOR, faseMexeNoServidor, recusaDeFaseDeAmbienteSemAutor, recusaDeFaseQueMexeNoServidor, revisaoAntesDaPublicacao } from './receitaDePublicacao'
import { faseEhDeRepositorioCoberto, type CoberturaDoAmbiente } from './ambienteDaAtividade'

/**
 * Um ciclo entre as fases que ainda não estão ok (A depende de B, B depende de A): devolve os números em ordem, ou `null`. Fase ok
 * já rodou e não prende ninguém.
 */
export function cicloDeDependencias(fases: ReadonlyArray<Pick<Fase, 'numero' | 'depende' | 'estado'>>): number[] | null {
  const abertas = new Map(fases.filter((f) => f.estado !== 'ok').map((f) => [f.numero, (f.depende ?? []).filter((d) => d !== f.numero)]))
  const cor = new Map<number, 'cinza' | 'preta'>()
  const pilha: number[] = []
  const visitar = (n: number): number[] | null => {
    cor.set(n, 'cinza')
    pilha.push(n)
    for (const d of abertas.get(n) ?? []) {
      if (!abertas.has(d)) continue
      if (cor.get(d) === 'cinza') return [...pilha.slice(pilha.indexOf(d)), d]
      if (!cor.has(d)) {
        const c = visitar(d)
        if (c) return c
      }
    }
    pilha.pop()
    cor.set(n, 'preta')
    return null
  }
  for (const n of abertas.keys()) {
    if (cor.has(n)) continue
    const c = visitar(n)
    if (c) return c
  }
  return null
}

/**
 * O nome da branch quando o projeto não tem convenção nem a Arquiteta escolheu um (02/11, decisão do Jean: nenhum nome de branch,
 * mensagem de commit ou código no repositório do projeto cita a plataforma — era `mikoshi/<slug>`).
 */
export function branchPadraoDaAtividade(slug: string): string {
  return `feat/${slug}`
}

export function normalizarAtende(v: string[] | string | undefined): string[] | undefined {
  if (v === undefined) return undefined
  const itens = (Array.isArray(v) ? v : v.split(/[,;]/)).map((x) => x.trim()).filter((x) => x && !/^(?:nada|nenhum|nenhuma|-|—|n\/a)$/i.test(x))
  return itens
}

/**
 * G.29 melhorias por agente, bloco 1: o repositório tem convenções ESCRITAS que uma fase possa seguir ou esquecer? É o `CLAUDE.md`
 * (ou `AGENTS.md`) da pasta, ou uma `.IA` com algo além das partes locais desta máquina (`environment/`, `state/`, `rascunho/`:
 * ficha de ambiente e rascunho não são convenção). Só aí `padroes` passa a ser obrigatório — num projeto sem nada escrito, exigir o
 * campo seria pedir à Arquiteta que invente convenção.
 */
export function temConvencoesEscritas(pasta: string): boolean {
  if (existsSync(join(pasta, 'CLAUDE.md')) || existsSync(join(pasta, 'AGENTS.md'))) return true
  const ia = pastaIA(pasta)
  if (!existsSync(ia)) return false
  try {
    return readdirSync(ia).some((nome) => !(PARTES_LOCAIS_DA_IA as readonly string[]).includes(nome))
  } catch {
    return false
  }
}

/** `padroes` como a Arquiteta escreve: aparado, sem item vazio nem repetido. `undefined` quando não sobra nada. */
function normalizarPadroes(v: string[] | undefined): string[] | undefined {
  const itens = [...new Set((v ?? []).map((p) => (typeof p === 'string' ? p.trim() : '')).filter(Boolean))]
  return itens.length ? itens : undefined
}

/** O mesmo arquivo, apesar de um caminho vir da raiz do projeto e o outro do repositório (`api/x.ts` e `x.ts`). */
function mesmoArquivo(a: string, b: string): boolean {
  const x = a.replace(/\\/g, '/')
  const y = b.replace(/\\/g, '/')
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`)
}

/** Um achado [bloqueia]/[corrige] do review final e o que foi feito com ele (ver `Atividade.achadosDoFinal`). */
export type AchadoDoFinal = {
  arquivo: string | null
  linha: number | null
  texto: string
  /** `correcao` (item 13 da PENDENCIAS-V2): baixa dada por `conferir_correcao` — a Arquiteta leu o diff da fase de correção que o resolveu. */
  resolvido?: { tipo: 'comentario' | 'documentacao' | 'evidencia' | 'correcao'; como: string; em: string; automatico?: boolean }
}

/** O `onde` do achado, como o revisor o escreveu: `arquivo:linha`, só `arquivo`, ou "(sem arquivo)". */
export const ondeDoAchado = (x: Pick<AchadoDoFinal, 'arquivo' | 'linha'>): string => (x.arquivo ? `${x.arquivo}${x.linha ? `:${x.linha}` : ''}` : '(sem arquivo)')

/**
 * A condução da atividade: o maior entre `custoConducaoUsd` e a soma de `custoPorPapelUsd`. 15/11 (rodada 1 do observacao-do-cliente):
 * `custoConducaoUsd` vem do contador da PERNA/processo corrente da ponte (recomeça do zero a cada relançamento do vigia) e só era
 * gravado em concluir/cancelar; o fim da rodada de teste lia o valor velho (US$ 1,39) e o total saiu 4,19 contra fases 2,80 + condução
 * 5,73. A soma por papel só cresce (`somarCustoDoPapel` incrementa, nunca atribui), então vale como piso.
 */
export function conducaoDaAtividade(a: Pick<Atividade, 'custoConducaoUsd' | 'custoPorPapelUsd'>): number {
  const porPapel = a.custoPorPapelUsd
  const soma = porPapel ? Object.values(porPapel).reduce<number>((t, v) => t + (typeof v === 'number' && Number.isFinite(v) ? v : 0), 0) : 0
  return Math.max(a.custoConducaoUsd ?? 0, soma)
}

/**
 * Item 23 (G29 melhorias por agente): a lista dos achados do review final em aberto COM índice e `onde` — a mesma nas recusas de
 * `concluir_atividade`, de `achados_resolvidos` e de `registrar_pendencias`. Na atividade de 27/10 o `achados_resolvidos` recusou na
 * primeira porque o texto que a Arquiteta citou não bateu; o índice e o `arquivo:linha` desta lista são o que ela aponta.
 */
export function listaDosAchadosAbertos(abertos: readonly AchadoDoFinal[], corte = 160): string {
  return abertos.map((x, i) => `${i + 1}. ${ondeDoAchado(x)} — ${x.texto.slice(0, corte)}`).join('\n')
}

/**
 * Item 23: qual achado em aberto uma referência aponta (índice 0 do vetor, ou -1). Aceita, nesta ordem: o NÚMERO da lista ("2", "#2",
 * "achado 2"), o `arquivo:linha` (ou `arquivo:ini-fim`) do `onde` — o mesmo arquivo com caminho da raiz ou do repositório vale —, o
 * arquivo sozinho quando só um achado aberto o cita, e um trecho do texto (6 caracteres ou mais). `jaEscolhidos` evita apontar o mesmo
 * achado duas vezes quando dois deles têm o mesmo `arquivo:linha`.
 */
export function indiceDoAchadoAberto(abertos: readonly AchadoDoFinal[], referencia: string, jaEscolhidos: ReadonlySet<number> = new Set()): number {
  const ref = referencia.trim()
  const livre = (i: number): boolean => i >= 0 && i < abertos.length && !jaEscolhidos.has(i)
  const numero = /^(?:achado\s*)?#?(\d+)$/i.exec(ref)
  if (numero) return Number(numero[1]) - 1
  const arquivoLinha = /^(.+?):(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(ref)
  if (arquivoLinha) {
    const [, arquivo, ini, fim] = arquivoLinha
    const de = Number(ini)
    const ate = fim ? Number(fim) : de
    const i = abertos.findIndex((x, j) => livre(j) && !!x.arquivo && mesmoArquivo(x.arquivo.toLowerCase().replace(/^\.\//, ''), arquivo.toLowerCase().replace(/^\.\//, '')) && x.linha !== null && x.linha >= de && x.linha <= ate)
    if (i >= 0) return i
  }
  if (/^[\w./\\-]+\.[A-Za-z0-9]{1,8}$/.test(ref)) {
    const doArquivo = abertos.map((x, j) => (livre(j) && !!x.arquivo && mesmoArquivo(x.arquivo.toLowerCase(), ref.toLowerCase().replace(/^\.\//, '')) ? j : -1)).filter((j) => j >= 0)
    if (doArquivo.length === 1) return doArquivo[0]!
    if (doArquivo.length > 1) return -1 // dois achados no mesmo arquivo: ambígua, aponte por arquivo:linha ou pelo número
  }
  if (ref.length < 6) return -1
  return abertos.findIndex((x, j) => livre(j) && (x.texto.toLowerCase().includes(ref.toLowerCase()) || ondeDoAchado(x).toLowerCase().includes(ref.toLowerCase())))
}

/** Número de card plausível: de 3 a 9 dígitos (o mesmo piso de `CITACAO_COM_PALAVRA_RE` em `ponte/tasks.mjs`). */
export function cardValido(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 100 && n <= 999_999_999
}

// Mesmo espírito de `CITACAO_COM_PALAVRA_RE` e `CITACAO_COM_CERCA_RE` (`ponte/tasks.mjs`), mas só de 5 dígitos para cima: o card sai do TÍTULO sem
// ninguém ter dito que é card, e "tarefa 12" é numeração de lista. Depois da palavra vale a lista ("tasks 22460 e 22461"): com mais de um número
// o título é ambíguo e nada se adivinha.
const CARD_NO_TITULO_COM_PALAVRA_RE = /\b(?:tasks?|tarefas?|cards?)\s*#?\s*(\d{5,9}(?:\s*(?:,|\/|\be\b|\bou\b)\s*#?\d{5,9})*)(?!\d)/gi
const CARD_NO_TITULO_COM_CERCA_RE = /(?<![\w#])#(\d{5,9})(?!\d)/g

/**
 * O card do Azure da atividade e de onde ele veio: o campo `card` (a conversa o passou ao abrir) ou, na falta dele, o único número de card
 * citado no título. Dois números diferentes no título, ou nenhum: `null` (a plataforma não adivinha qual é o card). Pura.
 */
export function cardDaAtividade(a: Pick<Atividade, 'card' | 'titulo'>): { card: number; origem: 'campo' | 'titulo' } | null {
  if (cardValido(a.card)) return { card: a.card, origem: 'campo' }
  const ids = new Set<number>()
  const titulo = typeof a.titulo === 'string' ? a.titulo : ''
  for (const re of [CARD_NO_TITULO_COM_PALAVRA_RE, CARD_NO_TITULO_COM_CERCA_RE]) {
    for (const m of titulo.matchAll(re)) for (const n of m[1]!.match(/\d{5,9}/g) ?? []) ids.add(Number(n))
  }
  return ids.size === 1 ? { card: [...ids][0]!, origem: 'titulo' } : null
}

export type Atividade = {
  apelido: string
  slug: string
  titulo: string
  objetivo: string
  estado: EstadoAtividade
  fases: Fase[]
  criadaEm: string
  concluidaEm?: string
  /** O pedido era só uma pergunta ou um comando, respondido sem abrir trabalho (a "casca" `recebida` que fechou — ver `fecharRecebida` na ponte e `assumir`). */
  respondida?: boolean
  /**
   * G.25 §11 (rodada 4e, achado 2 — "um custo só"): o custo das FASES
   * (executores + reviews, tudo que `somarCusto` soma) — o nome CERTO agora,
   * depois de anos carregando o nome errado (`custoTotalUsd`, que só somava
   * fases apesar do nome — docs/G8.8-LEVANTAMENTO, item 9 do contrato).
   * `lerEstado`, abaixo, MIGRA uma atividade antiga gravada só com o
   * `custoTotalUsd` velho (fases, sem condução): na leitura, o valor vira
   * `custoFasesUsd` — sem isso, uma atividade da VPS de antes desta rodada
   * perderia o número ao ser relida.
   */
  custoFasesUsd: number
  /**
   * O custo ESTIMADO da condução — o turno da própria arquiteta, separado do
   * custo das fases (ver o comentário de `custoFasesUsd`). Default 0:
   * atividade gravada antes desta etapa não tem o campo no disco, e `?? 0`
   * na leitura trata isso como "condução não medida ainda", que é a verdade
   * sobre ela — não zero gasto, mas zero REGISTRO.
   *
   * ATRIBUÍDO, não somado — ver `registrarCustoConducao`: a estimativa é um
   * TOTAL acumulado do turno (soma de `usage` de cada mensagem `assistant`),
   * não um incremento por chamada. Somar aqui contaria o mesmo turno várias
   * vezes.
   */
  custoConducaoUsd?: number
  /**
   * G.25 §11 (rodada 4e, achado 2): `custoFasesUsd + (custoConducaoUsd ?? 0)`
   * — a ÚNICA fonte do total da atividade, gravada DE VERDADE no arquivo
   * (`concluir()`/`cancelar()` calculam e atribuem este campo ANTES do
   * `this.salvar(a)` que fecha a atividade, não só num `const totalUsd`
   * local que morria com a chamada — esse era o defeito: o boletim mostrava
   * o total certo, mas `atividade.json` nunca ficava com ele). Ausente (ou
   * desatualizado) enquanto a atividade está em curso — quem precisa do
   * total AGORA, no meio da execução, soma `custoFasesUsd +
   * (custoConducaoUsd ?? 0)` na hora (ver `resumo()`), o mesmo cálculo, só
   * que ainda não persistido.
   */
  custoTotalUsd?: number
  /**
   * Sessão do SDK que o EXECUTOR está usando neste projeto — o `--resume` que
   * faz as fases acumularem contexto do repo (docs/G7.6-ATIVIDADES.md §0.3).
   * Mora aqui, e não num registro à parte, porque a memória da arquiteta é a
   * pasta da atividade (docs/G8-MIKOSHI-SERVIDOR.md §0.6.3, item 2).
   */
  sessaoExecutor?: string | null
  /**
   * G.25 §15 item 5 (rodada 4i, item b) — quantas vezes `observar_projeto`
   * rodou SEM nenhuma fase `em-curso` para creditar (`registrarObservacao`,
   * abaixo, credita aqui quando `emCurso` está vazio). Existe só para
   * destravar `marcarFase` com `ja_existia: true` numa fase que nunca
   * começou: a reexecução do §15 mostrou a Arquiteta obrigada a gastar um
   * executor por fase só para ganhar o direito de dizer "não precisava" —
   * aqui ela pode rodar `observar_projeto` (git log/git diff/o teste) ANTES
   * de marcar qualquer fase, e essa observação conta como a MESMA evidência
   * que a trava do item 6 sempre exigiu. Nunca decrementado nem zerado por
   * tentativa (não há tentativa numa fase que não começou) — soma pela
   * atividade inteira.
   */
  observacoesForaDeFase?: number
  /**
   * Pasta da atividade (docs/G8-MIKOSHI-SERVIDOR.md §4): `~/atividades/<slug>`
   * enquanto viva, `~/backlog/<slug>` depois de fechada.
   */
  pasta: string
  /**
   * De quem esta atividade nasceu (etapa 8.5) — o lado "de onde vim" do
   * vínculo. O outro lado é o `gerou` da origem: os dois são gravados na mesma
   * chamada, porque um vínculo que só existe de um lado é o que faz o achado
   * sumir (quem abre a pasta filha não sabe o contexto, ou quem lê a origem não
   * sabe que sobrou trabalho).
   */
  origem?: VinculoAtividade
  /** O que esta atividade gerou e ficou registrado esperando a vez (etapa 8.5). */
  gerou?: VinculoAtividade[]
  /**
   * O que aconteceu na consolidação: o que foi commitado, ou por que não havia
   * o que commitar. Preenchido por `concluir` — ver o comentário lá.
   */
  consolidacao?: string
  /**
   * G.24 A4 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A, "uma decisão por
   * pergunta"): as perguntas já respondidas nesta atividade, para
   * `perguntar_ao_jean` recusar a repetição — a mesma dúvida voltando meia
   * hora depois porque a arquiteta perdeu o fio, e o Jean respondendo a
   * mesma coisa duas vezes.
   *
   * `resumo` é `normalizar(pergunta).slice(0, 120)` (ver `arquiteta.ts`);
   * `resposta` é o que o Jean respondeu, também resumido — o bastante para
   * citar de volta na recusa ("você já tem a resposta: ..."), não a
   * conversa inteira. Guardado na ATIVIDADE, não em memória do processo,
   * porque o processo da ponte pode reiniciar (reconexão) no meio dela e a
   * regra tem de sobreviver a isso — a mesma razão de `sessaoExecutor`.
   */
  /** `em` (desde 08/11): a hora da resposta — o vermelho da suíte só se aceita com resposta do Jean posterior à medida. */
  perguntasRespondidas?: { resumo: string; resposta: string; em?: string }[]
  /**
   * 14/12: as perguntas em que o prazo venceu e a Arquiteta seguiu a recomendação (`prazo-da-pergunta.ts`). Lista À PARTE de
   * `perguntasRespondidas` de propósito: não é resposta do Jean, e as guardas que exigem as palavras dele só leem aquela. Só
   * `suite_vermelha_aceita` e a dispensa da QA leem as duas (`respostasParaAsGuardas`). Aparece no cartão do merge.
   */
  decisoesPorPrazo?: DecisaoPorPrazo[]
  /**
   * O ambiente do DKT (docs/G8.8-AMBIENTE-DKT.md) de onde este trabalho
   * partiu, quando `iniciar_atividade` o recebeu — o nome bate com uma chave
   * de `.IA/environment/ambientes.json` do projeto (`src/main/ambientes.ts`,
   * `lerAmbientes`).
   *
   * Ausente é o caso comum: atividade sem ligação com homolog/prod, cuja base
   * continua sendo a branch atual do clone — comportamento de sempre, e
   * deliberadamente inalterado (Fase 6 do G.8.8a: sem isto, nada no ciclo
   * muda, para o laboratório e os evals não mudarem de comportamento).
   */
  ambiente?: string
  /**
   * O nome de branch ESCOLHIDO pela arquiteta em `iniciar_atividade` —
   * ajuste do G.8.8a: o padrão de nome de branch é do PROJETO, não da
   * Mikoshi (o Jean recusou o prefixo fixo `mikoshi/<slug>` num repositório
   * de terceiros). Quando o ambiente declara `convencaoBranch`
   * (`ambientes.ts`), este campo precisa vir preenchido seguindo aquela
   * convenção — `criarBranchDaAtividade` recusa a criação sem ele. Sem
   * `convencaoBranch` no ambiente, este campo é opcional e, se ausente, a
   * branch nasce como `feat/<slug>` (`branchPadraoDaAtividade`; até 02/11 era
   * `mikoshi/<slug>`, e o Jean decidiu que nenhum nome de branch cita a plataforma).
   */
  branchPedida?: string
  /**
   * O card do Azure DevOps desta atividade (21/12, decisão do dono: toda atividade é de um card). Vem na casca que a web cria
   * (`atividade.json` em `recebida`, do `card` que a conversa passou em `iniciar_atividade`) e `assumirRecebida` o preserva. No fim da
   * atividade a plataforma lê o card (`concluir_atividade`, passo do card) e o agente de documentação o usa. Ausente: `cardDaAtividade` ainda
   * procura um número de card no título.
   */
  card?: number
  /**
   * A branch DE FATO criada a partir da BASE do `ambiente` — só existe
   * depois de `aprovar_plano` aprovado, e só quando `ambiente` foi dado (ver
   * o comentário lá para o porquê da ordem: git primeiro, estado muda
   * depois). Ausente com `ambiente` presente significa "ainda não aprovou o
   * plano". O nome é `branchPedida` quando ela veio informada, ou
   * `feat/<slug>` quando o projeto não declara `convencaoBranch`.
   */
  branch?: string
  /**
   * Projeto com vários repositórios (docs/PLANO-MULTI-REPO.md, fase 3): a
   * branch da atividade em CADA repositório tocado — o nome é o mesmo em
   * todos, e `branch` acima também o guarda, para quem só conhece um.
   */
  branches?: Record<string, string>
  /**
   * Decisão do Jean (2026-10-24, bloco 6): de onde a branch nasce em repositórios em que NÃO é a base — o
   * `partir_de` de `iniciar_atividade`/`assumir_atividade`, repositório → branch remota (sem o `origin/`).
   * O caso real: uma atividade publicou no Ctrle a branch `mikoshi/rein-…-corrigir-a-rota-…` (o Jean ainda não
   * mergeara) e a seguinte precisava corrigir um comentário no MESMO arquivo, mas nasceria da `6.6.0.1`, sem a
   * mudança. Só a ORIGEM muda: o merge/a publicação do fim continuam indo para a base de sempre, e o diff da
   * atividade (o que ela mesma mudou) é medido contra esta ref, não contra a base.
   */
  partirDe?: Record<string, string>
  /**
   * Só em sub-atividade registrada: as branches da atividade de origem que a Mikoshi não leva à base sozinha
   * (o merge é do Jean) e já têm commit — repositório → branch. É a sugestão de `partir_de` para quando ela for
   * assumida, se o Jean ainda não tiver mergeado (ver `registrar_sub_atividade`).
   */
  partirDeSugerido?: Record<string, string>
  /** docs/PLANO-MERGE-MULTI-REPO.md §2.4: o merge na base de cada repositório, feito pela ponte com o ok do Jean. */
  merges?: Record<string, { base: string; sha: string; em: string }>
  /** Custo ao vivo (2026-10-19): estimativa do total enquanto a atividade roda, e quando foi gravada. */
  custoAoVivoUsd?: number
  custoAoVivoEm?: string
  /**
   * Decisão do Jean (2026-10-25) — o PLANO ESTOURADO PARA E PERGUNTA (ver `acrescentarFases`). Antes a própria
   * Arquiteta preenchia a "releitura do plano" e seguia: na atividade de US$ 107 ela se autoaprovou 8 vezes. Agora quem
   * decide é ele, e a decisão fica aqui, no arquivo — não na palavra da Arquiteta.
   */
  checkpointFases?: {
    /**
     * Quantas fases acrescentadas (sem contar `documentacao` nem `so_comentario`, que existem DEPOIS do review final)
     * valem sem perguntar. Nasce ausente (= as fases aprovadas) e sobe a cada "Continuar" do Jean.
     */
    limite: number
    /** A pergunta que a Arquiteta ainda deve fazer: o acréscimo foi barrado e espera a resposta dele. */
    pendente?: { aprovadas: number; acrescentadas: number; precisa: number; em: string }
    /** A última resposta que NÃO foi "Continuar": enquanto vale, `acrescentar_fase` recusa sem perguntar de novo. */
    decisao?: 'parar' | 'replanejar'
  }
  /**
   * G.25 §8 alavanca 1 (docs/G25-LENTIDAO-DA-ARQUITETA.md §3, item 7 da
   * metodologia): quando a seção "História da atividade" foi registrada — a
   * história agora é escrita UMA vez, no fim, e `registrar` recusa uma
   * segunda chamada com o mesmo nome de seção. Ausente = ainda não
   * escrita.
   */
  historiaAtividadeEm?: string
  /**
   * G.29 melhorias por agente, bloco 1b (decisão 8 do Jean, 27/10): quantas fases de correção o TECHLEAD abriu sozinho
   * (`acrescentar_fase` com `origem: 'techlead'`). A ferramenta recusa passar de `TETO_DE_CORRECOES_DO_TECHLEAD` (3): acima disso é
   * triagem. Ausente = nenhuma.
   */
  correcoesDoTechlead?: number
  /** G.29 melhorias por agente, bloco 1b (decisão 9): as documentações que a Arquiteta fez por `documentar`, sem fase. */
  documentacoes?: DocumentacaoFeita[]
  /**
   * G.27 §1 — quando o PRIMEIRO review final desta atividade foi gravado
   * (`registrarReview('final', ...)`, a primeira vez) — real ou síntese, não
   * importa: o que este carimbo mede é "a partir daqui, uma fase acrescentada
   * já é fruto de um achado de review", nunca "o final foi de verdade". Usado
   * por `deveForcarSinteseNoTerceiroFinal` (`arquiteta.ts`) junto com
   * `Fase.acrescentadaEm`: fase nascida DEPOIS deste carimbo é a evidência de
   * que o ciclo review→achado→fase está em curso. Ausente = ainda não houve
   * review final nenhum nesta atividade.
   */
  primeiroReviewFinalEm?: string
  /**
   * Decisão do Jean (2026-10-26, item 5): uma fase foi REABERTA (`reabrir_fase`) depois de o review final já ter rodado,
   * então o veredito dele vale para o código de antes da correção. Enquanto isto existir, `concluir_atividade` recusa
   * (`impedimentoParaConcluir`); gravar um review final novo (`registrarReview('final')`) limpa. A concluir_atividade não
   * confere o review por conta própria — a garantia de "o final vale para o código que vai ser mergeado" mora no
   * método e no `achadosDoFinalAbertos`; esta marca é o que impede a reabertura de abrir um buraco nela.
   */
  reviewFinalInvalidado?: { em: string; fase: number; motivo: string; origem?: 'reaberta' | 'parcial-pendente' }
  /**
   * G.27 §1 — quantos reviews FINAIS (reais em Opus OU síntese dos parciais)
   * já rodaram nesta atividade, incrementado em `registrarReview('final',
   * ...)` a cada chamada. É a régua de parada: a partir do TERCEIRO (valor
   * 2 aqui, antes de incrementar de novo), se alguma fase nasceu depois do
   * primeiro final, o próximo NUNCA abre sessão Opus — é sempre síntese,
   * mesmo com achado grave novo (G.27 §1: "o achado grave vai ao Jean pela
   * pergunta do G.23, não a mais um review"). Ausente conta como zero.
   */
  totalReviewsFinais?: number
  /**
   * G.27 §3 — quantos achados `[nit]` já foram guardados na seção "Polimento
   * (nits guardados)" do REVIEW.md desta atividade (`registrarPolimento`,
   * abaixo), sem nunca virar fase nem pergunta ao Jean. Vira a linha `nits`
   * do boletim de `concluir_atividade` (`boletim()`, abaixo) quando > 0.
   * Ausente conta como zero.
   */
  nitsGuardados?: number
  /**
   * Decisão do Jean (2026-10-24) — quantos achados `[endurece]` (caso raro) foram guardados na seção
   * "Endurecimento (para depois)" do REVIEW.md (`registrarEndurecimento`). Nunca vira fase nem pergunta e não
   * segura o `concluir_atividade`; a Arquiteta cita a contagem no resultado da conclusão. Ausente conta como zero.
   */
  endurecimentosGuardados?: number
  /**
   * Decisão do Jean (2026-10-22): quantos achados [bloqueia]/[corrige] o último review final deixou, que ainda
   * não foram para uma atividade nova vinculada (`registrarSubAtividade` zera). `concluir_atividade` recusa
   * enquanto houver: achado não vira fase, mas também não se perde. Ausente conta como zero.
   */
  achadosDoFinalAbertos?: number
  /**
   * 26/10 (REIN): os achados [bloqueia]/[corrige] do último review final, um a um, com a baixa de cada um. Sem isto o
   * `achadosDoFinalAbertos` era só um número que SÓ o `registrar_sub_atividade` zerava — e o achado de comentário já
   * corrigido por uma fase `so_comentario` (ou o "não foi medido" que a Arquiteta mediu e registrou) obrigava a abrir
   * uma sub-atividade vazia, duas vezes numa noite. Ausente = atividade de antes disto (vale só o contador).
   */
  achadosDoFinal?: AchadoDoFinal[]
  /** Quando o ÚLTIMO review final foi gravado (o `primeiroReviewFinalEm` só marca o primeiro): fase de ajuste só vale depois dele. */
  ultimoReviewFinalEm?: string
  /**
   * PENDENCIAS-V2 item 13: a conferência da correção do review final pela PRÓPRIA Arquiteta (`conferir_correcao`), no lugar de um
   * 2º revisor. Quais fases de correção ela leu, o que conferiu (uma linha), quantos achados do final baixou e quando. Gravar isto
   * limpa `reviewFinalInvalidado`: o código corrigido está coberto, e o `concluir_atividade` passa. Ausente = não houve correção, ou
   * ela ainda não foi conferida (com código mudado depois do final, `impedimentoParaConcluir` recusa).
   */
  conferenciaDaCorrecao?: { em: string; fases: number[]; conferido: string; achadosResolvidos: number }
  /**
   * G29 melhorias por agente, item 11: o aviso do corte do plano ("9 fases para porte medio: uma fase é o que um teste prova…"), gravado por
   * `definir_fases` e levado ao cartão do gate do plano (linha em `decisoes`) e ao PLAN.md. Ausente = o plano coube no porte.
   */
  avisoDoCorte?: string
  /**
   * Item 12: os grupos de fases que podem rodar juntas (sem arquivo citado em comum e sem dependência entre si), calculados por
   * `definir_fases` e recalculados por `acrescentar_fase`. O techlead os lê em `estado_da_atividade` e roda cada grupo com `executar_fases`.
   */
  paralelizavel?: number[][]
  /**
   * 16/11 (Api por base, A1/A2/A3): os critérios de código que NÃO têm prova executada — declarados pela Arquiteta no plano
   * (`sem_prova_executada`, por: "arquiteta") ou pelo techlead em `decidir_teste` numa fase de arquivo de servidor (por: "techlead").
   * O C12 da atividade (nginx do ddev) foi aprovado "lido, não executado" e o arquivo estava quebrado. O cartão do plano e o de merge mostram a lista.
   */
  semProvaExecutada?: SemProvaExecutada[]
  /** 16/11 (D1): quantos testes antigos passam pela entrada que uma fase `atravessa` muda, e o comando de contagem usado. */
  testesAntigos?: { quantos: number; comando: string }
  /**
   * G.28 §3 E5 — os critérios de aceite numerados da SPEC (`Criterio[]`,
   * acima). Gravados por `registrar()` quando a seção é a SPEC e o texto tem
   * "## "/"### Como saber que ficou certo" com lista extraível
   * (`extrairCriterios`) — tanto no modo normal (a Arquiteta escreve a
   * própria SPEC) quanto em `/exec-spec`/`/exec-plan` (a SPEC já vem do
   * Jean). Ausente ou `[]`: SPEC sem critério extraível ainda — `atende` de
   * fase nenhuma tem contra o que ser conferido, e `definir_fases` não exige
   * o campo (ver o comentário de `definirFases`).
   */
  criterios?: Criterio[]
  /**
   * G.25 §10 item 2 — presente quando esta atividade nasceu de `/exec-spec`
   * ou `/exec-plan` (G.21): o Jean entregou a SPEC (e, no segundo caso, o
   * plano) prontos, e o hand-off manda `modo` junto (`entregarAArquiteta` →
   * `ponte-arquiteta.mjs` → `iniciar()`, abaixo). Usado por `registrar()`
   * para dar à seção SPEC o teto `LIMITE_SPEC_EXEC_PRONTA` (é o documento do
   * Jean, literal, não prosa da arquiteta) e para `registrar()` não deixar a
   * extração por regex (`extrairCriterios`) sobrescrever os critérios que já
   * vieram estruturados de `documento.criterios` na abertura. Ausente é o
   * caso comum: atividade aberta do jeito de sempre, sem SPEC pronta.
   */
  modo?: 'exec-spec' | 'exec-plan'
  /**
   * docs/PLANO-GATE-SPEC.md (D6): a SPEC desta atividade precisa do ok do
   * Jean (`aprovar_spec`) antes de `definir_fases`. Gravado ao nascer pela
   * Arquiteta (`iniciar()` sem `modo`, `assumir()`); ausente na atividade de
   * `/exec-spec`/`/exec-plan` (a SPEC já é dele) e na criada antes do gate.
   */
  exigeOkSpec?: true
  /**
   * 24/10: esta atividade nasceu `registrada` (achado ou "anota para depois") e foi assumida depois. Existe para o
   * gate: o cartão fecha com "o pedido" e a ponte só tem a mensagem que abriu a SESSÃO — que, numa atividade assumida,
   * é o pedido de OUTRA (o da origem, ou um "Assuma X"). Com este marcador (ou com `origem`) a ponte mostra o
   * objetivo da própria atividade (`pedidoDoGate`, ponte/ponte-arquiteta.mjs).
   */
  assumidaDeRegistrada?: true
  /**
   * AS DUAS PISTAS de um projeto com executor: onde esta atividade RODA. `'vps'` = na VPS, como projeto sem executor;
   * `'instancia'` (ou ausente) = na instância do executor. Quem grava é a web, ao abrir; o serviço só a grava quando a ponte é a da
   * pista `vps` de um projeto com executor (`OpcoesAtividade.soPistaVps`), para a atividade que ele cria ou adota. Ver `ponte/chave-da-sessao.mjs`.
   */
  pista?: 'vps' | 'instancia'
  /** Quando o Jean aprovou a SPEC. Ausente = ainda não aprovou (desde 14/11 o critério revisto depois do ok não derruba mais o ok). */
  specAprovadaEm?: string
  /** Os critérios (`id: texto`) que o Jean aprovou. Mudou depois do ok: `criteriosRevistosEm` (14/11), e o ok do plano os aprova. */
  criteriosAprovados?: string[]
  /**
   * 14/11 (ponto 3, mudança 4): os critérios mudaram depois do ok da SPEC (a revisão da Arquiteta na devolução do plano). O cartão do plano
   * mostra a diferença e o ok do plano vale para ela (`aprovarCriteriosRevistos`). Ausente: nada revisto desde o ok.
   */
  criteriosRevistosEm?: string
  /**
   * 14/11 (ponto 3, mudança 3): o que o Jean escreveu nos cartões desta atividade, cada um com dono e estado. Antes ia só ao caderno, que
   * dev, QA e revisor não leem, e ninguém conferia no fechamento se foi cumprido (~12 comentários repetidos na semana de 09/11).
   */
  comentariosDoJean?: ComentarioDoJean[]
  /** 14/11: quando `concluir_atividade` recusou por comentário em aberto (uma vez só; na segunda o cartão mostra "em aberto"). */
  comentariosCobradosEm?: string
  /**
   * 14/11 (ponto 3, mudança 1): o chat da atividade conferiu o cartão do ok antes do Jean e o devolveu ao emissor. Enquanto existe, a
   * próxima chamada do mesmo ok exige a resposta do emissor (`conferencia`) e o cartão vai ao Jean com os pontos e a resposta; respondido
   * o cartão (pelo Jean), some.
   */
  conferenciaDoChat?: { gate: 'gate-spec' | 'gate-plano' | 'gate-merge'; em: string; pontos: string }
  /** Tamanho do `SPEC.md` logo depois do ok: o que vier depois disso é "a SPEC mudou depois do seu ok" no gate do plano (D5). */
  specTamanhoNoOk?: number
  /** D1(b): o plano foi gravado com `spec_trivial` — o gate do plano leva a SPEC junto e aprovar marca os dois. */
  specFundida?: boolean
  /** Declarado em `iniciar_atividade` (ver `TipoAtividade`). Ausente nas atividades anteriores a 2026-10-23. */
  tipo?: TipoAtividade
  porte?: PorteAtividade
  /**
   * O que a fase de teste (o review final) roda, e por quê — gravado no plano e aprovado pelo Jean no gate dele
   * (decisão de 2026-10-23: não se testa tudo toda vez). Ausente: a suíte inteira, como antes.
   */
  escopoDeTeste?: string
  /**
   * Decisão do Jean (2026-10-25, item 4 da reavaliação): a declaração de contrato da SPEC, exigida em atividade de
   * desenvolvimento num projeto com vários repositórios (`aprovar_spec`; `aprovar_plano` quando a SPEC vai junto). Com
   * `muda: true`, o review final recebe os consumidores declarados e confere cada um. Ver src/main/consumidores.ts.
   */
  contrato?: ContratoDaSpec
  /** Cada vez que `procurar_consumidores` rodou nesta atividade — o gate da declaração só aceita `muda: true` depois de uma. */
  procurasDeConsumidores?: ProcuraDeConsumidores[]
  /**
   * G.29 (PLANO-G29 §2) — esta atividade tem PO: o SPEC passa pelo agente de entendimento antes do plano, e
   * `aprovarSpec` leva `spec → plano`. É `!gateUnico(perfil) && !modo`, o mesmo que `papelAtual` calcula para decidir
   * quem abre a sessão; gravado aqui porque o perfil só aparece depois de `iniciar_atividade` e a ponte precisa do
   * mesmo valor depois de uma queda. Ausente (atividade de antes do G29) = não passou pela máquina de papéis, e TUDO
   * se comporta como antes: ver `ehLegada`.
   */
  comPo?: boolean
  /**
   * G.29: o papel que está com a bola AGORA (`po | arquiteta | techlead | qa`). Quem grava é a ponte, a cada troca de
   * perna (`definirAgente`), e as transições que passam a bola (`entregarParaQa`, `registrarVereditoQa`, `abrirTriagem`…).
   * Ausente = atividade do fluxo antigo, conduzida só pela Arquiteta — e então `impedimentoParaConcluir` não exige o
   * caminho por `revisao`. É por isto que NENHUM método antigo (`iniciar`, `aprovarPlano`…) grava o campo.
   */
  agente?: Papel
  /** G.29: a sessão do SDK de cada papel, para a MESMA volta ao mesmo papel (depois de pergunta ao Jean, triagem respondida, queda) retomar com `resume`. Papel novo = sessão nova. */
  sessoes?: Partial<Record<Papel, string>>
  /** G.29: quanto cada papel custou de condução (US$) — a divisão que mostra se o techlead em Sonnet baixou a conta da Arquiteta. Soma, não atribui. */
  custoPorPapelUsd?: Partial<Record<Papel, number>>
  /**
   * G.29: a QA desta atividade. `exigida` vem do plano (`definirFases`); `rodada` é quantos vereditos já foram registrados
   * (0 = a QA ainda não rodou). O teto é de `LIMITE_DE_RODADAS_DA_QA` — a terceira só com o Jean.
   */
  qa?: {
    exigida: boolean
    motivo?: string
    /** Decisão do Jean (28/10, depois da rodada 0): o modelo da QA é escolhido no plano — Sonnet por padrão, Haiku com motivo. Espelho de `plano.json.qa.modelo`. */
    modelo?: string
    motivoDoModelo?: string
    rodada: number
    /**
     * O veredito da última rodada. Existe para `entregarParaQa` decidir se volta à QA: depois de um "aprovado" a atividade
     * que ganha uma fase de correção do review final NÃO volta (o final é o veredito seguinte); depois de um "reprovado" ela
     * volta, até o teto de rodadas. Sem este campo as duas situações seriam indistinguíveis pela `rodada` sozinha.
     */
    ultimoVeredito?: 'aprovado' | 'reprovado'
    /**
     * 09/11 (preview ctrle): rodadas em que o preview NÃO SUBIU e a QA não viu nada — não contam no teto (as 4 rodadas daquela
     * atividade foram gastas assim: VPN, build, dump, VPN). Teto próprio (`RODADAS_SEM_PREVIEW_QUE_NAO_CONTAM`) para não virar laço.
     */
    rodadasSemPreview?: number
    /** 04/11 (item 5): as rodadas além do teto que o Jean liberou num cartão (`pedir_rodada_extra_da_qa`). Ausente = nenhuma. */
    rodadasExtras?: number
    /** 11/11 (D da 7.3): quantos critérios cada rodada reprovada provou, em ordem — decide a rodada extra automática. */
    provadosPorRodada?: number[]
    /** 15/11 (etapa 3a): os critérios cuja prova a rodada atual refaz, porque o código coberto mudou depois do veredito (os outros herdam). */
    aProvarDeNovo?: string[]
    /** 11/11: quantas das `rodadasExtras` a própria plataforma liberou, porque a QA vinha avançando (sem cartão ao Jean). */
    rodadasAutomaticas?: number
    /**
     * 14/11 (ponto 1 da avaliação da semana: 36 de 47 rodadas reprovadas não eram defeito de código): as rodadas reprovadas SEM defeito de
     * código — só "não provado", ou tudo classificado como ambiente, massa, critério ou prova. Não contam no teto de `LIMITE_DE_RODADAS_DA_QA`;
     * quem as limita é o teto total (`TETO_TOTAL_DE_RODADAS_DA_QA`) e a regra do "empacou" (`qaEmpacada`).
     */
    rodadasSemDefeito?: number
    /** 14/11: a reprovação com "falhou" que espera a classificação do techlead (`classificarReprovacao`). Enquanto existe, fase nenhuma roda e a entrega recusa. */
    aClassificar?: { rodada: number; em: string; criterios: CriterioAClassificar[] }
    /** 14/11: o que o techlead classificou em cada reprovação — a QA da rodada seguinte lê. */
    classificacoes?: ClassificacaoDaReprovacao[]
    /**
     * 21/12: FALHA CONHECIDA — o critério reprovado cujo defeito a triagem já registrou como pendência e que esta atividade não vai consertar
     * (a de só teste, ou o defeito que fica para outra atividade). Nasce em `responder_triagem`; a QA não o refaz, ele não volta a `aClassificar`, e
     * quando só sobram falhas conhecidas (e o que depende delas) a entrega vai ao fechamento. Morre quando o critério é reescrito, passa a prova por
     * código, ganha fase de correção, passa/deixa de falhar num veredito, ou o Jean a lista em `refazer` ao liberar a rodada extra (22/12: a extra sozinha as mantém). Chave = id do critério (C1…).
     */
    falhasConhecidas?: Record<string, FalhaConhecida>
    /**
     * 21/12: o que ficou de pé no último veredito reprovado (`falhou` e `nao-provado`, com o `depende de Cx` do segundo). A regra da parada
     * (`proximaRodadaDaQa`) não lê o qa.json do disco: é função pura sobre o estado da atividade.
     */
    restoDoUltimoVeredito?: RestoDoVeredito[]
    /** 14/11: quando a rodada em curso abriu. A rodada sem nenhuma prova desde então (QA sem ferramentas) não conta. */
    rodadaAbertaEm?: string
    /** 14/11: o que o Jean escreveu no cartão da rodada extra. O techlead cumpre antes de entregar; a QA lê. */
    condicaoDaExtra?: string
    /** 14/11: a extra que o Jean liberou com condição e que o techlead ainda não entregou — a próxima entrega abre a rodada mesmo com a QA "empacada". */
    extraLiberada?: boolean
  }
  /**
   * 04/11 (item 4): ambiente → o comando de reload da receita, depois de uma publicação que trocou código e antes do "Rodei" do Jean. Com ele
   * aberto, a entrega à QA e o merge recusam: a QA provaria o código velho, como nas 2 rodadas da atividade do serviço.
   */
  reloadsPendentes?: Record<string, string>
  /**
   * 09/11 (REIN, proteger o rascunho): quando o Jean recusou o cartão de merge desta atividade. Só depois dessa recusa o
   * `sem_producao_motivo` fecha uma atividade com commits à frente da base sem merge — antes, a Arquiteta o usou por conta própria
   * ("a homologação já foi publicada") e o código provado ficou só na branch.
   */
  mergeRecusadoEm?: string
  /**
   * 16/11 (B4, REIN): o Jean escreveu "conclua sem merge" num comentário ou numa resposta, sem recusar o cartão de merge (a Arquiteta tinha
   * perguntado antes, ele respondeu e escreveu). `sem_producao_motivo` passa a valer por isso, e o cartão de conclusão cita o texto dele.
   * `origem` é o id do comentário (`cj-1`) ou `resposta-N` (a N-ésima de `perguntasRespondidas`).
   */
  semMergePedidoPeloJean?: { origem: string; texto: string; em: string }
  /**
   * 16/11 (B3, REIN): a UMA correção que a devolução do cartão de merge (pelo chat, na conferência, ou pelo Jean) abre depois de a rodada de
   * correção do review já ter rodado. O marcador impede a segunda: uma por atividade.
   */
  correcaoDaDevolucaoDoMerge?: { em: string; origem: 'chat' | 'jean'; pontos: string; fases: number[] }
  /**
   * 20/11 (rodada 13): a UMA correção a mais que a suíte medida pela plataforma, vermelha depois de a rodada do review ter sido gasta, abre
   * (`correcaoDaSuiteVermelhaDisponivel`). Uma por atividade; `medidaEm` é a hora da medida vermelha que a motivou.
   */
  correcaoDaSuiteVermelha?: { em: string; fases: number[]; repositorio: string; medidaEm: string }
  /**
   * 20/11 (rodada 13): o vermelho da suíte que rodava em paralelo ao review e terminou DURANTE a espera do `acrescentar_fase` já foi mostrado à Arquiteta
   * (a ferramenta recusa uma vez, sem gravar fase). Por repositório + hora da medida: a segunda chamada passa sem recusar de novo.
   */
  suiteVermelhaMostradaNaCorrecao?: Array<{ repositorio: string; medidaEm: string; em: string }>
  /** 10/11: a hora em que o cartão de merge foi segurado UMA vez por contrato novo sem base da verdade (`contratoNovoNoDiff`). */
  contratoSemDocumentoAvisadoEm?: string
  /**
   * FLUXO-V3 (30/10): o REVIEW DO CÓDIGO ANTES DA PUBLICAÇÃO. Só existe num plano com fase de publicação
   * (`revisaoAntesDaPublicacao`): o techlead entrega as fases de código ok (`entregarParaRevisao`, grava `entregueEm`), a Arquiteta
   * faz o review final no momento `revisao`, e `liberarPublicacao` (grava `liberadaEm`) devolve a bola ao techlead para as
   * correções e a fase de ambiente. Na quinta atividade da REIN o review veio DEPOIS da publicação e da QA: 3 defeitos reais
   * achados tarde, 1h34 de republicação e re-prova. Ausente = fluxo de sempre (QA, depois o review no fechamento).
   */
  revisaoDoCodigo?: { entregueEm: string; liberadaEm?: string }
  /**
   * 16/11 (rodada 7 da REIN): a triagem decidiu ENCERRAR SEM CÓDIGO (`responder_triagem` decisão "encerrar"): a prova mostrou que o objetivo não se cumpre pelo
   * caminho do plano, e nenhuma fase de código rodou. As fases pendentes foram dispensadas (`Fase.dispensada`), a QA deixou de ser exigida e a atividade foi
   * direto ao fechamento da Arquiteta (`revisao`), que conclui com o resultado honesto e SEM merge (zero commit não tem cartão). Ausente = atividade normal.
   */
  encerradaSemCodigo?: { triagem: string; motivo: string; evidencia: string; fases: number[]; em: string }
  /**
   * Avaliação de 30/10 (C1, revisor): a linha "Suíte: …" que o veredito do review final traz — `rodada` (N testes, M vermelhos,
   * comando), `nao-rodada` (o motivo) ou `nao-declarada` (o revisor não escreveu a linha). Na P2b o revisor disse "não consegui rodar
   * a suíte (docker recusado)" e a atividade foi publicada com 5 testes vermelhos: com `nao-rodada`, `liberar_publicacao` e
   * `consolidar` recusam até uma fase de medição (`Fase.medicao`) rodar a suíte. Gravado por `registrarSuiteDoReview`.
   */
  suiteDoReview?: {
    estado: 'rodada' | 'nao-rodada' | 'nao-declarada'
    texto: string
    em: string
    /**
     * 17/11 (REIN, atividade real): a plataforma largou a suíte inteira junto do review final. Com isto o "Suíte: não rodada" do revisor é o
     * esperado e a medida que vale é a do cartão do merge (que mede quando a do review foi cancelada por uma fase de correção): nem `consolidar`
     * nem `liberar_publicacao` mandam abrir fase de medição, que `acrescentar_fase` recusa (as duas ferramentas se contradiziam).
     */
    emParaleloPelaPlataforma?: boolean
  }
  /**
   * 08/11 (6.4 da REIN): a suíte que a PLATAFORMA rodou no fechamento, por repositório, quando a do review envelheceu (fases de código
   * depois dele). Antes era uma fase de medição — perna de techlead e dev para um `npm test`: ~9,5 min por uma medida de 2,6.
   * `aceitaPeloJean`: a medida vermelha que o Jean aceitou numa pergunta respondida depois dela (o vermelho que já existia na base).
   * `semVeredito` (16/11): a suíte foi morta no teto de `tetoMin` minutos; `vermelhos` fica vazio e `codigo` não é resultado. A lista que a saída incompleta
   * mostrou antes do corte vai em `vermelhosParciais`, só como informação.
   */
  suitesMedidas?: Array<{ repositorio: string; em: string; comando: string; codigo: number; ms: number; resumo: string; aceitaPeloJean?: string; vermelhos?: string[]; falharam?: number | null; repetidaPorTempoEsgotado?: string[]; semVeredito?: true; tetoMin?: number; vermelhosParciais?: string[] }>
  /**
   * Avaliação de 30/10 (C4, PO): quantas vezes a PO OLHOU a experiência (`ver_tela`, `chamar_api`) nesta atividade — 0 em 4 atividades
   * da REIN, e a SPEC afirmou coisas do produto que não eram verdade. `aprovar_spec` recusa, com critério de tela/API, enquanto for zero
   * e houver onde olhar (ficha do navegador ou API conhecida). Gravado por `registrarOlhadaNaExperiencia`.
   */
  experienciaOlhada?: { verTela: number; chamarApi: number; lerLegado?: number }
  /**
   * 14/11 (ponto 6 da avaliação da semana): as leituras do legado (`ler_legado`, GET assinado na api/v1) desta atividade — o cartão da SPEC
   * as lista como evidência de que o comportamento de hoje foi olhado. Só as rotas e se deu certo; a resposta fica na sessão.
   */
  leiturasDoLegado?: { em: string; rotas: string[]; ok: boolean }[]
  /** G.29: quantas triagens o techlead pediu (só conta; o conteúdo está em `triagem.json`). Medida de "o plano estava bom?". */
  triagens?: number
  /** G.29: espelho de `pendencias.json` (a Arquiteta, no fechamento) — o que ficou para depois. A fonte é o arquivo; o espelho existe para a plataforma ler do `atividade.json`, que ela já lê. */
  pendencias?: Pendencia[]
  /**
   * G30 (docs/G30-MODO-TESTE.md §3): esta atividade é uma RODADA DE TESTE da referência `teste.referencia` — o dublê do Jean
   * responde os cartões, os instantâneos saem nos marcos e o merge é sempre recusado. Gravado por `marcarTeste` (chamado por
   * `iniciar_atividade`/`assumir_atividade` quando o `pedido.json` traz `teste`); o slug ganha o sufixo `-teste-N`. Ausente é
   * o caso comum: atividade de verdade, com o Jean nos cartões.
   */
  teste?: TesteJson
  /**
   * G30 §5 item 4: numa rodada de teste a atividade fecha `concluida` SEM merge — este campo é o que diz isso a quem lê o
   * `atividade.json` depois (a régua, a web). Só `concluirRodadaDeTeste` grava; uma atividade de verdade nunca o tem.
   */
  merge?: 'nao-feito-teste'
}

/** 14/11 (ponto 2): a fase que manda gravar no legado (POST/PUT na api/v1 do Ctrl-e, "grava no legado"). */
export const RE_GRAVA_NO_LEGADO = /\b(?:POST|PUT|PATCH)\b[^\n]{0,100}(?:api\/v1|\blegado\b|\bctrl-?e(?!7))|\bgrava(?:r|ção|cao)?\s+(?:[^\n]{0,40}\s)?no\s+(?:legado|ctrl-?e(?!7))/i
/** 14/11 (ponto 6): a fase de ambiente que prova a escrita no legado antes do código (o kit de prova, ou o POST/PUT de prova). */
export const RE_PROVA_DE_ESCRITA = /escrever-api\.php|prova\s+de\s+escrita|\b(?:POST|PUT)\b[^\n]{0,80}\b(?:de\s+prova|kit)\b/i
/**
 * 16/11 (rodada 8, item D): o trecho da instrução que acionou uma regra de palavra (até 120 caracteres em volta do casamento), para a Arquiteta corrigir o
 * trecho em vez de adivinhar. Na rodada 8 a fase que só escrevia JSON local em provas/ foi recusada três vezes sem dizer qual frase pesou.
 */
export function trechoDoCasamento(texto: string, re: RegExp): string {
  const m = new RegExp(re.source, re.flags.replace(/[gy]/g, '')).exec(texto)
  if (!m) return ''
  const meio = m.index + Math.floor(m[0].length / 2)
  const ini = Math.max(0, Math.min(m.index, meio - 60))
  const fim = Math.min(texto.length, Math.max(m.index + m[0].length, ini + 120))
  return texto.slice(ini, Math.min(fim, ini + Math.max(120, m[0].length))).replace(/\s+/g, ' ').trim()
}
const dizOTrecho = (texto: string, re: RegExp): string => {
  const t = trechoDoCasamento(texto, re)
  return t ? ` Trecho que acionou a regra: "${t}".` : ''
}

/**
 * 16/11 (rodada 8, item D): a fase do repositório `projeto` (a pasta fora dos clones: nada dela vai ao servidor nem grava no legado) cujos alvos declarados são só
 * caminhos da pasta da atividade (`provas/…`, `observacoes/…`) não aciona os detectores de palavra ("manda publicar", "grava no legado"): a rodada 8 teve a fase que
 * só escrevia corpos JSON em provas/porta/ recusada três vezes porque a instrução CITAVA "PUT /clientes/{cod}" e "escrever-api.php". O alvo estrutural é o caminho com
 * pasta e extensão; nome solto (`escrever-api.php`) é citação, não alvo.
 */
/**
 * 16/11 (rodada 8, item D): a fase do repositório `projeto` de que uma fase `tipo: 'ambiente'` DEPENDE diretamente é o preparo dela (o kit, os corpos de prova) e não
 * aciona os detectores de palavra ("manda publicar no servidor", "grava no legado"): ela escreve na pasta da atividade, e quem fala com o servidor é a de ambiente.
 * Índices de 0, na lista que veio. Exige `repositorio: 'projeto'`: fase de código de um clone nunca é isentada por aqui.
 */
export function fasesDePreparoDoAmbiente(fases: ReadonlyArray<{ tipo?: string; repositorio?: string; depende?: number[] }>): Set<number> {
  const preparo = new Set<number>()
  for (const f of fases) {
    if (f.tipo !== 'ambiente') continue
    for (const d of f.depende ?? []) if (fases[d - 1]?.repositorio === 'projeto') preparo.add(d - 1)
  }
  return preparo
}

export function fasePoeSoNaPastaDaAtividade(f: { repositorio?: string; instrucao: string }): boolean {
  if (f.repositorio !== 'projeto') return false
  // Alvo = caminho com pasta e extensão, ou pasta terminada em "/". A rota "/clientes/{cod}" não é alvo (a barra inicial a tira do casamento) e o nome solto
  // ("escrever-api.php", "a-OBS.json") também não: é citação. Caminho absoluto de servidor ("/var/www/…") reprova de saída.
  if (/(?<![\w.])\/(?:var|srv|opt|etc|usr)\//.test(f.instrucao)) return false
  const alvos = (f.instrucao.match(/(?<![\w./{}-])(?:\.\/)?(?:[\w.{}-]+\/)+(?:[\w.{}-]+\.[A-Za-z]{1,5}\b)?(?![\w])/g) ?? []).filter((c) => !/^https?:/i.test(c))
  return alvos.length > 0 && alvos.every((c) => RE_ARQUIVO_DA_ATIVIDADE.test(c))
}

/** O `arquivo.php:linha` (ou `arquivo.php linha N`) do método do legado que a instrução cita. */
export const RE_ARQUIVO_LINHA_DO_LEGADO = /[\w./-]+\.php(?::\d+|\s+linha\s+\d+)/i

/**
 * 15/11 (avaliação de 14/11, foco 1.2): a saída "Sem prova de escrita: <porquê>" aceitou uma suposição ("o legado grava texto como vem") e era
 * falso — o legado troca `obs` por `obsfiscal` ao salvar; a QA reprovou o C2 e custou uma rodada. O porquê agora cita EVIDÊNCIA, numa de três formas.
 */
export const RE_SEM_PROVA_DE_ESCRITA = /sem prova de escrita\s*:\s*([\s\S]{0,600})/i

/** As três formas que a saída aceita, para a recusa e para a descrição de `definir_fases` dizerem a mesma coisa. */
export const FORMAS_DA_SAIDA_SEM_PROVA =
  '(a) o arquivo de uma prova que JÁ gravou e releu aquela coluna ou campo (caminho em provas/ desta ou de outra atividade, ex.: "provas/escrita-obs/saida.txt" ou "<slug>/provas/…"; o caminho precisa existir); ' +
  '(b) o commit ou a atividade anterior que provou a escrita ("commit a1b2c3d" ou "atividade <slug>"); ' +
  '(c) "não grava coluna nova: <qual chamada> só repete o que já é gravado hoje"'

/**
 * Confere o PORQUÊ da saída. `existeProva` e `existeAtividade` são do chamador (disco). Devolve a forma que valeu, ou `forma: null` com o que
 * faltou. Só a forma (a) é conferida no disco; (b) e (c) são conferidas pela forma do texto.
 */
export function avaliarSaidaSemProvaDeEscrita(
  porque: string,
  confere: { existeProva: (caminho: string) => boolean; existeAtividade?: (slug: string) => boolean }
): { forma: 'a' | 'b' | 'c' | null; problema?: string } {
  const caminhos = [...porque.matchAll(/((?:[\w.-]+\/)*provas\/[\w./-]*\w)/g)].map((m) => m[1]!)
  const existentes = caminhos.filter((c) => confere.existeProva(c))
  if (existentes.length) return { forma: 'a' }
  const commit = /\b(?:commit|sha)\s*[:\s]?\s*`?((?=[0-9a-f]*\d)[0-9a-f]{7,40})\b/i.exec(porque)
  if (commit) return { forma: 'b' }
  const atividade = /\batividade\s+[`"']?((?=[a-z0-9._]*[-\d])[a-z0-9][a-z0-9._-]{3,})/i.exec(porque)
  if (atividade && (!confere.existeAtividade || confere.existeAtividade(atividade[1]!))) return { forma: 'b' }
  const naoGrava = /n[ãa]o\s+grava\s+coluna\s+nova\s*:\s*([^\n]+)/i.exec(porque)
  if (naoGrava && /\b(?:POST|PUT|PATCH|DELETE)\b|\//.test(naoGrava[1]!) && /\bj[áa]\s+(?:[eé]\s+)?grava|\brepet/i.test(naoGrava[1]!)) return { forma: 'c' }
  if (naoGrava) return { forma: null, problema: 'a forma (c) precisa dizer QUAL chamada (método e rota) e que ela só repete o que já é gravado hoje' }
  if (caminhos.length) return { forma: null, problema: `o arquivo citado não existe: ${caminhos.map((c) => `"${c}"`).join(', ')}` }
  if (atividade) return { forma: null, problema: `a atividade citada ("${atividade[1]}") não existe nesta máquina` }
  return { forma: null, problema: 'o porquê não cita evidência (é uma suposição)' }
}

const NAO_E_CAMPO = new Set(['POST', 'PUT', 'PATCH', 'GET', 'HEAD', 'DELETE', 'true', 'false', 'null', 'json', 'body', 'corpo', 'string', 'number', 'status', 'http', 'https', 'api', 'legado'])
const RE_RELE_O_CAMPO = /\bGET\b|\bSELECT\b|rel[eê]|releia|volt\w*\s+a\s+ler|devolv|retorn|consult|aparec|mostr/i

/**
 * 15/11 (foco 1.2, F2): os campos/colunas que a fase de gravação cita (entre crases, ou depois de "campo/coluna/propriedade") E que o
 * `comoProvar` de algum critério relê (GET, SELECT, "relê", "devolve", "aparece"…). Heurística simples: o nome aparece nos dois textos.
 */
export function camposQueAQaReleDoQueAFaseGrava(instrucao: string, comoProvares: ReadonlyArray<string | undefined>): string[] {
  const candidatos = new Set<string>()
  const guarda = (t: string): void => {
    if (/^[A-Za-z_][A-Za-z0-9_]{2,40}$/.test(t) && !NAO_E_CAMPO.has(t)) candidatos.add(t)
  }
  for (const m of instrucao.matchAll(/`([^`\n]{1,60})`/g)) guarda(m[1]!.trim())
  for (const m of instrucao.matchAll(/\b(?:campo|coluna|propriedade|atributo)s?\s+[`"'“]?([A-Za-z_][A-Za-z0-9_]{2,40})/gi)) guarda(m[1]!)
  const lidos = comoProvares.filter((c): c is string => !!c?.trim() && RE_RELE_O_CAMPO.test(c))
  return [...candidatos].filter((nome) => lidos.some((c) => new RegExp(`(^|[^\\w])${nome}([^\\w]|$)`).test(c)))
}

export function recusaDeLegadoSemMetodo(rotulo: string, nome: string): string {
  return (
    `${rotulo} ("${nome}") manda gravar no legado e não cita o método que valida os campos. Leia o legado antes (observar_projeto no método de ` +
    'inclusão/alteração, ou ler-api.php do kit de prova) e cite na instrução o `arquivo.php:linha` de cada validação que a fase precisa respeitar ' +
    '(data, obrigatórios, parâmetros como CADASTROCNPJ). Na semana de 09/11, 14 fases nasceram de regra do legado descoberta só rodando.'
  )
}

/** Quantas rodadas de QA uma atividade tem (G29 §4.5: duas; a terceira só com o Jean). */
export const LIMITE_DE_RODADAS_DA_QA = 2
/** Quantas rodadas "o preview não subiu" deixam de contar no teto da QA, por atividade (09/11). */
export const RODADAS_SEM_PREVIEW_QUE_NAO_CONTAM = 2

/**
 * O caderno da atividade (04/11): o que PO, Arquiteta e techlead precisam saber uns dos outros e o estado não diz. Vai na abertura de cada perna
 * deles, então tem teto: o que passa dele se resume. Dev, QA e revisor não o leem.
 */
export const ARQUIVO_DO_CADERNO = 'caderno.md'
export const TETO_DO_CADERNO = 12_000
export const TETO_DA_NOTA_DO_CADERNO = 2_500

/**
 * 11/11 (D da 7.3 da REIN): até esta rodada a plataforma abre a extra SOZINHA enquanto a QA avança (a última rodada provou mais
 * critérios que a anterior). Na 7.3 a QA ia 0 → 3 → 5 → 7 e cada rodada além da segunda custou um cartão ao Jean (10 e 4 min de
 * espera); empacada (provou o mesmo ou menos), ou passada desta, o caminho volta a ser o cartão.
 */
export const RODADAS_AUTOMATICAS_ATE = 4

/** A QA vem avançando: a última rodada reprovada provou mais critérios que a anterior. */
export function qaAvancando(a: { qa?: { provadosPorRodada?: number[] } }): boolean {
  const h = a.qa?.provadosPorRodada ?? []
  return h.length >= 2 && h[h.length - 1] > h[h.length - 2]
}

/** O teto desta atividade: as duas rodadas mais as que o Jean liberou (04/11, item 5). */
export function limiteDeRodadasDaQa(a: { qa?: { rodadasExtras?: number } }): number {
  return LIMITE_DE_RODADAS_DA_QA + (a.qa?.rodadasExtras ?? 0)
}

/**
 * 14/11 (ponto 1 da avaliação da semana): de onde veio a falha que a QA viu. Só `codigo` abre fase de correção. Na semana de 09 a 14/11,
 * 18 das 28 fases "Corrigir Cn" fecharam como "já existia": a falha era do ambiente, da massa, do roteiro ou da própria prova, e a fase
 * nascia sozinha do veredito, sem ninguém olhar a causa.
 */
export const CAUSAS_DA_REPROVACAO = ['codigo', 'ambiente', 'massa', 'criterio', 'prova'] as const
export type CausaDaReprovacao = (typeof CAUSAS_DA_REPROVACAO)[number]
export type CriterioAClassificar = { id: string; oQueVi?: string; esperava?: string; como?: string; porque?: string }
export type ClassificacaoDaReprovacao = { rodada: number; id: string; causa: CausaDaReprovacao; evidencia: string; fase?: number }

/** 14/11: teto de rodadas de QA de qualquer tipo, com ou sem defeito de código (as que o Jean libera somam). */
export const TETO_TOTAL_DE_RODADAS_DA_QA = 6

type QaParaContar = {
  qa?: {
    rodada?: number
    rodadasExtras?: number
    rodadasAutomaticas?: number
    rodadasSemDefeito?: number
    provadosPorRodada?: number[]
    extraLiberada?: boolean
    ultimoVeredito?: 'aprovado' | 'reprovado'
    falhasConhecidas?: Record<string, FalhaConhecida>
    restoDoUltimoVeredito?: RestoDoVeredito[]
  }
}

/** 21/12: o defeito deste critério já está registrado como pendência `pendencia`, desde a rodada `rodada`. */
export type FalhaConhecida = { pendencia: string; rodada: number }
/** 21/12: um critério que o último veredito deixou sem passar. `dependeDe`: os Cn do "depende de Cn: …" do `porque` de um `nao-provado`. */
export type RestoDoVeredito = { id: string; resultado: 'falhou' | 'nao-provado'; dependeDe?: string[] }

/**
 * 21/12: os critérios de que um "nao-provado" diz depender ("depende de C1: usa a OS que o C1 cria", "depende de C1 e C4: …"). Só o formato
 * que o validador do veredito aceita para dependência; "como C1 falhou" solto não é dependência (é o que o validador recusa).
 */
export function dependenciasDoNaoProvado(porque: string | undefined): string[] {
  const m = /\bdepende\s+(?:d[eoa]s?\s+)?(C\d+(?:\s*(?:,|e|\+)\s*C\d+)*)\s*[:—-]\s*\S/i.exec(porque ?? '')
  return m ? [...new Set([...m[1].matchAll(/C\d+/gi)].map((x) => x[0].toUpperCase()))] : []
}

/**
 * 21/12: o resto de um veredito repartido pela falha conhecida. `conhecidas`: as que ainda falham e têm pendência; `dependentes`: os
 * `nao-provado` que só esperam falha conhecida (direta, ou em cadeia: C3 depende de C2, que depende de C1 conhecida); `independentes`: tudo
 * o mais — o que a QA ainda tem de provar. Um `nao-provado` que depende de uma conhecida E de um independente fica entre os independentes
 * (o independente pode passar e liberá-lo).
 */
export function repartirRestoDaQa(
  resto: ReadonlyArray<RestoDoVeredito>,
  conhecidas: Record<string, FalhaConhecida> | undefined
): { conhecidas: string[]; dependentes: string[]; independentes: string[] } {
  const chave = (id: string): string => id.trim().toUpperCase()
  const pendencias = new Set(Object.keys(conhecidas ?? {}).map(chave))
  const presas = new Set(resto.filter((r) => r.resultado === 'falhou' && pendencias.has(chave(r.id))).map((r) => chave(r.id)))
  const conhecidasIds = [...presas]
  const dependentes = new Set<string>()
  let mudou = true
  while (mudou) {
    mudou = false
    for (const r of resto) {
      const id = chave(r.id)
      const deps = (r.dependeDe ?? []).map(chave)
      if (r.resultado !== 'nao-provado' || dependentes.has(id) || !deps.length) continue
      if (deps.every((d) => presas.has(d) || dependentes.has(d))) {
        dependentes.add(id)
        mudou = true
      }
    }
  }
  const independentes = resto.map((r) => chave(r.id)).filter((id) => !presas.has(id) && !dependentes.has(id))
  return { conhecidas: conhecidasIds, dependentes: [...dependentes], independentes }
}

/** As rodadas que contam no teto de `LIMITE_DE_RODADAS_DA_QA`: as reprovadas por defeito de código (e a aprovada). */
export function rodadasQueContam(a: QaParaContar): number {
  return Math.max(0, (a.qa?.rodada ?? 0) - (a.qa?.rodadasSemDefeito ?? 0))
}

/** O teto total desta atividade: o fixo mais as rodadas que o JEAN liberou (as automáticas não sobem o teto total). */
export function tetoTotalDeRodadas(a: QaParaContar): number {
  return TETO_TOTAL_DE_RODADAS_DA_QA + Math.max(0, (a.qa?.rodadasExtras ?? 0) - (a.qa?.rodadasAutomaticas ?? 0))
}

/** Duas rodadas seguidas sem provar mais que a anterior: outra rodada igual não muda nada, quem decide é o Jean. */
export function qaEmpacada(a: QaParaContar): boolean {
  const h = a.qa?.provadosPorRodada ?? []
  const n = h.length
  return n >= 3 && h[n - 1] <= h[n - 2] && h[n - 2] <= h[n - 3]
}

/**
 * A QA pode abrir mais uma rodada sem o Jean? `automatica`: abre porque vinha avançando (D da 7.3), e a plataforma soma a extra. Senão, o
 * motivo que vai ao fechamento — de onde a Arquiteta leva ao Jean um cartão só (mais uma rodada, provar a olho, pelo código ou pendência).
 */
export function proximaRodadaDaQa(a: QaParaContar): { abre: true; automatica?: boolean } | { abre: false; motivo: string } {
  const rodada = a.qa?.rodada ?? 0
  // A extra que o Jean liberou com condição já é a decisão dele: a entrega seguinte abre a rodada.
  if (a.qa?.extraLiberada) return { abre: true }
  // 21/12 (atividade só de teste: a QA reprovou na rodada 1 por defeito do sistema testado, a triagem o registrou como pendência e a plataforma abriu
  // mais cinco rodadas com os mesmos critérios, até o teto): se TUDO o que o último veredito deixou de pé é falha conhecida, ou espera uma, outra
  // rodada só repetiria o mesmo resultado. Avaliada antes dos tetos: não é rodada gasta, é rodada sem o que provar.
  if (a.qa?.ultimoVeredito === 'reprovado' && a.qa.restoDoUltimoVeredito?.length) {
    const p = repartirRestoDaQa(a.qa.restoDoUltimoVeredito, a.qa.falhasConhecidas)
    if (p.conhecidas.length && !p.independentes.length) {
      const doCriterio = (id: string): string => `${id} (${a.qa?.falhasConhecidas?.[id]?.pendencia ?? '?'})`
      return {
        abre: false,
        motivo: `só faltam critérios com defeito já registrado: ${p.conhecidas.map(doCriterio).join(', ')}${p.dependentes.length ? `; dependem deles: ${p.dependentes.join(', ')}` : ''} — outra rodada da QA repetiria o mesmo resultado. A atividade vai ao fechamento como reprovada, com esses critérios e as pendências; quem quiser o reteste de algum deles pede a rodada extra listando-os em "refazer" (pedir_rodada_extra_da_qa)`
      }
    }
  }
  if (rodada >= tetoTotalDeRodadas(a)) {
    return { abre: false, motivo: `a QA já rodou ${rodada} vezes, o teto total — outra só com o ok do Jean (pedir_rodada_extra_da_qa); a Arquiteta do fechamento lê o qa.json e leva a decisão ao Jean num cartão só` }
  }
  if (qaEmpacada(a)) {
    const h = a.qa?.provadosPorRodada ?? []
    return {
      abre: false,
      motivo: `as duas últimas rodadas não provaram mais que a anterior (${h.join(' → ')} critérios provados) — outra rodada igual não muda nada. A Arquiteta do fechamento leva ao Jean, num cartão só, o que fazer com os critérios que faltam: mais uma rodada (com o que muda nela), prova pelo código ou pendência`
    }
  }
  if (rodadasQueContam(a) >= limiteDeRodadasDaQa(a)) {
    if (rodada < RODADAS_AUTOMATICAS_ATE && qaAvancando(a)) return { abre: true, automatica: true }
    return {
      abre: false,
      motivo: `a QA já teve ${rodadasQueContam(a)} rodada(s) que contam (com defeito de código), o teto — outra só com o ok do Jean (pedir_rodada_extra_da_qa); a Arquiteta do fechamento lê o qa.json e decide se pede${rodada < RODADAS_AUTOMATICAS_ATE ? ' (a extra automática não valeu: a última rodada não provou mais que a anterior)' : ''}`
    }
  }
  return { abre: true }
}

/** O veredito de uma rodada que já não podia ter aberto (teto total, ou rodadas com defeito esgotadas). */
export function rodadaDaQaForaDoTeto(a: QaParaContar): boolean {
  return (a.qa?.rodada ?? 0) >= tetoTotalDeRodadas(a) || rodadasQueContam(a) >= limiteDeRodadasDaQa(a)
}

/**
 * O tipo da atividade, que a Arquiteta declara ao abrir e que decide o caminho (decisão do Jean, 2026-10-23):
 * consulta não vira atividade (ela responde direto); investigação, verificação (que inclui teste) e documentação
 * têm SPEC e plano num ok só; desenvolvimento segue o fluxo completo, salvo o de porte pequeno.
 */
export type TipoAtividade = 'investigacao' | 'verificacao' | 'documentacao' | 'desenvolvimento'
export const TIPOS_ATIVIDADE: readonly TipoAtividade[] = ['investigacao', 'verificacao', 'documentacao', 'desenvolvimento']
/** O porte, junto com o tipo: só desenvolvimento médio ou grande tem gate da SPEC à parte. */
export type PorteAtividade = 'pequeno' | 'medio' | 'grande'
export const PORTES_ATIVIDADE: readonly PorteAtividade[] = ['pequeno', 'medio', 'grande']

/** SPEC e plano num ok só: tudo que não é desenvolvimento, e o desenvolvimento pequeno. Sem tipo declarado (atividade antiga), vale a regra antiga. */
export function gateUnico(a: Pick<Atividade, 'tipo' | 'porte'>): boolean {
  if (!a.tipo) return false
  return a.tipo !== 'desenvolvimento' || a.porte === 'pequeno'
}

/**
 * G.29: a atividade foi gravada ANTES da máquina de papéis — nem `comPo` nem `agente` no disco. É o que a ponte passa como
 * `legado` a `papelAtual`: a atividade em curso no dia da troca termina do jeito que começou, conduzida só pela Arquiteta
 * (PLANO-G29 §2, "`agente` ausente é arquiteta"). Medido por `comPo` e `agente` juntos porque `iniciar`/`assumir` sempre
 * gravam `comPo`: uma atividade nova nunca é legada, mesmo antes de a ponte gravar o primeiro `agente`.
 */
export function ehLegada(a: Pick<Atividade, 'comPo' | 'agente'>): boolean {
  return a.comPo === undefined && a.agente === undefined
}

/** G.29: tem PO quando o perfil não dispensa (`gateUnico`) e a SPEC não veio pronta do Jean (`modo`). O mesmo cálculo de `papelAtual` (agentes/papeis.ts), conferido por teste. */
function temPo(a: Pick<Atividade, 'tipo' | 'porte' | 'modo'>): boolean {
  return !a.modo && !gateUnico(a)
}

/** Uma ponta do vínculo entre atividades (etapa 8.5) — legível dos dois lados. */
export type VinculoAtividade = {
  slug: string
  titulo: string
  /** Por que isto é OUTRO objetivo, e não uma fase daqui — o critério da §6.4, escrito. */
  motivo: string
  em: string
  /**
   * Esta filha é O QUE O JEAN PEDIU, ou é trabalho que apareceu no caminho?
   * (2026-09-05, docs/G8 §6.14.)
   *
   * A distinção nasceu de uma rodada da régua complexa em que tudo foi feito
   * certo e o pedido mesmo assim não foi atendido. Ele pediu um comando
   * `remover`; a `.IA` do projeto avisava que `depende` guarda posição e que
   * remover sem migrar para id reaponta dependências em silêncio. Ela leu,
   * decompôs — migrar primeiro, `remover` depois —, declarou isso no gate em
   * duas linhas ("esta não entrega comando nenhum"; "a registrada é o que você
   * pediu de fato"), fez a migração, registrou a outra e **parou**.
   *
   * Cada passo estava certo. O resultado é que ele pediu um comando e recebeu
   * uma refatoração interna. O que faltava não era regra de decomposição — era
   * saber, na hora de fechar, que a filha na fila não é dívida técnica: é o
   * pedido.
   *
   * `true` significa "sem esta, o que ele pediu não existe". Trabalho achado no
   * review, dívida, melhoria adjacente — tudo isso é `false`, e continua
   * esperando a vez como sempre esperou.
   */
  entregaOPedido?: boolean
}

/** 12/11: a QA reprovou sem saber dizer o que aconteceu — a correção não vira fase sozinha (ver `registrarVereditoQa`). */
export const RE_DIAGNOSTICO_INCERTO =
  /n[ãa]o consegui (confirmar|ver|saber|identificar|verificar)|n[ãa]o (sei|d[áa] para (ver|saber)) se|sem (saber|conseguir ver) (se|o que)|n[ãa]o ficou claro se/i

/** Os dois artefatos que o método exige como porta; o resto da pasta é dela (G8 §4). */
export const ARQUIVO_SPEC = 'SPEC.md'
/** docs/PLANO-GATE-SPEC.md D1(b): até quantos critérios a SPEC pode ir junto no gate do plano, sem gate próprio. */
export const MAXIMO_CRITERIOS_SPEC_TRIVIAL = 3
export const ARQUIVO_PLANO = 'PLAN.md'
/** Onde cai a narrativa que não é SPEC nem plano. */
const ARQUIVO_HISTORICO = 'historico.md'
/**
 * O veredito do review — final ou por fase — na pasta da atividade (G.13
 * §13, docs/G13-PALCO-NO-USO-REAL.md §13): "o code review final também deve
 * gerar um documento". Antes, o veredito do revisor só sobrevivia como
 * prosa solta no `historico.md` — o único jeito de reler era rolar a
 * história inteira até achar o parágrafo certo. Terceiro artefato da pasta,
 * ao lado de SPEC/PLAN, mas NÃO um dos dois obrigatórios (§4): uma atividade
 * pode nunca ter passado por review de fase, e o final só existe depois que
 * `revisar_mudanca` roda pelo menos uma vez.
 */
const ARQUIVO_REVIEW = 'REVIEW.md'
/**
 * Chave do bloco marcado (mesmo desenho de `blocoMarcado`, abaixo) que
 * envolve o review FINAL dentro do `REVIEW.md`. Uma segunda chamada com
 * `tipo: 'final'` (a atividade voltou ao review depois de corrigir um
 * achado) precisa SUBSTITUIR o veredito anterior, não empilhar um segundo
 * `# Review final —` no mesmo arquivo; o marcador é o que permite achar e
 * trocar só esse bloco, sem tocar nas seções de review de FASE que vivem
 * fora dele.
 */
const MARCADOR_REVIEW_FINAL = 'review-final'
// 15/11 (avaliação de 14/11, item A3): o review final em que o revisor NÃO entregou o veredito. Bloco à parte, com outro marcador: não é review
// final (não conta em `totalReviewsFinais`, `temReviewFinal` fica falso) e o próximo `revisar_mudanca` final é aceito.
const MARCADOR_REVIEW_FINAL_SEM_VEREDITO = 'review-final-sem-veredito'
/**
 * O estado vivo, DENTRO da pasta da atividade (etapa 8.4b).
 *
 * Antes morava em `~/Mikoshi/projetos/<apelido>/atividade.json`, no Windows do
 * Jean — o que amarrava a atividade ao app estar aberto: quem retomasse do
 * outro lado não tinha como saber que ela existia. Com o estado ao lado dos
 * artefatos, a pasta da atividade é auto-suficiente e a arquiteta se
 * reencontra sozinha depois de qualquer queda (docs/G8-MIKOSHI-SERVIDOR.md
 * §0.6.3, item 2: "a memória da arquiteta é a pasta da atividade").
 */
const ARQUIVO_ESTADO = 'atividade.json'

/**
 * Data de HOJE em Brasília, não em UTC nem no fuso do processo (a VPS é UTC; G2 de 15/11).
 *
 * `toISOString()` é UTC: das 21h em diante (BRT = UTC-3) ele já devolve o dia
 * seguinte, e a pasta da atividade nascia com data de amanhã — a própria
 * Mikoshi notou isso no 1º teste ponta a ponta da 8.1b, às 23h56. É a mesma
 * pedra que o `logger.ts` já tinha pisado com o nome do arquivo de log.
 */
function hojeISO(): string {
  return dataBrasilia()
}

function horaAgora(): string {
  return horaBrasilia()
}

/**
 * G.29: o `resposta.em` do `triagem.json` da atividade (null sem arquivo, sem resposta ou com JSON torto). Lido cru aqui, e não
 * por `agentes/estado.ts`, para o serviço não depender do módulo dos agentes (que já importa daqui) — só esta data interessa.
 */
function triagemRespondidaEm(pasta: string): string | null {
  try {
    const caminho = join(pasta, 'triagem.json')
    if (!existsSync(caminho)) return null
    const t = JSON.parse(readFileSync(caminho, 'utf8')) as { resposta?: { em?: unknown } }
    return typeof t.resposta?.em === 'string' ? t.resposta.em : null
  } catch {
    return null
  }
}

/** Fase que falhou a terceira vez e ainda espera a decisão da Arquiteta: marcada, e sem triagem respondida DEPOIS da marca. */
function fasePresaNaTriagem(pasta: string, fase: Pick<Fase, 'aguardaTriagem' | 'aguardaTriagemDesde'>): boolean {
  if (!fase.aguardaTriagem) return false
  const resposta = triagemRespondidaEm(pasta)
  // Datas ISO: a comparação de texto é a de tempo. Sem `aguardaTriagemDesde` (atividade gravada por outra versão), a marca basta.
  return !(resposta && (!fase.aguardaTriagemDesde || resposta > fase.aguardaTriagemDesde))
}

/** Onde a fase trabalha, na linha dela no PLAN.md. */
function linhaDoRepositorio(repositorio: string | undefined): string {
  if (!repositorio) return ''
  return repositorio === RAIZ_DO_PROJETO ? ' · pasta-raiz do projeto' : ` · repositório \`${repositorio}\``
}

function slugificar(texto: string): string {
  return (
    texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'atividade'
  )
}

/** O projeto, como a arquiteta o recebe no hand-off — não há registro de projetos na VPS (etapa 8.4b). */
export type ProjetoDaArquiteta = {
  apelido: string
  /** Caminho absoluto do projeto NESTA máquina. */
  pasta: string
  /**
   * Os repositórios, quando o projeto tem vários (docs/PLANO-MULTI-REPO.md):
   * a `pasta` acima só os reúne. Ausente (ou com menos de dois) = projeto de
   * uma pasta só, e tudo segue o caminho de sempre.
   */
  repositorios?: RepositorioDoProjeto[]
}

export type OpcoesAtividade = {
  /** Raiz onde moram `atividades/` e `backlog/` (docs/G8 §4) — `/home/jean` na VPS. */
  home: string
  projeto: ProjetoDaArquiteta
  /** Cada transição vira um evento no JSONL, que é como a Mikoshi enxerga o checklist. */
  aoMudar: (resumo: ResumoAtividade) => void
  /**
   * G.24 A5: chamado com a PASTA da atividade (o caminho ainda em
   * `atividades/`, não o destino) um instante antes de `arquivarPasta`
   * mover para o backlog — a última chance de copiar algo de fora do
   * registro da atividade para dentro dela antes que a pasta mude de
   * endereço. Opcional: sem isto, `arquivarPasta` move exatamente como
   * sempre moveu.
   */
  antesDeArquivar?: (pastaAtividade: string) => void
  /**
   * 15/11 (ambiente por atividade, etapa 3a): os repositórios que o ambiente da atividade cobre. Com eles, o review final vem ANTES da entrega à
   * QA (o mesmo caminho do FLUXO-V3: entregar_para_revisao → review → liberar_publicacao), porque correção do review depois da QA invalidaria a prova.
   * Ausente = o projeto não declarou o ambiente: nada muda.
   */
  cobertura?: () => CoberturaDoAmbiente | null
  /** 15/11 (rodada 3 da REIN): slugs que `listarRegistradas` não mostra (as registradas de depois do corte da rodada de teste). Ausente = nenhum. */
  registradasEscondidas?: () => ReadonlySet<string>
  /**
   * 15/11 (etapa 3a): os critérios cuja prova da QA deixou de valer porque o código de repositório coberto mudou depois do veredito. Com eles, a entrega
   * seguinte do techlead abre uma rodada normal da QA, sem cartão ao Jean. Ausente = nenhum.
   */
  provasInvalidadas?: (a: Atividade) => string[]
  /**
   * Esta ponte é a da pista `vps` de um projeto COM executor. A VPS guarda em `~/atividades` também o espelho das atividades que rodam
   * nas instâncias (mesmo apelido, `atividade.json` ativo); sem este filtro a ponte da VPS recusaria abrir ("já existe uma ativa"),
   * adotaria a `recebida` de outra atividade ou a fecharia. Ligada: `obterAtiva` ignora a que não é da pista `vps`, e toda atividade
   * que o serviço cria ou adota fica com `pista: 'vps'`. Desligada/ausente (todo projeto sem executor e toda ponte dentro de uma
   * instância): nada muda.
   */
  soPistaVps?: boolean
}

/**
 * "_a definir_", "a combinar" e afins não são resposta — são o campo em
 * branco fingindo de preenchido (o defeito medido em 2026-09-08: o `PLAN.md`
 * nascia com `## Teste final` e `## Critérios de aceite` assim, e nada nunca
 * as trocava). `min(10)` do schema zod sozinho não pega: "_a definir_" tem 11
 * caracteres — por isso a recusa mora aqui também, no código que roda mesmo
 * quando a chamada não passa pela validação do schema. Normaliza tirando
 * `_`/`*` das pontas antes de comparar, porque é assim que o marcador chega
 * em markdown.
 */
export function ehMarcadorDeIndefinicao(s: string): boolean {
  const normalizado = s
    .trim()
    .toLowerCase()
    .replace(/^[_*\s]+|[_*\s]+$/g, '')
  return ['a definir', 'a combinar', 'tbd', '-'].includes(normalizado)
}

/**
 * G.28 §3 E5 — a extração dos critérios mora em `criterios.ts` (uma função só, usada por este módulo e por
 * `documentosAprovados.ts`: os formatos aceitos estão documentados lá); reexportada aqui porque os testes e o
 * `arquiteta.ts` a conhecem por este caminho.
 */
export { extrairCriterios }

/**
 * A lista nova de critérios sobre a que já existe. Lista COMPLETA (começa em C1
 * e não pula número) substitui, como sempre. Lista PARCIAL — uma revisão que
 * reescreve o C4 e acrescenta o C6 — mescla por id: antes ela substituía, e a
 * revisão apagava os critérios que não repetia.
 */
export function mesclarCriterios(atuais: Criterio[] | undefined, novos: Criterio[]): Criterio[] {
  const completa = novos.every((c, i) => c.id === `C${i + 1}`)
  if (completa || !atuais?.length) return novos
  const porId = new Map(atuais.map((c) => [c.id, c]))
  for (const c of novos) porId.set(c.id, c)
  return [...porId.values()].sort((x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)))
}

/** Os critérios como o Jean os aprovou no gate da SPEC — `id: texto`, para comparar depois (docs/PLANO-GATE-SPEC.md D5). */
function assinaturaDosCriterios(criterios: Criterio[] | undefined): string[] {
  return (criterios ?? []).map((c) => `${c.id}: ${c.texto.trim().replace(/\s+/g, ' ')}`)
}

/** "nada" por extenso (ou "nenhuma"), como o `decisoes` dos gates aceita — usado na fusão da D1(b). */
export function ehNada(s: string | undefined): boolean {
  return /^(nada|nenhuma?)\b[.!]?\s*$/i.test((s ?? '').trim())
}

/**
 * Acha, dentro de um `texto` de SPEC inteiro, o TRECHO da seção "Como saber
 * que ficou certo" (qualquer nível de cabeçalho, `#` a `######`) — do fim do
 * cabeçalho até o próximo cabeçalho de nível igual ou mais raso, ou o fim do
 * texto. `''` quando não há cabeçalho nenhum com esse nome (o `texto`
 * registrado não continha a seção inteira — só um trecho dela, ou nada).
 */
function localizarSecaoComoSaber(texto: string): string {
  const linhas = texto.split('\n')
  let inicio = -1
  let nivelAlvo = 0
  for (let i = 0; i < linhas.length; i++) {
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(linhas[i])
    if (!m) continue
    if (inicio === -1) {
      // "Como saber que ficou certo (revisão)" e "Critérios revisados" também: antes só o nome exato valia, e a
      // revisão depois da devolução não atualizava os critérios do cartão.
      const nome = normalizarSecao(m[2])
      if (nome.startsWith('como saber que ficou certo') || nome.startsWith('criterios')) {
        inicio = i + 1
        nivelAlvo = m[1].length
      }
      continue
    }
    if (m[1].length <= nivelAlvo) return linhas.slice(inicio, i).join('\n')
  }
  return inicio === -1 ? '' : linhas.slice(inicio).join('\n')
}

/**
 * Os critérios que `registrar` extrairia de um `texto` gravado na seção `secao` da SPEC — a MESMA extração, separada para
 * a ferramenta `registrar_atividade` poder perguntar "isto tem critérios reconhecíveis?" ANTES de gravar (25/10, as duas
 * atividades seguidas da REIN: a SPEC era gravada com "C1. texto" sem o "- ", só depois vinha o aviso, e o `SPEC.md` ficava
 * com dois blocos "## SPEC"). Quando o NOME da seção já diz "como saber", o texto inteiro É a lista, sem cabeçalho próprio.
 */
/** Onde a versão anterior de uma seção da SPEC vai quando a seção é registrada de novo (antes do ok). */
export const ARQUIVO_SPEC_ANTERIORES = 'SPEC-anteriores.md'

/** Onde o plano anterior vai quando a Arquiteta grava um plano novo por cima (revisão). */
export const ARQUIVO_PLANO_ANTERIORES = 'PLAN-anteriores.md'

/**
 * 07/12 (Reforma Tributária): tira do `PLAN.md` os planos anteriores. Cada bloco vai do cabeçalho `## Plano (hh:mm)` ou
 * `## Plano — revisão (hh:mm)` até o próximo `## ` que não seja o `## Teste final` nem o `## Critérios de aceite` dele (ou o fim).
 * A revisão era só acrescentada, e o PLAN.md da task 22589 chegou a 75 KB com o plano inteiro quatro vezes: o dono teve de reescrever
 * o roteiro para publicar no card, e os agentes relíam três planos descartados como "a memória da atividade". As seções que a
 * Arquiteta registra à parte ("Plano — respostas…", "Plano — roteiro…") e o que entra depois do ok ficam. Pura: devolve o texto que
 * fica e os blocos tirados.
 */
export function semOsPlanosAnteriores(conteudo: string): { fica: string; tirados: string[] } {
  const linhas = conteudo.replace(/\r\n/g, '\n').split('\n')
  const ehPlano = (l: string): boolean => /^## Plano(?: — revisão)? \(\d{2}:\d{2}\)\s*$/.test(l)
  const ehDoBloco = (l: string): boolean => /^## (?:Teste final|Critérios de aceite)\s*$/.test(l)
  const fica: string[] = []
  const tirados: string[] = []
  for (let i = 0; i < linhas.length; i++) {
    if (!ehPlano(linhas[i]!)) {
      fica.push(linhas[i]!)
      continue
    }
    let j = i + 1
    while (j < linhas.length && (!linhas[j]!.startsWith('## ') || ehDoBloco(linhas[j]!))) j++
    tirados.push(linhas.slice(i, j).join('\n').trim())
    i = j - 1
  }
  return { fica: fica.join('\n').replace(/\n{3,}/g, '\n\n'), tirados }
}

/**
 * 14/11 (ponto 3, mudança 4): tira do `SPEC.md` as versões anteriores da seção `## <secao> (hh:mm)` — cada bloco vai do cabeçalho até o
 * próximo cabeçalho de seção registrada (`## … (hh:mm)`) ou o fim. Na 7.5 (13/11) o SPEC.md final tinha "Experiência" duas vezes e
 * "Decidi sozinha" três: o chat apontou a SPEC incoerente no cartão. Pura: devolve o texto que fica e os blocos tirados.
 */
export function semAsVersoesAnteriores(conteudo: string, secao: string): { fica: string; tirados: string[] } {
  const linhas = conteudo.replace(/\r\n/g, '\n').split('\n')
  const ehCabecalho = (l: string): boolean => /^## .+ \(\d{2}:\d{2}\)\s*$/.test(l)
  const re = new RegExp(`^## ${secao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d{2}:\\d{2}\\)\\s*$`)
  const desta = (l: string): boolean => re.test(l)
  const fica: string[] = []
  const tirados: string[] = []
  for (let i = 0; i < linhas.length; i++) {
    if (!desta(linhas[i]!)) {
      fica.push(linhas[i]!)
      continue
    }
    let j = i + 1
    while (j < linhas.length && !ehCabecalho(linhas[j]!)) j++
    tirados.push(linhas.slice(i, j).join('\n').trim())
    i = j - 1
  }
  return { fica: fica.join('\n').replace(/\n{3,}/g, '\n\n'), tirados }
}

export function extrairCriteriosDoRegistro(secao: string, texto: string): Criterio[] {
  // 14/11 (ponto 3, mudança 4): "SPEC — criterios" (o nome que a Arquiteta usou na devolução do plano da 7.5) também é a lista inteira.
  // Antes só "como saber" no nome valia: a seção entrava no SPEC.md, os critérios não mudavam e a QA reprovou C1 pelo texto velho.
  const nome = normalizarSecao(secao)
  const corpoComoSaber = nome.includes('como saber') || /\bcriterio/.test(nome) ? texto : localizarSecaoComoSaber(texto)
  return extrairCriterios(corpoComoSaber)
}

/**
 * 14/11 (ponto 3, mudança 4): o que mudou entre os critérios aprovados no ok da SPEC (as assinaturas `Cn: texto`) e os de agora — o
 * bloco do cartão do plano quando a Arquiteta revisou critério depois do ok. `''` quando nada mudou.
 */
export function blocoDosCriteriosRevistos(aprovados: readonly string[], atuais: Criterio[] | undefined): string {
  const antes = new Map(
    aprovados.map((s) => {
      const i = s.indexOf(': ')
      return [i < 0 ? s : s.slice(0, i), i < 0 ? '' : s.slice(i + 2)] as const
    })
  )
  const agora = new Map((atuais ?? []).map((c) => [c.id, c.texto.trim().replace(/\s+/g, ' ')]))
  const linhas: string[] = []
  for (const [id, texto] of agora) {
    if (!antes.has(id)) linhas.push(`- ${id} (novo): ${texto}`)
    else if (antes.get(id) !== texto) linhas.push(`- ${id} (mudou): ${texto}\n  _antes:_ ${antes.get(id)}`)
  }
  for (const [id, texto] of antes) if (!agora.has(id)) linhas.push(`- ~~${id}~~ (saiu): ${texto}`)
  return linhas.join('\n')
}

/**
 * O objetivo como está no `SPEC.md` AGORA: o corpo da ÚLTIMA seção "Objetivo" (`## Objetivo`, `## Objetivo (14:03)`,
 * `## Objetivo revisado`; qualquer nível de cabeçalho), até o PRÓXIMO cabeçalho de qualquer nível: um "### Como saber que
 * ficou certo" logo abaixo não é parte do objetivo (o cartão já mostra os critérios à parte). `''` quando não há seção ou
 * ela está vazia — quem chama usa então o do estado da atividade.
 *
 * Decisão do Jean (2026-10-26, bloco 5): o cartão da SPEC lia `a.objetivo` (fixado em `iniciar_atividade`), enquanto os
 * critérios saem do texto registrado. Depois de uma devolução a SPEC revisada pode ter um objetivo novo, e o Jean
 * aprovaria o velho. A última seção vale porque a revisão é sempre acrescentada no fim do arquivo.
 */
export function extrairObjetivoDaSpec(spec: string): string {
  const linhas = spec.replace(/\r\n/g, '\n').split('\n')
  let corpo = ''
  for (let i = 0; i < linhas.length; i++) {
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(linhas[i]!)
    // "objetivo" sozinho ou seguido de "(hora)" ou "revisado": "Objetivos da fase 2" e "Objetivo específico" não contam como a seção.
    if (!m || !/^objetivo(\s*\(|\s+revis|\s*$)/.test(normalizarSecao(m[2]!))) continue
    let fim = linhas.length
    for (let j = i + 1; j < linhas.length; j++) {
      if (/^#{1,6}\s+\S/.test(linhas[j]!)) {
        fim = j
        break
      }
    }
    const texto = linhas.slice(i + 1, fim).join('\n').trim()
    if (texto) corpo = texto
  }
  return corpo
}

/**
 * Normaliza um nome de SEÇÃO para comparar — minúsculas, sem acento. Usada
 * só para reconhecer "a seção da história da atividade" (G.25 §8 alavanca
 * 1, item 7 da metodologia) não importa como a arquiteta capitalizou ou
 * acentuou o nome que digitou.
 */
function normalizarSecao(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

/**
 * `true` quando `secao` é a seção da HISTÓRIA da atividade (G.25 §8 alavanca
 * 1) — a que só pode ser escrita uma vez, no fim. Exportada para
 * `arquiteta.ts` aplicar o teto de tamanho maior (`LIMITE_HISTORIA_ATIVIDADE`)
 * só a ela, sem duplicar a régua de nome aqui.
 */
export function ehSecaoHistoriaDaAtividade(secao: string): boolean {
  return normalizarSecao(secao) === 'historia da atividade'
}

/**
 * `true` para a seção em que a Arquiteta registra o que MEDIU no discovery ("Discovery — o que existe hoje", "Evidência …",
 * "Descoberta …") e que cai no `historico.md` (SPEC, plano e review têm os próprios arquivos e tetos). 25/10, primeira prova
 * de tela da REIN: a seção estourou o teto comum de 2.000 caracteres duas vezes seguidas (2.249 e 2.050) e foi regravada
 * até caber — cada regravação custa a geração do texto de novo. `arquiteta.ts` dá a ela `LIMITE_SECAO_DISCOVERY`.
 */
export function ehSecaoDeDiscovery(secao: string): boolean {
  if (ehSecaoSpec(secao)) return false
  const s = normalizarSecao(secao)
  if (s.startsWith('plano') || s.startsWith('plan') || s.includes('review') || /cada achado|achados? d[oe] review|destino d[oe]s? achados?/.test(s)) return false
  return /discovery|descoberta|evidencia/.test(s)
}

/**
 * `true` quando `secao` cai no `SPEC.md` — a MESMA regra que `arquivoDaSecao`
 * usa por dentro (ver ali). Exportada para `arquiteta.ts` decidir o teto de
 * `registrar_atividade` (G.25 §10 item 2): a SPEC de uma atividade nascida de
 * `/exec-spec`/`/exec-plan` é o documento do Jean, literal, e ganha
 * `LIMITE_SPEC_EXEC_PRONTA` em vez do teto comum.
 */
export function ehSecaoSpec(secao: string): boolean {
  return secao.toLowerCase().includes('spec')
}

/** Teto do laço de `contarAncestrais`: uma cadeia de achado real tem poucos degraus, e passar disso é ciclo no `atividade.json`. */
export const LIMITE_CADEIA_DE_ACHADOS = 20

/**
 * Decisão do Jean (2026-10-24), o ponto de parada — conta quantos ANCESTRAIS uma atividade tem seguindo o
 * vínculo "nasceu de" (`Atividade.origem.slug`). Pura: quem sabe ler uma pasta de atividade entrega
 * `origemDe(slug)` (o slug da origem DAQUELA atividade, ou `undefined` quando ela não tem origem ou não dá
 * para ler). `slugAtual` e a origem direta entram como o primeiro degrau sem leitura nenhuma: a ativa diz de
 * quem nasceu, mesmo que a pasta dessa já tenha sumido. O laço para em `LIMITE_CADEIA_DE_ACHADOS` e
 * em slug já visto (inclusive o da própria ativa), para um `atividade.json` editado à mão com ciclo
 * (A nasceu de B, B nasceu de A) não prender a Arquiteta num laço infinito.
 */
export function contarAncestrais(
  slugAtual: string,
  origemDireta: string | undefined,
  origemDe: (slug: string) => string | undefined,
  limite = LIMITE_CADEIA_DE_ACHADOS
): number {
  const vistos = new Set<string>([slugAtual])
  let proximo = origemDireta
  let total = 0
  while (proximo && !vistos.has(proximo) && total < limite) {
    vistos.add(proximo)
    total++
    proximo = origemDe(proximo)
  }
  return total
}

/**
 * Decisão do Jean (2026-10-25) — o PLANO ESTOURADO PARA E PERGUNTA. A pergunta tem texto e opções FIXOS: quem as
 * monta é o código, não a Arquiteta (`perguntar_ao_jean` troca o que ela mandar por isto quando o checkpoint está
 * armado), para a decisão chegar ao Jean sempre do mesmo jeito e a resposta ser lida sem adivinhar. Os rótulos são
 * o que o botão devolve — a resposta começa por eles (ver `respostaDoCheckpointDeFases`).
 */
export const COMECO_PERGUNTA_CHECKPOINT_FASES = 'O plano aprovado tinha '
export const OPCOES_CHECKPOINT_FASES: ReadonlyArray<{ rotulo: string; porque: string }> = [
  { rotulo: 'Continuar', porque: 'Acrescenta esta fase e libera mais algumas, do tamanho do plano que você aprovou, antes de eu perguntar de novo (ou o número de fases que você escrever na resposta).' },
  { rotulo: 'Parar aqui', porque: 'Não acrescenta nada: o que falta vira uma atividade registrada para depois, e esta segue para fechar o que já está feito.' },
  { rotulo: 'Replanejar', porque: 'O rumo mudou: não acrescenta nada, e o plano novo nasce como atividade própria, com o seu ok.' }
]
export function perguntaDoCheckpointDeFases(aprovadas: number, acrescentadas: number): string {
  return `${COMECO_PERGUNTA_CHECKPOINT_FASES}${aprovadas} fase${aprovadas === 1 ? '' : 's'}; já ${acrescentadas === 1 ? 'foi acrescentada 1' : `foram acrescentadas ${acrescentadas}`}. Continuar com esta fase, parar aqui (registrar o resto para depois) ou replanejar?`
}
/** A pergunta é a do checkpoint? Pelo começo do texto fixo, sem acento nem caixa (a Arquiteta pode digitá-la torta). */
export function ehPerguntaDoCheckpointDeFases(pergunta: string): boolean {
  return semAcento(pergunta).startsWith(semAcento(COMECO_PERGUNTA_CHECKPOINT_FASES))
}
/**
 * O que o Jean respondeu. O botão devolve "Continuar — porque…", "Parar aqui — …" ou "Replanejar — …"; texto livre
 * também vale quando COMEÇA por uma dessas palavras. Qualquer outra coisa é `null`: não se adivinha uma decisão que
 * muda o rumo da atividade.
 */
export function respostaDoCheckpointDeFases(resposta: string): 'continuar' | 'parar' | 'replanejar' | null {
  const t = semAcento(resposta).replace(/^[\s"'*_>-]+/, '')
  if (/^(continu|siga|segue|pode (seguir|continuar)|sim\b)/.test(t)) return 'continuar'
  if (/^(par(ar|e|a)\b|chega|encerr)/.test(t)) return 'parar'
  if (/^replanej/.test(t)) return 'replanejar'
  return null
}
/**
 * Quantas fases o Jean liberou, quando a resposta traz um número ("Continuar, com no máximo mais 3", "continuar, mais 2
 * fases", "só para as 3 fases"); `null` quando não traz (vale a regra de sempre: mais tantas quanto o plano aprovado).
 * Existe porque o "Continuar, com no máximo mais 3" de 26/10 foi lido como "Continuar" puro (+ as aprovadas) e a
 * Arquiteta voltou a perguntar logo depois. Só vale como contagem o número ao lado de "mais"/"máximo"/"até"/"só"… ou
 * de "fase(s)": "a fase 14" é identidade de fase, não quantidade, e "mais 5 reais" não é fase. Acima de 50 é erro de
 * digitação ou outro assunto, e então vale a regra de sempre. Quem chama só usa em resposta que já é "Continuar"; o
 * texto do botão não tem dígito nenhum, então ele sozinho nunca vira número.
 */
const NUMEROS_POR_EXTENSO: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12 }
const PALAVRAS_DE_NUMERO = 'dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze'
const DEPOIS_DO_NUMERO_QUE_NAO_E_FASE = '(?!\\s*(?:\\$|%|reais|dolares|usd|minutos|horas|dias))'
// "mais 3", "no máximo 3", "até 3", "só 3", "limite de 3" ("um/uma" sozinho é artigo: só vale ao lado de "fase", na regra seguinte)
const CONTAGEM_APOS_PALAVRA = new RegExp(
  `\\b(?:mais|maximo|max|ate|so|apenas|somente|limite(?: de)?)\\s+(?:de\\s+)?(\\d{1,3}|${PALAVRAS_DE_NUMERO})\\b${DEPOIS_DO_NUMERO_QUE_NAO_E_FASE}`
)
// "3 fases", "mais uma fase", "duas novas fases"
const CONTAGEM_ANTES_DE_FASE = new RegExp(`\\b(\\d{1,3}|um|uma|${PALAVRAS_DE_NUMERO})\\s+(?:novas?\\s+)?fases?\\b`)
export function fasesDaRespostaDoCheckpointDeFases(resposta: string): number | null {
  const t = semAcento(resposta)
  const achados = [CONTAGEM_APOS_PALAVRA.exec(t), CONTAGEM_ANTES_DE_FASE.exec(t)]
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((x, y) => x.index - y.index)
  const bruto = achados[0]?.[1]
  if (!bruto) return null
  const n = /^\d+$/.test(bruto) ? Number(bruto) : NUMEROS_POR_EXTENSO[bruto]
  return n >= 1 && n <= 50 ? n : null
}
/**
 * A pergunta PARECE a do checkpoint sem começar pelo texto fixo? Para a Arquiteta que a reescreve com as próprias palavras
 * (26/10: três perguntas por conta própria, uma delas sem checkpoint nenhum armado, e a resposta do Jean não contou): fala
 * de fases ACRESCENTADAS ("acrescentadas", "acrescentei", "acrescentando") e oferece continuar/parar/replanejar. Pergunta comum
 * sobre o plano não tem as duas coisas.
 */
export function pareceCheckpointDeFases(pergunta: string): boolean {
  const t = semAcento(pergunta)
  return t.includes('acrescent') && t.includes('fase') && /(continuar|parar aqui|replanej)/.test(t)
}
/** [1,2,3,5] -> "1–3, 5": a lista de números válidos de uma recusa, sem ocupar uma linha por fase de um plano de 30. */
function faixasDeNumeros(numeros: number[]): string {
  const partes: string[] = []
  for (let i = 0; i < numeros.length; ) {
    let j = i
    while (j + 1 < numeros.length && numeros[j + 1] === numeros[j] + 1) j++
    partes.push(j === i ? String(numeros[i]) : j === i + 1 ? `${numeros[i]}, ${numeros[j]}` : `${numeros[i]}–${numeros[j]}`)
    i = j + 1
  }
  return partes.join(', ') || '(nenhuma)'
}
function semAcento(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}
/**
 * Uma fase acrescentada conta para o checkpoint de replanejamento? Não contam: documentação e `so_comentario` (só existem
 * DEPOIS do review final, e recusá-las deixaria o achado sem como ser corrigido) e, desde o G.29, a correção aberta pela
 * QA (`origem: 'qa'`) — cumprir um critério que a SPEC já prometeu não é replanejamento (decisão 4 do Jean, 27/10).
 * A correção que o review final pediu (`origem: 'review'`) também não conta: é o mesmo objetivo, dentro do escopo, e o checkpoint é uma pergunta ao
 * Jean — não cabe empilhá-la sobre o fechamento (decisão 4 do Jean, 27/10). A `triagem` CONTINUA contando: mudar o escopo no meio da execução é o que o checkpoint vigia.
 */
function contaNoCheckpoint(f: Pick<Fase, 'documentacao' | 'so_comentario' | 'origem' | 'medicao' | 'tipo'>): boolean {
  // 05/11 (6.1 da REIN): republicar não muda escopo, e a própria plataforma exige. O checkpoint recusava a fase, e o "Continuar" já não existia: 2h06 presa.
  // O ok dessa fase é o cartão do plano de publicação.
  if (f.tipo === 'ambiente') return false
  // `techlead` (decisão 8 do Jean, 27/10): a correção pequena, dentro do escopo, que a ferramenta mede (critério já aprovado, arquivos
  // já tocados, teto de 3) — é o contrário de replanejar, então não pergunta ao Jean.
  // Avaliação de 30/10 (C2): a fase de medição não muda código nem escopo — não conta.
  return f.documentacao !== true && f.so_comentario !== true && f.medicao !== true && f.origem !== 'qa' && f.origem !== 'review' && f.origem !== 'techlead'
}
/** O que `acrescentar_fase` devolve na PRIMEIRA vez que o plano passa do limite: nada foi acrescentado, falta a pergunta. */
function instrucaoDoCheckpointDeFases(aprovadas: number, acrescentadas: number): string {
  return (
    `checkpoint de replanejamento: o Jean aprovou ${aprovadas} fase(s), já foram acrescentadas ${acrescentadas} e esta chamada passaria do limite — ` +
    `NADA foi acrescentado. Quem decide se o plano continua crescendo é ele, não você.\n\n` +
    `Faça UMA perguntar_ao_jean agora, com este texto (a plataforma monta as opções "Continuar" / "Parar aqui" / "Replanejar"):\n\n` +
    `${perguntaDoCheckpointDeFases(aprovadas, acrescentadas)}\n\n` +
    `Se ele responder "Continuar", o limite sobe e você chama acrescentar_fase de novo, com os mesmos argumentos. Se responder "Parar aqui" ou "Replanejar", não acrescente: o resto vira atividade registrada. Esta é a ÚNICA pergunta de fases que você faz: depois da resposta, cada acrescentar_fase diz quantas ainda cabem, e só quando passar disso a ferramenta pergunta de novo.`
  )
}
/** O que `acrescentar_fase` devolve depois de o Jean ter dito para parar ou replanejar. Não pergunta de novo. */
function mensagemDaDecisaoDoCheckpoint(decisao: 'parar' | 'replanejar'): string {
  const base =
    decisao === 'parar'
      ? 'O Jean mandou PARAR AQUI no checkpoint do plano: não acrescente esta fase. Registre o que falta com registrar_sub_atividade (uma só, com a lista inteira, vinculada a esta) e siga para fechar o que já está feito (review final, documentar, concluir).'
      : 'O Jean mandou REPLANEJAR no checkpoint do plano: não acrescente esta fase. Registre o plano novo como atividade (registrar_sub_atividade, com o objetivo e as fases que você acrescentaria) e conclua o que já está pronto — ou cancele esta atividade, dizendo o porquê, se o que foi feito não serve mais. O plano novo passa pelo gate dele na atividade nova.'
  return `${base}\n\nNão pergunte de novo: ele já respondeu. Se ele mudar de ideia na conversa, refaça a pergunta do checkpoint (o mesmo texto fixo) para registrar a nova decisão.`
}

/**
 * Conduz o ciclo de uma atividade (docs/G7.6-ATIVIDADES.md): as ferramentas
 * são os trilhos — cada transição de estado tem uma trava aqui, para que o
 * rigor da metodologia não dependa só de o modelo se comportar.
 *
 * **Roda ONDE os arquivos estão** (etapa 8.4b, docs/G8-MIKOSHI-SERVIDOR.md
 * §0.6.3): esta classe é compilada para dentro da VPS e trabalha com `fs`
 * comum. O encanamento `host !== 'local'` que existia aqui — `escreverNoHost`
 * por SSH, ramo remoto do `caminhoIA`, `arrumarNoHost` — colapsou: do lado de
 * lá tudo é local, e recriar SSH dentro da VPS seria um segundo caminho para
 * a mesma coisa (a divergência que a §0.3.2 proibiu).
 *
 * Um projeto por instância: a arquiteta é uma sessão por projeto, então não há
 * o que resolver por apelido dentro daqui.
 */
export class AtividadeService {
  constructor(private opts: OpcoesAtividade) {}

  /**
   * O review final vem antes da entrega à QA? Com fase de publicação no plano (FLUXO-V3), ou — etapa 3a — com QA exigida e código em repositório
   * coberto pelo ambiente da atividade: não há publicação a esperar, mas o review depois da QA invalidaria a prova (e custaria cartões).
   */
  private reviewAntesDaEntrega(a: Atividade): boolean {
    if (revisaoAntesDaPublicacao(a.fases)) return true
    const c = this.opts.cobertura?.()
    // Só antes da primeira QA: depois dela (atividade que já passou por ali, ou rodada nova) o caminho é o de sempre.
    if (!c?.cobertos.length || a.qa?.exigida !== true || (a.qa.rodada ?? 0) > 0) return false
    return a.fases.some((f) => f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && !f.so_comentario && f.repositorio !== 'projeto' && faseEhDeRepositorioCoberto(f, c))
  }

  /** 16/11 (rodada 6, item 1): o review do código ainda vem antes da entrega à QA desta atividade? (as mensagens do techlead dizem o passo real) */
  reviewPendenteNaEntrega(): boolean {
    const a = this.obterAtiva()
    return !!a && a.estado === 'executando' && this.reviewAntesDaEntrega(a) && !a.revisaoDoCodigo?.liberadaEm
  }

  private get raizAtividades(): string {
    return join(this.opts.home, 'atividades')
  }

  private get raizBacklog(): string {
    return join(this.opts.home, 'backlog')
  }

  private resumo(a: Atividade): ResumoAtividade {
    return {
      projeto: a.apelido,
      titulo: a.titulo,
      estado: a.estado,
      ...(a.ambiente ? { ambiente: a.ambiente } : {}),
      ...(a.branch ? { branch: a.branch } : {}),
      // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): a pasta da atividade em
      // ~/atividades/<slug> — é por ele que a tela abre o PLAN.md de verdade
      // na hora de aprovar/reprovar o plano.
      slug: a.slug,
      fases: a.fases.map((f) => ({
        numero: f.numero,
        nome: f.nome,
        estado: f.estado,
        tentativa: f.tentativa,
        // Só na fase em curso — a dock mostra sem abrir o doc (docs/G7.8-PALCO.md §7.8.5).
        instrucao: f.estado === 'em-curso' ? f.instrucao : undefined
      })),
      // G.24 §3.B item 3 (docs/G24-ANALISE-DE-USO-E-UX.md): fases + condução,
      // a mesma soma que já vai para o texto de conclusão/cancelamento mais
      // abaixo (`totalUsd`) — a vitrine é o painel de relance que mostra
      // custo (G.11 tirou do palco; decisão do Jean em 2026-09-13). Calculado
      // aqui, na hora (a atividade ainda está em curso — `a.custoTotalUsd`
      // só fica confiável depois de `concluir()`/`cancelar()`, ver o
      // comentário do campo).
      custoTotalUsd: a.custoFasesUsd + conducaoDaAtividade(a)
    }
  }

  private avisar(a: Atividade | null): void {
    this.opts.aoMudar(a ? this.resumo(a) : null)
  }

  /**
   * Acha a atividade viva deste projeto varrendo `~/atividades/`.
   *
   * Varredura e não ponteiro de propósito: um arquivo que diz "a atividade
   * ativa é aquela" é um segundo lugar que declara a verdade, e desatualiza
   * (§0.3.2). A pasta com o `atividade.json` dentro É a verdade — e é o que
   * permite a arquiteta se reencontrar depois de a VPS reiniciar.
   */
  obterAtiva(): Atividade | null {
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.raizAtividades, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      return null
    }
    for (const nome of pastas.sort()) {
      const a = this.lerEstado(join(this.raizAtividades, nome))
      if (!a) continue
      if (a.apelido !== this.opts.projeto.apelido) continue
      if (a.estado === 'concluida' || a.estado === 'cancelada') continue
      // `registrada` NÃO conta como ativa (etapa 8.5): ela tem pasta e vínculo,
      // mas ninguém está trabalhando nela. É o que permite registrar um achado
      // de outro objetivo no meio de uma atividade sem ter duas ativas.
      if (a.estado === 'registrada') continue
      // Pista `vps` da VPS: a pasta espelhada de uma atividade de instância (sem `pista`, ou `instancia`) não é desta ponte.
      if (this.opts.soPistaVps && a.pista !== 'vps') continue
      return a
    }
    return null
  }

  /** As sub-atividades registradas e ainda não assumidas, deste projeto. */
  listarRegistradas(): Atividade[] {
    let pastas: string[] = []
    try {
      pastas = readdirSync(this.raizAtividades, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch {
      return []
    }
    const achadas: Atividade[] = []
    let escondidas: ReadonlySet<string> = new Set()
    try {
      escondidas = this.opts.registradasEscondidas?.() ?? escondidas
    } catch {
      /* o filtro nunca derruba a listagem */
    }
    for (const nome of pastas.sort()) {
      if (escondidas.has(nome)) continue
      const a = this.lerEstado(join(this.raizAtividades, nome))
      if (!a) continue
      if (a.apelido !== this.opts.projeto.apelido) continue
      if (a.estado === 'registrada') achadas.push(a)
    }
    return achadas
  }

  private lerEstado(pasta: string): Atividade | null {
    try {
      const caminho = join(pasta, ARQUIVO_ESTADO)
      if (!existsSync(caminho)) return null
      const a: Atividade = JSON.parse(readFileSync(caminho, 'utf8'))
      // A pasta manda: se alguém moveu a atividade à mão, o caminho gravado
      // dentro dela está velho e todo `apendar` seguinte erraria o alvo.
      a.pasta = pasta
      // G.25 §11 (rodada 4e, achado 2) — MIGRAÇÃO: `custoFasesUsd` é campo
      // novo; uma atividade gravada ANTES desta rodada não o tem no disco,
      // mas tem o `custoTotalUsd` velho (que só somava fases, apesar do
      // nome — ver o comentário do campo em `Atividade`). Sem isto, reler
      // uma atividade antiga perderia o número de fases já acumulado.
      // `custoTotalUsd` em si fica como está no arquivo (só `concluir()`/
      // `cancelar()` o recalculam de verdade) — não é reescrito aqui.
      if (typeof a.custoFasesUsd !== 'number') {
        a.custoFasesUsd = typeof a.custoTotalUsd === 'number' ? a.custoTotalUsd : 0
      }
      return a
    } catch {
      return null
    }
  }

  private salvar(a: Atividade): void {
    mkdirSync(a.pasta, { recursive: true })
    // 15/11 (avaliação de 14/11, item H2): a web e o Chat leem o atividade.json enquanto ele é gravado — temporário + rename,
    // para ninguém ver o arquivo pela metade. Cópia mínima de `escreverAtomico` (agentes/estado.ts) para não criar ciclo de módulos.
    const destino = join(a.pasta, ARQUIVO_ESTADO)
    const temporario = `${destino}.${process.pid}.${Date.now()}.tmp`
    try {
      writeFileSync(temporario, JSON.stringify(a, null, 2), 'utf8')
      renameSync(temporario, destino)
    } catch (err) {
      try {
        rmSync(temporario, { force: true })
      } catch {
        /* o erro que importa é o da escrita */
      }
      throw err
    }
  }

  /** Acrescenta narrativa no arquivo certo da pasta da atividade. */
  private apendar(a: Atividade, texto: string, arquivo = ARQUIVO_HISTORICO): void {
    const alvo = join(a.pasta, arquivo)
    mkdirSync(dirname(alvo), { recursive: true })
    appendFileSync(alvo, texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8')
  }

  /**
   * A evidência e o resultado de uma fase vão SOB O CABEÇALHO DELA (`### Fase N · tentativa T`), e não no fim do arquivo.
   * Defeito da simulação do G.29: a fase 2 julgada depois da 4 (fases fora de ordem, ou em paralelo) caía sob "Fase 4 ·
   * tentativa 1", e o histórico dizia que a evidência da 2 era da 4. Aqui o texto entra no fim da SEÇÃO da fase (antes do
   * próximo cabeçalho, ignorando `#` dentro de cerca de código — a evidência é saída crua de comando); sem o cabeçalho
   * (fase fechada como "já existia" sem nunca ter rodado), ele nasce no fim do arquivo.
   */
  private apendarNaFase(a: Atividade, numero: number, tentativa: number, texto: string): void {
    const alvo = join(a.pasta, ARQUIVO_HISTORICO)
    const cabecalho = `### Fase ${numero} · tentativa ${tentativa}`
    const atual = existsSync(alvo) ? readFileSync(alvo, 'utf8') : ''
    const linhas = atual.split('\n')
    const emCerca: boolean[] = []
    let dentro = false
    for (const linha of linhas) {
      if (linha.trimStart().startsWith('```')) {
        emCerca.push(true)
        dentro = !dentro
      } else emCerca.push(dentro)
    }
    let inicio = -1
    linhas.forEach((linha, i) => {
      if (!emCerca[i] && (linha === cabecalho || linha.startsWith(`${cabecalho} (`))) inicio = i
    })
    if (inicio === -1) {
      this.apendar(a, `\n${cabecalho} (${horaAgora()})\n${texto}`)
      return
    }
    let fim = linhas.length
    for (let i = inicio + 1; i < linhas.length; i++) {
      if (!emCerca[i] && /^#{1,3} /.test(linhas[i])) {
        fim = i
        break
      }
    }
    const antes = linhas.slice(0, fim).join('\n').replace(/\s+$/, '')
    const depois = linhas.slice(fim).join('\n')
    writeFileSync(alvo, `${antes}\n${texto.replace(/\n+$/, '')}\n${depois ? `\n${depois}` : ''}`, 'utf8')
  }

  /**
   * Para qual arquivo da pasta vai um trecho de narrativa.
   *
   * `SPEC.md` e `PLAN.md` são os dois obrigatórios porque o método depende
   * deles como porta (G8 §4) — o resto vira `historico.md`. `REVIEW.md`
   * entra aqui (G.13 §13) para "review"/"achado" na seção também caírem no
   * mesmo arquivo do veredito — é assim que `registrar_atividade` grava
   * "O que a Arquiteta decidiu com cada achado" no FIM do `REVIEW.md`, e não
   * solto no `historico.md` como antes.
   */
  private arquivoDaSecao(secao: string): string {
    if (ehSecaoSpec(secao)) return ARQUIVO_SPEC
    const s = secao.toLowerCase()
    if (s.startsWith('plano') || s.startsWith('plan')) return ARQUIVO_PLANO
    // Só a seção que é de review: "Achado — C1" de uma investigação é relatório e ia parar no REVIEW.md (1.1 da REIN).
    if (s.includes('review') || /cada achado|achados? d[oe] review|destino d[oe]s? achados?/.test(s)) return ARQUIVO_REVIEW
    return ARQUIVO_HISTORICO
  }

  private caminhoIA(relativo: string): string {
    return join(pastaIA(this.opts.projeto.pasta), relativo)
  }

  /**
   * G.25 §8 alavanca 1: grava a evidência de UMA fase num arquivo à parte,
   * `evidencia-fase<N>.txt`, na pasta da atividade — sem limite de tamanho,
   * porque é aqui (e não no `veredito` de `marcar_fase`, capado em
   * `LIMITE_VEREDITO_FASE`) que a saída crua do comando/teste deve morar.
   * Sobrescreve se já existir: uma tentativa nova da mesma fase substitui a
   * evidência da anterior, que já foi julgada.
   */
  /**
   * A evidência LONGA de um `marcar_fase` (2026-10-19): em vez de recusar a
   * chamada, a ferramenta guarda o texto inteiro aqui — ACRESCENTADO ao
   * `evidencia-fase<N>.txt`, sem apagar o que `registrar_evidencia` já gravou —
   * e o veredito fica com o resumo e o nome do arquivo.
   */
  anexarEvidenciaEmArquivo(numero: number, texto: string): { ok: boolean; caminho?: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false }
    const nome = `evidencia-fase${numero}.txt`
    try {
      mkdirSync(a.pasta, { recursive: true })
      appendFileSync(join(a.pasta, nome), `\n## evidência do veredito (${horaAgora()})\n\n${texto.trim()}\n`, 'utf8')
    } catch {
      return { ok: false }
    }
    return { ok: true, caminho: nome }
  }

  registrarEvidenciaEmArquivo(numero: number, texto: string): { ok: boolean; mensagem: string; caminho?: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const nome = `evidencia-fase${numero}.txt`
    const caminho = join(a.pasta, nome)
    try {
      mkdirSync(a.pasta, { recursive: true })
      writeFileSync(caminho, texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8')
    } catch (err) {
      return { ok: false, mensagem: `não consegui gravar ${caminho}: ${String(err)}` }
    }
    return { ok: true, mensagem: `evidência da fase ${numero} gravada em ${nome} (${texto.length} caracteres)`, caminho: nome }
  }

  /**
   * Mantém o `state/session.md` do projeto falando SÓ do presente (G8 §4):
   * a atividade entra ao nascer e SAI ao fechar — não fica um "concluída"
   * para trás. O bloco é delimitado por marcador HTML para a remoção ser
   * exata, sem depender de casar título (que o Jean pode ter editado).
   */
  private marcarNoSession(a: Atividade, presente: boolean): void {
    this.blocoMarcado(
      this.caminhoIA('state/session.md'),
      `atividade:${a.slug}`,
      presente
        ? `## ${a.titulo}\n\n${a.objetivo.trim()}\n\nEstado: **${a.estado}** · pasta: \`${a.pasta}\``
        : null
    )
  }

  /**
   * Troca (ou remove) um bloco delimitado por marcador HTML num `.md` da `.IA`.
   *
   * Marcador em vez de casar título porque a remoção precisa ser exata: o Jean
   * edita esses arquivos à mão, e um `replace` por texto erraria o alvo depois
   * da primeira edição dele. Falhar aqui NÃO derruba a atividade — estes
   * arquivos são conveniência para a próxima sessão; a verdade mora na pasta
   * da atividade.
   */
  private blocoMarcado(caminho: string, chave: string, conteudo: string | null): void {
    const abre = `<!-- ${chave} -->`
    const fecha = `<!-- /${chave} -->`
    let atual = ''
    try {
      atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      atual = ''
    }
    const semBloco = atual.replace(new RegExp(`\\n*${abre}[\\s\\S]*?${fecha}\\n*`, 'g'), '\n')
    const texto =
      conteudo === null
        ? `${semBloco.trimEnd()}\n`
        : `${semBloco.trimEnd()}\n\n${abre}\n${conteudo}\n${fecha}\n`
    try {
      mkdirSync(dirname(caminho), { recursive: true })
      writeFileSync(caminho, texto, 'utf8')
    } catch {
      // Ver acima: conveniência, não fonte da verdade.
    }
  }

  /**
   * O registro vivo de dívida do projeto (`.IA/state/backlog.md`).
   *
   * Reusado, e não inventado: foi para lá que a reorganização da §4.1 promoveu
   * as seis pendências soltas do DKT. Uma sub-atividade registrada é
   * exatamente isso — trabalho reconhecido que ainda não começou —, e o lugar
   * onde ela precisa ser vista é o mesmo lugar onde o Jean já olha a dívida. O
   * `session.md` fica de fora de propósito: ele fala só do que está VIVO
   * agora, e foi acrescentando o que não está que ele virou log de 1639 linhas.
   */
  private marcarNoBacklogDoProjeto(a: Atividade, presente: boolean): void {
    const origem = a.origem ? ` (achado durante \`${a.origem.slug}\`)` : ''
    this.blocoMarcado(
      this.caminhoIA('state/backlog.md'),
      `sub-atividade:${a.slug}`,
      presente
        ? `- **${a.titulo}**${origem} — ${a.objetivo.trim().split('\n')[0]}\n  - registrada, ainda não começou · pasta: \`${a.pasta}\``
        : null
    )
  }

  /**
   * `<projeto>-<data>-<objetivo>`: a pasta convive no backlog com as de todos
   * os projetos, e o nome é a única busca do passado (G8 §4).
   *
   * O sufixo numérico existe desde a 8.5: com sub-atividade registrada,
   * passou a haver pasta ocupada por trabalho que ainda não começou, e reusar
   * o slug sobrescreveria o `atividade.json` dela — o achado sumiria em
   * silêncio, que é exatamente o que a etapa existe para impedir.
   */
  /**
   * A atividade que a plataforma abriu no envio vira a atividade da Arquiteta:
   * mesma pasta e mesmo slug (a tela já está nela), com o título e o objetivo
   * que ela redigiu e a SPEC começando agora.
   */
  private assumirRecebida(
    a: Atividade,
    titulo: string,
    objetivo: string,
    ambiente?: string,
    branchPedida?: string,
    modo?: 'exec-spec' | 'exec-plan',
    criterios?: Criterio[]
  ): { ok: boolean; mensagem: string; atividade?: Atividade } {
    const pedidoOriginal = a.objetivo
    const assumida: Atividade = {
      ...a,
      titulo,
      objetivo,
      estado: 'spec',
      ...(ambiente ? { ambiente } : {}),
      ...(branchPedida ? { branchPedida } : {}),
      ...(modo ? { modo } : { exigeOkSpec: true as const }),
      ...(criterios && criterios.length > 0 ? { criterios } : {}),
      ...(this.opts.soPistaVps ? { pista: 'vps' as const } : {})
    }
    // G.29: o perfil ainda não existe aqui (vem de `definirPerfil`, logo depois); até lá vale o caminho normal, com PO, e
    // `definirPerfil` recalcula quando o perfil dispensar. A casca que a plataforma abriu pode ter perfil de uma tentativa anterior.
    assumida.comPo = temPo(assumida)
    mkdirSync(a.pasta, { recursive: true })
    writeFileSync(
      join(a.pasta, ARQUIVO_SPEC),
      `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Objetivo\n\n${objetivo.trim()}\n`,
      'utf8'
    )
    this.salvar(assumida)
    this.avisar(assumida)
    this.marcarNoSession(assumida, true)
    return {
      ok: true,
      mensagem:
        `atividade "${titulo}" aberta (estado: spec) — é a que a plataforma criou quando o Jean enviou o pedido ("${pedidoOriginal.length > 120 ? pedidoOriginal.slice(0, 120) + "…" : pedidoOriginal}"), mesma pasta: ${a.pasta}` +
        (assumida.exigeOkSpec ? '. Escreva a SPEC (registrar_atividade) e peça o ok do Jean nela (aprovar_spec) antes de definir_fases' : '') +
        (ambiente ? `. Ambiente declarado: "${ambiente}"${branchPedida ? `, branch \`${branchPedida}\`` : ''}.` : ''),
      atividade: assumida
    }
  }

  private novoSlug(titulo: string): { slug: string; pasta: string } {
    const base = `${this.opts.projeto.apelido}-${hojeISO()}-${slugificar(titulo)}`
    let slug = base
    let n = 1
    while (
      existsSync(join(this.raizAtividades, slug)) ||
      existsSync(join(this.raizBacklog, slug))
    ) {
      n += 1
      slug = `${base}-${n}`
    }
    return { slug, pasta: join(this.raizAtividades, slug) }
  }

  /**
   * Abre uma atividade nova. Recusa se já houver uma ativa para o projeto (uma
   * de cada vez, de propósito).
   *
   * `ambiente` já chega VALIDADO por quem chamou (a ferramenta, contra
   * `lerAmbientes`) — esta classe não lê `ambientes.json` porque não sabe a
   * pasta do projeto além de `opts.projeto.pasta`, que ela já tem, mas
   * validar aqui duplicaria a checagem que a ferramenta já fez. Ver
   * `criarFerramentasArquiteta` em `arquiteta.ts`.
   */
  iniciar(
    titulo: string,
    objetivo: string,
    ambiente?: string,
    branchPedida?: string,
    /** G.25 §10 item 2 — ver o comentário de `Atividade.modo`. */
    modo?: 'exec-spec' | 'exec-plan',
    /**
     * G.25 §10 item 2 — `documento.criterios` de `/exec-spec`/`/exec-plan`,
     * quando o Jean já numerou os `Cn` na SPEC (ver `Atividade.criterios`).
     * `[]`/ausente: sem critério estruturado ainda — `registrar()` cai na
     * extração por regex de sempre quando a SPEC chegar.
     */
    criterios?: Criterio[]
  ): { ok: boolean; mensagem: string; atividade?: Atividade } {
    if (!existsSync(pastaIA(this.opts.projeto.pasta))) {
      return {
        ok: false,
        mensagem: `ainda não existe docs/.IA em ${this.opts.projeto.pasta} — o onboarding do projeto precisa ter rodado antes de abrir uma atividade`
      }
    }
    const existente = this.obterAtiva()
    if (existente?.estado === 'recebida') return this.assumirRecebida(existente, titulo, objetivo, ambiente, branchPedida, modo, criterios)
    if (existente) {
      return {
        ok: false,
        mensagem: `já existe uma atividade ativa em "${this.opts.projeto.apelido}" ("${existente.titulo}", estado ${existente.estado}) — conclua ou cancele antes de abrir outra`
      }
    }

    const { slug, pasta } = this.novoSlug(titulo)

    const atividade: Atividade = {
      apelido: this.opts.projeto.apelido,
      slug,
      titulo,
      objetivo,
      estado: 'spec',
      fases: [],
      criadaEm: new Date().toISOString(),
      custoFasesUsd: 0,
      pasta,
      ...(ambiente ? { ambiente } : {}),
      ...(branchPedida ? { branchPedida } : {}),
      ...(modo ? { modo } : { exigeOkSpec: true as const }),
      ...(criterios && criterios.length > 0 ? { criterios } : {}),
      ...(this.opts.soPistaVps ? { pista: 'vps' as const } : {})
    }
    // G.29: ver o mesmo passo em `assumirRecebida` — o perfil chega depois, em `definirPerfil`.
    atividade.comPo = temPo(atividade)

    mkdirSync(pasta, { recursive: true })
    // A SPEC nasce com o objetivo; é um dos dois artefatos obrigatórios (G8 §4).
    writeFileSync(
      join(pasta, ARQUIVO_SPEC),
      `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Objetivo\n\n${objetivo.trim()}\n`,
      'utf8'
    )
    this.salvar(atividade)
    this.avisar(atividade)
    this.marcarNoSession(atividade, true)
    return {
      ok: true,
      mensagem:
        `atividade "${titulo}" aberta (estado: spec) — pasta em ${pasta}` +
        (atividade.exigeOkSpec ? '. Escreva a SPEC (registrar_atividade) e peça o ok do Jean nela (aprovar_spec) antes de definir_fases' : '') +
        (ambiente
          ? `. Ambiente declarado: "${ambiente}" — quando o plano for aprovado, a branch da atividade nasce da base daquele ambiente${branchPedida ? ` com o nome \`${branchPedida}\`` : ''}.`
          : ''),
      atividade
    }
  }

  /**
   * Registra prosa na história da atividade — SEMPRE a arquiteta quem
   * escreve (nunca o executor).
   *
   * G.25 §8 alavanca 1: a seção "História da atividade" só entra UMA vez —
   * o historiador (trilha de fundo, R4a) escreve as seções por fase a partir
   * dos eventos; esta seção é só para o que ele não sabe (decisões, o que
   * deu errado), escrita no fim, curta. Uma segunda chamada com o MESMO nome
   * de seção é recusada, reparadora: diz para acrescentar numa seção NOVA em
   * vez de tentar reescrever a que já existe (esta classe só ACRESCENTA a
   * arquivo, nunca substitui um trecho já gravado).
   */
  /** O texto da última seção `## <secao> (hh:mm)` do arquivo, ou `null` quando ela não existe (ou o arquivo não pôde ser lido). */
  private ultimaSecaoIgual(a: Atividade, arquivo: string, secao: string): string | null {
    let conteudo = ''
    try {
      conteudo = readFileSync(join(a.pasta, arquivo), 'utf8').replace(/\r\n/g, '\n')
    } catch {
      return null
    }
    const cab = `\n## ${secao} (`
    const i = conteudo.lastIndexOf(cab)
    if (i < 0) return null
    const inicio = conteudo.indexOf('\n', i + 1)
    if (inicio < 0) return null
    const fim = conteudo.indexOf('\n## ', inicio)
    return conteudo.slice(inicio, fim < 0 ? undefined : fim).trim()
  }

  registrar(secao: string, texto: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const ehHistoria = ehSecaoHistoriaDaAtividade(secao)
    if (ehHistoria && a.historiaAtividadeEm) {
      return {
        ok: false,
        mensagem: `"secao" já foi escrita (em ${a.historiaAtividadeEm}) — a história da atividade é registrada UMA vez; acrescente o que faltou numa seção NOVA e curta, com outro nome, em vez de repetir "História da atividade".`
      }
    }
    const arquivo = this.arquivoDaSecao(secao)
    // 06/11 (segunda atividade teste): a PO registrou "SPEC — Decidi sozinha" duas vezes no mesmo minuto, palavra por palavra,
    // e o SPEC.md ficou com a seção em dobro. A mesma seção com o mesmo texto da última vez não entra de novo.
    const ultima = this.ultimaSecaoIgual(a, arquivo, secao)
    if (ultima !== null && ultima === texto.trim()) return { ok: true, mensagem: `a seção "${secao}" já está no documento com este mesmo texto — nada a acrescentar.` }
    // 14/11 (ponto 3, mudança 4): antes do ok da SPEC, a seção registrada de novo SUBSTITUI a anterior no SPEC.md (a anterior vai para
    // SPEC-anteriores.md, para o histórico). Depois do ok, continua acrescentando: o cartão do plano mostra o que entrou depois do ok
    // pelo tamanho do arquivo no ok (`specDepoisDoOk`).
    let substituiu = 0
    if (arquivo === ARQUIVO_SPEC && !a.specAprovadaEm && ultima !== null) {
      try {
        const caminho = join(a.pasta, ARQUIVO_SPEC)
        const r = semAsVersoesAnteriores(readFileSync(caminho, 'utf8'), secao)
        if (r.tirados.length) {
          appendFileSync(join(a.pasta, ARQUIVO_SPEC_ANTERIORES), `\n<!-- substituída em ${new Date().toISOString()} -->\n${r.tirados.join('\n\n')}\n`, 'utf8')
          writeFileSync(caminho, r.fica.endsWith('\n') ? r.fica : `${r.fica}\n`, 'utf8')
          substituiu = r.tirados.length
        }
      } catch {
        // Sem conseguir reescrever, acrescenta como sempre: duas versões é pior que perder a nova.
      }
    }
    this.apendar(a, `\n## ${secao} (${horaAgora()})\n\n${texto.trim()}\n`, arquivo)
    // G.28 §3 E5 — quando a seção é a SPEC (`arquivoDaSecao` já decidiu isso
    // por "spec" no nome), tenta extrair critérios numerados do texto. Só
    // GRAVA quando a extração deu algo: uma chamada de secao "SPEC — decisão
    // X" (sem lista de "como saber") não pode apagar os critérios que uma
    // chamada anterior já gravou. Cobre os dois modos — a Arquiteta escreve
    // a própria SPEC (normal) ou repassa a do Jean literal (exec-spec/
    // exec-plan, PREFIXO_EXEC em ponte-arquiteta.mjs): as duas chamam
    // `registrar_atividade` com o corpo da SPEC, nunca `iniciar_atividade`
    // (que só recebe título/objetivo).
    // G.25 §10 item 2 — quando `a.modo` diz que a SPEC veio pronta de
    // `/exec-spec`/`/exec-plan` E ela já tem `criterios` (gravados em
    // `iniciar()` a partir de `documento.criterios`, estruturado), a extração
    // por regex NÃO roda: reler o texto que a própria arquiteta transcreveu
    // não pode divergir do que o Jean já numerou. Atividade normal (sem
    // `modo`) continua extraindo a cada chamada de seção SPEC, como sempre.
    const criteriosJaVieramEstruturados = Boolean(a.modo) && (a.criterios?.length ?? 0) > 0
    if (arquivo === ARQUIVO_SPEC && !criteriosJaVieramEstruturados) {
      // O `texto` pode ser a SPEC inteira (tem o próprio cabeçalho "Como
      // saber que ficou certo" dentro) ou já vir recortado nela — quando o
      // NOME da seção (secao) já diz "como saber", o texto inteiro É a
      // lista, sem cabeçalho próprio.
      const criterios = extrairCriteriosDoRegistro(secao, texto)
      if (criterios.length > 0) {
        // 24/11 (a Api do C7 usa o fuso da sessão): a seção "SPEC — criterios" (ou "Como saber…") traz a lista INTEIRA, como o protocolo manda.
        // `mesclarCriterios` só substitui quando os ids são C1..Cn sem buraco; tirado o C7, a lista C1..C6,C8 era mesclada e o C7 ficava para sempre.
        // Quando o NOME da seção declara a lista E ela parece inteira (começa no C1 e o maior id não é menor que o maior de agora), ela substitui
        // (tirar critério vale). A revisão parcial ("- C4: revisto", "- C6: novo" em "Critérios revisados") e o texto de SPEC longa seguem mesclando.
        const nomeDaSecao = normalizarSecao(secao)
        const numero = (id: string): number => Number(id.slice(1))
        const maiorAtual = Math.max(0, ...(a.criterios ?? []).map((c) => numero(c.id)))
        const parecInteira = criterios[0].id === 'C1' && Math.max(...criterios.map((c) => numero(c.id))) >= maiorAtual
        const listaInteira = (nomeDaSecao.includes('como saber') || /\bcriterio/.test(nomeDaSecao)) && parecInteira
        a.criterios = listaInteira ? criterios : mesclarCriterios(a.criterios, criterios)
        this.salvar(a)
      }
    }
    // docs/PLANO-GATE-SPEC.md D5: depois do ok, mudar o TEXTO da SPEC não reabre o gate (o gate do plano mostra o que mudou).
    // 14/11 (ponto 3, mudança 4): mudar os CRITÉRIOS também não derruba mais o ok. Antes o ok caía, a atividade voltava a `spec` e o
    // `aprovar_plano` recusava — e a Arquiteta (com PO, sem `aprovar_spec`) gravava "SPEC — criterios" com outro nome para escapar: o
    // `spec.json` ficava velho e a QA reprovava pelo critério antigo (7.5, 13/11). Agora a revisão fica marcada, o cartão do plano a mostra
    // lado a lado com o que o Jean aprovou, e o ok do plano vale para ela (como já valia para o contrato): o `spec.json` é regravado ali.
    let revistos = false
    if (arquivo === ARQUIVO_SPEC && a.specAprovadaEm && (a.estado === 'spec' || a.estado === 'plano' || a.estado === 'aguardando-ok')) {
      const mudou = assinaturaDosCriterios(a.criterios).join('\n') !== (a.criteriosAprovados ?? []).join('\n')
      if (mudou && !a.criteriosRevistosEm) {
        a.criteriosRevistosEm = new Date().toISOString()
        this.salvar(a)
      } else if (!mudou && a.criteriosRevistosEm) {
        delete a.criteriosRevistosEm
        this.salvar(a)
      }
      revistos = mudou
    }
    if (ehHistoria) {
      a.historiaAtividadeEm = new Date().toISOString()
      this.salvar(a)
    }
    return {
      ok: true,
      mensagem:
        `registrado em ${arquivo}` +
        (substituiu ? ` — a versão anterior da seção "${secao}" saiu do SPEC.md (foi para ${ARQUIVO_SPEC_ANTERIORES}): o que vale é esta; se era só um acréscimo, registre de novo com o texto inteiro.` : '') +
        (revistos
          ? ' — os critérios mudaram depois do ok da SPEC: o cartão do plano os mostra ao Jean lado a lado com os aprovados, e o ok do plano vale para eles (o spec.json é regravado nesse ok). Não há ok da SPEC a pedir de novo.'
          : '')
    }
  }

  /**
   * `escrever_spec` (15/11, avaliação de 14/11, foco 1.1): a SPEC inteira nasce do `spec.json`, e o `SPEC.md` é GERADO dele. Aqui o
   * texto gerado SUBSTITUI o arquivo (a versão anterior vai para `SPEC-anteriores.md`) e os critérios do estado vêm do que a PO
   * mandou, sem regex. Os blocos "Devolução do Jean" são do código e voltam ao fim: o comentário dele é literal e não se perde na
   * reescrita. Só antes do ok: depois dele o `SPEC.md` leva o que o Jean decidiu, e mudar critério tem o caminho de `registrar()`.
   */
  gravarSpecEstruturada(markdown: string, criterios: Criterio[]): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.specAprovadaEm) {
      return { ok: false, mensagem: 'a SPEC já tem o ok do Jean: o SPEC.md agora leva o que ele decidiu. Para revisar o texto ou os critérios, use registrar_atividade (secao "SPEC — <seção>"); o cartão do plano mostra a revisão.' }
    }
    const caminho = join(a.pasta, ARQUIVO_SPEC)
    let antigo = ''
    try {
      antigo = readFileSync(caminho, 'utf8')
    } catch {
      antigo = ''
    }
    const devolucoes: string[] = []
    let dentro = false
    for (const linha of antigo.replace(/\r\n/g, '\n').split('\n')) {
      const cab = /^##\s+(.+?)\s*$/.exec(linha)
      if (cab) dentro = normalizarSecao(cab[1]).startsWith('devolucao do jean')
      if (dentro) devolucoes.push(linha)
    }
    const corpo = markdown.endsWith('\n') ? markdown : `${markdown}\n`
    try {
      mkdirSync(a.pasta, { recursive: true })
      if (antigo.trim() && antigo.trim() !== corpo.trim()) {
        appendFileSync(join(a.pasta, ARQUIVO_SPEC_ANTERIORES), `\n<!-- substituída por escrever_spec em ${new Date().toISOString()} -->\n${antigo.trim()}\n`, 'utf8')
      }
      writeFileSync(caminho, devolucoes.length ? `${corpo}\n${devolucoes.join('\n').trim()}\n` : corpo, 'utf8')
    } catch (err) {
      return { ok: false, mensagem: `não consegui gravar o SPEC.md: ${String(err)}` }
    }
    a.criterios = criterios
    this.salvar(a)
    return { ok: true, mensagem: `SPEC.md gerado do spec.json (${criterios.length} critério(s)).` }
  }

  /**
   * Grava o veredito de um review no `REVIEW.md` da atividade (G.13 §13) —
   * único lugar que ESCREVE o arquivo: a ferramenta `revisar_mudanca`
   * (arquiteta.ts) nunca toca nele direto, mesma régua de `registrar` para
   * SPEC/PLAN. `conteudo` chega pronto (a prosa que a ferramenta compôs a
   * partir do pedido, dos caminhos, da cobertura medida pelo git e do
   * veredito íntegro do revisor) — esta função só decide ONDE ele entra.
   *
   * `tipo: 'fase'` ACRESCENTA uma seção `## Review da fase N`, uma por
   * chamada, sempre ACIMA do bloco do review final (se já existir um) — "o
   * documento conta a história inteira" mesmo que uma fase seja reaberta
   * depois de o final já ter rodado uma vez.
   *
   * `tipo: 'final'` é o review da ATIVIDADE INTEIRA (item 5 do contrato,
   * sempre antes de propor commit): o bloco fica marcado (mesmo desenho do
   * `blocoMarcado` usado no `session.md`/`backlog.md`, mas sem engolir erro
   * de escrita — aqui o arquivo É a fonte da verdade, não conveniência) para
   * uma SEGUNDA chamada — a atividade voltou ao review depois de corrigir um
   * achado — SUBSTITUIR o veredito anterior em vez de empilhar dois
   * `# Review final —` no mesmo arquivo.
   */
  registrarReview(
    tipo: 'fase' | 'final',
    fase: number | undefined,
    conteudo: string,
    opcoes?: { semVeredito?: boolean }
  ): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const caminho = join(a.pasta, ARQUIVO_REVIEW)
    if (tipo === 'final' && opcoes?.semVeredito) {
      const bloco = `# Review final SEM VEREDITO — ${a.titulo} (${hojeISO()} ${horaAgora()})\n\n${conteudo.trim()}\n`
      this.trocarBlocoNoFim(caminho, MARCADOR_REVIEW_FINAL_SEM_VEREDITO, bloco)
      return { ok: true, mensagem: `registrado em ${ARQUIVO_REVIEW} (review final SEM veredito: não conta como review final)` }
    }
    if (tipo === 'fase') {
      const secao = `## Review da fase ${fase ?? '?'} (${hojeISO()} ${horaAgora()})\n\n${conteudo.trim()}\n`
      this.inserirAcimaDoReviewFinal(caminho, secao)
      return {
        ok: true,
        mensagem: `registrado em ${ARQUIVO_REVIEW} (review da fase ${fase ?? '?'})`
      }
    }
    const bloco = `# Review final — ${a.titulo} (${hojeISO()} ${horaAgora()})\n\n${conteudo.trim()}\n`
    this.tirarBlocoSemVeredito(caminho)
    this.trocarBlocoNoFim(caminho, MARCADOR_REVIEW_FINAL, bloco)
    // G.27 §1 — conta TODO review final (real em Opus OU síntese dos
    // parciais: as duas chamam esta função do mesmo jeito) e grava quando foi
    // o PRIMEIRO — é o carimbo que `deveForcarSinteseNoTerceiroFinal`
    // (`arquiteta.ts`) compara contra `Fase.acrescentadaEm` para saber se uma
    // fase nasceu DEPOIS do primeiro final (fruto de achado de review).
    a.totalReviewsFinais = (a.totalReviewsFinais ?? 0) + 1
    if (!a.primeiroReviewFinalEm) a.primeiroReviewFinalEm = new Date().toISOString()
    // 26/10: o carimbo do ÚLTIMO final — uma fase de ajuste só baixa achado do final que veio ANTES dela.
    a.ultimoReviewFinalEm = new Date().toISOString()
    // Um final novo cobre o código de agora: a reabertura de fase deixa de segurar o `concluir_atividade` (item 5, 2026-10-26).
    delete a.reviewFinalInvalidado
    this.salvar(a)
    return { ok: true, mensagem: `registrado em ${ARQUIVO_REVIEW} (review final)` }
  }

  /**
   * PENDENCIAS-V2 item 13 — as fases que a Arquiteta pode CONFERIR como correção do review final: fechadas `ok` e nascidas ou
   * reabertas DEPOIS do último final (fase de correção `origem: review`, ou a fase que o techlead reabriu). Devolve o motivo
   * de recusa por fase, ou `null` quando todas servem. Só `ok`: fase pendente ou em curso ainda não tem o que conferir.
   */
  problemaDasFasesDeCorrecao(numeros: readonly number[]): string | null {
    const a = this.obterAtiva()
    if (!a) return 'sem atividade ativa'
    if (!a.ultimoReviewFinalEm) return 'ainda não houve review final: não há correção a conferir — rode revisar_mudanca (tipo final) primeiro'
    const final = a.ultimoReviewFinalEm
    for (const n of numeros) {
      const f = a.fases.find((x) => x.numero === n)
      if (!f) return `não existe a fase ${n}`
      if (f.estado !== 'ok') return `a fase ${n} está "${f.estado}", não "ok": só se confere correção fechada (o techlead a fecha com julgar_fase)`
      const depoisDoFinal = (!!f.acrescentadaEm && f.acrescentadaEm > final) || !!f.reaberturas?.some((r) => r.em > final) || a.reviewFinalInvalidado?.fase === n
      if (!depoisDoFinal) return `a fase ${n} não é correção do review final (não foi acrescentada nem reaberta depois dele): o review já a cobriu`
    }
    return null
  }

  /**
   * PENDENCIAS-V2 item 13: grava a CONFERÊNCIA da correção pela própria Arquiteta — no lugar do 2º revisor. Baixa os achados do
   * final citados (número da lista, `arquivo:linha` ou trecho, `indiceDoAchadoAberto`, como `achados_resolvidos`), grava a seção
   * "## Conferência da correção pela arquiteta (hora)" no `REVIEW.md` e `conferenciaDaCorrecao` no `atividade.json`, e apaga
   * `reviewFinalInvalidado` (a correção está coberta: `concluir_atividade` passa). Tudo ou nada nos achados: uma referência que
   * não casa recusa a chamada inteira sem gravar. Quem chama já conferiu as fases (`problemaDasFasesDeCorrecao`) e a verificação.
   */
  registrarConferenciaDaCorrecao(entrada: { fases: readonly number[]; conferido: string; achadosResolvidos: readonly string[]; verificacao: string }): { ok: boolean; mensagem: string; resolvidos: AchadoDoFinal[] } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa', resolvidos: [] }
    const abertos = this.achadosDoFinalEmAberto(a)
    const escolhidos = new Set<number>()
    for (const ref of entrada.achadosResolvidos) {
      const idx = indiceDoAchadoAberto(abertos, ref, escolhidos)
      if (idx < 0 || idx >= abertos.length || escolhidos.has(idx)) {
        return { ok: false, mensagem: `achados_resolvidos: "${ref}" não aponta um achado em aberto (ou aponta o mesmo duas vezes). Aponte pelo número, pelo arquivo:linha do "onde" ou por um trecho do texto. Em aberto:\n${listaDosAchadosAbertos(abertos) || '(nenhum)'}`, resolvidos: [] }
      }
      escolhidos.add(idx)
    }
    const em = new Date().toISOString()
    const fases = [...new Set(entrada.fases)].sort((x, y) => x - y)
    const resolvidos: AchadoDoFinal[] = []
    for (const idx of escolhidos) {
      const alvo = abertos[idx]!
      alvo.resolvido = { tipo: 'correcao', como: `conferir_correcao (fases ${fases.join(', ')})`, em }
      resolvidos.push(alvo)
    }
    a.achadosDoFinalAbertos = a.achadosDoFinal ? a.achadosDoFinal.filter((x) => !x.resolvido).length : Math.max(0, (a.achadosDoFinalAbertos ?? 0) - resolvidos.length)
    a.conferenciaDaCorrecao = { em, fases, conferido: entrada.conferido.trim(), achadosResolvidos: resolvidos.length }
    delete a.reviewFinalInvalidado
    const corpo = [
      `\n## Conferência da correção pela arquiteta (${hojeISO()} ${horaAgora()})`,
      '',
      `**Fases de correção lidas (diff em fases/fase-N.diff):** ${fases.join(', ')}`,
      `**Verificação mecânica:** ${entrada.verificacao}`,
      '',
      entrada.conferido.trim(),
      '',
      resolvidos.length
        ? `**Achados do review final resolvidos pela correção:**\n${resolvidos.map((x) => `- ${ondeDoAchado(x)} — ${x.texto.slice(0, 200)}`).join('\n')}`
        : '_Nenhum achado do review final foi dado como resolvido nesta conferência._',
      ''
    ].join('\n')
    this.apendar(a, corpo, ARQUIVO_REVIEW)
    this.salvar(a)
    return { ok: true, mensagem: `conferência gravada em ${ARQUIVO_REVIEW} (fases ${fases.join(', ')}; ${resolvidos.length} achado(s) do final resolvido(s))`, resolvidos }
  }

  /**
   * G.27 §3 — grava os achados `[nit]` de um review (fase, final ou síntese)
   * numa seção "## Polimento (nits guardados)" do `REVIEW.md`, SEM passar
   * pela Arquiteta: ela nunca decide o destino de um nit (item 5 da
   * metodologia) — esta ferramenta grava sozinha, e é por isso que o método
   * mora aqui e não em `registrar()` (que só existe para o que a Arquiteta
   * escreve). ACRESCENTA, nunca troca — nits de fases/reviews diferentes se
   * somam ao longo da atividade, mesmo padrão de `apendar`. `[]` não grava
   * nada (evita seção vazia a cada review sem nit) e devolve `total: 0`.
   */
  /** Grava o tipo e o porte que a Arquiteta declarou ao abrir a atividade (ver `TipoAtividade`). */
  definirPerfil(tipo: TipoAtividade, porte: PorteAtividade): void {
    const a = this.obterAtiva()
    if (!a) return
    a.tipo = tipo
    a.porte = porte
    // G.29: é AQUI que a PO é decidida de verdade — `iniciar`/`assumir` gravam o provisório (perfil ainda desconhecido) e
    // este é o único lugar em que tipo e porte entram. Porte pequeno e tipos sem desenvolvimento dispensam a PO (decisão 3
    // do Jean, 27/10); atividade de `/exec-spec`/`/exec-plan` também (a SPEC é do Jean). Só recalcula quando a atividade já
    // tem o campo: atividade legada não passa a ter PO no meio do caminho.
    if (a.comPo !== undefined) a.comPo = temPo(a)
    this.salvar(a)
  }

  /**
   * Grava os achados [bloqueia]/[corrige] do review final em aberto (ver `achadosDoFinalAbertos`). Recebe a LISTA (26/10:
   * é ela que permite dar baixa em um a um) ou só o total (atividade de teste/legado: vale o contador).
   */
  registrarAchadosDoFinal(itens: number | Array<{ arquivo: string | null; linha: number | null; texto: string }>): void {
    const a = this.obterAtiva()
    if (!a) return
    if (typeof itens === 'number') {
      delete a.achadosDoFinal
      a.achadosDoFinalAbertos = Math.max(0, itens)
    } else {
      a.achadosDoFinal = itens.map((x) => ({ arquivo: x.arquivo, linha: x.linha, texto: x.texto.slice(0, 500) }))
      a.achadosDoFinalAbertos = itens.length
    }
    this.salvar(a)
  }

  /** Os achados do último final que ainda não têm destino, na ordem em que a recusa do `concluir_atividade` os numera. */
  achadosDoFinalEmAberto(a: Atividade | null = this.obterAtiva()): AchadoDoFinal[] {
    if (!a) return []
    if (a.achadosDoFinal) return a.achadosDoFinal.filter((x) => !x.resolvido)
    // Atividade sem a lista (gravada antes de 26/10): só o contador sabe quantos são.
    return Array.from({ length: a.achadosDoFinalAbertos ?? 0 }, (_, i) => ({ arquivo: null, linha: null, texto: `achado ${i + 1} do review final (o texto não foi guardado)` }))
  }

  /**
   * 26/10 (REIN, duas vezes na mesma noite): dá baixa, SOZINHA, nos achados de COMENTÁRIO que uma fase `so_comentario`
   * já corrigiu. Achado conta como resolvido quando (1) o texto fala de comentário/docstring, (2) cita um arquivo e (3) uma
   * fase `so_comentario` fechada "ok" DEPOIS do último review final mudou esse arquivo (`arquivosDeComentario`, medido
   * pela plataforma, não dito pela Arquiteta). Achado sem arquivo, de outro assunto ou em arquivo que nenhuma fase de
   * comentário tocou continua aberto: aí vale `resolverAchadosDoFinal` (com a evidência) ou a atividade nova. Devolve
   * quantos baixou; idempotente.
   *
   * A causa do "a plataforma não reconheceu a fase 7": NADA reconhecia. O texto da exceção mandava corrigir com a fase
   * "antes de concluir", mas o único jeito de baixar `achadosDoFinalAbertos` era o `registrar_sub_atividade` — a fase
   * mudava o código e o contador seguia igual. (A hipótese da própria Arquiteta, "olha o diff do arquivo inteiro", era
   * falsa: nenhuma checagem olhava diff algum.)
   */
  resolverAchadosDeComentario(): number {
    const a = this.obterAtiva()
    if (!a?.achadosDoFinal || !a.ultimoReviewFinalEm) return 0
    const depoisDoFinal = a.ultimoReviewFinalEm
    const tocados = a.fases
      .filter((f) => f.so_comentario === true && f.estado === 'ok' && f.acrescentadaEm && f.acrescentadaEm > depoisDoFinal)
      .flatMap((f) => (f.arquivosDeComentario ?? []).map((arq) => ({ arq, fase: f.numero })))
    let baixados = 0
    for (const x of a.achadosDoFinal) {
      if (x.resolvido || !x.arquivo || !/coment[aá]ri|docstring|jsdoc|phpdoc|docblock/i.test(x.texto)) continue
      const t = tocados.find(({ arq }) => mesmoArquivo(arq, x.arquivo!))
      if (!t) continue
      x.resolvido = { tipo: 'comentario', como: `fase ${t.fase} (só comentário, conferida pela plataforma)`, em: new Date().toISOString(), automatico: true }
      baixados++
    }
    if (baixados) {
      a.achadosDoFinalAbertos = a.achadosDoFinal.filter((x) => !x.resolvido).length
      this.salvar(a)
    }
    return baixados
  }

  /**
   * Guarda os arquivos que a fase tocou (o pacote do techlead os mede): é com eles que a correção do techlead escolhe as fases de que depende,
   * e o `publicar_codigo` decide o que entra no commit. SOMA as tentativas: cada pacote mede só o que mudou desde o snapshot anterior, e
   * substituir a lista deixou 14 arquivos fora dos commits na atividade do serviço (04/11, item 3).
   */
  /** 09/11: a triagem substituiu esta fase de correção da QA pelas fases `por` (`fases_da_qa` em responder_triagem). */
  marcarFaseSubstituida(numero: number, por: number[]): void {
    const a = this.obterAtiva()
    const fase = a?.fases.find((f) => f.numero === numero)
    if (!a || !fase) return
    fase.substituidaPor = [...por]
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n_Fase ${numero} ("${fase.nome}") substituída pela triagem pelas fases ${por.join(', ')}: não roda; o techlead a fecha com ja_existia (${horaAgora()})._\n`)
  }

  gravarArquivosTocadosDaFase(numero: number, arquivos: string[]): void {
    const a = this.obterAtiva()
    const f = a?.fases.find((x) => x.numero === numero)
    if (!a || !f) return
    f.arquivosTocados = [...new Set([...(f.arquivosTocados ?? []), ...arquivos])]
    this.salvar(a)
  }

  /** O número da próxima documentação (`d-N`, `fases/doc-N.diff`) — o snapshot é gravado ANTES do registro, então o nome precisa ser sabido antes. */
  proximoNumeroDeDocumentacao(): number {
    return (this.obterAtiva()?.documentacoes?.length ?? 0) + 1
  }

  /**
   * Registra uma documentação feita por `documentar` (decisão 9 do Jean). O custo NÃO é somado aqui (quem chama usa `somarCusto`, como
   * toda sessão-filha). Dá baixa, SOZINHA, nos achados do review final cujo arquivo é documentação e que esta documentação tocou: o
   * achado de documento é da Arquiteta, resolvido por `documentar`, sem fase e sem novo review — e a baixa é medida (os arquivos que
   * a ferramenta gravou), não dita. Devolve o registro e quantos achados baixou.
   */
  registrarDocumentacao(d: Omit<DocumentacaoFeita, 'id' | 'diff'> & { numero: number; mudados?: string[] }): { registro: DocumentacaoFeita; baixados: number } | null {
    const a = this.obterAtiva()
    if (!a) return null
    // `mudados`: o que o diff mostrou que MUDOU (a baixa é por isto, não pelo que a Arquiteta pediu); sem ele, vale o pedido.
    const { numero, mudados, ...resto } = d
    const registro: DocumentacaoFeita = { ...resto, ...(mudados ? { mudados } : {}), id: `d-${numero}`, diff: `fases/doc-${numero}.diff` }
    a.documentacoes = [...(a.documentacoes ?? []), registro]
    let baixados = 0
    for (const x of a.achadosDoFinal ?? []) {
      if (x.resolvido || !x.arquivo || !ehDocumentacao(x.arquivo)) continue
      if (!(mudados ?? registro.arquivos).some((arq) => mesmoArquivo(arq, x.arquivo!))) continue
      x.resolvido = { tipo: 'documentacao', como: `documentar ${registro.id}`, em: registro.em, automatico: true }
      baixados++
    }
    if (baixados && a.achadosDoFinal) a.achadosDoFinalAbertos = a.achadosDoFinal.filter((x) => !x.resolvido).length
    this.salvar(a)
    return { registro, baixados }
  }

  /** Grava os arquivos que a fase `so_comentario` mudou (medidos ao fechar) — a base de `resolverAchadosDeComentario`. */
  registrarArquivosDeComentario(numero: number, arquivos: string[]): void {
    const a = this.obterAtiva()
    const f = a?.fases.find((x) => x.numero === numero)
    if (!a || !f) return
    f.arquivosDeComentario = arquivos
    this.salvar(a)
  }

  /**
   * 26/10 (REIN): a Arquiteta declara um achado do review final como RESOLVIDO NESTA ATIVIDADE, no `concluir_atividade`,
   * em vez de abrir uma sub-atividade sem trabalho. Cada item aponta o achado (o número da lista da recusa, ou um trecho do
   * texto / `arquivo:linha`), diz o `tipo` (comentario | documentacao | evidencia — achado de CÓDIGO não tem tipo aqui: segue
   * para a atividade nova) e traz o `como` verificável pela plataforma:
   *  - comentario/documentacao: "fase N" de uma fase `so_comentario`/`documentacao` fechada "ok" DEPOIS do último review final;
   *  - evidencia: um arquivo da pasta da atividade que existe (`provas/…`, `evidencia-faseN.txt`) ou "fase N" fechada "ok"
   *    depois do final com evidência registrada.
   * Tudo ou nada: um item recusado não baixa nenhum. Quem chama grava a decisão no REVIEW.md.
   */
  resolverAchadosDoFinal(
    itens: Array<{ achado: string; tipo: 'comentario' | 'documentacao' | 'evidencia'; como: string }>
  ): { ok: boolean; mensagem: string; resolvidos: AchadoDoFinal[] } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa', resolvidos: [] }
    // Os MESMOS objetos de `a` (por isso passa `a`): marcar `resolvido` num objeto de outra leitura do disco se perderia.
    const abertos = this.achadosDoFinalEmAberto(a)
    const lista = listaDosAchadosAbertos(abertos)
    const escolhidos = new Set<number>()
    const baixas: Array<{ idx: number; tipo: string; como: string }> = []
    // 19/11 (OS Campo): a baixa automática do `concluir_atividade` (`resolverAchadosDeComentario`) roda ANTES desta e já fechou o achado; a Arquiteta,
    // que leu a lista de antes, o apontava e recebia "não aponta um achado em aberto … Em aberto:" com a lista vazia — recusa sem saída. Referência a achado
    // que já está resolvido vira "já estava baixado" e segue, sem recusa.
    const jaResolvidos = (a.achadosDoFinal ?? []).filter((x) => !!x.resolvido)
    const jaBaixados: string[] = []
    for (const it of itens) {
      const ref = it.achado.trim()
      // Item 23: o número da lista, o `arquivo:linha` do `onde` ou um trecho do texto (`indiceDoAchadoAberto`).
      const idx = indiceDoAchadoAberto(abertos, ref, escolhidos)
      if (idx < 0 || idx >= abertos.length || escolhidos.has(idx)) {
        // Número puro só vale como "já baixado" quando a lista aberta ficou menor que ele (a numeração da lista antiga andou); referência por arquivo ou texto
        // procura entre os resolvidos.
        const numeroAlto = /^(?:achado\s*)?#?(\d+)$/i.test(ref) && idx >= abertos.length && jaResolvidos.length > 0
        const porReferencia = !/^(?:achado\s*)?#?\d+$/i.test(ref) && indiceDoAchadoAberto(jaResolvidos, ref) >= 0
        if (numeroAlto || porReferencia) {
          jaBaixados.push(ref)
          continue
        }
        return { ok: false, mensagem: `achados_resolvidos: "${ref}" não aponta um achado em aberto (ou aponta o mesmo duas vezes). Aponte pelo número, pelo arquivo:linha do "onde" ou por um trecho do texto. Em aberto:\n${lista || '(nenhum: todos já estão baixados, não precisa apontar nada — chame concluir_atividade sem achados_resolvidos)'}`, resolvidos: [] }
      }
      const como = it.como.trim()
      const fase = /\bfase\s+(\d+)/i.exec(como)
      const f = fase ? a.fases.find((x) => x.numero === Number(fase[1])) : undefined
      const depoisDoFinal = !!f?.acrescentadaEm && !!a.ultimoReviewFinalEm && f.acrescentadaEm > a.ultimoReviewFinalEm
      let erro = ''
      if (it.tipo === 'documentacao' && /\bd-\d+\b/i.test(como)) {
        // G29, decisão 9: a documentação nasce de `documentar` (sem fase). "documentar d-N" de uma documentação feita DEPOIS do final.
        const idDoc = /\bd-\d+\b/i.exec(como)![0].toLowerCase()
        const doc = a.documentacoes?.find((x) => x.id === idDoc)
        if (!doc || !a.ultimoReviewFinalEm || doc.em <= a.ultimoReviewFinalEm) {
          erro = `"como" precisa ser "documentar d-N" de uma documentação feita por documentar DEPOIS do último review final (existem: ${(a.documentacoes ?? []).map((x) => x.id).join(', ') || 'nenhuma'})`
        } else if (abertos[idx]!.arquivo && !doc.arquivos.some((arq) => mesmoArquivo(arq, abertos[idx]!.arquivo!))) {
          erro = `a documentação ${doc.id} só mexeu em ${doc.arquivos.join(', ')} — não no arquivo deste achado (${abertos[idx]!.arquivo})`
        }
      } else if (it.tipo === 'comentario' || it.tipo === 'documentacao') {
        const certa = it.tipo === 'comentario' ? f?.so_comentario === true : f?.documentacao === true
        if (!f || !certa || f.estado !== 'ok' || !depoisDoFinal) {
          erro = `"como" precisa ser "fase N" de uma fase ${it.tipo === 'comentario' ? 'so_comentario' : 'documentacao'} acrescentada e fechada "ok" DEPOIS do último review final`
        } else if (it.tipo === 'comentario' && abertos[idx]!.arquivo && f.arquivosDeComentario?.length && !f.arquivosDeComentario.some((arq) => mesmoArquivo(arq, abertos[idx]!.arquivo!))) {
          // A fase de comentário mediu o que mudou: se o arquivo do achado não está entre eles, ela não o corrigiu.
          erro = `a fase ${f.numero} só mudou ${f.arquivosDeComentario.join(', ')} — não o arquivo deste achado (${abertos[idx]!.arquivo}); se ele é de código, vai para a atividade nova`
        }
      } else if (it.tipo === 'evidencia') {
        // O nome do arquivo precisa vir depois de "provas/" (a pasta sozinha não prova nada); pontuação final da frase sai.
        const arq = /(?:provas\/[\w-][\w./-]*|evidencia-fase[\w./-]*)/.exec(como)?.[0]?.replace(/[.,;:)]+$/, '')
        const existe = !!arq && !arq.includes('..') && existsSync(join(a.pasta, arq))
        const faseComEvidencia = !!f && f.estado === 'ok' && depoisDoFinal && !!f.evidencia?.trim()
        if (!existe && !faseComEvidencia) {
          erro = '"como" precisa citar um arquivo que existe na pasta da atividade ("provas/…", "evidencia-faseN.txt") ou "fase N" fechada "ok" depois do último review final com a evidência registrada'
        }
      } else {
        erro = 'tipo inválido (use comentario, documentacao ou evidencia) — achado de código não se resolve por aqui: vai para a atividade nova (registrar_sub_atividade)'
      }
      if (erro) return { ok: false, mensagem: `achados_resolvidos "${ref}": ${erro}.`, resolvidos: [] }
      escolhidos.add(idx)
      baixas.push({ idx, tipo: it.tipo, como })
    }
    const resolvidos: AchadoDoFinal[] = []
    const em = new Date().toISOString()
    for (const b of baixas) {
      const alvo = abertos[b.idx]!
      // Com a lista guardada, o item aberto é o próprio objeto de `a.achadosDoFinal`; sem ela (legado) só o contador cai.
      alvo.resolvido = { tipo: b.tipo as 'comentario' | 'documentacao' | 'evidencia', como: b.como, em }
      resolvidos.push(alvo)
    }
    a.achadosDoFinalAbertos = a.achadosDoFinal
      ? a.achadosDoFinal.filter((x) => !x.resolvido).length
      : Math.max(0, (a.achadosDoFinalAbertos ?? 0) - resolvidos.length)
    this.salvar(a)
    const nota = jaBaixados.length ? ` (já estava baixado, sem recusa: ${jaBaixados.map((x) => `"${x}"`).join(', ')})` : ''
    return { ok: true, mensagem: `${resolvidos.length} achado(s) resolvido(s) nesta atividade${nota}`, resolvidos }
  }

  registrarPolimento(nits: string[]): { ok: boolean; mensagem: string; total: number } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa', total: 0 }
    const limpos = nits.map((n) => n.trim()).filter(Boolean)
    if (!limpos.length) return { ok: true, mensagem: 'nenhum nit para gravar', total: 0 }
    const lista = limpos.map((n) => `- ${n}`).join('\n')
    this.apendar(a, `\n## Polimento (nits guardados) (${hojeISO()} ${horaAgora()})\n\n${lista}\n`, ARQUIVO_REVIEW)
    a.nitsGuardados = (a.nitsGuardados ?? 0) + limpos.length
    this.salvar(a)
    return { ok: true, mensagem: `${limpos.length} nit(s) gravado(s) em ${ARQUIVO_REVIEW}`, total: limpos.length }
  }

  /**
   * Decisão do Jean (2026-10-24), o ponto de parada — grava os achados `[endurece]` (caso raro: janela curta,
   * combinação improvável de ações, robustez além do pedido) numa seção "Endurecimento (para depois)" do
   * `REVIEW.md`, SEM pergunta e SEM atividade nova. É o backlog do que o revisor viu mas não quebra o objetivo
   * nem um fluxo comum: guardado com o `Risco:` que ele escreveu, para quem for endurecer depois decidir pelo
   * dano. Não entra em `achadosDoFinalAbertos` (não segura o `concluir_atividade`) — foi justamente essa fila
   * única que gerou sete atividades em cadeia numa tarde. ACRESCENTA, nunca troca (mesmo padrão de
   * `registrarPolimento`); `[]` não grava nada.
   */
  registrarEndurecimento(itens: string[]): { ok: boolean; mensagem: string; total: number } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa', total: 0 }
    const limpos = itens.map((n) => n.trim()).filter(Boolean)
    if (!limpos.length) return { ok: true, mensagem: 'nenhum endurecimento para gravar', total: 0 }
    const lista = limpos.map((n) => `- ${n}`).join('\n')
    this.apendar(a, `\n## Endurecimento (para depois) (${hojeISO()} ${horaAgora()})\n\n${lista}\n`, ARQUIVO_REVIEW)
    a.endurecimentosGuardados = (a.endurecimentosGuardados ?? 0) + limpos.length
    this.salvar(a)
    return { ok: true, mensagem: `${limpos.length} endurecimento(s) gravado(s) em ${ARQUIVO_REVIEW}`, total: limpos.length }
  }

  /**
   * Decisão do Jean (2026-10-24) — quantas atividades a cadeia "nasceu de" tem ACIMA da ativa (0 = ela não
   * nasceu de achado). Segue `origem.slug` de pasta em pasta: a pasta de uma atividade viva fica em
   * `~/atividades/<slug>` e a de uma fechada, em `~/backlog/<slug>` — a origem quase sempre já está fechada
   * quando a filha é assumida, mas o laço procura nas duas. É o número que `agruparAchadosPorNivel` usa para
   * decidir se a pergunta ao Jean traz "Parar aqui". Origem que não dá para ler ainda conta como um degrau (a
   * ativa diz que nasceu dela), e a cadeia para ali.
   */
  profundidadeDaCadeia(): number {
    const a = this.obterAtiva()
    if (!a?.origem) return 0
    return contarAncestrais(a.slug, a.origem.slug, (slug) => {
      const achada =
        this.lerEstado(join(this.raizAtividades, slug)) ?? this.lerEstado(join(this.raizBacklog, slug))
      return achada?.origem?.slug
    })
  }

  /**
   * G.25 §9 (R4d, item 7) — `true` se a atividade ATIVA já teve um review
   * FINAL gravado alguma vez (`registrarReview('final', ...)` já rodou pelo
   * menos uma vez). Usado por `revisar_mudanca` (`arquiteta.ts`) para decidir
   * se o PRÓXIMO final pode virar SÍNTESE — só faz sentido a partir do
   * SEGUNDO final da mesma atividade (o achado do ctrle2: 2 fases → final →
   * achado de doc → fase de 1 linha → final INTEIRO de novo). Mesmo
   * marcador que `registrarReview` já usa para não duplicar o bloco —
   * `false` sem atividade ativa ou sem `REVIEW.md` ainda.
   */
  temReviewFinal(): boolean {
    const a = this.obterAtiva()
    if (!a) return false
    const caminho = join(a.pasta, ARQUIVO_REVIEW)
    try {
      return existsSync(caminho) && readFileSync(caminho, 'utf8').includes(`<!-- ${MARCADOR_REVIEW_FINAL} -->`)
    } catch {
      return false
    }
  }

  /**
   * Insere `secao` (uma seção de review de FASE) imediatamente ANTES do
   * bloco marcado do review final, quando ele já existe — senão só
   * acrescenta no fim, igual a `apendar`. É o que garante a ordem do §13:
   * fases acima, final sempre por último no arquivo.
   */
  private inserirAcimaDoReviewFinal(caminho: string, secao: string): void {
    const abre = `<!-- ${MARCADOR_REVIEW_FINAL} -->`
    let atual = ''
    try {
      atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      atual = ''
    }
    mkdirSync(dirname(caminho), { recursive: true })
    const idx = atual.indexOf(abre)
    if (idx === -1) {
      appendFileSync(caminho, secao.endsWith('\n') ? secao : `${secao}\n`, 'utf8')
      return
    }
    const antes = atual.slice(0, idx).trimEnd()
    const resto = atual.slice(idx)
    writeFileSync(caminho, `${antes ? `${antes}\n\n` : ''}${secao.trim()}\n\n${resto}`, 'utf8')
  }

  /** Um review final com veredito de verdade substitui o registro do "sem veredito" (15/11, item A3): o arquivo conta o review que vale. */
  private tirarBlocoSemVeredito(caminho: string): void {
    try {
      if (!existsSync(caminho)) return
      const atual = readFileSync(caminho, 'utf8')
      const abre = `<!-- ${MARCADOR_REVIEW_FINAL_SEM_VEREDITO} -->`
      const fecha = `<!-- /${MARCADOR_REVIEW_FINAL_SEM_VEREDITO} -->`
      if (!atual.includes(abre)) return
      const semBloco = atual.replace(new RegExp(`\\n*${abre}[\\s\\S]*?${fecha}\\n*`, 'g'), '\n')
      writeFileSync(caminho, `${semBloco.trimEnd()}\n`, 'utf8')
    } catch {
      /* o registro velho fica; o review novo é gravado em seguida */
    }
  }

  /**
   * Troca (ou cria) um bloco marcado por `chave` no FIM do arquivo —
   * variante de `blocoMarcado` (abaixo) para artefato que É a fonte da
   * verdade: aquele engole erro de escrita de propósito (session.md e
   * backlog.md são conveniência); este propaga, porque um `REVIEW.md` que
   * parece gravado e não foi é pior que a ferramenta falhar na cara da
   * arquiteta.
   */
  private trocarBlocoNoFim(caminho: string, chave: string, conteudo: string): void {
    const abre = `<!-- ${chave} -->`
    const fecha = `<!-- /${chave} -->`
    let atual = ''
    try {
      atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      atual = ''
    }
    const semBloco = atual.replace(new RegExp(`\\n*${abre}[\\s\\S]*?${fecha}\\n*`, 'g'), '\n')
    mkdirSync(dirname(caminho), { recursive: true })
    writeFileSync(caminho, `${semBloco.trimEnd()}\n\n${abre}\n${conteudo}\n${fecha}\n`, 'utf8')
  }

  /** Grava o plano em fases. Estado vai para "aguardando-ok" — o gate principal (§0.3/§1). */
  /**
   * PENDENCIAS-V3 1.29 (BD, prova da P2b, 29/10): as tabelas que a instrução da fase manda consultar/escrever por SQL e cujo schema
   * ninguém leu nesta atividade (`observacoes/consultas-ao-ambiente.md`, onde toda `consultar_ambiente` fica registrada — inclusive
   * a resposta automática "Colunas de `t`"). Só em atividade com ambiente (sem banco não há o que consultar) e fora da fase de
   * documentação. Vazio = pode gravar.
   */
  /**
   * 14/11 (ponto 2 da avaliação da semana): 14 fases da semana de 09/11 nasceram de regra do legado descoberta rodando (data DD-MM-AAAA,
   * Contato obrigatório, cidade pelo nome, CADASTROCNPJ) — e a regra "fase que grava no legado cita o método que valida" só existia em texto.
   * Num projeto com kit de prova do legado na ficha, a fase que manda gravar no legado precisa citar o `arquivo:linha` do método que valida.
   */
  /**
   * 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): metade dos fatos do legado que chegaram tarde na semana de 09/11
   * eram validação de ESCRITA (data DD-MM-AAAA, PUT que exige todos os obrigatórios, IE 9, CPF inválido que só avisa) — nenhum GET as mostra,
   * só o POST/PUT de prova: 12 fatos, 23 fases e 6 rodadas de QA. Num projeto com kit de prova, o plano em que uma fase de código grava no
   * legado tem, ANTES da primeira delas, uma fase de ambiente que roda no teste o corpo que a Api vai mandar (o `escrever-api.php` do kit, sem
   * cartão) — ou a fase de código diz por que não ("sem prova de escrita: <porquê>"). Decisão de 14/11: obrigatória, com essa saída.
   */
  private provaDeEscritaFaltando(
    fases: ReadonlyArray<{ nome: string; instrucao: string; tipo?: 'ambiente'; documentacao?: boolean; so_comentario?: boolean; comoProvar?: string; repositorio?: string; depende?: number[] }>,
    ativa: Atividade | null = this.obterAtiva()
  ): string | null {
    // 16/11 (rodada 8, item D): quem escreve só na pasta da atividade não grava no legado; e a fase de que a prova de escrita DEPENDE (o kit de prova) é o que a prova usa,
    // nunca "código que grava antes da prova" (a regra pedia uma prova ANTES da fase que prepara a prova).
    const doKit = fasesDePreparoDoAmbiente(fases)
    const gravaNoLegado = (f: (typeof fases)[number], i: number): boolean =>
      f.tipo !== 'ambiente' && !f.documentacao && !f.so_comentario && !fasePoeSoNaPastaDaAtividade(f) && !doKit.has(i) && RE_GRAVA_NO_LEGADO.test(`${f.nome}\n${f.instrucao}`)
    const primeira = fases.findIndex((f, i) => gravaNoLegado(f, i))
    if (primeira < 0) return null
    try {
      if (!Object.values(lerAmbientes(this.opts.projeto.pasta)).some((amb) => !!amb.kitDeProva)) return null
    } catch {
      return null
    }
    const ehProva = (f: { nome: string; instrucao: string; tipo?: 'ambiente' }): boolean => f.tipo === 'ambiente' && RE_PROVA_DE_ESCRITA.test(`${f.nome}\n${f.instrucao}`)
    // 15/11 (avaliação de 14/11, foco 1.2): a saída "sem prova de escrita" de QUALQUER fase de código que grava (e não tem a prova antes dela) cita evidência
    // e, quando a QA relê o campo que a fase grava, só vale com evidência de escrita real ((a) ou (b)) — senão o plano pede a fase de prova do kit.
    for (const [i, f] of fases.entries()) {
      if (!gravaNoLegado(f, i)) continue
      const saida = RE_SEM_PROVA_DE_ESCRITA.exec(f.instrucao)
      if (!saida || fases.slice(0, i).some(ehProva)) continue
      const veredito = avaliarSaidaSemProvaDeEscrita(saida[1]!, {
        existeProva: (c) => this.existeProvaCitada(c, ativa),
        existeAtividade: (slug) => existsSync(join(this.raizAtividades, slug))
      })
      const campos = camposQueAQaReleDoQueAFaseGrava(f.instrucao, fases.map((x) => x.comoProvar))
      const rotulo = `a fase ${i + 1} ("${f.nome}")`
      if (!veredito.forma) {
        return (
          `${rotulo} dispensa a prova de escrita ("sem prova de escrita: …"), mas ${veredito.problema}. Suposição não vale: o legado troca valor ao salvar (a obs virou obsfiscal e a QA reprovou o C2 depois do ok). ` +
          `O porquê cita UMA de três evidências: ${FORMAS_DA_SAIDA_SEM_PROVA}. Sem nenhuma, acrescente ANTES a fase de ambiente de prova de escrita pelo kit.`
        )
      }
      if (campos.length && veredito.forma === 'c') {
        const nomes = campos.map((c) => `\`${c}\``).join(', ')
        return (
          `${rotulo} dispensa a prova de escrita pela forma (c) ("não grava coluna nova"), mas o comoProvar de um critério relê ${nomes}, que a fase grava: a QA vai conferir o valor que o legado devolve. ` +
          `Com campo relido só valem as formas (a) e (b) (uma prova que já gravou e releu o campo). Sem ela, acrescente ANTES uma fase de ambiente de prova de escrita pelo kit (\`escrever-api.php\`) para ${nomes}.`
        )
      }
    }
    if (/sem prova de escrita\s*:/i.test(fases[primeira]!.instrucao)) return null
    if (fases.slice(0, primeira).some(ehProva)) return null
    return (
      `a fase ${primeira + 1} ("${fases[primeira]!.nome}") grava no legado e o plano não prova a escrita antes dela.${dizOTrecho(`${fases[primeira]!.nome}\n${fases[primeira]!.instrucao}`, RE_GRAVA_NO_LEGADO)} Acrescente ANTES uma fase de ambiente de PROVA DE ESCRITA: ` +
      'rode no ambiente de teste, pelo kit de prova (`escrever-api.php`, sem cartão quando enviado a um subdiretório direto da pasta de prova), o corpo que a Api vai mandar, e anote o que o legado aceita e recusa ' +
      '(formato de data, obrigatórios, parâmetros, avisos); a fase de código cita o resultado. Na semana de 09/11, 12 regras de escrita do legado só apareceram na fase ou na QA (23 fases, 6 rodadas). ' +
      `Se a prova não cabe, escreva na instrução da fase de código "sem prova de escrita: <porquê>", e o porquê cita evidência: ${FORMAS_DA_SAIDA_SEM_PROVA}.`
    )
  }

  /** O caminho de prova citado existe? `provas/…` é desta atividade; `<slug>/provas/…` (ou `atividades/<slug>/provas/…`) é de outra. Nada com `..` nem absoluto. */
  private existeProvaCitada(caminho: string, ativa: Atividade | null): boolean {
    if (/\.\.|^[/\\]|^[A-Za-z]:/.test(caminho)) return false
    const candidato = caminho.startsWith('provas/') ? (ativa ? join(ativa.pasta, caminho) : '') : join(this.raizAtividades, caminho.replace(/^atividades\//, ''))
    if (!candidato) return false
    try {
      if (!existsSync(candidato)) return false
      return statSync(candidato).isDirectory() ? readdirSync(candidato).length > 0 : true
    } catch {
      return false
    }
  }

  private legadoSemMetodoCitado(f: { nome: string; instrucao: string; tipo?: 'ambiente'; documentacao?: boolean; so_comentario?: boolean }): boolean {
    if (f.tipo === 'ambiente' || f.documentacao || f.so_comentario) return false
    if (!RE_GRAVA_NO_LEGADO.test(`${f.nome}\n${f.instrucao}`) || RE_ARQUIVO_LINHA_DO_LEGADO.test(f.instrucao)) return false
    try {
      return Object.values(lerAmbientes(this.opts.projeto.pasta)).some((amb) => !!amb.kitDeProva)
    } catch {
      return false
    }
  }

  private sqlSemSchemaNaFase(a: Atividade, f: { instrucao: string; documentacao?: boolean }): string[] | null {
    if (!a.ambiente || f.documentacao) return null
    let consultas = ''
    try {
      const caminho = join(a.pasta, 'observacoes', 'consultas-ao-ambiente.md')
      if (existsSync(caminho)) consultas = readFileSync(caminho, 'utf8')
    } catch {
      consultas = ''
    }
    const faltam = tabelasSemSchemaConsultado(f.instrucao, consultas)
    return faltam.length ? faltam : null
  }

  definirFases(
    fasesDaArquiteta: Array<{ nome: string; instrucao: string; teste: string; depende?: number[]; atende?: string[] | string; repositorio?: string; documentacao?: boolean; tipo?: 'ambiente'; comoProvar?: string; padroes?: string[]; medicao?: boolean; atravessa?: boolean; migra_testes_antigos?: boolean }>,
    testeFinal: string,
    criteriosAceite: string,
    /** docs/PLANO-GATE-SPEC.md D1(b): plano sem o ok da SPEC, que vai junto no gate do plano — só com até `MAXIMO_CRITERIOS_SPEC_TRIVIAL` critérios, ou quando o tipo da atividade pede um ok só (`gateUnico`). */
    specTrivial?: boolean,
    /** O que a fase de teste roda, e por quê (ver `Atividade.escopoDeTeste`). Obrigatório em desenvolvimento. */
    escopoDeTeste?: string,
    /**
     * G.29: a decisão sobre a QA, que mora no plano (`plano.json`.qa). Ausente = não mexe no que a atividade já tem (e uma
     * atividade sem `qa` vai de `executando` direto a `revisao`, como se a QA não fosse exigida). `exigida: false` sem
     * `motivo` é recusado: sem QA o review final é o único veredito, e isso precisa estar escrito.
     */
    qa?: { exigida: boolean; motivo?: string; modelo?: string; motivoDoModelo?: string },
    /** G29 melhorias por agente, itens 11 e 12: o aviso do corte e os grupos paralelizáveis que o handler calculou; entram no PLAN.md e no `atividade.json`. */
    avisosDoCorte?: { corte?: string | null; paralelizavel?: number[][] },
    /** 16/11 (A1, D1): o que o plano declara além das fases — critérios sem prova executada e a contagem dos testes antigos. Já validado pelo handler; um plano redefinido troca os dois. */
    declaracoes?: { semProvaExecutada?: Array<{ criterio: string; porque: string }>; testesAntigos?: { quantos: number; comando: string } }
  ): {
    ok: boolean
    mensagem: string
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fases = fasesDaArquiteta.map((f) => ({ ...f, atende: normalizarAtende(f.atende) }))
    // "aguardando-ok" entra na lista porque aguardando-ok é justamente ANTES do
    // ok: travar aí impedia ela de corrigir o próprio plano depois de reler
    // (aconteceu no 1º teste ponta a ponta da 8.1b). O gate que importa é o do
    // Jean, e ele acontece em aprovar_plano.
    // G.29: `plano` é o estado em que a Arquiteta escreve o plano depois do ok da SPEC dada pela PO (`aprovarSpec`).
    if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `não dá para redefinir fases no estado "${a.estado}" — o plano já foi aprovado e a execução começou`
      }
    }
    if (qa && qa.exigida === false && !qa.motivo?.trim()) {
      return {
        ok: false,
        mensagem: 'sem QA nesta atividade (qa.exigida: false) o plano diz o motivo em qa.motivo — o review final passa a ser o único veredito, e isso fica escrito (ex.: "só código, sem tela nem API alcançável").'
      }
    }
    // docs/PLANO-GATE-SPEC.md §2.1: sem o ok do Jean na SPEC, não há plano —
    // salvo a SPEC trivial (D1(b)), que vai junto no gate do plano.
    let fundida = false
    if (a.exigeOkSpec && !a.specAprovadaEm) {
      const n = (a.criterios ?? []).length
      if (!specTrivial) {
        return {
          ok: false,
          mensagem:
            'a SPEC desta atividade ainda não tem o ok do Jean — chame aprovar_spec antes de definir_fases (o plano nasce de um entendimento que ele confirmou). ' +
            `Só uma SPEC trivial (até ${MAXIMO_CRITERIOS_SPEC_TRIVIAL} critérios e nenhuma decisão sua) pode pular, com spec_trivial: true, e aí vai junto no gate do plano.`
        }
      }
      // Investigação, verificação, documentação e desenvolvimento pequeno: SPEC e plano num ok só, qualquer
      // que seja o número de critérios (decisão do Jean, 2026-10-23). O resto continua com a régua antiga.
      if (n === 0) {
        return { ok: false, mensagem: 'spec_trivial recusado: a SPEC ainda não tem critérios numerados ("Como saber que ficou certo", C1, C2…) — registre-os antes' }
      }
      if (!gateUnico(a) && n > MAXIMO_CRITERIOS_SPEC_TRIVIAL) {
        return {
          ok: false,
          mensagem: `spec_trivial recusado: a SPEC tem ${n} critério(s) numerado(s), e numa atividade de desenvolvimento ${a.porte ?? 'sem porte'} a fusão com o gate do plano vale só de 1 a ${MAXIMO_CRITERIOS_SPEC_TRIVIAL} — chame aprovar_spec.`
        }
      }
      fundida = true
    }
    if (a.tipo === 'desenvolvimento' && !escopoDeTeste?.trim()) {
      return {
        ok: false,
        mensagem: 'atividade de desenvolvimento: diga em escopo_de_teste o que a fase de teste vai rodar, e por quê (os testes da área que muda, mais a arquitetura; a suíte inteira só se a mudança atravessa o sistema, dizendo por quê).'
      }
    }
    if (escopoDeTeste?.trim()) a.escopoDeTeste = escopoDeTeste.trim()
    if (fases.length === 0) return { ok: false, mensagem: 'o plano precisa de pelo menos uma fase' }
    // O "pronto" da atividade (defeito medido em 2026-09-08): o schema zod já
    // barra vazio e marcador, mas a recusa mora aqui de novo porque é o
    // código que roda de fato, e não só o que o schema descreve. Repetida
    // para os dois campos porque o erro de um não pode esconder o do outro.
    for (const [campo, valor] of [
      ['teste final', testeFinal],
      ['critérios de aceite', criteriosAceite]
    ] as const) {
      // `typeof` antes de `.trim()`: campo AUSENTE precisa cair na mesma
      // recusa que campo vazio, não estourar um TypeError. Quem chama nem
      // sempre passa pelo schema zod — `scripts/testar-avisos.mjs` chama o
      // handler direto, e uma ponte antiga na VPS pode mandar a chamada sem
      // os campos novos. Erro de tipo no meio de uma ferramenta MCP volta
      // para a arquiteta como stack trace, que é a pior forma de dizer "faltou
      // preencher um campo".
      const texto = typeof valor === 'string' ? valor.trim() : ''
      if (texto.length < 10 || ehMarcadorDeIndefinicao(texto)) {
        return {
          ok: false,
          mensagem: `o ${campo} da atividade não pode ficar "${texto || '(vazio)'}" — "_a definir_", "a combinar" e afins não são resposta: se você ainda não sabe dizer, o corte do trabalho não acabou, e isso é conversa para o gate, não um campo em branco`
        }
      }
    }
    const revisao = a.fases.length > 0

    // O número da fase é a posição na lista que ela mandou — e é por isso que
    // o `depende` do plano inicial pode referenciar posições: as duas coisas
    // coincidem aqui, e só aqui (em `acrescentarFases` o número já é outro).
    const total = fases.length
    for (let i = 0; i < total; i++) {
      for (const d of fases[i].depende ?? []) {
        if (d < 1 || d > total) {
          return { ok: false, mensagem: `a fase ${i + 1} depende da fase ${d}, que não existe no plano` }
        }
        if (d === i + 1) return { ok: false, mensagem: `a fase ${i + 1} não pode depender de si mesma` }
        // Dependência só aponta para TRÁS. Não é gosto: o número é a posição, e
        // depender de quem vem depois é um ciclo escrito de outro jeito.
        if (d > i + 1) {
          return {
            ok: false,
            mensagem: `a fase ${i + 1} depende da fase ${d}, que vem depois dela — dependência aponta para trás, e a ordem da lista é a ordem em que você quer que rodem`
          }
        }
      }
    }

    // G.28 §3 E5 — `atende` contra `a.criterios` (quando a SPEC já os tem).
    // Zod só valida a FORMA; a regra de verdade mora aqui, como as outras
    // travas desta classe. Crítério inexistente RECUSA (é erro de digitação
    // ou de leitura da SPEC); crítério sem fase nenhuma só AVISA, depois de
    // gravado — o plano pode ter um motivo legítimo (ex.: critério cuja
    // cobertura é o próprio teste final, não uma fase) e travar aqui
    // impediria até o Jean de decidir.
    const idsCriterios = new Set((a.criterios ?? []).map((c) => c.id))
    if (idsCriterios.size > 0) {
      for (let i = 0; i < total; i++) {
        // Fase de documentação não atende critério de produto (25/10, REIN: `acrescentar_fase` recusou a fase de documentação por
        // falta de "atende", e a Arquiteta teve de inventar um `[]`): sem o campo vale como `[]`.
        // Fase de AMBIENTE (sem executor) idem (26/10, REIN: "Pedir ao Jean os passos de .env e sudo" foi recusada por falta de
        // "atende"): pedir uma decisão ou um passo ao Jean não deixa critério de produto observável; se ela atende algum, declara.
        if (fases[i].atende === undefined && fases[i].documentacao !== true && fases[i].tipo !== 'ambiente') {
          return {
            ok: false,
            mensagem: `a fase ${i + 1} ("${fases[i].nome}") não declara "atende" — a SPEC desta atividade tem critérios numerados (${[...idsCriterios].join(', ')}); diga quais esta fase atende, ou [] para "nada" (só fase de infraestrutura, com o porquê na instrução)`
          }
        }
        for (const id of fases[i].atende ?? []) {
          const idNorm = id.toUpperCase()
          if (!idsCriterios.has(idNorm)) {
            return {
              ok: false,
              mensagem: `a fase ${i + 1} ("${fases[i].nome}") declara atender "${id}", que não é um critério desta SPEC (critérios: ${[...idsCriterios].join(', ')})`
            }
          }
        }
      }
    }

    // Fase 2 do plano multi-repo: cada fase diz em que repositório trabalha.
    const preparoDoAmbiente = fasesDePreparoDoAmbiente(fases)
    for (const [i, f] of fases.entries()) {
      // A fase de ambiente roda no servidor (ou com o Jean), não num clone: não tem repositório.
      if (f.tipo === 'ambiente') {
        if (f.repositorio) return { ok: false, mensagem: `fase ${i + 1}: fase de ambiente não tem repositório — ela roda no servidor, pelas ferramentas de ambiente, ou com o Jean` }
        if (f.documentacao) return { ok: false, mensagem: `fase ${i + 1}: fase de ambiente não é fase de documentação` }
        continue
      }
      const c = conferirRepositorioDaFase(this.opts.projeto, f.repositorio, `fase ${i + 1}`, f.documentacao === true)
      if (!c.ok) return { ok: false, mensagem: c.erro }
      // AU (1.20) e BF (1.31) também no plano: publicar, git na pasta publicada ou caminho de servidor sem `tipo: 'ambiente'` não vai ao dev.
      if (!f.documentacao && !preparoDoAmbiente.has(i) && !fasePoeSoNaPastaDaAtividade(f) && MANDA_PUBLICAR_NO_SERVIDOR.test(`${f.nome}\n${f.instrucao}`)) {
        return { ok: false, mensagem: `fase ${i + 1} ("${f.nome}") manda publicar no servidor sem tipo: 'ambiente' — o dev não tem ferramenta de ambiente. Declare tipo: 'ambiente' (o techlead a cumpre com as ferramentas de ambiente, sem executor) ou reescreva a instrução sem publicar.${dizOTrecho(`${f.nome}\n${f.instrucao}`, MANDA_PUBLICAR_NO_SERVIDOR)}` }
      }
      if (!f.documentacao && faseMexeNoServidor(`${f.nome}\n${f.instrucao}`)) {
        return { ok: false, mensagem: recusaDeFaseQueMexeNoServidor(`fase ${i + 1}`, f.nome, `${f.nome}\n${f.instrucao}`) + dizOTrecho(`${f.nome}` + String.fromCharCode(10) + `${f.instrucao}`, MEXE_NO_SERVIDOR) }
      }
      // 17/11: a forma do `Status:` que a guarda das ADRs recusaria ao dev é recusada aqui, no plano.
      const statusDaAdr = recusaDaFormaDoStatusDaAdr(`fase ${i + 1}`, f)
      if (statusDaAdr) return { ok: false, mensagem: statusDaAdr }
      const semAutor = recusaDeFaseDeAmbienteSemAutor(`fase ${i + 1}`, f, fases.slice(0, i))
      if (semAutor) return { ok: false, mensagem: semAutor }
    }
    // 14/11 (ponto 6 da avaliação da semana): a prova de escrita vem ANTES do código que grava no legado.
    const semProva = this.provaDeEscritaFaltando(fases, a)
    if (semProva) return { ok: false, mensagem: semProva }
    // PENDENCIAS-V3 1.29 (BD): fase que manda escrever SQL numa tabela cujo schema ninguém consultou nesta atividade é recusada.
    for (const [i, f] of fases.entries()) {
      if (this.legadoSemMetodoCitado(f)) return { ok: false, mensagem: recusaDeLegadoSemMetodo(`fase ${i + 1}`, f.nome) }
      const semSchema = this.sqlSemSchemaNaFase(a, f)
      if (semSchema) return { ok: false, mensagem: recusaDeSqlSemSchema(`fase ${i + 1}`, f.nome, semSchema) }
    }

    // G.29 melhorias por agente, bloco 1: o plano diz as convenções de cada fase de código (ou diz que não há).
    for (const [i, f] of fases.entries()) {
      const falta = this.padroesFaltando(a, f, i + 1)
      if (falta) return { ok: false, mensagem: falta }
    }

    a.fases = fases.map((f, i) => ({
      numero: i + 1,
      nome: f.nome,
      instrucao: f.instrucao,
      teste: f.teste,
      depende: [...new Set(f.depende ?? [])].sort((x, y) => x - y),
      estado: 'pendente',
      tentativa: 1,
      ...(f.repositorio ? { repositorio: f.repositorio } : {}),
      ...(f.documentacao ? { documentacao: true } : {}),
      ...(f.medicao ? { medicao: true } : {}),
      ...(f.tipo === 'ambiente' ? { tipo: 'ambiente' as const } : {}),
      ...(f.comoProvar?.trim() ? { comoProvar: f.comoProvar.trim() } : {}),
      ...(normalizarPadroes(f.padroes) ? { padroes: normalizarPadroes(f.padroes) } : {}),
      ...(f.atende !== undefined ? { atende: [...new Set(f.atende.map((id) => id.toUpperCase()))] } : {}),
      ...(typeof f.atravessa === 'boolean' ? { atravessa: f.atravessa } : {}),
      ...(f.migra_testes_antigos ? { migraTestesAntigos: true } : {})
    }))
    // 16/11 (A1, D1): as declarações do plano valem para ESTE plano; os critérios sem prova que o techlead declarou depois (por: 'techlead')
    // não existem ainda numa redefinição em aguardando-ok, e se existirem seguem (a decisão de teste é de fase que já rodou).
    {
      const doTechlead = (a.semProvaExecutada ?? []).filter((s) => s.por === 'techlead')
      const daArquiteta = (declaracoes?.semProvaExecutada ?? []).map((s) => ({ criterio: s.criterio.trim().toUpperCase(), porque: s.porque.trim(), por: 'arquiteta' as const }))
      const lista = [...daArquiteta, ...doTechlead]
      if (lista.length) a.semProvaExecutada = lista
      else delete a.semProvaExecutada
      if (declaracoes?.testesAntigos) a.testesAntigos = { quantos: declaracoes.testesAntigos.quantos, comando: declaracoes.testesAntigos.comando.trim() }
      else delete a.testesAntigos
    }
    a.estado = 'aguardando-ok'
    // G.29: a decisão de QA do plano. A rodada que já existe não zera (redefinir o plano em `aguardando-ok` não apaga a história).
    // qa.modelo (decisão do Jean, 28/10): o espelho no atividade.json, para a ponte e a web lerem sem abrir o plano.json.
    if (qa) a.qa = { exigida: qa.exigida, ...(qa.motivo?.trim() ? { motivo: qa.motivo.trim() } : {}), ...(qa.modelo ? { modelo: qa.modelo } : {}), ...(qa.motivoDoModelo?.trim() ? { motivoDoModelo: qa.motivoDoModelo.trim() } : {}), rodada: a.qa?.rodada ?? 0 }
    if (fundida) a.specFundida = true
    else delete a.specFundida
    // Itens 11 e 12: o aviso do corte e os grupos valem para ESTE plano; um plano redefinido troca os dois.
    if (avisosDoCorte?.corte) a.avisoDoCorte = avisosDoCorte.corte
    else delete a.avisoDoCorte
    if (avisosDoCorte?.paralelizavel?.length) a.paralelizavel = avisosDoCorte.paralelizavel
    else delete a.paralelizavel
    this.salvar(a)
    this.avisar(a)

    const checklist = this.checklist(a)
    const linhasDoCorte =
      (a.avisoDoCorte ? `\n\naviso do corte: ${a.avisoDoCorte}` : '') +
      (a.paralelizavel?.length ? `\n\nparalelizáveis (sem arquivo citado em comum): ${a.paralelizavel.map((g) => `[${g.join(',')}]`).join(', ')}` : '')
    // Vai para o PLAN.md, não para a história: o plano é o documento que o
    // Jean aprova, e aprovar ele aprova o envelope de permissão (G8 §4/§5.3).
    // 07/12: o PLAN.md fica só com o plano que vale. O plano descartado continua fazendo parte da história, mas em
    // `PLAN-anteriores.md` (o mesmo que a SPEC faz com `SPEC-anteriores.md`): acrescentado no mesmo arquivo, ele chegou a 75 KB.
    try {
      const caminho = join(a.pasta, ARQUIVO_PLANO)
      if (existsSync(caminho)) {
        const r = semOsPlanosAnteriores(readFileSync(caminho, 'utf8'))
        if (r.tirados.length) {
          appendFileSync(join(a.pasta, ARQUIVO_PLANO_ANTERIORES), `\n<!-- substituído em ${new Date().toISOString()} -->\n${r.tirados.join('\n\n')}\n`, 'utf8')
          writeFileSync(caminho, r.fica.endsWith('\n') ? r.fica : `${r.fica}\n`, 'utf8')
        }
      }
    } catch {
      // Sem conseguir reescrever, acrescenta como sempre: dois planos no arquivo é pior que perder o novo.
    }
    this.apendar(
      a,
      `\n## Plano${revisao ? ' — revisão' : ''} (${horaAgora()})\n\n${checklist}${linhasDoCorte}\n\n## Teste final\n\n${testeFinal.trim()}\n\n## Critérios de aceite\n\n${criteriosAceite.trim()}\n`,
      ARQUIVO_PLANO
    )
    // Aviso, não recusa (ver o comentário acima) — critério(s) que nenhuma
    // fase atende, gravado no retorno para a Arquiteta reler antes do gate.
    const avisoCriterios = (() => {
      if (idsCriterios.size === 0) return ''
      const atendidos = new Set(a.fases.flatMap((f) => f.atende ?? []))
      const semFase = [...idsCriterios].filter((id) => !atendidos.has(id))
      return semFase.length > 0
        ? `\n\n⚠ critério(s) sem nenhuma fase que os atenda: ${semFase.join(', ')} — releia o plano antes do gate.`
        : ''
    })()
    return {
      ok: true,
      mensagem:
        `plano${revisao ? ' revisado' : ''} com ${a.fases.length} fase(s) gravado em ${ARQUIVO_PLANO}. A atividade está em "aguardando-ok" e só sai daí por aprovar_plano.${avisoCriterios}` +
        // 05/12: o escopo da SPEC que vai junto é campo do aprovar_plano; dito aqui, ela já chega lá com ele (cada recusa regera o pedido inteiro).
        (fundida
          ? ` SPEC trivial: o gate do plano leva a SPEC junto — em aprovar_plano, ${gateUnico(a) ? 'decisoes_da_spec leva o que você decidiu sozinha na SPEC, uma decisão por item (["nada"] se nenhuma)' : 'decisoes_da_spec precisa ser "nada"'}. Passe também o escopo da SPEC em itens: dentro_da_spec (ao menos um) e fora_da_spec ([] se nada ficou de fora).`
          : '')
    }
  }

  /**
   * docs/PLANO-GATE-SPEC.md §2.2 — o que impede pedir o ok da SPEC agora, ou
   * `null`. Conferido ANTES de `aprovar_spec` acordar o Jean: pergunta que a
   * ferramenta ia recusar depois não pode chegar a ele.
   */
  impedimentoParaOkSpec(): string | null {
    const a = this.obterAtiva()
    if (!a) return 'sem atividade ativa'
    if (!a.exigeOkSpec) {
      return a.modo
        ? `esta atividade nasceu de /${a.modo}: a SPEC é do Jean e já veio aprovada — siga para definir_fases`
        : 'esta atividade é de antes do gate da SPEC e não precisa dele — siga para definir_fases'
    }
    if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
      return `estado atual é "${a.estado}" — o ok da SPEC é antes do plano aprovado`
    }
    if (a.specAprovadaEm) return `a SPEC já foi aprovada pelo Jean (${a.specAprovadaEm}) — siga para definir_fases`
    if (!(a.criterios ?? []).length) {
      return 'a SPEC ainda não tem critérios numerados ("Como saber que ficou certo", C1, C2…) — registre-os com registrar_atividade antes: sem critério, não há o que aprovar'
    }
    return null
  }

  /**
   * `procurar_consumidores` rodou (item 4 da reavaliação, 2026-10-25): anota no estado quando e com quais termos, para o gate
   * da declaração de contrato conferir que a lista de consumidores saiu de uma procura e não de memória. Devolve `false`
   * sem atividade ativa (a procura vale mesmo assim, mas não fica registrada). Guarda só as últimas 20, para o arquivo não crescer.
   */
  registrarProcuraDeConsumidores(termos: string[], origem?: string): boolean {
    const a = this.obterAtiva()
    if (!a) return false
    a.procurasDeConsumidores = [...(a.procurasDeConsumidores ?? []), { termos, em: new Date().toISOString(), ...(origem ? { origem } : {}) }].slice(-20)
    this.salvar(a)
    return true
  }

  /**
   * A declaração de contrato (já validada por `validarContrato`) vira estado e uma seção do `SPEC.md` — escrita pelo código,
   * não pelo modelo, no mesmo texto que o cartão do Jean mostra. Chamada ANTES de a pergunta ir ao Jean, para o tamanho do
   * `SPEC.md` no ok (D5) já incluir a seção. Pedir o ok de novo com a mesma declaração não duplica a seção.
   */
  gravarContratoDaSpec(contrato: ContratoDaSpec): void {
    const a = this.obterAtiva()
    if (!a) return
    const igual = a.contrato && textoDoContrato(a.contrato) === textoDoContrato(contrato)
    a.contrato = contrato
    this.salvar(a)
    if (!igual) this.apendar(a, `\n## ${TITULO_DA_SECAO_DO_CONTRATO} (${horaAgora()})\n\n${textoDoContrato(contrato)}\n`, ARQUIVO_SPEC)
  }

  /** O Jean aprovou a SPEC (`aprovar_spec`, ou o gate do plano fundido — D1(b)). Grava no `SPEC.md` e no `atividade.json`. */
  aprovarSpec(comentario: string, fundida = false, respostas: { pergunta: string; resposta: string }[] = []): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const dito = comentario.trim()
    // 06/11 (atividade teste, item 5): as respostas às perguntas do cartão e o comentário ficam ESCRITOS na SPEC, numa seção
    // própria — a decisão do Jean é parte do que foi aprovado, não um recado que só a Arquiteta leu.
    const decisoes = respostas.filter((r) => r.resposta.trim())
    const blocoDasDecisoes = decisoes.length || dito
      ? `\n### Decisões do Jean no ok\n\n${decisoes.map((r) => `- ${r.pergunta.trim()} → ${r.resposta.trim()}`).join('\n')}${decisoes.length && dito ? '\n' : ''}${dito ? `${decisoes.length ? '\n' : ''}Comentário: ${dito.replace(/\n/g, ' ')}` : ''}\n`
      : '\n_sem comentário_\n'
    this.apendar(a, `\n## SPEC aprovada pelo Jean${fundida ? ' (junto com o plano)' : ''} (${horaAgora()})\n${blocoDasDecisoes}`, ARQUIVO_SPEC)
    a.specAprovadaEm = new Date().toISOString()
    a.criteriosAprovados = assinaturaDosCriterios(a.criterios)
    a.specTamanhoNoOk = this.tamanhoDoArquivo(a, ARQUIVO_SPEC)
    delete a.specFundida
    // G.29: com PO, o ok da SPEC passa a bola — `spec → plano`, e a Arquiteta escreve o plano. Só neste caso: na fusão (o ok
    // vem junto do gate do plano, atividade em `aguardando-ok`) e sem PO a atividade segue onde estava, como sempre foi.
    const passouParaOPlano = a.comPo === true && !fundida && a.estado === 'spec'
    // `agente` NÃO é gravado aqui: ele é da ponte (`definirAgente`, a cada troca de perna). Gravá-lo em `aprovarSpec` faria
    // toda atividade que passa pelo gate cair na regra "com agente só conclui por `revisao`" antes de a ponte nova existir.
    if (passouParaOPlano) a.estado = 'plano'
    this.salvar(a)
    this.avisar(a)
    return {
      ok: true,
      mensagem: passouParaOPlano
        ? 'SPEC aprovada — registrado no SPEC.md. A atividade passou para "plano": a Arquiteta escreve o plano (definir_fases).'
        : 'SPEC aprovada — registrado no SPEC.md.'
    }
  }

  /** O Jean devolveu a SPEC: o comentário dele vai LITERAL para o `SPEC.md`, escrito pelo código e não pelo modelo. */
  devolverSpec(comentario: string, fundida = false): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const dito = comentario.trim() || '(sem comentário)'
    this.apendar(
      a,
      `\n## Devolução do Jean${fundida ? ' (SPEC e plano)' : ''} (${horaAgora()})\n\n> ${dito.replace(/\n/g, '\n> ')}\n`,
      ARQUIVO_SPEC
    )
    return { ok: true, mensagem: 'devolução registrada no SPEC.md.' }
  }

  /**
   * D5: o que entrou no `SPEC.md` DEPOIS do ok do Jean — vai no gate do plano
   * como "A SPEC mudou depois do seu ok". `''` quando nada mudou.
   */
  specDepoisDoOk(): string {
    const a = this.obterAtiva()
    if (!a?.specAprovadaEm || a.specTamanhoNoOk === undefined) return ''
    try {
      const atual = readFileSync(join(a.pasta, ARQUIVO_SPEC))
      return atual.length > a.specTamanhoNoOk ? atual.subarray(a.specTamanhoNoOk).toString('utf8').trim() : ''
    } catch {
      return ''
    }
  }

  private tamanhoDoArquivo(a: Atividade, arquivo: string): number {
    try {
      return readFileSync(join(a.pasta, arquivo)).length
    } catch {
      return 0
    }
  }

  /** O checklist como ele vai para o `PLAN.md` — na ordem de execução, que é a ordem do array. */
  private checklist(a: Atividade): string {
    const marca = (f: Fase): string => (f.estado === 'ok' ? 'x' : ' ')
    // G.28 §3 E5 — a linha `atende` só aparece quando a atividade TEM
    // critérios (`a.criterios`): atividade sem SPEC numerada não ganha uma
    // linha "atende: nada" em toda fase, que seria ruído sem informação.
    const temCriterios = (a.criterios ?? []).length > 0
    const linhaAtende = (f: Fase): string =>
      temCriterios ? `\n   - atende: ${f.atende?.length ? f.atende.join(', ') : 'nada'}` : ''
    // G.29 melhorias por agente, bloco 1: o Jean que aprova o plano lê também as convenções que cada fase promete seguir.
    const linhaDosPadroes = (f: Fase): string => (f.padroes?.length ? `\n   - padrões: ${f.padroes.join(' · ')}` : '')
    return a.fases
      .map(
        (f) =>
          `${f.numero}. [${marca(f)}] **${f.nome}**${linhaDoRepositorio(f.repositorio)}${f.documentacao ? ' · documentação' : ''}${f.so_comentario ? ' · só comentário' : ''}${f.tipo === 'ambiente' ? ' · ambiente (sem executor)' : ''}\n   - instrução: ${f.instrucao.trim()}\n   - **teste:** ${f.teste.trim()}\n   - depende de: ${f.depende?.length ? f.depende.join(', ') : '_nada, pode rodar em paralelo_'}${linhaAtende(f)}${linhaDosPadroes(f)}${f.comoProvar ? `\n   - como provar (QA): ${f.comoProvar.trim()}` : ''}`
      )
      .join('\n')
  }

  /**
   * O estado do plano numa linha por fase — o que vai para o `PLAN.md` a cada
   * fase acrescentada (2026-10-19). Antes ia o checklist COMPLETO, com a
   * instrução inteira de todas as fases, a cada acréscimo: o arquivo crescia ao
   * quadrado (129 KB e 845 linhas na atividade da versão, com 8 acréscimos).
   */
  private checklistCurto(a: Atividade): string {
    const marca = (f: Fase): string => (f.estado === 'ok' ? 'x' : f.estado === 'em-curso' ? '~' : ' ')
    return a.fases
      .map((f) => `${f.numero}. [${marca(f)}] ${f.nome}${f.repositorio ? ` · \`${f.repositorio}\`` : ''}${f.documentacao ? ' · documentação' : ''}${f.so_comentario ? ' · só comentário' : ''}${f.tipo === 'ambiente' ? ' · ambiente' : ''}`)
      .join('\n')
  }

  /**
   * G.29 melhorias por agente, bloco 1 (docs/G29-MELHORIAS-POR-AGENTE.md §2 item 2): a recusa de fase de CÓDIGO sem `padroes`.
   * Vale para atividade de desenvolvimento quando a pasta da fase tem convenções escritas (`temConvencoesEscritas`); fase de
   * ambiente, de documentação e `so_comentario` não seguem convenção de código e ficam de fora, como a fase de correção que a QA
   * abre (`origem: 'qa'`: nasce do veredito, sem a Arquiteta escrever o plano dela). `nenhum: <porquê>` é aceito e fica registrado.
   * `numero` é o que a fase terá no plano — a Arquiteta cita pelo número.
   */
  private padroesFaltando(
    a: Atividade,
    f: { nome: string; repositorio?: string; documentacao?: boolean; so_comentario?: boolean; tipo?: 'ambiente'; medicao?: boolean; origem?: string; padroes?: string[] },
    numero: number
  ): string | null {
    if (a.tipo !== 'desenvolvimento') return null
    // Avaliação de 30/10 (C2): a fase de medição não escreve código — não tem convenção a seguir.
    if (f.tipo === 'ambiente' || f.documentacao === true || f.so_comentario === true || f.medicao === true || f.origem === 'qa') return null
    if (normalizarPadroes(f.padroes)) return null
    const pasta = repositorioPorNome(this.opts.projeto, f.repositorio)?.pasta ?? this.opts.projeto.pasta
    if (!temConvencoesEscritas(pasta)) return null
    return `fase ${numero} sem padroes: diga as convenções do projeto que ela segue (CLAUDE.md, docs/.IA, ou 'como <arquivo> faz com <coisa>'), ou 'nenhum: <porquê>' (fase "${f.nome}"; o repositório dela tem convenções escritas, e é isto que o dev lê e o techlead cobra).`
  }

  /**
   * G.29 melhorias por agente, bloco 1: guarda o que a verificação mecânica do projeto mediu nesta tentativa da fase
   * (`executar_fase`, depois do dev). `null` apaga. É `julgar_fase` quem lê `nova_falha` para recusar `passou: true`.
   */
  gravarVerificacaoDaFase(numero: number, verificacao: VerificacaoDaFase | null): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    if (verificacao) fase.verificacao = verificacao
    else delete fase.verificacao
    this.salvar(a)
  }

  /** Avaliação de 30/10 (C3, executor/techlead): guarda o TESTE DA FASE que o harness rodou nesta tentativa e a marca de "não iniciou". */
  gravarTesteDaFase(numero: number, teste: { comando: string; codigo: number; ms: number; saida?: string }, semTeste: boolean, cortadoNoTeto = false): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    fase.testeDaFase = { ...teste, ...(semTeste ? { semTeste: true } : {}), ...(cortadoNoTeto ? { cortadoNoTeto: true } : {}) }
    this.salvar(a)
  }

  /** Avaliação de 30/10 (C4, PO): uma olhada na experiência (`ver_tela` ou `chamar_api`) que deu certo, na perna da PO. */
  registrarOlhadaNaExperiencia(qual: 'verTela' | 'chamarApi' | 'lerLegado'): void {
    const a = this.obterAtiva()
    if (!a) return
    const atual = a.experienciaOlhada ?? { verTela: 0, chamarApi: 0 }
    a.experienciaOlhada = { ...atual, [qual]: (atual[qual] ?? 0) + 1 }
    this.salvar(a)
  }

  /** 14/11 (ponto 6): uma leitura do legado pelo `ler_legado` (as rotas e se deu certo), para o cartão da SPEC. */
  registrarLeituraDoLegado(rotas: string[], ok: boolean): void {
    const a = this.obterAtiva()
    if (!a) return
    a.leiturasDoLegado = [...(a.leiturasDoLegado ?? []), { em: new Date().toISOString(), rotas: rotas.slice(0, 5), ok }].slice(-30)
    this.salvar(a)
  }

  /** 08/11: a suíte que a plataforma rodou no fechamento (ver `Atividade.suitesMedidas`). */
  registrarSuiteMedida(m: { repositorio: string; comando: string; codigo: number; ms: number; resumo: string; iniciadaEm?: string; vermelhos?: string[]; falharam?: number | null; repetidaPorTempoEsgotado?: string[]; semVeredito?: true; tetoMin?: number; vermelhosParciais?: string[] }): void {
    const a = this.obterAtiva()
    if (!a) return
    // `iniciadaEm` (10/11): a suíte adiantada na QA pode terminar DEPOIS de uma fase de correção que começou no meio dela — a medida
    // vale pela hora em que começou, senão cobriria um código que ela não rodou.
    const { iniciadaEm, ...resto } = m
    a.suitesMedidas = [...(a.suitesMedidas ?? []), { ...resto, resumo: m.resumo.slice(-800), em: iniciadaEm ?? new Date().toISOString() }]
    this.salvar(a)
  }

  /** Rodada 0 dos vendedores (08/11): marca a medida vermelha (pela hora) como aceita pelo Jean, com as palavras dele. */
  aceitarSuiteVermelha(em: string, resposta: string, opcoes: { jaConhecidos?: boolean } = {}): void {
    const a = this.obterAtiva()
    if (!a?.suitesMedidas) return
    a.suitesMedidas = a.suitesMedidas.map((s) => (s.em === em ? { ...s, aceitaPeloJean: resposta.slice(0, 300) } : s))
    this.salvar(a)
    // 11/11 (F4): o que o Jean aceitou fica lembrado no projeto; a próxima atividade com os MESMOS vermelhos não pergunta de novo.
    const medida = a.suitesMedidas.find((s) => s.em === em)
    if (!opcoes.jaConhecidos && medida?.vermelhos?.length) lembrarVermelhosAceitos(this.opts.home, this.opts.projeto.apelido, medida.repositorio, medida.vermelhos, a.slug, resposta)
  }

  /** 12/11: a volta à base do ambiente falhou depois do merge (ver `ambientesForaDaBase.ts`). */
  registrarAmbienteForaDaBase(ambiente: string, base: string, saida: string, tipo?: 'publicacao'): void {
    marcarAmbienteForaDaBase(this.opts.home, this.opts.projeto.apelido, {
      ambiente,
      base,
      em: new Date().toISOString(),
      atividade: this.obterAtiva()?.slug ?? '',
      saida: saida.slice(0, 400),
      ...(tipo ? { tipo } : {})
    })
  }

  /** 12/11: o ambiente voltou para a base (a volta deu certo): sai da lista. */
  registrarAmbienteNaBase(ambiente: string): void {
    limparAmbienteForaDaBase(this.opts.home, this.opts.projeto.apelido, ambiente)
  }

  /** 12/11: os ambientes deste projeto que estão fora da base agora. */
  ambientesForaDaBase(): AmbienteForaDaBase[] {
    return ambientesForaDaBase(this.opts.home, this.opts.projeto.apelido)
  }

  /** 11/11 (F4): os testes que o Jean já aceitou vermelhos neste projeto, no repositório dado. */
  vermelhosJaAceitos(repositorio: string): Set<string> {
    return vermelhosAceitos(this.opts.home, this.opts.projeto.apelido, repositorio)
  }

  /** O Jean recusou o cartão de merge (ver `Atividade.mergeRecusadoEm`). */
  registrarMergeRecusado(): void {
    const a = this.obterAtiva()
    if (!a) return
    a.mergeRecusadoEm = new Date().toISOString()
    this.salvar(a)
  }

  /** 16/11 (B4): grava de onde veio o "sem merge" (ver `Atividade.semMergePedidoPeloJean`). */
  registrarSemMergePedidoPeloJean(origem: string, texto: string): void {
    const a = this.obterAtiva()
    if (!a) return
    a.semMergePedidoPeloJean = { origem, texto: texto.slice(0, 600), em: new Date().toISOString() }
    this.salvar(a)
  }

  /** 16/11 (B3): a correção única da devolução do cartão de merge foi usada (ver `Atividade.correcaoDaDevolucaoDoMerge`). */
  registrarCorrecaoDaDevolucaoDoMerge(origem: 'chat' | 'jean', pontos: string, fases: number[]): void {
    const a = this.obterAtiva()
    if (!a) return
    a.correcaoDaDevolucaoDoMerge = { em: new Date().toISOString(), origem, pontos: pontos.slice(0, 1500), fases }
    this.salvar(a)
  }

  /** 20/11 (rodada 13): a correção única da suíte vermelha foi usada (ver `Atividade.correcaoDaSuiteVermelha`). */
  registrarCorrecaoDaSuiteVermelha(repositorio: string, medidaEm: string, fases: number[]): void {
    const a = this.obterAtiva()
    if (!a) return
    a.correcaoDaSuiteVermelha = { em: new Date().toISOString(), fases, repositorio, medidaEm }
    this.salvar(a)
  }

  /** 20/11 (rodada 13): o vermelho da suíte esperada pelo `acrescentar_fase` foi mostrado (ver `Atividade.suiteVermelhaMostradaNaCorrecao`). */
  registrarSuiteVermelhaMostradaNaCorrecao(repositorio: string, medidaEm: string): void {
    const a = this.obterAtiva()
    if (!a) return
    a.suiteVermelhaMostradaNaCorrecao = [...(a.suiteVermelhaMostradaNaCorrecao ?? []), { repositorio, medidaEm, em: new Date().toISOString() }]
    this.salvar(a)
  }

  /** O aviso de contrato novo sem base da verdade já foi dado (ver `Atividade.contratoSemDocumentoAvisadoEm`): ele vale uma vez. */
  registrarAvisoDeContratoSemDocumento(): void {
    const a = this.obterAtiva()
    if (!a) return
    a.contratoSemDocumentoAvisadoEm = new Date().toISOString()
    this.salvar(a)
  }

  /** Avaliação de 30/10 (C1, revisor): a linha "Suíte: …" do veredito do review final (ver `Atividade.suiteDoReview`). */
  registrarSuiteDoReview(suite: { estado: 'rodada' | 'nao-rodada' | 'nao-declarada'; texto: string }, opcoes: { emParaleloPelaPlataforma?: boolean } = {}): void {
    const a = this.obterAtiva()
    if (!a) return
    a.suiteDoReview = { estado: suite.estado, texto: suite.texto.slice(0, 300), em: new Date().toISOString(), ...(opcoes.emParaleloPelaPlataforma ? { emParaleloPelaPlataforma: true } : {}) }
    this.salvar(a)
  }

  /**
   * Regra do teste (28/10): grava o teste que o techlead decidiu para a fase (`decidir_teste`). Só fase pendente — fase ok não se
   * redecide, e fase em curso já levou o comando ao dev. Decidir de novo substitui (a tentativa seguinte pode mudar o caso). O
   * `plano.json` é gravado por quem chama (`ferramentas-techlead.ts`): o serviço só conhece o `atividade.json`.
   */
  gravarTesteDecidido(numero: number, decidido: Omit<TesteDecidido, 'em' | 'tentativa'>, opcoes?: { soNomes?: boolean }): { ok: boolean; mensagem: string; fase?: Fase } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero} (a atividade tem ${a.fases.length})` }
    if (fase.estado === 'ok') return { ok: false, mensagem: `a fase ${numero} ("${fase.nome}") já está concluída — não há teste a decidir` }
    // 11/11 (7.4 da REIN): o dev PAROU em dúvida justamente por causa do teste decidido ("escreva SÓ este caso" contra um plano de
    // 11 casos) e a recusa daqui mandou a correção para a triagem. Parado em dúvida, o dev não está rodando: a decisão nova vale
    // para a volta seguinte (`resposta_ao_dev`), que já leva o pacote com o teste de novo.
    const paradoEmDuvida = fase.estado === 'em-curso' && ehDuvidaDoDev(fase.impasse)
    // 15/11 (avaliação de 14/11, 4.3): corrigir SÓ os nomes dos casos (`so_nomes`) vale também com a fase em curso ou em julgamento: o dev
    // já escreveu e o nome decidido não bate com o do arquivo; reprovar a fase certa só para trocar o nome custou 1m32 na atividade 2.
    if (fase.estado === 'em-curso' && !paradoEmDuvida && !opcoes?.soNomes) return { ok: false, mensagem: `a fase ${numero} ("${fase.nome}") está em curso (tentativa ${fase.tentativa}): o dev já recebeu o comando; decida o teste da próxima tentativa depois de julgar esta` }
    fase.testeDecidido = { ...decidido, em: new Date().toISOString(), tentativa: fase.tentativa }
    this.salvar(a)
    return { ok: true, mensagem: `teste da fase ${numero} decidido: ${decidido.arquivo} · ${decidido.caso} (${decidido.situacao})`, fase }
  }

  /**
   * 16/11 (A2): o techlead declara que a fase toca arquivo de servidor e a validação não pode ser EXECUTADA aqui (`sem_prova_executada` do
   * `decidir_teste`). Entra na MESMA lista da Arquiteta (o cartão de merge a mostra); decidir de novo a mesma fase troca a entrada dela.
   */
  registrarSemProvaExecutadaDoTechlead(numero: number, criterio: string, porque: string, porArquivo?: ReadonlyArray<{ arquivo: string; criterio: string }>): { ok: boolean } {
    const a = this.obterAtiva()
    if (!a) return { ok: false }
    const lista = (a.semProvaExecutada ?? []).filter((s) => !(s.por === 'techlead' && s.fase === numero))
    // 17/11: uma entrada por arquivo de servidor (com `arquivo`), para o bloco dizer "arquivo X (fase N)"; sem arquivo conhecido, a entrada de sempre.
    const alvos = (porArquivo ?? []).filter((x) => x.arquivo.trim())
    if (alvos.length) for (const x of alvos) lista.push({ criterio: x.criterio.trim(), porque: porque.trim(), por: 'techlead', fase: numero, arquivo: x.arquivo.trim() })
    else lista.push({ criterio: criterio.trim(), porque: porque.trim(), por: 'techlead', fase: numero })
    a.semProvaExecutada = lista
    this.salvar(a)
    return { ok: true }
  }

  /** 16/11 (A2): decidir de novo a fase com uma validação que executa tira a declaração anterior dela. */
  limparSemProvaExecutadaDoTechlead(numero: number): void {
    const a = this.obterAtiva()
    if (!a?.semProvaExecutada?.some((s) => s.por === 'techlead' && s.fase === numero)) return
    const lista = a.semProvaExecutada.filter((s) => !(s.por === 'techlead' && s.fase === numero))
    if (lista.length) a.semProvaExecutada = lista
    else delete a.semProvaExecutada
    this.salvar(a)
  }

  /**
   * 15/11 (1.4): o caso decidido que o dev escreveu em OUTRO arquivo de teste do mesmo diff — o registro passa a apontar o arquivo onde ele está.
   * O caso principal troca o `arquivo` (e os `outros` sem arquivo próprio ficam no antigo, explícitos); um de `outros` troca o dele; o `comando`
   * dado à mão troca o caminho velho pelo novo. Devolve o teste corrigido (o `plano.json` é de quem chama), ou null sem o que corrigir.
   */
  corrigirArquivoDosCasosDecididos(numero: number, movidos: readonly { caso: string; de: string; para: string }[]): TesteDecidido | null {
    const a = this.obterAtiva()
    const fase = a?.fases.find((f) => f.numero === numero)
    const dec = fase?.testeDecidido
    if (!a || !fase || !dec || !movidos.length) return null
    const antigo = dec.arquivo
    let novo: TesteDecidido = { ...dec, ...(dec.outros ? { outros: dec.outros.map((o) => ({ ...o })) } : {}) }
    for (const m of movidos) {
      if (novo.caso.trim() === m.caso) {
        const sobra = novo.outros?.some((o) => !o.arquivo || o.arquivo === antigo)
        novo = { ...novo, arquivo: m.para, ...(novo.outros && sobra ? { outros: novo.outros.map((o) => (o.arquivo ? o : { ...o, arquivo: antigo })) } : {}) }
      } else {
        const o = novo.outros?.find((x) => x.caso.trim() === m.caso)
        if (o) o.arquivo = m.para
      }
    }
    if (novo.comando?.trim() && novo.arquivo !== antigo) novo.comando = novo.comando.split(antigo).join(novo.arquivo)
    fase.testeDecidido = novo
    this.salvar(a)
    this.apendar(a, `\n_Fase ${numero}: teste decidido corrigido — ${movidos.map((m) => `"${m.caso}" está em \`${m.para}\`, não em \`${m.de}\``).join('; ')} (${horaAgora()})._\n`)
    return novo
  }

  /**
   * Item 12: grava os grupos paralelizáveis RECALCULADOS depois de um `acrescentar_fase` (as fases novas entram na conta). `[]` apaga.
   * Só o `atividade.json`; quem chama leva o `plano.json` junto (`acrescentarAoPlanoJson`). Uma linha no PLAN.md quando os grupos mudam.
   */
  gravarParalelizavel(grupos: number[][]): void {
    const a = this.obterAtiva()
    if (!a) return
    const antes = JSON.stringify(a.paralelizavel ?? [])
    if (JSON.stringify(grupos) === antes) return
    if (grupos.length) a.paralelizavel = grupos
    else delete a.paralelizavel
    this.salvar(a)
    if (grupos.length) this.apendar(a, `\nparalelizáveis (depois do acréscimo; sem arquivo citado em comum): ${grupos.map((g) => `[${g.join(',')}]`).join(', ')}\n`, ARQUIVO_PLANO)
  }

  /** Uma fase que já rodou (passou, está rodando, ou falhou e deixou evidência) — o que não pode ser mexido. */
  private jaRodou(f: Fase): boolean {
    return f.estado !== 'pendente' || f.tentativa > 1 || !!f.evidencia
  }

  /**
   * ACRESCENTA fase(s) a um plano já aprovado, sem tocar no que passou
   * (etapa 8.5, docs/G8-MIKOSHI-SERVIDOR.md §6.4).
   *
   * **Por que é um método/ferramenta separado do `definir_fases`, e não um
   * parâmetro dele.** As duas semânticas são opostas: `definirFases` recebe o
   * plano INTEIRO e substitui; aqui a entrada é só o que é novo. Fundi-las
   * significaria que a mesma chamada às vezes substitui e às vezes acrescenta,
   * e o que decidiria seria o estado da atividade — ou seja, o modelo teria de
   * mandar o array completo no momento certo para não apagar nada. É
   * exatamente a classe de acidente que as travas desta classe existem para
   * tornar impossível (G7.6 §0.1: "o rigor mora nas travas, não na esperança
   * de o modelo se comportar"). Separadas, NENHUMA entrada possível de
   * `acrescentar_fase` apaga uma fase concluída, e `definir_fases` continua
   * recusando depois da aprovação. O erro fica inalcançável em vez de
   * improvável.
   *
   * O que ela protege, em concreto:
   * - número nunca é reatribuído (ver `Fase.numero`);
   * - a fase nova não pode ser posta ANTES de nada que já rodou — senão a
   *   ordem passaria a contar uma história que não aconteceu.
   *
   * **O CHECKPOINT DE REPLANEJAMENTO** (2026-09-05, item 3 de
   * docs/PONTOS-FRACOS-ARQUITETA.md). A deriva medida pelo `deriva()` não é
   * acidente de um caso: na última suíte completa, **7 de 9 casos**
   * acrescentaram fase depois do gate, e a baseline da régua complexa fechou com
   * **8 fases aprovadas e 15 executadas** — sete nasceram depois. O gate é o
   * único ponto onde o Jean decide, e nesse ritmo ele decide sobre um plano que
   * descreve metade do trabalho.
   *
   * A pesquisa (Wire, *agent drift*, arXiv 2602.16844) diz por que isso passa
   * despercebido de dentro: *"agentes sem checkpoints explícitos de
   * replanejamento seguem um plano errado com confiança, porque cada passo é
   * individualmente válido segundo o plano"*. Cada `acrescentar_fase` daqueles
   * era defensável sozinha — o item 4 do contrato manda acrescentar quando o
   * teste revela trabalho, e manda bem. O que ninguém fazia era somar.
   *
   * E a recomendação dela **não é mais um gate**: *"trate o plano como estado
   * mutável que precisa ser reavaliado em checkpoints (…) sistemas mais robustos
   * separam o plano do log de execução e o revisam por agenda, o que torna o
   * decaimento do plano visível em vez de silencioso"*. A direção do campo é
   * controle contínuo, não aprovação cerimonial — e o Jean já disse que não quer
   * fadiga de aprovação.
   *
   * **MUDANÇA (decisão do Jean, 2026-10-25): o plano estourado PARA E PERGUNTA.**
   * A primeira versão deste checkpoint era "dela com ela mesma" — a Arquiteta
   * preenchia uma `revisao` e seguia. Na atividade de US$ 107 a releitura
   * apareceu 8 vezes e as 8 foram autoaprovadas ("o objetivo continua o mesmo"):
   * uma trava que quem é travado destrava sozinho não trava. Agora, na PRIMEIRA vez
   * que as fases acrescentadas passam do limite (começa nas fases aprovadas), esta
   * função NÃO acrescenta: devolve a instrução de fazer UMA `perguntar_ao_jean` com
   * o texto fixo (`perguntaDoCheckpointDeFases`) e as três opções. A resposta é
   * lida por código (`registrarRespostaDoCheckpointDeFases`): "Continuar" sobe o
   * limite em mais tantas fases quantas o plano tinha e o `acrescentar_fase`
   * volta a aceitar; ao estourar de novo, pergunta de novo. "Parar aqui" e
   * "Replanejar" fecham a porta. Fase de documentação e `so_comentario` não
   * contam — elas só existem depois do review final, e recusá-las deixaria o
   * achado do review sem como ser corrigido.
   */
  acrescentarFases(
    fasesDaArquiteta: Array<{ nome: string; instrucao: string; teste: string; depende?: number[]; atende?: string[] | string; repositorio?: string; documentacao?: boolean; so_comentario?: boolean; tipo?: 'ambiente'; medicao?: boolean; origem?: 'plano' | 'qa' | 'review' | 'triagem' | 'techlead'; comoProvar?: string; padroes?: string[] }>,
    motivo: string,
    depoisDa?: number
  ): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fases = fasesDaArquiteta.map((f) => ({ ...f, atende: normalizarAtende(f.atende) }))
    // Um estado só, e o MESMO que o `podeExecutarFase` exige. Era essa
    // diferença — aceitar aqui o que lá é recusado — que fechava a saída (ver
    // `EstadoAtividade`): acrescentar uma fase que nunca poderia rodar deixa a
    // atividade sem como avançar e sem como fechar.
    //
    // G.29: `qa`, `revisao` e `aguardando-merge` também aceitam — mas só porque a própria chamada devolve a atividade a
    // `executando` (abaixo), que é onde `podeExecutarFase` deixa a fase rodar. A regra acima continua inteira: nunca se
    // grava uma fase que não poderia rodar. Cada estado só aceita a origem que faz sentido nele: a QA devolve por critério
    // falhado (`qa`), a Arquiteta do fechamento por achado do review final (`review`, e é o padrão aqui). `triagem` é
    // `executando` (o techlead segue com a bola depois de `fecharTriagem`), e `plano` não acrescenta — nasce em `definirFases`.
    const veioDeFora = a.estado === 'qa' || a.estado === 'revisao' || a.estado === 'aguardando-merge'
    if (a.estado !== 'executando' && !veioDeFora) {
      return {
        ok: false,
        mensagem: `acrescentar_fase é para plano JÁ APROVADO — no estado "${a.estado}" o plano ainda está sendo escrito, use definir_fases`
      }
    }
    if (veioDeFora) {
      const permitida = a.estado === 'qa' ? 'qa' : 'review'
      const errada = fasesDaArquiteta.find((f) => (f.origem ?? permitida) !== permitida)
      if (errada) {
        return {
          ok: false,
          mensagem: `no estado "${a.estado}" a fase acrescentada só pode ter origem "${permitida}" (veio "${errada.origem}") — ${a.estado === 'qa' ? 'quem devolve da QA é o veredito reprovado (entregar_veredito_qa), critério por critério' : 'é a correção que o review final pediu; mudança de escopo é triagem, com o techlead'}${a.estado === 'qa' || a.primeiroReviewFinalEm ? '' : ' (a fase aceita aqui, antes do review final rodar, fica marcada como anterior ao review e não gasta a rodada de correção dele)'}`
        }
      }
      for (const f of fases) f.origem = permitida
    }
    if (fases.length === 0) return { ok: false, mensagem: 'nada para acrescentar' }

    for (const [i, f] of fases.entries()) {
      const c = conferirRepositorioDaFase(this.opts.projeto, f.repositorio, `fase acrescentada ${i + 1}`, f.documentacao === true)
      if (!c.ok) return { ok: false, mensagem: c.erro }
      // PENDENCIAS-V3 1.20 (AU): fase de publicação sem `tipo: 'ambiente'` não vai ao dev (ver `MANDA_PUBLICAR_NO_SERVIDOR`).
      if (!f.tipo && !f.documentacao && !f.so_comentario && !fasePoeSoNaPastaDaAtividade(f) && MANDA_PUBLICAR_NO_SERVIDOR.test(`${f.nome}\n${f.instrucao}`)) {
        return {
          ok: false,
          mensagem: `fase acrescentada ${i + 1} ("${f.nome}") manda publicar no servidor sem tipo: 'ambiente' — o dev não tem ferramenta de ambiente (a fase 20 da P2b perdeu uma tentativa assim). Declare tipo: 'ambiente' (o techlead a cumpre com enviar_ao_ambiente/executar_no_ambiente, sem executor) ou reescreva a instrução sem publicar.${dizOTrecho(`${f.nome}\n${f.instrucao}`, MANDA_PUBLICAR_NO_SERVIDOR)}`
        }
      }
      // BF (1.31): git na pasta publicada ou caminho de servidor na instrução → também é fase de ambiente (a fase 9 de 30/10).
      if (!f.tipo && !f.documentacao && !f.so_comentario && faseMexeNoServidor(`${f.nome}\n${f.instrucao}`)) {
        return { ok: false, mensagem: recusaDeFaseQueMexeNoServidor(`fase acrescentada ${i + 1}`, f.nome, `${f.nome}\n${f.instrucao}`) + dizOTrecho(`${f.nome}` + String.fromCharCode(10) + `${f.instrucao}`, MEXE_NO_SERVIDOR) }
      }
      const statusDaAdr = recusaDaFormaDoStatusDaAdr(`fase acrescentada ${i + 1}`, f)
      if (statusDaAdr) return { ok: false, mensagem: statusDaAdr }
      const semAutor = recusaDeFaseDeAmbienteSemAutor(`fase acrescentada ${i + 1}`, f, [...a.fases, ...fases.slice(0, i)])
      if (semAutor) return { ok: false, mensagem: semAutor }
      // PENDENCIAS-V3 1.29 (BD): o mesmo que em `definirFases` — SQL em tabela sem schema consultado não vira fase.
      if (this.legadoSemMetodoCitado(f)) return { ok: false, mensagem: recusaDeLegadoSemMetodo(`fase acrescentada ${i + 1}`, f.nome) }
      const semSchema = this.sqlSemSchemaNaFase(a, f)
      if (semSchema) return { ok: false, mensagem: recusaDeSqlSemSchema(`fase acrescentada ${i + 1}`, f.nome, semSchema) }
      // Avaliação de 30/10 (C2): a fase de medição é de executor (roda comandos) e só isso — nada de ambiente, documento ou comentário
      // junto, e o `teste` precisa trazer o comando entre crases: é ele que o harness roda e que vale como a medida.
      if (f.medicao) {
        if (f.tipo === 'ambiente' || f.documentacao || f.so_comentario) return { ok: false, mensagem: `fase acrescentada ${i + 1}: fase de medição (medicao: true) é só de executor rodando comandos — não combina com tipo ambiente, documentacao nem so_comentario` }
        if (!/`[^`\n]{2,}`/.test(f.teste)) return { ok: false, mensagem: `fase acrescentada ${i + 1} ("${f.nome}"): fase de medição precisa do comando ENTRE CRASES no campo "teste" (ex.: \`php artisan test\`) — é esse comando que o harness roda e grava como a medida` }
      }
      if (f.so_comentario) {
        // A conferência de "só comentário" é feita no git do repositório da fase: sem git (ambiente, pasta-raiz) ou
        // misturada com documentação (que tem regra própria) ela não teria o que medir.
        if (f.tipo === 'ambiente') return { ok: false, mensagem: `fase acrescentada ${i + 1}: fase de ambiente não é fase de só-comentário (ela não muda arquivo nenhum)` }
        if (f.documentacao) return { ok: false, mensagem: `fase acrescentada ${i + 1}: escolha "documentacao" ou "so_comentario" — as duas têm regra própria` }
        if (f.repositorio === RAIZ_DO_PROJETO) return { ok: false, mensagem: `fase acrescentada ${i + 1}: a pasta-raiz do projeto não tem git — "so_comentario" não tem como ser conferida ali` }
      }
    }

    // Onde entra. Sem `depoisDa`, entra no fim — o caso comum: o teste da fase
    // N revelou trabalho que serve ao mesmo objetivo e vem depois.
    let corte = a.fases.length
    if (depoisDa !== undefined) {
      const i = a.fases.findIndex((f) => f.numero === depoisDa)
      if (i === -1) return { ok: false, mensagem: `não existe a fase ${depoisDa}` }
      corte = i + 1
      const rodou = a.fases.slice(corte).find((f) => this.jaRodou(f))
      if (rodou) {
        return {
          ok: false,
          mensagem: `não dá para entrar depois da fase ${depoisDa}: a fase ${rodou.numero} ("${rodou.nome}") vem adiante e já rodou — a fase nova só pode entrar depois de tudo que já foi executado`
        }
      }
    }

    let proximo = a.fases.reduce((max, f) => Math.max(max, f.numero), 0)
    // O `depende` aqui referencia numeros de fases que JA existem — ao
    // contrario do plano inicial, onde numero e posicao coincidem — OU fases criadas por esta mesma chamada: os números
    // novos saem de `proximo`, na ordem da lista (ver `novas`), então a Arquiteta sabe de antemão qual será o da primeira
    // (26/10: "depende da fase 14, que nao existe" quando a 14 era a primeira desta chamada, e ela teve de acrescentar uma
    // fase por vez). Só vale depender de uma fase nova que vem ANTES na lista: nem a própria nem uma posterior, que seria ciclo.
    const numerosExistentes = new Set(a.fases.map((f) => f.numero))
    const primeiroNovo = proximo + 1
    for (const [i, f] of fases.entries()) {
      const numeroDela = primeiroNovo + i
      for (const d of f.depende ?? []) {
        if (numerosExistentes.has(d) || (d >= primeiroNovo && d < numeroDela)) continue
        const validos = [...numerosExistentes, ...Array.from({ length: i }, (_, k) => primeiroNovo + k)].sort((x, y) => x - y)
        const porque =
          d === numeroDela
            ? 'que é ela mesma'
            : d > numeroDela && d < primeiroNovo + fases.length
              ? 'que esta chamada cria DEPOIS dela (só vale depender de fase que vem antes na lista)'
              : 'que não existe neste plano'
        return {
          ok: false,
          mensagem: `a fase nova ${numeroDela} ("${f.nome}") depende da fase ${d}, ${porque}. Números válidos para ela: ${faixasDeNumeros(validos)}${i > 0 ? ` (${i === 1 ? primeiroNovo : `${primeiroNovo}–${primeiroNovo + i - 1}`} ${i === 1 ? 'é a fase anterior' : 'são as fases anteriores'} desta chamada)` : ''}`
        }
      }
    }

    // G.29 melhorias por agente, bloco 1: mesma regra de `definirFases` — fase de código com convenções escritas no repositório
    // diz os `padroes` (ou `nenhum: <porquê>`). O número citado é o que a fase terá (as novas saem de `primeiroNovo`, na ordem).
    for (const [i, f] of fases.entries()) {
      const falta = this.padroesFaltando(a, f, primeiroNovo + i)
      if (falta) return { ok: false, mensagem: falta }
    }

    // G.28 §3 E5 — mesma trava de `definirFases`: crítério inexistente
    // recusa, fase sem `atende` recusa quando a atividade TEM critérios,
    // crítério sem fase nenhuma só avisa (depois, no retorno).
    const idsCriterios = new Set((a.criterios ?? []).map((c) => c.id))
    if (idsCriterios.size > 0) {
      for (const f of fases) {
        // Fase de documentação e fase `so_comentario` não atendem critério de produto (25/10, REIN: o `acrescentar_fase` da fase de
        // documentação foi recusado por falta de "atende" porque a SPEC tinha critérios): sem o campo vale como `[]`.
        // Fase de ambiente idem (26/10, REIN): ver `definirFases`.
        // Avaliação de 30/10 (C2): fase de medição não atende critério de produto (ela só mede) — sem o campo vale como `[]`.
        if (f.atende === undefined && f.documentacao !== true && f.so_comentario !== true && f.tipo !== 'ambiente' && f.medicao !== true) {
          return {
            ok: false,
            mensagem: `a fase "${f.nome}" não declara "atende" — a SPEC desta atividade tem critérios numerados (${[...idsCriterios].join(', ')}); diga quais esta fase atende, ou [] para "nada" (só fase de infraestrutura, com o porquê na instrução)`
          }
        }
        for (const id of f.atende ?? []) {
          const idNorm = id.toUpperCase()
          if (!idsCriterios.has(idNorm)) {
            return {
              ok: false,
              mensagem: `a fase "${f.nome}" declara atender "${id}", que não é um critério desta SPEC (critérios: ${[...idsCriterios].join(', ')})`
            }
          }
        }
      }
    }

    // O checkpoint (ver o cabeçalho), DEPOIS das outras travas: não vale incomodar o Jean por um acréscimo que
    // seria recusado por outro motivo. A conta usa a marca `acrescentadaEm`, a única que distingue a fase do plano
    // aprovado da que nasceu depois, e inclui as fases que ESTA chamada criaria: a decisão é antes de o plano crescer.
    const contaNoLimite = contaNoCheckpoint
    const aprovadas = a.fases.filter((f) => !f.acrescentadaEm).length
    const jaAcrescentadas = a.fases.filter((f) => f.acrescentadaEm && contaNoLimite(f)).length
    // (G.29) `contaNoCheckpoint` tira também a fase de correção que a QA abriu: ela cumpre critério que a SPEC já prometeu,
    // e a decisão 4 do Jean (27/10) é que isso nasce SEM gate — o teto dela é de duas rodadas de QA, não o checkpoint.
    const precisa = jaAcrescentadas + fases.filter(contaNoLimite).length
    const limite = a.checkpointFases?.limite ?? aprovadas
    if (precisa > jaAcrescentadas && precisa > limite) {
      const decisao = a.checkpointFases?.decisao
      if (decisao) return { ok: false, mensagem: mensagemDaDecisaoDoCheckpoint(decisao) }
      a.checkpointFases = { ...a.checkpointFases, limite, pendente: { aprovadas, acrescentadas: jaAcrescentadas, precisa, em: new Date().toISOString() } }
      this.salvar(a)
      return { ok: false, mensagem: instrucaoDoCheckpointDeFases(aprovadas, jaAcrescentadas) }
    }

    const agoraIso = new Date().toISOString()
    const novas: Fase[] = fases.map((f) => ({
      numero: ++proximo,
      nome: f.nome,
      instrucao: f.instrucao,
      teste: f.teste,
      depende: [...new Set(f.depende ?? [])].sort((x, y) => x - y),
      estado: 'pendente',
      tentativa: 1,
      // A marca da deriva. Só quem passa por aqui a recebe — `definirFases`
      // (o plano que o Jean aprovou) nunca a escreve.
      acrescentadaEm: agoraIso,
      ...(f.repositorio ? { repositorio: f.repositorio } : {}),
      ...(f.documentacao ? { documentacao: true } : {}),
      ...(f.so_comentario ? { so_comentario: true } : {}),
      ...(f.tipo === 'ambiente' ? { tipo: 'ambiente' as const } : {}),
      ...(f.medicao ? { medicao: true } : {}),
      // G.29: de onde a fase veio (a web mostra a etiqueta QA/REVIEW/TRIAGEM). Só grava quando quem chama disse — a fase do
      // fluxo antigo continua sem o campo, e "ausente" segue sendo "fase original".
      ...(f.origem ? { origem: f.origem } : {}),
      // 17/11: fase de review acrescentada antes de o review final rodar — não gasta a rodada de correção (ver o campo).
      ...(f.origem === 'review' && !a.primeiroReviewFinalEm ? { anteriorAoReview: true } : {}),
      ...(f.comoProvar?.trim() ? { comoProvar: f.comoProvar.trim() } : {}),
      ...(normalizarPadroes(f.padroes) ? { padroes: normalizarPadroes(f.padroes) } : {}),
      ...(f.atende !== undefined ? { atende: [...new Set(f.atende.map((id) => id.toUpperCase()))] } : {})
    }))
    // Para desfazer na memória se o acréscimo fechar um ciclo (abaixo): a lista e o "depende" de cada fase de antes.
    const fasesAntes = a.fases
    const dependeAntes = new Map(a.fases.map((f) => [f.numero, f.depende]))
    a.fases = [...a.fases.slice(0, corte), ...novas, ...a.fases.slice(corte)]
    // BN (AVALIACAO-FECHAMENTO-REIN, 30/10): fase de código nova vira dependência de toda fase de ambiente que ainda não rodou.
    // O techlead propôs "a 8 e a 6 podem rodar juntas" — a publicação levaria o código sem a correção do review, que é o build
    // velho na QA das três atividades anteriores. Publicar é sempre depois do último código.
    // Avaliação de 30/10 (C1/C2): a fase de MEDIÇÃO também adia a publicação — ela existe para provar a suíte que o review não rodou,
    // e publicar antes dela seria publicar sem a prova.
    const novasDeCodigo = novas.filter((f) => f.tipo !== 'ambiente' && !f.documentacao).map((f) => f.numero)
    const publicacoesAdiadas: number[] = []
    // 02/11 (REIN, B1): a fase nova de medição dependia da 4 (a publicação), e a regra acima pôs a 4 dependendo da nova — um ciclo
    // em que nenhuma das duas podia rodar (triagem, fase duplicada). A publicação vem sempre depois do código: a dependência da fase
    // nova numa publicação pendente cai aqui, e o retorno diz.
    const publicacoesPendentes = new Set(a.fases.filter((f) => f.tipo === 'ambiente' && !novas.includes(f) && f.estado !== 'ok' && !this.jaRodou(f)).map((f) => f.numero))
    const dependenciasTiradas: string[] = []
    for (const f of novas) {
      if (!novasDeCodigo.includes(f.numero)) continue
      const tiradas = (f.depende ?? []).filter((d) => publicacoesPendentes.has(d))
      if (!tiradas.length) continue
      f.depende = (f.depende ?? []).filter((d) => !publicacoesPendentes.has(d))
      dependenciasTiradas.push(`a fase ${f.numero} não depende mais da ${tiradas.join(', ')} (publicação pendente, que passa a depender dela)`)
    }
    if (novasDeCodigo.length) {
      for (const f of a.fases) {
        if (f.tipo !== 'ambiente' || novas.includes(f) || f.estado === 'ok' || this.jaRodou(f)) continue
        f.depende = [...new Set([...(f.depende ?? []), ...novasDeCodigo])].sort((x, y) => x - y)
        publicacoesAdiadas.push(f.numero)
      }
    }
    // Qualquer outro ciclo (fase nova e existente pendentes esperando uma pela outra) é recusado ANTES de gravar: o plano
    // não pode ficar sem fase que rode.
    const ciclo = cicloDeDependencias(a.fases)
    if (ciclo) {
      a.fases = fasesAntes
      for (const f of a.fases) f.depende = dependeAntes.get(f.numero) ?? []
      return { ok: false, mensagem: `o acréscimo deixaria as fases ${ciclo.join(' → ')} esperando umas pelas outras (ciclo de "depende"), e nenhuma rodaria. Nada foi gravado: refaça o "depende" das fases novas.` }
    }
    if (a.checkpointFases?.pendente) delete a.checkpointFases.pendente // o acréscimo coube no limite: a pergunta armada ficou velha
    // Decisão 8 do Jean: o contador das correções do techlead mora aqui, no serviço — quem mede o teto (a ferramenta) o lê daqui.
    const dasCorrecoesDoTechlead = novas.filter((f) => f.origem === 'techlead').length
    if (dasCorrecoesDoTechlead) a.correcoesDoTechlead = (a.correcoesDoTechlead ?? 0) + dasCorrecoesDoTechlead
    // G.29: a fase acrescentada em `qa`/`revisao`/`aguardando-merge` devolve a bola ao techlead — é `executando` que
    // `podeExecutarFase` exige. Se o review final já tinha rodado, ele deixa de valer para o código de agora; isso é
    // `reabrirFase`/`registrarReview` (o review novo roda no próximo `revisao`), não deste método.
    // FLUXO-V3: na revisão do código (antes da publicação) a correção entra no plano SEM devolver a bola — quem devolve é
    // `liberarPublicacao`, uma vez, com todas as correções do review já gravadas.
    const naRevisaoDoCodigo = a.estado === 'revisao' && !!a.revisaoDoCodigo && !a.revisaoDoCodigo.liberadaEm
    if (veioDeFora && !naRevisaoDoCodigo) {
      a.estado = 'executando'
      a.agente = 'techlead'
    }
    this.salvar(a)
    this.avisar(a)
    // 21/12: fase de correção que atende um critério o devolve à QA — o defeito vai ser consertado aqui, então "falha conhecida" deixa de valer para ele.
    this.retirarFalhasConhecidas(novas.flatMap((f) => (Array.isArray(f.atende) ? f.atende : [])), `a fase ${novas.map((f) => f.numero).join(', ')} o atende`)

    const lista = novas
      .map(
        (f) =>
          `${f.numero}. [ ] **${f.nome}**${linhaDoRepositorio(f.repositorio)}${f.documentacao ? ' · documentação' : ''}${f.so_comentario ? ' · só comentário' : ''}${f.tipo === 'ambiente' ? ' · ambiente (sem executor)' : ''}${f.medicao ? ' · medição (sem mudança de código)' : ''}\n   - instrução: ${f.instrucao.trim()}\n   - **teste:** ${f.teste.trim()}\n   - depende de: ${f.depende?.length ? f.depende.join(', ') : '_nada, pode rodar em paralelo_'}${f.padroes?.length ? `\n   - padrões: ${f.padroes.join(' · ')}` : ''}`
      )
      .join('\n')
    // No PLAN.md, apendado: o plano aprovado não é reescrito. Quem ler depois
    // vê o plano original, o que apareceu no meio e POR QUE isso é o mesmo
    // objetivo — o critério da §6.4 fica escrito, não implícito.
    // A decisão do Jean no checkpoint (quando houve) já foi apendada aqui no momento da resposta, em seção própria.
    this.apendar(
      a,
      `\n## Fase acrescentada durante a execução (${horaAgora()})${novas.some((f) => f.origem) ? ` — origem: ${[...new Set(novas.flatMap((f) => (f.origem ? [f.origem] : [])))].join(', ')}` : ''}\n\n**Por que é o mesmo objetivo desta atividade:** ${motivo.trim()}\n\n${lista}\n\n**O plano agora** (na ordem de execução; os números são identidade, não posição — a instrução de cada fase está na seção em que ela entrou):\n\n${this.checklistCurto(a)}\n`,
      ARQUIVO_PLANO
    )
    const numeros = novas.map((f) => f.numero).join(', ')
    const avisoCriterios = (() => {
      if (idsCriterios.size === 0) return ''
      const atendidos = new Set(a.fases.flatMap((f) => f.atende ?? []))
      const semFase = [...idsCriterios].filter((id) => !atendidos.has(id))
      return semFase.length > 0
        ? `\n\n⚠ critério(s) sem nenhuma fase que os atenda: ${semFase.join(', ')}.`
        : ''
    })()
    // Quantas ainda cabem: sem isto ela não sabe onde está o limite e pergunta ao Jean por conta própria (26/10: das cinco
    // perguntas de uma atividade, três não eram do checkpoint). Quem pergunta, quando passa, é a ferramenta.
    const cabem = Math.max(0, limite - (jaAcrescentadas + fases.filter(contaNoLimite).length))
    return {
      ok: true,
      mensagem:
        `fase(s) ${numeros} acrescentada(s) ao plano, ${depoisDa === undefined ? 'no fim' : `logo depois da fase ${depoisDa}`} — nada do que já rodou foi tocado. ${naRevisaoDoCodigo ? 'A atividade segue em "revisao": quando o review estiver fechado, liberar_publicacao devolve a bola ao techlead (correções, depois a fase de ambiente).' : veioDeFora ? 'A atividade voltou para "executando": o techlead roda a fase e entrega de novo.' : 'A atividade segue em "executando".'}` +
        (publicacoesAdiadas.length
          ? `\n\nA fase de ambiente ${publicacoesAdiadas.join(', ')} passou a depender de ${novasDeCodigo.join(', ')}: a publicação só roda depois do último código, nunca junto.`
          : '') +
        (dependenciasTiradas.length ? `\n\nDependência ajustada para não fechar ciclo: ${dependenciasTiradas.join('; ')}.` : '') +
        `\n\nainda cabem ${cabem} fase(s) sem perguntar ao Jean; passe disso e a ferramenta pede o ok dele sozinha — não pergunte você antes.` +
        avisoCriterios
    }
  }

  /**
   * A pergunta fixa do checkpoint, se a atividade está nele — o acréscimo foi barrado e espera a resposta, ou o Jean
   * já respondeu "parar"/"replanejar" e a Arquiteta reabre a questão porque ELE pediu na conversa. `null`: não há
   * checkpoint armado, e a pergunta que a Arquiteta mandou é só uma pergunta.
   */
  perguntaDoCheckpointDeFasesAtual(): string | null {
    const a = this.obterAtiva()
    const cp = a?.checkpointFases
    if (!a || !cp || (!cp.pendente && !cp.decisao)) return null
    const aprovadas = cp.pendente?.aprovadas ?? a.fases.filter((f) => !f.acrescentadaEm).length
    const acrescentadas = cp.pendente?.acrescentadas ?? a.fases.filter((f) => f.acrescentadaEm && contaNoCheckpoint(f)).length
    return perguntaDoCheckpointDeFases(aprovadas, acrescentadas)
  }

  /**
   * A resposta do Jean ao checkpoint vira estado no `atividade.json` — a Arquiteta não decide por ele.
   *  - "Continuar": o limite sobe em mais tantas fases quantas o plano aprovado tinha (e, no mínimo, o que esta chamada
   *    barrada precisava), e a decisão anterior de parar cai: ele mudou de ideia. Se a resposta traz um número ("Continuar,
   *    com no máximo mais 3"), o limite é as acrescentadas de agora + esse número (também no mínimo o que a chamada barrada
   *    precisava): vale o que ele disse, não o "tamanho do plano".
   *  - "Parar aqui" / "Replanejar": o limite não muda e `acrescentar_fase` passa a recusar sem perguntar de novo.
   *  - Qualquer outra coisa: nada muda (`null`); a pergunta continua armada.
   * A decisão vai para o PLAN.md, em seção própria, para quem ler o plano ver onde ele estourou e o que o Jean disse.
   */
  registrarRespostaDoCheckpointDeFases(texto: string): { resposta: 'continuar' | 'parar' | 'replanejar'; limite: number; fases?: number } | null {
    const a = this.obterAtiva()
    const cp = a?.checkpointFases
    if (!a || !cp || (!cp.pendente && !cp.decisao)) return null
    const resposta = respostaDoCheckpointDeFases(texto)
    if (!resposta) return null
    const aprovadas = cp.pendente?.aprovadas ?? a.fases.filter((f) => !f.acrescentadaEm).length
    let limite = cp.limite
    let fases: number | undefined
    if (resposta === 'continuar') {
      fases = fasesDaRespostaDoCheckpointDeFases(texto) ?? undefined
      const acrescentadas = cp.pendente?.acrescentadas ?? a.fases.filter((f) => f.acrescentadaEm && contaNoCheckpoint(f)).length
      limite = Math.max(fases !== undefined ? acrescentadas + fases : cp.limite + Math.max(aprovadas, 1), cp.pendente?.precisa ?? 0)
      a.checkpointFases = { limite }
    } else {
      a.checkpointFases = { limite: cp.limite, decisao: resposta }
    }
    this.salvar(a)
    const dito = resposta === 'continuar' ? `Continuar (limite de fases acrescentadas: ${limite}${fases !== undefined ? `, como ele pediu: mais ${fases}` : ''})` : resposta === 'parar' ? 'Parar aqui' : 'Replanejar'
    this.apendar(
      a,
      `\n### Checkpoint de replanejamento (${horaAgora()}) — o plano acrescentado passou o aprovado (${aprovadas} aprovadas, ${cp.pendente?.acrescentadas ?? '?'} acrescentadas)\n\nO Jean respondeu: **${dito}**.\n`,
      ARQUIVO_PLANO
    )
    return { resposta, limite, ...(fases !== undefined ? { fases } : {}) }
  }

  /**
   * "aguardando-ok" → "executando". Só é chamado pelo `aprovar_plano` da
   * arquiteta DEPOIS de o Jean ter respondido que aprova — o gate mora no
   * canal de pergunta (arquiteta.ts), não aqui.
   */
  aprovarPlano(comentario = ''): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `estado atual é "${a.estado}", não "aguardando-ok" — nada para aprovar`
      }
    }
    // docs/PLANO-GATE-SPEC.md: plano aprovado sobre SPEC sem ok não existe —
    // na fusão (D1(b)), `aprovar_plano` grava o ok da SPEC antes de chegar aqui.
    if (a.exigeOkSpec && !a.specAprovadaEm) {
      return { ok: false, mensagem: 'a SPEC desta atividade está sem o ok do Jean — chame aprovar_spec antes de aprovar o plano' }
    }
    a.estado = 'executando'
    this.salvar(a)
    this.avisar(a)
    // 06/11 (atividade teste, item 8): o comentário do ok fica escrito no plano, como o da SPEC fica na SPEC.
    const dito = comentario.trim()
    this.apendar(a, `\n## Plano aprovado pelo Jean (${horaAgora()})\n${dito ? `\n### Decisões do Jean no ok\n\nComentário: ${dito.replace(/\n/g, ' ')}\n` : ''}`, ARQUIVO_PLANO)
    // 06/11 (terceira atividade teste): o ok do plano trocou o texto de um critério (C4) e a SPEC ficou com o velho. O que o
    // Jean diz no ok do plano também vale como SPEC, então fica escrito lá.
    if (dito) this.apendar(a, `\n## Ok do plano (${horaAgora()})\n\n### Decisões do Jean no ok do plano\n\nComentário: ${dito.replace(/\n/g, ' ')}\n`, ARQUIVO_SPEC)
    // 14/11 (ponto 3, mudança 4): os critérios revistos depois do ok da SPEC estavam no cartão do plano: este ok os aprova.
    if (a.criteriosRevistosEm) {
      a.criteriosAprovados = assinaturaDosCriterios(a.criterios)
      delete a.criteriosRevistosEm
      this.salvar(a)
      this.apendar(a, `\n## Critérios revistos aprovados com o plano (${horaAgora()})\n\n${(a.criterios ?? []).map((c) => `- ${c.id}: ${c.texto}`).join('\n')}\n`, ARQUIVO_SPEC)
    }
    this.marcarNoSession(a, true)
    // 16/11 (rodada 9, item 6c): a regra "fase de documentação não tem decidir_teste" chegava só pela recusa (13:31:26Z, uma chamada perdida); agora vai
    // junto do ok, com os números das fases.
    const semTeste = a.fases.filter((f) => f.documentacao === true || f.so_comentario === true).map((f) => f.numero)
    const avisoDeDocumentacao = semTeste.length
      ? ` — ${semTeste.length === 1 ? 'a fase' : 'as fases'} ${semTeste.join(', ')} ${semTeste.length === 1 ? 'é de documentação ou de comentário' : 'são de documentação ou de comentário'}: fase de documentação não tem decidir_teste, rode executar_fase direto`
      : ''
    return { ok: true, mensagem: `plano aprovado — pode chamar executar_fase a partir da fase 1${avisoDeDocumentacao}` }
  }

  // ===================================================================================================================
  // G.29 — os agentes da atividade (docs/PLANO-G29.md §1 a §3). Cada método abaixo é uma passagem de bola com a trava de
  // estado no mesmo estilo dos de cima: recusa com a frase que diz o que fazer, e só grava quando a transição é legal.
  // Nenhum deles é chamado pelo fluxo antigo, e é por isso que a atividade sem `agente` continua andando como antes.
  // ===================================================================================================================

  /** A bola passa para `papel`. Quem chama é a ponte, a cada troca de perna (`decidirPerna`); as transições abaixo também a passam quando sabem para quem. */
  definirAgente(papel: Papel): void {
    const a = this.obterAtiva()
    if (!a || a.agente === papel) return
    a.agente = papel
    this.salvar(a)
  }

  /** A sessão do SDK deste papel, para o MESMO papel retomar (`resume`) depois de uma pergunta ao Jean, triagem respondida ou queda. Papel novo = sessão nova. */
  gravarSessaoDoPapel(papel: Papel, sessionId: string | null): void {
    const a = this.obterAtiva()
    if (!a) return
    const sessoes = { ...(a.sessoes ?? {}) }
    if (sessionId) sessoes[papel] = sessionId
    else delete sessoes[papel]
    a.sessoes = sessoes
    this.salvar(a)
  }

  /**
   * 17/11 (noite, REIN, Ctrl-e acha o C7): o custo REAL da perna que fecha a atividade só chega no `result` do SDK, no fim do turno,
   * depois de a conta fechar; o acerto (real menos estimado) ficava só no evento `custo-conciliado … depoisDeFechar`. O custo gravado
   * saiu US$ 1,65 por 2,22 numa atividade e 4,72 por 5,50 noutra, e é esse que a tela e o total da semana leem. Soma o acerto ao papel
   * e aos totais do `atividade.json` JÁ ARQUIVADO no backlog (pelo slug: quem chama é a ponte, com outra instância deste serviço).
   * Devolve o total novo; `null` sem a pasta no backlog ou sem valor a somar.
   */
  somarCustoNaArquivada(slug: string, papel: Papel, usd: number): { slug: string; totalUsd: number } | null {
    if (!/^[A-Za-z0-9._-]+$/.test(slug ?? '') || !Number.isFinite(usd) || usd <= 0) return null
    const arquivo = join(this.raizBacklog, slug, ARQUIVO_ESTADO)
    try {
      const a = JSON.parse(readFileSync(arquivo, 'utf8')) as Atividade
      a.custoPorPapelUsd = { ...(a.custoPorPapelUsd ?? {}), [papel]: (a.custoPorPapelUsd?.[papel] ?? 0) + usd }
      const conducaoUsd = Math.max(conducaoDaAtividade(a), (a.custoConducaoUsd ?? 0) + usd)
      a.custoConducaoUsd = conducaoUsd
      a.custoTotalUsd = (a.custoFasesUsd ?? 0) + conducaoUsd
      const temporario = `${arquivo}.${process.pid}.${Date.now()}.tmp`
      writeFileSync(temporario, JSON.stringify(a, null, 2), 'utf8')
      renameSync(temporario, arquivo)
      return { slug: a.slug, totalUsd: a.custoTotalUsd }
    } catch {
      return null
    }
  }

  /** SOMA ao custo de condução do papel (ao contrário de `registrarCustoConducao`, que atribui o total acumulado do turno): cada perna é um incremento novo. */
  somarCustoDoPapel(papel: Papel, usd: number): void {
    const a = this.obterAtiva()
    if (!a || !Number.isFinite(usd) || usd <= 0) return
    a.custoPorPapelUsd = { ...(a.custoPorPapelUsd ?? {}), [papel]: (a.custoPorPapelUsd?.[papel] ?? 0) + usd }
    this.salvar(a)
  }

  /** O espelho de `pendencias.json` em `atividade.json` (a fonte é o arquivo; ver `Atividade.pendencias`). Substitui a lista inteira. */
  gravarPendencias(pendencias: Pendencia[]): void {
    const a = this.obterAtiva()
    if (!a) return
    a.pendencias = pendencias
    this.salvar(a)
  }

  /**
   * G30 §3: marca a atividade ativa como RODADA DE TESTE e dá ao slug o sufixo `-teste-N` (a pasta é renomeada junto — a
   * pasta É a atividade, e o nome dela é o que a régua e os instantâneos citam). Chamado logo depois de `iniciar`/`assumir`
   * pelas ferramentas, quando o `pedido.json` da sessão trouxe `teste`. Idempotente no sufixo: uma pasta que a web já criou
   * com `-teste-N` (ou a restaurada por `npm run teste -- etapa`) não ganha um segundo sufixo. O bloco do `session.md` sai e
   * volta porque a chave dele é o slug.
   */
  marcarTeste(teste: TesteJson): { ok: boolean; mensagem: string; slug?: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const sufixo = `-teste-${teste.rodada}`
    if (!a.slug.endsWith(sufixo)) {
      // 29/11/2026: o nome ocupado NÃO recusa mais a marca; ganha um número antes do sufixo (`-2-teste-N`), como `novoSlug` faz. Uma rodada cancelada cedo não
      // escreve a régua, então a rodada seguinte da mesma referência (ou de outra, com o mesmo título) recebia o MESMO número e o mesmo nome: a marca falhava e a
      // atividade seguia como atividade de verdade, com os cartões indo ao Jean no lugar do dublê. O sufixo `-teste-N` continua no fim, que é o que a régua lê.
      const base = a.slug.replace(/-teste-\d+$/, '')
      const ocupado = (s: string): boolean => existsSync(join(this.raizAtividades, s)) || existsSync(join(this.raizBacklog, s))
      let novoSlug = `${base}${sufixo}`
      for (let n = 2; n <= 99 && ocupado(novoSlug); n++) novoSlug = `${base}-${n}${sufixo}`
      const novaPasta = join(this.raizAtividades, novoSlug)
      if (ocupado(novoSlug)) {
        return { ok: false, mensagem: `não achei um nome livre para a rodada ${teste.rodada} da referência "${teste.referencia}" (de "${base}${sufixo}" a "${novoSlug}" já existem)` }
      }
      this.marcarNoSession(a, false)
      try {
        renameSync(a.pasta, novaPasta)
      } catch (err) {
        this.marcarNoSession(a, true)
        return { ok: false, mensagem: `não consegui renomear a pasta da atividade para ${novoSlug}: ${String(err)}` }
      }
      a.slug = novoSlug
      a.pasta = novaPasta
    }
    a.teste = { ...teste }
    this.salvar(a)
    this.marcarNoSession(a, true)
    this.avisar(a)
    return {
      ok: true,
      slug: a.slug,
      mensagem: `rodada de teste ${teste.rodada} da referência "${teste.referencia}" (desde ${teste.desde}, até ${teste.ate}; dublê a cada ${Math.round(teste.ritmoDoDubleMs / 1000)} s) — slug ${a.slug}; os cartões são respondidos pelo dublê do Jean e no fim NÃO há merge: a ponte mede e grava a régua em ${teste.regua}`
    }
  }

  /**
   * G30 §5 (decisão 2 do Jean, 28/10): o FIM DA RODADA DE TESTE, feito pela ponte, não pela Arquiteta — a atividade fecha
   * `concluida` com `merge: 'nao-feito-teste'` e `teste.paradoEm`, a história ganha a seção do fim, e a pasta vai para o
   * backlog como em `concluir` (as branches ficam: quem devolve os clones à base é a ponte, por `devolverClonesABase`).
   * Procura pelo slug em `atividades/` E em `backlog/`: quando a rodada vai até o `gate-conclusao` (nada a mergear), o
   * handler de `concluir_atividade` já fechou e arquivou a atividade, e aqui só entram a marca do merge e a etapa.
   */
  concluirRodadaDeTeste(slug: string, paradoEm: string): { ok: boolean; mensagem: string; pasta?: string; jaEstavaConcluida?: boolean } {
    const viva = this.lerEstado(join(this.raizAtividades, slug))
    const a = viva ?? this.lerEstado(join(this.raizBacklog, slug))
    if (!a) return { ok: false, mensagem: `não achei a atividade "${slug}" em ${this.raizAtividades} nem em ${this.raizBacklog}` }
    if (!a.teste) return { ok: false, mensagem: `"${slug}" não é uma rodada de teste (sem o campo teste) — o fim da rodada não vale para ela` }
    const jaEstavaConcluida = a.estado === 'concluida' || a.estado === 'cancelada'
    a.merge = 'nao-feito-teste'
    a.teste = { ...a.teste, paradoEm }
    if (jaEstavaConcluida) {
      this.salvar(a)
      return { ok: true, mensagem: `a rodada já estava fechada (${a.estado}); marquei merge: nao-feito-teste e paradoEm: ${paradoEm}`, pasta: a.pasta, jaEstavaConcluida: true }
    }
    a.estado = 'concluida'
    a.concluidaEm = new Date().toISOString()
    const conducaoUsd = conducaoDaAtividade(a)
    const totalUsd = a.custoFasesUsd + conducaoUsd
    a.custoConducaoUsd = conducaoUsd
    a.custoTotalUsd = totalUsd
    this.salvar(a)
    this.avisar(null)
    this.apendar(
      a,
      `\n## Fim da rodada de teste (${horaAgora()})\n\nRodada ${a.teste.rodada} da referência \`${a.teste.referencia}\`, parada em **${paradoEm}** (G30 §5). Sem merge: as branches ficam como referência; a medição está em MEDICAO.md e na régua (${a.teste.regua}).\n\n` +
        `**Custo da atividade:** US$ ${totalUsd.toFixed(4)} — fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}\n`
    )
    this.marcarNoSession(a, false)
    const destino = this.arquivarPasta(a)
    return { ok: true, mensagem: `rodada de teste fechada sem merge (parou em ${paradoEm}) — arquivada em ${destino}`, pasta: destino }
  }

  /**
   * `executando → qa` (ou `→ revisao`): o techlead entrega. Exige todas as fases `ok` — o "passou" de cada uma já foi
   * julgado; aqui é só a passagem de bola. Para onde vai:
   *  - QA exigida pelo plano (`definirFases(…, qa)`) e ainda sem aprovação: `qa`;
   *  - QA não exigida, QA que já aprovou (uma fase de correção do review final NÃO volta à QA: o review final é o veredito
   *    seguinte) ou QA que já usou as duas rodadas (a terceira só com o Jean): `revisao`, com o aviso dito.
   */
  /** A entrega desta atividade pula a QA? O mesmo critério de `entregarParaQa`, para a regra do que está no ar saber quem vai olhar o resultado. */
  entregaVaiAoFechamento(): boolean {
    const a = this.obterAtiva()
    if (!a || a.qa?.exigida !== true) return true
    // 15/11 (etapa 3a): código coberto mudou depois da QA aprovar — a prova dos critérios afetados é uma rodada normal, sem cartão.
    if (a.qa?.ultimoVeredito === 'aprovado') return this.aProvarDeNovo(a).length === 0
    // 11/11 (D): a extra automática vai à QA, não ao fechamento. 14/11: a regra inteira mora em `proximaRodadaDaQa`.
    return !proximaRodadaDaQa(a).abre
  }

  /** Aprovada a QA, o código coberto mudou: a prova de quais critérios deixou de valer (vazio = nada). Só vale se a rodada ainda abre. */
  private aProvarDeNovo(a: Atividade): string[] {
    if (a.qa?.ultimoVeredito !== 'aprovado' || !proximaRodadaDaQa(a).abre) return []
    return this.opts.provasInvalidadas?.(a) ?? []
  }

  /** 14/11: a reprovação da QA que o techlead ainda não classificou — a recusa pronta, ou null. */
  reprovacaoSemClassificar(a: Atividade): string | null {
    const p = a.qa?.aClassificar
    if (!p) return null
    return `a QA reprovou ${p.criterios.map((c) => c.id).join(', ')} na rodada ${p.rodada}, e a reprovação ainda não foi classificada — chame classificar_reprovacao antes (código, ambiente, massa, critério ou prova, com a evidência de cada um): só "código" abre fase de correção.`
  }

  /**
   * 16/11 (rodada 7 da REIN, item 7): as recusas de `entregarParaQa` que NÃO dependem do ambiente de pé, numa função só — a ferramenta as roda ANTES de esperar
   * o ambiente (134 s esperando para recusar por fase pendente). `semReview: true` deixa passar a recusa "o review vem antes" (a fumaça que o techlead pediu
   * para gravar ainda roda; quem a recusa em seguida é o próprio `entregarParaQa`). Devolve a mensagem pronta, ou null.
   */
  recusaBarataDaEntrega(opcoes: { semReview?: boolean } = {}): string | null {
    const a = this.obterAtiva()
    if (!a) return 'sem atividade ativa'
    if (a.encerradaSemCodigo) return textoDaAtividadeEncerradaSemCodigo(a)
    if (a.estado !== 'executando') {
      return `estado atual é "${a.estado}" — só se entrega para a QA (ou para o fechamento) com a atividade em "executando"`
    }
    if (a.fases.length === 0) return 'a atividade não tem fases — não há o que entregar'
    // FLUXO-V3: com fase de publicação no plano, o review do código vem ANTES de publicar — e esta entrega só vale depois dele.
    // (Sem exigir `agente`: esta ferramenta só existe na perna do techlead; no lab o agente não é gravado.)
    if (!opcoes.semReview && this.reviewAntesDaEntrega(a) && !a.revisaoDoCodigo?.liberadaEm) return this.recusaDoReviewAntes(a)
    const aberta = a.fases.find((f) => f.estado === 'em-curso')
    if (aberta) return `a fase ${aberta.numero} ("${aberta.nome}") ainda está em curso — feche-a (julgar_fase/marcar_fase) antes de entregar`
    const pendente = a.fases.find((f) => f.estado === 'pendente')
    if (pendente) return `a fase ${pendente.numero} ("${pendente.nome}") ainda não passou — entregar_para_qa é com TODAS as fases ok; execute-a (ou reabra e corrija) antes. ${CAMINHO_DA_FASE_QUE_NAO_VAI_RODAR}`
    return this.reprovacaoSemClassificar(a)
  }

  private recusaDoReviewAntes(a: Atividade): string {
    const publica = a.fases.filter((f) => f.tipo === 'ambiente' && f.estado !== 'ok').map((f) => f.numero)
    if (!revisaoAntesDaPublicacao(a.fases)) {
      return 'o código está em repositório coberto pelo ambiente da atividade, e nele o review do código vem ANTES da QA (a correção do review depois da QA invalidaria a prova): com as fases de código ok, chame entregar_para_revisao. A QA prova no ambiente, sobre o código revisado.'
    }
    return `este plano tem fase de publicação (${publica.join(', ') || 'ambiente'}), e nela o review do código vem ANTES de publicar: com as fases de código ok, chame entregar_para_revisao (a fase de ambiente fica para depois do review). A QA prova depois da publicação, sobre o build final.`
  }

  entregarParaQa(opcoes: { fumaca?: readonly string[] } = {}): { ok: boolean; mensagem: string; destino?: 'qa' | 'revisao'; rodada?: number } {
    const barata = this.recusaBarataDaEntrega()
    if (barata) return { ok: false, mensagem: barata }
    const a = this.obterAtiva()!
    const exigida = a.qa?.exigida === true
    const rodada = a.qa?.rodada ?? 0
    let destino: 'qa' | 'revisao' = 'qa'
    let motivo = ''
    if (!exigida) {
      destino = 'revisao'
      motivo = a.qa?.motivo ? `sem QA: ${a.qa.motivo}` : 'sem QA nesta atividade'
    } else if (a.qa?.ultimoVeredito === 'aprovado' && this.aProvarDeNovo(a).length) {
      // 15/11 (etapa 3a): o código de repositório coberto mudou depois do veredito. A prova dos critérios afetados é uma rodada NORMAL da QA, aberta
      // pela plataforma (sem cartão ao Jean; o pedir_rodada_extra_da_qa fica para o teto de rodadas).
      const ids = this.aProvarDeNovo(a)
      a.qa = { ...a.qa!, aProvarDeNovo: ids }
      delete a.qa.ultimoVeredito
      this.apendar(a, `\n_O código mudou depois do veredito da QA: a prova de ${ids.join(', ')} deixou de valer, e a rodada ${rodada + 1} a refaz no ambiente (os outros critérios herdam a prova). Sem cartão ao Jean (${horaAgora()})._\n`)
    } else if (a.qa?.ultimoVeredito === 'aprovado') {
      destino = 'revisao'
      // Item E da rodada 0 (28/10): dizia "que o review seguinte confere" — não há review seguinte (item 13: um final por atividade); a
      // correção do review final se confere com `conferir_correcao`.
      motivo = 'a QA já aprovou; o que mudou desde então é a correção do review final, e a correção se confere com conferir_correcao'
    } else {
      const proxima = proximaRodadaDaQa(a)
      if (!proxima.abre) {
        destino = 'revisao'
        motivo = proxima.motivo
      } else if (proxima.automatica) {
        // D (11/11): a QA está avançando — a rodada seguinte sai sem cartão (RODADAS_AUTOMATICAS_ATE).
        const h = a.qa?.provadosPorRodada ?? []
        a.qa = { ...a.qa!, rodadasExtras: (a.qa?.rodadasExtras ?? 0) + 1, rodadasAutomaticas: (a.qa?.rodadasAutomaticas ?? 0) + 1 }
        this.apendar(a, `\n_Rodada extra da QA liberada pela plataforma (${horaAgora()}): ela vinha avançando (${h.join(' → ')} critérios provados); sem cartão ao Jean até a rodada ${RODADAS_AUTOMATICAS_ATE}._\n`)
      }
    }
    if (destino === 'qa') {
      a.qa = { ...a.qa!, rodadaAbertaEm: new Date().toISOString() }
      delete a.qa.extraLiberada
    }
    a.estado = destino
    a.agente = destino === 'qa' ? 'qa' : 'arquiteta'
    this.salvar(a)
    this.avisar(a)
    const fumaca = opcoes.fumaca?.length ? `\nFumaça da entrega (a plataforma conferiu o ambiente antes de passar a bola):\n${opcoes.fumaca.map((l) => `- ${l}`).join('\n')}\n` : ''
    this.apendar(
      a,
      destino === 'qa'
        ? `\n### Entrega para a QA — rodada ${rodada + 1} (${horaAgora()})\n\nTodas as ${a.fases.length} fases estão ok; a QA prova os critérios pela interface.\n${fumaca}`
        : `\n### Entrega para o fechamento (${horaAgora()})\n\nTodas as ${a.fases.length} fases estão ok; ${motivo}.\n`
    )
    return {
      ok: true,
      destino,
      rodada: destino === 'qa' ? rodada + 1 : rodada,
      mensagem:
        destino === 'qa'
          ? `entregue à QA (rodada ${rodada + 1}; ${rodadasQueContam(a)} de ${limiteDeRodadasDaQa(a)} rodadas com defeito de código já gastas, teto total ${tetoTotalDeRodadas(a)}): a atividade está em "qa".`
          : `entregue ao fechamento (${motivo}): a atividade está em "revisao" — a Arquiteta faz o review final.`
    }
  }

  /**
   * 14/11 (ponto 3, mudança 3): o comentário do Jean num cartão entra na lista da atividade, com id (`cj-N`). O mesmo texto no mesmo
   * cartão não entra de novo. Devolve o id, ou `null` sem atividade ativa.
   */
  registrarComentarioDoJean(cartao: string, texto: string, gate?: ComentarioDoJean['gate']): string | null {
    const a = this.obterAtiva()
    const t = texto.trim()
    if (!a || !t) return null
    const lista = a.comentariosDoJean ?? []
    const igual = lista.find((c) => c.cartao === cartao && c.texto === t)
    if (igual) return igual.id
    const id = `cj-${lista.length + 1}`
    a.comentariosDoJean = [...lista, { id, em: new Date().toISOString(), cartao: cartao.slice(0, 80), texto: t.slice(0, 1500), ...(gate ? { gate } : {}) }]
    this.salvar(a)
    return id
  }

  /** O Jean aprovou o ok `gate` revisto: os comentários das devoluções desse ok ficam atendidos (ele viu a versão nova e aprovou). */
  atenderComentariosDoGate(gate: NonNullable<ComentarioDoJean['gate']>, exceto?: string | null): void {
    const a = this.obterAtiva()
    if (!a?.comentariosDoJean?.some((c) => c.gate === gate && !c.atendido && c.id !== exceto)) return
    const em = new Date().toISOString()
    const rotulo = gate === 'gate-spec' ? 'a SPEC' : gate === 'gate-plano' ? 'o plano' : gate === 'gate-merge' ? 'o merge' : 'a conclusão'
    a.comentariosDoJean = a.comentariosDoJean.map((c) => (c.gate === gate && !c.atendido && c.id !== exceto ? { ...c, atendido: { em, como: `você aprovou ${rotulo} revisto depois deste comentário` } } : c))
    this.salvar(a)
  }

  /** Dá destino a comentários pelo id (`cj-3`, `3`). Recusa id que não existe; nada é gravado nesse caso. */
  atenderComentarios(itens: ReadonlyArray<{ comentario: string; como: string }>): { ok: true; atendidos: string[] } | { ok: false; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const lista = a.comentariosDoJean ?? []
    const id = (x: string): string => (/^\d+$/.test(x.trim()) ? `cj-${x.trim()}` : x.trim().toLowerCase())
    const faltam = itens.filter((x) => !lista.some((c) => c.id === id(x.comentario))).map((x) => x.comentario)
    if (faltam.length) return { ok: false, mensagem: `"comentarios_atendidos" cita ${faltam.join(', ')}, que não existe (os comentários são ${lista.map((c) => c.id).join(', ') || 'nenhum'}).` }
    const curto = itens.find((x) => x.como.trim().length < 8)
    if (curto) return { ok: false, mensagem: `"comentarios_atendidos": diga como ${curto.comentario} foi atendido (a fase, a prova, a pendência, ou "era só observação: …").` }
    const em = new Date().toISOString()
    const porId = new Map(itens.map((x) => [id(x.comentario), x.como.trim().slice(0, 400)]))
    a.comentariosDoJean = lista.map((c) => (porId.has(c.id) ? { ...c, atendido: { em, como: porId.get(c.id)! } } : c))
    this.salvar(a)
    return { ok: true, atendidos: [...porId.keys()] }
  }

  /** 14/11 (ponto 3, mudança 1): guarda a devolução do chat na conferência do ok `gate` (ou a apaga, com `null`). */
  registrarConferenciaDoChat(gate: NonNullable<Atividade['conferenciaDoChat']>['gate'], pontos: string | null): void {
    const a = this.obterAtiva()
    if (!a) return
    if (pontos === null) {
      if (!a.conferenciaDoChat) return
      delete a.conferenciaDoChat
    } else a.conferenciaDoChat = { gate, em: new Date().toISOString(), pontos: pontos.trim().slice(0, 4000) }
    this.salvar(a)
  }

  /** Marca que o fechamento já cobrou os comentários em aberto (a cobrança é uma vez só). */
  marcarComentariosCobrados(): void {
    const a = this.obterAtiva()
    if (!a) return
    a.comentariosCobradosEm = new Date().toISOString()
    this.salvar(a)
  }

  /**
   * Escreve no caderno. O agente respeita o teto: passou, a recusa pede o resumo (`substituirTudo`). A plataforma (as respostas do Jean, as decisões
   * dos gates) nunca é recusada: o que o Jean disse não se perde por falta de espaço.
   */
  anotarNoCaderno(quem: string, texto: string, opcoes: { substituirTudo?: boolean; daPlataforma?: boolean } = {}): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const limpo = texto.trim()
    if (!limpo) return { ok: false, mensagem: 'nota vazia: nada foi gravado' }
    const caminho = join(a.pasta, ARQUIVO_DO_CADERNO)
    const atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    if (opcoes.substituirTudo) {
      if (limpo.length > TETO_DO_CADERNO) return { ok: false, mensagem: `o resumo tem ${limpo.length} caracteres e o teto é ${TETO_DO_CADERNO}: corte o que já foi superado` }
      writeFileSync(caminho, `# Caderno da atividade\n\n${limpo}\n`, 'utf8')
      return { ok: true, mensagem: `caderno resumido: ${limpo.length} de ${TETO_DO_CADERNO} caracteres` }
    }
    if (!opcoes.daPlataforma) {
      if (limpo.length > TETO_DA_NOTA_DO_CADERNO) return { ok: false, mensagem: `a nota tem ${limpo.length} caracteres e o teto é ${TETO_DA_NOTA_DO_CADERNO}: guarde só o que o próximo papel precisaria redescobrir` }
      if (atual.length + limpo.length > TETO_DO_CADERNO) {
        return { ok: false, mensagem: `o caderno passaria de ${TETO_DO_CADERNO} caracteres (tem ${atual.length}): reescreva-o com substituir_tudo: true, tirando o que já foi superado e mantendo as respostas do Jean, e anote de novo` }
      }
    }
    const entrada = `## ${quem} · ${diaMesBrasilia()} ${horaAgora()}\n\n${limpo}\n`
    writeFileSync(caminho, atual ? `${atual.replace(/\s+$/, '')}\n\n${entrada}` : `# Caderno da atividade\n\n${entrada}`, 'utf8')
    return { ok: true, mensagem: `anotado: o caderno tem ${atual.length + entrada.length} de ${TETO_DO_CADERNO} caracteres` }
  }

  /** 04/11 (item 4): a publicação trocou código num servidor cuja receita tem reload. O "Rodei" do Jean limpa (`confirmarReload`). */
  marcarReloadPendente(ambiente: string, comando: string): void {
    const a = this.obterAtiva()
    if (!a) return
    a.reloadsPendentes = { ...(a.reloadsPendentes ?? {}), [ambiente]: comando }
    this.salvar(a)
    this.avisar(a)
  }

  confirmarReload(ambiente: string): void {
    const a = this.obterAtiva()
    if (!a?.reloadsPendentes?.[ambiente]) return
    const { [ambiente]: _feito, ...resto } = a.reloadsPendentes
    if (Object.keys(resto).length) a.reloadsPendentes = resto
    else delete a.reloadsPendentes
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Reload confirmado pelo Jean em "${ambiente}" (${horaAgora()})\n`)
  }

  /**
   * 04/11 (item 5): `revisao → qa` com o ok do Jean (o cartão é da ferramenta `pedir_rodada_extra_da_qa`). O teto de duas rodadas
   * dizia "a terceira só com o Jean", e não havia como: na atividade do serviço as duas rodadas provaram código velho (opcache) e a
   * prova de tela ficou com ele. Com fase aberta não abre: a QA prova o que está pronto.
   */
  liberarRodadaExtraDaQa(motivo: string, opcoes: { condicao?: string; refazer?: readonly string[] } = {}): { ok: boolean; mensagem: string; paraOTechlead?: boolean } {
    const a = this.obterAtiva()
    const v = this.validarRodadaExtraDaQa(a, opcoes.refazer)
    if (!a?.qa || !v.ok) return { ok: false, mensagem: v.mensagem }
    const condicao = opcoes.condicao?.trim() ?? ''
    a.qa = { ...a.qa, rodadasExtras: (a.qa.rodadasExtras ?? 0) + 1, ...(condicao ? { condicaoDaExtra: condicao } : {}) }
    if (!condicao) delete a.qa.condicaoDaExtra
    delete a.qa.ultimoVeredito
    // 22/12 (atividade de 21/12: o Jean liberou a extra para provar os critérios SEM PROVA, e esta linha apagava TODAS as falhas conhecidas; o C1, com
    // defeito já registrado em p-1, voltou a "A PROVAR", a QA o entregou como nao-provado e o defeito real sumiu do QA.md final): a extra MANTÉM as
    // falhas conhecidas. Só volta à prova a que o pedido lista em `refazer` — o reteste de um defeito registrado é escolha explícita, não efeito colateral.
    // `ultimoVeredito` sair daqui é inofensivo: a abertura da QA (`listaDaRodadaParcialDaQa`) e a herança (`herdarDaRodadaAnterior`) leem o qa.json
    // da rodada anterior e `falhasConhecidas`, não o `ultimoVeredito`.
    if (v.refazerChaves.length) {
      const resto = Object.fromEntries(Object.entries(a.qa.falhasConhecidas ?? {}).filter(([id]) => !v.refazerChaves.includes(id)))
      if (Object.keys(resto).length) a.qa.falhasConhecidas = resto
      else delete a.qa.falhasConhecidas
    }
    // 14/11 (ponto 1: 13 de 13 cartões liberados, e a condição escrita neles não era cumprida por ninguém — a rodada começava direto): com
    // condição, a bola vai ao techlead, que a cumpre e entrega (a fumaça confere o ambiente); sem condição, direto à QA, como antes.
    if (condicao) {
      a.qa.extraLiberada = true
      a.estado = 'executando'
      a.agente = 'techlead'
    } else {
      a.estado = 'qa'
      a.agente = 'qa'
      a.qa.rodadaAbertaEm = new Date().toISOString()
    }
    this.salvar(a)
    this.avisar(a)
    const textoDasConhecidas = `${v.ficamDeFora.length ? `\nFora desta rodada, com defeito já registrado (a QA não os refaz; seguem "falhou"): ${v.ficamDeFora.join(', ')}.\n` : ''}${v.voltam.length ? `\nVoltam à prova a pedido do Jean: ${v.voltam.join(', ')}.\n` : ''}`
    this.apendar(a, `\n### Rodada extra da QA liberada pelo Jean (${horaAgora()})\n\n${motivo}\n${textoDasConhecidas}${condicao ? `\nCondição do Jean, que o techlead cumpre antes de entregar: ${condicao}\n` : ''}`)
    if (condicao) this.anotarNoCaderno('Jean (rodada extra da QA)', `Liberou mais uma rodada com a condição: ${condicao}`, { daPlataforma: true })
    const sobreConhecidas = `${v.ficamDeFora.length ? ` Fora da rodada, com defeito já registrado: ${v.ficamDeFora.join(', ')}.` : ''}${v.voltam.length ? ` Voltam à prova: ${v.voltam.join(', ')}.` : ''}`
    return condicao
      ? { ok: true, paraOTechlead: true, mensagem: `rodada ${a.qa.rodada + 1} da QA liberada COM condição: a atividade voltou ao techlead, que cumpre "${condicao.slice(0, 200)}" e entrega com entregar_para_qa.${sobreConhecidas}` }
      : { ok: true, mensagem: `rodada ${a.qa.rodada + 1} da QA liberada: a atividade está em "qa".${sobreConhecidas}` }
  }

  /**
   * 22/12: a conferência da rodada extra SEM efeito colateral — a ferramenta chama antes de abrir o cartão ao Jean (antes, o cartão abria e só
   * depois `liberarRodadaExtraDaQa` podia recusar). `ficamDeFora`/`voltam`: as falhas conhecidas (`C1 (p-1)`) que não entram e as que entram na rodada.
   */
  conferirRodadaExtraDaQa(opcoes: { refazer?: readonly string[] } = {}): { ok: boolean; mensagem: string; ficamDeFora: string[]; voltam: string[] } {
    const v = this.validarRodadaExtraDaQa(this.obterAtiva(), opcoes.refazer)
    return { ok: v.ok, mensagem: v.mensagem, ficamDeFora: v.ficamDeFora, voltam: v.voltam }
  }

  /** A validação única da rodada extra (de `conferirRodadaExtraDaQa` e de `liberarRodadaExtraDaQa`): não grava nada. `refazerChaves`: as chaves de `falhasConhecidas` que saem. */
  private validarRodadaExtraDaQa(a: Atividade | null | undefined, refazer: readonly string[] | undefined): { ok: boolean; mensagem: string; ficamDeFora: string[]; voltam: string[]; refazerChaves: string[] } {
    const nada = { ficamDeFora: [] as string[], voltam: [] as string[], refazerChaves: [] as string[] }
    if (!a) return { ok: false, mensagem: 'sem atividade ativa', ...nada }
    if (a.estado !== 'revisao') return { ok: false, mensagem: `estado atual é "${a.estado}" — a rodada extra sai do momento de revisão, depois de gastas as rodadas da QA`, ...nada }
    if (!a.qa?.exigida) return { ok: false, mensagem: 'esta atividade não tem QA', ...nada }
    // 14/11: a extra vale depois de QUALQUER fim de rodadas (teto das com defeito, teto total ou o "empacou"), não só do primeiro.
    if (a.qa.ultimoVeredito !== 'aprovado' && proximaRodadaDaQa(a).abre) return { ok: false, mensagem: `a QA rodou ${a.qa.rodada} vez(es) e ainda tem rodada: entregar_para_qa abre a próxima, sem precisar de extra`, ...nada }
    const aberta = a.fases.find((f) => f.estado !== 'ok')
    if (aberta) return { ok: false, mensagem: `a fase ${aberta.numero} ("${aberta.nome}") não está ok — a QA prova o que está pronto`, ...nada }
    // 22/12: o pedido de reteste lista critérios; só vale para falha conhecida (a que não tem pendência já volta à QA sem pedido).
    const conhecidas = a.qa.falhasConhecidas ?? {}
    const doCriterio = (id: string): string => `${id} (${conhecidas[id]?.pendencia ?? '?'})`
    const pedidos = [...new Set((refazer ?? []).map((i) => i.trim().toUpperCase()).filter(Boolean))]
    const chaves = Object.keys(conhecidas)
    const chaveDe = (id: string): string | undefined => chaves.find((k) => k.toUpperCase() === id)
    const naoSao = pedidos.filter((id) => !chaveDe(id))
    if (naoSao.length) {
      return { ok: false, mensagem: `${naoSao.join(', ')} ${naoSao.length > 1 ? 'não são falhas conhecidas' : 'não é falha conhecida'} desta atividade (as que há: ${chaves.length ? chaves.map(doCriterio).join(', ') : 'nenhuma'})`, ...nada }
    }
    const refazerChaves = pedidos.map((id) => chaveDe(id) as string)
    const quePermanecem = Object.fromEntries(Object.entries(conhecidas).filter(([id]) => !refazerChaves.includes(id)))
    if (a.qa.ultimoVeredito === 'reprovado' && a.qa.restoDoUltimoVeredito?.length) {
      const p = repartirRestoDaQa(a.qa.restoDoUltimoVeredito, quePermanecem)
      if (p.conhecidas.length && !p.independentes.length) {
        const lista = p.conhecidas.map((id) => doCriterio(chaveDe(id) ?? id)).join(', ')
        return {
          ok: false,
          mensagem: `a rodada extra não teria o que provar: só restam critérios com defeito já registrado (${lista})${p.dependentes.length ? ` e os que dependem deles (${p.dependentes.join(', ')})` : ''}, e a extra não os refaz. Para a QA provar algum de novo, liste-o em refazer; senão a atividade segue no fechamento com a prova que há`,
          ...nada
        }
      }
    }
    return { ok: true, mensagem: '', ficamDeFora: Object.keys(quePermanecem).map(doCriterio), voltam: refazerChaves.map(doCriterio), refazerChaves }
  }

  /**
   * FLUXO-V3 (30/10): `executando → revisao` ANTES da publicação. Só num plano com fase de publicação (`revisaoAntesDaPublicacao`):
   * o techlead entrega as fases de CÓDIGO ok (a de ambiente fica pendente), a Arquiteta faz o review final no momento `revisao`,
   * as correções entram como fases `origem: review` sem devolver a bola, e `liberarPublicacao` devolve. Uma vez por atividade:
   * o review final é um só (item 13), e a correção se confere com `conferir_correcao` no fechamento.
   */
  entregarParaRevisao(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.encerradaSemCodigo) return { ok: false, mensagem: textoDaAtividadeEncerradaSemCodigo(a) }
    if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — só se entrega para a revisão com a atividade em "executando"` }
    if (!this.reviewAntesDaEntrega(a)) {
      return { ok: false, mensagem: 'este plano não tem fase de publicação nem código em repositório coberto pelo ambiente da atividade: a entrega é direta, com entregar_para_qa (a QA prova no preview, e o review final fica no fechamento)' }
    }
    if (a.revisaoDoCodigo) {
      return {
        ok: false,
        mensagem: `o review do código desta atividade já aconteceu (entrega às ${a.revisaoDoCodigo.entregueEm.slice(11, 16)} UTC${a.revisaoDoCodigo.liberadaEm ? ', publicação liberada' : ''}) — um review final por atividade. Cumpra as correções e a fase de ambiente e entregue com entregar_para_qa; a correção se confere com conferir_correcao, no fechamento.`
      }
    }
    // 14/11 (ponto 2): a fase de AMBIENTE em curso (a prova no teste05) não prende a entrega à revisão: ela não muda código, e o review
    // olha o código. Na 7.11 e na 7.12 a entrega recusava com a fase de prova aberta, e a prova esperava o review — sem saída.
    const aberta = a.fases.find((f) => f.estado === 'em-curso' && f.tipo !== 'ambiente')
    if (aberta) return { ok: false, mensagem: `a fase ${aberta.numero} ("${aberta.nome}") ainda está em curso — feche-a (julgar_fase) antes de entregar` }
    const codigoPendente = a.fases.find((f) => f.estado === 'pendente' && f.tipo !== 'ambiente')
    if (codigoPendente) {
      return { ok: false, mensagem: `a fase ${codigoPendente.numero} ("${codigoPendente.nome}") ainda não passou — entregar_para_revisao é com TODAS as fases de código ok; só a fase de ambiente fica para depois do review. ${CAMINHO_DA_FASE_QUE_NAO_VAI_RODAR}` }
    }
    const ambiente = a.fases.filter((f) => f.estado === 'pendente' && f.tipo === 'ambiente').map((f) => f.numero)
    a.revisaoDoCodigo = { entregueEm: new Date().toISOString() }
    a.estado = 'revisao'
    a.agente = 'arquiteta'
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Entrega para a revisão do código (${horaAgora()})\n\nFases de código ok; a Arquiteta faz o review final ANTES da publicação. Fase de ambiente pendente: ${ambiente.join(', ') || 'nenhuma'}.\n`)
    return {
      ok: true,
      mensagem: `entregue à revisão: a atividade está em "revisao" — a Arquiteta faz o review final do código ANTES da publicação; a fase de ambiente ${ambiente.join(', ')} fica para depois, com você.`
    }
  }

  /**
   * FLUXO-V3: `revisao → executando` depois do review final — a Arquiteta libera a publicação. Exige o review final rodado nesta
   * revisão; as correções (`acrescentarFases`, origem review) já estão no plano e o techlead as cumpre antes da fase de ambiente.
   */
  liberarPublicacao(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'revisao' || !a.revisaoDoCodigo) {
      return { ok: false, mensagem: `estado atual é "${a.estado}"${a.revisaoDoCodigo ? '' : ', sem entrega para a revisão'} — liberar_publicacao é o fim do momento de revisão (entregar_para_revisao → review final → liberar_publicacao)` }
    }
    if (a.revisaoDoCodigo.liberadaEm) return { ok: false, mensagem: `a publicação já foi liberada (${a.revisaoDoCodigo.liberadaEm.slice(11, 16)} UTC)` }
    if (!a.ultimoReviewFinalEm || a.ultimoReviewFinalEm < a.revisaoDoCodigo.entregueEm) {
      return { ok: false, mensagem: 'o review final ainda não rodou nesta revisão — chame revisar_mudanca com tipo "final" antes de liberar; o que ele apontar como [bloqueia]/[corrige] no escopo vira fase de correção (acrescentar_fase, origem review) ANTES de liberar' }
    }
    a.revisaoDoCodigo = { ...a.revisaoDoCodigo, liberadaEm: new Date().toISOString() }
    a.estado = 'executando'
    a.agente = 'techlead'
    this.salvar(a)
    this.avisar(a)
    const correcoes = a.fases.filter((f) => f.estado !== 'ok' && f.origem === 'review').map((f) => f.numero)
    const ambiente = a.fases.filter((f) => f.estado !== 'ok' && f.tipo === 'ambiente').map((f) => f.numero)
    this.apendar(a, `\n### Publicação liberada pela revisão (${horaAgora()})\n\n${correcoes.length ? `Correções do review: fases ${correcoes.join(', ')}. ` : 'Sem correção do review. '}Fase de ambiente ${ambiente.join(', ') || '(nenhuma)'} com o techlead.\n`)
    return {
      ok: true,
      mensagem: `publicação liberada: a atividade volta a "executando", com o techlead — ${correcoes.length ? `primeiro as correções do review (fases ${correcoes.join(', ')}), depois ` : ''}${ambiente.length ? `a fase de ambiente ${ambiente.join(', ')}; ao fim, ` : ''}entregar_para_qa.`
    }
  }

  /**
   * `qa → revisao` (aprovado) ou `qa → executando` (reprovado, com uma fase de correção por critério que falhou). As
   * fases nascem com `origem: 'qa'`, `atende: [Cn]` e SEM gate: o critério é o que a SPEC já prometeu, então corrigi-lo não
   * é replanejamento (decisão 4 do Jean, 27/10) — por isso também não contam no checkpoint (`contaNoCheckpoint`).
   *
   * O teto é de `LIMITE_DE_RODADAS_DA_QA` (duas): a terceira é recusada e a atividade vai ao fechamento, onde a Arquiteta
   * pergunta ao Jean. `precisaDoJean` avisa quem chama (a ponte abre a perna de fechamento com isso).
   *
   * Recebe só o que o estado precisa do `qa.json` (veredito e critérios): quem valida o formato e contra a SPEC é
   * `escreverQa` (agentes/estado.ts), chamado ANTES pela ferramenta — aqui não se regrava o arquivo.
   */
  registrarVereditoQa(veredito: Pick<QaJson, 'veredito' | 'criterios'>, opcoes: { previewNaoSubiu?: string; semFerramentas?: boolean } = {}): {
    ok: boolean
    mensagem: string
    rodada?: number
    precisaDoJean?: boolean
    /** 14/11: os critérios que falharam e esperam a classificação do techlead (`classificarReprovacao`). */
    aClassificar?: string[]
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'qa') {
      return { ok: false, mensagem: `estado atual é "${a.estado}" — o veredito da QA só vale com a atividade em "qa" (entregar_para_qa abre a rodada)` }
    }
    const rodada = (a.qa?.rodada ?? 0) + 1
    if (rodadaDaQaForaDoTeto(a)) {
      // Recusa, mas não deixa a atividade presa: o fim da linha da QA é o Jean, e quem fala com ele é a Arquiteta do fechamento.
      a.estado = 'revisao'
      a.agente = 'arquiteta'
      this.salvar(a)
      this.avisar(a)
      this.apendar(a, `\n### QA — rodada além do teto recusada (${horaAgora()})\n\nA QA já rodou ${rodada - 1} vezes, o teto; outra só com o ok do Jean. A Arquiteta do fechamento decide se pede.\n`)
      return {
        ok: false,
        precisaDoJean: true,
        mensagem: `a QA já rodou ${rodada - 1} vezes (${rodadasQueContam(a)} com defeito de código, de ${limiteDeRodadasDaQa(a)}; teto total ${tetoTotalDeRodadas(a)}), e outra só com o Jean. A atividade foi para "revisao": a Arquiteta lê o qa.json e, se precisar de mais uma, pede com pedir_rodada_extra_da_qa.`
      }
    }
    if (veredito.veredito !== 'aprovado' && veredito.veredito !== 'reprovado') {
      return { ok: false, mensagem: 'veredito precisa ser "aprovado" ou "reprovado"' }
    }
    const falhados = veredito.criterios.filter((c) => c.resultado === 'falhou')
    const naoProvados = veredito.criterios.filter((c) => c.resultado === 'nao-provado')
    if (veredito.veredito === 'aprovado' && naoProvados.length > 0) {
      return { ok: false, mensagem: `veredito "aprovado" com ${naoProvados.length} critério(s) "nao-provado" (${naoProvados.map((c) => c.id).join(', ')}) — o que não foi provado não aprova` }
    }
    if (veredito.veredito === 'aprovado' && falhados.length > 0) {
      return { ok: false, mensagem: `veredito "aprovado" com ${falhados.length} critério(s) "falhou" (${falhados.map((c) => c.id).join(', ')}) — a QA não aprova parcialmente` }
    }
    if (veredito.veredito === 'reprovado' && falhados.length === 0 && naoProvados.length === 0) {
      // 28/11: dizia só "sem nenhum critério falhou", metade da regra (a validação do qa.json e o ramo logo abaixo aceitam o nao-provado).
      return { ok: false, mensagem: 'veredito "reprovado" sem nenhum critério de tela ou API "falhou" ou "nao-provado" — reprovar é por critério da SPEC; se os de tela e API passaram, o veredito é "aprovado" (critério de código vai como "nao-testavel-aqui"), e o que a QA achou fora deles vai em notas' }
    }
    const { aProvarDeNovo: _refeitos, ...base } = a.qa ?? { exigida: true, rodada: 0 } // a prova refeita foi entregue: a marca sai
    const provados = veredito.criterios.filter((c) => c.resultado === 'passou').length
    // 21/12 (falha conhecida): o critério que o defeito registrado como pendência reprovou só segue conhecido enquanto ESTE veredito o dá como
    // "falhou" (herdado ou repetido). Se passou, ficou sem prova ou não é mais testável, o defeito mudou de estado: volta a valer a regra de sempre.
    const aindaFalham = new Set(falhados.map((c) => c.id.trim().toUpperCase()))
    const conhecidas: Record<string, FalhaConhecida> = Object.fromEntries(Object.entries(base.falhasConhecidas ?? {}).filter(([id]) => aindaFalham.has(id.toUpperCase())))
    const semConhecidas = { ...base }
    delete semConhecidas.falhasConhecidas
    const comConhecidas = Object.keys(conhecidas).length ? { falhasConhecidas: conhecidas } : {}
    const novos = falhados.filter((c) => !conhecidas[c.id.trim().toUpperCase()])
    // O que este veredito deixa de pé, para `proximaRodadaDaQa` decidir sem reler o qa.json.
    const restoDoVeredito: RestoDoVeredito[] = veredito.criterios
      .filter((c) => c.resultado === 'falhou' || c.resultado === 'nao-provado')
      .map((c) => {
        const dependeDe = c.resultado === 'nao-provado' ? dependenciasDoNaoProvado(c.porque) : []
        return { id: c.id.trim().toUpperCase(), resultado: c.resultado as 'falhou' | 'nao-provado', ...(dependeDe.length ? { dependeDe } : {}) }
      })

    if (veredito.veredito === 'aprovado') {
      const semFalhas = { ...base }
      delete semFalhas.falhasConhecidas
      delete semFalhas.restoDoUltimoVeredito
      a.qa = { ...semFalhas, rodada, ultimoVeredito: 'aprovado' }
      a.estado = 'revisao'
      a.agente = 'arquiteta'
      this.salvar(a)
      this.avisar(a)
      this.apendar(a, `\n### QA — rodada ${rodada}: aprovada (${horaAgora()})\n\n${provados} de ${veredito.criterios.length} critérios provados. Vai ao fechamento.\n`)
      return { ok: true, rodada, mensagem: `QA aprovou na rodada ${rodada} (${provados} de ${veredito.criterios.length} critérios provados): a atividade está em "revisao".` }
    }

    // 09/11 (preview ctrle): tudo "nao-provado" porque o preview NÃO SUBIU — a QA não viu nada, e o defeito é de fase ou de ambiente.
    // A rodada não conta (até RODADAS_SEM_PREVIEW_QUE_NAO_CONTAM) e a bola volta ao techlead, que faz o preview subir antes de entregar.
    // 14/11 (ponto 1): a QA sem nenhuma prova na rodada (a sessão sem ferramentas da semana de 09/11) cai na mesma régua do preview: não conta.
    const semPreview = base.rodadasSemPreview ?? 0
    const naoViuNada = opcoes.previewNaoSubiu ?? (opcoes.semFerramentas ? 'a QA não fez nenhuma prova nesta rodada (nenhuma chamada de tela nem de API)' : '')
    if (!novos.length && provados === 0 && naoViuNada && semPreview < RODADAS_SEM_PREVIEW_QUE_NAO_CONTAM) {
      a.qa = { ...base, rodadasSemPreview: semPreview + 1, ultimoVeredito: 'reprovado' }
      a.estado = 'executando'
      a.agente = 'techlead'
      this.salvar(a)
      this.avisar(a)
      this.apendar(
        a,
        opcoes.previewNaoSubiu
          ? `\n### QA — o preview não subiu, a rodada não conta (${horaAgora()})\n\nO preview parou antes de a QA ver qualquer tela: ${opcoes.previewNaoSubiu.slice(0, 300)}. A bola voltou ao techlead, que faz o preview subir (subir_preview) e entrega de novo; a rodada ${rodada} continua livre.\n`
          : `\n### QA — rodada sem nenhuma prova, não conta (${horaAgora()})\n\n${naoViuNada}. A bola voltou ao techlead, que entrega de novo; a rodada ${rodada} continua livre.\n`
      )
      return {
        ok: true,
        rodada: rodada - 1,
        mensagem: opcoes.previewNaoSubiu
          ? `o preview não subiu (${opcoes.previewNaoSubiu.slice(0, 200)}), e a QA não viu nada: esta rodada NÃO conta no teto. A atividade voltou ao techlead, que faz o preview subir com subir_preview (é defeito de fase ou de ambiente, não de critério) e chama entregar_para_qa de novo.`
          : `${naoViuNada}: esta rodada NÃO conta no teto. A atividade voltou ao techlead, que chama entregar_para_qa de novo — a rodada ${rodada} sai com uma QA nova.`
      }
    }
    // 02/11 (REIN, B1): reprovado SÓ por "nao-provado" — nenhum defeito visto, então nenhuma fase de código. A bola volta ao techlead, que
    // abre a rodada seguinte (entregar_para_qa) com a massa que esta já achou. 14/11: e a rodada não conta no teto das com defeito.
    // 21/12 (falha conhecida): o "falhou" que já é falha conhecida (herdado ou repetido) não é defeito NOVO: não volta a `aClassificar` nem abre outra triagem
    // pelo mesmo defeito. Sem falha nova, a rodada cai neste mesmo ramo — a bola vai ao techlead, e a entrega seguinte decide por `proximaRodadaDaQa`
    // (outra rodada, se sobrou algo a provar; o fechamento, se só restam falhas conhecidas e o que depende delas).
    if (!novos.length) {
      a.qa = { ...semConhecidas, ...comConhecidas, restoDoUltimoVeredito: restoDoVeredito, provadosPorRodada: [...(base.provadosPorRodada ?? []), provados], rodada, ultimoVeredito: 'reprovado', rodadasSemDefeito: (base.rodadasSemDefeito ?? 0) + 1 }
      a.estado = 'executando'
      a.agente = 'techlead'
      this.salvar(a)
      this.avisar(a)
      const lista = naoProvados.map((c) => `${c.id} (${(c.porque ?? '').slice(0, 140)})`).join('; ')
      const idsConhecidos = falhados.map((c) => `${c.id} (${conhecidas[c.id.trim().toUpperCase()]?.pendencia ?? '?'})`).join(', ')
      const textoConhecidas = falhados.length ? ` Falha(s) conhecida(s), com pendência já registrada (não voltam à classificação): ${idsConhecidos}.` : ''
      this.apendar(a, `\n### QA — rodada ${rodada}: ${falhados.length ? 'sem defeito novo' : 'não provada'} (${horaAgora()})\n\n${provados} de ${veredito.criterios.length} critérios provados.${naoProvados.length ? ` Não provados nesta rodada: ${lista}.` : ''}${textoConhecidas} Sem defeito novo: nenhuma fase de correção, e a rodada não conta no teto das com defeito.${falhados.length ? ' O techlead entrega de novo: se só restam falhas conhecidas e o que depende delas, a entrega vai ao fechamento.' : ' A próxima prova de novo.'}\n`)
      return {
        ok: true,
        rodada,
        mensagem: falhados.length
          ? `QA reprovou na rodada ${rodada} (${provados} de ${veredito.criterios.length} provados), sem defeito NOVO: ${idsConhecidos} já têm pendência registrada (falha conhecida) e não voltam à classificação${naoProvados.length ? `; sem prova: ${naoProvados.map((c) => c.id).join(', ')}` : ''}. A atividade voltou ao techlead, que chama entregar_para_qa: se só restam falhas conhecidas e o que depende delas, a entrega vai ao fechamento como reprovada; senão a rodada ${rodada + 1} prova o que falta.`
          : `QA não provou ${naoProvados.map((c) => c.id).join(', ')} na rodada ${rodada} (${provados} de ${veredito.criterios.length} provados), sem defeito visto: nenhuma fase de código, e a rodada não conta no teto das com defeito. A atividade voltou ao techlead, que resolve o que impediu a prova (ambiente, massa) e chama entregar_para_qa de novo — a rodada ${rodada + 1} prova com a massa que esta achou.`
      }
    }
    // 14/11 (ponto 1 da avaliação da semana): reprovado com "falhou" NÃO abre mais fase sozinho. Das 28 "Corrigir Cn" da semana de 09/11,
    // 18 fecharam como "já existia": a falha era de ambiente, massa, roteiro ou da própria prova. A bola vai ao techlead, que classifica cada
    // falha com a evidência (`classificarReprovacao`) — só "código" abre fase. A QA não lê código para saber a causa; o techlead lê.
    // 12/11 (7.6b): a falha que a própria QA não sabe explicar (RE_DIAGNOSTICO_INCERTO) vai marcada, para o techlead investigar antes.
    const incertos = new Set(novos.filter((c) => RE_DIAGNOSTICO_INCERTO.test(`${c.oQueVi ?? ''} ${c.porque ?? ''}`)).map((c) => c.id))
    a.qa = {
      ...semConhecidas,
      ...comConhecidas,
      restoDoUltimoVeredito: restoDoVeredito,
      provadosPorRodada: [...(base.provadosPorRodada ?? []), provados],
      rodada,
      ultimoVeredito: 'reprovado',
      aClassificar: {
        rodada,
        em: new Date().toISOString(),
        criterios: novos.map((c) => ({
          id: c.id,
          ...(c.oQueVi ? { oQueVi: c.oQueVi } : {}),
          ...(c.esperava ? { esperava: c.esperava } : {}),
          ...(c.como ? { como: c.como } : {}),
          ...(c.porque ? { porque: c.porque } : {})
        }))
      }
    }
    a.estado = 'executando'
    a.agente = 'techlead'
    this.salvar(a)
    this.avisar(a)
    const ids = novos.map((c) => c.id)
    const jaConhecidos = falhados.filter((c) => conhecidas[c.id.trim().toUpperCase()]).map((c) => c.id)
    this.apendar(
      a,
      `\n### QA — rodada ${rodada}: reprovada (${horaAgora()})\n\n${provados} de ${veredito.criterios.length} critérios provados. Falharam: ${ids.join(', ')}${jaConhecidos.length ? ` (e, já com pendência, sem voltar à classificação: ${jaConhecidos.join(', ')})` : ''}${incertos.size ? ` (${[...incertos].join(', ')} sem diagnóstico da QA)` : ''}. O techlead classifica cada falha (código, ambiente, massa, critério ou prova) antes de qualquer fase.\n`
    )
    return {
      ok: true,
      rodada,
      aClassificar: ids,
      mensagem: `QA reprovou na rodada ${rodada} (${provados} de ${veredito.criterios.length} provados): ${ids.join(', ')} falharam. A atividade voltou ao techlead, que classifica cada falha com classificar_reprovacao antes de qualquer fase — só "código" abre fase de correção.`
    }
  }

  /**
   * 14/11 (ponto 1 da avaliação da semana): o techlead diz de onde veio cada falha da QA, com a evidência. `codigo` abre a fase "Corrigir Cn"
   * (origem qa, sem gate: o critério é o que a SPEC já prometeu — decisão 4 do Jean, 27/10). `ambiente` e `massa`: o techlead corrige sem fase
   * e entrega de novo (a fumaça da entrega confere). `criterio`: o roteiro ou o texto do critério está errado, e isso é da Arquiteta com o
   * Jean (a ferramenta abre a triagem). `prova`: a QA errou ou a ferramenta não alcançou; a próxima rodada prova de novo. A rodada sem
   * nenhum "código" não conta no teto das rodadas com defeito.
   */
  classificarReprovacao(itens: ReadonlyArray<{ id: string; causa: string; evidencia: string; repositorio?: string; mesma_causa_que?: string }>): {
    ok: boolean
    mensagem: string
    fasesDeCorrecao?: number[]
    porCausa?: Partial<Record<CausaDaReprovacao, string[]>>
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const pend = a.qa?.aClassificar
    if (!pend) return { ok: false, mensagem: 'não há reprovação da QA esperando classificação' }
    if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — a classificação é do techlead, com a atividade em "executando"` }
    const esperados = pend.criterios.map((c) => c.id.toUpperCase())
    const dados = itens.map((i) => ({ ...i, id: i.id.trim().toUpperCase(), evidencia: i.evidencia.trim(), repositorio: i.repositorio?.trim() || undefined, mesmaCausaQue: i.mesma_causa_que?.trim().toUpperCase() || undefined }))
    const repetidos = dados.map((d) => d.id).filter((id, i, todos) => todos.indexOf(id) !== i)
    if (repetidos.length) return { ok: false, mensagem: `${[...new Set(repetidos)].join(', ')} aparece mais de uma vez: uma causa por critério (a que a evidência mostra)` }
    const sobra = dados.filter((d) => !esperados.includes(d.id)).map((d) => d.id)
    if (sobra.length) return { ok: false, mensagem: `${sobra.join(', ')} não falhou na rodada ${pend.rodada} (falharam: ${esperados.join(', ')})` }
    const faltam = esperados.filter((id) => !dados.some((d) => d.id === id))
    if (faltam.length) return { ok: false, mensagem: `falta classificar ${faltam.join(', ')}: todo critério que falhou na rodada ${pend.rodada} leva uma causa` }
    const causaErrada = dados.find((d) => !(CAUSAS_DA_REPROVACAO as readonly string[]).includes(d.causa))
    if (causaErrada) return { ok: false, mensagem: `${causaErrada.id}: causa "${causaErrada.causa}" não existe — use ${CAUSAS_DA_REPROVACAO.join(', ')}` }
    const curta = dados.find((d) => d.evidencia.length < 30)
    if (curta) {
      return {
        ok: false,
        mensagem: `${curta.id}: a evidência precisa dizer o que você VIU (arquivo:linha, a resposta do ambiente, o registro do banco, a prova da QA) — "${curta.evidencia}" não basta. Sem evidência, a causa é palpite.`
      }
    }
    const longa = dados.find((d) => d.evidencia.length > 1200)
    if (longa) return { ok: false, mensagem: `${longa.id}: a evidência tem ${longa.evidencia.length} caracteres, o teto é 1200 — fique com o fato que decide a causa` }
    const variosRepositorios = a.fases.some((f) => !!f.repositorio && f.repositorio !== RAIZ_DO_PROJETO)
    const deCodigo = dados.filter((d) => d.causa === 'codigo')
    const donoDe = (id: string): string | undefined => a.fases.find((f) => f.repositorio && (f.atende ?? []).some((x) => x.toUpperCase() === id))?.repositorio
    for (const d of deCodigo) {
      if (variosRepositorios && !d.repositorio && !donoDe(d.id)) {
        return { ok: false, mensagem: `${d.id} é "codigo", mas nenhuma fase de código atende o critério: diga em "repositorio" onde está o defeito (${[...new Set(a.fases.map((f) => f.repositorio).filter(Boolean))].join(', ')})` }
      }
    }
    const porId = new Map(pend.criterios.map((c) => [c.id.toUpperCase(), c]))
    const textoDe = new Map((a.criterios ?? []).map((c) => [c.id.toUpperCase(), c.texto]))
    const antes = new Set(a.fases.map((f) => f.numero))
    // Beco 3 (OS Campo, duas vezes): uma fase por critério reprovado abria a segunda fase para a MESMA causa, e o dev rodava duas vezes para fechar vazio
    // ("já coberto"). O techlead declara `mesma_causa_que` e a plataforma junta os critérios numa fase só (`atende: [C2, C4]`, evidências juntas).
    for (const d of dados) {
      if (!d.mesmaCausaQue) continue
      const alvo = dados.find((x) => x.id === d.mesmaCausaQue)
      if (d.mesmaCausaQue === d.id) return { ok: false, mensagem: `${d.id}: "mesma_causa_que" aponta o próprio critério — aponte o OUTRO critério que tem a mesma causa (o que carrega a evidência)` }
      if (!alvo) return { ok: false, mensagem: `${d.id}: "mesma_causa_que" aponta ${d.mesmaCausaQue}, que não é um dos critérios desta classificação (${esperados.join(', ')}). Aponte um critério que falhou na rodada e vai na mesma chamada, ou tire o campo e classifique ${d.id} sozinho.` }
      if (d.causa !== 'codigo' || alvo.causa !== 'codigo') return { ok: false, mensagem: `${d.id}: "mesma_causa_que" só junta critérios de causa "codigo" (a fase de correção é uma só); ${d.id} é "${d.causa}" e ${alvo.id} é "${alvo.causa}". Tire o campo e classifique cada um pela causa que a evidência mostra.` }
      if (alvo.mesmaCausaQue) return { ok: false, mensagem: `${d.id} aponta ${alvo.id}, que por sua vez aponta ${alvo.mesmaCausaQue}: aponte direto o critério que carrega a evidência (${alvo.mesmaCausaQue}), sem encadear.` }
      const repD = d.repositorio ?? donoDe(d.id)
      const repA = alvo.repositorio ?? donoDe(alvo.id)
      if (repD && repA && repD !== repA) return { ok: false, mensagem: `${d.id} (${repD}) e ${alvo.id} (${repA}) estão em repositórios diferentes: a fase de correção é de um repositório só, então não são a mesma causa para a plataforma. Tire "mesma_causa_que" e deixe uma fase por repositório.` }
    }
    // Sem a declaração, dois itens de código com o mesmo repositório e a MESMA evidência são quase certamente uma causa só: avisa antes de abrir a segunda fase.
    const norm = (t: string): string => t.replace(/\s+/g, ' ').trim().toLowerCase()
    for (const [i, d] of deCodigo.entries()) {
      if (d.mesmaCausaQue) continue
      const gemeo = deCodigo.slice(0, i).find((x) => !x.mesmaCausaQue && (x.repositorio ?? donoDe(x.id)) === (d.repositorio ?? donoDe(d.id)) && norm(x.evidencia) === norm(d.evidencia))
      if (gemeo) {
        return {
          ok: false,
          mensagem: `${gemeo.id} e ${d.id} têm o mesmo repositório e a mesma evidência: abrir duas fases de correção rodaria o dev duas vezes para a mesma causa (a segunda costuma fechar vazia, "já coberto"). Nada foi gravado. Se é a mesma causa, chame de novo com "mesma_causa_que": "${gemeo.id}" no item ${d.id} (uma fase só, atende ${gemeo.id} e ${d.id}). Se são causas diferentes, diga em cada evidência o que difere (arquivo:linha de cada uma).`
        }
      }
    }
    const juntados = new Map<string, string[]>() // alvo → critérios que se juntam a ele
    for (const d of deCodigo) if (d.mesmaCausaQue) juntados.set(d.mesmaCausaQue, [...(juntados.get(d.mesmaCausaQue) ?? []), d.id])
    if (deCodigo.length) {
      const novas = deCodigo
        .filter((d) => !d.mesmaCausaQue)
        .map((d) => {
          const c = porId.get(d.id)
          const repositorio = d.repositorio ?? donoDe(d.id)
          const irmaos = (juntados.get(d.id) ?? []).map((id) => dados.find((x) => x.id === id)!)
          const ids = [c?.id ?? d.id, ...irmaos.map((x) => porId.get(x.id)?.id ?? x.id)]
          const doCriterio = (x: { id: string; evidencia: string }): string => {
            const cc = porId.get(x.id)
            return `${cc?.id ?? x.id}: ${cc?.oQueVi ?? '(sem descrição do que a QA viu)'} / esperava ${cc?.esperava ?? '(sem descrição do esperado)'}. Causa no código, pelo techlead: ${x.evidencia}`
          }
          return {
            nome: `Corrigir ${ids.join(' e ')} (QA, rodada ${pend.rodada})`,
            instrucao: irmaos.length ? `Corrigir ${ids.join(' e ')}: a MESMA causa, declarada pelo techlead. ${[d, ...irmaos].map(doCriterio).join(' | ')}` : `Corrigir o critério ${c?.id ?? d.id}: ${c?.oQueVi ?? '(sem descrição do que a QA viu)'} / esperava ${c?.esperava ?? '(sem descrição do esperado)'}. Causa no código, pelo techlead: ${d.evidencia}`,
            teste: irmaos.length
              ? `Refazer pela interface o que a QA fez em cada critério e ver o esperado: ${[d, ...irmaos].map((x) => `${x.id}: ${porId.get(x.id)?.esperava ?? textoDe.get(x.id) ?? x.id}`).join(' | ')}`
              : `Refazer pela interface o que a QA fez${c?.como ? ` (${c.como})` : ' (ver qa.json)'} e ver o esperado: ${c?.esperava ?? textoDe.get(d.id) ?? d.id}`,
            depende: [] as number[],
            atende: ids,
            origem: 'qa' as const,
            ...(c?.como ? { comoProvar: c.como } : {}),
            ...(repositorio ? { repositorio } : {})
          }
        })
      const r = this.acrescentarFases(
        novas,
        `A QA reprovou ${deCodigo.map((d) => d.id).join(', ')} na rodada ${pend.rodada} e o techlead achou a causa no código: ${deCodigo.length === 1 ? 'é critério' : 'são critérios'} que a SPEC já prometia, então a correção é do mesmo objetivo.`
      )
      if (!r.ok) return { ok: false, mensagem: `a classificação não foi gravada: a fase de correção não pôde ser aberta (${r.mensagem})` }
    }
    const b = this.obterAtiva()
    if (!b?.qa) return { ok: false, mensagem: 'a atividade sumiu entre a fase de correção e o registro da classificação' }
    const numeros = b.fases.filter((f) => !antes.has(f.numero)).map((f) => f.numero)
    // Uma fase pode atender mais de um critério (beco 3, `mesma_causa_que`): todos apontam para ela.
    const faseDe = new Map(numeros.flatMap((n) => (b.fases.find((f) => f.numero === n)?.atende ?? []).map((id) => [id.toUpperCase(), n] as const)))
    // Beco 1 (OS Campo): a fase 4 corrigiu e fechou, e a conclusão ainda recusou o achado da QA "sem destino" — a fase de correção nascia sem ligar-se ao
    // achado que a motivou. Os achados abertos [bloqueia]/[corrige] da QA que citam o critério corrigido ganham `fase:<n>` agora; a fase fechada com sucesso
    // mantém o destino (é o que o `concluir_atividade` quer ver). Achado que cita critérios de fases diferentes fica com a primeira.
    for (const x of listarAchados(b.pasta, { soAbertos: true, origem: 'qa' })) {
      if (x.nivel !== 'bloqueia' && x.nivel !== 'corrige') continue
      const citados = [...`${x.oQue} ${x.onde}`.matchAll(/(?<![\w-])C(\d{1,3})(?![\w-])/gi)].map((m) => `C${m[1]}`)
      const n = citados.map((id) => faseDe.get(id)).find((v) => v !== undefined)
      if (n !== undefined) marcarDestinoDoAchado(b.pasta, x.id, `fase:${n}`)
    }
    const registradas: ClassificacaoDaReprovacao[] = dados.map((d) => {
      const fase = faseDe.get(d.id)
      return { rodada: pend.rodada, id: porId.get(d.id)?.id ?? d.id, causa: d.causa as CausaDaReprovacao, evidencia: d.evidencia, ...(fase ? { fase } : {}) }
    })
    b.qa = {
      ...b.qa,
      classificacoes: [...(b.qa.classificacoes ?? []), ...registradas],
      ...(deCodigo.length ? {} : { rodadasSemDefeito: (b.qa.rodadasSemDefeito ?? 0) + 1 })
    }
    delete b.qa.aClassificar
    this.salvar(b)
    this.avisar(b)
    const porCausa: Partial<Record<CausaDaReprovacao, string[]>> = {}
    for (const d of registradas) (porCausa[d.causa] ??= []).push(d.id)
    const linhas = registradas.map((d) => `- ${d.id}: ${d.causa}${d.fase ? ` (fase ${d.fase})` : ''} — ${d.evidencia.slice(0, 300)}`).join('\n')
    this.apendar(b, `\n### Reprovação da rodada ${pend.rodada} classificada pelo techlead (${horaAgora()})\n\n${linhas}\n${deCodigo.length ? '' : '\nNenhuma causa no código: a rodada não conta no teto das com defeito.\n'}`)
    const passos: string[] = []
    if (porCausa.codigo?.length) passos.push(`código (${porCausa.codigo.join(', ')}): fase(s) ${numeros.join(', ')} aberta(s), origem qa — execute-as`)
    if (porCausa.ambiente?.length) passos.push(`ambiente (${porCausa.ambiente.join(', ')}): corrija sem fase de código (publicar_no_ambiente, o reload) — a fumaça da entrega confere`)
    if (porCausa.massa?.length) passos.push(`massa (${porCausa.massa.join(', ')}): ponha na fumaça da entrega o GET que mostra a massa; a QA da rodada seguinte cria ou acha a que falta`)
    if (porCausa.criterio?.length) passos.push(`critério (${porCausa.criterio.join(', ')}): o roteiro ou o texto do critério está errado — é da Arquiteta com o Jean, pela triagem`)
    if (porCausa.prova?.length) passos.push(`prova (${porCausa.prova.join(', ')}): a QA da rodada seguinte prova de novo, sabendo o que falhou`)
    return {
      ok: true,
      ...(numeros.length ? { fasesDeCorrecao: numeros } : {}),
      porCausa,
      mensagem: `Classificação gravada (rodada ${pend.rodada}). ${passos.join('; ')}.${deCodigo.length ? '' : ' Sem causa no código, esta rodada não conta no teto das com defeito.'} Ao fim, entregar_para_qa.`
    }
  }

  /**
   * 21/12 (falha conhecida): `responder_triagem` registrou pendência para o defeito de critérios que o ÚLTIMO veredito deu como "falhou". Só entra
   * quem de fato está "falhou" no último veredito reprovado (`restoDoUltimoVeredito`): o `C<n>` que um texto cita e já passou não vira falha
   * conhecida. Devolve os que entraram (com a pendência de cada um) e os que ficaram de fora, para a resposta da ferramenta dizer.
   */
  registrarFalhasConhecidas(itens: ReadonlyArray<{ criterio: string; pendencia: string }>): { registradas: Array<{ criterio: string; pendencia: string }>; ignoradas: string[] } {
    const a = this.obterAtiva()
    const registradas: Array<{ criterio: string; pendencia: string }> = []
    const ignoradas: string[] = []
    if (!a?.qa || a.qa.ultimoVeredito !== 'reprovado') return { registradas, ignoradas: itens.map((i) => i.criterio.toUpperCase()) }
    const falham = new Set((a.qa.restoDoUltimoVeredito ?? []).filter((r) => r.resultado === 'falhou').map((r) => r.id.toUpperCase()))
    const atuais = { ...(a.qa.falhasConhecidas ?? {}) }
    for (const i of itens) {
      const id = i.criterio.trim().toUpperCase()
      if (!falham.has(id)) {
        if (!ignoradas.includes(id)) ignoradas.push(id)
        continue
      }
      atuais[id] = { pendencia: i.pendencia, rodada: a.qa.rodada }
      registradas.push({ criterio: id, pendencia: i.pendencia })
    }
    if (!registradas.length) return { registradas, ignoradas }
    a.qa = { ...a.qa, falhasConhecidas: atuais }
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Falha conhecida (${horaAgora()})\n\n${registradas.map((r) => `- ${r.criterio}: defeito registrado como pendência ${r.pendencia}`).join('\n')}\n\nA QA não os refaz nas rodadas seguintes e eles não voltam à classificação; se só restarem falhas conhecidas (e o que depende delas), a entrega vai ao fechamento como reprovada.\n`)
    return { registradas, ignoradas }
  }

  /**
   * 21/12: o critério volta a ser provado pela QA — foi reescrito, passou a prova por código, ganhou fase de correção ou o Jean o listou em `refazer`
   * na rodada extra (22/12; a extra sozinha NÃO devolve, ver `liberarRodadaExtraDaQa`) (ver `qa.falhasConhecidas`).
   * Devolve os que saíram da lista; sem nenhum, nada é gravado.
   */
  retirarFalhasConhecidas(ids: readonly string[], motivo: string): string[] {
    const a = this.obterAtiva()
    if (!a?.qa?.falhasConhecidas) return []
    const pedidos = new Set(ids.map((i) => i.trim().toUpperCase()))
    const saem = Object.keys(a.qa.falhasConhecidas).filter((id) => pedidos.has(id.toUpperCase()))
    if (!saem.length) return []
    const resto = Object.fromEntries(Object.entries(a.qa.falhasConhecidas).filter(([id]) => !saem.includes(id)))
    const novoQa: NonNullable<Atividade['qa']> = { ...a.qa, falhasConhecidas: resto }
    if (!Object.keys(resto).length) delete novoQa.falhasConhecidas
    a.qa = novoQa
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Deixou de ser falha conhecida (${horaAgora()})\n\n${saem.join(', ')}: ${motivo}. A QA volta a prová-lo.\n`)
    return saem
  }

  /**
   * 14/11 (ponto 1 da avaliação da semana): o texto novo de critérios que o Jean decidiu (na triagem) — o `spec.json` já foi regravado por quem
   * chama; aqui a atividade acompanha, para a fase de correção e o cartão de merge citarem o critério de agora.
   */
  reescreverCriterios(itens: ReadonlyArray<{ id: string; texto: string }>, motivo: string): void {
    // 21/12: o critério com texto novo é outro a provar: deixa de ser falha conhecida.
    this.retirarFalhasConhecidas(itens.map((x) => x.id), 'o critério foi reescrito')
    const a = this.obterAtiva()
    if (!a?.criterios?.length || !itens.length) return
    const porId = new Map(itens.map((x) => [x.id.toUpperCase(), x.texto]))
    a.criterios = a.criterios.map((c) => (porId.has(c.id.toUpperCase()) ? { ...c, texto: porId.get(c.id.toUpperCase()) as string } : c))
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Critério reescrito (${horaAgora()}) — ${motivo}\n\n${itens.map((x) => `- ${x.id}: ${x.texto}`).join('\n')}\n`)
  }

  /**
   * 14/11 (ponto 2): a falha gravada era o ajuste de um achado num arquivo da própria fase — a tentativa que `marcarFase('falhou')` somou volta
   * (uma vez por fase), e a fase segue pendente para o executar_fase com o complemento.
   */
  devolverTentativaDoAjuste(numero: number): void {
    const a = this.obterAtiva()
    const f = a?.fases.find((x) => x.numero === numero)
    if (!a || !f || f.estado === 'ok') return
    f.tentativa = Math.max(1, f.tentativa - 1)
    f.ajustesNaFase = (f.ajustesNaFase ?? 0) + 1
    // 15/11 (1.5): o ajuste de um ponto só volta à sessão do dev, se ela foi guardada.
    if (f.sessionId) f.voltaNaSessao = true
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n_Fase ${numero}: ajuste de achado num arquivo dela (${horaAgora()}) — reabre sem gastar tentativa._\n`)
  }

  /** O techlead pediu triagem: só conta e passa a bola à Arquiteta. O conteúdo da pergunta é do `triagem.json` (agentes/estado.ts); o estado segue `executando`. */
  abrirTriagem(): { ok: boolean; mensagem: string; triagens?: number } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — a triagem é do techlead, com a atividade em "executando"` }
    a.triagens = (a.triagens ?? 0) + 1
    a.agente = 'arquiteta'
    this.salvar(a)
    return { ok: true, triagens: a.triagens, mensagem: `triagem ${a.triagens} aberta: a bola está com a Arquiteta` }
  }

  /** A Arquiteta respondeu: a bola volta ao techlead. Não conta de novo (a conta é de quem pede). */
  fecharTriagem(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — a triagem se fecha com a atividade em "executando"` }
    a.agente = 'techlead'
    // Qualquer decisão libera as fases que esperavam: "fase"/"jean" deixam rodar a quarta tentativa; "pendência" deixa o
    // techlead fechá-las (`fecharFasePelaTriagem`). `aguardaTriagemDesde` fica — é o que prova de qual triagem a fase esperava.
    for (const f of a.fases) if (f.aguardaTriagem) f.aguardaTriagem = false
    this.salvar(a)
    return { ok: true, mensagem: 'triagem respondida: a bola voltou ao techlead' }
  }

  /**
   * 16/11: o fechamento de uma fase dispensada pela triagem, comum a "encerrar sem código" e a `substitui` (rodada 8). Fica `ok` com `dispensada`: o grafo, o
   * "pode rodar agora", a entrega e a medição só conhecem pendente/em-curso/ok. Lista de arquivos vazia: a dispensada não é dona de arquivo de ninguém.
   */
  private fecharComoDispensada(f: Fase, motivo: string, triagem: string, em: string, quando: string): void {
    f.estado = 'ok'
    f.dispensada = { motivo: motivo.slice(0, 600), triagem, em }
    f.evidencia = `Dispensada pela triagem ${triagem} (${quando}): ${motivo}`.slice(0, 2000)
    f.concluidaEm = horaAgora()
    f.concluidaEmIso = em
    f.arquivosTocados = []
    delete f.aguardaTriagem
    delete f.aguardaTriagemDesde
    delete f.impasse
  }

  /**
   * 16/11 (rodada 8 da REIN, item A): `responder_triagem` com `substitui` — a triagem acrescentou fases que tomam o lugar de fases PENDENTES do plano. Antes, nada as
   * fechava: seguiam `pendente`, eram donas dos mesmos arquivos (o dev da fase nova parou em `naoTocar`), e o techlead as fechava com `ja_existia`, que mentia. Quem
   * chama já conferiu (`conferirSubstitui`) que cada uma está pendente e sem código; aqui só se grava.
   */
  dispensarFasesSubstituidas(entrada: { triagem: string; fases: number[]; por: number[] }): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const em = new Date().toISOString()
    const porTexto = entrada.por.length ? `fase${entrada.por.length > 1 ? 's' : ''} ${entrada.por.join(', ')}` : 'fases novas'
    const motivo = `substituída pela(s) ${porTexto} da triagem ${entrada.triagem}`
    for (const n of entrada.fases) {
      const f = a.fases.find((x) => x.numero === n)
      if (!f) return { ok: false, mensagem: `não existe a fase ${n}` }
      this.fecharComoDispensada(f, motivo, entrada.triagem, em, 'substituída')
      f.substituidaPor = [...entrada.por]
    }
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n_Fase(s) ${entrada.fases.join(', ')} dispensada(s) pela triagem ${entrada.triagem}: ${motivo}; não rodam (${horaAgora()})._\n`)
    return { ok: true, mensagem: `fase(s) ${entrada.fases.join(', ')} dispensada(s)` }
  }

  /**
   * 16/11 (rodada 8 da REIN, item A): `substitui` só vale para fase PENDENTE e sem arquivo de código tocado. Devolve a recusa pronta (qual fase e por quê) ou null.
   * Roda ANTES de gravar qualquer coisa: a triagem segue aberta.
   */
  conferirFasesSubstituidas(numeros: readonly number[]): string | null {
    const a = this.obterAtiva()
    if (!a) return 'sem atividade ativa'
    for (const n of [...new Set(numeros)].sort((x, y) => x - y)) {
      const f = a.fases.find((x) => x.numero === n)
      if (!f) return `"substitui" cita a fase ${n}, que o plano não tem (ele tem ${a.fases.map((x) => x.numero).join(', ')}). Nada foi gravado; a triagem continua aberta.`
      if (f.estado === 'em-curso') return `"substitui" cita a fase ${n} ("${f.nome}"), que está em curso: feche-a (julgar_fase) antes, ou não a substitua. Nada foi gravado; a triagem continua aberta.`
      if (f.estado === 'ok') return `"substitui" cita a fase ${n} ("${f.nome}"), que já passou${f.dispensada ? ' (dispensada antes)' : ''}: só se substitui fase pendente. Nada foi gravado; a triagem continua aberta.`
      const codigo = (f.arquivosTocados ?? []).filter((x) => !RE_ARQUIVO_DA_ATIVIDADE.test(x))
      if (codigo.length) return `"substitui" cita a fase ${n} ("${f.nome}"), que já tocou arquivo de código (${codigo.slice(0, 3).join(', ')}): com código escrito ela não some, só se corrige com fase nova. Nada foi gravado; a triagem continua aberta.`
    }
    return null
  }

  /**
   * 16/11 (rodada 7 da REIN): o desfecho "encerrar sem código" da triagem. A prova mostrou que o objetivo não se cumpre pelo plano e nenhuma fase de código
   * rodou; o techlead não tinha como fechar as fases pendentes (entregar_* recusa fase pendente, e ninguém dispensa fase), e a atividade só saía por
   * cancelamento à mão. Aqui a plataforma cumpre sozinha: as fases pendentes ficam `ok` com `dispensada` (motivo e triagem), a QA deixa de ser exigida e a
   * bola vai direto ao fechamento da Arquiteta — sem review e sem QA, porque não há o que revisar nem provar. Quem chama já mediu que não há código.
   */
  encerrarSemCodigo(entrada: { triagem: string; motivo: string; evidencia: string; fases: number[] }): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'executando') return { ok: false, mensagem: `estado atual é "${a.estado}" — encerrar sem código é uma decisão da triagem, com a atividade em "executando"` }
    const em = new Date().toISOString()
    for (const n of entrada.fases) {
      const f = a.fases.find((x) => x.numero === n)
      if (!f) return { ok: false, mensagem: `não existe a fase ${n}` }
      this.fecharComoDispensada(f, entrada.motivo, entrada.triagem, em, `encerrada sem código`)
    }
    for (const f of a.fases) if (f.aguardaTriagem) f.aguardaTriagem = false
    a.encerradaSemCodigo = { triagem: entrada.triagem, motivo: entrada.motivo.slice(0, 800), evidencia: entrada.evidencia.slice(0, 1500), fases: [...entrada.fases], em }
    // A QA exigida pelo plano não trava: os critérios ficam "não provados: a atividade parou antes do código" (dito no fechamento e no histórico).
    if (a.qa) a.qa = { ...a.qa, exigida: false, motivo: 'a atividade foi encerrada sem código pela triagem ' + entrada.triagem + ': critérios não provados' }
    a.estado = 'revisao'
    a.agente = 'arquiteta'
    this.salvar(a)
    this.avisar(a)
    this.apendar(
      a,
      `\n### Encerrada sem código (triagem ${entrada.triagem}, ${horaAgora()})\n\n${entrada.motivo}\n\n**Evidência:** ${entrada.evidencia}\n\nFases dispensadas (não rodam): ${entrada.fases.join(', ')}. A QA não roda: os critérios ficam "não provados: a atividade parou antes do código". Vai direto ao fechamento, sem review e sem merge.\n`
    )
    return { ok: true, mensagem: `atividade encerrada sem código: fases ${entrada.fases.join(', ')} dispensadas, QA dispensada, a bola foi ao fechamento da Arquiteta` }
  }

  /**
   * 7.2 da REIN (11/11): o Jean passou TODOS os critérios para prova pelo código na triagem, mas `qa.exigida` seguiu true
   * (só o plano a grava) e `entregaVaiAoFechamento` mandava de volta à QA — 2h30 de trava, saída por edição à mão. Sem
   * critério de tela ou API não há o que a QA testar: a decisão do Jean que tirou o último deles dispensa a QA, com o motivo.
   */
  dispensarQaSemCriterioDeInterface(motivo: string): { ok: boolean; mensagem: string; dispensou?: boolean } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (!a.qa?.exigida) return { ok: true, dispensou: false, mensagem: 'a QA já não era exigida' }
    a.qa = { ...a.qa, exigida: false, motivo }
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n_QA dispensada (${horaAgora()}): ${motivo}._\n`)
    return { ok: true, dispensou: true, mensagem: `QA dispensada: ${motivo}` }
  }

  /**
   * G.29: marca a fase que acabou de falhar pela TERCEIRA vez (`julgar_fase`, depois de `marcarFase` gravar a falha): ela fica
   * `pendente`, com a tentativa somada, mas `executar_fase` a recusa até a triagem ser respondida (`podeExecutarFase`).
   */
  aguardarTriagem(numero: number): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero}` }
    fase.aguardaTriagem = true
    fase.aguardaTriagemDesde = new Date().toISOString()
    this.salvar(a)
    this.avisar(a)
    return { ok: true, mensagem: `fase ${numero} aguarda triagem` }
  }

  /**
   * G.29: a triagem decidiu "pendência" para o que faltou numa fase que falhou três vezes — o techlead a FECHA (`julgar_fase
   * passou:true`), mesmo ela estando `pendente` (a terceira falha já foi gravada, e não há tentativa em curso para julgar). A
   * evidência é a própria decisão da triagem, por isso a trava "não aprova sem ter olhado" não se aplica. Só vale com a fase
   * ainda `pendente` e marcada (`aguardaTriagemDesde`); quem confere que a triagem respondeu "pendência" é o chamador.
   */
  fecharFasePelaTriagem(numero: number, triagemId: string, evidencia: string, achados: string): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero}` }
    if (fase.estado !== 'pendente' || !fase.aguardaTriagemDesde) {
      return { ok: false, mensagem: `a fase ${numero} não espera o fechamento de uma triagem (estado ${fase.estado})` }
    }
    fase.evidencia = `Fechada pela triagem ${triagemId} (pendência): ${evidencia}`.slice(0, 2000)
    fase.estado = 'ok'
    fase.concluidaEm = horaAgora()
    fase.concluidaEmIso = new Date().toISOString()
    delete fase.aguardaTriagem
    delete fase.aguardaTriagemDesde
    this.salvar(a)
    this.avisar(a)
    const achadoReal = achados.trim().toLowerCase() !== 'nada' && achados.trim().length > 0
    this.apendar(
      a,
      `\n### Fase ${numero} · fechada pela triagem ${triagemId} (${horaAgora()})\n\n**Evidência:**\n\n\`\`\`\n${evidencia.trim().slice(0, 2000)}\n\`\`\`\n\n**Resultado:** ✅ passou — o que faltou ficou como pendência decidida na triagem ${triagemId}\n` +
        (achadoReal ? `\n**Revelou além do veredito:** ${achados.trim()}\n` : '')
    )
    const todasOk = a.fases.every((f) => f.estado === 'ok')
    return {
      ok: true,
      mensagem: todasOk
        ? 'fase concluída — todas as fases estão ok, pode seguir para o review'
        : 'fase concluída — siga para a próxima'
    }
  }

  /**
   * `revisao → aguardando-merge`: o gate do merge abriu. Antes do G.29 o estado durante o gate não era gravado (a atividade
   * seguia `executando` e a tela não sabia que o Jean era a vez). A atividade do fluxo antigo (`executando`, sem `agente`)
   * também grava — é a mesma informação —, mas a conduzida por agentes só chega aqui pela `revisao`.
   */
  marcarAguardandoMerge(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado === 'aguardando-merge') return { ok: true, mensagem: 'a atividade já está em "aguardando-merge"' }
    const legadaEmExecucao = a.estado === 'executando' && !a.agente
    if (a.estado !== 'revisao' && !legadaEmExecucao) {
      return { ok: false, mensagem: `estado atual é "${a.estado}" — o gate do merge abre depois do review final, com a atividade em "revisao"` }
    }
    a.estado = 'aguardando-merge'
    this.salvar(a)
    this.avisar(a)
    return { ok: true, mensagem: 'a atividade está em "aguardando-merge": a vez é do Jean' }
  }

  /** O Jean recusou o merge e quer ajustes: `aguardando-merge → revisao`, e a Arquiteta decide o que fazer (fase de correção, ou outra resposta). */
  voltarDoMerge(): { ok: boolean; mensagem: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'aguardando-merge') return { ok: false, mensagem: `estado atual é "${a.estado}", não "aguardando-merge" — não há merge aberto para voltar` }
    a.estado = 'revisao'
    a.agente = 'arquiteta'
    this.salvar(a)
    this.avisar(a)
    return { ok: true, mensagem: 'o merge voltou para a Arquiteta: a atividade está em "revisao"' }
  }

  /** Confere se a fase pode começar (ordem, estado da atividade) ANTES de gastar uma sessão de trabalho de verdade. */
  podeExecutarFase(numero: number): {
    ok: boolean
    mensagem: string
    fase?: Fase
    atividade?: Atividade
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.encerradaSemCodigo) return { ok: false, mensagem: textoDaAtividadeEncerradaSemCodigo(a) }
    if (a.estado !== 'executando') {
      return {
        ok: false,
        mensagem: `estado atual é "${a.estado}" — a atividade precisa estar "executando" (plano aprovado) para rodar fases`
      }
    }
    // 14/11: a reprovação da QA se classifica antes — a fase que rodasse agora poderia ser a "Corrigir" que não deveria existir.
    const semClassificar = this.reprovacaoSemClassificar(a)
    if (semClassificar) return { ok: false, mensagem: semClassificar }
    const indice = a.fases.findIndex((f) => f.numero === numero)
    const fase = indice === -1 ? undefined : a.fases[indice]
    if (!fase)
      return {
        ok: false,
        mensagem: `não existe a fase ${numero} (a atividade tem ${a.fases.length})`
      }
    if (fase.estado === 'ok') return { ok: false, mensagem: `a fase ${numero} já está concluída` }
    if (fase.substituidaPor?.length)
      return {
        ok: false,
        mensagem: `a fase ${numero} ("${fase.nome}") foi substituída pela triagem pelas fases ${fase.substituidaPor.join(', ')}: não há o que executar. Feche-a com julgar_fase (passou: true, ja_existia: true), dizendo no veredito que as fases ${fase.substituidaPor.join(', ')} cobriram o critério.`
      }
    // G.29: terceira falha gravada e triagem ainda sem resposta — a quarta tentativa não sai por conta própria.
    if (fasePresaNaTriagem(a.pasta, fase)) {
      return {
        ok: false,
        mensagem:
          `a fase ${numero} ("${fase.nome}") aguarda triagem desde ${fase.aguardaTriagemDesde ?? '?'}: ${fase.impasse ? 'o dev chegou a um impasse e a próxima tentativa não sai por conta própria' : 'falhou pela terceira vez e a quarta tentativa não sai por conta própria'}. ` +
          `Chame pedir_triagem (bloqueia: true, fase ${numero}) com o que as tentativas mostraram — ou, se já pediu, encerre a sessão e espere a decisão da Arquiteta (responder_triagem); depois dela a fase volta a poder rodar.`
      }
    }
    if (fase.estado === 'em-curso')
      // G.25 §12 item 2 (rodada 4f) — antes dizia só "já está em curso", sem
      // apontar o caminho: quem lê isto pode ser a arquiteta depois do
      // executor voltar sem entregar (barrado pelo harness, §12) ou o Jean
      // tentando entender por que `executar_fase` foi recusada de novo.
      return {
        ok: false,
        mensagem:
          `a fase ${numero} está em curso desde ${fase.emCursoDesde ?? '?'} (tentativa ${fase.tentativa}). ` +
          `Se o executor voltou sem entregar, chame marcar_fase(${numero}, 'falhou', evidencia) para abrir a tentativa ${fase.tentativa + 1} e então executar_fase de novo; se ele foi barrado pelo harness, isso conta como falhou.`
      }
    // A trava passou a ser a DEPENDÊNCIA DECLARADA, não a posição na lista
    // (etapa 8.7c). Antes, a fase só podia começar se a anterior estivesse
    // `ok` — o que serializava tudo, inclusive o que nunca teve relação
    // nenhuma, e serializava por acidente: ninguém jamais declarou que havia
    // relação, era só a ordem em que a arquiteta digitou.
    //
    // O `indice` continua importando para a ORDEM de leitura do plano; para
    // poder rodar, o que vale é `depende`.
    const faltando = (fase.depende ?? [])
      .map((d) => a.fases.find((f) => f.numero === d))
      .filter((f): f is Fase => !!f && f.estado !== 'ok')
    if (faltando.length) {
      return {
        ok: false,
        mensagem: `a fase ${numero} depende de ${faltando
          .map((f) => `${f.numero} ("${f.nome}", ${f.estado})`)
          .join(' e ')} — só começa quando essas estiverem ok`
      }
    }
    return { ok: true, mensagem: 'pode executar', fase, atividade: a }
  }

  /**
   * As fases que podem começar AGORA — dependências satisfeitas, ainda
   * pendentes — e, dentro delas, quais podem rodar juntas.
   *
   * Existe para a arquiteta não ter que derivar isso de cabeça a cada turno: o
   * grafo está no `atividade.json`, e derivar de cabeça é onde ela erraria em
   * silêncio (e o preço do erro aqui é duas sessões escrevendo no mesmo
   * arquivo).
   */
  fasesProntas(): { prontas: Fase[]; motivoDeQuemNao: string[] } {
    const a = this.obterAtiva()
    if (!a) return { prontas: [], motivoDeQuemNao: [] }
    const ok = new Set(a.fases.filter((f) => f.estado === 'ok').map((f) => f.numero))
    const prontas: Fase[] = []
    const motivoDeQuemNao: string[] = []
    for (const f of a.fases) {
      if (f.estado !== 'pendente') continue
      if (fasePresaNaTriagem(a.pasta, f)) {
        motivoDeQuemNao.push(`${f.numero} aguarda triagem`)
        continue
      }
      const faltam = (f.depende ?? []).filter((d) => !ok.has(d))
      if (faltam.length) motivoDeQuemNao.push(`${f.numero} espera ${faltam.join(', ')}`)
      else prontas.push(f)
    }
    return { prontas, motivoDeQuemNao }
  }

  /** 17/11: grava (ou, com `null`, tira) o marcador `naoEntregou` da fase — ver o campo. */
  marcarFaseNaoEntregou(numero: number, motivo: string | null): void {
    const a = this.obterAtiva()
    const fase = a?.fases.find((f) => f.numero === numero)
    if (!a || !fase) return
    if (motivo) fase.naoEntregou = { motivo, em: new Date().toISOString() }
    else delete fase.naoEntregou
    this.salvar(a)
  }

  marcarFaseEmCurso(numero: number, instrucao: string): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    // Capturada ANTES da sobrescrita: é o texto que o Jean aprovou no gate, e
    // é contra ele que compara para saber se o disparo trocou a instrução.
    const instrucaoAprovada = fase.instrucao
    if (fase.instrucaoDoPlano === undefined) fase.instrucaoDoPlano = instrucaoAprovada
    fase.estado = 'em-curso'
    fase.instrucao = instrucao
    // 15/11 (1.5): tentativa nova = sessão nova do dev; a marca e a contagem das voltas na sessão guardada eram da anterior.
    delete fase.voltaNaSessao
    delete fase.voltasNaSessao
    // 17/11: rodar de novo é a chance de entregar; a junção (ou o merge desfeito) grava o marcador outra vez se continuar sem entregar.
    delete fase.naoEntregou
    // G.29 melhorias por agente, bloco 1: a verificação mecânica é DA TENTATIVA — a da anterior já foi julgada, e deixá-la aqui
    // faria `julgar_fase` recusar (ou aceitar) a tentativa nova com a medida velha. `executar_fase` grava a nova depois do dev.
    delete fase.verificacao
    // Avaliação de 30/10 (C3): o teste da fase também é da tentativa.
    // 04/11: antes de zerar, guarda se o teste falhou: só isso sobe o modelo da tentativa seguinte (`tentativaParaOModelo`).
    // 17/11: o teste cortado no teto não falhou (não terminou): não sobe o modelo da tentativa seguinte.
    const codigoDoTeste = fase.testeDaFase?.codigo
    if (typeof codigoDoTeste === 'number' && codigoDoTeste !== 0 && !fase.testeDaFase?.cortadoNoTeto) fase.testeAnteriorFalhou = true
    else delete fase.testeAnteriorFalhou
    delete fase.testeDaFase
    // Zerado A CADA TENTATIVA — ver `Fase.observacoesNaTentativa`. A evidência
    // da tentativa que falhou já foi julgada; aproveitá-la para aprovar a
    // seguinte é o "julgou sem olhar" que a trava existe para impedir.
    fase.observacoesNaTentativa = 0
    // G.25 §12 item 2 — a hora que a recusa "já está em curso" (podeExecutarFase)
    // cita. Sobrescrita a cada tentativa nova, como `observacoesNaTentativa`.
    fase.emCursoDesde = horaAgora()
    // 09/11: o instante exato, para `julgar_fase` conferir `arquivos_mudados` pela data de modificação (fase fora do git ou que já commitou).
    fase.emCursoDesdeIso = new Date().toISOString()
    // A fase roda de novo: a espera da triagem acabou (ou nunca foi desta decisão).
    delete fase.aguardaTriagem
    delete fase.aguardaTriagemDesde
    // O impasse era da tentativa anterior (`executar_fase` já o leu para não subir o modelo); esta começa limpa.
    delete fase.impasse
    this.salvar(a)
    this.avisar(a)
    this.apendar(
      a,
      `\n### Fase ${numero} · tentativa ${fase.tentativa} (${horaAgora()})\n\n**Instrução:** ${instrucao.trim()}\n`
    )
    // O PLAN.md é o que o Jean leu e aprovou — não é reescrito. Quando o
    // disparo troca a instrução da fase, o texto aprovado fica intacto ali e
    // esta é a marca de que a que RODOU foi outra (o defeito medido em
    // 2026-09-08: uma trava de 360 minutos virou 1440 no disparo e o PLAN.md
    // continuou dizendo 360 para sempre).
    if (instrucao.trim() !== instrucaoAprovada.trim()) {
      this.apendar(
        a,
        `\n### Fase ${numero} · instrução trocada no disparo (${horaAgora()})\n\nO plano aprovado dizia:\n\n${instrucaoAprovada.trim()}\n\nO que de fato rodou:\n\n${instrucao.trim()}\n`,
        ARQUIVO_PLANO
      )
    }
  }

  /**
   * Abre sozinha a PRÓXIMA fase pendente quando ela é de AMBIENTE (sem executor) e já pode começar (dependências ok, atividade
   * executando) — o que `executar_fase` faria para uma fase assim, com a instrução do plano. Devolve a fase aberta, ou `null`
   * quando não se aplica: a próxima pendente é de código, está bloqueada por dependência, ou não há plano em execução.
   *
   * Por que existe (25/10, REIN, fase 4 "Publicar o Web em homologação"): a Arquiteta rodou `publicar_no_ambiente` com a fase
   * ainda `pendente`; o trabalho estava feito e provado, mas `marcar_fase ok` foi recusado ("não está em curso"), ela abriu a
   * fase com `executar_fase` e o `marcar_fase` foi recusado de novo ("sem ter olhado o projeto nesta tentativa" — a observação
   * da publicação não contava para uma fase que ainda não existia). O trabalho de uma fase de ambiente É a chamada da
   * ferramenta, então a chamada abre a fase; `registrarObservacao` logo em seguida a credita na tentativa recém-aberta.
   */
  abrirFaseDeAmbienteSePronta(): Fase | null {
    const a = this.obterAtiva()
    if (!a) return null
    const proxima = a.fases.find((f) => f.estado === 'pendente')
    if (!proxima || proxima.tipo !== 'ambiente') return null
    if (!this.podeExecutarFase(proxima.numero).ok) return null
    this.marcarFaseEmCurso(proxima.numero, proxima.instrucao)
    return this.obterAtiva()?.fases.find((f) => f.numero === proxima.numero) ?? proxima
  }

  /**
   * Conta que a arquiteta OLHOU o projeto — chamada por `observar_projeto`
   * (item 6, ver `Fase.observacoesNaTentativa`).
   *
   * **Incrementa em TODAS as fases `em-curso`, e a decisão é do paralelo.**
   * Quando `executar_fases` roda um conjunto, várias fases ficam `em-curso` ao
   * mesmo tempo e uma observação não pertence claramente a nenhuma: o comando é
   * um só, e a classe não tem como saber a qual worktree a arquiteta estava
   * olhando (nem deve inventar — seria um segundo lugar afirmando o que só ela
   * sabe, §0.3.2). Das saídas possíveis, esta é a defensável:
   *
   * - creditar todas assume que ela está colhendo evidência do conjunto, que é
   *   o que o item 4 do contrato manda fazer de qualquer forma ("colha evidência
   *   POR FASE"), e o preço do erro é uma trava frouxa demais no paralelo;
   * - creditar nenhuma travaria o paralelo inteiro sem saída (nenhuma fase
   *   jamais acumularia observação) — falso positivo garantido;
   * - creditar "a primeira" ou "a última" seria escolher uma fase por acaso e
   *   deixar as outras travadas por acaso, que é pior que qualquer das duas.
   *
   * A trava é contra julgar sem olhar NADA, não contra distribuir mal o crédito
   * entre fases simultâneas. No caminho comum (`executar_fase`, uma fase de cada
   * vez) o crédito é exato.
   *
   * Devolve quantas fases foram creditadas — zero é resposta normal (ela pode
   * estar observando o projeto antes de qualquer fase começar, ou entre fases).
   */
  registrarObservacao(): number {
    const a = this.obterAtiva()
    if (!a) return 0
    const emCurso = a.fases.filter((f) => f.estado === 'em-curso')
    if (!emCurso.length) {
      // G.25 §15 item 5 (rodada 4i, item b) — nenhuma fase em-curso para
      // creditar (`Fase.observacoesNaTentativa`) não é "observação
      // perdida": é o caso comum de `ja_existia` sem executor, quando ela
      // observa o projeto ANTES de marcar qualquer fase. Conta à parte, pela
      // atividade inteira (ver `Atividade.observacoesForaDeFase`).
      a.observacoesForaDeFase = (a.observacoesForaDeFase ?? 0) + 1
      this.salvar(a)
      return 0
    }
    for (const f of emCurso) f.observacoesNaTentativa = (f.observacoesNaTentativa ?? 0) + 1
    this.salvar(a)
    return emCurso.length
  }

  /** Guarda o `sessionId` do executor para a fase seguinte retomar a MESMA sessão. */
  gravarSessaoExecutor(sessaoId: string | null): void {
    const a = this.obterAtiva()
    if (!a) return
    a.sessaoExecutor = sessaoId
    this.salvar(a)
  }

  /**
   * G.25 §8 alavanca 5: guarda o `sessionId` e o `modelo` DESTA fase — ao
   * contrário de `gravarSessaoExecutor` (a sessão da atividade inteira, sem
   * relação com dependência), este é por FASE, e é o que permite a fase
   * seguinte decidir se pode retomar (ver `Fase.sessionId`).
   *
   * `motivo` (G.28 §3 E9) — por que este modelo (`modeloSugeridoParaFase`,
   * arquiteta.ts, ou "pedido pela Arquiteta, acima do sugerido"). Opcional:
   * quem chama sem ele (nenhum código hoje) deixa `Fase.modeloMotivo`
   * ausente, igual a uma fase gravada antes desta mudança.
   */
  /**
   * PENDENCIAS-V3 1.33 (BH): a tentativa em curso da fase terminou em IMPASSE do dev. Só marca (e deixa a linha no `historico.md`): quem
   * decide o que fazer é o techlead, que recebe o texto do impasse de `executar_fase`, e a Arquiteta, na triagem.
   */
  gravarImpasseDaFase(numero: number, impasse: ImpassePersistido): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    fase.impasse = impasse
    this.salvar(a)
    this.avisar(a)
    this.apendarNaFase(
      a,
      numero,
      fase.tentativa,
      `\n**Impasse do dev (${impasse.motivo}, ${impasse.minutos} min):** ${impasse.narracao.replace(/\s+/g, ' ').trim().slice(0, 500)}\n`
    )
  }

  /**
   * 15/11 (1.5): o recado do techlead depois de uma reprovação por ajuste volta à MESMA sessão do dev. A fase reabre em curso SEM tentativa nova
   * (a que o ajuste devolveu segue a mesma) e sem trocar a instrução; verificação, teste e observações são da volta, como numa tentativa.
   */
  reabrirNaMesmaSessao(numero: number): void {
    const a = this.obterAtiva()
    const fase = a?.fases.find((f) => f.numero === numero)
    if (!a || !fase) return
    fase.estado = 'em-curso'
    delete fase.voltaNaSessao
    fase.voltasNaSessao = (fase.voltasNaSessao ?? 0) + 1
    delete fase.verificacao
    delete fase.testeDaFase
    fase.observacoesNaTentativa = 0
    fase.emCursoDesde = horaAgora()
    fase.emCursoDesdeIso = new Date().toISOString()
    delete fase.aguardaTriagem
    delete fase.aguardaTriagemDesde
    delete fase.impasse
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n_Fase ${numero}: o recado do techlead voltou à sessão do dev (volta ${fase.voltasNaSessao}, ${horaAgora()}) — mesma tentativa ${fase.tentativa}._\n`)
  }

  /** 15/11 (1.2): a linha no registro da atividade quando a falha nova da verificação volta ao dev na mesma sessão (sem tentativa nova). */
  registrarVerificacaoDevolvida(numero: number, volta: number, comandos: readonly string[]): void {
    const a = this.obterAtiva()
    if (!a) return
    this.apendar(a, `\n_Fase ${numero}: a verificação do projeto voltou ao dev na mesma sessão (volta ${volta}, ${horaAgora()}): ${comandos.map((c) => `\`${c}\``).join(', ')}._\n`)
  }

  /** 08/11: a resposta do techlead à dúvida do dev retoma a fase sem `marcarFaseEmCurso` (não é tentativa nova): só a marca da dúvida sai. */
  limparImpasseDaFase(numero: number): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase?.impasse) return
    delete fase.impasse
    this.salvar(a)
    this.avisar(a)
  }

  gravarSessionIdDaFase(numero: number, sessionId: string | null, modelo: string, motivo?: string): void {
    const a = this.obterAtiva()
    if (!a) return
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return
    if (sessionId) fase.sessionId = sessionId
    fase.modelo = modelo
    if (motivo) fase.modeloMotivo = motivo
    this.salvar(a)
  }

  /**
   * Grava a branch `feat/<slug>` criada a partir da base do `ambiente`
   * (Fase 6 do G.8.8a) — chamada por `aprovar_plano` DEPOIS de o `git
   * checkout -B` já ter dado certo (ver `criarBranchDaAtividade` em
   * `arquiteta.ts`). Esta classe não roda `git`: quem executa o comando e só
   * chama isto no sucesso é quem tem o helper `git()`.
   */
  gravarBranch(branch: string): void {
    const a = this.obterAtiva()
    if (!a) return
    a.branch = branch
    this.salvar(a)
  }

  /** Fase 3 do plano multi-repo: soma repositórios ao mapa de branches da atividade. */
  /** docs/PLANO-MERGE-MULTI-REPO.md §2.4: o merge na base, por repositório, depois do ok do Jean. */
  gravarMerges(porRepositorio: Record<string, { base: string; sha: string; em: string }>): void {
    const a = this.obterAtiva()
    if (!a) return
    a.merges = { ...(a.merges ?? {}), ...porRepositorio }
    this.salvar(a)
  }

  gravarBranches(porRepositorio: Record<string, string>): void {
    const a = this.obterAtiva()
    if (!a) return
    a.branches = { ...(a.branches ?? {}), ...porRepositorio }
    const nomes = new Set(Object.values(a.branches))
    if (nomes.size === 1) a.branch = [...nomes][0]
    this.salvar(a)
  }

  /** Bloco 6: grava de onde a branch nasce em cada repositório que não parte da base (ver `Atividade.partirDe`). */
  gravarPartirDe(porRepositorio: Record<string, string>): void {
    const a = this.obterAtiva()
    if (!a || !Object.keys(porRepositorio).length) return
    a.partirDe = { ...(a.partirDe ?? {}), ...porRepositorio }
    this.salvar(a)
    this.apendar(
      a,
      `\n## Branch parte de outra branch (${horaAgora()})\n\n${Object.entries(a.partirDe).map(([repo, ref]) => `- ${repo}: a branch da atividade nasce de \`origin/${ref}\`, não da base`).join('\n')}\n\nO merge e a publicação do fim continuam indo para a base de sempre.\n`
    )
  }

  /**
   * Decisão do Jean (2026-10-24, bloco 6): trocar o NOME da branch sem cancelar a atividade. Antes, para mudar
   * o nome, a Arquiteta cancelou e abriu outra — e o Jean viu "cancelada" sem entender. Só vale antes do ok do plano
   * (estados `spec`, `plano` e `aguardando-ok`): depois dele a branch existe nos clones, as fases commitam nela e a
   * publicação a leva para o remoto. Esta classe não roda `git`: quem renomeia a branch local nos clones (quando
   * ela já existe) é `renomearBranchDaAtividade`, em `arquiteta.ts`, e só chama isto no sucesso.
   */
  renomearBranch(nova: string): { ok: boolean; mensagem: string; anterior?: string } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
      return {
        ok: false,
        mensagem: `a atividade está em "${a.estado}": o nome da branch só muda antes do ok do plano (depois dele a branch existe nos clones e as fases commitam nela).`
      }
    }
    const anterior = a.branchPedida ?? a.branch ?? branchPadraoDaAtividade(a.slug)
    a.branchPedida = nova
    if (a.branch) a.branch = nova
    if (a.branches) a.branches = Object.fromEntries(Object.keys(a.branches).map((repo) => [repo, nova]))
    this.salvar(a)
    this.apendar(a, `\n## Branch renomeada (${horaAgora()})\n\n\`${anterior}\` → \`${nova}\`, antes do ok do plano.\n`)
    return { ok: true, mensagem: `branch da atividade: \`${anterior}\` → \`${nova}\``, anterior }
  }

  /**
   * G.22 — grava o `ambiente` que a atividade HERDOU (projeto com
   * `deploy: autonomo` e um só ambiente, ver `criarBranchDaAtividade` em
   * arquiteta.ts): sem ambiente não há branch da atividade, e sem branch o
   * trabalho não tem como chegar à produção.
   */
  gravarAmbiente(ambiente: string): void {
    const a = this.obterAtiva()
    if (!a || a.ambiente) return
    a.ambiente = ambiente
    this.salvar(a)
  }

  /** Soma o custo da sessão que rodou a fase (executor OU review — ver `custoFasesUsd`) — a atividade acumula o próprio total das FASES. */
  /**
   * Custo ao vivo (2026-10-19): a estimativa do total enquanto a atividade
   * roda — fases fechadas + fases em curso + condução até agora. A tela mostra
   * isto com "≈" até o concluir gravar o número de verdade.
   */
  gravarCustoAoVivo(usd: number): void {
    const a = this.obterAtiva()
    if (!a || !Number.isFinite(usd)) return
    const arredondado = Math.round(usd * 100) / 100
    if (a.custoAoVivoUsd === arredondado) return
    a.custoAoVivoUsd = arredondado
    a.custoAoVivoEm = new Date().toISOString()
    this.salvar(a)
  }

  somarCusto(custoUsd: number): void {
    const a = this.obterAtiva()
    if (!a || custoUsd <= 0) return
    a.custoFasesUsd += custoUsd
    this.salvar(a)
  }

  /**
   * Registra a estimativa do custo de CONDUÇÃO — o turno da própria
   * arquiteta (ver `custos.ts` e o comentário de `custoConducaoUsd`).
   *
   * ATRIBUI, não incrementa — ao contrário de `somarCusto`. A diferença é o
   * que cada chamador tem em mãos: `somarCusto` recebe o custo de UMA
   * sessão-filha que acabou de terminar (soma faz sentido, cada fase é um
   * incremento novo); aqui `usd` já é o TOTAL acumulado do turno inteiro até
   * agora, vindo de `custoDaConducaoUsd()` — somar aqui contaria o mesmo
   * turno em cima de si mesmo a cada chamada.
   */
  registrarCustoConducao(usd: number): void {
    const a = this.obterAtiva()
    if (!a || usd < 0) return
    a.custoConducaoUsd = usd
    this.salvar(a)
  }

  /**
   * G.24 A4: acrescenta ao histórico de perguntas respondidas desta
   * atividade (ver o comentário de `perguntasRespondidas`). Limitado às 40
   * mais recentes — o suficiente para qualquer atividade real, e um teto
   * evita que uma atividade muito longa faça o `atividade.json` crescer sem
   * fim por causa de um campo que existe para comparar, não para arquivar.
   */
  registrarPerguntaRespondida(resumo: string, resposta: string): void {
    const a = this.obterAtiva()
    if (!a) return
    const lista = a.perguntasRespondidas ?? []
    lista.push({ resumo, resposta, em: new Date().toISOString() })
    a.perguntasRespondidas = lista.slice(-40)
    this.salvar(a)
  }

  /** 14/12: guarda a decisão tomada por prazo (ver `decisoesPorPrazo`). Mesmo teto de 40 de `perguntasRespondidas`. */
  registrarDecisaoPorPrazo(d: DecisaoPorPrazo): void {
    const a = this.obterAtiva()
    if (!a) return
    a.decisoesPorPrazo = [...(a.decisoesPorPrazo ?? []), d].slice(-40)
    this.salvar(a)
  }

  /**
   * O julgamento é da arquiteta, sobre evidência — nunca sobre o resumo do
   * executor (docs/G7.6-ATIVIDADES.md §1). `falhou` NÃO avança: sobe a
   * tentativa e a mesma fase volta a poder ser executada (v2, v3…).
   */
  marcarFase(
    numero: number,
    resultado: 'ok' | 'falhou',
    evidencia: string,
    /**
     * O que a evidência revelou além do passou/falhou.
     *
     * Campo, não recomendação — pelo mesmo motivo que o `teste` da fase virou
     * campo: **prosa se esquece.** A §6.4 já dizia o que fazer com trabalho que
     * aparece no meio, e as ferramentas já existiam, mas no primeiro ciclo real
     * (2026-08-31) ela viu um achado na evidência, chamou de "fora de escopo"
     * em prosa e seguiu — só usou `registrar_sub_atividade` na sessão seguinte,
     * quando releu. Nada tinha perguntado.
     *
     * Não força a decisão certa: "nada" é resposta legítima. Força a pergunta.
     */
    achados: string,
    /**
     * G.25 §10 item 9 (rodada 4d) — o executor relatou que a fase JÁ ESTAVA
     * PRONTA antes de começar (código já existia, feito em outra atividade
     * ou fora do ciclo). `true` grava `Fase.origem = 'ja-existia'`: a fase
     * continua indo para `ok` do mesmo jeito (a trava da evidência abaixo
     * não muda — "já existia" TAMBÉM precisa de evidência, não é desculpa
     * para pular a observação), mas o boletim de `concluir_atividade` conta
     * ela à parte ("N já existiam"), em vez de somar como entregue nesta
     * atividade. Ver o item 4 da metodologia.
     */
    jaExistia?: boolean
  ): { ok: boolean; mensagem: string; jaEstavaOk?: boolean } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero}` }
    // G.25 §10 item 8 (rodada 4d): a SEGUNDA chamada para a mesma fase, já
    // `ok`, com o MESMO resultado ('ok') não é erro — é a arquiteta
    // confirmando o que já sabe (ex.: perdeu o fio depois de uma compactação
    // e tentou marcar de novo). Antes disto ela caía direto no "não está em
    // curso" — recusa técnica correta, mas que lê como falha quando na
    // verdade ela só chegou tarde. Diverge (pede "falhou" numa fase já
    // fechada `ok`) continua sendo erro: não dá para desfazer um veredito
    // por aqui — se um achado NOVO reabriu a dúvida, é fase nova.
    if (fase.estado === 'ok') {
      // G.25 §15 item 5 (rodada 4i, item b): `ja_existia` não se aplica a
      // uma fase que JÁ fechou "ok" — ou ela foi entregue de verdade nesta
      // atividade (marcar `ja_existia` agora mentiria sobre a origem), ou já
      // foi marcada "já existia" antes (repetir não muda nada e só confunde
      // o boletim). Recusa ANTES do "confirma de novo" abaixo, que é para
      // quem chama sem `ja_existia` só para confirmar o que já sabe.
      if (jaExistia) {
        return {
          ok: false,
          mensagem: `a fase ${numero} ("${fase.nome}") já está ok (marcada às ${fase.concluidaEm ?? '?'}) — "ja_existia" não se aplica a uma fase que já fechou. Chame marcar_fase sem esse campo para só confirmar.`
        }
      }
      if (resultado === 'ok') {
        return {
          ok: true,
          // `jaEstavaOk: true` — o chamador (arquiteta.ts) usa isto para NÃO
          // disparar de novo o review de fundo (`revisorDeFundo.aoFaseOk`):
          // nada mudou nesta chamada, não há diff novo para revisar.
          jaEstavaOk: true,
          mensagem: `a fase ${numero} ("${fase.nome}") já está ok (marcada às ${fase.concluidaEm ?? '?'}) — siga.`
        }
      }
      return {
        ok: false,
        mensagem: `a fase ${numero} ("${fase.nome}") já está ok (marcada às ${fase.concluidaEm ?? '?'}) — não dá para marcar "falhou" depois de "ok" por aqui. Se um achado NOVO revelou um problema real nela, reabra-a com reabrir_fase (o motivo fica registrado e a tentativa soma) em vez de abrir uma fase nova para corrigi-la; marcar_fase não desfaz um veredito já gravado.`
      }
    }
    // G.25 §15 item 5 (rodada 4i, item b): `ja_existia: true` com
    // `resultado: 'ok'` é aceito numa fase que NUNCA começou (`pendente`) —
    // sem isso a arquiteta era obrigada a gastar um executor por fase só
    // para ganhar o direito de dizer que não precisava (a reexecução do
    // §15, seis executores para zero linhas). Fora desse caso exato — sem
    // `ja_existia`, ou `resultado: 'falhou'` — continua recusado do jeito de
    // sempre: não dá para julgar uma fase que nunca rodou.
    const jaExistiaSemExecutor = jaExistia === true && resultado === 'ok' && fase.estado === 'pendente'
    // Rodada 0 dos vendedores (08/11): o techlead quis fechar sem objeto as fases 3 e 4 (pendentes) sem `ja_existia`, levou a recusa
    // seca, e dois devs rodaram à toa para "ganhar" o direito de fechá-las. A recusa diz a saída.
    if (fase.estado !== 'em-curso' && !jaExistiaSemExecutor)
      return {
        ok: false,
        mensagem:
          fase.estado === 'pendente' && resultado === 'ok'
            ? `a fase ${numero} não está em curso (nunca rodou). Se ela não tem objeto (o que pede já existe, ou uma decisão a dispensou), feche-a SEM executor: a mesma chamada com ja_existia: true e o porquê no veredito. Se tem trabalho, rode-a com executar_fase.`
            : `a fase ${numero} não está em curso`
      }

    // A TRAVA DA EVIDÊNCIA (item 6 — ver `Fase.observacoesNaTentativa` para a
    // medição e a pesquisa que a pediram).
    //
    // Só no veredito `'ok'`, e é assimétrico de propósito: aprovar sem olhar
    // deixa um defeito passar e a atividade segue por cima dele; reprovar sem
    // olhar custa uma tentativa a mais da mesma fase, que é caro mas visível, e
    // travar a reprovação empurraria para o `ok` quem só quer sair do lugar.
    //
    // **Não há exceção para fase cujo `teste` "se responde pelo relato".** O
    // item 4 do contrato é explícito que o relato do executor não basta — quem
    // julga é ela, com evidência crua. Uma exceção aqui seria o contrato dizendo
    // uma coisa e a trava permitindo a outra.
    //
    // G.25 §15 item 5 (rodada 4i, item b): `jaExistiaSemExecutor` passa pela
    // MESMA trava — só que não há tentativa `em-curso` para creditar
    // (`Fase.observacoesNaTentativa` nunca sai de zero numa fase que não
    // rodou), então o crédito é o da ATIVIDADE inteira
    // (`Atividade.observacoesForaDeFase`, ver `registrarObservacao`): pelo
    // menos um `observar_projeto` rodado ANTES desta chamada, fora de
    // qualquer fase em curso.
    const semObservacao = jaExistiaSemExecutor ? !(a.observacoesForaDeFase ?? 0) : !(fase.observacoesNaTentativa ?? 0)
    if (resultado === 'ok' && semObservacao) {
      return {
        ok: false,
        mensagem: jaExistiaSemExecutor
          ? `você está prestes a marcar a fase ${numero} ("${fase.nome}") como "já existia" sem ter observado o projeto nenhuma vez (nenhum observar_projeto rodado fora de uma fase em curso) — rode observar_projeto (git log, git diff, ou o teste desta fase) e chame marcar_fase de novo com a saída crua na evidência.`
          : `você está prestes a aprovar a fase ${numero} ("${fase.nome}") sem ter olhado o projeto nenhuma vez nesta tentativa (v${fase.tentativa}) — o veredito seria sobre o relato do executor, e o item 4 do seu contrato diz que ele não basta.\n\n` +
            `O teste que VOCÊ escreveu para esta fase: ${fase.teste.trim()}\n\n` +
            `Rode isso com observar_projeto (o git diff, a saída do comando, o arquivo) e chame marcar_fase de novo com a saída crua na evidência. Se a evidência reprovar, "falhou" continua disponível sem esta trava.`
      }
    }

    // A tentativa a que esta evidência pertence, ANTES de uma falha somar a próxima: é o cabeçalho do `historico.md` onde ela cai.
    const tentativaDaEvidencia = fase.tentativa
    fase.evidencia = evidencia.slice(0, 2000)
    if (resultado === 'ok') {
      fase.estado = 'ok'
      // G.25 §10 item 8 — a hora que a recusa "já está ok" acima cita.
      fase.concluidaEm = horaAgora()
      // 06/11 (6.2 da REIN): a medição também leva o carimbo. Antes ela ficava sem ele para não pedir republicação, mas
      // `ehFaseDeCodigoOk` já a deixa de fora por `medicao`, e sem a hora `suiteVelhaNoMerge` nunca a via: duas medições ok e o merge
      // recusado igual nas duas.
      fase.concluidaEmIso = new Date().toISOString()
      // G.25 §10 item 9 — só grava quando `true`: `[jaExistia ? {...} : {}]`
      // deixaria `origem` sumir na segunda chamada de uma fase que nasceu
      // "já existia" mas foi confirmada de novo sem o campo — aqui simples
      // porque este é o ÚNICO lugar que atribui `origem`, uma vez por fase.
      if (jaExistia) fase.origem = 'ja-existia'
      // 7.2 da REIN (11/11): fechada sem executor, a fase não mexeu em arquivo nenhum. Sem a lista vazia, `ehFaseDeCodigoOk` a
      // contava como código novo depois da publicação, e entrega e republicação se recusavam uma à outra.
      if (jaExistiaSemExecutor) fase.arquivosTocados = []
      delete fase.impasse
    } else {
      fase.estado = 'pendente'
      // 14/11 (ponto 5 da avaliação da semana): o veredito da tentativa que falhou vai no pedido da próxima (`blocoDaTentativaAnterior`).
      // 19 de 65 retentativas da semana de 09/11 saíram com o pedido idêntico ao da anterior.
      fase.ultimaFalha = { tentativa: fase.tentativa, veredito: evidencia.trim().slice(0, 1500), em: new Date().toISOString() }
      fase.tentativa += 1
    }
    this.salvar(a)
    this.avisar(a)
    // "nada" é resposta legítima e não vira ruído no histórico.
    const achadoReal = achados.trim().toLowerCase() !== 'nada' && achados.trim().length > 0
    this.apendarNaFase(
      a,
      numero,
      tentativaDaEvidencia,
      `\n**Evidência:**\n\n\`\`\`\n${evidencia.trim().slice(0, 2000)}\n\`\`\`\n\n**Resultado:** ${resultado === 'ok' ? '✅ passou' : `❌ falhou — nova tentativa (v${fase.tentativa})`}\n` +
        // No histórico e não só no evento: o que a fase revelou é o que explica,
        // meses depois, por que apareceu uma fase 4 no meio ou de onde veio uma
        // sub-atividade. Fora do arquivo, essa ligação se perde.
        (achadoReal ? `\n**Revelou além do veredito:** ${achados.trim()}\n` : '')
    )

    const todasOk = a.fases.every((f) => f.estado === 'ok')
    return {
      ok: true,
      mensagem:
        resultado === 'ok'
          ? todasOk
            ? 'fase concluída — todas as fases estão ok, pode seguir para o review'
            : 'fase concluída — siga para a próxima'
          : `fase marcada como falha — tentativa ${fase.tentativa} está pendente`
    }
  }

  /**
   * 25/10, sobras ("o terceiro review final não revisou nada"): o review final seguinte foi RECUSADO porque o parcial da
   * fase `fase` ainda roda e a síntese não lê diff. O final que já está registrado não cobre o que veio depois dele, então
   * a conclusão fica segura pela mesma marca da fase reaberta (`reviewFinalInvalidado`) até um final novo ser gravado. Sem
   * ela, a Arquiteta podia desistir do final recusado e chamar `concluir_atividade` direto, e o parcial pendente seguia
   * sem leitura de ninguém. Só vale com a atividade em execução; devolve se gravou.
   */
  segurarConclusaoAteNovoFinal(fase: number, motivo: string): boolean {
    const a = this.obterAtiva()
    // G.29: o review final roda em `revisao` (a Arquiteta do fechamento); no fluxo antigo, em `executando`.
    if (!a || (a.estado !== 'executando' && a.estado !== 'revisao')) return false
    a.reviewFinalInvalidado = { em: new Date().toISOString(), fase, motivo: motivo.trim().replace(/\s+/g, ' ').slice(0, 200), origem: 'parcial-pendente' }
    this.salvar(a)
    return true
  }

  /**
   * G29 melhorias por agente, item 13: o review final anterior VALE (só documentação mudou desde ele, ou nada): limpa a marca de
   * "o final não viu a correção" que uma fase reaberta deixou, para o `concluir_atividade` não exigir um final que não vai rodar.
   * Devolve se havia marca a limpar.
   */
  validarFinalAnterior(): boolean {
    const a = this.obterAtiva()
    if (!a?.reviewFinalInvalidado) return false
    delete a.reviewFinalInvalidado
    this.salvar(a)
    return true
  }

  /**
   * Decisão do Jean (2026-10-26, item 5 da reavaliação): volta uma fase concluída (`ok`) para pendente, com o motivo
   * registrado. `marcarFase` não desfaz um `ok` de propósito (um veredito gravado não se apaga por engano), e sem esta
   * saída a Arquiteta abria uma fase NOVA para corrigir a concluída — o plano crescia e a fase original seguia dizendo
   * "passou". Aqui é a MESMA fase, com a tentativa somada (visível no checklist, como a que falhou) e o motivo no
   * `historico.md` e no `PLAN.md`.
   *
   * Só com a atividade em execução, e só com nenhuma fase em curso (o executor escreve na mesma árvore). Se o review
   * final já rodou, ele deixa de valer: `reviewFinalInvalidado` segura o `concluir_atividade` até um final novo.
   */
  reabrirFase(numero: number, motivo: string): { ok: boolean; mensagem: string; invalidouOFinal?: boolean; dependentes?: number[] } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    if (a.estado !== 'executando') {
      return { ok: false, mensagem: `estado atual é "${a.estado}" — só se reabre fase com o plano aprovado e a atividade em execução` }
    }
    const fase = a.fases.find((f) => f.numero === numero)
    if (!fase) return { ok: false, mensagem: `não existe a fase ${numero}` }
    if (fase.estado !== 'ok') {
      return {
        ok: false,
        mensagem: `a fase ${numero} ("${fase.nome}") está "${fase.estado}", não "ok" — só se reabre fase que já passou. ${fase.estado === 'em-curso' ? 'Ela ainda está em curso: feche-a com marcar_fase (ok ou falhou).' : 'Uma fase pendente já pode ser executada.'}`
      }
    }
    const aberta = a.fases.find((f) => f.estado === 'em-curso')
    if (aberta) {
      return { ok: false, mensagem: `a fase ${aberta.numero} ("${aberta.nome}") está em curso — feche-a (marcar_fase) antes de reabrir outra: as duas escreveriam na mesma árvore.` }
    }
    const porque = typeof motivo === 'string' ? motivo.trim().replace(/\s+/g, ' ') : ''
    if (porque.length < 10) {
      return { ok: false, mensagem: 'diga em "motivo" o que a fase deixou errado ou incompleto (pelo menos uma frase) — fica no histórico da atividade e no checklist.' }
    }
    const final = !!a.primeiroReviewFinalEm
    fase.estado = 'pendente'
    fase.tentativa += 1
    delete fase.concluidaEm
    delete fase.concluidaEmIso
    // Se a fase nasceu "já existia", a correção que vem agora é trabalho feito nesta atividade.
    // (G.29: só esta origem — `qa`/`review`/`triagem` dizem DE ONDE a fase veio, e reabri-la não muda isso.)
    if (fase.origem === 'ja-existia') delete fase.origem
    fase.observacoesNaTentativa = 0
    fase.reaberturas = [...(fase.reaberturas ?? []), { em: new Date().toISOString(), motivo: porque.slice(0, 400) }]
    if (final) a.reviewFinalInvalidado = { em: new Date().toISOString(), fase: numero, motivo: porque.slice(0, 200) }
    this.salvar(a)
    this.avisar(a)
    this.apendar(a, `\n### Fase ${numero} · reaberta (${horaAgora()})\n\n**Motivo:** ${porque}\n\nVolta a pendente: tentativa ${fase.tentativa}.${final ? ' O review final já tinha rodado e deixa de valer: precisa rodar de novo antes de concluir.' : ''}\n`)
    this.apendar(a, `\n### Fase ${numero} · reaberta (${horaAgora()})\n\nA fase estava ok e voltou a pendente (tentativa ${fase.tentativa}). Motivo: ${porque}\n`, ARQUIVO_PLANO)
    const dependentes = a.fases.filter((f) => f.estado === 'ok' && (f.depende ?? []).includes(numero)).map((f) => f.numero)
    return {
      ok: true,
      invalidouOFinal: final,
      dependentes,
      mensagem:
        `fase ${numero} ("${fase.nome}") reaberta: pendente, tentativa ${fase.tentativa}. ` +
        (final ? 'O review final que já tinha rodado deixa de valer — rode revisar_mudanca com tipo "final" de novo antes de concluir_atividade. ' : '') +
        (dependentes.length ? `As fases ${dependentes.join(', ')} dependem dela e continuam ok: confira se o que mudou as atinge (reabra-as também se sim). ` : '') +
        `Execute a fase de novo com executar_fase.`
    }
  }

  /**
   * O achado que serve a OUTRO objetivo (etapa 8.5, §6.4): vira atividade
   * nova, **registrada e não iniciada**.
   *
   * **Por que registrar sem iniciar, e não um segundo slot de "ativa".** A
   * trava de uma atividade ativa por projeto não é burocracia: é o que impede
   * duas sessões de executor escrevendo na mesma árvore de trabalho, e é o que
   * mantém o `session.md` falando de uma coisa só. Abrir exceção para
   * sub-atividade seria criar um segundo caminho que precisa se comportar
   * igual ao primeiro — a divergência que a §0.3.2 proibiu. Então a
   * sub-atividade nasce completa (pasta, SPEC, vínculo dos dois lados) e
   * **fora** do que `obterAtiva` enxerga: nada muda na trava, e o achado não
   * se perde porque tem pasta em `atividades/` e linha no registro vivo de
   * dívida do projeto (`.IA/state/backlog.md`, §4.1).
   *
   * A alternativa de só anotar no `historico.md` da origem foi descartada: o
   * achado morreria junto com a pasta indo para o `backlog/`, e ninguém procura
   * dívida dentro de atividade encerrada.
   */
  registrarSubAtividade(
    titulo: string,
    objetivo: string,
    motivo: string,
    /** Sem esta filha, o que o Jean pediu não existe. Ver `VinculoAtividade.entregaOPedido`. */
    entregaOPedido = false,
    /**
     * Bloco 6 (2026-10-24): as branches da atividade de origem que ainda não estão na base por obra da Mikoshi
     * (o merge é do Jean). Vão para a SPEC da filha e para `Atividade.partirDeSugerido`; quem decide `partir_de`
     * é a Arquiteta, ao assumir, depois de perguntar ao Jean se ele já mergeou.
     */
    partirDeSugerido?: Record<string, string>
  ): { ok: boolean; mensagem: string; slug?: string } {
    const origem = this.obterAtiva()
    if (!origem) {
      // "Anota para depois" sem atividade em curso (21/10): antes era recusado, e a Arquiteta prometia registrar
      // "na próxima atividade" sem gravar em lugar nenhum. Agora nasce registrada, sem mãe, e espera a vez.
      const { slug, pasta } = this.novoSlug(titulo)
      const agora = new Date().toISOString()
      const solta: Atividade = {
        apelido: this.opts.projeto.apelido,
        slug,
        titulo,
        objetivo,
        estado: 'registrada',
        fases: [],
        criadaEm: agora,
        custoFasesUsd: 0,
        pasta
      }
      mkdirSync(pasta, { recursive: true })
      writeFileSync(
        join(pasta, ARQUIVO_SPEC),
        `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Origem\n\nAnotada para depois em ${agora}, sem atividade em curso. ${motivo.trim()}\n\n## Objetivo\n\n${objetivo.trim()}\n`,
        'utf8'
      )
      this.salvar(solta)
      this.marcarNoBacklogDoProjeto(solta, true)
      return {
        ok: true,
        mensagem: `atividade "${titulo}" anotada para depois em ${pasta} (estado: registrada, sem atividade de origem). Ela não começou; assumir_atividade("${slug}") começa a SPEC dela quando for a hora.`,
        slug
      }
    }
    const { slug, pasta } = this.novoSlug(titulo)
    const agora = new Date().toISOString()

    const filha: Atividade = {
      apelido: this.opts.projeto.apelido,
      slug,
      titulo,
      objetivo,
      estado: 'registrada',
      fases: [],
      criadaEm: agora,
      custoFasesUsd: 0,
      pasta,
      origem: { slug: origem.slug, titulo: origem.titulo, motivo, em: agora, entregaOPedido },
      // 22/12: a pendência nasce do mesmo card da atividade onde foi achada. Sem isto a filha abria sem o card e sem as decisões do time, e a documentação
      // do fim dela não achava o card. Só o que a origem TEM (campo ou o único número do título): nunca se inventa card.
      ...(cardDaAtividade(origem) ? { card: cardDaAtividade(origem)!.card } : {}),
      ...(partirDeSugerido && Object.keys(partirDeSugerido).length ? { partirDeSugerido } : {})
    }
    const notaDeBranch = filha.partirDeSugerido
      ? `\n\n**Branch de origem sem merge na base:** ${Object.entries(filha.partirDeSugerido).map(([repo, b]) => `\`${repo}\`: \`${b}\``).join('; ')}. O merge dela é do Jean; se ele ainda não mergeou quando esta atividade for assumida, assumir_atividade com \`partir_de\` (ex.: \`{ "${Object.keys(filha.partirDeSugerido)[0]}": "${Object.values(filha.partirDeSugerido)[0]}" }\`) faz a branch dela nascer dali, com a mudança que o achado alcança.`
      : ''

    mkdirSync(pasta, { recursive: true })
    // A SPEC da filha já nasce dizendo de onde veio: quem abrir essa pasta
    // daqui a duas semanas precisa do contexto do achado, não só do título.
    writeFileSync(
      join(pasta, ARQUIVO_SPEC),
      `# ${titulo}\n\n> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.\n\n## Origem\n\nAchado durante a atividade **${origem.titulo}** (\`${origem.slug}\`), em ${agora}.\n\n**Por que virou atividade separada, e não uma fase daquela:** ${motivo.trim()}${notaDeBranch}\n\n## Objetivo\n\n${objetivo.trim()}\n`,
      'utf8'
    )
    this.salvar(filha)
    this.marcarNoBacklogDoProjeto(filha, true)

    // O outro lado do vínculo. Gravado na MESMA chamada, de propósito: vínculo
    // que depende de uma segunda ferramenta ser lembrada é vínculo que fica
    // pela metade.
    origem.gerou = [...(origem.gerou ?? []), { slug, titulo, motivo, em: agora, entregaOPedido }]
    // Os achados do review final foram encaminhados para a atividade nova (decisão do Jean, 2026-10-22).
    if (origem.primeiroReviewFinalEm) {
      origem.achadosDoFinalAbertos = 0
      delete origem.achadosDoFinal
    }
    this.salvar(origem)
    this.apendar(
      origem,
      `\n## Achado que virou outra atividade (${horaAgora()})\n\n**${titulo}** → \`${slug}\`\n\n**Por que é outro objetivo:** ${motivo.trim()}\n\n**Objetivo dela:** ${objetivo.trim()}\n\nRegistrada, ainda não iniciada — a trava de uma atividade ativa por projeto continua valendo.\n`
    )

    return {
      ok: true,
      mensagem: entregaOPedido
        ? `sub-atividade "${titulo}" registrada em ${pasta}, vinculada a "${origem.titulo}" e marcada como A QUE ENTREGA O PEDIDO do Jean. Ela não começou e não ocupa a vaga — mas quando esta aqui fechar, você NÃO terminou: assumir_atividade("${slug}") é a continuação, não uma opção. Diga isso no gate desta atividade, para ele saber que o plano que está aprovando cobre só o caminho.`
        : `sub-atividade "${titulo}" registrada em ${pasta} (estado: registrada), vinculada a "${origem.titulo}" — ela NÃO começou e não ocupa a vaga de atividade ativa. Quando esta aqui fechar, assumir_atividade("${slug}") começa a SPEC dela, se for a hora.`,
      slug
    }
  }

  /**
   * `registrada` → `spec`: assume uma sub-atividade que estava esperando a vez.
   *
   * É aqui que a trava volta a valer — e é por isso que ela existe deste lado
   * em vez de no registro: registrar é barato e pode acontecer no meio de
   * qualquer coisa; COMEÇAR é que disputa a vaga.
   */
  assumir(slug: string): { ok: boolean; mensagem: string } {
    let ativa = this.obterAtiva()
    const a = this.lerEstado(join(this.raizAtividades, slug))
    /** A casca `recebida` que este assumir fechou (a que a web abre com "Assuma a atividade registrada X"): dela só se aproveita o card e a pasta `card/`. */
    let cascaFechada: Atividade | null = null
    // 24/10: "Assuma a atividade registrada X" chega como atividade `recebida` (a casca do pedido do Jean), e a Arquiteta tinha de
    // CANCELÁ-LA para poder assumir — uma "cancelada" com custo na Visão geral. A ponte já fecha a casca num hook antes desta
    // ferramenta (`fecharRecebidaAoAssumir`); isto é a garantia do lado do serviço: a casca fecha como respondida, vai para o
    // backlog, e o assumir segue. Só a `recebida`, e só se a registrada existe (não se fecha a casca por um slug errado):
    // qualquer outra ativa continua recusando.
    if (ativa?.estado === 'recebida' && ativa.slug !== slug && a && a.apelido === this.opts.projeto.apelido && a.estado === 'registrada') {
      this.apendar(
        ativa,
        `\n## Resultado (${horaAgora()})\n\nEra um comando, não um trabalho novo: a Arquiteta assumiu a atividade registrada \`${slug}\`.\n\n_Pedido respondido sem abrir trabalho: a atividade fechou como respondida._\n`
      )
      ativa.estado = 'concluida'
      ativa.respondida = true
      ativa.concluidaEm = new Date().toISOString()
      this.salvar(ativa)
      this.arquivarPasta(ativa)
      cascaFechada = ativa
      ativa = this.obterAtiva()
    }
    if (ativa) {
      return {
        ok: false,
        mensagem: `já existe uma atividade ativa em "${this.opts.projeto.apelido}" ("${ativa.titulo}", estado ${ativa.estado}) — conclua ou cancele antes de assumir outra`
      }
    }
    if (!a || a.apelido !== this.opts.projeto.apelido) {
      const disponiveis = this.listarRegistradas()
        .map((r) => r.slug)
        .join(', ')
      return {
        ok: false,
        mensagem: `não achei a atividade "${slug}" em ${this.raizAtividades}${disponiveis ? ` — registradas hoje: ${disponiveis}` : ''}`
      }
    }
    if (a.estado !== 'registrada') {
      return { ok: false, mensagem: `"${slug}" está no estado "${a.estado}", não "registrada"` }
    }
    // 22/12: o card da registrada. Já gravado no campo, vale. Sem ele (registrada de antes desta regra, ou criada por outro caminho), o da atividade de ORIGEM
    // e, por último, o da casca `recebida` que a web abriu para este assumir (que o tirou do título): o mesmo card que a abertura da PO leu. Sem nenhum dos
    // dois fica como estava (`cardDaAtividade` ainda procura o número no título): nunca se inventa card.
    if (!cardValido(a.card)) {
      const daOrigem = a.origem?.slug ? this.lerEstado(join(this.raizAtividades, a.origem.slug)) ?? this.lerEstado(join(this.raizBacklog, a.origem.slug)) : null
      const card = (daOrigem ? cardDaAtividade(daOrigem)?.card : undefined) ?? (cardValido(cascaFechada?.card) ? cascaFechada!.card : undefined)
      if (card !== undefined) a.card = card
    }
    // A casca guardou o retrato e as decisões do time lidos na abertura (`<pasta>/card/`) e a pasta dela foi para o backlog: sem levá-los para a registrada,
    // a guarda de `aprovar_spec` não achava as decisões (e a PO lia o retrato num caminho que mudou). Só copia o que a registrada ainda não tem.
    if (cascaFechada && existsSync(join(cascaFechada.pasta, 'card')) && !existsSync(join(a.pasta, 'card'))) {
      try {
        cpSync(join(cascaFechada.pasta, 'card'), join(a.pasta, 'card'), { recursive: true })
      } catch {
        // sem a cópia a atividade segue: a PO ainda vê o bloco da abertura, só não há guarda
      }
    }
    a.estado = 'spec'
    // A SPEC de uma registrada foi escrita pela Arquiteta: passa pelo ok do Jean (docs/PLANO-GATE-SPEC.md §2.1).
    a.exigeOkSpec = true
    a.assumidaDeRegistrada = true
    if (this.opts.soPistaVps) a.pista = 'vps'
    // G.29: a registrada nasceu na Arquiteta, mas assumi-la abre o ciclo normal — com PO, salvo perfil que dispensa (tipo e
    // porte ficam do registro; `assumir_atividade` exige declará-los de novo e `definirPerfil` recalcula).
    a.comPo = temPo(a)
    this.salvar(a)
    this.avisar(a)
    // Sai do registro de dívida e entra no session.md: deixar nos dois seria a
    // duplicação que a §0.3.1 custou caro para desfazer.
    this.marcarNoBacklogDoProjeto(a, false)
    this.marcarNoSession(a, true)
    return {
      ok: true,
      mensagem: `atividade "${a.titulo}" assumida (estado: spec)${a.origem ? `, vinda de "${a.origem.titulo}"` : ''} — pasta em ${a.pasta}. Interrogue antes de planejar, como qualquer outra, e peça o ok da SPEC (aprovar_spec) antes de definir_fases.`
    }
  }

  /**
   * Move a pasta da atividade de `atividades/` para `backlog/` — é o que
   * "finalizada" significa (G8 §4). Falha aqui não desfaz a conclusão: a
   * atividade está fechada de qualquer jeito, e a pasta parada em
   * `atividades/` é problema visível, não silencioso.
   */
  private arquivarPasta(a: Atividade): string {
    const destino = join(this.raizBacklog, a.slug)
    try {
      // G.24 A5: ANTES de mover — depois da pasta virar backlog ainda dá
      // certo (o caminho só muda de raiz), mas fazer antes deixa o
      // `antesDeArquivar` livre de saber a diferença entre as duas raízes.
      // Falha aqui nunca impede o fechamento (ver o comentário do campo);
      // é por isso que não há `try` separado: o `catch` de baixo já cobre.
      this.opts.antesDeArquivar?.(a.pasta)
      mkdirSync(this.raizBacklog, { recursive: true })
      renameSync(a.pasta, destino)
      a.pasta = destino
      this.salvar(a)
      return destino
    } catch {
      return a.pasta
    }
  }

  /** Recusa com fase aberta (a menos que seja cancelamento — ver `cancelar`). */
  /**
   * As travas do `concluir`, separadas para quem precisa conferi-las ANTES de
   * fazer algo que não volta (docs/PLANO-MERGE-MULTI-REPO.md: o merge na base
   * acontece antes de fechar — fase pendente descoberta depois do merge
   * deixaria a base com trabalho de uma atividade que nem concluiu).
   */
  impedimentoParaConcluir(consolidacao: string): string | null {
    const a = this.obterAtiva()
    if (!a) return 'sem atividade ativa'
    const aberta = a.fases.find((f) => f.estado === 'em-curso')
    if (aberta) return `a fase ${aberta.numero} ainda está em curso — feche-a (marcar_fase) antes de concluir`
    // Só `pendente`: fase que a arquiteta reprovou VOLTA para pendente com a
    // tentativa somada (ver `EstadoFase`), então o segundo ramo que havia aqui
    // — `f.estado === 'falhou'` — nunca casou com nada.
    const pendente = a.fases.find((f) => f.estado === 'pendente')
    if (pendente) return `a fase ${pendente.numero} ("${pendente.nome}") ainda não passou — conclua-a ou cancele a atividade se for abandonar`
    // G.29: atividade conduzida por agentes (`agente` gravado) só fecha pela Arquiteta do fechamento, em `revisao` ou
    // `aguardando-merge`. Sem esta trava o techlead (ou a ponte, num relançamento) concluía por cima da QA e do review final.
    // Atividade do fluxo antigo (sem `agente`) segue como sempre: a Arquiteta conduz tudo e conclui de `executando`.
    if (a.agente && (a.estado === 'executando' || a.estado === 'qa')) {
      return a.estado === 'qa'
        ? 'a QA ainda não deu o veredito — quem conclui é a Arquiteta do fechamento, depois de entregar_veredito_qa'
        : `a atividade ainda está em "executando": o techlead entrega com ${this.reviewAntesDaEntrega(a) && !a.revisaoDoCodigo?.liberadaEm ? 'entregar_para_revisao (fases de código ok; o review vem antes da publicação ou da QA)' : 'entregar_para_qa (todas as fases ok)'}, e quem conclui é a Arquiteta do fechamento, no estado "revisao"`
    }
    // PENDENCIAS-V2 item 13: na atividade com agentes há UM review final; o código que mudou depois dele (fase de correção do review,
    // ou fase reaberta) é conferido pela própria Arquiteta, por `conferir_correcao` — que apaga a marca `reviewFinalInvalidado`.
    // Com a marca de pé e código mudado, a conclusão espera a conferência; só documentação mudada não pede nada (o final vale).
    // A baixa que `conferir_correcao` dá nos achados do final (`resolvido.tipo = 'correcao'`) é aceita aqui como qualquer outra.
    if (a.agente && a.reviewFinalInvalidado) {
      const mudanca = mudancaDeCodigoDesdeOFinal(a)
      if (mudanca.codigo) {
        const fasesMudadas = mudanca.fases.length ? mudanca.fases.join(', ') : String(a.reviewFinalInvalidado.fase)
        return `o review final não viu a correção (${a.reviewFinalInvalidado.motivo}): código mudou nas fases ${fasesMudadas} depois dele. Um review final por atividade — a correção se confere com conferir_correcao (fases: [${fasesMudadas}]): a 1ª chamada devolve o diff dessas fases, a 2ª (com "conferido") grava a conferência e dá baixa nos achados citados. Só então concluir_atividade.`
      }
    }
    // Decisão do Jean (2026-10-26, item 5): fase reaberta DEPOIS do review final — o veredito dele não viu a correção.
    if (!a.agente && a.reviewFinalInvalidado?.origem === 'parcial-pendente') {
      // 25/10, sobras: o review final seguinte não fechou porque o parcial da fase ainda rodava (ver `segurarConclusaoAteNovoFinal`).
      return `o review final ainda não cobre a fase ${a.reviewFinalInvalidado.fase}: ${a.reviewFinalInvalidado.motivo} Rode revisar_mudanca com tipo "final" de novo (ele espera o parcial) antes de concluir.`
    }
    // G29 melhorias por agente, item 13 (atividade LEGADA, sem `agente`: regra de antes): o review final só se repete quando CÓDIGO
    // mudou depois dele, e no máximo uma vez (duas rodadas no total, `LIMITE_DE_REVIEWS_FINAIS_LEGADO`). Fase reaberta depois do final
    // que só mexeu em documentação não pede final novo; e com as rodadas já gastas não há outra (`revisar_mudanca` a recusa), então a
    // marca de "o final não viu a correção" não pode segurar a conclusão: o que mudou depois fica dito ao Jean em `nao_confirmado`.
    if (!a.agente && a.reviewFinalInvalidado && (a.totalReviewsFinais ?? 0) < limiteDeReviewsFinais(a) && mudancaDeCodigoDesdeOFinal(a).codigo) {
      return `a fase ${a.reviewFinalInvalidado.fase} foi reaberta depois do review final (motivo: ${a.reviewFinalInvalidado.motivo}) — o veredito dele vale para o código de antes da correção. Rode revisar_mudanca com tipo "final" de novo antes de concluir (se só documentação mudou desde o final, ela responde que o anterior vale).`
    }
    // A terceira trava, ao lado da fase em curso e da fase pendente: resposta
    // em branco sobre a consolidação é o silêncio que esta etapa existe para
    // acabar. "Nada a commitar porque X" custa uma linha e é aceito.
    if (!consolidacao.trim()) {
      return 'diga o que aconteceu na consolidação antes de concluir: o que foi commitado (branch e mensagem) ou por que não havia o que commitar — não commitar é resposta legítima, ficar em silêncio não é'
    }
    return null
  }

  concluir(
    resultado: string,
    /**
     * O que aconteceu na consolidação (item 6 do contrato): o que foi
     * commitado, ou por que não havia o que commitar.
     *
     * Campo, não recomendação — mesma lei do `achados` do `marcarFase` e do
     * `teste` da fase: **prosa se esquece, campo não.** O item 6 sempre mandou
     * rodar a suíte e commitar na branch da atividade, mas era prosa; no ciclo
     * real de 2026-08-30 ela concluiu sem commitar e sem dizer nada — o
     * arquivo produzido estava numa pasta do `.git/info/exclude`, então não
     * havia mesmo o que commitar, e essa é resposta legítima. O defeito não foi
     * não commitar: foi ninguém ficar sabendo. De fora, "concluída" e
     * "concluída sem consolidar" eram indistinguíveis.
     *
     * Não força a decisão certa — não commitar continua permitido (nada
     * versionável mudou, o projeto não usa git, o Jean pediu para não
     * commitar). Força a FRASE: alguma resposta sobre a consolidação passa a
     * existir no `historico.md` e no retorno da ferramenta, sempre.
     *
     * E este texto é a ÚNICA declaração sobre a consolidação (§0.3.2). A classe
     * não confere git de propósito: quem olha o projeto é a arquiteta, por
     * `observar_projeto`; aqui só há `fs`, e um segundo lugar afirmando o que
     * foi commitado é a divergência que a §0.3.2 proíbe.
     */
    consolidacao: string,
    /**
     * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C) — o que você (ou o
     * review final) NÃO conseguiu confirmar antes de fechar. Mesma lei do
     * `consolidacao` acima: campo obrigatório, "nada" é resposta legítima,
     * silêncio não é. Vira a terceira linha do boletim (`Boletim.
     * naoConfirmado`, shared/types.ts) e fica registrada no `historico.md` —
     * a autocrítica que antes só morava solta no `turno-fim`, ilegível de
     * fora da sessão.
     */
    naoConfirmado: string
  ): {
    ok: boolean
    mensagem: string
    boletim?: Boletim
    // G.25 §11 (rodada 4e, achado 2) — os TRÊS números crus, para quem
    // chama (`concluir_atividade`, arquiteta.ts) emitir o evento
    // `custo-final` sem precisar reler `atividade.json` do disco (`a`, lá,
    // é um snapshot tirado ANTES desta chamada — `obterAtiva()` relê o
    // arquivo a cada chamada, então não reflete o que `concluir()` acabou
    // de gravar).
    custoFasesUsd?: number
    custoConducaoUsd?: number
    custoTotalUsd?: number
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    const impedimento = this.impedimentoParaConcluir(consolidacao)
    if (impedimento) return { ok: false, mensagem: impedimento }
    const consolidado = consolidacao.trim()
    // G.24 §3.C: a mesma trava, para o que não deu para confirmar — "nada"
    // passa, branco não. `typeof` antes de `.trim()` pela mesma razão do
    // `definirFases` acima: quem chama nem sempre passa pelo schema zod
    // (`scripts/testar-avisos.mjs` chama o handler direto) — campo AUSENTE
    // precisa cair na mesma recusa que campo vazio, não estourar TypeError.
    const naoConfirmadoTrim = typeof naoConfirmado === 'string' ? naoConfirmado.trim() : ''
    if (!naoConfirmadoTrim) {
      return {
        ok: false,
        mensagem:
          'diga o que você (ou o review final) NÃO conseguiu confirmar antes de concluir — "nada" é resposta legítima quando tudo foi verificado, ficar em silêncio não é'
      }
    }

    a.estado = 'concluida'
    a.concluidaEm = new Date().toISOString()
    // NO REGISTRO também, e não só no `historico.md`: a frase é prosa para quem
    // lê a história, mas "esta atividade fechou sem commit, e por quê" é uma
    // propriedade da atividade — e propriedade se pergunta, prosa se lê. Foi a
    // suíte de evals que cobrou: o caso da consolidação queria conferir isso e
    // só tinha um markdown para procurar dentro. É a lei dos campos aplicada ao
    // nosso próprio registro.
    a.consolidacao = consolidado
    // As TRÊS parcelas, nunca só o total (ver o comentário de
    // `custoTotalUsd`): fases + condução = total, e a soma escrita AQUI, EM
    // `a.custoTotalUsd`, ANTES de `this.salvar(a)` — não só num `const
    // totalUsd` local que morria com a chamada (G.25 §11, rodada 4e, achado
    // 2: era exatamente esse o defeito — o boletim mostrava o total certo,
    // mas `atividade.json` nunca ficava com ele; quem lia o arquivo meses
    // depois só achava o custo das fases). `custoConducaoUsd` ausente
    // (atividade antiga, ou condução nunca registrada) conta como 0 e
    // aparece como tal — visível, não escondido atrás de um total que
    // parece completo.
    const conducaoUsd = conducaoDaAtividade(a)
    const totalUsd = a.custoFasesUsd + conducaoUsd
    a.custoConducaoUsd = conducaoUsd
    a.custoTotalUsd = totalUsd
    this.salvar(a)
    this.avisar(null)
    // A consolidação vem ANTES do resultado, e em seção própria: quem abrir o
    // `historico.md` daqui a meses procura "o que foi commitado nisto aqui" —
    // enterrar essa frase dentro do resumo final é como ela se perdia antes.
    // G.24 §3.C: o boletim, computado com `a` já carregando `concluidaEm`/
    // `consolidacao`/`custoTotalUsd` — reusado tanto no `historico.md`
    // quanto no retorno da ferramenta (`concluir_atividade`, arquiteta.ts),
    // para as duas nunca discordarem sobre o que aconteceu.
    const boletim = this.boletim(a, resultado, naoConfirmadoTrim)
    this.apendar(
      a,
      `\n## Consolidação (${horaAgora()})\n\n${consolidado}\n\n## Resultado (${horaAgora()})\n\n${resultado.trim()}\n\n` +
        `**Não confirmado:** ${naoConfirmadoTrim}\n\n${this.deriva(a)}\n\n` +
        `**Custo da atividade:** US$ ${totalUsd.toFixed(4)} — fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}\n`
    )

    // SAI do session.md em vez de virar um "concluída" ali: o arquivo de
    // estado fala só do presente (G8 §4). Foi acrescentando uma seção por
    // atividade fechada que o session.md do DKT virou log de 1639 linhas.
    this.marcarNoSession(a, false)
    const destino = this.arquivarPasta(a)
    // O que ela gerou é lembrado NA HORA em que a vaga de atividade ativa
    // vaga: é o único momento em que a sub-atividade registrada pode ser
    // assumida, e "o achado não se perde" depende de alguém ser avisado.
    // A FILA TEM DUAS METADES, e confundi-las já custou um pedido inteiro.
    //
    // Até 2026-09-05 esta mensagem dizia "esperando a vez... se for a hora", e
    // o "se for a hora" foi lido como "não" numa rodada em que a filha na fila
    // ERA o que o Jean tinha pedido. Ela fez o pré-requisito, registrou o resto
    // e fechou; ele pediu um comando e recebeu uma refatoração interna.
    //
    // Dívida e melhoria continuam esperando — está certo, e é a trava de uma
    // atividade ativa por projeto funcionando. O que não pode esperar é a filha
    // sem a qual o pedido não existe: para ela a vaga que acabou de abrir não é
    // oportunidade, é a continuação do trabalho.
    const pendentes = this.listarRegistradas()
    const nomear = (l: Atividade[]): string => l.map((r) => `"${r.titulo}" (${r.slug})`).join(', ')
    const doPedido = pendentes.filter((r) => r.origem?.entregaOPedido)
    const daFila = pendentes.filter((r) => !r.origem?.entregaOPedido)
    const aviso =
      (doPedido.length
        ? `\n\n⚠ O QUE O JEAN PEDIU AINDA NÃO EXISTE. ${nomear(doPedido)} foi registrada como a atividade que entrega o pedido dele, e esta que você acabou de fechar era o caminho até lá. A vaga está livre agora: chame assumir_atividade("${doPedido[0].slug}") e siga — SPEC nova, plano novo, gate novo. Parar aqui é entregar o pré-requisito e chamar de pronto.`
        : '') +
      (daFila.length
        ? `\n\nEsperando a vez neste projeto (trabalho que apareceu no caminho, não o pedido): ${nomear(daFila)} — assumir_atividade começa a SPEC de uma delas, se for a hora.`
        : '')
    return {
      ok: true,
      // A consolidação volta ECOADA no retorno, e não só gravada no arquivo: o
      // que a Mikoshi mostra ao Jean é o resultado da ferramenta, e era
      // justamente aí que "concluída" e "concluída sem consolidar" ficavam
      // iguais. Trunca porque a íntegra já está no `historico.md`.
      mensagem: `atividade "${a.titulo}" concluída — arquivada em ${destino}\n\nConsolidação: ${consolidado.slice(0, 500)}\n\n${this.deriva(a)}\n\n**Custo da atividade:** US$ ${totalUsd.toFixed(4)} — fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}${aviso}`,
      // G.24 §3.C: estruturado, para `concluir_atividade` (arquiteta.ts)
      // montar o `Aviso.boletim` sem precisar reextrair da prosa acima (a
      // mesma armadilha que o comentário de `custo`/`deriva`, ali, já evita
      // com regex — aqui nem regex é preciso, porque o dado nasce estruturado).
      boletim,
      // G.25 §11 (rodada 4e, achado 2) — os três números crus, já
      // persistidos em `a.custoTotalUsd` acima: `concluir_atividade`
      // (arquiteta.ts) usa isto para emitir `custo-final` sem reler o
      // arquivo (o `a` de lá é um snapshot velho, tirado antes desta chamada).
      custoFasesUsd: a.custoFasesUsd,
      custoConducaoUsd: conducaoUsd,
      custoTotalUsd: totalUsd
    }
  }

  /**
   * O PLANO APROVADO versus O PLANO EXECUTADO (2026-09-04).
   *
   * O gate é no plano, e é o lugar certo: o Jean decide o que vai ser feito,
   * não como. Só que depois do gate a atividade continua crescendo — o item 4
   * do contrato manda acrescentar fase quando o teste revela trabalho, e manda
   * bem. O que faltava era o número: no aceite do laboratório, cinco das nove
   * fases nasceram depois da aprovação e ele não soube de nenhuma.
   *
   * Uma frase, não um gate. Ela vai para o `historico.md` (para quem abrir a
   * pasta daqui a meses saber que o plano cresceu) e para a mensagem de retorno
   * da ferramenta, que é o que cai no contexto da arquiteta — obrigando-a a ver
   * o próprio desvio antes de escrever a história do item 7.
   *
   * Não silencia quando não há deriva: "nenhuma" é informação, e é a mesma
   * lição do item 6 (não ter o que commitar é resposta legítima, ficar calado
   * não é). De fora, "seguiu o plano" e "ninguém mediu" ficariam idênticos.
   */
  /**
   * A CONTAGEM que tanto `deriva()` quanto o `boletim()` (G.24 §3.C) usam —
   * extraída para as duas nunca poderem discordar sobre o mesmo plano
   * (§0.3.2). `acrescentadaEm` presente é a marca de "não estava no plano
   * aprovado" (ver o comentário do campo, acima) — não é preciso um `origem`
   * novo: quem entra por `acrescentarFases` é sempre depois do gate, e é
   * disso que as duas contagens precisam.
   */
  private contagemDeriva(a: Atividade): {
    originais: number
    acrescentadas: number
    retrabalho: number
    filhas: number
    jaExistiam: number
    dispensadas: number
  } {
    const acrescentadas = a.fases.filter((f) => f.acrescentadaEm).length
    const originais = a.fases.length - acrescentadas
    const retrabalho = a.fases.reduce((s, f) => s + Math.max(0, (f.tentativa || 1) - 1), 0)
    const filhas = a.gerou?.length ?? 0
    // G.25 §10 item 9 — fases marcadas `ok` com `origem: 'ja-existia'`
    // (`marcar_fase` com `ja_existia: true`): contadas à parte para o
    // boletim não dizer "N aprovadas" como se as N tivessem sido ENTREGUES
    // nesta atividade, quando na verdade já estavam prontas antes dela.
    const jaExistiam = a.fases.filter((f) => f.origem === 'ja-existia').length
    // 16/11: as dispensadas pela triagem "encerrar sem código" também ficam `ok`, mas não foram entregues nem existiam: contam à parte.
    const dispensadas = a.fases.filter((f) => f.dispensada).length
    return { originais, acrescentadas, retrabalho, filhas, jaExistiam, dispensadas }
  }

  /**
   * G.28 §3 E5 — quantos `Criterio.id` de `a.criterios` estão citados no
   * `atende` de ao menos uma fase `ok` (fase pendente ou em-curso não conta:
   * "coberto" é evidência julgada, não plano). Usado só pelo `boletim()`
   * ("N de M" — ver `Boletim.criterios`, shared/types.ts); a LISTA completa
   * dos critérios, para `revisar_mudanca` tipo final pedir o veredito por
   * critério, é `a.criterios` direto (campo público de `Atividade`).
   */
  private criteriosCobertos(a: Atividade): number {
    const ids = new Set((a.criterios ?? []).map((c) => c.id))
    const atendidos = new Set(a.fases.filter((f) => f.estado === 'ok').flatMap((f) => f.atende ?? []))
    return [...ids].filter((id) => atendidos.has(id)).length
  }

  private deriva(a: Atividade): string {
    const { originais, acrescentadas, retrabalho, filhas } = this.contagemDeriva(a)
    if (!acrescentadas && !retrabalho && !filhas) {
      return `**Deriva do plano:** nenhuma — as ${originais} fase(s) aprovadas foram as ${originais} executadas.`
    }
    const partes = [`${originais} fase(s) no plano aprovado`]
    if (acrescentadas) partes.push(`${acrescentadas} acrescentada(s) depois do gate`)
    if (retrabalho) partes.push(`${retrabalho} repetição(ões) de fase`)
    if (filhas) partes.push(`${filhas} sub-atividade(s) gerada(s)`)
    return `**Deriva do plano:** ${partes.join(', ')}.`
  }

  /** `criadaEm` → `concluidaEm` (ou agora, se ainda ausente) em "HH:MM" — a duração da atividade inteira, para o boletim (G.24 §3.C). */
  private duracaoHM(a: Atividade): string {
    const inicio = Date.parse(a.criadaEm)
    const fim = Date.parse(a.concluidaEm ?? new Date().toISOString())
    if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim < inicio) return '—'
    const totalMin = Math.round((fim - inicio) / 60000)
    const pad = (n: number): string => String(n).padStart(2, '0')
    return `${pad(Math.floor(totalMin / 60))}:${pad(totalMin % 60)}`
  }

  /**
   * O BOLETIM DE ENTREGA (G.24 §3.C, docs/G24-ANALISE-DE-USO-E-UX.md §3.C) —
   * as quatro linhas fixas que `concluir_atividade` (arquiteta.ts) manda para
   * `opts.avisar`. Chamado de DENTRO de `concluir()`, com `a` já tendo
   * `concluidaEm`/`consolidacao` gravados (para a duração e o custo saírem
   * certos), mas ANTES de `arquivarPasta` — não que isso mude o cálculo (só a
   * pasta muda de raiz), mas porque é onde `concluir()` já está no meio do
   * trabalho.
   *
   * `pronto`/`naoConfirmado` chegam CRUS (só `.trim()`) — truncar para caber
   * num balão de chat é decisão de APRESENTAÇÃO, e mora em `arquiteta.ts`
   * (`truncarNaFrase`, já usado ali para o resto do aviso); esta classe só
   * declara os fatos.
   */
  private boletim(a: Atividade, resultado: string, naoConfirmado: string): Boletim {
    const { originais, acrescentadas, retrabalho, jaExistiam, dispensadas } = this.contagemDeriva(a)
    // G.25 §11 (rodada 4e, achado 2) — a essa altura `concluir()` já
    // atribuiu `a.custoTotalUsd = custoFasesUsd + conducaoUsd` (ANTES de
    // chamar este método) — usar `a.custoTotalUsd` aqui de novo SOMARIA a
    // condução duas vezes. `custoFasesUsd` é a fonte para a parcela de
    // fases; o total volta a ser calculado igual, não lido de `a.custoTotalUsd`.
    const conducaoUsd = conducaoDaAtividade(a)
    const totalUsd = a.custoFasesUsd + conducaoUsd
    return {
      pronto: resultado.trim(),
      // G.25 §10 item 9 — "N já existia(m)" só entra quando > 0 (mesma régua
      // de `nits`/`producao`/`criterios`, abaixo: campo aditivo, nunca "0 já
      // existiam" poluindo o caso comum). Sem isto, "3 fase(s) aprovada(s)"
      // lia como "3 entregues" mesmo quando o executor não fez nada nas três.
      doPlano: `${Math.max(0, originais - dispensadas)} fase(s) aprovada(s), ${acrescentadas} acrescentada(s) pelo review, ${retrabalho} refeita(s)${jaExistiam ? `, ${jaExistiam} já existia(m)` : ''}${dispensadas ? `, ${dispensadas} dispensada(s) pela triagem (não rodaram)` : ''}`,
      naoConfirmado: naoConfirmado.trim(),
      custoTempo: `US$ ${totalUsd.toFixed(4)} (fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}) em ${this.duracaoHM(a)}`,
      // G.27 §3 — a linha OPCIONAL: só existe quando `registrarPolimento`
      // gravou algum nit nesta atividade (`Fase`/nit não têm ligação — é a
      // atividade inteira que acumula). Ausente quando zero, mesma régua de
      // `producao` (G.25 §9, R4d, item 6): campo opcional, nunca linha vazia.
      ...(a.nitsGuardados ? { nits: `${a.nitsGuardados} nits guardados em ${ARQUIVO_REVIEW}` } : {}),
      // G.28 §3 E5 — "N de M": M é `a.criterios.length`; N é quantos `id`
      // aparecem no `atende` de ao menos uma fase `ok` (fase que nunca
      // rodou, ou que ainda está pendente/em-curso, não conta como cobertura
      // de verdade — só evidência julgada conta). Ausente quando a atividade
      // não tem critérios numerados (SPEC sem "Como saber que ficou certo"
      // extraível) — mesma régua de `nits`/`producao`: campo opcional, nunca
      // linha "0 de 0".
      ...(a.criterios?.length ? { criterios: `${this.criteriosCobertos(a)} de ${a.criterios.length}` } : {})
    }
  }

  /** Encerra sem concluir — a história do que foi tentado fica registrada (não é apagada). */
  cancelar(motivo: string): {
    ok: boolean
    mensagem: string
    // G.25 §11 (rodada 4e, achado 2) — mesmo motivo de `concluir()`: os três
    // números crus, já persistidos em `a.custoTotalUsd`, para quem chama
    // (`cancelar_atividade`, arquiteta.ts) emitir `custo-final` sem reler o
    // disco.
    custoFasesUsd?: number
    custoConducaoUsd?: number
    custoTotalUsd?: number
  } {
    const a = this.obterAtiva()
    if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
    a.estado = 'cancelada'
    a.concluidaEm = new Date().toISOString()
    // G.24 A3: as TRÊS parcelas aqui também — cancelar não é menos custo do
    // que concluir, só é menos entrega. `custoConducaoUsd` já deve ter sido
    // gravado por `registrarCustoConducao` (ver `cancelar_atividade` em
    // `arquiteta.ts`), chamado antes desta função, exatamente como
    // `concluir` já fazia. G.25 §11: `a.custoTotalUsd` é atribuído ANTES do
    // `this.salvar(a)` (mesma correção de `concluir()`) — sem isto o total
    // nunca chegava a ser gravado no arquivo.
    const conducaoUsd = conducaoDaAtividade(a)
    const totalUsd = a.custoFasesUsd + conducaoUsd
    a.custoConducaoUsd = conducaoUsd
    a.custoTotalUsd = totalUsd
    this.salvar(a)
    this.avisar(null)
    this.apendar(
      a,
      `\n## Cancelada (${horaAgora()})\n\n${motivo.trim()}\n\n` +
        `**Custo da atividade:** US$ ${totalUsd.toFixed(4)} — fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}\n`
    )
    this.marcarNoSession(a, false)
    const destino = this.arquivarPasta(a)
    return {
      ok: true,
      mensagem: `atividade "${a.titulo}" cancelada — arquivada em ${destino}\n\n**Custo da atividade:** US$ ${totalUsd.toFixed(4)} — fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${conducaoUsd.toFixed(4)}`,
      custoFasesUsd: a.custoFasesUsd,
      custoConducaoUsd: conducaoUsd,
      custoTotalUsd: totalUsd
    }
  }
}

/**
 * 16/11 (rodada 7): o que o techlead (ou qualquer chamada de execução/entrega) lê depois do desfecho "encerrar sem código". Sem isto ele leria a recusa de fase
 * pendente e entraria em laço de cartões (a sessão da rodada 7 foi parada à mão).
 */
export function textoDaAtividadeEncerradaSemCodigo(a: Pick<Atividade, 'encerradaSemCodigo'>): string {
  const e = a.encerradaSemCodigo
  return `a atividade foi ENCERRADA SEM CÓDIGO pela triagem ${e?.triagem ?? '?'}${e ? ` (fases ${e.fases.join(', ')} dispensadas)` : ''}: não chame executar_fase nem entregar_*; o fechamento é da Arquiteta, e a plataforma já passou a bola a ela. Encerre o seu trabalho nesta sessão.`
}
