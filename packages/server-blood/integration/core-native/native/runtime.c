#define _GNU_SOURCE
#include "local.h"
#include <dlfcn.h>

// The supervisor that created this descriptor, or 0. It must still be the
// parent and run as the same user. The descriptor never survives an exec.
int32_t oc_runtime_peer(int32_t fd) {
    pid_t parent = getppid();
    if (!oc_local_peer(fd, OC_PACKET, OC_SIBLING) || fcntl(fd, F_SETFD, FD_CLOEXEC) ||
        getppid() != parent) return 0;
    return parent;
}

int32_t oc_runtime_parent(void) { return getppid(); }

int32_t oc_runtime_pid(void) { return getpid(); }

// Path is NUL-terminated. 0 means absent, 2 a private directory of this user.
int32_t oc_runtime_profile(const char *path, size_t size, uint64_t *id, size_t n) {
    struct stat s;
    if (n != 2 || !size || path[size-1] || memchr(path, 0, size-1) || lstat(path, &s)) return 0;
    id[0] = s.st_dev;
    id[1] = s.st_ino;
    return S_ISDIR(s.st_mode) && s.st_uid == geteuid() && (s.st_mode & 07777) == 0700 ? 2 : 1;
}

// Never blocks the Core thread. Anything but a whole packet is a failure.
int32_t oc_runtime_send(int32_t fd, const uint8_t *bytes, size_t size) {
    return oc_packet_send(fd, bytes, size);
}

void oc_runtime_close(int32_t fd) { shutdown(fd, SHUT_RDWR); }

// Loading installs the process-wide exec filter. -1 leaves a reason in error.
int32_t oc_runtime_filter(const char *path, size_t size, char *error, size_t room) {
    if (!size || path[size-1] || !room) return 0;
    void *lib = dlopen(path, RTLD_LAZY);
    if (!lib) {
        const char *reason = dlerror();
        strncpy(error, reason ? reason : "", room-1);
        error[room-1] = 0;
        return -1;
    }
    pid_t (*id)(void) = (pid_t (*)(void))dlsym(lib, "getpid");
    return id && id() == getpid();
}

void oc_runtime_digest(unsigned char *out, size_t size) {
    static const char digest[] =
        #ifdef __APPLE__
        #include "filter.inc"
        #else
        "c1cfbe5fa72f0b27bf85ebc2bf48729a6be4f5a6d6f28abada4b1d6defb6c08c"
        #endif
    ;
    if (size == 64) memcpy(out, digest, 64);
}
