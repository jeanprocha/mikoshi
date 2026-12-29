# Documentação por passada: operação na VPS

Como a passada de documentação roda, onde fica cada arquivo e como voltar atrás. As regras estão em `docs/PADRAO-IA.md`
(§3, §4 e §13 a §17); aqui é só a operação.

## Onde fica cada coisa

| O quê | Onde (na VPS) |
|---|---|
| Retrato de cada card do Azure | `~/tasks/<apelido>/referencia-do-azure/<N>.md`; imagens e anexos em `anexos/<N>/`. Quem grava é a web |
| Histórico das leituras do Azure | `~/tasks/<apelido>/.azure-leituras.jsonl` (cada leitura de um card e as mudanças de estado do ciclo) |
| Quem responde pelo quê | `~/tasks/<apelido>/time.json`, escrito por pessoa |
| Registro de decisões do time | `~/tasks/<apelido>/decisoes-do-time.jsonl`, só de acréscimo |
| Fila, trava, marcas, resumos, saúde e conciliação | `~/tasks/<apelido>/documentacao/` (`fila/`, `.trava/`, `marca.json`, `revisao.json`, `passadas/`, `saude.json`, `conciliacao.json`) |
| Envios feitos por conta (fora de atividade), que a passada trata como mudança nossa | `~/tasks/<apelido>/documentacao/envios-nossos.jsonl`, só de acréscimo |
| Custo de cada peça | `~/tasks/<apelido>/.custo-da-documentacao.jsonl` (leitor, conciliador, escritor, conferente) |
| Histórico da documentação que mora fora do git do repositório | `~/documentacao-git/<apelido>/<repositório>.git`: git separado, com a árvore de trabalho apontando para a `docs/.IA`. Nunca há `.git` dentro da pasta da documentação, porque os agentes a varrem e a copiam |
| O padrão que o escritor e o conferente leem | `~/mikoshi-ponte/PADRAO-IA.md`, levado pelo implantador a partir de `docs/PADRAO-IA.md` |

## Ligar e desligar num projeto

A chave é `"documentacaoPorPassada": true` em qualquer ambiente do `docs/.IA/environment/ambientes.json`, o da raiz do
projeto ou o de um repositório. Esse arquivo existe na VPS e desce para a instância com a pasta do projeto, por isso a
chave vale nas duas pistas.

- **Ligada:** o documentador de fundo fica inerte e a passada roda depois de cada atividade concluída. Na pista da VPS
  quem dispara é a ponte da atividade; na de instância, o `pos-fechamento.mjs`.
- **Desligada:** tudo como antes, com o documentador de fundo.
- Ao ligar, a primeira rodada do temporizador só põe a marca: o que já estava na base antes dela não é documentado. Havendo
  trabalho recente a documentar, enfileire antes (`enfileirar --card` ou `--atividade`).
- A passada só trata repositório cuja `.IA` está fora do git dele. Os outros ficam de fora, com aviso no resumo.
- Projeto de pasta única (a pasta do projeto é o próprio repositório, com `.IA/` ou `docs/.IA/` nela) é aceito. A base é o
  `branchBase` do único ambiente fora de produção do `environment/ambientes.json`; sem ele fica de fora (`origin/HEAD` não vale).

## Comandos (a partir de `~/mikoshi-ponte`)

| Para | Comando |
|---|---|
| Classificar os comentários de um card, ou de todos | `node decisoes-do-time.mjs ler --projeto <apelido> --card <N>` ou `--todos` |
| Ver o registro | `node decisoes-do-time.mjs relatorio --projeto <apelido>` |
| Ver fila, trava e marcas | `node passada-de-documentacao.mjs estado --projeto <apelido>` |
| Saber o que das decisões a base já diz | `node passada-de-documentacao.mjs conciliar --projeto <apelido>` |
| Conferir todas as páginas contra o código | `node passada-de-documentacao.mjs varredura --projeto <apelido>` (`--so <repositório>` para um só) |
| Documentar as decisões que faltam | `node passada-de-documentacao.mjs rodar --projeto <apelido> --pendentes` |
| Pedir a passada de um card ou de uma atividade | `node passada-de-documentacao.mjs enfileirar --projeto <apelido> --card <N>` (ou `--atividade <slug>`) e depois `rodar` |
| Declarar um envio feito por conta (e `listar` os declarados) | `node envios-nossos.mjs declarar --projeto <apelido> --repositorio <Nome> --commit <sha> [--commit <sha>...] [--card <N>]` (todos os commits que subiram numa chamada só) |
| Reconferir um intervalo que já passou | `node passada-de-documentacao.mjs redirigir --projeto <apelido> --desde <AAAA-MM-DD>` (`--contar` só conta; veja "Reconferir um intervalo") |
| Enxugar uma página (poda) | `node passada-de-documentacao.mjs podar --projeto <apelido> --so <Repositório> [--pagina ARMADILHAS.md] [--alvo 200] [--ensaio <pasta>] [--teto-usd N]` (veja "Podar uma página") |
| Revisar o que se mexeu desde a última revisão | `node passada-de-documentacao.mjs revisar --projeto <apelido> [--so <Repositório>] [--ensaio <pasta>] [--teto-usd N]` (veja "A revisão de hora em hora") |
| Pedir uma correção da documentação | `node passada-de-documentacao.mjs pedir --projeto <apelido> --so <Repositório> --pedido <arquivo.json> [--ensaio <pasta>] [--teto-usd N]` (veja "Pedir uma correção") |

