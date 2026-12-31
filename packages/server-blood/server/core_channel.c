#define _GNU_SOURCE
#include <stdint.h>
#include "local_duplex.h"
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>

static int64_t millis(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) return -1;
    return now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

// Only after handoff validates the dedicated socket and sets FD_CLOEXEC.
// One writer, one outstanding frame. Never retry a failed exchange.
static int exchange(int channel, const char *src, size_t len, char *out, size_t cap) {
    int64_t start = millis();
    if (start < 0 || !len || len >= 1048576 || cap != 1048576 ||
        memchr(src, '\n', len) || memchr(src, 0, len)) return 0;
    size_t sent = 0, used = 0;
    while (used < cap) {
        int64_t now = millis();
        if (now < start || now - start >= 1500) return 0;
        struct pollfd fd = {channel, sent <= len ? POLLOUT : POLLIN, 0};
        int r = poll(&fd, 1, (int)(1500 - (now - start)));
        if (r < 0 && errno == EINTR) continue;
        if (r <= 0 || fd.revents != fd.events) return 0;
        ssize_t n;
        if (sent <= len) {
            n = oc_local_send(channel, sent == len ? "\n" : src + sent, sent == len ? 1 : len - sent);
            if (n > 0) sent += n;
        } else {
            n = recv(channel, out + used, cap - used, MSG_DONTWAIT);
            if (n > 0) {
                if (memchr(out + used, 0, n)) return 0;
                char *end = memchr(out + used, '\n', n);
                used += n;
                if (end) return end == out + used - 1 ? (int)used - 1 : 0;
            }
        }
        if (!n || (n < 0 && errno != EINTR && errno != EAGAIN)) return 0;
    }
    return 0;
}
#endif

uint64_t occore_exchange(const char *src, uint64_t len, char *out, uint64_t cap) {
#if defined(__linux__) || defined(__APPLE__)
    int n = exchange(5, src, len, out, cap);
    if (!n) shutdown(5, SHUT_RDWR);
    return n;
#else
    (void)src; (void)len; (void)out; (void)cap;
    return 0;
#endif
}

#ifdef __linux__
#include <fcntl.h>
#include <pthread.h>
#include <unistd.h>
static pthread_mutex_t provider_lock = PTHREAD_MUTEX_INITIALIZER;
static int provider = -1;
#endif

// Only an explicit launcher handoff can opt into this separate channel.
// Validate the inherited socket before starting any SDK and never reopen it.
uint64_t occore_action_bind(void) {
#ifdef __linux__
    int type = 0;
    struct sockaddr_storage peer;
    socklen_t len = sizeof(peer), size = sizeof(type);
    struct ucred owner;
    socklen_t bytes = sizeof owner;
    if (provider >= 0 || getsockopt(6,SOL_SOCKET,SO_PEERCRED,&owner,&bytes) ||
        owner.uid != geteuid() || owner.pid != getppid() || owner.pid <= 1 || getpeername(6, (struct sockaddr *)&peer, &len) ||
        peer.ss_family != AF_UNIX || getsockopt(6, SOL_SOCKET, SO_TYPE, &type, &size) ||
        type != SOCK_STREAM || fcntl(6, F_SETFD, FD_CLOEXEC)) return 0;
    provider = fcntl(6, F_DUPFD_CLOEXEC, 7);
    close(6);
    return provider >= 0;
#else
    return 0;
#endif
}

uint64_t occore_action_exchange(const char *src, uint64_t len, char *out, uint64_t cap) {
#ifdef __linux__
    pthread_mutex_lock(&provider_lock);
    int n = provider < 0 ? 0 : exchange(provider, src, len, out, cap);
    if (!n && provider >= 0) {
        shutdown(provider, SHUT_RDWR);
        close(provider);
        provider = -1;
    }
    pthread_mutex_unlock(&provider_lock);
    return n;
#else
    (void)src; (void)len; (void)out; (void)cap;
    return 0;
#endif
}
