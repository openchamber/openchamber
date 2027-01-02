// Servers that an older, Node version of this command started. An update
// leaves their records behind, and often the running server too.

static bool web_read(const char *name, char *out, size_t cap) {
    int fd = openat(registry, name, O_RDONLY|O_CLOEXEC|O_NONBLOCK);
    ssize_t n = fd < 0 ? -1 : read(fd, out, cap - 1);
    if (fd >= 0) close(fd);
    out[n > 0 ? n : 0] = 0;
    return n > 0;
}

static unsigned hex4(const char *at) {
    char digits[5] = "";
    strncpy(digits, at, 4);
    return strspn(digits, "0123456789abcdefABCDEF") == 4 ? (unsigned)strtoul(digits, NULL, 16) : 0;
}

// The string after `"name":` in text that JSON.stringify wrote. It escapes
// quotes inside values, so a value cannot look like a field.
static bool web_text(const char *json, const char *name, char *out, size_t cap) {
    char field[80];
    snprintf(field, sizeof field, "\"%s\":", name);
    const char *at = strstr(json, field);
    if (!at) return false;
    at += strlen(field);
    at += strspn(at, " ");
    if (*at++ != '"') return false;
    size_t n = 0;
    while (*at && *at != '"') {
        unsigned char one[4];
        size_t size = 1;
        one[0] = (unsigned char)*at++;
        if (one[0] == '\\') {
            const char *names = "\"\\/bfnrt", *values = "\"\\/\b\f\n\r\t", *found = *at ? strchr(names, *at) : NULL;
            if (found) one[0] = (unsigned char)values[found - names], ++at;
            else if (*at == 'u') {
                unsigned c = hex4(at + 1);
                if (!c) return false;
                at += 5;
                if (c < 0x80) one[0] = (unsigned char)c;
                else if (c < 0x800) size = 2, one[0] = (unsigned char)(0xc0 | c >> 6), one[1] = 0x80 | (c & 63);
                else size = 3, one[0] = (unsigned char)(0xe0 | c >> 12), one[1] = 0x80 | (c >> 6 & 63), one[2] = 0x80 | (c & 63);
            } else return false;
        }
        if (n + size >= cap) return false;
        memcpy(out + n, one, size);
        n += size;
    }
    out[n] = 0;
    return *at == '"';
}

static bool web_true(const char *json, const char *name) {
    char field[80];
    snprintf(field, sizeof field, "\"%s\":", name);
    const char *at = strstr(json, field);
    if (!at) return false;
    at += strlen(field);
    return !strncmp(at + strspn(at, " "), "true", 4);
}

// The same test as web's isOpenchamberCmdline.
static bool web_command(int pid) {
    char line[8192], path[64];
    size_t n = 0;
#ifdef __APPLE__
    snprintf(path, sizeof path, "/bin/ps -ww -p %d -o command=", pid);
    FILE *ps = popen(path, "r");
    if (ps) { n = fread(line, 1, sizeof line - 1, ps); pclose(ps); }
#else
    snprintf(path, sizeof path, "/proc/%d/cmdline", pid);
    int fd = open(path, O_RDONLY|O_CLOEXEC);
    ssize_t got = fd < 0 ? 0 : read(fd, line, sizeof line - 1);
    if (fd >= 0) close(fd);
    n = got > 0 ? (size_t)got : 0;
#endif
    for (size_t i = 0; i < n; ++i) line[i] = line[i] ? (char)tolower((unsigned char)line[i]) : ' ';
    line[n] = 0;
    return strstr(line, "openchamber") != NULL;
}

#include "occupant.h"

// A number taken over by another process belongs to one that started after
// web wrote the record. A minute covers a clock set since.
static bool web_older(unsigned long long ticks, const char *name) {
    struct stat s;
    if (fstatat(registry, name, &s, AT_SYMLINK_NOFOLLOW)) return false;
#ifdef __APPLE__
    long long born = (long long)(ticks / 1000000);
#else
    struct timespec now, up;
    if (clock_gettime(CLOCK_REALTIME, &now) || clock_gettime(CLOCK_BOOTTIME, &up)) return false;
    long long born = now.tv_sec - up.tv_sec + (long long)(ticks / (unsigned long long)sysconf(_SC_CLK_TCK));
#endif
    return born <= (long long)s.st_mtime + 60;
}

