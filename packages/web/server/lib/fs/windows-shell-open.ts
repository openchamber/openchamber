import type { spawn as nodeSpawn } from 'node:child_process';

const TARGET_ENV = 'OPENCHAMBER_SHELL_OPEN_TARGET';

const runPowerShellOnTarget = (spawn: typeof nodeSpawn, command: string, target: string) => new Promise<void>((resolve, reject) => {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, [TARGET_ENV]: target },
  });
  child.once('error', reject);
  child.once('exit', (code) => {
    if (code === 0) {
      resolve();
      return;
    }
    reject(new Error(`Explorer launch failed with code ${code ?? 'unknown'}`));
  });
});

const STOCK_EXPLORER_DELEGATE_EXECUTE = '{11dbb47c-a525-400b-9e80-a54615a090c0}';

const OPEN_FOLDER_COMMAND = `
$target = $env:${TARGET_ENV}
Start-Process -FilePath $target -ErrorAction Stop

try {
  $explorer = "$env:windir\\explorer.exe"
  foreach ($class in 'Directory', 'Folder') {
    $key = "Registry::HKEY_CLASSES_ROOT\\$class\\shell"
    $verb = (Get-ItemProperty -LiteralPath $key -ErrorAction Stop).'(default)'
    if ($class -eq 'Directory' -and $verb -ieq 'none' -and -not (Test-Path -LiteralPath "$key\\open")) { continue }
    if ([string]::IsNullOrWhiteSpace($verb) -or $verb -ieq 'none') { $verb = 'open' }
    $handler = Get-ItemProperty -LiteralPath "$key\\$verb\\command" -ErrorAction Stop
    if ($handler.'(default)'.Trim(' "') -ine $explorer) { exit 0 }
    if ($handler.DelegateExecute -and $handler.DelegateExecute -ine '${STOCK_EXPLORER_DELEGATE_EXECUTE}') { exit 0 }
  }

  Add-Type -Namespace OpenChamber -Name NativeWindow -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
'@

  $shell = New-Object -ComObject Shell.Application
  $normalized = [System.IO.Path]::GetFullPath($target).TrimEnd('\\')
  $hidden = @($shell.Windows() | Where-Object {
    try { $_.FullName -ieq $explorer -and ([System.Uri]$_.LocationURL).LocalPath.TrimEnd('\\') -ieq $normalized } catch { $false }
  } | Where-Object { -not [OpenChamber.NativeWindow]::IsWindowVisible([IntPtr]$_.HWND) } | Select-Object -First 1)
  if ($hidden) {
    $shell.Open($target)
  }
} catch {
  exit 0
}
exit 0
`;

export const openWindowsFolder = (spawn: typeof nodeSpawn, folderPath: string) =>
  runPowerShellOnTarget(spawn, OPEN_FOLDER_COMMAND, folderPath);

export const selectInWindowsExplorer = (spawn: typeof nodeSpawn, filePath: string) =>
  runPowerShellOnTarget(spawn, `Start-Process -FilePath explorer.exe -ArgumentList ('/select,' + $env:${TARGET_ENV})`, filePath);
