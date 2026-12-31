#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <ftw.h>
#include <git2.h>
#ifndef __APPLE__
#include <linux/openat2.h>
#endif
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef __APPLE__
#include <strings.h>
#endif
#include <sys/stat.h>
#ifndef __APPLE__
#include <sys/syscall.h>
#endif
#include <unistd.h>

#ifdef __APPLE__
#include "clone_darwin.h"
#else
static int beneath(int parent, const char *path, int flags) {
    struct open_how how = {
        .flags = flags | O_CLOEXEC | O_NOFOLLOW,
        .resolve = RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_XDEV,
    };
    return syscall(SYS_openat2, parent, path, &how, sizeof how);
}
#endif

#include "clone_checkout.h"

static int discard(const char *path, const struct stat *st, int type, struct FTW *info) {
    (void)st; (void)type; (void)info;
    return remove(path);
}

static int publish(int src, int parent, const char *destination, const char *origin, struct clone_settings settings) {
    const char *leaf = strrchr(destination, '/');
    if (!leaf || !leaf[1]) return 403;
    ++leaf;
    struct stat st;
    if (!fstatat(parent, leaf, &st, AT_SYMLINK_NOFOLLOW)) return 409;
    if (errno != ENOENT) return 403;
#ifdef __APPLE__
    char stage[64], anchor[96], peer[128], work[128];
    snprintf(stage, sizeof stage, ".oc-clone-%08x%08x%08x%08x",
             arc4random(), arc4random(), arc4random(), arc4random());
    if (mkdirat(parent, stage, 0700)) return 403;
    int temp = beneath(parent, stage, O_DIRECTORY);
    if (temp < 0) return 403;
    if (fstat(temp, &st) || st.st_uid != geteuid() || (st.st_mode & 0777) != 0700) {
        close(temp); return 403;
    }
    if (!clone_anchor(temp, anchor)) {
        discard_stage(parent, temp, stage);
        return 501;
    }
    char scratch_path[96], staged[128];
    int scratch = clone_scratch(scratch_path);
    if (scratch < 0) {
        discard_stage(parent, temp, stage);
        return 500;
    }
    snprintf(peer, sizeof peer, "%s/peer.git", scratch_path);
    snprintf(work, sizeof work, "%s/work", scratch_path);
    snprintf(staged, sizeof staged, "%s/work", anchor);
#else
    char stage[96], peer[128], work[128];
    snprintf(stage, sizeof stage, "/proc/self/fd/%d/.oc-clone-XXXXXX", parent);
    if (!mkdtemp(stage)) return 403;
    int temp = beneath(parent, strrchr(stage, '/') + 1, O_DIRECTORY);
    if (temp < 0) { rmdir(stage); return 403; }
    snprintf(peer, sizeof peer, "/proc/self/fd/%d/peer.git", temp);
    snprintf(work, sizeof work, "/proc/self/fd/%d/work", temp);
#endif
    int result = 500;
    if ((src < 0 || peer_copy(src, peer)) && git_libgit2_init() >= 0) {
        git_repository *repo = NULL;
        int rc = configured_checkout(&repo, peer, work, origin, src >= 0, settings);
        if (rc == 400 || rc == 422) result = rc;
        if (!rc) {
#ifdef __APPLE__
            if (!same_stage(AT_FDCWD, scratch, scratch_path)) result = 403;
            else if (stage_checkout(scratch, temp, work, staged)) {
                if (!same_stage(parent, temp, stage) || !current_parent(parent, destination)) result = 403;
                else if (!renameatx_np(temp, "work", parent, leaf, RENAME_EXCL)) result = 200;
                else if (errno == EEXIST) result = 409;
            }
#else
            if (!renameat2(temp, "work", parent, leaf, RENAME_NOREPLACE)) result = 200;
            else if (errno == EEXIST) result = 409;
#endif
        }
        git_repository_free(repo);
        git_libgit2_shutdown();
    }
#ifdef __APPLE__
    if (same_stage(AT_FDCWD, scratch, scratch_path)) {
        nftw(peer, discard, 16, FTW_DEPTH | FTW_PHYS);
        nftw(work, discard, 16, FTW_DEPTH | FTW_PHYS);
    }
    discard_stage(AT_FDCWD, scratch, scratch_path);
    if (result != 200) nftw(staged, discard, 16, FTW_DEPTH | FTW_PHYS);
    discard_stage(parent, temp, stage);
#else
    nftw(peer, discard, 16, FTW_DEPTH | FTW_PHYS);
    if (result != 200) nftw(work, discard, 16, FTW_DEPTH | FTW_PHYS);
    close(temp);
    rmdir(stage);
#endif
    return result;
}

int64_t oc_file_clone(const char *root, uint64_t dev, uint64_t inode, const char *source, const char *destination,
                      const char *approved, const char *name, const char *email, int32_t global,
                      const char *mode, const char *user, const char *secret, const char *operation) {
    int local = source[0] == '/';
#ifdef __APPLE__
    if ((local && !clone_child(root, source)) || !clone_child(root, destination)) return 403;
    int base = open(root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC);
#else
    int base = open(root, O_PATH | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
#endif
    if (base < 0) return 403;
    struct stat st;
    int result = 403;
    size_t prefix = strlen(root);
    if (prefix > 1) ++prefix;
    if (!fstat(base, &st) && st.st_dev == dev && st.st_ino == inode) {
        int src = local ? beneath(base, source + prefix, O_DIRECTORY) : -1;
        char *path = strdup(destination + prefix);
        if ((!local || src >= 0) && path) {
            int git = local ? beneath(src, ".git", O_DIRECTORY) : -1;
            if (!local || git >= 0 || errno == ENOENT) {
                char *slash = strrchr(path, '/');
                if (slash) *slash = '\0';
                int parent = beneath(base, slash ? path : ".", O_DIRECTORY);
                if (parent >= 0) {
                    struct clone_settings settings = { approved, name, email, global, mode, user, secret, operation };
                    result = publish(git >= 0 ? git : src, parent, destination, source, settings);
                    close(parent);
                }
            }
            if (git >= 0) close(git);
        }
        free(path);
        if (src >= 0) close(src);
    }
    close(base);
    return result;
}
