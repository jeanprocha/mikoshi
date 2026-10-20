# Mapa de destino da documentação: Ctrle7Web (`origin/homolog`)

Leitura só pelo ref `origin/homolog` do `~/projetos/rein/Ctrle7Web` (e, para conferir duplicidade, os nomes de ADR e os títulos de `REGRAS-NEGOCIO` do `Ctrle7Api` e do `Ctrle7Mobile`). Nada foi escrito nos repositórios.

Observações de método:
- Achei **36** ADRs em `docs/.IA/decisoes/`, não 37 (`git ls-tree` conferido).
- Cada linha tem **um destino principal**, o da maior parte do conteúdo. Quando a linha é `dividir`, o motivo diz para onde vai cada parte.
- Referências: `git grep -l <nome> origin/homolog -- . ':!docs'`. Só listo onde o documento muda de caminho (ou sai).
- "Api: ..." e "Mobile: ..." na coluna Duplica citam ADR ou título de regra que existe lá hoje.

## Resumo (132 linhas classificadas)

| Destino | Linhas | O que é |
|---|---:|---|
| `verdade:produto/*` | 16 | regras 1, 2, 3, 4, 5, 6, 6a, 6b/6b1/6c, 7, 8, 10, 11, 12, 14, 17, 19 de `REGRAS-NEGOCIO` (quase todas já existem no lado da Api: ver Pergunta 1) |
| `verdade:glossario.md` | 1 | Glossário de `REGRAS-NEGOCIO` |
| `verdade:arquitetura/*` | 1 | regra 13 (hora de parede) |
| `verdade:integracoes/*` | 2 | regra 21 (o que o C7 grava no ERP) e a sessão do Ctrl-e do README |
| `verdade:infra/*` | 2 | bloco do nginx de `instalacao.md` e o "homolog no perfil real" do README |
| `verdade:decisoes/` (ADR) | 11 | cancelar-cobrança, módulo-campo, repositório-separado, fuso, impedida, post-sem-resposta, quadro-iframe, sessão, selo-removido, clipboard, site-por-versão |
| `IA:ARMADILHAS` | 27 | 25 dos 27 itens de `ARMADILHAS.md` (um dividido) mais as regras 15 e 16 |
| `IA:decisoes` | 13 | contraste, doca, retry-delete, padrões-de-front, os-mapa, put-patch, fronteira, src-só-ts, store-cadastros, confirmação, review-proporcional, páginas-visual, duas-bases |
| `historico` (ADR superada, fica) | 7 | padrão-de-ia-aplicado, selo-demo-mantido, armadilhas-viram-critérios, casca-barra-lateral, homolog-demonstração, casca-no-visual, ia-enxuta |
| `IA-Api:ARMADILHAS` | 0 | nenhum item é só da Api; 1, 3, 6 e 7 têm um lado da Api (Pergunta 7) |
| `fica` (arquivo ou seção que continua onde está) | 30 | `instalacao.md` 7, `.IA/README` 2, `README.md` 9, `CLAUDE.md` 12 |
| `sai` | 22 | 5 ADRs, 5 regras, 2 armadilhas, 2 seções de `instalacao.md`, 1 seção do `.IA/README`, 7 trechos do `README.md` |

Em resumo: **o que muda de repositório são 11 ADRs, o glossário e as regras de produto** (a maioria delas como `consolidar` com o que a Api já tem); a `.IA` do Web fica com `README`, `ARMADILHAS` (25 itens) e 20 ADRs (13 de desenvolvimento mais 7 históricas), sem `REGRAS-NEGOCIO.md`.

Dois achados que valem antes da tabela:
1. **A documentação raiz já aponta para arquivos que não existem mais em `origin/homolog`.** `README.md` cita `docs/.IA/ANDAMENTO.md`, `ARQUITETURA.md`, `PADROES-ferramentas.md`, `PADROES-conferencia-visual.md`, `atividades/multicliente/SPEC.md` e `revisoes/`; `instalacao.md` cita `ANDAMENTO.md` e a SPEC multicliente. Tudo isso só existe na tag `ia-completa-2026-10-19`. Fora de `docs/` há comentários de código na mesma situação (`docs/.IA/atividades`: ~170 arquivos; `PADROES`: 20; `DESIGN`: 16; `ARQUITETURA`: 5; `ANDAMENTO`: 6; `revisoes`: 7). A ADR `2026-10-19-ia-enxuta` já prevê "apontar para a tag até serem limpos".
2. **Das 36 ADRs, 27 não têm a linha `Status:`** (o padrão exige em todo documento). As que mudam de repositório chegam sem ela; ver Pergunta 3.

---

## 1. `docs/implantacao/instalacao.md` (305 linhas)

Hoje o arquivo todo é guia do repositório e fica no Web (`docs/implantacao/` pode manter o nome aqui). Quando o `docs/implantacao/` do Api virar `infra/`, **toda citação cruzada deste arquivo e do `README.md` muda de caminho** (`Ctrle7Api, docs/implantacao/README.md` seções 2, 6, 9, 11; `docs/implantacao/instalacao.md` seções 2, 3.2, 3.8, 3.9, 4, 5, 7; `docs/implantacao/nginx/ctrle7.conf`). Quem cita este arquivo fora de `docs/`: `CLAUDE.md` e `README.md` (caminho não muda).

| Origem | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Cabeçalho + "Última revisão: ... contra o commit: 848c720" (L1-7) | fica | reescrever-curto | O guia é do repositório e fica; sai a linha de revisão por commit (proibida pelo padrão) e entra `Status: aceita` | | |
| Build de produção (L9-47): tabela de endereços, `VITE_BASE`, `VITE_API_URL`, comando | fica | fica | É o passo a passo de gerar o `dist/`; a decisão do endereço fica na ADR site-por-versão | ADR site-por-versão; `README.md` Requisitos (as duas variáveis); Api: `docs/implantacao/README.md` | |
| Onde publicar (L49-63): pasta por versão, dono e modo, por que `www-data` não grava | fica | reescrever-curto | É publicação do Web; o motivo do `www-data` (pool do PHP-FPM da Api) é cruzado com a Api. DIVERGE de forma: cita conta de serviço (`atualizador`) e "conferido em 14/10/2026" (data de diário), contra "sem usuário" do padrão | Api: `docs/implantacao/instalacao.md` §3.2 | |
| Nginx servindo o `dist/` (L65-99): lista do que o `ctrle7.conf` faz e cabeçalhos recomendados | verdade:infra (Api) | dividir | A lista de comportamentos do nginx repete o `ctrle7.conf` do Api (o próprio texto diz "se divergirem, vale o arquivo") e vira divergência certa: consolidar na `infra/` do Api. Fica no Web só "o que o Web exige do servidor" (L90-93: fallback da SPA por versão) | Api: `docs/implantacao/nginx/ctrle7.conf` e `instalacao.md` §3.8; cabeçalhos de segurança: Api `docs/implantacao/README.md` §11 | |
| TLS (L101-105) | sai | sai | Três linhas que só apontam para o Api; o Web não configura TLS | Api: `docs/implantacao/README.md` §2 e §9 | |
| CORS na API (L107-116) | fica | reescrever-curto | O fato mora na Api; aqui 2 linhas e ponteiro | `README.md` do Web, "CORS" (L97-100); Api: `docs/implantacao/instalacao.md` §2, §3.9, §7 | |
| Atualizar o Web (L118-238): build, pacote, `.novo`, conferências, troca por `mv -T`, `.commit` | fica | fica | Procedimento do repositório, o núcleo do guia | Api tem o equivalente dela | |
| Primeira publicação (L240-275) | fica | fica | Passo a passo. Sai só o último parágrafo (L274-275: a `6.6.0` sem `.commit`, "commit dd8119e anotado no ANDAMENTO.md"), que é estado de um dia e aponta para arquivo que não existe. **DIVERGE: `docs/.IA/ANDAMENTO.md` (L275) não existe em `origin/homolog`** | | |
| Voltar atrás (L277-296) | fica | fica | Procedimento do repositório | | |
| Modelo-alvo (não implementado) (L298-305) | sai | sai | O padrão não admite nota "ainda não implementado"; é pendência (multicliente) para o backlog. **DIVERGE: o link para `docs/.IA/atividades/multicliente/SPEC.md` (L303) está quebrado** | ADR site-por-versão ("fora desta decisão") | |

