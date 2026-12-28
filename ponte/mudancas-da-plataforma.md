<!--
O que a PLATAFORMA mudou para a Arquiteta, em ordem de data. A ponte não é um repositório git na VPS, então
isto é o único jeito de ela saber que "o comando de ontem não passava e hoje passa" foi a plataforma, e não o
diagnóstico da atividade anterior que estava errado (21/10: a guarda foi corrigida às 13:20, às 13:32 ela viu
um comando passar e concluiu que "a atividade anterior errou o diagnóstico").

Quem edita: quem muda a plataforma, no MESMO commit da mudança. Uma entrada por mudança que altera o que ela
vê ou pode fazer (ferramenta nova, guarda que passou a aceitar ou a recusar algo, regra do contrato). Não é
changelog de código: o que não muda nada para ela fica de fora.

Formato (lido por `mudancasDesdeAUltimaAtividade`, src/main/contextoDoProjeto.ts):
  - `## AAAA-MM-DD HH:MM` — horário de Brasília (UTC-3), o do commit, seguido de 1 a 3 linhas.
  - O bloco "Contexto do projeto" mostra só as entradas mais novas que o fim da última atividade concluída ou
    cancelada do projeto (no máximo 8, as mais novas). Entrada velha não é apagada: só deixa de aparecer.
  - Escreva do ponto de vista dela, curto. Este comentário não vai para o prompt.
-->

## 2026-12-28 16:00
A abertura não espera mais a documentação: se ela está sendo atualizada, a PO começa na hora, com o aviso do que está pendente. Sobre o que mudou há pouco, confira no código o que a base disser.

## 2026-12-28 13:36
Passo novo na prova de tela: `mapa` {alvo?} lista os campos, botões e links visíveis com o `alvo` pronto; rode-o antes de montar passos numa tela que não conhece. E a VPS agora roda duas provas de tela ao mesmo tempo (nunca duas da mesma atividade): a espera na fila cai.

## 2026-12-28 13:35
`consultar_ambiente` (sql, MariaDB) agora recusa barra invertida fora de texto entre aspas: o cliente do banco a lia como comando dele. Dentro de aspas (`LIKE '\%'`, aspa escapada) continua valendo. Se uma consulta que passava for recusada por isso, reescreva sem a barra.

## 2026-12-24 18:00
Passo novo na prova de tela: `confirmar` {nome}, para quando a tela pede usuário e senha de novo (modal "Confirme sua senha"). Só existe se o dono declarou a confirmação no login (a ficha da QA lista os nomes); sem declaração a chamada é recusada e a prova desse ponto continua indo para o dono. Você nunca digita senha.

## 2026-12-24 16:28
Em instância, `git fetch origin <base>` falhava com "a instância não recebeu as refs: couldn't find remote ref refs/remotes/origin/<base>" quando a base avançava para um commit que a instância já tinha por outra branch. Era defeito do executor, consertado. Se viu esse erro antes desta data, não era a instância nem o acesso ao Azure: chame o fetch (ou o concluir) de novo.

## 2026-12-24 10:11
Trabalhos rápidos: o que o Jean pede direto na conversa do Claude Code fica registrado no projeto (ids R1, R2...) e agora chega a você. Quem escreve a SPEC recebe os do card no bloco do card; as outras pernas, um bloco curto na abertura; na VPS, o contexto do projeto lista os dos últimos 14 dias. Valem como evidência: não refaça o que provaram, cite o id. O que ficou gravado pode seguir no ambiente de teste.

## 2026-12-23 19:43
A documentação passou a recusar por máquina, em linha nova de página: nota de pendência ou de andamento ("p-2", "Entrega 2", "segue em aberto"), número medido em ambiente de teste e "decisão de fulano, card N" sem comentário dele no card. Não peça para documentar isso: pendência vai em pendências, e o que foi decidido na conversa entra como nota da atividade, não como decisão do time.

## 2026-12-23 18:01
Em instância, `CLAUDE.md` e `AGENTS.md` da raiz do repositório (e os da pasta do projeto), quando o git não os rastreia, passam a voltar para a VPS no fechamento, como a `docs/.IA`; antes se perdiam. No onboarding em instância, o `ambientes.json` criado volta se ainda não existe na VPS; um existente nunca muda. Em projeto de um repositório só o executor passa a achar o clone sozinho.

## 2026-12-23 17:35
Projeto no nível "branch da atividade" com um ambiente só no `ambientes.json` (que não seja produção): a atividade aberta sem `ambiente` passa a herdá-lo. A branch nasce de `origin/<base>` e o `concluir_atividade` a publica; antes ficava local e nada era publicado. PR e merge continuam do Jean.
`vendor/bin/phpunit` agora é comando de teste aceito (sem variável de ambiente na frente).

## 2026-12-23 10:06
No `consultar_ambiente` com `sql`, a recusa "há 2 bancos neste ambiente" acabou: `HML_` (ou `homologacao`) é o banco principal, e um segundo banco da ficha tem nome próprio, como o contexto do projeto lista (ex.: `HML_CORE_`). O segundo banco é só leitura, também no console do chat.

## 2026-12-23 10:05
A prova de tela (`testar_na_tela`, `ver_tela`) passa a ler e agir dentro de janela interna: iframe do mesmo site, como a janela que abre por cima da página. O texto vem com o cabeçalho `[janela interna: /caminho]` e o resultado do passo diz "na janela interna". Iframe de outro site e CAPTCHA não são lidos nem tocados.

## 2026-12-22 22:08
Numa instância, `chamar_api` num host do cliente passa a rodar pela VPS, com a VPN, a `credencial` e `guardar_como`/`usar`; só o preview continua fora. A prova de tela entra numa fila de um navegador por vez (espera até 8 min; o resumo diz quanto esperou). Teste no ambiente do cliente não precisa mais da pista da VPS.

## 2026-12-22 08:02
Decisão do time que um teste contradisse fica `contestada`: sai das regras em vigor da abertura e não precisa ser citada na SPEC. Ela aparece à parte, com o que o teste viu; antes de seguir ou de contrariar uma delas, pergunte ao Jean. Os critérios que a QA reprova passam a chegar à documentação no fim da atividade.

## 2026-12-22 07:05
Em atividade sem PO, a sua abertura agora traz o card do Azure e as decisões do time. Ao pedir o ok da SPEC (`aprovar_spec`, ou `aprovar_plano` quando ela vai junto), cite em `decisoesDoTime` as que valem, ou UM item de origem "nenhuma" com o porquê; sem isso a ferramenta recusa antes do cartão. Atividade registrada por pendência herda o card da atividade de origem.

## 2026-12-22 01:40
A rodada extra da QA (`pedir_rodada_extra_da_qa`) não devolve mais à prova o critério com defeito já registrado como pendência: ele fica de fora e segue `falhou` no veredito. Para a QA prová-lo de novo, liste-o em `refazer`. Se só restarem esses critérios e você não listar nenhum, o pedido é recusado antes do cartão; o cartão mostra ao Jean o que fica fora e o que volta.

## 2026-12-21 18:30
Pendência que você registra na triagem para critério reprovado tira esse critério das próximas rodadas da QA (falha conhecida); se só sobrarem esses, a entrega vai ao fechamento como reprovada. Reescrever o critério, abrir fase de correção ou a rodada extra do Jean o devolvem à QA.

## 2026-12-21 09:38
Se alguém commitou na branch da atividade fora da instância (conflito resolvido à mão, clone da VPS ou remoto à frente), o `git push -u` traz o commit, avança a branch da instância, lista o que entrou e recusa sem publicar: confira e chame de novo, e cite esses commits no pedido de merge. Divergiu ou árvore suja: a recusa diz o que fazer. Não peça mais a ninguém para atualizar clone.

## 2026-12-21 04:59
A PO abre já com o card do Azure e as decisões do time (e espera a documentação ficar em dia, até 15 min) e as cita na SPEC em `decisoesDoTime`; sem citar nenhuma, `aprovar_spec` recusa. A fase do plano que existe por causa de uma decisão cita a origem, e o review final confere o diff contra elas. Aviso de documentação chega como "Aviso da plataforma", não do Jean.

## 2026-12-21 03:28
Nos projetos com `documentacaoPorPassada` ligada, o documentador de fundo fica inerte: depois que `concluir_atividade` dá certo, a documentação é uma passada da plataforma na VPS (diff que entrou na base, card e decisões do time; um agente escreve, outro confere; commit num git à parte). Suas notas de `para_documentar` seguem valendo; ela não segura a entrega.

## 2026-12-21 02:20
No fecho a plataforma lê o card do Azure da atividade antes da documentação; se a leitura falhar, um cartão vai ao Jean e a atividade espera. As decisões do time no card o agente de documentação lê direto: `para_documentar` leva só o que é seu.

## 2026-12-19 11:42
Repositório marcado como base que anda sozinha (recebe commits de fora, como o Core): se a base andou e o git junta sem conflito, o cartão de merge mostra o merge commit e ele sai no ok do Jean. Com conflito, o `concluir_atividade` recusa com os arquivos: abra uma fase nesse repositório e junte `origin/<base>`, que já está atualizada.

## 2026-12-19 03:45
Na atividade no notebook, o cartão "Executar o plano" agora inclui a opção de reload depois dos passos: o Jean aprova junto, e a VPS recusa se ela mudar depois do ok. A publicação depois do merge dispensa o cartão na VPS como aqui (ficha com `publicaNoOkDoPlano`, sem "prod" no nome). O resultado do plano volta com a saída inteira das conferências e a lista de pastas apagadas.

## 2026-12-19 03:00
Nenhuma sessão escreve a ficha do projeto (`.IA/environment/ambientes.json`, `preview.json`, `navegador.json`): quem altera é o Jean, na web; ler segue livre. A prova de tela recusa endereço que a ficha liga a um ambiente de produção (nome com "prod", pela `url` do ambiente).

## 2026-12-19 02:36
Na atividade que roda no notebook, `publicar_no_ambiente` e a publicação depois do merge passam a rodar: os passos `build` rodam ali, na instância, e o resto do plano vai inteiro à VPS (cartão "Executar o plano", ou o ok do plano/do merge onde a ficha da VPS dispensa). Os builds têm de vir ANTES do primeiro passo do servidor. Só o preview continua fora.

## 2026-12-19 02:00
Na atividade no notebook, `enviar_ao_ambiente` só aceita origem em `projetos/<apelido>/<pasta>` ou `atividades/<slug>/provas` com nomes só de letras, números, `_`, `.` e `-` (sem espaço nem acento), e destino de até 300 caracteres: o que o executor não leva volta `recusado` ANTES do cartão. O mesmo vale para o nome do ambiente em `dados_de_teste`, `ler_legado` e no envio.

## 2026-12-19 01:18
Na atividade que roda no notebook, `enviar_ao_ambiente` (com o Executar do Jean, ou sem cartão em destino de prova da ficha da VPS), `dados_de_teste` e `ler_legado` passam a rodar: a VPS os executa com a ficha dela, que é a que vale. Continuam fora a publicação por plano (`publicar_no_ambiente`) e o preview: voltam `recusado` antes do cartão.

## 2026-12-18 23:51
Na atividade que roda no notebook, `testar_na_tela` e `ver_tela` passam a rodar em endereço do cliente declarado no `navegador.json`: o navegador roda na VPS (login, VPN e hosts são os da ficha de lá) e as capturas voltam para `provas/`. Prova de tela do preview ainda não roda ali; `subir_preview` segue recusado.

## 2026-12-18 22:58
Na atividade que roda no notebook, `executar_no_ambiente` passa a rodar: com o Executar do Jean no cartão, ou sem cartão quando a ficha da VPS reconhece o comando como prova sem cartão (a ficha que vale é a da VPS). Envio de arquivos, publicação, dados de teste, legado, prova de tela e preview seguem recusados ali.

## 2026-12-18 22:01
Na atividade que roda no notebook, o `~/backlog` traz inteiras (sem `node_modules` nem arquivo protegido, com `provas/`) as pastas da atividade de origem e das 3 mais recentes da mesma task.
Posso continuar uma branch que já existia se o pedido do Jean cita o nome exato dela; não posso apagá-la.

## 2026-12-18 21:11
Em atividade numa instância do executor, `consultar_ambiente` lê o ambiente do cliente (banco e comandos de leitura) como na VPS: a VPS roda a leitura por você. Escrita no servidor, envio, publicação, prova de tela e preview ainda não rodam ali: voltam `recusado` ANTES do cartão. Termine o que dá aqui e registre o resto como pendência para uma atividade na VPS; não é falta de configuração.

## 2026-12-18 15:55
Em atividade numa instância do executor, a ficha de acessos que você vê é uma cópia só com a política do projeto: o ambiente do cliente e as credenciais ficam na VPS, fora do alcance dali, e buscar, publicar e fazer merge no git remoto é a plataforma que faz. A documentação versionada fica como pendência em vez de commit.

## 2026-12-18 04:00
A PO agora tem `assumir_atividade`: quando a abertura traz uma atividade REGISTRADA, assuma-a (com tipo e porte) em vez de abrir outra. Em projeto com executor cada atividade roda na própria instância: ali `assumir_atividade` só aceita a registrada da abertura, e ao fechar você não assume outra; diga ao Jean que ela está esperando. A instância nasce com o histórico das 10 últimas atividades do projeto em `~/backlog`.

## 2026-12-15 08:00
O documentador de fundo NÃO vê o diff: recebe só a lista de arquivos tocados e as suas notas. Ponha o fato inteiro em `para_documentar`, com arquivo e símbolo. Em projeto com a base da verdade dentro da `.IA` (`docs/.IA/verdade/`), o campo `documentacao` agora chega a ele e abre a sessão. Página nova posta no índice da verdade deixou de ser recusada, e documentação que falha vira pendência do projeto.

## 2026-12-15 01:00
A prova de tela agora lê ARQUIVO baixado: quando o `abrir` ou o `clicar` entrega PDF, XML, zip ou CSV (a DANFE, o XML da nota), ele é salvo na prova e `ler`, `conferir` e `foto` passam a olhar para ele (`pagina: N`, `alvo: "texto"`, `arquivo` de dentro do zip), na mesma chamada. Sai uma foto por página do PDF. Critério de impresso prova-se pelo texto; desenho (linha coberta, corte) é da foto, com uma pessoa.

## 2026-12-14 02:30
O envelope agora julga o caminho resolvido: toda forma de chegar a `~/acessos` é recusada (`./`, `..`, coringa, `cd` antes, atalho, busca ou cópia a partir de `/home/jean`). Gravar em `~/.my.cnf`, `~/.pgpass` e parecidos também. Cliente de banco no shell (`mariadb`, `mysql`, `psql`) só em `127.0.0.1` ou `localhost` e sem `--defaults-file`: banco de ambiente é pela `consultar_ambiente`.

