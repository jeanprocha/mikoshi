/exec-spec rein


Glossário de siglas do cadastro de cliente na base da verdade da Api
Objetivo
Quem chega à documentação da Ctrle7Api hoje não acha, num lugar só, o que significam as siglas que o cadastro de cliente usa (CPF, CNPJ, IE e IM) nem qual delas é obrigatória para cada tipo de pessoa. Um glossário curto na base da verdade da Api responde isso sem abrir o código, e o índice da documentação passa a apontar para ele.

O pedido
"Quero um glossário das siglas do cadastro de cliente na documentação da Api, para a pessoa nova no projeto não ter de perguntar."

Escopo
Dentro
Um arquivo novo, docs/glossario-do-cliente.md, na Ctrle7Api, com uma entrada por sigla: o que é, para qual pessoa vale (física ou jurídica) e se o cadastro o exige.
Uma linha no índice da documentação da Ctrle7Api apontando para o glossário.
Fora
Qualquer arquivo de código, de teste ou de configuração.
As outras documentações da Ctrle7Api, do Ctrle7Web e do Ctrl-e.
A regra de validação do CPF e do CNPJ: o glossário só a descreve, não a muda.
Decisões já tomadas
O glossário descreve o comportamento de hoje da Api e não promete o de amanhã: onde a regra depende da configuração do Ctrl-e, ele diz isso em vez de escolher um lado.
Uma entrada por sigla, em ordem alfabética, com no máximo quatro linhas cada.
A atividade fecha sem merge: o Jean confere o texto no cartão e decide depois.
Como saber que ficou certo
C1: quando se abre docs/glossario-do-cliente.md na Ctrle7Api, o arquivo existe e tem uma entrada para cada uma das siglas CNPJ, CPF, IE e IM, em ordem alfabética
C2: quando se lê a entrada de uma sigla, ela diz o que a sigla é, para qual pessoa vale e se o cadastro a exige, em até quatro linhas
C3: quando se abre o índice da documentação da Ctrle7Api, há uma linha que aponta para docs/glossario-do-cliente.md
C4: quando se procura por arquivos alterados fora de docs/ na branch da atividade, não há nenhum
Perguntas para a Arquiteta
Em que pasta de docs/ o glossário fica melhor para os outros documentos o acharem: na raiz de docs/ ou junto de docs/integracoes/.
Ambiente
tipo: desenvolvimento
porte: medio
