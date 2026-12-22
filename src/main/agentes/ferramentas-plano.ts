/**
 * `definir_fases` e `aprovar_plano` (15/11, avaliação de 14/11, foco 7.1) — movidos de `arquiteta.ts` sem mudar o comportamento: o mesmo
 * texto de resposta, as mesmas recusas, os mesmos eventos. O que usavam do fecho de `criarFerramentasArquiteta` entra por
 * `GanchosDosGates` (`contexto-dos-gates.ts`), o mesmo molde de `decidirTeste`.
 */
import { respostasParaAsGuardas } from './prazo-da-pergunta'
import { ehMultiRepo } from '../repositorios'
import { z } from 'zod'
import { blocoDosCriteriosRevistos, ehMarcadorDeIndefinicao, ehNada, gateUnico, MAXIMO_CRITERIOS_SPEC_TRIVIAL } from '../atividades'
import { lerAmbientes } from '../ambientes'
import { juntarProblemas, textoDoContrato, TITULO_DA_SECAO_DO_CONTRATO, validarContrato } from '../consumidores'
import { LOGIN_DO_PREVIEW } from '../navegador'
import { lerPlano, lerSpec, marcarPlanoAprovado } from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import { arquivoComTodasAsDecisoes, conferirDecisoesDoTime, decisoesQueExigemCitacao, ESQUEMA_DECISOES_DO_TIME_NO_GATE, specDaPassagemSemPoIntacta, TETOS_DA_SPEC_ESTRUTURADA, textoDaRecusaDeDecisoesNaoCitadas } from './ferramentas-spec'
import { avisosDeAtravessa, blocoDosTestesAntigos, problemasDeAtravessa } from './atravessa-o-sistema'
import { blocoDoPlanoComCriteriosSemProva, problemasDeDocumentacaoSemFase, problemasDeProvaExecutada } from './prova-executada'
import { recusaDeFasesSoDeDocumentacao } from './documentacao'
import { arquivosDeTesteDoPlano, fasesDeAmbienteComLogin, gruposEntreRepositorios, problemaDosPadroes } from './ferramentas-techlead'
import { hostsDeProvaDoProjeto } from './ferramentas-qa'
import { consertoDaCausa, fraseDaCausa, type AmbienteDoProjetoFora } from '../ambienteDoProjeto'
import { chamadasDeApiDaAtividade, criteriosRevistosNoSpecJson, criteriosVigentes, specComCriteriosVigentes, ensaiosNaoFeitosDoPlano, gravarSpecJson, montarSpecJson, problemasDeEnsaioDeApi, avisoDoCorteDoPlano, faseSoDePontosDeProva, recusaDeFaseSoDePontosDeProva, recusaDoCorteDoPlano, avisosDoPlano, avisosDeProvaDeEscritaSemEnvelope, avisosDeKitDeProvaSemFaseDeDev, decidirQa, jeanFoiPerguntadoSobreAQa, gravarPlanoJson, paralelizavelDoPlano, avisosDePadroesExigidosPeloClaudeMd, ajustarAvisoDeCriteriosSemFase, avisosDeLoginDaFichaNoPreview, criteriosDeDocumentacao, criteriosDeApiSemLinhaDeEnsaio, fasesComMassaConcreta, problemasDeComoProvar, problemasDeLinhaDepois, problemasDoPlano, recusaDeMassaSemConsulta, textoDosGrupos } from './ferramentas-triagem'
import type { BlocoDeResposta, CamposDosGates, GanchosDosGates } from './contexto-dos-gates'

/**
 * 15/11 (rodada de teste de 15/11, observação do cliente, fase 4 do Web): o `teste` da fase decidia um caso em `SecaoCliente.test.ts` e a
 * instrução só mandava mexer em `ComercialOs.vue` — o teste exercitava outro componente e o caso não tinha onde passar. Desde 15/11 o
 * `decidir_teste` segue os arquivos do plano, então a incoerência passava direto ao dev. AVISA (não recusa): cada arquivo de teste do `teste`
 * precisa ter o "arquivo testado" na instrução (o nome sem o sufixo de teste, como palavra inteira). Teste de feature/integração/tela
 * (`tests/Feature`, `tests/Integration`, `*.spec.*`, `e2e/`) não tem par direto e não avisa. Só fase de código (não ambiente, doc ou medição).
 * Regra de camada do projeto ("Repository não decide") NÃO entra: não há fonte estruturada dessas regras na ficha nem no CLAUDE.md.
 */
