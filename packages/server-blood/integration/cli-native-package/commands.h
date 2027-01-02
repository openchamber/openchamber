// Everything but the plain forms of the commands below belongs to the
// companion program: help, the other commands and every argument web refused
// or read in its own way. For a command of this program it only parses, and
// hands the arguments back in the plain form through a pipe.

static bool oc_local(const char *arg) {
    static const char *const names[] = {"start", "serve", "stop", "restart", "status", "logs"};
    for (size_t i = 0; i < sizeof names / sizeof *names; ++i) if (!strcmp(arg, names[i])) return true;
    return false;
}

static bool oc_number(const char *text, long most) {
    size_t n = strlen(text);
    return n && n < 10 && strspn(text, "0123456789") == n && atol(text) > 0 && atol(text) <= most;
}

// The arguments this program reads exactly as web did.
static bool oc_plain_form(int argc, char **argv) {
    const char *cmd = NULL;
    bool log_option = false, json = false, foreground = false;
    for (int i = 1; i < argc; ++i) {
        const char *arg = argv[i], *next = i + 1 < argc ? argv[i + 1] : NULL;
        if (!strcmp(arg, "--json")) json = true;
        else if (!strcmp(arg, "--foreground") || !strcmp(arg, "--no-daemon")) foreground = true;
        else if (!strcmp(arg, "--quiet") || !strcmp(arg, "-q") || !strcmp(arg, "--plain") || !strcmp(arg, "--api-only") ||
                 !strcmp(arg, "--daemon") || !strcmp(arg, "-d") || !strcmp(arg, "--lan")) continue;
        else if (!strcmp(arg, "--all") || !strcmp(arg, "--no-follow")) log_option = true;
        else if (!strncmp(arg, "--lines=", 8) && oc_number(arg + 8, INT_MAX)) log_option = true;
        else if (!strcmp(arg, "--lines") && next && oc_number(next, INT_MAX)) log_option = true, ++i;
        else if ((!strcmp(arg, "--port") || !strcmp(arg, "-p")) && next && oc_number(next, 65535)) ++i;
        else if (!strncmp(arg, "--port=", 7) && oc_number(arg + 7, 65535)) continue;
        else if (!strcmp(arg, "--host") && next && *next && *next != '-') ++i;
        else if (!strncmp(arg, "--host=", 7) && arg[7]) continue;
        else if (!strncmp(arg, "--ui-password=", 14) && arg[14]) continue;
        else if (!cmd && oc_local(arg)) cmd = arg;
        else return false;
    }
    return !(log_option && (!cmd || strcmp(cmd, "logs"))) && !(json && foreground);
}

static _Noreturn void oc_companion(char **argv) {
    char path[PATH_MAX];
    char *self = cli_path();
    if (!self || snprintf(path, sizeof path, "%.*s/../libexec/oc-cli-commands", (int)(strrchr(self, '/') - self), self) >= PATH_MAX)
        fail("Cannot locate native CLI");
    // npm moves the package aside while `update` runs, and the program could not find this one again.
    if (setenv("OPENCHAMBER_CLI_PROGRAM", self, 1)) fail("Cannot start the command program");
    umask(own_umask);
    execv(path, argv);
    fail("Cannot start the command program");
}

static void oc_parse(int *argc, char ***argv) {
    if (oc_plain_form(*argc, *argv)) return;
    bool local = true;
    for (int i = 1; i < *argc; ++i) {
        if (*(*argv)[i] == '-') continue;
        // The first word is the command, unless it is the value of an option.
        if (oc_local((*argv)[i])) break;
        if (i == 1) local = false;
    }
    int gate[2];
    if (!local) oc_companion(*argv);
    if (oc_pipe(gate, 0)) fail("Cannot prepare the command program");
    int pid = fork();
    if (pid < 0) fail("Cannot start the command program");
    if (!pid) {
        char number[16];
        snprintf(number, sizeof number, "%d", gate[1]);
        if (fcntl(gate[1], F_SETFD, 0) || setenv("OPENCHAMBER_CLI_ARGUMENTS_FD", number, 1)) _exit(126);
        oc_companion(*argv);
    }
    close(gate[1]);
    static char text[262144];
    size_t used = 0;
    ssize_t n;
    while (used < sizeof text - 1 && ((n = read(gate[0], text + used, sizeof text - 1 - used)) > 0 || (n < 0 && errno == EINTR)))
        if (n > 0) used += (size_t)n;
    close(gate[0]);
    int status = 0;
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    if (!used || status) {
        if (WIFSIGNALED(status)) exit(128 + WTERMSIG(status));
        exit(WEXITSTATUS(status));
    }
    int count = 1;
    for (size_t i = 0; i < used; ++i) count += !text[i];
    char **list = calloc((size_t)count + 1, sizeof *list);
    if (!list) fail("Out of memory");
    *list = **argv;
    char *at = text;
    for (int i = 1; i < count; ++i, at += strlen(at) + 1) list[i] = at;
    *argc = count;
    *argv = list;
}
