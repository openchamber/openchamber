// One private socketpair from the installation owner. No path, package
// manager executable or restart command crosses the HTTP boundary.
#if defined(__linux__) || defined(__APPLE__)
#include <fcntl.h>
#include <errno.h>
#include <poll.h>
#include <pthread.h>
#include <sys/socket.h>
#include <unistd.h>
#ifdef __APPLE__
#include <darwin-channel/local.h>
#include <darwin-process/process.h>
#endif

static int update_fd = -1;
static pthread_mutex_t update_gate = PTHREAD_MUTEX_INITIALIZER;

static int update_reply(int fd) {
    struct pollfd p = {fd, POLLIN, 0};
    char ch;
    int ready;
    do ready = poll(&p, 1, 2000); while (ready < 0 && errno == EINTR);
    if (ready != 1 || recv(fd, &ch, 1, MSG_DONTWAIT) != 1) return -1;
    return ch - '0';
}

#ifdef __APPLE__
// The peer PID follows whoever last used the other end, so check it again
// before every request. It must stay the process that started this server.
static int update_peer(void) { return oc_local_peer(3, SOCK_STREAM, OC_SUPERVISOR); }
// The owner started us under an alarm. Replace it with a watch on the owner.
static int update_bound(void) { return oc_parent_guard(); }
static ssize_t update_send(const void *bytes, size_t size) { return oc_local_send(update_fd, bytes, size); }
#endif

int32_t oclaunch_update_attach(void) {
#ifdef __APPLE__
    if (!update_peer() || fcntl(3, F_SETFD, FD_CLOEXEC) || !update_bound()) return 0;
#else
    struct ucred peer;
    socklen_t len = sizeof(peer);
    if (getsockopt(3, SOL_SOCKET, SO_PEERCRED, &peer, &len) ||
        peer.pid != getppid() || peer.uid != geteuid() || fcntl(3, F_SETFD, FD_CLOEXEC)) return 0;
#endif
    int mode = update_reply(3);
    if (mode == 1 || mode == 2 || mode == 4) update_fd = 3;
    return mode;
}

// Only the npm owner resolves registry tags. Consume the entire framed
// response under the submission lock, so it cannot become an install ACK.
uint64_t oclaunch_update_tag(int32_t canary, char *out, uint64_t cap) {
    if (pthread_mutex_lock(&update_gate)) return 0;
    uint64_t size = 0;
    if (update_fd >= 0) {
        int ok = 0;
#ifdef __linux__
        struct pollfd p = {update_fd, POLLIN, 0};
        if (send(update_fd, canary ? "canary\n" : "latest\n", 7, MSG_NOSIGNAL | MSG_DONTWAIT) == 7 &&
            poll(&p, 1, 15000) == 1) {
            while (size < cap && recv(update_fd, out + size, 1, MSG_DONTWAIT) == 1) {
                if (out[size] == '\n') { ok = 1; break; }
                size++;
            }
        }
#else
        (void)canary; (void)out; (void)cap;
#endif
        if (!ok) { update_fd = -1; size = 0; }
    }
    pthread_mutex_unlock(&update_gate);
    return size;
}

int32_t oclaunch_update_submit(const char *target, uint64_t size) {
    char line[129];
    if (!size || size >= sizeof(line) || pthread_mutex_trylock(&update_gate)) return 0;
    int result = -1;
    if (update_fd >= 0) {
        for (uint64_t i = 0; i < size; i++) line[i] = target[i];
        line[size] = '\n';
#ifdef __APPLE__
        if (update_peer() && update_send(line, size + 1) == (ssize_t)size + 1)
#else
        if (send(update_fd, line, size + 1, MSG_NOSIGNAL | MSG_DONTWAIT) == (ssize_t)size + 1)
#endif
            result = update_reply(update_fd);
        // Never reuse a late acknowledgement for a different install.
        if (result != 0 && result != 1) update_fd = -1;
    }
    pthread_mutex_unlock(&update_gate);
    return result == 1;
}
#else
uint64_t oclaunch_update_tag(int32_t canary, char *out, uint64_t cap) { (void)canary; (void)out; (void)cap; return 0; }
int32_t oclaunch_update_attach(void) { return 0; }
int32_t oclaunch_update_submit(const char *target, uint64_t size) { (void)target; (void)size; return 0; }
#endif
