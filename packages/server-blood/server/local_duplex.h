// One managed Core per launcher. The name is only a rendezvous:
// accept exactly the process we spawned, then close the listening socket.
// A Core taken over from a killed server connects when it notices us, so
// keep listening until then. Close every other peer unread.
#ifdef _WIN32
#include "windows_duplex.h"
#else
uint64_t occore_tool_bundled(const char *binary, uint64_t size) {
    (void)binary; (void)size; return 0;
}
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>
#include <pthread.h>
#include <stddef.h>
#include <stdio.h>
#include <sys/stat.h>

static pthread_mutex_t tool_lock = PTHREAD_MUTEX_INITIALIZER;
static int tool_rendezvous = -1, tool_peer = -1;
static uint64_t tool_epoch, tool_pid;

#ifdef __APPLE__
static char tool_dir[96], tool_path[104];
#endif

static void tool_unlisten(void) {
    if (tool_rendezvous >= 0) close(tool_rendezvous);
    tool_rendezvous = -1;
#ifdef __APPLE__
    if (*tool_path) unlink(tool_path);
    if (*tool_dir) rmdir(tool_dir);
    *tool_path = *tool_dir = 0;
#endif
}

static void tool_close(void) {
    tool_unlisten();
    if (tool_peer >= 0) {
        shutdown(tool_peer, SHUT_RDWR);
        close(tool_peer);
    }
    tool_peer = -1;
    tool_pid = 0;
}

// Darwin reports the last process using a stream. Retire on a change or
// EOF, even if unread data hides it from poll. Called under tool_lock.
static int tool_connected(uint64_t epoch) {
    if (tool_peer < 0 || epoch != tool_epoch) return 0;
#ifdef __APPLE__
    if ((uint64_t)oc_local_pid(tool_peer) != tool_pid || oc_local_lost(tool_peer)) {
        tool_close();
        return 0;
    }
#endif
    return 1;
}
#endif

uint64_t occore_tool_open(const char *name, uint64_t size, char *out, uint64_t cap) {
#if defined(__linux__) || defined(__APPLE__)
    struct sockaddr_un addr = {.sun_family = AF_UNIX};
    uint64_t length = 0;
    pthread_mutex_lock(&tool_lock);
    tool_close();
    if (size != 64) goto done;
#ifdef __APPLE__
    // Keep the address short even when the profile and TMPDIR are long.
    // Never unlink the directory or socket of somebody else.
    for (size_t i = 0; i < size; i++)
        if (!name[i] || !strchr("0123456789abcdef", name[i])) goto done;
    char dir[96];
    snprintf(dir, sizeof dir, "/private/tmp/oc-%.*s", (int)size, name);
    snprintf(addr.sun_path, sizeof addr.sun_path, "%s/tool", dir);
    size_t bytes = strlen(addr.sun_path);
    if (bytes > cap) goto done;
    if (mkdir(dir, 0700)) {
        // The random name belongs to one launch. A killed server of it leaves its folder behind.
        struct stat old;
        if (errno != EEXIST || lstat(dir, &old) || !S_ISDIR(old.st_mode) || old.st_uid != geteuid() ||
            (old.st_mode & 07777) != 0700) goto done;
        unlink(addr.sun_path);
        if (rmdir(dir) || mkdir(dir, 0700)) goto done;
    }
    strcpy(tool_dir, dir);
    addr.sun_len = SUN_LEN(&addr);
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) goto done;
    tool_rendezvous = fd;
    if (fcntl(fd, F_SETFD, FD_CLOEXEC) || fcntl(fd, F_SETFL, O_NONBLOCK) ||
        bind(fd, (struct sockaddr *)&addr, addr.sun_len)) goto done;
    strcpy(tool_path, addr.sun_path);
#else
    size_t bytes = 1 + size;
    if (bytes > cap) goto done;
    memcpy(addr.sun_path + 1, name, size);
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0);
    if (fd < 0) goto done;
    tool_rendezvous = fd;
    if (bind(fd, (struct sockaddr *)&addr, offsetof(struct sockaddr_un, sun_path) + bytes)) goto done;
#endif
    if (listen(fd, 8)) goto done;
    memcpy(out, addr.sun_path, bytes);
    length = bytes;
done:
    if (!length) tool_unlisten();
    pthread_mutex_unlock(&tool_lock);
    return length;
#else
    (void)name; (void)size; (void)out; (void)cap; return 0;
