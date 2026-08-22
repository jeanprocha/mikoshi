# Cria (ou atualiza) o atalho "Mikoshi" na area de trabalho real do usuario.
#
# Nao supomos o caminho padrao do Windows: o OneDrive pode redirecionar a
# area de trabalho (foi um erro real cometido antes por quem nao checou
# isso). [Environment]::GetFolderPath resolve o caminho de verdade.

$raiz = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $raiz 'scripts\iniciar-mikoshi.vbs'
$icone = Join-Path $raiz 'build\icon.ico'
$desktop = [Environment]::GetFolderPath('Desktop')
$atalho = Join-Path $desktop 'Mikoshi.lnk'

if (-not (Test-Path $vbs)) {
    Write-Error "Nao encontrei $vbs"
    exit 1
}

$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($atalho)
$sc.TargetPath = "$env:WINDIR\System32\wscript.exe"
$sc.Arguments = "`"$vbs`""
$sc.WorkingDirectory = $raiz
if (Test-Path $icone) { $sc.IconLocation = $icone }
$sc.Description = 'Iniciar a Mikoshi (sem janela de terminal)'
$sc.Save()

Write-Host "Atalho criado em: $atalho"
