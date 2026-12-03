# Installs a packaged VSIX into a throwaway VS Code profile and runs a suite inside the real workbench.
# Default: integration/suite.cjs. -Restricted: the same suite in Restricted Mode.
# -Screenshots <dir>: integration/shots.cjs, capturing the workbench window into <dir>.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Vsix,
    [switch]$Restricted,
    [string]$Screenshots
)
$ErrorActionPreference = 'Stop'
$packagePath = (Resolve-Path -LiteralPath $Vsix).Path
if ([IO.Path]::GetExtension($packagePath) -ne '.vsix') { throw 'Select a packaged VSIX file.' }
$repoRoot = Split-Path -Parent $PSScriptRoot
$codeCli = (Get-Command code.cmd -ErrorAction Stop).Source
$codeExe = Join-Path (Split-Path -Parent (Split-Path -Parent $codeCli)) 'Code.exe'
$smokeRoot = Join-Path ([IO.Path]::GetTempPath()) ("terminal-launchers-smoke-" + [guid]::NewGuid().ToString('N'))
$fixture = Join-Path $smokeRoot 'Fieldnotes'
$profile = Join-Path $smokeRoot 'profile'
$extensions = Join-Path $smokeRoot 'extensions'
$shared = Join-Path $smokeRoot 'shared'
New-Item -ItemType Directory -Path "$profile/User",$extensions,$shared,"$fixture/src" | Out-Null
$settings = @{
    'workbench.startupEditor' = 'none'
    'workbench.tips.enabled' = $false
    'security.workspace.trust.enabled' = [bool]$Restricted
    'security.workspace.trust.startupPrompt' = 'never'
    'telemetry.telemetryLevel' = 'off'
    'update.mode' = 'none'
    'extensions.autoUpdate' = $false
    'extensions.autoCheckUpdates' = $false
    'chat.disableAIFeatures' = $true
    'git.enabled' = $false
    'window.restoreWindows' = 'none'
    'window.title' = '${rootName}'
    'workbench.secondarySideBar.defaultVisibility' = 'hidden'
    'terminal.integrated.profiles.windows' = @{ Smoke = @{ path = "$env:SystemRoot\System32\cmd.exe"; args = @('/d','/q') } }
    'terminal.integrated.defaultProfile.windows' = 'Smoke'
    'terminal.integrated.env.windows' = @{ PROMPT = 'Fieldnotes$G' }
}
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText("$profile/User/settings.json", ($settings | ConvertTo-Json -Depth 6), $utf8)
[IO.File]::WriteAllText("$fixture/src/scheduler.ts", @'
export interface Job {
  name: string;
  everyMinutes: number;
  run(): Promise<void>;
}

export function nextRun(job: Job, now = new Date()): Date {
  return new Date(now.getTime() + job.everyMinutes * 60_000);
}

export async function runDue(jobs: Job[], due: (job: Job) => boolean): Promise<string[]> {
  const finished: string[] = [];
  for (const job of jobs.filter(due)) {
    await job.run();
    finished.push(job.name);
  }
  return finished;
}
'@, $utf8)
& $codeCli --user-data-dir $profile --extensions-dir $extensions --shared-data-dir $shared --install-extension $packagePath
if ($LASTEXITCODE -ne 0) { throw 'Isolated VSIX installation failed.' }

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SmokeWindow {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool MoveWindow(IntPtr hWnd, int x, int y, int w, int h, bool repaint);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    public static void Prepare(IntPtr hWnd, int w, int h) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        MoveWindow(hWnd, 40, 40, w, h, true);
        SetForegroundWindow(hWnd);
    }
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attribute, out RECT rect, int size);
    // Window size plus the visible frame inside it, which excludes the invisible resize borders.
    public static int[] Bounds(IntPtr hWnd) {
        RECT r, f; GetWindowRect(hWnd, out r);
        DwmGetWindowAttribute(hWnd, 9, out f, Marshal.SizeOf(typeof(RECT)));
        return new[] { r.Right - r.Left, r.Bottom - r.Top, f.Left - r.Left, f.Top - r.Top, f.Right - f.Left, f.Bottom - f.Top };
    }
}
'@
function Save-WindowImage([IntPtr]$Handle, [string]$File) {
    $size = [SmokeWindow]::Bounds($Handle)
    $bitmap = [Drawing.Bitmap]::new($size[0], $size[1])
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $hdc = $graphics.GetHdc()
    [SmokeWindow]::PrintWindow($Handle, $hdc, 2) | Out-Null
    $graphics.ReleaseHdc($hdc)
    $graphics.Dispose()
    $visible = $bitmap.Clone([Drawing.Rectangle]::new($size[2], $size[3], $size[4], $size[5]), $bitmap.PixelFormat)
    $visible.Save($File, [Drawing.Imaging.ImageFormat]::Png)
    $visible.Dispose()
    $bitmap.Dispose()
}

