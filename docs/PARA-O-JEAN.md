# Para o Jean: o que ficou feito e o que depende de você

> Atualizado na madrugada de 25/10, enquanto eu seguia sozinho nos itens da
> [reavaliação de capacidades](REAVALIACAO-CAPACIDADES.md). Cada item fica aqui com o que foi feito, como provar e o
> que precisa de você. Nada foi enviado ao GitHub do repositório mikoshi (só commits locais); a mikoshi-web foi para o
> GitHub dela, como combinado.

## Feito e no ar

| Item | O quê | Commits |
|---|---|---|
| 1 | Leituras sem falso positivo, guarda de ADR certa, lint fora dos comandos aceitos; revisor roda as verificações declaradas, lê os repositórios vizinhos e recebe a evidência do servidor | `3400fdf` |
| 2 | `.env` de teste gerado pela plataforma, limpeza de contêineres, saída de teste em `provas/`, sem Haiku em fase de teste; custo por atividade certo, plano estourado para e pergunta, contador do review corrigido | `38ea019`, web `963b147` |
| 3 | `testar_na_tela`: a Arquiteta e o revisor dirigem um Chromium sem janela na VPS (abrir, clicar, digitar, esperar, ler, foto, conferir), com login pela ficha `navegador.json` e senha que o modelo nunca vê; fotos, rede e console em `provas/tela-*`. `subir_preview`: o sistema da branch sobe sobre a árvore de trabalho a qualquer momento depois do ok do plano | `1fcd705` |
| 4 | `procurar_consumidores` (git grep em cada repositório do projeto, com branch e commit do clone) e o gate da SPEC exigindo o campo `contrato` em projeto com vários repositórios: quando a atividade muda algo que outro repositório usa, um consumidor por repositório vizinho e a procura feita. Vai para o SPEC.md, para o cartão e para o review final | `c77f60b`, web `2877706` |
| Bloco 5 | Tela: recado e pedido de cancelamento por botão na atividade em andamento; aviso antes de mandar o mesmo texto da última resposta; tirar um pedido só da fila do onboarding; projeto pronto com o `CLAUDE.md` e pedido de onboarding pelo padrão das duas bases | web `2877706` |
| 5 | `publicar_no_ambiente`: publicação de 2 a 15 passos com UM cartão ("Executar o plano"), a guarda de todos os passos antes de você ver, parada no primeiro que falha e conferências depois (o site responde, a versão aparece); método da troca atômica no contrato. `reabrir_fase`, `corrigir_commit` (só a mensagem, nunca de commit publicado) e `simular_guarda` | `05a66ca`, web `bd8a71e` |
| Envelope | `~/mikoshi-web` e `~/mikoshi-ponte` sem escrita para nenhum agente; `HUSKY=0` barrado como prefixo; `curl -w @arquivo` deixou de passar como leitura | `cd73796` |
| Bloco 4 | O contexto da Arquiteta mostra o que a plataforma mudou desde a última atividade do projeto (`ponte/mudancas-da-plataforma.md`), as chamadas recentes dela ao ambiente e de qual `ambientes.json` vem cada ambiente; o estado mostra a VPN; o cartão da SPEC lê o objetivo do `SPEC.md` | `04277aa` |
| Bloco 1 | Mapa de testes da REIN por área (Api 19, Web 11, Mobile 8) nos `ambientes.json` da VPS; a Arquiteta escolhe o escopo da fase de teste por ele. Provado rodando `pix` na Api (6 testes) e `rotas` no Web (78) | configuração na VPS |
| Sobras | Review final que seria só "síntese" espera o parcial pendente (sem ele não conta); leitores do `.jsonl` aguentam bytes nulos; o vigia diz `aguardando-jean`, não "parada", quando só espera você; a fase paralela recebe o comando de teste da máquina; o juiz separa recusa por limite de violação de contrato. (O revisor já achava a SPEC e o juiz já recortava por atividade.) | `6d8f973`, web `fefbdcd` |

Prova do item 3: 77 de 77 no teste do navegador (inclusive um Chromium de verdade na VPS), 382 de 382 no teste de
vários repositórios. A ficha da REIN (`~/projetos/rein/docs/.IA/environment/navegador.json`) foi validada pela versão
implantada: hosts `c5.rein.net.br` e `cdn.rein.net.br`, login `suporte`. Backup em
`~/mikoshi-ponte/backup-2026-10-25-item-3/`.

