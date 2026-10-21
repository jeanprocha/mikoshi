# Documentação do C7: a primeira versão revisada nas duas bases

> Plano de 2026-10-20. O pedido do Jean: revisar toda a documentação dos três repositórios do Ctrl-e 7 (Ctrle7Api,
> Ctrle7Web, Ctrle7Mobile), definir exatamente o que vai em cada `docs/.IA` (base de conhecimento) e no `docs/` (base
> da verdade), e montar a primeira versão revisada a partir dos documentos que já existem. O padrão é a skill
> `padrao-ia`, as duas bases no modelo híbrido de 19/10/2026.

## 1. O que existe hoje (homolog de 2026-10-19, mais a raiz do REIN)

| | Na `.IA` | No `docs/` fora da `.IA` | Na raiz do repositório |
|---|---|---|---|
| **Ctrle7Api** | `REGRAS-NEGOCIO` (223 linhas), `ARMADILHAS` (149), 46 ADRs (~3.500 linhas) | `decisoes/` com 4 documentos grandes (produto, integração, autenticação, situações de balcão: ~1.200), `implantacao/` (~1.150, com o nginx), `integracao/` (api-legado, vínculo com o Ctrl-e: ~760) | `README.md` (288), `CLAUDE.md` (89) |
| **Ctrle7Web** | `REGRAS-NEGOCIO` (144), `ARMADILHAS` (150), 36 ADRs (~2.400) | `implantacao/instalacao.md` (305) | `README.md` (199), `CLAUDE.md` (93) |
| **Ctrle7Mobile** | `REGRAS-NEGOCIO` (194), `ARMADILHAS` (162), 46 ADRs (~3.300) | `implantacao/instalacao.md` (134) | `README.md` (174), `CLAUDE.md` (116) |
| **Raiz do REIN** (sem git) | `REGRAS-NEGOCIO` (61), `ARMADILHAS` (115), `GLOSSARIO` (42), 27 ADRs | — | `CLAUDE.md` (55) |

**O que se vê no inventário:**
- **As regras de negócio** estão em quatro lugares que se sobrepõem.
- **Decisões repetidas** nos três repositórios (e às vezes na raiz): hora de parede da loja, review proporcional, "armadilhas viram critérios", status fora do `PATCH`, `POST` sem resposta que reconcilia antes de repetir.
- **Decisões que são de produto, integração ou infra** estão misturadas com decisões só de desenvolvimento (camadas, lint, estilo).
- **As duas raízes do REIN** (VPS e Linux) divergem em 8 decisões.
- **O `docs/` do Api** já é em parte uma base da verdade, mas com nomes fora do padrão (`integracao/`, `implantacao/`) e decisões agrupadas em documentos longos.

## 2. O alvo (padrao-ia §2 a §5)

**Base da verdade:** `Ctrle7Api/docs/`, a única do C7.

```
docs/
  README.md        índice: cada documento, para que serve e o Status
  produto/         o que o C7 é e faz, e as regras de negócio por domínio ("quando X, Y")
  arquitetura/     as três peças e como se ligam, o contrato da API, padrões que valem para os três
  integracoes/     um documento por sistema externo (Ctrl-e legado, sessão/handoff, Core, cdn…)
  infra/           ambientes, publicação, versões, servidores pelo papel
  decisoes/        ADR de produto, arquitetura, integração e infra
  glossario.md     os termos do domínio
```

**Base de conhecimento:** a `docs/.IA` de cada repositório (README ≤ 40 linhas, `ARMADILHAS.md`, `decisoes/` só de
desenvolvimento, `environment/` local). Sem `REGRAS-NEGOCIO.md`.

**Nos repositórios Web e Mobile:** o `docs/` fora da `.IA` guarda só o próprio guia de instalação.

**Na raiz do REIN:** fica só o `CLAUDE.md` (≤ 80 linhas), mais o `environment/` local. O conteúdo dela vai para a
base da verdade do Api ou para a `.IA` do Api (o repositório-dono), e assim as duas raízes deixam de divergir.

