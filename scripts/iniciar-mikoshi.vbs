' Sobe a Mikoshi sem abrir janela de terminal alguma.
' Usa "npm run iniciar" (G.14 §7, docs/G14-REVISAO-DO-FRONTEND.md §7):
' build de producao fresco (ponte + app, sem typecheck: isso e coisa de commit,
' nao de abrir o app) + "electron-vite preview --skipBuild"
' (o mesmo "electron ./out/main/index.js" de sempre) — nunca "dev": sem o
' servidor do Vite, sem HMR, sem o react-dom de desenvolvimento (a causa do
' incidente de 2026-09-11, o renderer a 12,8 GB de User Timing sem teto).
Set WshShell = CreateObject("WScript.Shell")
raiz = Left(WScript.ScriptFullName, Len(WScript.ScriptFullName) - Len("\scripts\iniciar-mikoshi.vbs"))
WshShell.CurrentDirectory = raiz
WshShell.Run "cmd /c npm.cmd run iniciar", 0, False