Provas dos itens 4 e 5 e do envelope: 63 de 63 (consumidores), 195 de 195 (publicação), 629 de 629 (envelope, com
65 casos que falham na versão anterior), 384 de 384 (vários repositórios), 179 de 179 na web. Na VPS, o envelope
implantado nega `echo x > ~/mikoshi-web/a` e `HUSKY=0 git commit`, e libera `VITE_BASE=… npm run build`. Backups em
`~/mikoshi-ponte/backup-2026-10-25-item-4/`, `…-item-5-envelope/` e `~/mikoshi-web-backup-2026-10-25-*`.

## Como conferir de manhã (sem pressa, na próxima atividade da REIN)

- **Item 4:** numa atividade de desenvolvimento que mude campo ou rota da Api, o cartão da SPEC mostra "Contrato e
  consumidores nos outros repositórios", com um consumidor (ou "nenhum", e como procurou) para Web e Mobile. Se ela
  tentar levar a SPEC sem isso, o gate recusa e ela corrige sozinha antes de você ver.
- **Item 5:** na próxima publicação na homologação, em vez de um cartão por comando aparece UM cartão "Plano de
  publicação" com a lista numerada e as conferências. Só "Executar o plano" roda.
- **Bloco 5:** numa atividade em andamento, a barra "Falar com a Arquiteta" (recado e "Cancelar atividade"); ao
  colar no gate o mesmo texto da resposta anterior, um aviso pede confirmação.

## Notas (não precisam de ação agora)

- **Conferir uma ficha do navegador** (depois de mudar o login ou a conferência de "entrou"): na VPS,
  `cd ~/mikoshi-ponte && node conferir-ficha-navegador.mjs ~/projetos/rein suporte`. Roda só o login e diz
  "A FICHA ENTRA" ou "A FICHA NÃO ENTRA". Ele entra com o login de teste, então fica com você ou com uma atividade.
- **Nova regra para mim:** toda mudança na plataforma que altere o que a Arquiteta vê ganha uma entrada em
  `ponte/mudancas-da-plataforma.md`, no mesmo commit.
- **Mapa de testes:** na Api, `--filter=Os` é largo de propósito (pega toda classe com "Os" no nome). O envelope
  recusa filtro com expressão regular (`'A|B'`), mesmo entre aspas; por isso as áreas são por prefixo.
- **O clone do Mobile na VPS está na branch `docs/migracao-final`** (sobra de uma atividade antiga, limpa). Não atrapalha:
  a branch de cada atividade nasce de `origin/<base>`. Mas vale voltar para a `homolog` ou apagar a branch.
- **O estado da VPN no `estado_da_atividade`** foi escrito com a VPN desligada; o "desde quando" e o "até quando"
  só vão ser conferidos de verdade na próxima vez que ela estiver ligada.

## Precisa de você

### 1. Gravar o login de teste do Ctrl-e (feito pelo Jean em 25/10; conferido: chaves presentes, arquivo 600)

Sem isso o `testar_na_tela` não entra no C7 de homologação. Entre na VPS (`ssh mikoshi`) e cole o bloco abaixo. Ele
pede o usuário e a senha (a senha não aparece), faz backup do arquivo, troca só as duas chaves e no fim mostra `2`.

```bash
read -rp "Usuário do Ctrl-e de teste: " U; read -rsp "Senha: " S; echo
f=~/acessos/rein/segredos.env; cp -a "$f" "$f.bak-$(date +%F)"
sed -i '/^NAVEGADOR_CTRLE_\(USUARIO\|SENHA\)=/d' "$f"
q() { local r="'\\''"; printf "'%s'" "${1//\'/$r}"; }
{ echo "NAVEGADOR_CTRLE_USUARIO=$(q "$U")"; echo "NAVEGADOR_CTRLE_SENHA=$(q "$S")"; } >> "$f"
chmod 600 "$f"; unset U S; grep -c '^NAVEGADOR_CTRLE_' "$f"
```

Testei o comando com uma senha que tem aspas, `$`, espaço e `#`: a ferramenta lê certo, e o `source` do shell também.

### 2. Resolvido em 25/10: o IP da VPS entrou em `parametro.ipcaptcha` do teste05 e o login passa

O formulário do `teste05` tem um reCAPTCHA v2 invisível. Num navegador sem janela, numa VPS, o Google pode pedir o
desafio. Se pedir, a ferramenta para com `bloqueio: captcha` e não tenta contornar. A saída seria pedir à Rein um
usuário de teste ou um IP (o da VPS) sem o desafio no `teste05`. Só dá para saber na primeira tentativa (item 3).

