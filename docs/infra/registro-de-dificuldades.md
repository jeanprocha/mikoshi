# Registro de dificuldades

Cada projeto guarda, em um só lugar, os problemas que as atividades encontraram, para entendê-los e resolvê-los depois. Quem o alimenta é a plataforma; nenhum agente muda por causa dele.

## Onde fica cada arquivo

Tudo na VPS, em `<casa>/tasks/<apelido>/`:

- `dificuldades.jsonl`: o registro. Só de acréscimo; nunca se edita linha. Tipos: `grupo`, `ocorrencia`, `indicadores`, `estado`, `juntar`.
- `dificuldades.md`: a página, gerada do registro (não se edita à mão; até 250 linhas).
- `.custo-das-dificuldades.jsonl`: o custo de cada chamada do modelo que classifica as lições.
- `.dificuldades.trava`: impede duas varreduras juntas (se envelhecer mais de 10 min, é quebrada).
- Na pasta de cada atividade varrida: `observacoes/dificuldades-registradas.json`, a marca de que ela já entrou.

## De onde vêm os problemas

- A máquina, sem modelo: do `sessao.jsonl` e do `atividade.json` de cada atividade terminada (não de rodada de teste), saem as recusas de comando, as ferramentas que falharam e os impasses. O mesmo problema vira um grupo (pela chave normalizada) e cada atividade soma as suas ocorrências. Trava de segurança conhecida nasce `de-proposito`. Os indicadores (recusas, falhas, fases refeitas, rodadas de QA, triagens, espera) saem da conta do juiz.
- As lições da fila `<casa>/regua/licoes/<apelido>.md`: um modelo barato (`claude-haiku-5-5`; troca-se com `MIKOSHI_DIFICULDADES_MODELO`) as põe num grupo que já existe ou abre um novo. A fila é só lida.

## Quando roda

Ao fim de toda atividade, sozinha: o pós-fechamento e a ponte (quando `concluir_atividade` termina com `ok`) soltam `dificuldades.mjs varrer` num processo à parte. À mão, na VPS, em `~/mikoshi-ponte`:

- `node dificuldades.mjs varrer --projeto <apelido> [--desde AAAA-MM-DD] [--sem-modelo] [--ensaio]`: o `--ensaio` não grava nada e diz o que gravaria.
- `node dificuldades.mjs estado --projeto <apelido>`: os totais e os 10 maiores abertos.
- `node dificuldades.mjs pagina --projeto <apelido>`: regrava a página.

Cada comando imprime uma linha JSON; saída 0 (certo), 1 (falhou) ou 2 (faltou argumento). No MCP: `dificuldades` (lê) e `marcar_dificuldade` (marca, com o cartão do Jean).

## Marcar e juntar

- Marcar: `node dificuldades.mjs marcar --projeto <apelido> --grupo <id> --estado <estado> [--commit <c>] [--categoria <k>] --porque "<texto>"`. O id está na página, entre parênteses.
- Juntar dois grupos do mesmo problema: `node dificuldades.mjs juntar --projeto <apelido> --de <id> --para <id>`. As ocorrências do primeiro passam a contar no segundo.

## Estados

- `aberta`: o padrão; ainda não se resolveu.
- `resolvida`: com o commit que a resolveu. Se uma atividade que terminar depois repetir o problema, ele aparece em "Voltaram depois de resolvidas".
- `de-proposito`: trava de segurança, não se conserta.
- `do-projeto`: conhecimento do projeto; vira documentação.

## Categorias

`defeito` (ferramenta com defeito), `falta` (ferramenta ou capacidade que falta), `trava` (recusa, regra ou teto da plataforma), `falha` (ferramenta que falhou sem causa conhecida), `acesso` (VPN, banco, login, massa), `fluxo` (processo), `projeto` (conhecimento do projeto), `outro`.

## Como voltar atrás

O arquivo só cresce: o estado vale pelo último evento, então marcar de novo (por exemplo `--estado aberta`) desfaz a marcação anterior. Uma junção errada se desfaz apagando a linha `juntar` do `dificuldades.jsonl` com a ponte parada e regravando a página; em dúvida, peça a quem mantém a plataforma. Para refazer a varredura de uma atividade, apague a marca dela (a varredura não repete linha que já está no registro).
