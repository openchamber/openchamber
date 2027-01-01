#include <ctype.h>
#include <pwd.h>
#include <stddef.h>
#include <strings.h>

// Paths and local process switches from web's LAUNCH_SETTINGS. The bit
// positions are part of journal v2. Absent and explicitly empty differ.
static const char *const local_keys[] = {
    "OPENCHAMBER_DATA_DIR", "OPENCHAMBER_CHATS_DIR",
    "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_SERVER_DIR",
    "OPENCODE_BINARY", "OPENCODE_SKIP_START", "OPENCHAMBER_SKIP_OPENCODE_START",
    "NODE_BINARY", "OPENCHAMBER_NODE_BINARY", "OPENCHAMBER_BUN_BINARY",
    "OPENCHAMBER_GIT_BINARY", "OPENCHAMBER_WSL_BINARY",
    "OPENCHAMBER_ACCOUNT_API_URL", "OPENCHAMBER_ACCOUNT_RELAY_URL",
    "OPENCODE_HOST", "OPENCODE_HOSTNAME", "OPENCODE_PORT"
};
enum { key_count = sizeof local_keys / sizeof *local_keys };
typedef struct {
    unsigned present;
    char values[8192];
} LocalEnv;

static size_t trimmed(const char **text) {
    const char *spaces = " \t\r\n\v\f";
    *text += strspn(*text, spaces);
    size_t n = strlen(*text);
    while (n && strchr(spaces, (*text)[n-1])) --n;
    return n;
}

// Web saves only the relay's origin. An address may carry credentials, and
// "invalid" keeps a restart from falling back to the default relay.
static const char *saved_relay(const char *raw, char out[300]) {
    size_t n = trimmed(&raw);
    if (!n) return "";
    if (n < 9 || strncasecmp(raw, "https://", 8)) return "invalid";
    const char *host = raw + 8;
    size_t len = strcspn(host, "/?#\\");
    if (len > n - 8) len = n - 8;
    if (!len || len > 260) return "invalid";
    size_t name = len;
    for (size_t i = 0; i < len; ++i) {
        unsigned char c = (unsigned char)host[i];
        if (!isalnum(c) && !strchr("-._:[]", c)) return "invalid";
        if (c == ':' && (host[0] != '[' || memchr(host, ']', i))) {
            name = i;
            if (i + 1 < len && strspn(host + i + 1, "0123456789") < len - i - 1) return "invalid";
            break;
        }
    }
    if (!name) return "invalid";
    long port = name + 1 < len ? strtol(host + name + 1, NULL, 10) : 443;
    if (port > 65535) return "invalid";
    int at = snprintf(out, 300, "https://%.*s", (int)name, host);
    for (int i = 0; i < at; ++i) out[i] = (char)tolower((unsigned char)out[i]);
    if (port != 443) snprintf(out + at, 300 - (size_t)at, ":%ld", port);
    return out;
}

// As web: scheme, host and port. An address may carry credentials.
static const char *saved_opencode(const char *raw, char out[300]) {
    size_t n = trimmed(&raw);
    const char *host = strstr(raw, "://");
    if (!host || host + 3 >= raw + n) return NULL;
    host += 3;
    size_t scheme = (size_t)(host - raw), len = strcspn(host, "/?#\\");
    if (len > n - scheme) len = n - scheme;
    for (size_t i = len; i; --i) {
        if (host[i - 1] != '@') continue;
        host += i;
        len -= i;
        break;
    }
    if (!len || scheme + len >= 300) return NULL;
    snprintf(out, 300, "%.*s%.*s", (int)scheme, raw, (int)len, host);
    return out;
}

static void capture_local(LocalEnv *env) {
    size_t used = 0;
    char relay[300], opencode[300];
    const char *skip = getenv("OPENCODE_SKIP_START");
    for (unsigned i = 0; i < key_count; ++i) {
        const char *value = getenv(local_keys[i]);
        if (skip && *skip && !strcmp(local_keys[i], "OPENCHAMBER_SKIP_OPENCODE_START"))
            value = skip;
        if (value && !strcmp(local_keys[i], "OPENCHAMBER_ACCOUNT_RELAY_URL"))
            value = saved_relay(value, relay);
        if (value && !strcmp(local_keys[i], "OPENCODE_HOST")) value = saved_opencode(value, opencode);
        if (!value) continue;
        size_t n = strlen(value) + 1;
        if (n > sizeof env->values - used) fail("Local launch settings too large");
        env->present |= 1U << i;
        memcpy(env->values + used, value, n);
        used += n;
    }
}

// Decode before stopping an instance. Never read arbitrary variable names
// from disk, even from a private file.
static void unpack_local(const LocalEnv *env, const char **values) {
    const char *at = env->values, *end = at + sizeof env->values;
    if (env->present >> key_count) fail("Invalid local launch settings");
    for (unsigned i = 0; i < key_count; ++i) {
        values[i] = NULL;
        if (!(env->present & (1U << i))) continue;
        values[i] = at;
        at = memchr(at, 0, end - at);
        if (!at) fail("Invalid local launch settings");
        ++at;
    }
}

static void restore_local(const LocalEnv *env) {
    const char *values[key_count];
    unpack_local(env, values);
    for (unsigned i = 0; i < key_count; ++i) {
        if (values[i] ? setenv(local_keys[i], values[i], 1) : unsetenv(local_keys[i]))
            _exit(126);
    }
}

static void write_local(FILE *out, const LocalEnv *env) {
    const char *values[key_count];
    unpack_local(env, values);
    bool comma = false;
    for (unsigned i = 0; i < key_count; ++i) {
        if (!values[i]) continue;
        fprintf(out, "%s\"%s\":", comma ? "," : "", local_keys[i]);
        oc_quote_to(out, values[i], strlen(values[i]));
        comma = true;
    }
}

// Services without a login have no HOME. Node then asks the account database.
static void home_folder(void) {
    const char *home = getenv("HOME");
    if (home && *home) return;
    const struct passwd *user = getpwuid(geteuid());
    if (!user || !user->pw_dir || setenv("HOME", user->pw_dir, 1)) fail("Cannot find the home directory");
}

// Resolve against the caller's cwd before validate_launch enters the project.
// Collapse .. lexically, as path.resolve does, without following a final link.
static void resolve_data_dir(void) {
    const char *raw = getenv("OPENCHAMBER_DATA_DIR");
    if (!raw) return;
    size_t n = trimmed(&raw);
    if (!n) {
        if (unsetenv("OPENCHAMBER_DATA_DIR")) fail("Cannot clear data directory");
        return;
    }
    char path[PATH_MAX] = "/", input[PATH_MAX];
    if (n >= sizeof input || (*raw != '/' && !getcwd(path, sizeof path)))
        fail("Invalid data directory");
    memcpy(input, raw, n);
    input[n] = 0;
    char *ctx = NULL;
    for (char *part = strtok_r(input, "/", &ctx); part; part = strtok_r(NULL, "/", &ctx)) {
        if (!strcmp(part, ".")) continue;
        if (!strcmp(part, "..")) {
            char *last = strrchr(path, '/');
            if (last == path) path[1] = 0;
            else *last = 0;
            continue;
        }
        size_t len = strlen(path);
        if (len + (len > 1) + strlen(part) >= sizeof path) fail("Invalid data directory");
        if (len > 1) path[len++] = '/';
        strcpy(path + len, part);
    }
    if (setenv("OPENCHAMBER_DATA_DIR", path, 1)) fail("Cannot resolve data directory");
}