## 3. Como é executado

- **Cada fase de escrita (2 a 7) é uma atividade da Arquiteta na Mikoshi.** As fases são de documentação, e o pedido
  de cada uma é o bloco correspondente do mapa da fase 1. Cada uma termina no pedido de ok do merge. O cartão lista
  à parte os documentos da base da verdade, e o seu ok é a aprovação deles.
- **Destilação, nunca geração do zero** (padrao-ia §13.5). Cada documento novo nasce dos que existem. O que não se
  confirma no código de hoje não entra, e a divergência vira pendência.
- **ADR não se edita.** Uma ADR aceita que muda de base é **movida** (`git mv`, conteúdo intacto). Duplicadas viram
  uma ADR nova na base da verdade, e as antigas ganham `Status: superada por …`. ADR já superada fica onde está,
  como histórico.
- **Referências.** Mover um documento quebra os caminhos citados no código, nas skills e nos `CLAUDE.md`. A fase
  que move também atualiza cada citação, e a fase 8 confere.
- **Sem tag nova** (decisão do Jean, 2026-10-19): o histórico do git guarda o que sai, e a `ia-completa-2026-10-19`
  continua nos três repositórios.

## 4. Fases

### Fase 1 — O mapa de destino (sem mudar nada)

Uma linha por documento existente (~170 arquivos, mais as seções dos 4 `REGRAS-NEGOCIO` e dos 3 `ARMADILHAS`). Cada
linha diz o destino e o motivo em uma frase:
- `produto/<domínio>`, `arquitetura/`, `integracoes/<sistema>`, `infra/` ou `decisoes/` da base da verdade;
- `.IA/ARMADILHAS` ou `.IA/decisoes` de um repositório;
- `sai`: diário, inventário, o que o código ou um teste já diz, ou ADR superada que fica como histórico.

O mapa também marca as duplicatas que viram uma só e as divergências entre documento e código. É **aqui que se
define exatamente o que vai em cada pasta**, e você aprova o mapa antes de qualquer escrita.

- **Quem faz:** esta sessão, só lendo (subagentes Sonnet por repositório, consolidados por mim).
- **Entrega:** `docs/MAPA-DOCS-C7.md` aqui no repositório mikoshi, e a lista de perguntas que só você responde.

**Feita em 2026-10-19:** [MAPA-DOCS-C7.md](MAPA-DOCS-C7.md), aceito com todas as recomendações do §10 dele. Os
ajustes que ele trouxe estão nas fases abaixo.

### Fase 1b — O envelope deixa a migração passar

O envelope barrava mover ou apagar uma ADR existente, acrescentar `Status: aceita` e tirar o cabeçalho "Última
revisão" (mapa §8). Numa fase `documentacao: true` ele passa a aceitar essas três coisas, e só elas; o corpo continua
intocável. **Quem faz:** esta sessão, no código da Mikoshi, com teste e deploy da ponte.

### Toda atividade de migração (fases 2 a 7)

Leva, além da fase de documentação, uma **fase de implementação com review** que só troca comentários e citações
(código, skills, `README`, `.env.example`), no mesmo merge. "Regra N" vira ponteiro para `produto/`; a numeração antiga
não vai aos documentos. As pendências do mapa §7 entram no backlog do REIN antes da fase que apaga o texto.

### Fase 2 — O esqueleto da base da verdade (Api)

**Feita em 2026-10-20** (merge na `homolog`: Api `1c09a33`, Web `14bd6d3`, Mobile `0b78b57`; US$ 21,12, 18 fases,
11 delas correções). Pedido em [mapa-docs-c7/pedido-fase-2.md](mapa-docs-c7/pedido-fase-2.md).

- O `docs/README.md` (índice) e as pastas do §2.
- Os documentos que só mudam de lugar: `integracao/` vira `integracoes/` e `implantacao/` vira `infra/`, sem
  reescrever o conteúdo.
- O `glossario.md`, a partir do `GLOSSARIO` da raiz e dos glossários espalhados nos `REGRAS-NEGOCIO`.
- **Atividade:** uma, no Ctrle7Api.

