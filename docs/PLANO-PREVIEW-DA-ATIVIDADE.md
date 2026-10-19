# Preview da atividade: o Jean testa a branch antes do merge

> Plano de 2026-10-19. Vem da decisão do Jean sobre o review: a conferência visual automática roda só no review final, e logo depois a Arquiteta escreve um roteiro de teste manual (`roteiro_teste` de `concluir_atividade`, que já sai no pedido de ok do merge). Para seguir o roteiro, o Jean precisa abrir no navegador o sistema buildado **na branch da atividade**. Começa pelo C7 do REIN (Ctrle7Web + Ctrle7Api). Levantamento feito só por leitura na VPS `mikoshi`; nada mudou lá.

## 1. O que existe hoje

- **O Jean chega na VPS só pelo túnel SSH.** A plataforma (`mikoshi-web`) escuta em `127.0.0.1:47840` e ele abre `ssh -N -L 47840:127.0.0.1:47840 mikoshi`. Nenhuma porta da Mikoshi está aberta para fora.
- **As portas 80/443 são do Ctrl-e Campo** (`caddy-campo`, com `/etc/caddy/sites/campo.caddy`). O Caddy da Mikoshi segue desligado, como combinado em 2026-09-16.
- **A conferência visual do Ctrle7Web já faz quase tudo que um preview precisa** (`testes/visual/lib/api.js` e `web.js`). Ela:
  - extrai o Api por `git archive` para uma pasta temporária;
  - sobe um contêiner `ctrle7-php85-test` descartável com SQLite em arquivo e `FONTE_DADOS=demo`;
  - roda `migrate --seed` (o `DemoSeeder`) e `artisan serve` lá dentro;
  - builda o Web com `VITE_API_URL` apontando para esse contêiner e o serve com `vite preview`;
  - no fim, derruba tudo.
- **O Web já sabe morar num caminho.** Produção usa `VITE_BASE=/ctrle7/<versão>/` e a Api num caminho relativo (`VITE_API_URL=/ctrle7/bridge/<versão>/api/v1`), conforme a ADR `2026-10-13-site-por-versao-com-base-no-build`. Então `/preview/<atividade>/` funciona sem mexer no código do Web.
- **A demonstração não precisa de Ctrl-e nem de VPN.** A entrada é `/entrar?cliente=demo&codigo=demo:<login>`, o handoff da demonstração, com os usuários do `DemoSeeder`. O link do preview pode já abrir logado como um atendente do seed.
- **Máquina:** 2 CPUs, 7,9 GB de RAM (6,2 GB livres), 78 GB de disco livres. O `node_modules` do Web ocupa 435 MB e o cache do `vendor` da Api, 169 MB.
- **Regra do Ctrle7Api (`CLAUDE.md`):** nenhum agente inicia `artisan serve` nem `queue:work`; ao parar, nada do repositório fica rodando (`.claude/hooks/nada-rodando.sh`). O preview esbarra nessa regra e precisa de uma exceção escrita (§5, pergunta 3).

## 2. As opções

### A. Preview dentro da plataforma, num caminho (recomendada)

O Jean abre `http://127.0.0.1:47840/preview/<atividade>/` pelo **mesmo túnel de sempre**. A plataforma faz proxy:
- `/preview/<atividade>/api/` vai para o contêiner da Api do preview (porta local livre);
- o resto de `/preview/<atividade>/` vai para o Web buildado com `VITE_BASE=/preview/<atividade>/` e `VITE_API_URL=/preview/<atividade>/api/v1`.

Como tudo fica na mesma origem, não há CORS nem porta nova no túnel. O link entra no cartão do pedido de ok do merge, ao lado do roteiro.

- **O que sobe:**
  - um contêiner da Api (demo, SQLite), com cerca de 200–300 MB de RAM e 4 workers do `artisan serve`;
  - o build estático do Web (cerca de 10 MB), servido pela própria plataforma ou por um `vite preview`.
- **Banco:** só o SQLite do `DemoSeeder`, dentro do contêiner. Nada de MySQL nem MariaDB, nada do banco do cliente, nada da VPN.
- **Derruba:** no merge, na devolução do gate (a atividade volta a executar), no cancelamento ou ao fim de 24 h, o que vier primeiro. Ao subir, a ponte varre os órfãos (contêineres `mikoshi-preview-*` sem atividade viva).
- **Custo:** de 1 a 3 minutos para subir (com o `vendor` em cache, menos de 1). Uns 300 MB de disco por preview (worktree do Web + cópia da Api com `vendor`). Nenhum token de modelo: é a ponte que sobe, não uma sessão.
- **Limite:** um preview de pé por projeto. Um segundo derruba o primeiro, porque 2 CPUs não aguentam dois `artisan serve` com uma atividade executando ao lado.

