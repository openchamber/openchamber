// Test image. The real one is wfhost.main with the same transport.
#ifdef MARKER
#include <fcntl.h>
#include <unistd.h>
// Defined first, so it runs before the transport confines the process.
__attribute__((constructor)) static void mark(void) { close(open(MARKER, O_CREAT | O_WRONLY, 0600)); }
#endif
#ifdef ENGINE
#include <stdint.h>
int main(void) {
    static char data[33554432];
    for (;;) {
        uint32_t size;
        ssize_t n = read(0, &size, 4);
        if (n == 0) return data[0] == 'X' ? 3 : 0;
        if (n != 4 || size > sizeof data) return 1;
        for (uint32_t i = 0; i < size; i += (uint32_t)n) if ((n = read(0, data + i, size - i)) <= 0) return 1;
        if (write(1, &size, 4) != 4) return 1;
        for (uint32_t i = 0; i < size; i += (uint32_t)n) if ((n = write(1, data + i, size - i)) <= 0) return 1;
    }
}
#else
#include "../native-workflow-host/src/transport.c"
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void send_all(const char *p, size_t size) {
    while (size) {
        ssize_t n = write(1, p, size);
        if (n <= 0) _exit(1);
        p += n;
        size -= (size_t)n;
    }
}

int main(int argc, char **argv) {
    static char in[33554433], out[33554432];
    size_t size = 0;
    for (ssize_t n; (n = read(0, in + size, sizeof in - size)) > 0;) size += (size_t)n;
    if (argc != 1 || strcmp(argv[0], "oc-workflow-vm")) return 1;
    switch (in[0]) {
    case 'e': send_all(in + 1, size - 1); break;
    case 's': for (volatile int i = 0;; i++) {}
    case 'x': send_all("late", 4); return 3;
    case 'q': return 0;
    case 'o': send_all(out, sizeof out); break;
    case 'n': {
        // The budget must leave a program room to work.
        if (ocwf_native_limit()) return 1;
        char text[64], *p = malloc(67108864);
        if (!p) return 4;
        for (size_t k = 0; k < 67108864; k += 4096) ((volatile char *)p)[k] = 1;
        usleep(20000);
        send_all(text, (size_t)snprintf(text, sizeof text, "worked, RLIMIT_DATA %s", kernel_limit ? "applied" : "unusable"));
        break;
    }
    case 'm':
        if (ocwf_native_limit()) return 1;
        for (int i = 0; i < 12; i++) {
            char *p = malloc(33554432);
            if (!p) return 4;
            for (size_t k = 0; k < 33554432; k += 4096) ((volatile char *)p)[k] = 1;
            usleep(20000);
        }
        send_all("survived", 8);
        break;
    case 'r': case 'g': case 'X': {
        if (!ocwf_available()) { send_all("no engine", 9); break; }
        if (in[0] == 'r') {
            if (ocwf_next(in, size, out, sizeof out) != size || ocwf_branch(ocwf_last())) return 1;
            ocwf_select_former(1);
            if (ocwf_branch(ocwf_last())) return 1;
            ocwf_select_former(0);
            if (ocwf_leave(in, size) != (int64_t)size || ocwf_result(out, size) || !ocwf_former()) return 1;
            if (ocwf_leave(out, size) != (int64_t)size || ocwf_result(out, size) || ocwf_former()) return 1;
        }
        for (int i = 0; i < 2; i++) if (ocwf_next(in, size, out, sizeof out) != size) return 1;
        if (memcmp(in, out, size) || ocwf_close()) return 1;
        send_all(out, size);
        break;
    }
    case 'f': {
        char text[1024];
        int used = snprintf(text, sizeof text, "fds");
        for (int fd = 0; fd < 256; fd++) {
            if (fcntl(fd, F_GETFD) >= 0) used += snprintf(text + used, 16, " %d", fd);
        }
        struct rlimit cpu, core, file;
        getrlimit(RLIMIT_CPU, &cpu); getrlimit(RLIMIT_CORE, &core); getrlimit(RLIMIT_FSIZE, &file);
        char dir[64];
        used += snprintf(text + used, 200, "|limits %d %d %d|cwd %s|env", (int)cpu.rlim_max, (int)core.rlim_max,
                         (int)file.rlim_max, getcwd(dir, sizeof dir) ? dir : "blocked");
        extern char **environ;
        for (char **e = environ; *e; e++) used += snprintf(text + used, 80, " %.60s", *e);
        pid_t child = fork();
        if (!child) _exit(0);
        int fd = open("/etc/hosts", O_RDONLY), net = socket(AF_INET, SOCK_STREAM, 0);
        struct sockaddr_in to = {.sin_family = AF_INET, .sin_port = htons(9), .sin_addr = {htonl(INADDR_LOOPBACK)}};
        int connected = connect(net, (struct sockaddr *)&to, sizeof to), refused = connected && errno == EPERM;
        // Replaces the process and loses the report if the sandbox allows it.
        execl("/usr/bin/true", "true", NULL);
        used += snprintf(text + used, 200, "|fork %s|file %s|net %s|exec blocked", child < 0 ? "blocked" : "allowed",
                         fd < 0 ? "blocked" : "allowed", net < 0 || refused ? "blocked" : "allowed");
        send_all(text, (size_t)used);
        break;
    }
    default: return 1;
    }
    return 0;
}
#endif
