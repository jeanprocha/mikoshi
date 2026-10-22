# Pendências da v2: Arquiteta, ponte e plataforma

> Lista viva, aberta em 2026-10-19 depois da atividade de documentação do REIN. Um item por linha: o que é, onde está e de quem depende. Feito, sai daqui; o porquê fica no commit.

## Esperando decisão do Jean

- **O `consultar_ambiente` pela regra do observador.** As 3 perguntas estão em [PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md](PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md) §4. Recomendação: opção A.
- **As branches `feature/versao-no-sobre` no Ctrle7Api e no Ctrle7Web**, publicadas pela terceira rodada, que foi cancelada sem merge. Ficam ou são apagadas no remoto?
- **"Proteger `~/mikoshi-web` no piso do envelope":** a tarefa foi proposta numa sessão anterior e continua esperando.
- **O onboarding automático disparou de novo na REIN (21/10) e pôs a 0.1a na fila.** Causa: para a
  `mikoshi-web/servidor/onboarding.ts`, a `.IA` do projeto está "pronta" só se tiver `README.md` ou `index.md`.
  A migração das docs do C7 deixou a `docs/.IA` da raiz só com `environment/` e `state/`, como manda o padrão (§5:
  o projeto tem só o `CLAUDE.md`). Correção: o projeto conta como pronto com o `CLAUDE.md` na raiz. O texto do
  onboarding (`pedidoDeOnboarding`) também ficou velho em relação ao padrão das duas bases:
  - pede `REGRAS-NEGOCIO.md` e `ARMADILHAS.md` na raiz;
  - dá o Playwright do Ctrle7Web como teste, mas o pacote só serve à conferência visual
    (`testesDeNavegador` olha só o `package.json`).

  A Arquiteta percebeu e reduziu o trabalho a um delta, o que é ponto positivo.
- **O `consultar_ambiente` só serve ao DKT, e na REIN subiria a VPN errada (21/10).** O `comVpn` de
  `ponte/ambiente.mjs` sempre chama o `vpn.sh`, que é a VPN Check Point do DKT (snx-rs), e o "ping" de banco é
  MSSQL (`SELECT TOP 1`). Se o `ambientes.json` da raiz da REIN ganhar um ambiente de homologação, cada consulta
  subiria e derrubaria a VPN do DKT, e nunca a ReinVPN. A `mikoshi-web` já sabe a VPN de cada projeto
  (`~/acessos/<apelido>/vpn/config.json`, `servidor/rede.ts`); a ponte não usa isso. Foi isso que travou a 0.1a:
  a Arquiteta não tem como ler o servidor de homologação da REIN. Correção: o `consultar_ambiente` usa a VPN do
  projeto (openvpn3 pelo `vpn-openvpn3.sh`, ou nenhuma), não sobe nada quando ela já está de pé, e o ping de
  banco segue o tipo do banco. **Feito em 21/10 (não commitado):** o `ponte/ambiente.mjs` lê a ficha do
  projeto. A ReinVPN já ligada à mão não é rearmada nem derrubada; sem ficha, só o DKT usa a snx-rs; ficha
  estragada é recusada. Está publicado na VPS, com backup em `backup-2026-10-21-vpn-por-projeto`, e a suíte deu
  76/76. Fica de fora: o ping de banco por tipo. O Jean liberou a ferramenta a ligar a ReinVPN. A prova ao
  vivo do ciclo passou: a VPN subiu, o SSH foi tentado, a VPN caiu de novo, o `cat .env` foi recusado antes de
  subir a VPN e a do DKT nem foi tocada. O SSH tinha falhado porque a VPS não tinha chave nem conhecia o servidor. Isso foi resolvido em 21/10:
  - a chave do servidor entrou no `known_hosts` da VPS, copiada do host linux;
  - a VPS ganhou uma chave dedicada (`~/.ssh/id_ed25519_rein_c7`) e o apelido `rein-c7-homologacao`, com o
    usuário `atualizador`, que é o de deploy;
  - a chave foi autorizada no servidor com `restrict`, pelo host linux;
  - há backup de `known_hosts`, `config` e do `authorized_keys` do servidor, todos com `.backup-2026-10-21`.

  A prova ao vivo deu certo de ponta a ponta: o commit publicado é `1e56a00`, sem alteração local.
