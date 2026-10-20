# Mapa de destino: raiz do projeto REIN (CLAUDE.md e docs/.IA da pasta sem git)

Revisão "duas bases". Só leitura e classificação; nada foi escrito nas máquinas. Fontes: `ssh mikoshi ~/projetos/rein/` (canônica) e `ssh linux ~/Documentos/rein/` (original, só para comparar). Conferência de duplicação em `origin/homolog` dos três repositórios da VPS. Padrão: `docs/PADRAO-IA.md` §2 a §7, §9 e §13.

## Resumo

**89 itens** (linhas das tabelas das seções 1 a 6). Por destino:

| Destino | Itens | O que é |
|---|---:|---|
| `sai:metodo` | 16 | 14 ADRs de método (D04, D06 a D09, D11, D12, D14, D16, D20, D22, D25 a D27), a armadilha de `pgrep`/`pkill` (A12) e a severidade de review do contrato (R6b) |
| `sai` | 15 | 5 ADRs inteiros e a metade D24b (layout do Linux, protótipo, estado), o mapa e o parágrafo final do README, estado datado, 4 armadilhas que o repositório já cobre ou irrelevantes ao C7, o termo Thanos/Visão |
| `IA-Api:ARMADILHAS` | 13 | VPN, deploy (opcache, cache, quadro, Styles, AllFiscal), `config()->set` em teste, `vendor` em worktree, e 5 do legado, em uma ou duas linhas |
| `verdade:glossario.md` | 11 | os termos do C7 e do legado que o C7 usa, agrupados |
| `verdade:integracoes/` | 9 | `ctrle-legado`, `sessao-handoff`, `metodos-do-ctrle`, `core` |
| `raiz:CLAUDE.md` | 7 | as 5 seções do `CLAUDE.md`, mais a tabela de repositórios do README e a armadilha de servidor de produção, que já estão lá |
| `verdade:decisoes/` | 6 | ADRs aceitos movidos inteiros: D01, D02, D05, D21, D23 e a metade D24a |
| `verdade:infra/` | 4 | `ambientes-e-publicacao`, `versoes-e-branches` |
| `verdade:arquitetura/` | 4 | `visao-geral`, `contrato-da-api`, `hora-de-parede` |
| `verdade:produto/` | 2 | `os-campo`, `faturamento` |
| `historico` | 1 | D19 (branch de produção como base, superada) |
| `IA-Api:decisoes` | 1 | D17 (garantia por máquina) |

Por ação: sai 31, consolidar 21, reescrever-curto 18, mover 15, fica 3, dividir 1. Os 27 ADRs da VPS geram 28 linhas (D24 se divide em D24a e D24b). O Linux ainda tem um ADR que a VPS não tem (`duas-bases-de-documentacao`, superada, vai para `sai:metodo`) e que não entra na conta.

**Em uma frase:** quase nada da `.IA` da raiz é "da raiz". O `REGRAS-NEGOCIO.md` é arquitetura, integração e infra (só 1 de 15 itens é produto); as armadilhas são do Api; 19 dos 27 ADRs saem inteiros (método, layout do Linux, protótipo); 8 entram (um deles, o D24, dividido) na base da verdade ou na `.IA` do Api; e o `CLAUDE.md` da raiz já está no molde e só precisa de poda. A VPS não perdeu fato relevante em relação ao Linux (seção 7); o que falta nas duas é o ADR da `6.6.0.1`, o ADR da MOV 4 e os documentos `ctrle7/SESSAO.md` e `ctrle7/METODOS-CTRLE.md`, que só existem no Linux.

---

## Como ler

- **Fonte:** raiz da VPS (`~/projetos/rein/`: `CLAUDE.md` de 55 linhas e `docs/.IA/` com README, REGRAS-NEGOCIO, ARMADILHAS, GLOSSARIO e 27 ADRs). `environment/` e `state/` não foram lidos. A raiz do Linux (`~/Documentos/rein/`, `CLAUDE.md` de 63 linhas e `.IA/` de 4.464 linhas) só serviu para comparar.
- **Alvo:** a raiz fica com `CLAUDE.md` e o `environment/` local. Todo o resto de `docs/.IA/` sai da raiz.
- **Item = uma linha das tabelas.** A linha pode agrupar vários termos do glossário ou várias armadilhas iguais no destino. Onde um item vai para dois lugares, ele foi dividido em duas linhas (sufixos `a` e `b`) e cada metade conta no seu destino.
- **Destinos:** os da tarefa. `historico` = ADR superada de produto, arquitetura ou infra que entra na base da verdade (`decisoes/`) só como registro, com `Status: superada por…`. ADR superada que é de MÉTODO de trabalho com IA vai para `sai:metodo`, não para `historico`.
- **Ao mover um ADR para a base da verdade** a linha `Status:` precisa existir (vários ADRs da raiz não têm), a linha `> Última revisão…` sai (o padrão proíbe o cabeçalho "revisado contra…") e o corpo não muda. O nome do arquivo se mantém, porque ADRs dos repositórios citam os da raiz pelo nome (ver Pergunta 10).
- **Conferência nos repositórios** (`origin/homolog` da VPS, só leitura): a base da verdade do Api já tem material (`docs/decisoes/{produto,integracao,autenticacao-e-autorizacao,situacoes-balcao}.md`, `docs/integracao/{api-legado,vinculo-ctrle}.md`, `docs/implantacao/`). A coluna "Duplica / repete" cita onde o fato já está. O mapa do Api é de outro mapeamento: aqui só aponto o cruzamento.
- Os nomes de arquivo `verdade:` abaixo são sugestão de organização; quem decide a árvore é o mapa do Api.

---

## 1. `CLAUDE.md` da raiz (55 linhas hoje)

| # | Origem | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| C1 | Título e parágrafo de abertura (o que é o REIN, o C7 e os dois do legado) | raiz:CLAUDE.md | fica | É exatamente a abertura do molde §9 | Repete o primeiro parágrafo de `Ctrle7Api/README.md` e `CLAUDE.md` (aceitável: é a porta de entrada) | O do Linux é "Raiz do trabalho do Jean com IA na Rein": mais genérico; vale o da VPS |
| C2 | `## Repositórios` (5 repositórios, "master não se toca", "Ctrle e Core não têm docs/.IA própria: o que importa deles está aqui") | raiz:CLAUDE.md | reescrever-curto | Bullets ficam (papel, base, só leitura, repositório-dono). A última frase passa a dizer que o contrato com o Ctrle e o Core está em `Ctrle7Api/docs/integracoes/` e as armadilhas na `.IA` do Api. Marcar o `Ctrle7Api` como "repositório-dono: base da verdade em docs/" (o molde pede) | Os bullets repetem a tabela do README da `.IA`, que sai | O Linux não lista Core/Ctrle como `6.6.0.1`/`6.6.0` assim; VPS é a atual |
| C3 | `## Como se ligam` (4 bullets) | raiz:CLAUDE.md | reescrever-curto | O molde pede 3 a 5 linhas. O bullet do contrato (envelope `data`, sonda, `src/api/*`) é detalhe e vai para `verdade:arquitetura/contrato-da-api.md`; aqui fica "quem chama quem" e o ponteiro | Contrato já em `Ctrle7Api/CLAUDE.md` ("O contrato não muda sem querer") e nas REGRAS R5/R6 abaixo | — |
| C4 | `## Vale para todos` (12 bullets) | raiz:CLAUDE.md | reescrever-curto | O molde pede uma linha por item e detalhe na `.IA` do repositório-dono. Mantêm-se os de segurança e acesso (VPN, banco, servidores, arquivos protegidos, Ctrle/Core só leitura, nunca em versionado, git). Detalhe por bullet na seção 8 | Vários bullets repetem `Ctrle7Api/CLAUDE.md` (nome do produto, nada rodando, nunca em arquivo versionado) | O Linux tem ainda a identidade git local e a regra dos dumps (ver L1 e L3) |
| C5 | `## Onde está o conhecimento` | raiz:CLAUDE.md | reescrever-curto | Passa a ser a linha do molde: base da verdade em `Ctrle7Api/docs/`; conhecimento no `CLAUDE.md` e na `docs/.IA` de cada repositório; ambiente desta máquina em `docs/.IA/environment/` (local). Sai o texto longo sobre "duas bases" e quem edita (é método e vive no `CLAUDE.md` de cada repositório e na skill `padrao-ia`) e sai o ponteiro para o `README.md` da `.IA` da raiz | A regra de quem altera está idêntica em `Ctrle7Api/CLAUDE.md` | O Linux tem ainda a seção "Legado" (skill `skill-rein`) e a tabela "Onde está cada coisa"; a VPS cortou, e deve continuar assim (Pergunta 11) |

