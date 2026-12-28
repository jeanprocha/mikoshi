# Padrão das duas bases: a verdade e o conhecimento

Como montar e manter a **base da verdade** (`docs/`), a **base de conhecimento dos agentes** (`docs/.IA`) e o `CLAUDE.md` de um repositório ou de um projeto, e como as decisões
do time chegam a elas. Vale para todos os repositórios e projetos do Jean. O porquê da `.IA` enxuta está em `docs/PLANO-IA-ENXUTA.md`, no repositório mikoshi. A divisão em duas
bases foi decidida pelo Jean em 19/10 e 15/11/2026. A revisão das fontes, das decisões do time e da passada de documentação foi decidida em 21/12/2026.

## 1. Princípios

1. **Duas bases, dois públicos.** A base da verdade diz o que foi decidido e como o sistema funciona e se comunica, para pessoas e agentes. A base de conhecimento diz como
   trabalhar no repositório, só para agentes de desenvolvimento. A `.IA` aponta para a base da verdade e nunca a repete.
2. **Só o agente de documentação altera as duas bases** (e o `CLAUDE.md`/`AGENTS.md`). É um agente só, numa passada da plataforma depois da entrega (§13). A Arquiteta não decide
   documentação, só deixa notas para ele. Nenhum outro agente ou sessão altera nenhuma das duas (executor de fase, revisor, sessão interativa): eles comentam o porquê no código e
   relatam o que acham que vira documentação.
3. **A `.IA` guarda só o que o código não diz**, e só o que faria o agente errar se faltasse. Antes de escrever uma linha, a pergunta é: *sem isto, o agente erraria?* Se a
   resposta for não, ela não entra. Há regra de entrada e de saída (§7).
4. **Verificação vale mais que instrução.** Regra que precisa valer sempre vira teste, lint ou hook, e o documento só aponta para ele. Texto é conselho; teste é garantia. A
   própria regra de quem altera as bases é garantida pelo envelope da Mikoshi e por hook (§17).
5. **O porquê mora junto do código,** num comentário (§12). Nenhuma das duas bases descreve o código.
6. **Nenhuma das duas é diário.** O que foi feito, quando e por quem fica no `git log` e na pasta da atividade, no backlog da Mikoshi. Nunca no repositório: nem andamento, nem
   pendência, nem relatório de review, nem plano, nem ata.
7. **Menos é mais:** cada linha lida em toda sessão custa atenção e dinheiro, e mesmo assim é seguida.
8. **Três fontes, três autoridades.** O código na base diz o que o sistema faz. A decisão de uma pessoa diz o que ele deve fazer. A norma oficial (lei, nota técnica) diz o que é
   obrigatório. Afirmação que não aponta para uma das três não entra na base da verdade.
9. **Toda decisão tem dono, data e origem.** Quem decidiu, quando e onde (card ou atividade), com a frase literal guardada.
10. **A base nunca fica atrás sem que se saiba.** A plataforma sabe, por repositório, até onde a documentação foi conferida.
11. **Quem escreve não confere a si mesmo.** Outro agente, de contexto limpo, confere antes de publicar.
12. **O padrão tem uma fonte só.** Este texto é a skill `padrao-ia`. A conversa, o agente de documentação e o conferente leem o mesmo arquivo.

## 2. As duas bases
| | Base da verdade | Base de conhecimento |
|---|---|---|
| Onde | `docs/` (fora da `.IA`) do **repositório-dono** do projeto (§6) | `docs/.IA/` de cada repositório |
| Para quem | pessoas (gestão, devs, outras equipes) e agentes | só o agente que desenvolve no repositório |
| O que guarda | produto e as regras de negócio, arquitetura, integrações com sistemas externos, infra, decisões de produto, arquitetura, integração e infra | comandos, armadilhas, decisões só de desenvolvimento (ferramenta, teste, lint), o detalhe que o agente precisa e o ponteiro para a base da verdade |
| Quem decide e grava | o agente de documentação, na passada. Entra sozinho o que tem prova; o resto espera o ok de uma pessoa (§14) | o agente de documentação, na passada, com autonomia |
| Quem lê | todos | os agentes de desenvolvimento |

## 3. As fontes e a autoridade de cada uma
| Fonte | Onde a plataforma a lê | O que vira |
|---|---|---|
| Código que entrou na base, por merge nosso ou commit de outra equipe | O diff desde a marca do repositório (§13) | Regra em `produto/`, contrato em `integracoes/`, armadilha na `.IA` |
| Comentário no card do Azure: **a fonte única das decisões do time** | O card, lido na hora pelo número | Registro de decisão (§4) |
| Resposta dentro da atividade: pergunta, devolução de SPEC ou de plano, ok com texto | Os cartões da atividade | O porquê. Se for importante, quem decidiu escreve no card |
| Decisão dita fora do card (reunião, mensagem) | Não é lida | Só vale depois de escrita no card |
| Norma oficial | Citada no card ou na decisão | Referência (número e item), nunca cópia |
| Registro da atividade: SPEC, plano, review, QA, notas | A pasta da atividade | O porquê. Nunca o fato: a nota da Arquiteta não é fonte de fato, o diff é |

