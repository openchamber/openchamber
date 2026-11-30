#include <arpa/inet.h>
#include <fcntl.h>
#include <libproc.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/stat.h>
#include <sys/sysctl.h>
#include <unistd.h>

static int read_identity(int pid, struct proc_bsdinfo *info) {
    // Argument 1 lets libproc report zombies until their parent reaps them.
    return proc_pidinfo(pid, PROC_PIDTBSDINFO, 1, info, sizeof(*info)) == sizeof(*info)
        && info->pbi_uid == geteuid() && info->pbi_ruid == getuid();
}

static int print_identity(int pid) {
    struct proc_bsdinfo info;
    char boot[64];
    size_t length = sizeof(boot);
    if (!read_identity(pid, &info) || sysctlbyname("kern.bootsessionuuid", boot, &length, NULL, 0) < 0)
        return 1;
    printf("%c%s:%llu:%llu\n", info.pbi_status == SZOMB ? 'Z' : 'L', boot,
        (unsigned long long)info.pbi_start_tvsec, (unsigned long long)info.pbi_start_tvusec);
    return 0;
}

// Return the address families on which this PID owns a loopback-reachable
// socket in LISTEN. A missing or inaccessible listener is inconclusive.
static int listener_families(int pid, int port) {
    int capacity = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, NULL, 0);
    if (capacity <= 0 || capacity > 16 * 1024 * 1024) return 0;
    struct proc_fdinfo *files = malloc(capacity);
    if (!files) return 0;
    int bytes = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, files, capacity);
    int families = 0;
    for (int i = 0; i < bytes / (int)sizeof(*files); i++) {
        struct socket_fdinfo socket;
        if (files[i].proc_fdtype != PROX_FDTYPE_SOCKET
            || proc_pidfdinfo(pid, files[i].proc_fd, PROC_PIDFDSOCKETINFO, &socket, sizeof(socket)) != sizeof(socket)
            || socket.psi.soi_kind != SOCKINFO_TCP)
            continue;
        const struct tcp_sockinfo *tcp = &socket.psi.soi_proto.pri_tcp;
        const struct in_sockinfo *inet = &tcp->tcpsi_ini;
        if (tcp->tcpsi_state != TSI_S_LISTEN || ntohs(inet->insi_lport) != port) continue;
        uint32_t ipv4 = ntohl(inet->insi_laddr.ina_46.i46a_addr4.s_addr);
        if ((inet->insi_vflag & INI_IPV4) && (ipv4 == INADDR_LOOPBACK || ipv4 == INADDR_ANY))
            families |= INI_IPV4;
        if ((inet->insi_vflag & INI_IPV6) && (IN6_IS_ADDR_LOOPBACK(&inet->insi_laddr.ina_6)
            || IN6_IS_ADDR_UNSPECIFIED(&inet->insi_laddr.ina_6)))
            families |= INI_IPV6;
    }
    free(files);
    return families;
}

static int print_worker(int pid, int port) {
    struct proc_bsdinfo before, after;
    struct proc_vnodepathinfo cwd;
    char executable[PROC_PIDPATHINFO_MAXSIZE];
    if (!read_identity(pid, &before)
        || proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &cwd, sizeof(cwd)) != sizeof(cwd)
        || cwd.pvi_cdir.vip_path[0] == '\0'
        || proc_pidpath(pid, executable, sizeof(executable)) <= 0)
        return 1;
    int families = listener_families(pid, port);
    if (!families) return 1;

    int argmax;
    size_t length = sizeof(argmax);
    if (sysctlbyname("kern.argmax", &argmax, &length, NULL, 0) < 0 || argmax <= 0 || argmax > 1024 * 1024)
        return 1;
    length = sizeof(int) + (size_t)argmax;
    char *args = malloc(length);
    if (!args) return 1;
    int mib[] = { CTL_KERN, KERN_PROCARGS2, pid };
    if (sysctl(mib, 3, args, &length, NULL, 0) < 0 || !read_identity(pid, &after)
        || before.pbi_start_tvsec != after.pbi_start_tvsec || before.pbi_start_tvusec != after.pbi_start_tvusec) {
        free(args);
        return 1;
    }

    // The destination is a private pipe. Keep KERN_PROCARGS2's byte boundaries.
    printf("%s%c%s%c%d%c", executable, 0, cwd.pvi_cdir.vip_path, 0, families, 0);
    int written = fwrite(args, 1, length, stdout) == length;
    free(args);
    return written ? 0 : 1;
}

static int lock_registry(const char *file) {
    int fd = open(file, O_CREAT | O_RDONLY | O_NOFOLLOW, 0600);
    struct stat info;
    if (fd < 0 || fstat(fd, &info) < 0 || !S_ISREG(info.st_mode) || info.st_uid != geteuid()) return 1;
    alarm(60);
    if (flock(fd, LOCK_EX) < 0) return 1;
    alarm(0);
    if (puts("locked") < 0 || fflush(stdout) != 0) return 1;
    while (getchar() != EOF) {}
    close(fd);
    return 0;
}

int main(int argc, char **argv) {
    if (argc == 3 && strcmp(argv[1], "lock") == 0) return lock_registry(argv[2]);
    if (argc < 3) return 1;
    char *end;
    long pid = strtol(argv[2], &end, 10);
    if (*end || pid <= 1 || pid > INT32_MAX) return 1;
    if (argc == 3 && strcmp(argv[1], "identity") == 0) return print_identity((int)pid);
    if (argc == 4 && strcmp(argv[1], "worker") == 0) {
        long port = strtol(argv[3], &end, 10);
        if (!*end && port > 0 && port <= 65535) return print_worker((int)pid, (int)port);
    }
    return 1;
}
