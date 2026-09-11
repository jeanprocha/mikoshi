# O que sobrou para o Jean

> Lista viva do que **só ele pode fazer**, acumulada na sessão de 2026-09-09/10 (G.9 inteiro, G.10 inteiro, e os itens 8, 18, 19 e 20 dos pontos fracos da arquiteta). Tudo que não depende dele já está implementado, testado a seco e commitado. Risque o que for fazendo.

## 1. Testar no app (fecha pela janela e reabre — nunca mate o processo)

Mudou o processo principal e o de voz, então nada disso vale sem reabrir.

- [ ] **G.14 §7 — o incidente do OOM (2026-09-11), o mais importante desta lista.** A partir de agora, subir a Mikoshi é `npm run iniciar` (build de produção + roda — o atalho `scripts/iniciar-mikoshi.vbs` já foi trocado para isto), nunca `npm run dev` para uso do dia a dia — `dev` continua existindo só para quando eu estiver mexendo no código com você olhando ao vivo. Dois testes:
  1. **Deixe o palco aberto uns 15 minutos** (não precisa fazer nada, só deixar aberto) e depois olhe `~/Mikoshi/logs/<data>.jsonl` procurando `palco-desempenho` — esperar: a `memoriaMB` estável (não subindo sem parar), uma linha a cada ~2 minutos.
  2. **Ctrl+Alt+Shift+M** ("me solta") — esperar: a janela solta o mouse na hora (você consegue clicar em qualquer coisa atrás dela) e o palco recarrega sozinho, voltando ao fio de 2px. Serve para quando a janela travar o mouse do jeito que travou no incidente — agora não devia mais acontecer, mas esta é a saída de emergência caso aconteça de novo por outro motivo.