- **A Arquiteta não sabe o que mudou na Mikoshi (21/10, as 9 condições da REIN).** A guarda foi corrigida às
  13:20. Às 13:32 a Arquiteta viu o `config:show` passar e concluiu que "a atividade anterior errou o
  diagnóstico", o que é falso. Correção: uma nota curta "mudou na plataforma desde a última atividade deste
  projeto" (dos commits da ponte) no começo de cada sessão.
- **As regras de segurança do projeto não chegam à SPEC (21/10).** Na 0.1a ela planejou abrir o `.env`, e nas
  9 condições escreveu o IP do proxy na SPEC. As duas regras estão no `CLAUDE.md` da raiz, que ela não aplicou
  ao escrever. Como o `registrar_atividade` só acrescenta (de propósito), o que entra errado fica. Correção: as
  regras "nunca" do projeto entram no contexto do `aprovar_spec` como checagem, ou a ferramenta recusa
  texto com IP ou nome de segredo.
- **Escrita no ambiente com ok por comando — feito em 21/10 (não commitado).** Decisão do Jean para a 0.2
  da REIN.
  - **A ferramenta:** nova `executar_no_ambiente` da Arquiteta. A guarda roda antes de perguntar; um cartão
    mostra o comando exato, com os botões "Executar" e "Não executar"; só o clique em "Executar" roda, uma vez.
  - **A ficha:** o ambiente precisa de `escrita: true` (opt-in; produção e DKT ficam sem), e a escrita fica
    em `pasta` + `escritaExtra`.
  - **A guarda:** um passo por ok (sem `;`, `&&`, `||`); o piso de sempre (segredo, `sudo`, `systemctl`,
    `chown`).
  - **Testes:** ambientes 107/107; poda com 21 ferramentas; typecheck ok. O avisos segue com as 5 falhas
    antigas.
  - **Publicado** com backup em `backup-2026-10-21-escrita-no-ambiente`.
  - **Prova na VPS:** a REIN ainda recusa, porque falta `escrita: true`, e a ferramenta não aparece no modo
    consulta.
- **Os botões da pergunta somem quando o texto é longo (21/10, 0.2e).** O bloco de comandos encheu a caixa,
  e os botões ficaram fora da vista, embaixo, numa rolagem interna. Correção na mikoshi-web: botões e campo
  fixos no rodapé do cartão.
- **O review final que revisa o próprio registro sai caro (21/10, 0.2e).** Sem diff de código, o review achou 4
  pontos de redação no histórico, abriu uma fase de correção e um segundo review: US$ 9,49 no total, para
  um trabalho cujo resultado estava todo no servidor. Para atividade de ambiente (sem diff), o review devia
  conferir a evidência contra a SPEC e parar, sem polir texto.
  **Feito em 22/10:** atividade sem diff versionado tem um final próprio (evidência contra os critérios, uma vez, sem polir registro, sem suíte e sem a regra do git cego) e não tem segundo final.
- **O reload do PHP-FPM sempre volta para o Jean (21/10, 0.2c).** O `atualizador` tem `sudo` com senha, a
  ferramenta não tem terminal, e a chave da VPS foi autorizada com `restrict` (sem PTY). O Jean teve de ir pelo
  host linux, com a VPN de lá. Proposta, para combinar com a infra da Rein: `sudo` sem senha só para
  `systemctl reload php8.5-fpm` ao `atualizador`. Assim o reload vira um cartão como os outros.
