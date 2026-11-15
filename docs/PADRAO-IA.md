# Padrão das duas bases: a verdade e o conhecimento

Como montar e manter a **base da verdade** (`docs/`), a **base de conhecimento dos agentes** (`docs/.IA`) e o `CLAUDE.md`
de um repositório ou de um projeto. Vale para todos os repositórios e projetos do Jean. O porquê da `.IA` enxuta, com os
números e as fontes, está em `docs/PLANO-IA-ENXUTA.md`, no repositório mikoshi. A divisão em duas bases e o modelo
"o agente de documentação da Mikoshi decide e grava" foram decididos pelo Jean em 19/10/2026 e 15/11/2026.

## 1. Princípios

1. **Duas bases, dois públicos.** A base da verdade diz o que foi decidido e como o sistema funciona e se comunica,
   para pessoas e agentes. A base de conhecimento diz como trabalhar no repositório, só para agentes de
   desenvolvimento. A `.IA` aponta para a base da verdade e nunca a repete.
2. **Só o agente de documentação da Mikoshi altera as duas bases** (e o `CLAUDE.md`/`AGENTS.md`). Ele roda no fim de
   toda atividade e decide o que muda; a Arquiteta não decide documentação, só deixa notas para ele. A base da verdade
   só entra no repositório com a **aprovação de uma pessoa na tela** (§3). Nenhum outro agente ou sessão altera nenhuma
   das duas (executor de fase, revisor, sessão interativa): eles comentam o porquê no código e relatam o que acham que
   vira documentação.
3. **A `.IA` guarda só o que o código não diz**, e só o que faria o agente errar se faltasse. Antes de escrever uma
   linha, a pergunta é: *sem isto, o agente erraria?* Se a resposta for não, ela não entra. Há regra de entrada e de
   saída (§4).
4. **Verificação vale mais que instrução.** Regra que precisa valer sempre vira teste, lint ou hook, e o documento só
   aponta para ele. Texto é conselho; teste é garantia. A própria regra de quem altera as bases é garantida pelo
   envelope da Mikoshi e por hook (§12).
5. **O porquê mora junto do código,** num comentário (§10). Nenhuma das duas bases descreve o código.
6. **Nenhuma das duas é diário.** O que foi feito, quando e por quem fica no `git log` e na pasta da atividade, no
   backlog da Mikoshi. Nunca no repositório: nem andamento, nem pendência, nem relatório de review, nem plano, nem ata.
7. **Menos é mais:** cada linha lida em toda sessão custa atenção e dinheiro, e mesmo assim é seguida.

## 2. As duas bases

| | Base da verdade | Base de conhecimento |
|---|---|---|
| Onde | `docs/` (fora da `.IA`) do **repositório-dono** do projeto (§3) | `docs/.IA/` de cada repositório |
| Para quem | pessoas (gestão, devs, outras equipes) e agentes | só o agente que desenvolve no repositório |
| O que guarda | produto e as regras de negócio, arquitetura, integrações com sistemas externos, infra, decisões de produto, arquitetura, integração e infra | comandos, armadilhas, decisões só de desenvolvimento (ferramenta, teste, lint), o detalhe que o agente precisa e o ponteiro para a base da verdade |
| Quem decide | o agente de documentação, e **entra só com o ok de uma pessoa na tela** | o agente de documentação, com autonomia |
| Quem grava | o agente de documentação, na branch da atividade | o agente de documentação, depois do merge, sem pedir ok |
| Quem lê | todos | os agentes de desenvolvimento |

## 3. A base da verdade

**Onde.** Uma casa só para o que atravessa repositórios: a `docs/` do **repositório-dono** do projeto, o que fala
com os outros e com os sistemas externos. Os outros repositórios do projeto não repetem: apontam para lá. Projeto de
um repositório só: a própria `docs/`. Exemplo: no Ctrl-e 7 da REIN, a casa é `Ctrle7Api/docs/`; o Web e o Mobile
apontam para ela.

```
docs/
  README.md            índice: cada documento, para que serve e o status
  produto/             o que o sistema é e faz, e as regras de negócio ("quando X, Y")
  arquitetura/         as peças e como se ligam, padrões que valem para todos, padrão visual
  integracoes/         um documento por sistema externo (sessão, ERP, integrador, endereços…)
  infra/               ambientes, servidores (pelo papel, sem IP), publicação, versões
  decisoes/            ADR de produto, arquitetura, integração e infra (§7)
  glossario.md         só se o domínio tiver termos próprios
```