**Combinado com o time.** O que alguém julga importante (regra, decisão, o que precisa ser documentado) é escrito no card: num comentário, na resposta a uma dúvida, na análise de
um plano. Toda atividade é de um card. No fim da atividade, a documentação lê o card para decidir o que entra.

**A leitura do card.**

| Regra | O que a plataforma faz |
|---|---|
| O card é filho do item acompanhado do projeto | Quem cuida disso é a pessoa que responde pelo projeto (`time.json`, §8) |
| O número do card chega à atividade | A conversa procura no chat o código do card (o que o Jean disse na abertura, o nome da sessão) e o leva no pedido; a plataforma o guarda na atividade. Pode não existir: a atividade segue sem card e o fecho diz isso |
| A documentação lê o card na hora | No fim da atividade, pelo número, direto no Azure |
| Lê todos os comentários | Sem corte pelos mais recentes |
| Lê imagens e anexos | Certas coisas o time mostra por imagem. Vídeo não dá para ler: fica marcado como não lido |
| Falha de leitura trava a atividade | Avisa o Jean na hora. Nada é documentado sem o card |
| Comentário que chega depois da conclusão | O Jean pede no chat "leia o card tal e avalie se precisa documentar". Não há disparo automático |

## 4. Decisões do time

**4.1 O que conta.** É decisão a fala que muda o que o sistema faz ou deixa de fazer, fixa o escopo de uma task (faz, não faz, fica para depois), interpreta uma norma ou muda
como trabalhamos. Não é decisão: validação ("ok, testado"), agradecimento, agenda. Na dúvida, conta, e vai ao Jean (§14).

**4.2 Três tipos, três casas.**

| Tipo | Exemplo real | Casa |
|---|---|---|
| Regra do produto | "o ICMS não deve ser informado na nota de débito" (Rogério, card 22678, 17/12) | Base da verdade: a regra em `produto/` ou `integracoes/`, com a origem na própria linha |
| Escopo da task | "pontos 4 e 5 desconsiderar, se precisarmos abriremos nova task" (Rogério, card 22678, 20/12) | A task. Chega à próxima atividade da mesma task. Quando cria um limite conhecido do produto, entra também em `produto/` |
| Processo | "task pequena de ajuste simples vai direto para o código" | Decisões em vigor da plataforma, com autor e origem |

A regra vira também ADR em `decisoes/` quando é difícil de reverter, substitui outra decisão, ou o time divergiu. Exemplo: no card 22576 um colega propôs guardar as alíquotas na
figura fiscal e quem responde pelo assunto decidiu ler da calculadora.

**4.3 O registro de decisões.** A plataforma mantém, por projeto, uma lista só de acréscimo, fora das duas bases. Cada comentário de card entra uma vez, com:

- a chave (card, autor e data) e o texto como foi lido pela primeira vez;
- a classificação: regra, escopo, processo, pedido de ajuste, aprovação ou conversa;
- o destino: página e linha, task, ou decisão em vigor;
- o estado: a documentar, documentada, aguarda implementação (decidida, de card ainda não concluído, e ainda fora do código), sem efeito (com o porquê em uma linha), substituída por outra,
  contestada (um teste viu o contrário, apontado pelo escritor ou pelo conferente com o trecho literal da base; deixa de valer como regra até uma pessoa responder).

O registro é o que permite afirmar que nada se perdeu. O retrato do card não serve para isso: é reescrito a cada leitura.

**4.4 Formato da origem.**
- Na regra: `(decisão de <nome>, card <número>, DD/MM/AAAA)`.
- **A mesma forma vale na SPEC, no plano, nas dúvidas ao time e na base.** Exemplo no plano: "a fase 2 é assim por causa da decisão do Rogério no card 22678, de 17/12/2026: 'o
  ICMS não deve ser informado na nota de débito'". É por essa forma que a plataforma acha tudo o que depende de uma decisão.
- Na ADR, três linhas depois de `Status:`: `Decidido por:`, `Origem:` e `Citação:`, esta com a frase literal entre aspas (§10).
- A citação nunca é reescrita. O texto da regra é a interpretação, e é ele que o conferente compara com a citação.
- Nome de quem decidiu entra na base. Nome de cliente final continua fora.

**4.5 Resposta por referência.** "Ponto 1 confirmado" não diz nada sozinho. O registro guarda junto o texto do ponto a que a resposta se refere.

**4.6 Decisão só muda por outra decisão.** A nova cita a que substitui, e a antiga passa a `superada por`. Código, SPEC ou plano que contraria uma decisão em vigor não muda a
base: é defeito ou é pergunta.

**Mudou a decisão, sabe-se o que ajustar.** Quando uma decisão é substituída, a plataforma lista tudo o que a cita (páginas da base, SPEC e plano de atividade aberta) e entrega a
lista à passada. A passada só fecha com a lista zerada.

## 5. Como a decisão é respeitada
| Momento | O que acontece |
|---|---|
| Abertura | A PO recebe o card inteiro da task (descrição e comentários) e as decisões do registro ligadas ao card e às páginas da área |
| SPEC | Seção "Decisões que valem aqui", cada uma com a origem. A plataforma recusa a SPEC de um card que tem decisão no registro e não cita nenhuma |
| Plano | A fase que existe por causa de uma decisão cita essa decisão. A aprovação do plano no card entra pelo registro: quem aprovou, quando e com qual ressalva |
| Review final | O revisor recebe as decisões citadas na SPEC e confere o diff contra elas |
| Conflito | SPEC, plano ou diff contra uma decisão abre um cartão com duas saídas: seguir a decisão ou levar ao time |
| Atividade seguinte do mesmo card | Recebe o card inteiro, como toda atividade, e as respostas da anterior |

