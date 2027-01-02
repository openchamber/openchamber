#define _GNU_SOURCE
#ifdef _WIN32
#include "win_child.h"
#else
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef __APPLE__
#include <sys/mman.h>
#include <sys/prctl.h>
#include <linux-floor.h>
#endif
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <strings.h>
#endif
#include "tree_git.h"

// The longest text web can hold. A hook may print as much as it likes.
#define OUTPUT_LIMIT 536870888U

const tree_engine *tree_git;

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
    int streams[2], stop, ended;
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
    if (!win_child_folder(op->folder, sizeof op->folder, "oc-index")) {
        fprintf(stderr, "Could not make a temporary folder for Git, system error %lu\n", GetLastError());
        free(op);
        return NULL;
    }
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

// A program that a hook left behind may still print. Web keeps reading what it
// writes, so the program never meets a closed pipe. Nobody needs the text.
#ifdef _WIN32
static DWORD WINAPI drain(void *stream) {
    char chunk[4096];
    DWORD n;
    while (ReadFile((HANDLE)stream, chunk, sizeof chunk, &n, NULL)) {}
    CloseHandle((HANDLE)stream);
    return 0;
}

static void leave_stream(HANDLE stream) {
    HANDLE thread = CreateThread(NULL, 65536, drain, stream, 0, NULL);
    if (thread) CloseHandle(thread);
    else CloseHandle(stream);
}
#else
static void *drain(void *stream) {
    char chunk[4096];
    int fd = (int)(intptr_t)stream;
    ssize_t n;
    while ((n = read(fd, chunk, sizeof chunk)) > 0 || (n < 0 && errno == EINTR)) {}
    close(fd);
    return NULL;
}

