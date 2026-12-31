// Exercises local.h with real processes. On Linux build it twice: as is, and
// with -DOC_PACKET_STREAM for the framing that Darwin uses.
#define _GNU_SOURCE
#include "local.h"
#include "phase.h"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>

static char big[131073], in[131073];

static int soon(int fd) {
    struct pollfd p = {fd, POLLIN, 0};
    return poll(&p, 1, 5000) == 1;
}

static void packets(void) {
    int s[2];
    phase("small packets");
    need(!oc_packet_pair(s, 1));
    need(fcntl(s[0], F_GETFD) & FD_CLOEXEC && fcntl(s[1], F_GETFD) & FD_CLOEXEC);
    need(oc_packet_recv(s[1], in, sizeof in) == -1 && errno == EAGAIN);
    need(oc_packet_send(s[0], "one", 3) && oc_packet_send(s[0], "second", 6));
    need(oc_packet_recv(s[1], in, sizeof in) == 3 && !memcmp(in, "one", 3));
    need(!oc_local_lost(s[1]));
    close(s[0]);
    phase("EOF behind data");
    // EOF is visible behind an unread packet, and the packet stays readable.
    need(oc_local_lost(s[1]));
    struct pollfd p = {s[1], POLLIN | POLLRDHUP, 0};
    need(poll(&p, 1, 0) == 1 && p.revents != POLLIN);
    need(oc_packet_recv(s[1], in, sizeof in) == 6 && !memcmp(in, "second", 6));
    need(oc_packet_recv(s[1], in, sizeof in) == 0);
    need(poll(&p, 1, 0) == 1);
    close(s[1]);

    phase("large packets");
    need(!oc_packet_pair(s, 0));
    int out = 0, back = 0;
    socklen_t size = sizeof out;
    need(!getsockopt(s[0], SOL_SOCKET, SO_SNDBUF, &out, &size) && !getsockopt(s[1], SOL_SOCKET, SO_RCVBUF, &back, &size));
    printf("buffers: send=%d receive=%d\n", out, back);
    for (size_t i = 0; i < sizeof big; i++) big[i] = (char)(i * 31 + i / 251);
    for (int i = 0; i < 20; i++) {
        need(oc_packet_send(s[0], big, 131072));
        need(oc_packet_recv(s[1], in, sizeof in) == 131072 && !memcmp(in, big, 131072));
    }
    // A packet that does not fit reports its real size.
    need(oc_packet_send(s[0], big, 700) && oc_packet_recv(s[1], in, 512) == 700);
    close(s[0]);
    close(s[1]);

    // Nobody reads. Every send has to come back, on a blocking pair too.
    phase("full buffer");
    need(!oc_packet_pair(s, 0));
    int sent = 0;
    struct timespec from, to;
    need(!clock_gettime(CLOCK_MONOTONIC, &from));
    while (sent < 10000 && oc_packet_send(s[0], big, 4096)) sent++;
    int reason = errno;
    need(!clock_gettime(CLOCK_MONOTONIC, &to));
    printf("full: packets=%d errno=%d ms=%ld\n", sent, reason, (long)((to.tv_sec - from.tv_sec) * 1000 + (to.tv_nsec - from.tv_nsec) / 1000000));
    need(sent > 4 && sent < 10000 && to.tv_sec - from.tv_sec < 3);
    phase("drain full buffer");
    for (int i = 0; i < sent; i++) need(oc_packet_recv(s[1], in, sizeof in) == 4096 && !memcmp(in, big, 4096));
    // Then nothing, or a torn frame that must not look like a packet.
    need(oc_packet_recv(s[1], in, sizeof in) <= 0);
    close(s[1]);
    phase("send to closed peer");
    need(!oc_packet_send(s[0], "x", 1)); // no SIGPIPE
    close(s[0]);

    phase("full plain stream");
    need(!socketpair(AF_UNIX, SOCK_STREAM, 0, s));
    ssize_t n;
    size_t total = 0;
    while ((n = oc_local_send(s[0], big, 4096)) > 0 && total < 100000000) total += n;
    need(n == -1 && errno == EAGAIN && total);
    printf("stream: bytes=%zu\n", total);
    // Reading frees the sender again, and every byte arrives.
    size_t got = 0;
    while (got < total) { n = recv(s[1], in, sizeof in, MSG_DONTWAIT); need(n > 0); got += n; }
    struct pollfd w = {s[0], POLLOUT, 0};
    need(got == total && poll(&w, 1, 1000) == 1 && w.revents == POLLOUT && oc_local_send(s[0], "x", 1) == 1);
    close(s[0]);
    close(s[1]);
}

#ifdef __APPLE__
// A controller may keep a copy of our end, in blocking mode, and write to it
// at any moment. Runs in children without an alarm: the send owns the timer.
static long since(int64_t start) { return (long)(oc_local_clock() - start); }

static void rival(int fd, const char *line, size_t size, int pause) {
    for (;;) {
        if (send(fd, line, size, 0) < 0) _exit(0);
        if (pause) poll(NULL, 0, pause);
    }
}