- **Uma fase de escrita no ambiente abre um executor que só devolve (21/10, 0.2c).** Para cada fase o plano usa
  `executar_fase`. O executor responde "isto é da Arquiteta, via `executar_no_ambiente`" e só então vem o
  cartão. São três sessões de executor gastas para nada. Correção: uma fase do tipo "ambiente", que a Arquiteta
  cumpre direto pela `executar_no_ambiente` e marca com a evidência, sem executor.
  Na 0.3 apareceu de novo, em forma de prova: o plano exige fase de executor. As duas fases de conferência de
  sha se declararam "atende: C10" só para passar na ferramenta, enquanto nove dos dez critérios ficaram fora de
  fase, porque dependiam do navegador do Jean. A fase "ambiente" também resolveria isso.
  **Feito em 22/10:** fase com `tipo: "ambiente"`: o `executar_fase` só a põe em curso e devolve a instrução para a Arquiteta; a observação conta pelas ferramentas de ambiente e pela resposta do Jean; sem repositório e sem review de fase.
- **O SQL do `consultar_ambiente` só fala SQL Server (21/10, 0.4a).** O `ponte/consulta.php` monta sempre um DSN
  `sqlsrv:` (porta padrão 1433), herança do DKT. A aba Conexão da mikoshi-web já testa MariaDB/MySQL, mas a consulta
  da Arquiteta não. A Arquiteta ofereceu "configurar o banco na ficha" sem saber disso. Na REIN, a rede não é o
  problema: o MySQL de homologação fica num servidor próprio, que a VPN alcança na porta 3306. Correção: o
  `consulta.php` passa a ler da ficha o `DB_TIPO` (mysql ou sqlsrv). Se algum projeto tiver o banco escutando só
  no servidor, a conexão vai por túnel SSH. Até lá, a ferramenta não deve oferecer "configurar o banco" para
  projeto MySQL.
  **Feito em 21/10, só para MariaDB/MySQL:**
  - o `consultar_ambiente` lê o banco da ficha da tela (`~/acessos/<apelido>/segredos.env`, prefixo `HML_` em
    homologação e `DEV_` em desenvolvimento; produção nunca);
  - consulta pelo cliente `mariadb`, com a senha num arquivo de opções 600, dentro de
    `START TRANSACTION READ ONLY`;
  - a guarda ganhou o dialeto: `LIMIT` no fim, `#`, `LOAD_FILE`/`SLEEP`/`GET_LOCK`/`LOCK` e o esquema `mysql`
    recusados.

  **Ainda falta:**
  - SQL Server pela ficha (o DKT continua no `.env.ambientes`);
  - escolher entre dois bancos do mesmo ambiente (`HML_ERP_DB_*`): hoje é recusado;
  - túnel SSH para o banco que só escuta no servidor.
- **Ela conclui pelo número sem ler a base da verdade (21/10, 0.4a).** Viu 56 clientes nas `os3_*` contra
  27.423 no Ctrl-e e avisou que "a busca vai achar vazio". Mas a busca lê o ERP na hora, e a tabela local é só a
  sombra. Isso está em `docs/integracoes/ctrle-legado-dados.md`. Também chamou o nível `info` de "não efetivo"
  porque o log não tem `INFO`, quando o que falta é o código chamar `Log::info`. Correção: antes de entregar um
  aviso "para o time", conferir o aviso contra a base da verdade (`produto/`, `integracoes/`).
- **Ela interpreta palavra do pedido sem consultar as decisões do projeto (21/10, 0.4c).** "Com o suporte" virou
  "o time acompanhado pelo suporte". Mas a decisão do mesmo dia, "por ora todo teste é com o usuário suporte",
  não está em lugar nenhum que ela leia: ficou só nesta sessão. A decisão de fase vinda do Jean não tem casa na
  plataforma (nem `state/`, nem um "contexto do projeto" que a Arquiteta leia).
  **Feito em 22/10:** seção Decisões em vigor na mikoshi-web (`~/acessos/<apelido>/decisoes.json`) e o bloco
  "Contexto do projeto" no prompt da Arquiteta: regras do `CLAUDE.md`, decisões e as 6 últimas atividades. Isso
  resolve também "as regras de segurança não chegam à SPEC" e "não reaproveita o que a atividade anterior provou".
