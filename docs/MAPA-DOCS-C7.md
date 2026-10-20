# Mapa de destino da documentação do C7 (fase 1 do PLANO-DOCS-C7)

> Status: aceito pelo Jean em 2026-10-19, com todas as recomendações do §10. A pergunta 15 (aprovação por bloco
> pelo Rogério ou pela Jeni) não tinha recomendação e fica para antes da fase 4. Nada foi escrito nos repositórios
> do C7 nem nas raízes do REIN.
> Feito em 2026-10-19 por quatro leituras só de leitura (subagentes Sonnet, um por repositório e um para a raiz), em
> `origin/homolog` dos três repositórios na VPS e na raiz do REIN (VPS canônica, Linux para comparar). Esta página
> consolida as quatro; o detalhe linha a linha (cada documento, seção, item de armadilha e ADR, com o destino e o
> motivo) está nos anexos, que são a lista de trabalho das fases 2 a 7:
> [Ctrle7Api](mapa-docs-c7/Ctrle7Api.md) · [Ctrle7Web](mapa-docs-c7/Ctrle7Web.md) ·
> [Ctrle7Mobile](mapa-docs-c7/Ctrle7Mobile.md) · [raiz](mapa-docs-c7/raiz.md).

## 1. Em números

| | Linhas classificadas | Vão para a base da verdade | Ficam na `.IA` | Histórico (ADR superada, fica) | Saem |
|---|---:|---:|---:|---:|---:|
| **Ctrle7Api** (46 ADRs, não 48) | 237 | ~100 (20 ADRs) | ~37 (10 ADRs) | 6 ADRs | 63 (10 ADRs) |
| **Ctrle7Web** (36 ADRs, não 37) | 132 | 33 (11 ADRs) | 47 (13 ADRs) | 7 ADRs | 22 (5 ADRs) |
| **Ctrle7Mobile** (46 ADRs) | 124 | 42 (17 ADRs) | 46 (19 ADRs) | 6 ADRs | 23 (3 ADRs) |
| **Raiz do REIN** (27 ADRs, não 25) | 89 | 36 (6 ADRs) | 14 (para a `.IA` do Api) | 1 ADR | 31 (19 ADRs) |

O que isso diz:
- **Quase nada da raiz é "da raiz".** O `REGRAS-NEGOCIO` dela é arquitetura, integração e infra, e as armadilhas são
  do Api. Dos 27 ADRs, 19 saem inteiros (são de método, do layout do Linux ou do protótipo). O `CLAUDE.md` dela já
  segue o molde e só precisa de poda.
- **Os quatro `REGRAS-NEGOCIO` saem das `.IA`.** O que é regra de produto vai para `produto/`. O que é peculiaridade de
  implementação vira armadilha, e o catálogo de exceções e testes sai (o código e os testes já dizem).
- **As `ARMADILHAS` quase não mudam.** Ficam 22 dos 25 itens no Api, 25 de 27 no Web e 24 de 25 no Mobile.
- **A VPS está certa nas 8 ADRs da raiz que divergem do Linux.** A diferença é só a linha `Status:` que a VPS
  acrescentou; nenhuma divergência é de conteúdo.

## 2. A base da verdade: `Ctrle7Api/docs/`

A árvore final e de onde vem cada arquivo. "Destilar" quer dizer reescrever curto a partir das fontes, sem gerar nada
do zero. O que não se confirmar no código de hoje não entra.

