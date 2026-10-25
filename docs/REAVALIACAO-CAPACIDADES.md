# Reavaliação das capacidades da Mikoshi (semana de 18 a 24/10/2026)

> Feita em 25/10 a pedido do Jean: em quais momentos a Arquiteta (ou o executor, ou o revisor) precisou fazer ou saber
> algo e não conseguiu, por falta de ferramenta, acesso, ambiente ou permissão. Base: as 66 atividades da REIN da
> semana (43 concluídas, 15 canceladas, 8 registradas; cerca de US$ 830), lidas por quatro subagentes nas pastas de
> atividade da VPS, mais o que acompanhei ao vivo. O que já foi resolvido em 24/10 (blocos 0, 3, 6 e 7 do
> [checklist](CHECKLIST-MELHORIAS.md)) não entra como gap, a não ser que ainda falte parte.

## Resumo

Quase tudo o que o Jean fez à mão na semana cai em quatro faltas:

1. **Provar na tela e ponta a ponta.** A Mikoshi não dirige navegador nem tem login de teste: toda prova de interface
   (entrada pelo Ctrl-e, buscas na Nova OS, seleção de cliente, bloco Sobre, site publicado) foi feita pelo Jean ou
   ficou sem prova.
2. **Rodar o sistema inteiro.** Não há o Ctrl-e legado rodando para teste, e o preview da atividade só sobe no fim.
   Por isso a mudança de contrato da equipe do Ctrl-e e o Web dependendo da lista só apareceram depois do merge.
3. **Tocar os servidores além da leitura.** Sem `sudo` restrito (reload, nginx, `.env`, permissões) e sem acesso ao
   c5, o Jean rodou cerca de 25 comandos e copiou logs à mão; uma resposta esperou 4,5 h.
4. **Revisar executando.** O revisor só lê: cerca de 200 recusas de comando e muitos "não consegui verificar" /
   "relatado, não medido".

## As capacidades, por impacto

| # | Capacidade | Vezes que fez falta | Como foi contornada | Estado |
|---|---|---|---|---|
| 1 | Testar a interface no navegador (dirigir o preview e a homologação, com login de teste) | ~12 momentos em 10 atividades | O Jean testou (entrada em 9 passos, buscas 2×, seleção) ou ficou sem prova (4 de 4 atividades de UI sem conferência visual final) | Não existe |
| 2 | Sistema inteiro rodando para teste: Web + Api da branch durante as fases, e um Ctrl-e legado de prova | ~8 | `Http::fake`, dublês, "provado por composição"; a quebra de contrato do legado passou | Preview só no fim; legado em "Depois" |
| 3 | Revisor (e Arquiteta) executando: rodar o teste declarado, leitura composta, conferir o ambiente | ~200 recusas em todas as revisões | "Não consegui verificar"; a Arquiteta cita o executor | Não existe |
| 4 | Acesso de leitura ao c5 (log da `api/v1`, git do `teste05`, HTTP) | 4 momentos; 4,5 h de espera numa vez | O Jean copiou e colou | Bloco 8, aberto |
| 5 | Comandos privilegiados restritos no servidor do C7 (reload do FPM, uma chave do `.env`, nginx a partir do fonte, `chmod`/`chown` no grupo, leitura de firewall e `nginx -T`) | ~10 operações, ~25 comandos do Jean | O Jean rodou à mão; 1 caso ficou adiado | "Depois" cobre só o reload |
| 6 | Ambiente de teste fiel: `.env.testing` sem segredo, contêineres órfãos limpos, Mobile com Node 24 e fuso, saída de teste guardada em arquivo | ~12 | Suíte "verde" com 1.240 avisos; fase de Haiku que não rodou teste; o Jean removeu contêiner | Imagem já garantida; o resto não |
| 7 | Descoberta entre repositórios: quem consome um campo (Web, Mobile), leitura cruzada pelo revisor, contrato do legado | 3 momentos que geraram 2 bloqueios e uma cadeia de 7 atividades | Achado no review final, atividade nova | Não existe |
| 8 | Leitura sem falso positivo: `id`, `groups`, `umask`, `md5sum`, `php -l`, `git grep`/`ls-tree`/`tag`, `find \| xargs`, `npm run … --prefix`, metadados do `.env`, config por chave, git de leitura no Ctrle, guarda de ADR que separa arquivo versionado de arquivo novo | ~60 recusas | Contornos caros; o Jean corrigiu o envelope 4× no meio das atividades | Parte feita em 22 e 24/10 |
| 9 | Publicação e merge numa aprovação só: plano de comandos com um ok, troca atômica do site, conferência depois do deploy; merge no Ctrle e prova no c5 | ~8 cartões por publicação; 3 merges do Ctrle à mão | O Jean clicou cartão por cartão e mergeou na VPS | Não existe |
| 10 | Métricas confiáveis e parada no plano estourado: o custo de condução parece se acumular entre atividades da mesma sessão; o checkpoint de replanejamento só alerta (na de US$ 107 a Arquiteta se autoaprovou 8×) | — | — | Não existe |
| 11 | Correções de fluxo: reabrir fase concluída, emendar commit, simular a guarda de escrita sem executar | ~4 | Fase nova; commit com mensagem errada ficou | Não existe |
| 12 | Banco: SQL Server, túnel SSH, dois bancos | 2 (latente) | — | "Depois" |

