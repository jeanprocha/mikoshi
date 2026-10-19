# consultar_ambiente pelo observador: a mesma regra do observar_projeto

> Desenho de 2026-10-19, a pedido do Jean ("preparar para implementar a mesma metodologia no consultar_ambiente"). A regra vem do `observar_projeto`: a Arquiteta decide e o subagente executa, com só o contexto necessário. Nada foi implementado ainda.

## 1. O que existe hoje

- O `consultar_ambiente` roda **um** comando de leitura por SSH, ou **uma** consulta SQL (só `SELECT`/`WITH`, com `TOP`), num ambiente do `ambientes.json`. Ele devolve a saída crua, até 200 KB, direto para a conversa da Arquiteta.
- Quem executa é o `ponte/ambiente.mjs`. As travas e as credenciais moram nele, e o envelope dos agentes não deixa nenhuma sessão chegar perto.
- **Quem usa:** o `dkt` (homologação) e o `ctrle2` (produção). O REIN não tem ambiente remoto, só `desenvolvimento`. Três atividades do backlog chamaram a ferramenta.
- Os servidores são **compartilhados** com o time do cliente. A credencial de banco da homologação do DKT escreve, e quem impede a escrita é só a ferramenta. Por isso, cada consulta precisa ser uma que alguém escolheu de propósito.

## 2. A diferença para o observar_projeto

No `observar_projeto`, o observador segue a pista sozinho, com até 10 leituras a mais. Aqui isso significaria um subagente rodando consultas que a Arquiteta não escolheu, em produção. Por isso há duas opções.

### A. A ponte roda a lista e o Sonnet só destila (recomendada)

- A chamada: `consultar_ambiente({ ambiente, objetivo, consultas: [até 10 de { tipo, texto }] })`.
- A **ponte** roda cada consulta pelo `ambiente.mjs`, com as mesmas travas de hoje, na ordem e sem modelo. Uma consulta recusada recusa a lista inteira antes de qualquer acesso.
- Um **Sonnet sem ferramenta nenhuma** recebe o objetivo e as saídas e devolve o destilado, no mesmo formato do observador: resposta, evidência literal e "não verifiquei". É um turno só, sem sessão de agente.
- O cru vai para `observacoes/`, na pasta da atividade, como no `observar_projeto`.
- **A favor:** nenhuma consulta chega a produção sem a Arquiteta ter escrito; o subagente não tem como tocar servidor. Rápido (um turno) e barato.
- **Contra:** sem pista. Se a resposta pedir outra consulta, ela chama de novo, mas com o destilado na mão, não com 200 KB de log.

### B. O observador com uma ferramenta só

- A mesma sessão Sonnet do `observar_projeto`, mas sem Bash nem leitura local, com uma única ferramenta, `consultar`, que passa pelo `ambiente.mjs` com as travas de hoje.
- Até 10 consultas de pista além da lista.
- **A favor:** segue a pista sozinho (o `tail` do log mostra o erro, e ele já faz o `grep` do id).
- **Contra:** consultas que ninguém escolheu em servidor compartilhado, inclusive produção. Exige um servidor MCP dentro do `ponte-trabalho.mjs`, só para essa sessão.

## 3. O que vale nas duas

- A Arquiteta recebe só o destilado, nunca os 200 KB.
- O `registrarObservacao` continua contando para a trava do `marcar_fase`.
- A trava de chamadas sem atividade aberta vale igual: a 4ª chamada é recusada, com contador próprio ou somado ao do `observar_projeto`.
- O texto da ferramenta e o da metodologia mudam juntos.
- Os testes usam um `ambiente.mjs` falso.

## 4. Perguntas para o Jean

1. **A ou B?** Recomendo A: em servidor compartilhado, cada consulta precisa ter sido escolhida pela Arquiteta.
2. **A trava:** um contador só para as duas ferramentas, ou um para cada? Recomendo um só, porque as duas são discovery.
3. **Produção:** vale a mesma coisa, ou produção fica de fora do destilado e sempre volta crua, para a Arquiteta ver exatamente o que saiu de lá? Recomendo destilado também, com o cru no disco.