- **Ela conclui "não existe" olhando metade dos arquivos (21/10, 0.4c).** Leu que "homologacao" não existe em
  nenhum `ambientes.json`, mas olhou só os dos repositórios, e a ficha da raiz do projeto tem esse ambiente.
  Com base nisso, registrou uma sub-atividade. Correção: a ferramenta de estado (ou a descrição do
  `consultar_ambiente`) diz de qual `ambientes.json` os ambientes vêm.
- **A SPEC revisada fica com dois jogos de critérios, e o cartão mostra o velho (22/10, 0.4c).** Depois da
  devolução, ela acrescentou ao `SPEC.md` um C4 reescrito e um C6 novo (linhas 87–89), mas deixou o C4 antigo nas
  linhas 43 e 73. O cartão do gate mostrou só C1–C5, com o C4 antigo: o Jean aprovaria critérios que não são os
  que ela vai seguir. Correção: a revisão substitui a seção de critérios no lugar, e o cartão lê do mesmo lugar.
  **Feito em 22/10:** a extração aceita "Como saber que ficou certo (revisão)", "Critérios…", `- **C4** — texto`, e a revisão parcial mescla por id (lista completa de C1 a Cn substitui). A devolução da SPEC diz como revisar os critérios.
- **O `iniciar_atividade` não enxerga o ambiente da raiz do projeto (22/10, 0.4c).** Ele recusou "homologacao"
  dizendo que o ambiente não existe em nenhum repositório, porque só olha os `ambientes.json` de cada repo. O
  `consultar_ambiente` lê o da raiz (`~/projetos/rein/docs/.IA/environment`). As duas ferramentas precisam ler a
  mesma lista.
  **Feito em 22/10:** o `iniciar_atividade` aceita o ambiente do `ambientes.json` da raiz; a base da branch em cada repositório continua a dele.
- **Esperar o Jean com texto comum custa uma sessão (21/10, 0.3).** A Arquiteta entregou o roteiro como texto e
  encerrou o turno. A plataforma reabriu a sessão, e ela gastou um turno só para fazer a pergunta formal. A regra
  é: quando o próximo passo é do Jean, o conteúdo vai dentro do `perguntar_ao_jean`.
  **Feito em 22/10:** turno que termina com texto numa atividade viva vira pergunta ao Jean, o processo espera e a resposta reabre a sessão (até 5 vezes por processo).
- **Atividade sem diff termina sem o ok do Jean (21/10, 0.3).** Como não há merge, não há gate. A Arquiteta
  concluiu a prova e fechou o C2 e o C8 pela ausência no log sem conferir o nível de log real. A devolução que o
  Jean faria não teve onde entrar. Correção: atividade de prova ou de ambiente pede o ok da conclusão, com o
  veredito de cada critério.
  **Feito em 22/10:** `gate-conclusao` nos projetos em que o merge passa pelo ok do Jean, quando não há nada a mergear (ou o merge foi dispensado com motivo). Devolvida, a atividade continua aberta.
- **O `observar_projeto` recusa `git merge-base --is-ancestor` e `git rev-list --count` (21/10, 0.3).** Os dois
  são só leitura e o executor os rodou. Na confirmação, ela teve de trocá-los por `git log`. Entram no
  `LEITURA_PURA`.
  **Feito em 22/10:** `merge-base` e `rev-list` são leitura.
- **Ela não reaproveita o que a atividade anterior provou (21/10, 0.3).** O plano conferiu de novo se o código no
  ar é a ponta da `homolog`, algo que a 0.2c e a 0.2d tinham acabado de fazer. É o mesmo remédio do índice de
  consultas: ler o histórico das últimas atividades do projeto antes de planejar.
