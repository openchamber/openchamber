#define _GNU_SOURCE
#include "registry.h"
#include "wire.h"
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <poll.h>
#include <stdio.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

static int identifier(const char *s) {
    if (!s || !*s || strlen(s) > 255) return 0;
    for (; *s; s++) if (*s <= ' ' || *s > '~') return 0;
    return 1;
}

static int serve(int channel, int pidfd, int lifetime, const char *generation,
                 const char *instance, const char *machine, const char *runtime,
                 const char *space, uint64_t epoch) {
    struct stat st;
    if (channel < 0 || pidfd < 0 || lifetime < 0 ||
        syscall(SYS_pidfd_send_signal, pidfd, 0, NULL, 0) ||
        fstat(lifetime, &st) || !S_ISFIFO(st.st_mode) ||
        (fcntl(lifetime, F_GETFL) & O_ACCMODE) != O_RDONLY ||
        !ocrb_hex(generation, 32) || !identifier(instance) ||
        !identifier(machine) || !identifier(runtime) ||
        !space || (*space && !ocrb_hex(space, 12))) return -1;

    struct ocrb_reply reply = {0};
    int n = snprintf(reply.record, sizeof reply.record, "%s\t%s\t%s\t%s\t%s\t%" PRIu64,
                     generation, instance, machine, runtime, space, epoch);
    if (n <= 0 || (size_t)n >= sizeof reply.record) return -1;
    struct pollfd watch[] = {{pidfd, POLLIN, 0}, {lifetime, POLLIN, 0},
                             {channel, POLLIN | POLLRDHUP, 0}};
    for (;;) {
        int ready = poll(watch, 3, -1);
        if (ready < 0 && errno == EINTR) continue;
        if (ready < 0) return -1;
        if (watch[0].revents || watch[1].revents || watch[2].revents != POLLIN) return 0;
        // A short, stalled or pipelined request cannot hold off revocation.
        if (recv(channel, &reply.query, sizeof reply.query, MSG_DONTWAIT) != sizeof reply.query ||
            memcmp(reply.query.generation, generation, 32) || poll(watch, 3, 0) != 0 ||
            send(channel, &reply, sizeof reply, MSG_NOSIGNAL | MSG_DONTWAIT) != sizeof reply) return -1;
    }
}

int ocrb_serve_epoch(int channel, int pidfd, int lifetime, const char *generation,
                     const char *instance, const char *machine, const char *runtime,
                     const char *space, uint64_t epoch) {
    int result = serve(channel, pidfd, lifetime, generation, instance, machine, runtime, space, epoch);
    shutdown(channel, SHUT_RDWR);
    return result;
}

int ocrb_serve(int channel, int pidfd, int lifetime, const char *generation,
               const char *instance, const char *machine, const char *runtime,
               const char *space) {
    return ocrb_serve_epoch(channel, pidfd, lifetime, generation, instance, machine, runtime, space, 0);
}
