// Darwin workflow launcher. See integration/darwin-image/DOCUMENTATION.md.
//
// The server forks one guardian per frame. The guardian leads its own
// process group, starts the installed image suspended, asks the kernel for
// its cdhash and only then resumes it and feeds the request. The server
// opens no descriptors, so a concurrent fork elsewhere cannot leak one.
#include <errno.h>
#include <fcntl.h>
#include <libproc.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include "automation_digest.h"

#ifndef OCWF_CDHASH
// An unsealed build has no image identity to compare with.
uint64_t ocautomation_run(const char *src, uint64_t len, char *out, uint64_t cap) {
    (void)src; (void)len; (void)out; (void)cap;
    return 0;
}
#else
#include "darwin_code.h"

#ifndef OCWF_DEADLINE_MS
#define OCWF_DEADLINE_MS 15000
#endif

struct ocwf_result { uint64_t size; char data[]; };
struct ocwf_image { const char *name; const unsigned char *digest, *cdhash; };

static const struct ocwf_image ocwf_vm = {"/oc-workflow-vm", automation_digest, automation_cdhash};
#ifdef OCWF_HAS_ENGINE
static const struct ocwf_image ocwf_engine = {"/oc-workflow-engine", engine_digest, engine_cdhash};
#endif

static int64_t ocwf_ms(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) return INT64_MAX;
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// Resolve only beside the running server. Never use the project, PATH, a
// client field or the OpenCode installation.
static int ocwf_locate(const struct ocwf_image *image, char file[PROC_PIDPATHINFO_MAXSIZE]) {
    int n = proc_pidpath(getpid(), file, PROC_PIDPATHINFO_MAXSIZE);
    if (n <= 0 || n >= PROC_PIDPATHINFO_MAXSIZE || file[0] != '/') return 0;
    file[n] = 0;
    char *tail = strrchr(file, '/');
    if ((size_t)(tail - file) + strlen(image->name) >= PROC_PIDPATHINFO_MAXSIZE) return 0;
    strcpy(tail, image->name);
    int fd = open(file, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    struct stat st;
    int ok = fd >= 0 && !fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_size > 0 &&
        st.st_size <= 512 * 1024 * 1024 && !(st.st_mode & 0022) &&
        ocode_file(fd, st.st_size, image->digest);
    if (fd >= 0) close(fd);
    return ok;
}

// Descriptors 0..3 are the only ones a child can receive.
static pid_t ocwf_start(const struct ocwf_image *image, const char *file, int in, int out, int channel) {
    char *const argv[] = {(char *)image->name + 1, NULL};
    char *const env[] = {"HOME=/nonexistent", "PATH=/nonexistent", "BUN_JSC_gcMaxHeapSize=268435456", NULL};
    posix_spawn_file_actions_t files;
    posix_spawnattr_t attr;
    sigset_t none, all;
    pid_t pid = -1;
    sigemptyset(&none);
    sigfillset(&all);
    if (posix_spawn_file_actions_init(&files)) return -1;
    if (posix_spawnattr_init(&attr)) { posix_spawn_file_actions_destroy(&files); return -1; }
    int failed = posix_spawnattr_setflags(&attr, POSIX_SPAWN_START_SUSPENDED | POSIX_SPAWN_CLOEXEC_DEFAULT |
            POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK) ||
        posix_spawnattr_setsigdefault(&attr, &all) || posix_spawnattr_setsigmask(&attr, &none) ||
        posix_spawn_file_actions_adddup2(&files, in, 0) || posix_spawn_file_actions_adddup2(&files, out, 1) ||
        (channel >= 0 && posix_spawn_file_actions_adddup2(&files, channel, 3)) ||
        posix_spawn(&pid, file, &files, &attr, argv, env);
    posix_spawn_file_actions_destroy(&files);
    posix_spawnattr_destroy(&attr);
    if (failed) return -1;
    // No instruction of the image has run and it has received no input.
    if (!ocode_matches(pid, image->cdhash) || kill(pid, SIGCONT)) {
        kill(pid, SIGKILL);
        while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
        return -1;
    }
    return pid;
}

// Move clear of the numbers passed to children. The guardian has one thread.
static int ocwf_pair(int pair[2], int socket) {
    if (socket ? socketpair(AF_UNIX, SOCK_STREAM, 0, pair) : pipe(pair)) return 0;
    for (int i = 0; i < 2; i++) {
        int fd = fcntl(pair[i], F_DUPFD_CLOEXEC, 10), on = 1;
        if (fd < 0) return 0;
        close(pair[i]);
        pair[i] = fd;
        if (socket && setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on)) return 0;
    }
    return 1;
}