`conciliar`, `varredura`, `revisar`, `podar`, `pedir` e `rodar` aceitam `--ensaio <pasta>`: trabalham numa cópia da documentação, não commitam, não
movem marca e não mexem no registro. O diff e o resumo ficam na pasta. Com `--pendentes` o ensaio roda uma passada só (o registro não
muda, então o laço repetiria as mesmas decisões), e `--so` não vale com `--pendentes`. Todos têm `--teto-usd`.

Pela conversa do Claude Code: `decisoes_do_time` e `saude_da_documentacao` (leitura).

## O teto do ARMADILHAS.md e a poda

O `ARMADILHAS.md` tem teto de 250 linhas (`docs/PADRAO-IA.md`, §7). Em 23/12 ele bateu no teto em dois repositórios (47 e 42 itens) e, para caber, o escritor tirava as
linhas em branco, removia item antigo sem dizer por quê ou punha a armadilha numa página da verdade. O que a passada faz hoje:

- **O pedido diz o teto.** A seção "A base hoje" traz `ARMADILHAS.md: N de 250 linhas (faltam K)` (e o README da `.IA`); a partir de 90% manda enxugar pelas regras de saída antes de acrescentar.
- **Nada some calado.** Cada item (`## `) que o escritor tira vem em `retirados` do JSON dele: `{ pagina, titulo, regra, para }`, com `regra` = `teste-pega` (`para`: o teste),
  `foi-para-a-verdade` (a página, que tem de existir), `juntado` (o título exato do item que absorveu) ou `ficou-falso` (o arquivo do código que prova). A máquina recusa item sumido
  sem declaração, declaração desmentida e o espaçamento entre itens tirado para caber; volta ao escritor na correção que já existe e, se persistir, a página é desfeita.
- **O que não cabe não se perde.** `naoCoube: [{ fato, porque }]` no JSON do escritor. Vai para o resumo, para a saúde e para a pendência da passada, com o fato inteiro.
- **Onde aparece.** No resumo (`passadas/<data>.json`), por repositório: `retirados` (`[{ pagina, titulo, regra, para }]`), `linhasRemovidas` (`[{ pagina, linhas }]`, qualquer página)
  e `naoCoube`; os mesmos no topo do resumo, com `repositorio`. Na saúde (`saude.json` e `saude_da_documentacao`), `retirados`: nos últimos 7 dias, `itens` por regra
  (`porRegra`), `linhasRemovidas`, `naoCoube` e os primeiros itens de cada um.
- **Os nomes do item têm de sobreviver (poda sem perda).** Cada nome de código (entre crases, 3+ caracteres, não só número) do item que saiu por `foi-para-a-verdade` ou `juntado` tem de estar no
  texto inteiro da página de destino (ou no item que absorveu); senão a máquina recusa e diz quais nomes faltam (`teste-pega` e `ficou-falso` não exigem nomes).
- **Encurtar em vez de retirar.** O item pode ficar só com o `## título` e uma linha, `Como evitar: ... Regra: \`verdade/<página>.md\`.`; não é retirada e não se declara. A máquina o lista em
  `encurtados` (`[{ pagina, titulo, linhasAntes, linhasDepois, para }]`: o corpo perdeu mais da metade das linhas ou dos caracteres e passou a citar `verdade/` ou `decisoes/`), ao lado de `retirados`, no repositório,
  no topo do resumo, em `poda.encurtados` e na saúde (`retirados.encurtados` e `itensEncurtados`); os nomes do item têm de estar na linha que sobrou ou na página apontada.

### Podar uma página

```bash
node passada-de-documentacao.mjs podar --projeto <apelido> --so <Repositório> [--pagina ARMADILHAS.md] [--alvo 200] [--ensaio <pasta>] [--teto-usd N]
```

O escritor roda em modo SÓ PODA sobre a página: junta itens repetidos, troca por ponteiro a regra que já está na `verdade/`, tira dado de teste, nota de pendência e item que o código de hoje
desmente. Não acrescenta fato nem reescreve o que fica. A meta é `--alvo` linhas (padrão 200), sem inventar corte: se não chegar, para onde parou e diz (aviso no resumo).
O conferente confere item por item (retirado ou encurtado) e PARTE por parte: `sintoma`, `causa` e `comoEvitar`, cada uma `preservado` (com a página e a linha, ou a prova no código), `perdido` ou `nao-tinha`;
o item só vale se nenhuma parte se perdeu (formato sem as três partes, `preservado` sem `onde` e tudo `nao-tinha` num item com texto valem `perdido`), e o resumo guarda o veredito por parte (`partes`). Um `perdido` volta ao escritor uma vez; se persistir, ou se a
máquina continuar recusando (item novo que não é junção declarada, página que cresceu, outra página tocada), a poda INTEIRA é desfeita e vira "precisa de pessoa".

