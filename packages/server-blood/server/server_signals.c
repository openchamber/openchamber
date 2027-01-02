#define _GNU_SOURCE
#ifdef _WIN32

int oc_signal_install(void) { return 1; }
int oc_signal_taken(void) { return 0; }
int oc_signal_supervise(void) { return 0; }
void oc_signal_ready(int port) { (void)port; }

#else

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <sys/types.h>
#include <sys/wait.h>
#ifdef __linux__
#include <sys/prctl.h>
#endif
#include <poll.h>
#ifdef __APPLE__
#include <crt_externs.h>
#include <mach-o/dyld.h>
#include <pthread.h>
#endif

// std.sys.Signals blocks the signals only in the thread that opens it. Worker
// threads already running when the server starts keep the default action for
// HUP, QUIT and USR2, so a process signal can kill the whole server there.
// Catch those three process-wide and turn them into SIGTERM, which every
// thread blocks and the signal watcher receives. The original number is kept
// so the foreground CLI can return the same exit code as the old command.
static volatile sig_atomic_t oc_signal_original = 0;

static void forward_signal(int number) {
    oc_signal_original = number;
    kill(getpid(), SIGTERM);
}

int oc_signal_install(void) {
    struct sigaction action;
    action.sa_handler = forward_signal;
    sigemptyset(&action.sa_mask);
    action.sa_flags = SA_RESTART | SA_ONSTACK;
    if (sigaction(SIGHUP, &action, 0) != 0) return 0;
    if (sigaction(SIGQUIT, &action, 0) != 0) return 0;
    if (sigaction(SIGUSR2, &action, 0) != 0) return 0;
    return 1;
}

// 0 when no caught signal arrived, otherwise the exit code the old foreground
// command returned for that signal (128 + the signal number).
int oc_signal_taken(void) {
    int number = oc_signal_original;
    oc_signal_original = 0;
    return number ? 128 + number : 0;
}

// Restarting supervisor for the direct server. The launcher starts libexec/server
// itself; this parent stays in the recorded PID, keeps the profile, log and
// inherited descriptors, and runs the real server as its worker. Systemd,
// launchd, the desktop service, the owner and the handoff supervisor already
// watch their server, and embedded servers are restarted by their host.
#define WORKER_ENV "OPENCHAMBER_SERVER_WORKER"
#define PARENT_ENV "OPENCHAMBER_SERVER_PARENT"
#define READY_ENV "OPENCHAMBER_SERVER_READY_FD"

static int saved_argc;
static char **saved_argv;
#ifndef __APPLE__
static char *saved_buf;
#endif
static char exe_path[4096];
static volatile sig_atomic_t supervisor_child = 0;
static volatile sig_atomic_t supervisor_signal = 0;

static void supervisor_forward(int number) {
    supervisor_signal = number;
    pid_t pid = (pid_t)supervisor_child;
    if (pid > 0) kill(pid, number);
}

static int signal_stops(int number) {
    return number == SIGHUP || number == SIGINT || number == SIGQUIT ||
        number == SIGTERM || number == SIGUSR2;
}

static const char *signal_label(int number) {
    switch (number) {
        case SIGHUP: return "SIGHUP";
        case SIGINT: return "SIGINT";
        case SIGQUIT: return "SIGQUIT";
        case SIGILL: return "SIGILL";
        case SIGTRAP: return "SIGTRAP";
        case SIGABRT: return "SIGABRT";
        case SIGBUS: return "SIGBUS";
        case SIGFPE: return "SIGFPE";
        case SIGKILL: return "SIGKILL";
        case SIGSEGV: return "SIGSEGV";
        case SIGPIPE: return "SIGPIPE";
        case SIGALRM: return "SIGALRM";
        case SIGTERM: return "SIGTERM";
        case SIGUSR2: return "SIGUSR2";
        default: return "signal";
    }
}

