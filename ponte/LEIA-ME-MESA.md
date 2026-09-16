# A mesa na internet — domínio, Caddy e passkey

(docs/G9-CABINE.md §4 9.5 "Servir e proteger", Fase 7b)

Isto é o passo a passo para o Jean abrir a mesa (e o bolso) para fora da
VPS. Enquanto nenhum passo daqui rodar, nada muda: a mesa continua só em
`127.0.0.1:47822`, alcançável por túnel SSH, autenticada por token — exatamente
como na Fase 7a.

## 0. O que cada arquivo faz

| Arquivo (na VPS, `~/mikoshi-conversa/`) | Para que serve |
|---|---|
| `dominio.txt` | uma linha, o domínio (`mesa.seudominio.com`, sem `https://`). Ausente = passkey desligada, Caddy sem site. |
| `cadastro.json` | o código de cadastro em voo (10 min, uso único). Gerado por `conversa.sh cadastrar-passkey`. |
| `passkeys.json` | a passkey cadastrada (uma só). Apagar = "esqueça meu aparelho", precisa cadastrar de novo. |
| `sessao-segredo` | a chave que assina os cookies de sessão. Gerada sozinha no primeiro boot. |
| `sessoes.json` | as sessões ativas. **Apagar este arquivo desloga todo mundo na hora**, mesmo com o cookie intacto no navegador — é o botão de emergência. |

Todos com permissão 0600, fora do repositório, nunca versionados.

## 1. Apontar um domínio

Registre (ou já tenha) um domínio ou subdomínio e crie um registro `A`
apontando para o IP da VPS. Não precisa ser um domínio caro — um subdomínio
de algo que o Jean já tem serve (`mesa.exemplo.com`).

## 2. Criar `dominio.txt`

Por SSH, na VPS:

```
echo 'mesa.exemplo.com' > ~/mikoshi-conversa/dominio.txt
```

(sem `https://`, sem barra no final, uma linha só). A partir daqui:
`GET /auth/estado` passa a responder `{"passkey":true}` e as rotas
`/auth/registrar/*`/`/auth/entrar/*` ficam ativas — mas a mesa AINDA não está
exposta na internet (falta o Caddy e o ufw, abaixo).

## 3. Instalar e configurar o Caddy

```
~/mikoshi-ponte/conversa.sh caddy-instalar
```

Idempotente: instala o pacote do repositório oficial do Caddy se ainda não
existir, copia `~/mikoshi-ponte/Caddyfile` para `/etc/caddy/Caddyfile` e,
SE `dominio.txt` já existir, escreve um override de systemd
(`/etc/systemd/system/caddy.service.d/override.conf`) com
`MIKOSHI_DOMINIO=<o que está em dominio.txt>` e liga o serviço. Sem
`dominio.txt`, o Caddy fica instalado e **desligado**, sem site nenhum.

Coexistência com o Ctrl-e Campo (combinado em 2026-09-16): naquele projeto
tem um Caddy próprio, `caddy-campo`, que hoje ocupa a 80/443 sozinho. O
nosso `Caddyfile` já importa `/etc/caddy/sites/*.caddy`, então os sites do
Campo continuam servidos quando o Caddy da Mikoshi assumir a porta — mas os
dois não podem ficar ligados ao mesmo tempo. Por isso `caddy-instalar` se
recusa a ligar o nosso Caddy enquanto o `caddy-campo` estiver ativo; para
seguir, é preciso desligá-lo no mesmo passo (`sudo systemctl disable --now
caddy-campo`) e rodar `caddy-instalar` de novo — decisão do Jean, no dia.

## 4. Abrir a porta (só depois do passo 3 ter rodado com domínio)

```
sudo ufw allow 80,443/tcp
```

Este comando **não roda sozinho em nenhuma etapa** — é o único jeito de a
internet chegar na VPS, e é uma decisão do Jean, não de um script.

Depois disso, `https://mesa.exemplo.com` deveria responder (o Caddy emite o
certificado automaticamente na primeira visita).

## 5. Cadastrar a passkey

```
~/mikoshi-ponte/conversa.sh cadastrar-passkey
```

Imprime um código de 10 caracteres, válido por 10 minutos, uso único. No
celular (ou no navegador), abra `https://mesa.exemplo.com`, toque em
"cadastrar passkey" e digite o código quando pedido — a biometria do
aparelho (digital, rosto) vira a senha dali para a frente.

## 6. Entrar no celular

Depois de cadastrada, "entrar com passkey" na mesma tela usa a biometria
direto, sem senha nenhuma. A sessão dura 30 dias; para forçar todo mundo a
entrar de novo antes disso, apague `~/mikoshi-conversa/sessoes.json` (o
segredo de assinatura continua o mesmo, só as sessões ativas morrem).

## Alternativa mais fechada: sem porta pública nenhuma

Se preferir não expor `80`/`443` de jeito nenhum, o G9-CABINE.md (§4 9.5)
documenta a alternativa: a mesa só dentro de uma rede Tailscale, sem Caddy,
sem certificado público, sem passo 4. Não implementado nesta fase — é uma
troca de arquitetura (VPN em vez de HTTPS público), não uma opção de
configuração deste código.

## O bolso (Android)

Depois que a mesa responde em `https://mesa.exemplo.com`, o APK do bolso
(`bolso/`) usa o mesmo domínio no campo "servidor" da tela de entrada — veja
`bolso/LEIA-ME.md` para gerar o APK.
