## Tabela consolidada 1 — os-e-projeto.md (23:32)

Fonte → Seção em os-e-projeto.md (ou motivo de não entrar):
- produto.md §1,§2,§3,§4,§7,§8(vendedor/etiqueta),§11,§12,§13,§18 → seções homônimas (níveis, status, fases de edição, campos, numeração, etiquetas, lista de OS/filtro de situação — regra de fato após fase 11)
- produto.md §2 navegação/delegação UI → não entra (processo/tela)
- produto.md §3 "editar formulário versiona" → execucao-no-campo.md (fase 3)
- produto.md §8 encavalamento/OS-n/encaixe → atividade-e-agenda.md (fase 2)
- produto.md §8 painel/mapa → relatorios-e-link-publico.md (fase 8)
- decisoes/integracao.md 4ª leva item 4 → Campos da OS (empresa=loja)
- REGRAS Api: Status sobe/Numeração/Cancelar/Endereço-projeto/Projeto/Lista de OS/Escrita recusada → seções homônimas
- REGRAS Web 1,3,4,6a,6b,6b1,6c,6d,8,11,12,15,19 → seções correspondentes
- REGRAS Mobile 14 (anexo 10MB) → Upload
- README raiz (abertura) → parágrafo de abertura
- hora de parede → atividade 5 (arquitetura/padroes-comuns)

## Tabela consolidada 2 — atividade-e-agenda.md (23:32)

Fonte → Seção em atividade-e-agenda.md (ou motivo):
- produto.md §6 (data+hora+duração obrigatória, técnico opcional/fila, habilitação no tipo, duas modalidades, mudar data preserva duração) → seções homônimas
- produto.md §6 "Tarde · 90min"/desenho de blocos → não entra (tela)
- produto.md §8 encavalamento avisado nunca bloqueado → Encavalamento é avisado
- produto.md §8 identificador OS-n → Identificador é OS-n
- produto.md §8 onde o identificador aparece (app/tabela/popover/etc) → não entra (superfície de tela)
- produto.md §8 encaixe automático = sugestão → Encaixe automático é sugestão
- produto.md §10 duração tipo opcional/atividade obrigatória → seção homônima
- REGRAS Api "Formulário e respostas" só exceção duracao_min → Duração do tipo é opcional...
- REGRAS Web 5 → Data e duração obrigatórias / modalidades
- REGRAS Web 7 → Remover atividade exige editar_atividades_futuras
- REGRAS Mobile 1 (6 estados, "em aberto"/"encerradas") → Atividade tem sexto estado "cancelada" inatingível
- REGRAS Mobile 1 status desconhecido não quebra tela → não entra (defensivo de tela)
- Recusa de estado (Mobile) → atividade 5 (arquitetura/contrato-da-api)

## Tabela consolidada 3 — execucao-no-campo.md (23:32)

Fonte → Seção em execucao-no-campo.md (ou motivo):
- REGRAS Api "Eventos de atividade" (tabela de transições) → Eventos de atividade: a tabela de transições
- REGRAS Api OS fechada não recebe evento/resposta → OS fechada não recebe evento nem resposta nova
- REGRAS Api fotos mínimas/assinatura → Fotos mínimas.../Assinatura conta pela existência
- REGRAS Api "cancelada inatingível" → não entra (já em atividade-e-agenda.md)
- REGRAS Api Formulário/respostas (pergunta-opção do tipo, 0 válido) → seções homônimas; exceção duracao_min não entra aqui
- Web 2 (status/terminais) → não entra (já coberto)
- Web 2 (trava impedida/concluída/cancelada) → Impedida é editável.../Captura e remoção são perguntas separadas
- Web 2 "impedida não tem Reagendar" → não entra (navegação de tela)
- Mobile 2,3,4,4.1,5,6,7,8,8.1,9 → seções correspondentes (localização opcional, impedimento com motivo, formulário por momento, resposta em lote, fotos mínimas, assinatura, o que habilita concluir, descrição, impedida editável)
- Mobile (vários sub-itens de tela/armazenamento local) → não entram (tela/app)
- Mobile 9 "Caso aberto" → OS fechada não recebe evento nem resposta nova
- ARMADILHAS Mobile (escrita libera remoção) → Captura e remoção são perguntas separadas
- Recusa de estado (Mobile, 422) → atividade 5 (contrato-da-api)
- Divergência registrada: Web trata `0` como vazio (C7 trata `0` como válido) — fica para correção do Web, fora desta atividade

## Tabela consolidada 4 — cobranca-e-pix.md (23:32)