### Fase 3 — As decisões

- As ADRs aceitas de produto, arquitetura, integração e infra dos três repositórios vão para
  `Ctrle7Api/docs/decisoes/`, movidas como estão (só o cabeçalho muda: `Status: aceita`, sem "Última revisão").
- As repetidas (hora de parede, status fora do `PATCH`, impedida, `POST` sem resposta) viram uma ADR nova cada; as
  antigas ficam no lugar com `Status: superada por …`.
- As da raiz (nunca versionadas): as quatro sem nome de pessoa são movidas; D23 e D24a são escritas como novas, com o
  papel no lugar do nome e a data original; e entra uma nova sobre a `6.6.0.1`.
- As 11 ADRs novas das atas de `integracao.md` e `autenticacao…` (lista no mapa §3); a do MOV 4 fixo vale sobre
  `integracao.md` §1.
- **3a feita em 2026-10-20** (Api e raiz; merge na `homolog`: Api `54e37a4`, Web `2018880`, Mobile `13c3672`; US$ 46,08,
  28 fases, 15 de retrabalho). 36 ADRs em `docs/decisoes/` (18 movidas, 5 copiadas da raiz, 13 novas); a `.IA` do Api
  com 19. No caminho: o envelope passou a contar como ADR existente só a que está em `HEAD`, e o hook de commit do
  Mobile ganhou o fuso fixo (`jest.globalSetup.js`) e o `--forceExit`. As ADRs movidas guardam no corpo "decisão do
  Jean", o endereço do cdn e o `teste04`: corpo de ADR não se edita. Pedido em
  [mapa-docs-c7/pedido-fase-3a.md](mapa-docs-c7/pedido-fase-3a.md).
- **3b feita em 2026-10-20** (Web e Mobile; merge na `homolog`: Api `064c677`, Web `22c925e`, Mobile `1414dd4`;
  US$ 30,28, 24 passos, 5 de retrabalho). `Ctrle7Api/docs/decisoes/` com 57 ADRs (19 movidas do Web e do Mobile e 2
  novas: impedida e `POST` sem resposta); a `.IA` do Web com 24 e a do Mobile com 33. No caminho, o envelope passou a
  tratar como cabeçalho as linhas `>` antes da primeira seção (o "Última revisão" em duas linhas). Pedido em
  [mapa-docs-c7/pedido-fase-3b.md](mapa-docs-c7/pedido-fase-3b.md).
- Sobras da fase 2 (2026-10-20): o `docs/README.md` diz "decisões… dadas pelo Jean" na linha do `produto.md` (vira o
  papel, ou some com a divisão); o termo "Faturar" do glossário traz estado atual ("no C7 de hoje…"), que sai quando
  `produto/` existir.
- Os 4 documentos longos de `docs/decisoes/` (produto, integração, autenticação, situações de balcão) se dividem:
  - o que é regra vai para `produto/` (na fase 4);
  - o que é contrato vai para `integracoes/` (na fase 5);
  - o que é decisão vira ADR.
- O que fica na `.IA` de cada repositório: só as decisões de desenvolvimento (camadas A1–A10 da Api, padrões de front
  W1–W6, estilo M1–M4, lint, testes).
- **Atividades:** duas — a primeira com Api e raiz, a segunda com Web e Mobile —, para o merge ficar revisável.

### Fase 4 — Produto e regras de negócio

- Os 4 `REGRAS-NEGOCIO`, o `produto.md` e as `situacoes-balcao` viram `docs/produto/`, um documento por domínio:
  - OS e projeto;
  - atividade e agenda;
  - execução no campo (formulário, fotos, assinatura, impedimento);
  - cobrança e PIX;
  - técnico e habilitação;
  - anexos;
  - sessão e acesso.
