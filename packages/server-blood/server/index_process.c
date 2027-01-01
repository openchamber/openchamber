#define _GNU_SOURCE
#ifdef _WIN32
#include "win_child.h"
#else
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef __APPLE__
#include <sys/mman.h>
#include <sys/prctl.h>
#endif
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <strings.h>
#endif
#include "tree_git.h"

const tree_engine *tree_git;

static int config_alpha(char c) {
    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}

static int config_word(char c) {
    return config_alpha(c) || (c >= '0' && c <= '9') || c == '-';
}

static int config_space(char c) { return c == ' ' || c == '\t' || c == '\r'; }

static int config_name(const char *p, size_t n, const char *name) {
    return n == strlen(name) && !strncasecmp(p, name, n);
}

static int worktree_mode(char *value) {
    if (!*value || !strcasecmp(value,"false") || !strcasecmp(value,"off") || !strcasecmp(value,"no")) return 1;
    if (!strcasecmp(value,"true") || !strcasecmp(value,"on") || !strcasecmp(value,"yes")) return 2;
    char *end;
    errno = 0;
    long number = strtol(value, &end, 0);
    if (errno || end == value || (*end && (end[1] || !strchr("kKmMgG", *end)))) return 0;
    return number ? 2 : 1;
}

// Scan only the bounded, no-follow snapshot from repo_text. Never resolve
// includes or reopen a mutable path. Return 0 on ambiguity, 1 for safe,
// 2 for safe with a second per-worktree file to check.
int ocindex_tree_config(const char *p, int common) {
    int mode = 1, section = 0, filter = 0, diff = 0, core = 0, extensions = 0;
    if (!strncmp(p, "\xef\xbb\xbf", 3)) p += 3;
    while (*p) {
        if (config_space(*p) || *p == '\n') { p++; continue; }
        if (*p == '#' || *p == ';') { p += strcspn(p, "\n"); continue; }
        if (*p == '[') {
            const char *name = ++p;
            while (config_word(*p)) p++;
            size_t n = p - name;
            if (!n || config_name(name,n,"include") || config_name(name,n,"includeif")) return 0;
            int sub = *p == '.';
            while (*p == '.' || config_word(*p)) p++;
            if (config_space(*p)) {
                sub = 1;
                while (config_space(*p)) p++;
                if (*p++ != '"') return 0;
                while (*p && *p != '"') {
                    if (*p == '\\') p++;
                    if (!*p || *p == '\n') return 0;
                    p++;
                }
                if (*p++ != '"') return 0;
            }
            if (*p++ != ']') return 0;
            section = 1;
            filter = config_name(name,n,"filter");
            diff = sub && config_name(name,n,"diff");
            core = !sub && config_name(name,n,"core");
            extensions = !sub && config_name(name,n,"extensions");
            continue;
        }
        if (!section || !config_alpha(*p)) return 0;
        const char *key = p;
        while (config_word(*p)) p++;
        size_t n = p - key;
        if (filter || (diff && (config_name(key,n,"command") || config_name(key,n,"textconv"))) ||
            (core && config_name(key,n,"sshcommand"))) return 0;
        int toggle = common && extensions && config_name(key,n,"worktreeconfig");
        while (config_space(*p)) p++;
        if (!*p || *p == '\n') {
            if (toggle) mode = 2;
            continue;
        }
        if (*p++ != '=') return 0;
        // A backslash in a comment must never swallow the next key.
        char value[64];
        size_t used = 0, keep = 0;
        int quoted = 0;
        while (*p && *p != '\n') {
            char c = *p++;
            if (!quoted && (c == '#' || c == ';')) { p += strcspn(p, "\n"); break; }
            if (c == '"') { quoted = !quoted; continue; }
            if (c == '\\') {
                if (*p == '\r' && p[1] == '\n') p++;
                if (*p == '\n') { p++; continue; }
                if (!*p || !strchr("ntb\"\\", *p)) return 0;
                c = *p++;
                if (toggle) return 0;
            }
            if (!toggle || (!quoted && config_space(c) && !used)) continue;
            if (used == sizeof value - 1) return 0;
            value[used++] = c;
            if (quoted || !config_space(c)) keep = used;
        }
        if (quoted) return 0;
        if (toggle) {
            value[keep] = 0;
            mode = worktree_mode(value);
            if (!mode) return 0;
        }
    }
    return mode;
}