---

## 2. `docs/.IA/README.md` (30 linhas)

| Origem | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Parágrafo de abertura (o que é, três níveis, onde está a base da verdade) | fica | reescrever-curto | Cabe nas 5 linhas do molde; hoje mistura descrição do produto (que é de `produto/`) com o mapa | `CLAUDE.md` L3-5; `README.md` "O que é" | |
| Tabela "Mapa" (REGRAS-NEGOCIO, ARMADILHAS, decisoes, environment) e o parágrafo das skills | fica | reescrever-curto | Sai a linha de `REGRAS-NEGOCIO.md` (a regra de negócio vai à base da verdade) e entra o ponteiro para `Ctrle7Api/docs/produto/` | `CLAUDE.md` L87-93 | O `README` é citado por `.claude/hooks/testes.sh`, `AGENTS.md`, `CLAUDE.md`, `README.md`, `skills/code-review-ctrle7-web/SKILL.md`: o caminho não muda |
| "Quando esta pasta muda" | sai | sai | É a tabela do §6 do padrão e a ADR duas-bases; texto repetido em toda `.IA` | `CLAUDE.md` L65-74; ADR duas-bases | |

---

## 3. `docs/.IA/REGRAS-NEGOCIO.md` (144 linhas, por regra agrupada)

Contexto que muda tudo: o próprio cabeçalho diz "só o que o front lê, mostra ou envia; a regra completa está no `Ctrle7Api`". O `Ctrle7Api/docs/.IA/REGRAS-NEGOCIO.md` já tem os blocos "Status sobe, nunca desce", "Eventos de atividade", "Pagamento e PIX", "Faturar e desfecho", "Cancelar a OS", "Endereço e projeto são do cliente da OS", "Projeto: status, concluir, reabrir", "Técnico habilitado no tipo", "Hora de parede da loja", "Integração com o legado", e o `Ctrle7Api/docs/decisoes/produto.md` (20 seções) já guarda as decisões de produto. O `Ctrle7Mobile` repete as regras de trava (regra 9), PIX (regra 10) e fuso (regra 15). Então **a maioria das linhas abaixo é "consolidar com a Api", e o que o Web acrescenta é só o lado da tela**.

Ponto de atenção das referências: o arquivo é citado pelo nome em 19 arquivos fora de `docs/` (`CLAUDE.md`, `skills/dev-ctrle7-web/SKILL.md`, `skills/code-review-ctrle7-web/SKILL.md`, `.../referencias/negocio.md`, `.../referencias/seguranca.md`, `src/api/atividades.ts`, `src/api/os.ts`, `src/componentes/os-lista/FiltrosOs.test.ts`, `src/componentes/os-nova/CamposAberturaTipo.vue`, `src/componentes/os/AtividadesOs.vue`, `src/componentes/os/PagamentosOs.vue`, `src/composables/atividade/useFormularioAtividade.ts`, `src/composables/os/{useCamposAbertura,useOrigemDaOs,usePagamentosOs}.ts`, `src/estilo/status.ts`, `src/paginas/OsLista.test.ts`, `src/paginas/Relatorios.lista.test.ts`, `src/util/atividadeNaOs.ts`), e comentários dizem "regra 1" (8 vezes), "regra 6" (3), "regra 17" (3), "6a", "6c", 2, 7, 8, 10, 13, 19. **A numeração deixa de existir ao migrar**: esses 17 arquivos precisam trocar "regra N" por um ponteiro para o documento de `produto/` (decisão da Arquiteta: Pergunta 8).

