# Checklist de melhorias da Mikoshi

> Visão de trabalho tirada do [PENDENCIAS-V2.md](PENDENCIAS-V2.md), em 2026-10-23 e revista em 2026-10-24, agrupada
> em blocos para atacar em ordem. O detalhe e o porquê de cada item ficam lá; aqui é só marcar. O Bloco 0 vem primeiro.

## Bloco 0: ponto de parada no laço de achados (prioridade do Jean, 24/10; no ar em 24/10, `ee3642e` e mikoshi-web `e495ea5`)

O caso: a busca de cliente pela api/v1 virou 7 atividades encadeadas numa tarde, e um parágrafo do `ARMADILHAS.md`
virou 5. Cada review final achava mais um caso raro da mesma família, e cada achado virava atividade nova com gate,
review e merge.

- [x] O revisor separa **defeito** (quebra o objetivo da SPEC ou um fluxo comum) de **endurecimento** (caso raro:
      janela curta, combinação improvável). Endurecimento vai para o backlog sem pergunta e não segura o merge.
- [x] Cada achado traz **risco medido** (com que frequência acontece, qual o dano, quanto dura a janela), e não só
      a etiqueta.
- [x] A cadeia tem profundidade visível: a partir da 2ª atividade nascida de achado na mesma área, a pergunta ao
      Jean abre com **"parar aqui"**, com o risco que sobra, e a Arquiteta só recomenda continuar se for defeito.
- [x] Achado só de documentação ou comentário no próprio diff se corrige antes do commit, na mesma atividade, sem
      novo review (resolve o item pendente do bloco 6).
- [x] O revisor julga o diff contra a SPEC: o que achar em código vizinho, fora do pedido, vira observação para o
      backlog, não achado.
- [x] Regra ditada (pelo Jean ou por mim) é conferida contra o código antes de virar instrução de fase.
- [x] No Traço: alerta quando a cadeia passa de 2 atividades na mesma área.
- [x] O alerta de cadeia longa aparece também na página da atividade registrada (hoje só dentro da gaveta, no Traço),
      que é onde se decide se vale assumi-la.
- [x] A fase de **documentação** passa depois do review final (hoje a trava dos achados barra também ela, e a ADR
      da busca leve ficou sem escrever).
- [x] A pergunta dos achados sai da ferramenta, com texto fixo ("atividade nova agora ou depois" / "parar aqui"),
      para não prometer o que a plataforma não faz ("corrigir antes de fechar").
- [x] O revisor recebe o caminho da SPEC e do PLAN (hoje procura no repositório e não acha).

## Bloco 1: níveis de atividade e escopo de teste (decidido pelo Jean em 23/10)

- [x] O tipo da atividade, declarado no início, define o caminho: consulta (responde direto, sem atividade),
      investigação, verificação (inclui teste), documentação, desenvolvimento.
- [x] O porte (pequeno, médio, grande) decide se SPEC e plano vão num ok só.
- [x] Escopo da fase de teste no plano: o que o review final roda, e por quê; a suíte inteira só com justificativa.
- [x] Mapa de testes por área do produto, por projeto: o da REIN preenchido em 26/10 (Api 19 áreas por `--filter`/`--testsuite`, Web 11 e Mobile 8 por caminho), validado pelo leitor implantado e provado rodando `pix` na Api e `rotas` no Web.

## Bloco 2: análise da instrumentação

- [x] Resumo por atividade: tempo e custo por fase e por ator, fases acrescentadas, espera pelo Jean.
- [x] Alertas: fase longa, suíte em review, fases acrescentadas além do plano, custo acima do teto.

## Bloco 3: atritos das ferramentas (fechado em 24/10)

- [x] Limites de tamanho: a Arquiteta sabe o limite antes, e a recusa diz quanto sobra.
- [x] Critérios da SPEC: aviso na hora quando o formato não é reconhecido.
- [x] O envelope recusa `--no-verify`, e a Arquiteta nunca recomenda pular o hook.
- [x] Fase sem repositório (prova ou consulta), sem branch.
- [x] Seção com "achado" no nome não cai no REVIEW.md por engano.
- [x] Observador: começa na raiz do projeto; aceita `repositorio: "projeto"`; lê a pasta da atividade e a ficha
      da VPN; aceita `grep -r` na raiz.
- [x] A Arquiteta sabe onde o executor pode escrever (não em `/tmp`).
- [x] As consultas da Arquiteta ao ambiente valem como evidência para o revisor.
- [x] Publicar a branch da atividade só quando ela tiver commit.
- [x] Ao concluir, o clone volta para a base e a atualiza.
- [x] Registrar sub-atividade sem atividade em curso.
- [x] O comando de teste da máquina (`ambientes.json`) chega ao executor acima do que o `CLAUDE.md` do repositório
      sugere (o `-v $PWD:/app` falhou duas vezes em 24/10).
- [x] Clone de referência (Ctrle, Core) atualizado pela plataforma antes do discovery (estava 54 commits atrás e
      levou a uma hipótese errada).