static void shared(int reading) {
    int s[2], status;
    need(!socketpair(AF_UNIX, SOCK_STREAM, 0, s));
    pid_t pid = fork();
    need(pid >= 0);
    if (!pid) {
        phase_role = "shared writer";
        alarm(0);
        signal(SIGPIPE, SIG_IGN);
        static char record[400000], line[100];
        memset(record, 'e', sizeof record);
        record[sizeof record - 1] = '\n';
        memset(line, 'c', sizeof line);
        line[sizeof line - 1] = '\n';
        int mode = fcntl(s[0], F_GETFL);
        pid_t other = fork();
        need(other >= 0);
        if (!other) rival(s[0], line, sizeof line, reading);
        if (!reading) {
            // The rival keeps the buffer full and wins every free byte.
            close(s[1]);
            poll(NULL, 0, 200);
            struct sigaction action;
            struct itimerval timer;
            for (int i = 0; i < 20; i++) {
                int64_t start = oc_local_clock();
                size_t n = oc_local_bounded(s[0], record, sizeof record, 3200);
                need(n < sizeof record && since(start) < 1000);
            }
            need(fcntl(s[0], F_GETFL) == mode && !(mode & O_NONBLOCK));
            need(!sigaction(SIGALRM, NULL, &action) && action.sa_handler != oc_local_tick);
            need(!getitimer(ITIMER_REAL, &timer) && !timer.it_value.tv_sec && !timer.it_value.tv_usec);
            kill(other, SIGKILL);
            need(waitpid(other, &status, 0) == other);
            alarm(5);
            need(!oc_local_bounded(s[0], "x", 1, 3200) && errno == EBUSY);
            _exit(0);
        }
        pid_t reader = fork();
        need(reader >= 0);
        if (!reader) {
            // All of our bytes have to arrive. Report foreign bytes inside a line.
            const size_t want = 20 * (sizeof record - 1);
            size_t bytes = 0, mixed = 0, ours = 0;
            char first = 0;
            close(s[0]);
            while (ours < want) {
                ssize_t n = recv(s[1], in, sizeof in, 0);
                need(n > 0);
                for (ssize_t i = 0; i < n; i++) {
                    if (in[i] == '\n') { first = 0; continue; }
                    if (!first) first = in[i];
                    mixed += in[i] != first;
                    ours += in[i] == 'e';
                }
                bytes += n;
            }
            printf("shared: bytes=%zu mixed=%zu\n", bytes, mixed);
            fflush(stdout);
            _exit(ours != want);
        }
        close(s[1]);
        for (int i = 0; i < 20; i++) need(oc_local_bounded(s[0], record, sizeof record, 3200) == sizeof record);
        need(waitpid(reader, &status, 0) == reader && !status);
        kill(other, SIGKILL);
        need(waitpid(other, &status, 0) == other);
        need(fcntl(s[0], F_GETFL) == mode);
        _exit(0);
    }
    // The stopped reader is this process, which holds its end and never reads.
    close(s[0]);
    if (reading) close(s[1]);
    need(waitpid(pid, &status, 0) == pid && !status);
    if (!reading) close(s[1]);
}
#endif

#if defined(__APPLE__) || defined(OC_PACKET_STREAM)
static void frames(void) {
    int s[2], fds[2], count;
    uint32_t bad[] = {0, OC_PACKET_MAX + 1, 100};
    phase("torn frames");
    for (int i = 0; i < 3; i++) {
        need(!oc_packet_pair(s, 0));
        need(send(s[0], &bad[i], sizeof bad[i], 0) == sizeof bad[i] && send(s[0], "abc", 3, 0) == 3);
        int64_t start = oc_packet_clock();
        need(oc_packet_recv(s[1], in, sizeof in) == -1 && errno == EPROTO && oc_packet_clock() - start < 1000);
        need(oc_packet_recv(s[1], in, sizeof in) <= 0 && oc_local_lost(s[0]));
        close(s[0]);
        close(s[1]);
    }
    phase("split frame");
    // A header and body that arrive separately are still one packet.
    need(!oc_packet_pair(s, 0));
    pid_t pid = fork();
    need(pid >= 0);
    if (!pid) {
        phase_watch("split sender", 20);
        uint32_t n = 6;
        for (size_t i = 0; i < 4; i++) { need(send(s[0], (char *)&n + i, 1, 0) == 1); poll(NULL, 0, 5); }
        need(send(s[0], "abc", 3, 0) == 3);
        poll(NULL, 0, 20);
        need(send(s[0], "def", 3, 0) == 3);
        _exit(0);
    }
    int status;
    need(soon(s[1]) && oc_packet_recv(s[1], in, sizeof in) == 6 && !memcmp(in, "abcdef", 6));
    need(waitpid(pid, &status, 0) == pid && !status);

    phase("descriptors");
    int p[2];
    need(!pipe(p));
    need(oc_packet_send(s[0], "before", 6) && oc_packet_send_fds(s[0], "pass", 4, p, 2) && oc_packet_send(s[0], "after", 5));
    need(oc_packet_recv_fds(s[1], in, sizeof in, fds, &count) == 6 && !count);
    need(oc_packet_recv_fds(s[1], in, sizeof in, fds, &count) == 4 && count == 2);
    need(fcntl(fds[0], F_GETFD) & FD_CLOEXEC && fcntl(fds[1], F_GETFD) & FD_CLOEXEC);
    need(write(fds[1], "k", 1) == 1 && read(p[0], in, 1) == 1 && *in == 'k');
    need(oc_packet_recv(s[1], in, sizeof in) == 5);
    // A reader that expects no descriptors refuses them and keeps none.
    int next = dup(0);
    close(next);
    need(oc_packet_send_fds(s[0], "pass", 4, p, 1) && oc_packet_recv(s[1], in, sizeof in) == -1);
    int same = dup(0);
    need(same == next);
    close(same);
    close(s[0]);
    close(s[1]);
}
#endif