export function avisosDeTesteSemOComponente(
  fases: ReadonlyArray<{ instrucao: string; teste: string; tipo?: string; documentacao?: boolean; medicao?: boolean }>,
  numeroInicial = 1
): string[] {
  const avisos: string[] = []
  for (const [i, f] of fases.entries()) {
    if (f.tipo === 'ambiente' || f.documentacao || f.medicao) continue
    for (const arquivo of arquivosDeTesteDoPlano(f.teste)) {
      if (/(^|\/)(tests?|testes)\/(feature|integration|integracao|e2e)\//i.test(arquivo) || /\.spec\.[a-z0-9]+$/i.test(arquivo) || /(^|\/)e2e\//i.test(arquivo)) continue
      const nome = arquivo.split('/').pop() ?? arquivo
      const base = nome.replace(/\.(?:test|spec)\.[a-z0-9]+$/i, '').replace(/Test\.php$/, '').replace(/\.[a-z0-9]+$/i, '')
      if (!base || /^tests?$/i.test(base)) continue
      const achou = new RegExp(`(?<!\\w)${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(f.instrucao)
      if (!achou) avisos.push(`o teste \`${nome}\` da fase ${numeroInicial + i} exercita \`${base}\`, que a instrução não cita: ou a instrução inclui o componente, ou o teste vai para o arquivo do componente que muda`)
    }
  }
  return avisos
}

/** O esquema de `definir_fases` (movido de arquiteta.ts em 15/11, avaliação de 14/11, foco 7.1); a `branch` é campo repartido com `aprovar_plano`. */
export function esquemaDefinirFases(c: CamposDosGates) {
  return {
          fases: z
            .array(
              z.object({
                nome: z
                  .string()
                  .min(2)
                  .describe('Nome curto da fase, ex.: "Criar o componente de formulário".'),
                instrucao: z
                  .string()
                  .min(10)
                  .describe(
                    'Instrução completa e atômica para o executor — o QUE fazer e COMO entregar, não o porquê.'
                  ),
                teste: z
                  .string()
                  .min(10)
                  .describe(
                    'COMO saber que esta fase passou: o comando ou a observação concreta, e o que na saída significa passou versus falhou. Nada de "verificar se funcionou" — algo que você mesma consiga julgar com observar_projeto. Liste os CASOS (entrada → o que sai), não só "a suíte passa": é o que o techlead confere no diff.'
                  ),
                depende: z
                  .array(z.number().int().min(1))
                  .describe(
                    'Numeros das fases que precisam estar OK antes desta comecar. Lista VAZIA significa que ela nao depende de nada e pode rodar EM PARALELO — o que e uma afirmacao sua sobre o trabalho, e verificavel: se duas fases declaradas independentes colidirem no merge, o plano estava errado. Na duvida, declare a dependencia; serializar demais custa tempo, paralelizar de menos nao custa nada. Duas fases que mexem no mesmo arquivo NUNCA sao independentes. No plano inicial, o numero da fase e a posicao dela nesta lista.'
                  ),
                repositorio: z.string().optional().describe('Em qual REPOSITÓRIO a fase trabalha — obrigatório quando o projeto tem vários (ver "Repositórios deste projeto" no seu contrato), recusado quando tem uma pasta só. O executor roda dentro dele, o teste da fase roda nele e os comandos de teste aceitos são os do ambientes.json dele. Uma fase, um repositório: trabalho que cruza dois vira duas fases. "projeto" é a PASTA-RAIZ do projeto (que não é repositório): sem branch nem commit ali. Use para a .IA e o CLAUDE.md da raiz (com documentacao: true) e para prova ou consulta que não muda repositório nenhum — script descartável na pasta da atividade (`~/atividades/<slug>/`; o executor não escreve em /tmp).'),
                documentacao: z.boolean().optional().describe('Fase de DOCUMENTAÇÃO: a única que pode escrever em `docs/.IA` e no `CLAUDE.md`/`AGENTS.md` (o envelope recusa nas outras). SÓ em atividade de tipo `documentacao` (cujo objetivo É a `.IA`: onboarding, destilar). Em qualquer outra a documentação NÃO é fase: é da arquiteta, no fechamento (`documentar`, decisão 9 do Jean), e a ferramenta recusa a fase. Fase de código nunca leva isto.'),
                medicao: z.boolean().optional().describe('Fase de MEDIÇÃO: o dev SÓ roda o comando do campo teste e relata os números, sem tocar em arquivo (ex.: a linha de base da suíte que o Jean pediu).'),
                tipo: z.enum(['ambiente']).optional().describe('"ambiente": fase SEM executor. O trabalho é seu, nas ferramentas de ambiente (consultar_ambiente, publicar_no_ambiente, executar_no_ambiente, enviar_ao_ambiente), ou do Jean com você (uma prova no navegador, com o roteiro e a resposta dele por perguntar_ao_jean). executar_fase só a marca em curso e devolve a instrução para você cumprir; marcar_fase fecha com a evidência que você colheu (a observação conta por essas ferramentas e pela resposta do Jean). Sem repositório, sem review de fase. Use quando o trabalho é publicar, conferir ou provar em homologação — nunca invente fase de executor só para ter fase.'),
                atende: z
                  .union([z.array(z.string()), z.string()])
                  .optional()
                  .describe(
                    'G.28 §3 E5 — quais critérios (os `Cn` de "Como saber que ficou certo" da SPEC desta atividade) esta fase deixa OBSERVÁVEL, ex.: ["C1", "C3"]. [] é "nada" (o texto "nada" também vale) — só para fase de infraestrutura, cujo porquê vai na `instrucao`. Obrigatório quando a SPEC desta atividade tem critérios numerados, EXCETO em fase de documentação ou de AMBIENTE (sem executor), que podem omitir o campo (vale []). Recusa citar um que não existe; critério sem fase nenhuma só AVISA, não recusa. Sem critério nenhum na SPEC, o campo é ignorado.'
                  ),
                comoProvar: z
                  .string()
                  .optional()
                  .describe('G.29 — como a QA prova o que esta fase entrega, em passos que não dependem de ler o código ("abrir /sobre e ver a versão"; "GET /api/versao devolve 200 com o campo web"). Escreva quando a fase deixa observável um critério de tela ou API. Vai para o plano.json e para a fase.'),
                atravessa: z
                  .boolean()
                  .optional()
                  .describe('true: a fase muda a ENTRADA de todas as rotas ou de todo o sistema (middleware global ou de grupo inteiro, prefixo de rota, bootstrap, autenticação/sessão ou conexão de banco de todos os pedidos) — o plano então traz `testes_antigos` e a fase logo depois com `migra_testes_antigos`. false: só mexe numa rota ou num recurso. Obrigatório declarar quando a instrução fala em middleware, "todas as rotas", "toda rota", bootstrap/app ou prefixo de rota.'),
                migra_testes_antigos: z
                  .boolean()
                  .optional()
                  .describe('true: ESTA fase migra os testes antigos que passam pela entrada que a fase anterior (`atravessa: true`) mudou, por um apoio central (um helper único), em vez de editar arquivo por arquivo. Tem de vir logo depois dela, com `depende` nela.'),
                padroes: z
                  .array(z.string())
                  .optional()
                  .describe(`G.29 melhorias por agente, bloco 1 — as convenções do projeto que ESTA fase segue, cada uma com a fonte: "CLAUDE.md: todo comando novo entra na linha de uso de bin/tarefa.js", "docs/.IA/decisoes/0003-camadas.md: domínio sem I/O", "como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs". Até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres. OBRIGATÓRIO (não vazio) em fase de atividade de desenvolvimento quando o repositório da fase tem CLAUDE.md ou uma .IA com conteúdo, salvo fase de ambiente ou de documentação; "nenhum: <porquê>" é aceito e fica registrado. É o que o dev lê ("confira antes de dizer pronto") e o techlead cobra (julgar_fase, padroes_conferidos). Vai para o PLAN.md e para o plano.json.`)
              })
            )
            .min(1),
          qa: z
            .object({
              exigida: z.boolean().optional().describe('true: a QA prova os critérios de tela/API depois das fases; false: o review final é o único veredito (exige "motivo"). Omitido: a ferramenta calcula.'),
              motivo: z.string().optional().describe('Obrigatório com exigida: false (ex.: "só código, sem tela nem API alcançável").'),
              // 08/11 (decisão do Jean): a QA no desenho do dev — Haiku 5.5 executa o roteiro e relata; Sonnet 5.5 só com motivo.
              // 11/11 (7.3): o Sonnet passa a valer com qualquer motivo e é o padrão a partir de 6 critérios de tela (decidirModeloDaQa).
              modelo: z.enum(['claude-haiku-5-5', 'claude-sonnet-5-5']).optional().describe('O modelo da QA. Sem este campo: Sonnet 5.5 quando a SPEC tem 6 ou mais critérios de tela, Haiku 5.5 abaixo disso. claude-sonnet-5-5 pedido aqui vale com motivo_do_modelo (uma frase com o que torna a prova difícil: roteiro longo, várias telas, massa a criar, relatório a ler) — em dúvida, peça o Sonnet: o que importa é o tempo, e o Haiku errando em série custa rodadas e cartões ao Jean (7.3, 11/11). Vai no plano.json (qa.modelo), que a ponte lê.'),
              motivo_do_modelo: z.string().optional().describe('Obrigatório com modelo claude-sonnet-5-5: uma frase com o que torna esta prova difícil (roteiro longo em várias telas, massa a criar e apagar, recarga, relatório/PDF/log a ler, cálculo). Fica registrado.')
            })
            .optional()
            .describe('G.29 — a decisão sobre a QA. Sem este campo a ferramenta CALCULA: exigida se algum critério da SPEC tem provaPor tela ou api e a ficha declara onde a QA prova, e o modelo é o Sonnet 5.5 com 6 ou mais critérios de tela (Haiku 5.5 abaixo). Informe para FORÇAR `exigida: false` com o motivo, ou para pedir o Sonnet 5.5 com motivo_do_modelo num roteiro curto que ainda assim é difícil.'),
          teste_final: z
            .string()
            .min(10)
            .refine(
              (s) => !ehMarcadorDeIndefinicao(s),
              'não é "como saber que a atividade terminou" — é o campo em branco fingindo de preenchido. Se você ainda não sabe dizer, o corte do trabalho não acabou; leve a dúvida para o gate, não deixe o campo assim.'
            )
            .describe(
              'COMO saber que a ATIVIDADE INTEIRA terminou — não a soma dos testes das fases, e sim a verificação de ponta a ponta que confirma que o objetivo da SPEC foi entregue. É o que você roda ou observa depois da última fase para dizer "pronto". "_a definir_", "a combinar" e equivalentes são recusados: se você não sabe responder, o corte não acabou.'
            ),
          criterios_aceite: z
            .string()
            .min(10)
            .refine(
              (s) => !ehMarcadorDeIndefinicao(s),
              'não é um critério de aceite — é o campo em branco fingindo de preenchido. Se você ainda não sabe dizer, o corte do trabalho não acabou; leve a dúvida para o gate, não deixe o campo assim.'
            )
            .describe(
              'O que o Jean está aprovando quando aprova este plano: o resultado que precisa ser verdade para a atividade valer como entregue — não repita os testes das fases, diga o que ele vai cobrar depois. "_a definir_", "a combinar" e equivalentes são recusados pelo mesmo motivo do `teste_final`.'
            ),
          escopo_de_teste: z
            .string()
            .optional()
            .describe(
              'O que a fase de teste (o review final) vai rodar, e POR QUÊ — obrigatório em desenvolvimento. Os testes da área do produto que a atividade muda (arquivos ou --filter, e o mapa de testes do projeto, se houver) mais a suíte de arquitetura; a suíte inteira só quando a mudança atravessa o sistema, dizendo por quê. O Jean aprova isto junto com o plano, e o review final roda exatamente isto.'
            ),
          testes_antigos: z
            .object({
              quantos: z.number().int().min(0).describe('Quantos testes antigos passam pela entrada que a fase `atravessa` muda.'),
              comando: z.string().min(5).describe('O comando de contagem que você usou (ex.: `grep -rlE "getJson|postJson" tests | wc -l`).')
            })
            .optional()
            .describe('Obrigatório quando alguma fase tem `atravessa: true`: quantos testes antigos passam pela entrada e como você contou. Com quantos > 0, o plano reserva a fase `migra_testes_antigos`. O cartão do plano mostra "Testes antigos afetados: ~N".'),
          sem_prova_executada: z
            .array(z.object({ criterio: z.string().describe('O Cn da SPEC (provaPor codigo).'), porque: z.string().min(10).describe('O que impede de EXECUTAR a prova nesta máquina (ex.: depende do ddev, que não existe aqui).') }))
            .optional()
            .describe('Os critérios de código que o plano NÃO consegue provar por execução (só por leitura). Sem a declaração, o critério atendido só por fase de teste de leitura é recusado. O cartão do plano e o de merge mostram a lista ao Jean.'),
          spec_trivial: z
            .boolean()
            .optional()
            .describe(
              `SPEC e plano num ok só: em atividade de investigação, verificação, documentação ou desenvolvimento pequeno (o tipo declarado em iniciar_atividade), sempre que a SPEC já tem critérios; nas outras, só com até ${MAXIMO_CRITERIOS_SPEC_TRIVIAL} critérios e nenhuma decisão sua sobre a SPEC. O plano é gravado sem aprovar_spec e a SPEC vai junto no gate do plano.`
            ),
          branch: c.renomearBranch
  }
}
export type ArgsDefinirFases = z.infer<z.ZodObject<ReturnType<typeof esquemaDefinirFases>>>

/**
 * 28/11 (semana de 22 a 27/11 da REIN): o ambiente de teste não subiu em 4 atividades seguidas pela mesma causa do AMBIENTE, e cada uma descobriu
 * sozinha DEPOIS do ok do plano (um cartão ficou aberto 1 h 32 e a QA foi dispensada). O dono decide no cartão do plano, então o aviso vai aqui:
 * só quando o projeto tem o registro E o plano depende do ambiente (critério de tela ou de API com QA exigida). Só avisa: não bloqueia o ok
 * nem muda o que o plano exige. Vazio sem registro ou sem dependência, para o cartão ficar idêntico ao de antes.
 */
export function blocoDoAmbienteForaNoCartao(registro: AmbienteDoProjetoFora | null | undefined, idsDosCriteriosDeProva: readonly string[], qaExigida: boolean): string {
  if (!registro || !qaExigida || !idsDosCriteriosDeProva.length) return ''
  const desde = `${registro.desde.slice(0, 16).replace('T', ' ')}Z`
  const passageira = !registro.repetirNaoAdianta
  return (
    `\n\n⚠ **O ambiente de teste do projeto não sobe desde ${desde}**: ${fraseDaCausa(registro)} (${registro.vezes} ${registro.vezes === 1 ? 'tentativa falha' : 'tentativas falhas'}). ` +
    `A causa é do ambiente, não do código desta atividade. Conserto, fora da atividade: ${consertoDaCausa(registro)}. ` +
    `Sem ele, ${idsDosCriteriosDeProva.join(', ')} (${idsDosCriteriosDeProva.length === 1 ? 'critério de tela ou de API) fica' : 'critérios de tela ou de API) ficam'} sem prova executada pela QA. ` +
    `Com o seu ok a plataforma tenta subir o ambiente uma vez${passageira ? ' (esta causa costuma ser passageira)' : ''}; se não subir, você escolhe entre provar pelo código e esperar o conserto.`
  )
}

/** O núcleo de `definir_fases` (o `ajustar_plano` chama o mesmo caminho): movido de arquiteta.ts sem mudar o comportamento; o fecho entra por `g`. */
export async function definirFases(g: GanchosDosGates, args: ArgsDefinirFases): Promise<BlocoDeResposta> {
  const { opts, atividades, texto, erro, fluxoComAgentes, loginsDaFicha, lerClaudeMdDoRepositorio, recusaDosComandosDeAmbienteDoPlano } = g
  const { arquivosCitados, consultasAoAmbienteQueChegaram, exigeContrato, fasesQueFiltramPorBancoSemMedida, projetoTemPreview, renomearBranchDaAtividade, validarNomeDeBranch, validarTetos } = g
  const { fases, teste_final, criterios_aceite, spec_trivial, escopo_de_teste, branch, qa, testes_antigos, sem_prova_executada } = args
      // Bloco 6: o nome é conferido antes de gravar o plano (inválido não deixa efeito); a troca vem depois, com o plano gravado.
      if (branch !== undefined) {
        const invalido = validarNomeDeBranch(branch)
        if (invalido) return erro(`branch "${branch}" inválida: ${invalido}`)
      }
      // G.29 melhorias por agente, bloco 1: os tetos dos `padroes` de cada fase (6 itens de 200 caracteres), com a recusa
      // reparadora; a obrigatoriedade do campo (repositório com CLAUDE.md/.IA) é do serviço, que conhece a pasta da fase.
      for (const [i, f] of fases.entries()) {
        const dosPadroes = problemaDosPadroes(validarTetos, f.padroes, `fases[${i}]`)
        if (dosPadroes) return erro(dosPadroes)
      }
      // G.29 (regras §3 e §5): o que o plano não pode conter, dito ANTES de gravar — com o motivo e o caminho certo.
      // 16/11 (Api por base, D1): a fase que muda a entrada do sistema declara `atravessa`, conta os testes antigos e reserva a fase que os migra.
      const proibidas = [...problemasDoPlano(fases), ...fasesDeAmbienteComLogin(fases), ...problemasDeAtravessa(fases, testes_antigos)]
      if (proibidas.length) return erro(`plano recusado, nada foi gravado:\n${proibidas.map((p) => `- ${p}`).join('\n')}`)
      // 07/11 (REIN, aceite da 6.2): comando de servidor que a guarda barraria é recusado aqui, não na execução.
      const doServidor = await recusaDosComandosDeAmbienteDoPlano(fases)
      if (doServidor) return erro(`plano recusado, nada foi gravado:\n${doServidor}`)
      // PENDENCIAS-V3 1.6 (rodada 1, 28/10): fase que filtra por campo e valor de banco sem o banco ter sido medido nesta atividade —
      // o plano mandou `versao = 3` e as 36 pendências reais do teste05 eram `versao = 1`; nem a QA nem o review pegariam.
      const semMedidaDoBanco = fasesQueFiltramPorBancoSemMedida(fases, atividades.obterAtiva())
      if (semMedidaDoBanco) return erro(`plano recusado, nada foi gravado:\n${semMedidaDoBanco}`)
      // Avaliação de 30/10 (C8, Arquiteta do plano): `comoProvar` que cita um registro concreto ("OS 17", "id 123") sem nenhum
      // consultar_ambiente que chegou ao servidor nesta atividade — a OS 17 da sexta atividade não tinha temp_osn. Só com ambiente declarado
      // (é lá que a massa mora e é por lá que se confere), como a regra 1.6 do banco medido.
      {
        const ativaParaMassa = atividades.obterAtiva()
        if (ativaParaMassa?.ambiente && consultasAoAmbienteQueChegaram(ativaParaMassa.pasta) === 0) {
          const comMassa = fasesComMassaConcreta(fases)
          if (comMassa.length) return erro(recusaDeMassaSemConsulta(comMassa, ativaParaMassa.ambiente))
        }
      }
      // Decisão 9 do Jean (G29, 27/10): documentação NÃO é fase — a Arquiteta a faz no fechamento, por `documentar`. Exceção: a atividade
      // cujo objetivo É a documentação (tipo `documentacao`, onboarding), que segue com fases `documentacao: true`. Na atividade de 27/10 a
      // fase 12 "README" prendeu a execução (duas triagens, 15 minutos) por um problema que uma sessão de documentação resolve em segundos.
      if (fluxoComAgentes() && atividades.obterAtiva()?.tipo !== 'documentacao') {
        const soDoc = recusaDeFasesSoDeDocumentacao(fases, arquivosCitados)
        if (soDoc) return erro(`plano recusado, nada foi gravado:\n${soDoc}`)
      }
      // G.29: a QA. Calculada do `spec.json` (o `provaPor` de cada critério) e da ficha (há onde provar?); a recusa vem antes de gravar.
      const ativaAgora = atividades.obterAtiva()
      if (!ativaAgora) return erro('sem atividade ativa')
      const specLido = lerSpec(ativaAgora.pasta)
      if (!specLido.ok) return erro(specLido.erro)
      // 24/11 (a Api do C7 usa o fuso da sessão): depois do ok da SPEC, o `spec.json` só é regravado no ok do plano. Com critério revisto (um
      // tirado, um novo), conferir o plano contra ele recusava o plano pelo critério que já saiu, e o ok do plano não vem sem um plano gravado.
      // Os critérios vigentes da atividade valem aqui; o `spec.json` não é escrito.
      const spec = ativaAgora.criteriosRevistosEm && specLido.valor
        ? { ...specLido, valor: { ...specLido.valor, criterios: criteriosVigentes(specLido.valor.criterios, ativaAgora.criterios ?? []) } }
        : specLido
      // G29 melhorias por agente, item 19 (docs/G29-MELHORIAS-POR-AGENTE.md §5 item 2): fase que deixa observável critério de tela ou API
      // precisa dizer COMO a QA o prova. Na atividade de 27/10 o `comoProvar` ficou vazio e a QA teria improvisado o roteiro. Sem PO (tudo
      // `codigo`) nada muda. Recusa reparadora ANTES de gravar.
      // PENDENCIAS-V2 item 5: em critério de TELA o `comoProvar` traz a rota (ou URL) e, com mais de um login na ficha, o login.
      // D1: numa atividade com preview, "preview" é login válido no comoProvar (o item 5 exige citar um login quando a ficha tem mais de um).
      const temPreview = projetoTemPreview(opts, ativaAgora.pasta)
      const loginsDoComoProvar = [...loginsDaFicha(), ...(temPreview ? [LOGIN_DO_PREVIEW] : [])]
      const semComoProvar = problemasDeComoProvar(fases, spec.valor, { logins: loginsDoComoProvar, temPreview })
      if (semComoProvar.length) return erro(`plano recusado, nada foi gravado:\n${semComoProvar.map((p) => `- ${p}`).join('\n')}`)
      // 15/11 (etapa 2): a linha OPCIONAL "depois: MÉTODO rota → status" só vale bem formada; sem ela o ensaio depois da fase só confere "não quebrou".
      const depoisMalFeito = problemasDeLinhaDepois(fases)
      if (depoisMalFeito.length) return erro(`plano recusado, nada foi gravado:\n${depoisMalFeito.map((p) => `- ${p}`).join('\n')}`)
      // 16/11 (Api por base, A1): critério de CÓDIGO atendido só por fase cujo teste LÊ (o C12 do nginx do ddev foi aprovado "lido, não executado" e o arquivo
      // estava quebrado). Só com spec.json (com PO): sem ele nenhum critério tem `provaPor`. A declaração em `sem_prova_executada` é a saída da Arquiteta.
      if (spec.valor) {
        const semProvaExecutada = problemasDeProvaExecutada(fases, spec.valor.criterios, sem_prova_executada ?? [])
        if (semProvaExecutada.length) return erro(`plano recusado, nada foi gravado:\n${semProvaExecutada.map((p) => `- ${p}`).join('\n')}`)
      }
      // 17/11 (CLI de tarefas, Laboratório): critério de documentação sem fase só é dispensado se o fechamento tem quem escreva o documento (o passo da base da
      // verdade: `docs/` e `README.md`, só com cartão de merge e `docs/README.md`). Sem isso o README do pedido ficou sem dono e a plataforma aceitou o plano.
      if (spec.valor && fluxoComAgentes()) {
        const semDono = problemasDeDocumentacaoSemFase(fases, spec.valor.criterios, criteriosDeDocumentacao(spec.valor), g.passoDaVerdadeNoFechamento())
        if (semDono.length) return erro(`plano recusado, nada foi gravado:\n${semDono.map((p) => `- ${p}`).join('\n')}`)
      }
      const decisaoDeQa = decidirQa(spec.valor, hostsDeProvaDoProjeto(opts.projeto.pasta).length > 0, qa, { jeanDispensouAQa: jeanFoiPerguntadoSobreAQa(respostasParaAsGuardas(atividades.obterAtiva())) })
      if (!decisaoDeQa.ok) return erro(decisaoDeQa.erro)
      // PENDENCIAS-V2 D1 (rodada 0): comoProvar de tela que manda "entrar com o login da ficha" numa atividade com preview — aviso.
      const avisosDoPreview = avisosDeLoginDaFichaNoPreview(fases, spec.valor, { temPreview, logins: loginsDaFicha() })
      const avisosDoMiddleware = avisosDeAtravessa(fases)
      // PENDENCIAS-V2 item 6 (REIN 27/10: o CLAUDE.md do Web exigia `conferir:telas` para .vue, o plano não o tinha nos padroes e o
      // revisor o cobrou em vez de rodar): AVISO, não recusa — a linha do CLAUDE.md vai na resposta para ela corrigir antes do gate.
      const avisosDoClaudeMd = avisosDePadroesExigidosPeloClaudeMd(fases, lerClaudeMdDoRepositorio, arquivosCitados)
      // Itens 11 e 12: o aviso do corte (fase por entrega, não por camada) e os grupos que podem rodar juntos. PENDENCIAS-V2 item 14 (28/10):
      // com vários repositórios o grupo é "repositórios distintos e sem dependência" (cada fase roda na pasta do seu repositório, sem worktree).
      // FLUXO-V3 §3 (30/10): o corte por entrega é RECUSA (teto de fases de código por porte: 2/3/5), e a fase só de pontos de
      // prova não existe à parte. O aviso de 27/10 (`avisoDoCorteDoPlano`) ficou para a atividade antiga, sem porte declarado.
      const recusaDoCorte = recusaDoCorteDoPlano(fases, ativaAgora.porte)
      if (recusaDoCorte) return erro(recusaDoCorte)
      const soPontosDeProva = faseSoDePontosDeProva(fases)
      if (soPontosDeProva) return erro(recusaDeFaseSoDePontosDeProva(soPontosDeProva))
      const avisoDoCorte = ativaAgora.porte ? null : avisoDoCorteDoPlano(fases.length, ativaAgora.porte)
      const paralelo = ehMultiRepo(opts.projeto)
        ? { grupos: gruposEntreRepositorios(fases.map((f, i) => ({ numero: i + 1, depende: f.depende, tipo: f.tipo, documentacao: f.documentacao, repositorio: f.repositorio }))), avisos: [] as string[] }
        : paralelizavelDoPlano(fases.map((f, i) => ({ numero: i + 1, instrucao: f.instrucao, depende: f.depende, tipo: f.tipo, documentacao: f.documentacao, repositorio: f.repositorio })), arquivosCitados)
      // BF (1.31) exigia aqui uma FASE de build; desde o FLUXO-V3 F2 (30/10) o build é um PASSO do plano de publicar_no_ambiente
      // (roda nesta VPS, na pasta do repositório) — a guarda mora no handler de publicar_no_ambiente, e o plano não ganha fase para isso.
      const r = atividades.definirFases(fases, teste_final, criterios_aceite, spec_trivial, escopo_de_teste, decisaoDeQa.qa, { corte: avisoDoCorte, paralelizavel: paralelo.grupos }, { semProvaExecutada: sem_prova_executada, testesAntigos: testes_antigos })
      if (!r.ok) return erro(r.mensagem)
      // PENDENCIAS-V2 K (rodada 0): o critério de documentação (C6) não é fase por desenho — sai do "sem fase" e ganha a linha do `documentar`.
      const mensagemDoPlano = ajustarAvisoDeCriteriosSemFase(r.mensagem, criteriosDeDocumentacao(spec.valor))
      // O plano em arquivo: o que o techlead, a QA e o fechamento leem (PLANO-G29 §3). O `atividade.json` continua a verdade das fases.
      const gravada = atividades.obterAtiva()
      const plano = gravada ? gravarPlanoJson(gravada, decisaoDeQa.qa) : null
      const avisosDePlano = [...avisosDoPlano(fases), ...avisosDeTesteSemOComponente(fases), ...avisosDeProvaDeEscritaSemEnvelope(fases), ...avisosDeKitDeProvaSemFaseDeDev(fases)]
      // 15/11 (foco 1.1): o ensaio é cobrado no aprovar_plano; aqui só o aviso antecipado, para ela rodar a chamada antes de pedir o ok.
      const semEnsaio = criteriosDeApiSemLinhaDeEnsaio(fases, spec.valor)
      if (semEnsaio.length) avisosDePlano.push(`${semEnsaio.join(', ')} (api) sem a linha "ensaio: <MÉTODO> <rota> → <status>" no comoProvar: rode a primeira chamada do roteiro (chamar_api, ou ler_legado) e cole o status; o aprovar_plano recusa sem ela.`)
      // REIN 27/10: o contrato que a PO deixou a confirmar ainda é da Arquiteta — AVISA aqui (o plano pode ser gravado antes de procurar), a trava é aprovar_plano.
      const avisoDoContratoPendente =
        ativaAgora.contrato?.pendenteDeConsumidores === true && exigeContrato(opts, ativaAgora)
          ? '\n⚠ o contrato da SPEC está pendente: a PO não procura consumidores. Rode `procurar_consumidores` com o nome inteiro do que muda' + (ativaAgora.contrato.oQue ? ` ("${ativaAgora.contrato.oQue}")` : '') + ' e declare o `contrato` completo em `aprovar_plano` — sem ele o plano não vai ao Jean.'
          : ''
      const notaDoPlano =
        `\n\nQA: ${decisaoDeQa.qa.exigida ? 'EXIGIDA' : 'não exigida'} — ${decisaoDeQa.qa.motivo ?? ''}.` +
        (decisaoDeQa.qa.exigida ? ` Modelo da QA: ${decisaoDeQa.qa.modelo ?? 'claude-haiku-5-5'}${decisaoDeQa.qa.motivoDoModelo ? ` (${decisaoDeQa.qa.motivoDoModelo})` : ' (padrão)'}.` : '') +
        avisoDoContratoPendente +
        (plano && !plano.ok ? `\n⚠ plano.json NÃO foi gravado: ${plano.erro}` : '') +
        (avisosDePlano.length ? `\n${avisosDePlano.map((x) => `⚠ ${x}`).join('\n')}` : '') +
        (avisosDoClaudeMd.length ? `\n${avisosDoClaudeMd.map((x) => `⚠ ${x}`).join('\n')}` : '') +
        (avisosDoPreview.length ? `\n${avisosDoPreview.map((x) => `⚠ ${x}`).join('\n')}` : '') +
        (avisosDoMiddleware.length ? `\n${avisosDoMiddleware.map((x) => `⚠ ${x}`).join('\n')}` : '') +
        (avisoDoCorte ? `\n⚠ ${avisoDoCorte}` : '') +
        (paralelo.grupos.length ? `\ngrupos que podem rodar juntos: ${textoDosGrupos(paralelo.grupos)} (sem arquivo citado em comum e sem dependência entre si; o techlead os roda com executar_fases).` : '') +
        (paralelo.avisos.length ? `\n${paralelo.avisos.map((x) => `⚠ ${x}`).join('\n')}` : '')
      if (branch === undefined) return texto(`${mensagemDoPlano}${notaDoPlano}`)
      const troca = renomearBranchDaAtividade(opts, atividades, branch)
      return troca.ok ? texto(`${mensagemDoPlano}${notaDoPlano}\n\n${troca.mensagem}`) : erro(`O plano foi gravado, mas o nome da branch não mudou: ${troca.mensagem}\n\n${mensagemDoPlano}${notaDoPlano}`)
}

/** `aprovar_plano` (D5): quanto do "a SPEC mudou depois do seu ok" vai no gate; o resto fica no SPEC.md. */
const LIMITE_SPEC_MUDOU_NO_GATE = 4000

/**
 * O escopo da SPEC que vai JUNTO com o plano (um ok só), em itens: `dentro` (ao menos um) e `fora` (lista, vazia se nada ficou de fora).
 *
 * 05/12 (Laboratório, "comando contar"): nesse caminho não há `escrever_spec`, e o cartão e o `spec.json` saíam com `dentro: []` e
 * `fora: []` fixos. O Jean aprovava a SPEC sem ver o escopo, a web dizia "Nada fica de fora", e quem impede documentar o "Fora" da SPEC
 * lia uma lista vazia (38 das 145 atividades de novembro). O escopo ficava só na prosa do SPEC.md, que nenhuma máquina lê. Campo, e não
 * prosa, pela mesma lei dos outros gates: prosa se esquece.
 */
export function escopoDaSpecJunta(dentro: unknown, fora: unknown): { dentro: string[]; fora: string[]; problemas: string[] } {
  const limpar = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean) : []
  const itensDeDentro = limpar(dentro)
  // "nada" como item de `fora` é o jeito de dizer lista vazia (a SPEC de passagem lê igual).
  const itensDeFora = limpar(fora).filter((x) => !ehNada(x))
  const problemas: string[] = []
  if (!itensDeDentro.length)
    problemas.push('dentro_da_spec: a SPEC vai junto neste gate — diga em itens curtos o que a atividade entrega (ao menos um). É o escopo que o Jean lê no cartão e o que vai para o spec.json.')
  if (!Array.isArray(fora))
    problemas.push('fora_da_spec: diga em itens curtos o que fica de fora de propósito, ou [] se nada ficou de fora. Sem ele o cartão não mostra o que a SPEC deixou de fora, e a documentação não sabe o que ela proibiu.')
  const teto = TETOS_DA_SPEC_ESTRUTURADA.item
  for (const [campo, itens] of [['dentro_da_spec', itensDeDentro], ['fora_da_spec', itensDeFora]] as const) {
    itens.forEach((s, i) => {
      if (s.length > teto) problemas.push(`${campo}[${i}]: ${s.length} caracteres; o teto de um item é ${teto}.`)
    })
  }
  return { dentro: itensDeDentro, fora: itensDeFora, problemas }
}