### B. Portas próprias no túnel

O preview roda em portas fixas (por exemplo, Web em 47850 e Api em 47851) e o Jean acrescenta `-L 47850:… -L 47851:…` ao túnel.

- **A favor:** reaproveita a `servirAtual` da conferência quase sem mudança e não mexe na plataforma.
- **Contra:**
  - o túnel muda;
  - só cabe um preview por vez em cada porta;
  - o Web vai para outra origem, com CORS;
  - o link não abre direto do cartão se o túnel não tiver as portas.

### C. Subdomínio público no Caddy (descartada por ora)

Precisaria de domínio, DNS, liberar 80/443 para a Mikoshi no `ufw` e mexer no Caddy do Campo, que é de outro projeto. Também exporia a demonstração na internet, sem a proteção do túnel. Só faz sentido quando o Caddy da Mikoshi for ligado (memória de 2026-09-16).

## 3. O desenho recomendado (opção A)

**O projeto declara como sobe o preview.** No `ambientes.json` do projeto (a `environment/` local, fora do git) entra:

```json
"preview": { "repositorio": "Ctrle7Web", "comando": "node testes/visual/preview.js" }
```

**O contrato do comando, igual para qualquer projeto:**
- recebe por variável de ambiente:
  - `PREVIEW_BASE` (`/preview/<atividade>/`);
  - as branches de cada repositório (`PREVIEW_BRANCH_<REPO>`);
  - uma porta livre por rota;
- imprime **uma** linha `MIKOSHI-PREVIEW {json}` (o resto da saída é log) e fica de pé até receber SIGTERM, quando derruba o que subiu. Também se derruba sozinho no `PREVIEW_TTL_MIN`, mesmo se a ponte morrer. O JSON diz as rotas, por exemplo: `{"rotas":[{"prefixo":"api/","porta":51234},{"prefixo":"","pasta":"/tmp/…/.dist-visual"}],"entrada":"entrar?cliente=demo&codigo=demo:<login>"}`.
- a plataforma tira o `PREVIEW_BASE` da frente do caminho e escolhe a rota pelo prefixo mais longo. Rota com `porta` vira proxy, mandando o `X-Forwarded-Host`. Rota com `pasta` serve arquivo, com volta ao `index.html` (o router do Web é history).

**O que a fase 1 mostrou (2026-10-19):**
- Prova com as branches da terceira rodada: a entrada já abre logada, a rota fica em `/preview/<id>/inicio`, as chamadas passam por `/preview/<id>/api/v1/…` e o bloco Sobre da branch aparece. Subir levou cerca de 2 min, com `composer install` sem cache (era uma worktree nova). No SIGTERM não sobrou contêiner, pasta nem worktree.
- **Limite conhecido:** a Api não confia em `X-Forwarded-Prefix`. A URL que ela mesma monta dentro de uma requisição, como o download de anexo, sai sem o `/preview/<id>/`. Se um roteiro precisar disso, a correção é na Api, ligando o cabeçalho de prefixo quando `TRUSTED_PROXIES` estiver definido.
- **Achado de passagem:** a conferência visual publicava o contêiner da Api com `-p <porta>:8000`, isto é, em 0.0.0.0. O Docker passa por cima do `ufw`, e a demonstração ficava aberta na internet enquanto a conferência rodava. A lib agora prende a porta em `127.0.0.1`, o que vale para a conferência e para o preview.

**O fluxo na Arquiteta:**
1. Review final aprovado.
2. `concluir_atividade` com o `roteiro_teste`.
3. **A ponte sobe o preview** (não a sessão: o envelope e a regra do Api ficam intactos) e grava `preview.json` na pasta da atividade, com processo, contêiner, rotas e quando subiu.
4. O pedido de ok do merge ganha **"Abrir o preview"** acima do roteiro.
5. O Jean testa e responde o gate:
   - ok → merge e derruba;
   - devolve com texto → derruba, e a Arquiteta corrige e sobe de novo no próximo fim.

Se o preview não subir, o cartão diz o motivo em uma linha e segue sem ele. Nunca trava o merge.

**Na plataforma:**
- uma rota `/preview/<atividade>/…` em `servidor/http.ts`: proxy por prefixo para as portas do `preview.json` e arquivo estático para a `pasta`;
- só para atividade viva, com o mesmo `checar` de sessão das outras rotas;
- o botão no cartão;
- um "Derrubar preview" na página da atividade.

## 4. Fases

1. **REIN — o comando de preview no Ctrle7Web** (`testes/visual/preview.js`, reaproveitando `lib/api.js` e `lib/web.js`):
   - a Api sai da branch pedida (hoje a `subirApi` usa o `HEAD` do `../Ctrle7Api`), e não do working tree;
   - o Web é buildado com `VITE_BASE` e a `VITE_API_URL` relativa;
   - imprime o contrato e derruba no SIGTERM.

   Teste: subir com a branch `feature/versao-no-sobre`, abrir pelo túnel e derrubar, sem sobrar contêiner nem pasta.
