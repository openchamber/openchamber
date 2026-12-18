param([Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ManifestSha256)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'machine.ps1')
$root = Get-LabPath 'nativeState'
$job = Get-LabPath 'proof'
$slot = Enter-StageLock $root
try {
    if (Test-Path -LiteralPath "$root\active") { throw 'Build slot occupied' }
    if (Test-Path -LiteralPath "$job\owner.txt") { throw 'Use a fresh packaging workspace' }
    & $LabPython -EsB "$PSScriptRoot\artifacts.py" stage $job "$root\cache-seed" $ManifestSha256
    if ($LASTEXITCODE -ne 0) { throw 'Cache staging failed' }
} finally {
    $slot.Dispose()
}