O guia de instalação de um repositório que não é o dono (por exemplo `Ctrle7Web/docs/implantacao/`) fica nele e segue
as mesmas regras.

**Regras.**

- Só entra o que está **decidido** ou em **proposta formal**. Todo documento começa com a linha
  `Status: proposta | aceita | superada por <arquivo>`.
- Descreve o "o quê" e o "porquê", nunca o código: nada de inventário de rotas, arquivos ou telas. O detalhe exato
  fica no código e nos testes de contrato, para onde o documento aponta.
- Documento de integração tem forma fixa: quem fala com quem; a porta; como se abre, se fecha e quando se pode
  abrir; formato da mensagem; erros; segurança; um exemplo.
- Sem IP, usuário, senha ou nome real de cliente.
- O código divergiu da base? É defeito ou pendência e vai para o backlog. A base não ganha nota de "ainda não
  implementado".
- Diagrama em Mermaid quando ajudar. Sem cabeçalho de "revisado contra o commit X".

**Fluxo de aprovação.**

1. O agente de documentação decide a mudança e a grava **na branch da atividade**, antes do cartão do ok do merge
   (dentro do `concluir_atividade`, depois da QA). Essa branch é a proposta: nada chega à base do repositório antes
   do passo 2.
2. O **pedido de ok do merge**, na tela de quem está no controle (normalmente o Jean), lista à parte, em "Base da
   verdade", cada documento que o merge muda. O ok do merge é a aprovação deles. Quando a aprovação precisa vir de
   outra pessoa (gestão, a equipe de outro sistema), quem está no controle repassa e responde na tela.
3. Recusado ou com ajuste pedido, o merge não acontece: o ajuste é pedido de novo pelo mesmo caminho. Se a pessoa
   devolver o merge apontando erro num documento, a Arquiteta corrige com a ferramenta `documentar` (a exceção) e o
   cartão volta.

## 4. A base de conhecimento num repositório

```
CLAUDE.md                     ≤ 120 linhas — lido em TODA sessão
AGENTS.md                     5 linhas — aponta para o CLAUDE.md
docs/.IA/
  README.md                   ≤ 40 linhas — o que é, para quem, mapa desta pasta e onde está a base da verdade
  ARMADILHAS.md               o que já fez alguém errar, e como evitar
  decisoes/AAAA-MM-DD-*.md    só decisões de desenvolvimento (ferramenta, teste, lint), uma por arquivo (ADR)
  environment/                desta máquina — NÃO versionado (.git/info/exclude)
```

- O que é lido sempre (`CLAUDE.md` mais o `README.md` da `.IA`) fica abaixo de **160 linhas** somadas. O resto é
  lido sob demanda.
- As regras de negócio moram na base da verdade (`produto/`). Se o agente precisa do detalhe de implementação de uma
  regra (onde ela está, o que já deu errado), isso é comentário no código ou item de `ARMADILHAS.md`, que aponta para a
  regra. Um `REGRAS-NEGOCIO.md` que ainda esteja na `.IA` sai dela na migração (§13).
- Não há outros arquivos. Se aparecer vontade de criar um, a pergunta é em qual destes, ou em qual pasta da base da
  verdade, ele cabe.
- **Entrada.** Um item só entra na `.IA` se passar nas três perguntas: é sobre o código deste repositório? O código,
  um comentário ou um teste ainda não diz isso? Sem isso, quem monta a SPEC ou o plano erraria?
- **Saída.** O item sai quando um teste passou a pegar (vira uma linha com o nome do teste), quando o comentário com o
  porquê foi para o código, quando o fato entrou na base da verdade (sai ou vira ponteiro). Item repetido se junta.
- **Leitoras do `ARMADILHAS.md`:** principalmente a PO e a Arquiteta, ao montar a SPEC e o plano. Cada item diz o que
  quebra ao mexer numa área, de um jeito que vire critério de aceite ou instrução de fase.
- **Tetos conferidos por máquina antes de gravar:** `ARMADILHAS.md` até 250 linhas, `CLAUDE.md` até 120, README da
  `.IA` até 40. Arquivo que já está acima do teto só pode diminuir. Quem confere é `ponte/conferencia-das-bases.mjs`;
  para medir um repositório à mão, `node scripts/conferir-bases.mjs <pasta do repositório>`.
- Decisão de processo que vale para o projeto todo (como o review proporcional) fica uma vez só, no repositório-dono;
  os outros apontam para ela e não a copiam.

