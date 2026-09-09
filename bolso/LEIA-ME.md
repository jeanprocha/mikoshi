# O bolso — o APK da mesa

(docs/G9-CABINE.md §4 9.5 "a mesa e o bolso, uma interface, três hospedeiros")

O bolso é a MESMA mesa (a mesma UI React, os mesmos componentes) embrulhada
pelo Capacitor num APK instalável sem loja — só a versão simples da tela
(conversa, cartões de confirmação, avisos, miniatura da cabine).

## Por que Capacitor e não React Native

React Native é outra base de componentes: `ToolCard`, `Espelho`, `Markdown`,
`DockAtividade` teriam de ser reescritos e mantidos em dobro. O Capacitor
embrulha o React que já existe num APK de verdade e dá o que uma PWA não
dá: push nativo, biometria, o app vivo em segundo plano.

## Pré-requisitos

- Node (o mesmo do repositório principal).
- Android Studio (ou só o Android SDK command-line + JDK 17, se preferir
  linha de comando) — necessário para compilar o APK. `npx cap add android`
  sozinho NÃO precisa disso (só gera a pasta `android/`); compilar precisa.
- Um build de `out/renderer` feito no repositório PRINCIPAL
  (`npm run build`, na raiz do repositório — não aqui).

## Gerando a pasta `android/` (uma vez)

```
cd bolso
npm install
npm run preparar        # copia mesa.html -> out/renderer/index.html
npx cap add android      # gera bolso/android/ (git-ignorado — é derivado)
```

Se `npx cap add android` reclamar de SDK do Android ausente na hora de
sincronizar dependências nativas, instale o Android Studio primeiro (ele
resolve o SDK sozinho) e rode de novo — a etapa de GERAR a pasta costuma
funcionar mesmo sem o SDK; o que precisa dele é compilar.

## Atualizando depois de um build novo

Toda vez que o repositório principal mudar a UI da mesa:

```
npm run build            # na raiz do repositório principal
cd bolso
npm run sync              # preparar + cap sync android
```

## Gerando o APK assinado

### Opção A — Android Studio (mais simples)

1. `npx cap open android` (abre o projeto no Android Studio).
2. `Build > Generate Signed Bundle / APK...`.
3. Escolha `APK`, crie um keystore PRÓPRIO do Jean (guarde a senha e o
   arquivo `.jks` fora do repositório — perder o keystore significa não dar
   mais para atualizar o mesmo app instalado, só reinstalar do zero).
4. Variante `release`. O APK sai em
   `android/app/release/app-release.apk`.

### Opção B — linha de comando (`gradlew`)

```
cd bolso/android
./gradlew assembleRelease
```

Assinar via linha de comando exige configurar `signingConfigs` em
`android/app/build.gradle` apontando para o keystore do Jean (o Android
Studio faz isso pela UI no passo A; por linha de comando é manual — veja a
documentação oficial do Android sobre "sign your app").

## Instalando no celular

Sem loja: copie o `.apk` para o aparelho (cabo, e-mail para si mesmo,
qualquer jeito) e instale. O Android vai pedir para permitir "instalar de
fontes desconhecidas" na primeira vez — normal para um APK fora da Play
Store.

## Ao abrir pela primeira vez

O bolso mostra a mesma tela de entrada da mesa. No campo **servidor**,
digite o domínio da VPS (o que está em `~/mikoshi-conversa/dominio.txt`,
configurado seguindo `ponte/LEIA-ME-MESA.md`) — sem isso o bolso não tem
para onde apontar. Depois disso, "entrar com passkey" ou "cadastrar
passkey" funcionam exatamente como no navegador.

## Push nativo (FCM) — próximo passo, NÃO implementado nesta fase

O plano (docs/G9-CABINE.md §4 9.5, "Push no celular, sem vazar conteúdo")
prevê notificação nativa via Firebase Cloud Messaging: a mensagem que passa
pelo Google é **vazia** ("tem novidade"), o app acorda, conecta na VPS por
WebSocket e busca o conteúdo — o Google sabe que a Mikoshi quis acordar o
Jean, não o quê. Isto exige:

- Um projeto no Firebase Console (conta do Jean).
- `@capacitor/push-notifications` como dependência do bolso.
- Um endpoint na VPS que dispare o push quando há aviso represado e o
  aparelho está ocioso (ligado ao vigia da 9.4).

Nada disso está implementado — o bolso de hoje só funciona com o app aberto
(ou, no Android, em segundo plano por um tempo limitado pelo próprio
sistema).
