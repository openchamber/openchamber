import { spawn as nodeSpawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';

import { findExecutableOnPath } from '../tunnels/executable-search.js';
import { openWindowsFolder } from './windows-shell-open.js';

const pwsh = process.platform === 'win32' ? null : findExecutableOnPath('pwsh', { platform: process.platform });

const FOLDER = '/work/OC #Check';
const EXPLORER = 'C:\\Windows\\explorer.exe';
const SHELL_DELEGATE = '{11dbb47c-a525-400b-9e80-a54615a090c0}';
const STOCK_REGISTRY = {
  'Directory\\shell': { '(default)': 'none' },
  'Folder\\shell': {},
  'Folder\\shell\\open\\command': { '(default)': 'C:\\Windows\\Explorer.exe', DelegateExecute: SHELL_DELEGATE },
};
const HIDDEN_WINDOW = { FullName: EXPLORER, LocationURL: 'file:///work/OC%20%23Check', HWND: 0 };

// Stands in for Windows: the registry, the shell's window list and user32. The script under test runs for real.
const WINDOWS = `
$env:windir = 'C:\\Windows'
$fixture = $env:FIXTURE | ConvertFrom-Json -AsHashtable
Microsoft.PowerShell.Utility\\Add-Type -TypeDefinition 'namespace OpenChamber { public static class NativeWindow { public static bool IsWindowVisible(System.IntPtr window) { return window != System.IntPtr.Zero; } } }'
function Add-Type { }
function Test-Path { param($LiteralPath) $fixture.registry.ContainsKey($LiteralPath.Replace('Registry::HKEY_CLASSES_ROOT\\', '')) }
function Get-ItemProperty {
  param($LiteralPath, $ErrorAction)
  $key = $LiteralPath.Replace('Registry::HKEY_CLASSES_ROOT\\', '')
  if (-not $fixture.registry.ContainsKey($key)) {
    if ($ErrorAction -eq 'Stop') { throw "Missing key $key" }
    return
  }
  [pscustomobject]$fixture.registry[$key]
}
function New-Object {
  if ($fixture.comFails) { throw 'COM is blocked' }
  $shell = [pscustomobject]@{}
  $shell | Add-Member ScriptMethod Windows { $fixture.windows | ForEach-Object { [pscustomobject]$_ } }
  $shell | Add-Member ScriptMethod Open { param($path) [Console]::Out.WriteLine("restore $path") }
  $shell
}
`;
const LAUNCH_SUCCEEDS = 'function Start-Process { param($FilePath, $ErrorAction) [Console]::Out.WriteLine("launch $FilePath") }\n';

// Reports the way a cmdlet does: the script goes on unless the caller asks it to stop.
const LAUNCH_FAILS = "function Start-Process { [CmdletBinding()] param($FilePath) Write-Error 'No handler' }\n";

const open = async ({ registry = STOCK_REGISTRY, windows = [HIDDEN_WINDOW], comFails = false, launch = LAUNCH_SUCCEEDS } = {}) => {
  let output = '';
  let closed;
  const spawn = (_program, args, options) => {
    const command = args.at(-1);
    const child = nodeSpawn(pwsh, [...args.slice(0, -1), `${WINDOWS}${launch}${command}`], {
      ...options,
      env: { ...options.env, FIXTURE: JSON.stringify({ registry, windows, comFails }) },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    child.stdout.on('data', (chunk) => { output += chunk; });
    closed = new Promise((resolve) => child.once('close', resolve));
    return child;
  };
  const failure = await openWindowsFolder(spawn, FOLDER).then(() => null, (error) => error.message);
  await closed;
  return { failure, actions: output.split('\n').filter(Boolean) };
};

describe.skipIf(!pwsh)('opening a Windows folder', { timeout: 30_000 }, () => {
  it('restores the hidden Explorer window when Windows opens folders in Explorer', async () => {
    expect(await open()).toEqual({ failure: null, actions: [`launch ${FOLDER}`, `restore ${FOLDER}`] });
  });

  it('fails when the launch itself fails, without touching any window', async () => {
    expect(await open({ launch: LAUNCH_FAILS })).toEqual({ failure: 'Explorer launch failed with code 1', actions: [] });
  });

  it('succeeds when only the window check fails', async () => {
    expect(await open({ comFails: true })).toEqual({ failure: null, actions: [`launch ${FOLDER}`] });
  });

  it.each([
    ['a replacement whose command mentions Explorer', {
      registry: {
        ...STOCK_REGISTRY,
        'Folder\\shell\\open\\command': { '(default)': '"C:\\Opus\\dopusrt.exe" /replace C:\\Windows\\explorer.exe "%1"' },
      },
    }],
    ['a replacement registered for directories only', {
      registry: {
        ...STOCK_REGISTRY,
        'Directory\\shell\\open': {},
        'Directory\\shell\\open\\command': { '(default)': '"C:\\Opus\\dopus.exe" "%1"' },
      },
    }],
    ['a replacement delegate next to the stock command', {
      registry: {
        ...STOCK_REGISTRY,
        'Folder\\shell\\open\\command': { '(default)': EXPLORER, DelegateExecute: '{00000000-0000-0000-0000-000000000001}' },
      },
    }],
    ['a default verb that has no command', {
      registry: { ...STOCK_REGISTRY, 'Folder\\shell': { '(default)': 'openinother' } },
    }],
    ['a hidden window of another program', {
      windows: [{ ...HIDDEN_WINDOW, FullName: 'C:\\Opus\\explorer.exe' }],
    }],
    ['a visible Explorer window', { windows: [{ ...HIDDEN_WINDOW, HWND: 1 }] }],
  ])('leaves the default launch alone for %s', async (_case, fixture) => {
    expect(await open(fixture)).toEqual({ failure: null, actions: [`launch ${FOLDER}`] });
  });
});