// One private index per HTTP operation. Never export its path to ordinary
// commands. A separate supervisor owns descendants, including hook children.
typedef struct {
    char folder[1024], index[1100], home[4096];
#ifdef _WIN32
    char hooks[1100], config[1100];
    HANDLE streams[2];
    win_child child;
    DWORD code;
    int ended;
#else
    int streams[2], stop;
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    int failed;
#endif
#endif
    pid_t pid;
    char *data[2];
    size_t size[2];
    void *native;
    int local_commit;
} operation;

operation *ocindex_new(const char *home) {
    operation *op = calloc(1, sizeof *op);
    if (!op) return NULL;
#ifdef _WIN32
    if (!win_child_folder(op->folder, sizeof op->folder, "oc-index")) { free(op); return NULL; }
    snprintf(op->index, sizeof op->index, "GIT_INDEX_FILE=%s/index", op->folder);
    // Git resolves /dev/null/hook against the current drive, where any user
    // may create folders. These names stay absent in the private folder.
    snprintf(op->hooks, sizeof op->hooks, "core.hooksPath=%s/hooks", op->folder);
    snprintf(op->config, sizeof op->config, "GIT_CONFIG_GLOBAL=%s/config", op->folder);
    if (snprintf(op->home, sizeof op->home, "HOME=%s", home) < (int)sizeof op->home) return op;
    unlinkat(AT_FDCWD, op->folder, AT_REMOVEDIR);
    free(op);
    return NULL;
#else
#ifdef __APPLE__
    size_t size = confstr(_CS_DARWIN_USER_TEMP_DIR, op->folder, sizeof op->folder);
    if (!size || size > sizeof op->folder ||
        strlcat(op->folder, "oc-index-XXXXXXXX", sizeof op->folder) >= sizeof op->folder) {
        free(op);
        return NULL;
    }
#else
    // /tmp itself keeps others away from the new folder, a folder of somebody else does not.
    struct stat shared;
    int ours = !lstat("/tmp/opencode", &shared) && S_ISDIR(shared.st_mode) && shared.st_uid == geteuid();
    strcpy(op->folder, ours ? "/tmp/opencode/oc-index-XXXXXXXX" : "/tmp/oc-index-XXXXXXXX");
#endif
    if (snprintf(op->home, sizeof op->home, "HOME=%s", home) >= (int)sizeof op->home ||
        !mkdtemp(op->folder)) { free(op); return NULL; }
    snprintf(op->index, sizeof op->index, "GIT_INDEX_FILE=%s/index", op->folder);
    return op;
#endif
}

static void finish(operation *op) {
    if (op->native) tree_git->stop(op->native);
    op->native = NULL;
    if (!op->pid) return;
#ifdef _WIN32
    win_child_end(&op->child);
    CloseHandle(op->streams[0]);
    CloseHandle(op->streams[1]);
#else
    close(op->stop);
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    int status;
    pid_t ended;
    do ended = waitpid(op->pid, &status, 0); while (ended < 0 && errno == EINTR);
    if (ended != op->pid || !WIFEXITED(status) || WEXITSTATUS(status) == 255) op->failed = 1;
#else
    while (waitpid(op->pid, NULL, 0) < 0 && errno == EINTR) {}
#endif
    close(op->streams[0]);
    close(op->streams[1]);
#endif
    op->pid = 0;
}

int ocindex_free(operation *op) {
    finish(op);
    free(op->data[0]);
    free(op->data[1]);
    char lock[1120];
    const char *path = strchr(op->index, '=') + 1;
    snprintf(lock, sizeof lock, "%s.lock", path);
    unlink(lock);
    unlink(path);
#ifdef _WIN32
    int ok = unlinkat(AT_FDCWD, op->folder, AT_REMOVEDIR) == 0;
#else
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    int ok = rmdir(op->folder) == 0 && !op->failed;
#else
    int ok = rmdir(op->folder) == 0;
#endif
#endif
    free(op);
    return ok;
}

