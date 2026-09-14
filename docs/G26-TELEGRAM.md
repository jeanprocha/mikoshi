# G.26 — A Mikoshi no bolso (Telegram)

> G.24 §3.F (`docs/G24-ANALISE-DE-USO-E-UX.md` §3.F): as esperas de horas por uma decisão acontecem quando o Jean não está no PC; ao vivo ele decide em 20s. O código está pronto (`src/main/telegram.ts`); criar o bot e colar o token é a única parte que só o Jean pode fazer.

## O que é

Um bot do Telegram que a Mikoshi usa para mandar, no celular, exatamente as três coisas que já esperam uma decisão ou merecem notícia na tela:

1. **Uma pergunta comum da Arquiteta** — o mesmo cartão do chat, com um botão por opção (a recomendada marcada com "· recomendada") e um botão "outro…" para responder em texto livre.
2. **O gate do plano** — `aprovar` / `reprovar` / `ver fases` (o checklist das fases, em texto — não decide nada, só mostra).
3. **O boletim de entrega** — as quatro linhas de sempre (pronto, do plano, não confirmei, custo e tempo), sem botão: é notícia, não pede decisão.

A resposta que volta do celular entra pelo MESMO caminho da resposta pela tela — é a mesma pergunta/gate em aberto, então responder por um lado resolve o cartão do outro.

**O que NÃO chega pelo Telegram, nesta rodada:** conversa comum com a Mikoshi. Só decisão e boletim — fora disso é escopo de uma rodada futura.

## Como criar o bot

1. Abra o Telegram e fale com **@BotFather**.
2. Mande `/newbot`, escolha um nome e um `@usuario` (precisa terminar em `bot`).
3. O BotFather devolve um **token** — uma linha parecida com `123456789:AAExXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX`.

## Onde colar o token

Cole a linha do token, sozinha, em:

```
~/Mikoshi/telegram.txt
```

Sem esse arquivo, o serviço fica desligado — um log `telegram-desligado` sai uma vez no boot e nada mais acontece (nenhuma chamada à API do Telegram).

## O `/start`

Depois de colar o token e reabrir a Mikoshi (`npm run iniciar`), procure o bot pelo `@usuario` escolhido e mande `/start`. É a única vez que isso é necessário: o serviço grava o chat id sozinho em `~/Mikoshi/telegram-chat.txt` na primeira mensagem `/start` que receber, e a partir daí só aceita esse chat — qualquer outro é ignorado (e logado como `telegram-ignorado`, nunca com o texto).

Se quiser trocar de chat depois (outro celular, por exemplo), apague `~/Mikoshi/telegram-chat.txt` e mande `/start` de novo do chat novo.

## Segurança

- **Um chat só.** O primeiro `/start` "trava" o bot nesse chat; nenhum outro é atendido.
- **O token nunca entra no repositório**, no log, no chat ou em qualquer documento — mora só em `~/Mikoshi/telegram.txt` (fora do controle de versão, mesma régua de qualquer credencial nesta casa).
- **Auditoria sem texto.** O log grava id/tipo de cada evento (`telegram-resposta`, `telegram-ignorado`, `telegram-api-erro`, …), nunca o conteúdo da pergunta ou da resposta.