- [ ] **Ouvir a voz nova antes de reabrir**: `start voice/samples/voz-nova/ouvir.html`. São nove frases em três versões: a de hoje, só a mistura, e a combinação final (mistura `af_nova` 0,15, velocidade 1,0). Se a combinação desagradar, `MIKOSHI_KOKORO_MIX=""` volta para a `pf_dora` pura sem build.
- [ ] **Cinco perguntas seguidas sem dizer o nome dela** → esperar cinco respostas. É o caso exato que falhou quando o teto de interrupções estava no lugar errado.
- [ ] **Falar "Mikoshi" no meio de uma resposta longa e ficar 30 segundos em silêncio** → ela não pode voltar a falar sozinha. Repetir com Ctrl+Alt+P e com o botão de parar.
- [ ] **Perguntar "o que você tinha acabado de dizer?" logo depois de cortar** → ela deve reconhecer só o que você ouviu de fato.
- [ ] **Pausar no meio de uma frase para pensar** ("deixa eu ver aqui... ãhn...") → ela não pode cortar durante a pausa. É o fim de turno semântico funcionando.
- [ ] **Falar por cima dela sem dizer o nome** → ela cala na hora e trata o que você disse como pergunta nova.
- [ ] **Frase com pausa no meio** ("abre o navegador... [pausa] ...e pesquisa sobre gatos") → a resposta deve chegar visivelmente mais cedo. É a especulação disparando na pausa.
- [ ] **Mudar o final depois da pausa** ("que horas são..." pausa "...em Tóquio") → ela não pode falar a resposta errada por cima.
- [ ] **A repaginada (G.11, Linha de Passos)** — roteiro completo em `docs/G11-LINHA-DE-PASSOS.md` §4. O essencial: o fio continua 2px em repouso (clique no jogo perto do topo continua indo para o jogo); hover abre a vitrine como painel de máquina; "abrir a Mikoshi" mostra a fileira de 16 teclas no topo, o chat no centro e o trilho à direita (PENDÊNCIAS / O AGORA / AVISOS / régua); uma confirmação aparece em PENDÊNCIAS, e PERMITIR afunda ao clicar; com atividade do DKT, as teclas acendem e o mostrador conta o tempo da fase. Tudo foi inspecionado em captura headless (`scripts/captura`), nunca no app — o que só você vê: o véu sobre o SEU desktop, a cabine real, e como fica no seu monitor.
- [ ] **Falar com pausa no meio da frase** ("dentro da VPS tem uma... [pausa de 1 a 2 s] ...pasta chamada backup") → ela espera calada e responde à frase inteira, num turno só. No log aparece `costura` com `acao: "costurada"`. Terminar de propósito em reticências ("sei lá...") → ela responde uns 3 s depois, não antes. Se ainda cortar, me avise: o log agora grava a probabilidade de cada corte (`fim-de-turno`).
- [ ] **Duas frases seguidas com um respiro no meio** ("na VPS tem uma pasta backup." [1 s] "são as tarefas já feitas.") → ela não fala por cima da segunda e responde às duas juntas. No log: `costura` com `acao: "continuacao"`. E dizer "DKT" algumas vezes → a transcrição sai "DKT", não "peita" ou "dica te". Precisa reabrir o app: mudou o sidecar de voz.
- [ ] **A memória do trabalho (G.12)** — roteiro em `docs/G12-MEMORIA-DO-TRABALHO.md` §6. O essencial: "qual foi a última tarefa feita na DKT?" → responde com a atividade mais recente do backlog, em um turno, sem perguntar caminho; "e o que ela entregou?" → lê o histórico daquela atividade; "tem algo rodando na VPS?" → responde sem precisar de explicação sobre o que é a VPS. Uns 25 s depois de abrir o app aparece `~/Mikoshi/memoria/projetos/dkt.md`.
- [ ] **O palco no uso real (G.13)** — roteiro completo em `docs/G13-PALCO-NO-USO-REAL.md` §4. O essencial: abrir e fechar pela vitrine cinco vezes seguidas (se falhar, o log `janela` e `vitrine:abrir-pressionado` diz se o clique não chegou ou se o mouse saiu da zona); sem atividade, nenhum card de fases; com atividade no gate do plano, SPEC acesa e "aprovar plano"; AVISOS só com lembrete, Arquiteta e erro; os controles de voz, dispositivo, nova conversa e fechar em O AGORA; o chat com dia, hora e o que ela usou; na esquerda, DOCUMENTO com SPEC e plano, EXECUÇÃO sem saída crua aberta, e a aba VPS abrindo `~/projetos/dkt` mesmo sem atividade; conversas: criar duas, pôr num grupo e alternar pelas abas.
- [ ] **A dock do chat (G.13)** — no cabeçalho do card MIKOSHI, ao lado de conversas: o sino (com o número de avisos não lidos), a engrenagem (O AGORA) e o ícone da VPS. A dock nasce fechada; clicar num ícone abre a aba à direita, dentro do próprio card; clicar no mesmo ícone de novo recolhe. Abrir AVISOS zera o número do sino. Na aba VPS, `projetos`/`atividades`/`backlog` abrem as pastas, e um arquivo abre no visualizador.
- [ ] **O terminal na dock (G.13 §7)** — reabrir o app pela janela (entrou uma dependência nativa nova). No card MIKOSHI, o ícone `>_` abre a aba TERMINAL, mais larga que as outras. `local` já nasce com o PowerShell: digite `echo oi` → responde. Troque para `vps` → conecta na VPS (`hostname` responde `srv1789218`); volte para `local` → a tela anterior continua lá. Na VPS, `tput cols` deve dar umas 80 a 90 colunas, e o texto de um `ls -la` não pode quebrar antes da borda da dock. Copiar e colar: selecionar com o mouse e Ctrl+C copia (sem seleção, Ctrl+C interrompe um `ping 8.8.8.8`), Ctrl+V e clique direito colam, nos dois terminais. Esc dentro do terminal (ex.: no `vim`) não fecha o palco. Fechar a dock e reabrir → a sessão continua viva, com o LED verde nas duas. `encerrar` → faixa "sessão encerrada" e `abrir de novo`. Atenção: Ctrl+Espaço e Ctrl+Alt+P continuam sendo os atalhos globais da Mikoshi (falar e pânico), então dentro do terminal eles não chegam ao shell.
- [ ] **A rodada de 2026-09-11 à tarde (G.13 §8 fase 2 a §11 e G.14 inteiro)** — reabrir o app pela janela (mudou o processo principal, entrou `~/Mikoshi/preferencias.json`). Roteiro completo do G.14 em `docs/G14-REVISAO-DO-FRONTEND.md` §5 (12 passos: mãozinha, contraste, aba ativa com filete, alças de redimensionar com duplo clique, arrastar conversa para grupo, FASES em trilha, faixa ao vivo no cabeçalho, ícones falar/fechar, aba CONFIGURAÇÃO com ESCUTA/MICROFONE/SISTEMA/CONVERSA). O que o G.14 não cobre:
  - **Aprovar o plano pela tela (G.13 §9):** com a dkt esperando o ok, clique no ponto P dourado da trilha (ou em "ver o plano" no aviso da aba AVISOS, ou abra o PLAN.md pela DOCUMENTO) → a aba PLAN.md abre com a barra "O OK DO PLANO · DKT" no rodapé: o resumo dela, o campo de comentário, `aprovar` e `reprovar`. Reprovar sem comentário não envia. Ao decidir → "✓ resposta entregue — ela segue de onde parou", a Mikoshi confirma numa frase na conversa (sem chamar a ferramenta de novo), e a linha da dkt sai de "esperando o seu ok" quando a VPS refletir.
  - **Anexos (G.13 §10):** o clipe ao lado do campo abre a janela de arquivo; Ctrl+V com um print na área de transferência vira uma ficha acima do campo (miniatura); Enviar com texto vazio e anexo também envia. Mande um print e pergunte "o que tem nessa imagem?" → ela descreve. Mande um `.pdf` pequeno → ela lê. Mande um `.docx` → ela diz onde ficou guardado (`~/Mikoshi/anexos/<data>/`). Ao retomar a conversa pela dock, o balão mostra o nome do anexo.
  - **Download (G.13 §8 fase 2):** numa aba de documento, `baixar` abre a janela "salvar como" com o nome sugerido em Downloads; cancelar não mostra erro; salvar → "salvo" + `mostrar na pasta` abre o Explorer no arquivo. Um `.json` de linhas longas quebra na largura, sem barra horizontal.
  - **Linha do tempo (G.13 §11):** na esquerda, a aba EXECUÇÃO virou LINHA DO TEMPO: com a dkt selecionada, um nó por ação (registrada, SPEC escrita, propôs o plano, pediu o ok, você aprovou…), hora à direita, LED por tipo; o último nó "agora" (quando há sessão rodando) tem "ver tudo" com o fluxo bruto de antes. Fase concluída e anotação abrem o detalhe no clique.
