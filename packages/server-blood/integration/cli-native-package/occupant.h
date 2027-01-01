// Asks a port who listens there, as web did before it named, stopped or
// replaced a server that no record of this profile knows.
typedef struct {
    char runtime[32];
    int pid;
} Occupant;

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif

static int probe_connect(const struct sockaddr *addr, socklen_t size) {
    int fd = socket(addr->sa_family, SOCK_STREAM, 0);
    struct timeval limit = {.tv_sec = 1, .tv_usec = 500000};
    if (fd < 0) return -1;
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
#ifdef SO_NOSIGPIPE
    int on = 1;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
#endif
    if (!connect(fd, addr, size)) return fd;
    close(fd);
    return -1;
}

static bool probe(int port, const char *host, Occupant *out) {
    char address[INET6_ADDRSTRLEN], request[256], answer[8192];
    struct sockaddr_storage to;
    socklen_t size;
    *out = (Occupant){0};
    dial_address(host ? host : "127.0.0.1", address);
    if (!socket_address(address, port, &to, &size)) return false;
    int fd = probe_connect((struct sockaddr *)&to, size);
    if (fd < 0) return false;
    const char *wrap = strchr(address, ':') ? "[" : "";
    int n = snprintf(request, sizeof request, "GET /api/system/info HTTP/1.1\r\nHost: %s%s%s:%d\r\n"
        "Accept: application/json\r\nConnection: close\r\n\r\n", wrap, address, *wrap ? "]" : "", port);
    size_t used = 0;
    long long until = oc_clock() + 1500;
    if (send(fd, request, (size_t)n, MSG_NOSIGNAL) == n) {
        ssize_t got;
        while (used < sizeof answer - 1 && oc_clock() < until && (got = read(fd, answer + used, sizeof answer - 1 - used)) > 0)
            used += (size_t)got;
    }
    close(fd);
    answer[used] = 0;
    const char *body = strstr(answer, "\r\n\r\n"), *pid;
    if (strncmp(answer, "HTTP/1.1 200", 12) || !body || !web_text(body, "runtime", out->runtime, sizeof out->runtime) ||
        !*out->runtime) return false;
    if ((pid = strstr(body, "\"pid\":"))) out->pid = atoi(pid + 6);
    return true;
}
