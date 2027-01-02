#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef __APPLE__
#include <spawn.h>
#include <darwin-process/process.h>
#else
#include <sys/mman.h>
#include <sys/prctl.h>
#include <linux-floor.h>
#ifdef OC_TUNNEL_CONTROL
#include <sys/pidfd.h>
#include <sys/signalfd.h>
#endif
#include <sys/syscall.h>
#endif
#include <sys/wait.h>
#include <unistd.h>

// Blood serializes the two slots. Probes must never replace a running child.
struct child {
    pid_t pid;
    int fd, draining;
    atomic_int done;
    pthread_t reader;
    char tmp[64];
};
static struct child children[2];

static void *drain(void *arg) {
    struct child *c = arg;
    char buf[8192];
    while (!atomic_load(&c->done)) {
        struct pollfd p = { .fd = c->fd, .events = POLLIN };
        if (poll(&p, 1, 100) <= 0) continue;
        ssize_t n = read(c->fd, buf, sizeof buf);
        if (n == 0 || (n < 0 && errno != EINTR)) break;
    }
    return NULL;
}

static void clear(struct child *c) {
    if (c->draining) {
        atomic_store(&c->done, 1);
        pthread_join(c->reader, NULL);
    }
    close(c->fd);
    if (c->tmp[0]) rmdir(c->tmp);
    *c = (struct child){0};
}

void octunnel_stop(int slot) {
    struct child *c = &children[slot];
    if (!c->pid) return;
    kill(-c->pid, SIGTERM);
    for (int i = 0; i < 30; i++) {
        siginfo_t info = {0};
        if (!waitid(P_PID, c->pid, &info, WEXITED | WNOHANG | WNOWAIT) && info.si_pid) break;
        usleep(10000);
    }
    kill(-c->pid, SIGKILL);
    while (waitpid(c->pid, NULL, 0) < 0 && errno == EINTR) {}
    clear(c);
}

// The reactor holds the published owner. Only the worker may reap it.
int octunnel_running(void) {
    pid_t pid = children[1].pid;
    siginfo_t info = {0};
    return pid > 0 && waitid(P_PID, pid, &info, WEXITED | WNOHANG | WNOWAIT) == 0 && !info.si_pid;
}

// 1 running, 0 clean exit, -1 absent or failed.
int octunnel_state(int slot) {
    struct child *c = &children[slot];
    if (!c->pid) return -1;
    siginfo_t info = {0};
    int rc;
    do rc = waitid(P_PID, c->pid, &info, WEXITED | WNOHANG | WNOWAIT);
    while (rc < 0 && errno == EINTR);
    if (rc < 0) { clear(c); return -1; }
    if (!info.si_pid) return 1;
    octunnel_stop(slot);
    return info.si_code == CLD_EXITED && !info.si_status ? 0 : -1;
}

int octunnel_drain(void) {
    struct child *c = &children[1];
    if (!c->pid || c->draining || pthread_create(&c->reader, NULL, drain, c)) return 0;
    c->draining = 1;
    return 1;
}

uint64_t octunnel_read(int slot, char *out, uint64_t cap) {
    struct child *c = &children[slot];
    if (!c->pid || c->draining) return 0;
    struct pollfd p = { .fd = c->fd, .events = POLLIN };
    if (poll(&p, 1, 50) <= 0) return 0;
    ssize_t n = read(c->fd, out, cap);
    return n > 0 ? (uint64_t)n : 0;
}

static int executable(const char *name, char *path) {
    const char *env = getenv("PATH");
    if (!env || strlen(env) >= 32768) return 0;
    char paths[32768], *next = NULL;
    strcpy(paths, env);
    for (char *dir = strtok_r(paths, ":", &next); dir; dir = strtok_r(NULL, ":", &next)) {
        if (*dir == '/' && snprintf(path, PATH_MAX, "%s/%s", dir, name) < PATH_MAX &&
            access(path, X_OK) == 0) return 1;
    }
    return 0;
}

int octunnel_ngrok_env(void) {
    const char *v = getenv("NGROK_AUTHTOKEN");
    return v && v[strspn(v, " \r\n\t")];
}

#if defined(__APPLE__) || defined(OC_TUNNEL_CONTROL)
#include "tunnel_guard.h"
#endif

