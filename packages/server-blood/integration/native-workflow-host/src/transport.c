#ifdef _WIN32
#include "transport_windows.h"
#else
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdint.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include "../../linux-floor.h"

// One host per server frame. fd 3 is a sealed executable pinned by the server.
// The engine never inherits the original request or result descriptors.
static int channel = -1;
static pid_t engine;

static rlim_t data_limit;

int32_t ocwf_native_limit(void) {
    struct rlimit limit;
    if (getrlimit(RLIMIT_DATA, &limit)) return -1;
    data_limit = limit.rlim_cur;
    if (limit.rlim_cur <= 268435456) return 0;
    limit.rlim_cur = 268435456;
    return setrlimit(RLIMIT_DATA, &limit);
}

int32_t ocwf_engine_limit(void) {
    // Undo ocwf_native_limit before the engine inherits it.
    struct rlimit limit;
    if (getrlimit(RLIMIT_DATA, &limit)) return -1;
    limit.rlim_cur = data_limit;
    return setrlimit(RLIMIT_DATA, &limit);
}

int32_t ocwf_close(void);

// The server kills the host 15 s after its start.
static struct timespec started;
__attribute__((constructor)) static void mark_start(void) { clock_gettime(CLOCK_MONOTONIC, &started); }

int64_t ocwf_wall_time(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (now.tv_sec - started.tv_sec) * 1000000LL + (now.tv_nsec - started.tv_nsec) / 1000;
}

// Microseconds of CPU the host has used, without the engine. A branch goes on
// from the time of its parent.
static int64_t spent;
int64_t ocwf_cpu_time(void) { return spent + clock(); }

// See Nesting in main.blood.in. A branch has its own copy of both.
static int32_t former, met;
int32_t ocwf_former(void) { met = 1; return former; }
void ocwf_select_former(int32_t next) { former = next; }
int32_t ocwf_met_special(void) { int32_t seen = met; met = 0; return seen; }

// A branch is a copy of the host for work that may take too long. Nothing can
// interrupt a costly step from inside, but its process can end at any point.
// The parent then still has its own state and CPU time to answer with. A branch
// inherits the limits of its parent, and its CPU time starts at zero.
// outcome holds the last result of a branch. A branch answers through its own
// descriptor, because it can start another one.
static int outcome = -1;
static int answer = -1;

// The server's deadline, less the time to report a refusal. A host with a core
// of its own needed up to 0.15 s for that.
#define LAST 14600000
int64_t ocwf_last(void) { return LAST; }

// The branch that runs below this process, or 0.
static volatile pid_t below;

// Exit status of a branch that ended at LAST through its own fault. Nothing that
// the host could still start would then have time for an answer.
#define STOPPED 77
static int stopped;

// CPU time of the copies and engines that ended before this branch started.
static int64_t earlier;

static int64_t process_time(pid_t pid) {
    clockid_t id;
    struct timespec used;
    if (pid <= 0 || clock_getcpuclockid(pid, &id) || clock_gettime(id, &used)) return 0;
    return used.tv_sec * 1000000LL + used.tv_nsec / 1000;
}

static int64_t ended_time(void) {
    struct rusage ended;
    getrusage(RUSAGE_CHILDREN, &ended);
    return earlier + (ended.ru_utime.tv_sec + ended.ru_stime.tv_sec) * 1000000LL +
        ended.ru_utime.tv_usec + ended.ru_stime.tv_usec;
}

// CPU time of all processes of the host so far.
static int64_t work_time(void) {
    return ocwf_cpu_time() + (channel < 0 ? 0 : process_time(engine)) + process_time(below) + ended_time();
}

// Whether this work had a core for at least four fifths of the time so far.
// Then it is too long itself, and another try would end the same way.
static int own_fault(void) { return work_time() >= ocwf_wall_time() / 5 * 4; }

// Before LAST the branch looks at the clock every LOOK. If the last LOOKS of them
// found less work than IDLE in total, though this process could run, the engine
// hangs. It starts a few looks early, because a busy core merges some.
#define LOOK 50000
#define LOOKS 20
#define IDLE 10000
#define EARLY ((LOOKS + 5) * LOOK)
static int looks;
static int64_t seen[LOOKS];

// Other processes had the core, so a refusal would end a run that can succeed.
// Go on instead, and look again soon. The answer may still be in time. If not,
// the server ends the host, keeps the journal as it was and repeats the slice at
// its next tick.
static void last_alarm(int number) {
    (void)number;
    int saved = errno;
    int64_t now = work_time();
    int64_t *then = &seen[looks % LOOKS];
    int hangs = looks++ >= LOOKS && now - *then < IDLE;
    *then = now;
    if (ocwf_wall_time() >= LAST && (hangs || own_fault())) _exit(STOPPED);
    errno = saved;
}