/**
 * O que a Arquiteta decidiu sozinha na SPEC que vai JUNTO com o plano, uma decisão por item.
 *
 * 05/12 (Laboratório, "renomear tarefa"): o campo era um texto só, e as cinco decisões viraram UMA entrada do `spec.json`, com o
 * `tema` cortado no meio de uma palavra e o `porque` genérico: quem lia o arquivo depois não sabia por que cada uma foi tomada.
 * Agora é lista, como no `aprovar_spec`. O texto ainda vale (é o que ela mandava até hoje): "nada" é lista vazia, e texto com
 * marcadores de lista vira um item por marcador. `dito` separa "não mandou o campo" de "mandou e é nada": a SPEC trivial fora do
 * ok único exige o "nada" dito.
 */
export function decisoesDaSpecJunta(v: unknown): { itens: string[]; dito: boolean; problemas: string[] } {
  const umaLinha = (s: string): string => s.replace(/\s+/g, ' ').trim()
  let crus: string[] = []
  let dito = false
  if (Array.isArray(v)) {
    dito = true
    crus = v.filter((x): x is string => typeof x === 'string')
  } else if (typeof v === 'string' && v.trim()) {
    dito = true
    const marcador = /^\s*(?:[-*•]|\d+[.)])\s+/
    const linhas = v.split(/\r?\n/)
    if (linhas.some((l) => marcador.test(l))) {
      // Um item por marcador; a linha sem marcador continua o item de cima (ou abre o primeiro, se veio antes de todos).
      for (const l of linhas) {
        if (!l.trim()) continue
        if (marcador.test(l) || !crus.length) crus.push(l.replace(marcador, ''))
        else crus[crus.length - 1] += ` ${l}`
      }
    } else crus = [v]
  }
  const itens = crus.map(umaLinha).filter((x) => x && !ehNada(x))
  const teto = TETOS_DA_SPEC_ESTRUTURADA.item
  const problemas: string[] = []
  itens.forEach((s, i) => {
    if (s.length > teto)
      problemas.push(`decisoes_da_spec[${i}]: ${s.length} caracteres; o teto de um item é ${teto} — mande uma decisão por item ("escolhi X em vez de Y, porque Z").`)
  })
  return { itens, dito, problemas }
}