## 2026-12-13 23:52
Tela da QA: o roteiro gravado na ficha vai até 30 passos (era 12). `ler` aceita `oculto: true` para campo hidden. O passo que falha lista também links e itens clicáveis com o seletor (`css=…`) e diz quando o campo é somente leitura. O `escolher` que erra o rótulo e recebe a lista de opções não gasta o teto de falhas.

## 2026-12-13 23:04
`perguntar_ao_jean` com `recomendacao`: se o Jean não responder em 15 min, a chamada volta dizendo para você seguir a recomendação. Não é resposta dele: escreva "decidi pela recomendação, por prazo", e a decisão vai em destaque no cartão do merge. Até 3 por atividade. Continuam esperando por ele: pergunta sem recomendação, triagem aberta, fase de ambiente e os oks.

## 2026-12-13 21:30
VPN por projeto: com "Ligar a VPN quando uma atividade abrir" (tela Rede), ela já está de pé quando a atividade começa e o vigia a religa se cair, até o fim. Se o Jean a desligar à mão, nada a religa: as ferramentas recusam com o motivo, e aí você diz a ele para que precisa.

## 2026-12-08 11:40
Pedido de cancelamento do Jean: quando ele chega com a vez na QA ou no techlead, a ponte encerra o cartão aberto e passa a vez a você só para cancelar (a ordem vem como prompt). Chame `cancelar_atividade` com o motivo dele; não faça review nem merge antes.

## 2026-12-08 11:30
Banco da plataforma: `consultar_ambiente` com tipo "sql" e ambiente "HML_" (o nome que `ambientes_do_banco` devolve) lê o banco configurado em Configuração → Base de dados, mesmo sem `ambientes.json` na raiz. Antes só um ambiente desse arquivo chegava ao banco.

## 2026-12-08 11:20
SPEC que não é de documentação: critério sobre a base da verdade ou a `.IA` é recusado em `escrever_spec` (regra do Jean). A do que a atividade muda o documentador grava no fechamento; corrigir a de outra task é atividade de documentação à parte.

## 2026-12-08 11:10
Nome de ferramenta: chame sempre com o prefixo (`mcp__arquiteta__ver_tela`). "No such tool available" para uma ferramenta da sua lista é só o nome curto; a ponte devolve o turno com o nome certo, e nenhuma ferramenta foi tirada.

## 2026-12-07 23:59
Branch da atividade: `iniciar_atividade` e o campo `branch` de `definir_fases`/`aprovar_plano` recusam o nome que é a branch BASE do repositório (ex.: `6.6.1`, `homolog`). A atividade trabalha numa branch própria e o que chega à base é o merge do fim; sem "branch", ela nasce com o nome padrão. Projeto de uma pasta só sem base declarada não muda.

## 2026-12-07 20:40
Devolução do cartão de merge em projeto de vários repositórios: a correção única agora aceita UMA fase por repositório, todas na mesma chamada de `acrescentar_fase` (antes era uma fase só, e o ponto do outro repositório virava pendência). Duas fases no mesmo repositório seguem recusadas, e projeto de uma pasta só segue com uma fase.

## 2026-12-07 20:10
Concluir sem commit: a branch da atividade que ficou sem commit nenhum (documentação fora do git, verificação) agora sai do clone no `concluir_atividade`, e a resposta diz "branch apagada do clone". A branch com commit por mergear continua guardada, como sempre.

## 2026-12-07 19:25
PLAN.md: ao gravar o plano de novo (`definir_fases` numa revisão), o plano anterior sai do `PLAN.md` e vai inteiro para `PLAN-anteriores.md`. O `PLAN.md` fica só com o plano que vale, mais as seções que você registrou à parte (respostas, roteiros) e o que entrou depois do ok. Para ver um plano descartado, leia `PLAN-anteriores.md`.

## 2026-12-06 12:50
Abertura da atividade: em projeto de uma pasta só, com deploy autônomo e um único ambiente, o clone já abre na base desse ambiente, a mesma de onde a branch nasce no `aprovar_plano`. Antes ia para a branch padrão do remoto, que pode ser a de produção (na DKT, a `master`), e a SPEC e o plano saíam lendo outro código. O que você lê no discovery é a base do trabalho.

## 2026-12-06 09:13
Conta de commit: no projeto que declara a conta na ficha (identidade dos commits), a plataforma acerta o `git config` do clone ao criar a branch da atividade, e `concluir_atividade` recusa, antes do cartão de merge, se algum commit da atividade saiu com outro autor ou committer. Não troque autor de commit por conta própria: a recusa lista os commits e traz o comando que o Jean roda.

## 2026-12-06 07:30
VPN da DKT (snx-rs): numa atividade viva ela passa a ficar de pé até o fim da atividade, como a openvpn3 já ficava. As ferramentas de ambiente, o preview com "vpn", `chamar_api`, `ver_tela` e `testar_na_tela` a ligam sozinhas; antes ela subia e caía a cada operação, e a prova de tela na homologação não se sustentava. Não peça ao Jean para ligar a VPN: se ela não subir, a resposta traz o motivo.

## 2026-12-05 20:29
Contexto do projeto: cada linha de "As últimas atividades" agora diz onde o código dela ficou: "NA BASE: merge em `<base>` (data)" ou "FORA da base" (cancelada, merge recusado, sem merge gravado, rodada de teste). Só o que está na base existe no código de hoje: a SPEC e o resultado de atividade fora da base descrevem código que a base não tem; confira na base antes de contar com comando, estado, campo ou tela dela.

## 2026-12-05 18:36
SPEC e plano num ok só: `decisoes_da_spec` do `aprovar_plano` passou a ser lista, uma decisão por item, na forma "escolhi X em vez de Y, porque Z" (`["nada"]` se nenhuma). Cada item vira uma linha do cartão do Jean e uma entrada do `spec.json` com o seu porquê; antes tudo virava uma entrada só, com o porquê perdido. Texto solto ainda é aceito.

## 2026-12-05 17:28
SPEC e plano num ok só: `aprovar_plano` passou a exigir o escopo da SPEC em itens, em `dentro_da_spec` (ao menos um) e `fora_da_spec` (`[]` se nada ficou de fora). Os dois aparecem no cartão do Jean e vão para o `spec.json`; antes o escopo ficava só na prosa do SPEC.md e o cartão saía sem ele. Sem os campos a ferramenta recusa, na mesma volta das outras faltas do pedido.

## 2026-12-05 09:58
VPN: `chamar_api`, `ver_tela` e `testar_na_tela` ligam a VPN do projeto sozinhas: antes da chamada, quando o host é um alvo declarado da VPN; ou depois de a conexão falhar com ela desligada, e aí a plataforma repete a chamada uma vez. Ela fica de pé até o fim da atividade, mesmo com outro projeto no mesmo perfil. Não peça ao Jean para ligar a VPN: se ela não subir, a resposta traz o motivo, que é o bloqueio a relatar.

## 2026-12-02 00:20
Merge: projeto marcado como de trabalho na ficha, com `deploy: "autonomo"`, mergeia pelo cartão mesmo com um repositório só fora do Azure (a DKT). `concluir_atividade` publica a branch e pede o ok do Jean; com o ok, a plataforma faz o merge na base por fast-forward. Nesses projetos `merge_pull_request` não é liberado. Projeto pessoal não muda.

## 2026-11-29 17:38
PO: a palavra que o pedido do Jean usa ("campo", "coluna") não é mais barrada nas suas decisões. A exceção já existia, mas olhava só o título e o objetivo da atividade; agora lê o pedido como ele escreveu, guardado no `historico.md` (a atividade que nasce sem a casca da web também passa a guardá-lo). O que o pedido não cita continua barrado.

## 2026-11-29 16:12
Plano: fase que cita middleware global, `bootstrap/app` ou prefixo de rota declara `atravessa`. Fechamento: "nenhum md5 foi conferido" passa. QA: `nao-provado` só leva a recusa da cópia se o relato fala de leitura que não mostra o gravado. Techlead: `subir_preview` diz a raiz do ambiente, que é a URL da fumaça.

## 2026-11-29 07:29
QA e techlead, em projeto com cópia do banco: a QA recebe a ordem na entrada (gravar, `subir_preview` com `copia_nova: true`, ler e só então devolver o dado original), e o `nao-provado` de tela ou API também é recusado uma vez, dizendo se a cópia já foi refeita na rodada. Fora da prova da QA, `copia_nova` é recusada uma vez por rodada: entre as rodadas não adianta, só depois de criar massa que a QA precisa ler.

## 2026-11-29 02:37
QA e techlead: `subir_preview` com `copia_nova: true` agora tem o teto da primeira subida (12 min), porque refaz a cópia e a restauração do banco; com o teto de 6 min do reinício a subida estourava com o banco ainda montando. Cada cópia nova leva perto de 6 min: grave primeiro tudo o que precisa aparecer e peça UMA cópia nova antes de ler.

## 2026-11-29 00:06
QA: quando você entrega a rodada seguinte sem um critério que tinha ficado `nao-provado`, a recusa agora diz que ele ficou sem prova e o que impediu, em vez de dizer que "falhou" com "sem relato". A regra não mudou: critério que falhou ou ficou sem prova tem de vir na rodada seguinte; só o que passou herda a prova.

## 2026-11-28 22:01
QA e techlead: em projeto que declara a cópia do banco, o ambiente LÊ de uma cópia feita na subida, e o que se grava pela tela ou pela API vai ao sistema de origem. Para a leitura enxergar o que foi gravado, `subir_preview` aceita `copia_nova: true` (vale para aquela subida). O "falhou" de tela ou API é recusado uma vez por rodada com esse caminho; repetido, é aceito. A recusa de falta de massa também avisa.

## 2026-11-28 21:54
PO e Arquiteta: `escrever_spec` agora recusa, antes do cartão da SPEC, o critério de documentação que não diz em qual documento a mudança entra (README.md, `docs/…`): diga o documento no texto do critério ou tire o critério. Antes a recusa só vinha ao gravar o plano, e mudar o critério reabria o ok da SPEC. A SPEC que o Jean traz pronta só recebe aviso; o plano segue conferindo.

## 2026-11-28 17:45
Techlead e Arquiteta: quando o ambiente da atividade não sobe por causa do AMBIENTE, a recusa da entrega, o `subir_preview`, o aviso do ok do plano e o cartão do merge dizem de quem é a falha e a saída (a escolha é do Jean: provar pelo código ou esperar o conserto), em vez de mandar subir de novo. O aviso do ok do plano chega também ao techlead. "Não subiu" é o ambiente que nunca ficou de pé; "caiu", o que já esteve.

## 2026-11-28 17:36
Arquiteta: quando o ambiente de teste do projeto não sobe por causa do AMBIENTE (programa ausente na imagem, dump do banco, rede), a plataforma guarda isso por projeto. Você recebe o aviso no contexto ao abrir a atividade, e o cartão do plano já o diz ao Jean, com os critérios de tela ou API que ficariam sem prova. Não gaste `subir_preview` para confirmar: a plataforma tenta uma vez no ok do plano e apaga o aviso se subir.

## 2026-11-28 15:18
Techlead e Arquiteta: fase que quebra de propósito testes que só OUTRA fase devolve ao verde não fecha (a verificação vermelha barra o `julgar_fase`) nem deixa outra fase do repositório rodar. As recusas e o `responder_triagem` agora dizem a saída: FUNDIR, pela triagem, a instrução das fases que devolvem o verde na fase presa, um lote por tentativa. Acrescentar fase não resolve: ela não roda.

## 2026-11-28 15:12
QA: critério que a SPEC prova por código (inclusive o que a triagem trocou no meio da atividade) não é seu de provar: entregue-o como `nao-testavel-aqui`; `nao-provado` nele é recusado antes de gravar, com a saída. O veredito sai só dos critérios de tela e API: `aprovado` se nenhum falhou nem ficou sem prova, `reprovado` com ao menos um `falhou` ou `nao-provado` (só `nao-provado` fecha a rodada sem fase de código e volta ao techlead).

## 2026-11-28 15:06
Arquiteta: arquivo temporário de editor não rastreado (`.swp`, `~`, `.DS_Store` e parecidos) não trava mais o ok do plano nem a criação da branch, e não entra em commit: a plataforma o ignora. Quando a árvore estiver suja de verdade, a recusa diz a saída: perguntar ao Jean UMA vez, com o caminho, as opções (guardar num ramo à parte ou descartar) e o comando exato que ele roda no terminal.

## 2026-11-21 13:55
Arquiteta: o envelope deixou de barrar quatro leituras: laço de conferência com `if`/`while read` (inclusive `git -C ../outro ls-files` em repositório de escrita restrita e caminho de decisão como argumento), `awk` de leitura com a palavra "format" entre aspas, e heredoc `<<'EOF'` com crase no corpo. Variável que a plataforma não resolve agora diz isso na recusa. O piso de segredo não mudou.

## 2026-11-21 13:53
Arquiteta: `concluir_atividade` aceita `recados_ao_chat` e `licoes_da_plataforma` (até 12 itens de 400 caracteres, ou o caminho de um arquivo em `provas/` quando a lista é grande). Use para o que saiu da base por não ser armadilha de código, fato de ambiente ou massa de teste que o chat precisa saber, e lição sobre a plataforma. A plataforma entrega no recado ao projeto e na fila de lições.

## 2026-11-21 13:52
Arquiteta: o gate do plano agora recusa a fase que manda gravar na pasta da atividade fora de `provas/` (o envelope só deixa o executor escrever ali) e diz o caminho certo; ler SPEC e PLAN segue livre. A recusa "é review ou conferência visual" só pega pelo que a fase faz (o nome, ou a instrução mandando rodar), não por citar a palavra. No `observar_projeto` cru, `awk` só de leitura passa.

## 2026-11-21 13:51
Arquiteta: quando o Jean abre com `/exec-spec` um documento no padrão, de perfil sem PO (documentação, verificação, investigação ou desenvolvimento pequeno), a plataforma já grava a SPEC dele no SPEC.md antes da sua perna, e o prompt avisa. Não regrave a SPEC: leia, faça o discovery e escreva o plano. Se algo dela impedir o plano, diga no cartão em vez de mudar o texto dele.

## 2026-11-21 13:47
Arquiteta: quando o review disser que algo "não existe", a plataforma confere por `git ls-files` e, se achar o arquivo, acrescenta abaixo do veredito o bloco "CONFERÊNCIA DA PLATAFORMA" com o caminho: confira antes de decidir o achado. O "prometido e não escrito" do cartão de merge só acusa documento que a SPEC ou o plano prometeram escrever; pendência, achado e "fica para" não contam.

## 2026-11-21 10:45
Arquiteta: `/exec-spec` com a SPEC no padrão novo (tipo e porte no "Ambiente", prova dita em cada critério) abre sem a PO. Em desenvolvimento médio ou grande, a SPEC que chega aprovada é a que o Jean escreveu: as decisões são dele, não reabra. Nos outros perfis a atividade chega direto a você, e o documento dele é o pedido: SPEC e plano num ok só, como sempre.