### 3. A primeira prova de tela passou em 25/10 (2ª tentativa): login, Nova OS, busca de "Conceição" e endereço "Mercês" com acento, com fotos

Depois do item 1, peça à Mikoshi, numa conversa da REIN: "prove na tela a busca de cliente da Nova OS na homologação".
O que esperar: ela chama `testar_na_tela` com `entrar_como: "suporte"`, entra pelo Ctrl-e, cai no C7, busca, seleciona,
confere o endereço e devolve as fotos em `provas/tela-<hora>/` da atividade. Se parar no captcha, é o item 2.

### 4. Decisões do item 6 (dependem de você ou da Rein)

- **Acesso ao c5: RESOLVIDO em 25/10.** A VPS entra no c5 pela ReinVPN sob demanda, com a chave `~/.ssh/rein_c5` no `atualizador`; o c5 é o ambiente `teste05` da REIN (leitura livre, escrita com cartão). O seu Linux não deve mais ligar a ReinVPN (uma conexão por vez). Era: escolher entre um segundo acesso de VPN para a VPS, um usuário
  SSH só leitura no c5 alcançável sem VPN, ou a VPS usar a VPN só sob demanda, avisando antes de derrubar a sua.
- **`sudo` restrito no servidor do C7** para o `atualizador`: reload do PHP-FPM, gravar uma chave do `.env` sem lê-lo,
  publicar o nginx do fonte versionado, `chmod g+s` nas pastas do grupo, `ufw status`, `nginx -T`. É da infra da Rein.
- **Ctrl-e legado de prova:** um contêiner com o PHP da versão do legado e `pdo_mysql`, apontando para o `teste05` em
  leitura ou para um dump. Preciso saber se pode apontar para o `teste05` direto.
- **Banco (SQL Server, túnel SSH, dois bancos):** ainda latente; só quando uma atividade precisar.
- **Merge no Ctrle pela Mikoshi:** hoje o `pre-push` do Ctrle e o envelope barram de propósito, e o merge na
  `6.6.0.1` é seu (três vezes na semana). Se quiser, a Mikoshi faz o merge com o seu ok num cartão e depois confere
  o `git pull` no c5. Mas isso depende do acesso ao c5 (primeiro item desta lista). Decida se quer.

### 5. Sobras da REIN para decidir

- O C7 não percebe quando a sessão do Ctrl-e expira (a tela continua como se estivesse logada).
- A ADR da busca leve (`id = codcadgeral`, só código e nome) nunca foi escrita.
- Atividades registradas e paradas: os nits dos `CLAUDE.md` e a lista antiga de registradas da REIN.
- A frase das ARMADILHAS que ficou adiada ("apontar o código, não enumerar").
- O desenho cancelado de "unificar a guarda" da seleção de cliente: retomar ou deixar como está.
- Registrar no log a mensagem que o envelope devolve ao negar (hoje só o motivo curto).
- O prefixo `HUSKY=0` em comandos de commit ainda não é reconhecido pelo envelope.

### 6. Uma decisão pequena do review final

Quando o terceiro review final vira "síntese dos parciais", agora ele espera um parcial que ainda roda. Um parcial
que terminou com erro, ou "coberto", continua sendo aceito na síntese, porque tratá-lo exigiria abrir de novo a
sessão Opus que a regra do terceiro final proíbe. Quer que um parcial com erro também segure a conclusão?

### 7. O que deixei de fora de propósito (precisa de conversa)

- Bloco 7, as telas grandes: Visão geral, a tela da Mikoshi e as configurações, o chat como conversa, a versão para
  celular. É desenho, e quero você junto.
- Bloco 8, o Claude Code como copiloto da Arquiteta pela web: é desenho.
- "Ligar a VPN por N horas": mexe na VPN da REIN na VPS, que já derrubou a rede dela em 23/10.
- Fases em paralelo em projeto com vários repositórios, e o review de edição fora do git com a cópia do "antes":
  são grandes e estão em "Depois" no checklist.
- Atividade de prova das ferramentas novas: abrir uma atividade precisa dos seus oks (SPEC e plano), então a
  primeira prova de verdade de `procurar_consumidores`, `publicar_no_ambiente` e `testar_na_tela` fica para a
  próxima atividade da REIN com você.

### 8. Documentação da Mikoshi

- `docs/METODOLOGIA-NUCLEO-RASCUNHO.md`, linha 45, ainda cita `revisao` (o nome antigo do review final).
