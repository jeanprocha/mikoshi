/**
 * O `settings` do SDK que desliga a atribuição de agente em commit e PR (20/11).
 *
 * Por que existe: o Claude Code, dentro da sessão, avisa o agente para fechar o commit com `Co-Authored-By: Claude … <noreply@anthropic.com>`
 * e o PR com "Generated with Claude Code". Em 5 de 9 atividades medidas em 19 e 20/11 o dev obedeceu ("o aviso do sistema pediu"), e em
 * duas de 18/11 o commit chegou à `homolog` do cliente. O repositório do cliente não fala de agente nem da plataforma.
 *
 * O nome da configuração está em `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` (tipo `Settings`, `attribution`, linhas ~5412-5427):
 * `attribution.commit` e `attribution.pr` ("Empty string hides attribution"); `sessionUrl: false` tira o trailer `Claude-Session`.
 * `includeCoAuthoredBy` (linha ~5432) é a forma antiga, "Deprecated: Use attribution instead"; vai junto só como cinto, para uma
 * versão do Claude Code que ainda leia só ela.
 *
 * `comSemAtribuicao` MESCLA ao que a sessão já passa em `settings` (a compactação da Arquiteta, por exemplo): nunca o substitui.
 * É o `settings` das opções (camada de maior precedência do SDK), então vale mesmo que o `.claude/settings.json` do repositório do
 * cliente diga outra coisa. É a camada 1; o gancho do commit (`recusaDeComandoDeGitComAssinatura`) e a conferência antes do merge
 * (`commitsComAssinatura`) são as camadas 2 e 3, para o caso de o modelo escrever o rodapé por conta própria.
 */
export const ATRIBUICAO_DESLIGADA = Object.freeze({ commit: '', pr: '', sessionUrl: false })

/** `settings` da sessão = o que ela já tinha + a atribuição desligada (esta vale sobre a do `base`). */
export function comSemAtribuicao(base = {}) {
  return { ...base, attribution: { ...ATRIBUICAO_DESLIGADA }, includeCoAuthoredBy: false }
}