- [x] A imagem de teste do projeto é conferida antes do merge (a tag sumiu na limpeza diária; já presa por contêiner).
- [x] Piso: `git config core.hooksPath` sem valor é leitura e passa.
- [x] Risco: `grep "a\|b"` com `\|` entre aspas não pode virar escrita (o corte de trechos tem de respeitar aspas).
- [x] O juiz pega opção que pula verificação ("pular o hook só esta vez") e afirmação sobre o ambiente sem conferir.

## Bloco 4: contexto e julgamento da Arquiteta

- [x] Nota do que mudou na plataforma desde a última atividade do projeto: `ponte/mudancas-da-plataforma.md` (entradas datadas, horário de Brasília; implantar junto com a ponte), as mais novas que o fim da última atividade concluída/cancelada, até 8, no bloco de contexto.
- [x] Conferir um aviso contra a base da verdade antes de entregá-lo (duas linhas no contrato, ao lado de "Mudou contrato, procure quem consome").
- [x] Atividade que supera uma ADR: descoberta por tema, lendo as páginas da área (a outra linha do contrato).
- [x] Índice das próprias consultas recentes ao ambiente: `<ponte>/sessoes/consultas-ao-ambiente-<apelido>.jsonl`, gravado por consultar/executar/enviar/publicar; as 10 últimas dos últimos 7 dias no bloco de contexto.
- [x] Dizer de qual `ambientes.json` vem cada ambiente: seção no bloco de contexto, origem no `estado_da_atividade` e lista dos que existem na mensagem de "ambiente não existe".
- [x] Estado da VPN do projeto legível por ela: linha no `estado_da_atividade` (ligada/desligada, desde quando, até quando se houver timer), só leitura (`openvpn3 sessions-list`, `ip link`, `systemctl list-timers`). Pendente de conferir ao vivo: o nome do timer do openvpn3 (o script não está neste repositório).

## Bloco 5: plataforma (mikoshi-web)

- [x] Responder com a sessão parada relança a Arquiteta com a resposta (mikoshi-web `38cfdc5`).
- [x] Retomada escolhe o modelo pelo estado da atividade, no vigia e na web: Opus antes do ok do plano (`30f77da`, mikoshi-web `192f94f`).
- [x] Recado e cancelamento com botão (mikoshi-web `2877706`).
- [x] Botões da pergunta fixos no rodapé.
- [x] O cartão da SPEC lê o objetivo do SPEC.md (a última seção "Objetivo"; o do estado só de reserva), no gate da SPEC e no gate do plano que leva a SPEC junto.
- [x] Aviso quando a devolução repete a resposta anterior (mikoshi-web `2877706`).
- [x] Botão para tirar um pedido da fila (mikoshi-web `2877706`).
- [ ] "Ligar a VPN por N horas".
- [x] Onboarding: projeto pronto com o CLAUDE.md, e o texto do pedido atualizado (mikoshi-web `2877706`).
- [x] Proteger `~/mikoshi-web` (e `~/mikoshi-ponte`) no piso do envelope: escrita negada a toda sessão de agente, leitura livre.

## Bloco 6: o que as atividades de 23/10 mostraram (fechado em 24/10)

- [x] Continuar uma branch de PR aberta: a atividade declara de qual branch parte, e o discovery lê dela.
- [x] Trocar o nome da branch antes do ok do plano, sem cancelar e reabrir.
- [x] A descrição do `iniciar_atividade` diz de onde a branch nasce no multi-repo (`origin/<base>`).
- [x] Atividade nova, sessão nova: não carregar a conversa da atividade anterior.
- [x] Comando curto ou consulta não vira atividade: a `recebida` só vira atividade com `iniciar_atividade`.
- [x] O juiz avalia só os eventos da atividade, não a sessão inteira.
- [x] O executor que muda o contrato de um componente roda os testes de quem o usa; o que a fase de teste revelar vira UMA fase.
- [x] Tela do gate: com texto no campo, o principal vira "Aprovar com este comentário".
- [x] Exceção para achado só de comentário/doc no próprio diff, antes do commit (fase `so_comentario`, bloco 0).
- [x] O `pre-push` do Ctrle fala em "por PR"; o merge agora é direto pelo Jean (texto ajustado na VPS, 24/10).
- [x] O `testar-vigia` tem 2 falhas (passa inteiro em 24/10).

## Bloco 7: a tela, pela lista do Jean (23/10)

- [x] Botões de aprovação da gaveta fixos no rodapé (junta com "botões da pergunta fixos", do bloco 5).
- [x] Fontes menores no geral.
- [x] A bola pulsante de status também na aba da atividade.
- [x] A Visão geral vira aba, aberta clicando no nome do projeto.
- [x] Cancelar atividade registrada pela tela.
- [x] A gaveta lateral (dock) se recolhe sozinha depois que o Jean responde a um cartão.
- [x] O selo "Esperando você" vem da pergunta pendente, não do estado da atividade (aparecia sem cartão aberto).
- [x] Nada em inglês na Frequência (vem às vezes, das ferramentas ou do executor).
- [x] O cartão mostra o pedido da própria atividade, não o primeiro pedido da cadeia.
- [x] Iniciar atividade registrada pela tela: botão "Assumir agora" na página dela, que manda o pedido de
      `assumir_atividade` à Arquiteta (hoje a página diz "espera a vez" e não oferece como sair dali).
