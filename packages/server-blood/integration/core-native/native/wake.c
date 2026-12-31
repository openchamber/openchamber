#define _GNU_SOURCE
#include "local.h"
#include <pthread.h>
#include <stdlib.h>

struct watch {
    int control;
    int prompt;
};

int32_t oc_wire_recv_packet(int32_t fd, uint8_t *packet, size_t capacity) {
    // A size above capacity is only a verdict. Callers slice by the result.
    ssize_t n = oc_packet_recv(fd, packet, capacity);
    return (int32_t)(n > (ssize_t)capacity ? (ssize_t)capacity : n);
}

// One whole packet per call. The size sent, or the negated errno.
int32_t oc_wire_send_packet(int32_t fd, const uint8_t *packet, size_t size) {
#if defined(__APPLE__) || defined(OC_PACKET_STREAM)
    return oc_packet_send(fd, packet, size) ? (int32_t)size : -errno;
#else
    ssize_t n = write(fd, packet, size);
    return n < 0 ? -errno : (int32_t)n;
#endif
}

#ifdef __APPLE__
// Core spawns no child before its readers start, and Bun spawns with
// POSIX_SPAWN_CLOEXEC_DEFAULT, so the gap before CLOEXEC leaks nothing.
static int control_pair(int pair[2]) {
    int on = 1;
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair)) return -1;
    for (int i = 0; i < 2; i++) {
        if (fcntl(pair[i], F_SETFD, FD_CLOEXEC) ||
            setsockopt(pair[i], SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on)) {
            close(pair[0]);
            close(pair[1]);
            return -1;
        }
    }
    return 0;
}
#define MSG_CONTROL 0
#else
#define control_pair(pair) socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair)
#define MSG_CONTROL MSG_NOSIGNAL
#endif

// Only the Core loop reads packets. Sleep on the control socket between
// replies, even if a second packet or EOF is already pending on the prompt.
static void *wait_prompt(void *arg) {
    struct watch *w = arg;
    struct pollfd fds[] = {{w->control, POLLIN, 0}, {w->prompt, POLLIN, 0}};
    for (;;) {
        char arm;
        ssize_t n;
        do n = recv(w->control, &arm, 1, 0); while (n < 0 && errno == EINTR);
        if (n != 1 || arm != 1) break;
        int ready;
        do ready = poll(fds, 2, -1); while (ready < 0 && errno == EINTR);
        if (ready != 1 || fds[0].revents || !(fds[1].revents & POLLIN)) break;
        do n = send(w->control, &arm, 1, MSG_CONTROL); while (n < 0 && errno == EINTR);
        if (n != 1) break;
    }
    close(w->prompt);
    close(w->control);
    free(w);
    return NULL;
}

int32_t oc_wire_watch(int32_t prompt) {
    int pair[2];
    if (control_pair(pair)) return -1;
    struct watch *w = malloc(sizeof(*w));
    if (w) {
        w->control = pair[1];
        // Pin the original socket until the detached waiter sees cancellation.
        w->prompt = fcntl(prompt, F_DUPFD_CLOEXEC, 10);
        if (w->prompt >= 0) {
            pthread_t thread;
            if (!pthread_create(&thread, NULL, wait_prompt, w)) {
                pthread_detach(thread);
                return pair[0];
            }
            close(w->prompt);
        }
        free(w);
    }
    close(pair[0]);
    close(pair[1]);
    return -1;
}