- Sai como as outras passadas: resumo com `origem: 'podar'` e `poda` (linhas e itens antes e depois, `alvoAtingido`, `retirados` com regra, destino e veredito, custo) e um commit
  "poda: ..." no git da documentação. Respeita a trava e a fila como a `varredura`. **Não move a marca** do repositório.
- **Ensaio, para ler antes de aplicar:** `podar --projeto <apelido> --so <Repositório> --ensaio /tmp/poda` trabalha numa cópia, não commita, não move marca nem mexe no registro e deixa na pasta
  `documentacao.diff`, `resumo.json` e `ARMADILHAS.podada.md` (a página podada inteira). Para aplicar, rode o mesmo comando sem `--ensaio`.
- Para desfazer uma poda, o commit dela está no git da documentação (abaixo).

## Pedir uma correção

`node passada-de-documentacao.mjs pedir --projeto <apelido> --so <Repositório> --pedido <arquivo.json> [--ensaio <pasta>] [--teto-usd N]` (teto padrão US$ 4). Só em projeto com `documentacaoPorPassada`.
O arquivo é `{ "autor": "jean", "itens": [...] }` (1 a 12 itens; cada texto até 1200 caracteres). Cada item tem `id` (único, até 20 caracteres), `tipo` e:
- `retirar` e `corrigir`: `pagina` (relativa à `.IA`, ex.: `ARMADILHAS.md`, `verdade/produto/x.md`), `trecho` (literal, como está na página) e `porque` (a regra do padrão ou a prova no código);
- `acrescentar`: `fato`, `prova` (o arquivo do código que o prova) e, se quiser, `pagina` (sem ela o escritor escolhe pela tabela do §6 do padrão).

Um item `acrescentar` pode criar página nova na base da verdade (`verdade/`), e o índice dela (`verdade/README.md`) entra junto.

Quem pede traz a prova; o escritor confere no código e pode recusar; o conferente julga cada item (`atendido`, `recusa-justa`, `errado`). Pedido torto (não é JSON, sem itens, mais de 12, id repetido) é
erro e nada roda. Item cuja página não existe, cujo trecho não está nela ou cuja prova não existe é `invalido` e nem chega ao escritor; os outros seguem. Estado de cada item (`pedido.itens` do resumo):
- `atendido`: feito e confirmado pelo conferente. `recusado`: o escritor recusou e o conferente confirmou (`recusa-justa`); o motivo e a prova ficam no resumo e na saúde, e NÃO é "precisa de pessoa".
- `invalido`, `sem-resposta` (o escritor não devolveu o item) e `desfeito` vão para "precisa de pessoa". Recusa da máquina e `errado` voltam ao escritor uma vez; se persistirem, o pedido INTEIRO é desfeito
  (`desfeito: true`): é tudo ou nada, porque desfazer por item exigiria separar o diff por item e um pedido meio aplicado é pior do que um que volta inteiro para ser corrigido.
  Item que o conferente não julga (some do bloco ou vem com veredito que não existe) é perguntado de novo uma vez; se continuar sem veredito, o pedido inteiro é desfeito sem pedir correção ao escritor e vai a "precisa de pessoa": basta pedir de novo.
- Sai como as outras passadas: resumo com `origem: 'pedido'` e `pedido` (quem pediu, atendidos, recusados com motivo, o que foi a uma pessoa), `retirados` com `regra: 'pedido'` (o destino é o id do item), a saúde
  em `pedidos`, e um commit "pedido: N de M item(ns) atendido(s) (autor)" com uma linha por item. **Não move a marca.**
- **Ensaio:** `--ensaio /tmp/pedido` trabalha numa cópia, não commita nem mexe na fila, e deixa `documentacao.diff` e `resumo.json` na pasta. Para aplicar, rode o mesmo comando sem `--ensaio`.
- Para voltar atrás, o commit "pedido: ..." está no git da documentação: veja "Voltar atrás" abaixo.

## Voltar atrás

Cada passada é um commit no git da documentação. Para ver e desfazer:

```bash
git --git-dir=$HOME/documentacao-git/<apelido>/<repositório>.git log --stat
git --git-dir=$HOME/documentacao-git/<apelido>/<repositório>.git checkout <commit> -- <arquivo>
```

O `checkout` traz o arquivo de volta ao que era naquele commit. Depois dele, rode a passada (ou commite à mão no mesmo
git) para o histórico registrar a volta.

A passada só grava página `.md` na `docs/.IA`: arquivo de outro tipo que o escritor crie (um `.tmp`, uma cópia) é apagado na hora,
aparece em `escritaForaDoPermitido` e vira aviso no resumo. O git da documentação também ignora `*.tmp`.