---

## 2. `docs/.IA/README.md` (34 linhas)

| # | Origem | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| M1a | Parágrafo de abertura: a Rein vende o Ctrl-e; o C7 é o módulo de OS de campo; gestor/atendente no site, técnico no app, os dois falam só com a API | verdade:produto/os-campo.md | consolidar | É "o que o C7 é e faz", para pessoas. Consolidar com `Ctrle7Api/README.md` (abertura) e `docs/decisoes/produto.md` | `CLAUDE.md` da raiz (abertura), `Ctrle7Api/README.md` | — |
| M1b | Mesmo parágrafo: "em fase de protótipo/MVP, publicado no cdn, com uma instalação de teste" | sai | sai | É estado datado; envelhece sem aviso. O que vale (publicação no cdn) está em `infra/` (R9) | `Ctrle7Api/README.md` | — |
| M2a | Tabela "Os repositórios" (papel e base de cada um) | raiz:CLAUDE.md | fica | Já está no `CLAUDE.md` (C2); a tabela do README sai com a pasta | Repete C2 integralmente | — |
| M2b | Mesma tabela, detalhes do legado: Ctrle "banco latin1, sem Composer nem autoload"; Core "multi-cliente (`?database=`), dono do cadastro de produto" | verdade:integracoes/ctrle-legado.md | consolidar | Descreve o sistema com que o C7 fala, que é matéria de `integracoes/`. O Core entra em `integracoes/core.md` | Encoding latin1 já em `Ctrle7Api/docs/integracao/api-legado.md` (§ "A API fala UTF-8…"); ADR de 02/09 sobre o Core (D02) | O Linux detalha mais (SISTEMAS §4 e §5, ~160 linhas): só o necessário ao C7 deve vir |
| M3a | "A branch padrão do Ctrl-e e do Core é a `6.6.0`; a `6.6.0.1` do Ctrl-e foi criada pela Rein para o C7" | verdade:infra/versoes-e-branches.md | consolidar | Versões e branches são `infra/`. Consolidar com o ADR de 06/10 (D21) e com `Ctrle7Api/docs/implantacao/README.md` item 15 (versão de quatro números) | `CLAUDE.md` da raiz já traz `6.6.0.1`. Nenhum ADR registra a `6.6.0.1` (Pergunta 4) | PROJETOS (Linux) §1 explica `master` backup, `6.5.9` produção: ver L5 |
| M3b | "O endereço de cada sistema de um cliente vem do serviço Auth; o do Ctrl-e é o campo `ctrle5`" | verdade:integracoes/ctrle-legado.md | consolidar | Contrato de descoberta de endereço. Consolidar com `Ctrle7Api/docs/decisoes/integracao.md` (resposta da leva 7, que lista os campos do Auth) e o MAPA §2 do Linux | Glossário (G10) repete `ctrle5` | MAPA §2 do Linux tem o contrato completo do Auth (campos, cache, `CadGeralDadosRein`); ver L6 |
| M4 | "Mapa desta pasta" (tabela de arquivos e quando ler) | sai | sai | A `.IA` da raiz deixa de existir | — | — |
| M5 | Parágrafo final: pasta fora de git; diário não entra aqui | sai | sai | É o princípio 6 do padrão; não precisa ser repetido em lugar nenhum | Padrão §1 e §6 | — |

---

## 3. `docs/.IA/REGRAS-NEGOCIO.md` (61 linhas, por item)

Observação geral: o arquivo se chama "regras de negócio", mas quase tudo é arquitetura, integração e infra que atravessam repositórios. Só R3 é regra de produto. O Linux não tem este arquivo (é novo da VPS).

