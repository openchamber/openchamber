#include <winsock2.h>
#include <ws2tcpip.h>
#include <mstcpip.h>
#include <windows.h>
#include <limits.h>
#include <stdint.h>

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