- [ ] **Documentos em abas (G.13 §8)** — selecione a atividade da dkt no card FASES e abra a aba DOCUMENTO na esquerda: aparece só a lista (SPEC.md e PLAN.md no topo, com tamanho e data). Clique em SPEC.md → abre uma aba "SPEC.md" no cabeçalho do card MIKOSHI, ao lado da conversa, com o documento no lugar das mensagens. Abra PLAN.md → segunda aba. Clique na aba da conversa → volta o chat e o campo de texto; o × fecha a aba. Na aba VPS da dock, abra um `.md`, um `.json`, uma imagem ou um `.pdf` qualquer de `~/projetos/dkt` → cada um abre numa aba com o visualizador do tipo. Se tiver um `.docx` à mão na VPS, ele aparece com títulos, listas e tabelas.
- [ ] **O card de atividades (G.13 §6)** — sem nenhuma atividade em andamento, não existe card FASES nem coluna da esquerda. Com uma ou mais, o card aparece recolhido: `FASES · N atividades em andamento`, uma linha por atividade com projeto, título e etapa (LED laranja quando espera o seu ok, dourado quando está trabalhando). Clicar numa linha expande as fases DELA, com a lista ainda em cima e a linha destacada, o botão `assumir` no card, e a coluna da esquerda aparece com EXECUÇÃO e DOCUMENTO daquela atividade (sem DISCOVERY). Clicar em outra linha troca tudo para a outra; clicar de novo na mesma recolhe e a esquerda some. O mostrador de tempo só aparece quando a selecionada é a que está com o relógio correndo.
- [ ] **Assumir/devolver (G.13 §12)** — com uma atividade de verdade rodando com a Arquiteta (ex.: a dkt), selecione-a no card FASES e clique `assumir`: espere alguns segundos (ela está pausando na VPS) e a dock deve abrir sozinha na aba TERMINAL, opção `vps`, JÁ dentro do `claude --resume` com o histórico da sessão dela visível (SPEC/PLAN/decisões que ela tomou) — não um shell vazio. A linha da atividade ganha o pin dourado "assumida por você", e a chave do cabeçalho virou `devolver`. Converse com ela ali (é o Claude Code de terminal de verdade, a MESMA sessão) — peça para reler a atividade, faça uma pergunta, o que quiser. Quando terminar, clique `devolver`: o terminal sai (`/exit`) e a Arquiteta deve voltar a trabalhar sozinha na atividade, de onde você deixou (ela relê a pasta e, se ainda faltava seu ok em algo, pede de novo). **Ressalva:** o vigia (`ponte/vigia.mjs`) só passa a respeitar o marcador "assumida" (não avisar "parada sem progresso" nem retomar sozinho enquanto você está no terminal) depois que a ponte for implantada de novo na VPS (`npm run build:ponte` + o `scp` de sempre) — até lá essa parte específica não foi provada com a VPS de verdade.

