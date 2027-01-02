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
#include <time.h>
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
static size_t update_find_program(char *out, size_t cap) {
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
    if (size >= sizeof path || size >= cap) return 0;
    memcpy(end, command, add + 1);
    for (size_t i = 0; i < size; i++) out[i] = path[i];
    return size;
}

static pid_t update_running;

// The main program asks once before it serves. Later a package manager may have moved the folder of the running version away,
// and then the system names a place that is gone.
uint64_t oclaunch_update_program(char *out, uint64_t cap) {
    static char kept[PATH_MAX];
    static size_t size;
    static int asked;
    if (!asked) {
        size = update_find_program(kept, sizeof kept);
        asked = 1;
    }
    // While an update works, the place may be empty for a moment.
    if (!size || size > cap || (update_running <= 0 && access(kept, X_OK))) return 0;
    for (size_t i = 0; i < size; i++) out[i] = kept[i];
    return size;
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

// The environment of this server without what its launch put there. Free the two together.
static char **update_environment(char **libraries) {
    size_t count = 0, kept = 0;
    while (environ[count]) ++count;
    char **env = malloc((count + 2) * sizeof *env);
    const char *own = getenv("OPENCHAMBER_LOCAL_LIBRARY_PATH");
    *libraries = NULL;
    if (env && own && *own && (*libraries = malloc(strlen(own) + 17))) {
        strcpy(*libraries, "LD_LIBRARY_PATH=");
        strcat(*libraries, own);
        env[kept++] = *libraries;
    }
    for (size_t i = 0; env && i < count; ++i)
        if (!update_private(environ[i])) env[kept++] = environ[i];
    if (env) env[kept] = NULL;
    return env;
}

// Starts a shell in a session of its own. The shell looks the programs up, not the process that only just forked.
static pid_t update_shell(char *const args[], int out, int err) {
    char *libraries, **env = update_environment(&libraries);
    int none = env ? open("/dev/null", O_RDWR | O_CLOEXEC) : -1;
    pid_t pid = none < 0 ? -1 : fork();
    if (!pid) {
        // Only calls that are safe between fork and exec of a program with threads.
        setsid();
        for (int i = 1; i < NSIG; ++i) signal(i, SIG_DFL);
        sigset_t empty;
        sigemptyset(&empty);
        sigprocmask(SIG_SETMASK, &empty, NULL);
        // Out of the way of 0, 1 and 2 first.
        int to = fcntl(out < 0 ? none : out, F_DUPFD, 3), too = fcntl(err < 0 ? none : err, F_DUPFD, 3);
        if (to < 0 || too < 0 || dup2(none, 0) < 0 || dup2(to, 1) < 0 || dup2(too, 2) < 0 || update_close_from(3)) _exit(126);
        execve("/bin/sh", args, env);
        _exit(127);
    }
    if (none >= 0) close(none);
    free(libraries);
    free(env);
    return pid;
}

// Reads until the end, until `mark` appears, or for five seconds. Returns 1 for the mark, 0 for the end, -1 for the time.
static int update_listen(int fd, char *out, size_t cap, const char *mark) {
    struct timespec now, end;
    clock_gettime(CLOCK_MONOTONIC, &end);
    end.tv_sec += 5;
    size_t size = strlen(out);
    for (;;) {
        clock_gettime(CLOCK_MONOTONIC, &now);
        long left = (end.tv_sec - now.tv_sec) * 1000 + (end.tv_nsec - now.tv_nsec) / 1000000;
        struct pollfd p = {fd, POLLIN, 0};
        if (left <= 0) return -1;
        int ready = poll(&p, 1, (int)left);
        if (ready < 0 && errno == EINTR) continue;
        if (ready <= 0) return -1;
        char part[512];
        ssize_t n = read(fd, part, sizeof part);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return 0;
        for (ssize_t i = 0; i < n && size + 1 < cap; ++i) out[size++] = part[i];
        out[size] = 0;
        if (mark && strstr(out, mark)) return 1;
    }
}

static pid_t update_parent(pid_t pid) {
    char path[64], text[512];
    snprintf(path, sizeof path, "/proc/%ld/stat", (long)pid);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    ssize_t n = fd < 0 ? -1 : read(fd, text, sizeof text - 1);
    if (fd >= 0) close(fd);
    if (n <= 0) return 0;
    text[n] = 0;
    char *after = strrchr(text, ')');
    long parent = 0;
    return after && sscanf(after + 1, " %*c %ld", &parent) == 1 ? (pid_t)parent : 0;
}

// Does the service manager name this server, or the command that started it, as its process?
static int update_reports(const char *command, const char *first, const char *second, const char *third) {
    char *args[] = {"sh", "-c", (char *)command, "sh", (char *)first, (char *)second, (char *)third, NULL}, text[256] = "", *end;
    int link[2];
    if (pipe(link)) return 0;
    fcntl(link[0], F_SETFD, FD_CLOEXEC);
    fcntl(link[1], F_SETFD, FD_CLOEXEC);
    pid_t pid = update_shell(args, link[1], -1);
    close(link[1]);
    int ended = pid > 0 ? update_listen(link[0], text, sizeof text, NULL) : -1;
    close(link[0]);
    if (pid > 0) {
        if (ended) kill(-pid, SIGKILL);
        while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
    }
    long named = strtol(text, &end, 10);
    if (ended || end == text || named <= 1) return 0;
    if (named == (long)getpid() || named == (long)getppid()) return 1;
    for (pid_t up = getppid(); up > 1; up = update_parent(up)) if (up == (pid_t)named) return 1;
    return 0;
}

static int update_supervisor(void) {
    const char *on = getenv("SUPERVISOR_ENABLED");
    while (on && (*on == ' ' || *on == '\t')) ++on;
    return on && *on == '1' && !on[1 + strspn(on + 1, " \t\r\n")];
}

// The program of Supervisor and the address of its server, empty when it does not say.
static int update_program_name(char *out, size_t cap, const char **address) {
    const char *name = getenv("SUPERVISOR_PROCESS_NAME"), *group = getenv("SUPERVISOR_GROUP_NAME"), *url = getenv("SUPERVISOR_SERVER_URL");
    if (!update_supervisor() || !name || !*name) return 0;
    int n = snprintf(out, cap, "%s:%s", group && *group ? group : name, name);
    *address = url ? url : "";
    return n > 0 && (size_t)n < cap && !strpbrk(out, " \t\r\n\v\f*");
}

#define UPDATE_SUPERVISOR "if [ -n \"$1\" ]; then exec supervisorctl -s \"$1\" \"$2\" \"$3\"; fi; exec supervisorctl \"$2\" \"$3\""

// How this server can be updated. `recorded` says that the command wrote down this start, `unit` is its systemd service.
// 0: in the background, 1: the startup service of macOS, 2: somebody else watches this server, 3: a container,
// 4: a systemd service, 5: one of the system that this account cannot restart, 6: Supervisor.
int32_t oclaunch_update_watched(int32_t recorded, const char *name, uint64_t size) {
    const char *own = getenv("OPENCHAMBER_CLI_FOREGROUND"), *inside = getenv("CONTAINER"), *kind = getenv("container");
    int held = !access("/.dockerenv", F_OK) || (inside && *inside) || (kind && !strcmp(kind, "docker"));
    if ((!own || !*own) && (recorded || !update_supervisor())) return held ? 3 : 0;
    char program[512], unit[256];
    const char *address;
    if (update_program_name(program, sizeof program, &address) && update_reports(UPDATE_SUPERVISOR, address, "pid", program)) return 6;
#ifdef __APPLE__
    (void)unit; (void)name; (void)size;
    const char *service = getenv("XPC_SERVICE_NAME");
    if (service && !strcmp(service, "dev.openchamber.web")) return 1;
#else
    if (size && size < sizeof unit) {
        const char *manager = getenv("MANAGERPID");
        int queue = (manager && *manager) || !getuid();
        for (uint64_t i = 0; i < size; i++) unit[i] = name[i];
        unit[size] = 0;
        if (!held) return queue ? 4 : 5;
        if (queue && update_reports("exec systemctl $1 show --property=MainPID --value -- \"$2\"", manager && *manager ? "--user" : "", unit, "")) return 4;
    }
#endif
    return held ? 3 : 2;
}

static int update_kind, update_failure, update_ear = -1;
static char update_version[128], update_words[64];
static size_t update_heard;

static int update_done(const char *words) {
    const char *end = strstr(words, "update-code:");
    return end && strchr(end, '.');
}

// 0: nothing, 1: a systemd job works, 2: an update under Supervisor works, 3: installed, but the restart failed,
// 4: installed, but a command runs, 5: installed, but nobody knows whether one runs,
// 7: installed, but not put in place. Hold the gate.
static int update_look(void) {
    if (update_running <= 0) return update_failure;
    if (update_kind != 4) {
        if (waitpid(update_running, NULL, WNOHANG)) update_running = 0;
        return update_running && update_kind == 6 ? 2 : 0;
    }
    // The job says itself how it ended: another part of this server may have collected the process before.
    while (!update_done(update_words)) {
        char part[256];
        ssize_t n = recv(update_ear, part, sizeof part, MSG_DONTWAIT);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return 1;
        if (n <= 0) break;
        for (ssize_t i = 0; i < n; ++i) {
            if (update_heard + 1 >= sizeof update_words) memmove(update_words, update_words + 1, --update_heard);
            update_words[update_heard++] = part[i];
            update_words[update_heard] = 0;
        }
    }
    const char *end = strstr(update_words, "update-code:");
    int code = end ? atoi(end + 12) : 1;
    update_failure = code == 0 ? 3 : (code >= 3 && code <= 5) || code == 7 ? code : 0;
    close(update_ear);
    update_ear = -1;
    waitpid(update_running, NULL, WNOHANG);
    update_running = 0;
    return update_failure;
}

// `out` gets the version that the running update installs.
int32_t oclaunch_update_state(char *out, uint64_t cap) {
    if (pthread_mutex_lock(&update_gate)) return 0;
    int state = update_look();
    for (size_t i = 0; i < cap; ++i) out[i] = i < strlen(update_version) ? update_version[i] : ' ';
    pthread_mutex_unlock(&update_gate);
    return state;
}

// `kind` is the answer of oclaunch_update_watched. Returns 0 when the update started, otherwise the length of the reason in
// `said`, at least 1.
int32_t oclaunch_update_run(const char *profile, uint64_t size, int32_t port, int32_t kind, const char *unit, uint64_t unit_size,
    const char *job, uint64_t job_size, const char *target, uint64_t target_size, char *said, uint64_t cap) {
    // The answer to the page goes out first. A server that still runs had its package replaced before, so it only restarts.
    static const char work[] = "echo \"=== OpenChamber update $(date -u +%Y-%m-%dT%H:%M:%SZ) ===\"; sleep 2; "
        "{ \"$0\" update --quiet && { ! kill -0 \"$2\" 2>/dev/null || if [ \"$4\" = 0 ]; then \"$0\" restart --port \"$3\" --quiet; "
        "else launchctl kickstart -k \"gui/$(id -u)/dev.openchamber.web\"; fi; }; } || : > \"$1\"";
    // The command installs beside this server and then asks the service manager for the restart.
    // Killed halfway, it left a file that brings the version before back.
    static const char managed[] = "export OPENCHAMBER_UPDATE_SERVICE=\"$4\" OPENCHAMBER_UPDATE_PID=\"$2\" OPENCHAMBER_UPDATE_PORT=\"$3\" "
        "OPENCHAMBER_UPDATE_TARGET=\"$5\" OPENCHAMBER_UPDATE_RESTART=\"$6\" OPENCHAMBER_UPDATE_RECOVER=\"$1.recover\"; "
        "\"$0\" update --quiet; code=$?; [ ! -f \"$1.recover\" ] || { /bin/sh \"$1.recover\"; rm -f \"$1.recover\"; }; "
        "[ $4 = supervisor ] || echo $code > \"$1.code\"; case $4$code in supervisor0 | systemd[034567]) ;; *) : > \"$1\" ;; esac; exit $code";
    // --setenv: a job of systemd has none of the environment of this server.
    // When the whole job was killed, the shell here repeats the end of `managed`.
    static const char queue[] = "flags=$1; name=$2; mark=$3; password=$4; shift 4; rm -f \"$mark.code\"; "
        "[ -z \"$password\" ] || set -- \"--setenv=OPENCHAMBER_UPDATE_PASSWORD_FILE=$password\" \"$@\"; "
        "for key in HOME NPM_CONFIG_PREFIX npm_config_prefix BUN_INSTALL PNPM_HOME OPENCHAMBER_DATA_DIR; do "
        "eval \"value=\\${$key-}\"; [ -z \"$value\" ] || set -- \"--setenv=$key=$value\" \"$@\"; done; "
        "systemd-run $flags \"--unit=$name\" --collect --service-type=exec \"--setenv=PATH=$PATH\" --wait \"$@\"; code=$?; "
        "while case $(systemctl $flags show --property=ActiveState --value \"$name.service\") in '' | inactive | failed) false ;; esac; do sleep 2; done; "
        "[ ! -f \"$mark.code\" ] || read -r code < \"$mark.code\"; rm -f \"$mark.code\"; "
        "[ ! -f \"$mark.recover\" ] || { /bin/sh \"$mark.recover\"; rm -f \"$mark.recover\"; : > \"$mark\"; }; "
        "echo \"update-code:$code.\" >&2";
    char program[PATH_MAX], mark[PATH_MAX], log[PATH_MAX], number[16], listens[16], way[16], restart[2048], name[128] = "", version[128] = "";
    uint64_t n = oclaunch_update_program(program, sizeof program - 1);
    if (!cap) return 1;
    said[0] = 0;
    if (!n || !size || size + 32 >= PATH_MAX || job_size >= sizeof name || target_size >= sizeof version || pthread_mutex_lock(&update_gate)) return 1;
    program[n] = 0;
    memcpy(name, job, job_size);
    memcpy(version, target, target_size);
    snprintf(mark, sizeof mark, "%.*s/update-install.failed", (int)size, profile);
    snprintf(log, sizeof log, "%.*s/update-install.log", (int)size, profile);
    snprintf(number, sizeof number, "%ld", (long)getpid());
    snprintf(listens, sizeof listens, "%d", port);
    snprintf(way, sizeof way, "%d", kind);
    int before = update_look(), started = update_running > 0;
    if (started && kind == 4) snprintf(said, cap, "An update is already running.");
    if (started) goto done;
    const char *user = getenv("MANAGERPID") && *getenv("MANAGERPID") ? "--user" : "", *address;
    char service[512];
    if (kind == 4) snprintf(restart, sizeof restart, "systemctl %s restart '%.*s'", user, (int)unit_size, unit);
    if (kind == 6) {
        // No quote of the shell may come from the configuration of somebody else.
        if (!update_program_name(service, sizeof service, &address) || strchr(service, '\'') || strchr(address, '\'')) goto done;
        int w = *address ? snprintf(restart, sizeof restart, "supervisorctl -s '%s' restart '%s'", address, service)
            : snprintf(restart, sizeof restart, "supervisorctl restart '%s'", service);
        if (w < 0 || (size_t)w >= sizeof restart) goto done;
    }
    if (kind == 4) {
        char *args[] = {"sh", "-c", "OPENCHAMBER_UPDATE_SERVICE=check exec \"$0\" update --quiet", program, NULL};
        int link[2];
        if (pipe(link)) goto done;
        fcntl(link[0], F_SETFD, FD_CLOEXEC);
        fcntl(link[1], F_SETFD, FD_CLOEXEC);
        pid_t pid = update_shell(args, link[1], -1);
        close(link[1]);
        if (pid > 0) update_listen(link[0], said, cap, NULL);
        close(link[0]);
        if (pid > 0) while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
        if (said[0]) goto done;
    }
    unlink(mark);
    update_kind = kind;
    update_failure = 0;
    memcpy(update_version, version, sizeof version);
    if (kind == 4) {
        const char *password = getenv("OPENCHAMBER_LOCAL_PASSWORD_PATH");
        char *args[] = {"sh", "-c", (char *)queue, "sh", (char *)user, name, mark, (char *)(password ? password : ""), "/bin/sh", "-c", (char *)managed, program, mark, number,
            listens, "systemd", version, restart, NULL};
        int link[2], heard = 0;
        // A socket, so that looking at it never waits.
#ifdef __APPLE__
        if (socketpair(AF_UNIX, SOCK_STREAM, 0, link)) goto done;
#else
        if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, link)) goto done;
#endif
        update_heard = 0;
        update_words[0] = 0;
        fcntl(link[0], F_SETFD, FD_CLOEXEC);
        fcntl(link[1], F_SETFD, FD_CLOEXEC);
        update_running = update_shell(args, -1, link[1]);
        close(link[1]);
        if (update_running > 0) heard = update_listen(link[0], said, cap, "Running as unit");
        if (update_running > 0 && heard) {
            // The few last words of the client fit into the socket. Closed, it would kill the client and hide how the job ended.
            started = 1;
            const char *end = strstr(said, "update-code:");
            update_heard = (size_t)snprintf(update_words, sizeof update_words, "%.60s", end ? end : "");
            said[0] = 0;
            update_ear = link[0];
        } else {
            close(link[0]);
            if (update_running > 0) while (waitpid(update_running, NULL, 0) < 0 && errno == EINTR) {}
            update_running = 0;
            update_failure = before;
            char *end = strstr(said, "update-code:");
            if (end) *end = 0;
            if (!said[0]) snprintf(said, cap, "Could not start the systemd update job.");
        }
        goto done;
    }
    int fd = open(log, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC | O_NOFOLLOW, 0600);
    char *args[] = {"sh", "-c", (char *)(kind == 6 ? managed : work), program, mark, number, listens, kind == 6 ? "supervisor" : way,
        version, restart, NULL};
    if (kind != 6) args[8] = NULL;
    update_running = update_shell(args, fd, fd);
    started = update_running > 0;
    if (fd >= 0) close(fd);
