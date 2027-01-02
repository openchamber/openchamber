// Facts about processes on macOS, which has no /proc. Every target compiles this file, only macOS calls it.
#ifdef __APPLE__
#ifndef _DARWIN_C_SOURCE
#define _DARWIN_C_SOURCE
#endif
#include <arpa/inet.h>
#include <libproc.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/sysctl.h>
#include <unistd.h>

typedef struct { unsigned char *out; uint64_t size, used; } sink;

static void put(sink *to, const void *data, size_t n) {
    if (to->used + n <= to->size) memcpy(to->out + to->used, data, n);
    to->used += n;
}

static int mine(uint32_t pid, struct proc_bsdinfo *info) {
    return pid > 1 && pid <= INT_MAX
        && proc_pidinfo((int)pid, PROC_PIDTBSDINFO, 0, info, (int)sizeof *info) == (int)sizeof *info
        && info->pbi_status != SZOMB && info->pbi_uid == geteuid();
}

static void pids(sink *to) {
    int bytes = proc_listpids(PROC_ALL_PIDS, 0, NULL, 0);
    if (bytes <= 0 || bytes > INT_MAX / 2) return;
    int room = bytes + 256 * (int)sizeof(pid_t);
    pid_t *all = malloc((size_t)room);
    int got = all ? proc_listpids(PROC_ALL_PIDS, 0, all, room) : 0;
    struct proc_bsdinfo info;
    char line[16];
    for (int i = 0; i < got / (int)sizeof(pid_t); ++i)
        if (all[i] > 1 && mine((uint32_t)all[i], &info)) put(to, line, (size_t)snprintf(line, sizeof line, "%d", all[i]) + 1);
    free(all);
}

// The arguments, or the environment after them. A new title is written over the arguments and leaves
// zeros there, so their number stays and the environment begins after the last zero.
static void words(uint32_t pid, int environment, sink *to) {
    int query[] = {CTL_KERN, KERN_PROCARGS2, (int)pid}, max = 0, count;
    size_t used = sizeof max;
    if (sysctlbyname("kern.argmax", &max, &used, NULL, 0) || max <= 0 || max > 16 * 1024 * 1024) return;
    used = (size_t)max + sizeof count;
    char *all = malloc(used + 1);
    if (!all) return;
    if (!sysctl(query, 3, all, &used, NULL, 0) && used > sizeof count) {
        char *at = all + sizeof count, *end = all + used;
        *end = 0;
        memcpy(&count, all, sizeof count);
        at += strlen(at);
        while (at < end && !*at) ++at;
        char *first = at;
        while (count-- > 0 && at < end) at += strlen(at) + 1;
        if (at > end) at = end;
        if (!environment) put(to, first, (size_t)(at - first));
        else {
            while (at < end && !*at) ++at;
            // The variables end at the first empty one. What follows belongs to the loader.
            while (at < end && *at) { size_t n = strlen(at) + 1; put(to, at, n); at += n; }
        }
    }
    free(all);
}

// The open files, or the ports it listens on where loopback reaches them.
static void files(uint32_t pid, int ports, sink *to) {
    int room = proc_pidinfo((int)pid, PROC_PIDLISTFDS, 0, NULL, 0);
    if (room <= 0 || room > 16 * 1024 * 1024) return;
    struct proc_fdinfo *all = malloc((size_t)room);
    int got = all ? proc_pidinfo((int)pid, PROC_PIDLISTFDS, 0, all, room) : 0;
    for (int i = 0; i < got / (int)sizeof *all; ++i) {
        if (!ports && all[i].proc_fdtype == PROX_FDTYPE_VNODE) {
            struct vnode_fdinfowithpath file;
            if (proc_pidfdinfo((int)pid, all[i].proc_fd, PROC_PIDFDVNODEPATHINFO, &file, (int)sizeof file) != (int)sizeof file) continue;
            file.pvip.vip_path[sizeof file.pvip.vip_path - 1] = 0;
            if (file.pvip.vip_path[0]) put(to, file.pvip.vip_path, strlen(file.pvip.vip_path) + 1);
        } else if (ports && all[i].proc_fdtype == PROX_FDTYPE_SOCKET) {
            struct socket_fdinfo open;
            if (proc_pidfdinfo((int)pid, all[i].proc_fd, PROC_PIDFDSOCKETINFO, &open, (int)sizeof open) != (int)sizeof open
                || open.psi.soi_kind != SOCKINFO_TCP) continue;
            const struct tcp_sockinfo *tcp = &open.psi.soi_proto.pri_tcp;
            const struct in_sockinfo *inet = &tcp->tcpsi_ini;
            uint32_t address = ntohl(inet->insi_laddr.ina_46.i46a_addr4.s_addr);
            if (tcp->tcpsi_state != TSI_S_LISTEN || !(inet->insi_vflag & INI_IPV4)
                || (address != INADDR_LOOPBACK && address != INADDR_ANY)) continue;
            char line[16];
            put(to, line, (size_t)snprintf(line, sizeof line, "%u", (unsigned)ntohs((uint16_t)inet->insi_lport)) + 1);
        }
    }
    free(all);
}

// Words that end with a zero, for one kind of question. Returns the length needed and writes only what fits.
uint64_t ocprocess_facts(uint32_t pid, uint32_t kind, unsigned char *out, uint64_t size) {
    sink to = {out, size, 0};
    struct proc_bsdinfo info;
    if (kind == 0) { pids(&to); return to.used; }
    if (!mine(pid, &info)) return 0;
    if (kind == 1) {
        // As in /proc/PID/stat: the state, the parent, the group.
        char line[48];
        put(&to, line, (size_t)snprintf(line, sizeof line, "R%c%u%c%u", 0, info.pbi_ppid, 0, info.pbi_pgid) + 1);
    } else if (kind == 2 || kind == 3) words(pid, kind == 3, &to);
    else if (kind == 4) {
        struct proc_vnodepathinfo at;
        if (proc_pidinfo((int)pid, PROC_PIDVNODEPATHINFO, 0, &at, (int)sizeof at) != (int)sizeof at) return 0;
        at.pvi_cdir.vip_path[sizeof at.pvi_cdir.vip_path - 1] = 0;
        put(&to, at.pvi_cdir.vip_path, strlen(at.pvi_cdir.vip_path) + 1);
    } else files(pid, kind == 6, &to);
    return to.used;
}

// A descriptor that becomes readable when this process ends, as a pidfd does. It names the process for good.
int32_t ocprocess_hold(uint32_t pid) {
    if (pid < 2 || pid > INT_MAX) return -1;
    int queue = kqueue();
    if (queue < 0) return -1;
    struct kevent ask;
    EV_SET(&ask, pid, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT, 0, NULL);
    struct proc_bsdinfo info;
    if (kevent(queue, &ask, 1, NULL, 0, NULL) < 0 || !mine(pid, &info)) { close(queue); return -1; }
    return queue;
}
#else
typedef int ocprocess_darwin_only;
#endif