- Uma regra por item, "quando X, Y", citando onde o código a aplica e o teste que a prova.
- Corpos de ADR movida que erram o detalhe técnico (não se editam; a regra certa fica em `produto/`):
  `2026-09-26-evento-e-resposta-recusados-em-encerrada` (cita `RegistrarEventoAtividade::TRANSICOES`, hoje
  `EstadoAtividade::origensDoEvento`) e `2026-09-22-pix-tipo-obrigatorio-e-cancelado-por` (cita `validarDados`, que não
  existe no `PagamentoController`, e diz que nenhuma rota usa Resource, quando as três usam `PagamentoResource`).
- Uma regra que é só de tela (como o front mostra a coisa) não é regra de negócio: vai como armadilha ou comentário
  no front.
- Os `REGRAS-NEGOCIO.md` saem das `.IA`. As skills `dev-*` e os `CLAUDE.md` passam a apontar para `produto/`.
- **Atividades:** uma por grupo de domínios (2 ou 3). É o bloco mais sensível; vale você repassar partes ao Rogério
  ou à Jeni, se forem deles.

### Fase 5 — Integrações, arquitetura e infra

- **`integracoes/`**, no formato fixo (quem fala com quem; a porta; abrir e fechar; formato; erros; segurança; um
  exemplo): Ctrl-e legado (api-legado e vínculo), sessão e handoff do Ctrl-e para o C7, os métodos do Core/Jennifer,
  o cdn.
- **`arquitetura/`:** as três peças e como se ligam; o contrato da API (envelope `data`, a sonda de contrato); hora
  de parede da loja; os padrões que valem para os três.
- **`infra/`:** ambientes (homolog, cdn, versões por pasta), publicação, branches (`homolog`/`master`), a VPS pelo
  papel, sem IP.
- **Atividade:** uma, no Ctrle7Api.

### Fase 6 — A base de conhecimento de cada repositório

- Em cada repositório:
  - a `.IA` final pelo §4 do padrão: README ≤ 40 linhas, `ARMADILHAS` revisado e sem repetição (o que atravessa
    repositórios vai para a `.IA` do Api), `decisoes/` só de desenvolvimento;
  - o `CLAUDE.md` pelo molde (≤ 120 linhas; `CLAUDE.md` mais o README da `.IA` ≤ 160);
  - o `README.md` do repositório, para pessoas, enxuto e apontando para `docs/`.
- **Atividades:** uma por repositório, que podem correr em sequência sem esperar umas pelas outras.

### Fase 7 — A raiz do REIN

- O que restou na `.IA` da raiz vai para o Api: armadilhas de ambiente compartilhado (VPN, banco, deploy) para a
  `.IA` do Api; decisões de projeto para `decisoes/`.
- A raiz fica com o `CLAUDE.md` pelo molde de projeto (§9).
- As duas raízes (VPS e Linux) passam a ter o mesmo `CLAUDE.md`, e a divergência some.
- **Atividade:** uma, com `repositorio: "projeto"`. Na raiz não há merge; você aprova pela SPEC e pelo plano. A cópia
  para o Linux eu faço.

### Fase 8 — A conferência

Um script, sem modelo, roda nos três repositórios e confere:
- nenhum caminho citado (código, skills, `CLAUDE.md`, a própria documentação) aponta para arquivo que não existe;
- os limites de linha do padrão;
- todo documento da base da verdade com `Status:`;
- nada de diário, inventário ou "revisado contra o commit";
- nenhuma regra em dois lugares (busca por trechos repetidos).

O que falhar vira pedido de documentação. Depois, uma revisão final sua, lendo o `docs/README.md` do Api de ponta a
ponta.

## 5. Ordem, tempo e custo

- **A ordem é a do §4.** A fase 1 precisa estar aprovada antes de qualquer outra. As fases 2 e 3 vêm antes da 4 e
  da 5, porque elas criam as pastas e os nomes que as outras citam. A 6 e a 7 vêm depois que a base da verdade
  existe.
- **São 10 a 12 atividades da Arquiteta, ao todo.** Pela atividade de documentação de 19/10 (US$ 11,83 para 3
  READMEs e 4 ADRs), uma atividade grande de destilação deve ficar entre US$ 15 e 30. É uma ordem de grandeza, não
  uma promessa: medimos na primeira e ajustamos.

