param(
    [Parameter(Mandatory)][ValidateSet('Prepare', 'Run', 'Stop', 'Clean')][string]$Action,
    [ValidateRange(1, 120)][int]$Minutes,
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_-]*$')][string]$Player = 'baseline',
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_-]*$')][string]$Capture = 'baseline',
    [switch]$CaptureOnly,
    [switch]$GrantedWindow
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'machine.ps1') -PrivateLookup
$root = Join-Path (Get-LabPath 'nativeState') 'swarm'
$scratch = Join-Path $root 'scratch'
$react = Join-Path $root 'react'
$tools = Join-Path $PSScriptRoot 'tools'
$bin = Join-Path $root 'bin'
$node = Join-Path $bin 'node.exe'
$bun = Join-Path $bin 'bun.exe'
$stand = Join-Path $react 'scripts\design\shots-windows.mjs'
$playerRoot = Join-Path $root "players\$Player"
$output = Join-Path $root "evidence\$Capture"
$stopFile = Join-Path $root 'stop.request'
$ports = 18990, 18992, 18993, 18994, 18995, 19300

if (-not $GrantedWindow) { throw 'Use only during the window granted by desktop-shell.' }
if ($Action -eq 'Stop') {
    New-Item -ItemType File -Path $stopFile -Force | Out-Null
    return
}
if ($Action -ne 'Clean' -and -not $PSBoundParameters.ContainsKey('Minutes')) {
    throw 'Set -Minutes to the time remaining in the granted window.'
}
$deadline = [DateTime]::UtcNow.AddMinutes($Minutes)

function Assert-NoListeners {
    $occupied = @(Get-NetTCPConnection -State Listen -LocalPort $ports -ErrorAction SilentlyContinue)
    if ($occupied.Count) { throw "Swarm ports in use: $($occupied.LocalPort -join ', ')." }
}

function Assert-Files($Paths) {
    foreach ($path in $Paths) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing $path" }
    }
}

function Quote-Argument([string]$Text) {
    # Start-Process joins the arguments into a Win32 command line. Use CRT quoting.
    $quoted = $Text -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1'
    return '"' + $quoted + '"'
}

function Start-Owned([string]$Name, [string]$Binary, [string[]]$Arguments) {
    Assert-Window
    $child = Start-Process -FilePath $Binary -ArgumentList ($Arguments | ForEach-Object { Quote-Argument $_ }) `
        -WorkingDirectory $react -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $scratch "$Name.out.log") `
        -RedirectStandardError (Join-Path $scratch "$Name.err.log")
    # Windows PowerShell 5.1 can lose ExitCode without retaining the process handle.
    $null = $child.Handle
    return $child
}

function Assert-Window {
    if ((Test-Path -LiteralPath $stopFile) -or [DateTime]::UtcNow -ge $deadline) {
        throw 'Swarm window ended.'
    }
}

function Invoke-Owned([string]$Name, [string]$Binary, [string[]]$Arguments) {
    $child = Start-Owned $Name $Binary $Arguments
    while (-not $child.WaitForExit(250)) { Assert-Window }
    if ($child.ExitCode -ne 0) { throw "$Name failed ($($child.ExitCode)); see $scratch\$Name.err.log." }
}