```
docs/
  README.md                       índice novo (cada documento, para que serve, Status)
  glossario.md                    GLOSSARIO da raiz + glossários dos REGRAS-NEGOCIO (Api, Web, Mobile)
  produto/
    os-e-projeto.md               REGRAS Api + decisoes/produto.md + regras do Web (1, 2, 6) + raiz (os-campo, faturamento)
    atividade-e-agenda.md         REGRAS Api + Web + Mobile (1 regra)
    execucao-no-campo.md          REGRAS Mobile (9 blocos) + Web (4, 6a–6c) + ADRs de formulário, fotos, assinatura, impedimento
    cobranca-e-pix.md             REGRAS Api + Mobile (3) + Web (cancelar cobrança) + ADRs de PIX
    tecnico.md                    REGRAS Api + Mobile (1) + ADR técnico habilitado no tipo
    sessao-e-acesso.md            autenticacao-e-autorizacao.md (só o que vale hoje) + Mobile (1) + Web (14)
    balcao-e-situacoes.md         decisoes/situacoes-balcao.md + regras de situação (novo: nenhum domínio sugerido servia)
    relatorios-e-link-publico.md  produto.md (painel, link público) + Web (5, 17) (novo, pelo mesmo motivo)
  arquitetura/
    visao-geral.md                as três peças, premissas, repositórios (README do Api + raiz)
    contrato-da-api.md            envelope e paginação, recusa 422, "a guarda é o servidor", fechada por padrão, limites;
                                  resumo de 5 linhas das ADRs longas (política de saída, menu, anexo) com o ponteiro
    padroes-comuns.md             hora de parede da loja, status só por caso de uso, prefixos os3_/c7_, nome "Ctrl-e 7"
  integracoes/                    (hoje integracao/; no formato fixo: quem fala, porta, abrir/fechar, formato, erros, segurança, exemplo)
    ctrle-legado-api.md           api-legado.md, só o que a Api chama (sessões, HMAC, envelope, erros, pré-requisitos no Ctrl-e)
    ctrle-legado-dados.md         vinculo-ctrle.md (os3_* ↔ tabelas do ERP) + regra 21 do Web (o que o C7 grava no ERP)
    sessao-handoff.md             autenticacao…§3–4 + SESSAO.md do Linux + Web (casca) + Mobile (login real) + raiz
    metodos-do-ctrle.md           METODOS-CTRLE.md do Linux + raiz (os métodos pedidos à equipe do Ctrl-e)
    core-e-pix.md                 o aviso de pagamento: o contrato desejado, em poucas linhas
  infra/                          (hoje implantacao/)
    ambientes.md                  implantacao/README.md (topologia, rede pelo papel, segurança) + raiz
    publicacao.md                 ordem, variáveis entre as peças, atualizar, voltar atrás, checklist + o guia de instalação da Api (um terço do tamanho)
    versoes-e-branches.md         raiz (versão do C7 = versão do Ctrl-e; a 6.6.0.1 e por que o C7 depende dela; homolog/master)
    nginx/ctrle7.conf             como está
  decisoes/                       só ADRs (os 4 documentos longos de hoje se dividem e saem; ver §3)
```

**Web e Mobile:** o `docs/` fora da `.IA` guarda só o próprio `implantacao/instalacao.md`. O guia perde as seções de
diário e os apontadores mortos, e passa a citar `Ctrle7Api/docs/infra/`.

**O que não vira arquivo:** `anexos.md`. As regras de anexo que existem hoje (OS faturada ou cancelada não recebe nem
perde anexo; limite de 10 MB) cabem em `os-e-projeto`, e a URL assinada é a ADR dela.

## 3. As decisões (`Ctrle7Api/docs/decisoes/`)

**Movidas como estão (cerca de 40).** São as ADRs aceitas de produto, arquitetura, integração e infra; a lista de
cada repositório está nos anexos.
- **Api (18):** as 20 do anexo, menos hora de parede e status-sai-dos-patch, que viram ADR nova.
- **Web (8):** cancelar cobrança, módulo campo, repositório separado, quadro em iframe, sessão na casca, selo
  removido, clipboard, site por versão.
- **Mobile (10):** localização nunca bloqueia, React Native, token no cofre, formulário obrigatório, PIX tipo
  obrigatório, perfil fora da API, PIX valor com milhar, demonstração com sessão, escopo do técnico, login real.
- **Raiz (4):** Allfiscal descontinuado, Core não é sucessor, três repositórios no Azure, branch padrão 6.6.0.

**Repetidas, que viram uma ADR nova cada (4).** As antigas ganham `Status: superada por …` e ficam onde estão, como
histórico (o envelope já permite isso hoje).

