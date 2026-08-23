<#
Sentinela unica do Windows: janela em foco (+ tela cheia), quem esta usando
o microfone agora, e o que esta tocando (SMTC) - um processo so, um poll so
(docs/G5-CONTEXTO-WAKEWORD.md). Substitui scripts/detector-tela-cheia.ps1,
que so cobria tela cheia.

Roda para sempre. Imprime uma linha JSON por categoria - {janela:...},
{mic:...} ou {midia:...} - so quando aquela categoria MUDA. Quem chama
(contexto.ts) mantem o snapshot combinado e deriva o resto (ocioso vem do
Electron, emReuniao e derivado no main).
#>

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hWnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("user32.dll")]
    public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint dwFlags);
    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO { public uint cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
    [DllImport("user32.dll")]
    public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);
    [DllImport("user32.dll")]
    public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);
}
"@

# --- WinRT: SMTC (mídia) — mesmo padrão AsTask() confirmado no spike §4.1 ---
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetGenericArguments().Count -eq 1 })[0]
function Aguardar($tarefaWinRt, $tipoResultado) {
    $asTask = $asTaskGeneric.MakeGenericMethod($tipoResultado)
    $tarefaNet = $asTask.Invoke($null, @($tarefaWinRt))
    if (-not $tarefaNet.Wait(3000)) { return $null }
    return $tarefaNet.Result
}
$gerenciadorMidia = $null
try {
    $gerenciadorMidia = Aguardar ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) `
        ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch {
    # sem SMTC disponível (raro): $gerenciadorMidia fica $null, Get-Midia devolve $null sempre
}

$MONITOR_DEFAULTTONEAREST = 2
$DWMWA_EXTENDED_FRAME_BOUNDS = 9

function Get-Janela {
    $hwnd = [Win32]::GetForegroundWindow()
    if ($hwnd -eq [IntPtr]::Zero) { return @{ programa = $null; titulo = $null; telaCheia = $false } }

    $sbClasse = New-Object System.Text.StringBuilder 256
    [void][Win32]::GetClassName($hwnd, $sbClasse, 256)
    $classe = $sbClasse.ToString()
    # Progman/WorkerW = a área de trabalho em si — não é "programa" nenhum.
    if ($classe -eq 'Progman' -or $classe -eq 'WorkerW') {
        return @{ programa = $null; titulo = $null; telaCheia = $false }
    }

    $n = [Win32]::GetWindowTextLength($hwnd)
    $sbTitulo = New-Object System.Text.StringBuilder ($n + 1)
    [void][Win32]::GetWindowText($hwnd, $sbTitulo, $sbTitulo.Capacity)
    $idProc = 0
    [void][Win32]::GetWindowThreadProcessId($hwnd, [ref]$idProc)
    $programa = (Get-Process -Id $idProc -ErrorAction SilentlyContinue).ProcessName

    $telaCheia = $false
    # GetWindowRect inclui a borda invisível de redimensionamento do Windows
    # 10/11 — uma janela só MAXIMIZADA (Chrome, VS Code, terminal) "vaza" uns
    # pixels além do monitor e bateria como tela cheia. DwmGetWindowAttribute
    # com EXTENDED_FRAME_BOUNDS dá o retângulo visível de verdade; GetWindowRect
    # só entra como reserva se o Dwm não responder (raro).
    $rect = New-Object Win32+RECT
    $temRetangulo = [Win32]::DwmGetWindowAttribute($hwnd, $DWMWA_EXTENDED_FRAME_BOUNDS, [ref]$rect, [System.Runtime.InteropServices.Marshal]::SizeOf($rect)) -eq 0
    if (-not $temRetangulo) { $temRetangulo = [Win32]::GetWindowRect($hwnd, [ref]$rect) }
    if ($temRetangulo) {
        $hmon = [Win32]::MonitorFromWindow($hwnd, $MONITOR_DEFAULTTONEAREST)
        $mi = New-Object Win32+MONITORINFO
        $mi.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($mi)
        if ([Win32]::GetMonitorInfo($hmon, [ref]$mi)) {
            $telaCheia = ($rect.Left -le $mi.rcMonitor.Left) -and
                         ($rect.Top -le $mi.rcMonitor.Top) -and
                         ($rect.Right -ge $mi.rcMonitor.Right) -and
                         ($rect.Bottom -ge $mi.rcMonitor.Bottom)
        }
    }

    return @{ programa = $programa; titulo = $sbTitulo.ToString(); telaCheia = $telaCheia }
}

function Get-MicEmUso {
    # Registro documentado informalmente (estável desde o Win10 1903): uma
    # chave por app que já pediu o microfone; LastUsedTimeStop == 0 com
    # LastUsedTimeStart > 0 significa "em uso agora" (a sessão não fechou).
    $base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
    $emUso = New-Object System.Collections.Generic.List[string]
    if (-not (Test-Path $base)) { return $emUso.ToArray() }

    foreach ($item in (Get-ChildItem $base -ErrorAction SilentlyContinue)) {
        if ($item.PSChildName -eq 'NonPackaged') {
            foreach ($sub in (Get-ChildItem $item.PSPath -ErrorAction SilentlyContinue)) {
                $props = Get-ItemProperty $sub.PSPath -ErrorAction SilentlyContinue
                if ($props -and $props.LastUsedTimeStop -eq 0 -and $props.LastUsedTimeStart -gt 0) {
                    # "C:#Program Files#App#app.exe" -> "app.exe"
                    $emUso.Add(($sub.PSChildName -replace '.*#', ''))
                }
            }
        } else {
            $props = Get-ItemProperty $item.PSPath -ErrorAction SilentlyContinue
            if ($props -and $props.LastUsedTimeStop -eq 0 -and $props.LastUsedTimeStart -gt 0) {
                $emUso.Add($item.PSChildName)
            }
        }
    }
    return $emUso.ToArray()
}

function Get-Midia {
    if ($null -eq $gerenciadorMidia) { return $null }
    try {
        $sessao = $gerenciadorMidia.GetCurrentSession()
        if ($null -eq $sessao) { return $null }
        $props = Aguardar ($sessao.TryGetMediaPropertiesAsync()) `
            ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        if ($null -eq $props) { return $null }
        $info = $sessao.GetPlaybackInfo()
        return @{
            app     = $sessao.SourceAppUserModelId
            titulo  = $props.Title
            artista = $props.Artist
            tocando = ($info.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing)
        }
    } catch {
        return $null
    }
}