- **Não dá para registrar sub-atividade sem atividade em curso (21/10).** O pedido "registre como
  sub-atividade, sem executar" esbarrou no `registrar_sub_atividade`, que exige uma atividade ativa para
  pendurar, e a Arquiteta teve de perguntar. Correção: aceitar o registro solto (a sub-atividade nasce
  `registrada`, sem mãe), que é o caso do pedido avulso de "anota para depois". Pior: ela prometeu "registro na
  próxima atividade", mas não gravou isso em lugar nenhum (`state/backlog.md` intocado), e a sessão seguinte não
  vai lembrar. Promessa sem registro é perda certa.
- **Branches de atividade de só leitura publicadas no Azure da Rein (21/10).** As atividades sem commit
  publicaram a branch vazia no remoto:
  - `conferir-api-v1-e-handoff-php` e `regra-da-vpn` na Ctrle7Api;
  - `conferir-se-a-homologacao-serve-o-build` na Ctrle7Web.

  É ruído no repositório de outra equipe. Correção: só publicar a branch da atividade quando ela tiver commit.
  As branches de hoje (e as da migração de 19–20/10) esperam a decisão do Jean de apagar ou não.
- **A Arquiteta não reconhece o que ela mesma fez em atividade anterior (21/10, 0.1e).** O erro "config:show sem
  argumento" das 12:51 no log da Api foi um comando da própria 0.1a, mas ela o atribuiu a "alguém pela linha de
  comando". Ela também disse que o usuário SSH é `admin`, que é o do DKT, tirado da descrição da ferramenta. Um
  índice das consultas `consultar_ambiente` recentes do projeto resolveria o primeiro caso.
- **`php -m` e `php --ini` recusados como "não leitura" (21/10, 0.1c).** Só imprimem os módulos e os `.ini`
  carregados, e sem eles `pdo_sqlite`/`openssl` ficaram sem evidência. Entram no `LEITURA_PURA` junto com `php -v`.
  **Feito em 22/10:** liberados (`php -i` continua fora).
- **O envelope barra o build do Web com a base da versão (21/10, 0.1b).**
  - `VITE_BASE=/ctrle7/6.6.0/ npm run build` estaciona porque o chão lê o valor da variável como caminho fora
    da raiz. É um falso positivo: uma variável `VITE_*` vira texto no bundle e não é lugar no disco.
  - O `.env.local` estaciona pelo nome, o que está certo.

  Correção: valor de atribuição `VITE_*=` não entra na lista de caminhos do chão.
- **Devolver o plano com o mesmo texto da resposta anterior (21/10, 0.1b).** O Jean colou de novo a resposta no
  campo do gate do plano, e virou devolução: uma volta a mais, e a Arquiteta pôs de volta o review final que
  tinha dispensado. Correção: a tela avisa quando o texto da devolução repete a última resposta.
- **O `curl` de leitura com `-o /dev/null -w "%{http_code}"` é recusado no `consultar_ambiente` (21/10, 0.1d).**
  O `CURL_LEITURA` do `risco.ts` não aceita essas opções, que não escrevem nada: o `-o` vai para `/dev/null`. A
  atividade contornou pelo executor da VPS. Ajuste pequeno na regex.
  **Feito em 22/10:** liberado só com `-o /dev/null`.
- **Detalhes da guarda do Laravel:** `filesystems.anexos` (uma chave própria da Api) é recusada porque não está
  na lista de folhas seguras do grupo `filesystems`. Dá para aceitar folha que não é nome de segredo quando ela
  não é um galho do Laravel.
  **Feito em 22/10:** a trava do `config:show` vale nos galhos onde o Laravel guarda credencial (`filesystems.disks`, `database.connections`, `mail.mailers`, `services.*`…), não no grupo inteiro.
