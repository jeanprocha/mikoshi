' Sobe a Mikoshi sem abrir janela de terminal alguma.
' Usa "npm run start" (build de producao) em vez de "dev": mais rapido,
' sem o servidor do Vite, sem barulho de recarregamento a quente.
Set WshShell = CreateObject("WScript.Shell")
raiz = Left(WScript.ScriptFullName, Len(WScript.ScriptFullName) - Len("\scripts\iniciar-mikoshi.vbs"))
WshShell.CurrentDirectory = raiz
WshShell.Run "cmd /c npm.cmd run start", 0, False