| # | Origem (seção › item) | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| R1 | Quem decide › "regra de negócio e de permissão mora na Ctrle7Api; Web e Mobile só obedecem" | verdade:arquitetura/visao-geral.md | consolidar | É o princípio das três peças. Consolidar com a abertura de `Ctrle7Api/CLAUDE.md` e a `Ctrle7Api/README.md` | `CLAUDE.md` da raiz (Como se ligam) e `Ctrle7Api/CLAUDE.md` | — |
| R2 | Quem decide › "o C7 usa método feito pela equipe do Ctrl-e; não altera o Ctrl-e nem faz SQL direto; as leituras diretas existentes são para trocar" | verdade:integracoes/metodos-do-ctrle.md | mover | Decisão de integração em vigor. A parte "sem SQL direto" não está em nenhum doc do Api (conferido por `git grep`); fica só aqui e no ADR D23 | ADR D23; `integracoes/ctrle-legado.md` | `ctrle7/METODOS-CTRLE.md` (Linux, 99 linhas) é o controle dos métodos pedidos; não existe na VPS (L7) |
| R3 | Quem decide › "enquanto os métodos de escrita não existem, cliente novo fica só no C7 e Faturar só marca a OS; a tela do Web diz isso" | verdade:produto/faturamento.md | consolidar | É como o produto se comporta hoje. Consolidar com "Faturar e desfecho" de `Ctrle7Api/docs/.IA/REGRAS-NEGOCIO.md` (que migra para `produto/`). Tirar o "enquanto" e a ideia de estado: escreve-se o comportamento atual | ADR D23; glossário "Faturar" (G7) | — |
| R4 | Quem decide › "quando o Ctrl-e recusa uma operação, devolve o motivo e o C7 mostra; o C7 não conhece regra de movimento nem fiscal" | verdade:integracoes/ctrle-legado.md | consolidar | Regra de erro da integração (forma fixa do doc: "erros") | ADR D24a (itens 7) | — |
| R5 | Contrato › "toda resposta em envelope `data`; lista em `data/links/meta`; sonda de contrato; só `src/api/*` desembrulha" | verdade:arquitetura/contrato-da-api.md | consolidar | Contrato da API é matéria de `arquitetura/`. Consolidar com `Ctrle7Api/docs/.IA/decisoes/2026-09-27-politica-unica-de-saida.md` e `CLAUDE.md` do Api | `Ctrle7Api/CLAUDE.md` ("O contrato não muda sem querer"); C3 | — |
| R6a | Contrato › "rota nova ou forma que muda: a Api primeiro, Web e Mobile acompanham na mesma atividade" | verdade:arquitetura/contrato-da-api.md | consolidar | Padrão que vale para os três | `Ctrle7Api/CLAUDE.md` (regras de ouro); C3 | — |
| R6b | Mesmo item: "contrato quebrado sem o consumidor acompanhar é achado Alto" | sai:metodo | sai | É severidade de review (método). Vive na skill `code-review-ctrle7-*` e na decisão D16 | D16 | — |
| R7 | Login e sessão › "login no Ctrl-e, handoff, sessão própria por token Bearer; o código do usuário nunca vai na requisição" | verdade:integracoes/sessao-handoff.md | consolidar | Contrato de sessão. Consolidar com `Ctrle7Api/docs/decisoes/autenticacao-e-autorizacao.md` e o ADR D24a | `autenticacao-e-autorizacao.md` já traz o fluxo | `ctrle7/SESSAO.md` (Linux, 329 linhas) é o documento do fluxo; não existe na VPS (L7) |
| R8 | Login e sessão › "validade 12 h desktop / 90 dias no app; permissões do perfil ainda não chegam; vale o papel" (e "desenho em aprovação pela equipe") | verdade:integracoes/sessao-handoff.md | consolidar | Os prazos e o papel são regra em vigor. "Em aprovação" é status e não entra | Prazos já em `autenticacao-e-autorizacao.md:42,162,172`; `Ctrle7Api/docs/.IA/REGRAS-NEGOCIO` ("A autorização por papel ainda não existe" em ARMADILHAS) | — |
| R9 | Login e sessão › "o C7 é público pelo cdn; a proteção é a sessão; rota sem sessão responde 401" | verdade:infra/ambientes-e-publicacao.md | consolidar | Define como o C7 é exposto. A decisão de origem é do Api (`docs/.IA/decisoes/2026-10-14-c7-publico-pelo-cdn.md`, que migra no mapa do Api) | O ADR do Api; `Ctrle7Api/README.md` | — |
| R10 | Movimento gerado pela OS › "a venda gerada usa o tipo de movimento 4, fixo no código, até a personalização de movimentos ficar pronta" | verdade:integracoes/ctrle-legado.md | consolidar | Decisão de 16/10 (D24a). Atenção: contradiz em parte `Ctrle7Api/docs/decisoes/integracao.md` §1 ("não existe um codtipomov do sistema novo"). Pede ADR que supere aquele trecho (Pergunta 5) | D24a; `situacoes-balcao.md` cita `codtipomov 4` no arquivar | `Ctrl-e`: a OS V2 nasce como pendência de venda tipo 75 (SISTEMAS §4 do Linux): ver L8 |
| R11 | Movimento gerado pela OS › "movimento vinculado: o C7 manda o número da OS uma vez; o Ctrl-e cria tudo e recusa duplicidade" | verdade:integracoes/ctrle-legado.md | consolidar | Regra de integração. Consolidar com `Ctrle7Api/docs/integracao/vinculo-ctrle.md` | D24a (item 8); `vinculo-ctrle.md` | — |
| R12 | Dados do C7 na base do Ctrl-e › "tabelas `os3_*` e `c7_migrations`; nenhuma tabela do Ctrl-e é criada ou alterada pelo C7" | verdade:integracoes/ctrle-legado.md | consolidar | Define a fronteira de dados com o ERP | `Ctrle7Api/CLAUDE.md` (prefixos, garantido por `PrefixoTabelasTest`) e `vinculo-ctrle.md` | — |
| R13a | Dados do C7 › "o servidor roda o perfil real (`FONTE_DADOS=ctrle`); demonstração (`demo`) é só de teste e desenvolvimento" | verdade:infra/ambientes-e-publicacao.md | consolidar | Descreve o ambiente publicado | `Ctrle7Api/README.md` (linhas 21 a 25) e `docs/implantacao/` | — |
| R13b | Mesmo item: "o APK da `homolog` do Mobile ainda está em demonstração, por decisão do Jean" | sai | sai | Estado datado e provavelmente velho: o Mobile tem ADRs "login real ligado" e "demonstração com sessão" de 03/10. Verificar antes de qualquer menção (Pergunta 12) | ADRs do Mobile | — |
| R14 | Versão e datas › "a versão do C7 é a do Ctrl-e, três números (hoje `6.6.0`); a `homolog` corresponde; publicação por pasta de versão no cdn" | verdade:infra/versoes-e-branches.md | consolidar | Regra de versionamento. Consolidar com D21 e `Ctrle7Api/docs/implantacao/README.md` item 15 (quatro números não é aceito pelo endereço) | D21; `implantacao/README.md` | Linux PROJETOS §2 detalha as branches `6.5.9`, `6.6.0`: ver L5 |
| R15 | Versão e datas › "a API trabalha na hora de parede da loja, um fuso só (`OS3_FUSO`); testes de data do Mobile rodam em Brasília" | verdade:arquitetura/hora-de-parede.md | consolidar | Padrão que vale para os três (o Web e o Mobile têm o mesmo princípio). Consolidar com os ADRs `api-trabalha-em-hora-de-parede-da-loja` (Api), `fuso-hora-de-parede-da-loja` (Web), `carimbos-em-hora-de-parede` (Mobile). A frase do teste do Mobile sai (já está no `CLAUDE.md` do Mobile) | Os três ADRs; `Ctrle7Mobile/CLAUDE.md` | — |

---

## 4. `docs/.IA/ARMADILHAS.md` (115 linhas, por item)

Destino padrão das armadilhas que atravessam repositórios: `.IA` do Api, em uma ou duas linhas e com ponteiro. O Linux tem `ARMADILHAS.md` de 255 linhas (§A stack legada e §B máquina); a VPS é a destilação.

