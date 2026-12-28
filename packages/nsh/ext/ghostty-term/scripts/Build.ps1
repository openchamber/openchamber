# Builds ghostty-vt-static.lib for x86_64-pc-windows-msvc, the terminal engine
# `ghostty-term` links on Windows. Run on Windows with the pinned Build Tools
# and SDK installed. It downloads nothing.
#
#   powershell -NoProfile -File Build.ps1 -Zig <zig zip> -Ffi <path to ghostty-term/src/ffi.rs>
#
# Beside it, in files\: libghostty-vt-source.tar.gz and packages\<name>.tar.gz.
# Everything it writes goes to ..\work and ..\out, which must not exist yet.
# -Resume goes on from the unpacked, checked and edited ..\work of a failed run.
param([Parameter(Mandatory)][string]$Zig, [Parameter(Mandatory)][string]$Ffi, [switch]$Resume)
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$target = 'x86_64-pc-windows-msvc'
$run = Split-Path $PSScriptRoot; $files = "$PSScriptRoot\files"; $work = "$run\work"; $out = "$run\out"
$tar = "$env:SystemRoot\System32\tar.exe"
$msvc = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207'
$kit = 'C:\Program Files (x86)\Windows Kits\10'; $sdk = '10.0.26100.0'
$zigSha = 'b5663f69581dcf391293fbf16c06cb80d81d806545ce618b4d0bab7f0eb8c428'
$sourceSha = 'ed57ae9b95581c88f2614e976c1d3f146c02d443a3c26139200eb9de6e645eb4'
$version = '1.4.0-main+83fb956'
$packages = @(
  'N-V-__8AAB0eQwD-0MdOEBmz7intriBReIsIDNlukNVoNu6o', 'N-V-__8AADYiAAB_80AWnH1AxXC0tql9thT-R-DYO1gBqTLc',
  'N-V-__8AAGmZhABbsPJLfbqrh6JTHsXhY6qCaLAQyx25e0XE', 'N-V-__8AAP5JWgCGP_AD0teWpa4krRvE9VPZzvviGdbmN4jI',
  'aro-0.0.0-JSD1QtuBNwCASyBtNF3pqTl_W3oAJQGEVyFAtrBSE_Pa', 'translate_c-2.0.0-Q_BUWltOBwBYABF84EUL208pIFeUIwbBs29FmVBaafN5',
  'uucode-0.2.0-ZZjBPoGFVgCiflJNFc6Io8xzC67B6PA5bUkk4LT0kCxg')

function Sha($path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant() }
function Need($path, $sha) { $got = Sha $path; if ($got -ne $sha) { throw "$path is $got, not the pinned $sha" } }
function Run([string]$exe, [string[]]$words, [string]$log, [string]$dir = $work) {
  $line = ($words | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }) -join ' '
  $p = Start-Process -FilePath $exe -ArgumentList $line -WorkingDirectory $dir -NoNewWindow -Wait -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
  if ($p.ExitCode -ne 0) { throw "$(Split-Path $exe -Leaf) exit $($p.ExitCode): $((Get-Content $log, "$log.err" -Tail 40) -join "`n")" }
}
function Edit($path, $old, $new) {
  $text = [IO.File]::ReadAllText($path); $at = $text.IndexOf($old)
  if ($at -lt 0 -or $text.IndexOf($old, $at + 1) -ge 0) { throw "$path does not hold this text exactly once: $old" }
  [IO.File]::WriteAllText($path, $text.Replace($old, $new))
}

Need $Zig $zigSha; Need "$files\libghostty-vt-source.tar.gz" $sourceSha
$libs = [ordered]@{
  include_dir = "$kit\Include\$sdk\ucrt"; sys_include_dir = "$msvc\include"; crt_dir = "$kit\Lib\$sdk\ucrt\x64"
  msvc_lib_dir = "$msvc\lib\x64"; kernel32_lib_dir = "$kit\Lib\$sdk\um\x64"; cc_dir = ''; darwin_sdk_dir = '' }
foreach ($file in "$($libs.include_dir)\stdlib.h", "$($libs.sys_include_dir)\vcruntime.h", "$($libs.crt_dir)\ucrt.lib", "$($libs.msvc_lib_dir)\vcruntime.lib", "$($libs.kernel32_lib_dir)\kernel32.lib", "$($libs.kernel32_lib_dir)\ntdll.lib") {
  if (!(Test-Path -LiteralPath $file)) { throw "$file is missing" } }
if (Test-Path $out) { throw "$out exists already" }
if ($Resume -ne (Test-Path "$work\ready") -or (!$Resume -and (Test-Path $work))) { throw "$work does not fit this run: a new one needs it gone, -Resume needs it ready" }
if (!$Resume) { foreach ($dir in 'zig', 'src', 'packages', 'global', 'verify', 'tmp') { New-Item -ItemType Directory "$work\$dir" | Out-Null } }
New-Item -ItemType Directory "$out\$target", "$out\licenses" | Out-Null
$env:ZIG_GLOBAL_CACHE_DIR = "$work\global"; $env:TEMP = "$work\tmp"; $env:TMP = "$work\tmp"
$zigExe = "$work\zig\zig.exe"
if (!$Resume) {
Run $tar @('-xf', $Zig, '-C', "$work\zig", '--strip-components', '1') "$out\setup.log"
Run $tar @('-xf', "$files\libghostty-vt-source.tar.gz", '-C', "$work\src", '--strip-components', '1') "$out\setup.log"

# A package is named by the hash of its contents, which Zig works out anew.
foreach ($name in $packages) {
  $env:ZIG_GLOBAL_CACHE_DIR = "$work\verify"
  Run $zigExe @('fetch', "$files\packages\$name.tar.gz") "$out\setup.log"
  $got = (Get-Content "$out\setup.log" -Raw).Trim(); if ($got -ne $name) { throw "$name is really $got" }
  $env:ZIG_GLOBAL_CACHE_DIR = "$work\global"
  New-Item -ItemType Directory "$work\packages\$name" | Out-Null
  Run $tar @('-xf', "$files\packages\$name.tar.gz", '-C', "$work\packages\$name", '--strip-components', '1') "$out\setup.log"
}

# Only the static archive is used, and Zig must take the C library of the
# installed Build Tools instead of looking for one.
Edit "$work\src\build.zig" "const libghostty_vt_shared: ?buildpkg.GhosttyLibVt = shared: {`n" "const libghostty_vt_shared: ?buildpkg.GhosttyLibVt = shared: {`n        // OpenChamber: only the static archive is used.`n        if (true) break :shared null;`n`n"
Edit "$work\src\src\build\GhosttyLibVt.zig" "            if (target.result.abi == .msvc) {`n" "            if (target.result.abi == .msvc) {`n                // OpenChamber: the installed MSVC and UCRT, by exact path.`n                if (b.option([]const u8, `"packet-msvc-libc`", `"Zig libc file for MSVC`")) |file| lib.setLibCFile(b.path(file));`n`n"
New-Item -ItemType File "$work\ready" | Out-Null
}
[IO.File]::WriteAllText("$work\src\packet-x64.libc", (($libs.Keys | ForEach-Object { "$_=$($libs[$_])" }) -join "`n") + "`n")