$janelaAnteriorJson = $null
$micAnteriorJson = $null
$midiaAnteriorJson = $null
$contadorMic = 0
$contadorMidia = 0

while ($true) {
    $janela = Get-Janela
    $janelaJson = $janela | ConvertTo-Json -Compress
    if ($janelaJson -ne $janelaAnteriorJson) {
        $janelaAnteriorJson = $janelaJson
        Write-Output ("{`"janela`":$janelaJson}")
    }

    # Mic e mídia mudam com menos frequência e custam mais (registro / WinRT
    # async): verificados a cada 5s e 3s, não a cada volta do loop de 1s.
    $contadorMic++
    if ($contadorMic -ge 5) {
        $contadorMic = 0
        $mic = Get-MicEmUso
        $micJson = ConvertTo-Json $mic -Compress
        if ($micJson -ne $micAnteriorJson) {
            $micAnteriorJson = $micJson
            Write-Output ("{`"mic`":$micJson}")
        }
    }

    $contadorMidia++
    if ($contadorMidia -ge 3) {
        $contadorMidia = 0
        $midia = Get-Midia
        $midiaJson = if ($null -eq $midia) { 'null' } else { $midia | ConvertTo-Json -Compress }
        if ($midiaJson -ne $midiaAnteriorJson) {
            $midiaAnteriorJson = $midiaJson
            Write-Output ("{`"midia`":$midiaJson}")
        }
    }

    Start-Sleep -Milliseconds 1000
}