/** O esquema de `aprovar_plano` (movido de arquiteta.ts em 15/11, avaliação de 14/11, foco 7.1). */
export function esquemaAprovarPlano(c: CamposDosGates) {
  return {
          // G.25 §12 item 3 — sem `.min()` no schema (ver `validarTetos`); o
          // piso de verdade é checado no topo do handler.
          resumo: z
            .string()
            .describe(
              'O plano apresentado ao Jean, em português e por extenso: as fases, o que cada uma entrega, o teste de cada uma, e o que a atividade vai precisar além do chão de permissão (§5.3). É isto que ele lê para decidir.'
            ),
          decisoes: z
            .string()
            .describe(
              'O que você decidiu SOZINHA — e é a pergunta mais importante deste gate. O que escolheu sem ele ter pedido (uma tecnologia, um recorte, um arquivo a mais ou a menos), o que interpretou de um pedido ambíguo, e principalmente o que você TIROU do método (pular o review, não testar algo, juntar duas fases). "Nada" é resposta legítima quando o plano é literalmente o que ele pediu. O que não pode é ele aprovar sem saber o que você resolveu por conta própria.'
            ),
          decisoes_da_spec: z
            .union([z.array(z.string()), z.string()])
            .optional()
            .describe(
              `Só quando o plano foi gravado com spec_trivial (a SPEC vai junto neste gate): o que você decidiu sozinha sobre a SPEC, UMA DECISÃO POR ITEM, na forma "escolhi X em vez de Y, porque Z" (até ${TETOS_DA_SPEC_ESTRUTURADA.item} caracteres cada). Cada item vira uma linha do cartão e uma entrada do spec.json, com o seu porquê. No gate único do tipo (investigação, verificação, documentação, desenvolvimento pequeno), liste o que decidiu, ou ["nada"]; nos outros casos precisa ser ["nada"], senão a SPEC não é trivial: chame aprovar_spec e depois aprovar_plano de novo.`
            ),
          dentro_da_spec: z
            .array(z.string())
            .optional()
            .describe(
              `OBRIGATÓRIO quando o plano foi gravado com spec_trivial (a SPEC vai junto neste gate): o que a atividade entrega, em itens curtos (ao menos um, até ${TETOS_DA_SPEC_ESTRUTURADA.item} caracteres cada). É o "Dentro" do escopo: o Jean lê no cartão e vai para o spec.json.`
            ),
          fora_da_spec: z
            .array(z.string())
            .optional()
            .describe(
              'OBRIGATÓRIO quando a SPEC vai junto neste gate: o que fica de FORA de propósito, em itens curtos; [] se nada ficou de fora. O Jean lê no cartão, e o que estiver aqui o fechamento não documenta nem entrega.'
            ),
          contrato: c.contrato,
          conferencia: c.conferencia,
          fraseParaOJean: c.fraseParaOJean,
          decisoesDoTime: ESQUEMA_DECISOES_DO_TIME_NO_GATE,
          branch: c.renomearBranch
  }
}
export type ArgsAprovarPlano = z.infer<z.ZodObject<ReturnType<typeof esquemaAprovarPlano>>>