int octunnel_begin(int slot, const char *args, uint64_t len, const char *token, uint64_t size, int temporary) {
    struct child *c = &children[slot];
    if (c->pid || !len || len >= 8192 || size > 65536) return 0;
    char storage[8192], *argv[10] = {0}, path[PATH_MAX];
    memcpy(storage, args, len);
    storage[len] = 0;
    size_t count = 0;
    for (size_t i = 0; i < len; i += strlen(storage+i) + 1) {
        if (count >= 9) return 0;
        argv[count++] = storage+i;
    }
    if (strcmp(argv[0],"cloudflared") && strcmp(argv[0],"tailscale") && strcmp(argv[0],"ngrok")) return 0;
    if (!executable(argv[0], path)) return 0;
    int fds[2], secret = -1;
#ifdef __APPLE__
    if (oc_pipe(fds, 0)) return 0;
    if (size) {
        // The kernel holds the token until the program reads it. A pipe that
        // cannot take it whole refuses instead of blocking the server.
        int in[2];
        if (oc_pipe(in, 1)) goto fail;
        secret = in[0];
        ssize_t n = write(in[1], token, size);
        close(in[1]);
        if (n != (ssize_t)size || fcntl(secret, F_SETFL, 0)) goto fail;
    }
#else
    if (pipe2(fds, O_CLOEXEC)) return 0;
    if (size) {
        secret = memfd_create("tunnel", MFD_CLOEXEC);
        if (secret < 0 || write(secret, token, size) != (ssize_t)size || lseek(secret,0,SEEK_SET)) goto fail;
    }
#endif
    if (temporary) {
        strcpy(c->tmp, "/tmp/oc-tunnel-XXXXXX");
        if (!mkdtemp(c->tmp)) { c->tmp[0] = 0; goto fail; }
    }
    char home[PATH_MAX+6], search[32774], auth[65560];
    const char *user = temporary ? c->tmp : getenv("HOME");
    if (!user || snprintf(home,sizeof home,"HOME=%s",user) >= (int)sizeof home) goto fail;
    snprintf(search,sizeof search,"PATH=%s",getenv("PATH"));
    char *env[] = {home, search, "LANG=C", NULL, NULL};
    if (!strcmp(argv[0],"ngrok") && octunnel_ngrok_env()) {
        if (snprintf(auth,sizeof auth,"NGROK_AUTHTOKEN=%s",getenv("NGROK_AUTHTOKEN")) >= (int)sizeof auth) goto fail;
        env[3] = auth;
    }
#ifdef __APPLE__
    // Move both ends clear of the numbers the program receives.
    int out = fcntl(fds[1], F_DUPFD_CLOEXEC, 10), key = secret < 0 ? -1 : fcntl(secret, F_DUPFD_CLOEXEC, 10);
    posix_spawn_file_actions_t files;
    posix_spawnattr_t attr;
    int ready = out >= 0 && (secret < 0 || key >= 0) && prepare(&files, &attr, out, key);
    pid_t parent = getpid(), pid = ready ? fork() : -1;
    if (!pid) {
        sigset_t none;
        sigemptyset(&none);
        // The guardian must not keep the server's sockets or locks open.
        if (setpgid(0, 0) || sigprocmask(SIG_SETMASK, &none, NULL) || release(out, key)) _exit(125);
        guard(parent, path, argv, env, &files, &attr);
    }
    if (ready) {
        posix_spawn_file_actions_destroy(&files);
        posix_spawnattr_destroy(&attr);
    }
    if (out >= 0) close(out);
    if (key >= 0) close(key);
    if (pid < 0) goto fail;
#else
    pid_t parent = getpid(), pid = fork();
    if (pid < 0) goto fail;
    if (!pid) {
#ifdef OC_TUNNEL_CONTROL
        if (setpgid(0,0)) _exit(125);
#else
        if (setpgid(0,0) || prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent) _exit(125);
        sigset_t mask;
        sigemptyset(&mask);
        sigprocmask(SIG_SETMASK, &mask, NULL);
#endif
        int null = open("/dev/null", O_RDONLY);
        if (null < 0 || dup2(null,0) < 0 || dup2(fds[1],1) < 0 || dup2(fds[1],2) < 0) _exit(125);
        if (size && (dup2(secret,3) < 0 || fcntl(3,F_SETFD,0))) _exit(125);
        if (oc_close_range(size ? 4u : 3u, 0)) _exit(125);
#ifdef OC_TUNNEL_CONTROL
        guard(parent, size != 0, path, argv, env);
#else
        execve(path, argv, env);
        _exit(127);
#endif
    }
#endif
    setpgid(pid,pid);
    c->pid = pid;
    c->fd = fds[0];
    close(fds[1]);
    if (secret >= 0) close(secret);
    return 1;
fail:
    if (secret >= 0) close(secret);
    close(fds[0]);
    close(fds[1]);
    if (c->tmp[0]) rmdir(c->tmp);
    c->tmp[0] = 0;
    return 0;
}
