Faça a GET /clientes/{cod} da api/v1 do Ctrl-e usar os métodos da Jeni, no lugar do SQL do protótipo.
Contexto: é o último pedaço do cliente que ainda lê o banco por conta própria. A Jeni subiu na 6.6.0.1 (commit 238cb7314) o conserto do dadosEnderecoGeralCadgeral, que antes devolvia vazio; agora os métodos de cliente e endereço servem.
Faça:
1. No Ctrle (só api/v1/, branch nascida da 6.6.0.1): a rota GET /clientes/{cod} monta a resposta com ctrle7::dadosClientePorId, dadosCabeceraCadgeral, dadosEnderecoGeralCadgeral e dadosContatoCadgeral, mantendo o mesmo envelope e os mesmos campos que a rota devolve hoje.
2. Compare campo a campo o que a rota devolvia pelo SQL e o que vem pelos métodos. O que faltar, deixe um SELECT de ponte na própria rota, marcado no código como "a trocar pelo método", e liste no fim o que ficou de ponte e por quê.
3. Atualize a linha da rota no api/v1/README.md e o catálogo em Ctrle7Api/docs/integracoes/metodos-do-ctrle.md (fonte de cada campo: método ou ponte).
Decisões já tomadas:
- A regra é do método da Jeni; nós só transportamos (nada de SQL novo onde o método existe).
- O retorno do método passa pela mesma fronteira de encoding da GET /clientes (App::utf8), no ok e no erro: os métodos devolvem latin1 cru e o json_encode direto falha calado (achado de 22/10 e de 28/10).
- Erro do método vira 422 com a msg dele; resposta ilegível vira 500 LEGADO. Nunca 200 de corpo vazio.
- Só o que o C7 usa: documento, fones, e-mail, vendedor e os endereços com município e UF. Sem custo e sem campo de tela.
- Nesta atividade o C7 não muda; ele passa a consumir a rota na próxima.
Como provar (no teste05, antes do merge):
- Publique a branch da atividade no origin e, na fase de ambiente, ponha o teste05 na branch dela (git fetch + checkout -B), anotando antes o commit atual.
- A prova é um script PHP na pasta provas/ da atividade, nunca no repositório: despache a rota em processo, rodando em /var/www/html/teste05, com a sessão do Suporte montada por Sessao::montar (sem HMAC e sem senha), como na atividade rein-2026-10-28-prepare-a-api-v1-do-ctrl-e-so-em-api-v1-na-6-6-0-1-para-a-os. Envie o script para uma subpasta nova de /home/atualizador/mikoshi-prova e rode de lá; guarde a saída inteira em provas/.
- Os casos, com massa escolhida por consulta ao banco antes de rodar: um cliente com mais de um endereço, um com acento no nome e no logradouro, um sem endereço, e um código que não existe. A resposta tem os mesmos campos de antes, o acento sai legível e o código inexistente dá o erro de hoje.
- No Ctrl-e: confira no banco do teste05 que os endereços da resposta são os de cadastroGeralEndereco do cliente.
- Não há tela nesta atividade: a QA da Mikoshi não autentica na api/v1, então a prova é a do script da fase de ambiente.
- Limpeza: apague só a subpasta da prova, sem sobra na pasta web, com o git do teste05 limpo. O teste05 fica na branch para eu testar à mão; voltar para a 6.6.0.1 é depois do merge.
Merge na 6.6.0.1 é meu ok, sem PR.
