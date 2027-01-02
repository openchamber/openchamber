#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <netinet/tcp.h>

#if defined(__APPLE__) && !defined(MSG_NOSIGNAL)
#define MSG_NOSIGNAL 0
#endif

static int64_t millis(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

uint64_t ocpreview_pid(void) { return getpid(); }

// Only fixed system tools. Never consult a project's PATH or spawn a shell.
int64_t ocpreview_capture(int32_t kind, const char *ids, uint64_t len, char *out, uint64_t cap) {
    char arg[32768];
    if (len >= sizeof arg || (kind && !len)) return -1;
    for (size_t i = 0; i < len; ++i)
        if ((ids[i] < '0' || ids[i] > '9') && ids[i] != ',') return -1;
    if (len) memcpy(arg, ids, len);
    arg[len] = 0;
    char *listeners[] = {"lsof", "-iTCP", "-sTCP:LISTEN", "-P", "-n", "-F", "pcn", NULL};
    char *folders[] = {"lsof", "-a", "-d", "cwd", "-p", arg, "-F", "pn", NULL};
    char *commands[] = {"ps", "-ww", "-p", arg, "-o", "pid=,args=", NULL};
    char *env[] = {"PATH=/usr/bin:/bin:/usr/sbin", "LC_ALL=C", NULL};
#ifdef __APPLE__
    const char *lsof = "/usr/sbin/lsof";
#else
    const char *lsof = "/usr/bin/lsof";
#endif
    int p[2];
#ifdef __APPLE__
    if (pipe(p)) return -1;
    fcntl(p[0], F_SETFD, FD_CLOEXEC);
    fcntl(p[1], F_SETFD, FD_CLOEXEC);
#else
    if (pipe2(p, O_CLOEXEC)) return -1;
#endif
    posix_spawn_file_actions_t actions;
    pid_t child;
    int status = posix_spawn_file_actions_init(&actions);
    if (!status) {
        status = posix_spawn_file_actions_adddup2(&actions, p[1], STDOUT_FILENO)
            || posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, "/dev/null", O_RDONLY, 0)
            || posix_spawn_file_actions_addopen(&actions, STDERR_FILENO, "/dev/null", O_WRONLY, 0)
            || posix_spawn(&child, kind == 2 ? "/bin/ps" : lsof, &actions, NULL,
                kind == 2 ? commands : kind ? folders : listeners, env);
        posix_spawn_file_actions_destroy(&actions);
    }
    close(p[1]);
    if (status) { close(p[0]); return -1; }
    int64_t deadline = millis() + 2500;
    size_t used = 0;
    int complete = 0;
    while (used < cap) {
        struct pollfd fd = {p[0], POLLIN, 0};
        int64_t left = deadline - millis();
        if (left <= 0) break;
        int ready = poll(&fd, 1, (int)left);
        if (ready < 0 && errno == EINTR) continue;
        if (ready <= 0) break;
        ssize_t n = read(p[0], out + used, cap - used);
        if (n <= 0) { complete = n == 0; break; }
        used += n;
    }
    close(p[0]);
    for (;;) {
        pid_t rc = waitpid(child, &status, WNOHANG);
        if (rc == child) return complete && (used || status == 0) ? (int64_t)used : -1;
        if (rc < 0 && errno != EINTR) return -1;
        if (!complete || millis() >= deadline) break;
        poll(NULL, 0, 1);
    }
    kill(child, SIGKILL);
    while (waitpid(child, &status, 0) < 0 && errno == EINTR) {}
    return -1;
}

// No hostname, resolver, environment proxy or caller-supplied address.
int32_t ocpreview_dial(uint16_t port, int32_t v6) {
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(port),
        .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    struct sockaddr_in6 b = {.sin6_family = AF_INET6, .sin6_port = htons(port),
        .sin6_addr = IN6ADDR_LOOPBACK_INIT};
#ifdef __APPLE__
    int fd = socket(v6 ? AF_INET6 : AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    int one = 1;
    if (fcntl(fd, F_SETFD, FD_CLOEXEC) || fcntl(fd, F_SETFL, O_NONBLOCK) ||
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one)) { close(fd); return -1; }
#else
    int fd = socket(v6 ? AF_INET6 : AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
#endif
    int no_delay = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &no_delay, sizeof no_delay);
    if (!connect(fd, v6 ? (struct sockaddr *)&b : (struct sockaddr *)&a, v6 ? sizeof b : sizeof a)
        || errno == EINPROGRESS) return fd;
    close(fd);
    return -1;
}

