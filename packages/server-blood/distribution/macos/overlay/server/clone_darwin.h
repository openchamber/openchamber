#pragma once
#include <copyfile.h>
#include <limits.h>

static int clone_child(const char *root, const char *path) {
    size_t n = strlen(root);
    if (*root != '/' || strncmp(root, path, n)) return 0;
    if (n > 1) {
        if (path[n] != '/') return 0;
        ++n;
    }
    const char *leaf = strrchr(path, '/');
    return path[n] && leaf && leaf[1] && strcmp(leaf + 1, ".") && strcmp(leaf + 1, "..");
}

// Each lookup is relative to an open directory on the original volume.
// Check the complete path again in one O_NOFOLLOW_ANY lookup before use.
static int beneath(int parent, const char *path, int flags) {
    struct stat root, pinned, visible;
    if (fstat(parent, &root)) return -1;
    if (!strcmp(path, ".")) return openat(parent, ".", flags | O_CLOEXEC | O_NOFOLLOW_ANY);
    char copy[PATH_MAX];
    if (strlen(path) >= sizeof copy) { errno = ENAMETOOLONG; return -1; }
    strcpy(copy, path);
    int dir = parent;
    char *rest = copy;
    while (rest) {
        char *part = strsep(&rest, "/");
        if (!*part || !strcmp(part, ".") || !strcmp(part, "..")) {
            errno = EINVAL;
            goto fail;
        }
        int next = openat(dir, part, O_CLOEXEC | O_NOFOLLOW_ANY | (rest ? O_DIRECTORY : flags));
        if (next < 0) goto fail;
        if (dir != parent) close(dir);
        dir = next;
        if (fstat(dir, &pinned)) goto fail;
        if (pinned.st_dev != root.st_dev) { errno = EXDEV; goto fail; }
    }
    if (!strchr(path, '/')) return dir;
    int check = openat(parent, path, flags | O_CLOEXEC | O_NOFOLLOW_ANY);
    if (check < 0) goto fail;
    int valid = !fstat(check, &visible) && pinned.st_dev == visible.st_dev && pinned.st_ino == visible.st_ino;
    close(check);
    if (valid) return dir;
    errno = ESTALE;
fail: {
        int error = errno;
        if (dir != parent) close(dir);
        errno = error;
        return -1;
    }
}

// The unpublished destination stays bound to the held directory through
// renames. Never substitute the result of F_GETPATH.
static int clone_anchor(int fd, char path[96]) {
    struct stat held, found;
    if (fstat(fd, &held)) return 0;
    snprintf(path, 96, "/.vol/%u/%llu", (unsigned)held.st_dev, (unsigned long long)held.st_ino);
    char dot[100];
    snprintf(dot, sizeof dot, "%s/.", path);
    int check = open(dot, O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW_ANY);
    if (check < 0) return 0;
    int ok = !fstat(check, &found) && found.st_dev == held.st_dev && found.st_ino == held.st_ino;
    close(check);
    return ok;
}

static int same_stage(int parent, int temp, const char *name) {
    struct stat held, found;
    return !fstat(temp, &held) && !fstatat(parent, name, &found, AT_SYMLINK_NOFOLLOW) &&
        held.st_dev == found.st_dev && held.st_ino == found.st_ino;
}

static void discard_stage(int parent, int temp, const char *name) {
    if (same_stage(parent, temp, name)) unlinkat(parent, name, AT_REMOVEDIR);
    close(temp);
}

static int current_parent(int parent, const char *destination) {
    char path[PATH_MAX];
    size_t n = strrchr(destination, '/') - destination;
    if (!n) n = 1;
    if (n >= sizeof path) return 0;
    memcpy(path, destination, n);
    path[n] = '\0';
    int check = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    if (check < 0) return 0;
    int ok = same_stage(check, parent, ".");
    close(check);
    return ok;
}

// libgit2 canonicalizes each directory with realpath. Darwin resolves a
// complete /.vol/dev/ino lookup, but not the intermediate /.vol/dev.
// Keep libgit2 entirely outside the caller's tree. Never use TMPDIR or
// reconstruct a pathname from the caller's directory descriptor.
static int clone_scratch(char path[96]) {
    struct stat st;
    if (lstat("/private/tmp", &st) || !S_ISDIR(st.st_mode) || st.st_uid || !(st.st_mode & S_ISVTX))
        return -1;
    strcpy(path, "/private/tmp/.oc-clone-XXXXXXXXXXXXXXXX");
    if (!mkdtemp(path)) return -1;
    int fd = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
    if (fd < 0) return -1;
    if (fstat(fd, &st) || st.st_uid != geteuid() || (st.st_mode & 0777) != 0700 ||
        !same_stage(AT_FDCWD, fd, path)) {
        close(fd);
        return -1;
    }
    return fd;
}

static int stage_checkout(int scratch, int temp, const char *work, const char *staged) {
    if (!renameatx_np(scratch, "work", temp, "work", RENAME_EXCL)) return 1;
    if (errno != EXDEV) return 0;
    // On another volume copy only into the unpublished file-ID directory.
    return !copyfile(work, staged, NULL, COPYFILE_RECURSIVE | COPYFILE_DATA | COPYFILE_STAT |
                     COPYFILE_NOFOLLOW | COPYFILE_EXCL);
}
