#define _GNU_SOURCE
#include "local.h"
#include <stddef.h>

uint64_t oc_wire_clock(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) return 0;
    return (uint64_t)now.tv_sec * 1000000000 + now.tv_nsec;
}

int32_t oc_wire_stat(const char *path, size_t size, uint64_t *out, size_t n) {
    struct stat s;
    if (n != 2 || !size || path[size-1] || memchr(path, 0, size-1) || stat(path, &s)) return 0;
    out[0] = s.st_dev;
    out[1] = s.st_ino;
    return 1;
}

// fd 3 carries membership packets. fd 4 is a pipe whose records fit PIPE_BUF.
int32_t oc_wire_write(int32_t fd, const uint8_t *bytes, size_t size) {
    if (fd == 3) return oc_packet_send(fd, bytes, size);
    return write(fd, bytes, size) == (ssize_t)size;
}

int32_t oc_wire_read(uint8_t *bytes, size_t size) {
    ssize_t n = oc_packet_recv(3, bytes, size);
    if (n > (ssize_t)size) return -1;
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return -2;
    return (int32_t)n;
}

void oc_wire_close(void) { close(3); }

static uint64_t launch[3];
void oc_wire_load(uint64_t *out, size_t n) { if (n == 3) memcpy(out, launch, sizeof(launch)); }
void oc_wire_store(const uint64_t *in, size_t n) { if (n == 3) memcpy(launch, in, sizeof(launch)); }

// The peer of a socketpair has no name. Linux reports only the family,
// Darwin a fixed size with an empty path.
static int unnamed(const struct sockaddr_un *peer, socklen_t size) {
#ifdef __APPLE__
    return size > offsetof(struct sockaddr_un, sun_path) && !peer->sun_path[0];
#else
    (void)peer;
    return size == sizeof(sa_family_t);
#endif
}

// stream.blood matches the Linux numbers of the two errors that mean retry.
static int32_t failure(void) {
    return errno == EINTR ? -4 : errno == EAGAIN ? -11 : errno == 4 || errno == 11 ? -EIO : -errno;
}

int32_t oc_wire_endpoint(int32_t fd) {
    struct sockaddr_un peer;
    socklen_t size = sizeof(peer);
    int type = 0;
    socklen_t length = sizeof(type);
    return fd >= 3 && !fcntl(fd, F_SETFD, FD_CLOEXEC) &&
        !getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &length) && type == SOCK_STREAM &&
        !getpeername(fd, (struct sockaddr *)&peer, &size) &&
        peer.sun_family == AF_UNIX && unnamed(&peer, size);
}

int32_t oc_wire_recv(int32_t fd, uint8_t *bytes, size_t size) {
    ssize_t n = recv(fd, bytes, size, MSG_DONTWAIT);
    return n < 0 ? failure() : (int32_t)n;
}

int32_t oc_wire_send(int32_t fd, const uint8_t *bytes, size_t size) {
    ssize_t n = oc_local_send(fd, bytes, size);
    return n < 0 ? failure() : (int32_t)n;
}

void oc_wire_abort(int32_t fd) { shutdown(fd, SHUT_RDWR); }
void oc_wire_shut(int32_t fd) { close(fd); }
