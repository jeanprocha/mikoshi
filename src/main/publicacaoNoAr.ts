/**
 * "O que está no ar" — a regra que impede a QA (e o fechamento) de seguir com código velho publicado.
 *
 * Caso real (quinta atividade da REIN, 30/10, PENDENCIAS-V3 1.32 / BG): a QA provou em HOMOLOGAÇÃO um build antigo. O critério C6
 * foi reprovado duas vezes — na 1ª o defeito era real e a fase 11 corrigiu o Web; o techlead chamou `entregar_para_qa` de novo SEM
 * republicar, e a 2ª rodada reprovou pelo mesmo motivo porque o Web no ar era o build das 00:08, anterior à fase 11. Custou 54 min,
 * duas rodadas de QA e as fases 12 e 13. Depois do review final aconteceu de novo: as correções (fases 14–18) foram mergeadas e a
 * atividade concluída sem republicar. Terceira atividade seguida.
 *
 * A plataforma já sabia as duas horas: o índice de escritas do ambiente (`indiceDoAmbiente.ts`) tem a última publicação, e a fase de
 * código tem a hora em que foi julgada ok (`Fase.concluidaEmIso`). Aqui só se compara. Função PURA — o chamador lê o índice e as
 * fases; assim a regra se testa sem disco (`scripts/testar-publicacao-no-ar.mjs`).
 *
 * Inerte onde não há publicação: sem nenhuma entrada `ok` de `publicação`/`envio` DESTA atividade (preview só, documentação,
 * atividade de verificação) a regra não diz nada — não inventa uma exigência de publicar para quem nunca publicou.
 *
 * Avaliação de 30/10 (QA, B2): a regra era por ATIVIDADE — numa atividade de dois repositórios, a publicação da Api cobria a fase do Web
 * concluída depois da publicação do Web; e o envio cuja impressão digital deu DIFERENTE (BR) saía `ok: false` e sumia da conta, como se
 * nunca tivesse acontecido. Agora a entrada do índice pode trazer `repositorios` e `impressao` (`EntradaDePublicacao`): com eles, cada fase
 * se compara à última publicação do repositório dela, e o envio diferente sem envio/publicação ok depois recusa a entrega e o concluir.
 */
import type { EntradaDoIndice } from './indiceDoAmbiente'

/** O que a regra lê de uma fase — `Fase` de `atividades.ts` satisfaz isto sem conversão. */
export type FaseParaPublicacao = {
  numero: number
  nome: string
  estado: string
  repositorio?: string
  documentacao?: boolean
  so_comentario?: boolean
  tipo?: 'ambiente'
  /** Avaliação de 30/10 (C2): fase de MEDIÇÃO só roda a suíte, sem código — não muda o que está no ar. */
  medicao?: boolean
  /** ISO da hora em que a fase foi julgada ok. Fase ok gravada antes deste campo não o tem e não pode ser comparada. */
  concluidaEmIso?: string
  /** O que a fase tocou (com o prefixo do repositório no multi-repo). Só de teste = não muda o que está no ar. */
  arquivosTocados?: string[]
}

/**
 * Caminho de teste: a pasta `tests/`/`test/`/`__tests__/`/`spec/` em qualquer nível, ou o arquivo `*Test.php`, `*.test.*`, `*.spec.*`.
 * Teste não vai para o servidor (a receita envia `app/`, o build), então a fase que só mexe nele não pede republicação.
 */
const RE_CAMINHO_DE_TESTE = /(?:^|\/)(?:tests?|__tests__|spec)\/|Test\.php$|\.(?:test|spec)\.[cm]?[jt]sx?$/

/** A fase tocou só arquivos de teste (02/11, REIN: as fases 9 e 10 da B1 pediram uma republicação idêntica e mais um reload). */
export function soMexeuEmTeste(f: Pick<FaseParaPublicacao, 'arquivosTocados'>): boolean {
  const t = f.arquivosTocados ?? []
  return t.length > 0 && t.every((c) => RE_CAMINHO_DE_TESTE.test(c))
}

