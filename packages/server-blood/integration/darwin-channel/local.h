#pragma once
// Private Unix channels between one supervisor and its direct children.
// Darwin has no SOCK_SEQPACKET for AF_UNIX, and a datagram pair carries
// neither peer credentials nor EOF. There a packet is one length-prefixed
// frame on a stream. A torn or oversized frame shuts the channel down, so
// the bytes after it can never be read as another packet.
// Include after _GNU_SOURCE. Callers serialize access to each descriptor.
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>

#define OC_UNUSED __attribute__((unused))
// The other end belongs to the supervisor itself, or to a child it paired
// with us. Only the second kind may ever change hands, and only once.
enum { OC_SUPERVISOR = 0, OC_SIBLING = 1 };

#if defined(__APPLE__) || defined(OC_PACKET_STREAM)
#define OC_PACKET SOCK_STREAM
#else
#define OC_PACKET SOCK_SEQPACKET
#endif

#ifdef __APPLE__
#include <libproc.h>
#ifndef TEMP_FAILURE_RETRY
#define TEMP_FAILURE_RETRY(expr) __extension__ ({ int oc_rc; \
    do { oc_rc = (expr); } while (oc_rc == -1 && errno == EINTR); oc_rc; })
#endif
#include <signal.h>
#include <sys/event.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/time.h>
#ifndef POLLRDHUP
// Darwin poll reports POLLHUP unasked. Use oc_local_lost to watch only EOF.
#define POLLRDHUP 0
#endif
#endif

#ifdef __APPLE__
// xnu honors MSG_DONTWAIT only for receive. A send into a full buffer would
// sleep until the peer reads, so the socket itself has to be nonblocking.
// Every reader here polls or passes MSG_DONTWAIT anyway. The mode belongs to
// the open file description, so use this only on an end that is ours alone.
static OC_UNUSED int oc_local_nowait(int fd) {
    int on = 1, mode = fcntl(fd, F_GETFL);
    if (mode < 0 || (!(mode & O_NONBLOCK) && fcntl(fd, F_SETFL, mode | O_NONBLOCK))) return 0;
    if (!setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on)) return 1;
    // Options are refused with EINVAL once both directions are shut down.
    if (errno == EINVAL) errno = EPIPE;
    return 0;
}
#endif

static OC_UNUSED ssize_t oc_local_send(int fd, const void *bytes, size_t size) {
#ifdef __APPLE__
    return oc_local_nowait(fd) ? send(fd, bytes, size, 0) : -1;
#else
    return send(fd, bytes, size, MSG_DONTWAIT | MSG_NOSIGNAL);
#endif
}

#ifdef __APPLE__
static void oc_local_tick(int sig) { (void)sig; }

static OC_UNUSED int64_t oc_local_clock(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) return -1;
    return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

// For a descriptor that a controller passed in and may still share. Its mode
// is not ours to change, and a free buffer proves nothing while somebody
// else can fill it. So send the whole record at once and let a timer
// interrupt the kernel. It gives up after 100 ms without progress, or after
// limit ms. The timer repeats: a tick that lands before the call sleeps
// costs one more tick, never the bound. Returns the bytes taken. After a
// short count the record is torn, so write nothing more to this descriptor.
// Only for a single-threaded process that ignores SIGPIPE and has no alarm.
static OC_UNUSED size_t oc_local_bounded(int fd, const void *bytes, size_t size, int limit) {
    enum { STALL = 100 };
    const struct itimerval every = {{0, STALL * 1000}, {0, STALL * 1000}}, off = {{0, 0}, {0, 0}};
    struct itimerval before;
    struct sigaction tick, action;
    sigset_t alarms, mask;
    size_t used = 0;
    memset(&tick, 0, sizeof tick);
    tick.sa_handler = oc_local_tick; // without SA_RESTART
    sigemptyset(&tick.sa_mask);
    sigemptyset(&alarms);
    sigaddset(&alarms, SIGALRM);
    if (getitimer(ITIMER_REAL, &before)) return 0;
    if (before.it_value.tv_sec || before.it_value.tv_usec) { errno = EBUSY; return 0; }
    if (sigaction(SIGALRM, &tick, &action)) return 0;
    int64_t start = oc_local_clock(), moved = start;
    if (start >= 0 && !setitimer(ITIMER_REAL, &every, NULL)) {
        if (!sigprocmask(SIG_UNBLOCK, &alarms, &mask)) {
            while (used < size) {
                ssize_t n = send(fd, (const char *)bytes + used, size - used, 0);
                int code = errno;
                int64_t now = oc_local_clock();
                if (n > 0) { used += n; moved = now; }
                else if (!n || (code != EINTR && code != EAGAIN)) break;
                else if (now - moved >= STALL) break;
                else if (code == EAGAIN) {
                    // The controller itself chose a nonblocking mode.
                    struct pollfd p = {fd, POLLOUT, 0};
                    poll(&p, 1, STALL);
                }
                if (now < start || now - start >= limit) break;
            }
            setitimer(ITIMER_REAL, &off, NULL);
            sigprocmask(SIG_SETMASK, &mask, NULL);
        } else setitimer(ITIMER_REAL, &off, NULL);
    }
    sigaction(SIGALRM, &action, NULL);
    return used;
}
#endif