## A vistoria semanal

`mikoshi-vistoria-da-documentacao.timer` (systemd de usuário, domingo 04:00 de Brasília) roda
`vistoria-da-documentacao.mjs --aplicar`, que faz a `varredura` de cada projeto com a chave ligada, um por vez. As
unidades estão em `ponte/`; a instalação é manual e está no cabeçalho do `.service`. Para ver:
`systemctl --user list-timers | grep vistoria`.

## A base andou

`mikoshi-base-andou-da-documentacao.timer` (systemd de usuário, de hora em hora no minuto 17) roda
`base-andou-da-documentacao.mjs --aplicar`. Em cada projeto com a chave ligada ele faz o `git fetch` dos repositórios que a
passada documenta e compara `origin/<base>` com a marca. Se algum andou e não há fila nem passada rodando, enfileira um item
`base-andou` e roda o corredor na própria execução. Item `pedido` ou `podar` na fila não conta como "há fila": eles rodam sem diff e não movem a
marca, então o `base-andou` entra junto. Depois do corredor ele confere de novo e roda outra vez se chegou ponta nova ou item na fila, até 3 voltas
por projeto (a linha traz `corredor.voltas`, com passadas e custo somados). Passada que falhou não repete a mesma ponta na mesma execução.

**O registro de um trabalho dispara a passada** (28/12). `Registrar_Trabalho` e `registrar-trabalho.mjs`, em projeto com a chave, pedem
`systemctl --user start --no-block mikoshi-base-andou-da-documentacao.service` (`disparo-da-passada.mjs`), com ou sem `documentar`; a resposta traz
`documentacao.passada`: `disparada` ou `fica para a de hora em hora` (com `motivoDaPassada`). Com a unidade já rodando o pedido não faz nada: quem
pega o que chegou é a volta seguinte do condutor, e o que chegar depois de o projeto dele terminar fica para a hora cheia. A abertura de atividade
não espera a documentação: fora do dia, a PO segue na hora com o aviso.

Repositório sem marca também justifica o item `base-andou` (motivo "primeira marca"): a primeira passada só a grava, sem
modelo quando não há decisão, nota ou atividade. Commit de fora que não
toca página dá "sem trabalho" e só move a marca; com página que cita o que mudou, abre escritor e conferente. Se a base NÃO andou mas
há linha em `dirigidas-pendentes.json` (a sobra do teto de 60, o que ficou sem veredito ou o que um `redirigir` pediu), ele enfileira um
item `redirigir`, que se comporta como o `base-andou` (sem atividade, sem card).

Para ver sem enfileirar nada: `node ~/mikoshi-ponte/base-andou-da-documentacao.mjs` (sem `--aplicar` é ensaio) ou, de um projeto
só, `node passada-de-documentacao.mjs base-andou --projeto <apelido>` (este enfileira, mas não roda). As unidades estão em
`ponte/` (`mikoshi-base-andou-da-documentacao.service` e `.timer`); a instalação é manual e está no cabeçalho do `.service`:
copiar os dois para `~/.config/systemd/user/`, `systemctl --user daemon-reload` e `systemctl --user enable --now` no timer.
Para desligar: `systemctl --user disable --now mikoshi-base-andou-da-documentacao.timer`.

`git fetch` que falha tem 3 tentativas. Se as três falham, o repositório não é documentado naquela passada (vira falha no resumo), a marca
dele não anda e a próxima passada refaz o intervalo; a saúde lista o repositório em `basesDesatualizadas`, tirado da última passada.
Repositório só de leitura com fetch falho não derruba a passada: o resumo avisa que o código dele pode estar velho.
As notas da Arquiteta só chegam pelo item da fila, que some no fim da passada: a falha diz de qual atividade elas não chegaram, e
para refazer basta `passada-de-documentacao.mjs enfileirar --projeto <apelido> --atividade <slug>` quando o fetch voltar.

O temporizador tem freio: se a mesma ponta foi enfileirada 3 vezes e a marca não chegou nela, ou não nasceu (a passada falha sempre), ele para de
enfileirar para aquele repositório, e a saúde o lista em `baseParada`. A conta fica em `~/tasks/<apelido>/documentacao/base-andou.json`
e zera sozinha com uma ponta nova ou quando a marca alcança a ponta. Item na fila sem passada rodando (corredor que caiu) também é
rodado por ele.

## A revisão de hora em hora

A passada do fim de cada tarefa escreve o que entrou; a revisão (item de fila `revisao`, 28/12) é a rede de segurança: confere a **página
inteira** do que se mexeu desde a última revisão e se o que os commits nossos dizem ter mudado está em alguma página.