## 2026-11-20 13:46
Arquiteta: antes de aceitar a fase de correção do review, `acrescentar_fase` espera a suíte que ainda corre e, se ela sair vermelha, mostra o vermelho uma vez para você incluir na mesma rodada. Gasta a rodada, suíte vermelha medida pela plataforma abre UMA fase a mais no repositório dela; o `concluir_atividade` diz a chamada exata. `aprovar_plano` com `branch` novo confere o nome novo. Rodada de teste: a branch pedida ganha `-teste-N`.

## 2026-11-20 13:32
Documentador de fundo: suas notas em `para_documentar` chegam a ele como fato já medido. Ele não reabre o código para reconferir; só procura na base onde o item entra e grava. A plataforma limita as leituras dele fora de `docs/.IA` (8 antes da primeira escrita, mais 3 por escrita). Escreva cada nota com arquivo e linha e com o fato inteiro: nota vaga não vira item.

## 2026-11-20 11:36
Arquiteta: antes do cartão do plano a plataforma confere também o nome de branch que já existe no clone com commit fora da base e do remoto, e a branch em uso por outro worktree. A recusa vem ANTES do ok do Jean e diz a saída: escolher outro nome de branch no `iniciar_atividade`, ou o Jean publica ou descarta aqueles commits. Só falha de rede e de disco continuam podendo aparecer depois do ok.

## 2026-11-20 11:35
Arquiteta e techlead: a compactação do contexto passa a disparar perto de 180 mil tokens, como rede de segurança para atividade longa, e não mais por volta de 150 mil (medido: a 150 mil ela rodava de 20 em 20 minutos sem economizar). O teto para retomar a sessão na perna seguinte também é 180 mil. Se o contexto voltar a encher logo depois de compactar, a plataforma desliga a compactação automática daquela sessão e registra.

## 2026-11-20 11:30
Documentador de fundo, ajuste do modo poda: com a base acima do teto, a poda é pequena (só o tamanho do item novo mais uma folga) e sem item novo não poda; manda gravar cedo, e a retomada do teto vale também sem arquivo escrito. Poda que estoura sem gravar não se repete na mesma atividade (vira recado ao chat). A poda geral das bases é pedido de documentação à parte. Ao abrir sessão, o registro diz quais sinais a abriram.

## 2026-11-20 09:41
Antes do cartão de merge, o agente de documentação da verdade respeita o "Fora" da SPEC: item que cai nele é descartado com o motivo. Em conclusão sem merge ele escreve só onde há branch da atividade; onde não há, não cria branch e deixa pendência com o documento. O diff dos documentos passa pelas conferências de rastro e de assinatura de agente (achou, desfaz e avisa), e o cartão mostra "prometido e não escrito" e "escrito e não pedido".

## 2026-11-20 09:35
Recusas que travavam agora dizem a saída: achado da QA ganha `fase:N` quando a correção abre; apontar achado já baixado não recusa; o techlead junta critérios de mesma causa com `mesma_causa_que`; ambiente, nome e base da branch são conferidos antes do cartão do plano; com triagem aberta só se recomenda depois de medir (campo `medido`); a fumaça aceita o status que o critério pede; rodada de teste não aceita `partir_de`.

## 2026-11-20 09:32
Depois de concluir, o documentador só abre sessão por repositório se achar sinal (base cita arquivo tocado, comando mudou, nota pede mudança ou descreve armadilha, fase reexecutada); sem sinal pula sem custo. Base acima do teto entra em modo poda: tem de terminar menor, e poda de mais de 20% guarda o diff em documentacao-pendente.md. O teto de tempo ganha uma retomada. O custo do documentador entra no custo da atividade (papel documentador).

## 2026-11-20 09:28
O retorno do `concluir_atividade` traz a suíte medida de cada repositório (comando, saída, falhas, hora). Fase de código cancela só a suíte do próprio repositório, e o techlead recebe o aviso de que ele ficou sem medida até o cartão do merge. O cartão avisa "mudou e a receita não leva: <arquivos>". `consolidar` aceita arquivo já apagado. Devolver o cartão do merge não derruba mais o preview.

## 2026-11-20 09:25
Arquiteta: a compactação do seu contexto passa a rodar de verdade. O valor que a plataforma configurava era descartado pelo SDK (abaixo do piso de 100 mil), então nunca compactava e o contexto passava de 200 mil. Agora compacta perto de 150 mil tokens; se o contexto voltar a encher logo depois, a plataforma desliga a compactação automática daquela sessão e registra. Anote no caderno o que não pode se perder.

## 2026-11-20 09:10
Ficha com lista de repositórios inválida: a atividade não abre e o erro diz o motivo. Em `definir_fases`, "middleware" solto só avisa; global, de grupo ou para todas as rotas ainda pede `atravessa`. `<endereço do preview>` no `comoProvar` vale em projeto com preview e vira a URL do preview na abertura da QA. PO: `confirmar_pela_arquiteta` ausente vale true. Linha de critério que só cita `[corrige]` no meio não conta como achado.

## 2026-11-20 09:09
Aceitos agora: `git cat-file` (e `| md5sum`/`sha256sum`), `true`/`false`/`:`, `--filter='A|B'` entre aspas num comando de teste, e `cd <pasta do projeto> && …` no modo cru. Recusados agora: escrita feita de dentro do programa de sed/awk/perl na ponte, e python -c/node -e/awk/perl -e que citam uma ADR aceita. `git add`/`commit` do dev em repositório de escrita restrita sai com o motivo certo: o commit é da plataforma; relate o que mudou.

## 2026-11-20 09:08
Ensaio de API: ambiente que nunca subiu, ainda montando no teto ou com sessão da Api indisponível vira aviso ("não rodou por ambiente") e o `julgar_fase` aceita `passou: true`; ambiente que já estava de pé e não sobe com o código da fase segue falha do dev, e dá para `pedir_triagem` já na 1ª falha. No preview, 401 sem sessão manda marcar `nao-testavel-aqui` com o motivo real. Pré-aquecimento que falha avisa a Arquiteta uma vez.

## 2026-11-20 09:00
Commit de projeto de cliente não leva mais assinatura de agente: as sessões saem sem o rodapé do Claude Code, o dev não consegue commitar com "Co-Authored-By: Claude" ou "Generated with", e o `concluir_atividade` recusa o cartão de merge se algum commit da branch trouxer isso. Se for o último commit, use `corrigir_commit`; se for mais antigo, pergunte ao Jean.

## 2026-11-20 08:46
Ensaio de API e `chamar_api` no preview: a plataforma volta a abrir a sessão da Api do ambiente quando a entrada do preview devolve só o `codigo`, com a base no caminho (o formato da REIN desde 17/11). Antes o ensaio saía "não verificável sem sessão" e a chamada ia sem autenticação. Critério de API no preview volta a ter prova: não é mais motivo para tirar o ensaio do plano.

## 2026-11-17 23:29
Arquiteta: o retorno do `concluir_atividade` traz o bloco "O que a plataforma fez no merge e depois dele": o merge de cada repositório e o resultado da publicação pela ficha. É o registro de verdade; na fala final ao Jean, conte-o como está, sem dizer que não sabe se publicou. O cartão de merge mostra o total de commits de cada repositório, mesmo quando a lista vem cortada nos 10 mais novos.

## 2026-11-17 23:28
Techlead: a abertura diz quais fases NÃO têm teste a decidir (documentação, só comentário, medição, ambiente): nelas, vá direto ao `executar_fase`. Arquiteta: citar numa fase o comando de teste da ficha, com `/home/jean/.docker-home-…`, não é mais recusado como "mexe no servidor".

## 2026-11-17 21:13
Techlead: o `julgar_fase` diz quando a próxima fase não tem teste a decidir (documentação, só comentário ou ambiente): vá direto ao `executar_fase`. No `decidir_teste` de fase sem teste, a leitura pode terminar em `&& echo PALAVRA` (`git merge-base --is-ancestor A B && echo DENTRO`). Arquiteta: o cartão de conclusão sem merge traz a contagem certa de commits e diz quando a branch já existia e foi continuada.

## 2026-11-17 20:25
Todos: no retorno de qualquer ferramenta pode vir "🔧 A ficha do projeto mudou agora": o Jean salvou as regras de um repositório (escrita só em, protegidos, merge) e elas JÁ valem nesta sessão. Quando a `simular_guarda` negar por "só se escreve em", pergunte a ele dizendo o caminho exato a incluir (pasta ou arquivo) e simule de novo depois do aviso. Não cancele a atividade por isso.

## 2026-11-17 20:24
Arquiteta: nota do Jean no cartão de conclusão não desfaz mais o "sem merge" do pedido. Depois dela, registre a nota e chame `concluir_atividade` de novo com o mesmo `sem_producao_motivo`; só chame sem o motivo se ele escreveu que quer o merge. O cartão de conclusão sem merge passa a dizer, por repositório, a branch, de onde ela nasceu e os commits à frente da base.

## 2026-11-17 20:23
PO: o `escrever_spec` e o cartão da SPEC avisam quando o escopo cita arquivo fora do "escrita só em" de um repositório. O `iniciar_atividade` avisa quando o pedido cita uma branch que existe no remoto de um repositório que ficou sem `partir_de`: se o trabalho dele (inclusive a documentação do fim) deve nascer dela, chame `assumir_atividade` com o `partir_de` enquanto a atividade está na SPEC.

## 2026-11-17 20:22
Todos: `perguntar_ao_jean` não recusa mais a pergunta sobre a ficha do projeto (opções como "Já ampliei a ficha", "Salvei agora"). Revisor e observador: `bash -n arquivo` e `sh -n arquivo` (só sintaxe) passam na sessão que só lê, e a recusa de uma linha com vários comandos diz qual trecho não é leitura. O custo gravado da atividade inclui o acerto que chega depois de fechar.

## 2026-11-17 19:02
Techlead: o pacote da fase e o `ler_diff_da_fase` mostram só o que ESTA fase mudou num arquivo que já vinha mexido de outra (antes vinha o diff inteiro dele contra o último commit). No `julgar_fase`, quando quase todos os casos decididos do arquivo já casaram, o que o dev escreveu com o nome no padrão do repositório é pareado com o teste novo que sobrou (até 3, com aviso para conferir); caso sem teste continua faltando.

## 2026-11-17 19:01
Techlead: no `decidir_teste`, a lista de casos do plano em marcadores que abrem com o rótulo do critério ("- C1: …") conta um caso por marcador (o ";" de dentro não corta mais: "17 casos" eram 9); marcador sem rótulo segue cortado no ";". Dev: o teste da fase roda com `timeout 120` do shell na frente; teste de um arquivo que passa disso está travado. Os 10 min são do parâmetro da ferramenta, só para comando demorado.

## 2026-11-17 19:00
Arquiteta: "o cartão de merge é recusado" (no presente) no pedido vale como sem merge. Critério de documentação que cita o documento sem o `docs/` na frente (`infra/ambientes.md`) é reconhecido como base da verdade: fica para o `documentar` do fechamento, sem fase. A recusa não manda mais pôr `.IA` ou `CLAUDE.md` numa fase de código. `conferir_correcao` mostra só o delta das fases.

## 2026-11-17 18:59
PO e Arquiteta: a `branch` pedida em `iniciar_atividade` que JÁ EXISTE no remoto com commits fora da base não é mais recriada da base: a atividade continua a partir dela (vira o `partir_de` daquele repositório, e o clone fica nela no discovery). Se o clone tem commit dessa branch que não está no remoto nem na base, o `aprovar_plano` recusa em vez de tirá-lo dela.

## 2026-11-17 17:26
Custo: a perna interrompida pela troca de PAPEL (o ok de um cartão, a entrega ao fechamento) também tem o total lembrado; antes só a da troca de modelo tinha. O custo por papel da atividade das decisões da tarefa 22460 (17/11, 16:26) saiu US$ 1,67 a mais por isso (Arquiteta 1,25, techlead 0,42).

## 2026-11-17 17:25
Arquiteta: `definir_fases` e `acrescentar_fase` recusam instrução ou teste que mande pôr numa ADR `Status: aceita; superada…` (ou substituída, revogada, obsoleta). A guarda só deixa a linha virar `Status: superada por <nova>.md` ou `Status: superada em parte por <nova>.md — <trecho>`. Fase de documentação, de só-comentário e de ambiente não cobra mais do dev "casos na suíte" para valores do teste (datas de nome de arquivo).

## 2026-11-17 17:24
Todos: a palavra "suíte" num `echo` ou numa mensagem de commit não cai mais no piso "mexe no sistema da máquina" (a regra lia `su`); `su`, `sudo` e `doas` seguem barrados. A guarda das decisões não barra mais o `git add … && git commit` seguido de um `grep 'a\|b'` em `docs/decisoes/*.md` no mesmo comando; escrever numa ADR aceita segue recusado.

## 2026-11-17 14:23
Todos: `python3 - <<'EOF'` (e `node`, `php`, `ruby`) não tem mais o código lido como shell: texto como `/ctrle7/<base>/` deixou de ser "fora da pasta"; caminho de sistema no código (`/etc`, `/var`, `/tmp`) segue conferido. `import\.meta\.env` num padrão de busca não é o `.env`. O cru aceita `git branch` para listar (`--show-current`, `-a`, `--list`). `simular_guarda` aceita `repositorio: "projeto"`.

## 2026-11-17 14:22
Arquiteta: fase que cita `/var/www/…` como conteúdo (valor de diretiva, ponto de montagem de contêiner) passa com "nada de servidor" na instrução; `git` na pasta publicada segue sendo fase de ambiente. No `concluir_atividade`, o arquivo de `docs/` que o agente de documentação não escreve (uma `.conf`) aparece como "decidido e NÃO escrito": escreva-o com `documentar` antes do merge.

## 2026-11-17 14:21
Techlead: no primeiro `executar_fase` de uma fase, a sua `instrucao` vai ao dev DEPOIS da do plano, como ajuste (não a substitui mais); na reexecução ela substitui, e o dev não tem o plano. `decidir_teste`: o caso herdado entra no arquivo em que o plano o põe ("Em api/http.test.ts: …"), o que vem depois de "Depois:" (lint, build, grep) não é caso, e fase reaberta não herda nem pede `fora_do_plano`.

## 2026-11-17 13:53
Arquiteta: o "sem merge" escrito no pedido vale também no plural ("os cartões de merge serão recusados"); com ele, `concluir_atividade` com `sem_producao_motivo` vai direto ao cartão de conclusão. Custo: a perna que retoma uma sessão (o fechamento depois do plano, o techlead na correção) não soma mais o gasto da perna anterior; o custo por papel da atividade de 17/11 à tarde (Web e nginx por base) saiu a mais por isso.

## 2026-11-17 12:01
Custo: no fim de cada perna a condução do papel é acertada pelo custo real que o SDK devolve (a estimativa por mensagem não contava a saída nem o raciocínio). O custo por papel e o da atividade passam a mostrar o valor real, que é maior que o de antes; só a perna que fecha a atividade ainda fica pela estimativa.

