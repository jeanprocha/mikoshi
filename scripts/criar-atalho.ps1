<#
Cria (ou remove) os atalhos da Mikoshi.

Sem parametros: cria o atalho na area de trabalho real.
-Inicializar:   cria TAMBEM o atalho na pasta Inicializar do Windows, para
                a Mikoshi subir sozinha no login.
-Remover:       remove o atalho da pasta Inicializar (a area de trabalho
                fica intacta).

Nao supomos caminhos: a area de trabalho pode estar redirecionada pelo
OneDrive, entao perguntamos ao proprio Windows onde ela esta.
O mesmo atalho da Inicializar e o que a UI da Mikoshi liga/desliga no
toggle "iniciar com o Windows" — os dois olham para o mesmo arquivo.
#>
param(
    [switch]$Inicializar,
    [switch]$Remover
)

$raiz = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $raiz 'scripts\iniciar-mikoshi.vbs'
$icone = Join-Path $raiz 'build\icon.ico'
$startup = [Environment]::GetFolderPath('Startup')
$atalhoStartup = Join-Path $startup 'Mikoshi.lnk'

if ($Remover) {
    if (Test-Path $atalhoStartup) {
        Remove-Item $atalhoStartup -Force
        Write-Host "Removido: $atalhoStartup"
    } else {
        Write-Host "Nada a remover (a Mikoshi ja nao inicia com o Windows)."
    }
    exit 0
}

if (-not (Test-Path $vbs)) {
    Write-Error "Nao encontrei $vbs"
    exit 1
}

function New-AtalhoMikoshi([string]$destino, [string]$descricao) {
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($destino)
    $sc.TargetPath = "$env:WINDIR\System32\wscript.exe"
    $sc.Arguments = "`"$vbs`""
    $sc.WorkingDirectory = $raiz
    if (Test-Path $icone) { $sc.IconLocation = $icone }
    $sc.Description = $descricao
    $sc.Save()
    Write-Host "Atalho criado em: $destino"
}

$desktop = [Environment]::GetFolderPath('Desktop')
New-AtalhoMikoshi (Join-Path $desktop 'Mikoshi.lnk') 'Iniciar a Mikoshi (sem janela de terminal)'

if ($Inicializar) {
    New-AtalhoMikoshi $atalhoStartup 'Mikoshi - assistente pessoal'
    Write-Host "A Mikoshi vai iniciar junto com o Windows. Para desfazer: rode este script com -Remover, apague o atalho da pasta Inicializar, ou use o toggle na propria Mikoshi."
}