- **Quando roda.** Só a execução do temporizador a enfileira (o condutor pergunta ao `systemctl` quando o timer disparou; o registro de um
  trabalho usa a mesma unidade e não conta; `base-andou-da-documentacao.mjs --aplicar` à mão também não). Depois de `baseAndou`, se não há
  passada rodando nem revisão na fila, a última terminou há 50 minutos ou mais e algum repositório mudou no código (`origin/<base>`), no git
  da documentação, ou tem páginas pendentes. Nada mudou: custo zero. Roda sozinha, depois dos outros itens, e não conta como "há fila" para
  o `baseAndou` nem como documentação atrasada para a Arquiteta.
- **Marca própria.** `revisao.json`: `ultima` e, por repositório, `codigo`, `documentacao`, `em`, `pendentes`. Não toca na `marca.json`.
  Repositório sem marca só a ganha (nada é revisado de uma vez).
- **O que entra.** Até 12 páginas por repositório, nesta ordem: pendentes; as que mudaram na documentação e o código do período afeta; só as
  afetadas pelo código; só as que mudaram na documentação. O resto fica em `pendentes`. O escritor recebe ainda o `--stat`, os commits nossos
  (envio declarado, ou arquivo medido por uma atividade do período) separados dos de fora, e responde a **lista de cobertura** por commit nosso
  (`ja-estava`, `escrito` ou `sem-regra`). A plataforma confere a frase citada na página e o conferente confirma; o que não se confirma volta
  uma vez e, persistindo, vai a uma pessoa.
- **Modelos e teto.** Escritor `claude-sonnet-5-6` (esforço alto), conferente `claude-opus-5-6`; as outras passadas não mudam. Teto de
  US$ 6 por revisão (`--teto-usd`), conferido entre lotes de 10 páginas. Estourou (ou lote caiu): o que faltou vai a `pendentes`, a marca não
  anda e a seguinte não revê o que já passou na mesma ponta (`vistas`). Três revisões seguidas sem avançar nada na mesma ponta param o
  enfileiramento até chegar ponta nova (`tentativas`; `revisar` à mão roda assim mesmo).
- **Saída.** Resumo em `passadas/` com `origem: 'revisao'` (por repositório: páginas revisadas e mudadas, cobertura, pendentes, custo) e um
  commit "revisão: ..." no git da documentação. `estado` mostra a marca, a última e as pendentes.
- **À mão.** `revisar` (com `--ensaio` trabalha numa cópia e não mexe em fila nem marca; sem marca anterior não há o que ensaiar).
- **Pausa.** Numa migração por muitos `pedir`, `pausar-revisao --projeto <apelido> --horas <1 a 48> --motivo "<texto>"` impede o temporizador de
  enfileirar a revisão (o resto da rodada segue; `revisar` à mão ignora). Ao terminar, `retomar-revisao --projeto <apelido> --revistas` tira a pausa e
  move a marca para agora, para não reler o que os pedidos escreveram; as armadilhas sem marca seguem na fila. Sem `--revistas`, a marca não se mexe.
- **Como desligar.** Não há chave só dela. Desligar o temporizador (veja "A base andou") acaba com a revisão e também com a conferência de hora
  em hora; o registro de um trabalho e o fim de atividade continuam disparando a passada comum. Desligar `documentacaoPorPassada` desliga tudo.

### O passo das armadilhas

Dentro da revisão, em todo repositório documentável com `ARMADILHAS.md`, depois das páginas (o `ARMADILHAS.md` deixa de entrar como página).

- **O que confere, item por item.** É verdade no código de hoje (`certa`, `parcial`, `falsa`, `nao-conferi`)? Cabe na página pelo padrão? E aplica
  o veredito: `manter`, `encurtar`, `corrigir`, `juntar`, `ponteiro` ou `retirar`. `nao-conferi` nunca tira nem muda. Ao retirar ou virar
  ponteiro, o escritor acerta a frase "ver ARMADILHAS" das páginas de `verdade/` (corpo de ADR não se edita).
- **Que itens entram.** Os sem marca (primeira vez: todos; item novo ou editado) e os que citam arquivo que o diff do período mudou.
  Item pendente faz a revisão ser enfileirada mesmo com código e documentação parados.
- **Lotes e teto.** 20 itens por sessão, em sequência. US$ 6 por repositório por revisão, fora do teto das páginas; `--teto-usd` vale para o
  item todo. Estourou: o que faltou fica sem marca e volta na hora seguinte.
- **Conferências.** A plataforma confere sem modelo (todo item respondido; o título saiu ou ficou igual conforme o veredito; o trecho de
  comentário citado existe no código da base; a frase citada existe na página de `verdade/`; nada fora do lote mudou, salvo o item de
  `juntoCom`). Falhou: volta uma vez; persistindo, o lote é desfeito e vai a uma pessoa. O conferente confirma cada veredito que tira ou muda;
  sem o "ok" dele, persistindo, só aquele item volta a ser o que era.
- **No `revisao.json`,** por repositório: `armadilhas.itens` (`<hash do título e corpo>: { em, veredito, codigo }`) e `armadilhas.falhas`
  (depois de 3 falhas o mesmo texto deixa de entrar; editar o item, ou apagar a chave, o traz de volta).
