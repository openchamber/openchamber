#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include "../darwin-process/process.h"
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include "owner.h"
#include "output.h"

static _Noreturn void fail(const char *message) {
    oc_error(1, message);
    exit(1);
}

#include "config.h"
#include "address.h"
#include "registry.h"
static const char *host_text(const char *value);
#include "web.h"
#include "probe.h"
#include "password.h"
// The caller's. The files of this program are private, those of the server and of npm follow the person.
static mode_t own_umask;
#include "commands.h"

static bool protected_ui(void) {
    return getenv("OPENCHAMBER_LOCAL_UI_PASSWORD") != NULL;
}

static void random_text(char *out, size_t count) {
    const char chars[] = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    const unsigned size = sizeof chars - 1;
    for (size_t i = 0; i < count;) {
        unsigned char byte;
        if (oc_random(&byte, 1)) fail("Cannot generate local credentials");
        if (byte < 256 / size * size) out[i++] = chars[byte % size];
    }
    out[count] = 0;
}

static bool within(const char *path, const char *folder) {
    size_t n = strlen(folder);
    return !strncmp(path, folder, n) && (!path[n] || path[n] == '/');
}

// The folder a server started in `cwd` works in.
static void workspace(char cwd[PATH_MAX]) {
    // A login shell starts in HOME and a service can start in /. Never
    // grant the entire home or the private profile as a workspace.
    const char *home = getenv("HOME");
    char real[PATH_MAX];
    if (!strcmp(cwd, "/") || (home && realpath(home, real) && !strcmp(real, cwd)) ||
        within(data_dir, cwd) || within(cwd, data_dir)) {
        // A service account can have a home that does not exist or is not writable.
        struct stat s;
        if (!home || snprintf(cwd, PATH_MAX, "%s/.local/share/openchamber/chats", home) >= PATH_MAX ||
            !make_folders(cwd) || stat(cwd, &s) || !S_ISDIR(s.st_mode) || access(cwd, W_OK|X_OK)) {
            if (snprintf(cwd, PATH_MAX, "%s/chats", data_dir) >= PATH_MAX) fail("Data directory path too long");
            make_tree(cwd, "Cannot create the chats directory");
        }
        if (!realpath(cwd, real)) fail("Cannot resolve the chats directory");
        strcpy(cwd, real);
    }
}

// Chosen here and not by the person.
static bool own_workspace;

static void launch_settings(void) {
    bool persistent = getenv("OPENCHAMBER_LOCAL_PERSISTENT") != NULL;
    if (persistent && (!owner || global_npm)) {
        if (global_npm && (setenv("OPENCHAMBER_LOCAL_PROFILE",data_dir,1) ||
            setenv("OPENCHAMBER_GLOBAL_NPM","1",1))) fail("Cannot configure the npm owner");
        char cwd[PATH_MAX], installed[PATH_MAX], dist[PATH_MAX], token[49];
        if (!getenv("OPENCHAMBER_LOCAL_DIRECTORY")) {
            if (!getcwd(cwd, sizeof cwd)) fail("Cannot resolve project directory");
            workspace(cwd);
            own_workspace = true;
            if (setenv("OPENCHAMBER_LOCAL_DIRECTORY", cwd, 1)) fail("Cannot resolve project directory");
        }
        if (!getenv("OPENCHAMBER_LOCAL_DIST") &&
            (snprintf(installed, sizeof installed, "%s/../dist", bindir) >= PATH_MAX ||
             !realpath(installed, dist) || setenv("OPENCHAMBER_LOCAL_DIST", dist, 1)))
            fail("Cannot locate the installed UI distribution");
        if (!getenv("OPENCHAMBER_LOCAL_TOKEN")) {
            random_text(token, 48);
            if (setenv("OPENCHAMBER_LOCAL_TOKEN", token, 1)) fail("Cannot configure local credentials");
        }
        if (setenv("OPENCHAMBER_LOCAL_CLI_UI", "1", 1)) fail("Cannot configure local UI");
        if (setenv("OPENCHAMBER_LOCAL_DICTATION", "native", 1)) fail("Cannot configure dictation");
    }
}

static void select_password(const char *value) {
    if (value ? setenv("OPENCHAMBER_LOCAL_UI_PASSWORD", value, 1) : unsetenv("OPENCHAMBER_LOCAL_UI_PASSWORD"))
        fail("Cannot configure UI password");
}

static Password prepare_password(const char *file, const char *arg, const char *fallback,
                                 const Record *previous, char generated[17]) {
    const char *value = arg ? arg : fallback;
    char buf[65537];
    if (file) {
        int fd = open(file, O_RDONLY|O_CLOEXEC|O_NONBLOCK);
        struct stat st;
        if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size < 0 ||
            st.st_size >= (off_t)sizeof buf || read(fd, buf, sizeof buf) != st.st_size ||
            memchr(buf, 0, st.st_size)) fail("OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.");
        close(fd);
        buf[st.st_size] = 0;
        value = buf;
        size_t len = password_text(&value);
        if (!len) fail("OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.");
        buf[value - buf + len] = 0;
    } else if (!arg && previous && previous->version == recoverable_launch) {
        value = resume_password(previous);
    } else if (value) {
        const char *check = value;
        if (!password_text(&check)) {
            if (arg && !*generated) random_text(generated, 16);
            value = arg ? generated : NULL;
        }
    } else if (previous && previous->version == protected_launch) {
        fail("The password of the running server could not be read. Nothing was stopped. "
             "Pass it with --ui-password or OPENCHAMBER_UI_PASSWORD.");
    }
    Password password = {.file = file, .sealed = -1};
    if (value) {
        password.value = strdup(value);
        if (!password.value) fail("Cannot prepare UI password");
        if (!file) seal_password(&password);
    }
    select_password(password.value);
    return password;
}

