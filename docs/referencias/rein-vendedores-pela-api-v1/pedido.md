Vendedores pela api/v1 do Ctrl-e (checklist 2.4). A lista de vendedores do C7 passa a vir da api/v1 do Ctrl-e, e não mais da leitura direta do banco; a remoção e a troca vão na mesma atividade, e a tela não fica quebrada. Conferido contra a Ctrle7Api `homolog` 8f03261, o Ctrle `6.6.0.1` 8454cf441 e o Ctrle7Web `homolog` 84c4aec.

Contexto: o `VendedorRepositoryCtrle` lê `usuarios` direto do banco do Ctrl-e, pela `SombraCtrle` (`app/Repositories/Ctrle/VendedorRepositoryCtrle.php:32-41` e `:54`), e o `VendedorService` espelha cada linha em `users` antes de listar (`app/Services/VendedorService.php:37-41`). A troca já existe no Ctrl-e: `GET /usuarios?tipo=V` (`Ctrle/api/v1/index.php:33`, `recursos/Catalogos.php:45-55`), que devolve `codusuario`, `nome`, `email`, `tipousuario`, `idperfil` e `codestoque`.

Faça:
1. Prove a porta antes de remover: chame `GET /usuarios?tipo=V` da api/v1 no teste05 e compare com o que o C7 lista hoje em `GET /api/v1/vendedores`, com o MESMO dado (quem entra, quem sai, quantos). Se não vier o esperado, pare e avise.
2. Na Ctrle7Api, a troca: `usuariosDoErp` e `listar` passam a usar a rota, pelo `ClienteLegado`, como o `ServicoRepositoryCtrle` faz com `listarProdutos` (a sessão pelo hash do Bearer). Legado fora do ar vira erro da rota, nunca leitura do banco. O espelho em `users` (`EspelhoUsuarioCtrle`) continua.
3. O que muda de comportamento: a rota exclui o usuário com senha `DISABLED` (`Catalogos.php:48`), e a leitura de hoje não. Antes de decidir o que acontece com a OS cujo vendedor está desativado, pergunte-me.
4. O que sai junto: a leitura direta do `VendedorRepositoryCtrle` e os métodos da `SombraCtrle` que ficarem sem chamador. Não mexa na conexão `ctrle` (é o 2.9) nem no `TecnicoRepositoryCtrle` (é o 2.3).
5. Teste que impede a volta: falha se o caminho do vendedor voltar à `SombraCtrle` ou à conexão `ctrle`, espelhando `tests/Feature/ServicoBuscaPelaApiV1Test.php`. Atualize o `tests/Feature/VendedorEEncaixeTest.php` se ele provar a leitura antiga.
6. Web e Mobile: o Web não muda (o select da Nova OS e da OS lê `GET /vendedores` do próprio C7: `src/componentes/os-nova/SecaoDadosOs.vue:110`, `src/componentes/os/ComercialOs.vue:74`); confirme com a evidência.

Como provar:
- Na tela, pelo preview desta atividade, usuário Suporte: a Nova OS lista os vendedores no campo Vendedor, e uma OS existente mostra o vendedor dela.
- Pela API: `GET /api/v1/vendedores` do C7 devolve a mesma lista que a rota do Ctrl-e, menos os desativados.
- A suíte inteira da Ctrle7Api, dizendo quais testes já falhavam antes.

A prova é pelo preview, e a publicação na homologação não é desta atividade. O merge é: no fim, peça o meu ok do merge da Api na `homolog` (o merge não publica nada).
