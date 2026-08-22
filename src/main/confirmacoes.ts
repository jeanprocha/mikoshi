/**
 * Central de confirmações compartilhada por qualquer agente em execução
 * (a conversa principal e subagentes de projeto, ver subagenteProjeto.ts).
 *
 * Existe para que o cartão de confirmação apareça sempre no mesmo lugar
 * (o chat principal) não importa qual agente pediu — sem isso, cada
 * AgentService precisaria de seu próprio roteamento de resposta, e o IPC
 * `chat:tool-response` teria que saber qual instância perguntar.
 */

type Resolvedor = (aprovado: boolean) => void

const pendentes = new Map<string, Resolvedor>()

/** Registra uma confirmação pendente. Devolve uma função para cancelá-la (timeout/abort). */
export function registrar(id: string, resolver: Resolvedor): () => void {
  pendentes.set(id, resolver)
  return () => {
    pendentes.delete(id)
  }
}

/** Resolve uma confirmação pendente, se ainda existir (idempotente). */
export function responder(id: string, aprovado: boolean): void {
  const resolver = pendentes.get(id)
  if (!resolver) return
  pendentes.delete(id)
  resolver(aprovado)
}
