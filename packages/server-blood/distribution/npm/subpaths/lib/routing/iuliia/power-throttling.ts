import { spawn } from 'node:child_process';
import type * as API from '../../../../contracts/lib/routing/iuliia/power-throttling.js';

const script = (pid: number) => `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class OpenChamberPower {
  [StructLayout(LayoutKind.Sequential)] public struct State { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetProcessInformation(IntPtr process, int kind, ref State state, int size);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  public static int Off(int pid) {
    IntPtr process = OpenProcess(0x0200, false, pid);
    if (process == IntPtr.Zero) return Marshal.GetLastWin32Error();
    State state = new State(); state.Version = 1; state.ControlMask = 1; state.StateMask = 0;
    int code = SetProcessInformation(process, 4, ref state, 12) ? 0 : Marshal.GetLastWin32Error();
    CloseHandle(process);
    return code;
  }
}
"@
exit [OpenChamberPower]::Off(${pid})
`;
export const optOutOfPowerThrottling: typeof API.optOutOfPowerThrottling = ({ platform = process.platform, pid = process.pid, run = spawn } = {}) => {
  if (platform !== 'win32') return null;
  const encoded = Buffer.from(script(pid), 'utf16le').toString('base64');
  const child = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
    { stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
  return child;
};
