#include <stdint.h>
#ifdef __linux__
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/inotify.h>
#include <sys/stat.h>
#include <unistd.h>

// One supervised writer per process. Never re-arm after a gap.
static int queue = -1, profile, root, home, ancestors[4];
static pid_t owner;
static int lost(void) {
    if (queue >= 0) close(queue);
    queue = -2;
    return -1;
}

static int watch_dir(const char *dir) {
    return inotify_add_watch(queue, dir, IN_ONLYDIR | IN_DONT_FOLLOW | IN_MODIFY |
        IN_ATTRIB | IN_CLOSE_WRITE | IN_MOVE | IN_CREATE | IN_DELETE | IN_DELETE_SELF | IN_MOVE_SELF);
}

static int absent(const char *dir, const char *name) {
    char path[512];
    struct stat s;
    int n = snprintf(path, sizeof path, "%s/%s", dir, name);
    return n > 0 && n < (int)sizeof path && lstat(path, &s) < 0 && errno == ENOENT;
}

static const char *sources[] = {".opencode", ".git", "opencode.json", "opencode.jsonc"};

int32_t ocpolicywatch_start(const uint8_t *base, uint64_t len) {
    char dir[256], child[300];
    if (queue != -1 || !len || len >= sizeof dir || memchr(base, 0, len)) return lost();
    memcpy(dir, base, len);
    dir[len] = 0;
    owner = getpid();
    queue = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
    if (queue < 0) return lost();
    snprintf(child, sizeof child, "%s/profile", dir);
    profile = watch_dir(child);
    snprintf(child, sizeof child, "%s/root", dir);
    root = watch_dir(child);
    if (root < 0 || !absent(child, ".opencode") || !absent(child, ".git") ||
        !absent(child, "opencode.jsonc")) return lost();
    snprintf(child, sizeof child, "%s/home", dir);
    home = watch_dir(child);
    if (profile < 0 || home < 0 || home == root || profile == root || home == profile ||
        !absent(child, ".config")) return lost();
    for (unsigned j = 0; j < 4; ++j) if (!absent(child, sources[j])) return lost();
    const char *levels[] = {dir, "/tmp/opencode", "/tmp", "/"};
    for (unsigned i = 0; i < 4; ++i) {
        ancestors[i] = watch_dir(levels[i]);
        if (ancestors[i] < 0) return lost();
        for (unsigned j = 0; j < 4; ++j) if (!absent(levels[i], sources[j])) return lost();
    }
    return 1;
}

// An owned write must publish exactly one atomic rename. Any other writer
// touching the two stores invalidates even a byte-identical restoration.
static int32_t drain_changes(int32_t expected, uint64_t *counts) {
    if (queue < 0 || getpid() != owner) return lost();
    _Alignas(struct inotify_event) char buf[16384];
    int changes = 0;
    for (int batch = 0; batch < 64; ++batch) {
        ssize_t n = read(queue, buf, sizeof buf);
        if (n < 0 && errno == EAGAIN) return expected ? lost() : changes;
        if (n <= 0) return lost();
        for (ssize_t i = 0; i < n;) {
            const struct inotify_event *e = (const struct inotify_event *)(buf + i);
            i += sizeof *e + e->len;
            if (!e->len || e->mask & (IN_IGNORED | IN_Q_OVERFLOW | IN_UNMOUNT | IN_MOVE_SELF | IN_DELETE_SELF))
                return lost();
            if (e->wd == profile) {
                int source = !strcmp(e->name, "settings.json") ? 1 :
                    !strcmp(e->name, "opencode-trust.json") ? 2 : 0;
                if (counts) {
                    if (!strcmp(e->name, "remote-clients.json")) source = 3;
                    if (!strcmp(e->name, "native-waits-v1.json")) source = 4;
                    if (source) {
                        if (e->mask != IN_MOVED_TO || counts[source-1] == UINT64_MAX) return lost();
                        ++counts[source-1];
                        changes = 1;
                    }
                } else if (source) {
                    if (source != expected || e->mask != IN_MOVED_TO) return lost();
                    expected = 0;
                } else if (!strcmp(e->name, "remote-clients.json")) changes |= 1;
                else if (!strcmp(e->name, "native-waits-v1.json")) changes |= 2;
            } else if (e->wd == root || e->wd == home) {
                // This host supports flat disposable roots only. A new
                // nested source cannot be covered retroactively.
                if (e->mask & IN_ISDIR) return lost();
                for (unsigned j = 0; j < 4; ++j) if (!strcmp(e->name, sources[j])) return lost();
                if (e->wd == home && !strcmp(e->name, ".config")) return lost();
                if (counts) return lost();
                changes |= 4;
            } else {
                int known = 0;
                for (unsigned j = 0; j < 4; ++j) {
                    if (e->wd == ancestors[j]) known = 1;
                    if (!strcmp(e->name, sources[j])) return lost();
                }
                if (!known) return lost();
            }
        }
    }
    return lost();
}

int32_t ocpolicywatch_drain(int32_t expected) { return drain_changes(expected, NULL); }
#else
int32_t ocpolicywatch_start(const uint8_t *base, uint64_t len) { (void)base; (void)len; return -1; }
int32_t ocpolicywatch_drain(int32_t expected) { (void)expected; return -1; }
#endif
