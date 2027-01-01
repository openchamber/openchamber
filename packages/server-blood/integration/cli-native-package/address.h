// The address people give with --host or OPENCHAMBER_HOST, read as in web's
// cli-network.ts and bind-host.ts. The server resolves it again and decides.
#include <netdb.h>
#include <netinet/in.h>
#include <sys/socket.h>

enum { host_bytes = 256 };

static void bare_host(const char *host, char out[host_bytes]) {
    size_t n = strlen(host);
    bool wrapped = n > 2 && *host == '[' && host[n-1] == ']';
    snprintf(out, host_bytes, "%.*s", (int)(wrapped ? n - 2 : n), host + wrapped);
}

static bool loopback_host(const char *host) {
    char name[host_bytes];
    struct in_addr v4;
    struct in6_addr v6;
    bare_host(host, name);
    if (!strcasecmp(name, "localhost")) return true;
    const char *dotted = !strncasecmp(name, "::ffff:", 7) && strchr(name, '.') ? name + 7 : name;
    if (inet_pton(AF_INET, dotted, &v4) == 1) return ntohl(v4.s_addr) >> 24 == 127;
    return inet_pton(AF_INET6, name, &v6) == 1 && IN6_IS_ADDR_LOOPBACK(&v6);
}

static const char *accepted_risk(void) {
    const char *value = getenv("OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN");
    return value && !strcmp(value, "true") ? value : NULL;
}

// The first address of the system, as Node listens: localhost can be ::1.
static bool socket_address(const char *host, int port, struct sockaddr_storage *out, socklen_t *size) {
    char name[host_bytes], service[16];
    bare_host(host, name);
    snprintf(service, sizeof service, "%d", port);
    struct addrinfo hints = {.ai_socktype = SOCK_STREAM}, *list = NULL;
    if (getaddrinfo(name, service, &hints, &list) || !list) return false;
    memcpy(out, list->ai_addr, list->ai_addrlen);
    *size = list->ai_addrlen;
    freeaddrinfo(list);
    return true;
}

// Where programs of this computer reach a server that listens on `host`.
static void dial_address(const char *host, char out[INET6_ADDRSTRLEN]) {
    struct sockaddr_storage addr;
    socklen_t size;
    strcpy(out, "127.0.0.1");
    if (!socket_address(host, 0, &addr, &size)) return;
    if (addr.ss_family == AF_INET) {
        struct in_addr *ip = &((struct sockaddr_in *)&addr)->sin_addr;
        if (ip->s_addr != htonl(INADDR_ANY)) inet_ntop(AF_INET, ip, out, INET6_ADDRSTRLEN);
    } else {
        struct in6_addr *ip = &((struct sockaddr_in6 *)&addr)->sin6_addr;
        if (!IN6_IS_ADDR_UNSPECIFIED(ip)) inet_ntop(AF_INET6, ip, out, INET6_ADDRSTRLEN);
    }
}

// The port if it can be listened on, a free one for 0, and 0 when it cannot.
static int available_port(const char *host, int port) {
    struct sockaddr_storage addr;
    socklen_t size;
    if (!socket_address(host, port, &addr, &size)) return 0;
    int fd = socket(addr.ss_family, SOCK_STREAM, 0), on = 1, off = 0;
    if (fd < 0) return 0;
    if (addr.ss_family == AF_INET6 && IN6_IS_ADDR_UNSPECIFIED(&((struct sockaddr_in6 *)&addr)->sin6_addr))
        setsockopt(fd, IPPROTO_IPV6, IPV6_V6ONLY, &off, sizeof off);
    bool ok = !setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on) && !bind(fd, (struct sockaddr *)&addr, size) &&
        !listen(fd, 1) && !getsockname(fd, (struct sockaddr *)&addr, &size);
    close(fd);
    if (!ok) return 0;
    return ntohs(addr.ss_family == AF_INET ? ((struct sockaddr_in *)&addr)->sin_port : ((struct sockaddr_in6 *)&addr)->sin6_port);
}

// Web looks for the default port on every address of the computer first.
static bool default_port_free(const char *host, int port) {
    int fd = socket(AF_INET6, SOCK_STREAM, 0);
    if (fd >= 0) close(fd);
    return available_port(fd >= 0 ? "::" : "0.0.0.0", port) && available_port(host, port);
}
