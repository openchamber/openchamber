#define _GNU_SOURCE
#ifdef _WIN32
#include <winfs.h>

// One component, never a link or a mount point.
static int child_dir(int dir, const char *name) {
    return openat(dir, name, O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW);
}
#else
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#ifndef __APPLE__
#include <linux/openat2.h>
#include <sys/syscall.h>
#endif
#include <stdint.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#ifdef __APPLE__
// Every name is one component, never "..", so O_NOFOLLOW keeps the lookup
// beneath dir. A mounted volume has its own device number.
static int child_dir(int dir, const char *name) {
    if (!*name || strchr(name, '/') || !strcmp(name, ".") || !strcmp(name, "..")) {
        errno = EINVAL;
        return -1;
    }
    struct stat parent, child;
    if (fstat(dir, &parent)) return -1;
    int fd = openat(dir, name, O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK);
    if (fd < 0) return -1;
    if (fstat(fd, &child) || child.st_dev != parent.st_dev) {
        close(fd);
        errno = EXDEV;
        return -1;
    }
    return fd;
}

// Darwin refuses to unlink a directory with EPERM. A protected file reports
// the same error, and opening it as a directory then fails.
static int is_dir_error(int error) { return error == EPERM || error == EISDIR; }
#else
static int child_dir(int dir, const char *name) {
    struct open_how how = {
        .flags = O_RDONLY | O_CLOEXEC | O_DIRECTORY,
        .resolve = RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_XDEV,
    };
    return syscall(SYS_openat2, dir, name, &how, sizeof how);
}

#endif
#endif

#ifndef __APPLE__
static int is_dir_error(int error) { return error == EISDIR; }
#endif

static int discard_dir(int parent, const char *name, unsigned depth, unsigned *budget) {
    if (!depth) return 0;
    int fd = child_dir(parent, name);
    if (fd < 0) return errno == ENOENT;
    DIR *dir = fdopendir(fd);
    if (!dir) { close(fd); return 0; }
    int ok = 0;
#ifdef __APPLE__
    int removed = 0;
#endif
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(dir);
        if (!entry) {
            ok = errno == 0;
#ifdef __APPLE__
            // Removing entries can make readdir skip others. Repeat until a
            // full pass finds nothing to remove. The budget bounds the total.
            if (ok && removed) { removed = 0; rewinddir(dir); continue; }
#endif
            break;
        }
        const char *leaf = entry->d_name;
        if (!strcmp(leaf, ".") || !strcmp(leaf, "..")) continue;
        if (!*budget) break;
        --*budget;
#ifdef __APPLE__
        removed = 1;
#endif
        if (!unlinkat(fd, leaf, 0) || errno == ENOENT) continue;
        if (!is_dir_error(errno) || !discard_dir(fd, leaf, depth - 1, budget)) break;
    }
    closedir(dir);
    return ok && !unlinkat(parent, name, AT_REMOVEDIR);
}

int64_t ocguest_remove(const char *profile, const char *id) {
    if (!*id || id[strspn(id, "abcdefghijklmnopqrstuvwxyz0123456789-")]) return 0;
    int root = open(profile, O_DIRECTORY | O_NOFOLLOW | O_RDONLY | O_CLOEXEC);
    if (root < 0) return 0;
    int data = child_dir(root, "guest-data");
    int absent = errno == ENOENT;
    close(root);
    if (data < 0) return absent;
    unsigned budget = 100000;
    int ok = discard_dir(data, id, 64, &budget);
    close(data);
    return ok;
}