## 6. Perguntas para o Jean

1. **Nomes das pastas:** renomear `integracao/` para `integracoes/` e `implantacao/` para `infra/`, seguindo o
   padrão? Recomendo que sim: um nome só para tudo.
2. **Execução:** as fases 2 a 7 pela Arquiteta, com o seu ok em cada merge, como manda o padrão? A alternativa seria
   esta sessão escrever direto, mas o hook barra e o modelo perde o sentido.
3. **Outras fontes:** a documentação que vive no protótipo (`prototipo-ctrle-v2`) entra como fonte da base da
   verdade? E a `.IA` original da raiz do Linux, maior que a da VPS?
4. **Aprovação por bloco:** algum bloco precisa do ok do Rogério ou da Jeni (produto, integração com o Core)?
5. **ADR superada:** fica onde está, como histórico? Recomendo que sim: mover histórico só gera referência
   quebrada.

## 7. O resto, mais rápido (replanejado em 2026-10-20)

As etapas 2, 3a e 3b mostraram onde vai o tempo. Cada passo da Arquiteta abre uma sessão, roda o teste e passa por um
review parcial: de 2 a 3 minutos, mesmo para trocar uma linha. Ela tende a quebrar o trabalho em 20 a 28 passos, e a
SPEC gasta de 20 a 30 minutos para descobrir o que o mapa já sabe. As etapas 4 a 8 passam a ser **3 atividades e 1
script**, no lugar das 7 a 9 atividades do §4. A qualidade continua: as mesmas regras, o review final e o seu ok no
merge.

**O que muda na forma do pedido**
- **O pedido traz a descoberta pronta:** para cada documento que nasce, as fontes exatas (arquivo e seção), tiradas
  do mapa e conferidas por mim antes. A SPEC só confere.
- **O pedido fixa os passos,** com "exatamente estes N passos":
  - um passo de escrita por documento novo, em Opus;
  - o trabalho mecânico (`git rm`, citações, cabeçalhos) num passo por repositório, em Sonnet;
  - os passos de escrita rodam em paralelo, porque cada um escreve o seu arquivo.
- **Sem review por passo.** O review final, em Opus, cobre a atividade inteira.
- **Eu confiro o merge pelo git,** com o mesmo script de conferência da 3a e da 3b, antes do seu ok.

**As atividades**

| Atividade | O quê | Passos | Estimativa |
|---|---|---:|---|
| **4 — produto** | Os 8 documentos de `produto/`: OS e projeto, atividade e agenda, execução no campo, cobrança e PIX, técnico, sessão e acesso, balcão e situações, relatórios e link público. Fontes: os 4 `REGRAS-NEGOCIO`, o `decisoes/produto.md` e o `decisoes/situacoes-balcao.md`. Só o Api muda; os passos de escrita montam a tabela "regra antiga → documento e seção" para a atividade 6. Os `REGRAS-NEGOCIO.md` ficam, porque têm partes de arquitetura, integração e armadilha. | 10 (8 de escrita + glossário + índice) | US$ 25–40, 1,5–2,5 h |
| **5 — integrações, arquitetura e infra** | `integracoes/` (ctrle-legado-api, ctrle-legado-dados, sessao-handoff, metodos-do-ctrle, core-e-pix), `arquitetura/` (visao-geral, contrato-da-api, padroes-comuns), `infra/` (ambientes, publicacao, versoes-e-branches). No fim, os 4 documentos longos de `decisoes/` saem, já consumidos pelas etapas 3, 4 e 5. | ~14 (11 de escrita + índice + citações + saída dos longos) | US$ 30–45, 2–3 h |
| **6 — base de conhecimento e raiz** | Nos três repositórios: o `README` da `.IA`, as `ARMADILHAS` (as 13 da raiz vão para o Api), o `CLAUDE.md` pelo molde e o `README.md` para pessoas. Os `REGRAS-NEGOCIO.md` saem das três `.IA` (o que é armadilha vai para as `ARMADILHAS`), e o "regra N" do código vira ponteiro para `produto/`, pela tabela da atividade 4. Na raiz do REIN: o `CLAUDE.md` de projeto, e a `.IA` dela esvazia (ficam `environment/` e `state/`). | ~10 (3 por repositório + raiz) | US$ 25–35, 2 h |
| **8 — conferência** | Um script meu, só leitura, nos três repositórios: links, limites de linha, `Status:`, diário ou "revisado contra o commit", regra repetida. O que falhar vira pedido de documentação. | — | sem custo de modelo |