#ifdef __APPLE__
// macOS before 27 lacks pipe2. Open both ends of a private FIFO with
// CLOEXEC at creation, then remove the name before spawning any child.
static int index_pipe(operation *op, int pair[2]) {
    char path[1100];
    snprintf(path, sizeof path, "%s/stream", op->folder);
    if (mkfifo(path, 0600)) return -1;
    int flags = O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK;
    int r = open(path, O_RDONLY | flags);
    int w = r < 0 ? -1 : open(path, O_WRONLY | flags);
    struct stat a, b;
    if (unlink(path) || w < 0 || fstat(r, &a) || fstat(w, &b) ||
        !S_ISFIFO(a.st_mode) || a.st_dev != b.st_dev || a.st_ino != b.st_ino ||
        a.st_nlink || fcntl(r, F_SETFL, 0) || fcntl(w, F_SETFL, 0)) {
        if (r >= 0) close(r);
        if (w >= 0) close(w);
        return -1;
    }
    pair[0] = r;
    pair[1] = w;
    return 0;
}
#endif

#ifdef _WIN32
// Git for Windows installed for the whole machine. Its registry key needs
// administrator rights, unlike PATH or a per-user install.
static int index_git(char *out, int cap) {
    wchar_t root[MAX_PATH];
    DWORD size = sizeof root;
    if (RegGetValueW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\GitForWindows", L"InstallPath",
                     RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY, NULL, root, &size)) return 0;
    size_t n = wcslen(root);
    while (n > 3 && root[n-1] == L'\\') root[--n] = 0;
    if (n <= 3 || root[1] != L':' || root[2] != L'\\') return 0;
    int used = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, root, -1, out, cap - 16, NULL, NULL);
    if (used <= 0) return 0;
    // This launcher adds Git's own folders to PATH and returns Git's exit code.
    strcpy(out + used - 1, "\\cmd\\git.exe");
    return 1;
}

static int launch(operation *op, const char *root, char **argv, char **env, int count,
                  const char *input, uint64_t bytes) {
    char git[MAX_PATH * 3 + 16], system[MAX_PATH * 3], path[MAX_PATH * 6 + 32], profile[4120], temp[2][1100];
    char *full[24];
    if (count > 18 || !index_git(git, sizeof git) || !win_child_system(system, sizeof system)) return 0;
    for (int i = 0; i < count; i++) full[i] = env[i];
    snprintf(path, sizeof path, "PATH=%s\\System32;%s", system, system);
    full[1] = path; // Replaces the POSIX PATH.
    snprintf(profile, sizeof profile, "USERPROFILE=%s", op->home + 5);
    // Hooks may leave files behind, so they get the user's ordinary folder.
    int parent = (int)(strrchr(op->folder, '/') - op->folder);
    snprintf(temp[0], sizeof temp[0], "TEMP=%.*s", parent, op->folder);
    snprintf(temp[1], sizeof temp[1], "TMP=%.*s", parent, op->folder);
    full[count++] = profile;
    full[count++] = temp[0];
    full[count++] = temp[1];
    full[count] = NULL;
    int in = win_child_file(op->folder, input, bytes), ok = 0;
    if (in < 0) return 0;
    HANDLE write[2] = {0};
    op->streams[0] = op->streams[1] = NULL;
    if (CreatePipe(&op->streams[0], &write[0], NULL, 65536) && CreatePipe(&op->streams[1], &write[1], NULL, 65536)) {
        HANDLE standard[3] = {(HANDLE)(intptr_t)in, write[0], write[1]};
        ok = win_child_start(&op->child, git, argv, full, root, standard, 0, 0);
    }
    close(in);
    for (int i = 0; i < 2; i++) {
        op->size[i] = 0;
        if (write[i]) CloseHandle(write[i]);
        if (!ok && op->streams[i]) CloseHandle(op->streams[i]);
    }
    op->ended = 0;
    op->pid = ok;
    return ok;
}
#else
// Only async-signal-safe operations between fork and exec. Closing the
// control pipe cancels the group even if the server itself has exited.
static void supervise(int input, int out, int err, int control, const char *root,
                      char **argv, char **env, int limit, int tree) {
    if (dup2(input, 0) < 0 || dup2(out, 1) < 0 || dup2(err, 2) < 0 ||
        dup2(control, 3) < 0) _exit(255);
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    // Keep an inherited controlling terminal for interactive hooks.
    int tty = open("/dev/tty", O_RDWR | O_NOCTTY | O_NONBLOCK);
    if (tty >= 0) close(tty);
    else if ((errno == ENXIO || errno == ENODEV) && setsid() < 0) _exit(255);
#endif
#ifdef __APPLE__
    for (int fd = 4; fd < limit; ++fd) close(fd);
    if (fcntl(3, F_SETFL, O_NONBLOCK) < 0) _exit(255);
#else
    (void)limit;
    if (close_range(4, ~0U, 0) < 0 ||
        prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0)) _exit(255);
