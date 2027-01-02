// The web files are discovery metadata. Only this profile's journal and
// kernel identity together grant permission to signal a local process.
typedef struct { dev_t dev; ino_t ino; } FileId;
typedef struct {
    unsigned version, pending;
    int port, pid;
    unsigned long long ticks;
    long long started;
    off_t offset;
    FileId root, registry, log, project;
    LocalEnv env;
    // V4 keeps only a file reference or a one-launch key. The encrypted
    // password lives on an anonymous descriptor of the running server.
    _Alignas(8) char password_file[PATH_MAX];
    unsigned char key[32];
#ifdef __APPLE__
    unsigned char cdhash[20];
#endif
    // Older journals end before this field and mean 127.0.0.1.
    char host[host_bytes];
    int api_only;
} Record;

// Version 3 has the v2 layout and requires a UI password on restart.
// Neither the password nor a session is journaled.
enum { protected_launch = 3, recoverable_launch = 4 };

typedef struct {
    const char *value;
    const char *file;
    int sealed;
#ifdef __APPLE__
    unsigned char *box;
    size_t box_size;
#endif
    unsigned char key[32];
} Password;

typedef struct {
    Record record;
    int fd;
    Password password;
    // A server of the older Node version, see web.h.
    bool web, foreground, web_env;
    // Nothing in the record says whether it has a password.
    bool bare;
    char *web_password;
} Running;

static int profile, registry, logs;
static char data_dir[PATH_MAX], launcher[PATH_MAX], server[PATH_MAX];
static char *bindir;
static bool owner, global_npm;

static FileId file_id(int fd) {
    struct stat s;
    if (fstat(fd, &s)) fail("Cannot identify private file");
    return (FileId){s.st_dev, s.st_ino};
}

static bool equal_id(FileId a, FileId b) {
    return a.dev == b.dev && a.ino == b.ino;
}

// Web never asked who else may write next to the profile: a home kept with
// umask 002, a ~/.config behind a link and a container volume are all normal.
static int directory(int parent, const char *path, bool create) {
    if (create && mkdirat(parent, path, 0700) && errno != EEXIST) fail("Cannot create CLI directory");
    int fd = openat(parent, path, O_RDONLY|O_DIRECTORY|O_CLOEXEC);
    if (fd < 0) fail("Cannot open CLI directory");
    return fd;
}

static bool make_folders(const char *path) {
    char copy[PATH_MAX];
    struct stat s;
    if (*path != '/' || strlen(path) >= sizeof copy) return false;
    strcpy(copy, path);
    for (char *sep = strchr(copy + 1, '/'); sep; sep = strchr(sep + 1, '/')) {
        *sep = 0;
        mkdir(copy, 0700);
        *sep = '/';
    }
    mkdir(copy, 0700);
    return !stat(copy, &s) && S_ISDIR(s.st_mode);
}

static void make_tree(const char *path, const char *error) {
    if (!make_folders(path)) fail(error);
}

// A new folder is private. One that exists keeps its mode, as web left it.
static void own_profile(void) {
    char real[PATH_MAX];
    make_tree(data_dir, "Cannot create the data directory");
    if (!realpath(data_dir, real)) fail("Cannot resolve the data directory");
    strcpy(data_dir, real);
}

static char *cli_path(void) {
#ifdef __APPLE__
    char path[PROC_PIDPATHINFO_MAXSIZE];
    return proc_pidpath(getpid(), path, sizeof path) > 0 ? realpath(path, NULL) : NULL;
#else
    return realpath("/proc/self/exe", NULL);
#endif
}

