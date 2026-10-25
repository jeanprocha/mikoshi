#!/usr/bin/env node
/**
 * O ÍNDICE (G.28 E8, docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3 E8/§6) —
 * um SQLite pequeno (`node:sqlite`, nativo, sem dependência nova — a mesma
 * régua do pedido) que PROJETA os eventos do `sessao.jsonl` de cada
 * atividade em tabelas consultáveis. "O log é o agente" (§2): o JSONL
 * continua sendo a VERDADE; este arquivo nunca escreve nele, só lê e
 * projeta. Se o `indice.db` sumir ou corromper, `reprojetar` refaz tudo do
 * zero a partir dos JSONLs arquivados — o índice é sempre reconstruível, o
 * JSONL nunca é.
 *
 * `abrirIndice(caminho)` cria o arquivo e as sete tabelas (se não
 * existirem) e devolve o `DatabaseSync`. `projetarEvento(db, chave, evento)`
 * é a função de projeção: UMA chamada por evento do JSONL, `chave` sendo o
 * SLUG da atividade a que este evento pertence (quem chama rastreia isso —
 * ver `ponte-arquiteta.mjs#criarOuvinteDoIndice`, molde igual ao
 * `criarOuvinteDoHistoriador` já existente). Nenhum evento sem `chave`
 * conhecida é perdido silenciosamente por erro — é ignorado de propósito
 * (não há atividade para atribuir), e sempre dentro do padrão "erro no
 * índice nunca derruba quem chama" que `ponte-arquiteta.mjs` já aplica ao
 * redor de cada chamada.
 *
 * IDEMPOTÊNCIA — a chave primária natural de cada tabela é quem garante que
 * projetar o MESMO evento duas vezes (replay de um JSONL relido, ou dois
 * `reprojetar` seguidos) produz as MESMAS linhas, nunca duplicatas:
 *  - `atividades`: `slug`.
 *  - `fases`: `slug + numero + tentativa` — a abertura (`ferramenta-inicio`
 *    de `executar_fase`/`executar_fases`) só cria uma tentativa nova quando
 *    NENHUMA fase com o mesmo `slug + numero + inicio` (o carimbo `em` do
 *    evento, que é único por chamada real) já existe; o fechamento
 *    (`fase-fim`) sempre atualiza a tentativa de número mais alto — chamar
 *    de novo com os mesmos dados escreve os mesmos valores.
 *  - `perguntas`: `slug + id`.
 *  - `ferramentas`: `sessionId + toolUseId`.
 *  - `reviews`: sem chave natural exposta (um review de fundo pode abrir e
 *    fechar mais de uma vez pela mesma fase) — a proteção é "só abre um
 *    novo se `slug + inicio` ainda não existe", mesma régua de `fases`.
 *  - `sessoes`: `sessionId`.
 *
 * O QUE O ÍNDICE NÃO GUARDA, DE PROPÓSITO: texto de evidência, instrução,
 * pergunta/resposta do Jean, ou qualquer prosa — só tipos, tamanhos, nomes,
 * horários e números. É a mesma régua de privacidade que `historiador.mjs`
 * já segue ("sem texto" nos erros). Por isso `consultar placar` (abaixo)
 * não consegue reproduzir TODAS as 13-15 linhas do placar G.25 de
 * `scripts/validar-fluxo.mjs` (caracteres gerados, tamanho de veredito, a
 * heurística de instrução "evidência/commit" e o boletim de texto dependem
 * do conteúdo cru) — essas saem "– sem dado" no placar do índice, na mesma
 * régua "sem dado nunca é ✗" que o placar já segue; `validar-fluxo.mjs`
 * continua com o caminho por arquivo como o placar COMPLETO.
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import { homedir } from 'os'
import { fileURLToPath } from 'url'

const DDL = `
CREATE TABLE IF NOT EXISTS atividades (
  slug TEXT PRIMARY KEY,
  apelido TEXT,
  titulo TEXT,
  estado TEXT,
  criadaEm TEXT,
  concluidaEm TEXT,
  custoFasesUsd REAL,
  custoConducaoUsd REAL,
  custoTotalUsd REAL,
  custoFinalEm TEXT,
  fasesPlanejadas INTEGER,
  fasesExecutadas INTEGER,
  cicloReviewMs INTEGER,
  tempoTotalMs INTEGER,
  juizNota REAL
);
CREATE TABLE IF NOT EXISTS fases (
  slug TEXT NOT NULL,
  numero INTEGER NOT NULL,
  tentativa INTEGER NOT NULL,
  nome TEXT,
  modelo TEXT,
  inicio TEXT,
  fim TEXT,
  custoUsd REAL,
  resultado TEXT,
  testeCodigo INTEGER,
  PRIMARY KEY (slug, numero, tentativa)
);
CREATE TABLE IF NOT EXISTS perguntas (
  slug TEXT NOT NULL,
  id TEXT NOT NULL,
  tipo TEXT,
  em TEXT,
  respondidaEm TEXT,
  aprovado INTEGER,
  PRIMARY KEY (slug, id)
);
CREATE TABLE IF NOT EXISTS ferramentas (
  sessionId TEXT NOT NULL,
  toolUseId TEXT NOT NULL,
  slug TEXT,
  nome TEXT,
  ok INTEGER,
  ms INTEGER,
  em TEXT,
  PRIMARY KEY (sessionId, toolUseId)
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  tipo TEXT,
  fase INTEGER,
  inicio TEXT,
  fim TEXT,
  achados INTEGER,
  sintese INTEGER
);
CREATE TABLE IF NOT EXISTS sessoes (
  sessionId TEXT PRIMARY KEY,
  slug TEXT,
  modelo TEXT,
  inicio TEXT,
  fim TEXT,
  custoUsd REAL
);
`

/** Caminho padrão — `~/mikoshi-ponte/indice.db`, ao lado dos JSONLs arquivados desta mesma ponte. */
export function caminhoPadrao() {
  return join(homedir(), 'mikoshi-ponte', 'indice.db')
}

