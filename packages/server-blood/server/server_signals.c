#ifdef _WIN32

int oc_signal_install(void) { return 1; }
int oc_signal_taken(void) { return 0; }

#else

#include <signal.h>
#include <unistd.h>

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

#endif
