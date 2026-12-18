using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class SwarmWindowJob {
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int kind, byte[] info, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static void OwnCurrentProcess() {
        if (IntPtr.Size != 8) throw new PlatformNotSupportedException("Use 64-bit PowerShell.");
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Win32Exception();
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on x64. LimitFlags follows two LARGE_INTEGERs.
        byte[] limits = new byte[144];
        Buffer.BlockCopy(BitConverter.GetBytes(0x2000), 0, limits, 16, 4); // KILL_ON_JOB_CLOSE
        if (!SetInformationJobObject(job, 9, limits, (uint)limits.Length) ||
            !AssignProcessToJobObject(job, GetCurrentProcess())) {
            int error = Marshal.GetLastWin32Error();
            CloseHandle(job);
            throw new Win32Exception(error);
        }
        // The handle is non-inheritable. Windows closes it when this PowerShell exits,
        // killing every descendant, including detached Chrome/OpenCode subprocesses.
    }
}
