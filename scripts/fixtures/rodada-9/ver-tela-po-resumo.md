Prova de tela: FALHOU no login 7 (entrar) — bloqueio: login — 6 passo(s) ok antes, 31.8 s.
Gravada em: /home/jean/atividades/rein-2026-11-16-observacao-do-cliente-no-lapis-e-no-novo-cliente-teste-9/provas/tela-20261116-075509

login 1 · abrir {{url}} → ok — HTTP 200, título "Rein sistemas"
login 2 · digitar em "css=#usuario" (11 caracteres: "{{usuario}}") → ok
login 3 · digitar em "css=#inputPassword" (9 caracteres: "{{senha}}") → ok
login 4 · clicar em "css=#loga" → ok
login 5 · esperar 4000 ms → ok
login 6 · abrir https://c5.rein.net.br/teste05/api/v1/handoff.php → ok — HTTP 200, título "Ctrl-e · Campo"
login 7 · conferir que entrou como •••• → FALHOU — a URL bate (contém "/ctrle7/6.6.0/": https://cdn.rein.net.br/ctrle7/6.6.0/entrar); o texto "Ordens de serviço" não apareceu — a sessão provavelmente abriu e é a FICHA (entrouQuando do navegador.json) que está errada, não o login; texto visível no topo: "[principal] CTRL-E CAMPO Entrar Não foi possível entrar. Entre pelo Ctrl-e de novo. Abra o Ctrl-e da sua empresa e entre por lá." (foto: falha-login.png)
passo 1 · abrir https://cdn.rein.net.br/ctrle7/6.6.0/os?os=24 → não executado
passo 2 · esperar "Cliente" → não executado
passo 3 · ler a tela → não executado
passo 4 · foto tela → não executado

Rede: 45 requisição(ões); 3 com status >= 400 ou falha.
    401 GET https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/pat/a5b5f6417b8b1cf5/1794826512549/c9d9b3f072dfb17201014f7b9321e513b9838eedc4dd31c789eb76534ed3240e/CqohqdMSjfwW5lPfQpRwc9K5Czb2S9m7UNu8MFQq5ODKByGvL5VaPkyQIxly6Fu3wgUu8711kwP5VF8j11lk7ISjL7xU_4E6kiIIKqGHCKWdqud4LlsamApBThoI53tmIKCz16c
    500 POST https://cdn.rein.net.br/ctrle7/bridge/6.6.0/api/v1/sessao/handoff
    500 POST https://cdn.rein.net.br/ctrle7/bridge/6.6.0/api/v1/sessao/handoff
Chamadas /api/: 4
    302 GET https://c5.rein.net.br/teste05/api/v1/handoff.php
    500 POST https://cdn.rein.net.br/ctrle7/bridge/6.6.0/api/v1/sessao/handoff
    302 GET https://c5.rein.net.br/teste05/api/v1/handoff.php
    500 POST https://cdn.rein.net.br/ctrle7/bridge/6.6.0/api/v1/sessao/handoff
Console: 5 erro(s), 3 aviso(s) (console.txt).
Terminou em: https://cdn.rein.net.br/ctrle7/6.6.0/entrar
Fotos: login-apos-envio.png, falha-login.png
