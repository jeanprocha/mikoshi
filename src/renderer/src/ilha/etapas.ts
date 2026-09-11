import type { ResumoAtividade } from '../../../shared/types'

// As etapas de uma atividade antes das fases (G.13) — compartilhadas pela
// fileira de passos e pela vitrine. Módulo próprio: exportar função de um
// arquivo de componente quebra o fast refresh.

/**
 * O pin do cabeçalho em linguagem humana (G.13, docs/G13-PALCO-NO-USO-REAL.md
 * §1 achado #11, §2): o ciclo real de uma atividade é
 * `spec → aguardando-ok → executando` — no gate do plano nenhuma fase
 * começou ainda, e mostrar o `estado` cru ali ("aguardando-ok") era a mesma
 * fileira toda cinza que o Jean viu e não entendeu ("não é dado errado", diz
 * o plano — a fileira só sabia desenhar fases, não as etapas antes delas).
 */
export function rotuloEtapa(atividade: NonNullable<ResumoAtividade>): string {
  switch (atividade.estado) {
    case 'spec':
      return 'escrevendo a SPEC'
    case 'aguardando-ok':
      return 'esperando o seu ok no plano'
    case 'executando': {
      const emCurso = atividade.fases.find((f) => f.estado === 'em-curso')
      const total = atividade.fases.length
      if (!total) return 'executando'
      return emCurso ? `fase ${emCurso.numero} de ${total}` : `fase de ${total}`
    }
    default:
      // Outros estados (registrada/concluída/cancelada) nunca chegam aqui —
      // `Ilha.tsx` só monta este card com atividade acompanhada (G.13 §2
      // item 1). Sobrevive como rede de segurança, não caminho esperado.
      return atividade.estado
  }
}

/** A classe da tecla de etapa (SPEC ou plano) para o estado da atividade — a fileira e a vitrine usam a mesma régua. */
export function classeDaEtapa(estado: string, etapa: 'spec' | 'plano'): string {
  if (etapa === 'spec') return estado === 'spec' ? 'mk-tecla-curso ilha-passo-pulsar' : 'mk-tecla-ok'
  if (estado === 'spec') return ''
  return estado === 'aguardando-ok' ? 'mk-tecla-curso ilha-passo-pulsar' : 'mk-tecla-ok'
}