#endif
    if (chdir(root)) _exit(255);
    sigset_t empty;
    sigemptyset(&empty);
    sigprocmask(SIG_SETMASK, &empty, NULL);
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    if (signal(SIGCHLD, SIG_DFL) == SIG_ERR) _exit(255);
#ifdef __APPLE__
    // No subreaper here. A descendant that leaves the group still inherits
    // this writer, so cleanup is confirmed only once the reader sees EOF.
    int life[2];
    if (pipe(life) || fcntl(life[0], F_SETFL, O_NONBLOCK) < 0) _exit(255);
#endif
#else
    signal(SIGCHLD, SIG_DFL);
#endif
    pid_t git = fork();
    if (git < 0) _exit(255);
    if (!git) {
        close(3);
#ifdef __APPLE__
        close(life[0]);
#endif
        if (setpgid(0, 0)) _exit(255);
        signal(SIGPIPE, SIG_DFL);
        signal(SIGTERM, SIG_DFL);
        signal(SIGINT, SIG_DFL);
        // Managed MOVE builds Git metadata separately from checkout files.
        // Only this forked child changes its mask. Never loosen inherited bits.
        // Mode 4 carries the bits its source file lacks above the low three,
        // so Git creates a carried copy no wider than that source.
        if ((tree & 7) == 3 || (tree & 7) == 4) {
            mode_t inherited = umask(0777);
            umask(inherited | 0022 | (tree >> 3));
        }
        execve("/usr/bin/git", argv, env);
        _exit(255);
    }
    setpgid(git, git);
    close(0);
    close(1);
    close(2);
#ifdef __APPLE__
    close(life[1]);
#endif
    int code = 255;
    struct pollfd cancel = {3, POLLIN, 0};
    for (;;) {
        siginfo_t info = {0};
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
        if (waitid(P_PID, git, &info, WEXITED | WNOHANG | WNOWAIT) < 0) {
            if (errno == EINTR) continue;
            if (errno == ECHILD) _exit(255);
            break;
        }
#else
        if (waitid(P_PID, git, &info, WEXITED | WNOHANG | WNOWAIT) < 0) break;
#endif
        if (info.si_pid == git) {
            if (info.si_code == CLD_EXITED) code = info.si_status;
            break;
        }
#ifdef __APPLE__
        // Darwin poll can time out on a FIFO after its last writer closes.
        char byte;
        if (read(3, &byte, 1) >= 0) { code = 130; break; }
        if (errno != EAGAIN && errno != EINTR) break;
#endif
        int ready = poll(&cancel, 1, 5);
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
        // Distinguish cancellation with confirmed cleanup from failure.
        if (ready > 0 && (cancel.revents & (POLLIN | POLLHUP))) code = 130;
#endif
        if (ready > 0 || (ready < 0 && errno != EINTR)) break;
    }
    // Keep the leader unreaped until after kill so its PGID cannot be reused.
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
#ifdef __APPLE__
    // Darwin reports EPERM when only the unreaped leader is left. The group
    // and lifetime checks below catch a member that really refused the signal.
    if (kill(-git, SIGKILL) < 0 && errno != ESRCH && errno != EPERM) code = 255;
