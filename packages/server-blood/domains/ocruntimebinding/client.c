#define _GNU_SOURCE
#include "wire.h"
#ifdef __linux__
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <sys/random.h>
#include <sys/socket.h>
#include <unistd.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static int tried, channel = -1;
static pid_t owner;
static uint64_t cookie;
static char generation[33], pinned[1024];

static int peer(int fd, uint64_t *id) {
    struct ucred cred;
    socklen_t len = sizeof cred;
    int type, domain;
    socklen_t size = sizeof type, bytes = sizeof *id;
    return !getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &cred, &len) &&
           cred.pid == getppid() && cred.uid == geteuid() &&
           !getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &size) && type == SOCK_STREAM &&
           !getsockopt(fd, SOL_SOCKET, SO_DOMAIN, &domain, &size) && domain == AF_UNIX &&
           !getsockopt(fd, SOL_SOCKET, SO_COOKIE, id, &bytes);
}

// Go interrupts its own threads with signals, also inside this library. An
// interrupted poll says nothing about the peer, so never treat it as a loss.
static int exchange(void) {
    struct pollfd p = {channel, POLLIN | POLLRDHUP, 0};
    struct ocrb_query query;
    struct ocrb_reply reply;
    uint64_t id;
    memcpy(query.generation, generation, 32);
    if (channel < 0 || getpid() != owner || !peer(channel, &id) || id != cookie ||
        TEMP_FAILURE_RETRY(poll(&p, 1, 0)) != 0 ||
        getrandom(query.challenge, sizeof query.challenge, 0) != sizeof query.challenge ||
        send(channel, &query, sizeof query, MSG_NOSIGNAL | MSG_DONTWAIT) != sizeof query ||
        TEMP_FAILURE_RETRY(poll(&p, 1, 1500)) != 1 || p.revents != POLLIN ||
        recv(channel, &reply, sizeof reply, MSG_DONTWAIT) != sizeof reply ||
        memcmp(&query, &reply.query, sizeof query) ||
        memcmp(reply.record, generation, 32) || reply.record[32] != '\t' ||
        reply.record[sizeof reply.record - 1] ||
        (pinned[0] && memcmp(pinned, reply.record, sizeof pinned)) ||
        TEMP_FAILURE_RETRY(poll(&p, 1, 0)) != 0) {
        channel = -1;
        return 0;
    }
    memcpy(pinned, reply.record, sizeof pinned);
    return 1;
}

int32_t ocrb_attach(int32_t fd, const char *gen, uint64_t len) {
    pthread_mutex_lock(&lock);
    int ok = 0;
    if (!tried) {
        tried = 1;
        if (fd >= 3 && !fcntl(fd, F_SETFD, FD_CLOEXEC) && len == 32 && peer(fd, &cookie)) {
            memcpy(generation, gen, 32);
            if (ocrb_hex(generation, 32)) {
                channel = fd;
                owner = getpid();
                ok = exchange();
            }
        }
    }
    pthread_mutex_unlock(&lock);
    return ok;
}

uint64_t ocrb_read(char *out, uint64_t size) {
    pthread_mutex_lock(&lock);
    size_t n = exchange() ? strlen(pinned) : 0;
    if (n > size) n = 0;
    memcpy(out, pinned, n);
    pthread_mutex_unlock(&lock);
    return n;
}
#else
int32_t ocrb_attach(int32_t fd, const char *gen, uint64_t len) {
    (void)fd; (void)gen; (void)len; return 0;
}
uint64_t ocrb_read(char *out, uint64_t size) {
    (void)out; (void)size; return 0;
}
#endif
