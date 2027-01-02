#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/wait.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>

// Audit signal order inside each process, including the post-reap interval
// where the kernel is free to assign the same number to an unrelated process.
#ifndef __APPLE__
#ifndef control_kill
#define control_kill kill
#endif
#endif
static int consumed;
static int lose_child;
static int denied, require_tty, blocked;
static pid_t driver;
static pid_t observer;
static pid_t audited_wait(pid_t pid, int *status, int flags) {
    pid_t result = waitpid(pid, status, flags);
    if (result > 0) {
        observer = getpid();
        consumed = 1;
    }
    return result;
}
static int audited_kill(pid_t pid, int sig) {
    if (sig && ((consumed && observer == getpid()) || pid == 0 || pid == -1)) _exit(80);
    if (denied && sig == SIGTERM) {
        errno = EPERM;
        return -1;
    }
    if (denied && sig == SIGKILL) {
        int fd = open(pid < 0 ? "group.denied" : "child.denied", O_WRONLY | O_CREAT | O_EXCL, 0600);
        assert(fd >= 0);
        close(fd);
        errno = EPERM;
        return -1;
    }
#ifdef __APPLE__
    return kill(pid, sig);
#else
    return control_kill(pid, sig);
#endif
}
static int audited_waitid(idtype_t type, id_t pid, siginfo_t *info, int flags) {
    if (lose_child && getpid() != driver) {
        assert(audited_wait((pid_t)pid, NULL, 0) == (pid_t)pid);
        assert(waitid(type, pid, info, flags) < 0 && errno == ECHILD);
        return -1;
    }
    return waitid(type, pid, info, flags);
}
static void inert(char **args);
#define waitpid audited_wait
#define waitid audited_waitid
#define kill audited_kill
#define execve(path, argv, env) do { (void)(path); (void)(env); inert(argv); } while (0)
#define OC_INDEX_CONTROL 1
#include "index_process.c"
#include "guardian.h"
#undef execve
#undef kill
#undef waitpid
#undef waitid

static long long now_ms(void) {
    struct timespec t;
    assert(!clock_gettime(CLOCK_MONOTONIC, &t));
    return t.tv_sec * 1000LL + t.tv_nsec / 1000000;
}
static int receive_bytes(int fd, void *data, size_t length) {
    long long deadline = now_ms() + 4000;
    assert(!fcntl(fd, F_SETFL, O_NONBLOCK));
    for (;;) {
        ssize_t n = read(fd, data, length);
        if (n == 0) return 0;
        if (n == (ssize_t)length) return 1;
        assert(n < 0 && (errno == EAGAIN || errno == EINTR));
        assert(now_ms() < deadline);
        struct pollfd p = {fd, POLLIN, 0};
        assert(poll(&p, 1, 5) >= 0 || errno == EINTR);
    }
}
static char take(int fd) {
    char c = 0;
    if (!receive_bytes(fd, &c, 1)) return 0;
    assert(c);
    return c;
}
typedef struct { pid_t pid, pgid; } identity;
static void announce(void) {
    identity self = {getpid(), getpgrp()};
    assert(write(1, &self, sizeof self) == (ssize_t)sizeof self);
}
static void gone(pid_t pid, long long deadline) {
    assert(pid > 1);
    while (kill(pid, 0) == 0) {
        assert(now_ms() < deadline);
        poll(NULL, 0, 5);
    }
    assert(errno == ESRCH);
}
static pid_t group;
static int witness;
static void detached(void) {
    alarm(12);
    assert(getpgrp() != group && getsid(0) == getppid());
    announce();
    for (;;) pause();
}
static void inert(char **args) {
    alarm(12);
    group = getpid();
    assert(getpgrp() == group);
    if (args) {
        if (blocked) {
            if (blocked == 2) {
                pid_t writer = fork();
                assert(writer >= 0);
                if (writer) _exit(0);
                alarm(12);
            }
            announce();
            while (access("release", F_OK)) poll(NULL, 0, 5);
            _exit(0);
        }
        if (require_tty) {
            int tty = open("/dev/tty", O_RDWR | O_NOCTTY);
            assert(tty >= 0 && isatty(tty) && write(tty, "T", 1) == 1);
            close(tty);
        }
        char input[4];
        assert(read(0, input, 4) == 4 && !memcmp(input, "data", 4));
        int tree = 0;
        int i = 1;
        for (; args[i]; i++) {
            assert(strcmp(args[i], "--no-verify"));
            if (!strcmp(args[i], "core.hooksPath=/dev/null")) tree = 1;
        }
        assert(!strcmp(args[i-1], tree ? "write-tree" : "commit"));
        assert(write(1, tree ? "tree" : "hook", 4) == 4);
        _exit(tree ? 0 : 23);
    }
    pid_t member = fork();
    assert(member >= 0);
    if (!member) {
        alarm(12);
        close(0);
        close(2);
        assert(getpgrp() == group);
        announce();
        for (;;) pause();
    }
    if (witness) {
        pid_t escaped = fork();
        assert(escaped >= 0);
        if (!escaped) {
            alarm(12);
            close(2);
            assert(setsid() == getpid());
            announce();
            char byte;
            assert(read(0, &byte, 1) == 1 && byte == 'Q');
            if (witness == 2) for (;;) pause();
            _exit(write(1, "A", 1) == 1 ? 0 : 85);
        }
        for (;;) pause();
    }
    int life[2];
    assert(pipe(life) == 0);
    pid_t guardian = fork();
    assert(guardian >= 0);
    if (!guardian) {
        close(0);
        close(life[1]);
        guard_leaf(life[0], 2, detached);
    }
    close(life[0]);
    close(1);
    close(2);
    char command;
    _exit(read(0, &command, 1) == 1 && command == 'E' ? 23 : 81);
}