static void validate_dist(void) {
#ifdef __APPLE__
    const char temporary[] = "/private/tmp/opencode/";
#else
    const char temporary[] = "/tmp/opencode/";
#endif
    const char *dist = getenv("OPENCHAMBER_LOCAL_DIST");
    char canonical[PATH_MAX];
    struct stat st;
    if (!dist || !realpath(dist, canonical) || strcmp(dist, canonical) ||
        stat(dist, &st) || !S_ISDIR(st.st_mode) || access(dist, X_OK))
        fail("Expected an absolute canonical web distribution directory");
    if (getenv("OPENCHAMBER_LOCAL_PERSISTENT")) {
        char installed[PATH_MAX];
        if (snprintf(installed, sizeof installed, "%s/../dist", bindir) >= PATH_MAX ||
            lstat(installed, &st) || !S_ISDIR(st.st_mode) || !realpath(installed, canonical) || strcmp(dist, canonical))
            fail("Use the web distribution installed with this server");
        if (snprintf(installed, sizeof installed, "%s/index.html", dist) >= PATH_MAX ||
            lstat(installed, &st) || !S_ISREG(st.st_mode) || st.st_size <= 0 || access(installed, R_OK))
            fail("UI unavailable: missing or unreadable dist/index.html");
    } else if (strncmp(dist, temporary, sizeof temporary - 1)) {
        fail("Disposable profiles require a web distribution under /tmp/opencode/");
    }
}

// The server refuses the same by itself. This one keeps web's words and exit code.
static void check_exposure(const char *host, const Password *password, const char *fallback) {
    if (loopback_host(host) || password->value || password->file) return;
    if (fallback && *fallback) {
        const char *check = fallback;
        if (!password_text(&check))
            oc_error(4, "OPENCHAMBER_UI_PASSWORD is blank. Set a password or unset the variable.");
    }
    if (accepted_risk()) return;
    char message[host_bytes + 320];
    snprintf(message, sizeof message, "OpenChamber refuses to bind to %s without UI authentication. "
        "Set --ui-password or OPENCHAMBER_UI_PASSWORD before exposing it over LAN, "
        "or set OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true to accept the risk.", host);
    oc_error(4, message);
}

static void validate_launch(int port) {
    // Keep explicit browser ports aligned with web/bin/lib/cli-network.ts.
    static const int unsafe[] = {
        1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,101,102,103,104,
        109,110,111,113,115,117,119,123,135,137,139,143,161,179,389,427,465,512,513,514,515,
        526,530,531,532,540,548,554,556,563,587,601,636,989,990,993,995,1719,1720,1723,
        2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080
    };
    for (size_t i = 0; i < sizeof unsafe / sizeof *unsafe; ++i) {
        if (port != unsafe[i]) continue;
        char message[320];
        snprintf(message, sizeof message, "OpenChamber serve cannot use port %d. Port %d is browser-unsafe "
            "(ERR_UNSAFE_PORT) and is not supported for OpenChamber UI at http://127.0.0.1:%d/. "
            "Use a safe port such as 3000, 5173, 8080, or a high ephemeral port.", port, port, port);
        oc_error(2, message);
    }
    const char *dir = getenv("OPENCHAMBER_LOCAL_DIRECTORY");
    const char *token = getenv("OPENCHAMBER_LOCAL_TOKEN");
    if (!dir || *dir != '/' || !token || strlen(token) < 32 || access(launcher, X_OK) ||
        access(server, X_OK) ||
        getenv("OPENCHAMBER_UI_PASSWORD") || getenv("OPENCHAMBER_UI_PASSWORD_FILE") ||
        getenv("OPENCHAMBER_HANDOFF") || getenv("OPENCHAMBER_UPDATE_OWNER"))
        fail("Expected local loopback configuration");
    if (getenv("OPENCHAMBER_LOCAL_PERSISTENT") && (!owner || global_npm)) validate_dist();
    if (protected_ui()) {
        if (owner && !global_npm) fail("The npm update owner does not support local UI passwords");
        if (!*getenv("OPENCHAMBER_LOCAL_UI_PASSWORD") ||
            (!getenv("OPENCHAMBER_LOCAL_PERSISTENT") && strlen(getenv("OPENCHAMBER_LOCAL_UI_PASSWORD")) < 32) ||
            getenv("OPENCHAMBER_LOCAL_BROWSER_SESSION"))
            fail("Expected a local UI password of at least 32 bytes without session overrides");
        if (!getenv("OPENCHAMBER_LOCAL_PERSISTENT")) validate_dist();
    }
    if (chdir(dir)) fail("Cannot enter project directory");
}

static void ensure_empty(int port) {
    // Settings without a .pid belong to a server that is gone and are written over.
    char path[64];
    struct stat s;
    snprintf(path, sizeof path, "openchamber-%d.pid", port);
    if (!fstatat(registry, path, &s, AT_SYMLINK_NOFOLLOW) || errno != ENOENT)
        fail("Port already registered");
}

// Read before any launch: a restart of several servers must not pass the mode of one to the next.
static const char *own_api_only;

