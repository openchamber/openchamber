#pragma once
// What the app uses of Linux and glibc that is newer than the systems it supports:
// glibc 2.28 and the 4.18 kernel of RHEL 8 and Debian 10. Node 24, which ran the
// server before, starts there. A new system call needs a fallback here first.
// _GNU_SOURCE must be set before the first system header.
#ifdef __linux__
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

// The same numbers on x86-64 and arm64. Old headers lack them.
enum { oc_sys_pidfd_send_signal = 424, oc_sys_pidfd_open = 434, oc_sys_close_range = 436, oc_sys_openat2 = 437 };
#ifndef F_SEAL_FUTURE_WRITE
#define F_SEAL_FUTURE_WRITE 0x0010
#endif

// Old container filters answer EPERM for a system call they do not know.
static inline int oc_missing(void) { return errno == ENOSYS || errno == EPERM; }

// Closes every descriptor from `first` up, or only marks them to close on exec.
// Safe between fork and exec: no allocation and no locks.
static inline int oc_close_range(unsigned first, int on_exec) {
    if (!syscall(oc_sys_close_range, first, ~0U, on_exec ? 4U : 0U)) return 0;
    // Linux 5.9 and 5.10 know the call but not the flag.
    if (!oc_missing() && errno != EINVAL) return -1;
    int dir = open("/proc/self/fd", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (dir < 0) return -1;
    _Alignas(struct dirent64) char buf[2048];
    long n;
    while ((n = syscall(SYS_getdents64, dir, buf, sizeof buf)) > 0) {
        for (long at = 0; at < n;) {
            struct dirent64 *entry = (struct dirent64 *)(buf + at);
            at += entry->d_reclen;
            if (entry->d_name[0] < '0' || entry->d_name[0] > '9') continue;
            int fd = 0;
            for (const char *c = entry->d_name; *c; c++) fd = fd * 10 + (*c - '0');
            if ((unsigned)fd < first || fd == dir) continue;
            // Like the call itself, closing reports no error of a file system.
            if (!on_exec) close(fd);
            else if (fcntl(fd, F_SETFD, FD_CLOEXEC)) { close(dir); return -1; }
        }
    }
    close(dir);
    return n ? -1 : 0;
}

// A handle that names one process for good: a pidfd, or before Linux 5.3 its
// folder in /proc, which answers ESRCH once the process is gone, even when the
// number is given to another one. Only oc_process_ended and oc_process_signal
// may use it, poll sees a folder as always ready.
static inline int oc_process_open(pid_t pid) {
    long fd = syscall(oc_sys_pidfd_open, pid, 0);
    if (fd >= 0 || !oc_missing()) return (int)fd;
    if (pid <= 0) { errno = EINVAL; return -1; }
    char path[32];
    snprintf(path, sizeof path, "/proc/%d", (int)pid);
    int dir = open(path, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (dir < 0 && errno == ENOENT) errno = ESRCH;
    return dir;
}

// The number of the live process behind a folder, 0 when it has ended.
static inline pid_t oc_process_number(int dir) {
    char line[512];
    int fd = openat(dir, "stat", O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0;
    ssize_t n = read(fd, line, sizeof line - 1);
    close(fd);
    if (n <= 0) return 0;
    line[n] = 0;
    const char *state = strrchr(line, ')');
    if (!state || state[1] != ' ' || state[2] == 'Z' || state[2] == 'X') return 0;
    return (pid_t)strtol(line, NULL, 10);
}

static inline int oc_process_folder(int handle) {
    struct stat st;
    return !fstat(handle, &st) && S_ISDIR(st.st_mode);
}

// 1 when the process has ended, 0 when it still runs after `timeout`
// milliseconds, -1 on an error.
static inline int oc_process_ended(int handle, int timeout) {
    if (!oc_process_folder(handle)) {
        struct pollfd p = {handle, POLLIN, 0};
        int rc;
        do rc = poll(&p, 1, timeout); while (rc < 0 && errno == EINTR);
        return rc < 0 || (p.revents & POLLNVAL) ? -1 : rc > 0;
    }
    for (;;) {
        if (!oc_process_number(handle)) return 1;
        if (!timeout) return 0;
        int step = timeout > 0 && timeout < 20 ? timeout : 20;
        poll(NULL, 0, step);
        if (timeout > 0) timeout -= step;
    }
}

static inline int oc_process_signal(int handle, int number) {
    if (!oc_process_folder(handle)) return (int)syscall(oc_sys_pidfd_send_signal, handle, number, NULL, 0);
    pid_t pid = oc_process_number(handle);
    if (!pid) { errno = ESRCH; return -1; }
    return kill(pid, number);
}

// Names the mount a descriptor is on, -1 when it cannot be read.
static inline long oc_mount(int fd) {
    char path[48], text[512];
    snprintf(path, sizeof path, "/proc/self/fdinfo/%d", fd);
    int info = open(path, O_RDONLY | O_CLOEXEC);
    if (info < 0) return -1;
    ssize_t n = read(info, text, sizeof text - 1);
    close(info);
    if (n <= 0) return -1;
    text[n] = 0;
    const char *id = strstr(text, "mnt_id:");
    return id ? strtol(id + 7, NULL, 10) : -1;
}

// Opens a path below `dir` without following a link or entering a mount.
static inline int oc_open_beneath(int dir, const char *path, int flags) {
    const struct { uint64_t flags, mode, resolve; } how = {
        // RESOLVE_NO_XDEV, RESOLVE_NO_SYMLINKS and RESOLVE_BENEATH.
        .flags = (uint64_t)flags | O_CLOEXEC | O_NOFOLLOW, .resolve = 0x01 | 0x04 | 0x08,
    };
    long opened = syscall(oc_sys_openat2, dir, path, &how, sizeof how);
    if (opened >= 0 || !oc_missing()) return (int)opened;
    if (*path == '/' || !*path) { errno = *path ? EXDEV : ENOENT; return -1; }
    long mount = oc_mount(dir);
    if (mount < 0) { errno = ENOSYS; return -1; }
    int at = dir;
    while (*path) {
        char part[NAME_MAX + 1];
        size_t size = strcspn(path, "/"), next = size + strspn(path + size, "/");
        int last = !path[next];
        int fd = -1;
        if (size > NAME_MAX) errno = ENAMETOOLONG;
        else {
            memcpy(part, path, size);
            part[size] = 0;
            if (!strcmp(part, "..")) errno = EXDEV;
            else fd = openat(at, part, last ? flags | O_CLOEXEC | O_NOFOLLOW | (path[size] ? O_DIRECTORY : 0)
                                            : O_PATH | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
        }
        int error = errno;
        if (at != dir) close(at);
        if (fd < 0) { errno = error; return -1; }
        at = fd;
        if (oc_mount(at) != mount) { close(at); errno = EXDEV; return -1; }
        path += next;
    }
    return at;
}
#endif