Fonte → Seção em cobranca-e-pix.md (ou motivo):
- produto.md §15 (arquivar exige aprovação) → A decisão de aprovação decide se arquivar gera movimento
- REGRAS Api Faturar/desfecho (concluída+campos+aprovação, desfecho garantia, venda sem movimento) → seções homônimas
- REGRAS Api "valor=soma dos itens" → não entra aqui (já em os-e-projeto.md)
- REGRAS Api Pagamento/PIX (recusa em OS encerrada, transições, confirmar só simulado, BR Code EMV, tipo/cancelado_por) → seções homônimas
- REGRAS Web 6 (permissões receber_pagamento/cobrar_pix, cancelar sem guarda) → seções homônimas
- REGRAS Web 6 "saldo-pendentes"/reconciliação POST → não entram (cálculo/resiliência de tela)
- REGRAS Web 6 "Api não barra 2ª pendente" → fundida em "Confirmar/cancelar olham só a própria cobrança"
- REGRAS Web 21 + REGRAS-NEGOCIO raiz (faturar/arquivar não escrevem no Ctrl-e) → seção homônima
- REGRAS Mobile 10 (valor digitado/milhar, cobrar_pix false) → seções homônimas
- REGRAS Mobile 10 "nunca duas pendentes"/reconciliação → não entram (comportamento de cliente)
- Achado: ADR pix-tipo-obrigatorio-e-cancelado-por cita validarDados (não existe) e diz nenhuma rota usa Resource (as 3 usam PagamentoResource) — ADR desatualizada, já há sub-atividade na fila para corrigi-la

## Tabela consolidada 5 — tecnico.md e balcao-e-situacoes.md (23:32)

tecnico.md:
- REGRAS Api Cadastro técnico/Habilitado no tipo → seções homônimas
- REGRAS Web 14 núcleo (habilitação, 422) → não duplicado (já na linha da Api)
- REGRAS Web 14 (lista mostra só habilitados) → Toda lista que escolhe técnico mostra só habilitados
- REGRAS Web 14 (demais, de tela: aviso, lista vazia, etc.) → não entram (tela)
- REGRAS Mobile 13 (não filtra "minhas atividades") → O técnico só vê as próprias, recorte é da API (ponteiro p/ sessao-e-acesso.md)
- Achado: 2 ADRs desatualizadas (nome-do-tecnico "não implementada" quando já está; patch-de-tecnico cita teste inexistente) — registradas como sub-atividade

balcao-e-situacoes.md:
- produto.md §14,§16 → Situações do tipo / Tem atividades
- situacoes-balcao.md §2 (modo, situações, gatilhos, manuais, efeito concluir, parecer, "não avaliada") → seções homônimas
- situacoes-balcao.md §1,§3 (comparação com protótipo/Ctrl-e, perguntas em aberto) → não entram (comparação/decisão pendente)
- REGRAS Api "Situações de balcão" → seções homônimas
- REGRAS Web 16 (1ª frase: texto usa situação do tipo) → seção homônima
- REGRAS Web 16 (2ª frase: filtro só com 1 tipo) → os-e-projeto.md (fase 11, não aqui)
- hora de parede / Recusa de estado → atividade 5 (já contadas nas tabelas 1 e 3)

## Tabela consolidada 6 — sessao-e-acesso.md e relatorios-e-link-publico.md (23:33)

sessao-e-acesso.md:
- autenticacao-e-autorizacao.md §5.1 (Entrega b, ponte dos papéis, papel da sessão, 8 chaves, escopo mínimo técnico, 7 rotas da gestão) → seções homônimas
- §5.2 técnico → fundida no escopo do técnico
- §5.2 loja → seção de loja, mas registrada como o código NÃO aplica hoje (achado de review, corrigido na fase 13)
- §5.2 cliente/tenant, §5.3 matriz rota×permissão, §5.4 throttle → não entram (fora dos 4 eixos; throttle não é controle de acesso)
- REGRAS Api "Acesso e escopo do técnico" → Escopo do técnico (todas as regras)
- REGRAS Web 10,9 → No Web (papel decide / módulo Campo sempre ligado)
- REGRAS Mobile "Sessão" (modo da build, login demonstração) → No app do técnico
- REGRAS Mobile "Sessão" (cofre/cabeçalhos/401/sair) → atividade 5 (protocolo de sessão)
- REGRAS Mobile "não filtra minhas atividades" → No app do técnico

relatorios-e-link-publico.md:
- produto.md §8 (painel gerencial, mapa sem agrupamento) → seções homônimas (mapa só ponteiro, já em os-e-projeto.md)
- REGRAS Web 17 (linha do relatório abre lista de OS) → seção homônima
- rota /publico/os/{token} + glossario.md → Link público (abertura por token, PDF, o que esconde)
- Achado: "Exporta CSV" (produto.md §8) não existe no código da Api — não entrou, registrado como divergência (ou é só do Web, ou não implementado)
- Achado fora das fontes: modo "situacoes" de App\Services\Relatorios, incluído na correção da fase 14 (gerarDoFiltro/impedimentos_por_motivo)

## História da atividade

<!-- historiador: historia -->

A atividade pediu criar 8 documentos de produto em `Ctrle7Api/docs/produto/`, destilando as regras de negócio de 5 fontes (3 arquivos REGRAS-NEGOCIO.md, produto.md e situacoes-balcao.md), conferir cada regra contra o código existente e incluir ponteiro para implementação. Também atualizar glossário e índice.
