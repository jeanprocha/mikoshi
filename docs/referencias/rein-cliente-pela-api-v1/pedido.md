Faça o cliente do C7 vir todo pela api/v1 do Ctrl-e — detalhe e retaguarda da busca —, e não mais pela leitura direta do banco, na homologação.
Contexto: a rota GET /clientes/{cod} já serve os métodos da Jeni (Ctrle 6.6.0.1, fd7f7f38a, provada no teste05), mas ninguém no C7 a consome: o detalhe e os endereços ainda saem do ClienteRepositoryCtrle por SELECT em cadgeral, cadastroGeralEndereco e tab_municipios, e a busca, quando a api/v1 falha, cai nesse mesmo SELECT.
Faça:
1. Na Ctrle7Api: a porta ClienteLegado ganha o cliente por código, e o gateway ClienteLegadoCtrle o chama na GET /clientes/{cod}. A resposta traz codcadgeral, nome, razsocial, cnpjcpf, fone, celular, whatsapp, email, vendedor_codusuario e enderecos (intId, etiqueta, logradouro, numero, complemento, bairro, cidade, uf, cep, principal; o principal vem primeiro). Testes com Http::fake: 200, 404, 422, 500 e timeout.
2. Na Ctrle7Api: buscarPorId e atualizarSombra passam a reespelhar os3_cliente e os3_endereco pela rota, inclusive ao criar e editar OS.
3. Na Ctrle7Api: a retaguarda da busca para de ler o Ctrl-e. Com a chave ligada e a api/v1 falhando, a busca responde pela sombra local (os3_cliente/os3_endereco), procurando pelos mesmos campos de hoje (nome e documento) — inclusive nos clientes já espelhados do Ctrl-e, não só nos abertos no balcão —, com aviso no log, ou devolve o erro.
4. Um teste garante que, com a chave ligada, nenhum ponto do caminho do cliente (busca, retaguarda, buscarPorId, atualizarSombra) chama o ClienteRepositoryCtrle: o teste falha se chamar.
5. No fim, liste onde ainda sobra uso do ClienteRepositoryCtrle no caminho do cliente e diga se fica para outra atividade.
6. Meça, depois das correções do review, a suíte inteira da Ctrle7Api, e grave na publicação a impressão digital md5 dos dois lados (servidor e branch).
Decisões já tomadas:
- Uma chave só para o cliente: a os3.busca_cliente_pela_api_v1 liga a busca e o detalhe juntos.
- A chave é o interruptor de volta. Desligada, o cliente (busca e detalhe) funciona como hoje, pelo ClienteRepositoryCtrle: é a única exceção declarada a "nenhum caminho lê o banco do Ctrl-e", e sai na D4, junto com a conexão ctrle.
- Com a chave ligada, nada lê cadgeral, cadastroGeralEndereco nem tab_municipios: se a api/v1 falha, sombra com aviso no log, ou o erro.
- O ClienteRepositoryCtrle não é apagado nesta atividade: o espelharTodos do CtrleSeeder (dado de teste) continua.
- O C7 identifica o cliente pelo id local (os3_cliente) e converte para o codcadgeral do Ctrl-e antes de chamar a rota; a rota só entende o código do Ctrl-e.
- 404 da rota é cliente desconhecido, não falha de integração. Sessão do legado expirada continua subindo como hoje (sessao_legado_expirada), sem retaguarda.
- O Web não muda: a seleção já chama o GET /clientes/{id} do próprio C7.
Como provar:
- Na tela, na homologação (https://cdn.rein.net.br/ctrle7/6.6.0/), usuário Suporte: na Nova OS, buscar e selecionar um cliente com mais de um endereço e um com acento no nome — endereço, telefone e e-mail aparecem preenchidos; depois editar uma OS do mesmo cliente e ver que segue certo.
- Na busca, com a api/v1 fora (simulada fora no teste, e na tela se der sem derrubar nada): a busca responde pela sombra, com o aviso no log.
- No Ctrl-e: confira no banco do teste05 que os endereços espelhados em os3_endereco são os de cadastroGeralEndereco do cliente.
Publicar uma vez, no fim, com backup; o reload do php-fpm é meu.
- Antes da prova na tela, confira que a chave os3.busca_cliente_pela_api_v1 está ligada na homologação; se não estiver, pare e me pergunte (não ligue sozinho).