int32_t ocpreview_ready(int32_t fd) {
    struct pollfd p = {fd, POLLOUT, 0};
    int rc;
    do rc = poll(&p, 1, 0); while (rc < 0 && errno == EINTR);
    if (rc <= 0) return rc;
    int error = 0;
    socklen_t len = sizeof error;
    return getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &len) || error ? -1 : 1;
}

static int64_t progress(ssize_t n) {
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return 0;
    return n <= 0 ? -1 : n;
}
int64_t ocpreview_send(int32_t fd, const void *buf, uint64_t len) {
    return progress(send(fd, buf, len, MSG_NOSIGNAL));
}
int64_t ocpreview_recv(int32_t fd, void *buf, uint64_t len) {
    return progress(recv(fd, buf, len, 0));
}
void ocpreview_close(int32_t fd) { if (fd >= 0) close(fd); }

// A machine's dev server is offered to this computer only: no address argument.
int32_t ocpreview_listen(void) {
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    if (fcntl(fd, F_SETFD, FD_CLOEXEC) || fcntl(fd, F_SETFL, O_NONBLOCK) ||
        bind(fd, (struct sockaddr *)&a, sizeof a) || listen(fd, 128)) { close(fd); return -1; }
    return fd;
}

int32_t ocpreview_port(int32_t fd) {
    struct sockaddr_in a = {0};
    socklen_t len = sizeof a;
    return getsockname(fd, (struct sockaddr *)&a, &len) || a.sin_family != AF_INET ? -1 : ntohs(a.sin_port);
}

static int prepared(int fd) {
    int one = 1;
#ifdef __APPLE__
    if (setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one)) return 0;
#endif
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
    return !fcntl(fd, F_SETFD, FD_CLOEXEC) && !fcntl(fd, F_SETFL, O_NONBLOCK);
}

int32_t ocpreview_accept(int32_t listener) {
    int fd;
    do fd = accept(listener, NULL, NULL); while (fd < 0 && errno == EINTR);
    if (fd >= 0 && !prepared(fd)) { close(fd); return -1; }
    return fd;
}

// Two connected ends in one value, or -1.
int64_t ocpreview_pair(void) {
    int fd[2];
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, fd)) return -1;
    if (!prepared(fd[0]) || !prepared(fd[1])) { close(fd[0]); close(fd[1]); return -1; }
    return ((int64_t)fd[0] << 32) | (uint32_t)fd[1];
}

void ocpreview_finish(int32_t fd) { if (fd >= 0) shutdown(fd, SHUT_WR); }

// 1 only for a TCP peer on this computer.
int32_t ocpreview_near(int32_t fd) {
    struct sockaddr_storage peer = {0};
    socklen_t len = sizeof peer;
    if (getpeername(fd, (struct sockaddr *)&peer, &len)) return 0;
    if (peer.ss_family == AF_INET)
        return ntohl(((struct sockaddr_in *)&peer)->sin_addr.s_addr) >> 24 == 127;
    if (peer.ss_family != AF_INET6) return 0;
    const struct in6_addr *a = &((struct sockaddr_in6 *)&peer)->sin6_addr;
    return IN6_IS_ADDR_LOOPBACK(a) || (IN6_IS_ADDR_V4MAPPED(a) && a->s6_addr[12] == 127);
}

// Rows of struct pollfd. A negative descriptor is skipped by poll itself.
int32_t ocpreview_poll(void *rows, uint64_t len, int32_t ms) {
    int rc = poll(rows, len / sizeof(struct pollfd), ms);
    return rc < 0 && errno != EINTR ? -1 : rc < 0 ? 0 : rc;
}

// The last good looks at a folder, each for a second. `keep` records one, otherwise the answer says whether it
// still counts. Windows has its own in ocdirlock.
int32_t ocpreview_look(const uint8_t *key, uint64_t length, int32_t keep) {
    enum { LOOKS = 8, LOOK_KEY = 8192 };
    static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
    static struct { uint64_t until, length; uint8_t key[LOOK_KEY]; } looks[LOOKS];
    static unsigned next;
    struct timespec at;
    if (!length || length > LOOK_KEY || clock_gettime(CLOCK_MONOTONIC, &at)) return 0;
    uint64_t now = (uint64_t)at.tv_sec * 1000 + (uint64_t)at.tv_nsec / 1000000;
    int32_t good = 0;
    pthread_mutex_lock(&lock);
    unsigned i = 0;
    while (i < LOOKS && (looks[i].length != length || memcmp(looks[i].key, key, (size_t)length))) i++;
    if (keep) {
        if (i == LOOKS) {
            i = next++ % LOOKS;
            looks[i].length = length;
            memcpy(looks[i].key, key, (size_t)length);
        }
        looks[i].until = now + 1000;
    } else good = i < LOOKS && now < looks[i].until;
    pthread_mutex_unlock(&lock);
    return good;
}
