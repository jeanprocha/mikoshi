# Padrão da .IA enxuta

Como montar e manter a `.IA` (base de conhecimento para agentes) e o `CLAUDE.md` de um repositório ou de um projeto. Vale para todos os repositórios e projetos do Jean. O porquê, com os números e as fontes, está em `docs/PLANO-IA-ENXUTA.md`, no repositório mikoshi.

## 1. Princípios

1. **A `.IA` guarda só o que o código não diz**, e só o que faria o agente errar se faltasse. Antes de escrever uma linha, a pergunta é: *sem isto, o agente erraria?* Se a resposta for não, ela não entra.
2. **Verificação vale mais que instrução.** Regra que precisa valer sempre vira teste, lint ou hook, e a `.IA` só aponta para ele. Texto é conselho; teste é garantia.
3. **O porquê mora junto do código,** num comentário (§8). A `.IA` não descreve o código.
4. **A `.IA` não é diário.** O que foi feito, quando e por quem fica no `git log` e na pasta da atividade, no backlog da Mikoshi. Nunca no repositório.
5. **Menos é mais:** cada linha lida em toda sessão custa atenção e dinheiro, e mesmo assim é seguida. Uma instrução a mais é trabalho a mais.

## 2. Num repositório

```
CLAUDE.md                     ≤ 120 linhas — lido em TODA sessão
AGENTS.md                     5 linhas — aponta para o CLAUDE.md
docs/.IA/
  README.md                   ≤ 40 linhas — o que é, para quem, mapa desta pasta
  REGRAS-NEGOCIO.md           regras do domínio que o código não deixa claras
  ARMADILHAS.md               o que já fez alguém errar, e como evitar
  decisoes/AAAA-MM-DD-*.md    uma decisão por arquivo (ADR), ≤ 1 página
  environment/                desta máquina — NÃO versionado (.git/info/exclude)
```

- O que é lido sempre (`CLAUDE.md` mais o `README.md` da `.IA`) fica abaixo de **160 linhas** somadas. O resto é lido sob demanda, quando o assunto aparece.
- `REGRAS-NEGOCIO.md` passou de ~300 linhas? Divida por tema (`REGRAS-NEGOCIO-<tema>.md`) e liste os temas no `README.md`.
- Não há outros arquivos. Se aparecer vontade de criar um, a pergunta é em qual dos quatro ele cabe.

## 3. Num projeto (a pasta acima dos repositórios)

```
CLAUDE.md                     ≤ 80 linhas — os repositórios, como se ligam, o que vale para todos
docs/.IA/
  README.md                   o que é o projeto, para quem, os repositórios e o papel de cada um
  REGRAS-NEGOCIO.md           as regras que atravessam repositórios
  ARMADILHAS.md               ambiente compartilhado: rede, VPN, banco, deploy
  decisoes/                   decisões que atravessam repositórios
  GLOSSARIO.md                só se o domínio tiver termos próprios
  environment/                NÃO versionado
```

Repositório só leitura (referência, como o Ctrle e o Core do REIN) não tem `.IA` própria: o que importa dele entra na `.IA` do projeto, em uma ou duas linhas.

## 4. O que entra e o que não entra

| Entra | Não entra |
|---|---|
| Comandos que não dá para adivinhar (build, teste, o Docker certo) | Visão geral do código, árvore de pastas, lista de arquivos |
| Convenções que fogem do padrão da linguagem ou do framework | Convenções padrão ("use nomes claros", "escreva testes") |
| Regras de negócio que o código não deixa claras | O que o código já diz: contagem de rotas, inventário de telas, assinaturas |
| Decisões e o porquê delas (ADR) | Cabeçalho "revisado contra o commit X", datas de revisão |
| Armadilhas reais: o que já custou tentativa, erro ou retrabalho | Diário: andamento, pendências, relatórios de review, planos de atividade |
| Avisos práticos ("a suíte inteira leva 20 min; rode só o arquivo") | Tutoriais, documentação de API de terceiros (use link) |
| Ponteiro para o teste ou hook que garante uma regra | A regra reescrita em prosa quando já existe teste para ela |

## 5. Formatos

**ADR** (`decisoes/AAAA-MM-DD-titulo-curto.md`):

```md
# Título curto (a decisão em poucas palavras)

Status: aceita | superada por AAAA-MM-DD-outra.md

## Contexto
O problema e as forças em jogo, em poucas frases.

## Decisão
O que se decidiu, em frases completas ("Usamos X porque…").

## Consequências
O que muda, incluindo o que fica pior.
```

- Uma decisão por arquivo, com no máximo uma página.
- **Nunca se edita** uma decisão aceita. Mudou? Escreve-se outra, e a antiga só ganha "superada por". O histórico das decisões é a parte mais valiosa da `.IA`.
- Só para o que é difícil de reverter ou que alguém questionaria depois. Escolha trivial não vira ADR.

**Item de `ARMADILHAS.md`:**

```md
## <o que acontece, em uma linha>
Sintoma: <como aparece>. Causa: <por quê>. Como evitar: <o que fazer>. (Teste/hook que pega: <caminho>, se houver.)
```

**`REGRAS-NEGOCIO.md`:** uma regra por item, na forma "quando X, Y". Cada item cita onde o código a aplica (`app/Services/Foo.php`) e o teste que a prova, se houver.

**`README.md` da `.IA`:** cinco linhas sobre o que é o projeto e para quem, depois o mapa: uma linha por arquivo dizendo quando lê-lo.

## 6. Molde do `CLAUDE.md` de repositório

