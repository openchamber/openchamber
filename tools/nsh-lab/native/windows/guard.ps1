param(
  [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ManifestSha256,
  [string]$Name = 'seal-win-ad80162f',
  [ValidateRange(1, 240)][int]$Minutes = 120
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'machine.ps1')
$root = Get-LabPath 'nativeState'
$job = Get-LabPath 'proof'
$ev = "$job\evidence"
$logs = "$job\logs"
$lock = "$root\active"
$expected = [ordered]@{
  'inputs\tree-ad80162f.tar.gz' = '8a5fa1619c29fc8f6b6fb7b43228b31d1d7b0256b6b36fb0728c921ab1446333'
  'inputs\packager-00a08ed5b6.tar' = 'e2290e8845731d3a02f8f607aa81cdbf6e7ec1bbb6949e65be8d3fd1a08ecf87'
  'inputs\no-fetch.mjs' = '02b3a63a9dc786a4510d6c4df9ffa45a79976073ab3e6b76383dfdb2b55d6119'
  'nsh-home\nsh-0.9.0\bin\nsh.exe' = '7da11e1ff4d69dc2ccda9e7941a9d8311aa7938c22ddd95262f525dfd540971e'
}

if (Test-Path -LiteralPath $lock) { throw 'Existing occupied Windows slot' }
$memory = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory
$systemFree = (Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))).Free
$jobFree = (Get-Item -LiteralPath $job).PSDrive.Free
if ($systemFree -lt 8GB -or $jobFree -lt 45GB -or $memory -lt (6GB/1KB)) {
  throw "Windows build admission: system=$systemFree job=$jobFree memoryKiB=$memory"
}
if (Get-Process cargo,rustc -ErrorAction SilentlyContinue) { throw 'Native build already active' }
foreach ($rel in $expected.Keys) {
  $p = Join-Path $job $rel
  if (!(Test-Path -LiteralPath $p)) { throw "Missing input: $rel" }
  if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expected[$rel]) {
    throw "Bad input: $rel"
  }
}
if (Test-Path -LiteralPath "$job\out\package.verified.json") { throw 'Existing package receipt in job' }

$owner = "$PID $Name $([DateTime]::UtcNow.ToString('o'))"
$claim = "$root\.claim-$([Guid]::NewGuid().ToString('N'))"
$stageLock = Enter-StageLock $root
[IO.Directory]::CreateDirectory($claim) | Out-Null
try {
  [IO.File]::WriteAllText("$claim\owner", "$owner`r`n")
  [IO.Directory]::Move($claim, $lock)
} finally {
  $stageLock.Dispose()
  if (Test-Path -LiteralPath "$claim\owner") { Remove-Item -LiteralPath "$claim\owner" }
  if (Test-Path -LiteralPath $claim) { [IO.Directory]::Delete($claim) }
}

$child = $null
$code = 1
try {
  New-Item -ItemType Directory -Path "$job\logs", "$job\tmp", $ev -Force | Out-Null
  if (!(Test-Path -LiteralPath "$job\owner.txt")) {
    & $LabPython -EsB "$PSScriptRoot\artifacts.py" verify $job "$root\cache-seed" $ManifestSha256
    if ($LASTEXITCODE -ne 0) { throw 'Unverified workspace caches' }
    [IO.File]::WriteAllText("$ev\cache.sha256", $ManifestSha256)
  } elseif ([IO.File]::ReadAllText("$ev\cache.sha256") -ne $ManifestSha256) {
    throw 'Cache manifest changed during resume'
  }
  $owner | Set-Content "$job\owner.txt"
  Set-PrivateEnvironment "$job\home" "$root\bin" -Build
  $env:NSH_PYTHON_BIN = Split-Path -Parent $LabPython
  $env:NSH_JOB = $job
  $env:NSH_RUSTUP = Get-LabPath 'rustup'
  $env:NSH_BIN = Join-Path $root 'bin'
  $env:NSH_GIT_BIN = Get-LabPath 'gitBin'
  $env:NSH_VSDEV = Get-LabPath 'vsDevCmd'
  if ($env:NSH_VSDEV.Contains('%') -or $PSScriptRoot.Contains('%')) {
    throw 'Command processor paths cannot contain percent signs'
  }
  $child = Start-Process -FilePath $env:ComSpec -ArgumentList "/d /v:off /s /c `"`"$PSScriptRoot\build.cmd`"`"" -WindowStyle Hidden `
    -WorkingDirectory $job -PassThru -RedirectStandardOutput "$logs\build.log" -RedirectStandardError "$logs\build.err"
  $null = $child.Handle
  "$PID`t$($child.Id)`t$($child.StartTime.ToUniversalTime().ToString('o'))" | Tee-Object -FilePath "$ev\claim.tsv"
  if (!$child.WaitForExit($Minutes * 60 * 1000)) { throw 'Build deadline exceeded' }
  $code = $child.ExitCode
  if ($null -eq $code) { $code = 1 }
  if ($code -eq 0 -and !(Test-Path "$job\out\package.verified.json")) { $code = 1 }
} finally {
  if ($child -and !$child.HasExited) {
    & taskkill.exe /PID $child.Id /T /F
    if (!$child.WaitForExit(10000)) { throw 'Build still running; retaining guard' }
  }
  Release-BuildSlot $lock $owner
  $stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')
  "$([DateTime]::UtcNow.ToString('o'))`treleased`t$code`t$stamp" | Tee-Object -FilePath "$ev\release.tsv"
  if ($code -ne 0) {
    if (Test-Path "$logs\build.err") { Get-Content "$logs\build.err" -Tail 40 }
    if (Test-Path "$logs\build.log") { Get-Content "$logs\build.log" -Tail 40 }
  }
}
exit $code
