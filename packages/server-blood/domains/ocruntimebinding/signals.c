// A signal must not cost the binding. Go sends them to its own threads.
#define _GNU_SOURCE
#include "client.c"
#include "registry.c"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/pidfd.h>
#include <sys/wait.h>

static _Atomic int done;
static void ignore(int sig) { (void)sig; }
static void *interrupt(void *thread) {
    while (!done) {
        pthread_kill(*(pthread_t *)thread, SIGURG);
        usleep(20);
    }
    return NULL;
}

enum scenario { STALE, MALFORMED, REVOKE, EXIT };

static int exercise(const char *space, enum scenario scenario) {
    int link[2], life[2], gate[2];
    int accepted = scenario == REVOKE || scenario == EXIT;
    char gen[] = "0123456789abcdef0123456789abcdef";
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, link) || pipe(life) || pipe(gate)) return 2;
    pid_t child = fork();
    if (child < 0) return 2;
    if (!child) {
        char out[1024], byte;
        struct sigaction act = {.sa_handler = ignore, .sa_flags = SA_RESTART};
        pthread_t self = pthread_self(), noise;
        close(link[0]);
        if (read(gate[0], &byte, 1) != 1) _exit(2);
        if (scenario == STALE) gen[0] = 'f';
        if (ocrb_attach(link[1], gen, 32) != accepted) _exit(1);
        if (!accepted) _exit(ocrb_read(out, sizeof out) != 0);
        if (fcntl(link[1], F_GETFD) != FD_CLOEXEC || sigaction(SIGURG, &act, NULL) ||
            pthread_create(&noise, NULL, interrupt, &self)) _exit(2);
        char expected[1024];
        int size = snprintf(expected, sizeof expected, "%s\tinstance\tmachine\t%s\t%s\t42", gen, gen, space);
        int reads = 0;
        while (reads < 20000 && ocrb_read(out, sizeof out) == (size_t)size && !memcmp(out, expected, size)) reads++;
        done = 1;
        pthread_join(noise, NULL);
        printf("signals: %d reads\n", reads);
        fflush(stdout);
        if (scenario == EXIT) _exit(reads != 20000);
        // Revocation must invalidate even the last successful read.
        close(life[1]);
        if (read(gate[0], &byte, 1) != 1) _exit(2);
        _exit(reads != 20000 || ocrb_read(out, sizeof out) != 0);
    }
    // Keep both writers open on exit so only the pidfd can wake the registry.
    if (scenario != EXIT) {
        close(link[1]);
        close(life[1]);
    }
    int status, pidfd = pidfd_open(child, 0);
    if (pidfd < 0 || write(gate[1], "g", 1) != 1) return 2;
    int result = ocrb_serve_epoch(link[0], pidfd, life[0], gen, "instance", "machine", gen, space, 42);
    if (scenario == REVOKE && write(gate[1], "r", 1) != 1) return 2;
    if (scenario == EXIT) {
        close(link[1]);
        close(life[1]);
    }
    close(pidfd);
    close(link[0]);
    close(life[0]);
    close(gate[0]);
    close(gate[1]);
    if (waitpid(child, &status, 0) != child || !WIFEXITED(status)) return 2;
    return result != (accepted ? 0 : -1) || WEXITSTATUS(status);
}

int main(void) {
    return exercise("", STALE) || exercise("ABCDEF012345", MALFORMED) ||
           exercise("", REVOKE) || exercise("abcdef012345", EXIT);
}
