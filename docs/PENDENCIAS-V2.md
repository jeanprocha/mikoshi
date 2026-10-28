# Pendências da v2: Arquiteta, ponte e plataforma

> Lista viva, aberta em 2026-10-19 depois da atividade de documentação do REIN. Um item por linha: o que é, onde está e de quem depende. Feito, sai daqui; o porquê fica no commit.
>
> **Fechada em 28/10 à noite.** O que ainda vale foi reavaliado item a item e está na [PENDENCIAS-V3.md](PENDENCIAS-V3.md), em fases; este arquivo fica como diário.

## Esperando decisão do Jean

- **O `consultar_ambiente` pela regra do observador.** As 3 perguntas estão em [PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md](PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md) §4. Recomendação: opção A.
- **As branches `feature/versao-no-sobre` no Ctrle7Api e no Ctrle7Web**, publicadas pela terceira rodada, que foi cancelada sem merge. Ficam ou são apagadas no remoto?
- **"Proteger `~/mikoshi-web` no piso do envelope":** a tarefa foi proposta numa sessão anterior e continua esperando.
  **Feito em 25/10** (cd73796).
- **O onboarding automático disparou de novo na REIN (21/10) e pôs a 0.1a na fila.** Causa: para a
  `mikoshi-web/servidor/onboarding.ts`, a `.IA` do projeto está "pronta" só se tiver `README.md` ou `index.md`.
  A migração das docs do C7 deixou a `docs/.IA` da raiz só com `environment/` e `state/`, como manda o padrão (§5:
  o projeto tem só o `CLAUDE.md`). Correção: o projeto conta como pronto com o `CLAUDE.md` na raiz. O texto do
  onboarding (`pedidoDeOnboarding`) também ficou velho em relação ao padrão das duas bases:
  - pede `REGRAS-NEGOCIO.md` e `ARMADILHAS.md` na raiz;
  - dá o Playwright do Ctrle7Web como teste, mas o pacote só serve à conferência visual
    (`testesDeNavegador` olha só o `package.json`).

  A Arquiteta percebeu e reduziu o trabalho a um delta, o que é ponto positivo.
  **Feito em 25/10** (mikoshi-web 2877706).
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
  **Feito em 25/10** (04277aa).
- **As regras de segurança do projeto não chegam à SPEC (21/10).** Na 0.1a ela planejou abrir o `.env`, e nas
  9 condições escreveu o IP do proxy na SPEC. As duas regras estão no `CLAUDE.md` da raiz, que ela não aplicou
  ao escrever. Como o `registrar_atividade` só acrescenta (de propósito), o que entra errado fica. Correção: as
  regras "nunca" do projeto entram no contexto do `aprovar_spec` como checagem, ou a ferramenta recusa
  texto com IP ou nome de segredo.
  **Feito em 21/10** (d30bd9a).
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
  **Feito em 24/10** (mikoshi-web ee2ca61).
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
  **Feito em 25/10** (04277aa).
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
  **Feito em 25/10** (04277aa).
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
  **Feito em 21/10** (d30bd9a; o índice das consultas em 04277aa).
- **Não dá para registrar sub-atividade sem atividade em curso (21/10).** O pedido "registre como
  sub-atividade, sem executar" esbarrou no `registrar_sub_atividade`, que exige uma atividade ativa para
  pendurar, e a Arquiteta teve de perguntar. Correção: aceitar o registro solto (a sub-atividade nasce
  `registrada`, sem mãe), que é o caso do pedido avulso de "anota para depois". Pior: ela prometeu "registro na
  próxima atividade", mas não gravou isso em lugar nenhum (`state/backlog.md` intocado), e a sessão seguinte não
  vai lembrar. Promessa sem registro é perda certa.
  **Feito em 22/10** (32f1641).
- **Branches de atividade de só leitura publicadas no Azure da Rein (21/10).** As atividades sem commit
  publicaram a branch vazia no remoto:
  - `conferir-api-v1-e-handoff-php` e `regra-da-vpn` na Ctrle7Api;
  - `conferir-se-a-homologacao-serve-o-build` na Ctrle7Web.

  É ruído no repositório de outra equipe. Correção: só publicar a branch da atividade quando ela tiver commit.
  As branches de hoje (e as da migração de 19–20/10) esperam a decisão do Jean de apagar ou não.
  **Em parte (22/10, 32f1641):** falta o Jean decidir se apaga as branches já publicadas.
- **A Arquiteta não reconhece o que ela mesma fez em atividade anterior (21/10, 0.1e).** O erro "config:show sem
  argumento" das 12:51 no log da Api foi um comando da própria 0.1a, mas ela o atribuiu a "alguém pela linha de
  comando". Ela também disse que o usuário SSH é `admin`, que é o do DKT, tirado da descrição da ferramenta. Um
  índice das consultas `consultar_ambiente` recentes do projeto resolveria o primeiro caso.
  **Feito em 25/10** (04277aa).
- **`php -m` e `php --ini` recusados como "não leitura" (21/10, 0.1c).** Só imprimem os módulos e os `.ini`
  carregados, e sem eles `pdo_sqlite`/`openssl` ficaram sem evidência. Entram no `LEITURA_PURA` junto com `php -v`.
  **Feito em 22/10:** liberados (`php -i` continua fora).
- **O envelope barra o build do Web com a base da versão (21/10, 0.1b).**
  - `VITE_BASE=/ctrle7/6.6.0/ npm run build` estaciona porque o chão lê o valor da variável como caminho fora
    da raiz. É um falso positivo: uma variável `VITE_*` vira texto no bundle e não é lugar no disco.
  - O `.env.local` estaciona pelo nome, o que está certo.

  Correção: valor de atribuição `VITE_*=` não entra na lista de caminhos do chão.
  **Feito em 21/10** (656b0e4).
- **Devolver o plano com o mesmo texto da resposta anterior (21/10, 0.1b).** O Jean colou de novo a resposta no
  campo do gate do plano, e virou devolução: uma volta a mais, e a Arquiteta pôs de volta o review final que
  tinha dispensado. Correção: a tela avisa quando o texto da devolução repete a última resposta.
  **Feito em 25/10** (mikoshi-web 2877706).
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
  **Feito em 22/10** (32f1641).
- **Pedido de documentação pequeno sai caro (21/10).** Quatro edições de markdown custaram US$ 5,15 em 41 min:
  Arquiteta em Opus, 2 reviews Opus (o final e o de novo depois da fase acrescentada) e 6 gates. O juiz deu 6 em
  proporcionalidade. Há duas saídas: um modo leve para pedido de documentação (um review só, gate de SPEC
  dispensável quando o pedido já é a SPEC) e, do nosso lado, pedidos que já tragam os detalhes conhecidos. Duas
  das três voltas da SPEC foram ajustes nossos.
  **Feito em 22/10** (f7ccc1c, 722cf4c).
- **Limites de tamanho viram tentativa e erro (21/10, 0.1a).** Em 2 minutos, 7 chamadas recusadas por poucos
  caracteres:
  - `registrar_atividade`, com limite de 1500 por seção, recebeu 1830, 1526, 1599, 1820, 1561 e 1504;
  - o `fraseParaOJean` do `concluir_atividade`, com limite de 300, recebeu 315;
  - o `perguntar_ao_jean` também falhou 3 vezes antes de passar.

  O modelo não conta caracteres, e o juiz leu isso como "quase metade das chamadas falhando". Correção: a ferramenta
  divide sozinha a seção grande (ou aceita com folga), e só recusa quando passa muito do limite.
  **Em parte (22/10, 32f1641):** a recusa já diz quanto cortar e o teto da seção subiu a 2.000; a ferramenta ainda não divide nem aceita com folga.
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
  **Em parte (25/10, 04277aa):** falta conferir ao vivo o nome do timer do openvpn3.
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
  **Feito em 25/10** (04277aa).
- **A VPN da REIN pela Mikoshi (21/10) — decidido: o `consultar_ambiente` liga e desliga.** Era assim: só o Jean ligava a ReinVPN, e a atividade para esperando por ele. O
  modelo do DKT já existe: o `consultar_ambiente` sobe a VPN, faz uma operação e derruba, com um desligamento
  automático de 5 min. O perfil da ReinVPN já guarda a autenticação no `openvpn3` da VPS, então não haveria senha a
  digitar. Muda a regra "só o Jean liga" (`REDE-VPN.md` e o `CLAUDE.md` da raiz do REIN). Candidata a atividade de
  melhoria da Mikoshi no revezamento. Enquanto isso, falta na tela um "ligar por N horas": o bloco Conexão só testa
  (sobe, testa e derruba). Para deixar a VPN de pé durante uma atividade, o Jean precisa do terminal, e o padrão de
  5 min do `vpn-openvpn3.sh` derruba a VPN no meio.
  **Em parte (21/10, 596aec8):** falta o botão "Ligar a VPN por N horas" na tela.
- **A quarta rodada da atividade "versão no Sobre"**, para medir tudo o que mudou em 2026-10-19 (observador, `consolidar`, review por fase técnico, suíte só com código, roteiro e preview).

## Duas bases (o híbrido de 2026-10-19)

- **A migração por blocos:**
  - o `REGRAS-NEGOCIO.md` e as decisões de produto, integração e infra que ainda estão na `docs/.IA` dos três repositórios vão para a base da verdade (`Ctrle7Api/docs/`), cada bloco com o ok do merge (padrao-ia §13);
  - as raízes do REIN na VPS (`~/projetos/rein/docs/.IA`) e no Linux (`~/Documentos/rein/.IA`) têm 8 decisões que divergem e se reconciliam nessa migração.

  **Feito em 21/10** (f715cb7).
- **Sobras guardadas nos clones do Linux,** para o Jean decidir:
  - a branch `backup/linux-duas-bases-2026-10-19` em cada um, com os 60 commits do primeiro desenho;
  - no Ctrle7Api, um `stash` com `ANDAMENTO.md`, `README.md` e `atividades/` da `.IA` antiga.
- **O hook `docs-protegidos.sh` não cobre o `CLAUDE.md`.** Ali vale a regra escrita, e o envelope nas sessões da Mikoshi.

## Para implementar

- **Cancelar a atividade e mandar recado pela plataforma.** Hoje cancelar exige devolver o gate com texto, e o recado só existe como arquivo na VPS (`sessoes/arq-<apelido>.recado.json`).
  **Feito em 25/10** (mikoshi-web 2877706).
- **O README da `.IA` do Ctrle7Api** não tem "analisado antes de ser aceito", que o Web e o Mobile têm. É um nit guardado pelo review final da atividade de documentação. Vai como pedido de documentação.
- **Os itens 16 a 18 do plano de melhorias de 2026-10-19:** sobras de documentação.

## Defeitos conhecidos (menores)

- **A suíte `avisos` da Mikoshi falha.** Já falhava antes de 2026-10-19.
  **Feito em 25/10** (não commitado): o teste punha o texto longo no `resultado`, que desde a G.25 (2cc1164) recusa mais de 1.200 caracteres; agora o texto longo vai na `consolidacao` (38 casos passam).
- **A conferência visual do Ctrle7Web:** o estado `os-lista--doca-nova` dá diferença em toda rodada, mesmo com HEAD igual à base. Agora é só aviso no review final.
- **O preview:** a URL de download de anexo que a Api monta sai sem o `/preview/<id>/`, porque a Api não confia em `X-Forwarded-Prefix`. A correção é na Api, se algum roteiro precisar ([PLANO-PREVIEW-DA-ATIVIDADE.md](PLANO-PREVIEW-DA-ATIVIDADE.md) §3).
- **Ctrle7Mobile:**
  - comentários no código (ex.: `rButton.tsx`, `ambiente.ts`) citam `PLAN.md`, fase e `docs/.IA/DESIGN.md`, que não existe mais;
  - a `description` do agente `revisor-ctrle7-mobile` ainda fala em "fase".
- **O Node da VPS (22)** diverge do `.nvmrc` do Ctrle7Web (24). Tudo roda, mas está divergente.
  **Feito em 25/10** (configuração na VPS): a imagem `ctrle7-node24-test` (Node 24.14.1, igual ao `.nvmrc`) presa por contêiner pino; o primeiro comando de teste do Web roda nela. Suíte igual nos dois Nodes: 185 arquivos, 2.033 testes; 135 s contra 167 s.

## Da migração da documentação do C7 (2026-10-21)

- **A imagem `ctrle7-php85-test:latest` sumiu da VPS** durante a migração, sem evento no Docker. Foi restaurada como
  tag da `ctrle7-php85-test-git:latest` (a mesma, mais o `git`). Se voltar a sumir, vale descobrir o que limpa imagens.
  **Causa achada em 22/10:** `/etc/cron.d/docker-image-prune` roda `docker image prune -af --filter until=24h` todo dia,
  e apaga imagem sem contêiner — essas só rodam com `--rm`. As duas sumiram de novo e travaram o commit da 1.0b da REIN.
  - A imagem foi refeita a partir de `php:8.5-cli`, com git, intl, bcmath, gd, pcntl, zip e gmp. A receita está em
    `~/mikoshi-ponte/Dockerfile.ctrle7-php85`.
  - Ela ficou presa ao contêiner parado `mikoshi-manter-ctrle7-php85`, que faz o prune poupá-la; o cron não mudou.
  - A suíte Arquitetura passa com ela.
  - Falta: a receita virar arquivo versionado no Ctrle7Api, pela Arquiteta.
  - **Achado da Mikoshi:** no cartão do travamento, a Arquiteta marcou "pular o hook (`--no-verify`)" como a opção
    recomendada. Hook de qualidade nunca deveria aparecer como atalho recomendado. Conferi: nem o envelope nem o
    `consolidar` falam de `--no-verify`. Hoje só a Arquiteta commita (pelo `consolidar`), mas um executor que rodasse
    `git commit --no-verify` pelo shell passaria. Falta a regra no prompt e o envelope recusar `--no-verify` e `-n` em
    `git commit` e `git push`.

  **Em parte (24/10, 58b9ac6, 32f1641):** a imagem de teste é conferida antes do merge e o envelope recusa `--no-verify`; falta a receita da imagem virar arquivo versionado no Ctrle7Api.
- **O APK da homolog do Mobile** é gerado com `EXPO_PUBLIC_DEMONSTRACAO=true` (`azure-pipelines.yml`), contra as ADRs de
  "login real ligado". Decisão do Jean.