## Detalhe e evidência

### 1. Testar a interface no navegador
- **Prova da entrada pelo Ctrl-e (21/10):** os 9 passos (handoff, F5, menu, quadro do legado, Sair) foram feitos pelo
  Jean; o revisor chamou a evidência de fraca.
- **Prova da busca (23 e 24/10):** as três buscas, a repetição com 10 s, a seleção com endereço e o acento foram do
  Jean.
- **Guarda da seleção de cliente (24/10):** quatro rodadas de review só lendo código, porque nada dirige a tela; o Web
  já tem Playwright e um preview com `DemoSeeder`.
- **Bloco Sobre e página de configurações (18 e 19/10):** a conferência visual não rodou ou rodou contra o HEAD, sem
  o diff da atividade.
- **Site publicado (21/10 e 24/10):** ninguém abriu o site depois da troca.
- **Caminho:** a VPS já tem a "cabine" (Chromium num desktop virtual) e o Web tem Playwright. Falta uma ferramenta da
  Arquiteta e do revisor para dirigir o preview e a homologação, e um login de teste da homologação guardado em
  `~/acessos` (usado pela ferramenta, nunca exposto ao modelo).

### 2. O sistema inteiro rodando
- **Ctrl-e legado:** a VPS tem PHP 8.3 sem `pdo_mysql`; a rota do Ctrle só foi provada em harness, e a troca de
  `echo + exit` por `return` da equipe do Ctrl-e só apareceu no log do c5.
- **Web + Api da mesma atividade:** a conferência visual sobe a Api do HEAD; o preview junta as branches, mas só no
  fim, depois do ok.
- **Caminho:** preview por fase sobre a árvore de trabalho; um contêiner do Ctrl-e de prova (PHP da versão do legado,
  com `pdo_mysql`) apontando para a base `teste05` em leitura, ou para um dump.

### 3. Revisor que executa
- Cerca de 200 recusas nas 10 revisões de 18 a 20/10: `npm test`, `php artisan test`, `docker run`, `find | xargs`,
  laços.
- Na publicação de 24/10, seis critérios ficaram "relatado, não medido".
- **Caminho:** o revisor roda o comando de teste declarado e comandos de leitura compostos (sem escrita), e consulta o
  ambiente em leitura.

### 4. Acesso ao c5
- O log da `api/v1` tinha a causa do `LEGADO` em uma linha e levou 4,5 h para chegar, copiado pelo Jean.
- **Bloqueio:** o perfil ReinVPN aceita uma conexão por vez (a da VPS derruba a do Jean), e o `vpn-rein` manual
  derrubou a rede da VPS em 23/10.
- **Decisão do Jean:** pedir à Rein um segundo acesso de VPN para a VPS, ou um usuário SSH só de leitura no c5
  alcançável sem VPN, ou a VPS usar a VPN só sob demanda avisando antes de derrubar a dele.

