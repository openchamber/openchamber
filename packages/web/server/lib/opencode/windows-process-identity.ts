import { execFile, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const execute = promisify(execFile);
const identityPattern = /^[a-f0-9]{32}:[0-9]{1,20}$/;
export const windowsLaunchProofSchema = z.object({
  ownerPid: z.number().int().min(2).max(0x7fffffff),
  identity: z.string().regex(identityPattern),
  ownerIdentity: z.string().regex(identityPattern),
});
type WindowsLaunchProof = z.infer<typeof windowsLaunchProofSchema>;
const validPid = (pid: unknown): pid is number => typeof pid === 'number' && Number.isInteger(pid) && pid > 1 && pid <= 0x7fffffff;

const helper = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class OpenChamberProcess {
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")]
    static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool TerminateProcess(IntPtr handle, uint exitCode);
    [DllImport("ntdll.dll")]
    static extern int NtQuerySystemInformation(int kind, byte[] buffer, int size, out int returned);
    [DllImport("ntdll.dll")]
    static extern int NtQueryInformationProcess(IntPtr handle, int kind, out ulong value, int size, out int returned);

    static string Boot() {
        byte[] data = new byte[32];
        int returned;
        if (NtQuerySystemInformation(90, data, data.Length, out returned) != 0 || returned < 16) return null;
        byte[] guid = new byte[16];
        Array.Copy(data, guid, guid.Length);
        Guid boot = new Guid(guid);
        return boot == Guid.Empty ? null : boot.ToString("N");
    }

    static string Identity(IntPtr handle, string boot) {
        ulong sequence;
        int returned;
        return NtQueryInformationProcess(handle, 92, out sequence, 8, out returned) == 0 && returned == 8 && sequence != 0
            ? boot + ":" + sequence.ToString(System.Globalization.CultureInfo.InvariantCulture) : null;
    }

    static string OwnerState(int pid, string expected, string boot) {
        IntPtr handle = OpenProcess(0x101000, false, pid);
        if (handle == IntPtr.Zero) return Marshal.GetLastWin32Error() == 87 ? "gone" : "unknown";
        try {
            uint wait = WaitForSingleObject(handle, 0);
            if (wait == 0) return "gone";
            if (wait != 258) return "unknown";
            string actual = Identity(handle, boot);
            return actual == null ? "unknown" : actual == expected ? "owned" : "gone";
        } finally { CloseHandle(handle); }
    }

    public static string Run(int pid, int owner, string expected, string expectedOwner) {
        string boot = Boot();
        if (boot == null) return "unknown";
        bool capture = expected.Length == 0;
        IntPtr handle = OpenProcess(capture ? 0x101000u : 0x101001u, false, pid);
        if (handle == IntPtr.Zero) return Marshal.GetLastWin32Error() == 87 ? "gone" : "unknown";
        try {
            uint wait = WaitForSingleObject(handle, 0);
            if (wait == 0) return "gone";
            if (wait != 258) return "unknown";
            string actual = Identity(handle, boot);
            if (actual == null) return "unknown";
            if (capture) {
                IntPtr parent = OpenProcess(0x101000, false, owner);
                if (parent == IntPtr.Zero) return "unknown";
                try {
                    string ownerIdentity = Identity(parent, boot);
                    return ownerIdentity == null || WaitForSingleObject(parent, 0) != 258
                        ? "unknown" : actual + " " + ownerIdentity;
                } finally { CloseHandle(parent); }
            }
            if (actual != expected || !expectedOwner.StartsWith(boot + ":", StringComparison.Ordinal)) return "unknown";
            string ownerState = OwnerState(owner, expectedOwner, boot);
            if (ownerState != "gone") return ownerState;
            if (!TerminateProcess(handle, 1)) return WaitForSingleObject(handle, 0) == 0 ? "gone" : "unknown";
            return WaitForSingleObject(handle, 1000) == 0 ? "stopped" : "unknown";
        } finally { CloseHandle(handle); }
    }
}
'@
`;

const run = async (pid: number, owner: number, identity: string, ownerIdentity: string, signal?: AbortSignal) => {
  if (!validPid(pid) || !validPid(owner) || pid === owner || signal?.aborted) return 'unknown';
  const command = `${helper}\n[OpenChamberProcess]::Run(${pid}, ${owner}, '${identity}', '${ownerIdentity}')`;
  try {
    const root = process.env.SystemRoot;
    if (!root || !path.win32.isAbsolute(root)) return 'unknown';
    const powershell = path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await execute(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64'),
    ], { timeout: 5_000, windowsHide: true, maxBuffer: 4096, ...(signal && { signal }) });
    return signal?.aborted ? 'unknown' : stdout.trim();
  } catch {
    return 'unknown';
  }
};

type SpawnedChild = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>;

export const captureWindowsLaunch = async (child: SpawnedChild | undefined, pid: number, owner: number) => {
  const active = () => child?.pid === pid && child.exitCode === null && child.signalCode === null;
  if (owner !== process.pid || !active()) return null;
  const [identity, ownerIdentity] = (await run(pid, owner, '', '')).split(' ');
  if (!active() || !identity || !ownerIdentity || !identityPattern.test(identity) || !identityPattern.test(ownerIdentity)) return null;
  return { identity, ownerIdentity };
};

export const reapWindowsLaunch = async (pid: number, proof: WindowsLaunchProof | undefined, signal?: AbortSignal) => {
  if (!proof) return 'unknown';
  const result = await run(pid, proof.ownerPid, proof.identity, proof.ownerIdentity, signal);
  return result === 'stopped' || result === 'gone' || result === 'owned' ? result : 'unknown';
};