## 6. A base da verdade

**Onde.** Uma casa só para o que atravessa repositórios: a `docs/` do **repositório-dono** do projeto, o que fala com os outros e com os sistemas externos. Os outros repositórios
do projeto não repetem: apontam para lá. Projeto de um repositório só: a própria `docs/`. Exemplo: no Ctrl-e 7 da REIN, a casa é `Ctrle7Api/docs/`; o Web e o Mobile apontam para
ela.

**Repositório em que não podemos versionar a documentação** (de terceiros, ou onde o time do repositório não aceita arquivos nossos). A documentação fica em `docs/.IA` de cada
repositório, fora do git dele, e a base da verdade fica em `docs/.IA/verdade/`, com a mesma estrutura abaixo. O histórico fica num git separado da plataforma, que guarda um
commit por passada. Não existe `.git` dentro da pasta da documentação. Exemplo: os repositórios da Reforma Tributária.

```
docs/
  README.md            índice: cada documento, para que serve e o status
  produto/             o que o sistema é e faz, e as regras de negócio ("quando X, Y")
  arquitetura/         as peças e como se ligam, padrões que valem para todos, padrão visual
  integracoes/         um documento por sistema externo (sessão, ERP, integrador, endereços…)
  infra/               ambientes, servidores (pelo papel, sem IP), publicação, versões
  decisoes/            ADR de produto, arquitetura, integração e infra (§10)
  glossario.md         só se o domínio tiver termos próprios
```

**Regras.**
- Só entra o que está **decidido** ou em **proposta formal**. Todo documento começa com a linha `Status: proposta | aceita | superada por <arquivo>`.
- Descreve o "o quê" e o "porquê", nunca o código: nada de inventário de rotas, arquivos ou telas. O detalhe exato fica no código e nos testes de contrato, para onde o documento
  aponta.
- Toda regra tem origem: o código que a aplica, a decisão do time (§4.4) ou a norma que a exige.
- Documento de integração tem forma fixa: quem fala com quem; a porta; como se abre, se fecha e quando se pode abrir; formato da mensagem; erros; segurança; um exemplo.
- Sem IP, usuário, senha ou nome real de cliente final. Nome de quem decidiu, no time, entra.
- O código divergiu da base? Se o código mudou, a passada corrige o documento. Se o código contraria uma decisão em vigor, é defeito ou pendência e vai para o backlog. A base
  não ganha nota de "ainda não implementado".
- Diagrama em Mermaid quando ajudar. Sem cabeçalho de "revisado contra o commit X": a marca de até onde a documentação foi conferida fica na plataforma, por repositório, nunca
  no documento.

## 7. A base de conhecimento num repositório
```
CLAUDE.md                     ≤ 120 linhas: lido em TODA sessão
AGENTS.md                     5 linhas: aponta para o CLAUDE.md
docs/.IA/
  README.md                   ≤ 40 linhas: o que é, para quem, mapa desta pasta e onde está a base da verdade
  ARMADILHAS.md               o que já fez alguém errar, e como evitar
  decisoes/AAAA-MM-DD-*.md    só decisões de desenvolvimento (ferramenta, teste, lint), uma por arquivo (ADR)
  environment/                desta máquina: NÃO versionado (.git/info/exclude)
```

- O que é lido sempre (`CLAUDE.md` mais o `README.md` da `.IA`) fica abaixo de **160 linhas** somadas. O resto é lido sob demanda.
- As regras de negócio moram na base da verdade (`produto/`). Se o agente precisa do detalhe de implementação de uma regra (onde ela está, o que já deu errado), isso é
  comentário no código ou item de `ARMADILHAS.md`, que aponta para a regra. Um `REGRAS-NEGOCIO.md` que ainda esteja na `.IA` sai dela na migração (§19).
- Não há outros arquivos. Se aparecer vontade de criar um, a pergunta é em qual destes, ou em qual pasta da base da verdade, ele cabe.
- **Entrada.** Um item só entra na `.IA` se passar nas três perguntas: é sobre o código deste repositório? O código, um comentário ou um teste ainda não diz isso? Sem isso, quem
  monta a SPEC ou o plano erraria?
- **Saída.** O item sai quando um teste passou a pegar (vira uma linha com o nome do teste), quando o comentário com o porquê foi para o código, quando o fato entrou na base da
  verdade (sai ou vira ponteiro). Item repetido se junta. O item sai INTEIRO só quando a página diz tudo o que ele dizia (sintoma, causa, como evitar e os nomes de código entre crases);
  senão ele é ENCURTADO: fica o título e uma linha, "Como evitar: ... Regra: `verdade/<página>.md`.".
- **Leitoras do `ARMADILHAS.md`:** principalmente a PO e a Arquiteta, ao montar a SPEC e o plano. Cada item diz o que quebra ao mexer numa área, de um jeito que vire critério de
  aceite ou instrução de fase.