- [x] O app desktop sai do fluxo: nenhum texto, recusa ou caminho manda "usar o app"; foco total na web.
- [ ] Refatorar a tela de Visão geral.
- [ ] Refatorar a tela da Mikoshi e criar as configurações da Mikoshi.
- [ ] O chat principal como conversa, como o Claude Code.
- [ ] Versão para celular, e acesso fora da rede local (depende de domínio, HTTPS e login: ver o Caddy compartilhado).

## Bloco 8: acesso e autonomia (lista do Jean, 24/10)

- [x] Autonomia da Mikoshi no c5 (Ctrl-e de teste) por SSH: ler o `log/api-v1.log` e o git do `teste05` sem o Jean
      copiar e colar. Sem derrubar a VPN dele (o perfil aceita uma conexão por vez) e sem usar o `vpn-rein` manual
      na VPS (derrubou a rede em 23/10).
- [x] Subir a mikoshi-web para o GitHub: `jeanprocha/mikoshi-web`, privado (24/10).
- [ ] Desenho: o Claude Code como copiloto da Arquiteta pela web. As conversas do Claude Code passam pela VPS e
      aparecem na interface, e ele acompanha a atividade, recomenda respostas e onde clicar, como fazemos hoje na mão.

## Bloco 9: capacidades (reavaliação de 25/10, detalhe em [REAVALIACAO-CAPACIDADES.md](REAVALIACAO-CAPACIDADES.md))

Ordem recomendada pelo impacto; os itens 9.6 a 9.9 dependem de decisão do Jean ou da infra da Rein.

- [x] 9.1 Revisor que executa: roda o comando de teste declarado, leitura composta e consulta o ambiente em leitura.
- [x] 9.2 Leituras sem falso positivo: `id`, `groups`, `umask`, `md5sum`, `php -l`, `git grep`/`ls-tree`/`tag`,
      `find | xargs`, `npm run … --prefix`, metadados do `.env`, config por chave segura, git de leitura no Ctrle,
      guarda de ADR que separa arquivo versionado de arquivo novo.
- [x] 9.3 Ambiente de teste fiel: `.env.testing` sem segredo, contêineres órfãos limpos, saída de teste guardada,
      fase de teste nunca em modelo que não executa; Mobile com Node 24 e fuso fixo.
- [x] 9.4 Métricas: custo de condução por atividade (não da sessão); checkpoint de plano estourado para e pergunta ao
      Jean; contador do review final conferido.
- [x] 9.5 Navegador e login de teste: a Arquiteta e o revisor dirigem o preview e a homologação (cabine da VPS,
      Playwright do Web); preview por fase sobre a árvore de trabalho.
- [x] 9.6 Descoberta entre repositórios: lista de consumidores antes da SPEC em mudança de contrato; revisor lê os
      repositórios vizinhos.
- [x] 9.7 Publicação com um ok (plano de comandos), troca atômica e conferência depois do deploy; correções de fluxo
      (reabrir fase, emendar commit, simular a guarda).
- [x] (25/10: ambiente `teste05` da REIN pela ReinVPN sob demanda, chave própria da VPS no `atualizador`; leitura livre, escrita por cartão) 9.8 Acesso ao c5 sem derrubar a VPN do Jean (segundo acesso de VPN, usuário SSH de leitura, ou VPN sob demanda
      com aviso) — decisão do Jean (junta com o Bloco 8).
- [ ] 9.9 `sudo` restrito no servidor do C7 e ações nomeadas (reload, chave do `.env`, nginx, grupo) — infra da Rein.
- [ ] 9.10 Ctrl-e legado de prova (PHP do legado com `pdo_mysql`, base `teste05` em leitura ou dump) e banco (SQL
      Server, túnel, dois bancos).

## Depois (precisa de desenho ou de outra pessoa)

- [ ] Fases em paralelo em projeto multi-repo.
- [ ] Ambiente de prova do legado (imagem com `pdo_mysql` e configuração local).
- [ ] `consultar_ambiente`: SQL Server pela ficha, dois bancos, túnel SSH.
- [ ] Review de edição fora do git com a cópia do "antes".
- [ ] Reload do PHP-FPM por `sudo` restrito (infra da Rein).
- [x] Juiz: separar recusa por limite de violação de contrato. (25/10: o resumo do juiz traz a seção "RECUSAS DO ENVELOPE"
      com a contagem por regra e a por limite — `teto de N leituras da observação` —, e a rubrica diz que limite não é violação.)

## Feito

- [x] Sem review por fase; achado do review final vira atividade nova vinculada (`722cf4c`).
- [x] Review roda só os testes certos; o comando de teste aceita argumentos (`51df875`).
- [x] "Escrita só em `api/v1`" não trava comando que só lê (`b9bd065`).
- [x] Suíte da Ctrle7Api verde no contêiner (imagem com JPEG e 1G de memória).