/** O handler de `aprovar_plano` (movido de arquiteta.ts sem mudar o comportamento; o fecho entra por `g`). */
export async function aprovarPlano(g: GanchosDosGates, args: ArgsAprovarPlano): Promise<BlocoDeResposta> {
  const { opts, atividades, texto, erro, primeiraVez, comSituacional, recusaDosComandosDeAmbienteDoPlano } = g
  const { problemaFraseParaOJean, validarTetos, exigeContrato, renomearBranchDaAtividade, objetivoParaOCartao, preparoDaConferencia, textoDaDevolucaoDoChat } = g
  const { procurarConsumidoresPelaPlataforma, hostsDoPreviewVivo, completarContratoNoSpecJson, semASecaoDoContrato, arvoresSujasAntesDoPlano, avisoDePublicacaoNoOk, criarBranchDaAtividade } = g
  const { resumo, decisoes, decisoes_da_spec, dentro_da_spec, fora_da_spec, contrato, fraseParaOJean, branch, conferencia, decisoesDoTime } = args
      // AJ (REIN, 28/10): os problemas do pedido (frase, tetos, contrato) voltam numa recusa só. Cada recusa custa à
      // Arquiteta regerar o pedido inteiro (~10 mil caracteres, ~35 s de Opus), e a primeira atividade real levou três
      // voltas, uma por campo. O estado da atividade continua recusando sozinho: sem ele, o resto não faz sentido.
      const recusas: string[] = []
      const decisoesDaSpec = decisoesDaSpecJunta(decisoes_da_spec)
      // G.25 §12 item 3 — teto/piso de verdade, no handler (ver `validarTetos`).
      const problemaFrase = problemaFraseParaOJean(fraseParaOJean)
      if (problemaFrase) recusas.push(problemaFrase)
      const problema = validarTetos(
        { resumo, decisoes },
        {
          resumo: [
            20,
            Infinity,
            'curto demais para o Jean decidir — descreva as fases, o que cada uma entrega e o teste de cada uma.'
          ],
          decisoes: [
            3,
            Infinity,
            'muito curto — diga "nada" por extenso se o plano é literalmente o que ele pediu, ou o que você decidiu sozinha.'
          ]
        }
      )
      if (problema) recusas.push(problema)
      const a = atividades.obterAtiva()
      if (!a) return erro('sem atividade ativa')
      if (a.estado !== 'aguardando-ok') {
        return erro(
          `estado atual é "${a.estado}", não "aguardando-ok" — chame definir_fases antes de pedir o ok`
        )
      }
      // docs/PLANO-GATE-SPEC.md: o plano só vai ao Jean sobre uma SPEC que
      // ele aprovou — ou, na SPEC trivial (D1(b)), com ela junto.
      const fundida = a.exigeOkSpec === true && !a.specAprovadaEm && a.specFundida === true
      if (a.exigeOkSpec && !a.specAprovadaEm && !fundida) {
        return erro('a SPEC desta atividade está sem o ok do Jean (o plano não foi gravado com spec_trivial) — chame aprovar_spec e depois aprovar_plano de novo')
      }
      // Fora do ok único a SPEC só vai junto sem decisão dela, e o "nada" tem de ser DITO (campo ausente não vale, como sempre foi).
      if (fundida && !gateUnico(a) && (!decisoesDaSpec.dito || decisoesDaSpec.itens.length > 0)) {
        return erro(
          `o plano foi gravado com spec_trivial, então a SPEC vai junto neste gate — e isso só vale sem decisão sua sobre ela: decisoes_da_spec precisa ser "nada" (veio ${decisoesDaSpec.itens.length ? `"${decisoesDaSpec.itens.join(' · ').slice(0, 200)}"` : 'vazio'}). Se você decidiu algo, a SPEC não é trivial: chame aprovar_spec e depois aprovar_plano de novo.`
        )
      }
      if (fundida) recusas.push(...decisoesDaSpec.problemas)
      // 05/12: o escopo da SPEC que vai junto é campo, não prosa (ver `escopoDaSpecJunta`); a falta dele volta na mesma recusa dos outros campos (AJ).
      const escopoDaSpec = fundida ? escopoDaSpecJunta(dentro_da_spec, fora_da_spec) : null
      if (escopoDaSpec) recusas.push(...escopoDaSpec.problemas)
      // 22/12: a SPEC que vai junto com o plano é da Arquiteta (a da PO já foi aprovada em `aprovar_spec`), então a citação das decisões do time vale aqui, com a
      // mesma régua. Só sem PO (`comPo !== true`): atividade com PO não muda. A SPEC da passagem sem PO, intacta, segue dispensada.
      const doTimeDaSpec = fundida && a.comPo !== true ? conferirDecisoesDoTime(decisoesDoTime) : null
      if (doTimeDaSpec) {
        recusas.push(...doTimeDaSpec.problemas)
        if (!specDaPassagemSemPoIntacta(a.pasta)) {
          const exigidas = decisoesQueExigemCitacao(a.pasta)
          if (exigidas.length && !doTimeDaSpec.itens.length) recusas.push(textoDaRecusaDeDecisoesNaoCitadas(exigidas, arquivoComTodasAsDecisoes(a.pasta), 'aprovar_plano'))
        }
      }
      // Item 4 da reavaliação (2026-10-25): quando a SPEC vai ao Jean JUNTO com o plano (spec_trivial, ou o gate único do
      // desenvolvimento pequeno), este é o único gate dela — a declaração de contrato é exigida aqui, e não só em
      // aprovar_spec. Quando a SPEC já foi aprovada à parte, a declaração foi dada lá e o campo é ignorado.
      // REIN 27/10 23:57: a SPEC da PO subiu com o contrato PENDENTE (ela não procura consumidores) — a conclusão é aqui, da Arquiteta, com
      // `procurar_consumidores` rodado e o campo `contrato` completo. Sem ele o plano não vai ao Jean; completo, o pendente some e o
      // `spec.json` ganha os consumidores. (Pedir o ok de novo depois de uma recusa do Jean não exige de novo: o contrato já foi gravado.)
      const pendenteDeConsumidores = a.contrato?.pendenteDeConsumidores === true
      // 15/11 (avaliação de 14/11, 5.6; G6b): contrato a confirmar e `procurar_consumidores` nunca rodou — a recusa só mandava a Arquiteta rodar a
      // ferramenta e voltar. Agora a plataforma roda a procura com o nome que a PO deixou (`o_que`), mostra o resultado e segue a MESMA checagem:
      // a Arquiteta ainda declara os consumidores a partir dele. Sem `o_que` válido (ou projeto de uma pasta), a recusa de sempre traz o comando pronto.
      let procuraAutomatica = ''
      if (pendenteDeConsumidores && !(a.procurasDeConsumidores?.length) && exigeContrato(opts, a)) {
        procuraAutomatica = await procurarConsumidoresPelaPlataforma(opts, atividades, a.contrato?.oQue)
      }
      // Validar sem gravar (AJ): o contrato só entra no SPEC.md quando o pedido inteiro passa — senão a seção entraria
      // numa chamada recusada e o gate seguinte a mostraria como "a SPEC mudou".
      const validado = (fundida || pendenteDeConsumidores) && exigeContrato(opts, a) ? validarContrato(contrato, opts.projeto.repositorios ?? [], atividades.obterAtiva()?.procurasDeConsumidores ?? a.procurasDeConsumidores ?? [], { pendente: pendenteDeConsumidores }) : null
      if (validado && !validado.ok) recusas.push(...(validado.problemas ?? [validado.mensagem]))
      if (procuraAutomatica && recusas.length) recusas.push(`a plataforma rodou procurar_consumidores por você (o contrato estava a confirmar e a procura não tinha rodado). Declare o \`contrato\` completo a partir do resultado e chame aprovar_plano de novo:\n\n${procuraAutomatica}`)
      // 15/11 (avaliação de 14/11, foco 1.1): o roteiro de API do plano já foi rodado — a linha "ensaio: MÉTODO rota → status" de cada critério
      // de API precisa bater com uma chamada desta atividade (chamar_api, ou ler_legado). Sem host na ficha não há onde ensaiar: passa com aviso.
      let avisoDoEnsaio = ''
      // 15/11 (etapa 2): a forma da linha opcional "depois:" também é conferida no ok (o plano pode ter vindo de acrescentar_fase).
      recusas.push(...problemasDeLinhaDepois(a.fases))
      {
        const specLidoDoEnsaio = lerSpec(a.pasta)
        // 24/11: com critério revisto depois do ok, vale a lista vigente (o spec.json só é regravado no ok deste plano).
        const specDoEnsaio = specLidoDoEnsaio.ok ? { ...specLidoDoEnsaio, valor: specComCriteriosVigentes(specLidoDoEnsaio.valor, a) } : specLidoDoEnsaio
        if (specDoEnsaio.ok && specDoEnsaio.valor?.criterios.some((c) => c.provaPor === 'api')) {
          if (hostsDeProvaDoProjeto(opts.projeto.pasta, hostsDoPreviewVivo(a.pasta)).length === 0) {
            avisoDoEnsaio = `\n\n⚠ o roteiro de API não foi ensaiado: o projeto não declara host de prova (navegador.json/ambientes.json), então não há onde rodar a primeira chamada.`
          } else {
            recusas.push(...problemasDeEnsaioDeApi(a.fases, specDoEnsaio.valor, chamadasDeApiDaAtividade(a.pasta), a.leiturasDoLegado ?? []))
            // "ensaio: indisponível" aceito (ambiente fora): o plano passa e o Jean vê em destaque que o ensaio não foi feito.
            for (const motivo of ensaiosNaoFeitosDoPlano(a.fases)) avisoDoEnsaio += `

**⚠ ensaio de API não feito: ${motivo}**`
          }
        }
      }
      if (recusas.length > 0) {
        const mensagem = juntarProblemas('neste pedido', recusas)
        return erro(mensagem.includes('NADA foi enviado ao Jean') ? mensagem : `${mensagem} NADA foi enviado ao Jean.`)
      }
      const declarado = validado?.ok ? validado : null
      if (declarado) atividades.gravarContratoDaSpec(declarado.contrato)
      const notaDoContratoCompleto = (pendenteDeConsumidores && declarado ? completarContratoNoSpecJson(a.pasta, declarado.contrato) : '') + (procuraAutomatica ? `

(a plataforma rodou procurar_consumidores antes do ok)` : '')
      // Bloco 6: o Jean recusou o plano pedindo outro nome de branch — troca aqui, antes de perguntar de novo, sem cancelar.
      let nomeDaBranch = ''
      if (branch !== undefined) {
        const troca = renomearBranchDaAtividade(opts, atividades, branch)
        if (!troca.ok) return erro(troca.mensagem)
        nomeDaBranch = `\n\n**Branch da atividade:** \`${branch}\` (renomeada antes do seu ok).`
      }
      const specJunto = fundida
        ? `**A SPEC vai junto com o plano** (${gateUnico(a) ? `atividade de ${a.tipo}, porte ${a.porte}: um ok só` : 'é trivial'}: aprovar marca as duas, devolver volta para a SPEC).\n\n**Objetivo:** ${objetivoParaOCartao(a)}\n\n**Dentro do escopo:**\n${(escopoDaSpec?.dentro ?? []).map((x) => `- ${x}`).join('\n')}\n\n**Fora do escopo:**\n${escopoDaSpec?.fora.length ? escopoDaSpec.fora.map((x) => `- ${x}`).join('\n') : '- nada'}\n\n**Como saber que ficou certo:**\n${(a.criterios ?? []).map((c) => `- ${c.id}: ${c.texto}`).join('\n')}${declarado?.ok ? `\n\n**Contrato e consumidores nos outros repositórios:**\n${textoDoContrato(declarado.contrato)}` : ''}${doTimeDaSpec?.itens.length ? `\n\n**Decisões do time que valem aqui:**\n${doTimeDaSpec.itens.map((d) => `- ${d.origem} ${d.texto}`).join('\n')}` : ''}${gateUnico(a) && decisoesDaSpec.itens.length ? `\n\n**O que eu decidi sozinha na SPEC:**${decisoesDaSpec.itens.length === 1 ? ` ${decisoesDaSpec.itens[0]}` : `\n${decisoesDaSpec.itens.map((x) => `- ${x}`).join('\n')}`}` : ''}\n\n---\n\n`
        : ''
      // D5: a SPEC mudou depois do ok (o Jean devolveu o plano e ela voltou
      // ao discovery) — o que entrou no SPEC.md depois vai junto, à vista.
      // AK (REIN, 28/10): a seção do contrato que a PO deixou "a confirmar pela Arquiteta" entra no SPEC.md por
      // `gravarContratoDaSpec`, acima, DEPOIS do ok da SPEC — e aparecia duas vezes no cartão, a segunda sob "a SPEC mudou
      // depois do seu ok", que o Jean leu como mudança nas costas dele. Ela sai do bloco "mudou" e vai uma vez só, no
      // bloco do contrato, com a frase que diz o que o ok do plano significa para ela.
      const { resto: mudou, tinhaContrato } = semASecaoDoContrato(atividades.specDepoisDoOk())
      const specMudou = mudou
        ? `\n\n---\n\n**A SPEC mudou depois do seu ok:**\n\n${mudou.length > LIMITE_SPEC_MUDOU_NO_GATE ? `${mudou.slice(0, LIMITE_SPEC_MUDOU_NO_GATE)}\n\n_(cortado — o resto está no SPEC.md)_` : mudou}`
        : ''
      // 14/11 (ponto 3, mudança 4): critério revisto depois do ok da SPEC não derruba mais o ok — vai aqui, lado a lado com o aprovado, e o
      // ok do plano o aprova (o spec.json da QA é regravado nesse ok). Fica antes do "mudou": é o que o Jean não pode deixar de ver.
      const revistosNoCartao = a.criteriosRevistosEm ? blocoDosCriteriosRevistos(a.criteriosAprovados ?? [], a.criterios) : ''
      const blocoRevistos = revistosNoCartao
        ? `\n\n---\n\n**Critérios revistos depois do seu ok da SPEC** — o seu ok neste plano é o ok neles, e o spec.json que a QA lê passa a tê-los:\n${revistosNoCartao}`
        : ''
      // O contrato no cartão: o que a Arquiteta acabou de declarar, ou (pedindo o ok de novo depois de uma devolução) o que
      // já está gravado desde a chamada anterior — o Jean lê a mesma seção nas duas vezes, nunca sob "mudou".
      const contratoNoCartao = declarado?.contrato ?? (tinhaContrato && a.contrato?.confirmarPelaArquiteta && !a.contrato.pendenteDeConsumidores ? a.contrato : null)
      const rotuloDoContrato = declarado
        ? `a PO deixou a confirmar; a Arquiteta procurou${tinhaContrato ? ' — a seção entrou na SPEC depois do seu ok, e o seu ok no plano é o ok nela' : ''}`
        : 'a Arquiteta declarou na volta anterior; a seção está na SPEC desde então, depois do seu ok, e o seu ok no plano é o ok nela'
      const blocoDoContrato = !fundida && contratoNoCartao ? `\n\n**${TITULO_DA_SECAO_DO_CONTRATO}** (${rotuloDoContrato}):\n${textoDoContrato(contratoNoCartao)}` : ''
      // Seção própria e sempre presente, mesmo em "nada": o defeito que
      // ela conserta é de OMISSÃO, e uma seção que some quando não há o que
      // dizer treina o Jean a não procurá-la (§6.7).
      // G29 melhorias por agente, item 11: o aviso do corte que `definir_fases` gravou (plano acima do que o porte comporta) vai ao Jean
      // junto das decisões — é ele quem aprova o corte, e o aviso é o que a Arquiteta não pode deixar de dizer.
      const linhaDoCorteNoCartao = a.avisoDoCorte ? `aviso do corte: ${a.avisoDoCorte}` : ''
      // 02/11 (REIN): a árvore suja só era vista DEPOIS do ok (na criação da branch), e o Jean aprovou o mesmo plano duas vezes.
      // Ela é conferida antes do cartão: sem a árvore limpa, o ok não tem onde virar branch.
      const sujas = arvoresSujasAntesDoPlano(opts, a)
      if (sujas) return erro(sujas)
      // Beco 4 (OS Campo, dois oks gastos): o resto da criação da branch (ambiente, nome, base) também falhava só depois do clique. Conferido aqui, sem efeito
      // colateral; a recusa diz a saída, e a rede fora do ar vira aviso no cartão, não bloqueio.
      // 20/11 (rodada 13): `a` foi lida ANTES da troca de nome acima (`obterAtiva()` relê o disco e devolve outro objeto a cada chamada), então a
      // conferência recusava citando o nome ANTIGO da branch mesmo com `branch` novo no mesmo `aprovar_plano` — duas vezes, e um cartão a mais ao Jean.
      const daBranch = g.conferirBranchAntesDoPlano?.(opts, atividades.obterAtiva() ?? a)
      if (daBranch && !daBranch.ok) return erro(`antes do ok: ${daBranch.mensagem}\n\nNada foi perguntado ao Jean.`)
      const avisoDaBranch = daBranch?.ok && daBranch.avisos.length ? `\n\n⚠ ${daBranch.avisos.join('\n⚠ ')}` : ''
      // 07/11 (REIN, aceite da 6.2): o Jean não aprova fase de ambiente com comando que a guarda barraria (definir_fases já recusa;
      // aqui pega o plano gravado antes dessa regra).
      const doServidorNoOk = await recusaDosComandosDeAmbienteDoPlano(a.fases)
      if (doServidorNoOk) return erro(`o plano não foi ao Jean — corrija com definir_fases:\n${doServidorNoOk}`)
      const avisoDePublicacao = avisoDePublicacaoNoOk(a.fases, () => lerAmbientes(opts.projeto.pasta))
      // 28/11: o ambiente de teste do projeto fora do ar, dito aqui e não só depois do ok. Só com critério de tela/API e QA exigida; falha de leitura não derruba o cartão.
      let avisoDoAmbienteFora = ''
      try {
        const registroFora = g.ambienteDoProjetoFora?.() ?? null
        if (registroFora) {
          const specDoAviso = lerSpec(a.pasta)
          const doAviso = specDoAviso.ok ? specComCriteriosVigentes(specDoAviso.valor, a) : null
          const ids = (doAviso?.criterios ?? []).filter((c) => c.provaPor === 'tela' || c.provaPor === 'api').map((c) => c.id)
          const planoDoAviso = lerPlano(a.pasta)
          avisoDoAmbienteFora = blocoDoAmbienteForaNoCartao(registroFora, ids, planoDoAviso.ok && planoDoAviso.valor?.qa.exigida === true)
        }
      } catch {
        // só aviso: sem ele o cartão sai como antes
      }
      // 14/11 (ponto 3, mudança 1): o chat confere antes do Jean (uma volta só).
      const conf = preparoDaConferencia(a, 'gate-plano', conferencia, 'a Arquiteta')
      if (!conf.ok) return erro(conf.mensagem)
      const resposta = await opts.perguntar({
        ...conf.campos,
        tipo: 'gate-plano',
        natureza: 'aprovacao',
        rotulo: fundida ? 'Aprovação · SPEC e plano' : 'Aprovação · plano',
        texto: `${specJunto}${resumo}${nomeDaBranch}${avisoDaBranch}${blocoDoContrato}${avisoDePublicacao}${avisoDoAmbienteFora}${avisoDoEnsaio}${blocoDosTestesAntigos(a.testesAntigos, a.fases)}${blocoDoPlanoComCriteriosSemProva(a.semProvaExecutada)}\n\n---\n\n**O que eu decidi por conta própria:** ${decisoes.trim()}${linhaDoCorteNoCartao ? `\n\n⚠ ${linhaDoCorteNoCartao}` : ''}${blocoRevistos}${specMudou}`,
        frase: fraseParaOJean,
        // G.24 §3.D: as fases ESTRUTURADAS, direto do `atividade.json` — o
        // cartão do gate (`CartaoDecisao.tsx`) monta o checklist a partir
        // disto em vez de depender só da prosa de `texto` acima.
        fases: a.fases.map((f) => ({ numero: f.numero, nome: f.nome, teste: f.teste })),
        decisoes: linhaDoCorteNoCartao ? `${decisoes.trim()}\n${linhaDoCorteNoCartao}` : decisoes.trim(),
        ...(fundida
          ? {
              spec: {
                objetivo: objetivoParaOCartao(a),
                dentro: escopoDaSpec?.dentro ?? [],
                fora: escopoDaSpec?.fora ?? [],
                criterios: (a.criterios ?? []).map((c) => ({ id: c.id, texto: c.texto })),
                decisoes: decisoesDaSpec.itens,
                lido: [],
                naoVerificado: [],
                ...(declarado?.ok ? { contrato: declarado.contrato } : {})
              }
            }
          : {})
      })
      if (resposta.porChat) {
        atividades.registrarConferenciaDoChat('gate-plano', resposta.texto)
        return texto(textoDaDevolucaoDoChat('aprovar_plano', resposta.texto))
      }
      atividades.registrarConferenciaDoChat('gate-plano', null)
      if (resposta.aprovado !== true) {
        if (fundida) atividades.devolverSpec(resposta.texto, true)
        const resultado = texto(
          fundida
            ? `O Jean NÃO aprovou (a SPEC ia junto com o plano). O que ele respondeu (já gravado no SPEC.md):\n\n${resposta.texto}\n\nSe o que ele disse toca o entendimento, volte ao discovery e revise a SPEC (registrar_atividade); depois o plano (definir_fases). Se a SPEC deixou de ser trivial, peça o ok dela com aprovar_spec; senão, definir_fases com spec_trivial e aprovar_plano de novo.`
            : `O Jean NÃO aprovou o plano. O que ele respondeu:\n\n${resposta.texto}\n\nRevise o plano (definir_fases) levando isso em conta e peça o ok de novo. Se a revisão muda critério, registre "SPEC — Como saber que ficou certo" com a lista INTEIRA (C1 a Cn): o ok da SPEC não cai, o próximo cartão do plano mostra a diferença ao Jean e o ok dele regrava o spec.json da QA.`
        )
        // Situação `arquiteta:gate-recusa` (item 18): revelada aqui — a
        // recusa acabou de voltar. Uma vez por atividade: se o mesmo
        // plano voltar a ser recusado depois de revisado, ela já sabe a
        // regra ("SPEC e PLANO são LOOPS"); repetir o bloco a cada volta
        // não ensina nada novo, só rouba orçamento das regras que valem
        // sempre.
        return primeiraVez('arquiteta:gate-recusa', a.slug)
          ? comSituacional(resultado, 'arquiteta:gate-recusa')
          : resultado
      }
      // A branch nasce ANTES de a atividade virar "executando" (ver o
      // comentário de criarBranchDaAtividade): se o git falhar, o estado
      // continua "aguardando-ok" e nada fica pela metade.
      // (`atividades.obterAtiva()` e não `a`: o nome da branch pode ter sido trocado acima, e `a` é de antes)
      const branchResultado = criarBranchDaAtividade(opts, atividades, atividades.obterAtiva() ?? a)
      if (!branchResultado.ok) return erro(branchResultado.mensagem)
      let notaDoSpecJson = ''
      if (fundida) {
        const s = atividades.aprovarSpec(resposta.texto, true)
        if (!s.ok) return erro(s.mensagem)
        // G.29: a SPEC que foi junto neste ok também vira `spec.json` — sem `provaPor` (não há PO nesse caminho): tudo "codigo".
        const comSpec = atividades.obterAtiva()
        if (comSpec?.tipo && comSpec.porte) {
          const sj = montarSpecJson(
            { ...comSpec, comPo: false },
            {
              objetivo: objetivoParaOCartao(comSpec),
              dentro: escopoDaSpec?.dentro ?? [],
              fora: escopoDaSpec?.fora ?? [],
              decisoes: decisoesDaSpec.itens,
              contrato: declarado?.ok ? { muda: declarado.contrato.muda, oQue: declarado.contrato.oQue } : null,
              ...(doTimeDaSpec?.itens.length ? { decisoesDoTime: doTimeDaSpec.itens } : {}),
              aprovadaEm: comSpec.specAprovadaEm ?? new Date().toISOString()
            }
          )
          if (sj.ok) notaDoSpecJson = gravarSpecJson(comSpec, sj.valor.spec, sj.valor.avisos)
        }
      }
      const r = atividades.aprovarPlano(resposta.texto)
      let notaDosRevistos = ''
      if (r.ok) {
        if (!ehNada(decisoes)) atividades.anotarNoCaderno('Arquiteta', `Decidi no plano: ${decisoes.trim().slice(0, 2000)}`, { daPlataforma: true })
        // G.29: o plano em arquivo ganha o carimbo da aprovação (`aprovadoEm`). Atividade sem plano.json: nada a carimbar.
        const aprovada = atividades.obterAtiva()
        if (aprovada && lerPlano(aprovada.pasta).ok) marcarPlanoAprovado(aprovada.pasta)
        // 14/11 (ponto 3, mudança 4): os critérios revistos que o cartão mostrou entram no spec.json da QA.
        if (aprovada && revistosNoCartao) {
          const sj = criteriosRevistosNoSpecJson(aprovada.pasta, aprovada.criterios ?? [])
          notaDosRevistos = !sj.ok
            ? `\n\n⚠ spec.json NÃO foi regravado com os critérios revistos: ${sj.erro} A QA leria os velhos — regrave antes de entregar.`
            : sj.valor
              ? `\n\nspec.json regravado com os critérios revistos${sj.valor.novos.length ? ` (novos: ${sj.valor.novos.map((n) => `${n.id} provaPor ${n.provaPor}, inferido pelo texto`).join('; ')})` : ''}${sj.valor.sairam.length ? `; saíram ${sj.valor.sairam.join(', ')}` : ''}.`
              : ''
        }
      }
      return r.ok
        ? texto(`O Jean aprovou. O que ele disse: ${resposta.texto}\n\n${r.mensagem}${branchResultado.mensagem}${notaDoSpecJson}${notaDoContratoCompleto}${notaDosRevistos}`)
        : erro(r.mensagem)
}