static void web_forget(int port) {
    const char *suffix[] = {"pid", "json"};
    for (int i = 0; i < 2; ++i) {
        char name[64];
        snprintf(name, sizeof name, "openchamber-%d.%s", port, suffix[i]);
        if (unlinkat(registry, name, 0) && errno != ENOENT) fail("Cannot clear web registry");
    }
}

static bool web_executable(pid_t pid, char *out, size_t cap) {
#ifdef __APPLE__
    return proc_pidpath(pid, out, (uint32_t)cap) > 0;
#else
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/exe", pid);
    ssize_t n = readlink(path, out, cap - 1);
    if (n <= 0 || (size_t)n >= cap) return false;
    static const char deleted[] = " (deleted)";
    size_t tail = sizeof deleted - 1;
    if ((size_t)n > tail && !strcmp(out + n - tail, deleted)) n -= (ssize_t)tail;
    out[n] = 0;
    return true;
#endif
}

// True when parent is the same program as its server child, or npm-owner.
static bool web_supervisor(pid_t parent, pid_t child) {
    char a[PATH_MAX], b[PATH_MAX];
    if (parent <= 1 || child <= 1 || !web_executable(parent, a, sizeof a) ||
        !web_executable(child, b, sizeof b)) return false;
    if (!strcmp(a, b)) return true;
    static const char owner[] = "/npm-owner";
    size_t n = strlen(a), m = sizeof owner - 1;
    return n >= m && !strcmp(a + n - m, owner);
}

// True when child is the direct child of parent in this user's processes.
static bool web_parent(pid_t child, pid_t parent) {
#ifdef __APPLE__
    struct proc_bsdinfo info;
    return child > 1 && parent > 1 && oc_process(child, &info) && info.pbi_ppid == (uint32_t)parent;
#else
    char path[64], line[4096];
    if (child <= 1 || parent <= 1) return false;
    snprintf(path, sizeof path, "/proc/%d/stat", child);
    int fd = open(path, O_RDONLY|O_CLOEXEC);
    ssize_t n = fd < 0 ? -1 : read(fd, line, sizeof line - 1);
    if (fd >= 0) close(fd);
    if (n <= 0) return false;
    line[n] = 0;
    int ppid = 0;
    char *end = strrchr(line, ')');
    return end && sscanf(end + 1, " %*c %d", &ppid) == 1 && ppid == parent;
#endif
}