2. **Ponte — subir, registrar e derrubar:**
   - `preview.json` na pasta da atividade;
   - os gatilhos de derrubar (merge, devolução, cancelamento, 24 h, órfãos);
   - o link no texto do gate-merge.

   Testes no `testar-multi-repo.mjs` com um comando de preview falso.
3. **Plataforma:** a rota de proxy, o botão no cartão e "Derrubar preview". Teste na própria suíte da `mikoshi-web`.
4. **Prova:** refazer o fim de uma atividade real do REIN. A Arquiteta sobe o preview, o Jean segue o roteiro pelo link e responde o gate.

**O que a fase 2 entregou (2026-10-19), em `src/main/preview.ts`:**
- O projeto liga o preview com `<.IA>/environment/preview.json` (`{ "repositorio", "comando", "ttlMin"? }`). Sem esse arquivo, nada muda.
- `mergeComOkDoJean`:
  - antes de perguntar, varre os previews das outras atividades do projeto (um por projeto) e sobe o desta. A linha **Preview:** vai no cartão, antes do roteiro: o link, ou "não subiu — motivo + fim do log";
  - num `finally`, derruba o preview assim que o gate é respondido, com merge ou com devolução.
- `criarFerramentasArquiteta` varre os órfãos quando a sessão sobe.
- No Linux o comando roda num grupo de processos próprio e o SIGTERM vai ao grupo. Sem saída em 90 s, SIGKILL, anotado no `preview.log`.
- Provado na VPS com o comando real: subiu em 19 s com o `vendor` em cache, caiu em 2 s e não sobrou nada.
- Falta configurar o `preview.json` do REIN, de propósito: sem a rota da fase 3, o link daria 404. Ele entra na prova (fase 4), com `npm run preview:atividade`, depois que a `feature/preview-da-atividade` do Ctrle7Web chegar à homolog.

**O que a fase 3 entregou (2026-10-19), em `mikoshi-web` `23b5176`:**
- A rota `/preview/<slug>/…` lê o `preview.json` da atividade e só serve se o processo estiver vivo; sem isso, 404. Ela:
  - tira o caminho da frente;
  - faz proxy das rotas com `porta`, mandando o `X-Forwarded-Host`;
  - serve as rotas com `pasta`, com volta ao `index.html` e travada dentro do build.
- Sem a chave, como as outras leituras: a proteção é o túnel. O `POST /api/atividades/<slug>/preview/derrubar` pede a chave.
- O cartão do merge ganha **Abrir o preview** (link relativo, numa aba nova) e **Derrubar preview**.
- De passagem: o cartão só mostrava o que vinha depois da lista quando havia "Fica de fora", então o roteiro sumia.
- Provado de ponta a ponta na VPS: preview de verdade, plataforma real, túnel do PC. Entrou logado, a Api passou pelo caminho, `/configuracoes` abriu direto e o bloco Sobre da branch apareceu. Derrubado, não sobrou nada.

**Ligado no REIN (2026-10-19):**
- O comando entrou na homolog do Ctrle7Web: `da7be17`, e por cima as skills, `4445626`.
- `~/projetos/rein/docs/.IA/environment/preview.json` = `{"repositorio": "Ctrle7Web", "comando": "npm run --silent preview:atividade"}`.
- Conferido pela ponte, com a config e o comando da homolog: subiu em 33 s e caiu sem sobras.
- A prova de verdade é a próxima atividade do REIN que chegar ao ok do merge. A branch dela nasce da homolog e já traz o comando.

Implantação como sempre: backup, cópia e md5 da ponte; `scripts/implantar.sh` da plataforma; commit do comando na homolog do Ctrle7Web.

## 5. Perguntas que só o Jean responde

1. **Dados:** a demonstração (`DemoSeeder`, SQLite) basta para os roteiros? Recomendo que sim. Testar com dado real do ERP exigiria a VPN e o banco só leitura, e fica para depois.
2. **Quando sobe:** automático no fim do review final (recomendado) ou só quando você pedir no cartão?
3. **A regra do `artisan serve` no Ctrle7Api:** posso abrir uma exceção? O preview roda pela ponte, em contêiner descartável, e é derrubado no fim. Se sim, isso vira um pedido de documentação para a Arquiteta registrar como ADR e ajustar o `CLAUDE.md` e o hook `nada-rodando.sh`.
4. **Mobile:** fica fora por ora? O app é Expo, e o preview dele (Expo web ou Expo Go) é outra conversa.
5. **Tempo de pé:** até o merge ou a devolução, com teto de 24 h. Serve?