// A process-lifetime identity of the open socket, never zero. It detects a
// descriptor number that was closed and reused.
static OC_UNUSED int oc_local_id(int fd, uint64_t *id) {
#ifdef __APPLE__
    // xnu numbers each Unix socket from one counter on its first fstat.
    struct stat s;
    if (fstat(fd, &s) || !S_ISSOCK(s.st_mode) || !s.st_ino) return 0;
    *id = s.st_ino;
    return 1;
#else
    socklen_t size = sizeof *id;
    return !getsockopt(fd, SOL_SOCKET, SO_COOKIE, id, &size);
#endif
}

// 1 after the other end closed or failed, even behind unread packets.
static OC_UNUSED int oc_local_lost(int fd) {
#ifdef __APPLE__
    int queue = kqueue();
    if (queue < 0) return 1;
    struct kevent change, event;
    const struct timespec now = {0, 0};
    EV_SET(&change, (uintptr_t)fd, EVFILT_READ, EV_ADD, 0, 0, NULL);
    int n = kevent(queue, &change, 1, &event, 1, &now);
    close(queue);
    return n < 0 || (n > 0 && (event.flags & (EV_EOF | EV_ERROR)));
#else
    struct pollfd p = {fd, POLLRDHUP, 0};
    return poll(&p, 1, 0) != 0;
#endif
}

// The PID on the other end of a pair that runs as this user, or 0. Linux
// returns the creator. Darwin returns the last process that used that end.
static OC_UNUSED pid_t oc_local_pid(int fd) {
#ifdef __APPLE__
    uid_t uid;
    gid_t gid;
    pid_t pid = 0;
    socklen_t size = sizeof pid;
    if (getpeereid(fd, &uid, &gid) || uid != geteuid() ||
        getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &size) || size != sizeof pid) return 0;
    return pid > 1 ? pid : 0;
#else
    struct ucred peer;
    socklen_t size = sizeof peer;
    if (getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &size) || size != sizeof peer ||
        peer.uid != geteuid()) return 0;
    return peer.pid > 1 ? peer.pid : 0;
#endif
}

#ifdef __APPLE__
// A live direct child of our own supervisor under the same user. The
// supervisor reaps it, so the start time also rules out PID reuse.
static OC_UNUSED uint64_t oc_local_sibling(pid_t pid) {
    struct proc_bsdinfo info;
    if (pid == getpid() ||
        proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof info) != (int)sizeof info ||
        info.pbi_ppid != (uint32_t)getppid() || info.pbi_uid != geteuid() ||
        info.pbi_ruid != getuid() || info.pbi_status == SZOMB) return 0;
    return info.pbi_start_tvsec * 1000000 + info.pbi_start_tvusec;
}
#endif

// Require a connected Unix socket of this kind that our supervisor created.
// On Darwin its peer PID moves to the paired child at the first use. Accept
// that move once, then require the same process for good.
static OC_UNUSED int oc_local_peer(int fd, int kind, int holder) {
    int type;
    socklen_t size = sizeof type;
    pid_t parent = getppid(), pid = oc_local_pid(fd);
    if (parent <= 1 || !pid || getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &size) || type != kind) return 0;