- **Pendência não some.** A regra `pendencia` (defeito, lacuna, a resolver) é separada de `diario`. Item retirado como `pendencia` e confirmado vira
  pendência do projeto (uma aberta de mesmo título vale), com os ids em `armadilhas.pendenciasCriadas` e no commit; se não der para criar, o item fica.
- **Onde ver.** `armadilhas` por repositório no resumo (`itensDaPagina`, `revisados`, `mantidos`, `encurtados`, `corrigidos`, `juntados`,
  `ponteiros`, `retirados`, `semVeredito`, `linhasAntes`, `linhasDepois`, `custoUsd`), o commit "revisão: ..." e `armadilhasSemMarca` no `estado`.

## O que o escritor viu e não escreveu (`naoDocumentei`)

O `naoDocumentei` do JSON do escritor é uma lista de itens `{ texto, tipo, arquivo?, repositorio? }` (texto solto continua aceito e vale `fora-da-regua`). O que não coube por causa do teto não é daqui: é o `naoCoube`.

| Tipo | O que a máquina faz |
|---|---|
| `defeito-no-codigo` | Exige `arquivo` do repositório que a conferência confirma existir (sem caminho absoluto, `~` ou `..`; `:linha` no fim é ignorado). Vale: vai a `defeitosVistos` (por repositório `{ texto, arquivo }`; no topo do resumo com `repositorio`), à saúde e à pendência da passada, com o texto e o arquivo inteiros; passada cujo único problema é um defeito também abre a pendência (o título diz "defeito(s) no código"). Sem arquivo que exista, vira `fora-da-regua` com aviso no resumo |
| `outro-repositorio` | Exige `repositorio`: um dos que ESTA passada documenta, e não o próprio. Vira recado. Destino desconhecido vira `fora-da-regua` com aviso |
| `fora-da-regua` | Só fica no item do resumo (`naoDocumentei`); o item rebaixado leva `rebaixadoDe` |

**Recados entre repositórios.** O escritor do destino recebe a seção "Recados dos outros repositórios" (id, de quem, desde quando, entrega N de 3, o texto) como DADO: decide pela régua do padrão e o conferente confere o que ele escrever. Ele responde no JSON,
`recados: [{ id, feito: true, onde }]` ou `[{ id, feito: false, porque }]`; as duas encerram o recado (o resumo guarda a resposta em `recadosRespondidos`); `feito` sem `onde` ou `feito: false` sem `porque` vale silêncio. Sem resposta o recado segue pendente e, na terceira entrega,
vai a "precisa de pessoa" (resumo e pendência) e sai do arquivo. Se o destino vem depois na sequência, o recado entra no prompt dele na mesma passada; se já foi tratado (ou não entrou), fica em
`~/tasks/<apelido>/documentacao/recados-entre-repositorios.json` (`{ "<destino>": [{ id, de, para, texto, arquivo?, desde, entregas }] }`) e vai na próxima passada que tratar o repositório. Recado pendente conta como trabalho: o repositório não cai em "sem trabalho", mesmo sem diff.
A vistoria e a poda não entregam recado. Resumo: `recados: { enviados, entregues, feitos, recusados, pendentes }`. Saúde: `recados` (`pendentes`, `porRepositorio`, `maisAntigoDesde`) e `defeitosVistos` (7 dias: `total` e os últimos `itens`).
Ensaio (`--ensaio`) lê o arquivo e entrega, mas não grava. Para zerar à mão, apague a chave do repositório no arquivo (ou o arquivo todo).

## O que só uma pessoa resolve

Decisão de card ainda não concluído que não está no código não vem para cá: fica "aguarda implementação" no registro e
volta à passada quando o card for entregue. A saúde lista à parte as que aguardam com o card já concluído.

A passada nunca decide sozinha o que não consegue provar. Esses casos ficam no resumo da passada (`passadas/`), em
`saude.json` e numa pendência do projeto por passada. São, em geral: decisão que substitui outra sem data clara, regra
que não está no código e não tem decisão, e ponto confirmado no card sem dizer o quê.
Também: a decisão já documentada numa página que a passada mudou e que a página deixou de dizer (o código mudou e a frase foi
reescrita) é procurada, sem modelo, nas OUTRAS páginas da base (trecho literal da citação e do resumo, termos fortes, o `card <N>`).
Havendo candidata, UMA chamada a mais do conferente, só com elas: `fiel: true` mantém a decisão `documentada` com o destino NOVO no
registro e uma linha no resumo ("mudou de página: de X para Y"). Sem candidata, ou com `fiel: false`, sai `precisa-de-pessoa`, com o
destino que tinha e o motivo dizendo em quantas páginas a passada procurou. A chamada a mais respeita o teto de custo da passada.