| Origem | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| Parágrafo de abertura (L1-5): "numeração estável", "esconder botão é conveniência" | sai | sai | A numeração some com o arquivo; o princípio já é regra de ouro do `CLAUDE.md` | `CLAUDE.md` L44-45 | ver acima |
| Glossário (L7-20): OS, Atividade, Tipo de OS, Situação x etiqueta, Técnico local, Desfecho, Link público | verdade:glossario.md | consolidar | Termos do domínio, valem para os três. Tirar os nomes de arquivo (`src/api/os.ts`, `TipoOsFormulario.vue`) | Api: "Vocabulário"; Mobile: "Termos" | |
| 1. O front não reimplementa a máquina de status (L24-29) | verdade:produto/os-e-projeto.md | dividir | A parte de negócio (ação vem de `os.permissoes`/`os.fase`; `status` no PATCH dá 422) vai para o doc de OS junto com a regra da Api. "Front não reimplementa" já é regra de ouro do `CLAUDE.md`. "Limites conhecidos do Web" (sem autorização por perfil, sem escopo por loja, 403 só no detalhe da OS) é pendência: backlog, não documento. Conferido no código: 403 só em `OsDetalhe.vue:110`, `sessao.permissoes/lojas` só são guardados em `stores/sessao.ts:49-50` | Api: "Status sobe, nunca desce"; ADR status-fora-do-patch; `CLAUDE.md` L44; `README.md` L34-37 | |
| 2. Atividade: estados e trava do formulário, impedida sem "Reagendar" (L31-36) | verdade:produto/execucao-no-campo.md | dividir | Máquina de estados e trava são regra de produto, iguais no Web e no Mobile. "Nova visita" (atividade nova na mesma OS) vai para `atividade-e-agenda.md`. Nomes de função (`abrirNovaVisita`) saem | ADR impedida; Api: "Eventos de atividade"; Mobile regra 9 | |
| 3. OS: `pendente > aberta > em_execucao > concluida > faturada` ou `cancelada` (L38-39) | verdade:produto/os-e-projeto.md | consolidar | Estados da OS; "quem trava é a ausência das chaves em `os.permissoes`" é detalhe do front (comentário) | Api: "Status sobe, nunca desce" | |
| 4. Projeto: sobe sozinho, conclui e reabre por ação, 422 recarrega (L41-45) | verdade:produto/os-e-projeto.md | consolidar | Regra de produto já na Api; "a tela recarrega depois de 422" é tela e sai | Api: "Projeto: status, concluir, reabrir"; Api ADR `2026-10-14-projeto-conclui-por-acao` | |
| 5. Agendamento: `hora_marcada`/`periodo` (manhã 08-12, tarde 13-18), duração obrigatória, fim = início + duração, atividade sem data não existe (L47-51) | verdade:produto/atividade-e-agenda.md | dividir | A regra de agenda é produto. "Arrastar por período torna hora_marcada" e "a Linha do tempo só recorta o desenho" são comportamento de tela: comentário em `util/agendamento.ts` | `produto.md` da Api §6, §10 | |
| 6. Pagamento: `receber_pagamento`, `cobrar_pix`, cancelar pendente sempre permitido, saldo = saldo - pendentes (L53-60) | verdade:produto/cobranca-e-pix.md | dividir | Permissões e saldo são produto. "A placa diz que o PIX não está disponível" e "o texto nunca afirma que não foi criada" são tela (o segundo já é a ADR post-sem-resposta). A última frase ("a Api ainda não barra a segunda cobrança pendente nem confere o status da OS ao confirmar") é lacuna da Api: backlog | Api: "Pagamento e PIX"; Mobile regra 10; ADR cancelar-cobrança; ADR post-sem-resposta | |
| 6a. Desfecho de garantia só com Garantia = Sim (L62-63) | verdade:produto/os-e-projeto.md | consolidar | Regra de faturamento já na Api (422). "Diálogo não sugere nem deixa escolher e diz por quê" é tela | Api: "Faturar e desfecho"; Api ADR `2026-09-26-desfecho-de-garantia-exige-garantia-sim` | |
| 6b, 6b1, 6c. Projeto da OS é do cliente da OS; pôr/tirar OS de projeto só no planejamento (`editar_comercial`); projeto concluído não recebe OS (L65-74) | verdade:produto/os-e-projeto.md | dividir | As três são regra de produto. Os detalhes de seletor (`cliente_id`, nunca nome; "(concluído)"; OS de retorno nasce sem projeto com aviso) são tela e vão para comentário em `util/projetosDoCliente.ts` e `useOrigemDaOs.ts` | Api: "Endereço e projeto são do cliente da OS" | |
| 6d. Clientes homônimos distinguidos por `cliente_endereco` (L76-78) | sai | sai | Como a tela desambigua dois nomes iguais; comentário em `ClienteResumo.vue`. "A identidade é o `cliente_id`" já está em 6b | | |
| 7. Remover atividade exige `editar_atividades_futuras` (L80-81) | verdade:produto/atividade-e-agenda.md | consolidar | Chave de permissão; quem barra é a Api | Api: "Acesso e escopo do técnico" | |
| 8. Campo obrigatório de tipo de OS: `obrigatorio` e `na_abertura` barram a abertura; todo `obrigatorio` barra o faturar (L82-85) | verdade:produto/os-e-projeto.md | consolidar | Regra do tipo de OS | `produto.md` da Api §7; Api: "Faturar e desfecho" | |
| 9. Módulo "Campo" sempre ligado (L87-89) | sai | sai | A ADR modulo-campo (que muda para a base) já diz; o comentário em `stores/modulos.ts:21` também. Conferido: `campoAtivo` fixo em `true` (L22) e guard `requerCampo` inerte (`router/guard.ts:73`) | ADR modulo-campo | |
| 10. O papel da sessão decide; o Web só espelha (L91-94) | verdade:produto/sessao-e-acesso.md | consolidar | A Api lê o papel da sessão e ignora o do corpo; o resto ("desabilita sem esconder, papel null nega") é tela | Api: "Faturar e desfecho" (`papel` do corpo é ignorado); ADR sessão item 6b | |
| 11. Retorno: OS concluída não reabre (409), vira OS de retorno (L96-97) | verdade:produto/os-e-projeto.md | consolidar | Regra de produto | `produto.md` da Api §3 | |
| 12. Nada se apaga, tudo se versiona; exceção do template de impressão (L99-101) | verdade:produto/os-e-projeto.md | consolidar | Regra de produto sobre cadastros | `produto.md` da Api (versionamento do tipo) | |
| 13. Horário: hora de parede da loja rotulada UTC; "hoje/agora" do relógio local (L103-106) | verdade:arquitetura/hora-de-parede.md | consolidar | Padrão que vale para os três; vira um só texto com a ADR fuso, a da Api e a do Mobile. Fica no Web só o item de `ARMADILHAS` com `dataUtc()` | ADR fuso; ARMADILHAS item 1; Api: "Hora de parede da loja"; Mobile regra 15; `CLAUDE.md` L77 | |
| 14. Técnico de uma atividade é um dos habilitados no tipo (L108-113) | verdade:produto/tecnico.md | dividir | A regra (422 em `tecnico_id`, só confere quando o técnico muda) é produto e já está na Api. "Lista vazia, nunca com todos, enquanto não sabe" é trava de tela: vai como item novo de `IA:ARMADILHAS` | Api: "Técnico habilitado no tipo"; Api ADR `2026-10-14-tecnico-habilitado-no-tipo` | |
| 15. Tipo de OS inativo some da nova OS, mas os filtros pedem `?inativos=1` (L115-117) | IA:ARMADILHAS | reescrever-curto | O que o agente erra é esquecer `util/opcoesTipoOs.ts` numa tela nova com filtro por tipo. A frase "inativo some da nova OS" já está em `produto.md` da Api | | |
| 16. Texto que cita uma situação usa a que o tipo configurou (L119-121) | IA:ARMADILHAS | reescrever-curto | Regra de copy da tela ("não promete destino"), não de negócio. O "filtro de situação só com tipo" já é `produto.md` §18 da Api | `produto.md` da Api §18 | |
| 17. A linha do relatório abre a lista de OS com toda OS contada (L123-129) | verdade:produto/os-e-projeto.md (seção Relatórios) | dividir | A regra de contagem (por data da atividade, em qualquer status; balcão pela abertura) é produto. Os parâmetros (`atividade_de/ate`, chips marcados, `abertas=1`) são contrato e tela: código e testes. Sai a "exceção aberta" de `TempoPorTipo` (pendência do Jean para o backlog) | `produto.md` da Api §20 | |
| 18. "(reselecione a opção)" (L131-132) | sai | sai | Texto de tela de um caso; comentário em `useCamposOs` (`listaSemAOpcaoGravada`) | | |
| 19. OS cancelada não tem saldo a receber (L134-137) | verdade:produto/os-e-projeto.md | consolidar | A Api apaga atividades não começadas e recusa cancelar com deslocamento ou adiante: é regra de cancelar. Texto da placa é tela | Api: "Cancelar a OS" | |
| 20. Concluir atividade pelo Web pede confirmação (L139-140) | sai | sai | Decisão de tela de uma ação terminal; comentário em `registrarEvento` | ADR confirmação-do-sistema | |
| 21. Faturar e arquivar não escrevem no Ctrl-e; cliente novo fica só no C7 (L142-144) | verdade:integracoes/ctrle-legado.md | dividir | "O que o C7 grava no ERP e o que não" é conteúdo de integração. "A integração não existe ainda" é pendência, não entra no doc. As frases de tela moram em `util/envioAoCtrle.ts` (conferido, bate) | Api: "Integração com o legado", `docs/integracao/vinculo-ctrle.md` | |