#else
    if (kill(-git, SIGKILL) < 0 && errno != ESRCH) code = 255;
#endif
    if (kill(git, SIGKILL) < 0 && errno != ESRCH) code = 255;
    // A denied signal can leave a live child. Never block waiting for it.
    int reaped = 0;
    struct timespec start, now;
    if (clock_gettime(CLOCK_MONOTONIC, &start)) _exit(255);
    for (;;) {
        if (clock_gettime(CLOCK_MONOTONIC, &now) ||
            now.tv_sec > start.tv_sec + 1 ||
            (now.tv_sec == start.tv_sec + 1 && now.tv_nsec >= start.tv_nsec)) _exit(255);
        pid_t ended = waitpid(-1, NULL, WNOHANG);
        if (ended == git) reaped = 1;
        if (ended > 0) continue;
        if (ended < 0 && errno == ECHILD && reaped) break;
        if (ended < 0 && errno != EINTR) _exit(255);
        poll(NULL, 0, 5);
    }
#else
    kill(-git, SIGKILL);
    kill(git, SIGKILL);
    while (waitpid(-1, NULL, 0) > 0 || errno == EINTR) {}
#endif
#ifdef __APPLE__
    // launchd, not this supervisor, reaps orphaned group members. Never
    // signal the PGID after reaping its leader: it could already be reused.
    for (int i = 0; i < 200; ++i) {
        char byte;
        if (kill(-git, 0) < 0 && errno == ESRCH && !read(life[0], &byte, 1)) _exit(code);
        poll(NULL, 0, 5);
    }
    _exit(255);
#endif
    _exit(code);
}
#endif