**Silêncio do conferente não manda ninguém a uma pessoa.** A decisão cuja chave ele não trouxe no JSON (espera de implementação com card
concluído, substituição, código em outro repositório, reavaliação) fica no estado do registro; o resumo a lista no aviso "decisões sem veredito
do conferente, seguem como estavam: N" (e em `decisoesSemVeredito`) e a saúde soma os últimos 7 dias em `semVeredito` (`total`, `chaves`). Só um
`fiel: false` explícito manda a pessoa. A espera de card que o retrato diz ABERTO é confirmada pela própria plataforma, sem o conferente.

Afirmação sobre o código que o conferente não prova não entra na base: ela volta ao escritor, que prova citando o arquivo ou a tira.
O tipo que o conferente dá ao que não prova também é conferido pela plataforma: "fora do código" em frase que cita código volta ao
escritor; dado de banco sai da base (`dadosDeBanco` no resumo; vai ao chat do projeto, se ele existe); regra do ambiente só fica com
a origem na linha. O que entra assim fica no resumo (`naoDaParaConferir`, com o tipo) e na saúde (`semConferencia`, últimos 7 dias).

Cinco barreiras de máquina (`ponte/conferencia-das-bases.mjs`, lote 3 de 23/12) valem só para linha nova ou alterada, nunca para o que já estava na página.
Voltam ao escritor: nota de pendência ou de andamento; "decisão de <Nome>, card <N>" sem comentário desse autor no card (registro e retrato; card sem retrato
ou comentários não lidos não acusam); número medido em ambiente de teste na mesma linha (sai como o dado de banco: `dadosDeBanco` do resumo, contado em
`recusados.banco`, e o recado ao chat). Só aviso: o trecho (10 palavras seguidas, linha de 12 ou mais) que já está em outra página, no `repetidos` do
repositório e do resumo (`pagina`, `linha`, `onde`) e na saúde (`semConferencia.repetidos` e `itensRepetidos`, últimos 7 dias). E o caminho citado que não
existe passa quando o `git check-ignore` do repositório o ignora (arquivo gerado). O documentador de fundo usa as mesmas, menos a autoria e o aviso.

Conferência dirigida: o conferente só julgaria linha alterada, e a frase velha de uma página que o escritor tocou em outro ponto passava sem
ser olhada. Por isso a plataforma, sem modelo, acha em todas as páginas (menos ADR) as linhas que citam código que mudou no diff (definição
alterada, identificador de linha alterada, caminho ou nome do arquivo), até 60 por passada, e as manda ao conferente na primeira rodada, com o
trecho do diff e a marca "OUTRA EQUIPE" quando o arquivo veio de commit de fora. Cada linha volta com `confere` (com prova) ou `nao-confere`; o
`nao-confere` vira correção pedida ao escritor, mesmo que ele não tenha tocado a página, e a que a correção não tocar vai a "precisa de pessoa".
O que não recebeu veredito (sem resposta, `confere` sem prova, ou acima do teto) fica em `~/tasks/<apelido>/documentacao/dirigidas-pendentes.json`
(`{ "<repositório>": [{ pagina, texto, nome, arquivo, tipo, deFora, desde, origem? }] }`), entra primeiro na passada seguinte e aparece na saúde
(`dirigidas`). A vistoria de um repositório limpa as pendentes dele. Para zerar à mão, apague a chave do repositório no arquivo.
A reprovação se propaga (lote 4, 23/12): depois da primeira rodada, cada `nao-confere` leva as OUTRAS linhas dirigidas, de qualquer página, que citam o mesmo
nome de código (`definicao` ou `identificador`; caminho e nome de arquivo não valem) e ficaram `confere` ou sem veredito a UMA chamada a mais do conferente,
só com elas, levando o porquê e a prova da reprovada. O que voltar `nao-confere` entra na mesma correção pedida ao escritor. Sem candidata não há chamada, e com
`tetoUsd` estourado também não. O resumo conta `dirigidas.rejulgadas` e `dirigidas.mudaramDeVeredito` (viraram `nao-confere`); a saúde soma os dois nos últimos
7 dias em `dirigidas`. Também: o escritor e o conferente recebem o diff com o cabeçalho de hunk marcado, `@@ -a,b +c,d @@ [contexto, NÃO alterado: <texto do
git>]`, porque o texto depois do segundo `@@` é a função EM VOLTA do trecho e quase nunca a que mudou; o corpo e os números ficam, e os alvos da dirigida leem o
diff original.

A página que tem linha dirigida conta como afetada: commit só de outra equipe que muda código citado por uma página abre o escritor e o
conferente, em vez de dar "sem trabalho". Linha pendente também conta como trabalho (só a que ainda está na página): repositório com
pendente não cai em "sem trabalho", e a que sumiu da página é tirada do arquivo.

## Reconferir um intervalo

Serve para olhar de novo commits que a marca já passou: as passadas de antes da conferência dirigida (21/12) "viram" esses commits e deixaram
frase velha na base, que nenhum diff novo vai trazer de volta. O comando acha, sem modelo, as linhas das páginas de hoje que citam código
alterado entre o último commit de `origin/<base>` antes da data (meia-noite de Brasília) e a ponta, e as grava como pendentes
(`origem: "redirigir"`). `--contar` só conta e não grava nada; `--so` limita a um repositório.

