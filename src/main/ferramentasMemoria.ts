import { tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { MemoriaService } from './memoria'

/**
 * AS TRÊS FERRAMENTAS DE MEMÓRIA, DECLARADAS UMA VEZ (docs/G9-CABINE.md,
 * Fase 7a — "uma mente"). Extraídas de `ferramentas.ts` em 2026-09-09 pelo
 * mesmo motivo de `ferramentasCabine.ts`: a conversa que roda na VPS
 * (`src/main/conversa.ts`) precisa das MESMAS `lembrar`/`esquecer`/
 * `anotar_procedimento` — mesmo nome, mesma descrição — para escrever na
 * MESMA memória sincronizada (`sincronizarMente.ts`) que o PC lê. Só o
 * `MemoriaService` muda de instância (aponta para `~/mikoshi-conversa/memoria`
 * na VPS, `~/Mikoshi/memoria` no PC); o comportamento é idêntico.
 */
// Mesma situação de `criarFerramentasCabine` (ferramentasCabine.ts): anotar
// `ReturnType<typeof tool>[]` aqui troca um aviso de lint por um erro de tipo
// de verdade, porque `tool` é genérico. Mesma decisão de `criarFerramentas`
// em ferramentas.ts (aviso pré-existente, não desta etapa).
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function criarFerramentasMemoria(memoria: MemoriaService, onMemoria: (mensagem: string) => void) {
  return [
    tool(
      'lembrar',
      'Grava um fato durável na sua memória — coisas sobre o Jean, a máquina dele, preferências, ou algo que você aprendeu e não quer esquecer. Use categoria "perfil" para o que vale para sempre (nome, preferências, como a máquina dele é configurada) e "diario" para o que é do dia de hoje (o que aconteceu, decisões tomadas). Grave por conta própria quando notar algo assim — não precisa perguntar antes.',
      {
        fato: z
          .string()
          .min(3)
          .describe(
            'O fato em uma frase, em português, na terceira pessoa (ex.: "prefere respostas curtas de manhã").'
          ),
        categoria: z
          .enum(['perfil', 'diario'])
          .describe('"perfil" = vale para sempre. "diario" = só de hoje.')
      },
      async ({ fato, categoria }) => {
        const { arquivo } = memoria.lembrar(fato, categoria)
        onMemoria(fato)
        return {
          content: [{ type: 'text' as const, text: `Anotado em ${arquivo}.` }]
        }
      }
    ),

    tool(
      'esquecer',
      'Remove da memória qualquer linha que contenha o trecho informado — no perfil e nos diários. Use quando o Jean disser para esquecer algo ou quando você perceber que anotou algo errado.',
      {
        trecho: z.string().min(3).describe('Um pedaço de texto que identifique a linha a remover.')
      },
      async ({ trecho }) => {
        const r = memoria.esquecer(trecho)
        return {
          content: [
            {
              type: 'text' as const,
              text: r.ok
                ? `Removi ${r.removidas} linha(s) de: ${r.arquivos.join(', ')}.`
                : 'Não encontrei nada com esse trecho na memória.'
            }
          ]
        }
      }
    ),

    tool(
      'anotar_procedimento',
      'Grava o passo a passo de uma tarefa que o Jean acabou de te ensinar, para repetir sozinha da próxima vez sem precisar reaprender. Use um nome curto e descritivo.',
      {
        nome: z.string().min(3).describe('Nome curto da tarefa (ex.: "exportar relatório mensal").'),
        descricao: z.string().min(3).describe('Uma frase dizendo para que serve.'),
        passos: z
          .string()
          .min(3)
          .describe(
            'O passo a passo completo, em markdown, com todos os detalhes que importam (caminhos, comandos, nomes exatos).'
          )
      },
      async ({ nome, descricao, passos }) => {
        const { arquivo } = memoria.anotarProcedimento(nome, descricao, passos)
        onMemoria(`aprendi a fazer: ${nome}`)
        return {
          content: [{ type: 'text' as const, text: `Procedimento salvo em ${arquivo}.` }]
        }
      }
    )
  ]
}