static void describe_status(int status, char *out, size_t cap) {
    if (WIFEXITED(status)) snprintf(out, cap, "exit code %d", WEXITSTATUS(status));
    else if (WIFSIGNALED(status)) {
        int number = WTERMSIG(status);
        snprintf(out, cap, "signal %s (%d)", signal_label(number), number);
    } else snprintf(out, cap, "unknown status");
}

static int status_code(int status) {
    if (WIFEXITED(status)) return WEXITSTATUS(status);
    if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
    return 1;
}

static int is_crash(int status) {
    if (WIFEXITED(status)) {
        int code = WEXITSTATUS(status);
        // 0 and the container idle code 75 are deliberate stops. 78 and 2 are
        // refusals that repeating cannot fix.
        if (code == 0 || code == 75 || code == 78 || code == 2) return 0;
        // Foreground CLI stop codes: HUP, INT, QUIT, USR2 (Linux/macOS), TERM.
        if (code == 129 || code == 130 || code == 131 || code == 140 ||
            code == 143 || code == 159) return 0;
        return 1;
    }
    if (WIFSIGNALED(status)) return !signal_stops(WTERMSIG(status));
    return 1;
}

static int all_digits(const char *text) {
    if (!text || !*text) return 0;
    for (; *text; ++text) if (*text < '0' || *text > '9') return 0;
    return 1;
}