// A descriptor that ends with the server, or -1 after clearing the record of
// one that is gone.
static int web_lookup(int port, Running *out) {
    static char json[262144];
    char name[64], text[host_bytes];
    snprintf(name, sizeof name, "openchamber-%d.pid", port);
    // `openchamber update` of 2.12.1 stops all its servers and starts them one by one. Until its turn comes, the
    // password and address of a server are only in the .json without a .pid.
    if (!web_read(name, text, sizeof text)) return -1;
    int pid = atoi(text);
    bool first = pid > 0 && web_older(start_ticks(pid), name);
    snprintf(name, sizeof name, "openchamber-%d.json", port);
    web_read(name, json, sizeof json);
    char address[host_bytes];
    const char *host = web_text(json, "host", text, sizeof text) ? host_text(text) : NULL;
    snprintf(address, sizeof address, "%s", host ? host : "127.0.0.1");
    // The number can belong to another program by now. An installation folder need not
    // be named after the app, so the server itself may answer for it, as it did for web.
    Occupant who;
    bool named = first && web_command(pid), confirmed = pid > 0 && !kill(pid, 0) && probe(port, address, &who);
    if (confirmed && !strcmp(who.runtime, "desktop")) named = confirmed = false;
    // 1 is the server itself in a container without an init. A supervisor keeps
    // its recorded PID while its child answers the probe.
    if (confirmed && who.pid > 0 && (who.pid > 1 || web_command(1))) {
        if (!(pid > 0 && web_parent(who.pid, pid) && web_supervisor(pid, who.pid))) pid = who.pid;
    }
    *out = (Running){.web = true, .fd = pid > 0 ? oc_exit_watch(pid) : -1};
    Record *rec = &out->record;
    *rec = (Record){.version = 2, .port = port, .pid = pid, .ticks = pid > 0 ? start_ticks(pid) : 0};
    strcpy(rec->host, address);
    out->foreground = web_text(json, "launchMode", text, sizeof text) && !strcmp(text, "foreground");
    bool ours = out->fd >= 0 && !exited(out->fd, 0) && rec->ticks && (named || confirmed);
    if (!ours || available_port(rec->host, port)) {
        if (out->fd >= 0) close(out->fd);
        // A server can have a record just before it starts to listen.
        struct stat s;
        bool fresh = !fstatat(registry, name, &s, AT_SYMLINK_NOFOLLOW) && time(NULL) - s.st_mtime < 60;
        if (!ours || (!out->foreground && !fresh)) web_forget(port);
        return -1;
    }
    rec->api_only = web_true(json, "apiOnly");
    out->bare = !strstr(json, "\"hasUiPassword\":");
    if (web_true(json, "hasUiPassword")) rec->version = protected_launch;
    static char value[65537];
    if (web_text(json, "uiPassword", value, sizeof value) && !(out->web_password = strdup(value))) fail("Out of memory");
    const char *started = strstr(json, "\"startedAt\":");
    rec->started = started ? strtoll(started + 12, NULL, 10) : 0;
    const char *env = strstr(json, "\"launchEnv\":");
    out->web_env = env != NULL;
    size_t used = 0;
    for (unsigned i = 0; env && i < key_count; ++i) {
        if (!web_text(env, local_keys[i], value, sizeof value)) continue;
        size_t n = strlen(value) + 1;
        if (n > sizeof rec->env.values - used) fail("Local launch settings too large");
        rec->env.present |= 1U << i;
        memcpy(rec->env.values + used, value, n);
        used += n;
    }
    if (env && web_text(env, "OPENCHAMBER_UI_PASSWORD_FILE", value, sizeof value) && *value == '/' && strlen(value) < PATH_MAX)
        strcpy(rec->password_file, value);
    return out->fd;
}

static int web_signal(const Running *item, int number) {
#ifdef __APPLE__
    if (start_ticks(item->record.pid) != item->record.ticks) return errno = ESRCH, -1;
    return kill(item->record.pid, number);
#else
    return pidfd_send_signal(item->fd, number, NULL, 0);
#endif
}

static bool web_stop(Running *item) {
    if (web_signal(item, SIGTERM) && errno != ESRCH) return false;
    for (int i = 0; i < 1650; ++i) {
        oc_tick();
        // As web: thirty seconds to shut down, then the hard way.
        if (i == 1500) web_signal(item, SIGKILL);
        if (!exited(item->fd, 20)) continue;
        web_forget(item->record.port);
        close(item->fd);
        return true;
    }
    return false;
}

// A variable from the environment a process of this user was started with, or NULL.
static char *process_env(int pid, const char *name) {
    size_t used = 0, room = 4194304, n = strlen(name);
    char *all = malloc(room + 1), *at, *found = NULL;
    if (!all) fail("Out of memory");
#ifdef __APPLE__
    int query[] = {CTL_KERN, KERN_PROCARGS2, pid}, count;
    used = room;
    if (sysctl(query, 3, all, &used, NULL, 0) || used < sizeof count) used = 0;
    // The number of arguments, the program, padding, the arguments, then the environment.
    at = all + sizeof count;
    if (used) {
        memcpy(&count, all, sizeof count);
        all[used] = 0;
        at += strlen(at);
        while (at < all + used && !*at) ++at;
        while (count-- > 0 && at < all + used) at += strlen(at) + 1;
    }
#else
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/environ", pid);
    int fd = open(path, O_RDONLY|O_CLOEXEC);
    ssize_t got;
    while (fd >= 0 && used < room && (got = read(fd, all + used, room - used)) > 0) used += (size_t)got;
    if (fd >= 0) close(fd);
    all[used] = 0;
    at = all;
#endif
    for (; !found && at < all + used; at += strlen(at) + 1)
        if (!strncmp(at, name, n) && at[n] == '=' && !(found = strdup(at + n + 1))) fail("Out of memory");
    free(all);
    return found;
}
