// One private socketpair from the installation owner. No path, package
// manager executable or restart command crosses the HTTP boundary.
#if defined(__linux__) || defined(__APPLE__)
#include <fcntl.h>
#include <errno.h>
#include <limits.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef __APPLE__
#include <darwin-channel/local.h>
#include <darwin-process/process.h>
#define update_close_from oc_close_from
#else
#include <linux-floor.h>
#define update_close_from(first) oc_close_range(first, 0)
#endif
extern char **environ;

static int update_fd = -1;
static pthread_mutex_t update_gate = PTHREAD_MUTEX_INITIALIZER;

static int update_reply(int fd) {
    struct pollfd p = {fd, POLLIN, 0};
    char ch;
    int ready;
    do ready = poll(&p, 1, 2000); while (ready < 0 && errno == EINTR);
    if (ready != 1 || recv(fd, &ch, 1, MSG_DONTWAIT) != 1) return -1;
    return ch - '0';
}

#ifdef __APPLE__
// The peer PID follows whoever last used the other end, so check it again
// before every request. It must stay the process that started this server.
static int update_peer(void) { return oc_local_peer(3, SOCK_STREAM, OC_SUPERVISOR); }
// The owner started us under an alarm. Replace it with a watch on the owner.
static int update_bound(void) { return oc_parent_guard(); }
static ssize_t update_send(const void *bytes, size_t size) { return oc_local_send(update_fd, bytes, size); }
#endif

int32_t oclaunch_update_attach(void) {
#ifdef __APPLE__
    if (!update_peer() || fcntl(3, F_SETFD, FD_CLOEXEC) || !update_bound()) return 0;
#else
    struct ucred peer;
    socklen_t len = sizeof(peer);
    if (getsockopt(3, SOL_SOCKET, SO_PEERCRED, &peer, &len) ||
        peer.pid != getppid() || peer.uid != geteuid() || fcntl(3, F_SETFD, FD_CLOEXEC)) return 0;
#endif
    int mode = update_reply(3);
    if (mode == 1 || mode == 2 || mode == 4) update_fd = 3;
    return mode;
}

int32_t oclaunch_update_submit(const char *target, uint64_t size) {
    char line[129];
    if (!size || size >= sizeof(line) || pthread_mutex_trylock(&update_gate)) return 0;
    int result = -1;
    if (update_fd >= 0) {
        for (uint64_t i = 0; i < size; i++) line[i] = target[i];
        line[size] = '\n';
#ifdef __APPLE__
        if (update_peer() && update_send(line, size + 1) == (ssize_t)size + 1)
#else
        if (send(update_fd, line, size + 1, MSG_NOSIGNAL | MSG_DONTWAIT) == (ssize_t)size + 1)
#endif
            result = update_reply(update_fd);
        // Never reuse a late acknowledgement for a different install.
        if (result != 0 && result != 1) update_fd = -1;
    }
    pthread_mutex_unlock(&update_gate);
    return result == 1;
}

// A server of the package that npm, pnpm, Yarn or Bun installed lets the command beside it do the update. That command
// knows the package managers, keeps password, address and startup service, and brings the old version back on failure.
// Returns the length of the path of that command, 0 for any other server.
uint64_t oclaunch_update_program(char *out, uint64_t cap) {
    char path[PATH_MAX];
#ifdef __APPLE__
    ssize_t n = proc_pidpath(getpid(), path, sizeof path);
#else
    ssize_t n = readlink("/proc/self/exe", path, sizeof path - 1);
#endif
    static const char tail[] = "/libexec/server", command[] = "/bin/openchamber";
    size_t cut = sizeof tail - 1, add = sizeof command - 1;
    if (n <= (ssize_t)cut || (size_t)n >= sizeof path) return 0;
    path[n] = 0;
    // A package replaced under the running server has the next version in the same place.
    static const char deleted[] = " (deleted)";
    if ((size_t)n > sizeof deleted && !strcmp(path + n - (sizeof deleted - 1), deleted)) n -= (ssize_t)(sizeof deleted - 1);
    path[n] = 0;
    char *end = path + n - cut, *package = strstr(path, "/node_modules/@openchamber/web-");
    if (!package || strcmp(end, tail) || strchr(package + sizeof "/node_modules/@openchamber/" - 1, '/') != end) return 0;
    size_t size = (size_t)(end - path) + add;
    if (size >= sizeof path || size > cap) return 0;
    memcpy(end, command, add + 1);
    if (access(path, X_OK)) return 0;
    for (size_t i = 0; i < size; i++) out[i] = path[i];
    return size;
}

// 0: in the background, 1: the startup service of the command, 2: somebody else watches this server, 3: a container.
int32_t oclaunch_update_watched(void) {
    const char *own = getenv("OPENCHAMBER_CLI_FOREGROUND"), *inside = getenv("CONTAINER"), *kind = getenv("container");
    int held = !access("/.dockerenv", F_OK) || (inside && *inside) || (kind && !strcmp(kind, "docker"));
    if (held) return 3;
    if (!own || !*own) return 0;
#ifdef __APPLE__
    const char *name = getenv("XPC_SERVICE_NAME");
    return name && !strcmp(name, "dev.openchamber.web") ? 1 : 2;
#else
    char text[4096];
    int fd = open("/proc/self/cgroup", O_RDONLY | O_CLOEXEC);
    ssize_t n = fd < 0 ? -1 : read(fd, text, sizeof text - 1);
    if (fd >= 0) close(fd);
    if (n <= 0) return 2;
    text[n] = 0;
    return strstr(text, "/user@") && strstr(text, "/openchamber.service") ? 1 : 2;
#endif
}