// ---------------------------------------------------------------------------------------------------------------------
// A fase de ambiente de que outra depende vem antes da fase de código (15/11, avaliação de 14/11, item 1.1)
// ---------------------------------------------------------------------------------------------------------------------

type FaseDoGrafo = { numero: number; nome?: string; tipo?: string; estado: string; depende?: number[]; aguardaTriagem?: boolean }

/**
 * Rodada 5 da REIN: o techlead chamou `executar_fase` na fase de ambiente (que só abre a fase, sem executor) e em seguida `executar_fase` numa
 * fase de CÓDIGO independente, que BLOQUEIA até o dev, o teste e a verificação terminarem — a prova no teste05, o caminho crítico (a fase 2 dependia
 * dela), ficou 17 minutos parada. Aqui: as fases de ambiente EM CURSO de que alguma fase PENDENTE depende. A que espera triagem não conta
 * (está esperando uma resposta, não é caminho a cumprir).
 */
export function ambientesEmCursoQueOutrasEsperam(fases: ReadonlyArray<FaseDoGrafo>): Array<{ numero: number; nome: string; esperam: number[] }> {
  const achadas: Array<{ numero: number; nome: string; esperam: number[] }> = []
  for (const f of fases) {
    if (f.tipo !== 'ambiente' || f.estado !== 'em-curso' || f.aguardaTriagem) continue
    const esperam = fases.filter((x) => x.estado === 'pendente' && (x.depende ?? []).includes(f.numero)).map((x) => x.numero)
    if (esperam.length) achadas.push({ numero: f.numero, nome: f.nome ?? '', esperam })
  }
  return achadas
}