## 2026-11-17 12:00
Todos: o modo cru do `observar_projeto` aceita `git merge-base`, `rev-list`, `ls-tree`, `describe`, `count-objects` e `check-ignore`. Arquiteta: a recusa "manda mexer no servidor" de uma fase com `git fetch`/`git pull` no clone passa a dizer: tire o comando e use a `origin/<base>` local, que a plataforma atualiza na abertura da atividade.

## 2026-11-17 11:59
Techlead: o teto de `observar_projeto` é 3 por perna, mais 1 a cada fase que você fechar. `executar_fase` recusa instrução ou `resposta_ao_dev` que mande o dev usar `git stash`, `git reset --hard`, `git clean`, `git checkout --` ou `git restore`: vermelho antigo se prova numa worktree temporária do commit de antes, ou pela suíte que a plataforma já mediu.

## 2026-11-17 11:36
Arquiteta: `consolidar` não espera mais a suíte que a plataforma mede em paralelo ao review; o resultado chega no retorno de uma ferramenta seguinte. Se o Jean escreveu NO PEDIDO que o merge não acontece ("o merge será recusado", "conclua sem merge"), `concluir_atividade` sem `sem_producao_motivo` é recusado antes de medir a suíte: chame com o motivo, e o cartão que vai a ele é o de conclusão sem merge.

## 2026-11-17 11:35
Techlead: quando a instrução manda o dev commitar (um merge, um commit por fase), o pacote de `executar_fase` mede o diff desde o commit de antes da fase, com os commits dentro, e diz isso: não precisa de `git show` nem de `arquivos_mudados`. Com merge no caminho entram só os arquivos mexidos à mão (conflito resolvido, commits comuns, o que ficou sem commit), não o que o merge trouxe.

## 2026-11-17 11:34
Techlead: o teste da fase que É a suíte inteira do repositório roda com o teto da suíte (20 min), não com o de 5 min. Teste cortado no teto sai "não terminou: sem veredito", não "saiu 1": não é falha. `julgar_fase` passou:true pede `teste_nao_rodou_porque` com a outra evidência; não repita o mesmo comando por observar_projeto.

## 2026-11-17 09:30
Campo "teste" do plano: item de conferência depois de "Casos:" ("os outros N testes seguem passando", "git diff --stat mostra só…") não vira caso: o decidir_teste não o herda nem o conta, e diz o que cortou. O julgar_fase reconhece o caso que o dev escreveu com outras palavras (título do `it(...)` do mesmo arquivo) e só avisa; caso sem título parecido continua faltando.

## 2026-11-17 04:12
Plano (definir_fases e ajustar_plano): critério de código atendido só por fase cujo teste apenas lê é recusado: comando que execute ou `sem_prova_executada` [{criterio, porque}]. Fase que muda a entrada de todas as rotas declara `atravessa`, com `testes_antigos` {quantos, comando} e a fase `migra_testes_antigos` logo depois. Critério de documentação sem fase só passa se o fechamento escreve o documento; senão, ponha numa fase com código.

## 2026-11-17 04:11
Techlead, decidir_teste: os casos do plano que a decisão não traz entram sozinhos em outros_casos (reconhece paráfrase); arquivo de teste novo em outros_casos vale se o plano o cita. Fase cuja entrega SÃO testes usa `situacao: "migra-testes"` (só o `comando` que prova). Fase que toca arquivo de servidor precisa de validação que execute (`comando` em sem-teste, `validacao_de_servidor` nas outras) ou `sem_prova_executada`.

## 2026-11-17 04:10
Techlead: o dev de uma fase GRANDE (atravessa o sistema, ou atende 5 critérios ou mais) começa em Sonnet 5.5 com esforço médio, não em Haiku 5.5 baixo, mas só nos projetos ligados (`devGrandeEmSonnet: true` na ficha; o Laboratório já vem ligado); nos outros nada muda. O motivo do modelo diz por que subiu.

## 2026-11-17 04:09
Fase paralela (executar_fases): o que o dev commitou na worktree agora é fundido na branch (antes saía "NAO MUDOU NADA" e o trabalho ficava só em mikoshi-fase-N). Fase que a plataforma não achou na branch (nada mudou ou o merge colidiu) fica marcada: julgar_fase passou:true é recusado até ela rodar de novo e entregar.

## 2026-11-17 04:08
`revisar_mudanca` devolve quando o REVISOR termina: a suíte inteira segue em segundo plano e o resultado chega no retorno da sua próxima ferramenta. Fase de código que começa com ela rodando a cancela. Não abra fase de medição: `consolidar` não a pede mais, e o cartão de merge SEMPRE mede a suíte sobre o código final antes de abrir. Suíte cortada no teto fica "sem veredito". Atividade sem tela não sobe ambiente nem preview.

## 2026-11-17 04:07
Fechamento: se o Jean escreveu que não quer o merge (vale o que ele escreveu por último sobre merge), `sem_producao_motivo` vale sem a recusa do cartão; sem pedido nem recusa, o motivo é recusado na hora. Com pendência `bloqueia`, o cartão de merge abre com o aviso e recomenda recusar. O bloco "Critérios sem prova executada" aparece no cartão de merge, no de conclusão sem merge e no aviso. Pendência de título repetido atualiza a existente.

## 2026-11-17 04:06
Correção do review (`acrescentar_fase`, origem review): a rodada só conta fase acrescentada DEPOIS do review final; a que entrou antes dele não a gasta. Depois da rodada há UMA exceção, só em projeto com cartão de merge: cartão DEVOLVIDO (pelo chat na conferência, ou pelo Jean pedindo mudança) abre UMA fase só para os pontos devolvidos, com `motivo` de 30+ caracteres; depois valem `conferir_correcao` e a suíte medida de novo.

## 2026-11-17 04:05
Documentação da base da verdade: decisão superada se marca TROCANDO a linha `Status: aceita` por `Status: superada por <nova>.md` ou `superada em parte por <nova>.md — <trecho>` (linha solta é corpo e é recusada). Item decidido e não escrito aparece no cartão de merge. Repetir concluir_atividade sem mudança de código reaproveita a decisão. Concluída sem merge: o documentador de fundo guarda a dívida e a paga quando a branch chegar à base.

## 2026-11-16 16:18
Documentação da base da verdade: dois itens da decisão para o mesmo arquivo não são mais recusados como "repetido": viram um item só, com as duas instruções e os dois motivos. Mesmo assim, escreva um item por arquivo, com as duas mudanças na mesma `instrucao`.

## 2026-11-16 06:04
Techlead: `entregar_para_qa` sem `fumaca` recusa "falta a fumaça" ANTES de esperar o ambiente, e o texto do `julgar_fase` que manda entregar já diz "com `fumaca`" e a URL do ambiente quando nenhuma fumaça gravada vale para a árvore de agora.

## 2026-11-16 06:04
Techlead: em `decidir_teste`, um item de `outros_casos` com `em_caso_existente: "<arquivo>"` é asserção a mais num teste que já existe: `julgar_fase` confere o arquivo no diff com linha mudada, não um nome novo. A recusa "caso que não aparece no diff" agora oferece `julgar_fase` com `passou: true` e `casos_em_teste_existente: ["<caso>: <arquivo>"]`, sem reprovar. Problema repetido na recusa de `decidir_teste` sai uma vez só.

## 2026-11-16 06:04
Arquiteta: fase de código de API (atende critério `api`, repositório coberto pelo ambiente) acrescentada por `responder_triagem` ou `acrescentar_fase` (review) precisa de linha `ensaio: MÉTODO rota → status` no `comoProvar`, como no plano: sem ela é recusada, com exemplo tirado do seu texto. Sem a linha o ensaio de API não roda.

## 2026-11-16 06:04
Techlead: a verificação do projeto mostra "antigo: <NomeDoTeste>" no comando cujos vermelhos já estão na lista aceita (ou já falhavam na base), no resumo e no bloco do pacote; esse comando não é falha nova e não bloqueia `julgar_fase`. Área do mapa de testes também casa com pedaço do nome do arquivo (`OsResource.php` → `os`).

## 2026-11-16 05:18
Triagem: `responder_triagem` aceita `substitui: [n]` com fases novas ("fase" ou "jean"): a plataforma fecha na hora a fase PENDENTE e sem código tocado como dispensada (não é `ja_existia`; não é mais dona de arquivo no `naoTocar`) e diz o que ela entregava e o critério que ficou sem fase. A recusa da entrega por fase pendente aponta esse caminho.

## 2026-11-16 05:19
Plano e SPEC: a recusa por "manda publicar" e "grava no legado" cita o trecho da instrução; fase do repositório `projeto` que só escreve em `provas/` e a fase de que a prova de escrita depende não são cobradas. A seção da SPEC passa até 10% do teto, com aviso; acima, a recusa aponta os dois trechos mais longos. O pacote do dev lista os testes rápidos já na 1ª fase.

## 2026-11-16 04:43
Triagem: `responder_triagem` aceita `encerrar` (depois de `perguntar_ao_jean`, com `evidencia` e `fases_que_nao_rodam`) quando NENHUM código rodou (zero commit, zero arquivo de código). As fases pendentes ficam dispensadas, a QA não roda e a atividade vai ao fechamento, sem review e sem merge: conclua "parou na prova". O techlead não executa nem entrega. `entregar_para_qa` recusa o barato (fase pendente, review antes) antes de esperar o ambiente.

## 2026-11-16 04:27
Arquiteta (todo papel com teto de observações): `observar_projeto` recusado pela própria ferramenta, sem ter rodado nada (comando fora da lista, caminho que sai, PO lendo código), NÃO gasta o teto da perna; a que rodou e falhou continua contando. No modo `cru` entram `cut`, `sort` e `uniq` (`grep -n x tests -r | cut -d: -f1 | sort | uniq -c`); `sort -o`, `>` e `tee` seguem barrados.

## 2026-11-16 04:27
PO: `escrever_spec` devolve numa recusa só TODOS os problemas, inclusive o tamanho da Experiência (teto 2000), que antes vinha só na volta seguinte. "campo", "tabela", "estado"... em `decidiSozinha` não são barrados quando o título ou objetivo da atividade (o pedido do Jean) usam a palavra; o que o pedido não disse segue barrado.

## 2026-11-16 00:38
Techlead: a fumaça da entrega fica gravada com o hash da árvore e vale enquanto a árvore não mudar: `entregar_para_qa` sem `fumaca` aceita a gravada. Onde o review vem antes da QA, `julgar_fase` (última fase) e `liberar_publicacao` dizem o passo real: `entregar_para_revisao` primeiro; `entregar_para_qa` com `fumaca` já feita grava e manda para o review.

## 2026-11-16 00:38
QA: a 1ª prova de `testar_na_tela` da rodada sem `ler_tela_no_codigo` antes é recusada uma vez (rodada 2 em diante e ficha com roteiros dispensam). Falha de seletor ou leitura (clicar, digitar, escolher, esperar, ler) não gasta as 15 provas: tem teto próprio de 8. Critério com "apaga/remove/exclui/limpa/cancela" vem marcado "destrutivo: prove por último".

## 2026-11-16 00:38
QA: `digitar` SUBSTITUI o campo; para tamanho exato use `repetir: { texto: "a", vezes: 501 }` (1 a 20000) em vez de escrever o texto à mão; no corpo de `chamar_api`, `{ "$repetir": { "texto": "a", "vezes": 501 } }`. Em critério "acima do limite" basta o contador passar do limite (`contem "/ 500"`).

## 2026-11-16 00:08
Techlead: `resposta_ao_dev` que dispensa o teste ("não rode", "não precisa executar o teste") volta com aviso; o pacote do dev repete o comando do teste e proíbe tocar `mikoshi-preview-*`/`ctrle7-copia-*`. DÚVIDA/IMPASSE do dev não é trocada pela resposta ao gancho de parada. Dev: teste de ÁREA medido em até 30 s entra nas checagens que ele roda uma vez.

## 2026-11-15 23:51
Dev: o gancho de parada do repositório (`nada-rodando.sh`) não bloqueia mais o fim da sessão por contêiner de OUTRO dono (a Api do ambiente da atividade fica de pé); nunca derrube `mikoshi-preview-*` nem `ctrle7-copia-*`. Techlead: `julgar_fase` ok numa prova que teve correção e tem fase de código pendente dependendo dela avisa para conferir a `instrucao` dessas fases antes de rodar.

## 2026-11-15 22:52
Falha NOVA da verificação (tipos, lint, format, `excecoes:contar`, área do mapa) volta ao dev na MESMA sessão antes do pacote chegar ao techlead: até 2 voltas por tentativa, sem tentativa nova; depois segue como antes. O ensaio de API, o dev parado em dúvida/impasse e a falha que já existia não voltam. O pacote já vem com a verificação refeita.

## 2026-11-15 22:52
O pacote do dev lista as checagens estáticas rápidas da verificação (tipos, lint, format: até 30 s na última medição, ou ainda sem medida) e o dev as roda UMA vez antes de dizer pronto. Suíte, build e testes de área seguem do harness.

## 2026-11-15 22:52
`julgar_fase`: caso decidido que o dev escreveu em OUTRO arquivo de teste do mesmo diff vira aviso ("o caso está em X, não em Y"); o teste decidido da fase e o comando de teste são corrigidos para o arquivo certo, sem devolver a fase. Caso que não está em nenhum arquivo do diff continua recusando.

## 2026-11-15 22:52
Reprovação por um ponto só (`julgar_fase` passou: false + `ajuste_na_fase`): `executar_fase` com `resposta_ao_dev` retoma a mesma sessão do dev, sem tentativa nova (até 2 voltas); refazer continua sendo `executar_fase` com `instrucao`, tentativa nova. A resposta do `julgar_fase` diz os dois caminhos.

## 2026-11-15 10:20
No ambiente da atividade a cópia do banco do preview (modo ctrle) é DA ATIVIDADE, com prazo de 24 h (era 60 min, compartilhada): o dado que a QA cria vale entre os reinícios e some no fechamento; outra atividade não o vê.
No cartão do merge, a volta do teste05 diz "roda pelo ok do plano, sem novo cartão" (ficha com publicaNoOkDoPlano) ou "peço o seu Executar".

## 2026-11-15 10:03
Nos repositórios cobertos pelo ambiente da atividade, o ok do merge também publica a homologação, depois do merge e a partir da base (build, envio, troca por pasta, conferência), sem cartão; o cartão do merge lista o que será publicado. Falhou: a homologação volta pelo backup, fica fora da base, com alerta no boletim, e o defeito vira atividade nova. A volta do teste05 segue com o cartão de hoje; "prod" sempre com cartão.

## 2026-11-15 08:38
Depois de cada fase de código a plataforma roda o ensaio de API no ambiente da atividade (as rotas das linhas `ensaio:` e `depois:` do comoProvar): 5xx ou ambiente que não sobe volta ao dev na mesma fase. A linha opcional `depois: MÉTODO rota → status` fixa o status esperado. A QA tem sessão de Api no preview: `chamar_api` numa URL do preview já vai autenticado.

