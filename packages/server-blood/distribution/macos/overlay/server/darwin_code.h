#pragma once
// Darwin has neither sealed memfds nor fexecve. The kernel's own code
// identity binds a process to verified bytes instead: on arm64 every page
// faulted from a signed image is checked against the CodeDirectory, and
// CS_HARD|CS_KILL turn a mismatch into a kill. The cdhash names exactly
// that CodeDirectory. A path or inode alone never authorizes an image.
#include <CommonCrypto/CommonDigest.h>
#include <stdint.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>

// Exported by libSystem. <sys/codesign.h> is not in the public SDK.
extern int csops(pid_t pid, unsigned int op, void *data, size_t size);

enum {
    OCODE_STATUS = 0, OCODE_CDHASH = 5,
    OCODE_VALID = 0x1, OCODE_GET_TASK_ALLOW = 0x4, OCODE_HARD = 0x100,
    OCODE_KILL = 0x200, OCODE_RUNTIME = 0x10000, OCODE_DEBUGGED = 0x10000000,
};

// The caller must hold the PID: an unreaped child, or a parent whose exit
// and exec are being watched.
static int ocode_matches(pid_t pid, const unsigned char expected[20]) {
#if defined(OC_MAC_ADHOC_CLI) && defined(OC_CLI_CLIENT)
    // direct.sh verifies the ad hoc flags before pinning the CLI targets' CDHashes.
    const uint32_t required = OCODE_VALID | OCODE_HARD | OCODE_KILL;
#else
    const uint32_t required = OCODE_VALID | OCODE_HARD | OCODE_KILL | OCODE_RUNTIME;
#endif
    const uint32_t refused = OCODE_GET_TASK_ALLOW | OCODE_DEBUGGED;
    uint32_t flags = 0;
    unsigned char actual[20] = {0};
    return pid > 1 && !csops(pid, OCODE_STATUS, &flags, sizeof flags) &&
        (flags & (required | refused)) == required &&
        !csops(pid, OCODE_CDHASH, actual, sizeof actual) &&
        !memcmp(actual, expected, sizeof actual);
}

// CommonCrypto takes no locks here, so a forked child of a threaded
// process may use it. OpenSSL gives no such promise.
static inline int ocode_file(int fd, off_t size, const unsigned char expected[32]) {
    CC_SHA256_CTX ctx;
    unsigned char buf[65536], digest[32];
    CC_SHA256_Init(&ctx);
    off_t used = 0;
    while (used < size) {
        ssize_t n = pread(fd, buf, sizeof buf, used);
        if (n <= 0 || n > size - used) return 0;
        CC_SHA256_Update(&ctx, buf, (CC_LONG)n);
        used += n;
    }
    if (pread(fd, buf, 1, used) != 0) return 0;
    CC_SHA256_Final(digest, &ctx);
    return !memcmp(digest, expected, sizeof digest);
}