| # | Origem (título do item) | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| A1 | Servidor ou base de teste não respondem (VPN dividida) | IA-Api:ARMADILHAS | reescrever-curto | Faz perder tempo (timeout). Reduzir a: sintoma, causa (VPN dividida: só redes internas passam) e `openvpn3 sessions-list` | A regra "só o Jean liga" já está em C4 | Linux REDE-VPN.md (67 linhas) tem rotas e IPs: vão para `environment/` local, nunca para o repositório |
| A2 | Comando num servidor interno tem efeito de produção | raiz:CLAUDE.md | fica | Já é bullet "Servidores da Rein" em C4; o item da ARMADILHAS sai | C4 | — |
| A3 | Servidor continua servindo a API antiga (opcache do PHP-FPM) | IA-Api:ARMADILHAS | reescrever-curto | Deploy é "ambiente compartilhado" e vai para a `.IA` do Api. Uma linha: sintoma e "reload do php-fpm é do Jean", com ponteiro para `docs/implantacao/` | `Ctrle7Api/docs/implantacao/instalacao.md` (menciona opcache) | — |
| A4 | 500 por permissão no cache em arquivo | IA-Api:ARMADILHAS | reescrever-curto | Idem A3. Uma linha: dono e permissão de `storage/` depois de publicar ou rodar `artisan` | `implantacao/instalacao.md:352` ("Pastas novas do cache em arquivo") já explica | — |
| A5 | O Ctrl-e pede login dentro do quadro do C7 | IA-Api:ARMADILHAS | reescrever-curto | Quem testar por IP ou porta à parte cai nisto. Duas linhas: cookie sem `SameSite=None` não viaja em quadro de outro site; testar sempre pelo cdn | `implantacao/README.md:134` e item 13 | — |
| A6 | Mudança à mão na configuração da instalação some (Styles) | IA-Api:ARMADILHAS | reescrever-curto | Armadilha real do ambiente compartilhado. Uma linha: o `Styles` é `master`-único e sincroniza em todos os servidores | `implantacao/instalacao.md:581` | O Linux repete em PROJETOS §1 (`styles/`) |
| A7 | Botão AllFiscal dá 404 na instalação de teste | IA-Api:ARMADILHAS | reescrever-curto | Evita tratar como defeito do C7. Duas linhas | `Ctrle7Api/docs/.IA/decisoes/2026-10-03-menu-do-ctrl-e-na-api.md` (catálogo) | O Linux nomeia o `teste05`; a VPS disse "instalação de teste": correto manter sem nome |
| A8 | Testes de data do Mobile falham nesta VPS (UTC) | sai | sai | O comando (`env TZ=America/Sao_Paulo npm test`) e o `npm run verificar` já estão no `CLAUDE.md` e na `ARMADILHAS` do Mobile. O fato "esta VPS está em UTC" vai para `environment/` desta máquina | `Ctrle7Mobile/CLAUDE.md`, `docs/.IA/ARMADILHAS.md` | — |
| A9 | A Api não roda com o PHP do host (contêiner `ctrle7-php85-test`, `-u`, `HOME`) | sai | sai | O comando exato e o `-u` estão no `CLAUDE.md` do Api. "Host tem PHP 8.3 e não tem ddev" é desta máquina e vai para `environment/` | `Ctrle7Api/CLAUDE.md` (Comandos e armadilhas) | — |
| A10 | A sessão não encerra por causa de um contêiner (hook nada-rodando) | sai | sai | Garantido por hook e descrito no `CLAUDE.md` do Api ("Regras de ouro") | `Ctrle7Api/CLAUDE.md` | — |
| A11 | `beforeEach` isola a variável de ambiente, mas não o que já foi lido (`config()->set`) | IA-Api:ARMADILHAS | consolidar | É armadilha de teste do Api. Consolidar numa só com "Variável do `.env` muda o resultado da suíte" (já na `.IA` do Api) | A parte do `GIT_COMMIT_SHA` já está lá; falta a regra "use `config()->set` no corpo do teste" | O Linux não tem este item (é novo na VPS) |
| A12 | `pgrep -f`/`pkill -f` acham o próprio shell | sai:metodo | sai | Vale em qualquer projeto desta máquina, não é do C7. É armadilha de brief para agente; mora nas regras de brief da Mikoshi e na memória global. Alternativa: 1 linha na `.IA` do Api (Pergunta 8) | Decisão D07 (já tratava `pgrep`) | Linux ARMADILHAS §B tem o mesmo item |
| A13 | `vendor` inteiro por link numa worktree testa o código errado | IA-Api:ARMADILHAS | reescrever-curto | É específico do Composer do Api e custa tentativa. Reduzir a 2 linhas: `vendor` real com link por pacote e `composer dump-autoload` | Não está em nenhum repositório (conferido) | Linux §B tem o item com mais passos (também sobre `node_modules` bastar no front) |
| A14 | Branch errada no legado | IA-Api:ARMADILHAS | reescrever-curto | Quem lê o Ctrle e o Core precisa saber qual branch vale e que `master` é backup. Uma linha, com ponteiro para `infra/versoes-e-branches.md` | M3a, R14 | Linux diz também "clone do Core vem em `master` de 2022" e "Thanos vale pela `dev`", "Retaguarda: branch = ambiente": não aplicam ao C7 (L5) |
| A15 | Família, grupo e subgrupo deslocados | sai | sai | A Api não consulta classificação de produto (o único "subgrupo" no código é do catálogo de menu, conferido por `git grep`). Reabrir se o catálogo de peças passar a filtrar por classificação | — | Linux ARMADILHAS §A tem a versão longa (medição de 3.562 produtos): ver L9 |
| A16 | Duas gerações de OS vivas no Ctrl-e (V1 `OSN`, V2 `os`, `rat` desligada) | IA-Api:ARMADILHAS | reescrever-curto | Erro comum de quem lê o legado. Duas linhas; o termo vai também ao glossário (G10) | `Ctrle7Api/docs/decisoes/integracao.md` (OS V1/V2) e `vinculo-ctrle.md` (`temp_osn`/`cabmov_osn`) | Linux traz a prova (classe única `ordemservico.php` bifurcando por `$this->versao`), RMA com duas telas e o ALTER TABLE dinâmico: ver L9 |
| A17 | `grep` não acha quem escreve na tabela (`preparaSQL`, nome montado, `<?php exit;`) | IA-Api:ARMADILHAS | reescrever-curto | Só quem audita o legado cai nisto, mas custa caro e o fato não está em nenhum repositório. Duas linhas | Não está em repositório | Linux detalha em 3 itens (121+ arquivos, `os_perfil` com 292 linhas, scripts com `exit;`) |
| A18 | Encoding na fronteira (Ctrl-e `latin1`, resto `utf8`) | IA-Api:ARMADILHAS | reescrever-curto | Uma linha com ponteiro: o contrato (`App::utf8()`/`latin1()`) é de `integracoes/ctrle-legado.md` | `Ctrle7Api/docs/integracao/api-legado.md:124` e `implantacao/instalacao.md:111` | — |
| A19 | Comportamento desligado por comentário (Core); nome `receivEvent`/`receiveEvent` | IA-Api:ARMADILHAS | reescrever-curto | Só a primeira metade importa ao C7: "ler o chamador, não só a definição" ao investigar o Core. A nota do nome do método de evento sai (o C7 não usa eventos) | — | Linux tem a lista de casos (`NFe.php`, `Estoque.php`…): deixar |

---

## 5. `docs/.IA/GLOSSARIO.md` (42 linhas, por grupo de termos)

Destino geral: `verdade:glossario.md`. O Linux tem um glossário de 69 linhas sobre a stack legada (outros termos). Os termos do C7 só existem na VPS.