---

## 4. `docs/.IA/ARMADILHAS.md` (150 linhas, por item `##`)

Todos os itens têm o formato "Sintoma / Causa / Como evitar" do padrão. O arquivo fica no mesmo caminho, então os 8 arquivos que o citam não mudam. Itens que citam ADR que muda de repositório (2, 22) precisam do nome do repositório no texto. Nenhum item é só da Api; os com lado da Api (1, 3, 6, 7) ficam aqui porque o gatilho é código do Web. DIVERGE: nenhum encontrado nos itens que conferi (`dataUtc`, `semRetry`, `caminhoDoSite`, `QuadroCtrle.vue` sandbox/allow, `Mapa.vue` bbox).

| # (linha) e título | Destino | Ação | Motivo | Duplica / repete |
|---|---|---|---|---|
| 1 (L6) Horário da Api convertido de fuso, ou "agora" de `dataUtc()` | IA:ARMADILHAS | reescrever-curto | O gatilho é `dataUtc()` sem argumento; o fato da hora de parede sobe para `arquitetura/hora-de-parede.md`. Teste: `src/util/dataUtc.test.ts` | ADR fuso; regra 13; `CLAUDE.md` L77; Mobile regra 15 |
| 2 (L13) `POST` repetido duplica OS, atividade ou cobrança | IA:ARMADILHAS | fica | Sintoma real e recorrente (a ADR post-sem-resposta explica o desenho); teste `src/api/http.test.ts` | ADRs retry-delete, put-patch, post-sem-resposta; `CLAUDE.md` L79; Mobile: mesma armadilha |
| 3 (L20) Lista cortada pelo padrão de paginação da Api | IA:ARMADILHAS | fica | Quem promete "tudo do intervalo" tem de juntar páginas. Os números (200/20/teto 1000) são fato da Api: confirmar com o contrato dela | contrato da Api (paginação) |
| 4 (L26) GET logo depois de escrita devolve a OS velha | IA:ARMADILHAS | fica | Cache de 60 s do `buscarOs`; só vive aqui | |
| 5 (L31) Resposta falsa de teste no formato do exemplo | IA:ARMADILHAS | fica | Aconteceu 3 vezes; ensina a abrir o `toArray()` do Resource | Mobile (mesma armadilha de fixture) |
| 6 (L38) "Todos menos X" como lista positiva esconde quem não tem valor | IA:ARMADILHAS | fica | Depende do `whereIn` com `NULL` na Api; o gatilho é a tela | regra 17 (hoje cita este item) |
| 7 (L43) Anexo que abre 401 | IA:ARMADILHAS | fica | `<img>/<iframe>` não mandam `Bearer`; teste `src/api/contrato.test.ts` | Api ADR `2026-10-15-anexo-por-url-assinada`; Mobile `2026-09-22-anexos-url-de-imagem-e-cabecalhos` |
| 8 (L48) CSS `scoped` não alcança o `ui/` de raiz múltipla | IA:ARMADILHAS | fica | Erro silencioso de Vue; `CLAUDE.md` L81 já repete uma linha | `CLAUDE.md` L81 |
| 9 (L54) Opção "sem X" com `:value="null"` | IA:ARMADILHAS | fica | Erro silencioso | `CLAUDE.md` L82 |
| 10 (L59) Classe local vence a regra global do `ui/` | IA:ARMADILHAS | reescrever-curto | Item longo; ficar com "`ui/` reserva espaço por `gap`, nunca por `padding`; medir o computed antes de mudar CSS compartilhado" | |
| 11 (L66) Token apagado de `base.css` e ainda usado | sai | sai | `src/estilo/tokens.test.ts` confere cada `var(--x)` de `src/` e reprova na hora; o agente descobre sem a armadilha | |
| 12 (L70) CSS de biblioteca vence o de `base.css` (Leaflet) | IA:ARMADILHAS | fica | Só o navegador mostra | |
| 13 (L75) Leiaute que só o navegador mostra (jsdom) | IA:ARMADILHAS | reescrever-curto | Quatro mini-casos; manter o princípio (jsdom não faz leiaute) e os 2 testes que leem CSS (`AtividadesOs.estilo.test.ts`, `ProjetoLista.empilhamento.test.ts`, conferidos) | |
| 14 (L83) Recarga que refaz o formulário por cima da edição não salva | IA:ARMADILHAS | fica | `useFormularioGravado`/`useRetratoGravado` | |
| 15 (L88) Estado de composable perde a reatividade | IA:ARMADILHAS | fica | Erro silencioso de Vue | |
| 16 (L92) Escrita em item de array da prop | IA:ARMADILHAS | fica | O lint não pega | |
| 17 (L96) Mensagem gravada num componente que a própria ação desmonta | IA:ARMADILHAS | fica | `util/avisoOsCriada.ts` | |
| 18 (L100) Esc que abre uma pergunta fecha a própria pergunta | IA:ARMADILHAS | fica | Teste `DockOs.test.ts` | ADR confirmação-do-sistema |
| 19 (L106) O roteador não rejeita nem desmonta como se espera | IA:ARMADILHAS | fica | `router/navegacaoPendente.ts` | ADR sessão item 8; ADR confirmação |
| 20 (L112) Foco que fica no corpo ao fechar a doca | IA:ARMADILHAS | fica | `util/foco.ts` | |
| 21 (L117) Caminho escrito à mão sem a base do site | IA:ARMADILHAS | fica | `caminhoDoSite()`; a ADR site-por-versão muda de repositório: o item cita o nome | ADR site-por-versão; `CLAUDE.md` L84 |
| 22 (L123) Iframe sem `src` com `allow` sem origem | IA:ARMADILHAS | fica | Cita duas ADRs que mudam de repositório (quadro-iframe, clipboard): citar pelo repositório | ADRs quadro-iframe e clipboard |
| 23 (L129) Commit que reduz uma métrica é recusado | sai | sai | O pre-commit diz o que fazer e o `CLAUDE.md` L14-15 traz o comando (`--atualizar-base`) | `CLAUDE.md` L14-15 |
| 24 (L133) `.ts` fora do `include` do `tsconfig.json` | IA:ARMADILHAS | fica | A mensagem do ESLint ("not found by the project service") não diz a causa | |
| 25 (L137) Renomear o router quebra a conferência visual | IA:ARMADILHAS | fica | `testes/visual/lib/rotas.js` lê `src/router/index.ts` | |
| 26 (L141) Teste de página que vaza para o seguinte | IA:ARMADILHAS | fica | `unmount()` no fim | |
| 27 (L145) Conferência visual que acusa o que não mudou, ou não vê o que mudou | IA:ARMADILHAS | reescrever-curto | Item longo sobre a ferramenta; ficar com "repita a rota antes de concluir; mapa e quadro são mascarados; estados de erro e diálogos não são capturados" | |