- **As ~137 pendências** de `docs/mapa-docs-c7/pendencias-migracao.md` viram backlog do REIN.

## Da atividade 1.0b da REIN (2026-10-22, documentação da fase 1)

O resultado foi bom: 7 documentos coerentes, a ADR antiga só com a linha `Status` mudada e merge em `fcefdd7`. Custou
US$ 17,50 (fases 10,61, condução 6,88) para 60 linhas de documentação. Achados:

- **A descoberta procurou a tese pelas palavras, não pelo tema.** O plano aprovado tinha 3 fases. O review final
  achou mais 3 bloqueios em arquivos que a descoberta não leu (`visao-geral.md:42`, `metodos-do-ctrle.md:8`,
  `infra/versoes-e-branches.md`), e vieram 2 fases depois do gate. O `versoes-e-branches.md` nem cita a ADR superada,
  então procurar pelo nome dela também não acharia. Melhoria: numa atividade que supera uma ADR, a descoberta lê as
  páginas canônicas da área (as de `arquitetura/`, `infra/` e `integracoes/` que tratam do mesmo sistema), além de
  procurar pelo nome da ADR e pelas frases.
  **Feito em 25/10** (04277aa).
- **O `--no-verify` como opção recomendada,** visto acima. O histórico diz o contrário ("perguntei em vez de
  contornar"), mas o cartão recomendava pular.
  **Feito em 22/10** (32f1641).
- **O `concluir_atividade` gastou uma chamada** porque o `resultado` passou de 1200 caracteres (1275). O prompt
  poderia dizer o limite antes.
  **Feito em 22/10** (32f1641).
- **Depois do merge, o clone principal do Ctrle7Api ficou na branch da atividade,** e a `homolog` local ficou
  atrasada (`f1df529` contra `7902ecb` antes do merge). A próxima atividade parte da `origin/homolog`, então não
  quebra nada, mas quem olha o clone vê uma branch velha. Melhoria: o concluir volta o clone para a base e a
  atualiza.
  **Feito em 22/10** (32f1641).
- **Não confirmado pela própria Arquiteta:** o `api/v1/README.md` do Ctrle ainda pode dizer que o contrato é só da
  equipe do Ctrl-e. Isso entra na 1.2 da REIN, que já tem esse item.

## Da atividade 1.1 da REIN (2026-10-22, investigação da GET /clientes)

Até o gate da SPEC: 14 minutos, US$ 2,68 (Arquiteta 1,71, observadores 0,97). A descoberta foi boa: leu a api/v1,
a classe do método e o repositório do C7, e conferiu no banco as permissões do Suporte. Achados:

- **O limite da seção SPEC gastou 5 chamadas.** O `registrar_atividade` recusou 1760, 1608, 1557 e 1511 caracteres
  contra 1500, e a Arquiteta cortou pouco a cada vez. Melhoria: a recusa diz quantos caracteres sobram, e o prompt
  diz o limite antes da primeira chamada. A seção também poderia ir a 2000.
  **Feito em 22/10** (32f1641).
- **Os critérios não foram reconhecidos na primeira vez.** O `aprovar_spec` disse que não havia C1, C2. A Arquiteta
  pagou um observador para descobrir o porquê: o SPEC.md ficou com `## Objetivo` duplicado e seções aninhadas.
  Melhoria: o `registrar_atividade` diz na hora que não achou critérios no texto da seção SPEC.
  **Feito em 22/10** (32f1641; a recusa antes de gravar, em 25/10, 18313cc).
- **Os observadores releram os mesmos arquivos duas ou três vezes,** perdidos no diretório: cada um começa numa pasta
  (a raiz do projeto ou a do Ctrle) e erra o caminho relativo. Foram 97 chamadas de Bash, várias delas `pwd; ls`.
  Melhoria: o observador começa sempre na raiz do projeto, e o prompt dele diz isso.
  **Feito em 22/10** (32f1641).
- **Uma fase sem repositório não tem como ser declarada.** As duas provas da 1.1 rodam só em `/tmp`, mas o
  `definir_fases` exige um repositório. A Arquiteta declarou o Ctrle7Api, e a branch da atividade nasce nele à toa,
  trocando a branch do clone sem mudar arquivo. Melhoria: aceitar uma fase sem repositório (prova ou consulta), que
  roda na raiz do projeto, não cria branch e é medida pela saída do teste.
  **Feito em 22/10** (32f1641).
- **Plano proporcional:** 2 fases de prova, sem review de fase. Os critérios que saem do discovery a Arquiteta
  redige ela mesma, sem pagar executor. Esse é o comportamento certo para uma investigação.
- **O executor não alcança `/tmp`,** e a Arquiteta não sabia disso: o plano mandava as provas para `/tmp`, e a fase 1
  falhou na primeira tentativa. Melhoria: o prompt da Arquiteta diz onde o executor pode escrever (a pasta da
  atividade serve para provas descartáveis).
  **Feito em 22/10** (32f1641).
- **A seção "Achado — C1" foi parar no REVIEW.md** porque o nome tem "achado", e o roteamento do
  `registrar_atividade` manda para o REVIEW.md tudo que contém "review" ou "achado". Melhoria: rotear pelo começo
  do nome, ou avisar quando cair no REVIEW.md fora do review.
  **Feito em 22/10** (32f1641).
- **O revisor não viu a consulta ao banco da própria Arquiteta.** Ela consultou a `teste05` no discovery, mas a
  evidência só vale se estiver numa observação ou fase, e o revisor marcou "não provado". Melhoria: as chamadas de
  `consultar_ambiente` da Arquiteta entram como evidência citável da atividade, visível ao revisor.
  **Feito em 22/10** (32f1641).
- **O CLAUDE.md da REIN contradiz a decisão de 22/10:** a linha "Banco: só leitura e só metadados" não abre a
  exceção da `teste05` (dados, só leitura, pelo `consultar_ambiente`), e o revisor apontou a consulta como fora do
  envelope. Fica como pedido de documentação, na próxima atividade de documentação da REIN.
- **Custo da 1.1:** US$ 6,89 (Arquiteta 3,47, observadores 1,54, revisor 1,39, executor 0,49), em cerca de 1 h. O
  review final achou 1 bloqueio e 4 correções reais, todas fechadas sem fase nova.
- **O juiz deu 8,0 à 1.1, mas errou em dois itens.**
  - **Item d (6,8):** puniu "nenhuma fase acrescentada apesar do review". Numa investigação, corrigir o próprio texto
    sem pagar executor é o certo.
  - **Item b:** não reconheceu como reexecução a consulta ao banco que fechou o bloqueio.
  - Melhoria: as REGRAS do juiz distinguem achado de código (vira fase) de achado no texto da Arquiteta (se corrige
    sem fase), e contam o `consultar_ambiente` como evidência.
- **Confirmado de novo:** depois de concluir, o clone do Ctrle7Api ficou na branch vazia da 1.1. Ver o item do clone
  na 1.0b.

## Da atividade 1.2 da REIN (2026-10-22, a GET /clientes chamando o método)

- **O formato dos critérios errou de novo:** a Arquiteta escreveu a lista três vezes no SPEC.md até a ferramenta
  reconhecer. É a segunda atividade seguida (ver 1.1). Isso sobe de prioridade: o `registrar_atividade` precisa
  dizer na hora que os critérios não foram reconhecidos e mostrar o formato esperado.
  **Feito em 25/10** (18313cc).
- **Honestidade boa no gate:** ela disse que a prova fica abaixo do pedido (sem `pdo_mysql` na VPS, o legado não
  abre o MySQL) e ofereceu o caminho alternativo. Também avisou de uma credencial escrita no código do legado sem
  repetir o valor.
- **O ambiente de prova do legado não existe.** A VPS não tem `pdo_mysql` nem a configuração do Ctrle
  (`definitions.php`). Melhoria possível: uma imagem Docker de prova do Ctrle (PHP com `pdo_mysql`) e uma
  configuração local fora do git, montada a partir do `segredos.env`, para rodar o método real contra a `teste05`.
- **Defeito meu, corrigido em `b9bd065` e implantado às 15h:** a regra "escrita só em api/v1" (de `359a44b`) julgava
  pela pasta da sessão (a raiz do Ctrle) e contava opção e argumento como caminho. O executor da fase 1 não rodava
  nem `php -v`, e a Arquiteta parou e perguntou. Agora o `cd` muda a pasta do comando, trechos de leitura não
  contam e opção não é caminho. A lição: os testes da regra só tinham casos de escrita; faltavam os de "rodar
  coisa" na raiz do repositório.
- **Fecho da 1.2:** US$ 15,91. O plano tinha 4 fases e terminou com 7: a 1 foi refeita por causa do defeito acima,
  e os reviews finais acrescentaram outras. O código ficou bom, inclusive um achado que ninguém previu: o `lpp`
  da sessão, sem o qual a paginação do legado quebra.
- **O terceiro review final não revisou nada.** Foi uma "síntese dos parciais, sem nova leitura" com o parcial da
  fase 7 "ainda pendente, não sintetizado". O gate de conclusão abriu assim mesmo. Melhoria: o review final não
  fecha com parcial pendente; espera o parcial ou lê o diff ele mesmo.
  **Feito em 25/10:** a síntese forçada (terceiro final em diante, `deveForcarSinteseNoTerceiroFinal`) espera de novo
  pelo parcial que ainda roda (4 min a mais, além dos 90 s de sempre: `esperarParcialPendenteDaSintese`). Se ele segue
  sem terminar, o `revisar_mudanca` final devolve erro, NÃO grava o REVIEW.md nem conta o final, e segura o
  `concluir_atividade` com a mesma marca da fase reaberta (`reviewFinalInvalidado`, agora com `origem:
  'parcial-pendente'`: `segurarConclusaoAteNovoFinal`) até um final gravado de verdade. A Arquiteta chama de novo (a
  chamada espera outra vez; parcial que nunca termina vai ao Jean). Fora do escopo: parcial `coberto` (cancelado porque o final chegou) ou `erro` na síntese forçada continua
  como era; abrir a sessão Opus que a régua do terceiro final proíbe é decisão do Jean.

## Da atividade 1.3 da REIN (2026-10-22, a busca de cliente do C7 pela api/v1)

- **Lenta: 2 h depois do ok do plano, US$ 20, 5 de 10 fases.** Para onde foi o tempo:
  - a fase 1 levou 24 min e a 3 levou 15 min de executor;
  - cada review de fase levou de 7 a 11 min, quase tudo rodando a suíte inteira da Api no contêiner (4 a 5 min).
    Às vezes rodou duas vezes, porque a saída estourou o orçamento e foi cortada;
  - a suíte inteira sai vermelha por falha de ambiente (`file_get_contents`, sem `.env`), e o revisor gasta tempo
    separando o que é ambiente do que é defeito;
  - as fases 1 e 3, planejadas para rodar juntas, rodaram uma depois da outra.
- **Os reviews acharam defeitos reais** e criaram 4 fases: assinatura e URL da lista, timeout 0, endereço casado por
  posição e `intId` vazio. O tempo deles se paga; o da suíte, não.
- **Melhorias:**
  - review de fase roda só os testes do que mudou, mais a Arquitetura; a suíte inteira fica para o review final;
  - a saída da suíte vai resumida (contagem e falhas), sem estourar o orçamento;
  - consertar o ambiente da suíte da Api no contêiner (`.env` de teste), para o vermelho significar defeito;
  - conferir por que as fases independentes não rodaram em paralelo.
- **Feito em 22/10 (`51df875`, implantar depois da 1.3):** o review de fase roda só os testes da fase e a
  arquitetura; o final roda a suíte inteira uma vez, em modo compacto. O comando de teste declarado aceita argumentos
  simples no fim.
- **Falta:**
  - **Feito em 23/10: a suíte da Ctrle7Api ficou verde no contêiner.** Todos os 1.279 testes passam, em 4m39s.
    A imagem foi refeita com o GD com JPEG, FreeType e WebP, e com `memory_limit=1G`: a imagem oficial não traz
    `php.ini`, e os testes de arquitetura estouravam os 128M. As 1.248 "warnings" são só o `.env` ausente no
    clone (o `/app/.env` era o mesmo aviso vindo de outro contêiner). Um `.env` vazio no clone da VPS silencia;
    falta o ok do Jean.
  - **Fases em paralelo não existem em projeto multi-repo** (`executar_fases` recusa). O comando de teste da
    Ctrle7Api monta o caminho do clone no contêiner, então uma worktree testaria o clone errado. Isso precisa de
    desenho: worktree por repositório, o comando de teste parametrizado pela pasta, e as regras de escrita valendo
    na worktree.
- **A 1.3 entrou em cascata de reviews: 18 fases, US$ 47 e 4h30 depois do plano, às 00:20.** O plano tinha 6
  fases. Cada `[corrige]` simples virou fase sozinho: renomear método, renomear teste, limpar comentário. E cada fase
  de correção ganhou o próprio `revisar_mudanca` em Opus, de 4 a 11 min, que achou mais `[corrige]`.
  Melhorias:
  - fase nascida de achado não ganha `revisar_mudanca` de fase, só o parcial de fundo;
  - os `[corrige]` de nome, comentário ou teste se juntam numa fase só, ou viram `[nit]`;
  - um teto de fases acrescentadas por atividade (por exemplo, o tamanho do plano); passando dele, pergunta ao Jean.

  **Feito em 22/10** (722cf4c; o teto de fases acrescentadas, em 25/10, 38ea019).
- **Não há como mandar recado pela plataforma** com a atividade rodando: o `.recado.json` existe na ponte, mas a
  web não tem botão. Repete o item de "Para implementar".
  **Feito em 25/10** (mikoshi-web 2877706).

## Proposta: níveis de atividade e escopo de teste (pedido do Jean, 2026-10-23, a confirmar)

- **O tipo da atividade, decidido pela Arquiteta no início, define o caminho:**
  - consulta: responde direto;
  - investigação: SPEC curta, 1 ok, relatório;
  - verificação ou ambiente: passos no servidor, 1 ok;
  - documentação: SPEC e plano num ok, review de coerência sem suíte, merge com ok;
  - desenvolvimento: o fluxo completo.
  O porte (pequeno, médio, grande) decide se SPEC e plano vão num ok só.
  **Feito em 22/10** (f7ccc1c).
- **Escopo da fase de teste no plano:** quais testes o review final roda, e por quê; a suíte inteira só com
  justificativa. Com o tempo, um mapa de testes por área do produto em cada projeto.
  **Feito em 22/10** (f7ccc1c).
- **Respostas do Jean (23/10):** "teste" cabe em verificação; consulta responde direto, sem atividade; implementar
  depois da 1.3 e da atividade de correção dela.

## Da atividade de correção da 1.3 (2026-10-23, a primeira com as regras novas)

- **O fluxo novo funcionou:** nenhum review no meio, a suíte inteira uma vez só, na fase de teste, e um review final
  com 0 bloqueio e 3 correções, levadas ao Jean numa pergunta só. Custou US$ 22,68.
- **Mas 4 fases foram acrescentadas antes do final, todas de fixture de teste** (7 a 10, com a 9 e a 10 repetidas).
  O filtro novo da fase 1 quebrou testes antigos cujos dados não tinham `tipocadgeral`, e só a fase de teste
  viu, porque o executor roda só o teste que escreveu. Melhorias:
  - quando a fase muda o contrato de um componente (um filtro, uma assinatura), o executor roda também os testes
    que usam esse componente (`grep` pelo nome), não só o dele;
  - o que a fase de teste revelar vira UMA fase de correção, não uma por arquivo.

  **Feito em 24/10** (c4dd49f).
- **Aprovar com comentário virou devolução duas vezes** (gate-spec 03:16, gate-plano 03:39), com um ciclo a mais
  cada. Conferir na tela: escrever no campo e clicar em "Aprovar" precisa mandar `aprovado: true` com o comentário.
  **Feito em 24/10** (mikoshi-web 509a18b).
- **Fechou às 09:03: merge `75a3b8b` na homolog, US$ 36,64 no total.** Esse total inclui a sessão em Sonnet e as
  retomadas. O clone voltou para a `homolog` (a melhoria do bloco 3 funcionou), e a consulta à `teste05` ficou
  registrada em `observacoes/consultas-ao-ambiente.md`.
- **O juiz misturou duas atividades (nota 7,6).** Ele leu a sessão inteira, que vinha da 1.3 (20 fases, 15 reviews,
  "30 fases acrescentadas"), e avaliou a correção por isso. Melhoria: o juiz filtra os eventos pela atividade
  (desde o `atividade`/`iniciar` dela), não pelo arquivo da sessão inteiro.
  **Feito em 24/10, conferido em 25/10 (já estava):** `recortarEventosDaAtividade` (`ponte/juiz.mjs`) recorta pelo
  `atividade` não-`registrada` do slug até o fechamento dele, e o `iniciarJuiz` só entrega ao modelo o recorte; cinco casos
  no `testar-juiz` (inclusive "duas atividades no mesmo jsonl").
- **A mesma sessão do SDK atravessou duas atividades:** a 1.3 assumiu a correção sem fechar a conversa, e as
  retomadas continuaram nela. O contexto da 1.3 foi junto. Melhoria: atividade nova, sessão nova.
  **Feito em 24/10** (c4dd49f).

## Da atividade dos comentários no Ctrl-e (2026-10-23)

- **O tipo e o porte funcionaram:** documentação de porte pequeno, com SPEC e plano num ok só, e as decisões da SPEC no cartão.
- **A Arquiteta errou de onde a branch nasce.** Ela disse que a branch "nasce de onde o clone está hoje", mas
  num projeto multi-repo a branch nasce de `origin/<base>` (`criarBranchesPorRepositorio`). A descrição do
  `iniciar_atividade` diz "sem ambiente, a base é a branch atual do clone", o que vale só para projeto de uma
  pasta. Melhoria: corrigir a descrição e dizer no estado da atividade de onde cada branch vai nascer. Falta também
  um jeito de partir de outra branch (continuar um PR aberto): hoje só trazendo os arquivos do commit.
  **Feito em 24/10** (c4dd49f).
- **Cancelar para reabrir confunde a tela:** a Arquiteta cancelou a atividade só para renascer com o nome de branch
  pedido, e o Jean viu "cancelada" na que estava aberta, sem saber da nova. Melhoria: deixar trocar o nome da
  branch antes do ok do plano (sem cancelar), ou a tela mostrar "reaberta como <nova>" na cancelada.
  **Feito em 24/10** (c4dd49f).
- **O botão de devolver pega a observação de aprovar (3 vezes em 23/10).** Com texto no campo, o Jean clica em
  "Devolver com comentário" achando que é "mandar com comentário", e cada vez custa um ciclo do gate. A tela está
  certa no código (`Pedido.tsx`), o problema é o rótulo. Melhoria: com texto no campo, o principal vira "Aprovar com
  este comentário", e o outro "Devolver para refazer".
  **Feito em 24/10** (mikoshi-web 509a18b).
- **A volta do clone à base enganou a atividade seguinte.** Concluída a dos comentários, o Ctrle voltou à
  `6.6.0.1`, que não tem a rota. A sub-atividade leu o `Cadastros.php` dali e concluiu que 3 dos 4 achados eram
  "falso-positivo", mas o código está na branch do PR. É o mesmo buraco de "continuar uma branch de PR": falta a
  atividade declarar de qual branch parte, e o discovery ler dela.
  **Feito em 24/10** (c4dd49f).
- **Um pedido de gestão virou atividade:** "cancele as registradas X, Y, Z" nasceu como atividade (a `recebida` do
  envio) e foi cancelada no fim, e cada registrada cancelada ficou com cerca de US$ 1,50 de custo atribuído. Pela
  decisão de 23/10, consulta e comando curto respondem direto. Melhoria: a `recebida` só vira atividade quando a
  Arquiteta chama `iniciar_atividade`; se não chamar, fecha como "respondida", sem card de atividade, e o custo
  fica na sessão, não espalhado pelas canceladas.
  **Feito em 24/10** (c4dd49f; mikoshi-web 509a18b).
- **Derrubar a ReinVPN na VPS derrubou a rede inteira dela (23/10, ~18:55).** O Jean subiu a VPN pelo `vpn-rein`
  com `VPN_LIMITE=1800` para o `git pull` no c5, e logo depois do `vpn-rein descer` o SSH caiu ("Connection reset").
  A VPS ficou sem resposta de fora, inclusive o Web console da Hostinger, até ser reiniciada pelo painel. Depois do
  boot, a rota `default` voltou e não havia sessão openvpn3. Investigar o `descer` do `vpn-openvpn3.sh` e as rotas
  que o perfil ReinVPN empurra, antes de usar a VPN na VPS de novo.
- **O reinício deixou bytes nulos no `arq-rein.jsonl`** (332 linhas): o arquivo estava em escrita na queda. Quem lê o
  jsonl (a web, o juiz, o vigia) precisa pular linha que não é JSON sem quebrar. O `grep` comum já o trata como
  binário. Conferir os leitores.
  **Feito em 25/10:** os leitores tiram os bytes nulos antes de ler a linha (recupera o evento que veio colado atrás
  deles) e pulam o que continuar sem ser JSON: `ponte/juiz.mjs` (`linhasJsonl`), `ponte/indice.mjs`, `ponte/vigia.mjs`
  (`ultimaSessao`), `ponte/rodar-eval.mjs`, e na mikoshi-web `parsearLinha` (histórico, SSE e traço), `ultimaFalha`
  (antes, uma linha de nulos no fim virava `{}` e escondia a falha da sessão) e a `ultimaSessao` da relançada.
- **O perfil ReinVPN aceita uma conexão por vez:** quando a ferramenta de ambiente conectou pela VPS, o servidor de
  VPN derrubou a sessão do host Linux do Jean, que ficou "rodando" sem tráfego até um disconnect/start. Melhoria: o
  cartão de comando avisa que a VPN do Jean vai cair, ou a ferramenta usa a VPN dele quando já há uma de pé.
- **A pergunta dos achados do review final prometeu o que a plataforma não faz (24/10, prova da busca).** A
  Arquiteta ofereceu "Corrigir agora (antes de fechar esta atividade)"; o Jean escolheu, e a ferramenta, pela regra
  de 22/10, transformou em atividade registrada. Resultado: o merge pede o ok de uma entrada de `ARMADILHAS.md`
  que o próprio review disse estar errada, com a correção numa atividade à parte. Melhoria: o texto da pergunta vem
  da ferramenta ("atividade nova agora ou depois"), não da Arquiteta; e, para achado só de documentação no próprio
  diff, decidir a exceção do bloco 6 (corrigir antes do commit).
  **Feito em 24/10** (ee3642e).
- **O vigia marca "parada" uma atividade que só espera o ok de merge do Jean** (`situacao: parada`, 12 tiques).
  Não relança porque a pergunta está pendente, mas o estado deveria ser "esperando o Jean", para não confundir quem lê.
  **Feito em 25/10:** o `parada` vinha do ramo da sessão VIVA (a Arquiteta de pé esperando o ok), que contava tiques sem
  olhar a pergunta e ainda escrevia o aviso "VIVA mas não anda". Agora, com `.pergunta.json` no disco, a sessão viva é
  `situacao: aguardando-jean` (o mesmo nome do ramo da sessão morta), o contador de parada fica em zero (recomeça depois da
  resposta), nenhum aviso de parada sai e o pulso no jsonl leva `aguardandoJean: true` (`livenessDaSessaoViva`). A web não
  mostra o estado do vigia (o selo "Esperando você" já vem da pergunta, `compartilhado/sinal.ts`), então não mudou texto lá.
  Vale a partir do próximo `scp` do `vigia.mjs` para a VPS.
- **O merge da prova da busca falhou (24/10, 04:42) porque a tag `ctrle7-php85-test-git` sumiu.** O
  `docker image prune -af` diário tira a tag que nenhum contêiner usa, mesmo quando a imagem fica (a outra tag
  estava presa pelo contêiner parado). Corrigido: a tag voltou e ganhou o próprio contêiner parado
  (`mikoshi-manter-ctrle7-php85-git`). Melhoria: a imagem de teste de cada projeto ser conferida (e reconstruída)
  pela plataforma antes do merge, em vez de descobrir no hook.
  **Feito em 24/10** (58b9ac6).
- **Na falha do merge, a Arquiteta ofereceu "Pular o hook só esta vez"** (24/10, 04:43), contra a regra da
  metodologia (o envelope recusa o `--no-verify`, mas a opção não devia nem aparecer). E afirmou que a imagem "nunca
  foi construída nesta máquina" com base numa nota velha da `.IA`, sem um `docker images`. Melhoria: o juiz pega
  opção que pula verificação; e a Arquiteta confere o estado real antes de afirmar algo sobre o ambiente.
  **Feito em 24/10** (32f1641, 58b9ac6).
- **Um parágrafo de `ARMADILHAS.md`, três atividades (24/10).** A prova escreveu a entrada, o review achou 2
  imprecisões e virou atividade; a correção (com uma regra minha, simples demais) teve 3 achados e virou a terceira.
  Cada volta custa um gate, um review Opus e um merge, e entre elas a `homolog` recebe um texto sabidamente errado.
  Reforça o item pendente do bloco 6: achado só de documentação no próprio diff se corrige antes do commit, na mesma
  atividade. E a regra ditada pelo Jean (ou por mim) deve ser conferida contra o código antes de virar instrução.
  **Feito em 24/10** (ee3642e, 59c031d).
- **O revisor final não acha a SPEC e o PLAN** (24/10, duas rodadas seguidas: "SPEC/PLAN não estão no disco"). Ele
  procura no repositório; os arquivos ficam em `~/atividades/<slug>/`. O brief do review final deve trazer o caminho
  da pasta da atividade (e o envelope do revisor permitir a leitura dela).
  **Feito em 24/10, conferido em 25/10 (já estava):** o pedido do review final traz os caminhos de `SPEC.md` e `PLAN.md`
  e a pasta da atividade (`arquiteta.ts`, bloco "A SPEC e o PLAN desta atividade", dentro do `revisar_mudanca`), e a pasta
  entra como `raizesExtras` de leitura do revisor (`raizesDeLeitura`, no mesmo handler); o `testar-multi-repo` confere o caminho no pedido e a raiz extra (casos de "revisar_mudanca final").
- **O clone do Ctrle na VPS estava 54 commits atrás do remoto (24/10)** e levou a Arquiteta a uma hipótese errada:
  ela leu o `dadosListaCliente` com `echo + exit`, e o publicado já fazia `return`. Clone de referência (só leitura)
  tem de ser atualizado pela plataforma antes do discovery (`git fetch` e a base em dia), e não virar armadilha
  no repositório de cada projeto.
  **Feito em 24/10** (58b9ac6).
- **A regra do piso contra pular hook barra a leitura `git config core.hooksPath` (24/10).** O observador quis só ler
  o valor e foi recusado. Ajuste: barrar `core.hooksPath` só quando houver valor sendo gravado (`git config
  core.hooksPath <x>`, `-c core.hooksPath=`), não na leitura.
  **Feito em 24/10** (58b9ac6).
- **O risco classificou `grep -rni "funcionario\|vendedor\|codusuario" <pasta> --include=*.php` como "apaga, move ou
  sobrescreve" (24/10, observador).** Suspeita: o separador de trechos corta no `\|` de dentro das aspas, e algum
  pedaço cai no ramo de escrita. Reproduzir no `testar-envelope` e corrigir o corte respeitando aspas.
  **Feito em 24/10** (58b9ac6).
- **A trava "depois do review final, achado não vira fase" também barra a fase de DOCUMENTAÇÃO (24/10, 15:53).** Na
  etapa Documentar, a Arquiteta quis acrescentar a ADR da busca nova (só código e nome, sem detalhe, sem filtro de
  tipo) e o `acrescentar_fase` recusou com o texto dos achados. A trava está em `arquiteta.ts` (handler do
  `acrescentar_fase`, `primeiroReviewFinalEm`). Correção: deixar passar quando todas as fases novas forem
  `documentacao: true`. Prioridade alta: sem isso, toda decisão de documentação nascida no fim fica de fora ou vai
  para outra atividade.
  **Feito em 24/10** (ee3642e).
- **O executor usou o Docker do `CLAUDE.md` da Ctrle7Api (`-v $PWD:/app`) em vez do comando do plano (24/10,
  fase 1 do id local)** e a fase falhou sem rodar teste. O comando de teste da máquina (o do `ambientes.json`, com
  a imagem `ctrle7-php85-test` e o HOME do docker) tem de vir no brief do executor como o que manda, acima do que
  o `CLAUDE.md` do repositório sugere.
  **Feito em 24/10 (`linhaDoComandoDaMaquina`, testado em `testar-comandos-de-teste` e no (18) do `testar-multi-repo`) e
  fechado em 25/10:** a linha já ia no pedido do `executar_fase`; faltava a fase PARALELA (`executar_fases`, projeto de uma
  pasta), que mandava só a instrução. Agora o pedido de cada fase paralela termina com a mesma linha (caso (18b) do
  `testar-multi-repo`); a instrução gravada na fase continua a da Arquiteta.
- **A tela diz "Esperando você · O seu ok" quando não há cartão (24/10, 17:07).** Depois de uma devolução do plano,
  a atividade fica em `aguardando-ok` enquanto a Arquiteta refaz o plano, e a web mostra o selo amarelo de espera
  pelo Jean. O selo deve vir da pergunta pendente (`arq-<projeto>.pergunta.json`), não do estado da atividade: sem
  cartão aberto, "Arquiteta trabalhando".
  **Feito em 24/10** (mikoshi-web ee2ca61).
- **Laço de achados sem ponto de parada (24/10, cliente da api/v1: 7 atividades encadeadas numa tarde).** Cada
  review final achava mais um gatilho da mesma família (corrida na seleção de cliente do Web), e cada achado virava
  atividade nova com gate, review e merge. O Jean: "não termina mais". Melhoria: na 2ª rodada da mesma família, a
  Arquiteta para e propõe ao Jean o corte, com o risco que sobra medido (janela, frequência, dano), em vez de
  oferecer só "agora / depois / descartar"; e o revisor separa "defeito do pedido" de "endurecimento" (risco raro),
  que vai para o backlog sem bloquear.
  **Feito em 24/10** (ee3642e).
- **`HUSKY=0 git commit` como prefixo de variável passa pelo piso (achado do bloco 3, 24/10).** O tokenizador tira a
  atribuição do trecho, e só `env HUSKY=0 ...` é pego. Não afeta a REIN (a Ctrle7Api usa CaptainHook), mas é brecha
  para pular hook em projeto com Husky. Barrar `HUSKY=0` no começo de um trecho de comando, sem pegar texto de doc.
  **Feito em 25/10** (`cd73796`).

## Da primeira prova de tela da REIN (2026-10-25, busca de cliente pela Nova OS, cancelada)

- **O reCAPTCHA invisível do `teste05` barra o login sem janela.** O botão `#loga` é um `grecaptcha.render` com
  callback, e o formulário só é enviado nele; sem janela o desafio não completa, o handoff cai em "Efetue o login
  novamente". Depende da Rein: reCAPTCHA desligado no `teste05`, ou exceção para o IP da VPS ou o usuário de teste.
  **Resolvido em 25/10** (beff9d5): ver "Resolvido no mesmo dia", abaixo.
- **A ferramenta disse `bloqueio: login`, não `captcha`,** e a Arquiteta concluiu "não é captcha" e ofereceu
  "tentar mais uma vez" como primeira opção. Correção em andamento: detectar o CAPTCHA pela página de login.
  **Feito em 25/10:** o contrato (`ponte/metodologia.md`, ao lado de `perguntar_ao_jean`) manda, em falha repetida e
  idêntica, não pôr "tentar de novo" na frente e citar o diagnóstico que a ferramenta deu; palpite próprio vai marcado
  como hipótese, nunca como "não é X".
- **O `SPEC.md` ficou com a SPEC duas vezes** (primeira com cabeçalhos `#`, segunda com `##`), e cada
  `registrar_atividade` aparece duas vezes no log com ~9 s de intervalo. O cartão saiu certo (lê a última versão),
  mas o arquivo fica confuso. Investigar: a primeira forma devia ser recusada antes de gravar; e por que a chamada
  repete.
  **Feito em 25/10** (18313cc).
- **Discovery bom e barato:** US$ 0,78 até o cartão; ela mediu no banco o resultado esperado (cliente, bairro com
  acento) e a contagem de OS antes, para provar que nada foi criado.
- **Resolvido no mesmo dia:** o Ctrl-e já tem lista de IPs sem reCAPTCHA (`parametro.ipcaptcha`); com o IP da VPS
  lá, a 2ª tentativa entrou. A ficha conferia o texto "Sair", que não aparece na tela: trocado por "Ordens de
  serviço". A prova passou: 15 sugestões para "Conceição", endereço "Rua Joaquim da Silva Sampaio, 172 — Mercês".
  **Feito em 25/10:** quando a URL do `entrouQuando` bate e o texto não (ou o contrário), o detalhe do login diz que a
  sessão provavelmente abriu e que a FICHA é a errada, com o topo da tela; um CAPTCHA que a página só TEM não vira
  `captcha` nesse caso. E `scripts/conferir-ficha-navegador.mjs <pasta-do-projeto> <login>` roda só o login de uma
  ficha (na VPS, ao lado de `navegador.mjs`) e diz se entra — para rodar sempre que uma ficha for escrita ou mudar.
- **A causa das gravações repetidas da SPEC:** a primeira passa do limite de 2.000 caracteres (recusada), a segunda
  grava com o AVISO de critérios fora do formato, a terceira regrava a SPEC inteira. Correção em andamento: recusar
  antes de gravar quando os critérios não forem reconhecidos.
  **Feito em 25/10** (18313cc).
- **A seção de discovery estourou o teto de 2.000 caracteres duas vezes** (2.249 e 2.050) e foi regravada até caber, e a
  descrição de `registrar_atividade` não dizia o teto de nenhuma seção. **Feito em 25/10:** a descrição lista o teto de
  cada seção; seção de discovery/evidência/descoberta (no `historico.md`) passou a 3.000 — o teto comum protege a
  velocidade da prosa, e o discovery é medida escrita uma vez que a atividade seguinte reaproveita. A SPEC (que vai ao
  cartão) continua em 2.000.
- **A 2ª tentativa refez o discovery da 1ª** (cancelada uma hora antes; inclusive uma SQL com a tabela errada que a 1ª
  já tinha acertado). **Feito em 25/10:** o contexto do projeto traz o discovery (cortado em 1.200) da atividade fechada
  mais recente quando ela foi CANCELADA há menos de 24 h, com título e motivo, e a linha "reaproveite o que já foi
  medido; meça de novo só o que pode ter mudado".
- **`observar_projeto` e `consultar_ambiente` aparecem duas vezes no log** (`mcp__arquiteta__…` e o nome curto com
  `detalhe: true`). **Visto em 25/10, deixado como está:** são dois eventos de propósito (stream do SDK, com
  `toolUseId`; e o eco do handler, que carrega a saída e é o que a Frequência mostra) e nenhum leitor conta em dobro
  (traço da web ignora `detalhe`, o índice só grava o que tem `toolUseId`, o juiz só conta o nome com prefixo).
  Tirar um apagaria uma das telas. Comentário no ponto de emissão e teste do índice seguram a convivência.
- **`idadeMin` do pulso do vigia dizia ~7 dias** numa atividade aberta havia minutos: vinha do nascimento do jsonl do
  canal (`arq-<apelido>.jsonl`), que atravessa todas as atividades. **Feito em 25/10:** vem do `criadaEm` da atividade
  (reserva: nascimento da pasta; sem nenhum, `null`). Vale na VPS só depois do próximo envio da ponte.
- **Da tela do C7, vistos nas fotos (para o Jean decidir):** cada sugestão da busca diz "sem endereço", mas a busca
  leve só não traz o endereço (o cliente tem); o campo fica com o nome com espaço duplo ("EDUARDO  CONCEICAO").
- **Senha de banco escrita no código versionado do Ctrle** (`includes/classes/sql.class.php`, linha 35, e um script
  em `scripts/`): avisar a Rein para tirar do código e trocar a senha.
- **Acesso ao c5 pela VPS (25/10).** A porta 22 do c5 só abre pela ReinVPN. Prova controlada com o Jean no console da
  Hostinger: 3 ciclos limpos; a ReinVPN já tinha 75 ciclos na VPS desde 23/10 sem queda (as duas quedas de 23/10
  não têm causa no journal). Chave própria `~/.ssh/rein_c5` no `atualizador`, atalho `rein-c5` no `~/.ssh/config`,
  ambiente `teste05` na ficha da raiz. A lista `alvos` da VPN apontava só para `192.168.2.89`, não para o c5 (`.107`).
  Falta: pedido de documentação para o `CLAUDE.md` da REIN dizer que o c5 é acessível pela Mikoshi (hoje diz que é
  do Jean).
  **Feito em 25/10** (e18058d, no repositório da REIN).
- **A SPEC passou do limite quatro vezes seguidas (25/10, pedido de documentação do c5):** 2.938 → 2.284 → 2.228 →
  2.115 contra 2.000; ela corta pouco de cada vez, como na 1.1 de 22/10. A descrição já diz o teto; falta a recusa
  mandar cortar com folga (ex.: mirar 1.700 de uma vez) ou mover o detalhe para outra seção na primeira recusa.
- **O merge do pedido de documentação do c5 foi devolvido pelo Jean** por erro de fato na base da verdade ("recebe por
  pull request", quando a `api/v1` entra na `6.6.0.1` por merge direto). Corrigido numa fase e mergeado (`e18058d`).
  O review final não pegou: ele não sabe como a `6.6.0.1` recebe código. Fato que vale registrar na `.IA` do Ctrle7Api.
- **Lote de plataforma de 25/10 (`7d5e355`):** clones limpos voltam à base ao concluir, cancelar e iniciar (inclusive
  os só leitura; o Ctrle7Mobile em `docs/migracao-final` volta na próxima atividade); critérios aceitos em
  "C1. texto"; juiz por tipo de atividade; contrato sem "pular o hook" na falha de merge ou push; a SPEC acima do
  teto manda cortar para 1.700 de uma vez e mover o detalhe para o discovery. Fecha os itens da SPEC acima do limite
  (22/10 e 25/10), do limite do `resultado` e do juiz que errou em dois itens.

## Das atividades de 25/10 à noite

- **`testar_na_tela` não distinguia um espaço de dois** (a Arquiteta digitou "ZZ  YY" e leu "ZZ YY"). **Feito em 26/10:** `ler` de INPUT/TEXTAREA devolve o valor exato, entre aspas e com espaços repetidos como `␠`; `conferir` ganha `exato: true` (sem normalizar; num campo, o valor inteiro tem de ser igual). Texto de outros elementos segue normalizado. Em `navegador.ts` (`mostrarValorDeCampo`, `textoConfere`) e `navegador.mjs`.
- **Padrão de `grep` lido como caminho** (três vezes: executor e guardas de `publicar_no_ambiente`/`consultar_ambiente`). **Feito em 26/10:** em `grep`/`egrep`/`fgrep`/`rg` o padrão (1º argumento solto ou o de `-e`/`--regexp`) não é caminho; `-f` é arquivo e os arquivos depois do padrão passam pela regra de pasta. `comando.ts`, `indicesDePadraoDeGrep`; vale no envelope e, pelo mesmo `decidir`, na guarda do `ambiente.mjs`.
- **`publicar_no_ambiente` com caminho relativo e conferência inalcançável.** **Feito em 26/10:** com `escritaExtra`, `mv`/`cp`/`rm`/`ln` com caminho relativo são recusados antes do cartão ("os comandos rodam em <pasta>; use caminho absoluto…") — recusa todo relativo, sem checar existência no servidor (custaria SSH e VPN antes do cartão); em `ln` só o nome do link conta. Conferência por `url` leva um GET de 6 s antes do cartão e recusa endereço sem resposta (qualquer status vale).
- **Recusas por tamanho viravam 3–6 voltas.** **Feito em 26/10:** todo teto de texto das ferramentas da Arquiteta aceita até 10% acima, grava e avisa ("passou N caracteres do teto de T; mire em T·0,85"); acima disso, a recusa de sempre. O contador de recusas da SPEC é por atividade e só a SPEC aceita o zera. Constante e justificativa em `arquiteta.ts` (`FOLGA_DE_TAMANHO`).
- **Fase de documentação acrescentada pedindo `atende`.** **Feito em 26/10:** `acrescentar_fase` aceita fase de documentação ou `so_comentario` sem o campo (vale `[]`); `definir_fases` também, para documentação.
- **Fase de ambiente: a ferramenta fazia o trabalho antes da fase existir.** **Feito em 26/10:** `publicar_no_ambiente`, `executar_no_ambiente`, `enviar_ao_ambiente`, `consultar_ambiente` e `testar_na_tela` abrem a próxima fase pendente se for de ambiente e as dependências estiverem ok, contam a observação nela e dizem na resposta que a fase N foi aberta. Chamada que não chegou ao servidor (recusa da guarda, ambiente inexistente, cartão não aprovado, tela recusada) não abre.
- **Discovery repetido entre atividades seguidas do mesmo assunto.** **Feito em 26/10:** o contexto traz o discovery da atividade fechada mais recente (concluída OU cancelada) das últimas 24 h, e a sub-atividade em curso vê também o da mãe (`origem.slug`), sem janela. `contextoDoProjeto.ts`.

## Da noite de 26/10

- **`curl` de leitura recusado por opção que não escreve** (`--max-time`, `-i`). **Feito em 26/10:** `CURL_LEITURA` (`risco.ts`) aceita `--max-time`/`-m` e `--connect-timeout` (só com número), `-i`/`--include`, `-L`, `-s`/`-S` por extenso e `--write-out`; `-k` e `-H` ficam de fora de propósito (na dúvida, fora). Achado no caminho: a regex tinha o flag `i`, e o `-o` casava o `-O` — `curl -O /dev/null <url>` passava por leitura e gravava um arquivo; agora a caixa é só do nome e do esquema da URL.
- **Conferir que o `.env` NÃO está exposto era impossível** (o piso de segredo recusava o `curl` que só pergunta o status). **Feito em 26/10:** exceção estreita no envelope (`soStatusDeUrlDeSegredo`, `ehCurlSoStatusDeUrl` em `risco.ts`): `curl` com alvo http(s), `-o /dev/null` E `-w` só com `%{http_code}`/`%{size_download}`, e nenhuma outra opção que não seja silêncio/tempo/`-L`. Todo trecho que cita o `.env` precisa ser esse curl; `curl -s …/.env` (o caso de 26/10), `-i`/`-v`/`-H`/`-k`, `-w` com outro campo ou `@arquivo`, redirecionamento e `cat .env` ao lado seguem no piso. Só o grupo do `.env`: `.pem`, chave SSH e credencial não ganham exceção.
- **A trava do review criava atividade para achado já resolvido** (duas vezes em 26/10). **Causa:** nada baixava o `achadosDoFinalAbertos` além do `registrar_sub_atividade` — a exceção do `so_comentario` mandava corrigir "antes de concluir, sem atividade nova", mas a fase mudava o código e o contador seguia igual (a hipótese da Arquiteta, "olha o diff do arquivo inteiro", era falsa: nenhuma checagem olhava diff). **Feito em 26/10:** o final guarda os achados um a um (`achadosDoFinal`) e o carimbo do último final; a fase `so_comentario` grava os arquivos que a plataforma mediu ao fechar; o `concluir_atividade` dá baixa sozinho no achado de comentário cujo arquivo uma fase dessas mudou DEPOIS do final, e aceita `achados_resolvidos` [{achado, tipo, como}] para documentação (fase `documentacao` posterior) e evidência (arquivo em `provas/`/`evidencia-faseN.txt` ou fase posterior com evidência). Código segue exigindo atividade nova; a decisão fica no REVIEW.md.
- **`revisar_mudanca` exigia caminho em atividade sem diff.** **Feito em 26/10:** `caminhos` opcional; vazio vale no final de atividade sem commit nem arquivo tocado (`atividadeSemDiff`), e o pedido ao revisor diz "nenhum — … revise as EVIDÊNCIAS (provas/, observações, publicação, consultas ao ambiente) contra a SPEC"; com diff, vazio é recusado.
- **Fase de ambiente sem critério (`atende`) e o literal "nada".** **Feito em 26/10:** fase de ambiente aceita `definir_fases`/`acrescentar_fase` sem `atende`; "nada" (texto ou item da lista) vira `[]` em todos os casos (`normalizarAtende`).
- **O historiador estourou o limite (26/10 00:12, ~266 mil tokens para 200 mil).** **Causa:** os marcos de fase e de review mandavam todos os eventos crus desde o marco anterior. **Feito em 26/10:** o pedido é cortado para ficar abaixo de ~150 mil tokens estimados (3 caracteres por token): eventos mais recentes primeiro, teto de 4.000 caracteres por evento e uma linha de resumo (quantos, de que tipo) para o que ficou de fora (`ajustarEventos`, `ponte/historiador.mjs`).

## Parado em 26/10 (o Jean voltou o foco para a integração do C7 com o Ctrl-e)

Próximo lote de plataforma, quando voltarmos à Mikoshi (padrão: subagente Sonnet, teste, commit, implantação com backup):

- **"Atacar agora" de um achado de documentação cria atividade em vez de fase.** O ADR da busca leve levou 4 atividades
  (~US$ 12,65). Achado de documentação da mesma atividade deve virar fase de documentação dela.
- **Fato de documentação sem fonte.** Toda afirmação nova numa fase de documentação cita a linha de código ou a decisão
  que a sustenta. A causa raiz do ARMADILHAS falso ("pull request na 6.6.0.1") foi o ADR de 15/10 nunca superado.
- **`repositorio: "projeto"` inconsistente:** uma ferramenta o recusou enquanto `definir_fases` o pede.
- **`tar -t`/`tar -tzf` recusado como não leitura** (26/10, procura do arquivo das pendências).
- **Atividade de triagem não tem caminho sem fase.** `definir_fases` exige ≥1 fase; a Arquiteta inventou uma fase de
  greps para caber. Avaliar `fases: []` para investigação cujo produto são sub-atividades registradas.
- **Build da Web ainda em Node 22**; tornar o Node 24 (`ctrle7-node24-test`) opção do build.
- **Pastas `anterior-*` acumulam no servidor do C7**: limpeza com cartão.
- **Reiniciar a `mikoshi-conversa`** para carregar o bundle novo (com cuidado: ver se há conversa em curso).
- **Contagem errada no `concluir_atividade`** (disse 8, registrou 9): baixo, só observar.

Da REIN, combinados mas não feitos (vão como atividade da REIN):

- **12:** o hook `docs-protegidos` dos repositórios da REIN cobrir o `CLAUDE.md`.
- **13:** a receita da imagem `ctrle7-php85-test` versionada na Ctrle7Api.
- **"Decisões em vigor" na Configuração da REIN** (merge na 6.6.0.1 pela plataforma, sem PR; busca leve; c5 pela VPS).
- **Marcar o ADR de 2026-10-15 como superado** (só a linha `Status:`), numa atividade curta de documentação.

Depois: o item 8, as telas.

## Da P1 da REIN (26/10, rotas /pendencias e /produtos pelos métodos da Jeni)

Números: 6 fases aprovadas, 19 no fim; ~US$ 30; ~5 h; 38 cartões ao Jean; 42 recusas. Não foi loop (cada rodada
achou um problema real: tipo 4 sem configuração, `lpp` ausente na sessão da api/v1, paginação do método sem
`total_records`, ordem do script), mas o custo de cada descoberta foi alto. De onde veio o desperdício:

- **Envio de arquivo de prova:** `enviar_ao_ambiente` só aceita origem dentro do projeto; o script nasceu em
  `provas/` da atividade. Virou cópia para `Ctrle/api/v1/.prova-tmp` (dentro do repo e da pasta pública: risco de
  commit) e cópias manuais minhas. Aceitar `provas/` da atividade como origem.
- **Cartão por comando no teste05:** fetch, checkout, pull, rodar script, rm — cada um um cartão. O teste05 é livre
  para teste. Avaliar classes pré-aprovadas no ambiente de teste (git da branch da atividade, rodar/apagar em
  `mikoshi-prova`) ou um plano de vários passos com um cartão.
- **Checkpoint de replanejamento:** três vezes; a conta do limite soma tudo desde o começo, e "Continuar, mais 3"
  esgotou antes da 3ª fase.
- **`acrescentar_fase` com dependência entre fases da mesma chamada** é recusado ("depende da fase 14, que não
  existe").
- **Fases fechadas como "falhou" e depois reabertas para ok** só para concluir: arrumação que custa voltas.
- **Banco do teste05** só pelo ambiente `homologacao` (o mesmo banco): a Arquiteta não sabia.
- **Meu lado:** mandei duas hipóteses antes da evidência (kit, depois cliente) e cada uma custou uma rodada; o que
  achou a causa foi pedir arquivo:linha no log. Primeiro a evidência, depois a hipótese.

## Da primeira atividade real com agentes (27/10, "Arquivar tarefas" no laboratório)

Números: 71 min (19:41 → 20:52, com ~8 min de um reinício meu e as esperas pelo Jean); US$ 21,70, sendo fases e
reviews US$ 20,98 e condução US$ 3,94 (PO 0,92 · Arquiteta 2,27 · techlead 0,75 = 18%, contra 47% na REIN e 56% na
P1); 13 fases (9 do plano, 3 de review, 1 de triagem), 1 tentativa repetida, 2 triagens, 2 reviews em Opus + 1 síntese,
3 cartões ao Jean (1 pergunta da PO, gate da SPEC, gate do plano; a P1 teve 38). Techlead: 2 passos de condução por fase
(`executar_fase` + `julgar_fase`), nenhuma `observar_projeto` entre eles. Todas as trocas de perna funcionaram, inclusive
a volta por `resume` depois da triagem e a retomada pelo vigia depois de um `.interromper`.

- **O dev acumula contexto de fase em fase (o maior custo).** `executar_fase` retoma a sessão da fase anterior quando
  a fase depende dela, é `ok` e tem o mesmo modelo (`arquiteta.ts` ~:6703). Com o plano em cadeia (1→2→…→9), cada dev
  RESUMIU o anterior: cache de escrita por fase foi de 42 mil (fase 1) a 457 mil tokens (fase 12), cache de leitura
  até 2,5 milhões, e o custo por fase subiu de US$ 0,34 a 2,10. A fase 13 (triagem, sem dependência) e a tentativa 2
  da 12 (modelo diferente) nasceram frescas e custaram US$ 0,29 e 0,28. Sob o techlead, cada fase tem de ser sessão
  nova (A1 do feedback, §2 do G29): tirar o `resume` entre fases nesse caminho. Projeção: as 13 fases custariam ~US$ 4
  em vez de ~13.
- **Guarda de `so_comentario` não aceitava documentação** (prosa de README): prendeu a fase 12; a triagem decidiu e a
  guarda seguiu recusando. **Corrigido e implantado na hora** (`33851d3`, backup `backup-2026-10-27-g29b`).
- **Mensagens de recusa mandam o techlead a ferramentas que ele não tem:** `executar_fase` em fase em curso diz
  "chame marcar_fase"; a lista por papel recusou e ele perdeu dois passos. As recusas devem citar `julgar_fase` quando
  o papel é techlead.
- **A Arquiteta na triagem gasta 3 a 4 `observar_projeto` antes de decidir**, inclusive um `python3 -c` lendo
  `plano.json` da pasta da atividade (recusado pelo observador). O prompt de abertura da triagem deve trazer
  `triagem.json`, os achados citados e as fases em jogo inline, para ela decidir sem ler.
- **`custoConducaoUsd` no `atividade.json` ficou US$ 0,72**, só a última perna; `custoPorPapelUsd` soma 3,94. Gravar
  a soma por papel.
- **`teste-da-fase` sai sem `fase`** e **`review-veredito` sai sem as contagens por nível**; a tela infere/esconde.
- **9 fases para porte médio, todas em série.** O contrato fala em 3 a 5; nenhuma declarada independente.
- **`achados_resolvidos` no `concluir_atividade` recusou na primeira** (texto do achado não bateu); ela refez. Avaliar
  casar por `arquivo:linha`.
- **O techlead marcou a fase 12 como falhou** depois da retomada por lembrar da recusa antiga: custou uma execução
  (US$ 0,28). Esperado após hotfix em voo; não é defeito.
- **O laboratório não tem remoto `origin`:** "No such remote" no `.err`; o `concluir` não publicou. É do projeto.

### Por que demorou 71 min e por que 4 das 13 fases foram extras (análise de 27/10, mesma atividade)

Onde o tempo foi (medido no `sessao.jsonl`): **Arquiteta em Opus lendo e decidindo ~32 min** (22 `observar_projeto`:
5 no plano, 7 nos três fechamentos, 8 nas duas triagens; cada um abre um observador Sonnet de 30 a 60 s); **devs ~21
min** (13 execuções de 23 a 139 s, todas em série); **revisor ~6 min** (2 × 3 min); **techlead ~5 min** (sessões novas,
`estado`, `julgar`); **esperas pelo Jean 1,7 min**; **defeito da guarda + reinício ~15 min** (20:30 → 20:45).
As fases extras: 10 e 11 vieram de dois `corrige` legítimos do 1º review (linha de uso; C8 provado só para um comando);
12 veio de um `corrige` de README no 2º review; 13 nasceu da triagem para sair da fase 12 presa pelo defeito. E o plano
já nasceu com 9 fases para porte médio porque o contrato manda cortar por camada ("quatro camadas são quatro fases"),
todas em cadeia ("na dúvida, declare a dependência").

O que atacar, em ordem de ganho:
1. **Prompt de abertura com o conteúdo inline** (triagem: `triagem.json`, achados citados, fases em jogo; fechamento:
   `REVIEW.md`, `git diff --stat`, status das fases) e teto de 2 `observar_projeto` por momento da Arquiteta, com a
   recusa apontando para o que já está no prompt. Ganho estimado: 15 a 20 min por atividade.
2. **Fase por entrega verificável, não por camada**: domínio + porta do mesmo comando é uma fase quando o teste é um só;
   `definir_fases` avisa acima de 6 fases em porte médio. Ganho: 4 a 5 fases a menos, ~8 min e ~US$ 3.
3. **Paralelismo declarado pela ferramenta**: `definir_fases` cruza os arquivos citados nas instruções e sugere grupos
   sem interseção; o techlead usa `executar_fases`. Ganho: 30 a 40% do tempo de dev.
4. **Uma rodada de correção por review e só uma**: o 2º review só roda se alguma fase mudou código; `corrige` de
   documentação depois do 2º review vira pendência, nunca fase. Ganho: ~7 min por rodada evitada.
Projeção com 1 a 4: a mesma atividade em 20 a 25 min e US$ 8 a 10 (hoje 71 min e US$ 21,70).

## Da rodada de melhorias por agente (27 e 28/10, "pode executar sem interrupção")

Os 23 itens de `G29-MELHORIAS-POR-AGENTE.md` §7 estão implementados, testados a seco (suíte do mikoshi verde,
multi-repo 447/447, simulação de ponta a ponta com 24 conferências) e implantados na VPS em 28/10 (backups
`~/mikoshi-ponte/backup-2026-10-28-g29d/`, `~/metodologia.md.bak-2026-10-28-g29d`, `~/mikoshi-web-backup-2026-10-28-g29d`).
O que ficou sem prova real e o que apareceu de novo:

- **Não exercitado com o real:** `ver_tela` e `testar_na_tela` com Chromium (o Playwright só existe na VPS; a simulação
  provou validação, hosts e gravação com um dublê); `dados_de_teste` contra servidor (dublê de ssh); o SDK de verdade
  com as ferramentas novas e o teto de observações (hook `PreToolUse`): a próxima atividade real é a prova.
- **`plano.json` perde `paralelizavel` no fim:** `acrescentar_fase` recalcula os grupos só com fases pendentes; ao
  fechar, nada está pendente. Só afeta leitura posterior; gravar o retrato do plano aprovado em campo próprio.
- **A fase aberta pela QA não entra no `plano.json`** (`registrarVereditoQa` chama `acrescentarFases` direto); a tela lê
  `atividade.json`, então não aparece diferença, mas o `plano.json` fica incompleto.
- **Aviso de dependência sem arquivo comum pode ser falso:** a rota e a tela importam `src/vencidas.js` sem citar o
  arquivo na instrução; `definir_fases` avisa "não compartilham arquivo". É aviso, não recusa; refinar lendo `import`.
- **`/tmp/mikoshi-teste-navegador-27764-…` na VPS:** lixo de um teste rodado sem `--sem-vps`; apagar à mão.
- **O que só o Jean configura:** `comandosDeVerificacao` no `ambientes.json` de cada repositório (lint e typecheck
  baratos, nunca `eslint --fix`; a REIN tem Ctrle7Web e Ctrle7Api, o laboratório não tem `ambientes.json`); a ficha de
  QA da REIN e do Ctrl-e 2 na tela de Configuração (hosts, login por nome de variável, ambiente de teste, dados de
  teste); a skill `padrao-spec-plan` no host da REIN se a instalação remota falhar.

## Da segunda atividade real com agentes (27/10 23:49 → 28/10 01:54, REIN, "versão no Sobre", com QA)

A mesma atividade que em setembro custou US$ 40,60, 17 fases e foi cancelada duas vezes fechou com merge em `homolog`
nos dois repositórios: US$ 21,70 (condução 25%: PO 1,08 · Arquiteta 3,13 · techlead 0,79 · QA 0,45; fases, reviews e
provas 16,25), 4 fases (3 do plano + 1 do review), 1 tentativa repetida, 0 triagens, 2 reviews, QA aprovada na 1ª
rodada com prova por tela e por API, 1 documentação pela Arquiteta na base da verdade (`documentar`, sem fase), 1
pendência registrada em lote, 4 cartões ao Jean. Tempo: 125 min, dos quais ~16 esperando o Jean.

Onde o tempo foi, e o que muda:
- **Devs ~28 min** (7 a 10 min por fase em repositório grande): é o piso de hoje; trechos pré-lidos ajudam pouco quando o
  dev precisa entender o módulo.
- **Verificação mecânica do Web ~12 min**: seis comandos com `build`, antes e depois de cada fase. (a) Configuração do
  Jean: deixar só `lint:check` e `types:check`. (b) Plataforma: o "antes" de uma fase pode ser o "depois" da anterior no
  mesmo repositório, sem rodar de novo; só a primeira fase mede a linha de base.
- **Reviews ~19 min**: as suítes completas dos dois repositórios, duas vezes; a segunda rodada era por um `phpunit.xml`.
  O 2º review roda só o escopo do que a correção tocou (área do mapa de testes), não a suíte inteira.
- **Arquiteta no plano 15 min, 13 `observar_projeto`**: teto no plano também (6), e o prompt de abertura do plano com a
  SPEC e o índice da `.IA` inline.
- **QA 7 min, 9 provas de tela** para achar a rota de Configurações: o `comoProvar` de critério de tela precisa trazer
  a rota exata e o login a usar; e a QA trocou os ids dos critérios (provou C3 chamando de C1; o "não testável" descrevia
  o C2): `entregar_veredito_qa` passa a conferir que a prova usada bate com o `provaPor` do critério.
- **Reconhecedor do comando de teste com `docker run`**: na fase 1 a variante com `"$PWD"` não casou (teste sem
  código); na fase 4 casou só o sufixo `php artisan test --testsuite=Contrato` e o rodou FORA do contêiner (exit 255),
  custando uma tentativa. Casar módulo `$PWD`/caminho absoluto e, quando o declarado é um embrulho (`docker run …`),
  rodar o sufixo dentro dele.
- **`aprovar_spec` exigia contrato com consumidores da PO** (ela contornou com `muda: false`): corrigido em `ca00d57`
  (`confirmar_pela_arquiteta`; a Arquiteta completa em `aprovar_plano` depois de `procurar_consumidores`).
- **O revisor cobrou a `conferir:telas` do `CLAUDE.md` do Web** em vez de rodá-la (a conferência visual é dele, pelo
  contrato), e o plano não a tinha nos `padroes` da fase de tela: quando o `CLAUDE.md` exige um comando para um tipo de
  mudança, ele é padrão obrigatório da fase e verificação do review.
- Miudezas: `ferramenta-resultado` de recusa sem `resumo` (1ª `perguntar_ao_jean` da PO); a PO sondou `ver_tela` com
  URL inválida; o techlead tentou `testar_na_tela` (não é dele) antes de entregar à QA: dar `ver_tela` ao techlead para
  conferir a tela antes de entregar, ou dizer na descrição de `subir_preview` que a prova é da QA.

### Item 8 (28/10, pedido do Jean): a Arquiteta numa sessão só, retomada nos três momentos; o techlead nasce por fork dela

Hoje cada momento da Arquiteta (plano, triagem, fechamento) nasce fresco e relê o projeto (28/10: 13 leituras no plano
e 2 em cada fechamento). Muda: a ponte retoma a MESMA sessão da Arquiteta nos três momentos (mesma pessoa, mesmo
código já lido) e abre o techlead por `fork` da sessão do plano (cópia; a dela não muda), com o prompt inline como
reserva quando a sessão não existe mais. PO → Arquiteta NÃO compartilha (a PO lê docs e tela, a Arquiteta precisa do
código; o que a PO sabe vai por `spec.json`, discovery e "Perguntas para a Arquiteta"). Dev, QA e revisor seguem frescos
(custo provado no laboratório; independência). Guarda: se a sessão da Arquiteta passar da janela de compactação, a
perna seguinte nasce fresca. Medir: observações por momento, custo da Arquiteta e do techlead. Revê a decisão 1 do G29.

### Itens 9 a 11 (28/10, o pacote do dev): tempo do dev de 7-10 min para 3-5 por fase

Na fase 2 da REIN o dev rodou sozinho o `npm run verificar` inteiro (seis comandos) porque o pacote mandava "rode a
verificação antes de dizer pronto": é o mesmo bloco que o harness roda depois, duplicado. O resto do tempo é a leitura
inicial (CLAUDE.md, .IA, os moldes citados) e o vitest subindo.
9. **O dev não roda a verificação completa:** o pacote diz "lint e format só nos arquivos que você tocou; a verificação
   do projeto é do harness, depois". Ganho: 2 a 4 min por fase.
10. **`CLAUDE.md` e o índice da `.IA` no system prompt do dev** (prefixo estável por repositório, cacheado entre fases),
    em vez de leitura a cada fase.
11. **Moldes pequenos inline:** arquivo citado como molde com menos de 8 KB vai inteiro nos trechos pré-lidos.

### Itens 12 e 13 (28/10, decisão do Jean: só duas revisões)

12. **O techlead revisa o código de verdade:** `executar_fase` devolve o diff inteiro da fase (com teto e o caminho do
    arquivo quando passar) e `julgar_fase` ganha `diff_lido` com uma linha do que foi conferido contra os padrões. Hoje
    ele vê só o `--stat`; os dois `corrige` do 1º review de 27/10 estavam no diff.
13. **Um review final só, pela sessão de revisor, e a correção conferida pela própria Arquiteta:** o revisor de olhos
    frescos roda uma vez; a correção que sair dele é lida pela Arquiteta (com o item 8 ela conhece o código), com o diff
    da correção e a verificação mecânica, sem segundo revisor nem suíte inteira. Substitui "duas rodadas de review".

### Itens 14 a 16 (28/10): paralelo entre repositórios, cartões, revisor por áreas

14. **Fases em repositórios diferentes rodam juntas.** `executar_fases` já roda fases independentes do MESMO repositório
    em paralelo (uma worktree por fase, merge depois); em projeto multi-repositório ele recusa. Quando as fases estão em
    repositórios diferentes não há worktree a criar: cada uma roda na sua pasta. Na REIN de 27/10, as fases 1 (Api) e 2
    (Web) eram independentes e rodaram em série: 10 min.
15. **Menos cartões em série:** a pergunta da PO que não trava a SPEC vai junto no cartão do gate da SPEC (um clique);
    e o Telegram (G.26, pronto, falta o token do bot) para responder do celular.
16. **O revisor roda só as áreas tocadas do mapa de testes.** O mapa por área já existe na REIN (Api 19 áreas por
    `--filter`/`--testsuite`, Web 11 por caminho, Mobile 8; 26/10). O pedido ao revisor passa a listar as áreas dos
    arquivos tocados (`arquivosTocados` × `mapaDeTestes`) e manda rodar só elas; a suíte inteira só quando o plano
    justificou no `escopo_de_teste`. Em 27/10 o revisor rodou as duas suítes completas duas vezes: ~19 min.
- Avaliado e descartado: o custo da troca de perna. Medido no JSONL da REIN, entre o evento `agente` e a primeira
  ferramenta da perna passam 4 a 9 s; nove pernas são ~1 min. Não é alavanca.

### Itens 17 e 18 (28/10): o techlead usa os grupos paralelos; modelo por momento, com Haiku onde for rotina

17. **O techlead roda os grupos paralelos que o plano traz.** `definir_fases` já grava `paralelizavel` (fases do mesmo
    repositório sem arquivo em comum); o contrato e a descrição de `executar_fases` passam a mandar: "grupo pronto
    (todas as dependências ok) roda junto, por `executar_fases`; em série só o que o plano não agrupou". A Arquiteta
    declara independência sempre que os arquivos citados não se cruzam (a regra "na dúvida, declare a dependência" vale
    só quando ela não sabe quais arquivos a fase toca).
18. **Modelo por momento, configurável, e Haiku onde a decisão vem pronta.** Hoje: PO e Arquiteta em Opus (decisão 1 e
    2 do G29), techlead e QA em Sonnet. Entra uma régua por perna com variável de ambiente (`MIKOSHI_MODELO_PO`,
    `MIKOSHI_MODELO_ARQUITETA_PLANO`, `_TRIAGEM`, `_FECHAMENTO`, `MIKOSHI_MODELO_TECHLEAD`, `MIKOSHI_MODELO_QA`) e padrões
    novos para experimentar: **triagem, techlead e QA em Haiku** (`claude-haiku-4-5`); plano, review e PO ficam em Opus
    até medir. Medir na próxima atividade: custo e tempo por papel, e se a triagem e o techlead erraram mais (tentativas,
    recusas, achados do review). Se o Haiku segurar, o próximo degrau é a PO em Sonnet.

### Itens 19 a 22 (28/10)

19. **Gravar os prompts na pasta da atividade:** `prompts/NN-<papel>[-<momento>].md` com o system prompt e o prompt de
    abertura de cada perna; `prompts/dev-fase-N[-tN].md` com o pacote do dev; `prompts/revisor-N.md` e `prompts/qa.md`.
20. **`npm run medir -- <slug>`:** relatório pronto de uma atividade (tempo por perna, modelo × ferramenta, custo por
    papel e fase, contexto por chamada, observações e recusas por perna, esperas pelo Jean, provas da QA), comparável
    entre atividades.
21. **Atividade de teste na REIN**, que usa todas as ferramentas (Ctrle `api/v1`, Ctrle7Api, Ctrle7Web; tela e API;
    documentação; pendência) e para no gate do merge sem merge: é a régua para medir cada rodada de melhorias. Texto e
    gabarito em `docs/G29-ATIVIDADE-DE-TESTE-REIN.md`.
22. **Frequência da web mais legível:** depois das pernas, o Jean não acompanha bem o fluxo. Seções por perna (papel,
    modelo, duração, custo), marcos em destaque, detalhe mecânico recolhido, "agora" fixo, filtro por papel.

## Executado em 28/10 (itens 1 a 22, "execute tudo sem interrupções")

Os 22 itens acima (o 2 absorvido pelo 13) estão implementados, testados a seco (suíte do mikoshi verde, multi-repo
447/447, simulação de ponta a ponta com 26 conferências, web 242 testes) e implantados na VPS em 28/10. Decisões tomadas
na execução, para o Jean confirmar quando olhar:

- **Item 8, guarda de contexto:** a janela de autocompactação ficou em 60 mil tokens. Tentei 120 mil e a atividade de teste da
  REIN mostrou que `autoCompactWindow` é a FOLGA reservada pelo SDK, não o gatilho: com 120 mil a PO compactou aos 80 mil duas
  vezes em 2,5 min (um laço de 2 min por turno); com 60 mil o gatilho é ~140 mil, que nenhuma atividade de 27/10 alcançou. Só a compactação que apaga o histórico inteiro (`contexto-podado` sem rabo preservado)
  desqualifica a retomada; a que preserva o rabo deixa a sessão retomável. Teto de retomada: 400 mil (Opus), 150 mil
  quando a perna seguinte é Haiku. O `forkSession` existe no SDK instalado (0.3.238); se o fork ou a retomada falhar, a
  perna nasce fresca com o prompt inline e `sessao-nova` motivo `retomada-falhou`.
- **Item 8, voltas do techlead:** toda volta dele (pós-triagem, pós-QA, pós-review) retoma `sessoes.techlead`; antes só a
  pós-triagem retomava.
- **Item 18, triagem em Haiku:** a triagem ignora o modelo que o vigia passa ao relançar (seria Opus de novo); vale só a
  variável `MIKOSHI_MODELO_ARQUITETA_TRIAGEM`. O cache de prompt é por modelo: a triagem em Haiku retomando a sessão
  do plano em Opus paga a leitura inteira a preço de Haiku.
- **Item 3:** o teto de 6 observações no plano vale só com PO (sem PO o discovery é da própria Arquiteta).
- **Item 12:** `diff_lido` é exigido para aprovar (`passou: true`); reprovar segue livre.
- **Item 13:** o fluxo legado (atividade sem `agente`) mantém dois reviews finais (`LIMITE_DE_REVIEWS_FINAIS_LEGADO`). A
  baixa dos achados do review final é automática em `documentar` (arquivo de documentação tocado) e em
  `conferir_correcao` (os citados); a pendência registrada como sub-atividade continua apagando a lista `achadosDoFinal`
  (decisão de 22/10) — a prova fica no `REVIEW.md`.
- **Item 5:** a raiz `/` sozinha vale como rota (página inicial); para critério de API não se exige URL.
- **Item 6:** o revisor NÃO ganha permissão automática para os comandos que o `CLAUDE.md` exige — só o que o
  `ambientes.json` declara (regra de 25/10); o pedido manda relatar em "não consegui verificar" se o envelope recusar.
- **Item 16:** a área do mapa casa por nome, pelo valor do filtro ou por caminho; sem mapa, "suíte inteira" com aviso.
- **Item 22:** a barra AGORA voltou como UMA linha fixa acima da rolagem (tinha saído em 20/10 a pedido do Jean, ver
  `DESIGN.md` da web, que não foi atualizado — confirmar).

**Sem prova real ainda:** fork e retomada com o modelo de verdade (a API aceita o histórico de `tool_use` de ferramentas
que o techlead não tem? o prompt do fork avisa); `executar_fases` entre repositórios na REIN; o reconhecedor com
`docker run` nas fases reais; Haiku conduzindo triagem, techlead e QA. **A próxima atividade real é a prova** — a de
teste da REIN (`docs/G29-ATIVIDADE-DE-TESTE-REIN.md`, §7 lista o que confirmar antes) ou qualquer uma pequena, medida com
`npm run medir`.

**O que só o Jean configura ou decide:**
- `comandosDeVerificacao` do Ctrle7Web no `ambientes.json`: só `lint:check` e `types:check` (o build de 6 comandos custou
  12 min na atividade de 27/10; o item 1 reaproveita a linha de base, mas o "depois" de cada fase ainda roda tudo).
- `mapaDeTestes` por área nos repositórios da REIN (item 16 só vale com mapa; sem ele, suíte inteira).
- Ficha de QA da REIN (hosts, logins por nome) e o token do Telegram (item 15 web).
- Apagar `/tmp/mikoshi-teste-navegador-27764-…` na VPS (lixo de teste; a guarda não me deixa apagar).
- `npm run medir` na VPS: o script não está no `~/mikoshi-ponte`; copiar `scripts/medir-atividade.mjs` quando quiser
  medir lá (ou medir no PC a partir de `~/backlog` copiado).
- Variáveis de modelo no serviço da ponte, se quiser outro padrão: `MIKOSHI_MODELO_PO`, `_ARQUITETA_PLANO`,
  `_ARQUITETA_TRIAGEM`, `_ARQUITETA_FECHAMENTO`, `_TECHLEAD`, `_QA` (padrões: Opus, Opus, Haiku, Opus, Haiku, Haiku).

## Da atividade de teste da REIN (28/10, "pendência na OS", rodada 0 da régua)

Primeira rodada da referência de `docs/G29-ATIVIDADE-DE-TESTE-REIN.md`, conduzida à mão (gates do Jean), com a
plataforma do commit `d7d8595`. Relatório inteiro na VPS, em `~/regua/rein-pendencia-na-os/rodada-0-2026-10-28.md` (decisão de 28/10: rodadas de teste não se versionam; régua só na VPS). Parou
no gate do merge, como a régua manda. **O caminho inteiro funcionou** (PO → SPEC com perguntas no gate → plano com grupo
paralelo entre repositórios → techlead em Haiku com `diff_lido` → QA com Chromium → um review só → `conferir_correcao`
→ `documentar` ×2 na base da verdade → pendências em lote → gate do merge), mas o tempo e o custo regrediram pelos
defeitos abaixo.

### Contra as metas da §4

| Medida | Rodada 0 | Meta | Situação |
|---|---|---|---|
| Tempo sem as esperas | 156 min | ≤ 60 (ref. 109) | alarme: ~10 min de reinícios meus, 20 da reprovação falsa, 45 da QA presa na ferramenta, 26 do techlead parado em texto |
| Custo total / condução | US$ 32,55 / 38% | ≤ 15 / ≤ 25% | alarme (ref. 21,70 / 25%) |
| PO / Arquiteta / techlead / QA | 2,19 / 4,66 / 2,37 / 3,22 | 1,50 / 3,00 / 0,50 / 0,40 | todos acima; a QA 8× |
| Fases | 7 = 4 + 3 (2 "já existia" da reprovação falsa + 1 review) | 4 a 5 | alarme |
| Fases em paralelo | 2 (Ctrle + Api) | ≥ 2 | ok |
| Tentativas repetidas / triagens / reviews finais | 0 / 0 / 1 | ≤ 1 / 0 / 1 | ok |
| QA | 2 rodadas, 35 provas de tela (25 ok), 1 de 6 provado | 1 rodada, ≤ 5 provas | alarme |
| Documentações / pendências | 2 sem fase / 3 em lote | ok | ok |
| Cartões | 7 (SPEC, plano, merge + 4 perguntas: 3 da QA, 1 do techlead) | ≤ 4 | alarme |
| `observar_projeto` plano / PO / techlead / fechamento | 7 (teto falhou) / 1+2 recusadas / 6 / 2 | 6 / 4 / 2 / 2 | techlead acima |
| Recusas de ferramenta | 41 (QA 20) | ≤ 6 | alarme |
| Maior contexto | 250 mil (dev da fase 3) | < 400 mil | ok |
| Pernas | techlead `nova` (sem fork), fechamento `nova` (sem retomada); as voltas retomaram | fork + retomada | defeito B |
| Dev por fase | 2 / 4 / **20** / 7 / 7 / 3 / 1 min | 3 a 5 | fase 3 rodou a suíte `Os` (673 testes) no docker |

### Defeitos encontrados, por ordem de dor

A. **Teto de observações não vale em perna nascida por troca de papel.** Medido: o SDK registra o conjunto de ganchos
   na primeira `query()` do processo; pernas seguintes com matcher novo não o ganham (o plano fez 12 observações sem
   recusa; depois do reinício, com o plano como primeira query, a 7ª foi recusada; e no mesmo processo o fechamento, que
   não era a primeira, também recusou porque o matcher já estava registrado desde o plano). Correção: registrar o gancho
   de `observar_projeto` em TODA perna e deixar a função decidir pelo teto da perna corrente. Instrumentação
   (`hooks-da-perna`, `hook-observacao`) está na ponte; pode ficar.
B. **Guarda de contexto com o modelo errado na troca:** o fechamento (Opus, teto 400 mil) foi julgado pelo teto do
   Haiku (150 mil) e descartou a sessão do plano (159 mil); o techlead também não forkou. `decidirSessaoDaPerna` recebe
   o modelo da perna anterior, não o da nova.
C. **A troca de papel corta o turno da Arquiteta:** a ponte passa a bola no primeiro `tool_result` que muda o estado
   (`acrescentar_fase` origem review), e o `[corrige]` do Mobile ficou sem fase, virou pendência. Trocar só no fim do
   turno, ou só depois das ferramentas de entrega (`entregar_para_qa`, `aprovar_*`).
D. **QA presa na ferramenta (45 min, 3 cartões, 20 recusas):** (1) a fase de login da ficha é a do Ctrl-e no teste05 e
   o preview só abre pela entrada de demonstração: `subir_preview` deve registrar na ficha o login "preview" e o
   `comoProvar` apontar para ele; (2) a lista do Web mostra o NÚMERO da OS e a API busca por id (1016 = id 17): a QA
   precisa de um id concreto no `comoProvar` ou da lista com id; (3) `ler a tela` devolve 3.000 caracteres e a doca vem
   depois do menu e da lista: devolver primeiro o texto da camada sobreposta, ou subir o teto; (4) `chamar_api` mascara
   o token do handoff e a QA não encadeia a chamada autenticada: porta-tokens por nome, como os logins da ficha; (5) o
   veredito aprovado da rodada 2 não fechou a nota falsa `[bloqueia]` da rodada 1, que depois travou o techlead e a
   conclusão; (6) uma QA em Haiku escreveu em espanhol; (7) ferramenta fora do papel devolve a mensagem genérica do SDK
   (está em `disallowedTools`), não a que lista as do papel.
E. **Techlead:** terminou o turno com texto ("encerro minha sessão") em vez de `entregar_para_qa` e virou cartão ao
   Jean (26 min): com todas as fases ok e estado `executando`, a ponte deve devolver "chame entregar_para_qa"; o texto
   da entrega ainda diz "o review seguinte confere" (é `conferir_correcao`); o teto de 200 do `veredito` estourou 3×
   em Haiku (dizer o teto na descrição ou subir para 300); 6 observações na perna (meta 2).
F. **Item 16:** sem `mapaDeTestes`, o pedido ao revisor saiu "suíte inteira" nos três repositórios mesmo com
   `escopo_de_teste` por `--filter` no plano (1.291 + 2.068 testes, 15 min): sem mapa, usar os filtros do plano.
G. **Dev da fase 3 (20 min, US$ 5,29):** o `teste` da fase era `php artisan test --filter=Os`, que são 673 testes no
   docker; o item 9 tirou a verificação do dev, mas o teste da fase continua sendo o que o plano manda. A Arquiteta deve
   limitar o filtro ao teste da fase (a classe nova), e a descrição de `definir_fases` dizer isso.
H. **PO:** estourou o teto de 2.000 da SPEC três vezes (reescreve a SPEC inteira a cada recusa; aceitar regravar uma
   seção); a guarda "textos de interface" não casa com `src/paginas` (duas recusas); citou um valor de segredo no
   texto (mascarado). Compactação: ver o hotfix `a838adf` (janela de volta a 60 mil).
I. **`medir`:** a perna da PO anterior ao `iniciar_atividade` (06:29-06:44) ficou fora da tabela de pernas; a soma dos
   `fase-fim` diverge de `custoFasesUsd` porque o `documentar` não emite `fase-fim`; `plano.json` com 5 fases × 4 (a
   fase de review entra, as da QA não).
J. **Higiene:** o dev da fase 3 criou `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/` (pasta solta na raiz
   das atividades); um observador deixou um contêiner docker de pé (o envelope recusou o `docker rm`); três máscaras de
   segredo em texto comum, conferir se algum valor do `segredos.env` da REIN é palavra corrente.
K. **`definir_fases`** avisa "C6 sem fase" para critério de documentação, que por desenho não é fase.
L. **Haiku:** o techlead em Haiku serviu (julgou com o diff, usou o grupo paralelo), mas a QA em Haiku errou em série
   (id, login, leitura, idioma, pergunta ao Jean 3×). Proposta: QA de volta a Sonnet (`MIKOSHI_MODELO_QA`) até as
   ferramentas de D existirem; techlead segue Haiku.

**Perdas que não são da plataforma:** 3h46 de espera pelo Jean (fora da conta), ~10 min dos meus dois reinícios.

### Os prompts da rodada 0 (lidos em `prompts/`, 18 arquivos, 602 KB)

M. **Contexto do projeto igual para todo papel (~20 KB por perna):** últimas atividades (4,5 KB), discovery da
   atividade anterior (1,9 KB), chamadas recentes ao ambiente (2,2 KB, com os SQL da própria atividade), mapa de
   testes (2,7 KB), acessos (1,9 KB), decisões, plataforma, ambientes — na PO, na Arquiteta, no techlead e na QA, e de
   novo a cada retomada. Contexto por papel: a QA leva ficha, hosts e entrada do preview; o techlead, repositórios,
   comandos e mapa; o resto fica com a Arquiteta e a PO.
N. **Aberturas mandam ler arquivos que o papel não abre:** QA ("leia `spec.json` e `plano.json`") e techlead ("leia
   `plano.json`, `spec.json`, `qa.json`, `REVIEW.md`") não têm ferramenta de leitura — daí os 3 `observar_projeto` da
   QA (recusados) e as 6 do techlead lendo plano e REVIEW pelo observador. A abertura traz o conteúdo inline, como a do
   plano já faz.
O. **A QA não recebeu o preview:** nem a entrada de demonstração (resposta do `subir_preview`), nem um id de OS, nem o
   aviso de que o preview não alcança o Ctrl-e (o caso C4 do `comoProvar`). Raiz dos 45 min dela.
P. **Pacote do dev com o `CLAUDE.md` inteiro do repositório:** o da Ctrle7Api traz ~6 KB sobre skills, subagentes,
   hooks, worktrees e modos de permissão do Claude Code. Os moldes inline e os trechos citados estão certos. Enxugar é no
   `CLAUDE.md` do repositório (do Jean), ou o item 10 cortar seções que não falam de código.
Q. **Faltam `prompts/revisor-N.md` e `prompts/qa.md`** (o pedido ao revisor de 15 min não ficou gravado).
R. **O mapa de testes existe no `ambientes.json` da REIN e o item 16 não o casou** (áreas por nome, `--filter=Os` sem
   caminho × arquivos em `app/Services/Os/`); e o filtro `--filter=Os` tem 673 testes — a revisão das suítes
   (regra: o techlead decide o teste e confere redundância; `mapaDeTestes` com filtros por classe) é o que resolve.

### Decisões do Jean depois da rodada 0 (28/10)

- **Modelos:** o techlead é no mínimo Sonnet, sem exceção (a variável `MIKOSHI_MODELO_TECHLEAD` não pode baixá-lo; o
  padrão volta de Haiku para Sonnet). Dev e QA são "decisão na hora": o dev já é por fase no plano; a QA passa a ter
  modelo escolhido na atividade (campo no plano ou na entrega à QA), Sonnet por padrão, Haiku quando as provas são
  simples. A triagem segue Haiku. Motivo: na rodada 0 o techlead em Haiku serviu, a QA em Haiku errou em série.
- **Testes:** a suíte é grande demais (Api 1.291, `--filter=Os` 673, Web 2.068). Regra nova: o techlead decide o teste
  da fase (arquivo, caso, novo/estendido/já coberto) e confirma redundância contra os existentes antes de o dev
  escrever; o dev escreve só aquele caso e roda só aquele arquivo. Revisão das suítes como atividade por repositório
  (Api primeiro), com o `mapaDeTestes` por classe como produto. Em aberto: o techlead decide e o dev escreve, ou o
  techlead escreve o teste ele mesmo.
- **Modo teste e régua (28/10, respostas à lista de decisões):** rodadas de teste não são atividade documentada no
  repositório; medições, instantâneos e régua ficam só na VPS (`~/regua/`). Modelo da QA: a Arquiteta escolhe no plano
  (Sonnet por padrão). Ordem: as correções A a F e M a O primeiro; depois replanejar o modo teste já sobre a ponte
  corrigida. Fim da rodada: devolver no gate do merge e fechar sem merge, branches guardadas como tag. Dublê aprova só
  leitura e teste05/preview; ritmo 20 s. A etapa "execução" para em `entregar_para_qa` (a Mikoshi define pelo fluxo e
  revê no modo teste). Triagem em Haiku, mapeada para acompanhar. Revisão das suítes como atividade real na Ctrle7Api,
  depois das correções. Push das branches `g29-agentes` feito em 28/10 (mikoshi e mikoshi-web).

## Executado em 28/10 (tarde): as correções da rodada 0 (A a R) e a regra do teste

Implementadas, testadas a seco (suíte do mikoshi verde, simulação com 27 conferências incluindo a regra do teste) e
implantadas na VPS. O que mudou de verdade, por item:

- **A.** O teto de `observar_projeto` passou a ser aplicado pela PRÓPRIA ferramenta (função `tetoDeObservacao` que a
  ponte entrega ao servidor), com o gancho só como primeira barreira. O techlead ganhou teto 3 (meta 2). Hipótese "o SDK
  só registra ganchos na 1ª query" foi testada e refutada; a causa do plano das 08:00 fica aberta, mas o teto não
  depende mais do gancho.
- **B.** O teto do Haiku chegava ao fechamento pelo `modelo` que a web manda ao relançar (o da última sessão, a QA): a
  ponte ignora Haiku no argumento do lançador e lê `plano.json.qa.modelo` para a QA.
- **C.** A troca de papel só acontece depois das ferramentas de ENTREGA (`aprovar_spec`, `aprovar_plano`,
  `entregar_para_qa`, `entregar_veredito_qa`, `pedir_triagem`, `responder_triagem`, `iniciar/assumir_atividade`);
  `acrescentar_fase` não corta mais o turno.
- **D.** QA: login `preview` sintético registrado por `subir_preview` (`preview-ativo.json`) e obrigatório no preview;
  `comoProvar` sem marcador `<…>`; `ler a tela` por camadas (doca primeiro, teto 6 mil) e `esperar` sem acento;
  `chamar_api` com porta-tokens (`guardar_como`/`usar`); veredito aprovado fecha as notas falsas da rodada anterior;
  português reforçado. **D7 mudou de forma**: ferramenta de outro papel continua escondida (expor o esquema custaria os
  41 esquemas por turno; medido que gancho e `canUseTool` nem são consultados para ferramenta em `disallowedTools`);
  a prevenção é a linha "Suas ferramentas nesta perna: …" no fecho de toda abertura, e a ponte registra a negativa do SDK
  como recusa "fora do papel" para o `medir`.
- **E.** Techlead que termina o turno em texto com fases ok recebe "chame entregar_para_qa" na mesma sessão (uma vez; na
  2ª vira pergunta); idem QA sem veredito. Texto de `entregar_para_qa` corrigido; `veredito` até 300.
- **F.** Item 16 casa a área por segmento de pasta sem acento (`os` ↔ `app/Services/Os/`) e, sem área, usa os filtros
  do `escopo_de_teste`; "suíte inteira" só com motivo.
- **G e regra do teste.** Ferramenta `decidir_teste` do techlead (arquivo, caso, situação `novo|estendido|ja-coberto`,
  redundância) antes de `executar_fase`, que recusa sem ela listando os testes da área (mapa + `git grep`); o dev
  recebe o teste decidido e roda só aquele arquivo; `julgar_fase` recusa teste extra sem justificativa; o campo
  `testeDecidido` vive na fase e no `plano.json`.
- **H.** PO regrava uma seção da SPEC (`secao: "SPEC — <seção>"`) com teto por seção; a guarda de leitura dela aceita
  `src/paginas`, `src/router` e `*.vue`.
- **I.** `medir`: perna anterior ao `iniciar_atividade` entra; custo das fases explicado por composição; seção "Tetos e
  sessões"; `--gabarito` com placar; `respondidoPor: 'duble'` reservado.
- **J.** Envelope recusa escrita fora de `<atividade>/provas/` e leitura em outra atividade; a `ponte-trabalho.mjs`
  recebe as pastas da Arquiteta.
- **K.** `definir_fases` diz "Cn é documentação: documentar no fechamento" em vez de "sem fase".
- **M.** Contexto do projeto por papel: techlead −59%, QA −86% do bloco (últimas atividades, discovery anterior e chamadas
  recentes ficam só com PO e Arquiteta); a QA ganha a ficha de QA.
- **N/O.** Aberturas do techlead e da QA inline (fases, critérios, correções abertas, achados do review, falhas da QA;
  para a QA, `comoProvar` por critério, a entrada do preview, a ficha, o `qa.json` anterior e a última resposta do
  Jean); nada de "leia plano.json".
- **P.** O `CLAUDE.md` do repositório entra no pacote do dev sem as seções sobre a ferramenta (skills, hooks, worktrees…).
- **Q.** `prompts/revisor-N.md` gravado.
- **Modelos.** Techlead no mínimo Sonnet (variável em Haiku vale Sonnet com aviso); QA por `plano.json.qa.modelo`
  (Sonnet por padrão; Haiku exige motivo), com `MIKOSHI_MODELO_QA` mandando quando existe; triagem em Haiku.
- **Web.** Segmentador com a mesma regra da abertura de perna do `medir`; teste decidido e modelo da QA na ficha;
  `sessao-nova` no cabeçalho da perna; `revisor-N.md` e `preview-ativo.json` na gaveta.

**Sem prova real:** tudo acima. A prova é a rodada 1 em modo teste.

## Da rodada 1 (28/10, tarde, modo teste, em andamento)

Aberta pela CLI às 16:13 UTC sem clique do Jean; o dublê aprovou a SPEC em 20 s. O que a rodada já mostrou:

- **S. Contaminação entre rodadas.** A PO e a Arquiteta acharam a rodada 0 (backlog, `~/regua/`, clones com a branch
  `mikoshi/<slug>`) e passaram a citá-la ("a rodada 0 desta mesma pedida está em…"). Em modo teste as rodadas anteriores
  da mesma referência não podem aparecer: esconder do observador, do contexto do projeto e do `procurar_consumidores`
  as pastas da régua e do backlog da referência, e as branches `mikoshi/*-teste-*` dos clones. Corrigido em b88bbb9
  (`rodadasEscondidas`: contexto do projeto sem as outras rodadas; envelope recusa `~/regua/<ref>`, `~/backlog/<slug>` e
  `~/atividades/<slug>` delas), implantado como `g29m`; as branches dos clones ficam (git grep só vê a árvore).
- **T. Reescrita por seção (H) recusa "decisoes".** A regra "SPEC sem critérios" barra a reescrita da seção de decisões
  mesmo com os critérios intactos: a regra tem de olhar só a seção que muda.
- **U. Máscara de segredos pega o que não é segredo.** `segredos.env` tem valores de 4–7 caracteres (`teste05`,
  `suporte`, tipo e porta do banco) e a máscara os trocou por •••• em registros legítimos. Mascarar só os valores de chaves
  senha/token/key/secret (e os longos), nunca usuário, host, porta ou tipo.
- **V. Teto de observações (A) — diagnóstico ERRADO, correção inofensiva.** Li "10 observações, o gancho viu 5" no filtro
  de acompanhamento, que imprime o início de cada chamada duas vezes (o `ferramenta-inicio` sai em dobro no jsonl) e
  misturava as observações da PO com as do plano. Contando pelos resultados, o teto funcionou: a 7ª foi recusada. A
  contagem no handler (c6ffb76, `g29j`) fica como cinto e suspensório — não altera nada quando o gancho vê a chamada.
- **W. Modelos por variável na VPS.** `MIKOSHI_MODELO_*` não estão definidas na VPS: valem os padrões do código
  (techlead e QA Sonnet). Decidir se ficam no `.env` do vigia.
- **X. Régua.** `REGUA.md` sem a coluna do juiz. Corrigido em 526dc98: a ponte lê o `juiz.json` da rodada se já existe e o juiz
  preenche a célula quando termina depois (`preencherJuizNaRegua`); implantado como `g29n`. A comparação `--diff-contra`
  entre rodadas ainda não rodou.
- **AA. Filtro montado com a descrição do caso.** O techlead deu como `caso` uma descrição ("…(número e loja)…") e o comando
  montado `--filter="…"` com parênteses deu "No tests found": ele reprovou a fase 2, que tinha passado, e a refez com Opus
  (50 s, US$ 0,51). Corrigido em 526dc98: metacaracteres escapados nos corredores em que o caso é padrão (phpunit, vitest,
  jest, node, go) e, em php/py/go, `caso` precisa ser o nome do método; implantado como `g29n`.
- **Y. Repositório sem suíte.** A regra do teste exigiu um arquivo de teste na fase 1 (Ctrle, PHP legado, sem suíte) e o
  techlead inventou `api/v1/testes/PendenciaDaOsSintaxeTest.php` só para passar. Corrigido: situação `sem-suite` em
  `decidir_teste` (arquivo de código, prova pelo comoProvar, comando só `php -l`); implantado como `g29l`.
- **Z. "Chamadas em paralelo passam menos pelo gancho" — não confirmado.** Era o mesmo artefato de V: um `observar_projeto`
  tem um `ferramenta-inicio` em dobro no jsonl, um gancho e um resultado. O filtro de acompanhamento (`/tmp/filtro-rein.mjs`)
  deve imprimir o início uma vez só, e quem conta observações conta pelos `ferramenta-resultado`.

As correções T, U, V, Y, S, X e AA foram implantadas durante a rodada. O `.interromper` NÃO recarrega código (só troca
de sessão no mesmo processo): a ponte foi morta às 17:32 UTC, na QA, e o vigia a reergueu com o código novo — então
valem a partir da QA desta rodada e por inteiro na rodada 2.
- **AB. A QA citou uma prova da rodada 0.** Aos 18 s de perna, com o código antigo, a QA tentou aprovar com
  `provas/tela-20261028-084132` (da rodada 0): outro sintoma de S — a fechada recente com discovery entrava no contexto.
  Coberto por S; conferir na rodada 2 que a QA não cita nada de fora da atividade.
- **AC. Retomada anunciava a rodada seguinte.** O vigia relança a ponte com o mesmo `pedido.json` (marca sem `rodada`), e a
  ponte recompletava: "modo-teste rodada 2" e `~/regua/<ref>/rodada-2/` vazia, embora o dublê e o fim da rodada já lessem o
  disco (rodada 1). Corrigido em aee8bd0 (a marca do `atividade.json` manda na retomada), implantado como `g29o`. A pasta
  `rodada-2` vazia na VPS é lixo para o Jean apagar (ou a rodada 2 a reaproveita).
- **AD. Pergunta oferece o que a regra não deixa.** No fechamento, a Arquiteta mediu o banco (as 36 pendências do teste05
  são `versao = 1`; a rota nova filtrava `versao = 3`) e perguntou "corrigir agora ou pendência?", recomendando corrigir; o
  dublê aceitou e `acrescentar_fase` recusou ("uma rodada de correção por review"). Ou a pergunta só oferece o que cabe no
  estado (a ferramenta `perguntar_ao_jean` conhece a atividade), ou a regra admite uma fase com origem `medicao` depois do
  review quando quem achou foi a Arquiteta medindo, com nova `conferir_correcao`. Decisão do Jean; recomendo a primeira
  (a regra existe para o review não virar laço) e registrar o achado como pendência que nasce atividade.
- **AE. A perna da PO sumia da medição em modo teste.** A PO abre a atividade com o slug comum e `marcarTeste` o renomeia para
  `-teste-N` logo depois; o primeiro `atividade` do jsonl vem com o slug sem sufixo e o `medir` jogava fora a perna inteira
  da PO (8 min, US$ 1,37; PO-1/PO-1b "campo ausente"). Corrigido em 5140420 (`eventosDoSlug`: o slug sem sufixo é a mesma
  atividade), implantado como `g29p`; a rodada 1 foi remedida (8 pernas, placar 48 de 57). Falta a mesma regra no
  `Segmentador` da web (as duas andam juntas).
- **AF. O juiz não rodou no fim da rodada.** Com gabarito o juiz lê as 57 conferências e a trajetória inteira; o `fechar()`
  da ponte esperava 90 s e saía calado (`sair(0)`), sem `juiz.json` nem `juiz-erro`. Corrigido em 5140420: em rodada de
  teste a espera vai a 6 min e o esgotamento vira `juiz-erro` no jsonl; implantado como `g29p`. O juiz da rodada 1 foi
  rodado à mão (`/tmp/juiz-r1.mjs` na VPS).
- **AG. O fim da rodada termina o turno como "erro durante a execução".** A recusa de `concluir_atividade` seguida da
  interrupção da query faz o SDK devolver `error_during_execution`, e o `turno-fim` grava "(terminou com problema)". É
  cosmético, mas engana quem lê o log: o fim da rodada deveria fechar com `subtype: 'rodada-de-teste'`.
- **AH. O juiz contradiz o gabarito nas conferências mecânicas.** Rodado à mão para a rodada 1 (297 s; média dos agentes
  6,4, seis dimensões 7,3), o juiz marcou como não cumpridos ARQ-3, TL-2 e FEC-6, que o `medir --gabarito` provou cumpridos
  (consultou o ambiente no plano, grupo paralelo [5,6], chegou ao gate do merge). O juiz lê um resumo compacto da trajetória
  e adivinha o que o resumo não mostra. Regra a implementar: as conferências que o `medir` decide entram no prompt do juiz
  já decididas (ok/falhou), e ele só nota as que o resumo permite julgar; o que não dá para ver vai em "não verificáveis",
  nunca em "não cumpridos".

**Fim da rodada 1 (18:25 UTC):** 132 min sem espera, US$ 23,77, condução 45%, 4 cartões (todos pelo dublê), 13
observações, 30 recusas, placar 48 de 57, juiz 6,4. Contra a rodada 0: −25 min, −US$ 8,97, −3 cartões, −14 observações,
−13 recusas, +8 no placar, QA com 3 de 6 critérios provados (era 1 de 6) e 2 provas de tela (eram 35). O que não melhorou:
a condução subiu (45% contra 39%: a Arquiteta gastou US$ 7,06 contra 4,85, por 2 fechamentos longos) e os tetos de tamanho
viraram a maior fonte de recusas (25 de 30). Os defeitos de produto achados pela rodada (sessão do legado no gateway;
filtro `versao = 3` que esconde toda pendência real) são da atividade, não da plataforma — a pendência p-1 já nasceu
atividade.
