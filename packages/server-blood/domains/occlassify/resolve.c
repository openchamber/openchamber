#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <netdb.h>
#include <pthread.h>
#include <signal.h>
#endif
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// getaddrinfo cannot be interrupted, so it runs on its own thread and the caller
// walks away at its deadline. Whoever comes second, the finished thread or the
// caller that left, frees the job.
enum { MAX_LOOKUPS = 8, MAX_HOST = 253, MAX_TEXT = 4096 };
enum { PENDING, DONE, LEFT };

struct job {
    atomic_int state;
    uint64_t size;
    char host[MAX_HOST + 1], text[MAX_TEXT];
};

static atomic_int running;

static int listed(const char *text, uint64_t size, const char *line, size_t n) {
    for (uint64_t at = 0; at < size;) {
        const char *end = memchr(text + at, '\n', size - at);
        uint64_t len = (uint64_t)(end - (text + at));
        if (len == n && !memcmp(text + at, line, n)) return 1;
        at += len + 1;
    }
    return 0;
}

// One canonical address per line, in resolver order without duplicates.
static uint64_t lookup(const char *host, char *text) {
    struct addrinfo hints = {.ai_family = AF_UNSPEC, .ai_socktype = SOCK_STREAM}, *list = NULL;
    if (getaddrinfo(host, NULL, &hints, &list) || !list) return 0;
    uint64_t size = 0;
    for (struct addrinfo *a = list; a; a = a->ai_next) {
        char line[INET6_ADDRSTRLEN];
        const void *raw = NULL;
        if (a->ai_family == AF_INET) raw = &((struct sockaddr_in *)a->ai_addr)->sin_addr;
        if (a->ai_family == AF_INET6) raw = &((struct sockaddr_in6 *)a->ai_addr)->sin6_addr;
        if (!raw || !inet_ntop(a->ai_family, raw, line, sizeof line)) continue;
        size_t n = strlen(line);
        if (size + n + 1 > MAX_TEXT) break;
        if (listed(text, size, line, n)) continue;
        memcpy(text + size, line, n);
        text[size + n] = '\n';
        size += n + 1;
    }
    freeaddrinfo(list);
    return size;
}

// 0 for a socket that is closed, not connected or of another family.
int64_t occlassify_peer(int32_t socket, char *out, uint64_t cap) {
    struct sockaddr_storage from = {0};
#ifdef _WIN32
    int size = sizeof from;
#else
    socklen_t size = sizeof from;
#endif
    if (getpeername(socket, (struct sockaddr *)&from, &size)) return 0;
    const void *raw = NULL;
    int family = from.ss_family;
    if (family == AF_INET) raw = &((struct sockaddr_in *)&from)->sin_addr;
    if (family == AF_INET6) {
        struct in6_addr *wide = &((struct sockaddr_in6 *)&from)->sin6_addr;
        raw = wide;
        if (IN6_IS_ADDR_V4MAPPED(wide)) { family = AF_INET; raw = (const char *)wide + 12; }
    }
    if (!raw || !inet_ntop(family, raw, out, cap)) return 0;
    return (int64_t)strlen(out);
}

static void finish(struct job *j) {
    atomic_fetch_sub(&running, 1);
    if (atomic_exchange(&j->state, DONE) == LEFT) free(j);
}

#ifdef _WIN32
static DWORD WINAPI work(void *arg) {
    struct job *j = arg;
    // Counted per process. The server may not have opened a socket yet.
    WSADATA data;
    if (!WSAStartup(MAKEWORD(2, 2), &data)) {
        j->size = lookup(j->host, j->text);
        WSACleanup();
    }
    finish(j);
    return 0;
}

static int spawn(struct job *j) {
    HANDLE thread = CreateThread(NULL, 0, work, j, 0, NULL);
    if (!thread) return 0;
    CloseHandle(thread);
    return 1;
}
#else
static void *work(void *arg) {
    struct job *j = arg;
    j->size = lookup(j->host, j->text);
    finish(j);
    return NULL;
}

static int spawn(struct job *j) {
    // The server takes its signals on its own threads.
    sigset_t all, before;
    sigfillset(&all);
    pthread_attr_t detached;
    pthread_attr_init(&detached);
    pthread_attr_setdetachstate(&detached, PTHREAD_CREATE_DETACHED);
    pthread_sigmask(SIG_BLOCK, &all, &before);
    pthread_t thread;
    int failed = pthread_create(&thread, &detached, work, j);
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    pthread_attr_destroy(&detached);
    return !failed;
}
#endif

// NULL without memory, or with MAX_LOOKUPS threads still stuck in the resolver.
struct job *occlassify_resolve_start(const char *host, uint64_t length) {
    if (!length || length > MAX_HOST) return NULL;
    struct job *j = atomic_fetch_add(&running, 1) < MAX_LOOKUPS ? calloc(1, sizeof *j) : NULL;
    if (j) {
        memcpy(j->host, host, length);
        if (spawn(j)) return j;
        free(j);
    }
    atomic_fetch_sub(&running, 1);
    return NULL;
}

// -1 while the lookup runs. Otherwise the size of the text in out, 0 without an
// address, and the job is gone.
int64_t occlassify_resolve_take(struct job *j, char *out, uint64_t capacity) {
    if (atomic_load(&j->state) != DONE) return -1;
    int64_t size = j->size <= capacity ? (int64_t)j->size : 0;
    memcpy(out, j->text, (size_t)size);
    free(j);
    return size;
}

void occlassify_resolve_leave(struct job *j) {
    if (atomic_exchange(&j->state, LEFT) == DONE) free(j);
}
