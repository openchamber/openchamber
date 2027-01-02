// Linux Blood consumes SIGINT and SIGTERM through signalfd. Block both
// before the Go archive starts any threads, so they inherit the same mask
// as Blood's workers and cannot take the default termination action.
#include <pthread.h>
#include <signal.h>
#include <stdlib.h>

__attribute__((constructor(150)))
static void oc_git_server_signals(void) {
    sigset_t signals;
    if (sigemptyset(&signals) || sigaddset(&signals, SIGINT) ||
        sigaddset(&signals, SIGTERM) || sigaddset(&signals, SIGHUP) ||
        sigaddset(&signals, SIGQUIT) || sigaddset(&signals, SIGUSR2) ||
        pthread_sigmask(SIG_BLOCK, &signals, NULL))
        abort();
}
