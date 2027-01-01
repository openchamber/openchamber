#include <winsock2.h>
#include <ws2tcpip.h>
#include <mstcpip.h>
#include <windows.h>
#include <limits.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

uint64_t ocpreview_pid(void) { return GetCurrentProcessId(); }

// Listeners without their arguments would offer other OpenCode and OpenChamber
// servers as previews. Windows has no fixed tool that prints both, so refuse.
int64_t ocpreview_capture(int32_t kind, const char *ids, uint64_t len, char *out, uint64_t cap) {
    (void)kind; (void)ids; (void)len; (void)out; (void)cap;
    return -1;
}

static BOOL CALLBACK start(PINIT_ONCE once, PVOID arg, PVOID *context) {
    (void)once; (void)arg; (void)context;
    WSADATA data;
    return !WSAStartup(MAKEWORD(2, 2), &data);
}

// No hostname, resolver, proxy or caller-supplied address. Children never
// inherit the socket. The API carries 32-bit descriptors, so refuse others.
int32_t ocpreview_dial(uint16_t port, int32_t v6) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    if (!InitOnceExecuteOnce(&once, start, NULL, NULL)) return -1;
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(port),
        .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    struct sockaddr_in6 b = {.sin6_family = AF_INET6, .sin6_port = htons(port),
        .sin6_addr = IN6ADDR_LOOPBACK_INIT};
    SOCKET fd = WSASocketW(v6 ? AF_INET6 : AF_INET, SOCK_STREAM, IPPROTO_TCP, NULL, 0,
        WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT);
    if (fd == INVALID_SOCKET) return -1;
    u_long on = 1;
    int no_delay = 1;
    if (fd > INT32_MAX || ioctlsocket(fd, FIONBIO, &on)) { closesocket(fd); return -1; }
    // Windows retries a refused loopback connect for about 2 seconds, which is
    // the whole icon deadline, before ::1 is tried. Failure here only costs time.
    TCP_INITIAL_RTO_PARAMETERS rto = {.Rtt = TCP_INITIAL_RTO_NO_SYN_RETRANSMISSIONS,
        .MaxSynRetransmissions = TCP_INITIAL_RTO_NO_SYN_RETRANSMISSIONS};
    DWORD bytes = 0;
    WSAIoctl(fd, SIO_TCP_INITIAL_RTO, &rto, sizeof rto, NULL, 0, &bytes, NULL, NULL);
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, (const char *)&no_delay, sizeof no_delay);
    if (!connect(fd, v6 ? (struct sockaddr *)&b : (struct sockaddr *)&a, v6 ? sizeof b : sizeof a)
        || WSAGetLastError() == WSAEWOULDBLOCK) return (int32_t)fd;
    closesocket(fd);
    return -1;
}

// select reports a refused connection in the except set on every Windows 10.
// Older WSAPoll never reported it.
int32_t ocpreview_ready(int32_t fd) {
    if (fd < 0) return -1;
    fd_set ready, failed;
    FD_ZERO(&ready);
    FD_ZERO(&failed);
    FD_SET((SOCKET)fd, &ready);
    FD_SET((SOCKET)fd, &failed);
    struct timeval now = {0, 0};
    int rc = select(0, NULL, &ready, &failed, &now);
    if (rc <= 0) return rc ? -1 : 0;
    int error = 0, len = sizeof error;
    if (FD_ISSET((SOCKET)fd, &failed)) return -1;
    return getsockopt((SOCKET)fd, SOL_SOCKET, SO_ERROR, (char *)&error, &len) || error ? -1 : 1;
}

static int64_t progress(int n) {
    if (n < 0 && (WSAGetLastError() == WSAEWOULDBLOCK || WSAGetLastError() == WSAEINTR)) return 0;
    return n <= 0 ? -1 : n;
}
int64_t ocpreview_send(int32_t fd, const void *buf, uint64_t len) {
    return progress(send((SOCKET)fd, buf, len > INT_MAX ? INT_MAX : (int)len, 0));
}
int64_t ocpreview_recv(int32_t fd, void *buf, uint64_t len) {
    return progress(recv((SOCKET)fd, buf, len > INT_MAX ? INT_MAX : (int)len, 0));
}
void ocpreview_close(int32_t fd) { if (fd >= 0) closesocket((SOCKET)fd); }

// A machine\x27s dev server is offered to this computer only: no address argument.
int32_t ocpreview_listen(void) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    if (!InitOnceExecuteOnce(&once, start, NULL, NULL)) return -1;
    SOCKET fd = WSASocketW(AF_INET, SOCK_STREAM, IPPROTO_TCP, NULL, 0,
        WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT);
    if (fd == INVALID_SOCKET || fd > INT32_MAX) { if (fd != INVALID_SOCKET) closesocket(fd); return -1; }
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = 0,
        .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    u_long on = 1;
    int no_delay = 1;
    if (bind(fd, (struct sockaddr *)&a, sizeof a) || listen(fd, 128) ||
        ioctlsocket(fd, FIONBIO, &on)) { closesocket(fd); return -1; }
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, (const char *)&no_delay, sizeof no_delay);
    return (int32_t)fd;
}

int32_t ocpreview_port(int32_t fd) {
    if (fd < 0) return -1;
    struct sockaddr_in a = {0};
    int len = sizeof a;
    if (getsockname((SOCKET)fd, (struct sockaddr *)&a, &len) || a.sin_family != AF_INET) return -1;
    return ntohs(a.sin_port);
}