- **Tetos conferidos por máquina antes de gravar:** `ARMADILHAS.md` até 250 linhas, `CLAUDE.md` até 120, README da `.IA` até 40. Arquivo que já está acima do teto só pode
  diminuir. Quem confere é `ponte/conferencia-das-bases.mjs`; para medir um repositório à mão, `node scripts/conferir-bases.mjs <pasta do repositório>`.
- **Na passada, nada sai calado do `ARMADILHAS.md`.** O escritor sabe do teto antes de escrever (o pedido diz "N de 250 linhas, faltam K" e, a partir de 90%, manda enxugar pelas regras
  de saída antes de acrescentar). Cada item (`## `) que ele tira vai declarado, com a regra de saída (`teste-pega`, `foi-para-a-verdade`, `juntado` ou `ficou-falso`) e o destino; a máquina
  recusa o item que sumiu sem declaração, a declaração que ela desmente (página inexistente, título que não está lá) e o espaçamento entre itens tirado para caber. O que não cabe no teto
  não se perde: o escritor o devolve em `naoCoube`, e o fato inteiro vai ao resumo, à saúde e à pendência. A poda geral é o comando `podar` (§16).
- **O que o escritor vê e não documenta também chega a alguém.** O `naoDocumentei` tem tipo: `defeito-no-codigo` (cita um arquivo que existe; vai ao resumo, à saúde e à pendência da passada, e sem arquivo
  vale `fora-da-regua`), `outro-repositorio` (vira recado ao escritor do repositório dito, na mesma passada se ele vem depois, senão na seguinte; ele o confere como dado, pela régua deste padrão, e responde `feito` ou
  `feito: false` com o porquê; sem resposta em 3 entregas vai a uma pessoa) e `fora-da-regua` (só o resumo).
- Decisão de processo que vale para o projeto todo (como o review proporcional) fica uma vez só, no repositório-dono; os outros apontam para ela e não a copiam.

## 8. Num projeto (a pasta acima dos repositórios)
```
CLAUDE.md          ≤ 80 linhas: os repositórios, como se ligam, onde está a base da verdade, o que vale para todos
```

- A base da verdade do projeto é a `docs/` do repositório-dono (§6). O conhecimento que atravessa repositórios (ambiente compartilhado: rede, VPN, banco, deploy) entra na `.IA`
  do repositório-dono, versionada.
- Repositório só leitura (referência) não tem base própria: o contrato com ele vai para `integracoes/` da base da verdade, e as armadilhas dele para a `.IA` do repositório-dono,
  em uma ou duas linhas.
- Um projeto que ainda tem `.IA` na pasta-raiz (fora de git) a mantém até a migração. O agente de documentação a edita pela passada, sem merge.
- **Quem responde pelo quê.** Cada projeto tem um arquivo da plataforma, `time.json`, que diz quem responde por cada assunto (regra de negócio, cada repositório, norma) e quem
  cuida do card acompanhado. Serve a três coisas: saber a quem levar a dúvida, saber quem pode confirmar uma decisão e saber quem recebe o cartão de ok (§14). Proposta de quem
  não responde pelo assunto fica no registro como proposta até quem responde confirmar. O arquivo não entra no repositório.

## 9. Onde vai cada coisa

Toda mudança nas bases passa pela passada de documentação (§13). Os "com ok" seguem a regra do §14.

| Apareceu na atividade ou no card | Vai para | Como |
|---|---|---|
| Decisão de produto, arquitetura, integração ou infra (nova ou mudada) | base da verdade, `decisoes/` | pela passada de documentação; com ok de pessoa se substitui outra |
| Regra de negócio do produto (nova ou mudada), do código ou de decisão do time | base da verdade, `produto/` | pela passada de documentação |
| Contrato com sistema externo (rota, sessão, formato, erro) | base da verdade, `integracoes/` | pela passada de documentação |
| Ambiente, servidor, publicação, versão | base da verdade, `infra/` | pela passada de documentação |
| Escopo de uma task | a task (e `produto/` se criar limite do produto) | pelo registro de decisões e pela passada |
| Decisão de processo do time | decisões em vigor da plataforma | pelo registro de decisões |
| Decisão só de desenvolvimento (ferramenta, teste, lint) | `.IA/decisoes/` | pela passada de documentação |
| Armadilha: algo que custou tentativa ou erro | `.IA/ARMADILHAS.md` (e uma linha no `CLAUDE.md` se valer para toda sessão) | pela passada, pela regra de entrada do §7 |
| Comando novo ou mudado | `CLAUDE.md` | pela passada de documentação |
| O porquê de um trecho | comentário no código | quem escreve o código |
| Máquina, rede, estado do ambiente de teste, massa de teste | nenhuma das duas (não é `ARMADILHAS.md`) | recado ao chat do projeto, que decide se guarda na memória dele |
| Lição sobre o processo ou as ferramentas da Mikoshi | nenhuma das duas | fila de lições da plataforma, fora do repositório |
| Defeito ou lacuna conhecida, andamento, pendência, review, plano, ata | nenhuma das duas | pendência do projeto (backlog) e pasta da atividade |

## 10. Formatos

**ADR** (`decisoes/AAAA-MM-DD-titulo-curto.md`, nas duas bases):

