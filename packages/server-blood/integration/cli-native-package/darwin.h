#define OC_CLI_CLIENT
#include <sys/sysctl.h>
#include "darwin-control.h"
#include "darwin_code.h"

static void pin_image(Record *rec) {
    const char *digest = owner ? OC_OWNER_HASH : OC_SERVER_HASH;
    for (size_t i = 0; i < sizeof rec->cdhash; ++i)
        if (sscanf(digest + i * 2, "%2hhx", &rec->cdhash[i]) != 1) fail("Invalid signed image identity");
}

static unsigned long long start_ticks(int pid) {
    struct proc_bsdinfo info;
    return oc_process(pid, &info) ? info.pbi_start_tvsec * 1000000ULL + info.pbi_start_tvusec : 0;
}

static bool current_directory(int pid, FileId id) {
    struct proc_vnodepathinfo paths;
    struct vinfo_stat *s = &paths.pvi_cdir.vip_vi.vi_stat;
    return proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &paths, sizeof paths) == sizeof paths &&
        equal_id(id, (FileId){s->vst_dev, s->vst_ino});
}

static bool process_folder(int pid, char out[PATH_MAX]) {
    struct proc_vnodepathinfo paths;
    if (proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &paths, sizeof paths) != sizeof paths) return false;
    paths.pvi_cdir.vip_path[sizeof paths.pvi_cdir.vip_path - 1] = 0;
    return *paths.pvi_cdir.vip_path == '/' && realpath(paths.pvi_cdir.vip_path, out) && !access(out, X_OK);
}

// See registry.h: the program file can be a newer one by now, so the signed image the process runs is compared.
static bool matches(const Record *rec) {
    struct vnode_fdinfo log;
    struct vinfo_stat *s = &log.pvi.vi_stat;
    return rec->ticks && start_ticks(rec->pid) == rec->ticks &&
        proc_pidfdinfo(rec->pid, STDERR_FILENO, PROC_PIDFDVNODEINFO, &log, sizeof log) == sizeof log &&
        equal_id(rec->log, (FileId){s->vst_dev, s->vst_ino}) && current_directory(rec->pid, rec->project) &&
        ocode_matches(rec->pid, rec->cdhash) && start_ticks(rec->pid) == rec->ticks;
}

// Relative names avoid Darwin's short sun_path limit even in a long npm prefix.
static int control_socket(int port, bool create) {
    int cwd = open(".", O_DIRECTORY|O_CLOEXEC);
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    struct sockaddr_un addr = {.sun_family=AF_UNIX, .sun_len=sizeof addr};
    snprintf(addr.sun_path, sizeof addr.sun_path, ".cli-%d.sock", port);
    if (cwd < 0 || fd < 0 || fcntl(fd, F_SETFD, FD_CLOEXEC) || fchdir(profile))
        fail("Cannot open local control socket");
    // Both profile locks are held. No journal exists yet, so an orphaned
    // socket here can only predate the launch gate or a removed instance.
    struct stat stale;
    if (create && !lstat(addr.sun_path, &stale) && S_ISSOCK(stale.st_mode) && stale.st_uid == geteuid())
        unlink(addr.sun_path);
    bool ok = create ? (!bind(fd, (struct sockaddr *)&addr, sizeof addr) && !listen(fd, 4)) :
        (oc_bounded(fd) && !connect(fd, (struct sockaddr *)&addr, sizeof addr));
    if (fchdir(cwd)) fail("Cannot restore project directory");
    close(cwd);
    if (!ok) {
        close(fd);
        return -1;
    }
    return fd;
}

static bool child_of(int child, int parent) {
    struct proc_bsdinfo info;
    return child > 1 && oc_process(child, &info) && info.pbi_ppid == (uint32_t)parent;
}

static int control_request(const Record *rec, char op) {
    int fd = control_socket(rec->port, false);
    pid_t pid;
    socklen_t len = sizeof pid;
    char hello;
    // LOCAL_PEERPID reports the last process to use the socket. Wait for
    // the daemon's greeting before checking it and the kernel start time.
    if (fd >= 0 && oc_transfer(fd, &hello, 1, 0) && hello == 'C' &&
        !getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &len) &&
        (pid == rec->pid || child_of(pid, rec->pid)) &&
        matches(rec) && oc_transfer(fd, &op, 1, 1)) return fd;
    if (fd >= 0) close(fd);
    return -1;
}

static bool accepted_fd(int pid, int server_port, int client_port) {
    int size = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, NULL, 0);
    if (size <= 0 || size > INT_MAX / 2) return false;
    struct proc_fdinfo *fds = malloc(size * 2);
    if (!fds) return false;
    int n = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, fds, size * 2);
    bool found = false;
    for (int i = 0; i < n / (int)sizeof *fds && !found; ++i) {
        struct socket_fdinfo info;
        if (fds[i].proc_fdtype != PROX_FDTYPE_SOCKET ||
            proc_pidfdinfo(pid, fds[i].proc_fd, PROC_PIDFDSOCKETINFO, &info, sizeof info) != sizeof info ||
            info.psi.soi_kind != SOCKINFO_TCP || (info.psi.soi_family != AF_INET && info.psi.soi_family != AF_INET6)) continue;
        struct in_sockinfo *ip = &info.psi.soi_proto.pri_tcp.tcpsi_ini;
        // A connection to an own address of this computer starts from the same one.
        bool same = (ip->insi_vflag & INI_IPV4) ?
            ip->insi_laddr.ina_46.i46a_addr4.s_addr == ip->insi_faddr.ina_46.i46a_addr4.s_addr :
            IN6_ARE_ADDR_EQUAL(&ip->insi_laddr.ina_6, &ip->insi_faddr.ina_6);
        found = same && ip->insi_lport == htons(server_port) && ip->insi_fport == htons(client_port);
    }
    free(fds);
    return found;
}

// Verify the accepted half before sending any HTTP request, including
// credentials. The caller rechecks the journal after this probe.
static bool accepted(int pid, int server_port, int client_port) {
    if (accepted_fd(pid, server_port, client_port)) return true;
    // A direct server records its supervisor; its worker child accepts the connection.
    int size = proc_listpids(PROC_ALL_PIDS, 0, NULL, 0);
    if (size <= 0 || size > INT_MAX / 2) return false;
    pid_t *pids = malloc((size_t)size);
    if (!pids) return false;
    int n = proc_listpids(PROC_ALL_PIDS, 0, pids, size);
    bool found = false;
    for (int i = 0; i < n / (int)sizeof *pids && !found; ++i) {
        pid_t child = pids[i];
        if (child > 1 && child != pid && child_of(child, pid))
            found = accepted_fd(child, server_port, client_port);
    }
    free(pids);
    return found;
}
