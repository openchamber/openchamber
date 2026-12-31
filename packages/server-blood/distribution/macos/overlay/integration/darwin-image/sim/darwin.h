#pragma once
// Linux control for the launcher's protocol logic only. It substitutes the
// Darwin calls with rough equivalents and says nothing about XNU, code
// signing or the sandbox. Only the Linux protocol test uses this header.
#ifdef __APPLE__
#error "The simulation must not shadow the macOS SDK"
#endif
#include <errno.h>
#include <fcntl.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/pidfd.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/ptrace.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

// libcrypto without its headers. SHA256_CTX is 112 bytes.
typedef struct { uint64_t state[16]; } SHA256_CTX;
extern int SHA256_Init(SHA256_CTX *);
extern int SHA256_Update(SHA256_CTX *, const void *, size_t);
extern int SHA256_Final(unsigned char *, SHA256_CTX *);

#define CC_SHA256_CTX SHA256_CTX
#define CC_SHA256_Init SHA256_Init
#define CC_SHA256_Update SHA256_Update
#define CC_SHA256_Final SHA256_Final
#define CC_LONG size_t
#define PROC_PIDPATHINFO_MAXSIZE 4096
#define SO_NOSIGPIPE SO_KEEPALIVE

__attribute__((unused)) static int proc_pidpath(int pid, void *out, uint32_t size) {
    char name[64];
    snprintf(name, sizeof name, "/proc/%d/exe", pid);
    return (int)readlink(name, out, size);
}

struct proc_fdinfo { int32_t proc_fd; uint32_t proc_fdtype; };
enum { PROC_PIDLISTFDS = 1 };
__attribute__((unused)) static int proc_pidinfo(int pid, int kind, uint64_t arg, void *out, int size) {
    (void)pid; (void)kind; (void)arg;
    int n = 0;
    for (int fd = 0; fd < 4096 && n < size / 8; fd++)
        if (fcntl(fd, F_GETFD) >= 0) ((struct proc_fdinfo *)out)[n++].proc_fd = fd;
    errno = 0; // Like libproc, which sets errno only on failure.
    return n * 8;
}

// The whole file stands in for the CodeDirectory.
__attribute__((unused)) int csops(pid_t pid, unsigned op, void *data, size_t size) {
    if (op == 0) {
        const char *flags = getenv("SIM_CS_FLAGS");
        *(uint32_t *)data = flags ? (uint32_t)strtoul(flags, NULL, 0) : 0x10301;
        return 0;
    }
    char name[64], buf[65536];
    unsigned char digest[32];
    snprintf(name, sizeof name, "/proc/%d/exe", pid);
    int fd = open(name, O_RDONLY | O_CLOEXEC);
    SHA256_CTX ctx;
    SHA256_Init(&ctx);
    ssize_t n;
    while ((n = read(fd, buf, sizeof buf)) > 0) SHA256_Update(&ctx, buf, (size_t)n);
    SHA256_Final(digest, &ctx);
    if (fd >= 0) close(fd);
    memcpy(data, digest, size);
    return n;
}

struct kevent { uintptr_t ident; int16_t filter; uint16_t flags; uint32_t fflags; intptr_t data; void *udata; };
#define EV_SET(e, i, f, l, n, d, u) (*(e) = (struct kevent){i, f, l, n, d, u})
enum { EVFILT_PROC = -5, EV_ADD = 1 };
#define NOTE_EXIT 0x80000000U
#define NOTE_EXEC 0x20000000U
__attribute__((unused)) static int kqueue(void) { return open("/dev/null", O_RDONLY | O_CLOEXEC); }
__attribute__((unused)) static int kevent(int queue, const struct kevent *add, int count,
        struct kevent *event, int size, const struct timespec *t) {
    if (count) {
        int fd = pidfd_open((pid_t)add->ident, 0);
        if (fd < 0) return -1;
        int ok = dup3(fd, queue, O_CLOEXEC) == queue;
        close(fd);
        return ok ? 0 : -1;
    }
    (void)event; (void)size;
    struct pollfd p = {queue, POLLIN, 0};
    return poll(&p, 1, (int)(t->tv_sec * 1000 + t->tv_nsec / 1000000));
}