---

## 5. ADRs de `docs/.IA/decisoes/` (36)

Todas ficam com o mesmo nome de arquivo quando mudam de repositório (`Ctrle7Api/docs/decisoes/`). "Status" diz se a ADR tem a linha `Status:`: **27 de 36 não têm** (têm "Última revisão..." ou "Data...").

| ADR | Destino | Ação | Motivo | Duplica / repete | Referências |
|---|---|---|---|---|---|
| 2026-09-21-branches-homolog-e-master | sai | sai | Nome de branch é escolha trivial; a regra que vale está no `CLAUDE.md` L61 ("Branches e commits"). DIVERGE: o corpo diz "sem remoto configurado" (hoje há Azure DevOps) | Mobile `2026-09-24-homolog-liberada-para-commit-direto`; `CLAUDE.md` L61 | 0 |
| 2026-09-21-cancelar-cobranca-sem-guarda-de-permissao | verdade:decisoes (produto, cobrança e PIX) | mover | Decisão de produto: cancelar cobrança pendente nunca exige `receber_pagamento` | regra 6; Mobile regra 10 | 0 |
| 2026-09-21-contraste-risco-forte-e-cor-de-cadastro | IA:decisoes | fica | Token de CSS e utilitários de contraste do Web (estilo). Sem `Status:`. O corpo cita `texto.js`/`ANDAMENTO.md` (hoje `texto.ts`; histórico, não se edita) | ADR paginas-visual item 8 a retoma | 2: `src/estilo/base.css`, `src/estilo/tokens.test.ts` (não mudam) |
| 2026-09-21-doca-assincrona-com-pre-carga | IA:decisoes | fica | Decisão de desempenho do front, com o número que a sustenta. Sem `Status:` | | 0 |
| 2026-09-21-entrega-em-etapas-com-review | sai | sai | Conta como o repositório foi entregue (10 etapas, review por etapa): é diário. DIVERGE: aponta `docs/.IA/revisoes/etapas/` (removido) | | 0 |
| 2026-09-21-listartecnicos-normalizado | sai | sai | Uma função passou a devolver `r.data`; o tipo e o código dizem. DIVERGE: cita `src/api/tecnicos.js` (hoje `.ts`) | | 0 |
| 2026-09-21-modulo-campo-sempre-ligado | verdade:decisoes (produto) | mover | "O módulo Campo é sempre ligado" é decisão de produto. Conferido: `src/stores/modulos.ts:22`, guard inerte `router/guard.ts:73`. O corpo cita `.js` (histórico) | regra 9 (sai) | 3: `skills/code-review-ctrle7-web/referencias/negocio.md`, `src/composables/useGruposMenu.test.ts`, `src/router/guard.ts` |
| 2026-09-21-padrao-de-ia-aplicado | historico | fica | Já tem `Status: superada por 2026-10-19-ia-enxuta.md` | | 0 |
| 2026-09-21-repositorio-separado-do-prototipo | verdade:decisoes (arquitetura) | mover | Por que são três repositórios (Api, Web, Mobile) e o que ficou de fora; é o que alguém questionaria. Fala de `git filter-repo` e do protótipo (história, mas é o porquê) | complementa Api `2026-09-26-apresentacao-e-demo-saem-da-api` e Mobile `2026-09-21-react-native-em-vez-de-capacitor` | 0 |
| 2026-09-21-retry-delete-404-e-post-fora-do-retry | IA:decisoes | fica | Política do interceptor de `src/api/_interno/http.ts` ("http interno"). Sem `Status:`; o corpo cita `http.js` | ARMADILHAS item 2; ADRs put-patch e post-sem-resposta | 2: `skills/.../referencias/negocio.md`, `src/api/_interno/http.ts` (não mudam) |
| 2026-09-21-selo-ambiente-de-demonstracao-mantido | historico | fica | Já tem `Status: superada por 2026-10-09-selo-dados-ficticios-removido.md` | | 0 |
| 2026-09-24-padroes-de-front-da-revisao-da-equipe | IA:decisoes | fica | W1-W6 é a decisão de desenvolvimento do front; o `CLAUDE.md` L26-39 já resume. Sem `Status:`. DIVERGE: W5 e "Estado" dizem "ainda não está instalado" e mandam ver `ANDAMENTO.md`/`PADROES.md`; husky, ESLint e Prettier estão instalados (`CLAUDE.md` L25-38). Registro histórico: só a linha `Status:` pode mudar | Api `2026-09-24-arquitetura-em-camadas-da-revisao-da-equipe` (irmã, outro tema) | 6: `CLAUDE.md`, `skills/code-review-ctrle7-web/SKILL.md`, `.../referencias/padroes.md`, `skills/dev-ctrle7-web/SKILL.md`, `src/router/index.ts`, `src/types/router.d.ts` (não mudam) |
| 2026-09-26-armadilhas-viram-criterios | historico | fica | Já tem `Status: superada em parte`; a parte viva (review no agente revisor, hooks) é de desenvolvimento | Api e Mobile têm `2026-09-26-armadilhas-viram-criterios` | 1: `skills/.../referencias/armadilhas.md` |
| 2026-09-26-embutido-da-apresentacao-removido | sai | sai | Remoção de um trecho de `App.vue` sem consumidor; o código removido diz tudo | | 1: `src/App.vue` (um comentário cita o nome: reescrever) |
| 2026-09-26-fuso-hora-de-parede-da-loja | verdade:decisoes (arquitetura, hora de parede) | consolidar | Decisão que vale para as três peças. A do Web é a que narra as duas pontas (Api grava hora de parede, front usa o relógio local); a da Api e a do Mobile viram uma só com esta. A "complementada" (carimbos antigos 3 h adiantados) é pendência para o backlog | Api `2026-09-26-api-trabalha-em-hora-de-parede-da-loja`; Mobile `2026-09-26-carimbos-em-hora-de-parede`; regra 13; ARMADILHAS item 1 | 2: `skills/.../referencias/negocio.md`, `src/util/dataUtc.ts` |
| 2026-09-26-impedida-formulario-e-fotos-do-impedimento | verdade:decisoes (produto, execução no campo) | consolidar | Regra de negócio acordada entre Web e Mobile, com a tabela de travas | Mobile `2026-09-26-impedida-aceita-formulario-e-fotos`; Api `2026-09-26-evento-e-resposta-recusados-em-encerrada`; regra 2 | 3: `src/composables/atividade/useFormularioAtividade.ts`, `src/util/travaAtividade.ts`, `src/util/travaAtividade.test.ts` |
| 2026-09-26-os-mapa-por-area-visivel | IA:decisoes | fica | Como a tela do Mapa pede por área visível (folga de 25%, 400 ms, aviso do limite). Candidata a `sai` (o código diz; `Mapa.vue:204-227` repete o contrato): ver Pergunta 4. Sem `Status:` | Api `2026-09-26-os-mapa-com-bbox-e-limite` | 0 |
| 2026-09-26-post-sem-resposta-reconcilia-antes-de-repetir | verdade:decisoes (arquitetura, clientes do C7) | consolidar | A regra "POST sem resposta reconcilia antes de repetir" vale para Web e Mobile enquanto a Api não tiver idempotência. Mas são 14 KB (limite do padrão: uma página) cheios de adendos e nomes de função: ver Pergunta 2 | Mobile `2026-09-26-post-sem-resposta-...` (o Web se declara espelho); regra 6; ARMADILHAS item 2; `CLAUDE.md` L79 | 7: `skills/.../referencias/negocio.md`, `src/composables/os/useCriacaoOs.ts`, `src/util/{anexoConferido,cadastroConferido,cobrancaConferida,envioConferido,registroDoEnvio}.ts` |
| 2026-09-26-put-patch-que-versiona-fora-do-retry | IA:decisoes | fica | Detalhe do interceptor (`semRetry`). Sem `Status:` | ARMADILHAS item 2 | 2: `skills/.../negocio.md`, `skills/dev-ctrle7-web/SKILL.md` (não mudam) |
| 2026-09-26-status-fora-do-patch | sai | sai | A Api é dona (422) e tem a ADR; o tipo TS e `contrato.test.ts` provam; regra 1 cobre | Api `2026-09-26-status-sai-dos-patch`; Mobile `2026-09-26-patch-atividade-sem-status` | 0 |
| 2026-09-27-fronteira-das-garantias | IA:decisoes | fica | O que lint, contador e pipeline provam e o que fica com o review: decisão de ferramenta. São 17 KB que listam regras do ESLint (o que `testes/lint/` já diz): ver Pergunta 5. Sem `Status:` | Api `2026-09-27-fronteira-da-garantia-por-maquina`; `CLAUDE.md` L40 | 18 (`.husky/pre-commit`, `eslint.config.js`, `testes/lint/*`, `testes/verificacoes/contar.js`, skills, `CLAUDE.md`...): não mudam |
| 2026-09-27-src-so-ts-e-vue-e-http-interno | IA:decisoes | fica | `src/` só `.ts` e `.vue`, `http` interno: decisão de lint. Sem `Status:`; tem "Emenda" que a fronteira mudou: só a linha `Status:` ("superada em parte por 2026-09-27-fronteira-das-garantias.md") | ADR fronteira | 15: `eslint.config.js`, `testes/lint/regras/*`, `src/api/_interno/http.ts`, `src/util/dom.ts`... (não mudam) |
| 2026-09-27-store-de-cadastros-revalida-ao-abrir | IA:decisoes | fica | Padrão de store do front (stale-while-revalidate); teste `src/stores/cadastros.test.ts` prova. Sem `Status:` | | 3: `skills/code-review-ctrle7-web/SKILL.md`, `.../referencias/performance.md`, `src/stores/cadastros.ts` (não mudam) |
| 2026-09-29-casca-com-barra-lateral | historico | fica | Já tem `Status: superada em parte por quadro-iframe e casca-no-visual` | | 1: `src/estilo/base.css` |
| 2026-10-03-quadro-do-ctrle-legado-em-iframe | verdade:decisoes (integração) | mover | Contrato da casca com o Ctrl-e legado (iframe sem `src`, sandbox de origem cruzada, `postMessage`, menu vindo da Api); alimenta `integracoes/ctrle-legado.md`. Itens 7-9 (Início, URL acompanha, acordeão) são tela, mas a ADR é movida inteira. Sem `Status:` | Api `2026-10-03-menu-do-ctrl-e-na-api`; ARMADILHAS item 22 | 4: `README.md`, `skills/code-review-ctrle7-web/SKILL.md`, `src/api/ctrleMenu.ts`, `src/paginas/QuadroCtrle.vue` |
| 2026-10-03-sessao-do-c7-na-casca | verdade:decisoes (integração, sessão) | mover | Handoff `/entrar`, `Bearer` em `sessionStorage`, 401, Sair: alimenta `integracoes/sessao-ctrle.md` e `produto/sessao-e-acesso.md`. Tem `Status: superada em parte por selo-removido` (que muda junto) | Api `docs/decisoes/autenticacao-e-autorizacao.md` §4.1 e §4.5; `README.md` "Estado atual" | 3: `skills/code-review-ctrle7-web/SKILL.md`, `.../referencias/seguranca.md`, `src/router/semSessao.ts` |
| 2026-10-05-homolog-em-demonstracao-e-documentacao-fonte-unica | historico | fica | Já tem `Status: superada em parte` (itens 4 e 5 pelo perfil real, 1 e 2 pela ia-enxuta) | | 1: `README.md` (L31-33; some quando o README for reescrito) |
| 2026-10-09-selo-dados-ficticios-removido | verdade:decisoes (produto) | mover | Decisão do Jean (tirar o selo "dados fictícios"). Vai junto porque 3 ADRs apontam para ela como sucessora (selo-demo-mantido, sessão item 7, homolog item 4). Sem `Status:` | | 1: `src/componentes/casca/TopoCasca.vue` |
| 2026-10-13-quadro-permite-clipboard-write | verdade:decisoes (integração) | mover | `allow="clipboard-write <origem do Ctrl-e>"` no quadro; complementa quadro-iframe. Sem `Status:`; tem tabela de prova em Chromium | ADR quadro-iframe; ARMADILHAS item 22 | 0 fora de `docs/` (só ARMADILHAS cita) |
| 2026-10-13-site-por-versao-com-base-no-build | verdade:decisoes (infra) | mover | Definição da Rein: um endereço, site e API por versão, `VITE_BASE`. Decisão de infra. DIVERGE: cita a SPEC `multicliente` (removida). Sem `Status:` | Api `2026-10-14-c7-publico-pelo-cdn` (complementar); `instalacao.md` Build de produção; `README.md` L46-50; ARMADILHAS item 21 | 7: `README.md`, `skills/code-review-ctrle7-web/SKILL.md`, `src/api/publico.test.ts`, `src/router/base.test.ts`, `src/util/baseDoBuild.ts`, `src/util/baseDoSite.ts`, `vite.config.ts` |
| 2026-10-14-casca-no-visual-do-prototipo | historico | fica | Já tem `Status: superada em parte por 2026-10-15-paginas-no-visual-do-prototipo.md` | | 3: `skills/code-review-ctrle7-web/SKILL.md`, `skills/dev-ctrle7-web/SKILL.md`, `src/estilo/base.css` |
| 2026-10-14-confirmacao-do-sistema-sem-dialogo-nativo | IA:decisoes | fica | Padrão de front (`useConfirmacao`, `no-alert`). Sem `Status:`; tem limite documentado | ARMADILHAS itens 18 e 19 | 0 |
| 2026-10-14-review-proporcional-ao-que-mudou | IA:decisoes | fica | A classe V e as medições do núcleo B2 são só do Web. A seção "Medições (14/10/2026)" é inventário datado (tabela de módulos x páginas): ver Pergunta 5. Sem `Status:` | Api e Mobile têm a mesma ADR; a de raiz `rein/.IA/decisoes/...` | 1: `skills/code-review-ctrle7-web/SKILL.md` |
| 2026-10-15-paginas-no-visual-do-prototipo | IA:decisoes | fica | Tokens, botão azul, IBM Plex: estilo do Web (o Mobile tem o seu). Candidata a `arquitetura/` se o Jean quiser um padrão visual do C7: Pergunta 6. Sem `Status:`; tem "Fase 2" e "Hoje e alvo" e cita plano fora do repo | | 3: `skills/code-review-ctrle7-web/SKILL.md`, `skills/dev-ctrle7-web/SKILL.md`, `src/estilo/base.css` |
| 2026-10-19-duas-bases-e-docs-protegidos | IA:decisoes | fica | Decisão de método da documentação e do hook `docs-protegidos.sh`, que é por repositório. Tem `Status: aceita` | Api e Mobile têm a mesma | 0 |
| 2026-10-19-ia-enxuta | historico | fica | Já tem `Status: superada em parte por 2026-10-19-duas-bases-e-docs-protegidos.md` | Api: `2026-10-19-ia-enxuta`; Mobile: `2026-10-19-ia-enxuta-e-review-fora-do-repositorio` | 0 |

