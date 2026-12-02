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
$store = Join-Path $root 'sharepoint-documents-incremental'
$node = 'C:\Program Files\ArtMuseTools\node-v24.22.2-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw "Required Node.js runtime not found: $node" }
$lock = [System.IO.File]::Open((Join-Path $root 'sharepoint-backup.lock'), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
$previous = @{
    SHAREPOINT_TENANT_ID = $env:SHAREPOINT_TENANT_ID
    SHAREPOINT_CLIENT_ID = $env:SHAREPOINT_CLIENT_ID
    SHAREPOINT_CLIENT_SECRET = $env:SHAREPOINT_CLIENT_SECRET
    SHAREPOINT_SITE_ID = $env:SHAREPOINT_SITE_ID
}
$plainBytes = $null
$credentials = $null
$reportPath = Join-Path $root ('sharepoint-run-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.json')
$report = [ordered]@{
    purpose = 'sharepoint-backup'; executionUser = $executionUser
    startedAt = [DateTime]::UtcNow.ToString('o')
    sharepointBackupPassed = $false; restoreTested = $false
}
try {
    $report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
    & (Join-Path $PSScriptRoot 'initialize-sharepoint-secrets.ps1') -VerifyOnly
    $envelope = Get-Content -LiteralPath 'C:\Program Files\ArtMuseTools\BackupSecrets\sharepoint-backup.dpapi.json' -Raw | ConvertFrom-Json
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
        [Convert]::FromBase64String($envelope.ciphertext), $null,
        [System.Security.Cryptography.DataProtectionScope]::LocalMachine)
    $credentials = [System.Text.Encoding]::UTF8.GetString($plainBytes) | ConvertFrom-Json
    $env:SHAREPOINT_TENANT_ID = $credentials.tenantId
    $env:SHAREPOINT_CLIENT_ID = $credentials.clientId
    $env:SHAREPOINT_CLIENT_SECRET = $credentials.clientSecret
    $env:SHAREPOINT_SITE_ID = $credentials.siteId
    & $node (Join-Path $PSScriptRoot 'backup-sharepoint-documents.mjs') --increment $store
    if ($LASTEXITCODE -ne 0) { throw "Incremental SharePoint backup failed (exit $LASTEXITCODE)." }
    $manifest = Get-Content -LiteralPath (Join-Path $store 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.complete -ne $true -or $manifest.source -ne "sharepoint:$($credentials.siteId)") {
        throw 'SharePoint manifest verification failed after the incremental run.'
    }
    $report.storeDirectory = $store
    $report.files = @($manifest.files).Count
    $report.bytes = (@($manifest.files) | Measure-Object -Property bytes -Sum).Sum
    $report.preservedVersions = if ($null -eq $manifest.history) { 0 } else { @($manifest.history).Count }
    $report.sharepointBackupPassed = $true
} catch {
    $failure = $_.Exception.Message
    if ($null -ne $credentials -and -not [string]::IsNullOrEmpty($credentials.clientSecret)) {
        $failure = $failure.Replace($credentials.clientSecret, '[REDACTED]')
    }
    $report.failure = "SharePoint backup failed: $failure"
    throw $report.failure
} finally {
    foreach ($entry in $previous.GetEnumerator()) {
        Set-Item -Path ('Env:' + $entry.Key) -Value $entry.Value
    }
    if ($null -ne $plainBytes) { [Array]::Clear($plainBytes, 0, $plainBytes.Length) }
    $credentials = $null
    try {
        $report.finishedAt = [DateTime]::UtcNow.ToString('o')
        $report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
    } finally {
        $lock.Dispose()
    }
}
Write-Host "PASSED: incremental SharePoint backup verified. Private report: $reportPath"
Write-Host 'SharePoint documents only; Supabase, Infomaniak and restore testing are not included.'
