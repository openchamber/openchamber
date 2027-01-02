#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <ftw.h>
#include <limits.h>
#include <netdb.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#ifdef __APPLE__
#include <CommonCrypto/CommonDigest.h>
#include "local.h"
#include "process.h"
#if __has_include("darwin-control.h")
#define OC_CLI_OWNER
#include "darwin-control.h"
#endif
#else
#include <openssl/evp.h>
#include <sys/prctl.h>
#include "../../linux-floor.h"
#endif

// Single-threaded launcher. The only inherited descriptor for a child
// beyond stdio is the server end of the private installation channel.
static int rootfd = -1, profilefd = -1, channel = -1, logs = -1;
static pid_t server = -1, installer = -1;
static char root[PATH_MAX], stage[PATH_MAX];
static int global_npm;
static char retained[PATH_MAX];
static struct stat active;
static char last_feed[1024] = "{}\n";
static int last_exit = -1;
static int64_t crash_times[32];
static int crash_count;
static volatile sig_atomic_t closing;
static void shutdown_requested(int sig) { (void)sig; closing = 1; }
int32_t npmio_live(void) { return !closing; }

#ifdef __APPLE__
// Fixed places where the Node installer and Homebrew put npm. Neither the
// environment nor a request can choose the program that installs a release.
#ifndef OC_NPM_DIRS
#define OC_NPM_DIRS "/usr/local/bin", "/opt/homebrew/bin"
#endif
static int lease = -1; // The npm guardian ends npm once this closes.
typedef CC_SHA256_CTX sha_t;
static int sha_start(sha_t *s) { return CC_SHA256_Init(s); }
static int sha_add(sha_t *s, const void *p, size_t n) { return CC_SHA256_Update(s, p, (CC_LONG)n); }
static int sha_end(sha_t *s, unsigned char out[32]) { return CC_SHA256_Final(out, s); }
static ssize_t channel_send(const void *p, size_t n) { return oc_local_send(channel, p, n); }
#else
static ssize_t channel_send(const void *p, size_t n) { return send(channel, p, n, MSG_DONTWAIT | MSG_NOSIGNAL); }
#endif

static int64_t now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

static int text(char *dst, size_t cap, const char *src, uint64_t len) {
    if (!len || len >= cap || memchr(src, 0, len)) return 0;
    memcpy(dst, src, len);
    dst[len] = 0;
    return 1;
}

static int owned(const char *path) {
    char actual[PATH_MAX];
    struct stat s;
    return realpath(path, actual) && !strcmp(path, actual) &&
        !lstat(path, &s) && S_ISDIR(s.st_mode) && !(s.st_mode & 077) && s.st_uid == geteuid();
}

static int real_directory(const char *path) {
    char actual[PATH_MAX];
    struct stat s;
    return realpath(path, actual) && !strcmp(path, actual) && !lstat(path, &s) && S_ISDIR(s.st_mode);
}

int32_t npmio_directory(const char *p, uint64_t n) {
    char path[PATH_MAX];
    return text(path, sizeof(path), p, n) && owned(path);
}

int32_t npmio_executable(const char *p, uint64_t n) {
    char path[PATH_MAX];
    struct stat s;
    return text(path, sizeof(path), p, n) && !lstat(path, &s) &&
        S_ISREG(s.st_mode) && !access(path, X_OK);
}

uint64_t npmio_canonical(const char *p, uint64_t n, char *out, uint64_t cap) {
    char path[PATH_MAX], real[PATH_MAX];
    if (!text(path, sizeof(path), p, n) || !realpath(path, real) || strlen(real) > cap) return 0;
    memcpy(out, real, strlen(real));
    return strlen(real);
}

