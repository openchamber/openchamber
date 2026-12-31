#ifdef __APPLE__
// Darwin has no parent-death signal. The group leader is a small guardian
// that starts the program, reports its exit and ends the whole group when the
// server disappears. Only async-signal-safe calls run after the fork.
static void guard(pid_t parent, const char *path, char **argv, char **env,
                  const posix_spawn_file_actions_t *files, const posix_spawnattr_t *attr) {
    pid_t pid, self = getpid();
    // octunnel_stop signals the group first. Stay to collect the program.
    if (signal(SIGTERM, SIG_IGN) == SIG_ERR) _exit(125);
    int server = oc_exit_watch(parent);
    if (server < 0 || getppid() != parent || posix_spawn(&pid, path, files, attr, argv, env)) _exit(125);
    int child = oc_exit_watch(pid);
    struct pollfd p[] = {{server, POLLIN, 0}, {child, POLLIN, 0}};
    for (;;) {
        // An exiting program refuses the watch shortly before it can be collected.
        int status, n = poll(p, child < 0 ? 1 : 2, child < 0 ? 10 : -1), failed = errno;
        if (waitpid(pid, &status, WNOHANG) == pid) _exit(WIFEXITED(status) ? WEXITSTATUS(status) : 128);
        if (getppid() != parent || p[0].revents || (n < 0 && failed != EINTR)) {
            kill(-self, SIGKILL);
            _exit(125);
        }
    }
}

// Close everything except the two descriptors the program will receive.
static int release(int output, int secret) {
    struct proc_fdinfo open[256];
    for (;;) {
        int size = proc_pidinfo(getpid(), PROC_PIDLISTFDS, 0, open, sizeof open), closed = 0;
        if (size <= 0) return -1;
        for (int i = 0; i < size / (int)sizeof *open; i++) {
            int fd = open[i].proc_fd;
            if (fd == output || fd == secret) continue;
            if (close(fd)) return -1;
            closed++;
        }
        if (!closed) return size < (int)sizeof open ? 0 : -1;
    }
}

static int prepare(posix_spawn_file_actions_t *files, posix_spawnattr_t *attr, int output, int secret) {
    sigset_t none, term;
    sigemptyset(&none);
    sigemptyset(&term);
    sigaddset(&term, SIGTERM);
    if (posix_spawn_file_actions_init(files)) return 0;
    if (posix_spawnattr_init(attr)) { posix_spawn_file_actions_destroy(files); return 0; }
    // Every descriptor that is not named here stays closed in the program.
    if (!posix_spawn_file_actions_addopen(files, 0, "/dev/null", O_RDONLY, 0) &&
        !posix_spawn_file_actions_adddup2(files, output, 1) && !posix_spawn_file_actions_adddup2(files, output, 2) &&
        (secret < 0 || !posix_spawn_file_actions_adddup2(files, secret, 3)) &&
        !posix_spawnattr_setsigmask(attr, &none) && !posix_spawnattr_setsigdefault(attr, &term) &&
        !posix_spawnattr_setflags(attr, POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF)) return 1;
    posix_spawn_file_actions_destroy(files);
    posix_spawnattr_destroy(attr);
    return 0;
}
#else
// A parent-death signal reaches one process, never its children. The group
// leader is a small guardian that adopts everything the program leaves behind.
// Only async-signal-safe calls run after the fork.

// Kill and collect every descendant. Each pass takes the direct children, whose
// own children then become direct. An unreaped child keeps its number, so a
// signal cannot reach an unrelated process.
static void sweep(void) {
    for (;;) {
        char list[4096];
        int fd = open("/proc/thread-self/children", O_RDONLY | O_CLOEXEC), killed = 0;
        ssize_t n = fd < 0 ? -1 : read(fd, list, sizeof list);
        if (fd >= 0) close(fd);
        pid_t pid = 0;
        for (ssize_t i = 0; i < n; i++) {
            if (list[i] >= '0' && list[i] <= '9') { pid = pid * 10 + list[i] - '0'; continue; }
            if (pid > 0 && !kill(pid, SIGKILL)) killed = 1;
            pid = 0;
        }
        // Nothing left, or nothing this process may signal.
        if (!killed) return;
        while (waitpid(-1, NULL, 0) < 0 && errno == EINTR) {}
    }
}

static void guard(pid_t parent, int secret, const char *path, char **argv, char **env) {
    sigset_t all, child;
    sigfillset(&all);
    sigemptyset(&child);
    sigaddset(&child, SIGCHLD);
    // octunnel_stop signals the group first. Stay to collect the program.
    if (sigprocmask(SIG_SETMASK, &all, NULL) || prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0)) _exit(125);
    int server = pidfd_open(parent, 0), exits = signalfd(-1, &child, SFD_CLOEXEC | SFD_NONBLOCK);
    if (server < 0 || exits < 0 || getppid() != parent) _exit(125);
    pid_t self = getpid(), pid = fork();
    if (pid < 0) _exit(125);
    if (!pid) {
        // Without its guardian the program must not go on either.
        if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != self) _exit(125);
        sigset_t none;
        sigemptyset(&none);
        sigprocmask(SIG_SETMASK, &none, NULL);
        execve(path, argv, env);
        _exit(127);
    }
    // The reader sees EOF only when no copy of the output is left.
    for (int fd = 0; fd < (secret ? 4 : 3); fd++) close(fd);
    struct pollfd p[] = {{server, POLLIN, 0}, {exits, POLLIN, 0}};
    for (;;) {
        int n = poll(p, 2, -1);
        if ((n < 0 && errno != EINTR) || p[0].revents) {
            sweep();
            // Covers a system without the children list.
            kill(-self, SIGKILL);
            _exit(125);
        }
        struct signalfd_siginfo info;
        while (read(exits, &info, sizeof info) > 0) {}
        int status;
        pid_t ended;
        while ((ended = waitpid(-1, &status, WNOHANG)) > 0) {
            if (ended != pid) continue;
            sweep();
            _exit(WIFEXITED(status) ? WEXITSTATUS(status) : 128);
        }
    }
}
#endif