- **A guarda do `consultar_ambiente` erra para os dois lados no Laravel (21/10, 0.1a refeita):**
  - **Recusa demais:** `php artisan config:show <chave>` é recusado como escrita, mas `about`, `env` e
    `migrate:status` passam. A mensagem também está errada para o caso: diz "esta sessão é de REVISÃO e só lê"
    para a Arquiteta. Com isso, 9 condições de configuração ficaram sem evidência.
  - **Deixa passar demais:** `bootstrap/cache/config.php` (o `.env` resolvido, com `APP_KEY` e senhas) não está
    no piso de segredo; a Arquiteta pediu ao Jean antes de abrir. E a saída de toda consulta vai para o
    `sessao.jsonl` (até 4000 caracteres), então um segredo lido fica no registro.

  Correção: `config:show` de chave que não é segredo vira leitura; o `bootstrap/cache/config.php` entra no piso;
  a mensagem de recusa diz o motivo de verdade. **Feito em 21/10:**
  - **`risco.ts`:** os `artisan` de leitura aceitam argumento.
  - **`envelope.ts`:**
    - o `configShowExpoeSegredo` só deixa passar chave exata, sem nome de segredo, e nos grupos do Laravel com
      credencial só a folha conhecida;
    - o `cache/config.php` entrou no piso;
    - o papel `ambiente` dá a mensagem certa.
  - **Testes:** 93/93 em ambientes, 175/175 no envelope e risco íntegro.
  - **Publicado** com backup em `backup-2026-10-21-guarda-laravel`.
  - **Prova ao vivo:** `fonte.dados`, `app.debug` e a collation foram lidos; `app.key`, o grupo `fonte`, o
    `cache/config.php` e o `migrate` foram recusados com o motivo certo.

  As 5 falhas do `testar-avisos` (limite do `resultado` do `concluir_atividade`) já existiam antes desta mudança:
  conferido rodando sem ela.

  A Arquiteta tentou uns 20 caminhos depois da recusa (`tinker --execute`, `curl` local, `grep`), embora o plano
  dissesse que pararia e perguntaria. O `tinker` foi recusado, como devia: executa código.
- **Os guardas do observador em desacordo com o resto (21/10, regra da VPN da REIN):**
  - o `observar_projeto` recusa `repositorio: "projeto"`, que o `definir_fases` aceita;
  - ele recusa ler o `SPEC.md` da própria atividade (`~/atividades/<slug>/`);
  - ele trata `~/acessos/<p>/vpn/config.json` como cofre, mas o arquivo não tem segredo (`{tipo, perfil}`);
  - ele recusa `grep -r` na raiz do projeto.

  Cada recusa custou uma volta. Correção: alinhar os nomes de repositório entre as ferramentas; liberar a leitura
  da pasta da atividade em curso e da ficha de VPN.
- **Pedido de documentação pequeno sai caro (21/10).** Quatro edições de markdown custaram US$ 5,15 em 41 min:
  Arquiteta em Opus, 2 reviews Opus (o final e o de novo depois da fase acrescentada) e 6 gates. O juiz deu 6 em
  proporcionalidade. Há duas saídas: um modo leve para pedido de documentação (um review só, gate de SPEC
  dispensável quando o pedido já é a SPEC) e, do nosso lado, pedidos que já tragam os detalhes conhecidos. Duas
  das três voltas da SPEC foram ajustes nossos.
- **Limites de tamanho viram tentativa e erro (21/10, 0.1a).** Em 2 minutos, 7 chamadas recusadas por poucos
  caracteres:
  - `registrar_atividade`, com limite de 1500 por seção, recebeu 1830, 1526, 1599, 1820, 1561 e 1504;
  - o `fraseParaOJean` do `concluir_atividade`, com limite de 300, recebeu 315;
  - o `perguntar_ao_jean` também falhou 3 vezes antes de passar.

  O modelo não conta caracteres, e o juiz leu isso como "quase metade das chamadas falhando". Correção: a ferramenta
  divide sozinha a seção grande (ou aceita com folga), e só recusa quando passa muito do limite.