## 5. Num projeto (a pasta acima dos repositórios)

```
CLAUDE.md          ≤ 80 linhas — os repositórios, como se ligam, onde está a base da verdade, o que vale para todos
```

- A base da verdade do projeto é a `docs/` do repositório-dono (§3). O conhecimento que atravessa repositórios
  (ambiente compartilhado: rede, VPN, banco, deploy) entra na `.IA` do repositório-dono, versionada.
- Repositório só leitura (referência, como o Ctrle e o Core da REIN) não tem base própria: o contrato com ele vai para
  `integracoes/` da base da verdade, e as armadilhas dele para a `.IA` do repositório-dono, em uma ou duas linhas.
- Um projeto que ainda tem `.IA` na pasta-raiz (fora de git) a mantém até a migração. Na Mikoshi, o agente de
  documentação a edita com `repositorio: "projeto"`; o que muda ali não passa por merge nem por aprovação na tela.

## 6. Onde vai cada coisa

| Apareceu na atividade | Vai para | Como |
|---|---|---|
| Decisão de produto, arquitetura, integração ou infra (nova ou mudada) | base da verdade, `decisoes/` | agente de documentação + ok do merge |
| Regra de negócio do produto (nova ou mudada) | base da verdade, `produto/` | agente de documentação + ok do merge |
| Contrato com sistema externo (rota, sessão, formato, erro) | base da verdade, `integracoes/` | agente de documentação + ok do merge |
| Ambiente, servidor, publicação, versão | base da verdade, `infra/` | agente de documentação + ok do merge |
| Decisão só de desenvolvimento (ferramenta, teste, lint) | `.IA/decisoes/` | agente de documentação, depois do merge |
| Armadilha: algo que custou tentativa ou erro | `.IA/ARMADILHAS.md` (e uma linha no `CLAUDE.md` se valer para toda sessão) | agente de documentação, depois do merge, pela regra de entrada do §4 |
| Comando novo ou mudado | `CLAUDE.md` | agente de documentação, depois do merge |
| O porquê de um trecho | comentário no código | quem escreve o código |
| Máquina, rede, estado do ambiente de teste, massa de teste | nenhuma das duas (não é `ARMADILHAS.md`) | recado ao chat do projeto, que decide se guarda na memória dele |
| Lição sobre o processo ou as ferramentas da Mikoshi | nenhuma das duas | fila de lições da plataforma, fora do repositório |
| Defeito ou lacuna conhecida | nenhuma das duas | pendência do projeto (backlog) |
| Andamento, pendência, review, plano, ata | nenhuma das duas | pasta da atividade e backlog |

| Entra numa das bases | Não entra em nenhuma |
|---|---|
| Comandos que não dá para adivinhar | Visão geral do código, árvore de pastas, lista de arquivos |
| Convenções que fogem do padrão da linguagem ou do framework | Convenções padrão ("use nomes claros", "escreva testes") |
| Regras de negócio que o código não deixa claras (na base da verdade) | O que o código já diz: contagem de rotas, inventário de telas, assinaturas |
| Decisões e o porquê delas (ADR) | Cabeçalho "revisado contra o commit X", datas de revisão |
| Armadilhas reais (na `.IA`) | Diário: andamento, pendências, relatórios de review, planos de atividade, atas |
| Contratos entre sistemas (na base da verdade) | Tutoriais, documentação de API de terceiros (use link) |
| Ponteiro para o teste ou hook que garante uma regra | A regra reescrita em prosa quando já existe teste para ela |

## 7. Formatos

**ADR** (`decisoes/AAAA-MM-DD-titulo-curto.md`, nas duas bases):

```md
# Título curto (a decisão em poucas palavras)

Status: proposta | aceita | superada por AAAA-MM-DD-outra.md

## Contexto
O problema e as forças em jogo, em poucas frases.

## Decisão
O que se decidiu, em frases completas ("Usamos X porque…").

## Consequências
O que muda, incluindo o que fica pior.
```

- Uma decisão por arquivo, com no máximo uma página.
- **Nunca se edita o corpo** de uma decisão aceita. Mudou? Escreve-se outra, e na antiga só muda a linha `Status:`
  (para `superada por <nova>.md`, ou `superada em parte por <nova>.md — <o trecho que caiu>`). Uma linha `Status:`
  só por arquivo. O envelope da Mikoshi garante isso para o agente de documentação. O histórico das decisões é a parte mais
  valiosa das duas bases.