static int load_arguments(void) {
#ifdef __APPLE__
    int argc = *_NSGetArgc();
    char **original = *_NSGetArgv();
    if (argc < 1 || !original) return 0;
    saved_argv = calloc((size_t)argc + 4, sizeof(char *));
    if (!saved_argv) return 0;
    for (int i = 1; i < argc; ++i) saved_argv[i] = original[i];
    saved_argc = argc;
    return 1;
#else
    int fd = open("/proc/self/cmdline", O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0;
    saved_buf = malloc(65536);
    if (!saved_buf) { close(fd); return 0; }
    ssize_t size = read(fd, saved_buf, 65535);
    close(fd);
    if (size <= 0) return 0;
    saved_buf[size] = 0;
    int count = 0;
    for (ssize_t i = 0; i < size; ) {
        if (saved_buf[i] == 0) { ++i; continue; }
        ++count;
        while (i < size && saved_buf[i] != 0) ++i;
        ++i;
    }
    if (!count) return 0;
    saved_argv = calloc((size_t)count + 4, sizeof(char *));
    if (!saved_argv) return 0;
    int at = 0;
    for (ssize_t i = 0; i < size && at < count; ) {
        if (saved_buf[i] == 0) { ++i; continue; }
        saved_argv[at++] = saved_buf + i;
        while (i < size && saved_buf[i] != 0) ++i;
        ++i;
    }
    saved_argc = count;
    return 1;
#endif
}

static char *self_executable(void) {
#ifdef __APPLE__
    uint32_t size = sizeof exe_path;
    if (_NSGetExecutablePath(exe_path, &size) != 0 || size > sizeof exe_path) return NULL;
    return exe_path;
#else
    ssize_t size = readlink("/proc/self/exe", exe_path, sizeof exe_path - 1);
    if (size <= 0 || size >= (ssize_t)(sizeof exe_path - 1)) return NULL;
    exe_path[size] = 0;
    return exe_path;
#endif
}

static int supervise_arguments(void) {
    int count = saved_argc - 1;
    if (count == 0) return 1;
    if (count != 2 || strcmp(saved_argv[1], "--port") != 0 || !all_digits(saved_argv[2])) return 0;
    long port = strtol(saved_argv[2], NULL, 10);
    return port >= 0 && port <= 65535;
}

// A unit manager that already restarts its main process. An inherited
// INVOCATION_ID alone is not enough: a child shell inside a service has it too.
static int parent_is_service_manager(void) {
#ifdef __linux__
    char path[64], comm[64];
    snprintf(path, sizeof path, "/proc/%ld/comm", (long)getppid());
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0;
    ssize_t size = read(fd, comm, sizeof comm - 1);
    close(fd);
    if (size <= 0) return 0;
    comm[size] = 0;
    char *end = strchr(comm, '\n');
    if (end) *end = 0;
    return strncmp(comm, "systemd", 7) == 0;
#elif defined(__APPLE__)
    return getppid() == 1 && getenv("XPC_SERVICE_NAME") != NULL;
#else
    return 0;
#endif
}

static int skip_supervision(void) {
    if (parent_is_service_manager()) return 1;
    if (getenv("OPENCHAMBER_UPDATE_OWNER") || getenv("OPENCHAMBER_HANDOFF") ||
        getenv("OPENCHAMBER_LOCAL_DESKTOP_CHANNEL")) return 1;
    return 0;
}

static int arguments_embedded(void) {
    for (int i = 1; i < saved_argc; ++i)
        if (strcmp(saved_argv[i], "--embedded") == 0) return 1;
    return 0;
}

#ifdef __APPLE__
static void *parent_watch(void *argument) {
    uintptr_t packed = (uintptr_t)argument;
    pid_t expected = (pid_t)(packed >> 1);
    int hard = (int)(packed & 1);
    for (;;) {
        if (getppid() != expected) {
            kill(getpid(), hard ? SIGKILL : SIGTERM);
            return NULL;
        }
        struct timespec nap = { .tv_sec = 0, .tv_nsec = 100000000 };
        nanosleep(&nap, NULL);
    }
}
#endif

// hard ends the process at once when its parent dies (a supervisor worker must
// not outlive a killed supervisor); soft lets a host child stop its own work.
static void arm_parent(pid_t expected, int hard) {
    if (expected <= 1) return;
#ifdef __linux__
    prctl(PR_SET_PDEATHSIG, hard ? SIGKILL : SIGTERM, 0, 0, 0);
    if (getppid() != expected) kill(getpid(), hard ? SIGKILL : SIGTERM);
#elif defined(__APPLE__)
    pthread_t thread;
    uintptr_t packed = ((uintptr_t)expected << 1) | (uintptr_t)(hard ? 1 : 0);
    if (pthread_create(&thread, NULL, parent_watch, (void *)packed) == 0)
        pthread_detach(thread);
#endif
}

static double monotonic_ms(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (double)now.tv_sec * 1000.0 + (double)now.tv_nsec / 1000000.0;
}

static void stop_signal_set(sigset_t *set) {
    sigemptyset(set);
    sigaddset(set, SIGHUP);
    sigaddset(set, SIGINT);
    sigaddset(set, SIGQUIT);
    sigaddset(set, SIGTERM);
    sigaddset(set, SIGUSR2);
}

static void parent_handlers(void) {
    struct sigaction action;
    memset(&action, 0, sizeof action);
    action.sa_handler = supervisor_forward;
    sigemptyset(&action.sa_mask);
    action.sa_flags = SA_RESTART | SA_ONSTACK;
    sigaction(SIGHUP, &action, 0);
    sigaction(SIGINT, &action, 0);
    sigaction(SIGQUIT, &action, 0);
    sigaction(SIGTERM, &action, 0);
    sigaction(SIGUSR2, &action, 0);
    // The Blood runtime blocks these before main. The supervisor owns them.
    sigset_t unblock;
    stop_signal_set(&unblock);
    sigprocmask(SIG_UNBLOCK, &unblock, NULL);
}

static void child_handlers_default(void) {
    struct sigaction action;
    memset(&action, 0, sizeof action);
    action.sa_handler = SIG_DFL;
    sigemptyset(&action.sa_mask);
    sigaction(SIGHUP, &action, 0);
    sigaction(SIGINT, &action, 0);
    sigaction(SIGQUIT, &action, 0);
    sigaction(SIGTERM, &action, 0);
    sigaction(SIGUSR2, &action, 0);
}

static pid_t start_worker(char *exe, char **argv, int ready_write, int ready_read, sigset_t *previous) {
    // Keep stop signals blocked across fork, handler reset and pid publication,
    // so a signal cannot run the supervisor handler inside the new child.
    sigset_t stops;
    stop_signal_set(&stops);
    sigprocmask(SIG_BLOCK, &stops, previous);
    pid_t parent = getpid();
    pid_t pid = fork();
    if (pid != 0) return pid;
    child_handlers_default();
    sigprocmask(SIG_UNBLOCK, &stops, NULL);
    if (ready_read >= 0) close(ready_read);
    char number[32];
    if (ready_write >= 0) {
        (void)fcntl(ready_write, F_SETFD, 0);
        snprintf(number, sizeof number, "%d", ready_write);
        setenv(READY_ENV, number, 1);
    }
    setenv(WORKER_ENV, "1", 1);
    snprintf(number, sizeof number, "%ld", (long)parent);
    setenv(PARENT_ENV, number, 1);
#ifdef __linux__
    prctl(PR_SET_PDEATHSIG, SIGKILL, 0, 0, 0);
    if (getppid() != parent) _exit(1);
#endif
    execv(exe, argv);
    _exit(127);
}

static void log_line(const char *format, ...) {
    va_list args;
    va_start(args, format);
    vfprintf(stderr, format, args);
    va_end(args);
    fputc('\n', stderr);
    fflush(stderr);
}

// The first launch reports the port it actually listens on, which differs from
// the arguments when the caller left the port to the system.
static void bind_restart_port(int port) {
    static char text[16];
    snprintf(text, sizeof text, "%d", port);
    if (saved_argc == 1) {
        saved_argv[1] = "--port";
        saved_argv[2] = text;
        saved_argv[3] = NULL;
        saved_argc = 3;
    } else if (saved_argc == 3 && strcmp(saved_argv[1], "--port") == 0) {
        saved_argv[2] = text;
    }
}

static int parse_ready_port(const char *text, size_t used) {
    if (!used || used >= 16) return 0;
    if (text[used - 1] != '\n') return 0;
    int port = 0;
    for (size_t i = 0; i + 1 < used; ++i) {
        if (text[i] < '0' || text[i] > '9') return 0;
        port = port * 10 + (text[i] - '0');
        if (port > 65535) return 0;
    }
    return port;
}

static int supervisor_loop(char *exe) {
    parent_handlers();
    double crashes[32];
    int crash_count = 0;
    int first = 1;
    for (;;) {
        if (supervisor_signal) _exit((128 + (int)supervisor_signal) & 0xff);
        int ready_pipe[2] = { -1, -1 };
        if (first && pipe(ready_pipe) != 0) {
            log_line("OpenChamber supervisor: cannot prepare startup: %s", strerror(errno));
            _exit(1);
        }
        if (first) (void)fcntl(ready_pipe[0], F_SETFD, FD_CLOEXEC);
        supervisor_child = 0;
        sigset_t previous_mask;
        pid_t pid = start_worker(exe, saved_argv, first ? ready_pipe[1] : -1, first ? ready_pipe[0] : -1, &previous_mask);
        if (pid < 0) {
            sigprocmask(SIG_SETMASK, &previous_mask, NULL);
            log_line("OpenChamber supervisor: cannot start server: %s", strerror(errno));
            if (first) { close(ready_pipe[0]); close(ready_pipe[1]); }
            _exit(1);
        }
        supervisor_child = (sig_atomic_t)pid;
        // A stop that arrived before the stored child was not forwarded yet.
        if (supervisor_signal) kill(pid, supervisor_signal);
        sigprocmask(SIG_SETMASK, &previous_mask, NULL);
        if (first) close(ready_pipe[1]);
        int status = 0, got_status = 0, ready = 0, ready_port = 0;
        int held_reader = -1;
        if (first) {
            int reader = ready_pipe[0];
            char line[16];
            size_t used = 0;
            while (!got_status && !ready) {
                if (supervisor_signal) break;
                pid_t waited = waitpid(pid, &status, WNOHANG);
                if (waited == pid) { got_status = 1; break; }
                if (waited < 0 && errno == ECHILD) { got_status = 1; status = 1 << 8; break; }
                struct pollfd watch = { reader, POLLIN, 0 };
                int polled = poll(&watch, 1, 50);
                if (polled > 0 && (watch.revents & POLLIN)) {
                    char chunk[16];
                    ssize_t got = read(reader, chunk, sizeof chunk);
                    if (got > 0) {
                        if (used + (size_t)got < sizeof line) {
                            memcpy(line + used, chunk, (size_t)got);
                            used += (size_t)got;
                            if (memchr(line, '\n', used)) {
                                ready_port = parse_ready_port(line, used);
                                if (ready_port > 0) ready = 1;
                                else break;
                            }
                        } else break;
                    } else if (got == 0) break;
                }
            }
            if (ready) close(reader);
            else held_reader = reader;
        }
        if (!got_status) {
            for (;;) {
                pid_t waited = waitpid(pid, &status, 0);
                if (waited == pid) { got_status = 1; break; }
                if (waited < 0 && errno == EINTR) continue;
                if (waited < 0) { status = 1 << 8; got_status = 1; break; }
            }
        }
        if (held_reader >= 0) close(held_reader);
        supervisor_child = 0;
        if (first && !ready) {
            if (supervisor_signal) {
                int code = status_code(status);
                _exit((code ? code : 128 + (int)supervisor_signal) & 0xff);
            }
            char said[128];
            describe_status(status, said, sizeof said);
            log_line("OpenChamber server failed before it began listening (%s)", said);
            int code = status_code(status);
            _exit((code ? code : 1) & 0xff);
        }
        if (first && ready_port > 0) bind_restart_port(ready_port);
        first = 0;
        if (supervisor_signal) {
            int code = status_code(status);
            if (WIFEXITED(status) && code == 0) _exit(0);
            _exit((code ? code : 128 + (int)supervisor_signal) & 0xff);
        }
        if (!is_crash(status)) {
            _exit(status_code(status) & 0xff);
        }
        double now = monotonic_ms();
        int kept = 0;
        for (int i = 0; i < crash_count; ++i)
            if (now - crashes[i] < 60000.0) crashes[kept++] = crashes[i];
        crash_count = kept;
        crashes[crash_count++] = now;
        char said[128];
        describe_status(status, said, sizeof said);
        if (crash_count > 10) {
            log_line("OpenChamber server crashed %d times in 60 seconds (%s); stopping", crash_count, said);
            _exit(1);
        }
        log_line("OpenChamber server crashed (%s); restarting (%d of 10 in 60 seconds)", said, crash_count);
    }
}

int oc_signal_supervise(void) {
    const char *worker = getenv(WORKER_ENV);
    if (worker && !strcmp(worker, "1")) {
        const char *parent = getenv(PARENT_ENV);
        pid_t expected = parent ? (pid_t)strtol(parent, NULL, 10) : 0;
        unsetenv(WORKER_ENV);
        unsetenv(PARENT_ENV);
        arm_parent(expected, 1);
        return 0;
    }
    const char *no_supervisor = getenv("OPENCHAMBER_NO_SUPERVISOR");
    if (no_supervisor && *no_supervisor && strcmp(no_supervisor, "0")) {
        if (!parent_is_service_manager()) arm_parent(getppid(), 0);
        return 0;
    }
    if (skip_supervision()) return 0;
    if (!load_arguments()) return 0;
    if (!supervise_arguments()) {
        // Embedded servers and desktop/service children have no internal
        // watcher, but must still end when their host process dies.
        if (arguments_embedded()) arm_parent(getppid(), 0);
        return 0;
    }
    char *exe = self_executable();
    if (!exe) return 0;
    saved_argv[0] = exe;
    _exit(supervisor_loop(exe));
}

void oc_signal_ready(int port) {
    const char *raw = getenv(READY_ENV);
    if (!raw) return;
    int fd = atoi(raw);
    if (fd >= 0) {
        char line[24];
        int n = snprintf(line, sizeof line, "%d\n", port > 0 && port <= 65535 ? port : 0);
        if (n > 0) {
            ssize_t ignored = write(fd, line, (size_t)n);
            (void)ignored;
        }
        close(fd);
    }
    unsetenv(READY_ENV);
}

#endif