| # | Origem (termos) | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| G1 | **C7 / Ctrl-e 7**, **OS Campo** | verdade:glossario.md | mover | Termos do produto | `CLAUDE.md` raiz (abertura) | — |
| G2 | **Ctrl-e 2.0 · Campo / protótipo** | verdade:glossario.md | reescrever-curto | Mantém o termo (explica por que "2.0" aparece em texto antigo), mas sem "GitHub pessoal do Jean" nem "não se toca" (instrução, não definição) | — | — |
| G3 | **Cliente-piloto**, **Gestor, atendente, técnico** | verdade:glossario.md | mover | Papéis do domínio. A regra "o nome real nunca entra" fica no `CLAUDE.md` (C4) | `Ctrle7Api/CLAUDE.md` | — |
| G4 | **Tipo de OS**, **Atividade**, **Projeto** | verdade:glossario.md | consolidar | Definições do domínio que a `.IA` do Api já traz em "Vocabulário" (vai para `produto/`). Aqui fica uma linha por termo, com ponteiro | `Ctrle7Api/docs/.IA/REGRAS-NEGOCIO.md` § Vocabulário | — |
| G5 | **Faturar** | verdade:glossario.md | reescrever-curto | Tirar "hoje" e o "depende de método da equipe"; apontar para `produto/faturamento.md` (R3) | R3 | — |
| G6 | **`os3_`**, **Perfil real / demonstração** (`FONTE_DADOS`) | verdade:glossario.md | consolidar | Nomes que confundem quem chega. Uma linha cada, apontando para `integracoes/ctrle-legado.md` e `infra/` | R12, R13a; `Ctrle7Api/CLAUDE.md` | — |
| G7 | **Casca**, **Quadro / modo embutido** | verdade:glossario.md | mover | Termos do Web | ADRs do Web `casca-com-barra-lateral`, `quadro-do-ctrle-legado-em-iframe` | — |
| G8 | **Handoff**, **`api/v1` do Ctrl-e** | verdade:glossario.md | mover | Termos de integração | `integracoes/sessao-handoff.md` | — |
| G9 | **Ctrl-e**, **`ctrle5`** | verdade:glossario.md | mover | Termos do legado que o C7 usa. Tirar "nos documentos de sessão, C6" se o `sessao-handoff.md` não usar essa grafia | M3b | Linux explica "Ctrl-e 5", "Ctrl-e 6" (3 usos) e "Octopus": ver L10 |
| G10 | **OS V1 / OS V2**, **Pendência**, **Movimento, capa, `numcapa`**, **MOV 4** | verdade:glossario.md | mover | Vocabulário do ERP necessário para ler a integração | A16, R10 | — |
| G11 | **Core**, **Auth**, **Retaguarda**, **AllFiscal**, **Styles**, **cdn**, **`homolog`** | verdade:glossario.md | mover | Sistemas e lugares citados nas integrações e na infra | D01, D02, A6, A7 | Linux tem versões longas (Core, Auth, Retaguarda): a curta da VPS basta |
| G12 | **Thanos / Visão** ("fora desta pasta") | sai | sai | O C7 não toca nesses serviços; um termo "fora do escopo" só ocupa lugar | — | Linux define Thanos, Visão, Friday em detalhe (legado) |

---

## 6. `docs/.IA/decisoes/` (27 ADRs, por arquivo)

Critério: decisão de produto, arquitetura, integração ou infra do C7 → base da verdade (`mover`, corpo intacto). Regra de desenvolvimento de que um agente precisa → `.IA` do Api. Método de trabalho com IA → `sai:metodo`, indicando onde a regra já vive. Layout da máquina Linux ou do protótipo → `sai`.