```
node passada-de-documentacao.mjs redirigir --projeto <apelido> --desde 2026-12-15 --contar
node passada-de-documentacao.mjs redirigir --projeto <apelido> --desde 2026-12-15 [--so <repositório>]
```

Sem `--contar`, se entrou linha nova e não há fila nem passada rodando, ele enfileira um item `redirigir` e quem dispara o corredor é o
condutor do temporizador (o comando em si não roda a passada). Cada passada confere até 60 linhas; o resto o temporizador (`base-andou`, de hora
em hora) esvazia sozinho, enfileirando um `redirigir` enquanto o número de pendentes diminui. Se o número não diminui em 3 vezes seguidas, ele
para e o repositório aparece em `baseParada` da saúde (`pendentes`, `tentativas`): aí é uma pessoa. Para ver quantas faltam: `saude_da_documentacao`
(ou `saude.json`), campo `dirigidas.pendentes` e `dirigidas.porRepositorio`; o resumo do comando diz quantas linhas são novas e quantas já
estavam pendentes, por repositório.

## Quando um teste contradiz a base

Uma atividade de teste (verificação, sem código) pode ver o sistema fazer o contrário do que uma página ou uma decisão do time diz. A passada
lê o veredito da QA (`qa.json`): cada critério `falhou` vira um achado, e a plataforma, sem modelo, acha as páginas e as decisões do card que
citam os mesmos termos (identificador, texto entre crases, código de rejeição). O escritor recebe a seção "O que o teste viu" e, se a base
afirma o contrário, não reescreve nada: devolve `contestadas`. A plataforma confere que o achado, a página e o trecho existem; o que passa
marca a decisão como `contestada` (ela sai das regras em vigor que a SPEC recebe e fica à parte, com o que o teste viu), deixa a página como
estava e abre a pergunta em "precisa de pessoa". Defeito do código que a base já descreve certo não é contestação: é pendência.

Achado sem termo forte (o texto não tem crase, identificador nem código de rejeição) não é descartado: o alcance dele passa a ser o CARD da
atividade, as 5 páginas que mais citam o card e as decisões do time dele, e o escritor o recebe marcado "alcance pelo card" (ligação fraca). O aviso
"nenhuma página ou decisão cita" só fica quando nem termo nem card acham nada.

O conferente também julga cada achado que tem página (campo `achados` do JSON dele, regra 12 do papel): `contradiz` com a página e o trecho LITERAL,
ou `nao-contradiz` com a prova. Na primeira rodada dele (sem chamada nova); se nenhuma página mudou, uma chamada curta só dos achados, respeitando
`--teto-usd`. O que a plataforma faz: `contradiz` com trecho que ela confirma e que o escritor não contestou abre a contestação pelo mesmo caminho
(pergunta em "precisa de pessoa" dizendo que foi o conferente); trecho que não confere fica "contradição não localizada", sem mudar estado;
`nao-contradiz` com prova não muda nada; sem veredito, ou sem prova, NÃO vai a pessoa (silêncio de modelo não vira dúvida de gente), só aviso e
saúde. Se o escritor contestou e o conferente discorda, a contestação do escritor vale (quem decide é a pessoa) e o resumo marca a divergência.
Onde ver: `achadosJulgados` no resumo (`id`, `criterio`, `alcance` termo ou card, `veredito`, `por` escritor, conferente ou ninguem) e
`achadosJulgados` na saúde (últimos 7 dias: julgados, contradiz, naoLocalizadas, semVeredito).

Onde ver: `contestacoes` no resumo da passada, `contestadas` na `saude.json` e na ferramenta `saude_da_documentacao`, e a ferramenta
`esperando_voce`, que lista cada decisão contestada. A resposta é de uma pessoa, e o comando grava o estado com o porquê dela (20 a 400
caracteres, gravado como "à mão: ..."); a chave está em `esperando_voce` ou em `decisoes_do_time`:

```
node ~/mikoshi-ponte/decisoes-do-time.mjs resolver --projeto <apelido> --chave "<chave>" --estado documentada --porque "<o que ficou decidido>"
```

Estados aceitos: `documentada` (a decisão vale, o teste errou ou o código é que tem defeito), `substituida`, `sem-efeito`, `contestada` e, para
DESFAZER ruído (decisão que foi a "precisa de pessoa" por engano), `a-documentar` e `aguarda-implementacao`. Decidido que a página é que está errada, a
próxima passada a corrige quando a decisão nova chegar ao card.

Para aplicar o mesmo estado e o mesmo porquê a várias de uma vez, `--chaves-de <arquivo>` (uma chave por linha) no lugar de `--chave`; a saída diz
as chaves que mudaram e as que não achou, e o resto do comando não muda:

```
node ~/mikoshi-ponte/decisoes-do-time.mjs resolver --projeto <apelido> --chaves-de chaves.txt --estado a-documentar --porque "<por que voltam>"
```