- **O juiz não serve para atividade só de leitura (21/10, 0.1a).** Ele deu 5,8. Pesou "0 fases executadas" e
  "custo desproporcional" numa atividade de diagnóstico, que por desenho não tem fase, e contou como violação de
  contrato as recusas por limite de tamanho. Pela nossa leitura, a 0.1a vale uns 7: relatório honesto, diz logo no
  começo o que não conseguiu responder e traz uma análise útil do repositório. Correção: um critério para
  atividade sem fase, e as recusas de limite separadas das violações.
  **Feito em 22/10:** o juiz vê a fase de ambiente com o estado dela, conta as chamadas de ambiente e tem a regra de que atividade sem diff não é fase pulada.
- **A Arquiteta não tem como ver se a VPN do projeto está ligada (21/10).** O `observar_projeto` recusa `ip addr`
  e `cat ~/.ssh/config`, o que é certo para o segundo. Por isso ela disse "a VPN só o Jean liga" sem saber que ela
  já estava ligada. Correção: uma consulta de leitura ao estado da VPN do projeto (a `mikoshi-web` já tem
  `estadoRede`).
- **A fila do onboarding nunca libera o pedido quando o projeto tem sub-atividade registrada (21/10).** O
  `despachar` (`mikoshi-web/servidor/onboarding.ts`) pula o projeto que está em `listar(raiz).emCurso`, e o
  `listar` põe em `emCurso` toda pasta de `~/atividades`. Isso inclui as sub-atividades só **registradas**: a REIN
  tem quatro (wrapper docker, guarda de code review, ADR do PIX, ADRs de técnico). Resultado: o onboarding terminou
  às 04:56 e a 0.1a ficou parada na fila, sem log de despacho. Correção: `emCurso` conta só as atividades em
  andamento (estado diferente de `registrada`). **Feito em 21/10, na mikoshi-web (não commitado):** a pergunta
  feita antes de abrir a atividade também sumia da Visão geral pelo mesmo motivo (`projetos.ts`). Agora as duas
  usam `ESTADOS_ATIVOS`. Teste novo (falha sem a correção); mikoshi-web 133/133; publicado com backup em
  `~/mikoshi-web-backup-2026-10-21-c` e serviço reiniciado. Além disso, a tela não tem botão para tirar um pedido da fila: a
  ação `limpar-fila` existe na API (`http.ts`, `acaoOnboarding`), mas a web não a oferece. O Jean reenviou a 0.1a e
  a cópia velha continuou na fila.
- **O review final não tem o "antes" quando a fase edita fora de git (21/10).** A raiz do REIN não é git, e o guarda
  recusou abrir o backup `.tgz`, então o revisor leu só o estado final. Correção: a fase de documentação fora de git
  guarda uma cópia do arquivo antes de editar, para o review ter o diff.
- **O card do gate da SPEC mostra o objetivo velho (21/10).** O "Objetivo" do card vem do `iniciar_atividade`, e o
  `aprovar_spec` não tem campo de objetivo. A Arquiteta reescreveu o objetivo no `SPEC.md`
  (`registrar_atividade`, seção SPEC), mas o Jean continuou vendo o antigo e pediu o mesmo ajuste duas vezes.
  Correção: o card lê o objetivo do `SPEC.md`, ou o `aprovar_spec` passa a receber `objetivo`.
- **A VPN da REIN pela Mikoshi (21/10) — decidido: o `consultar_ambiente` liga e desliga.** Era assim: só o Jean ligava a ReinVPN, e a atividade para esperando por ele. O
  modelo do DKT já existe: o `consultar_ambiente` sobe a VPN, faz uma operação e derruba, com um desligamento
  automático de 5 min. O perfil da ReinVPN já guarda a autenticação no `openvpn3` da VPS, então não haveria senha a
  digitar. Muda a regra "só o Jean liga" (`REDE-VPN.md` e o `CLAUDE.md` da raiz do REIN). Candidata a atividade de
  melhoria da Mikoshi no revezamento. Enquanto isso, falta na tela um "ligar por N horas": o bloco Conexão só testa
  (sobe, testa e derruba). Para deixar a VPN de pé durante uma atividade, o Jean precisa do terminal, e o padrão de
  5 min do `vpn-openvpn3.sh` derruba a VPN no meio.
