# Pendências da v2: Arquiteta, ponte e plataforma

> Lista viva, aberta em 2026-10-19 depois da atividade de documentação do REIN. Um item por linha: o que é, onde está e de quem depende. Feito, sai daqui; o porquê fica no commit.

## Esperando decisão do Jean

- **O `consultar_ambiente` pela regra do observador.** As 3 perguntas estão em [PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md](PLANO-CONSULTAR-AMBIENTE-OBSERVADOR.md) §4. Recomendação: opção A.
- **As branches `feature/versao-no-sobre` no Ctrle7Api e no Ctrle7Web**, publicadas pela terceira rodada, que foi cancelada sem merge. Ficam ou são apagadas no remoto?
- **"Proteger `~/mikoshi-web` no piso do envelope":** a tarefa foi proposta numa sessão anterior e continua esperando.
- **A quarta rodada da atividade "versão no Sobre"**, para medir tudo o que mudou em 2026-10-19 (observador, `consolidar`, review por fase técnico, suíte só com código, roteiro e preview).

## Duas bases (o híbrido de 2026-10-19)

- **A migração por blocos:**
  - o `REGRAS-NEGOCIO.md` e as decisões de produto, integração e infra que ainda estão na `docs/.IA` dos três repositórios vão para a base da verdade (`Ctrle7Api/docs/`), cada bloco com o ok do merge (padrao-ia §13);
  - as raízes do REIN na VPS (`~/projetos/rein/docs/.IA`) e no Linux (`~/Documentos/rein/.IA`) têm 8 decisões que divergem e se reconciliam nessa migração.
- **Sobras guardadas nos clones do Linux,** para o Jean decidir:
  - a branch `backup/linux-duas-bases-2026-10-19` em cada um, com os 60 commits do primeiro desenho;
  - no Ctrle7Api, um `stash` com `ANDAMENTO.md`, `README.md` e `atividades/` da `.IA` antiga.
- **O hook `docs-protegidos.sh` não cobre o `CLAUDE.md`.** Ali vale a regra escrita, e o envelope nas sessões da Mikoshi.

## Para implementar

- **Cancelar a atividade e mandar recado pela plataforma.** Hoje cancelar exige devolver o gate com texto, e o recado só existe como arquivo na VPS (`sessoes/arq-<apelido>.recado.json`).
- **O README da `.IA` do Ctrle7Api** não tem "analisado antes de ser aceito", que o Web e o Mobile têm. É um nit guardado pelo review final da atividade de documentação. Vai como pedido de documentação.
- **Os itens 16 a 18 do plano de melhorias de 2026-10-19:** sobras de documentação.

## Defeitos conhecidos (menores)

- **A suíte `avisos` da Mikoshi falha.** Já falhava antes de 2026-10-19.
- **A conferência visual do Ctrle7Web:** o estado `os-lista--doca-nova` dá diferença em toda rodada, mesmo com HEAD igual à base. Agora é só aviso no review final.
- **O preview:** a URL de download de anexo que a Api monta sai sem o `/preview/<id>/`, porque a Api não confia em `X-Forwarded-Prefix`. A correção é na Api, se algum roteiro precisar ([PLANO-PREVIEW-DA-ATIVIDADE.md](PLANO-PREVIEW-DA-ATIVIDADE.md) §3).
- **Ctrle7Mobile:**
  - comentários no código (ex.: `rButton.tsx`, `ambiente.ts`) citam `PLAN.md`, fase e `docs/.IA/DESIGN.md`, que não existe mais;
  - a `description` do agente `revisor-ctrle7-mobile` ainda fala em "fase".
- **O Node da VPS (22)** diverge do `.nvmrc` do Ctrle7Web (24). Tudo roda, mas está divergente.

## Da migração da documentação do C7 (2026-10-21)

- **A imagem `ctrle7-php85-test:latest` sumiu da VPS** durante a migração, sem evento no Docker. Foi restaurada como
  tag da `ctrle7-php85-test-git:latest` (a mesma, mais o `git`). Se voltar a sumir, vale descobrir o que limpa imagens.
- **O APK da homolog do Mobile** é gerado com `EXPO_PUBLIC_DEMONSTRACAO=true` (`azure-pipelines.yml`), contra as ADRs de
  "login real ligado". Decisão do Jean.
- **As ~137 pendências** de `docs/mapa-docs-c7/pendencias-migracao.md` viram backlog do REIN.