```md
# Título curto (a decisão em poucas palavras)
Status: proposta | aceita | superada por AAAA-MM-DD-outra.md
Decidido por: <nome>
Origem: card <número>, DD/MM/AAAA
Citação: "<a frase literal de quem decidiu>"
## Contexto
O problema e as forças em jogo, em poucas frases.
## Decisão
O que se decidiu, em frases completas ("Usamos X porque…").
## Consequências
O que muda, incluindo o que fica pior.
```

- Uma decisão por arquivo, com no máximo uma página.
- As três linhas `Decidido por:`, `Origem:` e `Citação:` valem para decisão que vem do time. Decisão só de desenvolvimento, tomada numa atividade, cita a atividade em `Origem:`.
- Esse formato vale para ADR nova. A que já existe não é editada para recebê-lo.
- **Nunca se edita o corpo** de uma decisão aceita, e a citação nunca é reescrita. Mudou? Escreve-se outra, que cita a antiga, e na antiga só muda a linha `Status:` (para
  `superada por <nova>.md`, ou `superada em parte por <nova>.md: <o trecho que caiu>`). Uma linha `Status:` só por arquivo. O envelope da Mikoshi garante isso para o agente de
  documentação. O histórico das decisões é a parte mais valiosa das duas bases.
- Só para o que é difícil de reverter, substitui outra decisão, ou o time divergiu. Escolha trivial não vira ADR.

**Regra de negócio** (`produto/`): uma regra por item, na forma "quando X, Y". Termina com a origem `(decisão de <nome>, card <número>, DD/MM/AAAA)` quando vem do time. Cita onde
o código a aplica e o teste que a prova, se houver.

**Item de `ARMADILHAS.md`:**
```md
## <o que acontece, em uma linha>
Sintoma: <como aparece>. Causa: <por quê>. Como evitar: <o que fazer>. (Teste/hook que pega: <caminho>, se houver.)
```

**`README.md` da `.IA`:** cinco linhas sobre o que é o repositório e para quem, onde está a base da verdade, depois o mapa: uma linha por arquivo dizendo quando lê-lo.

## 11. Moldes do `CLAUDE.md` e do `AGENTS.md`

**`CLAUDE.md` de repositório:**
```md
# <nome do repositório>
<Uma ou duas frases: o que é e de qual projeto faz parte.>
## Comandos
- Testes: `<comando exato>` (<quanto tempo leva; como rodar só um arquivo>)
- Lint/tipos: `<comando>`
- Build: `<comando>`
- Verificação completa antes de commitar: `<comando>`
## Regras de ouro
- <regra fora do padrão>, garantida por `<teste/hook>`
- <regra fora do padrão>
## Armadilhas que mais pegam
- <uma linha cada; o detalhe fica em docs/.IA/ARMADILHAS.md>
## Onde está o conhecimento
- Base da verdade: `<repositório-dono>/docs/` (produto, arquitetura, integrações, infra, decisões).
- Base de conhecimento: `docs/.IA/README.md` (armadilhas, decisões de desenvolvimento).
- Quem altera as duas e este arquivo é o agente de documentação da Mikoshi, na passada depois da entrega. O hook
  `docs-protegidos` barra as outras sessões; peça pela plataforma (uma atividade do tipo documentação).
- Relatório de review nunca fica no repositório.
- Skills: `dev-<repo>` (o padrão técnico), `code-review-<repo>` (o checklist do review final).
- Comente o PORQUÊ no código (regra, decisão, armadilha), não o "o quê".
```

**`CLAUDE.md` de projeto:**
```md
# <nome do projeto>
<O que é, para quem, em duas frases.>
## Repositórios
- `<nome>`: <papel>; base `<branch>`; <só leitura, se for>; <"repositório-dono: base da verdade em docs/", se for>
- …
## Como se ligam
<Três a cinco linhas: quem chama quem, onde está o contrato entre eles (integracoes/ da base da verdade).>
## Vale para todos
- <ambiente compartilhado: VPN, banco, deploy, uma linha cada, detalhe na .IA do repositório-dono>
- <arquivos protegidos, regras de acesso>
## Onde está o conhecimento
- Base da verdade: `<repositório-dono>/docs/`. Conhecimento: o `CLAUDE.md` e a `docs/.IA` de cada repositório.
```

**`AGENTS.md`** (para quem não lê o `CLAUDE.md`):

```md
# <nome do repositório>
As instruções para agentes estão em `CLAUDE.md`; a base da verdade em `<repositório-dono>/docs/`; o conhecimento em `docs/.IA/README.md`.
```

## 12. Comentários no código (para as skills `dev-*`)

Comente o **porquê**, junto do trecho a que ele se aplica:

- **a regra de negócio** aplicada naquela função ("pedido cancelado não volta a aberto: regra do faturamento"), com o ponteiro para `produto/` quando houver;
- **a decisão,** com o nome do ADR quando houver (`// ver docs/decisoes/2026-10-18-versao-da-api-por-rota.md`);
- **a armadilha** que o trecho evita ("o Ctrl-e devolve data como texto dd/mm/aaaa, não ISO");
- **o contrato público** (PHPDoc/JSDoc) de rota, serviço e componente compartilhado: o que recebe, o que devolve, o que pode falhar.

