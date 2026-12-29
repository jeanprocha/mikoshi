# Acesso à VPS da Mikoshi

Status: aceita

A Mikoshi roda numa VPS da Hostinger. Lá estão a ponte (a Arquiteta e as pernas), a web, os projetos clonados, as
atividades e os segredos dos projetos. Este documento diz como entrar nela, como dar acesso a uma máquina nova, o que
se encontra lá e o que não se faz por esse caminho.

## Como se entra

- **Só por SSH com chave.** O login por senha está desligado (`PasswordAuthentication no`), e o firewall (ufw) só abre
  a porta 22.
- **O nome é `mikoshi`** (`ssh mikoshi`): é o que os scripts do projeto e da web usam. `vps-mikoshi` é um apelido
  igual, mais antigo.
- **O endereço e o usuário não ficam no repositório.** Estão no painel da Hostinger e no `~/.ssh/config` de qualquer
  máquina que já entra.

A entrada no `~/.ssh/config` da máquina:

```
Host mikoshi
    HostName <endereço da VPS>
    User <usuário>
    IdentityFile ~/.ssh/<chave pessoal>
    IdentitiesOnly yes
```

`IdentitiesOnly yes` faz o ssh oferecer só essa chave. Sem ele, numa máquina com várias chaves (GitHub, Azure,
Bitbucket), o servidor pode recusar por excesso de tentativas antes de chegar na certa.

Teste: `ssh mikoshi 'hostname; uptime'`.

## Dar acesso a uma máquina nova

1. Na máquina nova, gere a chave com o nome da máquina no comentário (é por ele que se acha a linha para tirar depois):
   `ssh-keygen -t ed25519 -C "<nome da máquina>" -f ~/.ssh/<chave>`.
2. Leve o `.pub` (é público) para uma máquina que já entra e acrescente-o ao `authorized_keys` da VPS, com cópia antes:
   `ssh mikoshi 'cp ~/.ssh/authorized_keys ~/.ssh/authorized_keys.bak-AAAA-MM-DD && cat >> ~/.ssh/authorized_keys' < <chave>.pub`.
   Sem nenhuma máquina que entre, use o painel da Hostinger (terminal pelo navegador ou cadastro de chave da VPS).
3. Na máquina nova, a entrada do `~/.ssh/config` acima, e o teste.
4. Para usar a Mikoshi pelo Claude Code dessa máquina, registre o servidor MCP, que roda na VPS e é falado por SSH:
   `claude mcp add --scope user mikoshi -- ssh mikoshi MIKOSHI_VIA_SSH=mikoshi node --no-warnings mikoshi-ponte/mcp-da-mikoshi.mjs`.
   Só as sessões abertas depois do registro enxergam as ferramentas.

Para tirar uma máquina, apague a linha dela no `authorized_keys` (pelo comentário). A linha `campo-actions` é a chave de
publicação do Ctrl-e Campo, outro projeto na mesma VPS: não mexa nela.

## Sem SSH

- **Web:** `https://app.mikoshi-vps.dev`. Fica atrás do Cloudflare Access (login pelo GitHub, só a conta do Jean) e
  chega pelo Cloudflare Tunnel (serviço `mikoshi-tunel`), sem porta aberta na VPS.
- **Claude Code pelo aplicativo (computador ou celular):** os servidores de controle remoto da VPS aparecem como
  ambientes. `claude-remoto-vps` abre na pasta `~/projetos` (um ambiente para todos os projetos: o projeto se diz na
  conversa); `claude-remoto@<projeto>` abre já na pasta do projeto. As unidades de referência estão em
  `ponte/claude-remoto-vps.service` e `ponte/claude-remoto@.service`. Cada servidor aceita no máximo 32 sessões, e
  sessão aberta não sai sozinha: o zelador (`claude-sessoes-paradas`, de hora em hora) encerra a que está parada há 48 h
  e, por lotação, mantém 8 vagas livres em cada servidor: passou de 24, encerra as paradas há mais tempo (só as paradas
  há pelo menos 2 h; sessão trabalhando ou esperando cartão nunca sai).
  A sessão encerrada não se perde: quando chega uma mensagem nela, o servidor a sobe de novo no mesmo transcrito
  (provado em 20/12/2026). Sessão nova que não responde e mostra "Remote Control desconectado" é servidor cheio.
  Para ver o que ele fez: `systemctl --user list-timers` e `journalctl --user -u claude-sessoes-paradas`.
  O controle remoto do notebook ("Notebook", `por-conta/servicos/claude-remoto-notebook.service`) tem o mesmo teto e o
  mesmo zelador, instalado por cópia (unidades em `por-conta/servicos/`).
- **Emergência** (chave perdida, SSH fora do ar): o terminal pelo navegador no painel da Hostinger.

## Túneis pelo SSH

A web e a cabine só escutam em `127.0.0.1` da VPS. Para abrir do seu computador:

- **Web sem passar pela Cloudflare:** `ssh -N -L 47840:127.0.0.1:47840 mikoshi` e abra `http://localhost:47840`.
- **Cabine** (o navegador da VPS que a QA usa, visto por noVNC): `ssh -N -L 6080:127.0.0.1:6080 mikoshi` e abra
  `http://localhost:6080/vnc.html`.

## O que fica onde

| Na VPS | O quê |
|---|---|
| `~/mikoshi-ponte/` | a ponte viva; o arquivo `COMMIT` diz a versão no ar |
| `~/projetos/mikoshi/` | o clone deste repositório, de onde a ponte é implantada |
| `~/mikoshi-web/` | a web viva; o arquivo `COMMIT` diz a versão no ar |
| `~/projetos/<apelido>/` | os projetos que a Mikoshi conduz |
| `~/atividades/` e `~/backlog/` | as atividades em curso e as fechadas |
| `~/metodologia.md` | o prompt vivo dos agentes (a semente é `ponte/metodologia.md`) |
| `~/acessos/` | os segredos dos projetos e da web |

Os serviços são do usuário (`systemctl --user status <serviço>`, diário em `journalctl --user -u <serviço>`) e sobem
sozinhos com a máquina, sem login:

- `mikoshi-web` (a web) e `mikoshi-tunel` (o túnel da Cloudflare);
- `mikoshi-conversa` (a persona);
- `claude-remoto-vps` e `claude-remoto@<projeto>` (o controle remoto do Claude Code);
- `cabine-*` (tela virtual, VNC, noVNC e o Chromium da cabine).

No sistema, `caddy-campo` e `docker` são do Ctrl-e Campo: não são da Mikoshi.

## O que não se faz por SSH

- **Implantar copiando arquivo.** A ponte só vai por `scripts/implantar-ponte.sh`, rodado no clone `~/projetos/mikoshi`,
  e a web por `npm run implantar` no repositório `mikoshi-web` de uma máquina de trabalho. As duas só com o ok do Jean.
- **Dar push da VPS.** O clone lê o GitHub com uma chave de deploy somente leitura, de propósito. Commit feito lá sobe
  por uma máquina de trabalho: `git fetch mikoshi:projetos/mikoshi main`, `git merge --ff-only FETCH_HEAD` e
  `git push origin main`. Depois, na VPS, `git pull --ff-only origin main`.
- **Mostrar segredo.** O que está em `~/acessos` se lê dentro de um subshell (`set -a; . <arquivo>; set +a`) e nunca
  vai para a tela, para o log ou para o chat.
- **Abrir porta ou mexer no Caddy.** As portas 80 e 443 são do Caddy do Ctrl-e Campo. A web da Mikoshi não precisa
  delas, porque chega pelo túnel.
