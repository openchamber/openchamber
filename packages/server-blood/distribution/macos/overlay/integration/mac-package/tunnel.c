// The tunnel child of server/tunnel_io.c with an inert "cloudflared" from PATH.
// It must die with the server and never hold one of its descriptors.
#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

int octunnel_begin(int, const char *, uint64_t, const char *, uint64_t, int);
int octunnel_state(int);
void octunnel_stop(int);
uint64_t octunnel_read(int, char *, uint64_t);

static char out[4096];
static int program, child;

static void line(void) {
    size_t n = 0;
    out[0] = 0;
    for (int i = 0; i < 100 && !strchr(out, '\n'); i++) {
        n += octunnel_read(1, out + n, sizeof out - 1 - n);
        out[n] = 0;
    }
}

static int begin(const char *mode, const char *token, size_t size) {
    char args[64];
    int n = snprintf(args, sizeof args, "cloudflared%c%s", 0, mode);
    return octunnel_begin(1, args, n, token, size, 0);
}

static int settle(void) {
    for (int i = 0; i < 200; i++) {
        int state = octunnel_state(1);
        if (state != 1) return state;
        usleep(20000);
    }
    return 1;
}

// An orphan is collected by init, so its number disappears soon after death.
static int gone(pid_t pid) {
    for (int i = 0; i < 200; i++) {
        if (kill(pid, 0) && errno == ESRCH) return 1;
        usleep(20000);
    }
    return 0;
}

static void hold(const char *mode) {
    assert(begin(mode, "", 0));
    line();
    assert(sscanf(out, "held %d %d", &program, &child) == 2);
}

#ifdef __linux__
// The program runs under a server that is killed. Returns the guardian.
static pid_t orphaned(const char *mode, int finished) {
    int pair[2];
    assert(!pipe(pair));
    pid_t server = fork();
    if (!server) {
        hold(mode);
        pid_t owner = getpgid(finished ? child : program);
        // The server has not asked for the state yet when it is killed.
        if (finished) usleep(300000);
        if (dprintf(pair[1], "%d %d %d", program, child, owner) < 1) _exit(1);
        pause();
        _exit(0);
    }
    close(pair[1]);
    ssize_t n = read(pair[0], out, sizeof out - 1);
    close(pair[0]);
    assert(n > 0);
    out[n] = 0;
    pid_t owner;
    assert(sscanf(out, "%d %d %d", &program, &child, &owner) == 3);
    if (finished) assert(gone(child));
    assert(!kill(server, SIGKILL) && waitpid(server, NULL, 0) == server);
    return owner;
}

static void linux_owner(void) {
    // Same user, session and parent, but never a part of the tunnel.
    pid_t other = fork();
    if (!other) { pause(); _exit(0); }
    pid_t owner = orphaned("stubborn", 0);
    assert(gone(program) && gone(child) && gone(owner));
    puts("PASS server SIGKILL ends a program that ignores TERM");
    owner = orphaned("escape", 0);
    assert(gone(program) && gone(child) && gone(owner));
    puts("PASS server SIGKILL ends a child in its own session");
    orphaned("leave", 1);
    puts("PASS a child cannot outlive a program that exited");
    hold("hold");
    owner = getpgid(program);
    assert(!kill(owner, SIGKILL) && gone(program));
    assert(octunnel_state(1) == -1 && gone(child));
    puts("PASS a lost guardian ends the tunnel");
    assert(!waitpid(other, NULL, WNOHANG) && !kill(other, SIGKILL) && waitpid(other, NULL, 0) == other);
    puts("PASS an unrelated process is untouched");
}
#endif

int main(void) {
    int probe[2], pair[2];
    static char token[60000];
    memset(token, 'k', sizeof token);
    assert(begin("token", token, sizeof token));
    line();
    assert(!strncmp(out, "token=60000:kkkk", 16) && settle() == 0);
    puts("PASS token of 60000 bytes and clean exit");
    assert(!begin("token", token, 65537));
    puts("PASS oversized token refused");
    assert(begin("fail", "", 0) && settle() == -1);
    puts("PASS failed exit reported");
    // The guardian lives while the program does. EOF proves it kept no copy.
    assert(!pipe(probe) && !fcntl(probe[1], F_SETFD, FD_CLOEXEC));
    hold("hold");
    close(probe[1]);
    assert(!fcntl(probe[0], F_SETFL, O_NONBLOCK));
    ssize_t n = -1;
    for (int i = 0; i < 100 && (n = read(probe[0], out, 1)) < 0; i++) usleep(20000);
    assert(n == 0 && octunnel_state(1) == 1);
    puts("PASS no server descriptor in the running tunnel");
    pid_t leader = getpgid(program);
    octunnel_stop(1);
    assert(gone(program) && gone(child) && gone(leader));
    puts("PASS stop ends the program and its child");
    hold("stubborn");
    octunnel_stop(1);
    assert(gone(program) && gone(child));
    puts("PASS stop ends a program that ignores TERM");
    assert(!pipe(pair));
    pid_t server = fork();
    if (!server) {
        hold("hold");
        if (write(pair[1], out, strlen(out)) < 1) _exit(1);
        pause();
        _exit(0);
    }
    close(pair[1]);
    n = read(pair[0], out, sizeof out - 1);
    assert(n > 0);
    out[n] = 0;
    assert(sscanf(out, "held %d %d", &program, &child) == 2);
    leader = getpgid(program);
    assert(!kill(server, SIGKILL) && waitpid(server, NULL, 0) == server);
    assert(gone(program) && gone(leader));
    assert(gone(child));
    puts("PASS server SIGKILL ends the tunnel");
#ifdef __linux__
    linux_owner();
#endif
    return 0;
}
