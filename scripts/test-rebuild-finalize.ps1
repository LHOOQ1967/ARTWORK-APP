param(
    [switch]$Execute,
    [switch]$Commit,
    [string]$PlanDirectory = 'C:\Users\philippe\.copilot\session-state\8b06ba8f-3573-42b0-90d6-0d4a4df6df8e\files',
    [string]$ReportShare = '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde',
    [string]$Container = 'supabase_db_artmuse-node24-plan-178a3469'
)

# Finalizes the rebuilt schema of the isolated test project sontvcvvtftvivysiccg
# ONLY: revalidates effective permissions, creates the private thumbnail bucket
# and its restrictive Storage policy, and records the 93 repository migrations
# in Supabase migration history. The SQL must be byte-identical to the scripts
# rehearsed in the local laboratory on 29 November 2026. Default run prepares a
# private report directory without connecting. -Execute runs the ROLLBACK
# rehearsal remotely; -Execute -Commit applies after interactive confirmation.

$ErrorActionPreference = 'Stop'
$targetProject = 'sontvcvvtftvivysiccg'
$expected = @{
    'finalize-rollback.sql' = '5491020fea5b6590d5cd0b475bd9d3cc3c14470f1ce72f9642d677de35dec4de'
    'finalize-commit.sql'   = 'eb597cf0341f5ed140dc70ff1fe2cb22ac7298b8e264db17ab0fb60a470aa548'
}
foreach ($name in $expected.Keys) {
    $path = Join-Path $PlanDirectory $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing rehearsed script: $path" }
    $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $expected[$name]) {
        throw "Fingerprint mismatch for ${name}: the file differs from the rehearsed script. Nothing was applied."
    }
}
$running = docker inspect --format '{{.State.Running}}' $Container 2>$null
if ($LASTEXITCODE -ne 0 -or $running -ne 'true') {
    throw "Laboratory container '$Container' is not running. Start it with 'npx supabase db start' in the plan directory; its psql client is required."
}
if (-not (Test-Path -LiteralPath $ReportShare)) { throw "Report share is not reachable: $ReportShare" }

$candidateName = if ($Commit) { 'finalize-commit.sql' } else { 'finalize-rollback.sql' }
$mode = if ($Commit) { 'COMMIT' } else { 'ROLLBACK rehearsal' }
$directory = Join-Path $ReportShare ('schema-finalize-test-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $directory | Out-Null
Copy-Item -LiteralPath (Join-Path $PlanDirectory $candidateName) -Destination (Join-Path $directory $candidateName)
$report = [ordered]@{
    targetProject = $targetProject
    mode = $mode
    candidate = $candidateName
    candidateSHA256 = $expected[$candidateName]
    executed = $false
    passed = $false
    startedAt = [DateTime]::UtcNow.ToString('o')
}
$reportPath = Join-Path $directory 'result.json'
$report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
Write-Host "Prepared private report directory: $directory"
Write-Host "Mode: $mode. Script fingerprint verified against the 29 November laboratory rehearsal."
Write-Host 'The script refuses any target that does not match the rebuilt schema or that already has migration history or thumbnail Storage objects.'
if (-not $Execute) {
    Write-Host 'PREPARED ONLY: no database connection was made. Run with -Execute for the remote rollback rehearsal, then -Execute -Commit to apply.'
    return
}
if ($Commit) {
    Write-Host 'COMMIT mode permanently finalizes the isolated test project. Production is never targeted by this script.'
    $confirmation = Read-Host "Type the test project reference ($targetProject) to proceed"
    if ($confirmation -ne $targetProject) { throw 'Confirmation mismatch; nothing was applied.' }
}
docker cp (Join-Path $PlanDirectory $candidateName) "${Container}:/tmp/remote-finalize.sql"
if ($LASTEXITCODE -ne 0) { throw 'Failed to stage the script in the laboratory container.' }
$connection = "host=aws-0-eu-west-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.$targetProject sslmode=require connect_timeout=20 application_name=artmuse_schema_finalize"
Write-Host "Target: artmuse-restore-test ($targetProject). Enter ONLY its test password at the prompt."
docker exec -it $Container psql "--dbname=$connection" --password --no-psqlrc --pset=pager=off --set=ON_ERROR_STOP=1 --log-file=/tmp/remote-finalize.log --file=/tmp/remote-finalize.sql
$code = $LASTEXITCODE
docker cp "${Container}:/tmp/remote-finalize.log" (Join-Path $directory 'remote-finalize.log') | Out-Null
$report.executed = $true
$report.passed = ($code -eq 0)
$report.finishedAt = [DateTime]::UtcNow.ToString('o')
$report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
if ($code -ne 0) {
    throw "Remote $mode failed (exit $code). The transaction was not committed. Inspect the private log in $directory."
}
if ($Commit) {
    Write-Host 'PASSED: permissions revalidated, thumbnail bucket/policy created and 93 migrations recorded on the isolated test project. Keep the Data API disabled until application-level validation is approved.'
} else {
    Write-Host 'PASSED: the finalization ran remotely and rolled back without permanent changes. Review the private log, then rerun with -Execute -Commit to apply.'
}