### 5. Comandos privilegiados restritos
- Reload do PHP-FPM (vários), `GIT_COMMIT_SHA` e `CTRLE_TIMEOUT_BUSCA` no `.env`, nginx (`cp`, `nginx -t`, reload),
  `chmod g+s` nas pastas do `www-data`, `ufw status` e `nginx -T`.
- **Caminho:** um `sudoers` restrito no servidor do C7 para o `atualizador`, com os comandos exatos, e ações nomeadas
  na Mikoshi ("recarregar o PHP", "gravar uma chave do `.env` sem lê-lo", "publicar o nginx do fonte versionado").
  Depende da infra da Rein.

### 6. Ambiente de teste fiel
- **`.env` ausente:** a suíte da Api "passa" com 1.240 avisos; numa atividade o Jean aceitou sem rodar a suíte.
- **Contêiner órfão:** em 13 de 34 reviews a revisora não pôde removê-lo; o Jean rodou `docker rm` depois de 1 h.
- **Mobile:** a VPS tem Node 22 contra 24, fuso UTC, jest que trava; emulador não existe.
- **Fase de Haiku sem rodar teste:** gerou três fases de correção.
- **Saída de teste perdida:** o review final rodou a suíte três vezes porque a saída sumia com o contêiner.

### 7. Descoberta entre repositórios
- `id = codcadgeral` na busca leve: o discovery olhou só a Api, e o `CLAUDE.md` dela manda listar os consumidores.
- O Web usava endereço e vendedor da lista: achado só pelo review seguinte.
- **Caminho:** no discovery de mudança de contrato (rota, campo, retorno), a plataforma exige a lista de consumidores
  nos outros repositórios do projeto antes da SPEC; o revisor lê os repositórios vizinhos.

### 8. Leitura sem falso positivo
- Ainda recusados: `id`, `groups`, `umask`, `md5sum`, `php -l` (fora da regra de 22/10), `git grep`, `git ls-tree`,
  `git tag --list`, `find | xargs`, `npm run … --prefix`, `stat .env` (só metadados), `config:show` de chave segura
  (`ctrle.url`), e `git ls-tree`/`branch --contains` no Ctrle somente leitura.
- **Guarda de ADR:** cerca de 40 recusas em migração de documentos; o Jean corrigiu o envelope quatro vezes no meio.

### 9. Publicação e merge numa aprovação só
- Cada comando de escrita é um cartão: a publicação de 24/10 teve oito.
- O merge no Ctrle (Azure DevOps, direto na `6.6.0.1`) foi feito pelo Jean na VPS três vezes, e ninguém provou o
  deploy no c5.
- **Caminho:** um plano de comandos validado com um ok só; e, se o Jean quiser, a Mikoshi fazer o merge direto no
  Ctrle com o ok dele (hoje o `pre-push` e o envelope barram de propósito).

### 10. Métricas e parada no plano estourado
- O custo de "condução" sobe em sequência pela cadeia de 24/10 (4,6 → 7,1 → 10,1 → 13,2 → 16,6 → 17,7) sem relação com
  o trabalho de cada atividade: parece contar a sessão inteira (a semana pode estar superestimada).
- Na atividade de US$ 107, o checkpoint de replanejamento apareceu 8× e a própria Arquiteta respondeu "o objetivo
  ainda se sustenta"; só o Jean parou, às 01:08.
- O contador do review final às vezes mostra 0 bloqueios quando a Arquiteta levou dois ao Jean (baixa confiança).

## Ordem recomendada

1. **Revisor que executa (3) e leituras sem falso positivo (8).** Só código da Mikoshi, sem depender de ninguém, e
   reduz muito o "não consegui verificar".
2. **Ambiente de teste fiel (6) e métricas (10).** Também só código e configuração da VPS.
3. **Navegador e login de teste (1), com o preview por fase (parte do 2).** O maior ganho; usa a cabine da VPS e o
   Playwright do Web.
4. **Descoberta entre repositórios (7).**
5. **Publicação com um ok (9) e correções de fluxo (11).**
6. **O que depende de outras pessoas:** acesso ao c5 (4), `sudo` restrito (5), Ctrl-e legado de prova (parte do 2) e
   banco (12). Precisam de decisão do Jean e, em parte, da infra da Rein.
