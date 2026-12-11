param(
    [switch]$Execute,
    [string]$ReportShare = '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde'
)

# Applies pending repository migrations to the isolated test project
# sontvcvvtftvivysiccg ONLY. The connection string is hard-coded to the test
# project's Session pooler and the password is prompted locally. The default
# run performs a dry run (lists pending migrations without applying them).
# -Execute shows the dry run, asks to retype the project ref, then applies.
# Requires no Docker and no local PostgreSQL: supabase db push connects
# directly. Never point this script at the production project.

$ErrorActionPreference = 'Stop'
$targetProject = 'sontvcvvtftvivysiccg'
$poolerHost = 'aws-0-eu-west-1.pooler.supabase.com'

if (-not (Test-Path -LiteralPath $ReportShare)) { throw "Report share is not reachable: $ReportShare" }
$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'supabase\migrations'))) {
    throw 'supabase\migrations not found; run from the repository.'
}

$directory = Join-Path $ReportShare ('migration-push-test-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $directory | Out-Null
$log = Join-Path $directory 'push.log'

$secure = Read-Host -AsSecureString "Database password for test project $targetProject"
$plain = [System.Net.NetworkCredential]::new('', $secure).Password
if (-not $plain) { throw 'Empty password.' }
$encoded = [System.Uri]::EscapeDataString($plain)
$dbUrl = "postgresql://postgres.${targetProject}:${encoded}@${poolerHost}:5432/postgres?sslmode=require"

function Invoke-Push {
    param([string[]]$ExtraArgs, [string]$Stage)
    "=== $Stage at $(Get-Date -Format o) ===" | Add-Content -LiteralPath $log
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $output = & npx --yes supabase@latest db push --db-url $dbUrl @ExtraArgs 2>&1 |
        ForEach-Object { $_.ToString() -replace [regex]::Escape($encoded), '***' }
    $exit = $LASTEXITCODE
    $ErrorActionPreference = $previousPreference
    $output | Add-Content -LiteralPath $log
    $output | Write-Host
    if ($exit -ne 0) { throw "supabase db push ($Stage) failed with exit code $exit; see $log" }
}

Push-Location $repoRoot
try {
    Invoke-Push -ExtraArgs @('--dry-run') -Stage 'DRY RUN'

    if (-not $Execute) {
        Write-Host "DRY RUN ONLY: nothing was applied. Review $log, then rerun with -Execute to apply."
    }
    else {
        $confirmation = Read-Host "Type the project ref to confirm applying the pending migrations to the TEST project"
        if ($confirmation -cne $targetProject) { throw 'Confirmation mismatch. Nothing was applied.' }
        Invoke-Push -ExtraArgs @() -Stage 'APPLY'
    }

    [pscustomobject]@{
        targetProject = $targetProject
        mode          = if ($Execute) { 'APPLY' } else { 'DRY RUN' }
        executed      = [bool]$Execute
        passed        = $true
        finishedAt    = (Get-Date).ToUniversalTime().ToString('o')
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory 'result.json')
    Write-Host "Report written to $directory"
}
finally {
    Pop-Location
    $plain = $null
    $encoded = $null
    $dbUrl = $null
}