int ocindex_start(operation *op, const char *root, const char *args, uint64_t len,
                  const char *input, uint64_t bytes, int temporary, const char *author, uint64_t total,
                  int tree, int identity, const char *extra, uint64_t added) {
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    if (op->pid || op->native || op->failed || !len || args[len-1]) return 0;
#else
    if (op->pid || op->native || !len || args[len-1]) return 0;
#endif
    // Only the commit operation starts with this identity probe. Keep the
    // entire operation on one engine, including the private selection index.
    static const char probe[] = "config\0--local\0--get\0user.name";
    static const char defaults[] = "PATH=/usr/bin:/bin";
    int plain = !added || (added == sizeof defaults && !memcmp(extra, defaults, added));
    if (!tree && !total && plain && !identity && tree_git && len == sizeof probe && !memcmp(args, probe, len)) {
        struct stat st;
        char global[4200];
        snprintf(global, sizeof global, "%s/.gitconfig", op->home + 5);
        if (lstat("/usr/bin/git", &st) && errno == ENOENT && lstat(global, &st) && errno == ENOENT)
            op->local_commit = 1;
    }
    if (op->local_commit) {
        if (tree || total || !plain || identity) return 0;
        op->native = tree_git->start(root, args, len, input, bytes, temporary ? strchr(op->index, '=')+1 : NULL, -1);
        return op->native != NULL;
    }
    // 2 selects the worktree lifecycle. Nothing has run if the engine declines.
    if (tree == 2 && tree_git && !total) {
        op->native = tree_git->start(root, args, len, input, bytes, temporary ? strchr(op->index, '=')+1 : NULL, identity);
        if (op->native) return 1;
    }
    char *argv[4108] = {"git", "-c", "maintenance.auto=false", "-c", "gc.auto=0",
                        "-c", "gc.autoDetach=false", "-c", "maintenance.autoDetach=false"};
    int n = 9;
    if (tree) {
#ifdef _WIN32
        argv[n++] = "-c"; argv[n++] = op->hooks;
#else
        argv[n++] = "-c"; argv[n++] = "core.hooksPath=/dev/null";
#endif
        argv[n++] = "-c"; argv[n++] = "core.fsmonitor=false";
        argv[n++] = "-c"; argv[n++] = "submodule.recurse=false";
        argv[n++] = "-c"; argv[n++] = "commit.gpgSign=false";
    }
#ifdef __APPLE__
    // The built-in monitor would start a daemon that outlives this operation.
    if (!tree) { argv[n++] = "-c"; argv[n++] = "core.fsmonitor=false"; }
#endif
    for (size_t i = 0; i < len; i += strlen(args+i)+1) {
        if (n >= 4107) return 0;
        argv[n++] = (char *)args+i;
    }
    char *env[1024] = {op->home, "PATH=/usr/bin:/bin", "LC_ALL=C", "GIT_TERMINAL_PROMPT=0",
                   "GIT_ALLOW_PROTOCOL=file", "GIT_NO_LAZY_FETCH=1", "GIT_CONFIG_NOSYSTEM=1",
                   "GIT_NO_REPLACE_OBJECTS=1", "GIT_EDITOR=:", "GIT_SEQUENCE_EDITOR=:"};
    int e = 10;
#ifdef _WIN32
    if (tree) env[e++] = op->config;
#else
    if (tree) env[e++] = "GIT_CONFIG_GLOBAL=/dev/null";
#endif
    if (temporary) env[e++] = op->index;
    if (identity) {
        if (!tree || total) return 0;
        env[e++] = "GIT_AUTHOR_NAME=OpenChamber";
        env[e++] = "GIT_AUTHOR_EMAIL=snapshot@openchamber.local";
        env[e++] = "GIT_COMMITTER_NAME=OpenChamber";
        env[e++] = "GIT_COMMITTER_EMAIL=snapshot@openchamber.local";
    }
    if (total) {
        if (temporary || tree || author[total-1]) return 0;
        size_t pos = 0;
        for (int i = 0; i < 3; i++) {
            if (pos >= total) return 0;
            env[e++] = (char *)author+pos;
            pos += strlen(author+pos)+1;
        }
        if (pos != total) return 0;
    }
#ifdef _WIN32
    if (added) return 0;
    return launch(op, root, argv, env, e, input, bytes);
#else
    // The project's variables. A name set above stays, only PATH is replaced.
    if (added && extra[added-1]) return 0;
    for (size_t i = 0; i < added; i += strlen(extra+i)+1) {
        const char *equals = strchr(extra+i, '=');
        if (!equals || e >= 1023) return 0;
        size_t name = equals-(extra+i)+1;
        int at = 0;
        while (at < e && strncmp(env[at], extra+i, name)) at++;
        if (at == e) env[e++] = (char *)extra+i;
        else if (at == 1) env[1] = (char *)extra+i;
    }
#ifdef __APPLE__
    int limit = getdtablesize();
    if (limit < 4) return 0;
    char name[1100];
    snprintf(name, sizeof name, "%s/input-XXXXXXXX", op->folder);
    int in = mkostemp(name, O_CLOEXEC);
    if (in >= 0 && unlink(name)) { close(in); return 0; }
#else
    int limit = 0;
    int in = memfd_create("git-stdin", MFD_CLOEXEC);
#endif
    if (in < 0) return 0;
    int pipes[3][2], count = 0;
    int ok = 0;
    if (write(in, input, bytes) != (ssize_t)bytes || lseek(in, 0, SEEK_SET)) goto done;
    for (; count < 3; count++) {
#ifdef __APPLE__
        if (index_pipe(op, pipes[count])) goto done;
#else
        if (pipe2(pipes[count], O_CLOEXEC)) goto done;
#endif
    }
    for (int i = 0; i < 2; i++) {
        op->size[i] = 0;
        if (fcntl(pipes[i][0], F_SETFL, O_NONBLOCK)) goto done;
    }
    pid_t pid = fork();
    if (pid == 0) supervise(in, pipes[0][1], pipes[1][1], pipes[2][0], root, argv, env, limit, tree);
    if (pid < 0) goto done;
    op->pid = pid;
    op->streams[0] = pipes[0][0];
    op->streams[1] = pipes[1][0];
    op->stop = pipes[2][1];
    ok = 1;
done:
    close(in);
    for (int i = 0; i < count; i++) {
        close(pipes[i][i != 2]);
        if (!ok) close(pipes[i][i == 2]);
    }
    return ok;
#endif
}