static void expect_exit(pid_t pid, int code) {
    int status;
    assert(waitpid(pid, &status, 0) == pid);
    assert(WIFEXITED(status) && WEXITSTATUS(status) == code);
}

static void commands(void) {
    driver = getpid();
    operation *op = ocindex_new(".");
    assert(op);
    for (int i = 0; i < 3; i++) {
        lose_child = i == 2;
        const char *args = i ? "write-tree" : "commit";
        assert(ocindex_start(op, ".", args, strlen(args)+1, "data", 4, 1, "", 0, i != 0, 0, "", 0));
        long long start = now_ms();
        int status;
        while ((status = ocindex_step(op)) == -2) assert(now_ms() - start < 4000);
        assert(status == (lose_child ? -1 : i ? 0 : 23));
        assert(!op->pid && op->size[0] == 4 && !memcmp(op->data[0], i ? "tree" : "hook", 4));
    }
    lose_child = 0;
    assert(!ocindex_start(op, ".", "commit", 7, "data", 4, 1, "", 0, 0, 0, "", 0));
    assert(!ocindex_free(op));
    puts("PASS: commit, tree policy, stdin/stdout, lost ownership without signalling");
}

static void terminal(void) {
    int master = posix_openpt(O_RDWR | O_NOCTTY);
    assert(master >= 0 && !grantpt(master) && !unlockpt(master));
    const char *path = ptsname(master);
    assert(path);
    pid_t pid = fork();
    assert(pid >= 0);
    if (!pid) {
        alarm(10);
        assert(setsid() >= 0);
        int slave = open(path, O_RDWR | O_NOCTTY);
        assert(slave >= 0 && !ioctl(slave, TIOCSCTTY, 0));
        close(master);
        require_tty = 1;
        commands();
        _exit(0);
    }
    // Keep the slave alive while the test reads the PTY master.
    int slave = open(path, O_RDWR | O_NOCTTY);
    assert(slave >= 0);
    assert(take(master) == 'T' && take(master) == 'T' && take(master) == 'T');
    expect_exit(pid, 0);
    close(slave);
    close(master);
    puts("PASS: inherited /dev/tty through three commands");
}

static void cancellation(int reject) {
    operation *op = ocindex_new(".");
    denied = reject;
    blocked = reject == 2 ? 2 : 1;
    assert(op && ocindex_start(op, ".", "commit", 7, "", 0, 1, "", 0, 0, 0, "", 0));
    identity child;
    assert(receive_bytes(op->streams[0], &child, sizeof child));
    assert(child.pid > 1 && (child.pid == child.pgid) == (reject != 2));
    long long start = now_ms();
    if (reject == 2) {
        int status;
        while ((status = ocindex_step(op)) == -2) assert(now_ms() - start < 3500);
        assert(status == 0);
    }
    int cleaned = ocindex_free(op);
    long long elapsed = now_ms() - start;
    if (reject) {
        int release = open("release", O_WRONLY | O_CREAT | O_EXCL, 0600);
        assert(release >= 0);
        close(release);
#ifndef __APPLE__
        expect_exit(child.pid, 0);
#endif
        gone(child.pid, now_ms() + 2000);
        assert(!unlink("release"));
        if (reject == 1) assert(!unlink("group.denied") && !unlink("child.denied"));
    } else {
        gone(child.pid, now_ms() + 2000);
    }
    assert(elapsed < 3500 && cleaned == (reject != 1));
    printf("PASS: %s denied=%d cleanup=%d in %lld ms\n",
           reject == 2 ? "exit with open writer" : "cancel", !!reject, cleaned, elapsed);
    blocked = denied = 0;
}

