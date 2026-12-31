// With PEER defined this is the server side, otherwise the supervisor.
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef PEER
#ifdef __APPLE__
#include "../../server/launch_image.c"
#else
#include "../../server/launch_image_darwin.h"
#endif
int main(void) {
    setbuf(stdout, NULL);
    printf("%d\n", oclaunch_image(1));
    for (int c; (c = getchar()) != EOF;) if (c != '\n') printf("%d\n", oclaunch_image(c == 'a'));
}
#else
static char *other;
static void replace(int sig) { (void)sig; execl(other, other, NULL); _exit(1); }
int main(int argc, char **argv) {
    if (argc != 3) return 1;
    other = argv[2];
    signal(SIGUSR1, replace);
    pid_t pid = fork();
    if (!pid) { execl(argv[1], argv[1], NULL); _exit(1); }
    fprintf(stderr, "%d\n", pid);
    waitpid(pid, NULL, 0);
}
#endif
