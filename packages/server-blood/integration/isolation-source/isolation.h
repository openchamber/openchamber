#pragma once
#include "../darwin-channel/local.h"
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <sys/socket.h>
#include <poll.h>
#include <unistd.h>
#include "../darwin-process/process.h"

// Include after the managed owner. Only its direct, unreaped child can
// establish placement. The supervisor owns all descriptors and serializes calls.
static struct {
    int attempted, live, handle, watch;
    pid_t pid;
    struct stat executable, pipe;
    char key[1024];
    uint64_t sequence;
} ociso;

static void ociso_reset(void) {
    if (!owner_pid && owner_handle < 0) memset(&ociso, 0, sizeof ociso);
}

static int ociso_same(const struct stat *a, const struct stat *b) {
    return a->st_dev == b->st_dev && a->st_ino == b->st_ino;
}

#ifdef __APPLE__
// Darwin has no namespaces. A container is a separate kernel, so a direct
// child differs from us at most by a changed root directory.
static int ociso_executable(pid_t pid, struct stat *st) {
    char path[PROC_PIDPATHINFO_MAXSIZE];
    return proc_pidpath(pid, path, sizeof path) > 0 && !lstat(path, st) && S_ISREG(st->st_mode);
}

static int ociso_root(pid_t pid, struct vinfo_stat *st) {
    struct proc_vnodepathinfo info;
    if (proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &info, sizeof info) != (int)sizeof info) return 0;
    *st = info.pvi_rdir.vip_vi.vi_stat;
    return 1;
}

static int ociso_place(void) {
    struct stat a;
    struct vinfo_stat ours, theirs;
    struct pipe_fdinfo reader, writer;
    return ociso_root(getpid(), &ours) && ociso_root(ociso.pid, &theirs) &&
           ours.vst_dev == theirs.vst_dev && ours.vst_ino == theirs.vst_ino &&
           ociso_executable(ociso.pid, &a) && ociso_same(&ociso.executable, &a) &&
           proc_pidfdinfo(getpid(), ociso.watch, PROC_PIDFDPIPEINFO, &reader, sizeof reader) == (int)sizeof reader &&
           proc_pidfdinfo(ociso.pid, 4, PROC_PIDFDPIPEINFO, &writer, sizeof writer) == (int)sizeof writer &&
           reader.pipeinfo.pipe_handle && writer.pipeinfo.pipe_handle &&
           reader.pipeinfo.pipe_handle == writer.pipeinfo.pipe_peerhandle &&
           writer.pipeinfo.pipe_handle == reader.pipeinfo.pipe_peerhandle;
}

// The caller has matched the handle. Only our own unreaped child counts.
static int ociso_child(int handle) {
    struct proc_bsdinfo info;
    siginfo_t state = {0};
    return handle == owner_handle && oc_process(owner_pid, &info) && info.pbi_ppid == (uint32_t)getpid() &&
           !waitid(P_PID, (id_t)owner_pid, &state, WEXITED | WNOHANG | WNOWAIT) && !state.si_pid;
}
#else
static int ociso_stat(pid_t pid, const char *name, struct stat *st) {
    char path[80];
    int n = snprintf(path, sizeof path, "/proc/%d/%s", pid, name);
    return n > 0 && (size_t)n < sizeof path && !stat(path, st);
}

static int ociso_place(void) {
    struct stat a, b;
    const char *paths[] = {"root", "ns/user", "ns/mnt", "ns/pid", "ns/net",
                          "ns/uts", "ns/ipc", "ns/cgroup", "ns/time"};
    for (size_t i = 0; i < sizeof paths / sizeof *paths; ++i) {
        if (!ociso_stat(getpid(), paths[i], &a)) {
            // Kernels built without CONFIG_TIME_NS expose neither time entry.
            if (errno == ENOENT && !strcmp(paths[i], "ns/time") &&
                !ociso_stat(ociso.pid, paths[i], &b) && errno == ENOENT) continue;
            return 0;
        }
        if (!ociso_stat(ociso.pid, paths[i], &b) || !ociso_same(&a, &b)) return 0;
    }
    return ociso_stat(ociso.pid, "exe", &a) && ociso_same(&ociso.executable, &a) &&
           ociso_stat(ociso.pid, "fd/4", &a) && ociso_same(&ociso.pipe, &a) &&
           !fstat(ociso.watch, &b) && ociso_same(&ociso.pipe, &b);
}