// Returns 0 in the branch. In the parent, returns the size of the result, or
// -1 if the branch ended without one. wall counts from the start of the host.
// A branch that may run until ocwf_last ends there only if that is its own fault.
// Any earlier end is firm, because other work follows it.
int64_t ocwf_branch(int64_t wall) {
    if (stopped) return -1;
    // An engine that checked the metadata belongs to the parent alone.
    if (ocwf_close()) return -1;
    if (outcome >= 0) close(outcome);
    outcome = memfd_create("branch", MFD_CLOEXEC);
    // The engine of a branch that ends early must end before the host answers.
    if (outcome < 0 || prctl(PR_SET_CHILD_SUBREAPER, 1)) return -1;
    int64_t used = ocwf_cpu_time(), before = ended_time();
    pid_t parent = getpid(), child = fork();
    if (child < 0) return -1;
    if (!child) {
        answer = outcome;
        outcome = -1;
        spent = used - clock();
        earlier = before;
        sigset_t alarm;
        sigemptyset(&alarm);
        sigaddset(&alarm, SIGALRM);
        below = 0;
        looks = 0;
        int64_t left = wall - ocwf_wall_time();
        if (left <= 0 && wall < LAST) _exit(76);
        if (left <= 0 && own_fault()) _exit(STOPPED);
        if (wall >= LAST) left = left > EARLY ? left - EARLY : LOOK;
        struct itimerval timer = {.it_interval = {0, LOOK}, .it_value = {left / 1000000, left % 1000000}};
        // The default action of SIGALRM ends the process. The server may have
        // blocked it, and a blocked signal survives fork and exec.
        struct sigaction action = {.sa_handler = wall < LAST ? SIG_DFL : last_alarm, .sa_flags = SA_RESTART};
        if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent ||
            sigaction(SIGALRM, &action, NULL) || sigprocmask(SIG_UNBLOCK, &alarm, NULL) ||
            setitimer(ITIMER_REAL, &timer, NULL)) _exit(76);
        return 0;
    }
    int status;
    pid_t ended;
    below = child;
    do { ended = waitpid(child, &status, 0); } while (ended < 0 && errno == EINTR);
    while (waitpid(-1, NULL, 0) > 0 || errno == EINTR) {}
    below = 0;
    stopped = ended == child && WIFEXITED(status) && WEXITSTATUS(status) == STOPPED;
    if (ended != child || !WIFEXITED(status) || WEXITSTATUS(status)) return -1;
    off_t size = lseek(outcome, 0, SEEK_END);
    return size > 0 ? size : -1;
}

// End the branch. An empty result means a refusal.
int64_t ocwf_leave(const char *data, uint64_t size) {
    for (uint64_t at = 0; at < size;) {
        ssize_t n = write(answer, data + at, size - at);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) _exit(76);
        at += (uint64_t)n;
    }
    _exit(0);
}

int32_t ocwf_result(char *data, uint64_t size) {
    for (uint64_t at = 0; at < size;) {
        ssize_t n = pread(outcome, data + at, size - at, (off_t)at);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return -1;
        at += (uint64_t)n;
    }
    return 0;
}

#ifdef OCWF_NATIVE_ONLY
// Native releases have no executable channel, even if a caller passes fd 3.
int32_t ocwf_available(void) { return 0; }
int32_t ocwf_close(void) { return 0; }
uint64_t ocwf_next(const char *input, uint64_t len, char *out, uint64_t cap) {
    (void)input;
    (void)len;
    (void)out;
    (void)cap;
    _exit(70);
}
#else
int32_t ocwf_available(void) {
    return fcntl(3, F_GET_SEALS) == (F_SEAL_SEAL | F_SEAL_WRITE | F_SEAL_SHRINK | F_SEAL_GROW);
}

static void start(void) {
    int pair[2];
    int required = F_SEAL_SEAL | F_SEAL_WRITE | F_SEAL_SHRINK | F_SEAL_GROW;
    if (fcntl(3, F_GET_SEALS) != required ||
        socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair)) _exit(70);
    pid_t parent = getpid();
    engine = fork();
    if (engine < 0) _exit(70);
    if (!engine) {
        char *const argv[] = {"oc-workflow-engine", NULL};
        char *const env[] = {"HOME=/nonexistent", "PATH=/nonexistent",
                             "BUN_JSC_gcMaxHeapSize=268435456", NULL};
        if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent ||
            prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
            dup2(pair[1], 0) < 0 || dup2(pair[1], 1) < 0 ||
            oc_close_range(2, 1)) _exit(71);
        fexecve(3, argv, env);
        _exit(72);
    }
    close(pair[1]);
    channel = pair[0];
}

static void transfer(void *data, size_t size, int sending) {
    unsigned char *p = data;
    while (size) {
        ssize_t n = sending ? send(channel, p, size, MSG_NOSIGNAL) : read(channel, p, size);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) _exit(73);
        p += n;
        size -= (size_t)n;
    }
}

uint64_t ocwf_next(const char *input, uint64_t len, char *out, uint64_t cap) {
    if (!len || len > 33554432 || cap != 33554432) _exit(74);
    if (channel < 0) start();
    uint32_t size = (uint32_t)len;
    transfer(&size, sizeof size, 1);
    transfer((void *)input, size, 1);
    transfer(&size, sizeof size, 0);
    if (!size || size > cap) _exit(75);
    transfer(out, size, 0);
    return size;
}

// A later request starts another engine from the same sealed image.
int32_t ocwf_close(void) {
    if (channel < 0) return 0;
    close(channel);
    int status;
    pid_t ended;
    do { ended = waitpid(engine, &status, 0); } while (ended < 0 && errno == EINTR);
    channel = -1;
    return ended == engine && WIFEXITED(status) && !WEXITSTATUS(status) ? 0 : -1;
}
#endif
#endif