static int launch(int port, const char *host, bool api_only, const LocalEnv *env, const Password *password) {
    ensure_empty(port);
    if (api_only ? setenv("OPENCHAMBER_API_ONLY", "true", 1) : own_api_only ? setenv("OPENCHAMBER_API_ONLY", own_api_only, 1)
        : unsetenv("OPENCHAMBER_API_ONLY")) fail("Cannot configure API-only mode");
    if (setenv("OPENCHAMBER_FOREGROUND_BIND", host, 1)) fail("Cannot set the address to listen on");
    int output = log_file(port, true), gate[2];
    int project = open(".", O_RDONLY|O_DIRECTORY|O_CLOEXEC);
    struct timespec now;
    if (project < 0 || oc_pipe(gate, 0) || clock_gettime(CLOCK_REALTIME, &now))
        fail("Cannot prepare launch");
    Record rec = {
        .version=password->value ? recoverable_launch : 2, .pending=1, .port=port, .root=file_id(profile), .registry=file_id(registry),
        .project=file_id(project), .log=file_id(output), .offset=lseek(output, 0, SEEK_END),
        .started=(long long)now.tv_sec * 1000 + now.tv_nsec / 1000000
    };
    rec.env = *env;
    rec.api_only = api_only;
    snprintf(rec.host, sizeof rec.host, "%s", host);
    if (password->file) strcpy(rec.password_file, password->file);
    else memcpy(rec.key, password->key, sizeof rec.key);
    close(project);
    if (rec.offset < 0) fail("Cannot seek local log");
    char number[16];
    snprintf(number, sizeof number, "%d", port);
#ifdef __APPLE__
    pin_image(&rec);
    int pair[2], listener = control_socket(port, true);
    if (listener < 0 || socketpair(AF_UNIX, SOCK_STREAM, 0, pair) || !oc_bounded(pair[0]))
        fail("Cannot prepare daemon control");
#endif
    int pid = fork();
    if (pid < 0) fail("Cannot fork local server");
    if (!pid) {
        close(gate[1]);
        char ready;
        // EOF if the CLI dies before committing the recovery record.
        if (read(gate[0], &ready, 1) != 1 || ready != 'Y') _exit(125);
        int input = open("/dev/null", O_RDONLY);
        if (setsid() < 0 || dup2(input, 0) < 0 || dup2(output, 1) < 0 || dup2(output, 2) < 0)
            _exit(126);
#ifdef __APPLE__
        if (dup2(listener, oc_listener) < 0 || dup2(pair[1], oc_input) < 0 ||
            oc_close_from(oc_input + 1) || setenv("OPENCHAMBER_CLI_CONTROL", "1", 1)) _exit(126);
#else
        if (password->sealed >= 0 && dup2(password->sealed, restart_fd) < 0) _exit(126);
        if (oc_close_from(password->sealed >= 0 ? restart_fd + 1 : 3)) _exit(126);
#endif
        restore_local(&rec.env);
        umask(own_umask);
        execl(launcher, launcher, "--port", number, NULL);
        _exit(127);
    }
    close(gate[0]);
    if (password->sealed >= 0) close(password->sealed);
    close(output);
    rec.pid = pid;
    rec.ticks = start_ticks(pid);
    int fd = oc_process_open(pid);
    if (!rec.ticks || fd < 0) fail("Cannot identify new process");
    journal(&rec);
    if (write(gate[1], "Y", 1) != 1) fail("Cannot release launch gate");
    close(gate[1]);
#ifdef __APPLE__
    close(listener);
    close(pair[1]);
    // Let the launcher verify its manifest before sending a box larger
    // than the socket buffer. An interrupted handoff fails before startup.
    struct pollfd handshake = {pair[0], POLLIN, 0};
    char ready;
    size_t size = password->box_size;
    if (poll(&handshake, 1, 30000) > 0 && oc_transfer(pair[0], &ready, 1, 0) &&
        ready == 'Y' && oc_transfer(pair[0], &size, sizeof size, 1) && size)
        oc_transfer(pair[0], password->box, size, 1);
    close(pair[0]);
#endif
    bool ok = finish_start(&rec, fd);
    close(fd);
    if (!ok) waitpid(pid, NULL, 0);
    return ok ? pid : 0;
}

// web's record of a foreground server. The next command clears it once the process is gone.
static void record_foreground(int port, const char *host, const Password *password, const char *file, bool api_only, const char *mode) {
    char *text = NULL, pid[16], name[64];
    size_t size;
    LocalEnv env = {0};
    capture_local(&env);
    FILE *out = open_memstream(&text, &size);
    if (!out) fail("Cannot prepare launch settings");
    fprintf(out, "{\"port\":%d,\"host\":", port);
    oc_quote_to(out, host, strlen(host));
    fprintf(out, ",\"launchMode\":\"%s\",", mode);
    if (password->value && !file) {
        fputs("\"uiPassword\":", out);
        oc_quote_to(out, password->value, strlen(password->value));
        fputc(',', out);
    }
    fprintf(out, "\"hasUiPassword\":%s,\"apiOnly\":%s,\"startedAt\":%lld,\"launchEnv\":{",
            password->value ? "true" : "false", api_only ? "true" : "false", (long long)time(NULL) * 1000);
    write_local(out, &env);
    if (file) {
        fprintf(out, "%s\"OPENCHAMBER_UI_PASSWORD_FILE\":", env.present ? "," : "");
        oc_quote_to(out, file, strlen(file));
    }
    fputs("}}", out);
    if (ferror(out) || fclose(out)) fail("Cannot encode launch settings");
    snprintf(name, sizeof name, "openchamber-%d.json", port);
    save(registry, name, text, size);
    free(text);
    snprintf(pid, sizeof pid, "%d", getpid());
    snprintf(name, sizeof name, "openchamber-%d.pid", port);
    save(registry, name, pid, strlen(pid));
}

// --quiet prints the port once the server listens, and sends its output to the log.
static void quiet_foreground(int port, const char *host, const char *generated) {
    int owner_pid = getpid(), output = log_file(port, true), pid = fork();
    if (pid < 0) fail("Cannot start foreground server");
    if (!pid) {
        if (fork()) _exit(0);
        char address[INET6_ADDRSTRLEN];
        struct sockaddr_storage to;
        socklen_t size;
        dial_address(host, address);
        // The profile locks belong to the server.
        int out = dup(1);
        for (int i = 3; i < 1024; ++i) if (i != out) close(i);
        for (int i = 0; i < 1500 && !kill(owner_pid, 0); ++i) {
            struct timespec nap = {.tv_nsec = 100000000};
            int fd = socket_address(address, port, &to, &size) ? probe_connect((struct sockaddr *)&to, size) : -1;
            if (fd >= 0) {
                dprintf(out, *generated ? "%d pass:%s\n" : "%d\n", port, generated);
                _exit(0);
            }
            nanosleep(&nap, NULL);
        }
        _exit(0);
    }
    waitpid(pid, NULL, 0);
    fflush(stdout);
    if (dup2(output, 1) < 0 || dup2(output, 2) < 0) fail("Cannot open the server log");
    close(output);
}

