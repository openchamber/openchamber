// A trusted launcher calls this in a fresh single-threaded child. Only the
// producer owns the lifetime writer. The leaf never receives the receipt fd.
static void guard_leaf(int lifetime, int receipt, void (*leaf)(void)) {
    if (fcntl(lifetime, F_SETFL, O_NONBLOCK) < 0) _exit(70);
    if (setsid() < 0 || signal(SIGCHLD, SIG_DFL) == SIG_ERR) _exit(71);
    pid_t child = fork();
    if (child < 0) _exit(72);
    if (!child) {
        close(lifetime);
        close(receipt);
        leaf();
        _exit(73);
    }

    // This process is the only waiter. No signal is allowed after waitpid
    // consumes the child, even if a later request uses the same PID.
    int status;
    for (;;) {
        pid_t ended = waitpid(child, &status, WNOHANG);
        if (ended == child) break;
        if (ended < 0) {
            if (errno == EINTR) continue;
            _exit(74);
        }
        // Darwin poll can miss EOF. Always read before waiting.
        char byte;
        if (read(lifetime, &byte, 1) < 0 && (errno == EAGAIN || errno == EINTR)) {
            struct pollfd stop = {lifetime, POLLIN, 0};
            if (poll(&stop, 1, 10) >= 0 || errno == EINTR) continue;
        }
        if (kill(child, SIGKILL) && errno != ESRCH) _exit(75);
        do ended = waitpid(child, &status, 0); while (ended < 0 && errno == EINTR);
        if (ended != child) _exit(76);
        break;
    }
    char result = WIFSIGNALED(status) && WTERMSIG(status) == SIGKILL ? 'K' : 'X';
    _exit(write(receipt, &result, 1) == 1 ? 0 : 77);
}