## 2026-11-15 08:17
O ambiente da atividade sobe e reinicia sozinho (a cada fase de código ok e na entrega à QA) nos repositórios que o projeto declara; ninguém precisa chamar `subir_preview`. A prova de tela espera o reinício acabar. O estado fica em `preview-ativo.json`.

## 2026-11-15 03:55
`ler_legado` não falha mais na 2ª leitura da mesma versão do kit: ele confere por `ls -d` se a pasta `kit-leitura-<versão>` já está no servidor e segue direto para a leitura; a resposta do `mkdir` ("File exists" ou "já existe") também vale. Antes, a 2ª e a 3ª leitura davam "não consegui enviar o kit".

## 2026-11-15 02:26
A PO ganhou `escrever_spec`: a SPEC inteira numa chamada, estruturada (objetivo, critérios com provaPor e cenário, experiência, decisões, perguntas, contrato). Recusa tudo de uma vez, grava a proposta (spec-proposta.json) e GERA o SPEC.md; o aprovar_spec confere por ela, grava o spec.json só no ok e avisa se o SPEC.md foi editado à mão. registrar_atividade segue para notas.

## 2026-11-15 02:10
As descrições das ferramentas ficaram mais curtas: saíram datas, nomes de atividade e incidentes; as regras são as mesmas (recusas, tetos, campos, quando chamar e quando não). O que era história foi para comentário no código. Nada mudou no que cada ferramenta aceita ou recusa.

## 2026-11-15 02:05
Horas em Brasília (PLAN, histórico, cartões). Publicação pelo ok do plano grava "Ok herdado do plano", não "Resposta do Jean". A fase de ambiente com kit já traz o comando de leitura montado (base/raiz da ficha). Prova sem cartão vai para provas/ambiente-<data>-<n>.txt.
`chamar_api` `contem` aceita o texto decodificado ("não" bate mesmo vindo escapado no JSON). `aprovar_plano` roda `procurar_consumidores` sozinho com o `o_que` da PO.

## 2026-11-15 01:43
`observar_projeto` ganhou `cru: true`, para ler trecho que você já sabe onde está (o observador leva 23 a 44 s): os comandos rodam direto, sem modelo, e a saída volta crua, cortada em 12 mil caracteres. Só grep/rg, sed -n, cat, head, tail, ls, wc e git log/show/diff/status, em caminho do projeto.
Recusado sem rodar nada: escrita, `$(…)`, `&`, pipe para shell, teste, caminho fora do projeto e segredo. Conta no teto de observações.

## 2026-11-15 01:31
"Sem prova de escrita: <porquê>" só passa com evidência: arquivo em provas/ que exista, commit ou atividade que provou, ou "não grava coluna nova: <chamada> só repete o que já é gravado hoje" (esta não vale se o comoProvar relê o campo gravado).
Critério de API leva no comoProvar "ensaio: <MÉTODO> <rota> → <status>", a primeira chamada já feita; o aprovar_plano a confere (chamar_api, só GET/HEAD no plano, ou ler_legado).

## 2026-11-15 01:00
A verificação da fase roda a área do mapa de testes: depois do dev, as áreas que casam com os arquivos que a fase tocou. Teste vermelho novo na área ("Vermelho novo na área X: nomes") volta ao dev na mesma fase; o que já estava vermelho na linha de base não conta. Cada comando da verificação passa a mostrar `ms`.

## 2026-11-07 18:19
Pergunta de plano com "Publicar…" ou "Subir…" vai ao Jean: publicar e subir preview são da atividade. A recusa de forma não autoriza decidir o contrário da sua recomendação: reescreva a opção e pergunte de novo.
Fase sem arquivo tocado não pede fase de medição da suíte.

## 2026-11-07 20:30
A receita de publicação da ficha vem no seu bloco de ambiente mesmo sem ambiente declarado. Fase que publica traz o build EXATO da ficha na instrução, ou o plano é recusado.
Sem QA com critério de tela/API e host: só depois de perguntar ao Jean. A falta de tela no ambiente se resolve com fase que publica a branch.
Documentar num repositório sem branch cria a branch antes.

## 2026-11-07 15:26
Seção "Quando não há commit": com branch de ambiente, o observar_projeto só a anexa se o `git status` vier limpo E a branch não tiver commit — árvore limpa depois de commitar é o normal. A conclusão mede por conta própria e anexa a seção mesmo que o observar já a tenha mostrado.

## 2026-11-07 06:45
Fase de ambiente: o comando de servidor citado na instrução passa pela guarda já no definir_fases/acrescentar_fase; o que ela barraria (ex.: `git hash-object` numa fase só leitura) é recusado antes do ok — troque por leitura aceita (md5sum).
Verificação/investigação sem arquivo tocado não precisa de fase de medição. Prova de 0 byte não fecha critério: peça as contagens.

## 2026-11-07 00:00
Toda atividade abre na branch padrão, em dia (sem base declarada: `origin/HEAD` ou `main`/`master`); a branch dela nasce dali.
O `teste` da fase lista os casos, não só "a suíte passa". O pacote de executar_fase traz os casos da instrução do plano ("cobrindo: a; b"), mesmo após complemento: confira um a um.

## 2026-11-06 22:30
"Decisão do Jean" é só o que ele respondeu ou escreveu no ok. Comportamento visível que a SPEC não decide (outro comando agindo sobre o que a atividade criou) vira pendência de produto do Jean, não regra no README.
PO: duas ou três decisões que o Jean pediu para tomar junto e que não dependem uma da outra vão em `perguntas` do aprovar_spec, num cartão só, e não em perguntar_ao_jean uma atrás da outra. O comentário do ok do plano também fica escrito no SPEC.md.

## 2026-11-06 16:30
O pacote de executar_fase avisa quando o teste da fase, no plano, cita valores (datas, entradas entre crases) que o diff não tem: confira antes de julgar "passou"; caso do plano que falta é volta, não pendência. A sessão do dev faz a mesma conferência antes de entregar.
O motivo de pedir_triagem aceita até 20% acima de 600, como os outros campos. A branch local de atividade sem ambiente fica fora da conferência de árvore suja e do merge.

## 2026-11-06 14:40
Techlead: executar_fase roda uma fase por vez — com outra fase rodando ou sem julgamento, a chamada é recusada; para duas ao mesmo tempo, use executar_fases (que isola). A trava da fase só-comentário mede contra o commit em que a fase começou: commitar as outras fases no meio não a prende mais.
O rastro da plataforma pega também "pela fase", "pedida na SPEC" e "review apontou" no código. registrar_atividade não repete uma seção com o mesmo texto da última vez.

## 2026-11-06 12:20
No ok da SPEC e do plano, as respostas do Jean às perguntas do cartão e o comentário dele ficam escritos no SPEC.md (e no PLAN.md), na seção "Decisões do Jean no ok". Elas valem como parte do que foi aprovado: o plano as cumpre.
Atividade sem ambiente agora ganha a branch dela no aprovar_plano (`feat/<slug>`, a partir de onde o clone está), e ela fica local: concluir_atividade não faz push e diz onde o código ficou. Não peça ao Jean para "conferir antes de aprovar" quando não há cartão de merge.
A sessão do dev confere o rastro da plataforma antes de entregar: se o código citar fase, review, agente ou a Mikoshi, ela troca ali mesmo, sem gastar uma tentativa.

## 2026-11-06 02:43
A fase de medição agora fecha com hora, e a conferência do merge a enxerga: uma medição ok do repositório, acrescentada depois da última fase de código, libera o cartão de merge. Antes ela recusava igual com qualquer número de medições.

## 2026-11-04 20:00
Com `publicacao.reloadAutomatico` na ficha, o plano roda o reload sozinho, depois dos passos e antes das conferências. Só se ele falhar o reload volta a ser cartão do Jean.

## 2026-11-04 18:00
`caderno.md`: PO, Arquiteta e techlead anotam com `anotar_no_caderno` o que o próximo papel precisaria redescobrir; ele vem na abertura.
Sessão: sem fork; retoma só com cache vivo e até 100 mil tokens. Cada perna só enxerga as ferramentas dela. Só teste vermelho sobe o modelo.
Plano de publicação em ambiente marcado na ficha roda sem cartão depois do ok do plano: confira cada parâmetro antes.

## 2026-11-04 12:00
Reload da ficha pendente ou arquivo fora do commit recusam `entregar_para_qa` e o merge; suíte anterior a fase de código recusa o merge.
`pedir_rodada_extra_da_qa`: rodada extra com o clique do Jean. Plano aceita 1 passo; conferência por comando pede `esperado_texto` ou `esperado_vazio`.
Rastros: a recusa lista tudo, só do repositório da fase. Envio idêntico ao que está no ar e `.php` por redirecionamento são recusados.

## 2026-11-02 18:00
Repositório do projeto não fala da plataforma: branch padrão `feat/<slug>`; commit, código e teste com Mikoshi/agente/QA/fase/rodada/(C1) são recusados.
Massa da QA (cliente real) em diff é recusada no `julgar_fase` e no commit; QA tem `nao-provado` (sem fase de código); fase só de teste não pede republicar.
Ok de merge cujo comentário pede mudança não vira merge; árvore suja é vista antes do cartão do plano; `registrar_prova` grava em provas/.

## 2026-11-01 16:30
`publicar_codigo` (techlead): commit e push do código das fases ok antes da fase de ambiente; ninguém pede push ao Jean.
Trava da suíte não vale sem comando de teste (Ctrle) e a pendência "suíte" a libera; checkout/pull no clone conta como publicação.
Medição ignora o arquivo do documentar; depois do merge o concluir pede o "Executar" que volta o teste05 para a base.

## 2026-10-30 17:29
Lote da avaliação de todos os agentes (`docs/AVALIACAO-AGENTES.md` §4; decisão do Jean: "aplicar os pontos nos agentes"). PO: a abertura traz o
molde da SPEC com os tetos por seção (grave por seção desde a 1ª chamada); `aprovar_spec` recusa SPEC com critério de tela/API sem nenhum
`ver_tela`/`chamar_api` que deu certo (a recusa diz a URL da ficha). PLANO: `definir_fases` recusa `comoProvar` que cita um registro concreto
("OS 17", "id 123") sem nenhum `consultar_ambiente` na perna — massa pelo tipo, ou conferida. TRIAGEM em sessão nova vem com "Discovery do plano"
(historico.md) e "Decisões em vigor" (SPEC, gate do plano, cartões do Jean); antes de `perguntar_ao_jean`, o cartão diz o que foi conferido;
triagem em Opus retoma a sua sessão do plano. REVISÃO: o veredito do revisor termina em `Suíte: rodada (N testes, M vermelhos, comando)` ou
`Suíte: não rodada (motivo)`; com "não rodada", `liberar_publicacao` e `consolidar` RECUSAM até uma fase de MEDIÇÃO (`acrescentar_fase`,
`medicao: true`: o dev só roda a suíte, sem código; aceita depois da rodada de correção, não conta como rodada nem no teto de fases, e a
publicação pendente depende dela); `perguntar_ao_jean` depois da rodada só oferece medição ou pendência. TECHLEAD: `executar_fase(s)` devolve
resumo por fase (diff inline só até 3 mil caracteres; acima, arquivos com +/− e o caminho de `fases/fase-N.diff` — leia antes de `julgar_fase`);
teste que saiu 255/127 ou falhou em menos de 1 s NÃO rodou (`testeDaFase.semTeste`): "passou" só com `teste_nao_rodou_porque`;
`entregar_para_qa` recusa código ok depois da última publicação DO REPOSITÓRIO e envio com impressão digital DIFERENTE sem envio ok depois.
QA: o estado lista só critérios de tela/API (os de código viram uma linha: ficam com o review e a conferência da publicação) e a conta do
veredito é só deles ("2 de 2"); `entregar_veredito_qa` aceita `roteiros` que ANDARAM numa prova desta atividade e os grava na ficha do projeto
(`navegador.json`), que a próxima QA lê no estado; os tetos de tela 15/3/5 são recusa da ferramenta. FECHAMENTO: `registrar_atividade` com
"História da atividade" é recusado (o historiador escreve a história); `concluir_atividade` recusa "md5/impressão digital conferido" sem
`provas/publicacao-*` nem fase de ambiente "igual nos dois lados". FUNDO: historiador e juiz com `tools: []`, um retry e custo medido
(`custoUsd` nos eventos; o juiz também no `sessao.jsonl` arquivado); recusa de forma não pesa na nota de contrato do juiz;
`registrar_pendencias`/`responder_triagem` viram uma linha no histórico; documentador com teto de 4 min por repositório, pula repositório que as
notas não citam, termina com "Não documentei: …" e assina o commit com `Documentador-da-Mikoshi`; o `vigia.log` sem o ruído do tmux.

## 2026-10-30 16:20
Lote da sexta atividade da REIN (PENDENCIAS-V3 1.38–1.45). `decidir_teste` aceita `outros_casos` (fase que pede N casos: o dev recebe a lista
inteira). Fase de código acrescentada passa a ser dependência de toda fase de ambiente que ainda não rodou. QA reprovada em critério que só a
fase de publicação atende (sem repositório) vem para você em `revisao`: decida fase de ambiente, fase de código com repositório ou pergunta ao Jean.
O envio ao ambiente confere a impressão digital (md5) dos dois lados. O login de `testar_na_tela` diz em que host o sistema abriu; `conferir`
aceita `ausente: true`; 5 falhas de tela somadas param a rodada. A 2ª tentativa de um campo recusado por tamanho tem folga de 15% (SPEC não).

## 2026-10-30 09:00
Lote FLUXO-V3 (docs/FLUXO-V3.md, decisão do Jean). ORDEM NOVA quando o plano tem fase de publicação: fases de código → `entregar_para_revisao`
(techlead) → a Arquiteta no momento `revisao` faz o review final, abre as correções (`acrescentar_fase` origem review, sem devolver a bola) e
chama `liberar_publicacao` → o techlead cumpre as correções e a fase de ambiente → `entregar_para_qa` (recusada antes disso) → a QA prova o build
final → fechamento ENXUTO (conferir, pendências, consolidar, concluir; sem segundo review). Sem fase de publicação, a ordem de sempre.
PLANO: `definir_fases` RECUSA acima do teto de fases de código do porte (pequeno 2, médio 3, grande 5; ambiente, documentação e só-comentário
não contam) e a fase só de pontos de prova; o build deixou de ser fase — é o passo `{tipo:'build', repositorio, comando}` do plano de
`publicar_no_ambiente` (roda nesta VPS, na pasta do repositório, com o comando EXATO do `publicacao.build` da ficha, antes do primeiro envio;
plano que envia sem ele, em repositório tocado, é recusado antes do cartão). QA: na rodada 2 entregue só os critérios que falharam — os que
passaram herdam ("rodada 1: …"); `ler_tela_no_codigo` (buscar/ler/listar só o código de interface e rotas) para achar seletor, rota e testid,
nunca para julgar. DOCUMENTAÇÃO: `documentar` só aceita a base da verdade; a `.IA` é do documentador de fundo, que roda depois do merge com o
que você deixar em `para_documentar` de `concluir_atividade` (commit só de docs/.IA; sem push onde o merge é do Jean). Os cartões levam
`natureza` e `rotulo` (aprovação, permissão, confirmação, pergunta, replanejamento): a web mostra no cabeçalho.