## 2. Testar sem reabrir (basta pedir "nova conversa")

- [ ] **Pergunta factual atual** ("quando é o próximo jogo do Athletico?") → ela deve usar o Google de verdade e citar fonte e data. A mesma pergunta que ela errou agora traz o site oficial e a ESPN.
- [ ] **Claude Code**: abra um `claude` num terminal, peça a ela para listar as sessões e mandar mensagem para aquela. Ela avisa a limitação antes e pede confirmação. A mensagem só aparece quando você retomar a sessão (`claude --resume`).

## 3. Colar à mão (a semente nunca sobrescreve o seu arquivo vivo)

Isso é contrato do projeto, não esquecimento: `~/Mikoshi/persona.md` e `/home/jean/metodologia.md` são seus, e a máquina nunca os reescreve.

- [ ] **A persona nova chega por um comando, não por colagem.** São quatro seções esperando: a personalidade nova (a colega que se acha, e as referências de game, Marvel e técnica), `## Quando falar` e `## Backchannel`.

  ```bash
  npm run persona -- --diff
  ```

  Mostra seção por seção o que a semente tem e o seu arquivo vivo não tem, sem alterar nada. Depois de olhar, `npm run persona -- --aplicar` acrescenta só o que falta, faz backup antes, e **nunca toca no que você editou** (seção que existe nos dois com texto diferente aparece no diff e fica como está, porque a decisão é sua). Sem isso, o backchannel continua mudo e a personalidade nova não vale.
- [x] **O contrato recortado** → aplicado em `/home/jean/metodologia.md` na VPS em 2026-09-11 (backup em `~/metodologia.md.bak-2026-09-11`), com o ok do Jean; a semente em `~/mikoshi-ponte/metodologia.md` está igual ao vivo. `node scripts/contar-instrucoes.mjs --diff-vps` deve sair limpo (tirando fim de linha).

## 4. Contas, chaves e domínio

- [ ] **Vincular o WhatsApp** na cabine pelo noVNC: `ssh -L 6080:127.0.0.1:6080 mikoshi`, depois `http://127.0.0.1:6080/vnc.html`. Até lá o vigia avisa "não vinculado" uma vez por dia.
- [ ] **Autorizar o Google** (Gmail + Agenda) para os vigias: passo a passo em `ponte/vigias/LEIA-ME.md`, token em `~/mikoshi-vigias/google-token.json` na VPS.
- [ ] **Preencher `sempreMeAvisa`** em `~/mikoshi-vigias/config.json` (pai, chefe, cliente). Hoje está vazio.
- [ ] **Domínio para a mesa e o bolso** funcionarem fora de casa: passo a passo em `ponte/LEIA-ME-MESA.md` (domínio → `dominio.txt` → Caddy → `sudo ufw allow 80,443/tcp` → `conversa.sh cadastrar-passkey`).
- [ ] **Keystore e APK** do bolso: `bolso/LEIA-ME.md`.
- [ ] **Instalar a rotina semanal de pesquisa** no cron da VPS. Está pronta e não instalei de propósito; o comando está no relatório e no molde de `ponte/vigias`.
- [ ] **A chave da Serper ficou no histórico do chat.** Não é urgente e a conta é sua, mas se quiser higienizar, revogar e trocar `~/Mikoshi/serper-token.txt` leva segundos.

