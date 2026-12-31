#ifndef OC_CLI_PACKAGE_OWNER_H
#define OC_CLI_PACKAGE_OWNER_H

#include <limits.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#if defined(__aarch64__)
#define OC_NPM_COMPONENT "web-linux-arm64"
#else
#define OC_NPM_COMPONENT "web-linux-x64"
#endif
#define OC_NPM_BIN "/node_modules/@openchamber/" OC_NPM_COMPONENT "/bin"

static inline bool oc_global_npm(const char *bindir, char scope[PATH_MAX]) {
#ifdef __APPLE__
    // Registry exchange is Linux-only. Darwin's npm component launches
    // its portable server directly; private release owners still apply.
    (void)bindir;
    (void)scope;
    return false;
#else
    const char suffix[] = "/web" OC_NPM_BIN;
    size_t n = strlen(bindir);
    if (n <= sizeof suffix || n >= PATH_MAX || strcmp(bindir+n-sizeof suffix+1, suffix)) return false;
    memcpy(scope, bindir, n-sizeof suffix+1);
    scope[n-sizeof suffix+1] = 0;
    char link[PATH_MAX], path[PATH_MAX], cli[PATH_MAX];
    return snprintf(link,sizeof link,"%s/../../../bin/openchamber",scope) < PATH_MAX &&
        snprintf(cli,sizeof cli,"%s/openchamber",bindir) < PATH_MAX &&
        realpath(link,path) && !strcmp(path,cli) && !access(scope,W_OK);
#endif
}

// Both paths come from /proc, with symlinks resolved. A running owner
// stays in its original release when it switches the current symlink.
static inline bool oc_release_root(const char *path, const char *suffix, char root[PATH_MAX]) {
    size_t n = strlen(path), tail = strlen(suffix);
    if (*path != '/' || n >= PATH_MAX || n <= tail || strcmp(path + n - tail, suffix))
        return false;
    memcpy(root, path, n - tail);
    root[n - tail] = '\0';
    char *release = strrchr(root, '/');
    if (!release || release == root || strncmp(release, "/release-", 9) || !release[9])
        return false;
    *release = '\0';
    return true;
}

static inline bool oc_owner(const char *bindir) {
    char root[PATH_MAX], config[PATH_MAX];
    struct stat s;
    return oc_release_root(bindir, "/lib/node_modules/@openchamber/native/bin", root) &&
        snprintf(config, sizeof config, "%s/owner.json", root) < PATH_MAX &&
        !lstat(config, &s) && S_ISREG(s.st_mode);
}

// The caller must also pin the PID and verify its profile log inode.
static inline bool oc_owner_exe(const char *bindir, const char *exe) {
    char root[PATH_MAX], previous[PATH_MAX], resolved[PATH_MAX];
    struct stat live, installed;
    if (oc_global_npm(bindir,root)) {
        return realpath(exe,resolved) &&
            oc_release_root(resolved, "/lib/node_modules/@openchamber/web/node_modules/@openchamber/" OC_NPM_COMPONENT "/libexec/npm-owner", previous) &&
            !strcmp(root,previous) && !stat(exe,&live) && !stat(resolved,&installed) &&
            live.st_dev == installed.st_dev && live.st_ino == installed.st_ino;
    }
    return oc_owner(bindir) &&
        oc_release_root(bindir, "/lib/node_modules/@openchamber/native/bin", root) &&
        realpath(exe, resolved) &&
        oc_release_root(resolved, "/lib/node_modules/@openchamber/native/libexec/npm-owner", previous) &&
        !strcmp(root, previous) && !stat(exe, &live) && !stat(resolved, &installed) &&
        live.st_dev == installed.st_dev && live.st_ino == installed.st_ino;
}

#endif