| Tema | Onde está hoje | A nova |
|---|---|---|
| Hora de parede da loja | Api, Web, Mobile, `REGRAS` da raiz | uma, de arquitetura |
| `status` fora do `PATCH` | Api, Web, Mobile | uma, já com o nome certo (`missing`); resolve a divergência da §5 |
| Impedida aceita formulário e fotos | Web, Mobile | uma, com a decisão da opção (a) (pergunta 9) |
| `POST` sem resposta reconcilia antes de repetir | Web, Mobile | uma curta (a do Web tem 14 KB, com adendos de código) |

**Novas, escritas a partir das atas (cerca de 12).** Hoje essas decisões só existem nas atas: `integracao.md` (467
linhas), `autenticacao…` (371 linhas) e na raiz.
- **Do Api:**
  - o C7 nunca escreve em tabela do legado (API única);
  - adiantamento fica no legado, só o PIX entra no C7;
  - módulo V3 por flag do suporte;
  - o C7 emite a própria sessão e o token do legado fica cifrado;
  - as oito chaves de permissão `os3_*` (aprovada; a implementação é backlog);
  - revogação de sessão avisada pelo legado (suspensa);
  - endereço único no cdn, uma pasta por versão;
  - modelo-alvo multi-cliente (`Status: proposta`).
- **Da raiz:**
  - o C7 consome os métodos da equipe do Ctrl-e (hoje D23, com nome de pessoa no título);
  - sessão e métodos do Ctrl-e para o C7, com o MOV 4 fixo (hoje D24, metade de produto);
  - a branch 6.6.0.1 (falta hoje).
- **Fica de fora:** "o tipo de OS parametriza os movimentos" (`integracao.md` §1), que a decisão de 16/10 do MOV 4
  contradiz (pergunta 6).

**Ficam na `.IA` de cada repositório:** só as de desenvolvimento.
- **Api (10):** camadas A1–A10, padronização, permissão por camada, fronteira da garantia, pacotes, Sanctum, tabelas
  podadas, ddev…
- **Web (13):** padrões de front, contraste, doca, retry, store, confirmação, visual…
- **Mobile (19):** stack, Expo, cofre, abas, anexos, assinatura, filtros, estilo, NativeWind…
- **Em cada um:** `duas-bases-e-docs-protegidos` (é o hook de cada repositório). `review-proporcional` e
  `armadilhas-viram-criterios` ficam como histórico.
- **Da raiz, vai para a `.IA` do Api:** a D17 (garantia por máquina).

**Saem (a tag guarda):** 10 do Api, 5 do Web, 3 do Mobile (ou 2: ver pergunta 13) e 19 da raiz (14 de método, 5 de
layout, protótipo e estado).

**Os 4 documentos longos de `Ctrle7Api/docs/decisoes/` se dividem e saem:**
- `produto.md` → `produto/`;
- `integracao.md` → ADRs novas + `integracoes/`;
- `autenticacao-e-autorizacao.md` → `sessao-e-acesso`, `sessao-handoff` e ADRs;
- `situacoes-balcao.md` → `balcao-e-situacoes`.

## 4. A base de conhecimento de cada repositório e a raiz

| | `.IA/README.md` | `ARMADILHAS.md` | `.IA/decisoes/` | `CLAUDE.md` | `README.md` (pessoas) |
|---|---|---|---|---|---|
| **Api** | reescrito curto | 22 dos 25 itens, mais 6 novos e os 13 da raiz que são do Api (VPN, deploy, opcache, `config()->set`, `vendor` em worktree, 5 do legado) | 10 + 6 históricas + D17 | 89 linhas; encurtar "Escrever código" (12 → 2 linhas, aponta a skill) e o bloco "Onde está o conhecimento" | 288 linhas → enxuto, apontando para `docs/` |
| **Web** | fica (tira 1 seção) | 25 de 27, mais as regras 15 e 16 (de tela) | 13 + 7 históricas | 93 linhas, só os apontadores | 199 → enxuto; tira os 7 trechos que citam arquivos que não existem mais |
| **Mobile** | fica | 24 de 25 (3 encurtados, porque lint ou teste já garantem), mais 3 das regras e 5 que vão para o Api | 19 + 6 históricas | 116 linhas (perto do teto de 120): só os apontadores | 174 → enxuto; tira o cabeçalho "Última revisão" |

