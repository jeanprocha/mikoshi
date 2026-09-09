# Vigias — o que só o Jean pode fazer (Google)

`gmail.mjs` e `agenda.mjs` são esqueletos de propósito (docs/G9-CABINE.md §4
9.4): a API oficial do Google exige um consentimento OAuth na conta PESSOAL
do Jean, e nenhuma sessão automática pode clicar "Permitir" por ele. Sem
token, os dois avisam uma vez ("Google não autorizado") e voltam vazios —
nada quebra, eles só ficam desligados até isto ser feito.

## O que fazer, uma vez

1. Em https://console.cloud.google.com, crie (ou reuse) um projeto e ative as
   APIs "Gmail API" e "Google Calendar API".
2. Crie uma credencial OAuth 2.0 do tipo "Desktop app" e baixe o
   `client_secret.json`.
3. Rode o fluxo de autorização uma vez (qualquer script padrão do
   `googleapis` em Node serve — `google-auth-library` mais
   `local-server`/`out-of-band` — ou o `gcloud auth` se preferir) pedindo os
   escopos:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/calendar.readonly`
4. Isso devolve um token de acesso e um *refresh token*. Salve os dois na VPS,
   em `~/mikoshi-vigias/google-token.json`, neste formato:

   ```json
   {
     "client_id": "....apps.googleusercontent.com",
     "client_secret": "....",
     "refresh_token": "1//....",
     "access_token": "ya29....",
     "expiry_date": 1234567890123
   }
   ```

   Este arquivo é segredo (§0 do preâmbulo: "segredos nunca no repo nem no
   chat") — ele mora só em `~/mikoshi-vigias/` na VPS, nunca em `~/mikoshi-ponte/`
   (que é reescrito a cada `garantirPonte`) e nunca commitado.

5. Depois disso, `gmail.mjs`/`agenda.mjs` encontram o arquivo sozinhos (o
   caminho vem de `config.tokenPath`, resolvido por `rodar.mjs` a partir de
   `~/mikoshi-vigias/google-token.json`) e o "Google não autorizado" para de
   aparecer. A implementação real de cada vigia (ler mensagens/eventos novos)
   ainda precisa ser escrita — o esqueleto só cuida de detectar o token e não
   quebrar sem ele.

## Preencher "sempre-me-avisa"

Em `~/mikoshi-vigias/config.json`, a chave `sempreMeAvisa` é uma lista de
nomes ou trechos de remetente (comparados sem diferenciar maiúsculas, por
`includes` — não precisa ser o nome exato) que a triagem sempre marca como
"agora", sem depender do Haiku. Exemplo:

```json
{
  "habilitados": ["dkt", "whatsapp"],
  "sempreMeAvisa": ["pai", "chefe", "rafael"],
  "dkt": { "pastaProjeto": "/home/jean/projetos/dkt", "ambiente": "homologacao" }
}
```

O Jean edita este arquivo direto na VPS (`~/mikoshi-vigias/config.json` —
arquivo VIVO, nunca sobrescrito por deploy) ou pede para a Mikoshi editar por
SSH; uma fase futura preenche isto a partir da memória automaticamente.