int32_t npmio_init(const char *r, uint64_t nr, const char *p, uint64_t np, int32_t registry) {
    char path[PATH_MAX];
    struct stat s;
    const char *token = getenv("OPENCHAMBER_LOCAL_TOKEN");
    if (!token || !*token || strpbrk(token, "\r\n") || getenv("OPENCHAMBER_HANDOFF") ||
        !text(root, sizeof(root), r, nr) || !text(path, sizeof(path), p, np) ||
        !(registry ? real_directory(path) : owned(path)) || !strcmp(root, path)) return 0;
    global_npm = registry;
    if (registry) {
#ifdef __linux__
        // Whoever may run npm install -g here may also run this package.
        if (!real_directory(root) || access(root,W_OK)) return 0;
#else
        return 0;
#endif
    } else if (!owned(root)) return 0;
    rootfd = open(root, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    profilefd = open(path, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (rootfd < 0 || profilefd < 0) return 0;
    if (registry) {
        if (fstatat(rootfd,"web",&active,AT_SYMLINK_NOFOLLOW) || !S_ISDIR(active.st_mode)) return 0;
    } else if (fstatat(rootfd, "owner.json", &s, AT_SYMLINK_NOFOLLOW) ||
        !S_ISREG(s.st_mode) || s.st_uid != geteuid() || (s.st_mode & 077) || s.st_nlink != 1) return 0;
    struct sigaction action = {.sa_handler = shutdown_requested};
    sigemptyset(&action.sa_mask);
    return !sigaction(SIGTERM, &action, NULL) && !sigaction(SIGINT, &action, NULL);
}

int32_t npmio_exchange(void) {
#ifdef __linux__
    struct stat s, next;
    const char *path = "lib/node_modules/@openchamber/web";
    if (!global_npm || !*stage) return 0;
    int fd = open(stage,O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (fd < 0) return 0;
    int ok = !fstatat(rootfd,"web",&s,AT_SYMLINK_NOFOLLOW) &&
        s.st_ino == active.st_ino && s.st_dev == active.st_dev &&
        !fstatat(fd,path,&next,AT_SYMLINK_NOFOLLOW) && S_ISDIR(next.st_mode) &&
        !renameat2(fd,path,rootfd,"web",RENAME_EXCHANGE);
    if (ok) active = next;
    close(fd);
    return ok;
#else
    return 0;
#endif
}

int32_t npmio_lock(int32_t take) {
    return global_npm && !flock(rootfd,take ? LOCK_EX|LOCK_NB : LOCK_UN);
}

int32_t npmio_feed(const char *body, uint64_t size) {
    if (!size || size >= sizeof last_feed-1 || memchr(body,'\n',size)) return 0;
    memcpy(last_feed,body,size);
    last_feed[size] = '\n';
    last_feed[size+1] = 0;
    return channel_send(last_feed,size+1) == (ssize_t)size+1;
}

#ifdef __linux__
// The package ships its own launcher at this path for installs whose scripts
// npm blocks. dir is the staged package, before the exchange.
static int link_cli(int dir, const char *link) {
    if (mkdirat(dir,"bin",0755) && errno != EEXIST) return 0;
    int bin = openat(dir,"bin",O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (bin < 0) return 0;
    int ok = (!unlinkat(bin,"openchamber.exe",0) || errno == ENOENT) && !symlinkat(link,bin,"openchamber.exe");
    close(bin);
    return ok;
}
#endif

int32_t npmio_link(const char *p, uint64_t n, const char *sha, uint64_t len) {
#ifdef __linux__
    char name[128], path[PATH_MAX], link[PATH_MAX], hex[65];
    if (!global_npm || !*stage || len != 64 || !text(name,sizeof name,p,n) ||
        snprintf(path,sizeof path,"%s/lib/node_modules/@openchamber/web",stage) >= PATH_MAX) return 0;
    int dir = open(path,O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (dir < 0) return 0;
    snprintf(link,sizeof link,"../node_modules/%s/bin/openchamber",name);
    int fd = openat(dir,link+3,O_RDONLY|O_NOFOLLOW|O_CLOEXEC|O_NONBLOCK);
    struct stat s;
    unsigned char buf[65536], digest[32];
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    int ok = fd >= 0 && !fstat(fd,&s) && S_ISREG(s.st_mode) && (s.st_mode & 0100) &&
        ctx && EVP_DigestInit_ex(ctx,EVP_sha256(),NULL);
    while (ok) {
        ssize_t count = read(fd,buf,sizeof buf);
        if (!count) break;
        ok = count > 0 && EVP_DigestUpdate(ctx,buf,count);
    }
    if (fd >= 0) close(fd);
    ok = ok && EVP_DigestFinal_ex(ctx,digest,NULL);
    EVP_MD_CTX_free(ctx);
    if (ok) {
        for (int i=0;i<32;i++) snprintf(hex+2*i,3,"%02x",digest[i]);
        ok = !memcmp(hex,sha,64) && link_cli(dir,link);
    }
    close(dir);
    return ok;
#else
    (void)p; (void)n; (void)sha; (void)len;
    return 0;
#endif
}

int32_t npmio_marker(int32_t failed) {
    const char *name = "update-install.failed";
    if (!failed) return !unlinkat(profilefd, name, 0) || errno == ENOENT;
    int fd = openat(profilefd, name, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC | O_NOFOLLOW, 0600);
    return fd >= 0 && !close(fd);
}

static int remove_entry(const char *path, const struct stat *st, int type, struct FTW *info) {
    (void)st; (void)type; (void)info;
    return remove(path);
}

int32_t npmio_discard(void) {
    if (!*stage) return 1;
    if (nftw(stage, remove_entry, 32, FTW_DEPTH | FTW_PHYS | FTW_MOUNT)) return 0;
    *stage = 0;
    return 1;
}

// Keep the inode of the running owner discoverable by status and stop.
void npmio_keep(void) {
    if (!*retained) { strcpy(retained,stage); *stage = 0; }
    else npmio_discard();
}

void npmio_finish(void) {
    if (*retained) nftw(retained,remove_entry,32,FTW_DEPTH | FTW_PHYS | FTW_MOUNT);
}

uint64_t npmio_temp(char *out, uint64_t cap) {
    char path[PATH_MAX];
    if (*stage || strlen(root) + 32 >= sizeof(path) || strlen(root) + 32 >= cap) return 0;
    snprintf(path, sizeof(path), "%s/release-XXXXXX", root);
    if (!mkdtemp(path)) return 0;
    strcpy(stage, path);
    memcpy(out, path, strlen(path));
    return strlen(path);
}

int32_t npmio_select(void) {
    char link[64];
    if (!*stage || !owned(stage)) return 0;
    snprintf(link, sizeof(link), ".next-%s", strrchr(stage, '/') + 1);
    if (symlinkat(stage, rootfd, link)) return 0;
    if (renameat(rootfd, link, rootfd, "current")) {
        unlinkat(rootfd, link, 0);
        return 0;
    }
    *stage = 0;
    return 1;
}

int32_t npmio_answer(int32_t accept) {
    return channel_send(accept ? "1" : "0", 1) == 1;
}

// The server serializes submissions and allows two seconds for an ACK.
// While installing, explicitly refuse duplicates instead of queuing them.
static int receive_line(char *out, size_t cap) {
    char line[129];
    ssize_t n = recv(channel, line, sizeof(line), MSG_PEEK | MSG_DONTWAIT);
    if (n < 0 && (errno == EAGAIN || errno == EINTR)) return 0;
    if (n <= 0) return -1;
    char *end = memchr(line, '\n', n);
    if (!end) return n == sizeof(line) ? -1 : 0;
    size_t size = (size_t)(end - line);
    if (!size || size > cap || recv(channel, line, size+1, MSG_DONTWAIT) != (ssize_t)size+1) return -1;
    memcpy(out, line, size);
    return (int)size;
}

static void service_busy(int ms) {
    struct pollfd fds[] = {{channel,POLLIN,0}, {logs,POLLIN,0}};
    if (poll(fds, 2, ms) <= 0) return;
    char buf[4096];
    if (fds[1].revents & POLLIN) {
        ssize_t got = read(logs, buf, sizeof(buf));
        if (got > 0) { ssize_t ignored = write(2, buf, (size_t)got); (void)ignored; }
    }
    if (fds[0].revents & POLLIN) {
        int n = receive_line(buf, sizeof(buf));
        if (global_npm && n == 6 && (!memcmp(buf,"latest",6) || !memcmp(buf,"canary",6)))
            channel_send(last_feed,strlen(last_feed));
        else if (n > 0) npmio_answer(0);
    }
}

#ifdef __APPLE__
// Do not depend on poll alone to report that the server has gone.
static int server_ended(void) {
    siginfo_t info = {0};
    return waitid(P_PID, (id_t)server, &info, WEXITED | WNOHANG | WNOWAIT) || info.si_pid;
}
#else
static int server_ended(void) { return 0; }
#endif

// Forward all log text already waiting. The server's last trap line can still
// be in the pipe when its channel hangs up.
static void forward_logs(void) {
    if (logs < 0) return;
    for (;;) {
        struct pollfd fd = {logs,POLLIN,0};
        if (poll(&fd,1,0) <= 0 || !(fd.revents & POLLIN)) return;
        char buf[4096];
        ssize_t got = read(logs, buf, sizeof(buf));
        if (got <= 0) return;
        ssize_t ignored = write(2, buf, (size_t)got);
        (void)ignored;
    }
}

uint64_t npmio_next(char *out, uint64_t cap) {
    while (!closing && server > 0) {
#ifdef OC_CLI_OWNER
        struct pollfd control = {oc_control,POLLIN,0};
        if (poll(&control,1,0) > 0 && (control.revents & POLLIN) && oc_control_stop()) {
            closing = 1;
            break;
        }
#endif
        struct pollfd fds[] = {{channel,POLLIN,0},{logs,POLLIN,0}};
        if ((poll(fds, 2, 500) < 0 && errno != EINTR) || server_ended()) {
            forward_logs();
            break;
        }
        if (fds[1].revents & POLLIN) forward_logs();
        if (fds[0].revents & (POLLHUP | POLLERR)) {
            forward_logs();
            break;
        }
        if (fds[0].revents & POLLIN) {
            int n = receive_line(out, cap);
            if (n) return n > 0 ? (uint64_t)n : 0;
        }
    }
    forward_logs();
    return 0;
}

static int write_all(int fd, const char *p, size_t n) {
    while (n && !closing) {
        ssize_t count = write(fd, p, n);
        if (count <= 0) return 0;
        p += count;
        n -= count;
    }
    return !n;
}

int32_t npmio_snapshot(const char *file, uint64_t len, const char *sha, uint64_t size) {
    char path[PATH_MAX], buf[65536], hex[65];
    struct stat s;
    if (!*stage || size != 64 || !text(path,sizeof(path),file,len) || path[0] != '/') return 0;
    int in = open(path, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW);
    if (in < 0) return 0;
    snprintf(path, sizeof(path), "%s/package.tgz", stage);
    int out = open(path, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
#ifdef __APPLE__
    sha_t ctx;
    int hashing = sha_start(&ctx);
    int ok = hashing && out >= 0 && !fstat(in,&s) && S_ISREG(s.st_mode);
#else
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    int ok = out >= 0 && !fstat(in,&s) && S_ISREG(s.st_mode) &&
        ctx && EVP_DigestInit_ex(ctx, EVP_sha256(), NULL);
#endif
    int64_t check = now();
    while (ok && !closing) {
        ssize_t n = read(in, buf, sizeof(buf));
        if (!n) break;
#ifdef __APPLE__
        ok = n > 0 && sha_add(&ctx,buf,n) && write_all(out,buf,n);
#else
        ok = n > 0 && EVP_DigestUpdate(ctx,buf,n) && write_all(out,buf,n);
#endif
        if (now() - check >= 100) { service_busy(0); check = now(); }
    }
    unsigned char digest[32];
#ifdef __APPLE__
    if (!sha_end(&ctx,digest) || closing) ok = 0;
#else
    ok = ok && !closing && EVP_DigestFinal_ex(ctx,digest,NULL);
    EVP_MD_CTX_free(ctx);
#endif
    close(in);
    if (out >= 0 && close(out)) ok = 0;
    if (!ok) return 0;
    for (int i = 0; i < 32; ++i) snprintf(hex+2*i,3,"%02x",digest[i]);
    return !memcmp(hex,sha,64);
}

#ifdef __APPLE__
// Darwin has no parent-death signal. The alarm survives exec and ends a
// server that never attaches to this owner. Attaching replaces it.
static int child_bind(void) {
    sigset_t alarms;
    if (signal(SIGALRM, SIG_DFL) == SIG_ERR || sigemptyset(&alarms) || sigaddset(&alarms, SIGALRM) ||
        sigprocmask(SIG_UNBLOCK, &alarms, NULL)) return -1;
    alarm(OC_UNGUARDED);
    return 0;
}
static int close_from(int first) { return oc_close_from(first); }
static int make_pipe(int fds[2]) { return oc_pipe(fds, 0); }
static int make_pair(int fds[2]) {
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, fds)) return -1;
    if (!fcntl(fds[0], F_SETFD, FD_CLOEXEC) && !fcntl(fds[1], F_SETFD, FD_CLOEXEC)) return 0;
    close(fds[0]);
    close(fds[1]);
    return -1;
}
#else
static int child_bind(void) { return prctl(PR_SET_PDEATHSIG, SIGKILL); }
static int close_from(int first) { return oc_close_range((unsigned)first, 0); }
static int make_pipe(int fds[2]) { return pipe2(fds, O_CLOEXEC); }
static int make_pair(int fds[2]) { return socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, fds); }
#endif

static void child_setup(pid_t parent) {
    if (child_bind() || getppid() != parent) _exit(126);
    signal(SIGINT, SIG_DFL);
    signal(SIGTERM, SIG_DFL);
    int fd = open("/dev/null", O_RDWR);
    if (fd < 0 || dup2(fd,0) < 0 || dup2(fd,1) < 0) _exit(126);
    close(fd);
}

#ifdef __APPLE__
static int trusted(const char *path) {
    struct stat s;
    return !lstat(path, &s) && S_ISREG(s.st_mode) && (s.st_uid == 0 || s.st_uid == geteuid()) &&
        !(s.st_mode & (S_IWGRP | S_IWOTH));
}

// Resolve npm to its script and run it with the Node beside it. Its own
// "env node" line would search PATH.
static int find_npm(char node[PATH_MAX], char script[PATH_MAX], char search[PATH_MAX]) {
    static const char *const dirs[] = {OC_NPM_DIRS}, tail[] = "/npm-cli.js";
    for (size_t i = 0; i < sizeof(dirs) / sizeof(*dirs); i++) {
        char path[PATH_MAX];
        if (snprintf(path, sizeof(path), "%s/node", dirs[i]) >= (int)sizeof(path) || !realpath(path, node) ||
            snprintf(path, sizeof(path), "%s/npm", dirs[i]) >= (int)sizeof(path) || !realpath(path, script)) continue;
        size_t n = strlen(script);
        if (n < sizeof(tail) || strcmp(script + n - sizeof(tail) + 1, tail) ||
            !trusted(node) || access(node, X_OK) || !trusted(script)) continue;
        return snprintf(search, PATH_MAX, "PATH=%s:/usr/bin:/bin", dirs[i]) < PATH_MAX;
    }
    return 0;
}

// npm cannot watch this owner, so a guardian does. It holds only the lease,
// outlives npm to collect it, and leaves with the same result.
static void guard_npm(int held, char *const argv[], char *const env[]) {
    signal(SIGINT, SIG_IGN);
    signal(SIGTERM, SIG_IGN);
    signal(SIGHUP, SIG_IGN);
    alarm(0);
    if (dup2(held, 3) < 0 || fcntl(3, F_SETFD, FD_CLOEXEC) || fcntl(3, F_SETFL, O_NONBLOCK) ||
        close_from(4)) _exit(126);
    pid_t pid = fork();
    if (pid < 0) _exit(126);
    if (!pid) {
        signal(SIGINT, SIG_DFL);
        signal(SIGTERM, SIG_DFL);
        signal(SIGHUP, SIG_DFL);
        if (setpgid(0, 0) || chdir(stage)) _exit(126);
        execve(argv[0], argv, env);
        _exit(127);
    }
    setpgid(pid, pid);
    for (;;) {
        siginfo_t info = {0};
        if (waitid(P_PID, (id_t)pid, &info, WEXITED | WNOHANG | WNOWAIT) ? errno != EINTR : info.si_pid) break;
        // Darwin poll can miss EOF on a pipe. Read before every wait.
        char byte;
        ssize_t n = read(3, &byte, 1);
        if (n >= 0 || (errno != EAGAIN && errno != EINTR)) break;
        struct pollfd p = {3, POLLIN, 0};
        poll(&p, 1, 20);
    }
    // Nothing npm started may write into the release after this point.
    // The number stays reserved until waitpid.
    kill(-pid, SIGKILL);
    kill(pid, SIGKILL);
    int status;
    pid_t done;
    do done = waitpid(pid, &status, 0); while (done < 0 && errno == EINTR);
    if (done != pid) _exit(126);
    if (WIFSIGNALED(status) && WTERMSIG(status) == SIGKILL) kill(getpid(), SIGKILL);
    _exit(WIFEXITED(status) ? WEXITSTATUS(status) : 125);
}

int32_t npmio_install(const char *spec, uint64_t size, int32_t view) {
    (void)spec; (void)size; (void)view;
    char node[PATH_MAX], script[PATH_MAX], search[PATH_MAX], home[PATH_MAX + 5];
    if (!*stage || closing || installer > 0) return 0;
    if (!find_npm(node, script, search)) {
        fprintf(stderr, "Update npm not found\n");
        return 0;
    }
    snprintf(home, sizeof(home), "HOME=%s", stage);
    char *argv[] = {node, script, "install", "-g", "--prefix", stage, "--offline", "--ignore-scripts",
                    "--no-audit", "--no-fund", "--update-notifier=false", "./package.tgz", NULL};
    char *env[] = {home, search, "npm_config_userconfig=/dev/null", "npm_config_globalconfig=./npmrc",
                   "npm_config_cache=./cache", NULL};
    int pair[2];
    if (make_pipe(pair)) return 0;
    pid_t parent = getpid();
    installer = fork();
    if (!installer) {
        child_setup(parent);
        if (dup2(0, 2) < 0) _exit(126);
        guard_npm(pair[0], argv, env);
    }
    close(pair[0]);
    lease = pair[1];
    if (installer < 0) { close(lease); lease = -1; }
    return installer > 0;
}
// The guardian kills and collects npm first, so its exit means npm is gone.
static void installer_end(void) { close(lease); lease = -1; }
static void installer_done(void) { if (lease >= 0) installer_end(); }
#else
static void installer_end(void) { kill(installer, SIGKILL); }
static void installer_done(void) {}
int32_t npmio_install(const char *spec, uint64_t size, int32_t view) {
    char target[160];
    if (global_npm && !text(target,sizeof target,spec,size)) return 0;
    if (!*stage || closing || installer > 0) return 0;
    pid_t parent = getpid();
    installer = fork();
    if (!installer) {
        child_setup(parent);
        if (dup2(0,2) < 0 || chdir(stage) || clearenv() ||
            setenv("HOME",stage,1) || setenv("PATH","/usr/bin:/bin",1) ||
            setenv("npm_config_userconfig","/dev/null",1) || setenv("npm_config_globalconfig","./npmrc",1) ||
            setenv("npm_config_cache","./cache",1)) _exit(126);
        if (close_from(3)) _exit(126);
        if (global_npm) {
            if (setenv("npm_config_registry","https://registry.npmjs.org/",1) ||
                setenv("npm_config_cafile","/etc/ssl/certs/ca-certificates.crt",1) ||
                setenv("npm_config_update_notifier","false",1) ||
                setenv("npm_config_fetch_retries","0",1)) _exit(126);
            if (view) {
                int fd = open("metadata",O_WRONLY|O_CREAT|O_EXCL,0600);
                if (fd < 0 || dup2(fd,1) < 0) _exit(126);
                close(fd);
                execl("/usr/bin/npm","npm","view","--json","--fetch-timeout=7000",target,
                    "version","engines","dist","cliHashes",(char *)NULL);
            } else {
                if (mkdir("lib",0700)) _exit(126);
                execl("/usr/bin/npm","npm","install","--prefix","./lib","--install-strategy=nested",
                    "--ignore-scripts","--no-bin-links","--no-audit","--no-fund","--save-exact",target,(char *)NULL);
            }
            _exit(127);
        }
        execl("/usr/bin/npm","npm","install","-g","--prefix",stage,"--offline","--ignore-scripts",
              "--no-audit","--no-fund","--update-notifier=false","./package.tgz",(char *)NULL);
        _exit(127);
    }
    return installer > 0;
}
#endif

int32_t npmio_wait(uint64_t ms) {
    if (installer <= 0) return 0;
    int status = 0, expired = 0;
    int64_t start = now();
    for (;;) {
        pid_t done = waitpid(installer,&status,WNOHANG);
        if (done == installer) break;
        if (done < 0 && errno != EINTR) { installer_done(); installer = -1; return 0; }
        if (closing || now()-start >= (int64_t)ms) {
            expired = !closing;
            installer_end();
            do { done = waitpid(installer,&status,0); } while (done < 0 && errno == EINTR);
            if (done != installer) { installer = -1; return 0; }
            break;
        }
        service_busy(50);
    }
    installer_done();
    installer = -1;
    if (closing || expired || !WIFEXITED(status) || WEXITSTATUS(status)) {
        fprintf(stderr,"Update npm %s: elapsed=%lldms limit=%llums signal=%s code=%d\n",
                expired ? "timeout" : "failed",(long long)(now()-start),(unsigned long long)ms,
                WIFSIGNALED(status) ? (WTERMSIG(status)==SIGKILL ? "SIGKILL":"other") : "-",
                WIFEXITED(status) ? WEXITSTATUS(status) : -1);
        return 0;
    }
    char path[PATH_MAX];
    snprintf(path,sizeof(path),"%s/package.tgz",stage);
    if (!global_npm && unlink(path)) return 0;
    snprintf(path,sizeof(path),"%s/cache",stage);
    return !nftw(path,remove_entry,32,FTW_DEPTH | FTW_PHYS | FTW_MOUNT) || errno == ENOENT;
}

int32_t npmio_stop(void) {
    if (server <= 0) return 1;
    kill(server, SIGTERM);
    int64_t deadline = now() + 5000;
    int status = 0, code = -1;
    for (;;) {
        pid_t result = waitpid(server,&status,WNOHANG);
        if (result == server) {
            code = WIFEXITED(status) ? WEXITSTATUS(status) : WIFSIGNALED(status) ? 128 + WTERMSIG(status) : 1;
            break;
        }
        if (result < 0 && errno == ECHILD) break;
        if (now() >= deadline) {
            kill(server,SIGKILL);
            while (waitpid(server,&status,0) < 0 && errno == EINTR) {}
            code = WIFEXITED(status) ? WEXITSTATUS(status) : WIFSIGNALED(status) ? 128 + WTERMSIG(status) : 1;
            break;
        }
        // A final update-status request can be waiting for our tag reply.
        // Let it drain before the server shuts down its managed children.
        if (global_npm) service_busy(0);
        usleep(10000);
    }
    last_exit = code;
    close(channel);
    close(logs);
    server = channel = logs = -1;
    return 1;
}

int32_t npmio_last_code(void) { return last_exit; }

// 0: deliberate or fatal end, 1: restart, 2: too many crashes in 60 seconds.
int32_t npmio_crash(void) {
    int code = last_exit;
    last_exit = -1;
    if (code < 0 || code == 0 || code == 75 || code == 78 || code == 2) return 0;
    if (code == 129 || code == 130 || code == 131 || code == 140 || code == 143 || code == 159) return 0;
    int64_t at = now();
    int kept = 0;
    for (int i = 0; i < crash_count; i++)
        if (at - crash_times[i] < 60000) crash_times[kept++] = crash_times[i];
    crash_count = kept;
    crash_times[crash_count++] = at;
    if (crash_count > 10) {
        fprintf(stderr, "OpenChamber server crashed %d times in 60 seconds (exit code %d); stopping\n", crash_count, code);
        return 2;
    }
    fprintf(stderr, "OpenChamber server crashed (exit code %d); restarting (%d of 10 in 60 seconds)\n", code, crash_count);
    return 1;
}

// The address of the launch as the server names it, a URL host.
static char listen_host[280];

// The port of a readiness line, 0 for any other text.
static unsigned listening(const char *line) {
    const char start[] = "Listening on http://";
    if (strncmp(line,start,sizeof(start)-1)) return 0;
    line += sizeof(start)-1;
    const char *port = strrchr(line,':');
    if (!port || port == line || (size_t)(port-line) >= sizeof(listen_host) ||
        strspn(port+1,"0123456789") != strlen(port+1) || strlen(port+1) > 5) return 0;
    unsigned bound = (unsigned)strtoul(port+1,NULL,10);
    if (!bound || bound > 65535) return 0;
    snprintf(listen_host,sizeof(listen_host),"%.*s",(int)(port-line),line);
    return bound;
}

uint64_t npmio_address(char *out, uint64_t cap) {
    size_t n = strlen(listen_host);
    if (!n || n > cap) return 0;
    memcpy(out,listen_host,n);
    return n;
}

// The server this process started, on the one address it listens on.
static int dial(uint64_t port) {
    char host[sizeof(listen_host)], service[16];
    size_t n = strlen(listen_host);
    int wrapped = n > 2 && *listen_host == '[';
    snprintf(host,sizeof(host),"%.*s",(int)(wrapped ? n-2 : n),listen_host+wrapped);
    if (!strcmp(host,"0.0.0.0") || !strcmp(host,"::")) strcpy(host,"127.0.0.1");
    snprintf(service,sizeof(service),"%llu",(unsigned long long)port);
    struct addrinfo hints = {.ai_socktype=SOCK_STREAM}, *list = NULL;
    if (getaddrinfo(host,service,&hints,&list) || !list) return -1;
#ifdef __APPLE__
    int fd = socket(list->ai_family,SOCK_STREAM,0);
#else
    int fd = socket(list->ai_family,SOCK_STREAM | SOCK_CLOEXEC,0);
#endif
    struct timeval limit = {5,0};
    if (fd >= 0 && (setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&limit,sizeof(limit)) ||
        connect(fd,list->ai_addr,list->ai_addrlen))) { close(fd); fd = -1; }
    freeaddrinfo(list);
    return fd;
}

uint64_t npmio_start(const char *p, uint64_t np, const char *v, uint64_t nv, uint64_t port, int32_t mode) {
    char pkg[PATH_MAX], version[128], path[PATH_MAX], arg[16], line[256];
    if (closing || server > 0 || !text(pkg,sizeof(pkg),p,np) || np+32 >= sizeof(pkg) ||
        !text(version,sizeof(version),v,nv) || port > 65535) return 0;
    int pair[2], pipefd[2];
    if (make_pair(pair)) return 0;
    if (make_pipe(pipefd)) { close(pair[0]); close(pair[1]); return 0; }
    pid_t parent = getpid();
    server = fork();
    if (!server) {
        child_setup(parent);
        if (dup2(pipefd[1],2) < 0 || dup2(pair[1],3) < 0 || fcntl(3,F_SETFD,0) ||
            setenv("OPENCHAMBER_VERSION",version,1) || setenv("OPENCHAMBER_UPDATE_OWNER","1",1)) _exit(126);
        if (close_from(4)) _exit(126);
        if (getenv("OPENCHAMBER_LOCAL_DIST")) {
            snprintf(path,sizeof(path),"%s/dist",pkg);
            if (setenv("OPENCHAMBER_LOCAL_DIST",path,1)) _exit(126);
        }
        snprintf(path,sizeof(path),"%s/bin/openchamber-server",pkg);
        snprintf(arg,sizeof(arg),"%llu",(unsigned long long)port);
        execl(path,path,"--port",arg,(char *)NULL);
        _exit(127);
    }
    close(pair[1]);
    close(pipefd[1]);
    if (server < 0) { close(pair[0]); close(pipefd[0]); return 0; }
    channel = pair[0];
    logs = pipefd[0];
    char greeting = '0' + mode;
    int64_t deadline = now() + 15000;
#ifdef __APPLE__
    if (channel_send(&greeting,1) == 1) {
#else
    if (send(channel,&greeting,1,MSG_NOSIGNAL) == 1) {
#endif
        // Recovery of a previous managed process can log before readiness.
        // Only a complete line counts, even after an oversized diagnostic.
        size_t n = 0;
        while (!closing) {
            int left = (int)(deadline - now());
            struct pollfd fd = {logs,POLLIN,0};
            char chunk[1024];
            if (left <= 0 || poll(&fd,1,left) != 1) break;
            ssize_t count = read(logs,chunk,sizeof(chunk));
            if (count <= 0) break;
            for (ssize_t i = 0; i < count; ++i) {
                if (chunk[i] != '\n') {
                    if (n < sizeof(line)) line[n++] = chunk[i];
                    continue;
                }
                if (n < sizeof(line) && !memchr(line,0,n)) {
                    line[n] = 0;
                    unsigned bound = listening(line);
                    if (!bound) {
                        ssize_t ignored = write(2, line, n);
                        (void)ignored;
                        ignored = write(2, "\n", 1);
                        (void)ignored;
                    }
                    if (bound && (!port || port == bound)) return bound;
                }
                n = 0;
            }
        }
    }
    npmio_stop();
    return 0;
}

// Probe the port reported on the child-only pipe. No redirects, proxies
// or external host resolution. Pass only the bounded JSON body to Blood.
uint64_t npmio_probe(uint64_t port, char *out, uint64_t cap) {
    if (!port || port > 65535 || closing) return 0;
    char request[8192];
    int size = snprintf(request,sizeof(request),
        "GET /api/openchamber/update-check?appType=owner HTTP/1.1\r\nHost: 127.0.0.1:%llu\r\n"
        "Authorization: Bearer %s\r\nConnection: close\r\nAccept: application/json\r\n\r\n",
        (unsigned long long)port,getenv("OPENCHAMBER_LOCAL_TOKEN"));
    if (size <= 0 || (size_t)size >= sizeof(request)) return 0;
    int fd = dial(port);
    if (fd < 0) return 0;
#ifdef __APPLE__
    int on = 1, flags = 0;
    if (setsockopt(fd,SOL_SOCKET,SO_NOSIGPIPE,&on,sizeof(on))) { close(fd); return 0; }
    if (fcntl(fd,F_SETFD,FD_CLOEXEC)) { close(fd); return 0; }
#else
    int flags = MSG_NOSIGNAL;
#endif
    int64_t deadline = now()+5000;
    size_t total = 0;
    if (send(fd,request,size,flags)==size) {
        while (!closing && total+1 < cap) {
            struct pollfd p = {fd,POLLIN,0};
            int left = (int)(deadline-now());
            if (left <= 0 || poll(&p,1,left) != 1) break;
            ssize_t n = recv(fd,out+total,cap-total-1,MSG_DONTWAIT);
            if (n <= 0) break;
            total += n;
        }
    }
    close(fd);
    out[total] = 0;
    if (strncmp(out,"HTTP/1.1 200 ",13)) return 0;
    char *end = strstr(out,"\r\n\r\n");
    if (!end) return 0;
    size_t length = total - (end+4-out);
    memmove(out,end+4,length);
    return length;
}