#ifdef __APPLE__
    struct sockaddr_un name;
    socklen_t length = sizeof name;
    static struct { pid_t pid; uint64_t born; } pins[64];
    if (fd < 0 || fd >= 64 || getpeername(fd, (struct sockaddr *)&name, &length) ||
        name.sun_family != AF_UNIX) return 0;
    if (pid == parent) return !pins[fd].pid;
    uint64_t born = holder == OC_SIBLING ? oc_local_sibling(pid) : 0;
    if (!born || (pins[fd].pid && (pins[fd].pid != pid || pins[fd].born != born))) return 0;
    pins[fd].pid = pid;
    pins[fd].born = born;
    return 1;
#else
    (void)holder;
    int domain;
    size = sizeof domain;
    return pid == parent && !getsockopt(fd, SOL_SOCKET, SO_DOMAIN, &domain, &size) && domain == AF_UNIX;
#endif
}

#if defined(__APPLE__) || defined(OC_PACKET_STREAM)
#define OC_PACKET_MAX 262144
#define OC_PACKET_FDS 2

static OC_UNUSED ssize_t oc_packet_torn(int fd) {
    shutdown(fd, SHUT_RDWR);
    errno = EPROTO;
    return -1;
}

// The supervisor is single-threaded, so no fork can run before CLOEXEC is
// set. The buffers hold several of the largest packets.
static OC_UNUSED int oc_packet_pair(int pair[2], int nonblock) {
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, pair)) return -1;
    int room = 2 * OC_PACKET_MAX, ok = 1;
    (void)nonblock; // Darwin pairs never block
    for (int i = 0; i < 2; i++) {
        ok = ok && !fcntl(pair[i], F_SETFD, FD_CLOEXEC) &&
            !setsockopt(pair[i], SOL_SOCKET, SO_SNDBUF, &room, sizeof room) &&
            !setsockopt(pair[i], SOL_SOCKET, SO_RCVBUF, &room, sizeof room) &&
#ifdef __APPLE__
            oc_local_nowait(pair[i]);
#else
            (!nonblock || !fcntl(pair[i], F_SETFL, O_NONBLOCK));
#endif
    }
    if (ok) return 0;
    close(pair[0]);
    close(pair[1]);
    return -1;
}