#define POSIX_SPAWN_START_SUSPENDED 0
#define POSIX_SPAWN_CLOEXEC_DEFAULT 0
static int sim_map[4];
#define posix_spawn_file_actions_init(f) (memset(sim_map, -1, sizeof sim_map), (void)(f), 0)
#define posix_spawn_file_actions_destroy(f) ((void)(f))
#define posix_spawn_file_actions_adddup2(f, from, to) (sim_map[to] = (from), 0)
// Stop after exec and before the first instruction, like START_SUSPENDED.
__attribute__((unused)) static int sim_spawn(pid_t *out, const char *file, char *const argv[], char *const env[]) {
    pid_t pid = fork();
    if (!pid) {
        for (int sig = 1; sig < NSIG; sig++) signal(sig, SIG_DFL);
        for (int i = 0; i < 4; i++) if (sim_map[i] >= 0 && dup2(sim_map[i], i) < 0) _exit(1);
        close(2);
        if (sim_map[3] < 0) close(3);
        close_range(4, ~0U, 0);
        ptrace(PTRACE_TRACEME, 0, 0, 0);
        execve(file, argv, env);
        _exit(1);
    }
    int status;
    if (pid < 0 || waitpid(pid, &status, 0) != pid || !WIFSTOPPED(status) ||
        ptrace(PTRACE_DETACH, pid, 0, SIGSTOP) || waitpid(pid, &status, WUNTRACED) != pid) return 1;
    *out = pid;
    return 0;
}
#define posix_spawn(pid, file, files, attr, argv, env) sim_spawn(pid, file, argv, env)

// What xnu may do with RLIMIT_DATA: 0 refuses, 1 applies it, 2 accepts it and
// then refuses every mapping.
#ifndef SIM_DATA_LIMIT
#define SIM_DATA_LIMIT 0
#endif
__attribute__((unused)) static int sim_blocked;
__attribute__((unused)) static int sim_setrlimit(int kind, const struct rlimit *limit) {
    if (kind != RLIMIT_DATA || SIM_DATA_LIMIT == 1) return setrlimit(kind, limit);
    if (SIM_DATA_LIMIT == 0) { errno = EINVAL; return -1; }
    sim_blocked = limit->rlim_cur != RLIM_INFINITY;
    return 0;
}
__attribute__((unused)) static void *sim_mmap(void *at, size_t size, int prot, int flags, int fd, off_t offset) {
    if (sim_blocked) { errno = ENOMEM; return MAP_FAILED; }
    return mmap(at, size, prot, flags, fd, offset);
}
#define setrlimit sim_setrlimit
#define mmap sim_mmap

typedef struct { uint64_t phys_footprint; } task_vm_info_data_t;
typedef unsigned mach_msg_type_number_t;
typedef void *task_info_t;
enum { TASK_VM_INFO, TASK_VM_INFO_COUNT, KERN_SUCCESS = 0 };
#define mach_task_self() 0
// Opened before the image confines itself: a Mach trap needs no file.
static int sim_statm;
__attribute__((constructor)) static void sim_open_statm(void) {
    int fd = open("/proc/self/statm", O_RDONLY | O_CLOEXEC);
    sim_statm = fcntl(fd, F_DUPFD_CLOEXEC, 50);
    close(fd);
}
__attribute__((unused)) static int task_info(int task, int kind, task_info_t out, unsigned *count) {
    (void)task; (void)kind; (void)count;
    unsigned long total = 0, resident = 0;
    char text[128] = {0};
    int ok = pread(sim_statm, text, sizeof text - 1, 0) > 0 && sscanf(text, "%lu %lu", &total, &resident) == 2;
    ((task_vm_info_data_t *)out)->phys_footprint = resident * 4096;
    return !ok;
}

// Refuse the same operations with seccomp for this one test image. The
// watchdog thread already runs and keeps its access to /proc.
__attribute__((unused)) static int sandbox_init(const char *profile, uint64_t flags, char **error) {
    (void)error;
    if (flags || strcmp(profile, "(version 1)(deny default)")) return -1;
    static const int denied[] = {__NR_open, __NR_openat, __NR_openat2, __NR_socket, __NR_fork,
                                 __NR_vfork, __NR_clone, __NR_clone3, __NR_execve, __NR_execveat};
    enum { COUNT = sizeof denied / sizeof *denied };
    struct sock_filter code[2 * COUNT + 2] = {BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr))};
    for (int i = 0; i < COUNT; i++) {
        code[2 * i + 1] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, (unsigned)denied[i], 0, 1);
        code[2 * i + 2] = (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM);
    }
    code[2 * COUNT + 1] = (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW);
    struct sock_fprog program = {2 * COUNT + 2, code};
    return prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program);
}