static int prepared(SOCKET fd) {
    u_long on = 1;
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, (const char *)&one, sizeof one);
    SetHandleInformation((HANDLE)fd, HANDLE_FLAG_INHERIT, 0);
    return !ioctlsocket(fd, FIONBIO, &on);
}

int32_t ocpreview_accept(int32_t listener) {
    if (listener < 0) return -1;
    SOCKET fd;
    do fd = accept((SOCKET)listener, NULL, NULL); while (fd == INVALID_SOCKET && WSAGetLastError() == WSAEINTR);
    if (fd == INVALID_SOCKET || fd > INT32_MAX || !prepared(fd)) {
        if (fd != INVALID_SOCKET) closesocket(fd);
        return -1;
    }
    return (int32_t)fd;
}

// Two connected ends in one value, or -1. Winsock has no socketpair; a loopback
// TCP pair has the same readiness, shutdown and byte-stream behavior here.
int64_t ocpreview_pair(void) {
    static INIT_ONCE once = INIT_ONCE_STATIC_INIT;
    if (!InitOnceExecuteOnce(&once, start, NULL, NULL)) return -1;
    SOCKET listener = WSASocketW(AF_INET, SOCK_STREAM, IPPROTO_TCP, NULL, 0,
        WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT);
    if (listener == INVALID_SOCKET) return -1;
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = 0,
        .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    int len = sizeof a;
    SOCKET client = INVALID_SOCKET, server = INVALID_SOCKET;
    int ok = 0;
    if (bind(listener, (struct sockaddr *)&a, sizeof a) || listen(listener, 1) ||
        getsockname(listener, (struct sockaddr *)&a, &len)) goto done;
    client = WSASocketW(AF_INET, SOCK_STREAM, IPPROTO_TCP, NULL, 0,
        WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT);
    if (client == INVALID_SOCKET) goto done;
    if (connect(client, (struct sockaddr *)&a, sizeof a)) goto done;
    server = accept(listener, NULL, NULL);
    if (server == INVALID_SOCKET || client > INT32_MAX || server > INT32_MAX ||
        !prepared(client) || !prepared(server)) goto done;
    ok = 1;
done:
    closesocket(listener);
    if (!ok) {
        if (client != INVALID_SOCKET) closesocket(client);
        if (server != INVALID_SOCKET) closesocket(server);
        return -1;
    }
    return ((int64_t)(int32_t)client << 32) | (uint32_t)(int32_t)server;
}

void ocpreview_finish(int32_t fd) { if (fd >= 0) shutdown((SOCKET)fd, SD_SEND); }

// 1 only for a TCP peer on this computer.
int32_t ocpreview_near(int32_t fd) {
    if (fd < 0) return 0;
    struct sockaddr_storage peer = {0};
    int len = sizeof peer;
    if (getpeername((SOCKET)fd, (struct sockaddr *)&peer, &len)) return 0;
    if (peer.ss_family == AF_INET)
        return ntohl(((struct sockaddr_in *)&peer)->sin_addr.s_addr) >> 24 == 127;
    if (peer.ss_family != AF_INET6) return 0;
    const unsigned char *b = ((struct sockaddr_in6 *)&peer)->sin6_addr.s6_addr;
    int i;
    for (i = 0; i < 15; ++i) if (b[i]) break;
    if (i == 15 && b[15] == 1) return 1;
    for (i = 0; i < 10; ++i) if (b[i]) return 0;
    return b[10] == 0xff && b[11] == 0xff && b[12] == 127;
}

// Rows of {int32 fd, uint16 events, uint16 revents}. A negative descriptor is
// skipped, as poll(2) does.
int32_t ocpreview_poll(void *rows, uint64_t len, int32_t ms) {
    if (len % 8) return -1;
    size_t n = (size_t)(len / 8);
    WSAPOLLFD *fds = n ? (WSAPOLLFD *)malloc(n * sizeof *fds) : NULL;
    if (n && !fds) return -1;
    unsigned char *p = (unsigned char *)rows;
    for (size_t i = 0; i < n; ++i) {
        uint32_t fd;
        uint16_t ev;
        memcpy(&fd, p + i * 8, 4);
        memcpy(&ev, p + i * 8 + 4, 2);
        fds[i].fd = fd == 0xffffffffu ? INVALID_SOCKET : (SOCKET)fd;
        SHORT e = 0;
        if (ev & 1) e |= POLLRDNORM;
        if (ev & 4) e |= POLLWRNORM;
        fds[i].events = e;
        fds[i].revents = 0;
    }
    int rc = n ? WSAPoll(fds, (ULONG)n, ms) : (ms > 0 ? (Sleep((DWORD)ms), 0) : 0);
    if (fds) {
        for (size_t i = 0; i < n; ++i) {
            uint16_t rev = 0;
            SHORT r = fds[i].revents;
            if (r & (POLLRDNORM | POLLIN)) rev |= 1;
            if (r & (POLLWRNORM | POLLOUT)) rev |= 4;
            if (r & POLLERR) rev |= 8;
            if (r & POLLHUP) rev |= 16;
            if (r & POLLNVAL) rev |= 32;
            memcpy(p + i * 8 + 6, &rev, 2);
        }
        free(fds);
    }
    if (rc == SOCKET_ERROR) return WSAGetLastError() == WSAEINTR ? 0 : -1;
    return rc;
}