static int ociso_executable(pid_t pid, struct stat *st) { return ociso_stat(pid, "exe", st); }

// On kernels predating pidfs, distinct pidfds can share one anon inode.
static int ociso_child(int handle) {
    char path[64], line[128];
    snprintf(path, sizeof path, "/proc/self/fdinfo/%d", handle);
    FILE *file = fopen(path, "re");
    if (!file) return 0;
    int pid = -1;
    while (fgets(line, sizeof line, file)) {
        if (sscanf(line, "Pid: %d", &pid) == 1) break;
    }
    fclose(file);
    siginfo_t info = {0};
    return pid == owner_pid && !waitid(P_PIDFD, handle, &info, WEXITED | WNOHANG | WNOWAIT) &&
           !info.si_pid;
}
#endif

static int ociso_local(void) {
    struct pollfd fds[] = {{ociso.handle, POLLIN, 0}, {ociso.watch, POLLIN, 0}};
    return ociso_place() && poll(fds, 2, 0) == 0;
}

static int ociso_key(char key[1024], const struct launch_proof *p, const char *gen) {
    if (!p || !gen || strlen(gen) != 32 || strspn(gen, "0123456789abcdef") != 32 ||
        !p->epoch || !p->space || *p->space) return 0;
    const char *ids[] = {p->instance, p->machine, p->runtime};
    for (size_t i = 0; i < 3; i++) {
        if (!ids[i] || !*ids[i] || strlen(ids[i]) > 255) return 0;
        for (const char *s = ids[i]; *s; s++) if (*s <= ' ' || *s > '~') return 0;
    }
    int n = snprintf(key, 1024, "%s\t%s\t%s\t%s\t%" PRIu64,
                     gen, p->instance, p->machine, p->runtime, p->epoch);
    return n > 0 && n < 1024;
}

static int ociso_current(const struct launch_proof *p, const char *gen) {
    char key[1024];
    ociso.live = ociso.live && owner_pid == ociso.pid && owner_handle == ociso.handle &&
                 ociso_key(key, p, gen) && !strcmp(key, ociso.key) &&
                 p->watch == ociso.watch && ociso_local();
    return ociso.live;
}

static int ociso_pin(const struct launch_proof *p, const char *gen, int handle) {
    if (ociso.attempted) return ociso.live = 0;
    ociso.attempted = 1;
    if (owner_pid <= 0 || handle < 0 || handle != owner_handle || !ociso_key(ociso.key, p, gen) ||
        p->watch < 0 || p->membership < 0 || fstat(p->watch, &ociso.pipe) ||
        !S_ISFIFO(ociso.pipe.st_mode) || !ociso_executable(owner_pid, &ociso.executable)) return 0;
    if (!ociso_child(handle)) return 0;
    ociso.pid = owner_pid;
    ociso.handle = handle;
    ociso.watch = p->watch;
    ociso.live = 1;
    return ociso_current(p, gen);
}

// Never echo writer-supplied placement. Only the next sequence number
// travels to the supervisor. The response carries the independently pinned key.
static int ociso_reply(int fd, const struct launch_proof *p, const char *gen) {
    uint64_t request;
    if (oc_packet_recv(fd, &request, sizeof request) != sizeof request ||
        !request || request != ociso.sequence + 1 || !ociso_current(p, gen)) return ociso.live = 0;
    ociso.sequence = request;
    char reply[sizeof request + sizeof ociso.key];
    size_t size = strlen(ociso.key);
    memcpy(reply, &request, sizeof request);
    memcpy(reply + sizeof request, ociso.key, size);
    if (!oc_packet_send(fd, reply, sizeof request + size)) return ociso.live = 0;
    return 1;
}
