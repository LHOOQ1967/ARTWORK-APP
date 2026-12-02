$ErrorActionPreference = 'Stop'
if ($env:COMPUTERNAME -ne 'SERVEUR') { throw 'Run this script on SERVEUR only.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
try {
    $executionUser = $identity.Name
    $executionSid = $identity.User.Value
} finally {
    $identity.Dispose()
}
$expectedSid = ([System.Security.Principal.NTAccount]::new('BLONDEAU\svc_artmuse_backup')).Translate([System.Security.Principal.SecurityIdentifier]).Value
if ($executionSid -ne $expectedSid) { throw 'Run this wrapper through a task using the dedicated backup account only.' }
$root = 'D:\Company\9010 BASES\artmuse\sauvegarde\automated'
$store = Join-Path $root 'supabase-storage-incremental'
if (-not (Test-Path -LiteralPath (Join-Path $store 'manifest.json') -PathType Leaf)) {
    throw "Incremental storage store not found: $store. Seed it from a complete verified backup first."
}
$node = 'C:\Program Files\ArtMuseTools\node-v24.22.2-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw "Required Node.js runtime not found: $node" }
$lock = [System.IO.File]::Open((Join-Path $root 'storage-backup.lock'), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
$previousPassword = $env:PGPASSWORD
$previousUrl = $env:NEXT_PUBLIC_SUPABASE_URL
$previousKey = $env:SUPABASE_SERVICE_ROLE_KEY
$plainBytes = $null
$credentials = $null
$reportPath = Join-Path $root ('storage-run-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.json')
$report = [ordered]@{
    project = 'cdbtgjhbgswpdehqwjnn'; executionUser = $executionUser
    startedAt = [DateTime]::UtcNow.ToString('o')
    storageBackupPassed = $false; databaseBackupPerformed = $false
    restoreTested = $false
}
try {
    $report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
    & (Join-Path $PSScriptRoot 'initialize-backup-secrets.ps1') -VerifyOnly
    $envelope = Get-Content -LiteralPath 'C:\Program Files\ArtMuseTools\BackupSecrets\supabase-production.dpapi.json' -Raw | ConvertFrom-Json
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
        [Convert]::FromBase64String($envelope.ciphertext), $null,
        [System.Security.Cryptography.DataProtectionScope]::LocalMachine)
    $credentials = [System.Text.Encoding]::UTF8.GetString($plainBytes) | ConvertFrom-Json
    # Each run gets its own container for the dated SQL inventory snapshot.
    $container = Join-Path $root ([System.IO.Path]::GetFileNameWithoutExtension($reportPath))
    New-Item -ItemType Directory -Path $container | Out-Null
    $env:PGPASSWORD = $credentials.databasePassword
    & (Join-Path $PSScriptRoot 'export-storage-inventory.ps1') -OutputDirectory $container -Unattended
    $env:PGPASSWORD = $previousPassword
    $inventories = @(Get-ChildItem -LiteralPath $container -Filter 'storage-inventory-*.json' -File -ErrorAction Stop)
    if ($inventories.Count -ne 1) { throw 'Expected exactly one new inventory export.' }
    $report.inventoryFile = $inventories[0].FullName
    $env:NEXT_PUBLIC_SUPABASE_URL = 'https://cdbtgjhbgswpdehqwjnn.supabase.co'
    $env:SUPABASE_SERVICE_ROLE_KEY = $credentials.storageKey
    & $node (Join-Path $PSScriptRoot 'backup-supabase-storage.mjs') --increment $store $inventories[0].FullName
    if ($LASTEXITCODE -ne 0) { throw "Incremental storage backup failed (exit $LASTEXITCODE)." }
    $manifest = Get-Content -LiteralPath (Join-Path $store 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.complete -ne $true -or $manifest.source -ne $env:NEXT_PUBLIC_SUPABASE_URL) {
        throw 'Storage manifest verification failed after the incremental run.'
    }
    $report.storeDirectory = $store
    $report.files = @($manifest.files).Count
    $report.bytes = (@($manifest.files) | Measure-Object -Property bytes -Sum).Sum
    $report.preservedVersions = if ($null -eq $manifest.history) { 0 } else { @($manifest.history).Count }
    $report.inventoryCapturedAt = $manifest.inventoryCapturedAt
    $report.storageBackupPassed = $true
} catch {
    $failure = $_.Exception.Message
    if ($null -ne $credentials) {
        foreach ($secret in @($credentials.databasePassword, $credentials.storageKey)) {
            if (-not [string]::IsNullOrEmpty($secret)) { $failure = $failure.Replace($secret, '[REDACTED]') }
        }
    }
    $report.failure = "Storage backup failed: $failure"
    throw $report.failure
} finally {
    $env:PGPASSWORD = $previousPassword
    $env:NEXT_PUBLIC_SUPABASE_URL = $previousUrl
    $env:SUPABASE_SERVICE_ROLE_KEY = $previousKey
    if ($null -ne $plainBytes) { [Array]::Clear($plainBytes, 0, $plainBytes.Length) }
    $credentials = $null
    try {
        $report.finishedAt = [DateTime]::UtcNow.ToString('o')
        $report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
    } finally {
        $lock.Dispose()
    }
}
Write-Host "PASSED: incremental storage backup verified. Private report: $reportPath"
Write-Host 'Storage only; database, restore testing and SharePoint are not included.'