$previousPath = $env:TL_SMOKE_PATH
$previousRestricted = $env:TL_SMOKE_RESTRICTED
try {
    $env:TL_SMOKE_PATH = $smokeRoot
    $env:TL_SMOKE_RESTRICTED = if ($Restricted) { '1' } else { '0' }
    $suite = if ($Screenshots) { 'shots.cjs' } else { 'suite.cjs' }
    $launch = @("--user-data-dir=`"$profile`"", "--extensions-dir=`"$extensions`"", "--shared-data-dir=`"$shared`"",
        "--extensionDevelopmentPath=`"$repoRoot/integration`"", "--extensionTestsPath=`"$repoRoot/integration/$suite`"",
        '--skip-welcome', '--skip-release-notes', '--locale=en', "--new-window", "`"$fixture`"")
    $style = if ($Screenshots) { 'Normal' } else { 'Hidden' }
    $process = Start-Process -FilePath $codeExe -ArgumentList $launch -PassThru -WindowStyle $style
    if ($Screenshots) {
        $output = New-Item -ItemType Directory -Force -Path $Screenshots
        $deadline = (Get-Date).AddSeconds(120)
        while ($process.Refresh() -or $process.MainWindowHandle -eq 0) {
            if ($process.HasExited -or (Get-Date) -gt $deadline) { throw 'The workbench window did not appear.' }
            Start-Sleep -Milliseconds 200
        }
        [SmokeWindow]::Prepare($process.MainWindowHandle, 1440, 860)
        $shot = 1
        while (!$process.HasExited -and (Get-Date) -lt $deadline) {
            $request = Join-Path $smokeRoot "shot-$shot.request"
            # The request may exist before its content is flushed; wait for a name.
            $name = if (Test-Path $request) { "$(Get-Content -Raw $request)".Trim() }
            if ($name) {
                Save-WindowImage $process.MainWindowHandle (Join-Path $output.FullName "$name.png")
                New-Item -ItemType File (Join-Path $smokeRoot "shot-$shot.done") | Out-Null
                $shot++
            }
            Start-Sleep -Milliseconds 100
        }
    }
    if (!$process.WaitForExit(120000)) {
        $process.CloseMainWindow() | Out-Null
        throw "The isolated smoke host timed out. Inspect $smokeRoot."
    }
    if ($Screenshots) {
        if ($process.ExitCode -ne 0) { throw "Screenshot run failed. Inspect $smokeRoot." }
        Get-ChildItem $Screenshots -Filter *.png | ForEach-Object { $_.FullName }
        return
    }
    if (Test-Path "$smokeRoot/result.txt") { Get-Content "$smokeRoot/result.txt" }
    if ($process.ExitCode -ne 0 -or !(Test-Path "$smokeRoot/result.txt") -or (Select-String -Path "$smokeRoot/result.txt" -Pattern '^FAILED:')) {
        throw "Smoke checks failed. Inspect $smokeRoot."
    }
} finally {
    $env:TL_SMOKE_PATH = $previousPath
    $env:TL_SMOKE_RESTRICTED = $previousRestricted
}
Write-Output "Isolated profile and results: $smokeRoot"
