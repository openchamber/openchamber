#define _GNU_SOURCE
#include <stdint.h>
#include "update_owner.h"
#if defined(__APPLE__) && __has_include("darwin-control.h")
#include "darwin-control.h"
#endif
#if __has_include(<owner_image.h>)
#include <owner_image.h>
#endif
#include <unistd.h>
uint64_t oclaunch_pid(void) { return (uint64_t)getpid(); }

// Only a paired build may supply both constants. Neither the claimed path
// nor the expected image digest comes from a launch message or environment.
#if defined(__linux__) && defined(OC_OWNER_IMAGE) && defined(OC_OWNER_SHA256)
#include <errno.h>
#include <fcntl.h>
#include <openssl/evp.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <linux-floor.h>
#include <sys/stat.h>
#include <unistd.h>

static int image = -1, lifetime = -1, attempted;
static pid_t parent;
static char executable[64];

static int same_image(int fd) {
    struct stat expected, actual;
    return fd >= 0 && !fstat(image,&expected) && !fstat(fd,&actual) &&
        S_ISREG(expected.st_mode) && expected.st_nlink == 1 &&
        !(expected.st_mode & (S_ISUID|S_ISGID|S_IWGRP|S_IWOTH)) &&
        (expected.st_uid == 0 || expected.st_uid == geteuid()) &&
        expected.st_dev == actual.st_dev && expected.st_ino == actual.st_ino;
}

// A signal is not a loss. See ocruntimebinding/client.c.
static int current(void) {
    struct pollfd watch = {lifetime,POLLIN,0};
    if (parent <= 1 || getppid() != parent || lifetime < 0 || image < 0 ||
        TEMP_FAILURE_RETRY(poll(&watch,1,0)) != 0) return 0;
    int running = open(executable,O_RDONLY|O_CLOEXEC);
    int installed = open(OC_OWNER_IMAGE,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
    int ok = same_image(running) && same_image(installed);
    if (running >= 0) close(running);
    if (installed >= 0) close(installed);
    return ok && getppid() == parent && TEMP_FAILURE_RETRY(poll(&watch,1,0)) == 0;
}

static int matches_build(void) {
    unsigned char buf[16384], digest[EVP_MAX_MD_SIZE];
    unsigned int length = 0;
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    int ok = ctx && EVP_DigestInit_ex(ctx,EVP_sha256(),NULL) == 1;
    while (ok) {
        ssize_t n = read(image,buf,sizeof buf);
        if (!n) break;
        ok = n > 0 && EVP_DigestUpdate(ctx,buf,(size_t)n) == 1;
    }
    ok = ok && EVP_DigestFinal_ex(ctx,digest,&length) == 1 && length == 32;
    EVP_MD_CTX_free(ctx);
    if (!ok) return 0;
    char hex[65];
    for (unsigned int j=0;j<length;j++) snprintf(hex+2*j,3,"%02x",digest[j]);
    return !strcmp(hex,OC_OWNER_SHA256);
}

// Attach runs before the membership ACK. Rechecks run under the host writer.
int32_t oclaunch_image(int32_t attach) {
    if (attach == 1 && !attempted) {
        attempted = 1;
        parent = getppid();
        snprintf(executable,sizeof executable,"/proc/%d/exe",parent);
        lifetime = (int)syscall(oc_sys_pidfd_open,parent,0);
        image = open(executable,O_RDONLY|O_CLOEXEC);
        if (OC_OWNER_IMAGE[0] == '/' && current() && matches_build() && current()) return 1;
    } else if (!attach && current()) return 1;
    if (image >= 0) close(image);
    if (lifetime >= 0) close(lifetime);
    image = lifetime = -1;
    attempted = 1;
    return 0;
}
#elif defined(__APPLE__) && defined(OC_OWNER_IMAGE) && defined(OC_OWNER_SHA256) && defined(OC_OWNER_CDHASH)
#include "launch_image_darwin.h"
#else
int32_t oclaunch_image(int32_t attach) { (void)attach; return 0; }
#endif

#ifdef __linux__
#include <errno.h>
#include <fcntl.h>
#include <sys/inotify.h>
#endif

// Probe one instance without installing a watch. EMFILE also covers a full
// descriptor table, so distinguish it with an ordinary open as web does.
int32_t oclaunch_watch(void) {
#ifdef __linux__
    int fd = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
    if (fd >= 0) { close(fd); return 0; }
    if (errno == ENFILE) return 2;
    if (errno != EMFILE) return 0;
    fd = open("/dev/null", O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 2;
    close(fd);
    return 1;
#else
    return 0;
#endif
}
