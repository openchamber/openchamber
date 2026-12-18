param([Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Tip, [switch]$Fixture, [switch]$OwnServer, [string]$Executable)
if ($Fixture -eq $OwnServer) { throw 'Choose exactly one of -Fixture or -OwnServer' }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'machine.ps1')
$root = Get-LabPath 'nativeState'
$evidence = "$root\evidence\$Tip"
$owner = "$root\evidence\OWNED.md"
$profileDir = "$root\profiles\$Tip"
if ($OwnServer) { $profileDir += "-own-server"; $evidence += "\own-server" }
if (Test-Path -LiteralPath $profileDir) { throw 'Use a fresh probe name' }
Set-PrivateEnvironment "$profileDir\home" "$root\bin"
$env:OPENCHAMBER_NSH_HOME = "$profileDir\nsh"
$env:XDG_DATA_HOME = "$profileDir\xdg-data"
$env:XDG_CONFIG_HOME = "$profileDir\xdg-conf"
$env:XDG_CACHE_HOME = "$profileDir\xdg-cache"
$env:XDG_STATE_HOME = "$profileDir\xdg-state"
$env:OPENCHAMBER_DATA_DIR = "$profileDir\server"
$env:RUST_LOG = 'info,nsh_platform_windows=debug'
if (Get-NetTCPConnection -State Listen -LocalPort 57129,57139 -ErrorAction SilentlyContinue) { throw 'Probe port occupied' }
New-Item -ItemType Directory -Force $evidence,$env:TEMP,$env:APPDATA,$env:LOCALAPPDATA,$env:USERPROFILE,$env:OPENCHAMBER_DATA_DIR | Out-Null
Start-Transcript -Path "$evidence\probe.txt" -Force | Out-Null
$owned = [Collections.Generic.List[System.Diagnostics.Process]]::new()
function Watch-Owned($Process, [string]$Kind) {
  $owned.Add($Process)
  $record = "$Kind PID $($Process.Id), session $($Process.SessionId), start $($Process.StartTime.ToString('o')); tip $Tip"
  Write-Host $record
  Add-Content $owner $record
  Add-Content "$evidence\probe-pids.txt" $record
}
function Wait-For([string]$Description, [scriptblock]$Read, [int]$Seconds = 15) {
  $until = [DateTime]::UtcNow.AddSeconds($Seconds)
  do {
    $result = & $Read
    if ($result) { return $result }
    Start-Sleep -Milliseconds 150
  } while ([DateTime]::UtcNow -lt $until)
  Write-Host "TIMEOUT $Description"
}
try {
  "PowerShell PID $PID, session $((Get-Process -Id $PID).SessionId); interactive=$([Environment]::UserInteractive)"
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing
  Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class OcWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
  public delegate bool Visitors(IntPtr hwnd, IntPtr arg);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Visitors visitors, IntPtr arg);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hwnd, out int process);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr menu, int item);
  [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr menu, int item);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr menu, uint item, StringBuilder text, int count, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hwnd, int index);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr hwnd, ref Point point);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
  public static int HitTest(IntPtr hwnd, int x, int y) {
    IntPtr result;
    var screen = new IntPtr((x & 0xffff) | (y << 16));
    return SendMessageTimeout(hwnd, 0x0084, IntPtr.Zero, screen, 2, 1500, out result) != IntPtr.Zero ? (int)result : -99;
  }
  public static bool Click(IntPtr hwnd, int x, int y) {
    var hit = HitTest(hwnd, x, y);
    if (hit == 8 || hit == 9 || hit == 20) {
      var screen = new IntPtr((x & 0xffff) | (y << 16));
      return PostMessage(hwnd, 0x00a1, (IntPtr)hit, screen) && PostMessage(hwnd, 0x00a2, (IntPtr)hit, screen);
    }
    var p = new Point { x=x, y=y };
    if (!ScreenToClient(hwnd, ref p)) return false;
    var pos = new IntPtr((p.x & 0xffff) | (p.y << 16));
    PostMessage(hwnd, 0x0200, IntPtr.Zero, pos);
    return PostMessage(hwnd, 0x0201, new IntPtr(1), pos) && PostMessage(hwnd, 0x0202, IntPtr.Zero, pos);
  }
}
'@
  if ($Fixture) {
    $env:OPENCHAMBER_NSH_SERVER = 'http://127.0.0.1:57129'
    $env:OPENCHAMBER_NSH_PROJECT = Join-Path $profileDir 'project'
    New-Item -ItemType Directory -Force $env:OPENCHAMBER_NSH_PROJECT | Out-Null
    $fixtureProcess = Start-Process "$root\bin\node.exe" -ArgumentList "`"$PSScriptRoot\fixture.mjs`"" -WindowStyle Hidden -PassThru -RedirectStandardOutput "$evidence\fixture.log" -RedirectStandardError "$evidence\fixture-error.log"
    Watch-Owned $fixtureProcess 'Loopback fixture port 57129'
    $ready = Wait-For 'loopback fixture' { try { (Invoke-WebRequest "$env:OPENCHAMBER_NSH_SERVER/health" -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch {} }
    if (!$ready -or $fixtureProcess.HasExited -or !(Get-NetTCPConnection -LocalPort 57129 -State Listen -OwningProcess $fixtureProcess.Id)) { throw 'Fixture server unavailable' }
  }
  $protocolKey = 'HKCU:\Software\Classes\openchamber-testbuild'
  $priorProtocol = Get-Item $protocolKey -ErrorAction SilentlyContinue
  if ($priorProtocol) { throw 'Use a clean test account without a registered test-build protocol' }
  if ($OwnServer) {
    if ($Fixture) { throw 'The own-server launch cannot override its endpoint with the fixture' }
    Remove-Item Env:OPENCHAMBER_NSH_SERVER,Env:OPENCHAMBER_NSH_PROJECT -ErrorAction SilentlyContinue
    $port = 57139
    $storageDir = Join-Path $env:APPDATA 'dev.openchamber.nsh.testbuild'
    New-Item -ItemType Directory -Force $storageDir | Out-Null
    [IO.File]::WriteAllText((Join-Path $storageDir 'storage.json'), '{"openchamber.nsh.testbuild.ownServer":"on"}')
    [IO.File]::WriteAllText((Join-Path $env:OPENCHAMBER_DATA_DIR 'settings.json'), "{`"desktopLocalPort`":$port}")
    Add-Content $owner "Own-server proof port $port; settings and OpenCode XDG directories under $env:OPENCHAMBER_DATA_DIR."
  }
  $artifact = if ($Executable) { Get-Item -LiteralPath $Executable } else {
    Get-ChildItem "$root\artifacts\$Tip" -Recurse -Filter '*.exe' | Where-Object Name -Match '^OpenChamber' | Select-Object -First 1
  }
  if (!$artifact) { throw 'Packaged OpenChamber executable not found' }
  $appRoot = $artifact.DirectoryName + '\'
  if ((Get-Content -LiteralPath "$appRoot\nsh\app.json" -Raw | ConvertFrom-Json).id -ne 'dev.openchamber.nsh.testbuild') {
    throw 'Expected the test-build package'
  }
  $manifest = Join-Path $artifact.DirectoryName 'nsh\app.json'
  if (Test-Path $manifest) { Copy-Item $manifest "$evidence\packaged-app.json" }
  $app = Start-Process $artifact.FullName -WorkingDirectory $artifact.DirectoryName -PassThru -RedirectStandardOutput "$evidence\app.stdout.log" -RedirectStandardError "$evidence\app.stderr.log"
  Watch-Owned $app 'Packaged app'
  if ($OwnServer) {
    $null = Wait-For 'own-server /health' {
      try { (Invoke-WebRequest "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch {}
    } 65
    $connection = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($connection) {
      $service = Get-CimInstance Win32_Process -Filter "ProcessId=$($connection.OwningProcess)"
      "Health listener: PID=$($service.ProcessId) parent=$($service.ParentProcessId) executable=$($service.ExecutablePath)"
      if ($service.ParentProcessId -eq $app.Id -and $service.ExecutablePath.StartsWith($appRoot, [StringComparison]::OrdinalIgnoreCase)) {
        Watch-Owned (Get-Process -Id $service.ProcessId) 'Packaged own-server child'
      } else { throw 'Unexpected service owner' }
    } else { throw 'No own-server listener' }
    Get-ChildItem $env:OPENCHAMBER_DATA_DIR -Recurse -Directory | Select-Object -ExpandProperty FullName
  }
  function Get-Hwnd {
    $app.Refresh()
    if ($app.HasExited) { throw "App exited before a window appeared: $($app.ExitCode)" }
    if ($app.MainWindowHandle -ne [IntPtr]::Zero) { return $app.MainWindowHandle }
    $script:ownedWindow = [IntPtr]::Zero
    [void][OcWindow]::EnumWindows({ param($candidate,$unused)
      $proc = 0
      [void][OcWindow]::GetWindowThreadProcessId($candidate,[ref]$proc)
      if ($proc -eq $app.Id -and [OcWindow]::IsWindowVisible($candidate)) {
        $title = [Text.StringBuilder]::new(256)
        [void][OcWindow]::GetWindowText($candidate,$title,$title.Capacity)
        if ($title.ToString() -like 'OpenChamber NSH Test*') { $script:ownedWindow = $candidate; return $false }
      }
      return $true
    }, [IntPtr]::Zero)
    if ($script:ownedWindow -ne [IntPtr]::Zero) { $script:ownedWindow }
  }
  $hwnd = Wait-For 'app HWND' { Get-Hwnd } 30
  if (!$hwnd) { throw 'The runner did not expose a main HWND on this desktop' }
  function Get-Uia([IntPtr]$Handle = $hwnd) { [Windows.Automation.AutomationElement]::FromHandle($Handle) }
  function Record-Window([string]$Stage) {
    if (![OcWindow]::IsWindow($hwnd)) { "$Stage HWND=$hwnd destroyed"; return }
    $rect = New-Object OcWindow+Rect
    [void][OcWindow]::GetWindowRect($hwnd, [ref]$rect)
    $style = [OcWindow]::GetWindowLong($hwnd,-16)
    "$Stage HWND=$hwnd visible=$([OcWindow]::IsWindowVisible($hwnd)) iconic=$([OcWindow]::IsIconic($hwnd)) zoomed=$([OcWindow]::IsZoomed($hwnd)) style=$('{0:x8}' -f $style) caption=$(($style -band 0x00c00000) -eq 0x00c00000) size=$($rect.right-$rect.left)x$($rect.bottom-$rect.top)"
  }
  function Capture-Window([string]$Name) {
    $rect = New-Object OcWindow+Rect
    if (![OcWindow]::GetWindowRect($hwnd,[ref]$rect)) { return }
    $bitmap = [Drawing.Bitmap]::new($rect.right-$rect.left,$rect.bottom-$rect.top)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $dc = $graphics.GetHdc()
    try { $printed = [OcWindow]::PrintWindow($hwnd, $dc, 2) }
    finally { $graphics.ReleaseHdc($dc); $graphics.Dispose() }
    $bitmap.Save("$evidence\$Name.png", [Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
    "PrintWindow $Name=$printed"
  }
  function Save-Tree([string]$Name,[IntPtr]$Handle = $hwnd) {
    try {
      $u = Get-Uia $Handle
      $nodes = $u.FindAll([Windows.Automation.TreeScope]::Subtree,[Windows.Automation.Condition]::TrueCondition)
      $nodes | ForEach-Object {
        $c = $_.Current
        '{0} name="{1}" id="{2}" class="{3}" offscreen={4} rect={5}' -f $c.ControlType.ProgrammaticName,$c.Name,$c.AutomationId,$c.ClassName,$c.IsOffscreen,$c.BoundingRectangle
      } | Set-Content "$evidence\$Name.txt" -Encoding UTF8
      "UIA $Name nodes=$($nodes.Count)"
    } catch { "UIA $Name failed: $_" }
  }
  function Named([string]$Name,[IntPtr]$Handle = $hwnd) {
    try {
      $test = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $Name)
      (Get-Uia $Handle).FindFirst([Windows.Automation.TreeScope]::Subtree, $test)
    } catch {}
  }
  function Invoke-Named([string]$Name, [IntPtr]$Handle = $hwnd) {
    $item = Named $Name $Handle
    if (!$item) { Write-Host "No UIA element '$Name'"; return $false }
    $invoker = $null
    if ($Name -notmatch '^(Minimize|Maximize|Restore|Close) window$' -and $item.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoker)) {
      try { $invoker.Invoke(); Write-Host "UIA Invoke '$Name'"; return $true } catch { Write-Host "UIA Invoke error '$Name': $_" }
    }
    $rect = $item.Current.BoundingRectangle
    if ($rect.IsEmpty) { return $false }
    Write-Host "Posting pointer press '$Name' at $rect"
    [OcWindow]::Click($Handle, [int]($rect.Left + $rect.Width / 2), [int]($rect.Top + $rect.Height / 2))
  }
  function Menus($Handle) {
    $script:popups.Clear()
    [void][OcWindow]::EnumWindows({ param($candidate,$unused)
      $proc = 0
      [void][OcWindow]::GetWindowThreadProcessId($candidate,[ref]$proc)
      if ($proc -eq $app.Id -and [OcWindow]::IsWindowVisible($candidate) -and $candidate -ne $hwnd) {
        $c = [Text.StringBuilder]::new(256)
        [void][OcWindow]::GetClassName($candidate,$c,$c.Capacity)
        $script:popups.Add($candidate)
        Write-Host "Other visible app window $candidate class=$c"
      }
      return $true
    }, [IntPtr]::Zero)
    Save-Tree 'menu-main'
    $i = 0
    foreach ($popup in $script:popups) { Save-Tree "menu-popup-$i" $popup; $i++ }
  }
  $script:popups = [Collections.Generic.List[IntPtr]]::new()
  $null = Wait-For 'title bar controls' { Named 'Minimize window' }
  $null = Wait-For 'Open app menu control' { Named 'Open OpenChamber menu' } 7
  Record-Window 'Startup'
  Save-Tree 'window-uia'
  Capture-Window 'window'
  if (Invoke-Named 'Maximize window') {
    $result = Wait-For 'maximized by custom button' { [OcWindow]::IsZoomed($hwnd) } 3
    Record-Window 'After Maximize'
    if ($result -and (Invoke-Named 'Restore window')) {
      $null = Wait-For 'restored by custom button' { -not [OcWindow]::IsZoomed($hwnd) } 3
      Record-Window 'After Restore'
    }
  }
  if (Invoke-Named 'Open OpenChamber menu') {
    Start-Sleep -Milliseconds 850
    Menus $hwnd
    Capture-Window 'app-menu'
    if ((Invoke-Named 'OpenChamber NSH Test') -or ($script:popups | Where-Object { Invoke-Named 'OpenChamber NSH Test' $_ })) {
      Start-Sleep -Milliseconds 400
      Menus $hwnd
    }
    if ((Invoke-Named 'What works in this test build') -or ($script:popups | Where-Object { Invoke-Named 'What works in this test build' $_ })) {
      Start-Sleep -Milliseconds 500
      Save-Tree 'after-menu-action'
      Capture-Window 'after-menu-action'
    }
  }
  if (Invoke-Named 'Minimize window') {
    $result = Wait-For 'minimized by custom button' { [OcWindow]::IsIconic($hwnd) } 3
    Record-Window 'After Minimize'
    if ($result) {
      $registration = Get-Item "$protocolKey\shell\open\command" -ErrorAction SilentlyContinue
      $command = if ($registration) { $registration.GetValue('') } else { '' }
      if ($command -eq ('"' + $artifact.FullName + '" "%1"')) {
        "Test-build URL protocol registered to package: $command"
        $forward = Start-Process 'openchamber-testbuild://focus/windows-proof' -PassThru
        if ($forward) { Watch-Owned $forward 'Protocol launch' }
        $null = Wait-For 'restored by deep link in same instance' { -not [OcWindow]::IsIconic($hwnd) } 6
        Record-Window 'After protocol launch'
      } else { 'No protocol registration pointing to the test package' }
      if ([OcWindow]::IsIconic($hwnd)) {
        [void][OcWindow]::PostMessage($hwnd,0x0112,[IntPtr]0xf120,[IntPtr]::Zero)
        $null = Wait-For 'restored by system' { -not [OcWindow]::IsIconic($hwnd) } 3
      }
    }
  }
  if (Invoke-Named 'Close window') {
    $null = Wait-For 'closed by custom button' { -not [OcWindow]::IsWindow($hwnd) } 5
    Record-Window 'After Close'
  }
} finally {
  foreach ($parent in @($owned.ToArray())) {
    $childQueue = [Collections.Generic.Queue[int]]::new()
    $childQueue.Enqueue($parent.Id)
    while ($childQueue.Count) {
      $parentId = $childQueue.Dequeue()
      Get-CimInstance Win32_Process -Filter "ParentProcessId=$parentId" | Where-Object {
        $appRoot -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($appRoot, [StringComparison]::OrdinalIgnoreCase)
      } | ForEach-Object {
        if ($owned.Id -notcontains $_.ProcessId) {
          $childProcess = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
          if ($childProcess) { Watch-Owned $childProcess 'Probe child'; $childQueue.Enqueue($childProcess.Id) }
        }
      }
    }
  }
  foreach ($process in $owned) {
    $process.Refresh()
    if (!$process.HasExited) { Stop-Process -InputObject $process; $process.WaitForExit(5000) | Out-Null }
    Add-Content $owner "Probe cleaned up PID $($process.Id) for $Tip; exited=$($process.HasExited)."
  }
  if (!$priorProtocol -and $artifact) {
    $registration = Get-Item "$protocolKey\shell\open\command" -ErrorAction SilentlyContinue
    if ($registration -and $registration.GetValue('') -eq ('"' + $artifact.FullName + '" "%1"')) {
      Remove-Item $protocolKey -Recurse
      Add-Content $owner 'Removed the temporary test-build protocol registration owned by this probe.'
    }
  }
  Get-ChildItem $profileDir -Recurse -File -Filter server.log | ForEach-Object { Copy-Item $_.FullName "$evidence\server.log" -Force }
  Get-ChildItem $profileDir -Recurse -File -Filter app.log | ForEach-Object { Copy-Item $_.FullName "$evidence\app.log" -Force }
  Stop-Transcript | Out-Null
}
