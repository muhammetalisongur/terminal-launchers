[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Vsix,
    [switch]$Restricted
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
New-Item -ItemType Directory -Path "$profile/User",$extensions,$shared,$fixture | Out-Null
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
    'terminal.integrated.profiles.windows' = @{ Smoke = @{ path = "$env:SystemRoot\System32\cmd.exe"; args = @('/d','/q') } }
    'terminal.integrated.defaultProfile.windows' = 'Smoke'
    'terminal.integrated.env.windows' = @{ PROMPT = '$G' }
}
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText("$profile/User/settings.json", ($settings | ConvertTo-Json -Depth 6), $utf8)
[IO.File]::WriteAllText("$fixture/scheduler.ts", "export const interval = 250;`n", $utf8)
& $codeCli --user-data-dir $profile --extensions-dir $extensions --shared-data-dir $shared --install-extension $packagePath
if ($LASTEXITCODE -ne 0) { throw 'Isolated VSIX installation failed.' }

$previousPath = $env:TL_SMOKE_PATH
$previousRestricted = $env:TL_SMOKE_RESTRICTED
try {
    $env:TL_SMOKE_PATH = $smokeRoot
    $env:TL_SMOKE_RESTRICTED = if ($Restricted) { '1' } else { '0' }
    $launch = @("--user-data-dir=`"$profile`"", "--extensions-dir=`"$extensions`"", "--shared-data-dir=`"$shared`"",
        "--extensionDevelopmentPath=`"$repoRoot/integration`"", "--extensionTestsPath=`"$repoRoot/integration/suite.cjs`"",
        '--skip-welcome', '--skip-release-notes', '--locale=en', "--new-window", "`"$fixture`"")
    $process = Start-Process -FilePath $codeExe -ArgumentList $launch -PassThru -WindowStyle Hidden
    if (!$process.WaitForExit(120000)) {
        $process.CloseMainWindow() | Out-Null
        throw "The isolated smoke host timed out. Inspect $smokeRoot."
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