#!/usr/bin/env node
/**
 * Vigia do DKT (docs/G9-CABINE.md §4 9.4) — o de menor risco e menor
 * dependência do Jean da tabela do plano: só leitura, credencial já
 * configurada (docs/G8.8-AMBIENTE-DKT.md), nada de conta pessoal.
 *
 * A consulta de saúde é a MESMA classe de evidência do aceite real de 08/09
 * (G8.8-AMBIENTE-DKT.md §8.8): contagem de linhas de erro recentes no
 * `laravel.log` do ambiente. Não é a consulta SQL exata daquele aceite —
 * aquela dependia do esquema da tabela `dashboards`, que muda com o projeto e
 * com o tempo — é o sinal mais barato e mais estável que aponta para o mesmo
 * tipo de problema: o `laravel.log` foi justamente onde o aceite achou "o
 * único erro" que virou pista (`tempdb`/`ACTIVE_TRANSACTION`). Uma linha de
 * `tail | grep -c` é uma chamada, sem VPN parada no meio, sem SQL para validar.
 *
 * Testável sem VPS: `ambiente` chega por parâmetro (o mesmo desenho de
 * `consultar_ambiente`/`ambiente.mjs`), então o teste seco injeta um
 * `ambiente.comando` de mentira que devolve contagens diferentes em duas
 * leituras.
 */

export const CONFIG_PADRAO = {
  // Sem valor padrão de propósito: não há como adivinhar onde o DKT está
  // clonado na VPS. `rodar.mjs` avisa e pula o vigia se isto faltar.
  pastaProjeto: null,
  ambiente: 'homologacao',
  comando: "tail -n 1000 storage/logs/laravel.log 2>/dev/null | grep -c '\\.ERROR:'",
  /** A partir de quantas linhas de erro nas últimas 1000 o estado vira "alerta". */
  limiarErros: 1
}

export async function observar({ estado = {}, ambiente, log, config = {} }) {
  const cfg = { ...CONFIG_PADRAO, ...config }
  if (!cfg.pastaProjeto) {
    log('dkt-sem-config', { motivo: 'falta "pastaProjeto" em config.json → dkt' })
    return { novidades: [], estado }
  }

  const r = await ambiente.comando(cfg.pastaProjeto, cfg.ambiente, cfg.comando)
  if (!r.ok) {
    log('dkt-falhou', { erro: String(r.saida || '').slice(0, 200) })
    // Falha de leitura não é novidade — é o vigia sem conseguir olhar. O
    // estado anterior fica como estava, para não fingir uma transição.
    return { novidades: [], estado }
  }

  const erros = Number(String(r.saida).trim().split('\n')[0]) || 0
  const saudeAgora = erros >= cfg.limiarErros ? 'alerta' : 'ok'
  const novidades = []

  // Só a TRANSIÇÃO é novidade — a primeira leitura (sem `estado.saude` ainda)
  // apenas estabelece a linha de base, sem gerar aviso nenhum.
  if (estado.saude && estado.saude !== saudeAgora) {
    novidades.push({
      canal: 'dkt',
      de: `DKT (${cfg.ambiente})`,
      titulo: saudeAgora === 'alerta' ? 'erros novos no log' : 'log voltou ao normal',
      resumo:
        saudeAgora === 'alerta'
          ? `${erros} linha(s) de erro nas últimas 1000 do laravel.log de ${cfg.ambiente}`
          : `sem erro nas últimas 1000 linhas do laravel.log de ${cfg.ambiente} (estava em alerta)`,
      em: new Date().toISOString(),
      referencia: `${cfg.pastaProjeto}:storage/logs/laravel.log`
    })
  }

  return {
    novidades,
    estado: { ...estado, saude: saudeAgora, erros, em: new Date().toISOString() }
  }
}