export type PendenciaParaPublicacao = { titulo: string; motivo: string }

/** O que o envio (BR, `ponte/ambiente.mjs`) disse da impressão digital: igual nos dois lados, diferente, ou não conferida. */
export type ImpressaoDoEnvio = 'igual' | 'diferente' | 'nao-conferida'

/**
 * Avaliação de 30/10 (QA, B2): a entrada do índice com o que a regra precisa além do que `indiceDoAmbiente.ts` grava hoje —
 * `repositorios` (quais repositórios a publicação/o envio cobriu; sem o campo, a entrada vale para a atividade inteira, como antes) e
 * `impressao` (o resultado da impressão digital do envio). Os dois são opcionais: entrada antiga continua lida como sempre.
 */
export type EntradaDePublicacao = EntradaDoIndice & { repositorios?: readonly string[]; impressao?: ImpressaoDoEnvio }

export type ResultadoDaPublicacaoNoAr = {
  /** Há publicação nesta atividade e fase de código concluída depois dela (e nenhuma pendência de publicação a libera, no `concluir`). */
  defasada: boolean
  /** Vazia quando não está defasada. */
  mensagem: string
  /** A última entrada `ok` de publicação/envio da atividade; null = a atividade não publicou (regra inerte). */
  ultimaPublicacao: EntradaDoIndice | null
  /** As fases de código ok concluídas DEPOIS da última publicação (mesmo quando uma pendência libera o concluir). */
  fasesDepois: FaseParaPublicacao[]
  /** A pendência que liberou o `concluir` (só com `para: 'concluir'`). */
  liberadaPor: PendenciaParaPublicacao | null
  /** B2: o último envio cuja impressão digital deu DIFERENTE e que nenhuma publicação/envio ok posterior cobriu; null = nada a dizer. */
  envioDiferente: EntradaDePublicacao | null
}

/** Pendência em que o Jean decidiu, por escrito, deixar a publicação para depois. */
export const RE_PENDENCIA_DE_PUBLICACAO = /publica/i

const LIMITE_DO_COMANDO = 80