static bool stop(Running *item) {
    if (item->web) return web_stop(item);
#ifdef __APPLE__
    int fd = control_request(&item->record, 'S');
    if (fd < 0) return false;
    close(fd);
#else
    if (!matches(&item->record) ||
        (oc_process_signal(item->fd, SIGTERM) && errno != ESRCH)) return false;
#endif
    for (int i = 0; i < 1650; ++i) {
        oc_tick();
        // As web: thirty seconds to shut down, then the hard way.
        if (i == 1500 && matches(&item->record)) web_signal(item, SIGKILL);
        if (exited(item->fd, 20)) {
            forget(&item->record);
            close(item->fd);
            return true;
        }
    }
    return false;
}

static int compare_ports(const void *a, const void *b) {
    const Running *x = a, *y = b;
    return x->record.port - y->record.port;
}

static int compare_started(const void *a, const void *b) {
    const Running *x = a, *y = b;
    if (x->record.started == y->record.started) return compare_ports(a, b);
    return x->record.started < y->record.started ? -1 : 1;
}

static size_t add_ports(Running **items, size_t count, int folder, bool web, int target) {
    DIR *dir = fdopendir(openat(folder, ".", O_RDONLY|O_DIRECTORY|O_CLOEXEC));
    if (!dir) fail("Cannot scan local instances");
    struct dirent *entry;
    for (;;) {
        errno = 0;
        entry = readdir(dir);
        if (!entry) {
            if (errno) fail("Cannot list local instances");
            break;
        }
        int port;
        char name[64];
        if (sscanf(entry->d_name, web ? "openchamber-%5d" : ".cli-%5d", &port) != 1 || port < 1 || port > 65535 ||
            (target >= 0 && target != port)) continue;
        bool known = false;
        for (size_t i = 0; i < count; ++i) known |= (*items)[i].record.port == port;
        snprintf(name, sizeof name, web ? "openchamber-%d.pid" : ".cli-%d.state", port);
        if (known || strcmp(entry->d_name, name)) continue;
        if (count >= SIZE_MAX / sizeof **items) fail("Too many local instances");
        Running *next = realloc(*items, (count + 1) * sizeof **items);
        if (!next) fail("Too many local instances");
        *items = next;
        next[count] = (Running){.web = web};
        next[count++].record.port = port;
    }
    closedir(dir);
    return count;
}

static size_t discover(Running **items, int target) {
    size_t count = add_ports(items, 0, profile, false, target);
    count = add_ports(items, count, registry, true, target);
    size_t alive = 0;
    for (size_t i = 0; i < count; ++i) {
        Record record;
        Running web;
        if ((*items)[i].web) {
            if (web_lookup((*items)[i].record.port, &web) >= 0) (*items)[alive++] = web;
            continue;
        }
        int fd = lookup((*items)[i].record.port, &record);
        if (fd >= 0) (*items)[alive++] = (Running){.record=record, .fd=fd};
        // The record beside the log still tells about a running server whose own one is damaged.
        else if (web_lookup((*items)[i].record.port, &web) >= 0) (*items)[alive++] = web;
    }
    return alive;
}

static int parse_port(const char *s) {
    const char *original = s;
    if (!s || (*s == '-' && (!s[1] || strspn(s+1, "0123456789") != strlen(s+1))))
        oc_error(2, "Missing value for --port.");
    size_t len = trimmed(&s);
    if (!len) oc_error(2, "Missing value for --port.");
    long port = strtol(s, NULL, 10);
    size_t sign = *s == '-';
    if (len == sign || strspn(s + sign, "0123456789") != len - sign) {
        char *error;
        if (asprintf(&error, "Invalid port value: %s", original) < 0) fail("Out of memory");
        oc_error(2, error);
    }
    if (port < 1 || port > 65535) {
        char error[80];
        snprintf(error, sizeof error, "Invalid port value: %ld", port);
        oc_error(2, error);
    }
    return (int)port;
}

static int parse_lines(const char *s) {
    long n = s ? strtol(s, NULL, 10) : 0;
    return n > 0 && n <= INT_MAX ? (int)n : 200;
}

// Trimmed, or NULL for a blank value, which web treats as absent.
static const char *host_text(const char *value) {
    if (!value) return NULL;
    size_t n = trimmed(&value);
    if (!n) return NULL;
    if (n >= host_bytes) oc_error(2, "The address to listen on is too long");
    char *copy = strndup(value, n);
    if (!copy) fail("Out of memory");
    return copy;
}

// A damaged record looks like one of a server without a password, and only the server knows better.
static bool locked(const Running *live, const char *known) {
    char answer[1024] = "";
    const Record *rec = &live->record;
    if (known || *rec->password_file) return false;
    if (rec->version >= protected_launch) return true;
    if (ask(rec->port, rec->host, "GET /auth/session", answer, sizeof answer)) return false;
    return live->bare || !strncmp(answer, "HTTP/1.1 401", 12);
}

static const char *kept_password(const Running *live) {
    const Record *rec = &live->record;
    char generated[17] = "";
    if (live->web_password) return live->web_password;
    // web kept none for a server whose password comes from a file.
    if (!*rec->password_file && rec->version == recoverable_launch)
        return prepare_password(NULL, NULL, NULL, rec, generated).value;
    if (live->foreground && !process_env(rec->pid, "OPENCHAMBER_LOCAL_PASSWORD_FROM"))
        return process_env(rec->pid, "OPENCHAMBER_LOCAL_UI_PASSWORD");
    return NULL;
}

// What `update` needs to start a server again after it was stopped: "NAME=value" to set, "-NAME" to unset and
// "api-only", each ended by a zero byte. 3 when the server has a password that cannot be read.
static int print_kept(const Running *live, const char *known) {
    const Record *rec = &live->record;
    const char *values[key_count];
    // As in web, a server that comes back without a password of its own takes the one of the person's shell.
    const char *shell = getenv("OPENCHAMBER_UI_PASSWORD");
    if (blank(shell) && locked(live, known)) return 3;
    if (live->web ? live->web_env : rec->version != 1) {
        unpack_local(&rec->env, values);
        for (unsigned i = 0; i < key_count; ++i)
            printf(values[i] ? "%s%s=%s%c" : "%s%s%s%c", values[i] ? "" : "-", local_keys[i], values[i] ? values[i] : "", 0);
        if (!*rec->password_file) printf("-OPENCHAMBER_UI_PASSWORD_FILE%c", 0);
    }
    if (*rec->password_file) printf("-OPENCHAMBER_UI_PASSWORD%cOPENCHAMBER_UI_PASSWORD_FILE=%s%c", 0, rec->password_file, 0);
    else if (known) printf("-OPENCHAMBER_UI_PASSWORD_FILE%cOPENCHAMBER_UI_PASSWORD=%s%c", 0, known, 0);
    printf("-OPENCHAMBER_LOCAL_UI_PASSWORD%c", 0);
    if (rec->api_only) printf("api-only%c", 0);
    return 0;
}