| # | Origem (arquivo) | Destino | Ação | Motivo | Duplica / repete | Só no Linux / diverge |
|---|---|---|---|---|---|---|
| D01 | `2026-09-02-allfiscal-descontinuado-pelo-core.md` | verdade:decisoes/ | mover | Decisão da gestão, aceita, que explica por que o botão AllFiscal do menu não funciona e que o Core é o caminho fiscal. Acrescentar `Status: aceita`; o corpo cita o clone `allfiscal/Allfiscal/` do Linux (não existe na VPS), mas ADR não se edita | A7, G11 | Igual nas duas máquinas |
| D02 | `2026-09-02-core-e-integrador-nao-sucessor-do-ctrle.md` | verdade:decisoes/ | mover | Decisão da gestão, aceita, que evita a leitura errada do Core. Base de `integracoes/core.md` | G11, M2b | Igual |
| D03 | `2026-09-14-documentacao-do-campo-vive-no-prototipo.md` | sai | sai | Fala da pasta `rein/docs/` e de `osfield/` do Linux e do protótipo, que não são o C7 nem existem na VPS | — | Igual |
| D04 | `2026-09-16-execucao-por-subagente-sonnet.md` | sai:metodo | sai | Como os agentes trabalham. Vive na metodologia da Arquiteta (executor de fase) e nas regras de brief da Mikoshi | — | Igual |
| D05 | `2026-09-21-ctrle7-em-tres-repositorios-no-azure.md` | verdade:decisoes/ | mover | Arquitetura aceita: três repositórios, Api Laravel, Web Vue, Mobile React Native, `homolog`/`master`. É a base de `arquitetura/visao-geral.md` | ADRs do Mobile (`react-native-em-vez-de-capacitor`) e do Web (`repositorio-separado-do-prototipo`) | Igual |
| D06 | `2026-09-21-padrao-ia-para-todo-repositorio.md` (Status: superada por ia-enxuta) | sai:metodo | sai | Padrão de IA; superada. Hoje vive na skill `padrao-ia` | D26 | Diverge: VPS acrescentou a linha `Status: superada por 2026-10-19-ia-enxuta-no-projeto.md`; corpo igual |
| D07 | `2026-09-25-subagente-de-fase-nao-abre-subagente.md` | sai:metodo | sai | Regra de execução de agentes; vive na metodologia da Arquiteta e nos briefs | A12 | Igual |
| D08 | `2026-09-26-code-review-no-opus-mais-atual-e-guardrails-por-hook.md` (superada em parte por D27) | sai:metodo | sai | Escolha de modelo e hooks de review; método. Os hooks vivem em `.claude/hooks/` de cada repositório | Cópia da regra no `CLAUDE.md` de cada repositório | Diverge: VPS acrescentou `Status: superada em parte por 2026-10-19-quem-edita-a-ia-e-os-dois-reviews.md — …`; corpo igual |
| D09 | `2026-09-26-fable-planeja-e-monta-a-documentacao.md` (superada por D26) | sai:metodo | sai | Era exceção de uma limpeza datada; método | D04 | Diverge: VPS acrescentou `Status: superada por …ia-enxuta-no-projeto.md`; corpo igual |
| D10 | `2026-09-26-guia-de-infra-do-ctrle7-fica-em-ctrle7.md` (superada por D20) | sai | sai | Fala de `rein/ctrle7/INFRA.md`, que hoje é só apontador no Linux e não existe na VPS. O guia de infra mora em `Ctrle7Api/docs/implantacao/` | — | Diverge: VPS acrescentou `Status: superada por 2026-10-05-documentacao-fonte-unica-no-git.md`; corpo igual |
| D11 | `2026-09-26-padrao-ia-nos-legados-fica-para-depois.md` (sem linha Status) | sai:metodo | sai | Decide quando aplicar o padrão de IA nos legados. A restrição que importa (Ctrle e Core só leitura, `push` no Core publica) já está em C4 | C4 | Igual |
| D12 | `2026-09-26-padronizar-antes-de-evoluir.md` (superada por D26) | sai:metodo | sai | Prioridade de uma fase de limpeza, datada | — | Diverge: VPS acrescentou `Status: superada por …ia-enxuta-no-projeto.md`; corpo igual |
| D13 | `2026-09-26-pasta-oficial-do-ctrle7-e-prototipo-intocado.md` | sai | sai | Layout das pastas do Linux (`rein/ctrle7/`, bundles, `_descartar…`); na VPS os repositórios estão direto na raiz. A regra "o protótipo não se toca" é do protótipo | D15 | Igual |
| D14 | `2026-09-26-raiz-sem-git-com-ia-propria.md` (superada por D26) | sai:metodo | sai | Estrutura de `.IA` da raiz que o padrão novo substitui. O fato "a raiz não é repositório" já está no padrão §5 | D26 | Diverge: VPS acrescentou `Status: superada por …ia-enxuta-no-projeto.md`; corpo igual |
| D15 | `2026-09-26-soltos-da-raiz-vao-para-arquivo.md` | sai | sai | Arrumação de arquivos soltos no Linux (`_arquivo/`) | — | Igual; só faz sentido no Linux |
| D16 | `2026-09-26-superficie-de-contrato-no-review-por-diff.md` | sai:metodo | sai | Critério de review. A regra de desenvolvimento ("a Api primeiro, consumidores acompanham") já está em C3/R6a e em `Ctrle7Api/CLAUDE.md` | R6a, R6b; skills `code-review-ctrle7-*` | Igual |
| D17 | `2026-09-27-garantia-por-maquina-e-contra-regressao-acidental.md` | IA-Api:decisoes | mover | Decisão de desenvolvimento (o que lint, teste e hook prometem) de que um agente precisa. As ADRs `fronteira-da-garantia-por-maquina` do Api, `fronteira-das-garantias` do Web e `src-so-esm-e-tsx` do Mobile a citam pelo nome da raiz | Citada em 3 ADRs e em skills de review dos repositórios | Igual |
| D18 | `2026-09-30-prestacao-de-contas-no-prototipo-dev.md` | sai | sai | Decide onde demonstrar uma ideia (protótipo, `develop`). A regra de produto (OS gera N movimentos) não está registrada no C7: se for entrar, é regra nova do produto (Pergunta 13) | — | Igual |
| D19 | `2026-10-05-branch-de-producao-como-base.md` (superada por D21) | historico | mover | Produto/infra superada, que o ADR `menu-do-ctrl-e-na-api` do Api cita pelo nome; entra em `decisoes/` com `Status: superada por 2026-10-06-branch-padrao-6.6.0.md` | Citada em `Ctrle7Api/docs/.IA/decisoes/2026-10-03-menu-do-ctrl-e-na-api.md:92` | Diverge: VPS acrescentou a linha de Status; corpo igual |
| D20 | `2026-10-05-documentacao-fonte-unica-no-git.md` (sem linha Status) | sai:metodo | sai | Oito regras de documentação (git como fonte, README de sete seções, `docs/implantacao/`, hoje×alvo). Regras 1, 2, 5 e 8 foram absorvidas pelo padrão `padrao-ia` §3 e §6; a regra 6 já caiu (D26). Conferir se "README de sete seções" tem dono (Pergunta 14) | D26 (ressalva da regra 6) | Igual |
| D21 | `2026-10-06-branch-padrao-6.6.0.md` | verdade:decisoes/ | mover | Infra aceita: branch padrão do Ctrl-e e do Core. Citada no ADR `menu-do-ctrl-e-na-api` do Api. Ficou desatualizada em um ponto (Ctrle trabalha na `6.6.0.1`): precisa de ADR novo antes ou junto (Pergunta 4). A seção "Consequências" traz tarefas de ontem; não se edita | M3a, R14; ADR do menu | Igual |
| D22 | `2026-10-14-review-proporcional-ao-que-mudou.md` (superada em parte por D27) | sai:metodo | sai | Como o review decide o que rodar; método. Cada repositório já tem a sua cópia aplicada em `docs/.IA/decisoes/` | Cópias nos três repositórios, que citam a da raiz | Diverge: VPS acrescentou `Status: superada em parte por …quem-edita-a-ia-e-os-dois-reviews.md — …`; corpo igual |
| D23 | `2026-10-15-c7-consome-metodos-da-jennifer.md` | verdade:decisoes/ | mover | Integração aceita: o C7 só consome métodos feitos pela equipe do Ctrl-e. É o fundamento de `integracoes/metodos-do-ctrle.md`. **Problemas:** o nome da pessoa está no título, no arquivo e no corpo, e a seção Consequências traz hashes, clientes de teste e um stash local (Pergunta 1) | R2, R3 | Igual |
| D24a | `2026-10-16-sessao-e-metodos-do-ctrle-para-o-c7.md`, itens 2, 3, 4, 6, 7 e 8 (código do usuário fora da requisição, validade, permissões depois, MOV 4 fixo, erro com motivo, movimento vinculado) | verdade:decisoes/ | dividir | Decisões de integração e sessão em vigor. O item 6 (MOV 4 fixo) supera em parte `Ctrle7Api/docs/decisoes/integracao.md` §1 e pede ADR novo (Pergunta 5) | R7, R8, R10, R11; `autenticacao-e-autorizacao.md` já traz 12 h/90 dias | `ctrle7/SESSAO.md` e a ata `ctrle7/reunioes/2026-10-16-sessao-integracao.md` (Linux) são a fonte; não existem na VPS |
| D24b | Mesmo arquivo, itens 1, 5, 9 e a seção "Em aberto" (documento antes de implementar, pausa dos métodos de escrita, "nova fase: ir mais devagar", perguntas pendentes, achado de `api_sessao.token` em claro) | sai | sai | Processo, estado e pendência. O achado de segurança (`token` em claro na `6.6.0.1`) vai para o backlog, não para a base | — | Idem; o link para artefato privado do claude.ai também não entra |
| D25 | `2026-10-19-duas-bases-hibrido.md` (aceita) | sai:metodo | sai | Decisão do método de documentação; hoje vive na skill `padrao-ia` e na cópia do Api | `Ctrle7Api/docs/.IA/decisoes/2026-10-19-duas-bases-e-docs-protegidos.md` | Igual |
| D26 | `2026-10-19-ia-enxuta-no-projeto.md` (aceita; superada em parte por D27) | sai:metodo | sai | Estrutura da `.IA` da raiz, que deixa de existir. O Api já tem `2026-10-19-ia-enxuta.md` | `Ctrle7Api/docs/.IA/decisoes/2026-10-19-ia-enxuta.md` | **Só na VPS:** o Linux não tem este arquivo (tem `duas-bases-de-documentacao`) |
| D27 | `2026-10-19-quem-edita-a-ia-e-os-dois-reviews.md` (aceita) | sai:metodo | sai | Quem edita a `.IA` e os dois reviews; método da Arquiteta. Vive no `CLAUDE.md` de cada repositório e na skill `padrao-ia` | `Ctrle7Api/CLAUDE.md` | Igual |

---

## 7. Só no Linux, e ainda vale (o que a VPS perdeu na destilação)

Quase tudo o que o Linux tem a mais é diário (`ANDAMENTO` 570 linhas, `PENDENCIAS` 256, `PERGUNTAS-GESTOR` 363, `historico/`, `referencias/` 809 linhas), inventário da stack legada (`MAPA`, `SISTEMAS`, `PROJETOS`) ou material do método (`CONTEXTO` §3). Eles não vêm. Os fatos abaixo valem e merecem decisão.