/** HH:MM no relógio do processo — o mesmo de `horaAgora()` (atividades.ts), que é o que o histórico.md e o checklist mostram ao techlead. */
export function horaLocal(iso: string): string {
  const d = new Date(iso)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * Fase que muda o que roda no servidor: está ok e não é de ambiente, de documentação nem ajuste só de comentário. NÃO exige `repositorio`:
 * projeto de uma pasta só não grava o campo (`conferirRepositorioDaFase` o recusa), e a fase dele é tão de código quanto a do multi-repo.
 */
export function ehFaseDeCodigoOk(f: FaseParaPublicacao): boolean {
  // Só comentário: o build publicado se comporta igual — exigir republicação por um comentário seria ruído que ensinaria o techlead a ignorar a recusa.
  // Repositório "projeto" é a pasta fora dos clones (script de prova, notas): nada dela vai ao ar. Em 05/11 a fase do script de prova da 6.1 fez a
  // entrega ser recusada por "código velho", e como ela é a única porta para o fechamento, a atividade ficou presa num laço de cartões.
  // Lista de arquivos MEDIDA e vazia (a fase "já existia" fechada sem executor, ou o dev que não mudou nada): nada novo para ir ao ar. Na 7.2
  // da REIN (11/11) ela contava como código posterior à publicação: a entrega pedia republicar e a republicação dizia "nada novo".
  // Sem a lista (fase antiga, medição que não rodou) continua contando, como antes.
  const naoMexeu = Array.isArray(f.arquivosTocados) && f.arquivosTocados.length === 0
  return f.estado === 'ok' && f.tipo !== 'ambiente' && f.repositorio !== 'projeto' && f.documentacao !== true && f.so_comentario !== true && f.medicao !== true && !soMexeuEmTeste(f) && !naoMexeu
}

/**
 * Um `git` que MUDA o que o clone do ambiente tem no disco (teste05 é um checkout do Ctrle): checkout/switch de branch, pull, reset
 * --hard, merge. O `git fetch` só baixa — não muda o que roda.
 */
const RE_GIT_QUE_PUBLICA = /^\s*git\s+(?:-C\s+\S+\s+)?(?:checkout|switch|pull|reset\s+--hard|merge)\b/

/** O envio da pasta de provas da atividade (`…/provas/…`) leva um script de prova, não o código: não é o que está no ar. */
const RE_ENVIO_DE_PROVA = /\/provas(?:\/|\s|$)[^→]*→/

/**
 * A entrada do índice muda o que está no ar? 01/11 (REIN, GET /clientes/{cod}): a regra só contava `publicação` e `envio`. O techlead pôs
 * o teste05 na branch por `git checkout -B` (gravado como "escrita") e a regra não viu — o Jean aprovou dois planos de publicação só
 * para o registro enxergar o que já estava lá. E o envio de `provas/f3` (o script da prova) contava como "a última entrega de arquivo".
 */
/**
 * O plano trocou o código que o servidor de aplicação serve? Envio, `mv` ou checkout na pasta do ambiente, sim. O que cai só em `escritaExtra`
 * é o site estático (o dist do Web da REIN), que não passa pelo opcache e não pede reload. 04/11 (item 4).
 */
export function planoTrocaCodigoDoServidor(
  passos: ReadonlyArray<{ tipo: string; destino?: string; comando?: string }>,
  escritaExtra: readonly string[]
): boolean {
  const soNoExtra = (texto: string): boolean => escritaExtra.some((e) => texto.includes(e))
  return passos.some((p) => {
    if (p.tipo === 'enviar') return !soNoExtra(p.destino ?? '')
    if (p.tipo !== 'comando') return false
    const c = (p.comando ?? '').trim()
    return (/^(?:git\s+(?:checkout|pull|merge|reset)|mv)\b/.test(c) || RE_ARTISAN_QUE_CACHEIA.test(c)) && !soNoExtra(c)
  })
}

/**
 * O cache do Laravel é PHP que o opcache serve: `route:cache`, `config:cache`, `optimize`… sem o reload depois, o servidor segue com o cache
 * velho. 13/11 (REIN, CPF/CNPJ): o `route:cache` rodou depois do reload, e a rodada 3 da QA provou a rota antiga.
 */
export const RE_ARTISAN_QUE_CACHEIA = /\bphp\s+(?:\S*\/)?artisan\s+(?:(?:route|config|view|event):(?:cache|clear)|optimize(?::clear)?)\b/

/**
 * As linhas de `git status --porcelain` que o merge deixaria para trás. Arquivo rastreado e modificado sempre conta: a árvore nasce limpa antes
 * do plano. Arquivo novo (`??`) só conta se a atividade o tocou: um arquivo solto de outra origem não pode travar o merge. Protegido não conta.
 * `prefixo` é o `Repo/` que os nomes de `tocados` carregam num projeto com vários repositórios.
 */
export function linhasForaDoCommit(porcelain: string, tocados: readonly string[], prefixo: string, protegidos: readonly string[]): string[] {
  return porcelain.split('\n').filter((l) => {
    if (!l.trim()) return false
    const caminho = l.slice(3).replace(/^.* -> /, '').trim().replace(/^"|"$/g, '')
    if (protegidos.some((p) => caminho.endsWith(p))) return false
    if (!l.startsWith('??')) return true
    const nome = `${prefixo}${caminho}`
    return tocados.some((t) => (nome.endsWith('/') ? t.startsWith(nome) : t === nome))
  })
}

/** A impressão digital de cada envio que chegou igual, pela saída do passo: destino final (sem `.novo`) → md5. */
export function digitaisDosEnvios(envios: ReadonlyArray<{ destino: string; saida: string }>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { destino, saida } of envios) {
    const m = /impressão digital ([0-9a-f]{32}), igual/.exec(saida)
    if (m && destino) out[destino.replace(/\.novo$/, '')] = m[1]!
  }
  return out
}

/**
 * Os destinos deste plano idênticos ao que a atividade já publicou no ambiente (mesma impressão digital da última vez que aquele destino foi
 * enviado). 04/11 (item 13): um cartão pediu republicar "as correções 14 e 15", que só tinham mexido em teste.
 */
