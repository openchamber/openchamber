// The daemon signals itself. Darwin has no pidfd_send_signal and a PID
// could be recycled between the last identity check and kill().
#pragma once
#include <pthread.h>
#include <libproc.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

enum { oc_listener = 3, oc_input = 4, oc_box_limit = 131072 + 40 };

static int oc_transfer(int fd, void *data, size_t size, int sending) {
    char *p = data;
    while (size) {
        ssize_t n = sending ? send(fd, p, size, 0) : recv(fd, p, size, 0);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return 0;
        size -= n;
        p += n;
    }
    return 1;
}

static int oc_bounded(int fd) {
    int on = 1;
    struct timeval limit = {2, 0};
    return !setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on) &&
        !setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit) &&
        !setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
}

#ifndef OC_CLI_CLIENT
static size_t oc_box_size;
static void *oc_box;
static int oc_control = -1;

static int oc_control_stop(void) {
    int fd = accept(oc_control, NULL, NULL);
    if (fd < 0) {
        if (errno != EINTR) sleep(1);
        return 0;
    }
    uid_t uid;
    gid_t gid;
    char op = 0, hello = 'C';
    if (!fcntl(fd, F_SETFD, FD_CLOEXEC) && !getpeereid(fd, &uid, &gid) &&
        uid == geteuid() && oc_bounded(fd) && oc_transfer(fd, &hello, 1, 1) && oc_transfer(fd, &op, 1, 0) &&
        op == 'R' && oc_box_size && oc_transfer(fd, &oc_box_size, sizeof oc_box_size, 1))
        oc_transfer(fd, oc_box, oc_box_size, 1);
    close(fd);
    return op == 'S';
}

#ifndef OC_CLI_OWNER
static void *oc_control_loop(void *unused) {
    (void)unused;
    for (;;) {
        if (oc_control_stop()) {
            kill(getpid(), SIGTERM);
            return NULL;
        }
    }
}
#endif

// Only the CLI daemon inherits this pair. Read the encrypted box before
// starting any child. The decryption key never crosses the socket.
__attribute__((constructor)) static void oc_control_init(void) {
    if (!getenv("OPENCHAMBER_CLI_CONTROL")) return;
    unsetenv("OPENCHAMBER_CLI_CONTROL");
    // Darwin exposes SO_ACCEPTCONN in the socket info, not via getsockopt.
    struct socket_fdinfo listener;
    char ready = 'Y';
    if (proc_pidfdinfo(getpid(), oc_listener, PROC_PIDFDSOCKETINFO, &listener, sizeof listener) != sizeof listener ||
        listener.psi.soi_family != AF_UNIX || listener.psi.soi_type != SOCK_STREAM ||
        !(listener.psi.soi_options & SO_ACCEPTCONN) ||
        fcntl(oc_listener, F_SETFD, FD_CLOEXEC) || !oc_bounded(oc_input) ||
        !oc_transfer(oc_input, &ready, 1, 1) ||
        !oc_transfer(oc_input, &oc_box_size, sizeof oc_box_size, 0) || oc_box_size > oc_box_limit ||
        (oc_box_size && (!(oc_box = malloc(oc_box_size)) || !oc_transfer(oc_input, oc_box, oc_box_size, 0))))
        _exit(126);
    close(oc_input);
    oc_control = oc_listener;
#ifndef OC_CLI_OWNER
    pthread_t thread;
    if (pthread_create(&thread, NULL, oc_control_loop, NULL) || pthread_detach(thread)) _exit(126);
#endif
}
#endif