function Wait-Http([string]$Url, [System.Diagnostics.Process]$Child) {
    while ($true) {
        Assert-Window
        if ($Child.HasExited) { throw "Process $($Child.Id) exited before $Url was ready; see logs under $scratch." }
        try {
            $response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $Url
            if ($response.StatusCode -eq 200) { return }
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
}

$lock = [IO.File]::Open((Join-Path $root 'run.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    Assert-NoListeners
    Remove-Item -LiteralPath $stopFile -Force -ErrorAction SilentlyContinue
    if ($Action -eq 'Clean') {
        # A live or interrupted run can leave these. The lock and port check above
        # prove that no run owns them. Keep the Windows seed cache and evidence.
        $transient = @($scratch, "$react\tmp\ui-shots-stand.lock")
        $transient += @('state', 'project', 'project-extra', 'worktrees', '.stand.lock', 'fixture.log', 'server.log') |
            ForEach-Object { "$react\tmp\ui-shots\$_" }
        foreach ($path in $transient) {
            if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
        }
        Write-Output 'Swarm ports are clear; scratch state removed.'
        return
    }

    Set-PrivateEnvironment "$scratch\home" "$bin;$bin\git\cmd"
    $env:XDG_CONFIG_HOME = "$scratch\home\.config"
    $env:XDG_DATA_HOME = "$scratch\home\.local\share"
    $env:XDG_CACHE_HOME = "$scratch\home\.cache"
    $env:XDG_STATE_HOME = "$scratch\home\.local\state"
    $env:BUN_INSTALL_CACHE_DIR = "$root\bun-cache"
    $env:PATH = "$bin;$bin\git\cmd;$env:SystemRoot\System32;$env:SystemRoot"
    $env:TZ = 'UTC'
    $env:SWARM_FONT = 'Arial'
    $env:GIT_CONFIG_COUNT = '1'
    $env:GIT_CONFIG_KEY_0 = 'core.autocrlf'
    $env:GIT_CONFIG_VALUE_0 = 'false'
    Assert-Files @($node, $bun, "$react\bun.lock", "$react\packages\web\dist\index.html")
    Add-Type -Path (Join-Path $PSScriptRoot 'WindowJob.cs')
    [SwarmWindowJob]::OwnCurrentProcess()

    if ($Action -eq 'Prepare') {
        Invoke-Owned 'install' $bun @('install', '--frozen-lockfile', '--offline', '--ignore-scripts')
        Invoke-Owned 'prepare-stand' $node @("$PSScriptRoot\prepare-stand.mjs", $react)
        Write-Output 'Offline React install and fixture preparation completed.'
        return
    }

    $env:OPENCODE_BINARY = "$bin\opencode.exe"
    $env:OPENCODE_RIPGREP_PATH = "$bin\rg.exe"
    $chrome = "$bin\chrome\chrome.exe"
    $site = Join-Path $playerRoot 'site'
    $runtime = Join-Path $playerRoot 'runtime'
    $assets = Join-Path $playerRoot 'nsh'
    Assert-Files @($stand, "$react\scripts\perf\isolated-server-windows.mjs", "$tools\cdp.mjs",
        "$tools\proxy.mjs", "$tools\pair.mjs", $env:OPENCODE_BINARY, $env:OPENCODE_RIPGREP_PATH, $chrome,
        "$site\index.html", "$site\bundle.js", "$site\swarm-build.json", "$runtime\nsh.js",
        "$runtime\nsh-dev.wasm", "$runtime\nsh-dev-bindgen.js", "$assets\nsh.json")
    if (-not (Test-Path -LiteralPath "$react\node_modules" -PathType Container)) { throw 'Run Prepare first.' }
    if (Test-Path -LiteralPath $output) { throw "Evidence already exists: $output. Choose a fresh -Capture." }
    $build = Get-Content -LiteralPath "$site\swarm-build.json" -Raw | ConvertFrom-Json
    if ($build.app_id -ne 'dev.openchamber.nsh.testbuild') { throw 'Expected the swarm test-build player.' }
    Invoke-Owned 'opencode-version' $env:OPENCODE_BINARY @('--version')
    if (-not (Select-String -Quiet -Path "$scratch\opencode-version.out.log" -Pattern '(?:^|\s)v?2\.5\.0\s*$')) {
        throw 'The fixture requires OpenCode 2.5.0.'
    }
    New-Item -ItemType Directory -Path $output | Out-Null

    $fixture = Start-Owned 'stand' $node @($stand, '--hold-only', '--extra')
    do {
        Assert-Window
        if ($fixture.HasExited) { throw "Stand exited; see $scratch\stand.err.log and $react\tmp\ui-shots\server.log." }
        $holding = Select-String -Path "$scratch\stand.out.log" -Pattern 'holding: server http://127\.0\.0\.1:18990, sessions (\{.*\})' |
            Select-Object -Last 1
        if (-not $holding) { Start-Sleep -Milliseconds 500 }
    } until ($holding)
    $holding.Matches[0].Groups[1].Value | Set-Content -Encoding Ascii "$output\sessions.json"

    $nshProxy = Start-Owned 'nsh-proxy' $node @("$tools\proxy.mjs", '18992', "static:$site,$runtime,$assets", '18990')
    $reactProxy = Start-Owned 'react-proxy' $node @("$tools\proxy.mjs", '18993', '18990', '18990')
    Wait-Http 'http://127.0.0.1:18992/swarm-build.json' $nshProxy
    Wait-Http 'http://127.0.0.1:18993/' $reactProxy
    $browser = Start-Owned 'chrome' $chrome @('--headless=new', '--disable-gpu', '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=19300', "--user-data-dir=$scratch\chrome-profile", '--disable-background-networking',
        '--disable-features=MacAppCodeSignClone', '--no-first-run', '--no-default-browser-check',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows', '--hide-scrollbars=false', '--force-device-scale-factor=1',
        '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2',
        '--window-size=1440,900', '--lang=en-US', 'about:blank')
    Wait-Http 'http://127.0.0.1:19300/json/version' $browser

    $tabs = "$env:HOME\swarm\chrome\19300"
    New-Item -ItemType Directory -Force -Path $tabs | Out-Null
    Remove-Item -LiteralPath "$tabs\tabs-win.json" -Force -ErrorAction SilentlyContinue
    $projectJson = "$react\tmp\ui-shots\project" | ConvertTo-Json -Compress
    Invoke-Owned 'open-nsh' $node @("$tools\cdp.mjs", '19300', 'open', 'win/nsh', 'http://127.0.0.1:18992/')
    Invoke-Owned 'configure-nsh' $node @("$tools\cdp.mjs", '19300', 'eval', 'win/nsh',
        "localStorage.setItem('nsh:dev.openchamber.nsh.testbuild:openchamber.nsh.testbuild.connection', JSON.stringify({server:location.origin, project:$projectJson, token:''})); location.reload(); 1")
    Invoke-Owned 'open-react' $node @("$tools\cdp.mjs", '19300', 'open', 'win/react', 'http://127.0.0.1:18993/')
    Invoke-Owned 'ready-nsh' $node @("$tools\cdp.mjs", '19300', 'wait', 'win/nsh', 'text=relay-desk', '45000')
    Invoke-Owned 'ready-react' $node @("$tools\cdp.mjs", '19300', 'wait', 'win/react', 'text=relay-desk', '45000')
    Invoke-Owned 'pair' $node @("$tools\pair.mjs", '19300', 'win/nsh', 'win/react', $output)
    Write-Output "Pair saved to $output."
    if ($CaptureOnly) { return }
    Write-Output "Tabs available until stop or $($deadline.ToString('HH:mm:ss')) UTC."
    while ([DateTime]::UtcNow -lt $deadline -and -not (Test-Path -LiteralPath $stopFile)) {
        if ($fixture.HasExited -or $nshProxy.HasExited -or $reactProxy.HasExited -or $browser.HasExited) {
            throw "A swarm process exited; see logs under $scratch."
        }
        Start-Sleep -Milliseconds 500
    }
} finally {
    $lock.Dispose()
    # The dedicated PowerShell process exits and closes its Job Object handle.
}