export function enviosSemNovidade(
  envios: ReadonlyArray<{ destino: string; origem: string }>,
  entradas: readonly EntradaDoIndice[],
  ambiente: string,
  digitalLocal: (origem: string) => string | null
): string[] {
  const ultima = new Map<string, string>()
  for (const e of [...entradas].sort((x, y) => Date.parse(x.em) - Date.parse(y.em))) {
    if (e.ambiente !== ambiente || !e.ok) continue
    for (const [destino, md5] of Object.entries(e.digitais ?? {})) ultima.set(destino, md5)
  }
  return envios
    .map((x) => ({ final: x.destino.replace(/\.novo$/, ''), origem: x.origem }))
    .filter((x) => {
      const noAr = ultima.get(x.final)
      if (!noAr || !x.origem) return false
      return digitalLocal(x.origem) === noAr
    })
    .map((x) => x.final)
}

/**
 * 14/11 (ponto 3, mudança 2): a última impressão digital de cada destino que a atividade enviou a este ambiente, com a hora. O cartão de
 * merge dizia "commit não conferido" para o Web (envio de pasta, sem git no destino) mesmo com o md5 conferido no envio — "COMMIT.txt ou
 * md5 do Web não gravado" apareceu em 11 comentários do chat em 7 atividades.
 */
export function digitaisNoAr(entradas: readonly EntradaDoIndice[], ambiente: string): { destino: string; md5: string; em: string }[] {
  const ultima = new Map<string, { md5: string; em: string }>()
  for (const e of [...entradas].sort((x, y) => Date.parse(x.em) - Date.parse(y.em))) {
    if (e.ambiente !== ambiente || !e.ok) continue
    for (const [destino, md5] of Object.entries(e.digitais ?? {})) ultima.set(destino, { md5, em: e.em })
  }
  return [...ultima].map(([destino, v]) => ({ destino, ...v }))
}

export function contaComoPublicacao(e: Pick<EntradaDoIndice, 'tipo' | 'comando'>): boolean {
  if (e.tipo === 'publicação') return true
  if (e.tipo === 'envio') return !RE_ENVIO_DE_PROVA.test(e.comando)
  if (e.tipo === 'escrita') return RE_GIT_QUE_PUBLICA.test(e.comando)
  return false
}

export function ultimaPublicacaoDaAtividade(entradas: readonly EntradaDoIndice[], slug: string): EntradaDoIndice | null {
  let ultima: EntradaDoIndice | null = null
  for (const e of entradas) {
    if (e.atividade !== slug || !e.ok || !contaComoPublicacao(e)) continue
    const t = Date.parse(e.em)
    if (Number.isNaN(t)) continue
    if (!ultima || t > Date.parse(ultima.em)) ultima = e
  }
  return ultima
}

/**
 * B2 (avaliação de 30/10, QA): a última publicação/envio ok que cobriu UM repositório — a entrada que traz `repositorios` com o nome.
 * `null` quando nenhuma entrada da atividade nomeia esse repositório (aí vale a da atividade inteira, como antes: sem o dado, a regra
 * não inventa que o repositório nunca foi publicado).
 */
export function ultimaPublicacaoDoRepositorio(entradas: readonly EntradaDePublicacao[], slug: string, repositorio: string): EntradaDePublicacao | null {
  let ultima: EntradaDePublicacao | null = null
  for (const e of entradas) {
    if (e.atividade !== slug || !e.ok || !contaComoPublicacao(e)) continue
    if (!e.repositorios?.includes(repositorio)) continue
    const t = Date.parse(e.em)
    if (Number.isNaN(t)) continue
    if (!ultima || t > Date.parse(ultima.em)) ultima = e
  }
  return ultima
}

/**
 * B2 (avaliação de 30/10, QA — o BR de a9a0a9a mede a impressão digital do envio, e um envio DIFERENTE sai `ok: false`, que a regra de
 * antes simplesmente ignorava): o último envio que chegou diferente do que saiu, quando NENHUMA publicação/envio ok veio depois dele.
 * O que limpa uma divergência é só um envio/publicação posterior que deu certo — não uma tentativa posterior que falhou.
 */