| # | Fato só no Linux | Onde está | Recomendação |
|---|---|---|---|
| L1 | Identidade git local obrigatória em todo projeto da Rein (nome e e-mail pessoais), porque o git global da máquina é de outra empresa | `CLAUDE.md` do Linux; PROJETOS §3 | Vale só para a máquina Linux: `environment/` local dela. O e-mail pessoal não deve entrar em arquivo versionado nem na VPS por engano (Pergunta 9) |
| L2 | "Nunca commitar `Ctrle/includes/definitions.php`", acesso do Windows ao Ctrle só por túnel SSH | PROJETOS §3, `CLAUDE.md` do Linux | Ctrle é só leitura na VPS: não se aplica. Ficar no `environment/` do Linux |
| L3 | Dumps com dado real ficam em `~/Documentos/rein-dumps/` (chmod 600), nunca em `rein/` (docroot do nginx local) | PROJETOS §3 | `environment/` do Linux |
| L4 | `Ctrle/api/v1/` é versionada na `6.6.0.1` desde a `navegacao-c7`; a `6.6.0` não a tem | PROJETOS §3 | **Trazer** para `infra/versoes-e-branches.md` (uma frase): explica por que o C7 depende da `6.6.0.1` |
| L5 | `Ctrle`: `master` é backup interno (5.203 commits atrás da `6.5.9`), `6.5.9` é produção, telas como `movimentosnovo.php` só existem da `6.6.0` em diante. Thanos vale pela `dev`; Retaguarda: branch = ambiente | PROJETOS §1, MAPA §1 | Só a primeira metade importa ao C7 e já está em A14 e D21. Thanos e Retaguarda: deixar |
| L6 | Contrato do Auth: `GET auth…/api/Common/Cliente/Get?strDatabaseCtrle=`, campos `address`/`core`/`ctrle5`/`allfiscal`, cache dos dois lados, endereço-mestre em `CadGeralDadosRein`; `address` NÃO é o Ctrl-e; `gerUrlSistema()` é obsoleta | MAPA §2 | **Trazer** em 1 parágrafo para `integracoes/ctrle-legado.md`, só os campos que o C7 usa (`ctrle5`). `Ctrle7Api/docs/decisoes/integracao.md` já lista os campos do Auth |
| L7 | `ctrle7/SESSAO.md` (329 linhas, fluxo de sessão Ctrl-e 6, C7 e app), `ctrle7/METODOS-CTRLE.md` (99 linhas, controle dos métodos pedidos à equipe do Ctrl-e), `ctrle7/IMPEDIMENTOS.md` (51), atas em `ctrle7/reunioes/` | `~/Documentos/rein/ctrle7/` (Linux) | **São a fonte real de `integracoes/sessao-handoff.md` e `integracoes/metodos-do-ctrle.md`.** Não existem na VPS nem no Api. Fora do alcance deste mapa (não é `.IA` nem `CLAUDE.md`), mas o mapa do Api precisa deles |
| L8 | A OS V2 do Ctrl-e nasce como pendência de venda (tipo de movimento 75) e o fechamento financeiro está em `movenda::finalizar_venda()` → `movcaixa` | SISTEMAS §4 | Já coberto por `Ctrle7Api/docs/integracao/api-legado.md` e `integracao.md`. Não trazer |
| L9 | Armadilhas do legado com prova: família/grupo/subgrupo (medição em 3.562 produtos), duas gerações de OS (classe única bifurcando por `$this->versao`; RMA com duas telas; ALTER TABLE dinâmico que cria colunas físicas, "não replicar"), `preparaSQL` em 121+ arquivos, `os_perfil` montado em tempo de execução | ARMADILHAS §A | Já resumidas em A16 e A17. O "não replicar o ALTER TABLE dinâmico" é a única linha que vale acrescentar em A16 |
| L10 | Termos: "Ctrl-e 6" (3 usos), Octopus, Friday, Spider, Ctrl-i, Integrador Java, econet, EPEC, Coligada, kit, `c1/c5/c7`, atualizador, Pipefy | GLOSSARIO (Linux) | Deixar fora, exceto "Ctrl-e 6" se o `sessao-handoff.md` usar o termo, e "atualizador" (uma frase: o `push` no Core publica em produção), que já está em C4 |
| L11 | Armadilhas só do Linux: worktree de subagente nasce no cwd da sessão; `vite preview` velho preso na porta; captura mobile no Chrome headless não é mobile; Chromes órfãos | ARMADILHAS §B | `sai:metodo` (brief de subagente) ou `environment/` do Linux. Não são do C7 |
| L12 | Riscos R1 a R29 do Core e do Ctrl-e (modo dev liga em produção, endpoint que apaga o banco do cliente, credenciais versionadas, cache de endereço de 24 dias) | PENDENCIAS §1, ARMADILHAS §A | Não são do C7 e o Core é só leitura. São achados de segurança para a gestão da Rein: backlog, não documentação (Pergunta 7) |
| L13 | Regras de método: caracterização antes de refatorar, validar contra a base real, conferência visual (Web por captura, Mobile no aparelho), relatório final com evidência | CONTEXTO §3 | `sai:metodo`: vivem nas skills `dev-ctrle7-*` e na metodologia da Arquiteta |
| L14 | `PADRAO-IA.md` e `PADRAO-IA-review.md` na raiz; `.claude/skills/skill-rein`, agentes e hooks da raiz | Linux | Fora de `docs/.IA`; o padrão novo vive na skill `padrao-ia`. A raiz da VPS nem tem `.claude/` |

### As 8 ADRs que divergem entre VPS e Linux

Em todas, a diferença é uma única linha `Status:` (e a linha em branco depois) que a VPS acrescentou; o corpo é idêntico. Além delas, o Linux tem `2026-10-19-duas-bases-de-documentacao.md` (superada por D25, `sai:metodo`) e a VPS tem `2026-10-19-ia-enxuta-no-projeto.md` (D26).

| ADR | O que a VPS acrescentou |
|---|---|
| `2026-09-21-padrao-ia-para-todo-repositorio` | `Status: superada por 2026-10-19-ia-enxuta-no-projeto.md` |
| `2026-09-26-code-review-no-opus-mais-atual-e-guardrails-por-hook` | `Status: superada em parte por …quem-edita-a-ia-e-os-dois-reviews.md` (o checklist deste revisor não vale no review por fase; o relatório não mora mais em `docs/.IA/revisoes/`) |
| `2026-09-26-fable-planeja-e-monta-a-documentacao` | `Status: superada por …ia-enxuta-no-projeto.md` |
| `2026-09-26-guia-de-infra-do-ctrle7-fica-em-ctrle7` | `Status: superada por 2026-10-05-documentacao-fonte-unica-no-git.md` |
| `2026-09-26-padronizar-antes-de-evoluir` | `Status: superada por …ia-enxuta-no-projeto.md` |
| `2026-09-26-raiz-sem-git-com-ia-propria` | `Status: superada por …ia-enxuta-no-projeto.md` |
| `2026-10-05-branch-de-producao-como-base` | `Status: superada por 2026-10-06-branch-padrao-6.6.0.md` |
| `2026-10-14-review-proporcional-ao-que-mudou` | `Status: superada em parte por …quem-edita-a-ia-e-os-dois-reviews.md` (no review final a suíte roda inteira; a proporcionalidade segue na sessão interativa) |

Conclusão: a VPS está certa e mais atual nos 8; nenhuma divergência é de conteúdo.

---

## 8. O `CLAUDE.md` da raiz pelo molde (§9)

Hoje tem 55 linhas, abaixo do teto de 80. A estrutura já é a do molde. O que fazer:

**Fica**
- Abertura de duas frases (o REIN, o C7 como OS Campo do Ctrl-e, os três repositórios mais os dois do legado só para leitura).
- `## Repositórios`: os 5 bullets, cada um com papel, base e "só leitura" onde for. Marcar o `Ctrle7Api` como repositório-dono (base da verdade em `docs/`). Manter "nos três do C7, `master` não se toca".
- `## Como se ligam`: quem chama quem (Web e Mobile → `api/v1` da Ctrle7Api; a Api é a única porta para o Ctrl-e; o login é no Ctrl-e e o C7 recebe a identidade por token). Três a cinco linhas, com o ponteiro para `Ctrle7Api/docs/arquitetura/contrato-da-api.md` e `integracoes/`. Sai o detalhe da sonda e de `src/api/*`.
- `## Vale para todos` (uma linha cada; detalhe na `.IA` do Api):
  - VPN: só o Jean liga e desliga (fica).
  - Banco: só leitura, só metadados, na base de teste; credencial digitada pelo Jean (fica).
  - Servidores da Rein: só leitura e diagnóstico (fica).
  - Arquivos protegidos: `config.php` e `integracao.php` do Core, `.env` real, `ACESSOS.md` só leitura (fica; é segurança).
  - Ctrle e Core só leitura, sem commit, checkout, fetch nem troca de branch; `git push` no Core publica em produção (fica).
  - Git: o trabalho vai na branch da atividade, a partir da `homolog`; merge só com o ok do Jean (fica, mas sem o trecho "a Arquiteta publica a branch…", que é método).
  - Nunca em arquivo versionado: nome de cliente, de pessoa, URL ou IP, e-mail pessoal, segredo (fica).
- `## Onde está o conhecimento`: duas linhas pelo molde: base da verdade em `Ctrle7Api/docs/`; conhecimento no `CLAUDE.md` e na `docs/.IA` de cada repositório; e uma terceira para o `environment/` local desta máquina.

**Sai ou encurta**
- "Nome do produto: Ctrl-e 7 ou C7, nunca 2.0": já está no `CLAUDE.md` do Api (e dos fronts). Sugiro tirar daqui.
- "Nada rodando no fim" (`artisan serve`, `vite`, `expo`, hooks `nada-rodando`): já está em cada repositório e é imposto por hook. Tirar.
- "Esta VPS está em UTC; testes de data do Mobile pedem `TZ=America/Sao_Paulo`": fato desta máquina, já no `CLAUDE.md` do Mobile. Vai para o `environment/` da VPS.
- A frase final "Detalhe de cada item… em `docs/.IA/ARMADILHAS.md`": trocar por `Ctrle7Api/docs/.IA/ARMADILHAS.md`.
- O parágrafo longo sobre as duas bases e quem edita: é método (vive no `CLAUDE.md` de cada repositório e na skill `padrao-ia`). Fica só o ponteiro.

**Não entra**
- Identidade git, dumps e `definitions.php` (ver L1 a L3): cada máquina tem os seus no `environment/`.

Estimo que o arquivo fique em 40 a 45 linhas.

---

## 9. Perguntas para o Jean (com a minha recomendação)

1. **Nome de pessoa nos ADRs que entram.** O ADR de 15/10 tem o nome da pessoa da equipe do Ctrl-e no título, no nome do arquivo e no corpo; o de 19/10 (D25) cita o Rogério e a Jeni. A regra do projeto é usar o papel. Mover "inteiro" quebra essa regra. *Recomendo:* ao mover D23 e D24a, trocar o nome pelo papel ("a equipe do Ctrl-e") e renomear o arquivo, como mudança de redação (não de decisão), e dizer isso no cartão do merge. Eles nunca estiveram na base versionada; ainda não valeu a regra de "nunca editar".
2. **ADRs de método saem do projeto?** São 14 (`sai:metodo`), mais a `duas-bases-de-documentacao` do Linux. As regras vivem na skill `padrao-ia`, nos `CLAUDE.md` e na Mikoshi. *Recomendo:* sim, sem cópia. O histórico fica no `.backup-2026-10-19-duas-bases` da VPS e na raiz do Linux, e a decisão de método nova nasce na Mikoshi.
3. **Core, Allfiscal e "três repositórios" entram na base da verdade?** São ADRs aceitos de gestão e de arquitetura (D01, D02, D05). *Recomendo:* sim, os três, mais a superada D19 como `historico`, porque ADRs do Api a citam pelo nome.
4. **Falta o ADR da `6.6.0.1`.** O `CLAUDE.md`, o README da `.IA` e `Ctrle7Api/docs/implantacao/README.md` falam da `6.6.0.1` (criada pela Rein para o C7), mas o único ADR de branch (D21) diz `6.6.0`. *Recomendo:* a fase de documentação escreve um ADR de infra novo sobre a `6.6.0.1` junto com D21; sem isso a base nasce desatualizada.
5. **MOV 4 fixo contra `integracao.md` §1.** A decisão de 16/10 diz tipo de movimento 4 fixo; `Ctrle7Api/docs/decisoes/integracao.md` §1 diz que não existe um `codtipomov` do sistema novo e que cada tipo de OS parametriza. *Recomendo:* um ADR novo (D24a) que declare "supera em parte `integracao.md` §1", com `Status:` atualizado no antigo.
6. **Onde ficam `environment/` e `state/`.** Hoje em `docs/.IA/` da raiz. *Recomendo:* manter os dois onde estão (locais, não versionados) para não quebrar a Mikoshi; só o resto de `docs/.IA/` sai.
7. **Os riscos de segurança do Core (R1 a R29) e o `PERGUNTAS-GESTOR.md` (nunca enviado) do Linux.** Não são documentação do C7. *Recomendo:* se você ainda quer levá-los à gestão, virar itens do backlog da Mikoshi; não entram em repositório nenhum.
8. **Armadilhas genéricas de shell** (`pgrep -f`, `pkill -f`) e as de ferramenta do Linux (L11). *Recomendo:* `sai:metodo` (brief dos subagentes). Se você preferir manter uma linha onde o agente do Api a veja, A12 vai para a `.IA` do Api.
9. **Identidade git e e-mail pessoal.** Hoje só o Linux registra. *Recomendo:* `environment/` de cada máquina, nunca no `CLAUDE.md` nem em arquivo versionado.
10. **Citações a ADRs da raiz nos repositórios.** Os ADRs `menu-do-ctrl-e-na-api` (Api), `fronteira-da-garantia-por-maquina` (Api), `fronteira-das-garantias` (Web), `src-so-esm-e-tsx` (Mobile) e as skills de review citam `rein/.IA/decisoes/<nome>.md`. *Recomendo:* manter o nome do arquivo ao mover D17, D19 e D21, e deixar as citações como estão (ADR aceito não se edita); o nome resolve para o destino.
11. **A seção "Legado" do Linux (skill `skill-rein`).** A VPS já a tirou. *Recomendo:* continuar fora; Ctrle e Core são só leitura e o essencial está no `CLAUDE.md` e na `.IA` do Api.
12. **R13b (APK da `homolog` em demonstração).** Os ADRs do Mobile de 03/10 dizem "login real ligado". *Recomendo:* conferir com você e, não havendo certeza, não migrar a frase.
13. **Prestação de contas das peças da OS (D18).** O ADR só diz onde demonstrar; a regra de produto (a OS gera N movimentos e só arquiva quando as quantidades fecham) está só nos docs do protótipo. *Recomendo:* tratar como pedido de documentação de produto quando a atividade existir, não migrar o ADR.
14. **README de sete seções e `docs/implantacao/` (D20).** São regras de documentação que só esse ADR carrega. *Recomendo:* confirmar se o padrão `padrao-ia` as cobre; se não, uma linha no `CLAUDE.md` de cada repositório.
