#define _GNU_SOURCE
#include <git2.h>
#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>

// inet_aton also reads 127.1, 0x7f.0.0.1 and 0177.0.0.1. inet_pton refuses
// them, and libcurl or WinHTTP would still connect to the address they name.
static int inet_aton(const char *s, struct in_addr *out) {
    uint32_t value = 0;
    for (int part = 0; part < 4; ++part) {
        if (*s < '0' || *s > '9') return 0;
        char *end;
        errno = 0;
        unsigned long long n = strtoull(s, &end, 0);
        const int last = *end != '.';
        if (errno || n > (last ? 0xffffffffu >> (8 * part) : 255u)) return 0;
        value |= last ? (uint32_t)n : (uint32_t)n << (24 - 8 * part);
        if (last) {
            out->s_addr = htonl(value);
            return !*end;
        }
        s = end + 1;
    }
    return 0;
}
#else
#include <arpa/inet.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

int ocsat_ip(const char *host, char *out, size_t size) {
    struct in6_addr ip6;
    struct in_addr ip4;
    if (strchr(host, ':')) {
        if (inet_pton(AF_INET6, host, &ip6) != 1 || !inet_ntop(AF_INET6, &ip6, out, size)) return 0;
        // URL.hostname uses hexadecimal groups even when libc prints a dotted IPv4 tail.
        if (strchr(out, '.')) {
            char *tail = strrchr(out, ':') + 1;
            size_t remaining = size - (size_t)(tail - out);
            const unsigned char *p = ip6.s6_addr + 12;
            int n = snprintf(tail, remaining, "%x:%x", p[0] * 256u + p[1], p[2] * 256u + p[3]);
            if (n < 0 || (size_t)n >= remaining) return 0;
        }
    } else {
        if (!inet_aton(host, &ip4) || !inet_ntop(AF_INET, &ip4, out, size)) return 0;
    }
    return (int)strlen(out);
}

static int owned(const char *path) {
#ifdef _WIN32
    (void)path;
    return 1;
#else
    struct stat s;
    return !stat(path, &s) && (s.st_uid == geteuid() || geteuid() == 0);
#endif
}

static int config_file(git_config *config, const char *path, git_config_level_t level) {
    int rc = git_config_add_file_ondisk(config, path, level, NULL, 0);
    return !rc || rc == GIT_ENOTFOUND;
}

// libgit2 refuses to open a partial clone or a checkout with its own
// config.worktree. Both still have ordinary remotes, so read the files Git
// would. Conditional includes need an open repository and are skipped here.
static int config_files(git_config **out, const char *start) {
    git_config *config = NULL;
    git_buf admin = GIT_BUF_INIT, file = GIT_BUF_INIT;
    char path[PATH_MAX], common[PATH_MAX], line[PATH_MAX];
    int ok = 0, separate = 0;
    if (git_repository_discover(&admin, start, 0, NULL) || !owned(admin.ptr) || git_config_new(&config)) goto done;
    if (snprintf(common, sizeof common, "%s", admin.ptr) >= (int)sizeof common ||
        snprintf(path, sizeof path, "%scommondir", admin.ptr) >= (int)sizeof path) goto done;
    FILE *pointer = fopen(path, "r");
    if (pointer) {
        int read = fgets(line, sizeof line, pointer) != NULL;
        fclose(pointer);
        line[read ? strcspn(line, "\r\n") : 0] = 0;
        int absolute = line[0] == '/' || (line[0] && line[1] == ':');
        if (!line[0] || snprintf(common, sizeof common, "%s%s/", absolute ? "" : admin.ptr, line) >= (int)sizeof common ||
            !owned(common)) goto done;
    }
    int (*const shared[])(git_buf *) = {git_config_find_programdata, git_config_find_system, git_config_find_xdg, git_config_find_global};
    const git_config_level_t levels[] = {GIT_CONFIG_LEVEL_PROGRAMDATA, GIT_CONFIG_LEVEL_SYSTEM, GIT_CONFIG_LEVEL_XDG, GIT_CONFIG_LEVEL_GLOBAL};
    for (int i = 0; i < 4; ++i) {
        int found = !shared[i](&file) && !config_file(config, file.ptr, levels[i]);
        git_buf_dispose(&file);
        if (found) goto done;
    }
    if (snprintf(path, sizeof path, "%sconfig", common) >= (int)sizeof path ||
        !config_file(config, path, GIT_CONFIG_LEVEL_LOCAL)) goto done;
    if (!git_config_get_bool(&separate, config, "extensions.worktreeconfig") && separate &&
        (snprintf(path, sizeof path, "%sconfig.worktree", admin.ptr) >= (int)sizeof path ||
         !config_file(config, path, GIT_CONFIG_LEVEL_APP))) goto done;
    ok = 1;
done:
    git_buf_dispose(&admin);
    if (ok) *out = config;
    else git_config_free(config);
    return ok;
}