done:
    pthread_mutex_unlock(&update_gate);
    size_t length = strlen(said);
    while (length && (said[length - 1] == '\n' || said[length - 1] == ' ')) said[--length] = 0;
    return length ? (int32_t)length : !started;
}
#else
int32_t oclaunch_update_attach(void) { return 0; }
int32_t oclaunch_update_submit(const char *target, uint64_t size) { (void)target; (void)size; return 0; }
uint64_t oclaunch_update_program(char *out, uint64_t cap) { (void)out; (void)cap; return 0; }
int32_t oclaunch_update_watched(int32_t recorded, const char *name, uint64_t size) { (void)recorded; (void)name; (void)size; return 0; }
int32_t oclaunch_update_state(char *out, uint64_t cap) { for (uint64_t i = 0; i < cap; ++i) out[i] = ' '; return 0; }
int32_t oclaunch_update_denied(const char *dir, uint64_t size) { (void)dir; (void)size; return 0; }
int32_t oclaunch_update_run(const char *profile, uint64_t size, int32_t port, int32_t kind, const char *unit, uint64_t unit_size,
    const char *job, uint64_t job_size, const char *target, uint64_t target_size, char *said, uint64_t cap) {
    (void)profile; (void)size; (void)port; (void)kind; (void)unit; (void)unit_size;
    (void)job; (void)job_size; (void)target; (void)target_size; (void)said; (void)cap;
    return 1;
}
#endif
