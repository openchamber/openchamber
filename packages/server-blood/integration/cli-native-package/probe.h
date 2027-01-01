// The port of the desktop app, which keeps it in the settings.
static int desktop_port(void) {
    static char text[4194304];
    int fd = openat(profile, "settings.json", O_RDONLY|O_CLOEXEC|O_NONBLOCK);
    size_t used = 0;
    ssize_t n;
    if (fd < 0) return 0;
    while (used < sizeof text - 1 && (n = read(fd, text + used, sizeof text - 1 - used)) > 0) used += (size_t)n;
    close(fd);
    text[used] = 0;
    const char *at = strstr(text, "\"desktopLocalPort\":");
    int port = at ? atoi(at + 19 + strspn(at + 19, " \n\t")) : 0;
    return port > 0 && port < 65536 ? port : 0;
}

// A server without a record here. As web, it is asked to finish first, which also reaches one behind a
// published port of a container. Then its process here gets the signals. 0 failed, 1 stopped, 2 asked only.
static int stop_unmanaged(int port, const char *host, const Occupant *who) {
    char answer[1024];
    bool asked = ask(port, host, "POST /api/system/shutdown", answer, sizeof answer);
    unsigned long long born = who->pid > 0 && web_command(who->pid) ? start_ticks(who->pid) : 0;
    if (!asked && (!born || kill(who->pid, SIGTERM))) return 0;
    for (int i = 0; i < 1650 && !available_port(host, port); ++i) {
        struct timespec nap = {.tv_nsec = 20000000};
        oc_tick();
        if (i == 1500 && born && start_ticks(who->pid) == born) kill(who->pid, SIGKILL);
        nanosleep(&nap, NULL);
    }
    return available_port(host, port) ? 1 : asked ? 2 : 0;
}