export function envioComImpressaoDiferente(entradas: readonly EntradaDePublicacao[], slug: string): EntradaDePublicacao | null {
  const daAtividade = entradas.filter((e) => e.atividade === slug && contaComoPublicacao(e) && !Number.isNaN(Date.parse(e.em)))
  let diferente: EntradaDePublicacao | null = null
  for (const e of daAtividade) {
    // Vale para o envio avulso (enviar_ao_ambiente) e para o plano de publicar_no_ambiente, que também envia (passo `enviar`).
    if (e.impressao !== 'diferente') continue
    if (!diferente || Date.parse(e.em) > Date.parse(diferente.em)) diferente = e
  }
  if (!diferente) return null
  const quando = Date.parse(diferente.em)
  const cobertoDepois = daAtividade.some((e) => e.ok && Date.parse(e.em) > quando)
  return cobertoDepois ? null : diferente
}

export function publicacaoDefasada(args: {
  entradasDoIndice: readonly EntradaDePublicacao[]
  fases: readonly FaseParaPublicacao[]
  slug: string
  /**
   * Quem pergunta: a entrega à QA (padrão), a entrega ao fechamento ou o concluir. As duas últimas aceitam a pendência de publicação. Em 05/11 a 6.1 ficou
   * 2h06 presa: a triagem decidiu "pendência", mas a entrega é a única porta para o fechamento e não a lia. A QA continua sem aceitar: provaria código velho.
   */
  para?: 'qa' | 'fechamento' | 'concluir'
  pendencias?: readonly PendenciaParaPublicacao[]
  /**
   * 14/11 (ponto 1 da avaliação da semana): repositório → os ambientes que a ficha diz servi-lo (`publicacao.repositorios`). Com ele, a fase de
   * um repositório declarado que NENHUMA publicação desta atividade nomeia conta como não publicada — antes ela herdava a publicação de outro
   * repositório (a do Web na homologação "cobria" o Ctrle, que vai ao teste05). Ausente ou sem o repositório = a regra de antes.
   */
  ambientesDosRepositorios?: Readonly<Record<string, readonly string[]>>
}): ResultadoDaPublicacaoNoAr {
  const para = args.para ?? 'qa'
  const inerte = (ultimaPublicacao: EntradaDoIndice | null): ResultadoDaPublicacaoNoAr => ({ defasada: false, mensagem: '', ultimaPublicacao, fasesDepois: [], liberadaPor: null, envioDiferente: null })
  const ultimaPublicacao = ultimaPublicacaoDaAtividade(args.entradasDoIndice, args.slug)

  // B2: a impressão digital vem ANTES da hora das fases — um envio que chegou diferente do que saiu não é "o que está no ar", é um
  // servidor com arquivo quebrado; nem a pendência de publicação libera (o Jean adiou publicar, não aceitou publicar errado).
  const envioDiferente = envioComImpressaoDiferente(args.entradasDoIndice, args.slug)
  if (envioDiferente) {
    const comando = envioDiferente.comando.length > LIMITE_DO_COMANDO ? `${envioDiferente.comando.slice(0, LIMITE_DO_COMANDO - 1)}…` : envioDiferente.comando
    const mensagem =
      `${envioDiferente.tipo === 'publicação' ? 'a última publicação' : 'o último envio'} para "${envioDiferente.ambiente}" (${horaLocal(envioDiferente.em)}, ${comando}) chegou com impressão digital DIFERENTE da que saiu daqui, e nenhum envio ou publicação ok veio depois — o que está no servidor não é o que a branch tem. ` +
      (para === 'qa' ? 'A QA provaria um arquivo quebrado: reenvie (enviar_ao_ambiente, ou uma fase de ambiente com publicar_no_ambiente), confira "igual nos dois lados" e entregue depois.' : 'Concluir agora deixaria o servidor com um arquivo quebrado: reenvie (enviar_ao_ambiente, ou uma fase de ambiente com publicar_no_ambiente), confira "igual nos dois lados" e conclua depois.')
    return { defasada: true, mensagem, ultimaPublicacao, fasesDepois: [], liberadaPor: null, envioDiferente }
  }
  if (!ultimaPublicacao) return inerte(null)

  const semPublicacaoPropria = args.fases.filter(
    (f) => ehFaseDeCodigoOk(f) && !!f.repositorio && (args.ambientesDosRepositorios?.[f.repositorio]?.length ?? 0) > 0 && !ultimaPublicacaoDoRepositorio(args.entradasDoIndice, args.slug, f.repositorio)
  )
  if (semPublicacaoPropria.length) {
    const liberada = para !== 'qa' ? ((args.pendencias ?? []).find((p) => RE_PENDENCIA_DE_PUBLICACAO.test(p.titulo) || RE_PENDENCIA_DE_PUBLICACAO.test(p.motivo)) ?? null) : null
    if (liberada) return { defasada: false, mensagem: '', ultimaPublicacao, fasesDepois: semPublicacaoPropria, liberadaPor: liberada, envioDiferente: null }
    const repos = [...new Set(semPublicacaoPropria.map((f) => f.repositorio as string))]
    const onde = repos.map((r) => `${r} (ambiente: ${(args.ambientesDosRepositorios?.[r] ?? []).join(' ou ')})`).join('; ')
    const quais = semPublicacaoPropria.map((f) => `${f.numero} (${f.nome})`).join(', ')
    const mensagem =
      `nenhuma publicação desta atividade levou ${repos.length > 1 ? 'os repositórios' : 'o repositório'} ${onde} ao ar, e as fases ${quais} mudaram ${repos.length > 1 ? 'esses repositórios' : 'esse repositório'}. ` +
      `A última publicação ("${ultimaPublicacao.ambiente}", ${horaLocal(ultimaPublicacao.em)}) é de outro repositório. ` +
      (para === 'qa'
        ? 'A QA provaria o código antigo: publique antes (fase de ambiente com publicar_no_ambiente no ambiente dele) e entregue depois.'
        : 'Publique antes (fase de ambiente com publicar_no_ambiente). Se o Jean decidiu deixar para depois, a pendência com "publicação" no título ou no motivo libera.')
    return { defasada: true, mensagem, ultimaPublicacao, fasesDepois: semPublicacaoPropria, liberadaPor: null, envioDiferente: null }
  }

  // Fase sem `concluidaEmIso` (ok antes do campo existir) fica de fora: sem hora não há comparação, e bloquear no escuro seria pior que não avisar.
  // B2: a referência de cada fase é a última publicação DO REPOSITÓRIO dela quando alguma entrada nomeia esse repositório (REIN: Api publicada às
  // 01:00 não cobre o Web corrigido às 00:30 e publicado às 00:08); sem entrada que o nomeie, vale a última da atividade, como antes.
  const referenciaDe = (f: FaseParaPublicacao): EntradaDePublicacao => (f.repositorio ? (ultimaPublicacaoDoRepositorio(args.entradasDoIndice, args.slug, f.repositorio) ?? ultimaPublicacao) : ultimaPublicacao)
  const fasesDepois = args.fases.filter((f) => ehFaseDeCodigoOk(f) && !!f.concluidaEmIso && Date.parse(f.concluidaEmIso) > Date.parse(referenciaDe(f).em))
  if (fasesDepois.length === 0) return inerte(ultimaPublicacao)

  const liberadaPor = para !== 'qa' ? ((args.pendencias ?? []).find((p) => RE_PENDENCIA_DE_PUBLICACAO.test(p.titulo) || RE_PENDENCIA_DE_PUBLICACAO.test(p.motivo)) ?? null) : null
  if (liberadaPor) return { defasada: false, mensagem: '', ultimaPublicacao, fasesDepois, liberadaPor, envioDiferente: null }

  // A publicação citada na mensagem é a referência da primeira fase defasada: no multi-repo, a do repositório dela.
  const citada = referenciaDe(fasesDepois[0])
  const porRepositorio = citada !== ultimaPublicacao
  const quais = fasesDepois.map((f) => `${f.numero} (${f.nome}${f.repositorio ? `, repositório ${f.repositorio}` : ''}) concluída às ${horaLocal(f.concluidaEmIso as string)}`)
  const comando = citada.comando.length > LIMITE_DO_COMANDO ? `${citada.comando.slice(0, LIMITE_DO_COMANDO - 1)}…` : citada.comando
  const noAr = `o que está no ar em "${citada.ambiente}"${porRepositorio && fasesDepois[0].repositorio ? ` para o repositório ${fasesDepois[0].repositorio}` : ''} é a ${citada.tipo === 'envio' ? 'última entrega de arquivo' : citada.tipo === 'escrita' ? 'troca de código no clone' : 'publicação'} das ${horaLocal(citada.em)} (${comando}), anterior à${fasesDepois.length > 1 ? 's' : ''} fase${fasesDepois.length > 1 ? 's' : ''} ${quais.join('; ')}`
  const mensagem =
    para === 'qa'
      ? `${noAr} — a QA provaria código velho (foi assim que C6 reprovou duas vezes em 30/10). Republique antes: republicar_no_ambiente refaz o último plano aprovado em "${citada.ambiente}" (sem plano anterior, publicar_no_ambiente com o plano da receita) e entregue depois.`
      : para === 'fechamento'
        ? `${noAr} — o merge partiria de um ambiente com o build anterior. Republique antes: republicar_no_ambiente refaz o último plano aprovado em "${citada.ambiente}" (sem plano anterior, publicar_no_ambiente). Se a Arquiteta decidir deixar para depois, a pendência dela, com "publicação" no título ou no motivo, libera esta entrega e aparece no fechamento.`
        : `${noAr} — concluir agora deixaria o ambiente com o build anterior (foi assim que a homologação ficou velha em 30/10). Publique antes: acrescente uma fase de ambiente com o plano de publicação (publicar_no_ambiente) e conclua depois. ` +
        'Se o Jean decidiu deixar a publicação para depois, registre essa decisão com registrar_pendencias (título ou motivo dizendo "publicação") e chame concluir_atividade de novo.'
  return { defasada: true, mensagem, ultimaPublicacao, fasesDepois, liberadaPor: null, envioDiferente: null }
}