// The parent plays the supervisor. Two children play native and Core.
static void owners(void) {
    int s[2], direct[2], stage[2], other[2];
    uint64_t a, b;
    phase("socket identity");
    need(!oc_packet_pair(s, 0) && !oc_packet_pair(direct, 0) && !oc_packet_pair(other, 0) && !pipe(stage));
    need(oc_local_id(s[0], &a) && oc_local_id(s[1], &b) && a && b && a != b);
    int copy = dup(s[0]);
    need(oc_local_id(copy, &b) && a == b);
    close(copy);
    need(!oc_local_peer(s[0], OC_PACKET, OC_SIBLING)); // our own pair, not our parent's
    pid_t native = fork();
    need(native >= 0);
    if (!native) {
        char go;
        phase_watch("native", 20);
        phase("peer before use");
        close(s[1]);
        close(direct[1]);
        close(stage[1]);
        need(oc_local_peer(s[0], OC_PACKET, OC_SIBLING) && oc_local_peer(direct[0], OC_PACKET, OC_SUPERVISOR));
        need(!oc_local_peer(s[0], SOCK_DGRAM, OC_SIBLING) && !oc_local_peer(stage[0], OC_PACKET, OC_SIBLING));
        phase("peer after Core used it");
        need(read(stage[0], &go, 1) == 1);
        need(soon(s[0]) && oc_packet_recv(s[0], in, sizeof in) == 4);
        need(oc_local_peer(s[0], OC_PACKET, OC_SIBLING) && oc_local_peer(s[0], OC_PACKET, OC_SIBLING));
        need(oc_local_pid(s[0]) > 1);
#ifdef __APPLE__
        pid_t core;
        memcpy(&core, in, 4);
        need(oc_local_pid(s[0]) == core);
        need(!oc_local_peer(s[0], OC_PACKET, OC_SUPERVISOR));
        phase("peer is a grandchild");
        // A grandchild of the supervisor took over this end. Never accept it.
        need(soon(other[0]) && oc_packet_recv(other[0], in, sizeof in) == 1);
        need(!oc_local_peer(other[0], OC_PACKET, OC_SIBLING));
#endif
        phase("peer exit");
        need(!oc_local_lost(s[0]));
        need(oc_packet_send(s[0], "done", 4) && soon(s[0]));
        need(oc_local_lost(s[0]));
#ifdef __APPLE__
        need(!oc_local_peer(s[0], OC_PACKET, OC_SIBLING));
#endif
        need(oc_local_peer(direct[0], OC_PACKET, OC_SUPERVISOR));
        _exit(0);
    }
    pid_t core = fork();
    need(core >= 0);
    if (!core) {
        phase_watch("Core", 20);
        phase("peer before use");
        close(s[0]);
        int32_t self = getpid(), status;
        need(oc_local_peer(s[1], OC_PACKET, OC_SIBLING));
        pid_t deep = fork();
        need(deep >= 0);
        if (!deep) _exit(!oc_packet_send(other[1], "x", 1));
        phase("wait for grandchild");
        // Leave it unreaped so that its PID stays its own.
        siginfo_t done;
        need(!waitid(P_PID, deep, &done, WEXITED | WNOWAIT));
        phase("exchange with native");
        need(oc_packet_send(s[1], &self, 4));
        need(soon(s[1]) && oc_packet_recv(s[1], in, sizeof in) == 4);
        need(waitpid(deep, &status, 0) == deep && !status);
        _exit(0);
    }
    close(s[0]);
    close(s[1]);
    int status;
    phase("wait for children");
    need(write(stage[1], "g", 1) == 1);
    need(waitpid(core, &status, 0) == core && !status);
    need(waitpid(native, &status, 0) == native && !status);
}

int main(void) {
    phase_watch("supervisor", 30);
    setvbuf(stdout, NULL, _IOLBF, 0);
    packets();
#ifdef __APPLE__
    phase("shared end, reader stopped");
    shared(0);
    phase("shared end, reader active");
    shared(1);
#endif
#if defined(__APPLE__) || defined(OC_PACKET_STREAM)
    frames();
#endif
    owners();
    puts("ok");
    return 0;
}