- Só para o que é difícil de reverter ou que alguém questionaria depois. Escolha trivial não vira ADR.

**Regra de negócio** (`produto/`): uma regra por item, na forma "quando X, Y". Cita onde o código a aplica e o teste
que a prova, se houver.

**Item de `ARMADILHAS.md`:**

```md
## <o que acontece, em uma linha>
Sintoma: <como aparece>. Causa: <por quê>. Como evitar: <o que fazer>. (Teste/hook que pega: <caminho>, se houver.)
```

**`README.md` da `.IA`:** cinco linhas sobre o que é o repositório e para quem, onde está a base da verdade, depois o
mapa: uma linha por arquivo dizendo quando lê-lo.

## 8. Molde do `CLAUDE.md` de repositório

```md
# <nome do repositório>

<Uma ou duas frases: o que é e de qual projeto faz parte.>

## Comandos
- Testes: `<comando exato>` (<quanto tempo leva; como rodar só um arquivo>)
- Lint/tipos: `<comando>`
- Build: `<comando>`
- Verificação completa antes de commitar: `<comando>`

## Regras de ouro
- <regra fora do padrão> — garantida por `<teste/hook>`
- <regra fora do padrão>

## Armadilhas que mais pegam
- <uma linha cada; o detalhe fica em docs/.IA/ARMADILHAS.md>

## Onde está o conhecimento
- Base da verdade: `<repositório-dono>/docs/` (produto, arquitetura, integrações, infra, decisões).
- Base de conhecimento: `docs/.IA/README.md` (armadilhas, decisões de desenvolvimento).
- Quem altera as duas e este arquivo é o agente de documentação da Mikoshi (a da verdade com o ok do merge). O hook
  `docs-protegidos` barra as outras sessões; peça pela plataforma (uma atividade do tipo documentação).
- Relatório de review nunca fica no repositório.
- Skills: `dev-<repo>` (o padrão técnico), `code-review-<repo>` (o checklist do review final).
- Comente o PORQUÊ no código (regra, decisão, armadilha), não o "o quê".
```

**`AGENTS.md`** (para quem não lê o `CLAUDE.md`):

```md
# <nome do repositório>
As instruções para agentes estão em `CLAUDE.md`; a base da verdade em `<repositório-dono>/docs/`; o conhecimento em `docs/.IA/README.md`.
```

## 9. Molde do `CLAUDE.md` de projeto

```md
# <nome do projeto>

<O que é, para quem, em duas frases.>

## Repositórios
- `<nome>` — <papel>; base `<branch>`; <só leitura, se for>; <"repositório-dono: base da verdade em docs/", se for>
- …

## Como se ligam
<Três a cinco linhas: quem chama quem, onde está o contrato entre eles (integracoes/ da base da verdade).>

## Vale para todos
- <ambiente compartilhado: VPN, banco, deploy — uma linha cada, detalhe na .IA do repositório-dono>
- <arquivos protegidos, regras de acesso>

## Onde está o conhecimento
- Base da verdade: `<repositório-dono>/docs/`. Conhecimento: o `CLAUDE.md` e a `docs/.IA` de cada repositório.
```

## 10. Comentários no código (para as skills `dev-*`)

Comente o **porquê**, junto do trecho a que ele se aplica:

- **a regra de negócio** aplicada naquela função ("pedido cancelado não volta a aberto: regra do faturamento"), com o
  ponteiro para `produto/` quando houver;
- **a decisão,** com o nome do ADR quando houver (`// ver docs/decisoes/2026-10-18-versao-da-api-por-rota.md`);
- **a armadilha** que o trecho evita ("o Ctrl-e devolve data como texto dd/mm/aaaa, não ISO");
- **o contrato público** (PHPDoc/JSDoc) de rota, serviço e componente compartilhado: o que recebe, o que devolve, o
  que pode falhar.

Não comente o óbvio. Um comentário que repete o código envelhece e engana.

Por que funciona: o agente lê o comentário exatamente quando abre o arquivo. É contexto na hora certa, que não fica
falso em outro lugar e poupa as duas bases.

## 11. Quando as bases mudam

- **Não mudam a cada atividade.** Uma fase de implementação não escreve em nenhuma das duas: o executor escreve
  código, testes e comentários, e relata no fim da fase o que acha que vira documentação.