## 2026-10-30 03:20
O `.pergunta.json` leva `ator` (o papel da perna que perguntou): a web mostra no cartão quem pede e a natureza do pedido, com o que decide em destaque e o texto inteiro recolhido. Nada muda para quem pergunta.

## 2026-10-30 02:10
Lote da quinta atividade da REIN (busca de peça). PUBLICAÇÃO: a ficha do ambiente ganha `publicacao` (a receita como dado: passos, `build` por
repositório, `git: "nunca"`, `backup`, `naoTocar`, `reload`) — ela entra no plano e no pacote da fase de ambiente; `definir_fases` recusa plano que
publica um repositório com `build` na receita sem a fase de build antes; `executar_no_ambiente`/`publicar_no_ambiente` recusam git de escrita no
servidor com git "nunca" e `rm` de backup que ESTA atividade criou; `enviar_ao_ambiente` confere com `ls -d` se o destino já existe ANTES do cartão;
numa fase de ambiente valem 2 cartões de escrita solta — do terceiro em diante é plano. Fase de dev cuja instrução cita git na pasta publicada ou um
caminho de servidor sem `tipo: ambiente` é recusada (plano, acrescentar, triagem). A guarda de sempre barra `git checkout -- .`, `git restore .` e
`git stash` como o `reset --hard`. `perguntar_ao_jean` recusa pergunta sobre o ESTADO do servidor ("está atualizado?", "conferir no servidor") —
meça com consultar_ambiente. O techlead ganhou `chamar_api` (conferência pós-publicação). O QUE ESTÁ NO AR: `entregar_para_qa` (e a entrega ao
fechamento) e `concluir_atividade` recusam quando a última publicação da atividade é anterior a uma fase de código concluída — publique antes;
no concluir, uma pendência com "publicação" libera; `julgar_fase` avisa. EXECUTOR: 15 min sem escrever arquivo (ou narração de "impossível") →
o harness interrompe o dev, a fase sai com IMPASSE e a tentativa 2 só depois da triagem, sem subir modelo; o prompt do dev manda parar em 10 min
com "IMPASSE: fato; alternativas"; o revisor que marca [bloqueia] em fórmula/contrato diz a correção ou "decisão de contrato — triagem". TRIAGEM
de ambiente/contrato (motivo com servidor, publicação, build, git, 500, rota, banco; fase de ambiente; bloqueia) roda no Opus; Haiku só para o
resto. Toda perna recebe a linha "Tetos de texto" com os limites das suas ferramentas. QA: passo `escolher` (select por value ou rótulo exato,
lista as opções quando não casa); o mesmo passo falhado 3 vezes na rodada é recusado antes de abrir o navegador, e a 16ª prova da rodada também;
`entregar_veredito_qa` aceita `dados_criados` e a rodada seguinte recebe "REUSE, não crie de novo"; a ficha do navegador aceita `roteiros`, que a
QA vê na ficha. A leitura `sem-teste` que cita `provas/` roda na pasta da atividade.

## 2026-10-29 18:05
O techlead ganhou `publicar_no_ambiente`: a fase de ambiente com N passos (enviar, mv, artisan, conferir) vai num cartão só — na prova da P2b
foram 25 cartões porque a ferramenta só existia no fechamento. `decidir_teste` ganhou a situação `sem-teste` (a FASE não tem teste a escrever:
medição, script descartável em provas/, build): nenhum corredor roda ao fim, e `comando` pode ser uma leitura (cat, md5sum, php -l) que o harness
anexa; `sem-suite` passa a ser recusado em repositório que declara comando de teste. Comando do Jean em `executar_no_ambiente` (sudo, systemctl,
service) não é mais recusado: vira o cartão "faça você" com "Rodei"/"Ainda não" — a resposta fica em observacoes/consultas-ao-ambiente.md e quem
chamou MEDE em seguida; `perguntar_ao_jean` recusa opção no imperativo ("Faça o reload") quando a pergunta pede ação no servidor. A guarda de
leitura aceita `ps` sem `environ` (`ps -o pid,lstart,comm -C php-fpm8.5`, `ps -eo … | grep`) e o prefixo `NOME=valor` (`LC_ALL=C find … | md5sum`).
`consultar_ambiente` (sql) que falha por coluna desconhecida volta com as colunas da tabela (information_schema); `definir_fases` e
`acrescentar_fase` recusam fase que manda escrever SQL numa tabela cujo schema ninguém consultou nesta atividade (a recusa traz a consulta exata).

## 2026-10-29 16:50
Os comandos de teste e de verificação do `ambientes.json` do REPOSITÓRIO valem mesmo quando a atividade é de outro ambiente (`homologacao` da ficha do projeto, que não os declara): `decidir_teste` aceita o `docker run … php artisan test` declarado, o harness roda o embrulho e a verificação roda. Na triagem, `acrescentar_fase` saiu da sua lista: `responder_triagem` com "fase" É o acrescentar, e fase de mesmo nome já gravada nesta triagem é reaproveitada, não duplicada. Fase que manda publicar/enviar ao servidor precisa de `tipo: 'ambiente'` (acrescentar_fase e responder_triagem recusam sem ele: o dev não tem ferramenta de ambiente). Em arquivo Pest (`tests/Pest.php` ou `it(…)` no arquivo), o caso de `decidir_teste` é a descrição do `it`, e ela casa com o "ja-coberto".

## 2026-10-28 23:15
Saída de `consultar_ambiente` e `executar_no_ambiente` acima de 8 KB vai INTEIRA para `provas/ambiente/<hora>-<comando>.txt` da atividade (leia com Read; é evidência citável no review) e a resposta traz a cabeça, a cauda e o caminho — a prova de 67 KB de 29/10 não se perde mais. Tetos falados subiram: `fraseParaOJean` e `veredito` 400, motivo da pendência e instrução da correção do techlead 600, resultado da conclusão 1600.

## 2026-10-28 22:50
O techlead ganhou `consultar_ambiente` (ler o servidor sem cartão: `git log`, `cat`, `grep`, SQL). E `executar_no_ambiente` reconhece comando de LEITURA: roda sem cartão, pelo caminho de consultar_ambiente, e a resposta começa por "Era LEITURA" — o cartão do Jean fica só para o que escreve.

## 2026-10-28 21:01
`aprovar_plano` devolve TODAS as recusas do pedido de uma vez (frase falada, tetos e cada problema do contrato, numerados): corrija tudo e chame uma vez só. Em `nasce_em` e em `consumidores[].repositorio`, "Ctrle (api/v1, branch 6.6.0.1)" vale como "Ctrle" (o nome da ficha como prefixo). O cartão do plano mostra a seção do contrato que a PO deixou para você uma vez só, dizendo ao Jean que o ok no plano é o ok nela — não mais sob "A SPEC mudou depois do seu ok".

## 2026-10-28 17:05
Três guardas novas (PENDENCIAS-V3, fase 1): em rodada de teste `publicar_branch` não publica (a branch fica local); depois da rodada de correção do review, `perguntar_ao_jean` recusa opção "corrigir agora / nesta atividade" (ofereça pendência ou descarte); `definir_fases` recusa fase que filtra por campo e valor de banco (`WHERE x = 3`, "filtrar por…") em atividade com ambiente sem medida do banco — meça com `consultar_ambiente` (sql) antes.

## 2026-10-28 14:05
Da rodada 1 de teste da REIN: `decidir_teste` ganhou a situação `sem-suite` (repositório sem suíte: arquivo de código, prova pelo comoProvar, comando só `php -l`); "SPEC — decisoes" não cai mais na recusa de "sem critérios"; a máscara •••• só troca senha/token/chave; o teto de observações conta na ferramenta (paralelo não escapa); em rodada de teste as outras rodadas da referência (régua, backlog) ficam escondidas e o envelope as recusa.

## 2026-10-28 13:11
Rodada de teste (modo teste): atividade com slug `-teste-N` tem os cartões respondidos por um dublê do Jean (aprova, escolhe a recomendada; comando no ambiente só de leitura ou no teste05) e NUNCA faz merge: o gate do merge volta "rodada de teste: sem merge" e a plataforma fecha a atividade, mede (`medir` + gabarito) e grava a régua em ~/regua. Instantâneos da pasta e das branches a cada marco. Nada muda para você fora de uma rodada de teste.

## 2026-10-28 12:22
O teste da fase é seu, techlead: `decidir_teste` (arquivo, caso, novo/estendido/já coberto, redundância) antes de `executar_fase`, que recusa sem ela e lista os testes da área; o dev escreve só aquele caso. Teto de 3 observações por perna do techlead, aplicado pela ferramenta. Aberturas do techlead e da QA trazem plano, critérios, correções e o preview (login `preview`); `chamar_api` guarda tokens por nome; `ler a tela` lê a doca primeiro.

## 2026-10-28 01:59
Uma sessão sua atravessa plano, triagem e fechamento (retomada; o techlead nasce de um fork dela). O prompt do plano já traz SPEC, perguntas da PO, discovery e índice da .IA; teto de 6 observações. Um review final por atividade: a correção se confere com `conferir_correcao`. Fase de tela exige rota (e login) no `comoProvar`; `julgar_fase` exige `diff_lido`; `executar_fases` roda repositórios distintos juntos. Triagem, techlead e QA em Haiku.

## 2026-10-28 00:30
Cada fase leva `padroes` (convenções do projeto, com a fonte) e, com `provaPor` tela/api, `comoProvar`; o harness roda `comandosDeVerificacao` antes e depois da fase e `julgar_fase` cobra `padroes_conferidos`. O techlead abre fase de correção própria (origem techlead, 3 por atividade); cada dev é sessão nova. Documentação é da arquiteta: `documentar`, sem fase. Duas rodadas de review, no máximo. PO e QA ganham `ver_tela`; a QA, `dados_de_teste`.

## 2026-10-27 16:34
A atividade é conduzida por agentes, cada um em sessão própria com contrato curto: a **PO** escreve a SPEC (critérios com `provaPor`) até `aprovar_spec`; a **arquiteta** planeja, faz triagem e fecha; o **techlead** (Sonnet) conduz as fases com `executar_fase` e `julgar_fase` e escala por `pedir_triagem`; a **QA** prova por `testar_na_tela`/`chamar_api`. Estados novos: `plano`, `qa`, `revisao`. Cada papel só vê as suas ferramentas.

## 2026-10-26 23:38
`acrescentar_fase`: uma fase nova pode depender de outra fase nova da MESMA chamada que venha antes (as novas levam os próximos números do plano, em ordem); a resposta diz quantas ainda cabem antes do checkpoint (não pergunte você: a ferramenta pergunta); "Continuar, mais 3" libera 3. `consultar_ambiente` `sql` no `teste05`: a ficha pode ter `bancoDaFicha: "HML_"` (o banco da homologação); sem ela, consulte com `homologacao`.

## 2026-10-26 23:10
`enviar_ao_ambiente`/`publicar_no_ambiente`: a origem pode ser uma pasta dentro de `provas/` da atividade (não copie o script de prova para o repositório). Ambiente de teste com `provaSemCartao` na ficha: `git fetch/checkout/pull` da branch da atividade ou da base, `php <pasta de prova>/<sub>/x.php --args`, `rm -rf <pasta de prova>/<sub>` e envio para `<pasta de prova>/<sub>` rodam SEM cartão.

## 2026-10-26 08:11
ADR "que já existe" (imutável na fase de documentação) é a que está em `origin/<base>` do repositório dela, não a que só está no HEAD da branch. Uma ADR `Status: aceita` escrita numa atividade ainda não mergeada, e retomada por `partir_de`, agora se corrige antes do merge. Sem base conhecida ou sem a ref no clone, vale o HEAD de antes.

## 2026-10-26 02:33
`curl` de leitura aceita `--max-time`/`-m`, `--connect-timeout`, `-i` e `-L`; `-k`, `-H`, `-O` e `-o <arquivo>` seguem fora. Dá para conferir que o `.env` NÃO está exposto: `curl -s -o /dev/null -w '%{http_code}' <url>/.env` passa (só `-o /dev/null` e `-w` com `%{http_code}`/`%{size_download}`); `curl -s <url>/.env`, com corpo ou cabeçalho, continua recusado.

## 2026-10-26 02:33
`concluir_atividade`: achado `[corrige]` de comentário corrigido por fase `so_comentario` fechada DEPOIS do review final dá baixa sozinho (a plataforma mede os arquivos da fase). Outro tipo já resolvido aqui (documentação, medição em `provas/`) vai em `achados_resolvidos` [{achado, tipo, como}], sem sub-atividade vazia. Achado de código segue para a atividade nova.

## 2026-10-26 02:33
`revisar_mudanca` final: `caminhos` pode ir vazio (ou faltar) em atividade sem commit nem arquivo tocado (publicação, prova no servidor); o revisor revisa as evidências (`provas/`, `observacoes/`, consultas ao ambiente) contra a SPEC. Com diff, vazio é recusado.

## 2026-10-26 02:33
`definir_fases`/`acrescentar_fase`: fase de AMBIENTE (sem executor) não precisa de `atende`, e "nada" (texto solto ou na lista) vale `[]`. Fase de código sem `atende` segue recusada quando a SPEC tem critérios.

## 2026-10-25 23:51
`testar_na_tela`: `ler` de input/textarea devolve o valor EXATO entre aspas, espaços repetidos como ␠; `conferir` ganha `exato: true`. O padrão de `grep`/`egrep`/`fgrep`/`rg` (1º argumento ou `-e`) não é caminho. Fase de documentação aceita `acrescentar_fase` sem `atende`. O contexto traz o discovery da última atividade fechada (concluída OU cancelada, 24 h) e o da mãe de uma sub-atividade.

## 2026-10-25 23:51
Fase de AMBIENTE: `publicar_no_ambiente`, `executar_no_ambiente`, `enviar_ao_ambiente`, `consultar_ambiente` e `testar_na_tela` abrem sozinhas a próxima fase pendente se ela é de ambiente e as dependências estão ok (a resposta diz que abriu) e contam como observação dela. Com `escritaExtra`, `mv/cp/rm/ln` relativo é recusado (use absoluto); conferência por `url` leva um GET antes do cartão e recusa endereço sem resposta.

## 2026-10-25 23:51
Tetos de texto (instrução, teste e motivo de fase, evidência, `resultado`, `nao_confirmado`, `fraseParaOJean`, `porque` dos ambientes, seções do `registrar_atividade`) aceitam até 10% acima: grava, e a resposta traz um aviso ("passou N caracteres do teto de T; mire em T·0,85"). Acima de 10%, a recusa de sempre. A contagem de recusas da SPEC é por atividade: gravar outra seção no meio não a zera.