static OC_UNUSED int64_t oc_packet_clock(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) return -1;
    return (int64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

// Finish a frame that has begun, in at most 250 ms. The peer either holds
// the rest already or drains its buffer. It never waits for a decision.
static OC_UNUSED int oc_packet_wait(int fd, short events, int64_t start) {
    if (errno != EAGAIN && errno != EINTR) return 0;
    int64_t spent = oc_packet_clock() - start;
    struct pollfd p = {fd, events, 0};
    if (start < 0 || spent < 0 || spent >= 250) return 0;
    return poll(&p, 1, (int)(250 - spent)) >= 0 || errno == EINTR;
}

// 1 only when the kernel took the whole packet. With EAGAIN it took nothing.
// One writer per descriptor: a full buffer can split the copy of a frame.
static OC_UNUSED int oc_packet_send_fds(int fd, const void *bytes, size_t size, const int *fds, int count) {
    uint32_t length = (uint32_t)size;
    union { struct cmsghdr align; char data[CMSG_SPACE(OC_PACKET_FDS * sizeof(int))]; } control;
    struct iovec vec[] = {{&length, sizeof length}, {(void *)(uintptr_t)bytes, size}};
    struct msghdr msg = {.msg_iov = vec, .msg_iovlen = 2};
    if (!size || size > OC_PACKET_MAX || count < 0 || count > OC_PACKET_FDS) { errno = EMSGSIZE; return 0; }
    if (count) {
        memset(&control, 0, sizeof control);
        msg.msg_control = control.data;
        msg.msg_controllen = CMSG_SPACE(count * sizeof(int));
        struct cmsghdr *header = CMSG_FIRSTHDR(&msg);
        header->cmsg_level = SOL_SOCKET;
        header->cmsg_type = SCM_RIGHTS;
        header->cmsg_len = CMSG_LEN(count * sizeof(int));
        memcpy(CMSG_DATA(header), fds, count * sizeof(int));
    }
#ifdef __APPLE__
    ssize_t n = oc_local_nowait(fd) ? sendmsg(fd, &msg, 0) : -1;
#else
    ssize_t n = sendmsg(fd, &msg, MSG_DONTWAIT | MSG_NOSIGNAL);
#endif
    if (n < 0) return 0;
    int64_t start = oc_packet_clock();
    for (size_t used = n; used < sizeof length + size;) {
        ssize_t more = used < sizeof length ?
            oc_local_send(fd, (const char *)&length + used, sizeof length - used) :
            oc_local_send(fd, (const char *)bytes + (used - sizeof length), sizeof length + size - used);
        if (more > 0) used += more;
        else if (!more || !oc_packet_wait(fd, POLLOUT, start)) { oc_packet_torn(fd); return 0; }
    }
    return 1;
}

static OC_UNUSED int oc_packet_rest(int fd, char *out, size_t size, int64_t start) {
    for (size_t used = 0; used < size;) {
        ssize_t n = recv(fd, out + used, size - used, MSG_DONTWAIT);
        if (n > 0) used += n;
        else if (!n || !oc_packet_wait(fd, POLLIN, start)) return 0;
    }
    return 1;
}

// Size of the next packet, 0 at EOF, or -1 with errno. EAGAIN means none is
// waiting. As with MSG_TRUNC, a size above cap reports a packet that did not
// fit. It also ends the channel. Descriptors arrive with FD_CLOEXEC set.
static OC_UNUSED ssize_t oc_packet_recv_fds(int fd, void *out, size_t cap, int *fds, int *count) {
    uint32_t length = 0;
    union { struct cmsghdr align; char data[CMSG_SPACE(OC_PACKET_FDS * sizeof(int))]; } control;
    struct iovec vec = {&length, sizeof length};
    struct msghdr msg = {.msg_iov = &vec, .msg_iovlen = 1,
                         .msg_control = control.data, .msg_controllen = sizeof control.data};
    int64_t start = oc_packet_clock();
    int got[OC_PACKET_FDS], held = 0, bad = 0;
    if (count) *count = 0;
    ssize_t n = recvmsg(fd, &msg, MSG_DONTWAIT);
    if (n <= 0) return n;
    for (struct cmsghdr *h = CMSG_FIRSTHDR(&msg); h; h = CMSG_NXTHDR(&msg, h)) {
        if (h->cmsg_level != SOL_SOCKET || h->cmsg_type != SCM_RIGHTS || h->cmsg_len < CMSG_LEN(0)) { bad = 1; continue; }
        size_t many = (h->cmsg_len - CMSG_LEN(0)) / sizeof(int);
        for (size_t i = 0; i < many; i++) {
            int next;
            memcpy(&next, CMSG_DATA(h) + i * sizeof(int), sizeof next);
            if (held == OC_PACKET_FDS || fcntl(next, F_SETFD, FD_CLOEXEC)) { close(next); bad = 1; }
            else got[held++] = next;
        }
    }
    bad = bad || (msg.msg_flags & (MSG_TRUNC | MSG_CTRUNC)) || (held && !fds) ||
        !oc_packet_rest(fd, (char *)&length + n, sizeof length - n, start) ||
        !length || length > OC_PACKET_MAX ||
        (length <= cap && !oc_packet_rest(fd, out, length, start));
    if (bad || length > cap) {
        while (held) close(got[--held]);
        ssize_t failed = oc_packet_torn(fd);
        return bad ? failed : (ssize_t)length;
    }
    if (held) memcpy(fds, got, held * sizeof(int));
    if (count) *count = held;
    return length;
}

static OC_UNUSED int oc_packet_send(int fd, const void *bytes, size_t size) {
    return oc_packet_send_fds(fd, bytes, size, NULL, 0);
}

static OC_UNUSED ssize_t oc_packet_recv(int fd, void *out, size_t cap) {
    return oc_packet_recv_fds(fd, out, cap, NULL, NULL);
}
#else
static OC_UNUSED int oc_packet_pair(int pair[2], int nonblock) {
    return socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC | (nonblock ? SOCK_NONBLOCK : 0), 0, pair);
}

static OC_UNUSED int oc_packet_send(int fd, const void *bytes, size_t size) {
    return oc_local_send(fd, bytes, size) == (ssize_t)size;
}

static OC_UNUSED ssize_t oc_packet_recv(int fd, void *out, size_t cap) {
    return recv(fd, out, cap, MSG_TRUNC | MSG_DONTWAIT);
}
#endif
