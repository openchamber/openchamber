$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'machine.ps1')
$root = Get-LabPath 'nativeState'
$job = Get-LabPath 'proof'
$logs = "$job\logs"
$out = "$job\out"
$ev = "$job\evidence"
$source = "$job\source"
$nsh = "$source\packages\nsh"
$electron = "$source\packages\electron"
$payload = "$job\payload"
$tarballs = "$job\tarballs"
$cli = "$job\nsh-home\nsh-0.9.0\bin\nsh.exe"
$zip = "$out\OpenChamber NSH Test.zip"
$name = 'OpenChamber NSH Test'
$env:NO_COLOR = '1'

function Checked($Executable, [string[]]$Arguments) {
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Executable failed ($LASTEXITCODE): $Arguments" }
}

function Stage($Label) {
  "$([DateTime]::UtcNow.ToString('o'))`t$Label" | Add-Content -LiteralPath "$logs\stages.tsv"
}
function Digest($Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function RunTimed($Exe, [string[]]$Arguments, [int]$TimeoutMs) {
  $o = "$job\tmp\smoke.out"; $e = "$job\tmp\smoke.err"
  if (Test-Path -LiteralPath $o) { Remove-Item -LiteralPath $o -Force }
  if (Test-Path -LiteralPath $e) { Remove-Item -LiteralPath $e -Force }
  $quoted = $Arguments | ForEach-Object { '"' + $_ + '"' }
  $p = Start-Process -FilePath $Exe -ArgumentList $quoted -NoNewWindow -PassThru -RedirectStandardOutput $o -RedirectStandardError $e
  $null = $p.Handle
  if (!$p.WaitForExit($TimeoutMs)) {
    & taskkill.exe /PID $p.Id /T /F | Out-Null
    if (!$p.WaitForExit(10000)) { throw "Smoke timeout and kill failed: $Exe" }
    throw "Smoke timeout: $Exe $Arguments"
  }
  $out = ''; $err = ''
  if (Test-Path -LiteralPath $o) { $out = (Get-Content -LiteralPath $o -Raw -ErrorAction SilentlyContinue) }
  if (Test-Path -LiteralPath $e) { $err = (Get-Content -LiteralPath $e -Raw -ErrorAction SilentlyContinue) }
  return @{ code = $p.ExitCode; out = $out; err = $err }
}

if ((Get-Content -LiteralPath "$root\active\owner") -cne (Get-Content -LiteralPath "$job\owner.txt")) {
  throw 'No owned Windows admission'
}
[IO.Directory]::CreateDirectory($out) | Out-Null
if ((Digest "$job\inputs\tree-ad80162f.tar.gz") -cne '8a5fa1619c29fc8f6b6fb7b43228b31d1d7b0256b6b36fb0728c921ab1446333') { throw 'Wrong tree archive' }
if ((Digest "$cli") -cne '7da11e1ff4d69dc2ccda9e7941a9d8311aa7938c22ddd95262f525dfd540971e') { throw 'Wrong CLI binary' }
if ((Digest "$source\packages\nsh\nsh.json") -cne '46413464b7c3185d9149ce9d71ddec4534cedc5925842d52f276b54dcc61df4f') { throw 'Wrong tree nsh.json' }
if ((Digest "$source\packages\nsh\nsh-rust.lock") -cne '7bdb7ea4cd30eab891288cdf415da2be53dd2fbef3780257a45272ff0dad950a') { throw 'Wrong tree nsh-rust.lock' }
if ((Digest "$source\packages\nsh\patches\nsh\crates") -cne '99c842b06ddaeba0b6cde1a65dfc2c0baf76f65de74bd1d8c3aec01439057bd0') { throw 'Wrong tree crates series' }
$node = (Get-Item -LiteralPath "$root\bin\node.exe").FullName
$cacheDest = "$source\packages\electron\.cache\opencode-server"
if (!(Test-Path -LiteralPath $cacheDest)) {
  New-Item -ItemType Directory -Path (Split-Path -Parent $cacheDest) -Force | Out-Null
  Copy-Item -LiteralPath "$job\warm\opencode-server" -Destination $cacheDest -Recurse
}
Stage 'start'

# Stage external packager over the tree's own stage-server.mjs only.
$overlayArchive = "$job\inputs\packager-00a08ed5b6.tar"
if ((Digest $overlayArchive) -cne 'e2290e8845731d3a02f8f607aa81cdbf6e7ec1bbb6949e65be8d3fd1a08ecf87') { throw 'Wrong external packager archive' }
$files = @(
  'packages/nsh/tools/desktop/package-windows.mjs',
  'packages/nsh/tools/desktop/stage-server.mjs',
  'packages/nsh/tools/desktop/windows-package-schemes.mjs'
)
$members = @(Checked tar.exe @('-tf', $overlayArchive) | Where-Object { $_ -and !($_.EndsWith('/')) })
if (Compare-Object $files $members) { throw 'Unexpected external packager files' }
$overlay = "$nsh\.nsh\proof-packager"
New-Item -ItemType Directory -Path $overlay -Force | Out-Null
Checked tar.exe (@('-xf', $overlayArchive, '-C', $overlay, '--strip-components', '4', '--') + $files)
Copy-Item -LiteralPath "$nsh\tools\desktop\stage-server.mjs" -Destination "$overlay\stage-server.mjs" -Force
if ((Digest "$overlay\package-windows.mjs") -cne '61d785e2d9a587188628cd6ddb2492cdea5e64bc4f387fb790801c1cdfcfbc54') { throw 'Wrong package-windows.mjs' }
if ((Digest "$overlay\windows-package-schemes.mjs") -cne 'f9f6b8f919f0c4788e3a59f2af296d0210904e405c269e04da1d7eb4780624ba') { throw 'Wrong windows-package-schemes.mjs' }
if ((Digest "$overlay\stage-server.mjs") -cne '8ab91a04ca492beb26dbf968716eccdb8b211fe2781dcef82585e159b82e3f90') { throw 'Wrong tree stage-server.mjs' }
Stage 'packager-overlay'

if (Test-Path -LiteralPath $payload) {
  Checked $LabPython @('-EsB', "$PSScriptRoot\artifacts.py", 'resume', $job)
  Stage 'resume-server-payload-present'
} else {
  Checked $LabPython @('-EsB', "$PSScriptRoot\artifacts.py", 'workspace', $job)
  # Install locked dependencies offline into the isolated extracted tree.
  Set-Location $source
  Checked bun @('install', '--offline', '--frozen-lockfile', '--ignore-scripts')
  Checked bun @('run', '--cwd', 'packages/sdk', 'build')
  Checked bun @('run', '--cwd', 'packages/account-core', 'build')
  Stage 'bun-install-and-core-builds'

  # Own sidecar server payload from this exact tree.
  New-Item -ItemType Directory -Path $payload, $tarballs -Force | Out-Null
  Set-Location $electron
  Checked bun @('run', 'build:web-assets')
  Checked bun @('--preload', "$job\inputs\no-fetch.mjs", './scripts/prepare-opencode-server.mjs')
  Checked bun @('run', 'bundle:main')
  Copy-Item -LiteralPath $node -Destination "$payload\node.exe"
  Copy-Item -LiteralPath "$electron\dist-bundle\service.mjs", "$electron\dist-bundle\server-build.json" -Destination $payload
  Copy-Item -LiteralPath "$electron\resources\web-dist" -Destination "$payload\web" -Recurse
  Copy-Item -LiteralPath "$electron\resources\opencode-server" -Destination "$payload\opencode-server" -Recurse
  Copy-Item -LiteralPath "$source\packages\web\build\server\built-in-extensions" -Destination "$payload\built-in-extensions" -Recurse
  Set-Location "$source\packages\sdk"
  Checked bun @('pm', 'pack', '--ignore-scripts', '--destination', $tarballs)
  Set-Location "$source\packages\web"
  Checked bun @('pm', 'pack', '--ignore-scripts', '--destination', $tarballs)
  $sdk = @(Get-ChildItem -LiteralPath $tarballs -Filter 'openchamber-sdk-*.tgz')
  $web = @(Get-ChildItem -LiteralPath $tarballs -Filter 'openchamber-web-*.tgz')
  if ($sdk.Count -ne 1 -or $web.Count -ne 1) { throw 'Expected one packed SDK and web package' }
  Set-Location $payload
  $manifest = @{private=$true; type='module'; dependencies=@{
    '@openchamber/web'=('file:' + $web[0].FullName.Replace('\','/'));
    '@openchamber/sdk'=('file:' + $sdk[0].FullName.Replace('\','/'))
  }}
  [IO.File]::WriteAllText("$payload\package.json", ($manifest | ConvertTo-Json -Depth 4))
  Checked bun @('install', '--offline', '--production', '--ignore-scripts', '--linker', 'hoisted')
  Checked $LabPython @('-EsB', "$PSScriptRoot\artifacts.py", 'seal', $job)
  Stage 'server-payload-built'
}

# Server payload-only version checks with deadlines (no server launch).
$nodeSmoke = RunTimed "$payload\node.exe" @('--version') 30000
if ($nodeSmoke.code -ne 0) { throw "Sidecar node --version failed ($($nodeSmoke.code)): $($nodeSmoke.err)" }
$serveSmoke = RunTimed "$payload\node.exe" @("$payload\opencode-server\serve.mjs", '--version') 60000
if ($serveSmoke.code -ne 0) { throw "opencode-server --version failed ($($serveSmoke.code)): $($serveSmoke.err)" }
@("node_version=$($nodeSmoke.out.Trim())", "serve_version=$($serveSmoke.out.Trim())") | Set-Content -LiteralPath "$logs\payload-smoke.txt"
Stage 'server-payload-smoke'

# Generate patched NSH crates from this tree and prepare the generated runner workspace.
Set-Location $nsh
$nshVersion = & "$env:NSH_GIT_BIN\bash.exe" "$PSScriptRoot\win-nsh.sh" --version
if ($LASTEXITCODE -ne 0) { throw "win-nsh.sh --version failed ($LASTEXITCODE)" }
$nshVersion | Set-Content -LiteralPath "$logs\nsh-version.txt"
$config = Get-Content -LiteralPath "$nsh\.cargo\config.toml" -Raw
if (!$config.Contains($job.Replace('\','/') + '/nsh-home/nsh-patched-0.9.0/') -or $config -cnotmatch 'nsh-windows-app') {
  throw 'Generated Cargo config does not point at private patched crates or nsh-windows-app'
}
if (!(Test-Path -LiteralPath "$nsh\.nsh\rust\Cargo.lock")) { throw 'Generated runner workspace lock missing' }
if ((Digest "$nsh\.nsh\rust\Cargo.lock") -cne '7bdb7ea4cd30eab891288cdf415da2be53dd2fbef3780257a45272ff0dad950a') { throw 'Generated runner lock differs from tree nsh-rust.lock' }
Stage 'patched-crates-and-runner-lock'

# Package Windows app + staged own server payload, or resume final archive/verify from an already staged build.
if (Test-Path -LiteralPath $zip) {
  Stage 'resume-existing-zip'
} else {
  $nativeRoot = $null
  foreach ($d in @(Get-ChildItem -LiteralPath $out -Directory -Force)) {
    if ($d.Name -notlike '.nsh-windows-*') { continue }
    $appRoot = Join-Path $d.FullName ("native\" + $name)
    if ((Test-Path -LiteralPath (Join-Path $appRoot 'openchamber-server\service.mjs')) -and
        (Test-Path -LiteralPath (Join-Path $appRoot 'nsh\app.json')) -and
        (Test-Path -LiteralPath (Join-Path $appRoot ($name + '.exe')))) {
      $nativeRoot = $d.FullName; break
    }
  }
  if ($nativeRoot) {
    Stage "resume-staged-packaging-$($nativeRoot | Split-Path -Leaf)"
    $portablePartial = Join-Path $nativeRoot 'portable.zip'
    if (Test-Path -LiteralPath $portablePartial) { Remove-Item -LiteralPath $portablePartial -Force }
    Checked tar.exe @('-a', '-cf', $portablePartial, '-C', (Join-Path $nativeRoot 'native'), '--', $name)
    Copy-Item -LiteralPath $portablePartial -Destination $zip
    if (!(Test-Path -LiteralPath $zip)) { throw 'Resumed packager did not create ZIP' }
    Stage 'package-windows-resumed'
  } else {
    $packageArgs = @("$overlay\package-windows.mjs", $cli, $payload, $zip) | ForEach-Object { '"' + $_ + '"' }
    $packager = Start-Process -FilePath $node -ArgumentList $packageArgs -WorkingDirectory $nsh `
      -RedirectStandardOutput "$logs\package.log" -RedirectStandardError "$ev\package-run.err" `
      -WindowStyle Hidden -PassThru
    $null = $packager.Handle
    $packager.WaitForExit()
    if ($packager.ExitCode -ne 0) { throw "Windows packager failed ($($packager.ExitCode))" }
    if (!(Test-Path -LiteralPath $zip)) { throw 'Packager did not create ZIP' }
    Stage 'package-windows'
  }
}

$selectionLogs = @("$logs\package.log")
if (Test-Path -LiteralPath "$ev\package-run.err") { $selectionLogs += "$ev\package-run.err" }
$selected = @(Select-String -LiteralPath $selectionLogs -Pattern 'selected split-capable Windows runner (.+)$')
if ($selected.Count -ne 1) { throw 'Missing selected split-capable Windows runner receipt' }
$runner = (Resolve-Path -LiteralPath $selected[0].Matches[0].Groups[1].Value.Trim()).Path
if (!$runner.StartsWith("$job\runner-target\", [StringComparison]::OrdinalIgnoreCase)) { throw "Unexpected runner path: $runner" }

# Extract and independently verify package.
Checked $LabPython @('-EsB', "$PSScriptRoot\extract.py", $zip, "$job\portable")
$app = "$job\portable\$name"
$verifyOut = "$out\package.verified.json"
$verifyErrLog = ''
if (Test-Path -LiteralPath "$ev\package-run.err") { $verifyErrLog = "$ev\package-run.err" }
& $node "$PSScriptRoot\verify-windows.mjs" $runner $app $cli $zip $verifyOut $payload "$logs\package.log" $verifyErrLog | Tee-Object -FilePath "$logs\verify.log"
if ($LASTEXITCODE -ne 0) { throw "Package verification failed ($LASTEXITCODE)" }
if (!(Test-Path -LiteralPath $verifyOut)) { throw 'Missing package verification receipt' }
Stage 'verified'

$selectedLine = $selected[0].Line.Trim()
$payloadCount = (Get-ChildItem -LiteralPath "$payload" -Recurse -File | Measure-Object).Count
$rows = @()
$rows += "finished_at_utc`t$([DateTime]::UtcNow.ToString('o'))"
$rows += "tree`tad80162f4a9542c5c01107b6ef5556d1a036c0e0"
$rows += "tree_archive_sha256`t8a5fa1619c29fc8f6b6fb7b43228b31d1d7b0256b6b36fb0728c921ab1446333"
$rows += "cli_path`t$cli"
$rows += "cli_sha256`t$(Digest $cli)"
$rows += "selected_runner`t$selectedLine"
$rows += "runner_sha256`t$(Digest $runner)"
$rows += "packaged_exe`t$app\$name.exe"
$rows += "packaged_exe_sha256`t$(Digest "$app\$name.exe")"
$rows += "zip_path`t$zip"
$rows += "zip_sha256`t$(Digest $zip)"
$rows += "server_payload_files`t$payloadCount"
$rows += "result`tPASS"
$rows | Set-Content -LiteralPath "$out\package.tsv" -Encoding UTF8
$rows | ForEach-Object { Write-Output $_ }
Write-Output 'PACKAGE_COMPLETE_PASS'