/** O que a resposta de `executar_fase` de uma fase de ambiente diz a mais quando outra fase espera por ela; `''` quando nenhuma espera. */
export function avisoDaFaseDeAmbienteQueAbreCaminho(numero: number, fases: ReadonlyArray<FaseDoGrafo>): string {
  const esperam = fases.filter((x) => x.estado === 'pendente' && (x.depende ?? []).includes(numero)).map((x) => x.numero)
  if (!esperam.length) return ''
  return `CUMPRA AGORA, antes de abrir fase de código: a fase ${esperam.join(', ')} espera${esperam.length > 1 ? 'm' : ''} por esta, e \`executar_fase\` de código deixa você bloqueado até o dev terminar.\n\n`
}

/**
 * A linha "pode rodar agora" de `estado_da_atividade` quando há fase de ambiente em curso de que outra depende: ela vem primeiro, e as de código
 * independentes aparecem como "depois dela, ou enquanto ela espera um cartão". `null` quando não há: vale o texto de sempre.
 */
export function linhaDeAgoraComAmbienteEmCurso(fases: ReadonlyArray<FaseDoGrafo>, prontas: ReadonlyArray<{ numero: number }>): string | null {
  const ambientes = ambientesEmCursoQueOutrasEsperam(fases)
  if (!ambientes.length) return null
  const primeiro = `\n\nVem primeiro: ${ambientes.map((a) => `a fase ${a.numero} (ambiente, em curso${a.nome ? `: ${a.nome}` : ''}) — a fase ${a.esperam.join(', ')} depende dela`).join('; ')}. Cumpra-a ANTES de abrir fase de código: \`executar_fase\` de código bloqueia você até o dev terminar.`
  const depois = prontas.length
    ? `\nDepois dela, ou enquanto ela espera um cartão, podem rodar as de código independentes: ${prontas.map((f) => f.numero).join(', ')}.`
    : ''
  return `${primeiro}${depois}`
}