```md
# <nome do repositório>

<Uma ou duas frases: o que é e de qual projeto faz parte.>

## Comandos
- Testes: `<comando exato>` (<quanto tempo leva; como rodar só um arquivo>)
- Lint/tipos: `<comando>`
- Build: `<comando>`
- Verificação completa antes de commitar: `<comando>`

## Regras de ouro
- <regra fora do padrão> — garantida por `<teste/hook>`
- <regra fora do padrão>

## Armadilhas que mais pegam
- <uma linha cada; o detalhe fica em docs/.IA/ARMADILHAS.md>

## Onde está o conhecimento
- `docs/.IA/README.md`: o mapa (regras de negócio, armadilhas, decisões).
- Skills: `dev-<repo>` (como desenvolver aqui), `code-review-<repo>` (checklist de review).
- Comente o PORQUÊ no código (regra, decisão, armadilha), não o "o quê".
```

**`AGENTS.md`** (para quem não lê o `CLAUDE.md`):

```md
# <nome do repositório>
As instruções para agentes estão em `CLAUDE.md`; o conhecimento do projeto em `docs/.IA/README.md`.
```

## 7. Molde do `CLAUDE.md` de projeto

```md
# <nome do projeto>

<O que é, para quem, em duas frases.>

## Repositórios
- `<nome>` — <papel>; base `<branch>`; <só leitura, se for>
- …

## Como se ligam
<Três a cinco linhas: quem chama quem, onde está o contrato entre eles.>

## Vale para todos
- <ambiente compartilhado: VPN, banco, deploy — uma linha cada, detalhe em docs/.IA/ARMADILHAS.md>
- <arquivos protegidos, regras de acesso>

## Onde está o conhecimento
- `docs/.IA/README.md` do projeto e o `CLAUDE.md` de cada repositório.
```

## 8. Comentários no código (para as skills `dev-*`)

Comente o **porquê**, junto do trecho a que ele se aplica:

- **a regra de negócio** aplicada naquela função ("pedido cancelado não volta a aberto: regra do faturamento");
- **a decisão,** com o nome do ADR quando houver (`// ver decisoes/2026-10-18-versao-da-api-por-rota.md`);
- **a armadilha** que o trecho evita ("o Ctrl-e devolve data como texto dd/mm/aaaa, não ISO");
- **o contrato público** (PHPDoc/JSDoc) de rota, serviço e componente compartilhado: o que recebe, o que devolve, o que pode falhar.

Não comente o óbvio. Um comentário que repete o código envelhece e engana.

Por que funciona: o agente lê o comentário exatamente quando abre o arquivo. É contexto na hora certa, que não fica falso em outro lugar e poupa a `.IA`.

## 9. Quando a `.IA` muda

- **A `.IA` é base de conhecimento:** não muda a cada atividade. Uma fase de implementação não escreve nela.
- **Quem edita a `.IA` e o `CLAUDE.md`/`AGENTS.md`: só a Arquiteta** (decisão do Jean, 2026-10-19). Uma sessão interativa, um executor ou um revisor que acha algo para registrar **pede**, não escreve. A Arquiteta muda a `.IA` por um de dois caminhos:
  - **a etapa "Documentar"** no fim de uma atividade (abaixo);
  - **um pedido de documentação:** ela analisa antes de aceitar. O fato é verdade no código de hoje? O código ou um comentário já não diz isso? Já está em outro lugar da `.IA`? Se aprova, registra numa atividade curta cujo objetivo é a `.IA`. Se recusa, diz o porquê em uma linha.
- **No fim da atividade (etapa "Documentar" do REVIEW),** quem conduziu olha o que foi feito e decide, item por item:
  - **decisão nova, ou uma antiga mudou:** vira ADR **nova**. A antiga não se edita; só ganha, logo abaixo do título, a linha `Status: superada por <nova>.md`;
  - **regra de negócio que o código não deixa clara:** entra em `REGRAS-NEGOCIO.md`;
  - **algo custou tentativa ou erro:** vira item em `ARMADILHAS.md`, e uma linha no `CLAUDE.md` se valer para toda sessão;
  - **comando novo ou mudado:** vai no `CLAUDE.md`.
- **A resposta padrão é "nada a documentar".** Na maioria das atividades, o código e os comentários bastam.
- **Doc desatualizada sobre o produto** (regra falsa, comando que não funciona) é defeito e se corrige, pelo mesmo caminho. Doc que só ficou "menos completa" não é.
- **Ao escrever:**
  - cada fato fica num lugar só; o `CLAUDE.md` aponta para a `.IA`, não repete;
  - o `CLAUDE.md` tem no máximo 120 linhas;
  - nada de diário, inventário do código, contagem ou relatório de review.

## 10. Destilar uma `.IA` existente (migração)

1. Crie a tag `ia-completa-<AAAA-MM-DD>` no repositório antes de mexer. Nada se perde: o fato antigo se recupera pela tag.
2. Leia a `.IA` atual e separe em:
   - **decisões ainda válidas:** ficam em `decisoes/`, mantendo as já escritas e tirando as superadas;
   - **regras de negócio:** só as que o código não deixa claras;
   - **armadilhas reais;**
   - **comandos.**
3. Tudo o mais sai: diário, inventários, relatórios, visão geral, `PADROES*` descritivos. O que for regra vira teste, lint ou hook (ou fica anotado como pendência), e o que for "como fazer" vai para a skill `dev-*`.
4. Monte a estrutura do §2 (ou §3) e o `CLAUDE.md` pelo molde do §6 (ou §7). Confira os limites de linha.
5. **Uma pessoa revisa antes do merge.** Nunca gere a `.IA` do zero com IA: arquivo gerado piora o trabalho do agente, e o que funciona é a destilação revisada.
