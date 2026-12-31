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

static bool same_path(int dir, const char *path, FileId id) {
    struct stat s;
    return !fstatat(dir, path, &s, 0) && equal_id(id, (FileId){s.st_dev, s.st_ino});
}

static _Noreturn void shared_directory(const char *path, size_t length, bool installed) {
    char name[PATH_MAX], message[PATH_MAX + 200];
    if (length >= sizeof name) fail("Directory path too long");
    for (size_t i = 0; i < length; i++)
        name[i] = (unsigned char)path[i] < 32 || path[i] == 127 ? '?' : path[i];
    name[length] = 0;
    snprintf(message, sizeof message, "Group or other users can write to %s. %s", name,
        installed ? "Reinstall in a private directory with umask 022 or 077."
                  : "Remove group and other write access if this directory is yours, or use a private path.");
    fail(message);
}

static int directory(int parent, const char *path, bool create, bool private) {
    if (create && mkdirat(parent, path, 0700) && errno != EEXIST) fail("Cannot create CLI directory");
    int fd = openat(parent, path, O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    struct stat s;
    if (fd < 0 || fstat(fd, &s) || s.st_uid != geteuid())
        fail("Expected an owned CLI directory");
    if (s.st_mode & 022) shared_directory(path, strlen(path), false);
    if (private && (s.st_mode & 077)) fail("Only you may access the CLI directory. Check its owner and use mode 0700.");
    return fd;
}

// Match durable_walk: never create profile entries through links or in
// directories another user can replace. The leaf profile remains private.
static void check_tree(const char *path, bool create, bool installed, const char *error) {
#ifdef __APPLE__
    const int search = O_RDONLY;
#else
    const int search = O_PATH;
#endif
    char copy[PATH_MAX];
    if (*path != '/' || strlen(path) >= sizeof copy) fail(error);
    strcpy(copy, path);
    bool sticky_store = false;
    int parent = open("/", O_DIRECTORY|O_CLOEXEC|search);
    char *ctx = NULL;
    for (char *part = strtok_r(copy, "/", &ctx); part; part = strtok_r(NULL, "/", &ctx)) {
        if (!strcmp(part, ".") || !strcmp(part, "..")) fail(error);
        if (create && mkdirat(parent, part, 0700) && errno != EEXIST) fail(error);
        int fd = openat(parent, part, O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC|search);
        struct stat s;
        if (fd < 0 || fstat(fd, &s)) fail(error);
        // Multi-user Nix uses root:nixbld 1775. Sticky protects the
        // root-owned output below it. Never grant this to profile paths.
        bool store = installed && !create && !strncmp(path, "/nix/store/", 11) &&
            part == copy + 5 && !s.st_uid && (s.st_mode & 07777) == 01775;
        if (s.st_uid && (sticky_store || s.st_uid != geteuid())) fail(error);
        if ((s.st_mode & 022) && !store) shared_directory(path, (part - copy) + strlen(part), installed);
        if (store) sticky_store = true;
        close(parent);
        parent = fd;
    }
    close(parent);
}

static void owned_tree(const char *path, bool create, const char *error) {
    check_tree(path, create, false, error);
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
        if (persistent) owned_tree(home, false, "Expected an owned home directory");
        close(directory(AT_FDCWD, config, true, false));
    } else if (*data != '/' || snprintf(data_dir, sizeof data_dir, "%s", data) >= PATH_MAX) {
        fail("Expected an absolute data directory");
    }
    if (persistent && path && *path && strcmp(path, data_dir))
        fail("The local profile must match the persistent data directory");
    if (persistent) owned_tree(data_dir, true, "Expected an owned persistent data directory");
    profile = directory(AT_FDCWD, persistent ? data_dir : path, false, true);
    if (data && *data && !persistent) create_data_parents(data_dir);
    int base = directory(AT_FDCWD, data_dir, true, false);
    registry = directory(base, "run", true, true);
    logs = directory(base, "logs", true, false);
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
        s.st_uid == geteuid() && !(s.st_mode & 077);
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
    size_t size = rec->version == 1 ? offsetof(Record, env) :
        rec->version < recoverable_launch ? offsetof(Record, password_file) : sizeof *rec;
#ifdef __APPLE__
    size = sizeof *rec;
#endif
    save(profile, name, rec, size);
}