Totais das ADRs: `verdade:decisoes` 11, `IA:decisoes` 13, `historico` 7, `sai` 5 (36).

---

## 6. `README.md` da raiz (199 linhas)

O padrão não prevê um README de raiz; o `CLAUDE.md` L65-67 diz que o `docs/` do Web guarda o guia deste repositório, "para pessoas" (README da raiz mais `docs/implantacao/`). O que sai dele é quase tudo o que é "Estado atual" (diário e pendências) e o que repete o `CLAUDE.md`. Todas as citações a `Ctrle7Api, docs/implantacao/...` mudam de caminho quando o Api trocar para `infra/`.

| Origem | Destino | Ação | Motivo | Duplica / repete |
|---|---|---|---|---|
| Cabeçalho "Última revisão: 2026-10-15 ... contra o commit: f2fa5a8" (L3) | sai | sai | Proibido pelo padrão (§3 e §6) | |
| "O que é" (L5-17) | fica | reescrever-curto | Mantém 3-4 linhas; a lista de telas (lista, calendário, linha do tempo, mapa...) é inventário que o código diz | `CLAUDE.md` L3-5; `.IA/README` |
| Estado atual: "A sessão é a do Ctrl-e" (L23-27) | verdade:integracoes/sessao-ctrle.md | consolidar | Fato de integração; a ADR sessão (que muda de base) e a Api já o dizem. Sai do README | ADR sessão; Api `docs/decisoes/autenticacao-e-autorizacao.md` |
| Estado atual: "Homolog no perfil real" (L28-33) | verdade:infra/ambientes.md | consolidar | Perfil real (`FONTE_DADOS=ctrle`) x demonstração é ambiente, e a Api é dona. O README só aponta | Api: `docs/implantacao/README.md` §6; ADR homolog-demonstração (histórica) |
| Estado atual: 403 e permissões por perfil/loja "não estão implementados" (L34-37) | sai | sai | Lacuna de implementação = backlog, não documento | regra 1 de `REGRAS-NEGOCIO` |
| Estado atual: testes e ferramentas (L38-42) | sai | sai | Inventário; o comando está no `CLAUDE.md`. DIVERGE: manda para `docs/.IA/ANDAMENTO.md` (inexistente) | `CLAUDE.md` L9-17 |
| Estado atual: advisories de segurança (L43) | sai | sai | DIVERGE: aponta `ANDAMENTO.md` (inexistente) | |
| Estado atual: tiles do mapa sob licença Esri (L44-45) | sai | sai | Decisão pendente do dono: backlog; não entra como "proposta formal" sem alguém abrir a ADR | |
| Estado atual: Publicação (L46-49) | fica | reescrever-curto | Fica uma linha: "publicação em `docs/implantacao/instalacao.md`" | `instalacao.md`; ADR site-por-versão |
| Estado atual: "cliente no caminho não implementado" + SPEC multicliente (L49-50) | sai | sai | Pendência e plano. DIVERGE: `docs/.IA/atividades/multicliente/SPEC.md` não existe em `origin/homolog` | `instalacao.md` Modelo-alvo (sai) |
| "Pendências e próximo passo: `docs/.IA/ANDAMENTO.md`" (L52) | sai | sai | Diário. DIVERGE: arquivo inexistente | |
| Requisitos (L54-65) | fica | fica | Guia de instalação. DIVERGE: L65 aponta `docs/.IA/ARQUITETURA.md` (inexistente) | `CLAUDE.md` L8 (Node 24.14.1); `.nvmrc`; `instalacao.md` |
| Desenvolvimento local (L67-106), com CORS | fica | fica | Passo a passo para quem entra | Api: `README.md` "Desenvolvimento local"; `instalacao.md` CORS |
| Como entrar no ambiente local (L108-127) | fica | dividir | O passo a passo fica; o parágrafo de "Sair" (L124-127: revoga a sessão e leva ao `logout.php`) é comportamento da sessão e fica só na ADR sessão e em `integracoes/sessao-ctrle.md` | ADR sessão item 6 |
| O Ctrl-e dentro da casca / túnel SSH (L129-147) | fica | fica | Como ver o quadro no ambiente local | ADR quadro-iframe |
| Verificação e pre-commit (L149-180) | fica | reescrever-curto | Repete o `CLAUDE.md` "Comandos". DIVERGE: L159 manda gravar o relatório do review em `docs/.IA/revisoes/` (contradiz `CLAUDE.md` L92 e a ADR ia-enxuta); L175 e L180 apontam `PADROES-ferramentas.md` e `PADROES-conferencia-visual.md` (inexistentes) | `CLAUDE.md` L9-22 |
| Documentação (L182-189) | fica | reescrever-curto | Índice dos documentos. DIVERGE: L186 descreve `docs/.IA/` com "contexto, arquitetura, padrões, regras de negócio, design, andamento, decisões, atividades e revisões"; hoje há `README`, `REGRAS-NEGOCIO`, `ARMADILHAS` e `decisoes/` | `.IA/README` |
| Licenças (L191-199) | fica | fica | Informação para pessoas; a data de conferência é do próprio item | |