Não comente o óbvio. Um comentário que repete o código envelhece e engana.

## 13. A passada de documentação

É um fluxo da plataforma, não da atividade. Roda na VPS, com um escritor por vez no projeto, depois da entrega. A atividade, inclusive a que roda em instância, não escreve
documentação: o executor escreve código, testes e comentários, e relata no fim o que acha que vira documentação. A Arquiteta deixa notas para a passada (`para_documentar` do
`concluir_atividade`): decisões e o porquê, contrato que mudou, o que o review achou sobre documento.

**Gatilhos.**
1. A base andou: merge nosso ou commit de outra equipe. O registro de um trabalho dispara a conferência na hora; um temporizador confere de hora em hora.
2. O Jean pediu no chat a leitura de um card (comentário que chegou depois da conclusão).
3. Atividade encerrada sem código, com nota: verificação ou cancelada. O teste entra com o que viu (os critérios que falharam), não só com a nota.
4. Vistoria semanal (§16).
5. Pedido de documentação: uma atividade do tipo documentação, em que uma pessoa pede que algo vire documentação ou que um documento errado seja corrigido. A análise pergunta: o
   fato é verdade no código de hoje? O código ou um comentário já não diz isso? Já está escrito em outro lugar? Recusado, diz o porquê em uma linha. Em projeto com `documentacaoPorPassada`
   o pedido entra pela passada (comando `pedir`), em itens `retirar`, `corrigir` ou `acrescentar`: quem pede traz a prova, o escritor confere no código e pode recusar, o conferente julga cada item.

A passada do fim de cada tarefa escreve o que entrou. A revisão de hora em hora confere a página inteira do que se mexeu desde a anterior, e que cada regra ou
comportamento que os nossos commits dizem ter mudado está em alguma página. Ela também revisa o `ARMADILHAS.md` item por item (verdade no código e cabimento pelas regras de entrada e saída do §4) e encurta, corrige, junta, aponta ou retira.

**Passos.**
1. **Atualiza.** Puxa o código e a documentação. Sem conseguir atualizar, o repositório fica para a próxima passada e a marca não anda.
2. **Junta.** O diff desde a marca; o card de cada atividade, lido na hora; o registro das atividades do intervalo.
3. **Acha as páginas.** Cruza, sem modelo, os arquivos e os nomes do diff com as citações de código que as páginas já têm. Soma a busca por texto e as páginas que citam o card.
4. **Escreve.** Lê o código. Corrige, apaga e junta antes de acrescentar. A missão é deixar a base verdadeira depois desta mudança.
5. **Confere.** Outro agente, de contexto limpo: cada afirmação alterada e cada linha que cita código alterado, mexida ou não, contra o código; cada decisão contra a
   citação. Mais a conferência mecânica: ponteiro, tetos, corpo de ADR, índice e origem presente.
   O que o conferente não prova no código leva um tipo, e a plataforma confere o tipo: "fora do código" não vale para frase que cita código; dado do banco de teste sai da base e vira
   recado ao chat do projeto; regra do ambiente só fica com a origem na linha.
6. **Publica.** Um commit com a lista "página, o que mudou, por quê, origem". Move a marca.
7. **Avisa.** As atividades em andamento recebem as páginas que mudaram. O que precisa de pessoa vira cartão (§14). O que falhou vira pendência.

**Regras.**
- Página que cita código alterado recebe um "confere" ou uma correção. Nunca silêncio. A plataforma manda ao conferente cada linha que cita o que mudou e marca o que veio de
  commit de outra equipe. O que ficar sem veredito aparece na saúde e segue para a passada seguinte.
- Commit de outra equipe só corrige o que ele tornou falso. Não vira página nova.
- A decisão já documentada numa página que a passada muda é reavaliada: continua dita, foi substituída por outra, ou vai a uma pessoa. Antes de ir a uma pessoa a plataforma a procura nas
  outras páginas da base (um conferente confirma o que ela achar); se a decisão está em outra página, o registro passa a apontar para ela. Só um "não é fiel" explícito do conferente
  manda decisão a uma pessoa: se ele não julga uma decisão, ela fica como estava e a passada a conta (`semVeredito` na saúde). A espera de um card que a plataforma sabe aberto dispensa o conferente.
- **Antes de dizer que o código contraria uma decisão,** a passada procura em todos os repositórios do projeto e olha o estado do card. Decisão de card ainda não concluído que
  não está no código é trabalho por vir: fica "aguarda implementação", não entra na base e volta à passada quando o card for entregue. Só é divergência a decisão de card
  concluído que não está em nenhum repositório. Essa vai a uma pessoa, com o que o código faz e o que foi procurado.
- Atividade nossa com código sempre passa pelo escritor: pode haver regra nova que nenhuma página cita ainda. Commit de outra equipe que não toca nenhuma página, sem decisão nova e
  sem nota, faz a marca andar sem abrir sessão de modelo.
- O merge feito por uma sessão por conta (fora de atividade) vale como mudança nossa quando o envio foi declarado, e passa pelo escritor como a atividade com código, com o card e a mensagem do commit como
  origem. Sem a declaração é tratado como commit de outra equipe.
