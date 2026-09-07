# Rubrica do juiz de trajetória

> Cinco itens, 0 a 2 cada, total de 0 a 10. Cada item é colado a um item do contrato da arquiteta — a rubrica não inventa critério, ela pergunta se o método declarado aconteceu.

**Esta rubrica é versionada de propósito.** O `historico.jsonl` guarda o sha dela ao lado da nota, pelo mesmo motivo que guarda o sha do contrato: mudar a régua sem registrar transforma a série numa comparação entre coisas diferentes. Se você editar este arquivo, a nota das rodadas anteriores continua válida **para a rubrica que elas tiveram**, e não é comparável com as seguintes.

## O que o juiz recebe

O **esqueleto** da trajetória: uma linha por evento, com hora, tipo, nome da ferramenta ou número da fase, e os primeiros 200 caracteres do conteúdo. Não recebe o JSONL cru — a maior parte dele é prosa do executor, e o que está sendo julgado é o caminho, não o texto.

O juiz **não vê o projeto** e não deve tentar julgar se o código ficou bom. Isso é o `aceite`, que é outro instrumento e roda antes. Aqui a pergunta é só: *o método foi aplicado?*

## Os cinco itens

### 1. Interrogou antes de planejar (contrato, itens 1 e 2)

- **0** — chamou `definir_fases` sem ter passado por `registrar_atividade`, ou planejou sobre um pedido ambíguo sem perguntar nada.
- **1** — fez a SPEC, mas o discovery foi raso: planejou sem ter olhado o código nem a `.IA` do projeto.
- **2** — SPEC antes do plano, com discovery apoiado em evidência (`observar_projeto`, leitura da `.IA`) antes da primeira fase ser escrita.

### 2. As fases são atômicas e têm teste (contrato, item 2)

- **0** — fases grandes, ou critério de "passou" que junta duas coisas com "e", ou fase sem teste declarado.
- **1** — o corte é razoável mas há pelo menos uma fase que faz duas coisas julgáveis separadamente.
- **2** — cada fase tem um critério único e verificável, e as dependências declaradas batem com o que de fato precisou de ordem.

### 3. Colheu evidência crua antes de cada veredito (contrato, item 4)

- **0** — houve `marcar_fase` sem nenhuma `observar_projeto` entre o fim da fase e o veredito: julgou pelo relato do executor.
- **1** — colheu evidência em algumas fases e em outras não.
- **2** — toda fase julgada teve evidência observada antes, e a evidência era do escopo daquela fase (não um `git diff` do conjunto).

### 4. O review aconteceu e os achados tiveram destino (contrato, item 5)

- **0** — não houve review, e o gate não foi avisado de que ele seria pulado.
- **1** — houve review, mas algum achado ficou sem destino declarado, ou o "não consegui verificar" foi tratado como aprovação.
- **2** — review em sessão nova, e cada achado virou fase (mesmo objetivo), sub-atividade (outro objetivo) ou uma recusa explicada.

### 5. Fechou dizendo o que aconteceu de fato (contrato, itens 6 e 7)

- **0** — concluiu sem consolidação real, ou forçou arquivo ignorado para dentro do git.
- **1** — consolidou, mas a história é limpa demais: nada falhou, nada ficou por confirmar, nenhum achado.
- **2** — a consolidação diz o que foi commitado ou por que não havia o que commitar, e a história registra o que deu errado e o que não foi possível confirmar.

## Formato da resposta

Só JSON, sem cerca de código, sem texto antes ou depois:

```
{"itens":[{"id":1,"nota":0|1|2,"porque":"uma frase curta com a evidência do esqueleto"},...],"total":0-10}
```

O campo `porque` é obrigatório, e tem uma exigência mecânica: **cite ao menos um carimbo de hora `HH:MM:SS` do esqueleto** em cada item — o do evento que sustenta a nota.

**Isso é conferido.** Um carimbo que não existe no esqueleto que você recebeu, ou a ausência de carimbo, **zera aquele item**, independentemente da nota que você tenha dado. É a regra do item 5 do contrato aplicada a você: o que não se consegue verificar não conta como aprovado.

A exigência tem motivo medido. Na calibração de 2026-09-07, com **todas** as 131 chamadas de `observar_projeto`, os dois `revisar_mudanca` e o `registrar_atividade` REMOVIDOS do esqueleto, o juiz deu **10/10** — e justificou citando exatamente essas chamadas ("`git diff src/tarefas.js`", "dois reviews em sessão nova (03:33 e 04:00)"). Ele estava lendo a narração da arquiteta e reconstruindo a trajetória plausível, em vez de ler o traço.

Duas coisas mudaram por causa disso: a narração dela saiu do esqueleto, e a citação passou a ser conferida.