// What a server gave its own children is not the choice of the person in a terminal it opened.
static void drop_injected(void) {
    const char *list = getenv("OPENCHAMBER_INJECTED_ENV");
    char *copy = list && *list ? strdup(list) : NULL, *rest = NULL;
    for (char *name = copy ? strtok_r(copy, ",", &rest) : NULL; name; name = strtok_r(NULL, ",", &rest))
        if (!strchr(name, '=')) unsetenv(name);
    if (copy) unsetenv("OPENCHAMBER_INJECTED_ENV");
    unsetenv("OPENCHAMBER_CLI_PROGRAM");
    unsetenv("OPENCHAMBER_CLI_FOREGROUND");
    free(copy);
}

// True in the process a service manager watches, not in a shell somebody opened under it.
static bool under_service(void) {
#ifdef __APPLE__
    const char *name = getenv("XPC_SERVICE_NAME");
    return getppid() == 1 && name && !strcmp(name, "dev.openchamber.web");
#else
    const char *pid = getenv("SYSTEMD_EXEC_PID"), *journal = getenv("JOURNAL_STREAM");
    unsigned long long dev, ino;
    struct stat s;
    return (pid && atoi(pid) == getpid()) || (journal && sscanf(journal, "%llu:%llu", &dev, &ino) == 2 &&
        !fstat(2, &s) && s.st_dev == dev && s.st_ino == ino);
#endif
}