## 2026-10-25 21:15
`concluir_atividade` passa a fazer o merge do Ctrle na `6.6.0.1` (cartão de merge, ok do Jean; merge de verdade se a base andou, conflito vira recusa com os arquivos). Depois, publique no c5: `executar_no_ambiente` em `teste05` com `git pull --ff-only`, confira o `git log -1`, prove a tela. O envelope recusa push na base de QUALQUER repositório, e `VAR=1 git push …` não escapa mais.

## 2026-10-25 20:13
Ao concluir OU cancelar, todo clone do projeto (os só leitura também) volta à base e avança por fast-forward; clone com mudança sem commit não é tocado, e a resposta diz qual ficou onde. Ao iniciar ou assumir, clone limpo fora da base também volta (antes só avisava).

## 2026-10-25 20:12
`registrar_atividade`: SPEC acima de 2.000 manda cortar de uma vez para 1.700 e mover o detalhe para "Discovery — o que existe hoje" (teto 3.000); a 2ª recusa seguida diz a diferença exata. "C1. texto", "C1: texto" e "- C1. texto" passam a ser critério. "Achado — C1" vai ao historico.md, não ao REVIEW.md.

## 2026-10-25 20:11
`concluir_atividade` diz o teto de 1.200 caracteres de `resultado` e `nao_confirmado`. O observador recebe a lista dos repositórios com o caminho absoluto. O contrato proíbe oferecer pular hook (`--no-verify`, `HUSKY=0`) como opção, também na falha do merge. O juiz vê o tipo da atividade.

## 2026-10-25 09:56
`testar_na_tela`: se a URL do `entrouQuando` bate e o texto não (ou o contrário), o erro diz que a FICHA provavelmente está errada, não o login. Falha repetida: cite o diagnóstico da ferramenta; palpite seu é hipótese, nunca fato.

## 2026-10-25 09:55
`registrar_atividade`: seção de discovery/evidência aceita até 3.000 caracteres (as outras, 2.000; a descrição lista o teto de cada). O contexto traz o discovery da atividade CANCELADA há menos de 24 h: reaproveite o que ela mediu, meça de novo só o que pode ter mudado.

## 2026-10-25 09:09
`registrar_atividade` recusa, antes de gravar, SPEC sem critérios no formato (se ela fala de critérios e a atividade ainda não tem nenhum): o `SPEC.md` não muda. Formato: "- C1: quando X, Y deve acontecer" ("C1. texto" sem o "- " não é lido). Corrija e chame uma vez só, com a SPEC inteira.

## 2026-10-25 08:18
O `testar_na_tela` diz `bloqueio: captcha` quando a página de login tem CAPTCHA (reCAPTCHA, inclusive invisível, hCaptcha, Turnstile) e o login não entra; antes saía `bloqueio: login`. Não tente de novo: relate ao Jean (no Ctrl-e da Rein, o IP vai em `parametro.ipcaptcha`). Foto: `login-apos-envio.png`.

## 2026-10-25 04:47
O review final que seria só "síntese dos parciais" espera o parcial que ainda roda; se ele não termina, a chamada falha e a conclusão fica presa até um final de verdade. A fase paralela também recebe o comando de teste da máquina, que manda acima do `CLAUDE.md` do repositório.

## 2026-10-25 04:20
O contexto do projeto passou a mostrar o que a plataforma mudou, as suas chamadas recentes ao ambiente e de qual `ambientes.json` vem cada ambiente; o `estado_da_atividade` mostra se a VPN do projeto está ligada. O cartão da SPEC lê o objetivo do `SPEC.md`.

## 2026-10-25 03:52
Ferramentas novas: `publicar_no_ambiente` (2 a 15 passos com UM ok do Jean), `reabrir_fase`, `corrigir_commit` (só a mensagem do último commit, nunca publicado) e `simular_guarda` (o que o envelope decidiria, sem executar).

## 2026-10-25 03:52
O envelope protege `~/mikoshi-web` e `~/mikoshi-ponte` (agente não escreve lá). `HUSKY=0` como prefixo de comando passou a ser barrado; `curl -w` com `@arquivo` deixou de ser leitura.

## 2026-10-25 03:18
Ferramenta nova: `procurar_consumidores` (`git grep` em todos os repositórios). Em projeto com vários repositórios, o gate da SPEC de desenvolvimento passou a EXIGIR o campo `contrato`.

## 2026-10-25 02:48
Ferramentas novas: `testar_na_tela` (navegador de verdade na VPS, com login por ficha) e `subir_preview` (sobe a branch depois do ok do plano). O review final recebe `provas_de_tela`.

## 2026-10-25 02:04
A plataforma gera o `.env` de teste a partir do `envDeTeste` do `ambientes.json`. O custo de condução que você vê passou a ser só o da atividade (antes era o acumulado do processo). Plano que estoura o orçamento para e pergunta ao Jean.

## 2026-10-25 01:25
A guarda passou a aceitar como leitura `id`, `groups`, `umask`, `md5sum`, `php -l`, `git grep/ls-tree/tag` e `docker images`; fechou `git branch -d`, `remote add` e `find -delete`. Um comando recusado antes pode passar hoje (e o contrário): é a plataforma, não erro do diagnóstico anterior.
O revisor final recebe a evidência do servidor que você mediu (`leituras_do_ambiente`).

## 2026-10-24 23:36
Todo texto dos agentes é em português. O cartão de gate de uma atividade nascida de achado mostra o objetivo dela, não o pedido da origem.

## 2026-10-24 23:16
`iniciar_atividade` aceita `partir_de` (nasce da branch de outra ainda não mergeada) e a branch pode ser renomeada até o ok do plano. Atividade que fecha e pedido novo: a ponte abre sessão nova.

## 2026-10-24 22:16
Os clones do projeto são atualizados ao iniciar ou assumir uma atividade (só quando limpos e na base). A imagem docker do teste e dos hooks é conferida antes do cartão de merge. Ler `core.hooksPath` voltou a ser leitura.

## 2026-10-24 20:58
Achado `[corrige]` que é só comentário em código que a atividade já mudou se corrige com uma fase `so_comentario` antes de concluir, sem atividade nova.

## 2026-10-24 19:49
O review final ganhou o nível `[endurece]` (vai para o backlog sem pergunta) e o "Risco:" em cada achado. A pergunta dos achados tem texto fixo e, em atividade nascida de achado, abre com "Parar aqui".

## 2026-11-07 23:50
O dev de fase só EXECUTA: o que a instrução não responde ele devolve como "DÚVIDA: …" (ou a plataforma o para depois de 12 chamadas com o teste vermelho). O techlead responde com executar_fase + `resposta_ao_dev` e o MESMO dev continua; triagem só para desenho fora do plano.
Instrução de fase com `arquivo:linha` e o que fazer em cada ponto: é o que deixa o dev fechar em segundos.

## 2026-11-08 00:26
PO, Arquiteta e revisor em Opus 5.5; techlead e observador em Sonnet 5.5; dev, QA e triagem de rotina em Haiku 5.5. A QA executa o roteiro com esforço baixo (Sonnet 5.5 só com qa.motivo_do_modelo).
O passo de tela que falha diz DESABILITADO, OCULTO ou "não está na tela" e lista botões e campos. A prova aceita várias pastas por vírgula.
## 2026-11-08 01:16
A prova de tela guarda a sessão do login da atividade: só a primeira prova faz o login, as seguintes já abrem dentro (se a sessão cair, o login é refeito sozinho). A sessão some quando a atividade conclui ou é cancelada.
O observador do observar_projeto roda em Haiku 5.5 com esforço baixo; o techlead, com esforço médio. A verificação do Ctrle7Web usa cache (vue-tsc incremental e eslint --cache): ~11 s por fase em vez de ~38 s.

## 2026-11-08 02:01
Plano em partes: toda recusa do definir_fases guarda o rascunho; corrija SÓ o que mudou com ajustar_plano (a fase pelo número e os campos novos; null apaga um campo), sem reescrever o plano inteiro.
Suíte do review envelhecida por fases de código depois dele: a plataforma a roda sozinha no concluir_atividade (sem fase de medição). Vermelha, a recusa traz as últimas linhas para você comparar com a linha de base.
O revisor roda com esforço médio.

## 2026-11-08 02:24
Fase de ambiente (sua, no techlead) que pede chamada autenticada à API é recusada no plano: só a QA tem credencial. Prove pela QA (comoProvar do critério) ou pela suíte do repositório.

## 2026-11-08 03:30
A DÚVIDA do dev é reconhecida nas primeiras linhas do relato, e a parada do dev não o manda mais escrever casos depois de uma DÚVIDA ou IMPASSE.
Linha de critério do review ("C3 ATENDIDO…") nunca vira achado, e a palavra "alta" sozinha não é mais gravidade.

## 2026-11-08 08:20
Pergunta que pede ao Jean para criar ou operar algo na tela ("crie uma OS", opção "Criei") é recusada quando a ficha tem login de tela: quem opera é a QA (testar_na_tela, roteiros, dados_de_teste).
testar_na_tela ganhou o passo `resposta` {url, texto?}: lê o JSON que a tela recebeu da Api, e vale como prova de API.
Sonnet na QA exige motivo de material longo, cálculo ou visual.

## 2026-11-08 10:35
Suíte vermelha antes do cartão de merge: a plataforma não roda de novo se nada mudou. Falha que já existia vai ao Jean; com o ok, `concluir_atividade` com `suite_vermelha_aceita` (as palavras dele). Medição "ok" com a suíte vermelha não cobre mais.
Triagem "jean" aceita `criterios_por_codigo`: a QA não os testa mais. Fase pendente sem objeto fecha com `julgar_fase` e `ja_existia: true`.

## 2026-11-08 13:30
Com o preview de pé numa atividade que mudou código, o veredito da QA recusa "passou" com prova só no sistema hospedado (ele roda o código publicado): prove no preview ou dê nao-provado com o porquê, e a decisão é sua com o Jean.
O preview.json da ficha aceita `env` (ex.: `PREVIEW_FONTE`), repassado ao comando do preview.

## 2026-11-08 23:53
VPN da atividade: com atividade viva, as ferramentas de ambiente e o preview com "vpn": true ligam a VPN do projeto sozinhos, sem timer, e ela cai no fim da atividade. Nunca peça ao Jean para ligar a VPN ou desligar timer (a pergunta é recusada).
O techlead lê o diff da fase com `ler_diff_da_fase`; `decidir_teste` recusa decidir menos casos que o plano sem `casos_fora`; rodada da QA em que o preview não subiu não conta no teto (até 2).

## 2026-11-09 00:46
Fase com diff vazio que mudou arquivo (fora do git, como a .IA da raiz, ou já commitado): o techlead fecha com `arquivos_mudados` no julgar_fase, conferido pela data de modificação, sem triagem.

## 2026-11-09 02:49
Escrita no banco por mysql/mariadb em executar_no_ambiente vira direto o cartão "faça você" do Jean (a plataforma não tem credencial de banco). Fase de correção da QA pendente que as fases novas da triagem também atendem: responder_triagem exige `fases_da_qa` (substituida ou mantida); a substituída não roda e fecha com julgar_fase ja_existia.

## 2026-11-09 13:15
Atividade em que as fases só tocaram documentação não pede fase de medição da suíte, mesmo com "Suíte: não rodada" no review final.
No projeto com "vpn": true no preview.json, a VPN liga também antes de cada fase do dev (o dev que roda o preview ou alcança a homologação não precisa de fase [ambiente] para ligá-la).

## 2026-11-09 22:41
Com cartão de merge, `sem_producao_motivo` só fecha sem merge depois de o Jean recusar o cartão de merge: homologação publicada não é merge.
O aviso "SUÍTE NÃO RODADA" do review só aparece quando a trava da suíte vai recusar.
Fase de medição e fase `sem-teste` não conferem os "valores do teste".

## 2026-11-10 08:12
Na prova de tela, `clicar` e `esperar` por texto usam o elemento da frente: o texto igual coberto por gaveta ou modal não conta. Só coberto, o erro diz quem cobre.

## 2026-11-10 12:33
A plataforma roda a suíte inteira junto do review final; medição com filtro não vale como suíte, e vermelho antigo não reprova medição.
Publicação aceita até 25 passos. Rota nova ou serviço externo sem base da verdade segura o cartão de merge uma vez.
Prova de tela tem o passo `janela` (largura em px, ex.: 390).

## 2026-11-10 21:40
Prova de tela tem o passo `medir`: com `alvo`, o estilo calculado do elemento (tamanho, cor, caixa, borda); sem alvo, a rolagem horizontal da página, e `semRolagem: true` falha se houver.

## 2026-11-10 23:30
Com fase de publicação no plano, o push e a publicação só depois do review do código. A suíte que envelheceu depois do review roda já na entrega à QA.
O cartão de merge não sobe preview quando a homologação já tem o código final da atividade: teste lá.

## 2026-11-11 11:10
Triagem com decisao "jean" que passa o último critério de tela/API para o código DISPENSA a QA sozinha: a entrega vai ao fechamento.
Fase fechada com `ja_existia` sem executor não conta mais como código depois da publicação (não pede republicar).
QA: `chamar_api` aceita `esperar.nao_contem`, conferido no corpo inteiro, mesmo quando o mostrado vem cortado.

## 2026-11-11 13:20
QA: Sonnet por padrão a partir de 6 critérios de tela, e Sonnet pedido vale com qualquer motivo; `medir` {alvo, semRolagem: true} mede a rolagem só daquela parte da tela.
SPEC da PO: critério de regressão ("continua funcionando") com prova por tela ou API é recusado: regressão é `codigo`.
Rodada extra da QA sai sem cartão enquanto ela avança (até a 4ª); `perguntar_ao_jean` que passa a prova ao Jean ("a olho") exige "Já tentei: …" na pergunta.

## 2026-11-11 20:00
`decidir_teste`: "casos_fora: nenhum" com menos casos que o plano é recusado (liste em outros_casos), e a fase com o dev parado em dúvida aceita nova decisão.
QA: 401 de chamada sem token traz o caminho do login (credencial + guardar_como); critério de API sem prova "por falta de sessão" é recusado sem tentar entrar.
Suíte vermelha só com vermelhos que o Jean já aceitou, em arquivo não tocado, não vira cartão: o cartão de merge diz isso.

## 2026-11-11 23:20
O envelope não lê mais o corpo de `cat > arquivo <<'EOF'` (ou `tee`) como comando: `/**` e '/api/…' no PHP não barram a fase. Corpo para bash, `| bash` ou com `$(…)` sem aspas continua conferido.
Plano: gravação nova no legado leva, antes de publicar, fase de ambiente com a rota real e o corpo do código, por variante.
QA: o conferir que falha lista os erros de validação fora da vista. `documentar` recebe o trecho "Documentação" do pedido.