/**
 * 10/11 (REIN, abas, fichário e Novo cliente da Nova OS): o cartão de merge subia um preview em TODA atividade (341 s: cópia do banco
 * vencida e build do Web) com o mesmo código já publicado na homologação, que é onde o Jean testa. Aqui se decide se o ambiente de
 * teste já tem o código final: há publicação ok desta atividade fora da produção, nenhuma fase de código ok depois dela (a mesma régua
 * de `publicacaoDefasada`, sem pendência que libere) e, com mais de um repositório tocado, cada um com publicação própria registrada.
 */
export function ambienteDeTesteEmDia(args: {
  entradasDoIndice: readonly EntradaDePublicacao[]
  fases: readonly FaseParaPublicacao[]
  slug: string
  ambientesDosRepositorios?: Readonly<Record<string, readonly string[]>>
}): { ambiente: string; em: string } | null {
  const defasagem = publicacaoDefasada({ entradasDoIndice: args.entradasDoIndice, fases: args.fases, slug: args.slug, para: 'qa', ...(args.ambientesDosRepositorios ? { ambientesDosRepositorios: args.ambientesDosRepositorios } : {}) })
  const ultima = defasagem.ultimaPublicacao
  if (!ultima || defasagem.defasada || defasagem.fasesDepois.length) return null
  if (/produ/i.test(ultima.ambiente)) return null
  const repos = [...new Set(args.fases.filter(ehFaseDeCodigoOk).map((f) => f.repositorio ?? ''))]
  if (repos.length > 1 && repos.some((r) => !r || !ultimaPublicacaoDoRepositorio(args.entradasDoIndice, args.slug, r))) return null
  return { ambiente: ultima.ambiente, em: ultima.em }
}