---

## 7. `CLAUDE.md` da raiz (93 linhas)

Cabe no limite (93 de 120) e, somado ao `.IA/README` (30), fica em ~123 linhas, abaixo das 160. **Praticamente nada sai do `CLAUDE.md` para a base da verdade**: é instrução de agente. O que muda é ponteiro: depois da migração, "regras de negócio" deixa de ser arquivo da `.IA`.

| Origem | Destino | Ação | Motivo | Duplica / repete |
|---|---|---|---|---|
| Cabeçalho (L1-5) | fica | fica | Uma ou duas frases do molde | `.IA/README`, `README.md` |
| Comandos (L7-22) | fica | fica | É o que o molde pede | `README.md` "Verificação e pre-commit" (o README é que deve apontar para cá) |
| Regras de ouro: `--no-verify`, lint W1-W6, fronteira das garantias (L24-43) | fica | fica | Cada regra tem teste ou lint que a garante e cita a ADR de desenvolvimento, que continua em `IA:decisoes` (caminho não muda) | ADRs padroes-de-front e fronteira |
| "O front não reimplementa a máquina de status" (L44-45) | fica | reescrever-curto | Muda só o ponteiro: de `docs/.IA/REGRAS-NEGOCIO.md, regra 1` para `Ctrle7Api/docs/produto/` | regra 1 |
| Contrato com a Api: envelope `data`, `src/api/contrato.test.ts` (L46-49) | fica | reescrever-curto | O contrato é da Api (`arquitetura/contrato-da-api.md`); aqui ficam a regra de trabalho (só `src/api/*` desembrulha; campo novo entra opcional) e o teste | contrato da Api |
| Nenhum segredo nem dado real (L50-52) | fica | fica | Regra de ouro | |
| Code review (L53-55) | fica | reescrever-curto | Parágrafo de 3 linhas muito longo; mantém "sessão interativa: skill `code-review-ctrle7-web`; fase da Mikoshi: o executor não roda" | ADR duas-bases |
| Hooks, Skills (L56-60) | fica | fica | | |
| Branches e commits (L61-64) | fica | fica | Regra de trabalho (`homolog`, `master`, estilo de commit, sem push sem pedido). Se o Jean quiser a política de branches na base, vai para `infra/versoes.md`: Pergunta 4 | ADR branches (sai); Mobile |
| Duas bases + Só a Arquiteta (L65-74) | fica | fica | Os dois itens repetem o que a seção "Onde está o conhecimento" (L87-93) já diz; juntar numa só | L87-93 |
| Armadilhas que mais pegam (L76-85) | fica | fica | 6 linhas, todas com item em `ARMADILHAS` (1, 2, 8, 9, 5, 21) | `ARMADILHAS.md` |
| Onde está o conhecimento (L87-93) | fica | reescrever-curto | L89 diz "o mapa (regras de negócio, armadilhas, decisões...)"; passa a "armadilhas, decisões de desenvolvimento" e a regra de negócio vai para a base da verdade | `.IA/README` |

