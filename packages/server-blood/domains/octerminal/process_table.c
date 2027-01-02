// Process facts for terminal cleanup on macOS, which has no /proc, and process
// handles on Linux. Every target compiles this file. Windows gets only the
// refusals: no PIDs, no records and no handle. Its Job Objects end a terminal.
#ifdef __APPLE__
#ifndef _DARWIN_C_SOURCE
#define _DARWIN_C_SOURCE
#endif
#include <errno.h>
#include <libproc.h>
#include <limits.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <unistd.h>
#elif defined(__linux__)
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <errno.h>
#include <sys/syscall.h>
#include <unistd.h>
#endif
#include <stdint.h>

// One PID per line. Returns the length needed and writes only when it fits.
uint64_t octerminal_pids(unsigned char *out, uint64_t size) {
#ifdef __APPLE__
    int bytes = proc_listpids(PROC_ALL_PIDS, 0, NULL, 0);
    if (bytes <= 0 || bytes > INT_MAX / 2) return 0;
    size_t cap = (size_t)bytes + 256 * sizeof(pid_t);
    pid_t *pids = malloc(cap);
    if (!pids) return 0;
    int got = proc_listpids(PROC_ALL_PIDS, 0, pids, (int)cap);
    size_t count = got > 0 ? (size_t)got / sizeof(pid_t) : 0;
    char line[16];
    uint64_t need = 0;
    for (size_t i = 0; i < count; ++i) {
        if (pids[i] > 1) need += (uint64_t)snprintf(line, sizeof line, "%d\n", pids[i]);
    }
    if (need <= size) {
        uint64_t at = 0;
        for (size_t i = 0; i < count; ++i) {
            if (pids[i] <= 1) continue;
            int n = snprintf(line, sizeof line, "%d\n", pids[i]);
            memcpy(out + at, line, (size_t)n);
            at += (uint64_t)n;
        }
    }
    free(pids);
    return need;
#else
    (void)out;
    (void)size;
    return 0;
#endif
}

// "parent session start name", or 0 for a process that is gone, a zombie or
// hidden from this user. No Darwin call returns the session together with the
// start time, so equal records around getsid prove that the PID kept its owner.
uint64_t octerminal_process(uint32_t pid, unsigned char *out, uint64_t size) {
#ifdef __APPLE__
    if (pid <= 1 || pid > INT_MAX) return 0;
    struct proc_bsdinfo a, b;
    if (proc_pidinfo((int)pid, PROC_PIDTBSDINFO, 0, &a, (int)sizeof a) != (int)sizeof a) return 0;
    pid_t sid = getsid((pid_t)pid);
    if (sid < 0) return 0;
    if (proc_pidinfo((int)pid, PROC_PIDTBSDINFO, 0, &b, (int)sizeof b) != (int)sizeof b) return 0;
    if (a.pbi_status == SZOMB || b.pbi_status == SZOMB || a.pbi_ppid != b.pbi_ppid ||
        a.pbi_pgid != b.pbi_pgid || a.pbi_start_tvsec != b.pbi_start_tvsec ||
        a.pbi_start_tvusec != b.pbi_start_tvusec) return 0;
    char name[sizeof b.pbi_comm + 1];
    memcpy(name, b.pbi_comm, sizeof b.pbi_comm);
    name[sizeof b.pbi_comm] = 0;
    // The caller decodes UTF-8 and must not lose a process over its name.
    for (char *p = name; *p; ++p) if (*p < 32 || *p > 126) *p = '?';
    char text[128];
    int n = snprintf(text, sizeof text, "%u %d %llu.%06llu %s", b.pbi_ppid, (int)sid,
        (unsigned long long)b.pbi_start_tvsec, (unsigned long long)b.pbi_start_tvusec, name);
    if (n <= 0 || (size_t)n >= sizeof text || (uint64_t)n > size) return 0;
    memcpy(out, text, (size_t)n);
    return (uint64_t)n;
#else
    (void)pid;
    (void)out;
    (void)size;
    return 0;
#endif
}

// A denied probe still means the PID is taken.
int32_t octerminal_taken(uint32_t pid) {
#ifdef __APPLE__
    if (pid <= 1 || pid > INT_MAX) return 1;
    return kill((pid_t)pid, 0) == 0 || errno != ESRCH;
#else
    (void)pid;
    return 1;
#endif
}

#ifdef __linux__
// Headers of older systems do not name them. A kernel without them answers so.
#ifndef SYS_pidfd_open
#define SYS_pidfd_open 434
#endif
#ifndef SYS_pidfd_send_signal
#define SYS_pidfd_send_signal 424
#endif
#endif

// A Linux process handle, -1 when the process is gone or no handle can be
// opened, or -2 when this system has none. Old container filters report EPERM
// for a system call they do not know.
int32_t octerminal_hold(uint32_t pid) {
#if defined(__linux__) && defined(SYS_pidfd_open) && defined(SYS_pidfd_send_signal)
    long fd = syscall(SYS_pidfd_open, (pid_t)pid, 0);
    if (fd >= 0) return (int32_t)fd;
    return errno == ENOSYS || errno == EPERM ? -2 : -1;
#else
    (void)pid;
    return -2;
#endif
}

// Signals the held process unless `sig` is 0, then closes the handle.
void octerminal_finish(int32_t held, int32_t sig) {
#if defined(__linux__) && defined(SYS_pidfd_open) && defined(SYS_pidfd_send_signal)
    if (held < 0) return;
    if (sig > 0) (void)syscall(SYS_pidfd_send_signal, held, sig, NULL, 0);
    (void)close(held);
#else
    (void)held;
    (void)sig;
#endif
}