static void paths(void) {
    bindir = cli_path();
    if (!bindir) fail("Cannot locate installation");
    *strrchr(bindir, '/') = 0;
    const char *persistent = getenv("OPENCHAMBER_LOCAL_PERSISTENT");
    const char *path = getenv("OPENCHAMBER_LOCAL_PROFILE");
    char scope[PATH_MAX];
    global_npm = (persistent || !path) && oc_global_npm(bindir,scope);
    owner = global_npm || oc_owner(bindir);
    if (snprintf(launcher, sizeof launcher, "%s/openchamber-server", bindir) >= PATH_MAX ||
        snprintf(server, sizeof server, "%s/../libexec/%s", bindir, owner ? "npm-owner" : "server") >= PATH_MAX)
        fail("Installation path too long");
    if (!path && !persistent && (!owner || global_npm)) {
        if (setenv("OPENCHAMBER_LOCAL_PERSISTENT", "1", 1)) fail("Cannot select persistent profile");
        persistent = "1";
    }
    if (persistent && strcmp(persistent, "1")) fail("OPENCHAMBER_LOCAL_PERSISTENT can only be 1");
    if (!persistent && (!path || *path != '/')) fail("Expected an absolute local profile");
    const char *data = getenv("OPENCHAMBER_DATA_DIR");
    if (!data || !*data) {
        const char *home = getenv("HOME");
        char config[PATH_MAX];
        if (!home || *home != '/' || snprintf(config, sizeof config, "%s/.config", home) >= PATH_MAX ||
            snprintf(data_dir, sizeof data_dir, "%s/openchamber", config) >= PATH_MAX)
            fail("Invalid home directory");
    } else if (*data != '/' || snprintf(data_dir, sizeof data_dir, "%s", data) >= PATH_MAX) {
        fail("Expected an absolute data directory");
    }
    if (persistent && path && *path && strcmp(path, data_dir))
        fail("The local profile must match the persistent data directory");
    if (persistent) own_profile();
    else make_tree(data_dir, "Cannot create the data directory");
    profile = directory(AT_FDCWD, persistent ? data_dir : path, false);
    int base = directory(AT_FDCWD, data_dir, false);
    registry = directory(base, "run", true);
    logs = directory(base, "logs", true);
    close(base);
    // Order locks by inode so overlapping directory layouts cannot deadlock.
    FileId p = file_id(profile), r = file_id(registry);
    bool first = p.dev < r.dev || (p.dev == r.dev && p.ino < r.ino);
    if (equal_id(p, r) || flock(first ? profile : registry, LOCK_EX) ||
        flock(first ? registry : profile, LOCK_EX)) fail("Cannot lock CLI registry");
}

static bool private_file(int fd) {
    struct stat s;
    return fd >= 0 && !fstat(fd, &s) && S_ISREG(s.st_mode) && s.st_nlink == 1 &&
        (!geteuid() || s.st_uid == geteuid());
}