## 5. Decisões que custam dinheiro ou aceitam risco

- [ ] **Rodar a régua nova** (`npm run bench -- --tarefa bench-metodo`). Estimativa **estrutural, não medida**: US$1,60 a 2,20. Ela nunca rodou contra modelo nenhum.
- [ ] **Degrau da VPS.** Com cabine e conversa de pé ela usa 1,7 GB de 7,9. Não é urgente; decida com esse número.
- [ ] **Os riscos da §6 do `docs/G9-CABINE.md`**, item a item: contas logadas numa VPS, Instagram podendo banir, e a privacidade de quem te manda mensagem sem saber que uma IA lê.

## 6. Decisões de gosto e escopo (nenhuma urgente)

- [ ] **O mudo hoje desliga a escuta inteira**, não só a voz. Foi reuso de botão em vez de criar um quarto controle. Separar?
- [ ] **A exceção de design** das três páginas de audição está registrada arquivo por arquivo. Ampliar para a pasta de amostras inteira?
- [ ] **No contrato recortado**, "sem commit" e "arquivo ignorado" ficaram numa seção só. Separar?
- [ ] **Redundância** entre o contrato e a descrição da ferramenta `aprovar_plano` (o campo `decisoes` aparece quase igual nos dois). Encolher o contrato?
- [ ] **Segunda rodada mais agressiva do recorte**: converter as nove fases em cabeçalhos permitiria cortar fases inteiras, mas muda a estrutura do documento. É sua organização.

## 7. Observar em uso, e me contar

- [ ] **`contexto-podado-resumiu-tudo`** no log. Se aparecer, a compactação resumiu tudo sem preservar o trecho recente, e ela perdeu memória de curto prazo. É o alerta mais importante da lista.
- [ ] **A compactação da arquiteta nunca foi exercitada numa atividade real de horas.** Só disparou em teste seco. Na primeira atividade longa, confira se `contexto-podado` aparece e se a janela de 60 mil está certa.
- [ ] **O desperdício da especulação** (evento `especulacao` no log, com dólares reais). Se for alto, `MIKOSHI_ESPECULACAO=0` desliga sem build.
- [ ] **O backchannel sem fone**: o áudio dele pode vazar pelo microfone e virar palavra extra na transcrição. Mitigado com interjeições de uma palavra, não resolvido. `MIKOSHI_BACKCHANNEL=0` desliga.
- [ ] **Se ela começar a responder a si mesma**, é o filtro de eco: o limiar foi medido contra a voz nova e baixado para 0,65, mas a voz mudou hoje e o full-duplex é novo.
- [ ] **`npm run test:situacionais` na VPS**: três sub-casos ficam pulados no Windows por dependerem de `/bin/sh`.
- [ ] **O vigia do DKT leu 28 linhas de erro** no log de homologação na primeira passada e virou linha de base. Confira se esse nível é normal lá.
- [ ] **G.15 (0) — instrumentação do contexto** (docs/G15-VELOCIDADE-DA-COMUNICACAO.md §7): depois de um dia de uso normal (voz e texto, alguns turnos com ferramenta), rode `npm run analisar:turnos` e me mande a saída — é o que confirma ou derruba a hipótese "o tamanho do contexto por turno é o que segura o 1º token do modelo" e diz qual das duas metades da alavanca 0 vale a pena mexer (estabilizar o prefixo do prompt, ou cortar o que muda por turno).