static void web_files(const Record *rec, bool remove) {
    char pid[64], options[1024 + 6 * (sizeof rec->env.values + PATH_MAX)], names[2][64], buf[sizeof options];
    int port = rec->port;
    snprintf(names[0], sizeof names[0], "openchamber-%d.json", port);
    snprintf(names[1], sizeof names[1], "openchamber-%d.pid", port);
    snprintf(pid, sizeof pid, "%d", rec->pid);
    FILE *out = fmemopen(options, sizeof options, "w");
    if (!out) fail("Cannot prepare launch settings");
    fprintf(out,
        "{\"port\":%d,\"host\":\"127.0.0.1\",\"launchMode\":\"daemon\",\"hasUiPassword\":%s,"
        "\"apiOnly\":false,\"startedAt\":%lld,\"launchEnv\":{", port,
        rec->version >= protected_launch ? "true" : "false", rec->started);
    if (rec->version >= 2) write_local(out, &rec->env);
    if (*rec->password_file) {
        if (rec->env.present) fputc(',', out);
        fputs("\"OPENCHAMBER_UI_PASSWORD_FILE\":", out);
        oc_quote_to(out, rec->password_file, strlen(rec->password_file));
    }
    fputs("}}", out);
    if (ferror(out) || fclose(out)) fail("Cannot encode launch settings");
    const char *values[] = {options, pid};
    bool missing[2];
    for (int i = 0; i < 2; ++i) {
        int n = read_file(registry, names[i], buf, sizeof buf);
        missing[i] = n < 0;
        if (!missing[i] && (n != (int)strlen(values[i]) || memcmp(values[i], buf, n))) {
            if (remove) return;
            fail("Conflicting web registry entry");
        }
    }
    if (remove) {
        for (int i = 1; i >= 0; --i)
            if (!missing[i] && unlinkat(registry, names[i], 0)) fail("Cannot clear web registry");
    } else {
        for (int i = 0; i < 2; ++i)
            if (missing[i]) save(registry, names[i], values[i], strlen(values[i]));
    }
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

static bool matches(const Record *rec) {
    char exe[64], output[64], cwd[64];
    snprintf(exe, sizeof exe, "/proc/%d/exe", rec->pid);
    snprintf(output, sizeof output, "/proc/%d/fd/2", rec->pid);
    snprintf(cwd, sizeof cwd, "/proc/%d/cwd", rec->pid);
    struct stat s;
    return rec->ticks && start_ticks(rec->pid) == rec->ticks &&
        same_path(AT_FDCWD, output, rec->log) && same_path(AT_FDCWD, cwd, rec->project) &&
        ((owner && oc_owner_exe(bindir, exe)) ||
         (!stat(server, &s) && same_path(AT_FDCWD, exe, (FileId){s.st_dev, s.st_ino})));
}

static bool original_directory(int pid) {
    char path[64];
    struct stat s;
    snprintf(path, sizeof path, "/proc/%d/cwd", pid);
    return !stat(".", &s) && same_path(AT_FDCWD, path, (FileId){s.st_dev, s.st_ino});
}
#endif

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
        if (!S_ISREG(s.st_mode) || s.st_nlink != 1 || s.st_uid != geteuid() || (s.st_mode & 077))
            fail("Invalid log file");
        for (int i = 5; i >= 1; --i) {
            char src[96], dst[96];
            snprintf(src, sizeof src, "%s.%d", name, i - 1);
            snprintf(dst, sizeof dst, "%s.%d", name, i);
            if (renameat(logs, i == 1 ? name : src, logs, dst) && errno != ENOENT) fail("Cannot rotate log");
        }
    }
    int fd = openat(logs, name, O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK|
                    (create ? O_CREAT|O_APPEND|O_RDWR : O_RDONLY), 0600);
    if (!private_file(fd)) fail("Invalid log file");
    return fd;
}

// Both normal launch and the first call after an interrupted launch take
// this path. Never remove a live pending entry simply because it timed out.
static bool finish_start(Record *rec, int pidfd) {
    int log = log_file(rec->port, false);
    if (!equal_id(file_id(log), rec->log)) fail("Local log changed during launch");
    char expected[96], buf[8192];
    snprintf(expected, sizeof expected, "Listening on http://127.0.0.1:%d\n", rec->port);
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
        if (strstr(buf, expected) && matches(rec)) {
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
#ifdef __APPLE__
    if (size != (int)sizeof *rec ||
        (rec->version != 2 && rec->version != recoverable_launch) ||
        (*rec->password_file && (*rec->password_file != '/' || !memchr(rec->password_file, 0, PATH_MAX))) ||
#else
    if (!((rec->version == 1 && size == (int)offsetof(Record, env)) ||
          ((rec->version == 2 || rec->version == protected_launch) && size == (int)offsetof(Record, password_file)) ||
          (rec->version == recoverable_launch && size == (int)sizeof *rec &&
           (!*rec->password_file || (*rec->password_file == '/' && memchr(rec->password_file, 0, PATH_MAX))))) ||
#endif
        rec->pid <= 1 || rec->port != port || rec->pending > 1 || !rec->ticks ||
        !equal_id(file_id(profile), rec->root) || !equal_id(file_id(registry), rec->registry))
        fail("Invalid local instance");
    int fd = oc_exit_watch(rec->pid);
    if ((fd < 0 && errno == ESRCH) || (fd >= 0 && exited(fd, 0))) {
        if (fd >= 0) close(fd);
        forget(rec);
        return -1;
    }
    if (fd < 0 || start_ticks(rec->pid) != rec->ticks) fail("Cannot verify local PID");
    if (rec->pending && !finish_start(rec, fd)) {
        close(fd);
        return -1;
    }
    if (!matches(rec)) fail("Cannot verify local instance");
    web_files(rec, false);
    return fd;
}