**A raiz do REIN** (VPS e Linux iguais no fim):
- **O `CLAUDE.md`** pelo molde de projeto, de 55 para cerca de 40 a 45 linhas:
  - o `Ctrle7Api` marcado como repositório-dono;
  - "Como se ligam" apontando para `arquitetura/` e `integracoes/`;
  - "Vale para todos" com VPN, banco só leitura, arquivos protegidos e "nunca em arquivo versionado".
  - **Sai do `CLAUDE.md`:** o parágrafo das duas bases (é método, e vive na skill), o "nada rodando" (é hook em cada
    repositório) e o UTC da VPS (vai para o `environment/` dela).
- **A `docs/.IA/` da raiz** esvazia. Ficam só `environment/` e `state/` (locais, a Mikoshi usa).
- **O que é de cada máquina** (identidade git, dumps, `definitions.php`) vai para o `environment/` dela.

## 5. Divergências achadas (documento × código, ou entre repositórios)

| O quê | Onde | Proposta |
|---|---|---|
| ADR diz `prohibited`, o código usa `missing` | Api `status-sai-dos-patch` | a ADR nova do tema (§3) já nasce certa; a antiga fica superada |
| ADR cita `RegistrarEventoAtividade::TRANSICOES`, hoje `EstadoAtividade::origensDoEvento` | Api `evento-e-resposta-recusados-em-encerrada` | move intacta; a regra viva vai em `produto/os-e-projeto` (pergunta 3) |
| `0` como resposta numérica: o Mobile trata como respondido, o Web como vazio | regra 4 do Web × Mobile | uma regra só para o C7 (pergunta 10) |
| ADR da impedida ainda diz "pendente: confirmar a opção (a)" | Web, Mobile | o ok agora; o caso aberto (o impedimento que fecha a própria OS) vai para o backlog (pergunta 9) |
| ADR de branch diz `6.6.0`; o resto da documentação fala da `6.6.0.1` | raiz D21 | ADR nova da `6.6.0.1` (§3) |
| MOV 4 fixo (16/10) × "cada tipo de OS parametriza" (`integracao.md` §1) | raiz D24 × Api | vale a de 16/10 (pergunta 6) |
| A frase "APK da homolog em demonstração" × ADRs do Mobile de 03/10 ("login real ligado") | raiz R13b | não migrar a frase sem a sua confirmação |
| Documentos que descrevem o que não existe (matriz rota × permissão, Policies, loja por usuário, `X-Cliente`, `sessao:revogar`, modelo central) | Api `autenticacao…`, `integracao.md`, `api-legado.md` §6.3–8, `implantacao/README` §12 | viram backlog antes de o texto sair (§7) |
| ADRs e documentos movidos com a citação desatualizada ou que citam arquivo inexistente | `integracao.md:442-467` cita o `ANDAMENTO` do Mobile; Web cita `ARQUITETURA.md` | resolve-se na fase de código (§6) |

## 6. Referências que quebram

Mover documento quebra caminho citado fora de `docs/`, e uma fase de documentação só escreve em `docs/`.
- **Api:**
  - 8 arquivos citam `ANDAMENTO.md` e 5 citam `PADROES.md`, que já não existem;
  - cerca de 30 arquivos de `app/`, `tests/`, `config/` e `database/` citam ADRs pelo caminho (17 só pela política
    de saída);
  - as skills `dev-`/`code-review-` citam `REGRAS-NEGOCIO` e `docs/decisoes/` em cerca de 20 linhas.
- **Web:**
  - 17 arquivos citam "regra N";
  - cerca de 31 citam ADRs que mudam de repositório;
  - cerca de 170 citam o que já não existe (`atividades/`, `PADROES`, `DESIGN`…).
- **Mobile:**
  - "regra N" aparece 74 vezes em 40 arquivos, e "armadilha nº N" 165 vezes (essa continua válida, porque o
    `ARMADILHAS` fica e mantém a numeração);
  - 6 arquivos citam o caminho completo do `REGRAS-NEGOCIO`;
  - o `instalacao.md` cita caminhos do Api (cerca de 8).
- **Entre repositórios:** o Web cita ADRs do Mobile, e as skills do Api citam ADRs da raiz pelo nome.