/** `CREATE TABLE IF NOT EXISTS` não adiciona coluna a uma tabela já existente — esta migração pequena garante colunas acrescentadas depois de um `indice.db` já criado (ex.: `juizNota`, do juiz de trajetória, G.28 E6) sem exigir apagar e reprojetar. */
function garantirColuna(db, tabela, coluna, tipo) {
  const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all()
  if (!colunas.some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`)
}

/** Cria a pasta (se faltar), abre o banco e garante as sete tabelas — chamável a qualquer momento, idempotente. */
export function abrirIndice(caminho = caminhoPadrao()) {
  mkdirSync(dirname(caminho), { recursive: true })
  const db = new DatabaseSync(caminho)
  db.exec(DDL)
  garantirColuna(db, 'atividades', 'juizNota', 'REAL')
  // G.25 §10 item 7 (rodada 4d) — `reviews.sintese`: um banco criado antes
  // desta etapa não ganha a coluna pelo `CREATE TABLE IF NOT EXISTS` acima.
  garantirColuna(db, 'reviews', 'sintese', 'INTEGER')
  // G.25 §13, rodada 4g (item 5) — `atividades.custoFinalEm`: a trava contra
  // o `turno-fim`/soma de `fases` que chega DEPOIS do `custo-final` e
  // sobrescreve as colunas de custo com uma soma heurística mais velha (ver
  // o comentário do `case 'custo-final'`, abaixo).
  garantirColuna(db, 'atividades', 'custoFinalEm', 'TEXT')
  return db
}

/** G.28 E6 — o juiz de trajetória (`ponte/juiz.mjs`) chama isto depois de gravar `JUIZ.md`/`atividade.json.juiz`, para a nota também aparecer nas consultas do índice. `nota` fora de 0–10 (ou não finita) não é gravada — mesma régua de rejeição que `juiz.mjs#parsearNotas` já aplica antes de chegar aqui. */
export function registrarNotaJuiz(db, slug, nota) {
  if (!slug || typeof nota !== 'number' || !Number.isFinite(nota) || nota < 0 || nota > 10) return
  db.prepare('UPDATE atividades SET juizNota = ? WHERE slug = ?').run(nota, slug)
}

function nomeCurto(nome) {
  return String(nome ?? '').replace(/^mcp__.*?__/, '')
}

/** Garante a linha de `atividades` (se ainda não existe) e mantém `tempoTotalMs` como o maior Δ visto até agora — cresce a cada evento, converge para "última hora vista − criadaEm" quando a atividade fecha. */
function garantirAtividade(db, slug, em) {
  if (!slug) return
  db.prepare('INSERT INTO atividades (slug, criadaEm) VALUES (?, ?) ON CONFLICT(slug) DO NOTHING').run(
    slug,
    em ?? null
  )
  if (em) {
    db.prepare(
      `UPDATE atividades
         SET tempoTotalMs = MAX(COALESCE(tempoTotalMs, 0), CAST((julianday(?) - julianday(criadaEm)) * 86400000 AS INTEGER))
       WHERE slug = ? AND criadaEm IS NOT NULL`
    ).run(em, slug)
  }
}

/**
 * G.25 §10 item 6 (rodada 4d, 2026-09-14): o evento `atividade` da
 * CONCLUSÃO/CANCELAMENTO chega com `resumo: null` (depois de fechar,
 * `AtividadeService` não tem mais atividade ativa para descrever — é assim
 * que `aoMudar`/`opts.avisar(null)` sempre funcionou) e `case 'atividade'`
 * (abaixo) devolve na hora quando `resumo` é `null` — então `atividades.
 * estado` nunca chegava a "concluida"/"cancelada", ficando parado no
 * último valor visto (quase sempre "executando") para sempre.
 *
 * Dois sinais, cada um bastando SOZINHO — por isso os dois chamam esta
 * função, nunca um substituindo o outro: o evento `aviso` (`tipo:
 * 'concluida'|'cancelada'`, de `opts.avisar` em `arquiteta.ts`) e o par
 * `ferramenta-inicio`/`ferramenta-resultado` de `concluir_atividade`/
 * `cancelar_atividade` com `ok === true` (G.27 §6) — este último cobre o
 * caso de uma ponte que ainda não emite `aviso` estruturado, ou uma sessão
 * que caiu antes de emiti-lo.
 */
function marcarEstadoFinal(db, slug, estado, em) {
  if (!slug) return
  garantirAtividade(db, slug, em)
  db.prepare('UPDATE atividades SET estado = ?, concluidaEm = COALESCE(concluidaEm, ?) WHERE slug = ?').run(
    estado,
    em ?? null,
    slug
  )
}

/**
 * O `sessionId` mais RECENTE (por `inicio`) deste slug — não filtra por
 * `fim IS NULL` de propósito: numa reprojeção, o `sessao` que abre uma
 * perna chega ANTES do `modelo`/`ferramenta-inicio` daquela mesma perna,
 * mas um segundo `reprojetar` sobre o MESMO jsonl processa esses eventos
 * de novo depois que `turno-fim` (que fecha a sessão) já rodou na
 * primeira passada — filtrar por "ainda aberta" faria o `modelo`
 * pós-gate, por exemplo, não achar mais a sessão para atualizar na
 * segunda passada, e a idempotência quebraria (linha do placar mudando
 * entre a 1ª e a 2ª reprojeção). "Mais recente por início" é estável nas
 * duas passadas.
 */
function sessionIdAberta(db, slug) {
  const linha = db.prepare('SELECT sessionId FROM sessoes WHERE slug = ? ORDER BY inicio DESC LIMIT 1').get(slug)
  return linha?.sessionId ?? null
}

function recalcularCicloReview(db, slug, emConclusao) {
  if (!slug || !emConclusao) return
  const ultimaFase = db
    .prepare('SELECT MAX(fim) as f FROM fases WHERE slug = ? AND fim IS NOT NULL')
    .get(slug)?.f
  if (!ultimaFase) return
  const ciclo = Date.parse(emConclusao) - Date.parse(ultimaFase)
  if (Number.isFinite(ciclo) && ciclo >= 0) {
    db.prepare('UPDATE atividades SET cicloReviewMs = ? WHERE slug = ?').run(ciclo, slug)
  }
}

/**
 * A função de projeção — ver o comentário do topo do arquivo para o
 * contrato inteiro. `chave` é o slug da atividade (rastreado por quem
 * chama); pode ser `null` para eventos de antes da atividade existir
 * (ex.: o `sessao` de abertura) — esses eventos que dependem de slug são
 * ignorados sem erro.
 */
export function projetarEvento(db, chave, evento) {
  if (!evento || typeof evento !== 'object') return
  const em = typeof evento.em === 'string' ? evento.em : null

  switch (evento.event) {
    case 'atividade': {
      const resumo = evento.resumo
      if (!resumo) return
      const slug = typeof resumo.slug === 'string' ? resumo.slug : chave
      if (!slug) return
      garantirAtividade(db, slug, em)
      // No caminho AO VIVO (`ponte-arquiteta.mjs`), `sessao`/`ferramenta-inicio`
      // de `iniciar_atividade` chegam ANTES do primeiro `atividade` (o `system:
      // init` do SDK nasce antes de qualquer chamada de ferramenta) — essas
      // linhas de `sessoes`/`ferramentas` entram com `slug IS NULL`. Assim que
      // o slug fica conhecido, este backfill atribui a elas a atividade que
      // acabou de se identificar. Na reprojeção por arquivo (`reprojetarArquivo`)
      // isto nunca é necessário — o slug já vem certo desde o primeiro evento.
      db.prepare('UPDATE sessoes SET slug = ? WHERE slug IS NULL').run(slug)
      db.prepare('UPDATE ferramentas SET slug = ? WHERE slug IS NULL').run(slug)
      const fasesArr = Array.isArray(resumo.fases) ? resumo.fases : []
      const planejadas = fasesArr.length
      const executadas = fasesArr.filter((f) => f.estado && f.estado !== 'pendente').length
      const custoTotalUsd = typeof resumo.custoTotalUsd === 'number' ? resumo.custoTotalUsd : null
      const estado = typeof resumo.estado === 'string' ? resumo.estado : null
      db.prepare(
        `UPDATE atividades
           SET apelido = ?, titulo = ?, estado = ?, fasesPlanejadas = ?, fasesExecutadas = ?, custoTotalUsd = ?,
               concluidaEm = CASE WHEN ? IN ('concluida', 'cancelada') THEN COALESCE(concluidaEm, ?) ELSE concluidaEm END
         WHERE slug = ?`
      ).run(resumo.projeto ?? null, resumo.titulo ?? null, estado, planejadas, executadas, custoTotalUsd, estado ?? '', em, slug)
      for (const f of fasesArr) {
        const numero = Number(f?.numero)
        if (!Number.isFinite(numero) || !f?.nome) continue
        db.prepare(
          `UPDATE fases SET nome = ?
             WHERE slug = ? AND numero = ? AND tentativa = (SELECT MAX(tentativa) FROM fases WHERE slug = ? AND numero = ?)`
        ).run(f.nome, slug, numero, slug, numero)
      }
      return
    }

    case 'sessao': {
      if (!evento.sessionId) return
      db.prepare(
        `INSERT INTO sessoes (sessionId, slug, modelo, inicio) VALUES (?, ?, ?, ?)
         ON CONFLICT(sessionId) DO UPDATE SET modelo = excluded.modelo, slug = COALESCE(sessoes.slug, excluded.slug)`
      ).run(evento.sessionId, chave ?? null, evento.modelo ?? null, em)
      return
    }

    case 'modelo': {
      const sid = sessionIdAberta(db, chave)
      if (sid) db.prepare('UPDATE sessoes SET modelo = ? WHERE sessionId = ?').run(evento.modelo ?? null, sid)
      return
    }

    case 'turno-fim': {
      if (!evento.sessionId) return
      const custo = typeof evento.custoUsd === 'number' ? evento.custoUsd : null
      db.prepare(
        `INSERT INTO sessoes (sessionId, slug, custoUsd, fim) VALUES (?, ?, ?, ?)
         ON CONFLICT(sessionId) DO UPDATE SET custoUsd = excluded.custoUsd, fim = excluded.fim,
           slug = COALESCE(sessoes.slug, excluded.slug)`
      ).run(evento.sessionId, chave ?? null, custo, em)
      if (chave) {
        garantirAtividade(db, chave, em)
        const soma = db.prepare('SELECT COALESCE(SUM(custoUsd), 0) as s FROM sessoes WHERE slug = ?').get(chave).s
        // G.25 §13, rodada 4g (item 5) — só recalcula pela soma de `sessoes`
        // quando NENHUM `custo-final` já gravou o número certo: um
        // `turno-fim` que chega DEPOIS (a sessão da Arquiteta fechando, no
        // caso medido 6s depois) sobrescrevia `custoConducaoUsd` com uma
        // soma mais velha (0,7814 do `custo-final` virou 0,6996 da soma) —
        // `custo-final` é a FONTE (`atividade.json`, sem recálculo), esta
        // soma é heurística e só vale ENQUANTO a atividade ainda não fechou.
        db.prepare('UPDATE atividades SET custoConducaoUsd = ? WHERE slug = ? AND custoFinalEm IS NULL').run(soma, chave)
      }
      return
    }

    // G.25 §11 (rodada 4e, achado 2 — "um custo só"): emitido por
    // `concluir_atividade`/`cancelar_atividade` (arquiteta.ts) só quando a
    // atividade fecha, com os TRÊS números que `atividades.ts#concluir`/
    // `#cancelar` acabaram de gravar em `atividade.json` — a fonte, sem
    // recálculo. GANHA de qualquer soma que este índice tenha feito por
    // conta própria a partir de eventos soltos (`fases`/`sessoes`, acima):
    // aquelas somas são heurística (o custo de review, por exemplo, nunca
    // vira uma linha de `fases` — não tem `numero` — e ficava de fora da
    // soma de `custoFasesUsd`, o defeito medido: US$ 1,17 no índice contra
    // US$ 2,61 no boletim/atividade.json). Sobrescreve as três colunas, não
    // soma — é um valor final, não um incremento.
    case 'custo-final': {
      if (!chave) return
      garantirAtividade(db, chave, em)
      const fases = typeof evento.fases === 'number' ? evento.fases : null
      const conducao = typeof evento.conducao === 'number' ? evento.conducao : null
      const total = typeof evento.total === 'number' ? evento.total : null
      // G.25 §13, rodada 4g (item 5) — grava `custoFinalEm` junto com as três
      // colunas: é a TRAVA que `turno-fim` e a soma de `fases` (`case
      // 'fase-fim'`, abaixo) conferem antes de sobrescrever — depois deste
      // evento, as duas somas heurísticas param de mexer no custo desta
      // atividade. `em ?? ''` (nunca `null`) porque é a PRESENÇA da coluna
      // que trava, não o valor — um evento sem `em` (não deveria acontecer,
      // `enviar()` sempre carimba, mas o teste seco pode omitir) ainda tranca.
      db.prepare(
        'UPDATE atividades SET custoFasesUsd = ?, custoConducaoUsd = ?, custoTotalUsd = ?, custoFinalEm = ? WHERE slug = ?'
      ).run(fases, conducao, total, em ?? '', chave)
      return
    }

    case 'ferramenta-inicio': {
      garantirAtividade(db, chave, em)
      const nome = String(evento.nome ?? '')
      const curto = nomeCurto(nome)

      if (chave && (curto === 'executar_fase' || curto === 'executar_fases')) {
        const numeros =
          curto === 'executar_fase'
            ? [Number(evento.input?.numero)]
            : Array.isArray(evento.input?.numeros)
              ? evento.input.numeros.map(Number)
              : []
        for (const numero of numeros.filter(Number.isFinite)) {
          const jaExiste = db.prepare('SELECT 1 FROM fases WHERE slug = ? AND numero = ? AND inicio = ?').get(chave, numero, em)
          if (jaExiste) continue
          const tentativa =
            (db.prepare('SELECT COUNT(*) as n FROM fases WHERE slug = ? AND numero = ?').get(chave, numero)?.n ?? 0) + 1
          const sid = sessionIdAberta(db, chave)
          const modeloAtual = sid ? db.prepare('SELECT modelo FROM sessoes WHERE sessionId = ?').get(sid)?.modelo ?? null : null
          db.prepare('INSERT INTO fases (slug, numero, tentativa, inicio, modelo) VALUES (?, ?, ?, ?, ?)').run(
            chave,
            numero,
            tentativa,
            em,
            modeloAtual
          )
        }
      } else if (chave && curto === 'revisar_mudanca') {
        const jaExiste = db.prepare('SELECT 1 FROM reviews WHERE slug = ? AND inicio = ?').get(chave, em)
        if (!jaExiste) {
          const tipo = evento.input?.tipo === 'final' ? 'final' : 'fase'
          const fase = Number.isFinite(Number(evento.input?.fase)) ? Number(evento.input.fase) : null
          db.prepare('INSERT INTO reviews (slug, tipo, fase, inicio) VALUES (?, ?, ?, ?)').run(chave, tipo, fase, em)
        }
      } else if (chave && (curto === 'concluir_atividade' || curto === 'cancelar_atividade')) {
        recalcularCicloReview(db, chave, em)
      }

      if (evento.toolUseId) {
        const sid = evento.sessionId ?? sessionIdAberta(db, chave) ?? 'desconhecida'
        db.prepare(
          `INSERT INTO ferramentas (sessionId, toolUseId, slug, nome, em) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(sessionId, toolUseId) DO UPDATE SET nome = excluded.nome, em = excluded.em,
             slug = COALESCE(ferramentas.slug, excluded.slug)`
        ).run(sid, evento.toolUseId, chave ?? null, nome, em)
      }
      return
    }

    case 'ferramenta-resultado': {
      if (!evento.toolUseId) return
      const sid = evento.sessionId ?? sessionIdAberta(db, chave) ?? 'desconhecida'
      const ok = evento.ok === true ? 1 : evento.ok === false ? 0 : null
      const ms = typeof evento.ms === 'number' ? evento.ms : null
      db.prepare(
        `INSERT INTO ferramentas (sessionId, toolUseId, slug, nome, ok, ms) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(sessionId, toolUseId) DO UPDATE SET ok = excluded.ok, ms = excluded.ms,
           nome = COALESCE(ferramentas.nome, excluded.nome), slug = COALESCE(ferramentas.slug, excluded.slug)`
      ).run(sid, evento.toolUseId, chave ?? null, evento.nome ?? null, ok, ms)
      // G.25 §10 item 6 — segundo sinal de estado final (ver `marcarEstadoFinal`).
      if (chave && evento.ok === true) {
        const curto = nomeCurto(evento.nome)
        if (curto === 'concluir_atividade') marcarEstadoFinal(db, chave, 'concluida', em)
        else if (curto === 'cancelar_atividade') marcarEstadoFinal(db, chave, 'cancelada', em)
      }
      return
    }

    case 'fase-fim': {
      if (!chave) return
      garantirAtividade(db, chave, em)
      const custo = typeof evento.custoUsd === 'number' ? evento.custoUsd : null
      const resultado = typeof evento.resultado === 'string' ? evento.resultado : null
      if (typeof evento.fase === 'number') {
        const linha = db
          .prepare('SELECT tentativa FROM fases WHERE slug = ? AND numero = ? ORDER BY tentativa DESC LIMIT 1')
          .get(chave, evento.fase)
        if (linha) {
          db.prepare('UPDATE fases SET fim = ?, custoUsd = ?, resultado = ? WHERE slug = ? AND numero = ? AND tentativa = ?').run(
            em,
            custo,
            resultado,
            chave,
            evento.fase,
            linha.tentativa
          )
        } else {
          db.prepare('INSERT INTO fases (slug, numero, tentativa, fim, custoUsd, resultado) VALUES (?, ?, 1, ?, ?, ?)').run(
            chave,
            evento.fase,
            em,
            custo,
            resultado
          )
        }
        const soma = db.prepare('SELECT COALESCE(SUM(custoUsd), 0) as s FROM fases WHERE slug = ?').get(chave).s
        // G.25 §13, rodada 4g (item 5) — mesma trava do `turno-fim`, acima:
        // depois de um `custo-final`, a soma de `fases` (heurística) não
        // sobrescreve mais `custoFasesUsd`.
        db.prepare('UPDATE atividades SET custoFasesUsd = ? WHERE slug = ? AND custoFinalEm IS NULL').run(soma, chave)
      } else {
        const aberto = db.prepare('SELECT id FROM reviews WHERE slug = ? AND fim IS NULL ORDER BY inicio DESC LIMIT 1').get(chave)
        if (aberto) db.prepare('UPDATE reviews SET fim = ? WHERE id = ?').run(em, aberto.id)
      }
      return
    }

    case 'teste-da-fase': {
      const numero = Number(evento.numero)
      if (!chave || !Number.isFinite(numero)) return
      const codigo = typeof evento.codigo === 'number' ? evento.codigo : null
      db.prepare(
        `UPDATE fases SET testeCodigo = ?
           WHERE slug = ? AND numero = ? AND tentativa = (SELECT MAX(tentativa) FROM fases WHERE slug = ? AND numero = ?)`
      ).run(codigo, chave, numero, chave, numero)
      return
    }

    case 'review-fundo': {
      if (!chave) return
      // G.25 §10 item 7 (rodada 4d) — `estado: 'sintese'` não é um marco de
      // parcial (não é `iniciado`/`concluido`/`erro`/`coberto`): é o sinal
      // de que o review FINAL em curso (`revisar_mudanca`, `tipo: 'final'`)
      // virou síntese dos parciais em vez de abrir sessão Opus nova
      // (`arquiteta.ts`, logo depois de `atividades.registrarReview('final',
      // ...)`). A linha `tipo='final'` já foi INSERIDA por `ferramenta-inicio`
      // de `revisar_mudanca` (mais acima nesta função) — esta marca ela como
      // síntese, sem inserir outra: o placar (`consultarPlacar`) separa
      // "N real + M síntese" a partir desta coluna.
      if (evento.estado === 'sintese') {
        const ultimoFinal = db
          .prepare("SELECT id FROM reviews WHERE slug = ? AND tipo = 'final' ORDER BY id DESC LIMIT 1")
          .get(chave)
        if (ultimoFinal) db.prepare('UPDATE reviews SET sintese = 1 WHERE id = ?').run(ultimoFinal.id)
        return
      }
      const fase = Number.isFinite(Number(evento.fase)) ? Number(evento.fase) : null
      if (evento.estado === 'iniciado') {
        const aberto = db.prepare('SELECT id FROM reviews WHERE slug = ? AND tipo = ? AND fase IS ? AND fim IS NULL').get(chave, 'fundo', fase)
        if (!aberto) db.prepare("INSERT INTO reviews (slug, tipo, fase, inicio) VALUES (?, 'fundo', ?, ?)").run(chave, fase, em)
      } else if (evento.estado === 'concluido' || evento.estado === 'erro' || evento.estado === 'coberto') {
        const aberto = db
          .prepare("SELECT id FROM reviews WHERE slug = ? AND tipo = 'fundo' AND fase IS ? AND fim IS NULL ORDER BY inicio DESC LIMIT 1")
          .get(chave, fase)
        if (aberto) db.prepare('UPDATE reviews SET fim = ? WHERE id = ?').run(em, aberto.id)
      }
      return
    }

    case 'pergunta': {
      if (!chave || !evento.id) return
      garantirAtividade(db, chave, em)
      db.prepare('INSERT INTO perguntas (slug, id, tipo, em) VALUES (?, ?, ?, ?) ON CONFLICT(slug, id) DO NOTHING').run(
        chave,
        evento.id,
        evento.tipo ?? null,
        em
      )
      return
    }

    case 'resposta': {
      if (!chave || !evento.id) return
      const aprovado = typeof evento.aprovado === 'boolean' ? (evento.aprovado ? 1 : 0) : null
      const existe = db.prepare('SELECT 1 FROM perguntas WHERE slug = ? AND id = ?').get(chave, evento.id)
      if (existe) {
        db.prepare('UPDATE perguntas SET respondidaEm = ?, aprovado = ? WHERE slug = ? AND id = ?').run(em, aprovado, chave, evento.id)
      } else {
        db.prepare('INSERT INTO perguntas (slug, id, tipo, respondidaEm, aprovado) VALUES (?, ?, ?, ?, ?)').run(
          chave,
          evento.id,
          evento.tipo ?? null,
          em,
          aprovado
        )
      }
      return
    }

    case 'aviso': {
      // G.25 §10 item 6: "cancelada" tinha o MESMO defeito de "concluida" —
      // este `case` só reconhecia o primeiro tipo, e o segundo (o único
      // sinal estruturado que existia para ela) era ignorado por inteiro.
      // `recalcularCicloReview` continua só em "concluida" — "ciclo de
      // review" (placar item 7) é uma métrica de ENTREGA, não faz sentido
      // para quem foi cancelada; só `marcarEstadoFinal` vale para as duas.
      if (!chave || (evento.tipo !== 'concluida' && evento.tipo !== 'cancelada')) return
      garantirAtividade(db, chave, em)
      if (evento.tipo === 'concluida') recalcularCicloReview(db, chave, em)
      marcarEstadoFinal(db, chave, evento.tipo, em)
      return
    }

    default:
      return
  }
}

// ---------------------------------------------------------------------------
// Reprojeção — varre `~/backlog/*/sessao.jsonl` e `~/atividades/*/sessao.jsonl`
// e refaz o índice do zero (o slug é o nome da pasta, sempre — não depende
// do conteúdo do evento `atividade`, que pode nunca ter chegado a esta
// sessão se ela foi retomada de outro jeito).
// ---------------------------------------------------------------------------

/** Mesmo formato de `scripts/validar-fluxo.mjs#parseJsonlSolto` — duplicado aqui de propósito: `ponte/` e `scripts/` são territórios diferentes (um vai para a VPS via scp, o outro fica no Windows), sem import entre os dois. */
function linhasJsonl(conteudo) {
  const eventos = []
  for (const linhaCrua of String(conteudo ?? '').split('\n')) {
    // 25/10, sobras: arquivo que estava em escrita quando a VPS caiu volta com bytes nulos (332 linhas no `arq-rein.jsonl`).
    // Nulo não é espaço para o `trim()`; tirar antes recupera o evento que veio colado atrás deles.
    const linha = linhaCrua.replace(/\0/g, '').replace(/\r$/, '').trim()
    if (!linha) continue
    try {
      eventos.push(JSON.parse(linha))
    } catch {
      // linha corrompida — ignora, nunca derruba a reprojeção
    }
  }
  return eventos
}

function slugsEmPasta(raiz) {
  try {
    return readdirSync(raiz, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return []
  }
}

/**
 * Reprojeta um `sessao.jsonl` de uma atividade (slug = nome da pasta) —
 * exportada separada de `reprojetarIndice` para o teste seco apontar para
 * um diretório sintético sem depender de `homedir()`.
 */
export function reprojetarArquivo(db, slug, caminhoJsonl) {
  if (!existsSync(caminhoJsonl)) return 0
  const eventos = linhasJsonl(readFileSync(caminhoJsonl, 'utf8'))
  for (const evento of eventos) projetarEvento(db, slug, evento)
  return eventos.length
}

/** Varre `backlogDir` e `atividadesDir` (uma pasta por atividade, cada uma com `sessao.jsonl`) e reprojeta tudo — backlog primeiro, atividades ainda abertas depois (uma atividade não deveria estar nos dois ao mesmo tempo, mas se estiver, backlog é o arquivado e vence por ser processado por último aqui não importa: `projetarEvento` é idempotente por evento). */
export function reprojetarIndice(db, { backlogDir, atividadesDir }) {
  let totalArquivos = 0
  let totalEventos = 0
  for (const raiz of [backlogDir, atividadesDir]) {
    if (!raiz) continue
    for (const slug of slugsEmPasta(raiz)) {
      const pasta = join(raiz, slug)
      const n = reprojetarArquivo(db, slug, join(pasta, 'sessao.jsonl'))
      if (n > 0) totalArquivos++
      totalEventos += n
      // G.25 §13, rodada 4g (item 5, ajuste) — a nota do juiz de trajetória
      // (`ponte/juiz.mjs`) é gravada só em `atividade.json.juiz.nota` via
      // `registrarNotaJuiz` (comentário dela, acima), sem NENHUM evento
      // correspondente no `sessao.jsonl` — por isso reprojetar do jsonl
      // sozinho ZERAVA `atividades.juizNota` de toda atividade avaliada
      // (medido na VPS: quatro notas perdidas numa reprojeção). Reler
      // `atividade.json` da mesma pasta e reprojetar a nota junto fecha o
      // buraco; `registrarNotaJuiz` já rejeita nota fora de 0–10/não
      // finita, e leitura/parse falhando (arquivo ausente, JSON quebrado)
      // não pode derrubar a reprojeção — mesmo padrão de `linhasJsonl`.
      try {
        const dados = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
        if (typeof dados?.juiz?.nota === 'number') registrarNotaJuiz(db, slug, dados.juiz.nota)
      } catch {
        // atividade.json ausente ou corrompido — ignora, reprojeção segue.
      }
    }
  }
  return { totalArquivos, totalEventos }
}

// ---------------------------------------------------------------------------
// As cinco consultas prontas (ver o comentário do topo do arquivo).
// ---------------------------------------------------------------------------

export function consultarPerguntasAbertas(db) {
  return db.prepare('SELECT slug, id, tipo, em FROM perguntas WHERE respondidaEm IS NULL ORDER BY em').all()
}

export function consultarAtividade(db, slug) {
  const atividade = db.prepare('SELECT * FROM atividades WHERE slug = ?').get(slug)
  if (!atividade) return null
  return {
    ...atividade,
    fases: db.prepare('SELECT * FROM fases WHERE slug = ? ORDER BY numero, tentativa').all(slug),
    perguntas: db.prepare('SELECT * FROM perguntas WHERE slug = ? ORDER BY em').all(slug),
    reviews: db.prepare('SELECT * FROM reviews WHERE slug = ? ORDER BY inicio').all(slug),
    sessoes: db.prepare('SELECT * FROM sessoes WHERE slug = ? ORDER BY inicio').all(slug)
  }
}

/** Custo somado por projeto (`apelido`) entre `atividades` criadas nos últimos `dias` (padrão 30). */
export function consultarCustoPorProjeto(db, dias = 30) {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
  return db
    .prepare(
      `SELECT apelido, COUNT(*) as atividades, COALESCE(SUM(custoTotalUsd), 0) as custoTotalUsd
         FROM atividades WHERE criadaEm >= ? GROUP BY apelido ORDER BY custoTotalUsd DESC`
    )
    .all(desde)
}

/** As `n` fases (qualquer projeto) com maior duração (fim − início), padrão 10. */
export function consultarFasesLentas(db, n = 10) {
  return db
    .prepare(
      `SELECT slug, numero, tentativa, nome,
              CAST((julianday(fim) - julianday(inicio)) * 86400000 AS INTEGER) as ms
         FROM fases WHERE inicio IS NOT NULL AND fim IS NOT NULL
         ORDER BY ms DESC LIMIT ?`
    )
    .all(n)
}

/**
 * O placar G.25, lendo do índice em vez de reler arquivos — mesmas linhas
 * `{ nome, ok, detalhe }` de `scripts/validar-fluxo.mjs#montarPlacarG25`,
 * para o MESMO `formatarPlacarG25` formatar as duas fontes sem mudar nada.
 * Linhas que dependem de TEXTO cru (caracteres gerados, tamanho de
 * veredito, boletim, a heurística de instrução "evidência/commit") o
 * índice não guarda (ver o comentário do topo) — saem "– sem dado".
 */
export function consultarPlacar(db, slug) {
  const a = db.prepare('SELECT * FROM atividades WHERE slug = ?').get(slug)
  if (!a) return null

  const semDado = (nome, motivo) => ({ nome, ok: null, detalhe: `– sem dado${motivo ? ` (${motivo})` : ''}` })
  const linhas = []

  // 1. tempo total — G.25 §11 (rodada 4e, achado 3): alvo é "até 14 min",
  // não uma faixa 8–14 (mesmo ajuste de `scripts/validar-fluxo.mjs#montarPlacarG25`).
  if (typeof a.tempoTotalMs === 'number') {
    const min = a.tempoTotalMs / 60000
    linhas.push({ nome: 'tempo total', ok: min <= 14, detalhe: `${min.toFixed(1)} min (alvo até 14)` })
  } else {
    linhas.push(semDado('tempo total', 'índice sem tempoTotalMs'))
  }

  // 2. decomposição — G.25 §15, rodada 4i (item c). Antes, `reviewMs` somava
  // TODOS os tipos de `reviews` (final + fase + fundo) sem distinção. Desde
  // que fase marcada "ok" dispara um review PARCIAL em segundo plano (G.25
  // §9, `review-fundo`) que roda em paralelo com o PRÓXIMO executor, aquele
  // parcial contava como "review" e SOBREPUNHA o executor no relógio real —
  // a subtração dava negativo e `Math.max(0, ...)` travava a condução em
  // 0,0min sempre que havia sobreposição (medido: executor 8,5min + review
  // 11,5min "condução 0,0min" numa atividade de 16,6min — mentira útil para
  // ninguém). Separar por `tipo`: só `'final'` (inclui a síntese — a linha
  // `tipo='final'` nasce no `ferramenta-inicio` de `revisar_mudanca` e a
  // síntese só MARCA a mesma linha, não abre outra) BLOQUEIA a Arquiteta e
  // entra na subtração; `'fundo'` é informativo, nunca bloqueia, nunca
  // subtrai.
  const executorMs =
    db
      .prepare(
        `SELECT COALESCE(SUM(CAST((julianday(fim) - julianday(inicio)) * 86400000 AS INTEGER)), 0) as ms
           FROM fases WHERE slug = ? AND fim IS NOT NULL AND inicio IS NOT NULL`
      )
      .get(slug)?.ms ?? 0
  const reviewFinaisMs =
    db
      .prepare(
        `SELECT COALESCE(SUM(CAST((julianday(fim) - julianday(inicio)) * 86400000 AS INTEGER)), 0) as ms
           FROM reviews WHERE slug = ? AND tipo = 'final' AND fim IS NOT NULL AND inicio IS NOT NULL`
      )
      .get(slug)?.ms ?? 0
  const reviewFundoMs =
    db
      .prepare(
        `SELECT COALESCE(SUM(CAST((julianday(fim) - julianday(inicio)) * 86400000 AS INTEGER)), 0) as ms
           FROM reviews WHERE slug = ? AND tipo = 'fundo' AND fim IS NOT NULL AND inicio IS NOT NULL`
      )
      .get(slug)?.ms ?? 0
  const esperaMs =
    db
      .prepare(
        `SELECT COALESCE(SUM(CAST((julianday(respondidaEm) - julianday(em)) * 86400000 AS INTEGER)), 0) as ms
           FROM perguntas WHERE slug = ? AND respondidaEm IS NOT NULL AND em IS NOT NULL`
      )
      .get(slug)?.ms ?? 0
  if (typeof a.tempoTotalMs === 'number') {
    // Sem os parciais em fundo aqui — eles não bloqueiam, então não saem do
    // relógio da condução. Mesmo assim, fases em PARALELO (`executar_fases`)
    // podem sobrepor executor com executor e ainda dar negativo — aí o
    // número vira "sem dado" (nunca ✗: a régua "sem dado nunca é ✗" cobre
    // este caso também) em vez de um 0,0 seco que parece um alvo batido.
    const conducaoBrutaMs = a.tempoTotalMs - executorMs - reviewFinaisMs - esperaMs
    const sobreposta = conducaoBrutaMs < 0
    const conducaoMs = Math.max(0, conducaoBrutaMs)
    const condMin = conducaoMs / 60000
    const trechoConducao = sobreposta ? `condução ≈0min (fases sobrepostas)` : `condução ${condMin.toFixed(1)}min (alvo <5)`
    linhas.push({
      nome: 'decomposição',
      ok: sobreposta ? null : condMin < 5,
      detalhe:
        `executor ${(executorMs / 60000).toFixed(1)}min · review final ${(reviewFinaisMs / 60000).toFixed(1)}min (bloqueia) · ` +
        `parciais em fundo ${(reviewFundoMs / 60000).toFixed(1)}min (não bloqueiam) · ${trechoConducao} · ` +
        `espera pelo Jean ${(esperaMs / 60000).toFixed(1)}min`
    })
  } else {
    linhas.push(semDado('decomposição', 'índice sem tempoTotalMs'))
  }

  // 3. modelo pós-gate (aproximado — última sessão conhecida deste slug)
  const ultimaSessao = db.prepare('SELECT modelo FROM sessoes WHERE slug = ? ORDER BY inicio DESC LIMIT 1').get(slug)
  if (ultimaSessao?.modelo) {
    linhas.push({
      nome: 'modelo pós-gate',
      ok: String(ultimaSessao.modelo).includes('sonnet'),
      detalhe: `modelo=${ultimaSessao.modelo} (última sessão conhecida pelo índice)`
    })
  } else {
    linhas.push(semDado('modelo pós-gate', 'sem sessão no índice'))
  }

  // 4/5. dependem de texto — não estão no índice
  linhas.push(semDado('caracteres gerados pela Arquiteta', 'índice não guarda texto'))
  linhas.push(semDado('vereditos (marcar_fase)', 'índice não guarda texto de evidência'))

  // 6. fases (planejadas × executadas) — sem a heurística de evidência/commit (precisa da instrução completa)
  if (typeof a.fasesPlanejadas === 'number') {
    const tentativas = db.prepare('SELECT COALESCE(SUM(1), 0) as n FROM fases WHERE slug = ?').get(slug)?.n ?? 0
    linhas.push({
      nome: 'fases (planejadas × executadas)',
      ok: null,
      detalhe:
        `planejadas=${a.fasesPlanejadas} executadas=${a.fasesExecutadas ?? 0} tentativas=${tentativas} ` +
        `· "de evidência/commit" – sem dado (índice não guarda instrução completa)`
    })
  } else {
    linhas.push(semDado('fases (planejadas × executadas)', 'sem evento atividade no índice'))
  }

  // 7. teste da fase — G.25 §10 item 7 (rodada 4d): CONTA POR FASE, não por
  // tentativa. `fases` tem uma linha por (numero, tentativa) — uma fase
  // retentada (2 tentativas, teste rodado nas duas) tinha `COUNT(*) = 2`
  // contra `fasesExecutadas = 1`, e o placar acusava "2 de 1" numa atividade
  // que só tinha 1 fase de verdade. `COUNT(DISTINCT numero)` é a mesma régua
  // de `fasesComTesteReconhecido` (`scripts/validar-fluxo.mjs`, um `Set` de
  // números de fase).
  const comTeste =
    db.prepare('SELECT COUNT(DISTINCT numero) as n FROM fases WHERE slug = ? AND testeCodigo IS NOT NULL').get(slug)
      ?.n ?? 0
  const alvoFases = typeof a.fasesExecutadas === 'number' ? a.fasesExecutadas : null
  linhas.push({
    nome: 'teste da fase',
    ok: alvoFases === null ? comTeste > 0 : comTeste === alvoFases,
    detalhe:
      alvoFases === null
        ? `${comTeste} fase(s) com teste registrado (sem contagem de executadas no índice)`
        : `${comTeste} de ${alvoFases} fase(s) executada(s) com teste registrado (alvo 1 por fase)`
  })

  // 8. historiador — não rastreado no índice (evitaria contador não-idempotente)
  linhas.push(semDado('historiador', 'índice não conta historiador-escreveu'))

  // 9. reviews parciais (só a metade "review-fundo concluído" — a contagem de arquivos fases/review-N.md não está no índice)
  const fundoConcluidos = db.prepare("SELECT COUNT(*) as n FROM reviews WHERE slug = ? AND tipo = 'fundo' AND fim IS NOT NULL").get(slug)?.n ?? 0
  linhas.push({
    nome: 'reviews parciais',
    ok: null,
    detalhe: `${fundoConcluidos} review-fundo concluído(s) no índice · arquivos fases/review-N.md – sem dado`
  })

  // 10. review final — G.25 §10 item 7 (rodada 4d): separa REAL (sessão
  // Opus de verdade) de SÍNTESE (G.25 §9 — os parciais resumidos, sem nova
  // leitura); antes, os dois contavam juntos como "chamada tipo=final", e a
  // síntese (que o desenho de duas trilhas EXISTE para produzir) fazia a
  // atividade acusar "2 de 1" mesmo tendo rodado exatamente como planejado.
  // `reviews.sintese` é marcado pelo evento `review-fundo { estado:
  // 'sintese' }` (ver o `case 'review-fundo'`, acima).
  const reviewsFinalTotal = db.prepare("SELECT COUNT(*) as n FROM reviews WHERE slug = ? AND tipo = 'final'").get(slug)?.n ?? 0
  const reviewsFinalSintese =
    db.prepare("SELECT COUNT(*) as n FROM reviews WHERE slug = ? AND tipo = 'final' AND sintese = 1").get(slug)?.n ?? 0
  const reviewsFinalReal = Math.max(0, reviewsFinalTotal - reviewsFinalSintese)
  linhas.push({
    nome: 'review final',
    ok: reviewsFinalReal === 1,
    detalhe: `${reviewsFinalReal} real + ${reviewsFinalSintese} síntese (alvo: 1 real)`
  })

  // 11. consolidar
  const consolidarChamado = db.prepare("SELECT 1 FROM ferramentas WHERE slug = ? AND nome LIKE '%consolidar' LIMIT 1").get(slug)
  linhas.push({
    nome: 'consolidar',
    ok: !!consolidarChamado,
    detalhe: `consolidar ${consolidarChamado ? 'chamado' : 'NÃO chamado'} (heurística "de evidência/commit" – sem dado)`
  })

  // 12. boletim — texto, não está no índice
  linhas.push(semDado('boletim', 'índice não guarda o texto do boletim'))

  // 13. custo — G.25 §11 (rodada 4e, achado 2): as três colunas vêm do
  // evento `custo-final` quando a atividade concluiu/cancelou (a FONTE —
  // `atividade.json`, sem recálculo aqui); numa atividade ainda em curso
  // (sem `custo-final` ainda) `custoFasesUsd`/`custoConducaoUsd` são as
  // somas heurísticas de `fases`/`sessoes` (podem não bater exatamente com
  // `custoTotalUsd`, que vem do evento `atividade` — é esperado, a
  // atividade ainda está rodando).
  if (typeof a.custoTotalUsd === 'number') {
    linhas.push({
      nome: 'custo',
      ok: true,
      detalhe:
        `US$ ${a.custoTotalUsd.toFixed(4)}` +
        (typeof a.custoFasesUsd === 'number' && typeof a.custoConducaoUsd === 'number'
          ? ` (fases US$ ${a.custoFasesUsd.toFixed(4)} + condução US$ ${a.custoConducaoUsd.toFixed(4)})`
          : '')
    })
  } else {
    linhas.push(semDado('custo', 'sem evento atividade/custo-final com custoTotalUsd no índice'))
  }

  // 14. ciclo de review
  if (typeof a.cicloReviewMs === 'number') {
    const min = a.cicloReviewMs / 60000
    linhas.push({ nome: 'ciclo de review', ok: min < 6, detalhe: `${min.toFixed(1)} min (alvo <6)` })
  } else {
    linhas.push(semDado('ciclo de review', 'sem fase numerada fechada, ou atividade não concluiu/cancelou'))
  }

  // 15. recusas de ferramenta
  const recusas = db.prepare('SELECT COUNT(*) as n FROM ferramentas WHERE slug = ? AND ok = 0').get(slug)?.n ?? 0
  const nomesRecusa = db
    .prepare("SELECT DISTINCT nome FROM ferramentas WHERE slug = ? AND ok = 0 AND nome IS NOT NULL")
    .all(slug)
    .map((r) => nomeCurto(r.nome))
    .sort()
  linhas.push({
    nome: 'recusas de ferramenta',
    ok: recusas === 0,
    detalhe: `${recusas}${nomesRecusa.length ? ` (${nomesRecusa.join(', ')})` : ''} (alvo 0)`
  })

  return linhas
}

// ---------------------------------------------------------------------------
// CLI — `node indice.mjs reprojetar` / `node indice.mjs consultar <nome> [args]`
// ---------------------------------------------------------------------------

function ehChamadaDireta() {
  try {
    return process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
  } catch {
    return false
  }
}

async function main() {
  const [, , comando, ...resto] = process.argv
  const caminho = caminhoPadrao()

  if (comando === 'reprojetar') {
    rmSync(caminho, { force: true })
    rmSync(`${caminho}-wal`, { force: true })
    rmSync(`${caminho}-shm`, { force: true })
    const db = abrirIndice(caminho)
    const home = homedir()
    const resultado = reprojetarIndice(db, {
      backlogDir: join(home, 'backlog'),
      atividadesDir: join(home, 'atividades')
    })
    db.close()
    console.log(JSON.stringify(resultado))
    return
  }

  if (comando === 'consultar') {
    const [nome, ...args] = resto
    const db = abrirIndice(caminho)
    let resultado
    if (nome === 'perguntas-abertas') resultado = consultarPerguntasAbertas(db)
    else if (nome === 'atividade') resultado = consultarAtividade(db, args[0])
    else if (nome === 'custo-por-projeto') resultado = consultarCustoPorProjeto(db, args[0] ? Number(args[0]) : undefined)
    else if (nome === 'fases-lentas') resultado = consultarFasesLentas(db, args[0] ? Number(args[0]) : undefined)
    else if (nome === 'placar') resultado = { linhas: consultarPlacar(db, args[0]) }
    else {
      db.close()
      console.error(`consulta desconhecida: "${nome}" (use: perguntas-abertas, atividade, custo-por-projeto, fases-lentas, placar)`)
      process.exitCode = 1
      return
    }
    db.close()
    console.log(JSON.stringify(resultado))
    return
  }

  console.error('uso: node ponte/indice.mjs reprojetar | consultar <nome> [args]')
  process.exitCode = 1
}

if (ehChamadaDireta()) await main()
