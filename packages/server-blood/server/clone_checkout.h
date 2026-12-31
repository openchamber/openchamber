// Give libgit2 an isolated bare peer. Never let it interpret a gitfile,
// repository config, alternate object directory or link from the caller.
struct budget { size_t bytes, entries; };

static int snapshot(int src, int dst, const char *name, unsigned depth, struct budget *left) {
    if (!depth || !left->entries) return 0;
    --left->entries;
    int in = beneath(src, name, O_RDONLY | O_NONBLOCK);
    if (in < 0) return 0;
    struct stat st;
    int ok = !fstat(in, &st);
    if (ok && S_ISDIR(st.st_mode)) {
        DIR *dir = fdopendir(in);
        if (!dir) { close(in); return 0; }
        int out = mkdirat(dst, name, 0700) ? -1 : beneath(dst, name, O_DIRECTORY);
        ok = out >= 0;
        while (ok) {
            errno = 0;
            struct dirent *entry = readdir(dir);
            if (!entry) { ok = !errno; break; }
            const char *leaf = entry->d_name;
            if (!strcmp(leaf, ".") || !strcmp(leaf, "..")) continue;
#ifdef _WIN32
            if (!strcmp(name, "objects") && !_stricmp(leaf, "info")) continue;
#elif defined(__APPLE__)
            if (!strcmp(name, "objects") && !strcasecmp(leaf, "info")) continue;
#else
            if (!strcmp(name, "objects") && !strcmp(leaf, "info")) continue;
#endif
            ok = snapshot(in, out, leaf, depth - 1, left);
        }
        if (out >= 0) close(out);
        closedir(dir);
        return ok;
    }
    if (!ok || !S_ISREG(st.st_mode) || (uint64_t)st.st_size > left->bytes) {
        close(in);
        return 0;
    }
    left->bytes -= st.st_size;
    int out = openat(dst, name, O_WRONLY | O_CLOEXEC | O_CREAT | O_EXCL, 0600);
    ok = out >= 0;
    while (ok && st.st_size) {
        char buffer[32768];
        ssize_t n = read(in, buffer, st.st_size < (off_t)sizeof buffer ? (size_t)st.st_size : sizeof buffer);
        ok = n > 0 && write(out, buffer, n) == n;
        if (ok) st.st_size -= n;
    }
    if (out >= 0 && close(out)) ok = 0;
    close(in);
    return ok;
}

static int peer_copy(int src, const char *peer) {
    if (mkdir(peer, 0700)) return 0;
    int dst = open(peer, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dst < 0) return 0;
    struct budget left = { 512 * 1024 * 1024, 100000 };
    int ok = snapshot(src, dst, "HEAD", 1, &left) &&
        snapshot(src, dst, "refs", 64, &left) && snapshot(src, dst, "objects", 4, &left);
    struct stat st;
    if (ok && !fstatat(src, "packed-refs", &st, AT_SYMLINK_NOFOLLOW))
        ok = snapshot(src, dst, "packed-refs", 1, &left);
    close(dst);
    return ok;
}

static int clone_origin(git_remote **out, git_repository *repo, const char *name, const char *url, void *payload) {
    (void)payload;
    git_remote_create_options opts = {
        .version = GIT_REMOTE_CREATE_OPTIONS_VERSION, .repository = repo, .name = name,
        .flags = GIT_REMOTE_CREATE_SKIP_INSTEADOF,
    };
    return git_remote_create_with_opts(out, url, &opts);
}

extern int oc_clone_remote(git_repository **out, const char *url, const char *work, git_clone_options *opts,
                           const char *approved, const char *mode, const char *user, const char *secret, const char *operation);

struct clone_settings {
    const char *approved, *name, *email;
    int global;
    const char *mode, *user, *secret, *operation;
};

static int agent_credentials(git_credential **out, const char *url, const char *user,
                             unsigned types, void *payload) {
    (void)url;
    int *used = payload;
    if (!user || !*user) user = "git";
    if (types & GIT_CREDENTIAL_USERNAME) return git_credential_username_new(out, user);
    if (*used || !(types & GIT_CREDENTIAL_SSH_KEY)) return GIT_EAUTH;
    *used = 1;
    return git_credential_ssh_key_from_agent(out, user);
}

static int checkout(git_repository **repo, const char *peer, const char *work, const char *origin, int local,
                    struct clone_settings settings) {
    git_clone_options opts;
    if (git_clone_options_init(&opts, GIT_CLONE_OPTIONS_VERSION)) return -1;
    opts.remote_cb = clone_origin;
    opts.checkout_opts.disable_filters = 1;
    if (local) {
        opts.local = GIT_CLONE_LOCAL_NO_LINKS;
        if (git_clone(repo, peer, work, &opts)) return -1;
        return git_remote_set_url(*repo, "origin", origin);
    }
    opts.local = GIT_CLONE_NO_LOCAL;
    if (strcmp(settings.mode, "system") || !strncmp(origin, "https://", 8) || !strncmp(origin, "http://", 7))
        return oc_clone_remote(repo, origin, work, &opts, settings.approved, settings.mode,
                               settings.user, settings.secret, settings.operation);
    // Keep libgit2's known_hosts verification. Never prompt for credentials.
    int used = 0;
    opts.fetch_opts.callbacks.credentials = agent_credentials;
    opts.fetch_opts.callbacks.payload = &used;
    return git_clone(repo, origin, work, &opts);
}

static int configured_checkout(git_repository **repo, const char *peer, const char *work,
                               const char *origin, int local, struct clone_settings settings) {
    git_config *global = NULL, *config = NULL, *target = NULL;
    git_buf name = GIT_BUF_INIT, email = GIT_BUF_INIT;
    int result = 422;
    if (settings.global) {
        if (git_config_open_default(&global) ||
            git_config_get_string_buf(&name, global, "user.name") || !name.size ||
            git_config_get_string_buf(&email, global, "user.email") || !email.size) goto done;
        settings.name = name.ptr;
        settings.email = email.ptr;
    }
    result = checkout(repo, peer, work, origin, local, settings);
    if (!result && settings.name[0] &&
        (git_repository_config(&config, *repo) ||
         git_config_open_level(&target, config, GIT_CONFIG_LEVEL_LOCAL) ||
         git_config_set_string(target, "user.name", settings.name) ||
         git_config_set_string(target, "user.email", settings.email))) result = -1;
done:
    git_buf_dispose(&name);
    git_buf_dispose(&email);
    git_config_free(target);
    git_config_free(config);
    git_config_free(global);
    return result;
}