#endif
}

uint64_t occore_tool_attach(uint64_t pid) {
#if defined(__linux__) || defined(__APPLE__)
    pthread_mutex_lock(&tool_lock);
    if (tool_rendezvous >= 0 && pid > 1) {
        for (int n = 0; n < 9; n++) {
            int fd;
            do {
#ifdef __APPLE__
                fd = accept(tool_rendezvous, NULL, NULL);
#else
                fd = accept4(tool_rendezvous, NULL, NULL, SOCK_CLOEXEC | SOCK_NONBLOCK);
#endif
            }
            while (fd < 0 && errno == EINTR);
            if (fd < 0) break;
#ifdef __APPLE__
            if (fcntl(fd, F_SETFD, FD_CLOEXEC) || !oc_local_nowait(fd)) { close(fd); continue; }
#endif
            if ((uint64_t)oc_local_pid(fd) == pid) {
                tool_peer = fd;
                tool_pid = pid;
                tool_epoch++;
                tool_unlisten();
                break;
            }
            close(fd);
        }
    }
    uint64_t epoch = tool_pid == pid && tool_peer >= 0 ? tool_epoch : 0;
    pthread_mutex_unlock(&tool_lock);
    return epoch;
#else
    (void)pid; return 0;
#endif
}

void occore_tool_close(uint64_t epoch) {
#if defined(__linux__) || defined(__APPLE__)
    pthread_mutex_lock(&tool_lock);
    if (!epoch || epoch == tool_epoch) tool_close();
    pthread_mutex_unlock(&tool_lock);
#else
    (void)epoch;
#endif
}

// Only one outstanding execute. While dispatch runs, any incoming byte
// means cancellation or a protocol error. Neither permits a write.
uint64_t occore_tool_current(uint64_t epoch) {
#if defined(__linux__) || defined(__APPLE__)
    pthread_mutex_lock(&tool_lock);
    struct pollfd p = {tool_peer, POLLIN | POLLRDHUP, 0};
    int ok = tool_connected(epoch) && poll(&p, 1, 0) == 0;
    pthread_mutex_unlock(&tool_lock);
    return ok;
#else
    (void)epoch; return 0;
#endif
}

// Zero is terminal. One is idle. No blocking I/O under the lifecycle lock.
uint64_t occore_tool_read(uint64_t epoch, char *out, uint64_t size) {
#if defined(__linux__) || defined(__APPLE__)
    // A duplicated description lets retirement wake the reader without
    // holding the lifecycle lock or racing reuse of the descriptor number.
    pthread_mutex_lock(&tool_lock);
    int fd = tool_peer >= 0 && epoch == tool_epoch ? fcntl(tool_peer, F_DUPFD_CLOEXEC, 3) : -1;
    if (fd < 0 && epoch == tool_epoch) tool_close();
    pthread_mutex_unlock(&tool_lock);
    if (fd < 0) return 0;
    struct pollfd p = {fd, POLLIN | POLLRDHUP, 0};
    int ready;
    do { ready = poll(&p, 1, 1000); } while (ready < 0 && errno == EINTR);
    close(fd);
    pthread_mutex_lock(&tool_lock);
    uint64_t result = 0;
    if (tool_connected(epoch)) {
        if (!ready) result = 1;
        else if (ready < 0 || p.revents != POLLIN) tool_close();
        else {
            ssize_t n = recv(tool_peer, out, size, MSG_DONTWAIT);
            if (n > 0) result = 1 + n;
            else if (n < 0 && (errno == EAGAIN || errno == EINTR)) result = 1;
            else tool_close();
        }
    }
    pthread_mutex_unlock(&tool_lock);
    return result;
#else
    (void)epoch; (void)out; (void)size; return 0;
#endif
}

uint64_t occore_tool_write(uint64_t epoch, const char *src, uint64_t size) {
#if defined(__linux__) || defined(__APPLE__)
    pthread_mutex_lock(&tool_lock);
    uint64_t result = 0;
    if (tool_connected(epoch)) {
        ssize_t n = oc_local_send(tool_peer, src, size);
        if (n > 0) result = 1 + n;
        else if (n < 0 && (errno == EAGAIN || errno == EINTR)) result = 1;
        else tool_close();
    }
    pthread_mutex_unlock(&tool_lock);
    return result;
#else
    (void)epoch; (void)src; (void)size; return 0;
#endif
}
#endif