- Regra nova ou mudada sempre entra na base da verdade. "Nada a documentar" é a resposta padrão só para a base de conhecimento: na maioria das atividades, o código e os
  comentários bastam.
- **Documento desatualizado sobre o produto** (regra falsa, contrato que não vale mais, comando que não funciona) é defeito e se corrige pela passada. Documento que só ficou
  "menos completo" não é defeito.
- **Ao escrever:** cada fato num lugar só (o `CLAUDE.md` aponta, não repete); os tetos do §7 valem.

## 14. O ok de pessoa

O merge da atividade não aprova a base da verdade, porque a documentação vem depois dele. A regra é esta:

- **Entra sozinho:** o fato que o conferente confirmou no código; a decisão com citação literal de card que não contraria nada.
- **Entra só com o ok de uma pessoa,** em cartão próprio, que não segura a entrega: a decisão que substitui outra; o caso em que o leitor e o conferente discordam; a norma
  interpretada sem fala do time; o que um teste contradiz. O cartão vai a quem responde pelo assunto (`time.json`, §8), normalmente o Jean.
- **Há um resumo do que entrou sozinho,** para o Jean revisar depois. O git permite desfazer cada passada.
- O que espera ok fica na fila e não entra na base até a resposta. Recusado, o item é descartado e o porquê fica no registro de decisões. A base de conhecimento não pede ok.

## 15. A documentação em dia
- A documentação de um repositório está **em dia** quando a marca é a ponta da base e não há decisão a documentar para ele.
- **Atividade nova:** a PO não espera (28/12/2026). Com a documentação fora do dia, começa a SPEC na hora, com a lista do que está atrasado, e confere no código o que a base
  disser sobre o que mudou há pouco.
- **Não trava** abertura, entrega, nem as atividades em andamento. Estas recebem o aviso do passo 7 da passada.

## 16. Vistorias e conferências automáticas
| Quando | O que confere | Saída |
|---|---|---|
| No fim da atividade e a pedido do Jean | Os comentários do card ainda não classificados: classifica e grava no registro | Decisão na fila da passada |
| A cada passada | Fato contra o código, decisão contra a citação, conferência mecânica | Publica ou devolve ao escritor |
| Abertura da atividade | Documentação em dia; decisões da área entregues à PO | Aviso (§15) |
| SPEC, plano e review final | Decisões citadas e respeitadas (§5) | Recusa ou cartão de conflito |
| Fim da atividade, também a cancelada | O card da atividade, lido na hora | Passada de documentação |
| Semanal | Toda página contra o código; toda decisão do registro com destino, e o destino ainda dizendo aquilo; decisão aceita cujo código sumiu; índice completo; tetos; regra sem origem | Correções pela passada; o resto num cartão só |
| Sempre visível | A última passada, a fila, o atraso de cada repositório, as decisões por estado, o que espera uma pessoa o que entrou sem conferência, por tipo, e o que saiu das páginas (itens retirados por regra, linhas removidas e o que não coube no teto) | A saúde da documentação, consultada pela conversa |
| A pedido (`podar`) | O `ARMADILHAS.md` (ou outra página `.md` da `.IA`) enxugado sem fato novo: cada item retirado conferido, um a um, como preservado em outro lugar ou falso no código | Commit "poda: ..." no git da documentação; um item `perdido` volta ao escritor uma vez e, se persistir, a poda inteira é desfeita |
| A pedido (`pedir`) | Cada item que uma pessoa pediu (`retirar`, `corrigir`, `acrescentar`), com a prova que ela traz: conferido no código, e recusado se o código não o sustenta | Commit "pedido: ..." no git da documentação; item `errado` volta ao escritor uma vez e, se persistir, o pedido inteiro é desfeito |

## 17. Garantia por máquina

**O que garante cada regra.**

| Regra | Garantia |
|---|---|
| A atividade tem o card, quando ele existe no chat | A conversa procura e leva no pedido; a plataforma guarda. Sem card, a atividade segue e o fecho diz que não havia |
| A documentação leu o card | Falha de leitura trava a atividade e avisa o Jean; nada é documentado sem o card |
| Toda fala do time é classificada | Contagem: comentários lidos igual a entradas do registro. Diferença vira pendência |
| Toda decisão tem destino | Vistoria semanal; "a documentar" há mais de 2 dias vira pendência |
| Regra tem origem | Conferência mecânica na passada: regra nova sem origem é recusada |
| A origem é verdadeira | Linha nova com "decisão de <Nome>, card <N>" precisa de comentário desse autor no card; sem ele, volta ao escritor (card sem retrato não acusa) |
| A base não é diário nem backlog | Linha nova com nota de pendência ou de andamento ("p-1", "segue em aberto", "Entrega 2 do ...", "em avaliação)", "ainda não está no código") volta ao escritor. "Título em aberto" e afins são negócio e passam |
| Medida de teste fora da base | Linha nova com ambiente de teste (`teste04`, `HML_`, `DEV_`, "banco de teste") e uma medida (N de M, valor com 2 casas, s/ms, MB/GB, contagem) volta ao escritor e sai como dado de banco |
| Nada some calado do ARMADILHAS.md | Item (`## `) que saiu sem declarar a regra de saída e o destino, ou com declaração desmentida, e o espaçamento entre itens tirado para caber, voltam ao escritor; o que saiu fica em `retirados` do resumo e da saúde (com as linhas removidas de qualquer página) |
| O que não cabe no teto não se perde | `naoCoube` do escritor (fato inteiro e porquê) vai ao resumo, à saúde e à pendência da passada |
| Defeito visto no código chega a uma pessoa | `naoDocumentei` do tipo `defeito-no-codigo` com arquivo que existe vai ao resumo, à saúde e à pendência; sem o arquivo, é rebaixado a `fora-da-regua` com aviso |
| O que é de outro repositório chega ao escritor dele | `naoDocumentei` do tipo `outro-repositorio` vira recado entregue (no prompt da mesma passada ou, guardado, na seguinte); 3 entregas sem resposta vão a uma pessoa |
| Cada fato numa página | Linha nova que repete 10 palavras seguidas de outra página é só aviso (resumo e saúde), por ora |
| Arquivo gerado não é ponteiro quebrado | Caminho citado que não existe mas o git ignora (`bootstrap/cache/config.php`) passa |
| Mudou a decisão, muda o que depende dela | A plataforma lista o que cita a decisão substituída; a passada só fecha com a lista zerada |
| A base não fica atrás sem que se saiba | Marca por repositório; trava na abertura |
| SPEC respeita decisão | Campo obrigatório na ferramenta da SPEC (a skill `padrao-spec-plan` o traz) |
| O padrão e o agente não divergem | O prompt do agente é montado do arquivo da skill; uma suíte confere |
| Nada entra sem rastro | Um commit por passada, em git nosso |

