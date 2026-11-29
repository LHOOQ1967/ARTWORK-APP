param(
    [switch]$Execute,
    [switch]$Commit,
    [string]$PlanDirectory = 'C:\Users\philippe\.copilot\session-state\178a3469-1c7b-4422-9a2a-db21c9d6e54b\files',
    [string]$ReportShare = '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde',
    [string]$Container = 'supabase_db_artmuse-node24-plan-178a3469'
)

# Applies the laboratory-rehearsed schema rebuild candidate to the isolated
# test project sontvcvvtftvivysiccg ONLY. The SQL must be byte-identical to
# the scripts that passed the local rehearsal on 29 November 2026; any other
# content is refused. Default run prepares a private report directory without
# connecting. -Execute runs the ROLLBACK rehearsal remotely (no permanent
# change). -Execute -Commit applies the COMMIT variant after an explicit
# interactive confirmation of the target project reference.

$ErrorActionPreference = 'Stop'
$targetProject = 'sontvcvvtftvivysiccg'
$expected = @{
    'trial-candidate-rollback.sql' = '898204f4ab5d6da3e3a5adc9e78b7ae60dff773753c5b7078bb5535f0871f7a0'
    'trial-candidate-commit.sql'   = 'e14018237f71db7549ac721ec2a72891aa7e6358d12d9c4e377eecad3839b871'
}
foreach ($name in $expected.Keys) {
    $path = Join-Path $PlanDirectory $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing rehearsed candidate: $path" }
    $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $expected[$name]) {
        throw "Fingerprint mismatch for ${name}: the file differs from the rehearsed candidate. Nothing was applied."
    }
}
$running = docker inspect --format '{{.State.Running}}' $Container 2>$null
if ($LASTEXITCODE -ne 0 -or $running -ne 'true') {
    throw "Laboratory container '$Container' is not running. Start it with 'npx supabase db start' in the plan directory; its psql client is required."
}
if (-not (Test-Path -LiteralPath $ReportShare)) { throw "Report share is not reachable: $ReportShare" }

$candidateName = if ($Commit) { 'trial-candidate-commit.sql' } else { 'trial-candidate-rollback.sql' }
$mode = if ($Commit) { 'COMMIT' } else { 'ROLLBACK rehearsal' }
$directory = Join-Path $ReportShare ('schema-rebuild-test-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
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
Write-Host "Mode: $mode. Candidate fingerprint verified against the 29 November laboratory rehearsal."
Write-Host 'The candidate refuses any target whose state differs from the prepared test project (non-empty tables, existing views or triggers, Auth users or Storage objects abort before any change).'
if (-not $Execute) {
    Write-Host 'PREPARED ONLY: no database connection was made. Run with -Execute for the remote rollback rehearsal, then -Execute -Commit to apply.'
    return
}
if ($Commit) {
    Write-Host 'COMMIT mode permanently rebuilds the schema of the isolated test project. Production is never targeted by this script.'
    $confirmation = Read-Host "Type the test project reference ($targetProject) to proceed"
    if ($confirmation -ne $targetProject) { throw 'Confirmation mismatch; nothing was applied.' }
}
docker cp (Join-Path $PlanDirectory $candidateName) "${Container}:/tmp/remote-candidate.sql"
if ($LASTEXITCODE -ne 0) { throw 'Failed to stage the candidate in the laboratory container.' }
$connection = "host=aws-0-eu-west-1.pooler.supabase.com port=5432 dbname=postgres user=postgres.$targetProject sslmode=require connect_timeout=20 application_name=artmuse_schema_rebuild"
Write-Host "Target: artmuse-restore-test ($targetProject). Enter ONLY its test password at the prompt."
docker exec -it $Container psql "--dbname=$connection" --password --no-psqlrc --pset=pager=off --set=ON_ERROR_STOP=1 --log-file=/tmp/remote-candidate.log --file=/tmp/remote-candidate.sql
$code = $LASTEXITCODE
docker cp "${Container}:/tmp/remote-candidate.log" (Join-Path $directory 'remote-candidate.log') | Out-Null
$report.executed = $true
$report.passed = ($code -eq 0)
$report.finishedAt = [DateTime]::UtcNow.ToString('o')
$report | ConvertTo-Json | Set-Content -LiteralPath $reportPath -Encoding UTF8
if ($code -ne 0) {
    throw "Remote $mode failed (exit $code). The transaction was not committed. Inspect the private log in $directory."
}
if ($Commit) {
    Write-Host 'PASSED: the rehearsed schema rebuild was committed on the isolated test project. Record the 22 November migrations in Supabase migration history and keep the Data API disabled until permissions are revalidated.'
} else {
    Write-Host 'PASSED: the full candidate ran remotely and rolled back without permanent changes. Review the private log, then rerun with -Execute -Commit to apply.'
}
