#include <poll.h>
#include <spawn.h>
#include "process.h"

// Leads the group of one program, copies its exit code and ends the group when
// the server disappears. The server has other threads, so only system calls
// run after its fork. All signals stay blocked: no Go handler may run here.
static void guard(pid_t parent, const char *path, char **argv, char **env, const char *dir,
                  const int fds[4], const posix_spawn_file_actions_t *files, const posix_spawnattr_t *attr) {
    pid_t pid = 0;
    // The program gets the first three. The fourth reports the start.
    for (int i = 0; i < 4; i++) if (dup2(fds[i], i) != i) _exit(125);
    // An ignored SIGCHLD would discard the exit code.
    if (oc_close_from(4) || setpgid(0, 0) || signal(SIGCHLD, SIG_DFL) == SIG_ERR) _exit(125);
    int server = oc_exit_watch(parent), error = 0;
    if (server < 0 || getppid() != parent) error = ESRCH;
    else if (*dir && chdir(dir)) error = errno;
    else error = posix_spawn(&pid, path, files, attr, argv, env);
    int reported = write(3, &error, sizeof error) == (ssize_t)sizeof error;
    if (error) _exit(125);
    // Only the program may hold its streams open.
    for (int i = 0; i < 4; i++) close(i);
    int child = oc_exit_watch(pid);
    while (reported) {
        struct pollfd p[] = {{server, POLLIN, 0}, {child, POLLIN, 0}};
        // An exiting program refuses the watch shortly before it can be collected.
        int status, n = poll(p, child < 0 ? 1 : 2, child < 0 ? 10 : -1), failed = errno;
        pid_t ended = waitpid(pid, &status, WNOHANG);
        if (ended == pid && WIFEXITED(status)) _exit(WEXITSTATUS(status));
        if (ended || getppid() != parent || p[0].revents || (n < 0 && failed != EINTR)) {
            // An ended program has no number left to signal.
            if (ended) pid = 0;
            break;
        }
    }
    if (pid) kill(pid, SIGKILL);
    kill(0, SIGKILL);
    _exit(125);
}

// Returns the guardian's number or a negative error.
int oc_guard_start(const char *path, char **argv, char **env, const char *dir, const int fds[4]) {
    posix_spawn_file_actions_t files;
    posix_spawnattr_t attr;
    sigset_t all, none, old;
    int own[4] = {-1, -1, -1, -1}, error = 0;
    pid_t parent = getpid(), pid = -1;
    sigfillset(&all);
    sigemptyset(&none);
    // Clear of the numbers that the guardian fills.
    for (int i = 0; i < 4 && !error; i++) if ((own[i] = fcntl(fds[i], F_DUPFD_CLOEXEC, 10)) < 0) error = errno;
    if (!error && !(error = posix_spawn_file_actions_init(&files))) {
        if (!(error = posix_spawnattr_init(&attr))) {
            // Every descriptor that is not inherited here stays closed.
            for (int i = 0; i < 3 && !error; i++) error = posix_spawn_file_actions_addinherit_np(&files, i);
            if (!error) error = posix_spawnattr_setsigmask(&attr, &none);
            if (!error) error = posix_spawnattr_setflags(&attr, POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGMASK);
            if (!error) error = pthread_sigmask(SIG_SETMASK, &all, &old);
            if (!error) {
                pid = fork();
                if (!pid) guard(parent, path, argv, env, dir, own, &files, &attr);
                if (pid < 0) error = errno;
                pthread_sigmask(SIG_SETMASK, &old, NULL);
            }
            posix_spawnattr_destroy(&attr);
        }
        posix_spawn_file_actions_destroy(&files);
    }
    for (int i = 0; i < 4; i++) if (own[i] >= 0) close(own[i]);
    return error ? -error : pid;
}

// Blocks until the guardian ends and leaves it uncollected. 1 if it was killed.
int oc_guard_wait(int pid) {
    siginfo_t info = {0};
    int rc;
    do rc = waitid(P_PID, pid, &info, WEXITED | WNOWAIT); while (rc < 0 && errno == EINTR);
    return rc || info.si_code != CLD_EXITED;
}
