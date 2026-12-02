param(
    [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$directory = 'C:\Program Files\ArtMuseTools\BackupSecrets'
$path = Join-Path $directory 'sharepoint-backup.dpapi.json'
if ($env:COMPUTERNAME -ne 'SERVEUR') {
    throw 'Run this script on SERVEUR only. Machine-bound secrets cannot be deployed from another computer.'
}
Add-Type -AssemblyName System.Security
$serviceSid = ([System.Security.Principal.NTAccount]::new('BLONDEAU\svc_artmuse_backup')).Translate([System.Security.Principal.SecurityIdentifier]).Value
$allowed = @('S-1-5-18', 'S-1-5-32-544', $serviceSid)

function Assert-PrivateAcl([string]$ItemPath, [switch]$RequireProtected) {
    $acl = Get-Acl -LiteralPath $ItemPath -ErrorAction Stop
    if ($RequireProtected -and -not $acl.AreAccessRulesProtected) {
        throw 'Secret directory must have protected inheritance.'
    }
    $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
    if (@($rules).Count -eq 0) { throw 'No secret access rules found.' }
    foreach ($rule in $rules) {
        if ($rule.IdentityReference.Value -notin $allowed -or $rule.AccessControlType -ne 'Allow') {
            throw 'Unexpected secret permissions. Stop and review the ACL before entering credentials.'
        }
        $readOnlyRights = [System.Security.AccessControl.FileSystemRights]::ReadAndExecute -bor
            [System.Security.AccessControl.FileSystemRights]::Synchronize
        if ($rule.IdentityReference.Value -eq $serviceSid -and
            ($rule.FileSystemRights -band $readOnlyRights) -ne $rule.FileSystemRights) {
            throw 'The service account must have only read/execute access to secrets.'
        }
    }
}

Assert-PrivateAcl $directory -RequireProtected
if ($VerifyOnly) {
    Assert-PrivateAcl $path
    $envelope = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
    if ($envelope.version -ne 1 -or $envelope.machine -ne 'SERVEUR' -or
        $envelope.scope -ne 'LocalMachine' -or $envelope.purpose -ne 'sharepoint-backup') {
        throw 'Unexpected encrypted secret file.'
    }
    $plainBytes = $null
    try {
        $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect(
            [Convert]::FromBase64String($envelope.ciphertext), $null,
            [System.Security.Cryptography.DataProtectionScope]::LocalMachine)
        $credentials = [System.Text.Encoding]::UTF8.GetString($plainBytes) | ConvertFrom-Json
        if ([string]::IsNullOrWhiteSpace($credentials.tenantId) -or
            [string]::IsNullOrWhiteSpace($credentials.clientId) -or
            [string]::IsNullOrWhiteSpace($credentials.clientSecret) -or
            [string]::IsNullOrWhiteSpace($credentials.siteId)) {
            throw 'Decrypted secrets are incomplete.'
        }
        Write-Host 'VERIFIED: machine-bound SharePoint secrets decrypt successfully. Values were not displayed. Remote authentication is NOT tested.'
    } finally {
        if ($null -ne $plainBytes) { [Array]::Clear($plainBytes, 0, $plainBytes.Length) }
        $credentials = $null
    }
    return
}
if (Test-Path -LiteralPath $path) {
    throw 'Secrets already exist. No overwrite allowed; review rotation separately or run with -VerifyOnly.'
}
$guid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
Write-Host 'Enter the PRODUCTION Microsoft Graph application credentials from the professional vault.'
Write-Host 'Identifiers are entered in clear text; only the client secret is masked.'
Write-Host 'Nothing will connect to Microsoft or activate any task.'
$tenantId = (Read-Host 'SharePoint tenant ID (GUID)').Trim()
$clientId = (Read-Host 'SharePoint client ID (GUID)').Trim()
$siteId = (Read-Host 'SharePoint site ID (<hostname>,<guid>,<guid>)').Trim()
if ($tenantId -notmatch "^$guid$") { throw 'Tenant ID must be a GUID.' }
if ($clientId -notmatch "^$guid$") { throw 'Client ID must be a GUID.' }
if ($siteId -notmatch "^[a-z0-9.-]+,$guid,$guid$") {
    throw 'Site ID must be "<hostname>,<site-collection-guid>,<web-guid>".'
}
$secret = Read-Host 'SharePoint client secret (press Enter alone to read it from the clipboard)' -AsSecureString
$secretPointer = [IntPtr]::Zero
$plainBytes = $null
try {
    $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    $clientSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    if ([string]::IsNullOrWhiteSpace($clientSecret)) {
        $clientSecret = (Get-Clipboard -Raw).Trim()
        Set-Clipboard -Value ' '
        Write-Host 'Client secret read from the clipboard; the clipboard was cleared.'
    }
    if ([string]::IsNullOrWhiteSpace($clientSecret)) { throw 'The client secret is required.' }
    $json = [ordered]@{
        tenantId = $tenantId; clientId = $clientId
        clientSecret = $clientSecret; siteId = $siteId
    } | ConvertTo-Json -Compress
    $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $encrypted = [System.Security.Cryptography.ProtectedData]::Protect(
        $plainBytes, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine)
    $envelope = [ordered]@{
        version = 1; machine = 'SERVEUR'; scope = 'LocalMachine'
        purpose = 'sharepoint-backup'; createdAt = [DateTime]::UtcNow.ToString('o')
        ciphertext = [Convert]::ToBase64String($encrypted)
    } | ConvertTo-Json
    $stream = [System.IO.File]::Open($path, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($envelope)
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush($true)
    } finally {
        $stream.Dispose()
    }
    Assert-PrivateAcl $path
    Write-Host 'SAVED: SharePoint secrets encrypted with SERVEUR LocalMachine DPAPI. Run -VerifyOnly next.'
    Write-Host 'Keep original credentials in the professional vault. This file alone cannot recover secrets on another server.'
} finally {
    if ($secretPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer) }
    if ($null -ne $plainBytes) { [Array]::Clear($plainBytes, 0, $plainBytes.Length) }
    $clientSecret = $null
    $json = $null
    $secret.Dispose()
}