$words = @('build', '--system', "$work\packages", '--prefix', "$work\prefix-x64", '--cache-dir', "$work\cache",
  '-Demit-lib-vt=true', '-Doptimize=ReleaseFast', '-Dsimd=false', '-Dtarget=x86_64-windows-msvc', '-Dcpu=baseline',
  '-Dvt-features=-kitty-graphics,-glyph-protocol', "-Dversion-string=$version", '-Dapp-runtime=none', '-Demit-xcframework=false',
  '-Demit-themes=false', '-Dpacket-msvc-libc=packet-x64.libc', '-j2', '--color', 'off', '--verbose')
$clock = [Diagnostics.Stopwatch]::StartNew()
Run $zigExe $words "$out\$target.log" "$work\src"
"zig build $([int]$clock.Elapsed.TotalSeconds) s"
$lib = "$out\$target\ghostty-vt-static.lib"
Copy-Item "$work\prefix-x64\lib\ghostty-vt-static.lib" $lib

# Every function ffi.rs calls must be there, and MSVC must link every object.
$names = [regex]::Matches([IO.File]::ReadAllText($Ffi), 'fn (ghostty_[a-z0-9_]+)') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
if (@($names).Count -lt 30) { throw "ffi.rs names only $(@($names).Count) functions" }
$bin = "$msvc\bin\Hostx64\x64"
Run "$bin\dumpbin.exe" @('/NOLOGO', '/HEADERS', $lib) "$work\headers.txt"
$machines = @(Select-String -Path "$work\headers.txt" -Pattern '^\s*([0-9A-F]+) machine' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique)
if (($machines -join ',') -ne '8664') { throw "machines: $machines" }
$link = @('/NOLOGO', '/DLL', '/NOENTRY', '/MACHINE:X64', '/NODEFAULTLIB', "/OUT:$work\check.dll", "/WHOLEARCHIVE:$lib") + @($names | ForEach-Object { "/EXPORT:$_" }) + @("$($libs.kernel32_lib_dir)\kernel32.lib", "$($libs.kernel32_lib_dir)\ntdll.lib")
$crt = 'none'
try { Run "$bin\link.exe" $link "$out\link.log" }
catch { $crt = 'msvcrt vcruntime ucrt'; Move-Item "$out\link.log" "$out\link-without-crt.log"
  Run "$bin\link.exe" ($link + @("$($libs.msvc_lib_dir)\msvcrt.lib", "$($libs.msvc_lib_dir)\vcruntime.lib", "$($libs.crt_dir)\ucrt.lib")) "$out\link.log" }

Copy-Item "$work\src\LICENSE" "$out\licenses\ghostty.txt"; Copy-Item "$work\zig\LICENSE" "$out\licenses\zig.txt"
Copy-Item "$work\packages\$($packages[6])\LICENSE.md" "$out\licenses\uucode.txt"
$bytes = (Get-Item $lib).Length; $sha = Sha $lib
[ordered]@{ target = $target; file = 'ghostty-vt-static.lib'; sha256 = $sha; bytes = $bytes
  ghostty = [ordered]@{ version = $version; sourceSha256 = $sourceSha; patchedBuildSha256 = (Sha "$work\src\build.zig"); patchedVtSha256 = (Sha "$work\src\src\build\GhosttyLibVt.zig") }
  zig = [ordered]@{ version = '0.17.0'; archiveSha256 = $zigSha; arguments = $words; libcSha256 = (Sha "$work\src\packet-x64.libc") }
  msvc = '14.44.35207'; sdk = $sdk; wholeArchiveLink = [ordered]@{ exports = @($names).Count; crt = $crt }; script = (Sha $PSCommandPath)
} | ConvertTo-Json -Depth 4 | Set-Content "$out\$target\manifest.json"
"$target $sha $bytes"
"linked whole archive, $(@($names).Count) exports, C runtime: $crt"