**Nas sessões da Mikoshi** (executor, revisor, observador), o envelope da ponte governa:
- uma fase comum não escreve na `.IA`, no `CLAUDE.md`/`AGENTS.md` nem, no repositório que tem o hook abaixo, em `docs/` inteiro;
- só o agente de documentação escreve ali;
- o corpo e a citação de uma ADR que já existe não mudam (§10). A ponte marca essas sessões com `MIKOSHI_SESSAO` no ambiente.

**Nas outras sessões** (Claude Code interativo e qualquer agente que carregue as configurações do projeto), o hook `PreToolUse` `.claude/hooks/docs-protegidos.sh` de cada
repositório, ligado no `.claude/settings.json` dele, nega escrita em `docs/`, na `.IA` e fora dela. Ele lê o Write/Edit e, por heurística, os comandos do shell. Com
`MIKOSHI_SESSAO` definida, ele deixa passar, porque quem decide é o envelope. Ter o hook é o que marca o repositório como "de duas bases".

- **Relatório de review** nunca fica no repositório. Na Mikoshi, vai no `REVIEW.md` da atividade. Na sessão interativa, vai em `.claude/revisoes/`, local e fora do git, que é
  onde o `parar-sem-review.sh` procura.
- **Limites:** pessoa editando direto (editor, git) não passa pelo hook. O hook não cobre o `CLAUDE.md` (lá vale a regra escrita, e o envelope nas sessões da Mikoshi). Ele protege contra o engano de um agente cooperativo; quem quiser
  burlar de propósito não é o alvo, e isso é assunto do review do diff.

## 18. Agentes e skills
| Peça | Papel |
|---|---|
| Skill `padrao-ia` | A fonte única deste padrão. A conversa do Claude Code, o agente de documentação e o conferente leem o mesmo arquivo |
| Leitor de decisões, agente de documentação (um só), conferente e vistoriador | Classificam o card, fazem a passada do §13, conferem fato e decisão com contexto limpo e fazem a vistoria semanal |
| PO, Arquiteta e revisor | Recebem as decisões e conferem (§5) |
| Conversa do Claude Code | Consulta decisões por card ou assunto; abre atividade sempre com o número do card |
| Skills `dev-<repo>` e `code-review-<repo>` | O padrão técnico do repositório e o checklist do review final |

## 19. Migrar uma documentação existente

Por blocos, com calma, e com uma pessoa revisando cada bloco antes de entrar.

1. Crie a tag `ia-completa-<AAAA-MM-DD>` no repositório antes de mexer. Se a documentação mora fora do git do repositório (§6), copie-a para o git da plataforma antes. Nada se
   perde: o fato antigo se recupera pela tag ou pelo histórico.
2. Leia a documentação atual (`docs/` e `docs/.IA`) e separe cada documento em:
   - **base da verdade:** decisões de produto, arquitetura, integração e infra ainda válidas; regras de negócio; contratos com sistemas externos; infra;
   - **base de conhecimento:** armadilhas reais, comandos, decisões só de desenvolvimento;
   - **sai:** diário, inventários, relatórios, planos, atas, visão geral, `PADROES*` descritivos. O que for regra vira teste, lint ou hook (ou fica anotado como pendência no
     backlog), e o que for "como fazer" vai para a skill `dev-*`.
3. A parte da base da verdade entra pela passada de documentação, bloco por bloco, com o ok de pessoa do §14. Cada regra volta ao código para ser conferida e ganha a origem. A
   parte da `.IA` segue a estrutura do §7.
4. Monte o `CLAUDE.md` pelos moldes do §11. Confira os limites de linha.
5. **Nunca gere as bases do zero com IA:** arquivo gerado piora o trabalho do agente. O que funciona é a destilação revisada.