**Proposta:** toda atividade de migração leva, além da fase de documentação, **uma fase de implementação com review**
que só troca comentários e citações (código, skills, `README`, `.env.example`), no mesmo merge. As referências já
mortas de hoje entram na fase 6 de cada repositório. A fase 8 confere que não sobrou nenhuma.

## 7. Pendências que saem dos documentos (vão para o backlog do REIN antes de o texto sair)

O padrão não deixa a base carregar "ainda não implementado". Este é o registro, para nada se perder:

**Api: autorização e sessão**
- **Matriz rota × permissão e as Policies** (`autenticacao…` §5.3). É o insumo da atividade futura de permissões.
- Loja por usuário, `X-Cliente`, `sessao:revogar`.
- Modelo central multi-cliente e equipamento do cliente.

**Api: integração com o legado e PIX**
- PIX real e pendência via API do legado.
- A Api não barra a segunda cobrança pendente nem confere o status da OS ao confirmar.
- Integração de faturar e arquivar com o Ctrl-e.
- Prestação de contas das peças da OS: a OS gera N movimentos e só arquiva quando as quantidades fecham (raiz D18).
  Hoje está só no protótipo.

**Web**
- Sem autorização por perfil nem escopo por loja.
- O 403 só existe no detalhe da OS.
- Licença do provedor de tiles do mapa.
- Cliente no caminho e URL da API em tempo de execução (multicliente).
- Cabeçalhos de segurança do nginx.
- Carimbos antigos gravados em UTC real.

**Mobile**
- O caso do impedimento que fecha a própria OS.
- Ícone do app e assinatura de release.
- APK da homolog apontando para o cdn com login real.
- O `jest --ci` que não sai.
- Filtro de status no servidor.
- `predictive back` no `targetSdk 36`.
- Teste no aparelho das perguntas `data` e `multipla_escolha`.

**Raiz (Linux)**
- Os riscos R1–R29 do Core e do Ctrl-e e o `PERGUNTAS-GESTOR.md`, que nunca foi enviado. São achados para a gestão
  da Rein, não documentação do C7.

## 8. O envelope barra a migração como está planejada

O plano diz "ADR movida com `git mv`, conteúdo intacto", mas o envelope da Mikoshi (`avaliarADRImutavel`) só deixa
uma ADR existente mudar acrescentando `Status: superada…`. Ele recusa três coisas:
- **mover ou apagar** a ADR (`git mv`, `git rm`, `rm`);
- **acrescentar `Status: aceita`** às 105 ADRs que não têm a linha (Api 38, Web 27, Mobile 40);
- **tirar o cabeçalho** `> Última revisão … contra o commit`, que o padrão proíbe.

Copiar para o Api (arquivo novo) passa. O problema é a ADR original.

**Proposta (fase 1b, minha, no código da Mikoshi, com teste, antes da fase 2).** Numa fase `documentacao: true`, o
envelope passa a aceitar três coisas, e só elas:
1. **mover ou apagar uma ADR,** desde que exista, na base da verdade, um arquivo com o mesmo corpo (assim "mover" não
   vira "reescrever");
2. **acrescentar `Status: aceita`** a uma ADR que não tinha nenhuma linha `Status:`;
3. **tratar a linha `> Última revisão …` como cabeçalho** (pode sair) e não como corpo.

O resto continua igual: o corpo não muda.

A alternativa sem código seria deixar cada original no lugar com `Status: superada por Ctrle7Api/docs/decisoes/…`.
O envelope já aceita isso, mas as `.IA` ficariam com cerca de 40 cópias mortas, e a fase 8 teria de aprender a
ignorá-las.

## 9. Ajustes no PLANO-DOCS-C7

- **Fase 1b nova:** o ajuste do envelope da §8.
- **Toda atividade de migração** (fases 2 a 7) ganha a fase de implementação das referências da §6.
- **A fase 3 fica assim:**
  - ADR única → movida;
  - ADR repetida → ADR nova, com as antigas superadas no lugar;
  - ADR da raiz (nunca versionada) → escrita como nova, com redação limpa e a data original.