**Atividade 4 feita em 2026-10-20** (merge na `homolog` do Api: `eeb0781`; US$ 22,44, 15 passos, sem retrabalho, cerca
de 1h20 de execução): `docs/produto/` com 8 documentos e 102 regras. A tabela "regra antiga → seção" para a atividade 6
está em [mapa-docs-c7/tabela-regras-atividade-4.md](mapa-docs-c7/tabela-regras-atividade-4.md). Pedido em
[mapa-docs-c7/pedido-atividade-4.md](mapa-docs-c7/pedido-atividade-4.md); o da 5, em
[mapa-docs-c7/pedido-atividade-5.md](mapa-docs-c7/pedido-atividade-5.md).

**Total estimado:** de US$ 80 a 120, em 3 atividades. As etapas 2, 3a e 3b custaram US$ 97,48.

**Antes da atividade 5:** os documentos `SESSAO.md`, `METODOS-CTRLE.md` e `IMPEDIMENTOS.md`, que só existem na raiz do
Linux, vão para a VPS, em `~/projetos/rein/docs/.IA/fontes/` (local, fora de git). São a fonte de `sessao-handoff` e de
`metodos-do-ctrle`. Saem dali na atividade 6.

**Exceção decidida pelo Jean em 2026-10-21:** as atividades 5 e 6 são executadas pela sessão interativa, e não pela
Arquiteta, para irem mais rápido. A escrita é feita por subagentes Sonnet em paralelo, a revisão e a aplicação por esta
sessão, e o review final por um revisor em Opus, como o da Arquiteta. O trabalho vai numa branch dos três clones da VPS,
e o merge na `homolog` só acontece com o ok do Jean. A exceção vale só para o fim desta migração: depois, volta a regra
de que só a Arquiteta altera as duas bases. O hook `docs-protegidos`, o envelope e os `CLAUDE.md` não mudam.

**Atividades 5 e 6 feitas em 2026-10-21** (pela sessão interativa, pela exceção acima; merge por fast-forward na
`homolog`: Api `0a5a308`, Web `aaba03e`, Mobile `c0f8fb8`). 15 subagentes Sonnet escreveram em paralelo, um review final
em Opus achou 25 itens (3 bloqueios), todos corrigidos menos 2 nits aceitos, e as suítes dos três passaram (Api sem
falhas, Web `npm run verificar`, Mobile 1430/1430). A base da verdade do Api ficou completa: `produto/`, `integracoes/`,
`arquitetura/`, `infra/`, `decisoes/` (57 ADRs) e o glossário; os `REGRAS-NEGOCIO` saíram das três `.IA`. A raiz do REIN
ficou só com o `CLAUDE.md` (igual na VPS e no Linux) e o `environment/` de cada máquina; backup em
`~/projetos/rein/.backup-2026-10-21-raiz.tgz` (VPS) e `~/Documentos/rein/.backup-2026-10-21-CLAUDE.md` (Linux).

**Etapa 8:** a conferência foi o script [mapa-docs-c7/conferir-final.sh](mapa-docs-c7/conferir-final.sh), só leitura,
rodado na VPS antes do merge: Status, proibidos, links, corpo de ADR, citações mortas, limites de linha e CRLF, todos
limpos. Rode de novo quando a base mudar. As pendências que saíram dos documentos estão em
[mapa-docs-c7/pendencias-migracao.md](mapa-docs-c7/pendencias-migracao.md), para virar backlog do REIN.

Com isso, a migração terminou e volta a valer a regra: só a Arquiteta altera as duas bases.