/**
 * A barreira: `executar_fase` de CÓDIGO com fase de ambiente em curso de que outra pendente depende — recusa UMA vez (`jaAvisou`), com a explicação;
 * na segunda chamada passa, porque pode haver espera legítima por cartão. `null` quando passa. Não vale para a própria fase de ambiente nem
 * para a fase que o ambiente espera (ela não pode estar pendente de uma fase que depende dela).
 */
export function recusaDeFaseDeCodigoComAmbienteEmCurso(fases: ReadonlyArray<FaseDoGrafo>, numeroChamado: number, jaAvisou: boolean): { chave: string; mensagem: string } | null {
  const chamada = fases.find((f) => f.numero === numeroChamado)
  if (!chamada || chamada.tipo === 'ambiente') return null
  const ambientes = ambientesEmCursoQueOutrasEsperam(fases)
  if (!ambientes.length) return null
  const chave = ambientes.map((a) => a.numero).join(',')
  if (jaAvisou) return null
  const a = ambientes[0]!
  return {
    chave,
    mensagem:
      `a fase ${a.numero} (ambiente${a.nome ? `, "${a.nome}"` : ''}) está em curso e a fase ${a.esperam.join(', ')} depende dela: \`executar_fase\` de código deixa você bloqueado até o dev, o teste e a verificação terminarem, e a prova no ambiente (o caminho crítico) ficaria parada esse tempo todo. ` +
      `Cumpra a fase ${a.numero} primeiro. Se ela está esperando um cartão do Jean, chame executar_fase ${numeroChamado} de novo: desta vez a chamada passa.`
  }
}