- **Fontes que entram nas fases 4 e 5:**
  - `SESSAO.md`, `METODOS-CTRLE.md` e `IMPEDIMENTOS.md`, que só existem na raiz do Linux. Eu levo uma cópia para o
    anexo da atividade, sem versionar;
  - o contrato do Auth (um parágrafo, os campos que o C7 usa);
  - "não replicar o ALTER TABLE dinâmico", como linha nova de armadilha.
- **Os números do inventário (§1 do plano):** o Api tem 46 ADRs, o Web 36 e a raiz 27.

## 10. Perguntas para o Jean

Cada uma traz a recomendação. Se "aprovo todas as recomendações" servir, a fase 1b começa e, em seguida, a fase 2.

**As que mudam o plano**
1. **Metadados das ADRs.** Na migração, mexer só no cabeçalho: acrescentar `Status: aceita` e tirar "Última
   revisão", sem tocar no corpo? *Recomendo sim.*
2. **O ajuste do envelope (§8).** *Recomendo a fase 1b,* em vez de deixar cópias superadas nas `.IA`.
3. **ADR cujo corpo diverge do código** (`evento-e-resposta-recusados`). *Recomendo mover intacta;* a regra certa
   fica em `produto/`. Escrever ADR nova só por nome de classe seria exagero.
4. **Repetidas viram ADR nova** (hora de parede, status fora do `PATCH`, impedida, `POST` sem resposta), com as
   antigas superadas no lugar? *Recomendo sim.*
5. **ADRs da raiz com nome de pessoa** (D23 no título e no nome do arquivo; D25 cita duas pessoas). *Recomendo
   escrever D23 e D24a como ADRs novas,* com o papel ("a equipe do Ctrl-e") no lugar do nome e a data original. Elas
   nunca estiveram numa base versionada.
6. **MOV 4 fixo (16/10) × "cada tipo de OS parametriza" (`integracao.md` §1).** *Recomendo:* vale a de 16/10, e a
   antiga entra só como contexto da ADR nova. Confirme qual é a decisão de hoje.
7. **ADRs novas das atas: 11 ou 8?** *Recomendo as 11 da §3:* são o histórico mais valioso e hoje só existem em atas
   longas. A versão enxuta corta a flag V3, a revogação suspensa e o adiantamento, que cabem em `integracoes/`.
8. **Referências no código:** uma fase de implementação em cada atividade de migração, no mesmo merge (§6)? Trocar
   "regra N" por ponteiro para `produto/`, sem levar a numeração antiga aos documentos? *Recomendo sim às duas.*

**As de conteúdo**

9. **Impedida:** aprovar a opção (a) (formulário e fotos aceitos na atividade impedida) e mandar o caso aberto para o
   backlog? *Recomendo sim.*
10. **`0` numérico:** uma regra só para o C7. *Recomendo `0` válido nos dois.*
11. **Domínios de `produto/`:** aceitar `balcao-e-situacoes` e `relatorios-e-link-publico`, sem `anexos.md`. Em
    `infra/`, três arquivos: `ambientes`, `publicacao` (com o guia da Api dentro) e `versoes-e-branches`.
    *Recomendo sim.*
12. **`api-legado.md`:** ficar só com o que a Api chama? O contrato completo continua no `api/v1/README.md` do Ctrl-e.
    *Recomendo sim,* a menos que a Rein use este arquivo como o contrato oficial que avalia.
13. **ADRs que saem:** confirmar a lista dos anexos. *Recomendo* passar `detalhe-vendedor-e-contadores-pendentes`
    (Mobile) a histórico, porque 4 arquivos de `src/` a citam.
14. **Pendências da §7:** entram no backlog do REIN na plataforma antes da fase que apaga o texto? *Recomendo sim.*
    Os riscos do Core também, mas só se você ainda quiser levá-los à gestão.
15. **Aprovação por bloco:** produto (fase 4) e integrações (fase 5) passam pelo Rogério ou pela Jeni antes do seu
    ok? Sem recomendação: é você quem sabe de quem é cada decisão.
16. **Documentação do protótipo** (`prototipo-ctrle-v2`) como fonte? *Recomendo que não,* agora. O único fato que só
    existe lá (a prestação de contas das peças) vai como pendência (§7).