- **Quem altera é o agente de documentação, que roda no fim de toda atividade, em dois momentos:**
  - **antes do cartão do ok do merge** (dentro do `concluir_atividade`, depois da QA): decide, item por item, pela
    tabela do §6, o que muda na base da verdade e grava na branch da atividade;
  - **depois do merge, em segundo plano:** grava a base de conhecimento e os arquivos de instruções, sem pedir ok.
- **A Arquiteta deixa notas para ele** (`para_documentar` do `concluir_atividade`): decisões e o porquê, contrato que
  mudou, o que o review achou sobre documento. A ferramenta `documentar` dela é exceção: só corrige um documento
  depois que a pessoa devolveu o merge apontando erro nele.
- **Um pedido de documentação,** no código, é uma atividade do tipo documentação: uma pessoa (ou uma sessão
  interativa, que não edita) pede que algo vire documentação ou que um documento errado seja corrigido. A análise
  pergunta: o fato é verdade no código de hoje? O código ou um comentário já não diz isso? Já está escrito em outro
  lugar? Recusado, diz o porquê em uma linha.
- Em qualquer caso, o que é da base da verdade só entra com o ok do merge (§3).
- **A resposta padrão é "nada a documentar".** Na maioria das atividades, o código e os comentários bastam.
- **Documento desatualizado sobre o produto** (regra falsa, contrato que não vale mais, comando que não funciona) é
  defeito e se corrige pelo mesmo caminho. Documento que só ficou "menos completo" não é defeito.
- **Ao escrever:** cada fato num lugar só (o `CLAUDE.md` aponta, não repete); os tetos do §4 valem.

## 12. Garantia por máquina

**Nas sessões da Mikoshi** (executor, revisor, observador), o envelope da ponte governa:
- uma fase comum não escreve na `.IA`, no `CLAUDE.md`/`AGENTS.md` nem, no repositório que tem o hook abaixo, em
  `docs/` inteiro;
- só o agente de documentação escreve ali;
- o corpo de uma ADR que já existe não muda (§7).
A ponte marca essas sessões com `MIKOSHI_SESSAO` no ambiente.

**Nas outras sessões** (Claude Code interativo e qualquer agente que carregue as configurações do projeto), o hook
`PreToolUse` `.claude/hooks/docs-protegidos.sh` de cada repositório, ligado no `.claude/settings.json` dele, nega
escrita em `docs/`, na `.IA` e fora dela. Ele lê o Write/Edit e, por heurística, os comandos do shell. Com
`MIKOSHI_SESSAO` definida, ele deixa passar, porque quem decide é o envelope. Ter o hook é o que marca o repositório
como "de duas bases".

- **Relatório de review** nunca fica no repositório. Na Mikoshi, vai no `REVIEW.md` da atividade. Na sessão
  interativa, vai em `.claude/revisoes/`, local e fora do git, que é onde o `parar-sem-review.sh` procura.
- **Pessoa editando direto** (editor, git) não passa pelo hook.
- **Limites:** o hook não cobre o `CLAUDE.md` (lá vale a regra escrita, e o envelope nas sessões da Mikoshi). Ele
  protege contra o engano de um agente cooperativo; quem quiser burlar de propósito não é o alvo, e isso é assunto
  do review do diff.

## 13. Migrar uma documentação existente

Por blocos, com calma, e com uma pessoa revisando cada bloco antes do merge.

1. Crie a tag `ia-completa-<AAAA-MM-DD>` no repositório antes de mexer. Nada se perde: o fato antigo se recupera pela
   tag.
2. Leia a documentação atual (`docs/` e `docs/.IA`) e separe cada documento em:
   - **base da verdade:** decisões de produto, arquitetura, integração e infra ainda válidas; regras de negócio;
     contratos com sistemas externos; infra;
   - **base de conhecimento:** armadilhas reais, comandos, decisões só de desenvolvimento;
   - **sai:** diário, inventários, relatórios, planos, atas, visão geral, `PADROES*` descritivos. O que for regra vira
     teste, lint ou hook (ou fica anotado como pendência no backlog), e o que for "como fazer" vai para a skill `dev-*`.
3. A parte da base da verdade entra pelo agente de documentação e pelo ok do merge, bloco por bloco (§3). A parte da
   `.IA` segue a estrutura do §4.
4. Monte o `CLAUDE.md` pelo molde do §8 (ou §9). Confira os limites de linha.
5. **Nunca gere as bases do zero com IA:** arquivo gerado piora o trabalho do agente. O que funciona é a destilação
   revisada.
