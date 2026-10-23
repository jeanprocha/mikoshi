# Checklist de melhorias da Mikoshi

> Visão de trabalho tirada do [PENDENCIAS-V2.md](PENDENCIAS-V2.md), em 2026-10-23, agrupada em blocos para atacar
> em ordem. O detalhe e o porquê de cada item ficam lá; aqui é só marcar.

## Bloco 1: níveis de atividade e escopo de teste (decidido pelo Jean em 23/10)

- [x] O tipo da atividade, declarado no início, define o caminho: consulta (responde direto, sem atividade),
      investigação, verificação (inclui teste), documentação, desenvolvimento.
- [x] O porte (pequeno, médio, grande) decide se SPEC e plano vão num ok só.
- [x] Escopo da fase de teste no plano: o que o review final roda, e por quê; a suíte inteira só com justificativa.
- [ ] Mapa de testes por área do produto, por projeto. (A leitura já existe: `mapaDeTestes` no `ambientes.json`; falta preencher o da REIN, por atividade.)

## Bloco 2: análise da instrumentação

- [x] Resumo por atividade: tempo e custo por fase e por ator, fases acrescentadas, espera pelo Jean.
- [x] Alertas: fase longa, suíte em review, fases acrescentadas além do plano, custo acima do teto.

## Bloco 3: atritos das ferramentas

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

## Bloco 4: contexto e julgamento da Arquiteta

- [ ] Nota do que mudou na plataforma desde a última atividade do projeto.
- [ ] Conferir um aviso contra a base da verdade antes de entregá-lo.
- [ ] Atividade que supera uma ADR: descoberta por tema, lendo as páginas da área.
- [ ] Índice das próprias consultas recentes ao ambiente.
- [ ] Dizer de qual `ambientes.json` vem cada ambiente.
- [ ] Estado da VPN do projeto legível por ela.

## Bloco 5: plataforma (mikoshi-web)

- [x] Responder com a sessão parada relança a Arquiteta com a resposta (mikoshi-web `38cfdc5`).
- [x] Retomada escolhe o modelo pelo estado da atividade, no vigia e na web: Opus antes do ok do plano (`30f77da`, mikoshi-web `192f94f`).
- [ ] Recado e cancelamento com botão.
- [ ] Botões da pergunta fixos no rodapé.
- [ ] O cartão da SPEC lê o objetivo do SPEC.md.
- [ ] Aviso quando a devolução repete a resposta anterior.
- [ ] Botão para tirar um pedido da fila.
- [ ] "Ligar a VPN por N horas".
- [ ] Onboarding: projeto pronto com o CLAUDE.md, e o texto do pedido atualizado.
- [ ] Proteger `~/mikoshi-web` no piso do envelope.

## Bloco 6: o que as atividades de 23/10 mostraram

- [ ] Continuar uma branch de PR aberta: a atividade declara de qual branch parte, e o discovery lê dela.
- [ ] Trocar o nome da branch antes do ok do plano, sem cancelar e reabrir.
- [ ] A descrição do `iniciar_atividade` diz de onde a branch nasce no multi-repo (`origin/<base>`).
- [ ] Atividade nova, sessão nova: não carregar a conversa da atividade anterior.
- [ ] Comando curto ou consulta não vira atividade: a `recebida` só vira atividade com `iniciar_atividade`.
- [ ] O juiz avalia só os eventos da atividade, não a sessão inteira.
- [ ] O executor que muda o contrato de um componente roda os testes de quem o usa; o que a fase de teste revelar vira UMA fase.
- [ ] Tela do gate: com texto no campo, o principal vira "Aprovar com este comentário".
- [ ] Decisão do Jean pendente: exceção para achado só de comentário/doc no próprio diff, antes do commit.
- [ ] O `pre-push` do Ctrle fala em "por PR"; o merge agora é direto pelo Jean.
- [ ] O `testar-vigia` tem 2 falhas (conferir se já existiam).

## Bloco 7: a tela, pela lista do Jean (23/10)

- [ ] Botões de aprovação da gaveta fixos no rodapé (junta com "botões da pergunta fixos", do bloco 5).
- [ ] Fontes menores no geral.
- [ ] A bola pulsante de status também na aba da atividade.
- [ ] A Visão geral vira aba, aberta clicando no nome do projeto.
- [ ] Cancelar atividade registrada pela tela.
- [ ] O app desktop sai do fluxo: nenhum texto, recusa ou caminho manda "usar o app"; foco total na web.
- [ ] Refatorar a tela de Visão geral.
- [ ] Refatorar a tela da Mikoshi e criar as configurações da Mikoshi.
- [ ] O chat principal como conversa, como o Claude Code.
- [ ] Versão para celular, e acesso fora da rede local (depende de domínio, HTTPS e login: ver o Caddy compartilhado).

## Depois (precisa de desenho ou de outra pessoa)

- [ ] Fases em paralelo em projeto multi-repo.
- [ ] Ambiente de prova do legado (imagem com `pdo_mysql` e configuração local).
- [ ] `consultar_ambiente`: SQL Server pela ficha, dois bancos, túnel SSH.
- [ ] Review de edição fora do git com a cópia do "antes".
- [ ] Reload do PHP-FPM por `sudo` restrito (infra da Rein).
- [ ] Juiz: separar recusa por limite de violação de contrato.

## Feito

- [x] Sem review por fase; achado do review final vira atividade nova vinculada (`722cf4c`).
- [x] Review roda só os testes certos; o comando de teste aceita argumentos (`51df875`).
- [x] "Escrita só em `api/v1`" não trava comando que só lê (`b9bd065`).
- [x] Suíte da Ctrle7Api verde no contêiner (imagem com JPEG e 1G de memória).
