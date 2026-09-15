/**
 * G.25 §12 item 1 (rodada 4f, docs/G25-LENTIDAO-DA-ARQUITETA.md §12).
 *
 * As ferramentas EMBUTIDAS do harness do Claude Code que abrem subagente,
 * agendamento, ou dependem de outra sessão/canal — nada disso existe no
 * desenho da Mikoshi (cada sessão é isolada; quem orquestra é a Arquiteta,
 * por `executar_fase`/`executar_fases`, não o SDK). `ponte-arquiteta.mjs` já
 * negava `Agent`/`Task` pelo nome (§6.7); o caso do "teste complexo" (G.25
 * §12) mostrou o motivo de ampliar: o EXECUTOR de uma fase abriu `Agent`,
 * agendou `ScheduleWakeup` (depois cancelado) e chamou `ListAgents` —
 * ferramentas que `ponte-trabalho.mjs` nunca negava, porque só a Arquiteta
 * tinha uma lista. Dali em diante o SDK passou a negar as chamadas
 * SEGUINTES do executor com a mensagem genérica "The user doesn't want to
 * take this action right now. STOP…", que não é a recusa do envelope e não
 * deixa rastro — o executor "parou" sem editar nada e a Arquiteta só via "a
 * fase já está em curso".
 *
 * Um módulo só, importado pelos dois lados (`ponte-arquiteta.mjs` e
 * `ponte-trabalho.mjs`), para a lista nunca divergir de novo.
 */
export const FERRAMENTAS_DE_HARNESS = [
  // Subagente — a §6.7 original: "revisar" com um subagente que não tem as
  // ferramentas do ciclo nem acesso ao projeto vira palpite disfarçado de
  // evidência. `Agent` é o nome atual, `Task` o antigo; os dois continuam
  // vivos ao mesmo tempo (a CLI lista `Task` no `system:init`, o modelo emite
  // `Agent` no `tool_use`), por isso os DOIS nomes.
  'Agent',
  'Task',
  'TaskOutput',
  'TaskStop',
  // Listar/gerenciar outros agentes — não existe "outro agente" para o
  // executor ou o revisor verem; só a Arquiteta orquestra, e não por aqui.
  'ListAgents',
  // Agendamento e mensageria entre sessões — o que travou o "teste
  // complexo": um despertar de 20 min some do log e deixa a sessão num
  // estado que ninguém está olhando.
  'ScheduleWakeup',
  'SendMessage',
  'Monitor',
  'CronCreate',
  'CronList',
  'CronDelete',
  'Workflow',
  // Modo de planejamento e worktree do harness — quem decide o plano é a
  // Arquiteta (ferramentas do ciclo), quem isola trabalho em worktree é
  // `executar_fases` (etapa 8.7c); um executor de fase não abre nenhum dos
  // dois por conta própria.
  'EnterPlanMode',
  'ExitPlanMode',
  'EnterWorktree',
  'ExitWorktree',
  // Pergunta ao usuário e gatilhos remotos — quem pergunta ao Jean é a
  // Arquiteta, por `perguntar_ao_jean`; o executor relata e para (contrato,
  // ponte/metodologia.md).
  'AskUserQuestion',
  'RemoteTrigger',
  'PushNotification'
]