static int ocwf_retry(void) { return errno == EAGAIN || errno == EINTR; }

static void ocwf_shut(int *fd) {
    if (*fd >= 0) close(*fd);
    *fd = -1;
}

// 1 while running, 0 after a clean exit, -1 otherwise. Forgets a reaped PID
// so that it can never be signalled again.
static int ocwf_reap(pid_t *pid) {
    int status;
    pid_t ended = waitpid(*pid, &status, WNOHANG);
    if (!ended || (ended < 0 && errno == EINTR)) return 1;
    *pid = 0;
    return ended > 0 && WIFEXITED(status) && !WEXITSTATUS(status) ? 0 : -1;
}

// The descriptor limit can be in the hundreds of thousands. Ask the kernel
// which ones exist. One thread is left, so the second pass must be empty.
static int ocwf_close_all(void) {
    size_t bytes = (size_t)getdtablesize() * sizeof(struct proc_fdinfo);
    struct proc_fdinfo *open_fds = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    if (open_fds == MAP_FAILED || bytes > INT_MAX) return 0;
    for (int pass = 0; pass < 2; pass++) {
        errno = 0;
        int used = proc_pidinfo(getpid(), PROC_PIDLISTFDS, 0, open_fds, (int)bytes);
        if (used < 0) return 0;
        // Darwin reports zero with errno set on failure.
        if (!used) return pass > 0 && !errno && !munmap(open_fds, bytes);
        for (int i = 0; i < used / (int)sizeof *open_fds; i++) close(open_fds[i].proc_fd);
    }
    return 0;
}