static int read_file(int dir, const char *name, void *out, size_t capacity) {
    int fd = openat(dir, name, O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
    if (fd < 0 && errno == ENOENT) return -1;
    struct stat s;
    if (!private_file(fd) || fstat(fd, &s) || s.st_size > (off_t)capacity ||
        read(fd, out, s.st_size) != s.st_size) fail("Invalid registry entry");
    close(fd);
    return (int)s.st_size;
}

static void save(int dir, const char *name, const void *buf, size_t size) {
    const char *temp = ".oc-cli-writing";
    if (unlinkat(dir, temp, 0) && errno != ENOENT) fail("Cannot clear staging file");
    int fd = openat(dir, temp, O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC, 0600);
    if (fd < 0 || write(fd, buf, size) != (ssize_t)size || fsync(fd) || close(fd) ||
        renameat(dir, temp, dir, name) || fsync(dir)) fail("Cannot publish registry entry");
}

static void journal(Record *rec) {
    char name[64];
    snprintf(name, sizeof name, ".cli-%d.state", rec->port);
    // The first layout stays as it was written.
    save(profile, name, rec, rec->version == 1 ? offsetof(Record, env) : sizeof *rec);
}

static char *resume_password(const Record *rec);

// The daemon's record as web wrote it, so the Node command can take the server over. Like there, its password is in it.
static char *web_record(const Record *rec, const char *password) {
    char *text = NULL;
    size_t size;
    FILE *out = open_memstream(&text, &size);
    if (!out) fail("Cannot prepare launch settings");
    fprintf(out, "{\"port\":%d,\"host\":", rec->port);
    oc_quote_to(out, rec->host, strlen(rec->host));
    fputs(",\"launchMode\":\"daemon\",", out);
    if (password) {
        fputs("\"uiPassword\":", out);
        oc_quote_to(out, password, strlen(password));
        fputc(',', out);
    }
    fprintf(out, "\"hasUiPassword\":%s,\"apiOnly\":%s,\"startedAt\":%lld,\"launchEnv\":{",
        rec->version >= protected_launch ? "true" : "false", rec->api_only ? "true" : "false", rec->started);
    if (rec->version >= 2) write_local(out, &rec->env);
    if (*rec->password_file) {
        if (rec->env.present) fputc(',', out);
        fputs("\"OPENCHAMBER_UI_PASSWORD_FILE\":", out);
        oc_quote_to(out, rec->password_file, strlen(rec->password_file));
    }
    fputs("}}", out);
    if (ferror(out) || fclose(out)) fail("Cannot encode launch settings");
    return text;
}

static bool drop_password(char *text) {
    char *at = strstr(text, "\"uiPassword\":\""), *end = at ? at + 14 : NULL;
    while (end && *end && *end != '"') end += *end == '\\' && end[1] ? 2 : 1;
    if (!end || strncmp(end, "\",", 2)) return false;
    memmove(at, end + 2, strlen(end + 2) + 1);
    return true;
}

static void web_files(const Record *rec, bool remove) {
    static char buf[1 << 20];
    char pid[64], names[2][64];
    snprintf(names[0], sizeof names[0], "openchamber-%d.json", rec->port);
    snprintf(names[1], sizeof names[1], "openchamber-%d.pid", rec->port);
    snprintf(pid, sizeof pid, "%d", rec->pid);
    // The key of a running server opens its password, a file of its own is read at every start.
    bool secret = rec->version == recoverable_launch && !*rec->password_file;
    char *values[] = {web_record(rec, NULL), pid};
    bool missing[2];
    for (int i = 0; i < 2; ++i) {
        int n = read_file(registry, names[i], buf, sizeof buf - 1);
        buf[n > 0 ? n : 0] = 0;
        missing[i] = n < 0;
        bool kept = !i && !missing[i] && drop_password(buf);
        if (!missing[i] && (strcmp(values[i], buf) || (!remove && !i && kept != secret))) {
            if (remove) {
                free(values[0]);
                return;
            }
            missing[i] = true;
        }
    }
    if (remove) {
        for (int i = 1; i >= 0; --i)
            if (!missing[i] && unlinkat(registry, names[i], 0)) fail("Cannot clear web registry");
    } else {
        if (missing[0] && secret) {
            free(values[0]);
            values[0] = web_record(rec, resume_password(rec));
        }
        for (int i = 0; i < 2; ++i)
            if (missing[i]) save(registry, names[i], values[i], strlen(values[i]));
    }
    free(values[0]);
}

static void forget(const Record *rec) {
    web_files(rec, true);
    char name[64];
#ifdef __APPLE__
    snprintf(name, sizeof name, ".cli-%d.sock", rec->port);
    if (unlinkat(profile, name, 0) && errno != ENOENT) fail("Cannot clear local control socket");
#endif
    snprintf(name, sizeof name, ".cli-%d.state", rec->port);
    if (unlinkat(profile, name, 0)) fail("Cannot clear local instance");
}

#ifdef __APPLE__
#include "darwin.h"
#else
static unsigned long long start_ticks(int pid) {
    char path[64], line[4096];
    snprintf(path, sizeof path, "/proc/%d/stat", pid);
    int fd = open(path, O_RDONLY|O_CLOEXEC);
    if (fd < 0) return 0;
    ssize_t n = read(fd, line, sizeof line - 1);
    close(fd);
    if (n <= 0) return 0;
    line[n] = 0;
    char *end = strrchr(line, ')');
    if (!end) return 0;
    char *ctx = NULL, *field = strtok_r(end + 1, " ", &ctx);
    for (int i = 3; field && i < 22; ++i) field = strtok_r(NULL, " ", &ctx);
    return field ? strtoull(field, NULL, 10) : 0;
}

static bool same_path(int dir, const char *path, FileId id) {
    struct stat s;
    return !fstatat(dir, path, &s, 0) && equal_id(id, (FileId){s.st_dev, s.st_ino});
}

static bool process_folder(int pid, char out[PATH_MAX]) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/cwd", pid);
    return realpath(path, out) && !access(out, X_OK);
}

