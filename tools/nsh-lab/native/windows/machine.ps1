param([switch]$PrivateLookup)
$machineScript = Join-Path $PSScriptRoot '..\..\integration\machine.py'
$LabPython = @(Get-Command python.exe,python3.exe -CommandType Application -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notlike '*\WindowsApps\*' } | Select-Object -ExpandProperty Source -First 1)[0]
if (!$LabPython) { throw 'Expected an installed Python 3.11+ interpreter' }
if (!(Test-Path Env:NSH_LAB_CONFIG)) {
    $env:NSH_LAB_CONFIG = Join-Path $HOME '.config\nsh-lab\machine.json'
}
function Limit-Environment([string[]]$Additional) {
    $keep = @('SystemRoot','SystemDrive','WINDIR','ProgramFiles','ProgramFiles(x86)','ProgramW6432',
        'CommonProgramFiles','CommonProgramFiles(x86)','CommonProgramW6432','ProgramData',
        'PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','OS') + $Additional
    foreach ($entry in Get-ChildItem Env:) {
        if ($entry.Name -notin $keep) { [Environment]::SetEnvironmentVariable($entry.Name, $null, 'Process') }
    }
}
if ($PrivateLookup) {
    Limit-Environment @('NSH_LAB_CONFIG','TEMP','TMP')
    $env:USERPROFILE = Split-Path -Parent $env:NSH_LAB_CONFIG
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
    $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
    $env:PSModulePath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
}
function Get-LabPath([string]$Field) {
    $path = & $LabPython -EsB $machineScript local $Field
    if ($LASTEXITCODE -ne 0 -or !$path -or $path -notmatch '^[a-zA-Z]:[\\/].+' -or $path -match '(^|[\\/])\.\.([\\/]|$)') {
        throw "Invalid local.$Field"
    }
    return [IO.Path]::GetFullPath($path).TrimEnd('\')
}
if ((Get-LabPath 'root') -ne (Resolve-Path "$PSScriptRoot\..\..").Path) {
    throw 'local.root must point at this lab installation'
}
$checkedState = & $LabPython -EsB (Join-Path $PSScriptRoot '..\paths.py')
if ($LASTEXITCODE -ne 0 -or !$checkedState) { throw 'Invalid native paths' }

function Enter-StageLock([string]$RootPath) {
    return [IO.File]::Open("$RootPath\stage.lock", 'OpenOrCreate', 'ReadWrite', 'None')
}

function Release-BuildSlot([string]$LockPath, [string]$OwnerId) {
    if ((Get-Content -LiteralPath "$LockPath\owner" -ErrorAction Stop) -cne $OwnerId) {
        throw 'Guard owner changed; refusing release'
    }
    $released = "$LockPath.released-$([Guid]::NewGuid().ToString('N'))"
    [IO.Directory]::Move($LockPath, $released)
    [IO.File]::Delete("$released\owner")
    [IO.Directory]::Delete($released)
}

function Set-PrivateEnvironment([string]$PrivateHome, [string]$Bin, [switch]$Build) {
    if ($Build) { Limit-Environment @('NSH_LAB_CONFIG') } else { Limit-Environment @() }
    $env:ComSpec = "$env:SystemRoot\System32\cmd.exe"
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD'
    $env:PATH = "$Bin;$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0;$env:SystemRoot\System32\Wbem"
    $env:PSModulePath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
    $env:HOME = $env:USERPROFILE = $PrivateHome
    $env:HOMEDRIVE = Split-Path $PrivateHome -Qualifier
    $env:HOMEPATH = Split-Path $PrivateHome -NoQualifier
    $env:APPDATA = "$PrivateHome\Roaming"
    $env:LOCALAPPDATA = "$PrivateHome\Local"
    $env:TEMP = $env:TMP = $env:TMPDIR = "$PrivateHome\tmp"
    $env:GIT_CONFIG_NOSYSTEM = '1'
    $env:GIT_CONFIG_GLOBAL = 'NUL'
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GCM_INTERACTIVE = 'Never'
    foreach ($dir in $PrivateHome,$env:APPDATA,$env:LOCALAPPDATA,$env:TEMP) {
        [IO.Directory]::CreateDirectory($dir) | Out-Null
    }
}
