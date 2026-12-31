// Darwin counterpart of the pinned owner check. The paired build supplies
// the path, file digest and cdhash of the signed supervisor. The pidfd
// becomes a kqueue that latches exit and exec of the parent.
#include <errno.h>
#include <fcntl.h>
#include <libproc.h>
#include <sys/event.h>
#include <sys/stat.h>
#include "darwin_code.h"

static int image = -1, lifetime = -1, attempted;
static pid_t parent;
static unsigned char owner_cdhash[20], owner_digest[32];

static int unhex(const char *text, unsigned char *out, size_t size) {
    if (strlen(text) != 2 * size) return 0;
    for (size_t i = 0; i < 2 * size; i++) {
        char c = text[i];
        int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
        if (v < 0) return 0;
        out[i / 2] = (unsigned char)(i % 2 ? out[i / 2] | v : v << 4);
    }
    return 1;
}

static int same_image(const char *path) {
    struct stat expected, actual;
    int fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    int ok = fd >= 0 && !fstat(image, &expected) && !fstat(fd, &actual) &&
        S_ISREG(expected.st_mode) && expected.st_nlink == 1 &&
        !(expected.st_mode & (S_ISUID | S_ISGID | S_IWGRP | S_IWOTH)) &&
        (expected.st_uid == 0 || expected.st_uid == geteuid()) &&
        expected.st_dev == actual.st_dev && expected.st_ino == actual.st_ino;
    if (fd >= 0) close(fd);
    return ok;
}

// Any event, error or signal interruption counts as loss. The caller then
// closes the queue, so a consumed event cannot be forgotten.
static int parent_alive(void) {
    struct kevent event;
    const struct timespec now = {0, 0};
    return parent > 1 && getppid() == parent && lifetime >= 0 &&
        kevent(lifetime, NULL, 0, &event, 1, &now) == 0;
}

static int current(void) {
    char running[PROC_PIDPATHINFO_MAXSIZE];
    if (image < 0 || !parent_alive()) return 0;
    int n = proc_pidpath(parent, running, sizeof running);
    if (n <= 0 || n >= (int)sizeof running) return 0;
    running[n] = 0;
    return same_image(running) && same_image(OC_OWNER_IMAGE) &&
        ocode_matches(parent, owner_cdhash) && parent_alive();
}

static int matches_build(void) {
    struct stat st;
    return !fstat(image, &st) && st.st_size > 0 && ocode_file(image, st.st_size, owner_digest);
}

static int watch_parent(void) {
    struct kevent change;
    lifetime = kqueue();
    EV_SET(&change, (uintptr_t)parent, EVFILT_PROC, EV_ADD, NOTE_EXIT | NOTE_EXEC, 0, NULL);
    return lifetime >= 0 && !fcntl(lifetime, F_SETFD, FD_CLOEXEC) &&
        !kevent(lifetime, &change, 1, NULL, 0, NULL);
}

// Attach runs before the membership ACK. Rechecks run under the host writer.
int32_t oclaunch_image(int32_t attach) {
    if (attach == 1 && !attempted) {
        attempted = 1;
        parent = getppid();
        if (OC_OWNER_IMAGE[0] == '/' && unhex(OC_OWNER_CDHASH, owner_cdhash, 20) &&
            unhex(OC_OWNER_SHA256, owner_digest, 32) && parent > 1 && watch_parent()) {
            image = open(OC_OWNER_IMAGE, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
            if (current() && matches_build() && current()) return 1;
        }
    } else if (!attach && current()) return 1;
    if (image >= 0) close(image);
    if (lifetime >= 0) close(lifetime);
    image = lifetime = -1;
    attempted = 1;
    return 0;
}