---

## Perguntas para o Jean

1. **`REGRAS-NEGOCIO` do Web: migrar ou só complementar?** São 26 linhas, das quais ~20 já existem no lado da Api (`docs/.IA/REGRAS-NEGOCIO.md` + `docs/decisoes/produto.md`) ou no Mobile. Recomendo: migrar primeiro a Api (que define os arquivos de `produto/`) e, do Web, levar só o que o front acrescenta (partes de 1, 2, 5, 6, 14, 17 e a 21 em `integracoes/`) para dentro desses arquivos, sem criar um `produto/` paralelo. A regra 17 (relatórios) e a 5 não têm domínio exato na lista sugerida; recomendo seção "Relatórios" em `os-e-projeto.md`.
2. **ADRs repetidas nos três repositórios (fuso, impedida, post-sem-resposta).** O padrão diz "uma só". Recomendo: fuso e impedida, mover a do Web inteira (uma página cada, as mais completas) e dar `sai` às da Api e do Mobile; post-sem-resposta (14 KB, com adendos de código e acima do limite de uma página), escrever **uma ADR nova curta** que suceda à do Web e à do Mobile, com o ok na tela, e a original do Web ficar fora. Alternativa mais barata: mover a do Web como está.
3. **27 das 36 ADRs não têm `Status:`.** As 11 que mudam de repositório chegam sem a linha exigida pelo padrão. Recomendo autorizar acrescentar `Status: aceita` (ou `superada em parte por ...` quando há emenda: src-só-ts, sessão) como única mudança, nas 11 que mudam e nas 13 que ficam.
4. **Cinco ADRs e duas armadilhas marcadas `sai` (e uma `fica` em dúvida).** ADRs: branches-homolog-e-master, entrega-em-etapas, listartecnicos-normalizado, embutido-da-apresentacao-removido, status-fora-do-patch (esta tem dona na Api). Armadilhas: item 11 (o teste `tokens.test.ts` pega) e item 23 (o pre-commit diz). Recomendo `sai` nas sete (a tag `ia-completa-2026-10-19` guarda). `os-mapa-por-area-visivel` deixei `fica` por ter porquê; se preferir a regra "o código diz", vai a `sai`. Se a política de branches (`homolog` aceita commit direto, `master` publicado) deve ser fato de base, é um `infra/versoes.md` único para os três, não uma ADR por repositório.
5. **Três ADRs longas ficam como estão.** padroes-de-front (15 KB, desatualizada em W5/"Estado"), fronteira-das-garantias (17 KB) e review-proporcional (tabela de medições datada) são aceitas e não se editam. Recomendo manter, só com a linha `Status:`; não escrever substitutas. O custo de leitura é sob demanda (não entram em toda sessão).
6. **Estilo e visual: `IA:decisoes` ou `arquitetura/`?** O §3 do padrão põe "padrão visual" em `arquitetura/`. Recomendo `IA:decisoes` para paginas-visual e contraste (são tokens de CSS do Web e o Mobile tem outro stack); só vira `arquitetura/` se houver um padrão visual do C7 que valha para os dois.
7. **Armadilhas que atravessam (1, 3, 6, 7).** Têm lado da Api (hora de parede, paginação padrão, `whereIn` com `NULL`, URL assinada). Recomendo ficarem no Web (o gatilho é código do Web) e que a `.IA` da Api repita só o lado servidor, em uma linha; `IA-Api:ARMADILHAS` fica vazio por este repositório.
8. **Comentários que citam o que muda de lugar.** 17 arquivos citam "regra N" de `REGRAS-NEGOCIO` e ~31 arquivos citam por nome as ADRs que mudam de repositório (o nome do arquivo não muda, só o repositório); mais ~170 já citam documentos que não existem mais. Recomendo uma atividade pequena de limpeza de comentários, separada da migração de documentos (a fase de documentação não toca código), que troca "regra N" por ponteiro e aponta o resto para `Ctrle7Api/docs/` ou para a tag.
9. **Pendências que saem dos documentos e devem ir ao backlog antes de apagar:** sem autorização por perfil nem escopo por loja no Web; 403 só no detalhe da OS; licença do provedor de tiles do mapa; cliente no caminho e URL da API em tempo de execução (multicliente); a Api não barra a segunda cobrança pendente nem confere o status da OS ao confirmar; integração faturar/arquivar com o Ctrl-e; cabeçalhos de segurança do nginx; carimbos antigos em UTC real. Recomendo a Arquiteta listá-las num pedido de backlog, para o `sai` não perder o rastro.
10. **`instalacao.md`: contas de serviço.** O guia cita `atualizador` e `www-data` e o caminho do servidor. O padrão proíbe IP, usuário, senha e cliente. Recomendo manter (são papéis do procedimento, sem IP nem senha) e só trocar as citações ao Api para `infra/` depois do rename.