// -2 pending, -1 interruption, otherwise the exact Git exit code.
int ocindex_step(operation *op) {
    if (op->native) {
        int code = tree_git->step(op->native);
        if (code == -2) return code;
        for (int i = 0; code >= 0 && i < 2; i++) {
            size_t next;
            const char *data = (tree_git->read)(op->native, i, &next);
            char *buf = realloc(op->data[i], next ? next : 1);
            if (!buf) { code = -1; break; }
            memcpy(buf, data, next);
            op->data[i] = buf;
            op->size[i] = next;
        }
        finish(op);
        return code;
    }
#ifdef _WIN32
    if (!op->pid) return -1;
    if (!op->ended && win_child_exit(&op->child, &op->code)) {
        op->ended = 1;
        // Hook children must not keep the streams open after Git has left.
        win_child_stop(&op->child);
    }
    int eof = 0, moved = 0;
    for (int i = 0; i < 2; i++) {
        char chunk[65536];
        int64_t n = win_child_read(op->streams[i], chunk, sizeof chunk);
        if (n < -1) return -1;
        if (n < 0) eof++;
        if (n <= 0) continue;
        moved = 1;
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
        progress = 1;
#endif
        size_t next = op->size[i]+n;
        if (next > (i ? 65536U : 16777216U)) return -1;
        char *buf = realloc(op->data[i], next);
        if (!buf) return -1;
        memcpy(buf+op->size[i], chunk, n);
        op->data[i] = buf;
        op->size[i] = next;
    }
    if (eof != 2 || !op->ended || !win_child_empty(&op->child)) {
        if (!moved) Sleep(5);
        return -2;
    }
    finish(op);
    return op->code < 255 ? (int)op->code : -1;
#else
    struct pollfd p[2] = {{op->streams[0], POLLIN, 0}, {op->streams[1], POLLIN, 0}};
    if (poll(p, 2, 10) < 0 && errno != EINTR) return -1;
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    int eof = 0, progress = 0;
#else
    int eof = 0;
#endif
    for (int i = 0; i < 2; i++) {
        char chunk[65536];
        ssize_t n = read(op->streams[i], chunk, sizeof chunk);
        if (n < 0 && errno != EAGAIN && errno != EINTR) return -1;
        if (!n) eof++;
        if (n <= 0) continue;
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
        progress = 1;
#endif
        size_t next = op->size[i]+n;
        if (next > (i ? 65536U : 16777216U)) return -1;
        char *buf = realloc(op->data[i], next);
        if (!buf) return -1;
        memcpy(buf+op->size[i], chunk, n);
        op->data[i] = buf;
        op->size[i] = next;
    }
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    if (eof != 2) {
        if (progress) return -2;
        // A surviving child may still hold stdout after cleanup failed.
        siginfo_t info = {0};
        if (waitid(P_PID, op->pid, &info, WEXITED | WNOHANG | WNOWAIT) < 0)
            return errno == EINTR ? -2 : -1;
        if (info.si_pid == op->pid && (info.si_code != CLD_EXITED || info.si_status == 255)) {
            finish(op);
            return -1;
        }
        return -2;
    }
#else
    if (eof != 2) return -2;
#endif
    int status;
    pid_t ended = waitpid(op->pid, &status, WNOHANG);
    if (!ended || (ended < 0 && errno == EINTR)) return -2;
    close(op->stop);
    close(op->streams[0]);
    close(op->streams[1]);
    op->pid = 0;
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
    if (ended > 0 && WIFEXITED(status) && WEXITSTATUS(status) != 255) return WEXITSTATUS(status);
    op->failed = 1;
    return -1;
#else
    return ended > 0 && WIFEXITED(status) && WEXITSTATUS(status) != 255 ? WEXITSTATUS(status) : -1;
#endif
#endif
}

uint64_t ocindex_read(operation *op, int i, char *out, uint64_t capacity) {
    if (capacity && capacity == op->size[i]) memcpy(out, op->data[i], capacity);
    return op->size[i];
}