static void run(int mode) {
    int input[2], ready[2], receipt[2], cancel[2];
    assert(!pipe(input) && !pipe(ready) && !pipe(receipt));
#ifdef __APPLE__
    operation *op = ocindex_new(".");
    assert(op && !index_pipe(op, cancel) && ocindex_free(op));
#else
    assert(!pipe(cancel));
#endif
    int limit = getdtablesize();
    assert(limit >= 4);
    pid_t supervisor = fork();
    assert(supervisor >= 0);
    if (!supervisor) {
        witness = mode == 3 ? 1 : mode == 4 ? 2 : 0;
        supervise(input[0], ready[1], receipt[1], cancel[0], ".", NULL, NULL, limit, 0);
        _exit(82);
    }
    close(input[0]);
    close(ready[1]);
    close(receipt[1]);
    close(cancel[0]);
    identity a, b;
    assert(receive_bytes(ready[0], &a, sizeof a) && receive_bytes(ready[0], &b, sizeof b));
    assert(a.pgid != b.pgid && a.pid != b.pid);
    long long start = now_ms();
    if (mode == 0) {
        assert(write(input[1], "E", 1) == 1);
    } else if (mode == 1 || mode >= 3) {
        close(cancel[1]);
    } else {
        int gate[2];
        assert(pipe(gate) == 0);
        pid_t owner = fork();
        assert(owner >= 0);
        if (!owner) {
            close(gate[1]);
            _exit(take(gate[0]) ? 83 : 0);
        }
        close(cancel[1]);
        close(gate[0]);
        close(gate[1]);
        expect_exit(owner, 0);
    }
    if (mode == 3) {
        identity member = a.pid == a.pgid ? b : a;
        assert((a.pid == a.pgid) != (b.pid == b.pgid));
        gone(member.pid, start + 4000);
        gone(member.pgid, start + 4000);
        assert(write(input[1], "Q", 1) == 1 && take(ready[0]) == 'A');
        puts("Control: unguarded setsid child answered after group disappeared");
    } else if (mode == 4) {
        identity escaped = a.pid == a.pgid ? a : b;
        expect_exit(supervisor, 255);
        assert(!kill(escaped.pid, 0) && now_ms() - start < 3500);
        printf("mode 4: escaped child reported as failed cleanup in %lld ms\n", now_ms() - start);
        // The probe started this child and it is still blocked in pause.
        assert(!kill(escaped.pid, SIGKILL));
#ifndef __APPLE__
        while (waitpid(escaped.pid, NULL, 0) < 0 && errno == EINTR) {}
#endif
        gone(escaped.pid, now_ms() + 2000);
        close(input[1]);
        close(ready[0]);
        close(receipt[0]);
        return;
    } else {
        assert(take(receipt[0]) == 'K');
    }
    assert(!take(receipt[0]) && !take(ready[0]));
    expect_exit(supervisor, mode ? 130 : 23);
    gone(a.pid, start + 4000);
    gone(b.pid, start + 4000);
    gone(a.pgid, start + 4000);
    gone(b.pgid, start + 4000);
    long long elapsed = now_ms() - start;
    assert(elapsed < 4000);
    printf("mode %d: all observed processes gone in %lld ms\n", mode, elapsed);
    if (!mode) close(cancel[1]);
    close(input[1]);
    close(ready[0]);
    close(receipt[0]);
}

int main(void) {
    alarm(30);
#ifndef __APPLE__
    assert(!prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0));
#endif
    int sentinel[2];
    assert(pipe(sentinel) == 0);
    pid_t sibling = fork();
    assert(sibling >= 0);
    if (!sibling) {
        close(sentinel[1]);
        alarm(30);
        char byte;
        _exit(read(sentinel[0], &byte, 1) == 1 && byte == 'S' ? 0 : 84);
    }
    close(sentinel[0]);
    commands();
    terminal();
    cancellation(0);
    cancellation(1);
    cancellation(2);
    // After an ordinary exit the rest of the group goes on, see cancellation(2).
    for (int i = 1; i < 5; ++i) run(i);
    assert(write(sentinel[1], "S", 1) == 1);
    close(sentinel[1]);
    expect_exit(sibling, 0);
    puts("PASS: group EOF, detached SIGKILL receipt, exit 23, cancel, owner EOF, sibling");
}
