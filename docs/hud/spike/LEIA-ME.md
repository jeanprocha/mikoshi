# Spike de viabilidade do HUD (2026-08-22)

Janela Electron transparente, sempre no topo, clique atravessando, com um
shader WebGL2 de orb — e uma screenshot da própria tela com e sem
`setContentProtection`, para provar que o HUD some da visão da Mikoshi
(`ver_a_tela` usa o mesmo `desktopCapturer`).

Rodar (com o app fechado ou aberto, tanto faz):

    ./node_modules/.bin/electron docs/hud/spike/main.cjs

Escreve `captura-sem-protecao.png`, `captura-com-protecao.png` e
`resultado.json` nesta pasta e sai sozinho. Resultado medido em
2026-08-22 em `resultado-2026-08-22.json`: 179 fps sem cap, GPU 3D 1–9 %,
orb presente na primeira captura e ausente na segunda.

A etapa 4.2 do plano (`docs/G1-HUD.md`) reaproveita este método como
teste automatizado da proteção de captura.