static int run_quietly(const char *const args[]) {
    fflush(NULL);
    pid_t pid = fork();
    if (!pid) {
        execvp(args[0], (char **)args);
        _exit(127);
    }
    int status = -1;
    while (pid > 0 && waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    return pid > 0 && WIFEXITED(status) ? WEXITSTATUS(status) : 127;
}

// With pnpm 11 and newer `openchamber update` of 2.12.1 starts its background servers again from the old version, which
// stays in the store beside the new one. The service cannot share the data with them, so it moves them to this version.
// One restart moves them all: the first of them starts only when the last old one is gone.
static void renew_older(void) {
    char *self = cli_path();
    if (!self) fail("Cannot look for older servers");
    fflush(NULL);
    pid_t pid = fork();
    if (pid < 0) fail("Cannot look for older servers");
    if (!pid) {
        // These belong to the service. Its password is not the one of the other servers.
        const char *own[] = {"INVOCATION_ID", "JOURNAL_STREAM", "SYSTEMD_EXEC_PID", "XPC_SERVICE_NAME", "OPENCHAMBER_UI_PASSWORD",
                             "OPENCHAMBER_UI_PASSWORD_FILE", "OPENCHAMBER_HOST", "OPENCHAMBER_API_ONLY"};
        bool user = getenv("MANAGERPID"), unit = getenv("INVOCATION_ID");
        for (size_t i = 0; i < sizeof own / sizeof *own; ++i) unsetenv(own[i]);
        unsetenv("MANAGERPID");
        if (run_quietly((const char *[]){self, "--older-background", NULL})) _exit(0);
        puts("Moving the other OpenChamber servers to this version");
        if (setenv("OPENCHAMBER_RESTART_OLDER", "1", 1)) _exit(1);
        // A scope of their own, so that they do not end with the service.
        const char *manager = user ? "--user" : "--system";
        if (unit && !run_quietly((const char *[]){"systemd-run", manager, "--scope", "--collect", "--quiet", "--", "true", NULL}))
            _exit(run_quietly((const char *[]){"systemd-run", manager, "--scope", "--collect", "--quiet", "--", self, "restart", "--quiet", NULL}));
        _exit(run_quietly((const char *[]){self, "restart", "--quiet", NULL}));
    }
    while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
    free(self);
}

int main(int argc, char **argv) {
    own_umask = umask(077);
    drop_injected();
#ifdef __APPLE__
    unsetenv("OPENCHAMBER_CLI_CONTROL");
    if (argc == 5 && !strcmp(argv[1], "--session-accepted"))
        return accepted(atoi(argv[2]), atoi(argv[3]), atoi(argv[4])) ? 0 : 1;
#endif
    bool json = false, quiet = false, all = false, follow = true, foreground = false, api_only = false;
    const char *bind_host = NULL, *hostname = NULL;
    bool lan = false;
    int target = -1, lines = 200;
    const char *cmd = NULL, *password = NULL;
    char generated[17] = "";
    for (int i = 1; i < argc; ++i) {
        if (!strcmp(argv[i], "--json")) json = true;
        if (!strcmp(argv[i], "--quiet") || !strcmp(argv[i], "-q")) quiet = true;
    }
    oc_output_init(json, quiet);
    // The dev launcher owns the process and waits for its listening line.
    // Keep its PID, session and stderr instead of registering a daemon.
    if (argc == 3 && !strcmp(argv[1], "--dev-server")) {
        int port = parse_port(argv[2]);
        if (!protected_ui() || getenv("OPENCHAMBER_LOCAL_PERSISTENT"))
            fail("Development requires a disposable profile and a local UI password");
        paths();
        validate_launch(port);
        char number[16];
        snprintf(number, sizeof number, "%d", port);
        umask(own_umask);
        execl(launcher, launcher, "--port", number, NULL);
        fail("Cannot start development server");
    }
    // Internal snapshot for the sibling session helper. Reuse lifecycle
    // validation under both locks without changing public status output.
    if ((argc == 2 || argc == 3) && !strcmp(argv[1], "--session-owners")) {
        int port = argc == 3 ? parse_port(argv[2]) : -1;
        resolve_data_dir();
        home_folder();
        paths();
        Running *live = NULL;
        size_t count = discover(&live, port);
        if (count > 1) qsort(live, count, sizeof *live, compare_ports);
        putchar('[');
        for (size_t i = 0; i < count; ++i) {
            const Record *r = &live[i].record;
            char address[INET6_ADDRSTRLEN];
            dial_address(r->host, address);
            printf("%s{\"port\":%d,\"pid\":%d,\"address\":\"%s\",\"identity\":\"%llu:%llu:%llu:%llu:%llu\"%s}",
                   i ? "," : "", r->port, r->pid, address, r->ticks,
                   (unsigned long long)r->root.dev, (unsigned long long)r->root.ino,
                   (unsigned long long)r->registry.dev, (unsigned long long)r->registry.ino,
                   r->version >= protected_launch ? ",\"protected\":true" : "");
        }
        puts("]");
        return 0;
    }
    // The entry of the npm package waits for these when an old `openchamber update` starts it beside them.
    // Exit 0: every older server runs in the background, and there is one.
    bool background = argc == 2 && !strcmp(argv[1], "--older-background");
    if (background || (argc == 2 && !strcmp(argv[1], "--older-servers"))) {
        resolve_data_dir();
        home_folder();
        paths();
        Running *live = NULL;
        size_t count = discover(&live, -1), older = 0;
        for (size_t i = 0; i < count; ++i) {
            if (signs_place(live[i].record.pid)) continue;
            if (background && live[i].foreground) return 1;
            if (!background) printf("%d\n", live[i].record.pid);
            ++older;
        }
        if (background && !older) return 1;
        return 0;
    }
    // The password a running server was started with, for the program of the other commands to sign in.
    // It goes to that program only, never to a terminal.
    bool kept = argc == 3 && !strcmp(argv[1], "--launch-settings");
    if (kept || (argc == 3 && !strcmp(argv[1], "--launch-password"))) {
        struct stat pipe;
        int port = parse_port(argv[2]);
        if (fstat(1, &pipe) || S_ISREG(pipe.st_mode) || S_ISCHR(pipe.st_mode)) fail("This is not a command");
        resolve_data_dir();
        home_folder();
        paths();
        Running *live = NULL;
        if (!discover(&live, port)) return 1;
        const char *known = kept_password(live);
        if (kept) return print_kept(live, known);
        if (!known) return 1;
        fputs(known, stdout);
        return 0;
    }
    oc_parse(&argc, &argv);
    json = quiet = false;
    for (int i = 1; i < argc; ++i) {
        if (!strcmp(argv[i], "--json")) json = true;
        if (!strcmp(argv[i], "--quiet") || !strcmp(argv[i], "-q")) quiet = true;
    }
    oc_output_init(json, quiet);
    for (int i = 1; i < argc; ++i) {
        const char *arg = argv[i];
        if (!strcmp(arg, "--foreground") || !strcmp(arg, "--no-daemon")) { foreground = true; continue; }
        // The background is the default, so web takes these without effect.
        if (!strcmp(arg, "--daemon") || !strcmp(arg, "-d")) continue;
        if (!strcmp(arg, "--api-only")) { api_only = true; continue; }
        if (!strcmp(arg, "--json") || !strcmp(arg, "--quiet") || !strcmp(arg, "-q")) continue;
        if (!strcmp(arg, "--ui-password")) {
            password = i+1 < argc && argv[i+1][0] != '-' ? argv[++i] : "";
            continue;
        }
        if (!strncmp(arg, "--ui-password=", 14)) { password = arg + 14; continue; }
        if (!strcmp(arg, "--host") || !strncmp(arg, "--host=", 7)) {
            const char *value = arg[6] && arg[7] ? arg + 7 : i+1 < argc && argv[i+1][0] != '-' ? argv[++i] : "";
            bind_host = host_text(value);
            if (!bind_host) oc_error(2, "Missing value for --host.");
            continue;
        }
        if (!strcmp(arg, "--hostname") || !strncmp(arg, "--hostname=", 11)) {
            const char *value = arg[10] && arg[11] ? arg + 11 : i+1 < argc && argv[i+1][0] != '-' ? argv[++i] : NULL;
            if (value) hostname = value;
            continue;
        }
        if (!strcmp(arg, "--lan")) { lan = true; continue; }
        if (!strcmp(arg, "--port") || !strcmp(arg, "-p")) target = parse_port(argv[++i]);
        else if (!strncmp(arg, "--port=", 7)) target = parse_port(arg + 7);
        else if (!strcmp(arg, "--plain")) oc_plain();
        else if (!strcmp(arg, "--no-follow")) follow = false;
        else if (!strcmp(arg, "--all")) all = true;
        else if (!strcmp(arg, "--lines")) lines = parse_lines(i+1 < argc && argv[i+1][0] != '-' ? argv[++i] : NULL);
        else if (!strncmp(arg, "--lines=", 8)) lines = parse_lines(arg + 8);
        else if (!cmd && *arg != '-') cmd = arg;
        else oc_error(2, "Unsupported local option");
    }
    bool start = !cmd || !strcmp(cmd, "start") || !strcmp(cmd, "serve");
    if (!bind_host && lan) bind_host = "0.0.0.0";
    if (!bind_host) bind_host = host_text(hostname);
    if (!bind_host) bind_host = host_text(getenv("OPENCHAMBER_HOST"));
    if (!bind_host) bind_host = "127.0.0.1";
    if (unsetenv("OPENCHAMBER_FOREGROUND_BIND")) fail("Cannot clear foreground address");
    const char *mode = getenv("OPENCHAMBER_API_ONLY");
    if (mode && !(own_api_only = strdup(mode))) fail("Out of memory");
    bool restart = cmd && !strcmp(cmd, "restart");
    bool show_logs = cmd && !strcmp(cmd, "logs");
    if (!start && !restart && !show_logs && strcmp(cmd, "stop") && strcmp(cmd, "status"))
        oc_unknown(cmd, NULL);
    if (!show_logs && (all || !follow || lines != 200)) oc_error(2, "Expected logs command");
    if (start && foreground && under_service()) renew_older();
    resolve_data_dir();
    home_folder();
    paths();
    const char *fallback = getenv("OPENCHAMBER_UI_PASSWORD");
    if (!fallback) fallback = getenv("OPENCHAMBER_LOCAL_UI_PASSWORD");
    const char *file = getenv("OPENCHAMBER_UI_PASSWORD_FILE");
    char absolute[PATH_MAX];
    if (start || restart) {
        if (file) {
            char cwd[PATH_MAX];
            if (!*file || strlen(file) >= PATH_MAX) fail("Invalid OPENCHAMBER_UI_PASSWORD_FILE");
            if (*file != '/') {
                if (!getcwd(cwd, sizeof cwd) || snprintf(absolute, sizeof absolute, "%s/%s", cwd, file) >= PATH_MAX)
                    fail("Cannot resolve OPENCHAMBER_UI_PASSWORD_FILE");
                file = absolute;
            }
        }
        unsetenv("OPENCHAMBER_UI_PASSWORD");
        unsetenv("OPENCHAMBER_UI_PASSWORD_FILE");
        launch_settings();
    }
    Running *instances = NULL;
    size_t n = discover(&instances, show_logs || start ? -1 : target);
    if (restart && getenv("OPENCHAMBER_RESTART_OLDER")) {
        size_t left = 0;
        for (size_t i = 0; i < n; ++i)
            if (!signs_place(instances[i].record.pid)) instances[left++] = instances[i];
        n = left;
        unsetenv("OPENCHAMBER_RESTART_OLDER");
    }
    if (n > 1) qsort(instances, n, sizeof *instances, show_logs && !all ? compare_started : compare_ports);
    if (start) {
        Password selected = prepare_password(file, password, fallback, NULL, generated);
        int port = target < 0 ? 3000 : target;
        validate_launch(port);
        int existing = 0;
        for (size_t i = 0; i < n; ++i)
            if (instances[i].record.port == port) existing = instances[i].record.pid;
        // The server refuses to share the data with one of an older version. Its own words name no port and no way on.
        for (size_t i = 0; i < n; ++i) {
            if ((target >= 0 && existing) || signs_place(instances[i].record.pid)) continue;
            char error[256];
            snprintf(error, sizeof error, "An older OpenChamber server still runs on port %d (PID: %d) and this version cannot share its data. %s",
                     instances[i].record.port, instances[i].record.pid, instances[i].foreground
                         ? "Stop it where it was started, then try again."
                         : "Run \"openchamber restart\" to go on with this version.");
            fail(error);
        }
        if (existing || (target >= 0 ? !available_port(bind_host, port) : !default_port_free(bind_host, port))) {
            if (target >= 0) {
                char error[192];
                Occupant who;
                if (existing) snprintf(error, sizeof error, "OpenChamber is already running on port %d (PID: %d)", port, existing);
                else if (probe(port, bind_host, &who) && !strcmp(who.runtime, "desktop"))
                    snprintf(error, sizeof error, "Port %d is used by OpenChamber Desktop app. Choose another port or stop the desktop app.", port);
                else if (*who.runtime) snprintf(error, sizeof error, "OpenChamber is already running on port %d. "
                    "Use `openchamber status` or `openchamber stop --port %d`.", port, port);
                else snprintf(error, sizeof error, "Port %d is already in use by another process.", port);
                fail(error);
            }
            Occupant who;
            oc_reassigned(probe(port, NULL, &who) ? who.runtime : existing ? "web" : NULL);
            port = 0;
        }
        check_exposure(bind_host, &selected, fallback);
        bool reassigned = !port;
        oc_starting(port, protected_ui() || !loopback_host(bind_host));
        if (!port) {
            port = available_port(bind_host, 0);
            if (!port) fail("No local port available");
        }
        if (foreground) {
            if (json) oc_error(2, "--json is not supported with --foreground. Use --json with background (daemon) mode instead.");
            if (oc.human) {
                char number[16] = "auto";
                if (!reassigned) snprintf(number, sizeof number, "%d", port);
                printf("Starting OpenChamber on port %s (foreground)\n", number);
                if (*generated) printf("Generated UI password: %s\nSave this password — it is not shown again.\n", generated);
                fflush(stdout);
            }
            // The entry of the npm package is web's server itself: the command that runs it keeps the record. After a
            // wait for an older server that record can be gone.
            const char *entry = getenv("OPENCHAMBER_SERVER_ENTRY");
            if (entry) {
                if (!strcmp(entry, "waited")) record_foreground(port, bind_host, &selected, file, api_only, "daemon");
                unsetenv("OPENCHAMBER_SERVER_ENTRY");
            } else {
                record_foreground(port, bind_host, &selected, file, api_only, "foreground");
                setenv("OPENCHAMBER_CLI_FOREGROUND", "1", 1);
            }
            if (oc.quiet) quiet_foreground(port, bind_host, generated);
            // web kept no password that came from a file for the other commands.
            if (setenv("OPENCHAMBER_FOREGROUND_BIND", bind_host, 1) ||
                (file ? setenv("OPENCHAMBER_LOCAL_PASSWORD_FROM", "file", 1) : unsetenv("OPENCHAMBER_LOCAL_PASSWORD_FROM")) ||
                (file ? setenv("OPENCHAMBER_LOCAL_PASSWORD_PATH", file, 1) : unsetenv("OPENCHAMBER_LOCAL_PASSWORD_PATH")) ||
                (api_only && setenv("OPENCHAMBER_API_ONLY", "true", 1))) fail("Cannot configure the foreground server");
            // The supervisor owns this PID, its logs and restart policy. The
            // profile locks and password recovery descriptor close on exec.
            char number[16];
            snprintf(number, sizeof number, "%d", port);
            // A shell script starts programs in the background with these ignored, and the server must still end on them.
            signal(SIGINT, SIG_DFL);
            signal(SIGQUIT, SIG_DFL);
            umask(own_umask);
            execl(launcher, launcher, "--port", number, NULL);
            fail("Cannot start foreground server");
        }
        LocalEnv env = {0};
        capture_local(&env);
        int pid = launch(port, bind_host, api_only, &env, &selected);
        if (!pid) fail("Local server failed to start. Check the server log.");
        oc_started(port, pid, protected_ui(), loopback_host(bind_host) ? NULL : bind_host, *generated ? generated : NULL);
        return 0;
    }
    OcInstance *items = calloc(n + 1, sizeof *items);
    if (!items) fail("Cannot prepare local instance list");
    bool older = false;
    for (size_t i = 0; i < n; ++i) {
        Record *rec = &instances[i].record;
        items[i] = (OcInstance){.port=rec->port, .pid=rec->pid, .to_port=rec->port, .host=rec->host,
                                .password=rec->version >= protected_launch, .foreground=instances[i].foreground,
                                .older=!show_logs && !signs_place(rec->pid)};
        older |= items[i].older;
        // Its service manager starts a foreground server again, as it did for web.
        if (restart && !instances[i].foreground) {
            const char *known = instances[i].web_password ? instances[i].web_password : blank(fallback) ? NULL : fallback;
            if (!file && !password && rec->version < protected_launch && locked(&instances[i], known))
                oc_error(1, "The server asks for a password that could not be read. Nothing was stopped. "
                            "Pass it with --ui-password or OPENCHAMBER_UI_PASSWORD.");
            instances[i].password = prepare_password(*rec->password_file ? rec->password_file : file,
                                                     password, known, rec, generated);
            items[i].password = protected_ui();
            check_exposure(rec->host, &instances[i].password, known);
            validate_launch(rec->port);
            if (rec->version == 1 || (instances[i].web && !instances[i].web_env)) capture_local(&rec->env);
        }
    }
    if (!n && target >= 0 && !show_logs) {
        Occupant who;
        if (probe(target, bind_host, &who)) {
            bool desktop = !strcmp(who.runtime, "desktop");
            items[0] = (OcInstance){.port=target, .pid=who.pid, .host="", .runtime=desktop ? "desktop" : "unmanaged"};
            if (!strcmp(cmd, "status")) oc_status(items, 1);
            else if (!restart) {
                oc_begin(false);
                if (oc.human && !desktop) {
                    char text[96];
                    snprintf(text, sizeof text, "found unmanaged OpenChamber instance on port %d", target);
                    oc_log(34, text, "attempting shutdown");
                }
                int stopped = desktop ? 0 : stop_unmanaged(target, bind_host, &who);
                oc_foreign_stop(target, who.runtime, stopped);
                return desktop || stopped ? 0 : 1;
            } else {
                oc_begin(true);
                if (desktop) { oc_desktop_restart(target); return 0; }
                char answer[1024];
                if (!file && !password && !fallback && !ask(target, bind_host, "GET /auth/session", answer, sizeof answer))
                    oc_error(1, "The server asks for a password that could not be read. Nothing was stopped. "
                                "Pass it with --ui-password or OPENCHAMBER_UI_PASSWORD.");
                // Without its settings it becomes an ordinary background server of this profile.
                oc_progress(true, target, who.pid, "daemon");
                if (stop_unmanaged(target, bind_host, &who) != 1) oc_error(1, "Could not stop local server");
                web_forget(target);
                Password selected = prepare_password(file, password, fallback, NULL, generated);
                check_exposure(bind_host, &selected, fallback);
                validate_launch(target);
                LocalEnv env = {0};
                capture_local(&env);
                items[0].to_port = target;
                if (!launch(target, bind_host, api_only, &env, &selected)) items[0].error = "Could not restart local server";
                oc_result(true, items[0]);
                oc_finish(true, items, 1, target, *generated ? generated : NULL);
            }
            return 0;
        }
    }
    if (!show_logs && target < 0 && !strcmp(cmd, "status")) {
        Occupant who;
        int port = desktop_port();
        bool listed = !port;
        for (size_t i = 0; i < n; ++i) listed |= items[i].port == port;
        if (!listed && probe(port, NULL, &who) && !strcmp(who.runtime, "desktop"))
            items[n++] = (OcInstance){.port=port, .pid=who.pid, .host="", .runtime="desktop"};
    }
    if (show_logs) {
        close(profile);
        close(registry);
        oc_logs(data_dir, items, n, target, all, follow, lines ? lines : 200);
    } else if (!strcmp(cmd, "status")) oc_status(items, n);
    else {
        bool failed = false;
        oc_begin(restart);
        // This version starts beside no older server, so all of them have to be gone before the first comes back.
        // Each comes back in its own folder: who replaces it, as the desktop app, was not started there.
        char (*folders)[PATH_MAX] = calloc(n + 1, sizeof *folders);
        if (!folders) fail("Cannot prepare local instance list");
        for (size_t i = 0; restart && older && i < n; ++i) {
            if (!own_workspace || !process_folder(items[i].pid, folders[i])) *folders[i] = 0;
            if (!stop(&instances[i])) items[i].error = "Could not stop local server";
        }
        for (size_t i = 0; i < n; ++i) {
            oc_progress(restart, items[i].port, items[i].pid, oc_mode(&items[i]));
            if (restart && !instances[i].foreground) select_password(instances[i].password.value);
            if (*folders[i]) {
                workspace(folders[i]);
                if (chdir(folders[i]) || setenv("OPENCHAMBER_LOCAL_DIRECTORY", folders[i], 1)) fail("Cannot enter project directory");
            }
            static char slow[64];
            snprintf(slow, sizeof slow, "Timed out stopping pid %d", items[i].pid);
            if (restart && older ? items[i].error != NULL : !stop(&instances[i])) {
                items[i].error = restart ? slow : strdup(slow);
                failed = true;
            }
            else if (restart && !instances[i].foreground && !launch(items[i].port, instances[i].record.host, instances[i].record.api_only, &instances[i].record.env, &instances[i].password))
                items[i].error = "Could not restart local server";
            oc_result(restart, items[i]);
        }
        oc_finish(restart, items, n, target, *generated && n ? generated : NULL);
        return failed ? 1 : 0;
    }
    return 0;
}
