#define _GNU_SOURCE
#include <stdint.h>
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>
#include <pthread.h>
#include <sys/random.h>

// One supervisor generation, one unlock. Never reconnect a lost observation.
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static int channel = -1, attempted;
static pid_t writer;
static uint64_t cookie;
static char pinned[65536];
static size_t length;

static int peer(int fd, uint64_t *id) {
    return oc_local_peer(fd, SOCK_STREAM, OC_SIBLING) && oc_local_id(fd, id);
}

int32_t ocunlock_attach(int32_t fd) {
    pthread_mutex_lock(&lock);
    int ok = 0;
    if (!attempted) {
        attempted = 1;
        if (fd == 9 && !fcntl(fd, F_SETFD, FD_CLOEXEC) && peer(fd, &cookie)) {
            channel = fd;
            writer = getpid();
            ok = 1;
        }
    }
    pthread_mutex_unlock(&lock);
    return ok;
}

static void invalidate(void) {
    uint64_t id;
    if (channel >= 0 && writer == getpid() && peer(channel, &id) && id == cookie) close(channel);
    channel = -1;
}

void ocunlock_drop(void) {
    pthread_mutex_lock(&lock);
    invalidate();
    pthread_mutex_unlock(&lock);
}

static int64_t millis(void) {
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts)) return -1;
    return ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

// A signal is not a loss. See ocruntimebinding/client.c.
static size_t exchange(char *out, uint64_t size) {
    struct pollfd p = {channel, POLLIN | POLLRDHUP, 0};
    uint64_t id;
    unsigned char nonce[16];
    static const char hex[] = "0123456789abcdef";
    char query[33], response[sizeof pinned + sizeof query];
    if (channel < 0 || writer != getpid() || !peer(channel, &id) || id != cookie ||
        TEMP_FAILURE_RETRY(poll(&p, 1, 0)) != 0 || getentropy(nonce, sizeof nonce)) return 0;
    for (size_t i = 0; i < sizeof nonce; i++) {
        query[i*2] = hex[nonce[i] >> 4];
        query[i*2+1] = hex[nonce[i] & 15];
    }
    query[32] = '\n';
    if (oc_local_send(channel, query, sizeof query) != sizeof query) return 0;
    int64_t start = millis();
    size_t used = 0;
    while (used < sizeof response) {
        int64_t now = millis();
        if (start < 0 || now < start || now - start >= 1500 ||
            TEMP_FAILURE_RETRY(poll(&p, 1, 1500 - (now - start))) != 1 || p.revents != POLLIN) return 0;
        ssize_t got = recv(channel, response + used, sizeof response - used, MSG_DONTWAIT);
        if (got <= 0) return 0;
        used += got;
        if (response[used-1] == '\n') break;
    }
    if (used <= sizeof query + 1 || response[used-1] != '\n' ||
        memcmp(query, response, 32) || response[32] != ' ' ||
        memchr(response, '\n', used-1) || TEMP_FAILURE_RETRY(poll(&p, 1, 0)) != 0) return 0;
    size_t n = used - sizeof query - 1;
    const char *body = response + sizeof query;
    if (n >= size || (length && (n != length || memcmp(body, pinned, n)))) return 0;
    memcpy(pinned, body, n);
    length = n;
    memcpy(out, body, n);
    return n;
}

uint64_t ocunlock_read(char *out, uint64_t size) {
#if __has_include("paired.h")
#include "paired.h"
    if (!attempted) return oc_login_observation(out,size);
#endif
    pthread_mutex_lock(&lock);
    size_t n = exchange(out, size);
    if (!n) invalidate();
    pthread_mutex_unlock(&lock);
    return n;
}
#else
int32_t ocunlock_attach(int32_t fd) { (void)fd; return 0; }
void ocunlock_drop(void) {}
uint64_t ocunlock_read(char *out, uint64_t size) { (void)out; (void)size; return 0; }
#endif