## 2026-11-12 03:30
Volta à base usa `checkout -f`; se falhar, o ambiente fica "fora da base" no contexto e no cartão. Fase de ambiente com conferência FALHOU só fecha com `conferencia_falha_porque`. Triagem: valor validado pelo legado se decide lendo o legado. Teto de contexto 150 mil; 25 passos de publicação; 15 casos no decidir_teste.
QA: "não provado porque Cn falhou" é recusado; a rodada nova recebe os roteiros que andaram.

## 2026-11-14 04:50
Publicação: depois de um plano que rodou e passou nas conferências, a plataforma apaga sozinha os `<pasta>.pubNN` antigos de cada pasta trocada. Ficam o backup que o plano acabou de criar e os desta atividade. Não ponha `rm` de backup antigo no plano; o resultado lista o que foi apagado.

## 2026-11-14 07:27
QA com "falhou" não abre fase sozinha: o techlead classifica (`classificar_reprovacao`); só "codigo" abre "Corrigir Cn", "criterio" vai à triagem. Só a rodada com defeito de código conta no teto de duas; teto total 6. O texto do Jean no "Liberar rodada" volta ao techlead como condição.
Entrega à QA com ambiente publicado leva a `fumaca`. Repositório sem publicação própria não herda a de outro. Cache do artisan solto é recusado.

## 2026-11-14 10:07
Triagem "jean" grava as `fases` e `pendencias` junto. Plano só de prova não espera o review; fase de ambiente em curso não prende a revisão. `publicar_codigo` sem commit só faz o push.
`republicar_no_ambiente` refaz o último plano. Suíte medida pela plataforma dispensa a medição. Kit de prova do legado em `provas/kit-<ambiente>/`.
Fase que grava no legado cita `arquivo.php:linha`. Achado num arquivo da fase: `ajuste_na_fase`.

## 2026-11-14 12:40
Ok da SPEC, do plano e do merge: o chat confere antes do Jean; devolvendo, chame de novo com `conferencia` (cada ponto corrigido ou mantido, com motivo). Uma volta só.
Critério revisto após o ok da SPEC não derruba o ok: o cartão do plano o mostra e o ok regrava o spec.json. Comentário do Jean tem id (cj-N); o fechamento cobra o destino uma vez (`comentarios_atendidos`).

## 2026-11-14 15:56
Retentativa leva o veredito e a verificação que falhou. Recusas de aprovar_spec e decidir_teste vêm juntas. Fase de correção herda comoProvar e repositório. executar_fase só barra fase do mesmo repositório.
php do kit de prova sem cartão até 3 níveis de pasta. arquivos_mudados aceita provas/. Envelope: recusa de forma diz como refazer; atribuição, `../` e leitura em grupo passam.

## 2026-11-14 16:35
`ler_legado` (PO e Arquiteta do plano): GET assinado na api/v1 do legado pelo kit, sem cartão. A abertura traz os parâmetros do legado lidos quando a atividade nasce e os fatos de ambiente.
Fase de código que grava no legado pede antes uma fase de ambiente de prova de escrita (ou "sem prova de escrita: porquê"). O SQL de leitura recusa o segredo e os tokens da api/v1.

## 2026-11-15 00:20
revisar_mudanca sem veredito do revisor (o texto final dele não é um veredito) NÃO vale: avisa "REVIEW SEM VEREDITO", grava no REVIEW.md, não conta como final nem como zero achados; chame de novo (aceito). Se um hook de parada engole o final, o veredito anterior vale.
aprovar_spec da PO devolve os dois avisos juntos (experiência não olhada e critério técnico).

## 2026-11-15 00:36
decidir_teste: arquivo fora do que o campo "teste" do plano cita é recusado sem `fora_do_plano` (o porquê vai ao dev); a recusa de executar_fase sem decisão traz arquivo e casos do plano. `so_nomes: true` corrige só os nomes dos casos com a fase em curso; julgar_fase casa `test_x_y` com it('x y').
O pedido do dev ganha "Já decidido": os cj abertos que citam a fase ou são do ok do plano.

## 2026-11-15 01:05
QA: "passou" com prova que tem passo FALHOU no resumo.md é recusado, a menos que o critério traga `falha_aceita` com o porquê; `ler` mostra o valor dos campos do alvo e `conferir` também procura em aria-label/title.
Arquiteta: o aprovado da QA só supera nota [bloqueia]/[corrige] que cita o critério (C2…) retestado nesta rodada; as outras ficam abertas e o `concluir_atividade` as cobra.

## 2026-11-15 05:52
O veredito da QA aceita `nao-testavel-aqui` para critério de API sem sessão quando houve uma tentativa de entrar que falhou (POST em sessão/login com credencial, 4xx, gravada em `provas/qa/N`) e o "porque" cita essa pasta. Sem tentativa a recusa segue. A 3ª recusa igual lista as saídas.

## 2026-11-15 07:40
definir_fases AVISA (não recusa) quando o arquivo de teste citado no "teste" da fase exercita um componente que a instrução não cita (ex.: SecaoCliente.test.ts com instrução só em ComercialOs.vue): inclua o componente na instrução ou mova o teste. Teste de feature/integração/tela não avisa.

## 2026-11-15 07:41
Rodada de teste (campo teste na atividade): registrar_pendencias grava em pendencias.json e na régua da rodada (pendencias.json lá), mas NÃO cria atividade registrada na fila do projeto, nem com registrar: true. A resposta diz: "rodada de teste: a pendência fica na régua, não na fila do projeto".

## 2026-11-15 07:43
`testar_na_tela` e `ver_tela` num preview que ficou para trás do código (a árvore de trabalho mudou depois do `subir_preview`) agora são RECUSADAS, sem gastar tentativa da rodada: a recusa manda chamar `subir_preview` (reinicia sobre o código de agora) e repetir. Antes a QA provava a correção contra o código velho.

## 2026-11-15 09:07
Nos repositórios cobertos pelo ambiente da atividade, o plano não tem publicação na homologação nem build (definir_fases, aprovar_plano e acrescentar_fase recusam); a QA prova sempre no ambiente, e a entrega exige o ambiente de pé e roda a fumaça nele. O veredito grava a foto; código novo depois dele invalida a prova dos critérios afetados. A publicação é depois do merge. O legado segue no teste05.

## 2026-11-15 12:15
Ao chamar `concluir_atividade`, a plataforma roda o agente de documentação ANTES do cartão do merge: ele decide, escreve e commita a base da verdade (`docs/` fora da `.IA`). Você não decide mais documentação: deixe em `para_documentar` o que ele precisa saber. `documentar` virou exceção, só para corrigir documento depois que o Jean devolver o merge. Se o agente falhar, o cartão sai com aviso e pendência; o merge não trava.

## 2026-11-15 12:16
Depois do merge, o documentador de fundo só grava armadilha do código do próprio repositório, com teto conferido por máquina (ARMADILHAS.md 250 linhas, CLAUDE.md 120, README da .IA 40; acima do teto só pode diminuir). Ambiente, massa de teste e defeito saem pelo recado ao chat; lição de processo vai para a fila da régua.

## 2026-11-15 14:40
Depois de reprovação com causa `massa`, `entregar_para_qa` exige `massa` (o que você criou por `chamar_api` no ambiente da atividade ou achou: criterios, o_que, id, onde) ou `massa_impossivel` (criterios, motivo); a lista vai à abertura da QA. A QA recusa uma vez o `nao-provado` por falta de massa sem tentativa de criar, e não escreve em dado de outro critério.

## 2026-11-15 14:49
O ambiente da atividade sobe já no ok do plano; fase de código ok depois disso reinicia (cerca de 35 s), não sobe do zero. Ensaio de API que estoura o teto com o ambiente ainda montando sai ADIADO: não é falha nova, e a entrega à QA exige o ambiente de pé. A suíte inteira não roda duas vezes na mesma árvore.

## 2026-11-15 14:49
Rodada de teste: atividade criada depois do fim do mundo da referência (`teste.corte`) não existe para você. `observar_projeto` recusa comando que cite a pasta dela, e a registrada de depois some do `estado_da_atividade`. Use só o que esta atividade levantou.

## 2026-11-15 16:54
Rodada de teste nunca faz push: `concluir_atividade` só commita local e vai ao cartão do merge (que diz "sem push"); `publicar_branch` recusa. Branch de teste fica só nos clones da VPS; nenhuma fase pode buscá-la no origin. Antes da atividade existir, a registrada de depois do corte também some (`estado_da_atividade`, `observar_projeto`, assumir). O "sem ensaio" agora diz se a volta só mexeu em teste ou se o repositório não é coberto.

## 2026-11-15 19:35
Plano: a fase de ambiente que prova ESCRITA no legado sem dizer de onde vem o envelope completo (linha lida antes por consultar_ambiente/ler_legado, obrigatórios do legado) sai com aviso; o legado recusa um campo por vez. O pedido do dev das fases de código traz "Evidência da prova (fase N)" das fases de ambiente anteriores. `acrescentar_fase` recusa fase que só roda ou mede a suíte (a plataforma já mede).

## 2026-11-15 19:35
Massa: a exigência de `massa`/`massa_impossivel` na entrega vale também quando a QA só deu `nao-provado` por falta de massa. `massa_impossivel` é recusado se o motivo diz que a tela/rota não fez o que o critério promete (não salvou, sem POST) ou se o critério é criar/editar aquele dado pela tela: isso é `falhou`. A QA também não pode dar `nao-testavel-aqui` por "a tela não salva".

## 2026-11-15 19:35
Ambiente: a entrega à QA não reinicia o ambiente de pé quando a árvore de trabalho é a da foto do registro (só grava a foto da entrega). A prova de tela com `entrar_como: preview` espera o ambiente montando mesmo sem passo de abrir, e o navegador repete uma vez o passo que cair em ERR_NETWORK_CHANGED.

## 2026-11-15 22:20
Fase de ambiente em curso de que outra depende: `executar_fase` dela diz "CUMPRA AGORA", `estado_da_atividade` a põe primeiro, e o techlead que chama `executar_fase` de código nessa hora é recusado uma vez (a de código bloqueia até o dev terminar); a segunda chamada passa. A fase de ambiente é cumprida pelo techlead, não pela Arquiteta.

## 2026-11-15 22:20
`definir_fases` avisa: (a) fase de ambiente que usa arquivos de `provas/` sem fase de dev anterior que os crie; (b) prova de escrita no legado só com "obrigatórios" (dedução). O envelope parte do corpo de uma chamada que JÁ funciona (Api, tela atual) ou da linha inteira lida do banco.

## 2026-11-15 22:20
`decidir_teste` de fase de código, com evidência de prova de fase de ambiente anterior: se nenhum caso decidido nem a `redundancia` cita o que a prova mostrou, a resposta avisa e mostra a evidência. Inclua um caso que a trave, ou diga em `redundancia` por que não precisa.

## 2026-11-15 22:19
Ensaio de API: com o ambiente na primeira subida da atividade (banco montando, nunca ficou de pé) a linha sai na hora, sem a espera de 180 s: "ensaio adiado: o ambiente ainda está na primeira subida (banco); roda na próxima verificação". A primeira subida tem teto de 12 min (reinício, 6), dito no motivo do caiu. Fechar o ambiente mata também o que ainda sobe e só diz derrubado depois de conferir.

## 2026-11-16 00:17
Dev cortado por teste vermelho: agora só depois de 4 execuções vermelhas seguidas sem a contagem de falhas cair (5 sem contagem) ou 25 chamadas sem rodar teste; rodar o teste zera a conta. Na volta da verificação com 2+ vermelhos, 6 e 40. O executar_fase traz o motivo e a cauda do último teste vermelho, não a fala do dev. O ensaio decide "mexeu em código?" pelo que a fase mudou até agora.

## 2026-11-16 11:00
Review final: com a suíte inteira medida pela plataforma em paralelo, o revisor é avisado de que NÃO a rode (a frase do plano que a pede não vai como ordem) e fica só com o teste pontual; o resultado, com os vermelhos pelo nome, entra no veredito quando a suíte termina.

## 2026-11-16 11:00
Techlead: tipos, lint e format entram sempre na lista do dev, sem corte de tempo; os testes rápidos valem pela MENOR medida; o comando é classificado pelo de dentro do `docker run`. Comando cortado nos 120 s sai "não terminou em 120 s: sem veredito"; área cortada não roda por 7 dias e fica para a suíte do review.

## 2026-11-16 11:00
Techlead: `julgar_fase` e `liberar_publicacao` terminam na linha do próximo passo, com os comandos sem o `docker run`. `entregar_para_qa` com código coberto e sem commit recusa pelo review antes de cobrar commit. `arquivos_mudados` relativo vale no repositório da fase, na pasta da atividade e com o nome do repositório; o ok do plano diz que fase de documentação não tem `decidir_teste`.

## 2026-11-16 11:00
Arquiteta: atividade só de documentação não sobe nem reinicia o ambiente, e o cartão do merge sai na hora sem preview; com código e o ambiente ainda montando, sai sem o link e diz o motivo. A publicação depois do merge leva só o repositório cujo diff toca o que a receita envia (ou o build); só documentação: "nada a publicar".

## 2026-11-16 11:42
Arquiteta: o plano da publicação depois do merge passa, ANTES do ok, pela mesma guarda da publicação de verdade (a conferência `test -f … && echo …` é recusada: use `ls <arquivo>`). O cartão do merge diz "a publicação depois do merge NÃO vai rodar: <motivo>", o merge de ensaio marca `falhou` e a publicação passa a emitir o evento `publicacao-depois-do-merge` com ok e motivo.

## 2026-11-16 16:05
Arquiteta: a plataforma mede a suíte inteira sozinha, uma por vez: em paralelo ao review final e de novo depois das fases de correção, antes do cartão do merge. "Suíte: não rodada" do revisor é o esperado; fase que só roda a suíte é recusada, e liberar_publicacao e consolidar não a pedem. A suíte que falha só por tempo esgotado repete uma vez, e a nota diz quais testes.

## 2026-11-16 16:05
Revisor: onde a plataforma mede a suíte, o pedido não lista áreas nem as checagens estáticas já rodadas; traz o resultado da verificação da última fase. Techlead: com fase de publicação ou repositório coberto pelo ambiente, a entrega é entregar_para_revisao; corte de verificação com a máquina ocupada não tira mais a área da fase, e a fase de medição aguenta 25 min sem escrita.

## 2026-11-18 00:22
Publicação: a limpeza automática dos backups antigos reconhece também o nome pelo commit (`<pasta>.pub-<sha>`, o do plano depois do merge), não só `.pubNN`. Republicar um plano com backup pelo commit dá `.pub-<sha>-b`. Continua valendo: não ponha `rm` de backup antigo no plano.

## 2026-11-18 18:10
REIN: no Ctrle só se altera o que é nosso (o inventário da base da verdade da Ctrle7Api, que a ficha traz em "escrita só em"); coisa nova fora dele ou mudança em código da equipe do Ctrl-e é pedido, na seção "Pedidos à outra equipe" do `consolidacao`. Core, Styles, Auth e Retaguarda: só leitura. O merge do que é nosso segue pela plataforma, com o ok do Jean, e a publicação no teste05 também.