int32_t oclaunch_update_denied(const char *dir, uint64_t size) {
    char path[PATH_MAX];
    if (!size || size >= sizeof path) return 0;
    for (uint64_t i = 0; i < size; i++) path[i] = dir[i];
    path[size] = 0;
    return access(path, W_OK) && (errno == EACCES || errno == EPERM || errno == EROFS);
}

// What the launch put into the environment of this server. The command reads the settings of every server itself.
static int update_private(const char *entry) {
    static const char *const names[] = {"OPENCHAMBER_LOCAL_", "OPENCHAMBER_CLI_", "OPENCHAMBER_SERVER_", "OPENCHAMBER_UPDATE_OWNER=",
        "OPENCHAMBER_FOREGROUND_BIND=", "OPENCHAMBER_API_ONLY=", "OPENCHAMBER_UI_PASSWORD=", "OPENCHAMBER_UI_PASSWORD_FILE=",
        "OPENCHAMBER_VERSION=", "OPENCHAMBER_HANDOFF=", "OPENCHAMBER_GLOBAL_NPM=", "INVOCATION_ID=", "JOURNAL_STREAM=",
        "SYSTEMD_EXEC_PID=", "XPC_SERVICE_NAME=", "LD_LIBRARY_PATH="};
    for (size_t i = 0; i < sizeof names / sizeof *names; i++)
        if (!strncmp(entry, names[i], strlen(names[i]))) return 1;
    return 0;
}

int32_t oclaunch_update_run(const char *profile, uint64_t size, int32_t port) {
    static const char script[] = "if [ -n \"$2\" ] && command -v systemd-run >/dev/null 2>&1; then "
        "systemd-run --user --scope --collect --quiet -- /bin/sh -c \"$3\" \"$0\" \"$1\" \"$2\" \"$3\" \"$4\" \"$5\" || : > \"$1\"; else eval \"$3\"; fi";
    // The answer to the page goes out first. A server that still runs had its package replaced before, so it only restarts.
    static const char work[] = "echo \"=== OpenChamber update $(date -u +%Y-%m-%dT%H:%M:%SZ) ===\"; sleep 2; "
        "{ \"$0\" update --quiet && { ! kill -0 \"$4\" 2>/dev/null || if [ -z \"$2\" ]; then \"$0\" restart --port \"$5\" --quiet; "
#ifdef __APPLE__
        "else launchctl kickstart -k \"gui/$(id -u)/dev.openchamber.web\"; fi; }; } || : > \"$1\"";
#else
        "else systemctl --user restart openchamber.service; fi; }; } || : > \"$1\"";
#endif
    static pid_t running;
    char program[PATH_MAX], mark[PATH_MAX], log[PATH_MAX];
    uint64_t n = oclaunch_update_program(program, sizeof program - 1);
    if (!n || !size || size + 32 >= PATH_MAX || pthread_mutex_lock(&update_gate)) return 0;
    program[n] = 0;
    snprintf(mark, sizeof mark, "%.*s/update-install.failed", (int)size, profile);
    snprintf(log, sizeof log, "%.*s/update-install.log", (int)size, profile);
    char number[16], listens[16];
    snprintf(number, sizeof number, "%ld", (long)getpid());
    snprintf(listens, sizeof listens, "%d", port);
    int started = running > 0 && waitpid(running, NULL, WNOHANG) == 0;
    size_t count = 0, kept = 0;
    while (environ[count]) ++count;
    char **env = started ? NULL : malloc((count + 2) * sizeof *env), *libraries = NULL;
    const char *own = getenv("OPENCHAMBER_LOCAL_LIBRARY_PATH");
    if (env && own && *own && (libraries = malloc(strlen(own) + 17))) {
        strcpy(libraries, "LD_LIBRARY_PATH=");
        strcat(libraries, own);
        env[kept++] = libraries;
    }
    for (size_t i = 0; env && i < count; ++i)
        if (!update_private(environ[i])) env[kept++] = environ[i];
    int fd = env ? open(log, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC | O_NOFOLLOW, 0600) : -1;
    if (fd < 0 && env) fd = open("/dev/null", O_WRONLY | O_CLOEXEC);
    int input = env ? open("/dev/null", O_RDONLY | O_CLOEXEC) : -1;
    if (fd >= 0 && input >= 0) {
        unlink(mark);
        env[kept] = NULL;
        char *args[] = {"sh", "-c", (char *)script, program, mark, oclaunch_update_watched() == 1 ? "1" : "", (char *)work, number, listens, NULL};
        running = fork();
        if (!running) {
            // Only calls that are safe between fork and exec of a program with threads.
            setsid();
            for (int i = 1; i < NSIG; ++i) signal(i, SIG_DFL);
            sigset_t none;
            sigemptyset(&none);
            sigprocmask(SIG_SETMASK, &none, NULL);
            if (dup2(input, 0) < 0 || dup2(fd, 1) < 0 || dup2(fd, 2) < 0 || update_close_from(3)) _exit(126);
            execve("/bin/sh", args, env);
            _exit(127);
        }
        started = running > 0;
    }
    if (fd >= 0) close(fd);
    if (input >= 0) close(input);
    free(libraries);
    free(env);
    pthread_mutex_unlock(&update_gate);
    return started;
}
#else
int32_t oclaunch_update_attach(void) { return 0; }
int32_t oclaunch_update_submit(const char *target, uint64_t size) { (void)target; (void)size; return 0; }
uint64_t oclaunch_update_program(char *out, uint64_t cap) { (void)out; (void)cap; return 0; }
int32_t oclaunch_update_watched(void) { return 0; }
int32_t oclaunch_update_denied(const char *dir, uint64_t size) { (void)dir; (void)size; return 0; }
int32_t oclaunch_update_run(const char *profile, uint64_t size, int32_t port) { (void)profile; (void)size; (void)port; return 0; }
#endif
