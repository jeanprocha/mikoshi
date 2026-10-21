# Pendências que saíram da documentação do C7 (atividades 5 e 6)

> Juntadas em 2026-10-21 dos relatos dos subagentes da migração. São o que as fontes antigas descreviam e o código de hoje
> não faz, ou que era só desenho: pelo padrão, não entra na base da verdade e vira backlog. Uma linha por item; pode
> haver repetição entre seções (o mesmo item visto por dois documentos).

## doc01-ctrle-legado-api.md
1. **Callback de pagamento Ctrl-e para o C7** (`POST /api/v1/ctrle/pagamentos` assinado, retentativa pelo Thanos): a Api
2. **PIX real, pendência e finalização (79/80, 4/7) pela `api/v1`:** o `api-legado.md` §6.5 a §7 desenha, o gateway
3. **Ativação por cliente que confere os pré-requisitos do legado** (tabelas `api_*`, segredo, 79/80, recusa com a migration que
4. **Endurecimento da `api/v1` do Ctrl-e** (juntar ao item do `SESSAO.md` §7, token em claro): além do token em claro, o
5. **Revogar os tokens do usuário na troca de senha** (previsto em `api-legado.md` §4.2; o clone não faz).
6. **Reconferência periódica (2FA)** da sessão: a coluna `verificado_em` só está reservada.

## doc02-ctrle-legado-dados.md
1. Preencher `os3_os.numtemp` / `numdoc` (pendência e movimento no ERP): as colunas existem, nenhum código as grava
2. Preencher `os3_pagamento.condpag`, `pix_id_core`, `pix_validade`, `codpagrec` (PIX no Core e baixa de título): idem;
3. Permissão por desfecho como chave do perfil do Ctrl-e (`mov_gerar_<codtipomov>`): não há uma só ocorrência no código;
4. Catálogo de tipos de movimento lido da API/ERP (`GET /tipos-movimento`): hoje é lista fixa em
5. Escrita de cliente novo no ERP e movimento ao faturar (já está em `produto/cobranca-e-pix.md` e na ADR): confirmo
6. "Movimento vinculado: o C7 manda o número da OS uma vez e o Ctrl-e recusa a duplicidade" (raiz, R11): contrato de
7. Aplicação central multi-cliente (conexão `ctrle` trocada por requisição, migração das `os3_*` fora do deploy): só
8. Leituras diretas do ERP que a decisão de 15/10 manda trocar por métodos da equipe do Ctrl-e

## doc03-sessao-handoff.md
1. Matriz rota × permissão e Policies (nenhuma `FormRequest` confere chave; `authorize()` é sempre `true`).
2. Escopo por loja: `lojas` vêm na sessão, nenhuma consulta recorta por elas.
3. `X-Cliente` e o middleware `cliente`: o app envia o cabeçalho, a Api não o lê; a base vem no corpo da entrada e a Api atende uma base só.
4. `sessao:revogar` (comando de suporte para derrubar uma sessão): não existe.
5. Token do Ctrl-e em claro na `api/v1` (§7 do `SESSAO.md`): confirmado no código de hoje, `Sessao::emitir` grava o token como veio em `api_sessao` e `autenticar` o procura em claro; o mesmo vale para `api_requisicoes.token`. Para a equipe do Ctrl-e. Junto dele: a idempotência olha só o `uuid`, sem o usuário, e o login passa pela idempotência quando `X-Idempotencia` é enviado. A correção (hash SHA-256 do token, idempotência por `(uuid, codusuario)`, login fora da idempotência) existe na cópia do protótipo e não foi para o Ctrl-e. Depois da correção, encerrar as sessões abertas da instalação de teste.
6. Cookie `HttpOnly` + `Secure` + `SameSite=Strict` no Web, no lugar do `sessionStorage` (viável: Web e Api na mesma origem; o guard da Api lê só `Authorization: Bearer`, não cookie).
7. Token de acesso curto (ex.: 15 min) com token de renovação de uso único no app (modelo do Core).
8. Sessão presa ao aparelho (identificador gerado no primeiro login, enviado em cada pedido).
9. Conferência de IP e agente da sessão: `os3_sessao.ip` e `agente` são gravados na criação e ninguém os confere.
10. Reconferência periódica / 2FA: `conferida_em` (Api) só é gravada na criação; `api_sessao.verificado_em` (Ctrl-e) existe e nunca é usada.
11. Revogação avisada pelo Ctrl-e (`POST /sessoes/revogar`, suspensa): sessão do C7 não cai quando o usuário é desativado ou troca a senha.
12. Permissões do perfil do Ctrl-e valendo no C7 (as chaves `os3_*` chegam e são guardadas, ninguém confere; "quem entrou pode tudo", decisão de adiar).
13. Seletor de conta no app: o cofre guarda uma entrada por base, mas o próprio código diz que a v1 não tem seletor; o multi-conta do desenho (alternar sem deslogar) não está pronto.
14. Limites do §5.4 que não existem: 120 por minuto na Api autenticada e 20 por minuto no upload (existem só 5 recusas/min no login, 10/min no handoff, 60/min no grupo `publico` e 10/min no `.pdf`). Pertence ao `contrato-da-api.md` (item 7).
15. Prova ponta a ponta do login real ainda "por fazer" segundo o `infra/README.md` §6 (handoff na Web contra o Ctrl-e real, login do APK, `GET`/`DELETE /sessao`, menu filtrado); e o pipeline do Mobile fixa `EXPO_PUBLIC_DEMONSTRACAO=true` (o APK da homolog está em demonstração). Pertence ao `publicacao.md`.
16. Limpeza de sessões vencidas ou revogadas em `os3_sessao`: nada as apaga (a limpeza de `api_handoff` existe, no Ctrl-e).
17. Para o `metodos-do-ctrle.md` (documento 04), vindo do `SESSAO.md` §9 e §10: rotas dos métodos (`dadosListaCliente`, `dadosListaProduto`, `novoMovimentoOS`) na `api/v1`; quem escreve as rotas; lista das chaves de sessão que os métodos leem e a sessão montada ainda não tem (`$_SESSION[DIR_SISTEMA]["tabela"]`, o que `estoqueDisponivel()` usa, o cookie `arqlocal`); recusa de duplicidade do movimento devolvendo o número já criado.

## doc04-metodos-do-ctrle.md
- Método de criar cliente (E1) no Ctrl-e, com as regras da tela de cadastro, devolvendo o código.
- Método de incluir endereço em cliente existente (E2).
- Método de faturar a OS como venda (E3), devolvendo o número do documento, sem duplicar na repetição.
- Método de faturar como garantia (E4); a garantia exige parcelas na validação do movimento e hoje não fecha.
- Método de arquivar como não aprovada, fechando sem movimento (E5).
- Método de condições de pagamento da loja (E6).
- Método de cancelar o que foi aberto no Ctrl-e para a OS (E7).
- Abrir a OS no Ctrl-e (E0): `novoMovimentoOS` existe na 6.6.0 sem rota para o C7; falta rota, loja e vendedor, e devolver o número.
- Leitura de clientes por nome ou documento, com endereços e contatos, como método (L1); `dadosListaCliente` existe sem rota, só por código e nome.
- Leitura de cliente por código, com endereços (L2).
- Leitura de lojas ativas como método (L3).
- Leitura de peças com preço da tabela da loja e saldo (L4); `dadosListaProduto` exige a OS aberta no Ctrl-e e falta rota, definir qual preço usar e paginação.
- Leitura de serviços com preço da tabela da loja (L5), pelo mesmo `dadosListaProduto` com `tipoitem=SER`.
- Leitura de técnicos ativos (L6).
- Leitura de vendedores (L7).
- Leitura dos tipos de movimento que podem ser desfecho (L8); hoje é lista fixa no C7.
- Leitura do menu do Ctrl-e (L9) como método.
- Leitura do segredo da integração por base (L10) como método.
- Validação, pela equipe do Ctrl-e, dos métodos de acesso que o C7 fez (A1 handoff, A2 login, A3 sessão atual e sair), para ela assumi-los.
- Cobrança Pix (gerar, consultar, aviso de pago) como método do Ctrl-e (D1).
- Nota fiscal a partir da OS (D2).
- Coordenada do endereço do cliente, ou onde buscá-la, para o mapa (D3).
- Tempo de resposta dos métodos que chamam o Core (cadastro de cliente): a equipe do Ctrl-e dizer quanto pode demorar.
- Achados para a equipe do Ctrl-e corrigir: `meiopagamento::condicoesPagamento` faz `Sql::close()` e desfaz transação aberta; `setTimeout(30000)` do Request.php é aplicado em segundos.
- Clientes criados no Core de teste pelos testes de integração (códigos 8532 a 8540): a equipe do Ctrl-e decide se apaga.
- Do `IMPEDIMENTOS.md`: `absolute_redirect off;` no nginx do servidor do C7 (pedir à infra); pertence a `infra/`, não a este doc.
- Do `IMPEDIMENTOS.md`: porta 80 do servidor do C7 só para o proxy do cdn (pedir à infra); idem, é de `infra/`.
- Do `IMPEDIMENTOS.md`: APK no aparelho (splash e "Abrir no mapa") e Pix no WhatsApp são conferências de teste, sem relação com métodos do Ctrl-e; ficam fora deste doc.
- Do `IMPEDIMENTOS.md`: responder os comentários das PRs, identidade git dos clones legados e limpar o `_arquivo/` são do Jean, sem relação com este doc.
- Já registrado em outro lugar, não repetir: o token do Ctrl-e em claro na `api/v1` (SESSAO.md §7).

## doc05-core-e-pix.md
1. PIX real: gerar a cobrança pela API do Ctrl-e (`POST /pendencias/{n}/pix`: `parcela_id`, `expira_em_min`; resposta com `pix_id`, `copia_e_cola`, `qrcode_base64`, `validade`, `simulado`), com o Ctrl-e chamando `pix::gerar()` / Core `Pix/getPix` (método D1 do `METODOS-CTRLE.md`, ainda não feito pela equipe do Ctrl-e).
2. Callback de pagamento: o Ctrl-e chama `POST {URL do C7}/api/v1/ctrle/pagamentos` (cabeçalhos `X-Cliente`, `X-Timestamp`, `X-Assinatura` HMAC; corpo `pix_id`, `numtemp`, `parcela_id`, `valor`, `pago_em`) quando o banco avisa; o C7 marca a cobrança paga e notifica a tela. Hoje não existe a rota.
3. Consulta forçada (plano B): `GET /pendencias/{n}/pix/{parcela}?forcar=1`, janela de 30 s no servidor (429 `LIMITE` + `segundos_restantes`), botão desativado com contagem regressiva e explicação ("costuma atualizar sozinho"). O C7 nunca consulta de tempos em tempos.
4. Retentativa do callback quando o C7 estiver fora (do lado do Ctrl-e, via o agendador deles).
5. Preencher `pix_id_core`, `pix_validade`, `condpag`, `codpagrec` quando o PIX real existir (ou remover as colunas se o desenho mudar).
6. Pendência (a OS no legado) via API, §6.5 do `api-legado.md`: PIX nasce dentro da pendência, antes do financeiro; hoje a Api não cria pendência.
7. Troca do `PAGAMENTO_DRIVER`: com o PIX real, definir o valor do driver (hoje `simulado` | `core`, `core` = recusa).
8. Impedimento do `IMPEDIMENTOS.md` #2: verificar se o WhatsApp mostra o bloco de PIX ao colar o BR Code simulado (roteiro em `arquivo/investigacao-pix-whatsapp/`). Não afeta o documento; item de teste.

## doc06-visao-geral.md
- Modelo central multi-cliente (ADR `2026-10-02-modelo-alvo-multi-cliente`, já `proposta`) e a pasta/URL por cliente: ficou
- Equipamento do cliente (infra/README §12): idem, já listado.
- Nada novo além do que o pedido já lista.

## doc07-contrato-da-api.md
- Limite geral de 120 req/min por usuário nas rotas autenticadas e de 20 uploads/min por usuário: estão só no desenho (`autenticacao-e-autorizacao.md` §5.4); o código não tem nenhum (só `publico`, `publico-pdf`, `sessao-handoff` e o bloqueio de login).
- Login sem teto por IP (tentar a mesma senha em muitos logins do mesmo IP não é barrado): risco já registrado na ADR `c7-publico-pelo-cdn`, sem item de backlog.
- Discriminador da recusa de estado (`codigo` no 422): hoje o app separa pelo começo da frase; o comentário em `recusaDeEstado.ts` diz "pendente combinar com a API".
- Idempotência na Api (chave de idempotência ou "uma cobrança pendente por OS"): é o pedido de saída da ADR `post-sem-resposta-reconcilia-antes-de-repetir`; conferir se há item no backlog.
- `X-Cliente`: o Mobile manda, o Web não confirmei, e a Api não lê o cabeçalho em lugar nenhum (nenhum middleware `cliente`). Já estava na lista da atividade (`X-Cliente`); o desenho §4.3 descrevia um middleware que não existe.
- Frases em inglês do framework: o 401 do guard ("Unauthenticated.", visto na sonda) e, por dedução, o 429 do `throttle` das rotas públicas não passam pelo `pt_BR`. O 401 é tratado como sessão perdida pelos clientes, então o efeito é pequeno.
- Leituras do técnico fora do recorte (`GET /os`, `/os-mapa`, `/clientes`, `/relatorios`, `/projetos/{id}`, `/tecnicos/posicoes`, `/inicio`): nenhum desses controllers usa `EscopoDoTecnico`, só `GET /os/{id}`, as rotas de atividade e anexo e as sete escritas de OS. É insumo do item "matriz rota × permissão" já registrado; o §5.1 do doc antigo lista o mesmo.
- Cabeçalhos HSTS e `X-Frame-Options` no nginx do cdn: risco da ADR `c7-publico-pelo-cdn`, fora do contrato.
- `APP_KEY` por banco: invariante da ADR do anexo que o modelo multi-cliente quebra (já cabe no item do modelo central).

## doc08-padroes-comuns.md

## doc09-ambientes.md
1. Backup e teste de restauração: nenhuma rotina existe (README §8). Cobrir as tabelas `os3_*`, `c7_migrations`, `os3_sessao` e `storage/app/private`.
2. Conferir/aplicar o firewall do servidor do C7: entrada só do proxy do cdn; saída HTTPS ao `CTRLE_URL`; acesso ao banco do Ctrl-e do cliente. Estado em 14/10: a porta responde a qualquer máquina da rede interna (README §11 item 16).
3. WAF ou limite de pedidos no cdn; login por senha sem teto por IP (mesmo IP tenta a mesma senha em muitos logins); arquivo do anexo sem limite por IP (README §11 item 16; as duas últimas frases ficam nas ADRs).
4. Cabeçalhos de segurança (HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`): decidir o que o cdn já manda e o que entra no `ctrle7.conf` (item 12).
5. `absolute_redirect off;`: está no `ctrle7.conf` do git, mas a cópia do servidor não a tinha (item 17); precisa de `sudo`.
6. Limpeza do servidor antigo: confs `ctrle7api.conf`/`ctrle7web.conf` (porta 8080) desligadas, pastas antigas ainda existem (item 4).
7. Quem executa o deploy, pipeline para Api e Web, e a credencial do `git clone`/`pull` no Azure DevOps (item 5).
8. Banco: quem provisiona, política de usuários (`DB_*` x `CTRLE_DB_*`), versão do MariaDB/MySQL dos clientes (o ddev usa 10.11 até confirmar), capacidade e `pm` do PHP-FPM (item 6).
9. Valores que a Rein informa e não vão ao git: IP do proxy do cdn, servidor do Ctrl-e, acesso ao banco (item 7). Não é backlog de código; é dependência da infra.
10. Ctrl-e legado nas demais instalações: `api/v1`, `handoff.php` e `C7_URL` só na instalação de teste (item 8).
11. Chave de assinatura de release do APK (hoje só debug) e `EXPO_PUBLIC_DEMONSTRACAO` do build com login real (item 10). Hoje o `azure-pipelines.yml` ainda grava `EXPO_PUBLIC_DEMONSTRACAO=true`: o APK do pipeline não entra no servidor real.
12. Origem dos pacotes `php8.5-*` se o Ubuntu 26.04 não trouxer o PHP 8.5 (item 14).
13. Versão do Ctrl-e de quatro números (branch `6.6.0.1`): o endereço só aceita três; não está definido qual pasta atende o cliente (item 15). Pertence também ao doc 11.
14. Versão do instalador do nvm (item 11); pertence ao `publicacao.md`.
15. Linhas de `SameSite=None` no `Styles` da instalação de teste, a sair (item 13).
16. Multi-cliente / Redis e NFS / migrations pelo atualizador do Ctrl-e / modelo-alvo (README §11 itens 1 a 3 e §12): já é backlog do pedido ("modelo central multi-cliente" e "equipamento do cliente").
17. `os3_sessao` cresce sem limpeza; o comando de suporte está previsto e não existe (instalacao §3.10). Não entrou em `ambientes.md`.
18. Riscos que ficam do ADR `c7-publico-pelo-cdn` (Policies incompletas: o técnico alcança dado fora do recorte): citei o ADR sem repetir; já é o backlog "matriz rota × permissão".

## doc10-publicacao.md
1. Limpeza de `os3_sessao`: a tabela cresce sem limpeza; o comando de suporte estava previsto e não existe (só há `ctrle:popular` e `demo:reset`).
2. Ativação do módulo no C7 conferindo os pré-requisitos do legado (tabelas `api_*`, segredo, `tipomov` 79/80) e recusando sem eles (`api-legado.md` §11): nenhum código lê `api_*` ou faz essa conferência; só o segredo é lido (`SegredoApiRepositoryCtrle`).
3. Modelo-alvo multi-cliente (README §12): cliente e versão na URL, consulta ao Auth, banco por requisição, atualizador do Ctrl-e aplicando as `os3_*`, `os3:exportar-sql`, Redis e NFS, deploy sem `migrate`. Já tem ADR `proposta` (não repetir).
4. Prova ponta a ponta do login real (navegador e APK) estava "por fazer": virou item do checklist e do passo 5.5; se a equipe quiser, é item de backlog de teste.
5. Cabeçalhos de segurança (HSTS etc.) no `ctrle7.conf`/cdn: o arquivo não define nenhum; o que o cdn já manda está por decidir.
6. Teto/WAF no cdn para o login (sem teto por IP) e para a URL assinada do anexo (sem limite nenhum): README §11 item 16.
7. `absolute_redirect off;` está no `ctrle7.conf` do repositório, mas a cópia do servidor não tinha: pendência de aplicar (README §11 item 17). O doc diz só "sempre copie o arquivo do repositório".
8. Limpeza do servidor antigo (pastas e confs da porta antiga) e linhas de `SameSite=None` no `Styles` da instalação de teste (README §11 itens 4 e 13): operacionais, não entraram.
9. Dependentes de decisão da infra da Rein, que o doc cita como "da infra da Rein" sem listar como pendência: quem executa o deploy e a credencial do `git pull`; provisionamento e política de usuários do banco, versão do MariaDB/MySQL dos clientes, `pm.max_children`; origem dos pacotes `php8.5-*`; rotina e teste de backup; chave de assinatura de release do APK; versão do instalador do nvm; qual pasta atende cliente em versão de quatro números (`6.6.0.1`).
10. Trilha de entrega de SQL em duas trilhas e "migrations do legado centralizadas": entraram como regra de procedimento (passo 5). O alvo de o atualizador do Ctrl-e aplicar também as `os3_*` é o item 3.

## doc11-versoes-e-branches.md
- Versão do Ctrl-e de quatro números (`6.6.0.1`): o endereço só aceita três e não está definido qual pasta do C7 atende um cliente nessa versão (item 15 do `infra/README.md` §11 e consequência da ADR da `6.6.0.1`). Não entrou no documento.
- Levar a `api/v1` para a linha normal de versão do Ctrl-e (trabalho da equipe do Ctrl-e): só mencionado como fora do C7.

## repo-api.md
- `AtualizarOs` confere a fase e o dono do endereço antes da `DB::transaction` (ex-armadilha 4). A skill de review dizia
- A lista das rotas ainda abertas ao técnico (ex-armadilha 19) e a matriz rota × permissão: atividade de autorização.
- O "limite conhecido" do impedimento que fecha a OS (item 3 acima).
- Referências mortas que já existiam e não eram do pedido (a fase de documentação decide se limpa):
  - `ANDAMENTO.md`: `RegistroPagamentoRecusadoException.php:11`, `AtividadeDetalheResource.php:20`, `phpunit.xml:33,59`,
  - `docs/.IA/PADROES*.md`: `TecnicoController.php:116`, `EncaixeTecnicoRequest.php:19`, `TecnicoCadastroRepository.php:24`,
  - `docs/.IA/revisoes/` e `docs/.IA/historico/`: `tests/Arquitetura/Camadas.php:21,905,923,942`.

## repo-mobile.md
- Caso aberto: o impedimento que fecha a própria OS faz a Api recusar a resposta do formulário do impedimento (decisão do dono).
- Ícone do app: tirar o `adaptiveIcon.backgroundImage` e trocar o ícone pelo logo da Rein (decisão do dono; o logo é retangular 413x153).
- Assinatura de release e pipeline de release (e o valor de `EXPO_PUBLIC_DEMONSTRACAO` nele).
- Modelo-alvo multicliente (cliente e versão no caminho da URL): a tela Entrar ainda pede o cliente.
- APK da homolog apontando para o cdn com login real (`API_URL` do pipeline + a variável de demonstração).
- Achar o handle aberto que faz o `jest --ci` não terminar.
- Passo futuro do filtro de status no servidor (mandar a lista; hoje só vai com 1 status marcado).
- Revisitar o `predictive back` desligado no `targetSdk 36`.
- Teste no aparelho das perguntas `data`/`multipla_escolha` (nº 5 segue em `ARMADILHAS.md`, ver dúvida 1).
- Conferir se `TecnicoController::update` da Api confere autoria (premissa do ADR `perfil-edicao-sem-sessao-real`, que sai).

## repo-web.md
1. O Web não tem autorização por perfil nem escopo por loja: `sessao.permissoes` e `sessao.lojas` ficam na store
2. O 403 só tem tratamento próprio na carga do detalhe da OS (`OsDetalhe.vue`).
3. A Api não barra a segunda cobrança pendente nem confere o status da OS ao confirmar ou cancelar (regra 6).
4. Provedor de tiles do mapa (Esri) pede licença para uso comercial: decisão do dono.
5. Cliente no caminho e URL da API em tempo de execução (multicliente): só desenho; a SPEC não existe mais no `homolog`.
6. Integração faturar/arquivar com o Ctrl-e (regra 21).
7. Cabeçalhos de segurança do nginx para o site (o `instalacao.md` antigo os recomendava: HSTS, `nosniff`,
8. A `6.6.0` publicada não tem o arquivo `<versão>.commit` no servidor (o `instalacao.md` antigo mandava criá-lo com o
9. O Web trata `0` como vazio em pergunta numérica e o C7 trata como válido: a atividade 4 já registrou, não repetir.