// The program file is not compared: an update replaces it while the server of the release before keeps running,
// and the person stops or restarts that one with the new command.
static bool matches(const Record *rec) {
    char output[64], cwd[64];
    snprintf(output, sizeof output, "/proc/%d/fd/2", rec->pid);
    snprintf(cwd, sizeof cwd, "/proc/%d/cwd", rec->pid);
    return rec->ticks && start_ticks(rec->pid) == rec->ticks &&
        same_path(AT_FDCWD, output, rec->log) && same_path(AT_FDCWD, cwd, rec->project);
}

#endif

// Servers that can share the profile sign their place in it. The Node version and the builds that held it alone do not.
static bool signs_place(int pid) {
    for (int at = 1; at <= 32; ++at) {
        char name[64], text[512];
        if (at == 1) strcpy(name, "server.json");
        else snprintf(name, sizeof name, "server-%d.server.json", at);
        int fd = openat(profile, name, O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
        ssize_t n = fd < 0 ? -1 : read(fd, text, sizeof text - 1);
        if (fd >= 0) close(fd);
        if (n <= 0) continue;
        text[n] = 0;
        const char *field = strstr(text, "\"pid\":");
        int signer = field ? atoi(field + 6) : 0;
        if (signer == pid) return true;
        // A direct server or global npm install registers its supervisor, and the server is its child.
#ifdef __APPLE__
        struct proc_bsdinfo info;
        if (signer > 1 && oc_process(signer, &info) && info.pbi_ppid == (uint32_t)pid) return true;
#else
        char line[4096];
        snprintf(name, sizeof name, "/proc/%d/stat", signer);
        fd = signer > 1 ? open(name, O_RDONLY|O_CLOEXEC) : -1;
        n = fd < 0 ? -1 : read(fd, line, sizeof line - 1);
        if (fd >= 0) close(fd);
        if (n <= 0) continue;
        line[n] = 0;
        int parent = 0;
        char *end = strrchr(line, ')');
        if (end && sscanf(end + 1, " %*c %d", &parent) == 1 && parent == pid) return true;
#endif
    }
    return false;
}

static bool exited(int fd, int timeout) {
#ifdef __APPLE__
    struct kevent event;
    struct timespec delay = {timeout / 1000, (timeout % 1000) * 1000000L};
    int rc;
    do rc = kevent(fd, NULL, 0, &event, 1, &delay); while (rc < 0 && errno == EINTR);
    if (rc < 0 || (rc && ((event.flags & EV_ERROR) || !(event.fflags & NOTE_EXIT))))
        fail("Cannot query local process");
#else
    struct pollfd p = {fd, POLLIN, 0};
    int rc;
    do rc = poll(&p, 1, timeout); while (rc < 0 && errno == EINTR);
    if (rc < 0 || (p.revents & POLLNVAL)) fail("Cannot query local process");
#endif
    return rc > 0;
}

static int log_file(int port, bool create) {
    char name[64];
    snprintf(name, sizeof name, "openchamber-%d.log", port);
    struct stat s;
    if (create && !fstatat(logs, name, &s, AT_SYMLINK_NOFOLLOW) && s.st_size >= 10 * 1024 * 1024) {
        if (!S_ISREG(s.st_mode)) fail("Invalid log file");
        for (int i = 5; i >= 1; --i) {
            char src[96], dst[96];
            snprintf(src, sizeof src, "%s.%d", name, i - 1);
            snprintf(dst, sizeof dst, "%s.%d", name, i);
            if (renameat(logs, i == 1 ? name : src, logs, dst) && errno != ENOENT) fail("Cannot rotate log");
        }
    }
    int fd = openat(logs, name, O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK|
                    (create ? O_CREAT|O_APPEND|O_RDWR : O_RDONLY), 0600);
    if (fd < 0 || fstat(fd, &s) || !S_ISREG(s.st_mode)) fail("Invalid log file");
    return fd;
}

// The line names the address of the launch, whatever form it has.
static bool listening(const char *text, int port) {
    const char start[] = "Listening on http://";
    char end[16];
    int tail = snprintf(end, sizeof end, ":%d", port);
    for (const char *line = text, *next; (next = strchr(line, '\n')); line = next + 1)
        if (next - line > (ptrdiff_t)sizeof start - 1 + tail && !strncmp(line, start, sizeof start - 1) &&
            !strncmp(next - tail, end, tail)) return true;
    return false;
}

// Both normal launch and the first call after an interrupted launch take
// this path. Never remove a live pending entry simply because it timed out.
static bool finish_start(Record *rec, int pidfd) {
    int log = log_file(rec->port, false);
    if (!equal_id(file_id(log), rec->log)) fail("Local log changed during launch");
    char buf[8192];
    for (int i = 0; i < 1500; ++i) {
        oc_tick();
        if (exited(pidfd, 20)) {
            close(log);
            forget(rec);
            return false;
        }
        ssize_t n = pread(log, buf, sizeof buf - 1, rec->offset);
        if (n <= 0) continue;
        buf[n] = 0;
        if (listening(buf, rec->port) && matches(rec)) {
            close(log);
            web_files(rec, false);
            rec->pending = 0;
            journal(rec);
            return true;
        }
    }
    fail("Local launch still pending");
}

static int lookup(int port, Record *rec) {
    char name[64];
    snprintf(name, sizeof name, ".cli-%d.state", port);
    *rec = (Record){0};
    int size = read_file(profile, name, rec, sizeof *rec);
    // Without the later fields the record still ended on a multiple of 8.
    const int older = (offsetof(Record, host) + 7) & ~7;
    bool current = size == (int)sizeof *rec && memchr(rec->host, 0, sizeof rec->host);
    if (!current) memset(rec->host, 0, sizeof rec->host);
    if (!*rec->host) strcpy(rec->host, "127.0.0.1");
#ifdef __APPLE__
    if ((!current && size != older) ||
        (rec->version != 2 && rec->version != recoverable_launch) ||
        (*rec->password_file && (*rec->password_file != '/' || !memchr(rec->password_file, 0, PATH_MAX))) ||
#else
    if (!((rec->version == 1 && size == (int)offsetof(Record, env)) ||
          ((rec->version == 2 || rec->version == protected_launch) && (current || size == (int)offsetof(Record, password_file))) ||
          (rec->version == recoverable_launch && (current || size == older) &&
           (!*rec->password_file || (*rec->password_file == '/' && memchr(rec->password_file, 0, PATH_MAX))))) ||
#endif
        rec->pid <= 1 || rec->port != port || rec->pending > 1 || !rec->ticks) {
        rec->port = port;
        forget(rec);
        return -1;
    }
    // A record outlives a crash, a reboot and a copy of the profile. By then the number can belong to another
    // program, and nothing of ours runs. Web dropped such a record and started.
    int fd = oc_exit_watch(rec->pid);
    if (fd < 0 || exited(fd, 0) || start_ticks(rec->pid) != rec->ticks) {
        if (fd >= 0) close(fd);
        forget(rec);
        return -1;
    }
    if (rec->pending && !finish_start(rec, fd)) {
        close(fd);
        return -1;
    }
    if (!matches(rec)) {
        close(fd);
        forget(rec);
        return -1;
    }
    web_files(rec, false);
    return fd;
}