- **A quarta rodada da atividade "versão no Sobre"**, para medir tudo o que mudou em 2026-10-19 (observador, `consolidar`, review por fase técnico, suíte só com código, roteiro e preview).

## Duas bases (o híbrido de 2026-10-19)

- **A migração por blocos:**
  - o `REGRAS-NEGOCIO.md` e as decisões de produto, integração e infra que ainda estão na `docs/.IA` dos três repositórios vão para a base da verdade (`Ctrle7Api/docs/`), cada bloco com o ok do merge (padrao-ia §13);
  - as raízes do REIN na VPS (`~/projetos/rein/docs/.IA`) e no Linux (`~/Documentos/rein/.IA`) têm 8 decisões que divergem e se reconciliam nessa migração.
- **Sobras guardadas nos clones do Linux,** para o Jean decidir:
  - a branch `backup/linux-duas-bases-2026-10-19` em cada um, com os 60 commits do primeiro desenho;
  - no Ctrle7Api, um `stash` com `ANDAMENTO.md`, `README.md` e `atividades/` da `.IA` antiga.
- **O hook `docs-protegidos.sh` não cobre o `CLAUDE.md`.** Ali vale a regra escrita, e o envelope nas sessões da Mikoshi.

## Para implementar

- **Cancelar a atividade e mandar recado pela plataforma.** Hoje cancelar exige devolver o gate com texto, e o recado só existe como arquivo na VPS (`sessoes/arq-<apelido>.recado.json`).
- **O README da `.IA` do Ctrle7Api** não tem "analisado antes de ser aceito", que o Web e o Mobile têm. É um nit guardado pelo review final da atividade de documentação. Vai como pedido de documentação.
- **Os itens 16 a 18 do plano de melhorias de 2026-10-19:** sobras de documentação.

## Defeitos conhecidos (menores)

- **A suíte `avisos` da Mikoshi falha.** Já falhava antes de 2026-10-19.
- **A conferência visual do Ctrle7Web:** o estado `os-lista--doca-nova` dá diferença em toda rodada, mesmo com HEAD igual à base. Agora é só aviso no review final.
- **O preview:** a URL de download de anexo que a Api monta sai sem o `/preview/<id>/`, porque a Api não confia em `X-Forwarded-Prefix`. A correção é na Api, se algum roteiro precisar ([PLANO-PREVIEW-DA-ATIVIDADE.md](PLANO-PREVIEW-DA-ATIVIDADE.md) §3).
- **Ctrle7Mobile:**
  - comentários no código (ex.: `rButton.tsx`, `ambiente.ts`) citam `PLAN.md`, fase e `docs/.IA/DESIGN.md`, que não existe mais;
  - a `description` do agente `revisor-ctrle7-mobile` ainda fala em "fase".
- **O Node da VPS (22)** diverge do `.nvmrc` do Ctrle7Web (24). Tudo roda, mas está divergente.

## Da migração da documentação do C7 (2026-10-21)

- **A imagem `ctrle7-php85-test:latest` sumiu da VPS** durante a migração, sem evento no Docker. Foi restaurada como
  tag da `ctrle7-php85-test-git:latest` (a mesma, mais o `git`). Se voltar a sumir, vale descobrir o que limpa imagens.
- **O APK da homolog do Mobile** é gerado com `EXPO_PUBLIC_DEMONSTRACAO=true` (`azure-pipelines.yml`), contra as ADRs de
  "login real ligado". Decisão do Jean.
- **As ~137 pendências** de `docs/mapa-docs-c7/pendencias-migracao.md` viram backlog do REIN.
