# Run in a target-specific VS Developer PowerShell on a Windows build machine.
param(
  [Parameter(Mandatory)][string]$WindowsVersion,
  [Parameter(Mandatory)][string]$ToolsVersion,
  [Parameter(Mandatory)][string]$Native,
  [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{64}$')][string]$ManifestSHA256,
  [Parameter(Mandatory)][string]$Output,
  [ValidateSet('x64', 'arm64', IgnoreCase = $false)][string]$Arch = 'arm64'
)
$ErrorActionPreference = 'Stop'
if ($env:VSCMD_ARG_TGT_ARCH -ne $Arch -or
    $env:WindowsSDKVersion.TrimEnd('\') -ne $WindowsVersion -or
    $env:VCToolsVersion -ne $ToolsVersion) {
  throw "Select the approved Windows SDK and MSVC tools for $Arch"
}
$manifest = Join-Path $Native 'SHA256SUMS'
if ((Get-FileHash -LiteralPath $manifest -Algorithm SHA256).Hash -ne $ManifestSHA256) {
  throw 'The Windows native release differs from the approved manifest'
}
$rows = Get-Content -LiteralPath $manifest
$d = New-Item -ItemType Directory -Path $Output
$include = New-Item -ItemType Directory -Path (Join-Path $d.FullName 'include')
$header = Join-Path $include.FullName 'libocgittransport.h'
Copy-Item -LiteralPath (Join-Path $Native 'libocgittransport.h') -Destination $header
$hash = (Get-FileHash -LiteralPath $header -Algorithm SHA256).Hash.ToLowerInvariant()
if ($rows -cnotcontains "$hash  libocgittransport.h") { throw 'Unverified native file: libocgittransport.h' }
$machine = if ($Arch -eq 'arm64') { 0xaa64 } else { 0x8664 }
$dll = New-Item -ItemType Directory -Path (Join-Path $d.FullName "dll\$Arch") -Force
foreach ($name in @('git2', "libcrypto-3-$Arch", 'libsodium-23', 'oc_kokoro', 'ocgittransport',
    'onnxruntime', 'onnxruntime_providers_shared', 'sherpa-onnx-c-api', 'sqlite3')) {
  $file = "$name.dll"
  $dest = Join-Path $dll.FullName $file
  Copy-Item -LiteralPath (Join-Path $Native $file) -Destination $dest
  $hash = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($rows -cnotcontains "$hash  $file") { throw "Unverified native file: $file" }
  $image = [IO.File]::ReadAllBytes($dest)
  $offset = [BitConverter]::ToInt32($image, 60)
  if ([BitConverter]::ToUInt16($image, 0) -ne 0x5a4d -or
      [BitConverter]::ToUInt32($image, $offset) -ne 0x4550 -or
      [BitConverter]::ToUInt16($image, $offset + 4) -ne $machine) {
    throw "Expected $Arch PE: $file"
  }
}
$sdk = Join-Path $env:WindowsSdkDir "Lib\$WindowsVersion"
$paths = @{
  um = Join-Path $sdk "um\$Arch"
  ucrt = Join-Path $sdk "ucrt\$Arch"
  vc = Join-Path $env:VCToolsInstallDir "lib\$Arch"
}
foreach ($key in $paths.Keys) {
  $dir = New-Item -ItemType Directory -Path (Join-Path $d.FullName "$key\$Arch") -Force
  Get-ChildItem -LiteralPath $paths[$key] -File -Filter '*.lib' | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $dir.FullName $_.Name.ToLowerInvariant())
  }
}
@("Windows SDK $WindowsVersion", "MSVC $ToolsVersion") | Set-Content (Join-Path $d.FullName 'versions.txt')
$receipt = Get-ChildItem -LiteralPath $d.FullName -Recurse -File | Sort-Object FullName | ForEach-Object {
  $path = [IO.Path]::GetRelativePath($d.FullName, $_.FullName).Replace('\', '/')
  "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant())  $path"
}
[IO.File]::WriteAllText((Join-Path $d.FullName 'native.sha256'), ($receipt -join "`n") + "`n")