static void leave_stream(int fd) {
    pthread_t thread;
    pthread_attr_t small;
    sigset_t all, before;
    int flags = fcntl(fd, F_GETFL);
    sigfillset(&all);
    // Signals of the server belong to its own threads.
    pthread_sigmask(SIG_SETMASK, &all, &before);
    int ok = flags >= 0 && !fcntl(fd, F_SETFL, flags & ~O_NONBLOCK) && !pthread_attr_init(&small);
    if (ok) {
        pthread_attr_setdetachstate(&small, PTHREAD_CREATE_DETACHED);
        pthread_attr_setstacksize(&small, 65536);
        ok = !pthread_create(&thread, &small, drain, (void *)(intptr_t)fd);
        pthread_attr_destroy(&small);
    }
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    if (!ok) close(fd);
}
#endif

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
    if (!ok) fprintf(stderr, "Could not remove the temporary folder %s of Git, system error %lu\n", op->folder, GetLastError());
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
static int launch(operation *op, const char *git, const char *root, char **argv, char **env,
                  const char *input, uint64_t bytes) {
    int in = win_child_file(op->folder, input, bytes), ok = 0;
    if (in < 0) {
        fprintf(stderr, "Could not write Git input in %s, system error %lu\n", op->folder, GetLastError());
        return 0;
    }
    HANDLE write[2] = {0};
    op->streams[0] = op->streams[1] = NULL;
    if (CreatePipe(&op->streams[0], &write[0], NULL, 65536) && CreatePipe(&op->streams[1], &write[1], NULL, 65536)) {
        HANDLE standard[3] = {(HANDLE)(intptr_t)in, write[0], write[1]};
        ok = win_child_start(&op->child, git, argv, env, root, standard, 0, 0);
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
    if (oc_close_range(4, 0) < 0 ||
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
    int code = 255, stopped = 0;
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
        if (read(3, &byte, 1) >= 0) { code = 130; stopped = 1; break; }
        if (errno != EAGAIN && errno != EINTR) break;
#endif
        int ready = poll(&cancel, 1, 5);
#if defined(__APPLE__) || defined(OC_INDEX_CONTROL)
        // Distinguish cancellation with confirmed cleanup from failure.
        if (ready > 0 && (cancel.revents & (POLLIN | POLLHUP))) code = 130;
#endif
        if (ready > 0) stopped = 1;
        if (ready > 0 || (ready < 0 && errno != EINTR)) break;
    }
    // What a hook left running in the background goes on, as under web. Git is
    // reaped here: a server that is PID 1 reaps nobody it does not know.
    if (code != 255 && !stopped) {
        while (waitpid(git, NULL, 0) < 0 && errno == EINTR) {}
        _exit(code);
    }
    // Git removes its lock files on SIGTERM. SIGKILL would leave index.lock
    // behind and block every later write.
    if (stopped && !kill(-git, SIGTERM)) {
        for (int i = 0; i < 200; ++i) {
            siginfo_t info = {0};
            if (waitid(P_PID, git, &info, WEXITED | WNOHANG | WNOWAIT) < 0 || info.si_pid == git) break;
            poll(NULL, 0, 5);
        }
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
    // A program that left the group is not Git's any more. Do not wait for it.
    while (waitpid(git, NULL, 0) < 0 && errno == EINTR) {}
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
    if (added && extra[added-1]) return 0;
#ifdef _WIN32
#define SAME_NAME _strnicmp
    char system[MAX_PATH * 3], path[MAX_PATH * 6 + 32], profile[4120], temp[2][1100];
    if (!win_child_system(system, sizeof system)) return 0;
    snprintf(path, sizeof path, "PATH=%s\\System32;%s", system, system);
    env[1] = path;
    // HOME may be another folder that the person chose for Git alone.
    memcpy(profile, "USERPROFILE=", 13);
    if (!win_child_env(L"USERPROFILE", profile + 12, sizeof profile - 12))
        snprintf(profile, sizeof profile, "USERPROFILE=%s", op->home + 5);
    // Hooks may leave files behind, so they get the user's ordinary folder.
    int parent = (int)(strrchr(op->folder, '/') - op->folder);
    snprintf(temp[0], sizeof temp[0], "TEMP=%.*s", parent, op->folder);
    snprintf(temp[1], sizeof temp[1], "TMP=%.*s", parent, op->folder);
    env[e++] = profile;
    // A hook or a credential helper may start ssh, which ends at once without ProgramData.
    static const wchar_t *const usual[] = {L"ProgramData", L"ALLUSERSPROFILE", L"APPDATA", L"LOCALAPPDATA", L"HOMEDRIVE",
        L"HOMEPATH", L"ProgramFiles", L"ProgramFiles(x86)", L"ProgramW6432", L"CommonProgramFiles", L"USERNAME",
        L"USERDOMAIN", L"COMPUTERNAME", L"NUMBER_OF_PROCESSORS", L"PROCESSOR_ARCHITECTURE", L"OS"};
    char usually[sizeof usual / sizeof *usual][1100];
    for (size_t i = 0; i < sizeof usual / sizeof *usual; ++i) {
        int name = snprintf(usually[i], sizeof usually[i], "%ls=", usual[i]);
        if (win_child_env(usual[i], usually[i] + name, (int)sizeof usually[i] - name)) env[e++] = usually[i];
    }
    env[e++] = temp[0];
    env[e++] = temp[1];
#else
#define SAME_NAME strncmp
#endif
    // The project's variables. A name set above stays, only PATH is replaced.
    for (size_t i = 0; i < added; i += strlen(extra+i)+1) {
        const char *equals = strchr(extra+i, '=');
#ifdef _WIN32
        if (equals == extra+i) continue; // The drive folders cmd.exe keeps.
#endif
        if (!equals || e >= 1023) return 0;
        size_t name = equals-(extra+i)+1;
        int at = 0;
        while (at < e && SAME_NAME(env[at], extra+i, name)) at++;
        if (at == e) env[e++] = (char *)extra+i;
        else if (at == 1) env[1] = (char *)extra+i;
    }
#ifdef _WIN32
    char git[MAX_PATH * 3];
    if (!win_child_find(env[1] + 5, L"git.exe", git, sizeof git)) {
        fprintf(stderr, "Could not find git.exe in %s\n", env[1]);
        return 0;
    }
    return launch(op, git, root, argv, env, input, bytes);
#else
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
    op->ended = 0;
    ok = 1;
done:
    if (!ok) fprintf(stderr, "Could not start Git in %s, system error %d\n", root, errno);
    close(in);
    for (int i = 0; i < count; i++) {
        close(pipes[i][i != 2]);
        if (!ok) close(pipes[i][i == 2]);
    }
    return ok;
#endif
}

// -2 pending, -1 interruption, otherwise the exact Git exit code.
static int step(operation *op) {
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
    // A program that a hook left behind may hold the output open. Once Git has
    // ended, the pipe already has everything it wrote, at most a few buffers.
    if (!op->ended && win_child_exit(&op->child, &op->code)) op->ended = 1;
    int moved = 0, eof[2] = {0};
    for (int i = 0; i < 2; i++) for (int more = op->ended ? 16 : 1; more; more--) {
        char chunk[65536];
        int64_t n = win_child_read(op->streams[i], chunk, sizeof chunk);
        if (n < -1) return -1;
        eof[i] = n < 0;
        if (n <= 0) break;
        moved = 1;
        size_t next = op->size[i]+n;
        if (next > OUTPUT_LIMIT) return -1;
        char *buf = realloc(op->data[i], next);
        if (!buf) return -1;
        memcpy(buf+op->size[i], chunk, n);
        op->data[i] = buf;
        op->size[i] = next;
    }
    if (!op->ended) {
        if (!moved) Sleep(5);
        return -2;
    }
    // As under web, that program goes on.
    win_child_leave(&op->child);
    for (int i = 0; i < 2; i++) if (eof[i]) CloseHandle(op->streams[i]); else leave_stream(op->streams[i]);
    op->pid = 0;
    return op->code < 255 ? (int)op->code : -1;
#else
    struct pollfd p[2] = {{op->streams[0], POLLIN, 0}, {op->streams[1], POLLIN, 0}};
    if (poll(p, 2, 10) < 0 && errno != EINTR) return -1;
    int eof[2] = {0};
    // A pipe holds 1 MB at most, 16 of these reads.
    for (int i = 0; i < 2; i++) for (int more = op->ended ? 16 : 1; more; more--) {
        char chunk[65536];
        ssize_t n = read(op->streams[i], chunk, sizeof chunk);
        if (n < 0 && errno != EAGAIN && errno != EINTR) return -1;
        eof[i] = !n;
        if (n <= 0) break;
        size_t next = op->size[i]+n;
        if (next > OUTPUT_LIMIT) return -1;
        char *buf = realloc(op->data[i], next);
        if (!buf) return -1;
        memcpy(buf+op->size[i], chunk, n);
        op->data[i] = buf;
        op->size[i] = next;
    }
    if (!(eof[0] && eof[1]) && !op->ended) {
        // A program that a hook left behind may hold the output open. Once Git
        // has ended, the pipe already has everything it wrote.
        siginfo_t info = {0};
        if (waitid(P_PID, op->pid, &info, WEXITED | WNOHANG | WNOWAIT) < 0)
            return errno == EINTR ? -2 : -1;
        op->ended = info.si_pid == op->pid;
        return -2;
    }
    int status;
    pid_t ended = waitpid(op->pid, &status, WNOHANG);
    if (!ended || (ended < 0 && errno == EINTR)) return -2;
    close(op->stop);
    for (int i = 0; i < 2; i++) if (eof[i]) close(op->streams[i]); else leave_stream(op->streams[i]);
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

int ocindex_step(operation *op) {
    int code = step(op);
#ifdef _WIN32
    if (code == -1) fprintf(stderr, "Git ended without a usable exit code (%lu), system error %lu\n", op->code, GetLastError());
#else
    if (code == -1) fprintf(stderr, "Git ended without a usable exit code, system error %d\n", errno);
#endif
    return code;
}

uint64_t ocindex_read(operation *op, int i, char *out, uint64_t capacity) {
    if (capacity && capacity == op->size[i]) memcpy(out, op->data[i], capacity);
    return op->size[i];
}
