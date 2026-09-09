// src/main/mesa.ts
import { randomBytes } from "crypto";
import { chmodSync, mkdirSync, readFile, writeFileSync } from "fs";
import { createServer } from "http";
import { extname, join } from "path";
import { WebSocketServer } from "ws";
var PORTA_PADRAO = 47822;
var TABELA_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};
function mimeDe(caminho) {
  return TABELA_MIME[extname(caminho).toLowerCase()] ?? "application/octet-stream";
}
var ServidorMesa = class {
  constructor(cfg) {
    this.cfg = cfg;
  }
  servidorHttp = null;
  wss = null;
  token = "";
  clientes = /* @__PURE__ */ new Set();
  /**
   * Cache do que já passou por `notificar()` — não é uma segunda fonte de
   * verdade (§0.3.2), é o que permite hidratar quem conecta DEPOIS de um
   * evento sem reproduzir a sessão inteira. Substitui
   * `confirmacoes.observarPendentes` para as pendências: aquele módulo só
   * guarda `id → resolver`, sem o `ToolRequest` inteiro que o `ToolCard` da
   * mesa precisa para desenhar o cartão — os eventos `tool-request`/
   * `tool-resolved` que já atravessam `emitToRenderer` têm o dado completo.
   */
  modelo = null;
  atividade = null;
  pendentes = /* @__PURE__ */ new Map();
  porta_ = 0;
  /** A porta efetivamente aberta — só difere de `cfg.porta` quando ele é 0 (teste seco). */
  get porta() {
    return this.porta_;
  }
  get arquivoToken() {
    return join(this.cfg.baseDir, "mesa-token.txt");
  }
  iniciar() {
    this.token = randomBytes(24).toString("hex");
    try {
      mkdirSync(this.cfg.baseDir, { recursive: true });
      writeFileSync(this.arquivoToken, this.token, { encoding: "utf8", mode: 384 });
      chmodSync(this.arquivoToken, 384);
    } catch (err) {
      this.cfg.log.write("mesa-erro", { erro: String(err) });
      return;
    }
    this.servidorHttp = createServer((req, res) => this.atenderHttp(req, res));
    this.wss = new WebSocketServer({ noServer: true });
    this.servidorHttp.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      const token = url.searchParams.get("token");
      if (token !== this.token) {
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.cfg.log.write("mesa-token-invalido");
          ws.close(4401, "token invalido");
        });
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.aoConectar(ws));
    });
    this.servidorHttp.on("error", (err) => this.cfg.log.write("mesa-erro", { erro: String(err) }));
    this.servidorHttp.listen(this.cfg.porta ?? PORTA_PADRAO, "127.0.0.1", () => {
      const endereco = this.servidorHttp.address();
      this.porta_ = endereco && typeof endereco === "object" ? endereco.port : this.cfg.porta ?? PORTA_PADRAO;
      this.cfg.log.write("mesa-ligada", { porta: this.porta_, arquivoToken: this.arquivoToken });
    });
  }
  parar() {
    for (const cliente of this.clientes) cliente.close();
    this.clientes.clear();
    this.wss?.close();
    this.servidorHttp?.close();
    this.wss = null;
    this.servidorHttp = null;
  }
  /**
   * Chamado no MESMO ponto que `emitToRenderer` manda para a ilha
   * (docs/G9-CABINE.md §4 9.5, entrega 3) — todo evento que a Mikoshi já
   * emite chega aqui também, sem um segundo caminho de eventos.
   */
  notificar(evento) {
    this.atualizarCache(evento);
    if (this.clientes.size === 0) return;
    const linha = JSON.stringify({ tipo: "evento", evento });
    for (const cliente of this.clientes) {
      if (cliente.readyState === cliente.OPEN) cliente.send(linha);
    }
  }
  atualizarCache(evento) {
    switch (evento.kind) {
      case "session-init":
        this.modelo = evento.model;
        break;
      case "modelo-trocado":
        this.modelo = evento.modelo;
        break;
      case "atividade":
        this.atividade = evento.resumo;
        break;
      case "tool-request":
        this.pendentes.set(evento.request.id, evento.request);
        break;
      case "tool-resolved":
        this.pendentes.delete(evento.id);
        break;
      case "panico":
        this.pendentes.clear();
        break;
    }
  }
  aoConectar(ws) {
    void this.cfg.despacho["atividade:pedir-ativa"]?.();
    const estadoInicial = {
      tipo: "estado-inicial",
      modelo: this.modelo,
      atividade: this.atividade,
      pendencias: [...this.pendentes.values()]
    };
    ws.send(JSON.stringify(estadoInicial));
    this.clientes.add(ws);
    this.cfg.log.write("mesa-cliente-conectou", { clientes: this.clientes.size });
    ws.on("message", (dados) => this.aoReceberComando(dados));
    ws.on("close", () => {
      this.clientes.delete(ws);
      this.cfg.log.write("mesa-cliente-caiu", { clientes: this.clientes.size });
    });
    ws.on("error", (err) => this.cfg.log.write("mesa-cliente-erro", { erro: String(err) }));
  }
  aoReceberComando(dados) {
    let msg;
    try {
      msg = JSON.parse(dados.toString());
    } catch {
      return;
    }
    if (msg.tipo !== "comando" || typeof msg.canal !== "string") return;
    const canal = msg.canal;
    if (this.cfg.canaisSoLocais.has(canal)) {
      this.cfg.log.write("mesa-canal-recusado", { canal });
      return;
    }
    const manipulador = this.cfg.despacho[canal];
    if (!manipulador) {
      this.cfg.log.write("mesa-canal-desconhecido", { canal });
      return;
    }
    void manipulador(msg.payload);
  }
  atenderHttp(req, res) {
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const relativo = url.pathname === "/" ? "mesa.html" : url.pathname.replace(/^\/+/, "");
    const caminho = join(this.cfg.diretorioEstatico, relativo);
    if (!caminho.startsWith(this.cfg.diretorioEstatico)) {
      res.writeHead(403).end();
      return;
    }
    readFile(caminho, (err, dados) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("n\xE3o encontrado");
        return;
      }
      res.writeHead(200, { "Content-Type": mimeDe(caminho) });
      res.end(dados);
    });
  }
};
export {
  ServidorMesa
};
