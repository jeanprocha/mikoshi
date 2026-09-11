/**
 * O que ela sabe sobre o que foi REALMENTE ouvido, por turno de voz
 * (G.10.3, docs/G10-CONVERSA.md §10.3).
 *
 * Por que existe: até 2026-09-09 nenhum dos três jeitos de interromper
 * (nome, Ctrl+Alt+P, botão) dizia ao modelo quanto do que ele gerou foi
 * realmente falado — ele registrava como dito TUDO que gerou. Depois de
 * duas interrupções, ele "lembrava" de ter contado coisas que o Jean nunca
 * ouviu, e respondia em cima dessa mentira (§3c do G10-CONVERSA.md).
 *
 * Quem sabe a verdade é o REPRODUTOR, no renderer: só ele sabe se uma
 * sentença tocou até o fim ou foi cortada no meio (ver reprodutor.ts,
 * `paradaForcada`). Ele avisa o main por um canal só-local
 * ('voz:sentenca-tocada', ver index.ts/CANAIS_SO_LOCAIS) sempre que uma
 * sentença termina de tocar POR CONTA PRÓPRIA — nunca quando é cortada à
 * força. Esta classe só junta as duas pontas — quem gerou (`falarSentenca`,
 * em index.ts) e quem confirma ter ouvido até o fim (o aviso do
 * reprodutor) — por `turnoId` (o mesmo id de `voice.ts`, §0.3.2: nunca um
 * segundo identificador para a mesma sequência de fala).
 *
 * Guarda TEXTO, não posição: combinar por índice pareceria mais simples,
 * mas quebraria assim que uma sentença no meio falhasse na síntese (
 * `voz-fala-erro`, index.ts) — ela nunca chegaria ao reprodutor, e um
 * índice desalinharia "geradas" e "ouvidas" silenciosamente, apontando a
 * ÚLTIMA OUVIDA errada. Guardando o texto de cada confirmação (na ordem em
 * que ela chega — o reprodutor é sequencial por natureza, uma sentença só
 * começa a tocar depois da anterior terminar), a última sobrescrita É a
 * última realmente ouvida, sem depender de nenhuma sentença que se perdeu
 * no caminho.
 */
export class FalaOuvida {
  /** turnoId → quantas sentenças foram efetivamente mandadas para `falar()`. */
  private geradas = new Map<string, number>()
  /** turnoId → quantas o reprodutor confirmou terem tocado até o fim. */
  private ouvidas = new Map<string, number>()
  /** turnoId → texto da ÚLTIMA sentença confirmada (sobrescrita a cada aviso). */
  private ultimaOuvida = new Map<string, string>()

  /** Chamado sempre que uma sentença é mandada para `falar()` (falarSentenca, index.ts). */
  gerou(turnoId: string): void {
    this.geradas.set(turnoId, (this.geradas.get(turnoId) ?? 0) + 1)
  }

  /** Chamado quando o reprodutor confirma, pelo canal 'voz:sentenca-tocada', que uma sentença tocou até o fim. */
  ouviu(turnoId: string, sentenca: string): void {
    this.ouvidas.set(turnoId, (this.ouvidas.get(turnoId) ?? 0) + 1)
    this.ultimaOuvida.set(turnoId, sentenca)
  }

  /** Só leitura, sem esquecer (2026-09-10): quanto do turno já foi gerado e ouvido — decide se a frase seguinte do Jean ainda emenda na anterior (costura.ts). */
  consultar(turnoId: string): { geradas: number; ouvidas: number } {
    return { geradas: this.geradas.get(turnoId) ?? 0, ouvidas: this.ouvidas.get(turnoId) ?? 0 }
  }

  /**
   * O corte (10.1): devolve o que foi efetivamente ouvido daquele turno e
   * esquece a contabilidade — depois do corte, aquele turnoId nunca mais
   * fala, então guardar mais tempo só vazaria memória (mesmo cuidado do
   * comentário de `filasFala` em voice.ts).
   */
  cortar(turnoId: string): { geradas: number; ouvidas: number; ultimaOuvida: string | null } {
    const resultado = {
      geradas: this.geradas.get(turnoId) ?? 0,
      ouvidas: this.ouvidas.get(turnoId) ?? 0,
      ultimaOuvida: this.ultimaOuvida.get(turnoId) ?? null
    }
    this.esquecer(turnoId)
    return resultado
  }

  /** Turno terminou (com ou sem corte) — a contabilidade dele não serve mais. */
  esquecer(turnoId: string): void {
    this.geradas.delete(turnoId)
    this.ouvidas.delete(turnoId)
    this.ultimaOuvida.delete(turnoId)
  }
}
