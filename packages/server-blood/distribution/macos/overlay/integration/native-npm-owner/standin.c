// Stand-in for the server in TestNpmOwner: the real update channel from
// server/launch_image.c behind the few routes the owner and the test need.
#include <arpa/inet.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

int32_t oclaunch_update_attach(void);
int32_t oclaunch_update_submit(const char *target, uint64_t size);

int main(int argc, char **argv) {
    int mode = oclaunch_update_attach();
    if (mode < 1 || mode > 3) return 78;
    struct sockaddr_in addr = {.sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    socklen_t size = sizeof addr;
    int on = 1, listener = socket(AF_INET, SOCK_STREAM, 0);
    addr.sin_port = htons(argc == 3 ? (uint16_t)atoi(argv[2]) : 0);
    if (listener < 0 || setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on) ||
        bind(listener, (struct sockaddr *)&addr, size) || listen(listener, 8) ||
        getsockname(listener, (struct sockaddr *)&addr, &size)) return 1;
    signal(SIGPIPE, SIG_IGN);
    fprintf(stderr, "Listening on http://127.0.0.1:%d\n", ntohs(addr.sin_port));
    for (;;) {
        char in[8192] = "", body[8192], out[9000], target[256], auth[512];
        int fd = accept(listener, NULL, NULL);
        size_t used = 0;
        while (used + 1 < sizeof in && !strstr(in, "\r\n\r\n")) {
            ssize_t n = read(fd, in + used, sizeof in - 1 - used);
            if (n <= 0) break;
            used += (size_t)n;
            in[used] = 0;
        }
        snprintf(auth, sizeof auth, "Authorization: Bearer %s\r\n", getenv("OPENCHAMBER_LOCAL_TOKEN"));
        int status = strstr(in, auth) ? 200 : 401, sent = -1;
        if (status == 200 && sscanf(in, "POST /install/%255s HTTP", target) == 1)
            sent = oclaunch_update_submit(target, strlen(target));
        snprintf(body, sizeof body, "{\"currentVersion\":\"%s\",\"mode\":%d,\"pid\":%d,\"sent\":%d,\"dist\":\"%s\",\"profile\":\"%s\"}",
                 getenv("OPENCHAMBER_VERSION"), mode, getpid(), sent,
                 getenv("OPENCHAMBER_LOCAL_DIST"), getenv("OPENCHAMBER_LOCAL_PROFILE"));
        int n = snprintf(out, sizeof out, "HTTP/1.1 %d OK\r\nContent-Length: %zu\r\nConnection: close\r\n\r\n%s",
                         status, strlen(body), body);
        if (write(fd, out, (size_t)n) != n) sent = -1;
        close(fd);
    }
}
