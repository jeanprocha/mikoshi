// Dublê do `window.mikoshi` (o preload) para olhar a ilha fora do app, com
// dados de demonstração SINTÉTICOS — nada aqui é conversa real do Jean.
// ?cena=vazia → palco sem atividade; padrão → cena de trabalho completa.
// Lido por scripts/captura/capturar.cjs (ver o cabeçalho lá).
;(function () {
  const ouvintes = new Set()
  const emitir = (evt) => ouvintes.forEach((cb) => cb(evt))
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
  const cena = new URLSearchParams(location.search).get('cena') || 'trabalho'
  const nada = () => {}
  // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 7): `?travado=modelo`
  // simula o Jean com `MIKOSHI_MODEL` definida — o `<select>` de modelo da
  // aba CONFIGURAÇÃO nasce desabilitado, com `title` explicando por quê. Sem
  // o parâmetro, os três campos (modelo/especulação/backchannel) nascem
  // livres — as duas cenas que `capturar.cjs` precisa para
  // `trabalho-dock-configuracao.png` (travado) e `vazia-dock-configuracao.png`
  // (livre).
  const modeloTravadoPorEnv = new URLSearchParams(location.search).get('travado') === 'modelo'
  // G.17 §G (docs/G17-DECISOES-NA-CONVERSA.md §G) — `?trilha=N` acrescenta
  // UMA atividade sintética de N fases à lista (`atividadesLista`, abaixo),
  // só para provar a trilha quebrando em duas fileiras com muitos pontos
  // (captura dedicada, `capturar-trilha.cjs`). Sem o parâmetro, a lista
  // continua exatamente a de sempre — nenhuma foto que os outros agentes já
  // tiram da cena 'trabalho' muda.
  const parametroFases = new URLSearchParams(location.search).get('trilha')
  // G.17 §I/J.5 (docs/G17-DECISOES-NA-CONVERSA.md §I, §J.5) — `?mapeadas=1`: a
  // captura dedicada do pin "N mapeadas" (capturar-g17i.cjs, mesmo espírito
  // isolado de `?trilha=N` acima). Sem o parâmetro, `atividadesLista`/
  // `pedirAtividades` continuam EXATAMENTE como antes — dkt aparece com
  // `estado:'aguardando-ok'` na lista, porque `capturar.cjs` (compartilhado)
  // seleciona "dkt" pelo texto e clica "assumir" nele; mexer nisso quebraria
  // aquele script. Com o parâmetro, dkt sai da lista de "ao vivo" (reflete o
  // estado real da VPS em 2026-09-12: as 4 pastas da dkt são todas
  // `registrada`, nenhuma viva) e entra só em `mapeadas` — desde J.5, isso
  // não desenha mais nada na tela para a dkt (o card só mostra o pin na
  // linha de quem também está ao vivo, nunca uma linha própria sem LED).
  const parametroMapeadas = new URLSearchParams(location.search).get('mapeadas') === '1'
  // G.19 (docs/G19-ASSUNTOS.md §2.7): `Preferencias` subiu para `versao: 2`
  // com os três números da barra ASSUNTOS — mesmos padrões do contrato
  // (`src/shared/types.ts`): 3 abertos, 10 min de ócio, 7 dias de recentes.
  let preferenciasAtuais = {
    versao: 2,
    assuntosAbertosMax: 3,
    assuntoOciosoMin: 10,
    assuntosRecentesDias: 7,
    modelo: modeloTravadoPorEnv ? 'sonnet' : 'auto',
    especulacao: true,
    backchannel: true
  }
  function travadosAtuais() {
    return { modelo: modeloTravadoPorEnv, especulacao: false, backchannel: false }
  }

  // G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): a pasta da atividade viva
  // "dkt" — mesmo projeto/título de `atividade()`, abaixo. `RAIZ_ATIVIDADES`
  // é a mesma raiz que `ilha/documentos/useListaDocumentos.ts` monta.
  const SLUG_ATIVIDADE = 'dkt-2026-09-11-relatorio-de-vendas-lento'
  // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "assumir": o id de sessão
  // fixo que `assumirTrabalho`/`abrirTerminal` combinam para simular a MESMA
  // sessão da arquiteta sendo retomada no terminal embutido, e o flag que
  // `atividade()` lê para carimbar `assumida: true` depois do clique.
  const SESSAO_ARQUITETA_DKT = 'aeb82a7d-1c41-4745-ae89-2a9bd58f25e6'
  let dktAssumida = false
  const RAIZ_ATIVIDADES = '/home/jean/atividades'

  // G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): a pergunta do laboratório
  // — as TRÊS opções são as da SPEC real do teste do laboratório (G16,
  // docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md: três níveis de prioridade,
  // "sem prioridade conta como média", `--por prioridade` ordenando da mais
  // alta para a mais baixa) — aqui como os TRÊS ASPECTOS que a Arquiteta
  // ainda precisa fechar com o Jean antes de escrever a fase, não o texto
  // literal da SPEC. `perguntaAberta` (mutável) vira `null` depois de
  // respondida — é o que `pedirPerguntasAbertas`/`responderPergunta` leem.
  let perguntaAberta = {
    apelido: 'laboratorio',
    id: 'pergunta-prioridade-1',
    texto:
      'Antes de escrever a fase de prioridade, um ponto que a SPEC não deixou claro: o que acontece quando o item não tem prioridade nenhuma definida?',
    opcoes: [
      { rotulo: 'valores', porque: 'trata como se fosse "baixa" — a mais neutra das três' },
      {
        rotulo: 'como se define',
        porque: 'obriga escolher alta, média ou baixa ao criar o item — nunca fica em branco'
      },
      {
        rotulo: 'ordenação',
        porque: 'deixa em branco e ordena por último, depois das três prioridades'
      }
    ],
    recomendacao: 'como se define',
    em: new Date().toISOString()
  }

  function entradasDocumento() {
    return [
      { nome: 'SPEC.md', tipo: 'arquivo', tamanho: 210, modificadoEm: '2026-09-11T08:00' },
      { nome: 'PLAN.md', tipo: 'arquivo', tamanho: 180, modificadoEm: '2026-09-11T08:20' },
      { nome: 'relatorio.pdf', tipo: 'arquivo', tamanho: 668, modificadoEm: '2026-09-11T09:00' },
      { nome: 'proposta.docx', tipo: 'arquivo', tamanho: 4095, modificadoEm: '2026-09-11T09:05' },
      { nome: 'captura.png', tipo: 'arquivo', tamanho: 130, modificadoEm: '2026-09-11T09:10' },
      { nome: 'diagrama.svg', tipo: 'arquivo', tamanho: 285, modificadoEm: '2026-09-11T09:15' },
      // G.13 §8 fase 2: json de propósito com uma linha enorme — prova a
      // quebra de linha (`trabalho-documento-json-longo.png`, capturar.cjs).
      { nome: 'dados.json', tipo: 'arquivo', tamanho: 520, modificadoEm: '2026-09-11T09:20' }
    ]
  }

  // G.13 §8 fase 2: uma string de 400 caracteres SEM espaço nenhum (o caso
  // que rolagem horizontal escondia) e um objeto bem aninhado — o que
  // `dados.json`, acima, devolve em `lerDocumentoVps`.
  const JSON_LONGO = {
    descricaoSemEspaco: 'x'.repeat(400),
    aninhado: { nivel1: { nivel2: { nivel3: { valor: 'bem fundo', lista: [1, 2, 3, 4, 5] } } } }
  }

  let fixturesCache = null
  async function fixturesBase64() {
    if (fixturesCache) return fixturesCache
    const r = await fetch('./fixtures/fixtures-base64.json')
    fixturesCache = await r.json()
    return fixturesCache
  }

  // G.18 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.2/§1.4) — o backlog
  // sintético para a captura headless da dock lateral de atividade:
  // 2 projetos (dkt, laboratorio), 3 dias, 5 itens, uma cancelada — já na
  // ordem que o main devolveria (mais recente primeiro; o front SÓ filtra,
  // nunca reordena, ver `SeletorBacklog.tsx`).
  const ITENS_BACKLOG = [
    {
      apelido: 'dkt',
      slug: 'dkt-2026-09-12-corrigir-filtro-de-status',
      titulo: 'corrigir filtro de status',
      estado: 'concluida',
      dataSlug: '2026-09-12',
      concluidaEm: '2026-09-12T09:40:00.000Z'
    },
    {
      apelido: 'laboratorio',
      slug: 'laboratorio-2026-09-12-ajustar-ordenacao',
      titulo: 'ajustar ordenação por prioridade',
      estado: 'concluida',
      dataSlug: '2026-09-12',
      concluidaEm: '2026-09-12T07:15:00.000Z'
    },
    {
      apelido: 'dkt',
      slug: 'dkt-2026-09-11-relatorio-de-vendas-lento',
      titulo: 'relatório de vendas lento',
      estado: 'concluida',
      dataSlug: '2026-09-11',
      concluidaEm: '2026-09-11T22:05:00.000Z'
    },
    {
      apelido: 'laboratorio',
      slug: 'laboratorio-2026-09-11-exportar-csv',
      titulo: 'exportar CSV com acentuação quebrada',
      estado: 'cancelada',
      dataSlug: '2026-09-11',
      concluidaEm: '2026-09-11T18:30:00.000Z'
    },
    {
      apelido: 'dkt',
      slug: 'dkt-2026-09-09-corrigir-timezone',
      titulo: 'corrigir timezone no relatório',
      estado: 'concluida',
      dataSlug: '2026-09-09',
      concluidaEm: '2026-09-09T14:00:00.000Z'
    }
  ]

  // G.18 §1.3 — a LINHA DO TEMPO de uma atividade do backlog: fatos
  // terminando em `concluida`/`cancelada`, SEM o nó `agora` (não há sessão
  // rodando) — o mesmo que `eventosDeAtividadeFechada` (main, agente M)
  // devolveria de verdade.
  function eventosBacklog(item) {
    const fim = new Date(item.concluidaEm).getTime()
    const t = fim - 3 * 3600e3
    return [
      { tipo: 'registrada', em: t, texto: 'atividade registrada' },
      { tipo: 'spec-escrita', em: t + 5 * 60e3, texto: 'SPEC escrita' },
      { tipo: 'plano-aprovado', em: t + 15 * 60e3, texto: 'plano aprovado' },
      {
        tipo: 'fase-concluida',
        em: t + 90 * 60e3,
        numero: 1,
        nome: 'corrigir',
        tentativa: 1,
        texto: `fase 1 · corrigir — concluída (1ª tentativa)`
      },
      item.estado === 'cancelada'
        ? { tipo: 'cancelada', em: fim, texto: 'atividade cancelada' }
        : { tipo: 'concluida', em: fim, texto: 'atividade concluída' }
    ]
  }

  // G.19 (docs/G19-ASSUNTOS.md §3.1) — a barra ASSUNTOS: 3 categorias (uma
  // automática, `dkt`, nascida de projeto; duas manuais) e 6 recentes
  // sintéticos cobrindo os três marcadores (LED cheio = aberto+foco, LED
  // vazado = aberto, ponto discreto = só recente) e a régua de tempo do
  // rodapé (min/h/ontem/dias). Mutável: abrir/fechar/criar/renomear/mover
  // reescrevem estas listas e reemitem — mesmo espírito de `dktAssumida`
  // acima, sem persistir nada além da vida da janela da captura.
  const MIN = 60e3
  const HORA = 3600e3
  const DIA = 24 * HORA
  const haOffset = (ms) => new Date(Date.now() - ms).toISOString()

  let assuntosCategorias = [
    { nome: 'PESSOAL', automatica: false, total: 20 },
    { nome: 'dkt', automatica: true, total: 5 },
    { nome: 'REIN', automatica: false, total: 3 }
  ]

  let assuntosRecentes = [
    {
      id: 'melhorar-meu-curriculo-2026-09-12',
      categoria: 'PESSOAL',
      titulo: 'Melhorar meu currículo',
      criadoEm: haOffset(20 * MIN),
      tocadoEm: haOffset(12 * MIN),
      aberto: true,
      foco: true
    },
    {
      id: 'plano-de-treino-2026-09-12',
      categoria: 'PESSOAL',
      titulo: 'Plano de treino',
      criadoEm: haOffset(2 * HORA),
      tocadoEm: haOffset(40 * MIN),
      aberto: true,
      foco: false
    },
    {
      id: 'visual-da-home-2026-09-12',
      categoria: 'dkt',
      titulo: 'Visual da home',
      criadoEm: haOffset(5 * HORA),
      tocadoEm: haOffset(3 * HORA),
      aberto: false,
      foco: false
    },
    {
      id: 'erro-variaveis-no-email-2026-09-11',
      categoria: 'dkt',
      titulo: 'Erro variáveis no email',
      criadoEm: haOffset(DIA + 2 * HORA),
      tocadoEm: haOffset(DIA),
      aberto: false,
      foco: false
    },
    {
      id: 'osfield-2026-09-10',
      categoria: 'REIN',
      titulo: 'osField',
      criadoEm: haOffset(2 * DIA + 3 * HORA),
      tocadoEm: haOffset(2 * DIA),
      aberto: false,
      foco: false
    },
    {
      id: 'mapeamento-do-banco-2026-09-07',
      categoria: 'REIN',
      titulo: 'Mapeamento do banco',
      criadoEm: haOffset(5 * DIA + 4 * HORA),
      tocadoEm: haOffset(5 * DIA),
      aberto: false,
      foco: false
    }
  ]

  function emitirAssuntos() {
    emitir({ kind: 'assuntos', categorias: assuntosCategorias, recentes: assuntosRecentes })
  }

  function achaOuCriaCategoriaDeAssunto(nome) {
    let cat = assuntosCategorias.find((c) => c.nome === nome)
    if (!cat) {
      cat = { nome, automatica: false, total: 0 }
      assuntosCategorias.push(cat)
    }
    return cat
  }

  window.mikoshi = {
    send: (text) => {
      console.info('[stub] send', text)
      // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — a cena `g20d`
      // (abaixo) intercepta uma mensagem `/arquiteta …` e responde pelo
      // canal `consulta-arquiteta`, do jeito que o main faria de verdade —
      // NUNCA passa por `roteiroResposta` (não é a Mikoshi quem responde).
      // Só nesta cena: em qualquer outra, `/arquiteta` nunca é digitado
      // pelo roteiro de ninguém, então isto não muda foto nenhuma já tirada.
      if (cena === 'g20d' && /^\/arquiteta\b/.test(text)) {
        const m = /^\/arquiteta\s+(\S+)\s+([\s\S]+)$/.exec(text)
        const apelido = m ? m[1] : 'dkt'
        const pergunta = m ? m[2] : text.replace(/^\/arquiteta\s*/, '')
        const id = `g20d-${Date.now()}`
        emitir({ kind: 'consulta-arquiteta', id, apelido, pergunta, estado: 'pensando' })
        setTimeout(() => {
          emitir({
            kind: 'consulta-arquiteta',
            id,
            apelido,
            pergunta,
            estado: 'respondeu',
            texto:
              '## Cache de sessão\n\nA sessão fica em memória no processo do main, chaveada pelo `sessionId` do SDK — não há Redis nem arquivo.\n\n- Uma entrada por conversa aberta\n- Expira ao trocar de conversa ou fechar o app\n- `conversas.ts` reidrata do disco quando falta'
          })
        }, 900)
        return
      }
      roteiroResposta(text)
    },
    respondTool: (id, approved) => {
      emitir({ kind: 'tool-resolved', id, approved })
    },
    interrupt: nada,
    enviarAudio: nada,
    enviarAudioParcial: nada,
    enviarAmbiente: nada,
    perguntarFimDeTurno: async () => ({ fim: true }),
    pedirBackchannel: nada,
    responderCapturaPc: nada,
    definirMudo: nada,
    sentencaTocada: nada,
    novaConversa: () => emitir({ kind: 'nova-conversa' }),
    pedirAutostart: () => emitir({ kind: 'autostart', ligado: false }),
    definirAutostart: nada,
    pedirContexto: () =>
      emitir({
        kind: 'contexto',
        resumo: { programa: 'Code.exe', titulo: 'mikoshi', discreto: false, emReuniao: false }
      }),
    definirContexto: nada,
    // G.14 onda 3: a seção CONVERSA da aba CONFIGURAÇÃO — `definirPreferencias`
    // respeita `travadosAtuais()` (nunca muda um campo travado, mesmo que
    // chamado) e reemite o par inteiro, do mesmo jeito que `index.ts` faz.
    pedirPreferencias: () =>
      emitir({
        kind: 'preferencias',
        preferencias: preferenciasAtuais,
        travados: travadosAtuais()
      }),
    definirPreferencias: (parcial) => {
      console.info('[stub] definirPreferencias', parcial)
      const travados = travadosAtuais()
      const proximo = { ...preferenciasAtuais }
      if ('modelo' in parcial && !travados.modelo) proximo.modelo = parcial.modelo
      if ('especulacao' in parcial && !travados.especulacao)
        proximo.especulacao = parcial.especulacao
      if ('backchannel' in parcial && !travados.backchannel)
        proximo.backchannel = parcial.backchannel
      // G.19 §2.7/§3.3 — os três números da barra ASSUNTOS: nenhum é
      // travado por env (não existe variável para eles), por isso sem
      // checagem de `travados` aqui.
      if ('assuntosAbertosMax' in parcial) proximo.assuntosAbertosMax = parcial.assuntosAbertosMax
      if ('assuntoOciosoMin' in parcial) proximo.assuntoOciosoMin = parcial.assuntoOciosoMin
      if ('assuntosRecentesDias' in parcial)
        proximo.assuntosRecentesDias = parcial.assuntosRecentesDias
      preferenciasAtuais = proximo
      emitir({ kind: 'preferencias', preferencias: preferenciasAtuais, travados })
    },
    definirHoverJanela: nada,
    focarChat: nada,
    desfocarChat: nada,
    pedirAtividadeAtiva: () => {
      if (cena === 'trabalho') emitir({ kind: 'atividade', resumo: atividade() })
    },
    // G.13 §6 (docs/G13-PALCO-NO-USO-REAL.md §6): o card de atividades —
    // duas em andamento na cena 'trabalho' (dkt esperando o ok do plano,
    // laboratorio rodando fase), nenhuma na cena 'vazia'.
    pedirAtividades: () =>
      emitir({
        kind: 'atividades',
        lista: cena === 'trabalho' ? atividadesLista() : [],
        mapeadas: mapeadasCena()
      }),
    pedirEspelhoTrabalho: (apelido) =>
      emitir({ kind: 'trabalho-espelho', apelido, itens: itensTrabalho() }),
    // G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): a LINHA DO TEMPO — só a
    // dkt tem eventos sintéticos (8, cobrindo os tipos que a captura prova);
    // qualquer outro apelido (laboratorio, por ex.) volta vazio, e a tela
    // mostra "nada ainda — a Arquiteta ainda não começou".
    //
    // G.18 §1.3 (docs/G18-DOCK-LATERAL-DE-ATIVIDADE.md §1.3): com `slug`, é
    // uma atividade do backlog — casa em `ITENS_BACKLOG` por apelido+slug e
    // devolve `eventosBacklog(item)` (sem o nó `agora`), carregando o
    // `slug` de volta no evento (o contrato pede isso sempre que o pedido
    // veio com slug).
    pedirLinhaDoTempo: (apelido, slug) => {
      if (slug) {
        const item = ITENS_BACKLOG.find((i) => i.apelido === apelido && i.slug === slug)
        emitir({ kind: 'linha-do-tempo', apelido, slug, eventos: item ? eventosBacklog(item) : [] })
        return
      }
      emitir({
        kind: 'linha-do-tempo',
        apelido,
        eventos: apelido === 'dkt' ? eventosLinhaDoTempo() : []
      })
    },
    // G.18 §1.4 — o backlog sintético inteiro, sem cache (o dublê não
    // precisa simular os 60s do main).
    pedirBacklog: () => emitir({ kind: 'backlog', itens: ITENS_BACKLOG }),
    // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): os apelidos para o
    // segundo nível do menu de `/` — `App.tsx` chama isto incondicionalmente
    // no mount (ao lado de `listarConversas`/`listarAssuntos`), então SEM
    // este stub TODA cena quebraria ao montar, não só `g20d`. Mesmos dois
    // apelidos usados em outro lugar deste dublê (`atividadesLista`).
    listarProjetos: () => emitir({ kind: 'projetos', apelidos: ['dkt', 'laboratorio'] }),
    interromperTrabalho: nada,
    recadoTrabalho: nada,
    // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): o gate do plano aberto do
    // dkt — a tecla PLANO (LinhaDePassos), a chave "ver o plano" (AVISOS) e
    // a barra de decisão (VisualizadorDocumento) leem daqui.
    pedirGatesDoPlano: () =>
      emitir({ kind: 'gates-do-plano', gates: cena === 'trabalho' ? [gateDoPlano()] : [] }),
    // G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A) — o cartão de decisão do
    // chat: `perguntaAberta` (mutável, declarada acima) é a pergunta do
    // laboratório, até `responderPergunta` a "consumir". `null` depois de
    // respondida — a próxima `perguntas-abertas` já sai sem ela, o mesmo
    // desenho de `pedirGatesDoPlano`/`decidirPlano` (G.13 §9).
    //
    // G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md): `cena === 'vitrine-
    // relance'` entra aqui também — sem isto, `usePerguntasAbertas` (chamado
    // de NOVO quando `Vitrine.tsx` monta no hover, além da instância de
    // `App.tsx`) pedia a lista outra vez e este stub respondia `[]` (preso a
    // `cena === 'trabalho'`), apagando a pergunta que o roteiro daquela cena
    // já tinha emitido direto — a decisão sumia bem na hora do hover.
    pedirPerguntasAbertas: () =>
      emitir({
        kind: 'perguntas-abertas',
        perguntas: (cena === 'trabalho' || cena === 'vitrine-relance') && perguntaAberta ? [perguntaAberta] : []
      }),
    responderPergunta: (apelido, id, resposta) => {
      console.info('[stub] responderPergunta', apelido, id, resposta)
      if (!perguntaAberta || perguntaAberta.apelido !== apelido || perguntaAberta.id !== id) {
        emitir({
          kind: 'pergunta-respondida',
          apelido,
          id,
          ok: false,
          erro: 'pergunta não encontrada'
        })
        return
      }
      perguntaAberta = null
      emitir({ kind: 'pergunta-respondida', apelido, id, ok: true })
      emitir({ kind: 'perguntas-abertas', perguntas: [] })
    },
    decidirPlano: (apelido, decisao, texto) => {
      console.info('[stub] decidirPlano', apelido, decisao, texto)
      emitir({ kind: 'plano-decidido', apelido, ok: true })
    },
    // G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): `slug` é o que faz a aba
    // DOCUMENTO (agora uma lista) saber que pasta pedir em `listarVps` —
    // sem ele `ListaDocumentos` (`ilha/documentos/`) fica presa em "nenhuma
    // atividade em andamento". O mesmo slug que `SLUG_ATIVIDADE` usa abaixo.
    pedirDocAtividade: (apelido, tipo) =>
      emitir({
        kind: 'atividade-doc',
        apelido,
        tipo,
        markdown:
          '# relatório de vendas lento\n\n## Fase 3 · migrar\n\nCriar índice em `pedidos.cliente_id`.',
        ...(tipo === 'atividade' ? { slug: SLUG_ATIVIDADE } : {})
      }),
    // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "assumir"/"devolver":
    // responde como o `TrabalhoService` de verdade responderia depois de
    // pausar a arquiteta (ou relançá-la) — `assumir-pronto` sem erro, com a
    // MESMA sessão que `abrirTerminal` usa para o prompt falso do `claude`
    // logo abaixo — e reemite `atividades` com/sem `assumida`, para a linha
    // do card e a chave do cabeçalho (assumir↔devolver) reagirem sem
    // precisar de outro gatilho.
    assumirTrabalho: (apelido) => {
      if (apelido !== 'dkt') return
      dktAssumida = true
      emitir({ kind: 'assumir-pronto', apelido, sessaoId: SESSAO_ARQUITETA_DKT })
      emitir({ kind: 'atividades', lista: atividadesLista(), mapeadas: mapeadasCena() })
    },
    devolverTrabalho: (apelido) => {
      if (apelido !== 'dkt') return
      dktAssumida = false
      emitir({ kind: 'devolvido', apelido })
      emitir({ kind: 'atividades', lista: atividadesLista(), mapeadas: mapeadasCena() })
    },
    observarCabine: async (ativo) => {
      if (!ativo || cena !== 'trabalho') return
      const b64 = await jpegBase64()
      emitir({
        kind: 'cabine-miniatura',
        jpegBase64: b64,
        largura: 640,
        altura: 360,
        url: 'https://ge.globo.com/futebol/times/athletico-pr/',
        titulo: 'ge.globo.com · agenda do Athletico-PR',
        em: Date.now()
      })
    },
    assumirCabine: nada,
    // G.13: abas de conversa e a aba VPS — sem estes o App lançava ao montar
    // (`listarConversas` no mount) e a árvore React inteira não aparecia.
    listarConversas: () =>
      emitir({
        kind: 'conversas',
        ativa: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
        lista: [
          {
            sessionId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
            titulo: 'Coluna zerada no pedido da DKT',
            grupo: 'DKT',
            criadaEm: Date.now() - 3600e3,
            atualizadaEm: Date.now() - 60e3
          },
          {
            sessionId: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
            titulo: 'Última tarefa feita na DKT',
            grupo: 'DKT',
            criadaEm: Date.now() - 7200e3,
            atualizadaEm: Date.now() - 1800e3
          },
          {
            sessionId: 'cccccccc-3333-4333-8333-cccccccccccc',
            titulo: 'Quanto tempo até Foz do Iguaçu',
            grupo: null,
            criadaEm: Date.now() - 86400e3,
            atualizadaEm: Date.now() - 80000e3
          }
        ]
      }),
    abrirConversa: nada,
    renomearConversa: nada,
    agruparConversa: nada,
    // G.19 (docs/G19-ASSUNTOS.md §2.5/§3.1) — os canais da barra ASSUNTOS,
    // no-ops que reescrevem `assuntosRecentes`/`assuntosCategorias` (acima)
    // e reemitem `assuntos`, do mesmo jeito que o main faria depois de cada
    // mudança (o evento sai sozinho a cada mudança, não só em resposta a
    // `listar`).
    listarAssuntos: () => emitirAssuntos(),
    abrirAssunto: (id) => {
      console.info('[stub] abrirAssunto', id)
      const item = assuntosRecentes.find((i) => i.id === id)
      if (item) {
        assuntosRecentes.forEach((i) => (i.foco = false))
        item.aberto = true
        item.foco = true
        item.tocadoEm = new Date().toISOString()
      }
      emitirAssuntos()
    },
    fecharAssunto: (id) => {
      console.info('[stub] fecharAssunto', id)
      const item = assuntosRecentes.find((i) => i.id === id)
      if (item) {
        item.aberto = false
        item.foco = false
      }
      emitirAssuntos()
    },
    criarAssunto: (categoria, titulo) => {
      console.info('[stub] criarAssunto', categoria, titulo)
      const cat = achaOuCriaCategoriaDeAssunto(categoria)
      cat.total += 1
      assuntosRecentes.forEach((i) => (i.foco = false))
      const agora = new Date().toISOString()
      const slug = titulo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
      assuntosRecentes.unshift({
        id: `${slug}-${agora.slice(0, 10)}`,
        categoria,
        titulo,
        criadoEm: agora,
        tocadoEm: agora,
        aberto: true,
        foco: true
      })
      emitirAssuntos()
    },
    renomearAssunto: (id, titulo) => {
      console.info('[stub] renomearAssunto', id, titulo)
      const item = assuntosRecentes.find((i) => i.id === id)
      if (item) item.titulo = titulo
      emitirAssuntos()
    },
    moverAssunto: (id, categoria) => {
      console.info('[stub] moverAssunto', id, categoria)
      const item = assuntosRecentes.find((i) => i.id === id)
      if (item && item.categoria !== categoria) {
        const antiga = assuntosCategorias.find((c) => c.nome === item.categoria)
        if (antiga) antiga.total = Math.max(0, antiga.total - 1)
        const nova = achaOuCriaCategoriaDeAssunto(categoria)
        nova.total += 1
        item.categoria = categoria
      }
      emitirAssuntos()
    },
    // G.13 §8: a pasta da atividade viva (`/home/jean/atividades/<slug>`)
    // devolve a lista que a captura headless prova — SPEC/PLAN e mais um de
    // cada tipo "rico" (pdf/docx/imagem/svg); qualquer outro caminho
    // continua com a listagem genérica de sempre (a aba VPS da dock).
    listarVps: (caminho) =>
      emitir({
        kind: 'vps-listagem',
        caminho,
        entradas:
          caminho === `${RAIZ_ATIVIDADES}/${SLUG_ATIVIDADE}`
            ? entradasDocumento()
            : [
                { nome: '.IA', tipo: 'pasta', tamanho: 4096, modificadoEm: '2026-09-10T22:10' },
                { nome: 'app', tipo: 'pasta', tamanho: 4096, modificadoEm: '2026-09-08T11:02' },
                {
                  nome: 'README.md',
                  tipo: 'arquivo',
                  tamanho: 2310,
                  modificadoEm: '2026-08-30T09:45'
                },
                { nome: '.env', tipo: 'arquivo', tamanho: 812, modificadoEm: '2026-09-07T16:20' }
              ]
      }),
    lerArquivoVps: (caminho) =>
      emitir({
        kind: 'vps-arquivo',
        caminho,
        conteudo: `# DKT

Portal de pedidos. Laravel + Vue 3 + Inertia.`,
        tamanho: 52,
        truncado: false,
        binario: false
      }),
    // G.13 §8: o conteúdo de uma aba de documento — SPEC/PLAN em markdown
    // sintético; os quatro "ricos" vêm de `./fixtures/fixtures-base64.json`
    // (PDF de uma página, docx com título/parágrafo/lista/tabela, PNG 8×8,
    // SVG simples — todos arquivos DE VERDADE, gerados fora deste stub).
    lerDocumentoVps: async (caminho) => {
      const nome = caminho.split('/').pop()
      if (nome === 'SPEC.md') {
        const texto =
          '# SPEC — relatório de vendas lento\n\nO relatório de pedidos leva mais de 40s para carregar em homologação com o filtro dos últimos 90 dias.\n'
        emitir({
          kind: 'vps-documento',
          caminho,
          nome,
          tamanho: texto.length,
          base64: btoa(unescape(encodeURIComponent(texto)))
        })
        return
      }
      if (nome === 'PLAN.md') {
        // G.17 §C (docs/G17-DECISOES-NA-CONVERSA.md §C): quatro cabeçalhos
        // datados de verdade — v1, revisão, aprovado e uma fase acrescentada
        // — para a captura `trabalho-plano-versoes.png` provar o seletor de
        // versões (`DocMarkdown.tsx`) com mais de uma chave. Compacto de
        // propósito (o PLAN.md real do laboratório tem 1126 linhas) — só o
        // bastante para cada versão ter uma fatia diferente para mostrar.
        const texto =
          '## Plano (00:38)\n\n1. medir a consulta em homologação\n2. criar índice em `pedidos.cliente_id`\n\n## Plano — revisão (00:44)\n\n1. medir a consulta em homologação\n2. criar índice em `pedidos.cliente_id`\n3. migrar e medir de novo\n\n## Plano aprovado pelo Jean (00:49)\n\n1. medir a consulta em homologação\n2. criar índice em `pedidos.cliente_id`\n3. migrar e medir de novo\n4. revisão\n5. consolidar\n\n## Fase acrescentada durante a execução (00:58)\n\n6. medir de novo com o índice novo em produção\n'
        emitir({
          kind: 'vps-documento',
          caminho,
          nome,
          tamanho: texto.length,
          base64: btoa(unescape(encodeURIComponent(texto)))
        })
        return
      }
      if (nome === 'dados.json') {
        const texto = JSON.stringify(JSON_LONGO)
        emitir({
          kind: 'vps-documento',
          caminho,
          nome,
          tamanho: texto.length,
          base64: btoa(unescape(encodeURIComponent(texto)))
        })
        return
      }
      // A aba VPS da dock abre pelo mesmo caminho (§8) — README.md é o
      // arquivo que já aparece na listagem genérica de `listarVps` acima.
      if (nome === 'README.md') {
        const texto = '# DKT\n\nPortal de pedidos. Laravel + Vue 3 + Inertia.\n'
        emitir({
          kind: 'vps-documento',
          caminho,
          nome,
          tamanho: texto.length,
          base64: btoa(unescape(encodeURIComponent(texto)))
        })
        return
      }
      const fixtures = await fixturesBase64()
      const base64 = fixtures[nome]
      if (base64) {
        // `atob` mede em caracteres UTF-16, mas o base64 aqui só carrega
        // bytes (0-255) — `.length` do binário decodificado é o tamanho real.
        emitir({ kind: 'vps-documento', caminho, nome, tamanho: atob(base64).length, base64 })
      } else {
        emitir({
          kind: 'vps-documento',
          caminho,
          nome,
          tamanho: 0,
          base64: null,
          erro: 'esse arquivo não existe'
        })
      }
    },
    // G.13 §8 fase 2: baixar — responde `'baixando'` e, depois de uma folga
    // (para a foto pegar o estado intermediário se quiser), `'concluido'`
    // com um `destino` fixo de mentira (nunca grava nada de verdade aqui —
    // é só o dublê da captura headless). `mostrarDownloadNaPasta` não abre
    // nada de verdade fora do Electron real: só loga.
    baixarDocumentoVps: (caminho) => {
      emitir({ kind: 'vps-download', caminho, estado: 'baixando' })
      setTimeout(() => {
        emitir({
          kind: 'vps-download',
          caminho,
          estado: 'concluido',
          destino: 'C:\\Users\\jean\\Downloads\\SPEC.md'
        })
      }, 700)
    },
    mostrarDownloadNaPasta: (destino) => console.info('[stub] mostrarDownloadNaPasta', destino),

    // G.13 §7 fase B (docs/G13-PALCO-NO-USO-REAL.md): a quinta aba — o
    // terminal embutido. `abrirTerminal` responde com uma sessão já viva
    // (sem isso o xterm ficaria numa tela em branco na foto) e um prompt
    // falso de PowerShell colorido (ANSI de verdade), para provar que o
    // xterm está desenhando célula por célula e não só recebendo texto cru.
    //
    // G.13 §12: `opts.assumir` (só em `tipo: 'vps'`) é o "assumir" — o
    // prompt falso vira um `claude --resume` de verdade retomando a MESMA
    // sessão que `assumirTrabalho` combinou acima, para a captura provar
    // que a dock abre já dentro do Claude Code da arquiteta, não num shell
    // vazio.
    abrirTerminal: (tipo, _cols, _rows, opts) => {
      emitir({ kind: 'terminal-estado', tipo, vivo: true, buffer: '' })
      if (tipo === 'vps' && opts && opts.assumir) {
        const prompt = 'jean@srv1789218:~/projetos/dkt$ '
        const cabecalho = `\x1b[36m›\x1b[0m Claude Code · sessão retomada (${SESSAO_ARQUITETA_DKT.slice(0, 8)}…)\r\n`
        const linha = '\x1b[2mLendo SPEC.md, PLAN.md e historico.md da atividade…\x1b[0m\r\n'
        emitir({
          kind: 'terminal-saida',
          tipo,
          dados: `${prompt}claude --resume '${SESSAO_ARQUITETA_DKT}'\r\n${cabecalho}${linha}${prompt}`
        })
        return
      }
      const prompt = 'PS C:\\Users\\jean> '
      const linha1 = '\x1b[92mOK\x1b[0m  build passou em 1.8s\r\n'
      const linha2 = '\x1b[91mERRO\x1b[0m 2 testes falharam em auth.spec.ts\r\n'
      emitir({
        kind: 'terminal-saida',
        tipo,
        dados: `${prompt}npm test\r\n${linha1}${linha2}${prompt}`
      })
    },
    escreverTerminal: nada,
    redimensionarTerminal: nada,
    fecharTerminal: (tipo) =>
      emitir({ kind: 'terminal-estado', tipo, vivo: false, codigoSaida: 0 }),
    consultarTerminais: nada,
    lerAreaDeTransferencia: () => '',
    escreverAreaDeTransferencia: nada,
    onEvent: (cb) => {
      ouvintes.add(cb)
      return () => ouvintes.delete(cb)
    }
  }

  let jpegCache = null
  async function jpegBase64() {
    if (jpegCache) return jpegCache
    const r = await fetch('./cabine-ver.jpg')
    const buf = await r.arrayBuffer()
    let s = ''
    new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b)))
    jpegCache = btoa(s)
    return jpegCache
  }

  // G.13 §2 (achado #11): a atividade parada no gate do plano — `aguardando-ok`,
  // todas as fases ainda `pendente`. É o cenário que a fileira desenhava toda
  // cinza antes das etapas SPEC/PLANO existirem (a queixa #11 do Jean).
  function atividade() {
    return {
      projeto: 'dkt',
      titulo: 'relatório de vendas lento',
      estado: 'aguardando-ok',
      ambiente: 'homolog',
      // G.13 §9: é por ele que a tecla PLANO acha o `PLAN.md` — o mesmo
      // slug de `SLUG_ATIVIDADE`/`gateDoPlano()`, abaixo.
      slug: SLUG_ATIVIDADE,
      // G.13 §12: aditivo, só depois do clique em "assumir" (ver
      // `assumirTrabalho`/`devolverTrabalho` acima) — o pin "assumida por
      // você" e a troca da chave do cabeçalho (assumir↔devolver) dependem
      // disto.
      ...(dktAssumida ? { assumida: true } : {}),
      fases: [
        { numero: 1, nome: 'medir', estado: 'pendente', tentativa: 1 },
        { numero: 2, nome: 'índice', estado: 'pendente', tentativa: 1 },
        {
          numero: 3,
          nome: 'migrar',
          estado: 'pendente',
          tentativa: 1,
          instrucao:
            'Migrar o índice em homologação e medir o relatório de novo com o mesmo filtro de 90 dias.'
        },
        { numero: 4, nome: 'review', estado: 'pendente', tentativa: 1 },
        { numero: 5, nome: 'consolidar', estado: 'pendente', tentativa: 1 }
      ]
    }
  }

  // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): o gate do plano aberto do
  // dkt — mesmo `apelido`/`slug` de `atividade()`, para a tecla PLANO, a
  // chave "ver o plano" e a barra de decisão terem o que abrir/mostrar.
  function gateDoPlano() {
    return {
      apelido: 'dkt',
      slug: SLUG_ATIVIDADE,
      titulo: 'relatório de vendas lento',
      texto: 'Resumo do plano...\n\n---\n\n**O que eu decidi por conta própria:** nada.'
    }
  }

  // G.13 §6: uma atividade rodando fase de verdade (usada pela lista de
  // `pedirAtividades`, abaixo, E pela captura da faixa "ao vivo" do
  // cabeçalho — `window.__mikoshiForcarFaseEmCurso`, G.14 onda 3).
  function laboratorioEmCurso() {
    return {
      projeto: 'laboratorio',
      titulo: 'zerar o cache de sessão',
      estado: 'executando',
      ambiente: 'homolog',
      fases: [
        { numero: 1, nome: 'medir', estado: 'ok', tentativa: 1 },
        {
          numero: 2,
          nome: 'limpar',
          estado: 'em-curso',
          tentativa: 1,
          instrucao: 'Zerar o cache de sessão em homologação e medir de novo.'
        },
        { numero: 3, nome: 'validar', estado: 'pendente', tentativa: 1 }
      ]
    }
  }

  // G.17 §G: uma atividade sintética com `quantidade` fases — metade (e um
  // pouco) já feita, uma em curso bem no meio, o resto pendente —, só para
  // a trilha ter algo variado para desenhar com 3/8/12 pontos de fase (mais
  // S e P: 5/10/14 pontos no total). Nomes de verdade, não "fase 1"/"fase
  // 2" — o teste quer provar que NOMES não se encavalam, e um nome de
  // verdade tem tamanho de verdade.
  const NOMES_DE_FASE = [
    'medir',
    'índice',
    'migrar',
    'revisão',
    'consolidar',
    'testar',
    'documentar',
    'revisão de testes',
    'otimizar',
    'validar',
    'publicar',
    'encerrar'
  ]
  function atividadeComFasesDeTeste(quantidade) {
    const numeroEmCurso = Math.ceil(quantidade / 2)
    const fases = []
    for (let i = 1; i <= quantidade; i++) {
      fases.push({
        numero: i,
        nome: NOMES_DE_FASE[(i - 1) % NOMES_DE_FASE.length],
        estado: i < numeroEmCurso ? 'ok' : i === numeroEmCurso ? 'em-curso' : 'pendente',
        tentativa: 1
      })
    }
    return {
      projeto: 'trilha-teste',
      titulo: `atividade sintética de ${quantidade} fases (G.17 §G)`,
      estado: 'executando',
      ambiente: 'homolog',
      fases
    }
  }

  // G.13 §6: a lista de `pedirAtividades` — dkt no gate do plano (a mesma
  // de `atividade()`, "esperando o seu ok") e laboratorio rodando uma fase,
  // para o card mostrar as duas cores de LED (ciano trabalhando/laranja
  // esperando você, G.17 §E) e a fileira expandida ter algo em curso de
  // verdade quando selecionada. `?trilha=N` (G.17 §G) acrescenta a terceira,
  // sintética, só para a captura dedicada da trilha de muitas fases.
  function atividadesLista() {
    const lista = parametroMapeadas ? [laboratorioEmCurso()] : [atividade(), laboratorioEmCurso()]
    if (parametroFases) lista.push(atividadeComFasesDeTeste(Number(parametroFases)))
    return lista
  }

  // G.17 §I/J.5: `laboratorio` (1 registrada, além da fase que já roda — o
  // pin fica ao lado da linha dela) e `dkt` (4 registradas, nenhuma viva —
  // desde J.5 não vira linha nenhuma, só fica disponível para quem perguntar
  // à Mikoshi) — só com `?mapeadas=1`. Não trava em `cena === 'trabalho'`
  // (diferente de antes) para `?cena=vazia&mapeadas=1` também funcionar: com
  // `lista` vazia (linha 169) e `mapeadas` preenchido, é exatamente o
  // cenário que prova que o card FASES não aparece só por causa de achados
  // mapeados (J.5) — capturado por `capturar-g17i.cjs`.
  function mapeadasCena() {
    return parametroMapeadas ? { laboratorio: 1, dkt: 4 } : {}
  }

  // G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1): chamado pela
  // captura headless (`capturar.cjs`) para a foto `*-cabecalho-ao-vivo.png`
  // — emite `laboratorioEmCurso()` como a atividade ÚNICA (`vitrine.atividade`,
  // o que a faixa "ao vivo" do cabeçalho lê), sem mexer em `atividade()`
  // (dkt, "aguardando-ok"/todas as fases pendentes) — aquele é o cenário do
  // gate do plano (`${cena}-plano-*`), e as duas atividades são
  // independentes (`atividades`, plural, vs. `atividade`, singular).
  window.__mikoshiForcarFaseEmCurso = () => {
    emitir({ kind: 'atividade', resumo: laboratorioEmCurso() })
  }

  // G.13 §11 (docs/G13-PALCO-NO-USO-REAL.md §11): 8 eventos sintéticos da
  // dkt, cobrindo os tipos que a captura `trabalho-linha-do-tempo.png` prova
  // — registrada, spec, plano proposto, pergunta, aprovada, fase 1
  // concluída, fase 2 iniciada, agora (o último, dourado, junto com o fluxo
  // bruto recolhido atrás de "ver tudo" — mesmos itens de `itensTrabalho()`).
  function eventosLinhaDoTempo() {
    const t = Date.now() - 4 * 3600e3
    return [
      { tipo: 'registrada', em: t, texto: 'atividade registrada' },
      { tipo: 'spec-escrita', em: t + 5 * 60e3, texto: 'SPEC escrita' },
      { tipo: 'plano-proposto', em: t + 12 * 60e3, texto: 'propôs o plano' },
      { tipo: 'pergunta', em: t + 13 * 60e3, texto: 'pediu o seu ok no plano' },
      {
        tipo: 'resposta',
        em: t + 20 * 60e3,
        texto: 'você aprovou: «Aprovado pela tela.»',
        aprovado: true
      },
      {
        tipo: 'fase-concluida',
        em: t + 55 * 60e3,
        numero: 1,
        nome: 'medir',
        tentativa: 1,
        texto: 'fase 1 · medir — concluída (1ª tentativa)'
      },
      {
        tipo: 'fase-iniciada',
        em: t + 58 * 60e3,
        numero: 2,
        nome: 'índice',
        tentativa: 1,
        texto: 'fase 2 · índice — iniciada (1ª tentativa)'
      },
      { tipo: 'agora', em: Date.now() - 12000, texto: 'Criando índice em `pedidos.cliente_id`…' }
    ]
  }

  function itensTrabalho() {
    const t = Date.now()
    return [
      { tipo: 'inicio', em: t - 120000, texto: 'sessão da arquiteta retomada em [dkt]' },
      { tipo: 'ferramenta', em: t - 100000, nome: 'mcp__mikoshi__observar_projeto', input: {} },
      {
        tipo: 'ferramenta',
        em: t - 80000,
        nome: 'mcp__mikoshi__consultar_ambiente',
        input: { ambiente: 'homolog' }
      },
      {
        tipo: 'saida',
        em: t - 79000,
        texto: 'homolog · 28 erros no log · linha de base',
        erro: false
      },
      {
        tipo: 'estacionado',
        em: t - 60000,
        ferramenta: 'mcp__mikoshi__executar_comando',
        motivo: 'o envelope só permite leitura fora da branch'
      },
      {
        tipo: 'ferramenta',
        em: t - 20000,
        nome: 'mcp__mikoshi__executar_fase',
        input: { fase: 3 }
      },
      { tipo: 'texto', em: t - 12000, texto: 'Criando índice em `pedidos.cliente_id`…' }
    ]
  }

  async function falar(texto) {
    for (const parte of texto.split(/(?<=\s)/)) {
      emitir({ kind: 'text-delta', text: parte })
      await dormir(8)
    }
    emitir({ kind: 'block-done' })
  }

  async function roteiroResposta(texto) {
    emitir({ kind: 'turno-iniciado' })
    await dormir(300)
    await falar(
      'Anotado. Isso eu resolvo antes de você terminar o café — e olha que o café é rápido.'
    )
    emitir({ kind: 'turn-done', costUsd: 0, custoDoTurno: 0.002, durationMs: 1200, isError: false })
  }

  async function roteiro() {
    // G.20 §1 (docs/G20-AJUSTES-DE-INTERFACE.md §1) — duas cenas ISOLADAS,
    // só para `capturar-g20.cjs`: o roteiro de sempre (abaixo) sempre
    // termina numa pendência presa (turno 3, tool-request nunca resolvido
    // por um `tool-resolved`) e um lembrete de 60s — nunca chega a "sem
    // novidades" de verdade, nem para tempo suficiente com uma ferramenta
    // rodando para dar tempo de uma foto. Retornam cedo, sem tocar no
    // roteiro compartilhado abaixo (cena=vazia/trabalho continuam iguais).
    if (cena === 'vitrine-ociosa') {
      await dormir(200)
      emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
      return
    }
    if (cena === 'vitrine-atividade') {
      await dormir(200)
      emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
      // `laboratorioEmCurso()` (G.13 §6, abaixo): já nasce com uma fase
      // 'em-curso' — a mesma atividade que a faixa "ao vivo" do cabeçalho
      // usa. Emite `atividade` (não `turno-iniciado`) para o rótulo virar
      // 'trabalhando' (ciano fixo) em vez de 'fazendo algo' — a prioridade
      // de `useStatusLinha` olha `ocupado` antes de `trabalhando`, e sem
      // `turno-iniciado` ele nunca liga.
      emitir({ kind: 'atividade', resumo: laboratorioEmCurso() })
      emitir({ kind: 'tool-start', toolName: 'mcp__mikoshi__executar_fase' })
      return
    }
    // G.24 §3.B (docs/G24-ANALISE-DE-USO-E-UX.md) — cena ISOLADA só para
    // `capturar-g24.cjs`: as três seções novas do modo relance de uma vez só
    // (decisão pendente, última fala, atividade com custo), para a captura
    // provar a ordem inteira — pendências → decisão → o agora → última fala
    // → atividade → cabine → botão. Emite os eventos direto (`perguntas-
    // abertas`/`ultima-fala`/`atividade`), sem passar pelos stubs de
    // `pedirPerguntasAbertas`/`pedirGatesDoPlano` (presos a `cena ===
    // 'trabalho'`, ver mais abaixo) — `usePerguntasAbertas`/`useGatesDoPlano`
    // atualizam o estado a partir do EVENTO, não da resposta do pedido.
    if (cena === 'vitrine-relance') {
      await dormir(200)
      emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
      emitir({ kind: 'perguntas-abertas', perguntas: [perguntaAberta] })
      emitir({
        kind: 'ultima-fala',
        texto:
          'Terminei de medir o cache — 40% mais rápido em homologação. Vou limpar e medir de novo antes de validar, sem precisar do seu ok agora.',
        em: Date.now(),
        id: 'captura-ultima-fala'
      })
      // `custoTotalUsd` (G.24 §3.B item 3): `laboratorioEmCurso()` não tem o
      // campo (é o stub de antes do G.24) — acrescentado aqui só para a
      // captura, sem mexer na função compartilhada com `vitrine-atividade`.
      emitir({ kind: 'atividade', resumo: { ...laboratorioEmCurso(), custoTotalUsd: 12.34 } })
      return
    }
    // G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — cena ISOLADA só para
    // `capturar-g20c.cjs`: um turno curto e completo (balão do Jean + UMA
    // fala dela com markdown de verdade — título, lista, negrito — `done`,
    // com modelo e duração no rodapé) para fotografar a hora fora do bloco,
    // a barra de ações no hover e a ficha "responder". O roteiro
    // compartilhado abaixo nunca termina um turno com markdown assim (a
    // frase de `roteiroResposta` é só prosa corrida), por isso uma cena à
    // parte em vez de reaproveitar `vazia`/`trabalho`.
    if (cena === 'g20c') {
      await dormir(200)
      emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
      emitir({
        kind: 'modelo-trocado',
        modelo: 'claude-sonnet-5',
        motivo: 'pergunta direta',
        esforco: 'low'
      })
      emitir({ kind: 'turno-iniciado' })
      emitir({ kind: 'voz-transcrito', texto: 'Resume o que ficou definido pra fase 2.' })
      await dormir(150)
      await falar(
        '# Fase 2 — índice\n\nFicou assim:\n\n- criar índice em `pedidos.cliente_id`\n- medir de novo em homologação\n- só então migrar\n\n**Nada foi decidido sem você.**'
      )
      emitir({
        kind: 'turn-done',
        costUsd: 0.01,
        custoDoTurno: 0.01,
        durationMs: 2400,
        isError: false
      })
      return
    }
    // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — cena ISOLADA só para
    // `capturar-g20d.cjs`: o chat nasce VAZIO (nenhum turno automático) —
    // quem fala é o próprio roteiro da captura, digitando `/arquiteta …` no
    // campo; a resposta sai pelo `send` acima (canal `consulta-arquiteta`),
    // nunca por aqui. Sem este `return`, o roteiro compartilhado abaixo
    // (que sempre acaba numa pendência presa, ver o comentário da 'g20c'
    // acima) rodava por baixo e sujava o chat com 3 blocos alheios antes
    // da primeira tecla da captura.
    if (cena === 'g20d') {
      await dormir(200)
      emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
      return
    }

    await dormir(200)
    emitir({ kind: 'session-init', model: 'claude-sonnet-5' })
    emitir({
      kind: 'modelo-trocado',
      modelo: 'claude-sonnet-5',
      motivo: 'pergunta factual com busca',
      esforco: 'low'
    })
    emitir({ kind: 'escuta-continua', ligado: true })
    emitir({ kind: 'voz-status', estado: 'pronto' })

    // Turno 1
    emitir({ kind: 'turno-iniciado' })
    emitir({
      kind: 'voz-transcrito',
      texto: 'Pesquisa pra mim quanto tempo demora de carro de Curitiba até Foz do Iguaçu.'
    })
    await dormir(150)
    emitir({ kind: 'tool-start', toolName: 'mcp__mikoshi__buscar_no_google' })
    await dormir(150)
    await falar(
      'Cerca de 638 km, umas 7 horas de carro pela BR-277. Menos que uma run completa de Elden Ring, mais que um episódio do Loki.'
    )
    emitir({
      kind: 'turn-done',
      costUsd: 0.01,
      custoDoTurno: 0.01,
      durationMs: 2100,
      isError: false
    })
    emitir({ kind: 'uso-contexto', tokens: 41200, janela: 80000 })

    // Turno 2
    emitir({ kind: 'turno-iniciado' })
    emitir({ kind: 'voz-transcrito', texto: 'E o próximo jogo do Athletico?' })
    await dormir(150)
    emitir({ kind: 'tool-start', toolName: 'mcp__mikoshi__buscar_no_google' })
    emitir({ kind: 'tool-start', toolName: 'mcp__mikoshi__cabine_navegar' })
    await dormir(150)
    await falar('Athletico e Coritiba, dia 11, no Couto Pereira. O site oficial e a ESPN batem.')
    emitir({
      kind: 'turn-done',
      costUsd: 0.02,
      custoDoTurno: 0.01,
      durationMs: 3300,
      isError: false
    })
    emitir({ kind: 'uso-contexto', tokens: 68000, janela: 80000 })

    // Turno 3, pendente
    emitir({
      kind: 'modelo-trocado',
      modelo: 'claude-haiku-4-5',
      motivo: 'repasse simples',
      esforco: null
    })
    emitir({ kind: 'turno-iniciado' })
    emitir({ kind: 'voz-transcrito', texto: 'Manda pro Claude Code avaliar os logs de hoje.' })
    await dormir(150)
    await falar('Vou mandar para a sessão «Visão Geral do Projeto». Ela só vê quando você retomar.')
    emitir({
      kind: 'tool-request',
      request: {
        id: 'req-1',
        toolName: 'mcp__mikoshi__enviar_ao_claude_code',
        displayName: 'Enviar ao Claude Code',
        description:
          'Manda uma mensagem para a sua sessão do Claude Code «Visão Geral do Projeto» e devolve a resposta dela.',
        motivo: 'essa sessão tem permissão de mexer na sua máquina',
        input: {
          mensagem:
            'avaliar os logs de hoje em ~/Mikoshi/logs/2026-09-10.jsonl e apontar o que quebrou',
          sessionId: '0a7ac414'
        }
      }
    })

    // G.13 §2 item 4: só o evento `aviso` empilha em AVISOS agora — dois de
    // verdade (lembrete, arquiteta) e três `nota` cruas que NÃO devem
    // aparecer lá (a queixa #2 do Jean: "🧹 nova conversa"/"Deixa eu
    // confirmar." empilhadas sem fazer sentido).
    emitir({ kind: 'lembrete-disparado', texto: 'Ligar para o contador às 15h' })
    emitir({
      kind: 'aviso',
      tipo: 'lembrete',
      texto: 'Ligar para o contador às 15h',
      em: Date.now()
    })
    emitir({
      kind: 'aviso',
      tipo: 'arquiteta',
      texto: 'A Arquiteta perguntou: posso migrar o índice em homologação?',
      apelido: 'dkt',
      em: Date.now(),
      // G.13 §9 + G.17 §A: a chave `abrir` em AVISOS — rola até o cartão do
      // gate no chat (`CartaoDecisao.tsx`), achado pelo apelido 'dkt'.
      acao: 'gate-plano'
    })
    // G.17 §A: o segundo tipo de `acao` em AVISOS — `abrir` aqui rola até o
    // cartão da PERGUNTA (não o gate), achado pelo apelido 'laboratorio'
    // (`perguntaAberta`, acima) — prova as duas linhas curtas com "abrir"
    // lado a lado em `trabalho-dock-avisos.png`.
    emitir({
      kind: 'aviso',
      tipo: 'arquiteta',
      texto: 'A Arquiteta do laboratório tem uma pergunta',
      apelido: 'laboratorio',
      em: Date.now(),
      acao: 'pergunta'
    })
    emitir({ kind: 'nota', texto: 'cópia guardada de agent.ts' })
    emitir({ kind: 'nota', texto: '🧹 nova conversa' })
    emitir({ kind: 'nota', texto: 'Deixa eu confirmar.' })

    if (cena === 'trabalho') {
      emitir({ kind: 'atividade', resumo: atividade() })
      emitir({
        kind: 'trabalho',
        apelido: 'dkt',
        item: {
          tipo: 'inicio',
          em: Date.now() - 120000,
          texto: 'sessão da arquiteta retomada em [dkt]'
        }
      })
    }
  }

  window.addEventListener('load', () => void roteiro())
})()
