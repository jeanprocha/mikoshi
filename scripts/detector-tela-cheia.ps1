<#
Detecta janela em tela cheia (jogo, video, apresentacao) para o HUD sumir por
cima dela — decisao adiada em docs/G1-HUD.md SS7, resolvida agora.

Roda para sempre, imprime uma linha JSON so quando o estado MUDA. O poll de
1s fica todo aqui dentro do processo do PowerShell; quem chama (telaCheia.ts)
so ouve mudancas reais, sem custo de spawn a cada verificacao.
#>

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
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

$MONITOR_DEFAULTTONEAREST = 2
$estadoAnterior = $null

while ($true) {
    $hwnd = [Win32]::GetForegroundWindow()
    $telaCheia = $false

    if ($hwnd -ne [IntPtr]::Zero) {
        # Progman/WorkerW = a area de trabalho em si (cobre o monitor inteiro
        # sem ser "tela cheia" de app nenhum) - precisa ser excluida.
        $sb = New-Object System.Text.StringBuilder 256
        [void][Win32]::GetClassName($hwnd, $sb, 256)
        $classe = $sb.ToString()

        if ($classe -ne 'Progman' -and $classe -ne 'WorkerW') {
            $rect = New-Object Win32+RECT
            if ([Win32]::GetWindowRect($hwnd, [ref]$rect)) {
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
        }
    }

    if ($telaCheia -ne $estadoAnterior) {
        $estadoAnterior = $telaCheia
        $json = @{ telaCheia = $telaCheia } | ConvertTo-Json -Compress
        Write-Output $json
    }

    Start-Sleep -Milliseconds 1000
}