// The name between "remote." or "url." and the last dot.
static int subsection(const char *key, const char *section, const char *tail, const char **name, size_t *length) {
    size_t skip = strlen(section);
    const char *dot = strrchr(key, '.');
    if (strncmp(key, section, skip) || !dot || dot <= key + skip || (tail && strcmp(dot, tail))) return 0;
    *name = key + skip;
    *length = (size_t)(dot - *name);
    return 1;
}

// The first fetch address "git remote -v" prints for origin, or for the only
// remote when there is no origin. Returns its length, 0 when there is none and
// -1 when the configuration cannot be read. The address can hold credentials.
int ocsat_origin(const char *root, char *out, size_t size) {
    git_repository *repo = NULL;
    git_config *config = NULL;
    git_config_iterator *it = NULL;
    git_config_entry *entry;
    const char *name, *best = NULL;
    size_t length, matched = 0;
    char chosen[1024] = "", url[4096] = "", replacement[4096] = "";
    int result = -1, several = 0, rc;
    if (size < 1 || git_libgit2_init() < 0) return -1;
    // Like Git, a project may be a folder inside its repository.
    rc = git_repository_open_ext(&repo, root, 0, NULL);
    if (rc == GIT_ENOTFOUND) { result = 0; goto done; }
    if (rc == GIT_EOWNER || (rc ? !config_files(&config, root) : git_repository_config(&config, repo))) goto done;
    if (git_config_iterator_new(&it, config)) goto done;
    while (!(rc = git_config_next(&entry, it))) {
        if (!subsection(entry->name, "remote.", NULL, &name, &length) || length >= sizeof chosen || !strcmp(chosen, "origin")) continue;
        if (length == 6 && !strncmp(name, "origin", 6)) several = 0;
        else if (*chosen) {
            several |= strlen(chosen) != length || strncmp(chosen, name, length);
            continue;
        }
        memcpy(chosen, name, length);
        chosen[length] = 0;
    }
    git_config_iterator_free(it);
    it = NULL;
    if (rc != GIT_ITEROVER) goto done;
    if (!*chosen || several) { result = 0; goto done; }
    if (git_config_iterator_new(&it, config)) goto done;
    while (!(rc = git_config_next(&entry, it))) {
        if (!subsection(entry->name, "remote.", ".url", &name, &length) || strlen(chosen) != length || strncmp(chosen, name, length)) continue;
        // An empty value clears the addresses above it.
        if (!entry->value || !*entry->value) *url = 0;
        else if (!*url && snprintf(url, sizeof url, "%s", entry->value) >= (int)sizeof url) goto done;
    }
    git_config_iterator_free(it);
    it = NULL;
    if (rc != GIT_ITEROVER || git_config_iterator_new(&it, config)) goto done;
    while (!(rc = git_config_next(&entry, it))) {
        if (!subsection(entry->name, "url.", ".insteadof", &name, &length) || !entry->value) continue;
        size_t prefix = strlen(entry->value);
        if (prefix <= matched || strncmp(url, entry->value, prefix)) continue;
        if (length >= sizeof replacement) goto done;
        matched = prefix;
        memcpy(replacement, name, length);
        replacement[length] = 0;
        best = replacement;
    }
    if (rc != GIT_ITEROVER) goto done;
    int n = snprintf(out, size, "%s%s", best ? best : "", url + matched);
    if (n >= 0 && (size_t)n < size) result = n;
done:
    git_config_iterator_free(it);
    git_config_free(config);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return result;
}
