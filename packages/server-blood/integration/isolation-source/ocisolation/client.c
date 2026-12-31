#define _GNU_SOURCE
#include <stdint.h>
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>
#include <pthread.h>

// A signal is not a loss. See ocruntimebinding/client.c.
static int exchange_key(const char *key, uint64_t len, uint64_t sequence) {
    const int fd = 11;
    struct pollfd channel = {fd, POLLIN | POLLRDHUP, 0};
    if (!len || len >= 1024 || !sequence ||
        !oc_local_peer(fd, OC_PACKET, OC_SUPERVISOR) ||
        fcntl(fd, F_SETFD, FD_CLOEXEC) || TEMP_FAILURE_RETRY(poll(&channel, 1, 0)) ||
        !oc_packet_send(fd, &sequence, sizeof sequence) ||
        TEMP_FAILURE_RETRY(poll(&channel, 1, 1000)) != 1 || channel.revents != POLLIN) return 0;
    char reply[sizeof sequence + 1024];
    return oc_packet_recv(fd, reply, sizeof reply) == (ssize_t)(sizeof sequence + len) &&
           !memcmp(reply, &sequence, sizeof sequence) && !memcmp(reply + sizeof sequence, key, len) &&
           TEMP_FAILURE_RETRY(poll(&channel, 1, 0)) == 0;
}

int32_t ociso_check(const char *key, uint64_t len) {
    static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
    static uint64_t sequence;
    static int retired;
    pthread_mutex_lock(&lock);
    int ok = !retired && exchange_key(key, len, ++sequence);
    if (!ok) retired = 1;
    pthread_mutex_unlock(&lock);
    return ok;
}
#else
int32_t ociso_check(const char *key, uint64_t len) {
    (void)key;
    (void)len;
    return 0;
}
#endif