static void ocwf_guard(pid_t owner, const char *src, uint64_t len, struct ocwf_result *result, uint64_t cap) {
    // Drop the server's descriptors and handlers before doing anything else.
    if (!ocwf_close_all() || open("/dev/null", O_RDWR) != 0 || dup(0) != 1 || dup(0) != 2) _exit(120);
    for (int sig = 1; sig < NSIG; sig++) signal(sig, SIG_DFL);
    if (signal(SIGPIPE, SIG_IGN) == SIG_ERR || setpgid(0, 0) || chdir("/")) _exit(120);
    sigset_t none;
    sigemptyset(&none);
    if (sigprocmask(SIG_SETMASK, &none, NULL)) _exit(120);

    struct kevent watch;
    int queue = kqueue();
    EV_SET(&watch, (uintptr_t)owner, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
    if (queue < 0 || fcntl(queue, F_SETFD, FD_CLOEXEC) || kevent(queue, &watch, 1, NULL, 0, NULL) ||
        getppid() != owner) _exit(121);

    char file[PROC_PIDPATHINFO_MAXSIZE];
    int in[2] = {-1, -1}, out[2] = {-1, -1}, channel[2] = {-1, -1};
#ifdef OCWF_HAS_ENGINE
    char program[PROC_PIDPATHINFO_MAXSIZE];
    if (!ocwf_locate(&ocwf_engine, program) || !ocwf_pair(channel, 1)) _exit(122);
#endif
    if (!ocwf_locate(&ocwf_vm, file) || !ocwf_pair(in, 0) || !ocwf_pair(out, 0) ||
        fcntl(in[1], F_SETFL, O_NONBLOCK) || fcntl(out[0], F_SETFL, O_NONBLOCK) ||
        setrlimit(RLIMIT_CORE, &(struct rlimit){0, 0}) || setrlimit(RLIMIT_CPU, &(struct rlimit){10, 10}) ||
        setrlimit(RLIMIT_FSIZE, &(struct rlimit){cap, cap})) _exit(122);

    pid_t engine = 0, vm = ocwf_start(&ocwf_vm, file, in[0], out[1], channel[1]);
    if (vm < 0) _exit(123);
    ocwf_shut(&in[0]);
    ocwf_shut(&out[1]);
    ocwf_shut(&channel[1]);
    int64_t deadline = ocwf_ms() + OCWF_DEADLINE_MS;
    uint64_t sent = 0, size = 0;
    for (;;) {
        struct kevent event;
        const struct timespec now = {0, 0};
        int lost = kevent(queue, NULL, 0, &event, 1, &now);
        if ((lost && !(lost < 0 && errno == EINTR)) || getppid() != owner || ocwf_ms() >= deadline) break;
        // Reap before draining: everything a finished image wrote is then
        // already in the pipe.
        if (vm && ocwf_reap(&vm) < 0) break;
        if (engine && ocwf_reap(&engine) < 0) break;

        while (in[1] >= 0) {
            size_t left = len - sent;
            ssize_t n = left ? write(in[1], src + sent, left < 65536 ? left : 65536) : 0;
            if (n > 0) { sent += (uint64_t)n; continue; }
            if (n < 0 && ocwf_retry()) break;
            ocwf_shut(&in[1]); // Complete, or the image stopped reading.
        }
        int bad = 0;
        while (out[0] >= 0) {
            ssize_t n = read(out[0], result->data + size, cap - size);
            if (n < 0 && ocwf_retry()) break;
            if (n < 0 || (uint64_t)n >= cap - size) { bad = 1; break; }
            if (!n) ocwf_shut(&out[0]);
            size += (uint64_t)n;
        }
        if (bad) break;
#ifdef OCWF_HAS_ENGINE
        // Replay can reopen an engine. Reap its predecessor successfully
        // before passing a fresh channel to the confined VM.
        char byte;
        ssize_t asked = channel[0] < 0 || engine ? -1 : recv(channel[0], &byte, 1, MSG_DONTWAIT);
        if (asked > 0) {
            int pair[2];
            if (byte != 'E' || !ocwf_pair(pair, 1)) break;
            engine = ocwf_start(&ocwf_engine, program, pair[0], pair[0], -1);
            if (engine < 0) { engine = 0; break; }
            ocwf_shut(&pair[0]);
            struct iovec io = {&byte, 1};
            union { struct cmsghdr align; char bytes[CMSG_SPACE(sizeof(int))]; } control = {0};
            struct msghdr msg = {.msg_iov=&io, .msg_iovlen=1, .msg_control=control.bytes, .msg_controllen=sizeof control.bytes};
            struct cmsghdr *c = CMSG_FIRSTHDR(&msg);
            c->cmsg_level = SOL_SOCKET;
            c->cmsg_type = SCM_RIGHTS;
            c->cmsg_len = CMSG_LEN(sizeof(int));
            memcpy(CMSG_DATA(c), &pair[1], sizeof(int));
            if (sendmsg(channel[0], &msg, 0) != 1) break;
            ocwf_shut(&pair[1]);
        } else if (!engine && channel[0] >= 0 && !(asked < 0 && ocwf_retry())) ocwf_shut(&channel[0]);
        if (!vm && !engine && out[0] < 0 && channel[0] < 0 && size) {
#else
        if (!vm && out[0] < 0 && size) {
#endif
            result->size = size;
            _exit(0);
        }
        if (!vm && !engine && out[0] < 0 && !size) break;
        struct pollfd ready[] = {{out[0], POLLIN, 0}, {in[1], POLLOUT, 0}, {channel[0], POLLIN, 0}};
        poll(ready, 3, 5);
    }
    if (vm) kill(vm, SIGKILL);
    if (engine) kill(engine, SIGKILL);
    while (waitpid(-1, NULL, 0) > 0 || errno == EINTR) {}
    _exit(124);
}

uint64_t ocautomation_run(const char *src, uint64_t len, char *out, uint64_t cap) {
    if (!len || len > 33554432 || cap != 33554432) return 0;
    size_t bytes = sizeof(struct ocwf_result) + cap;
    struct ocwf_result *result = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_ANON | MAP_SHARED, -1, 0);
    if (result == MAP_FAILED) return 0;
    uint64_t size = 0;
    sigset_t all, before;
    sigfillset(&all);
    if (pthread_sigmask(SIG_SETMASK, &all, &before)) goto done;
    pid_t owner = getpid(), guardian = fork();
    if (!guardian) ocwf_guard(owner, src, len, result, cap);
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    if (guardian < 0) goto done;
    setpgid(guardian, guardian); // The guardian does the same. Either may win.
    int64_t deadline = ocwf_ms() + OCWF_DEADLINE_MS + 5000;
    for (;;) {
        siginfo_t info = {0};
        int failed = waitid(P_PID, (id_t)guardian, &info, WEXITED | WNOHANG | WNOWAIT);
        if (failed && errno == EINTR) continue;
        if (failed || info.si_pid == guardian || ocwf_ms() >= deadline) break;
        nanosleep(&(struct timespec){0, 5000000}, NULL);
    }
    // The unreaped leader keeps its group number reserved. This also ends
    // the images when the guardian itself was killed.
    kill(-guardian, SIGKILL);
    kill(guardian, SIGKILL);
    int status;
    pid_t ended;
    do ended = waitpid(guardian, &status, 0); while (ended < 0 && errno == EINTR);
    if (ended == guardian && WIFEXITED(status) && !WEXITSTATUS(status) && result->size && result->size < cap) {
        size = result->size;
        memcpy(out, result->data, size);
    }
done:
    munmap(result, bytes);
    return size;
}
#endif

// Nothing is kept between steps here.
void ocautomation_rest(void) {}
