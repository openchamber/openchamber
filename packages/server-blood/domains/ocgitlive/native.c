#include <ctype.h>
#include "libocgittransport.h"
// Windows has no signal masks, and a Go DLL installs no signal handling.
#ifndef _WIN32
#include "server-signals.h"
#endif
#include <git2.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "advertisement.h"
#ifdef _WIN32
#include <windows.h>
#include <winfs.h>
#define pthread_mutex_t ocwf_mutex
#define PTHREAD_MUTEX_INITIALIZER {0}
#define pthread_mutex_lock(m) ocwf_mutex_lock(m)
#define pthread_mutex_unlock(m) ocwf_mutex_unlock(m)
#else
#include <pthread.h>
#endif

enum { MAX_BYTES = 4 << 20, SLOTS = 64 };
typedef struct {
    char *data;
    size_t size, capacity;
} Buffer;

static size_t append(char *data, size_t width, size_t count, void *target) {
    Buffer *b = target;
    if (!width || count > (MAX_BYTES - b->size) / width) return 0;
    size_t n = count * width;
    if (b->size + n > b->capacity) {
        size_t capacity = (b->size + n) * 2;
        if (capacity > MAX_BYTES) capacity = MAX_BYTES;
        char *next = realloc(b->data, capacity);
        if (!next) return 0;
        b->capacity = capacity;
        b->data = next;
    }
    if (n) memcpy(b->data + b->size, data, n);
    b->size += n;
    return n;
}

// A waiter drives its own transfers and any it joined. The last departing
// waiter closes unfinished transfers. No executor or timer survives a request.
typedef struct {
    Buffer key, body;
    uintptr_t handle;
    uint64_t started;
    unsigned waiters;
    int state, accepted, stale;
} Transfer;

typedef struct {
    char *name, *url;
    Buffer key;
    size_t identity;
    Transfer *transfer;
    int allowed, reported;
} Remote;

typedef struct {
    Remote *remotes, *current;
    size_t count;
} Request;

static Request invalid;
static Transfer cache[SLOTS];
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static uint64_t millis(void) {
#ifdef _WIN32
    return GetTickCount64();
#else
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (uint64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
#endif
}

static void disconnect_transfer(Transfer *t) {
    if (t->handle) oc_http_close(t->handle);
    t->handle = 0;
}

static void reset(Transfer *t) {
    disconnect_transfer(t);
    free(t->key.data);
    free(t->body.data);
    *t = (Transfer){0};
}

void oclive_close(Request *r) {
    if (r == &invalid) return;
    for (size_t i = 0; i < r->count; i++) {
        Remote *m = &r->remotes[i];
        Transfer *t = m->transfer;
        if (t) {
            pthread_mutex_lock(&lock);
            if (!--t->waiters && (!t->accepted || t->stale)) reset(t);
            pthread_mutex_unlock(&lock);
        }
        free(m->name);
        free(m->url);
        free(m->key.data);
    }
    free(r->remotes);
    free(r);
    git_libgit2_shutdown();
}

static int part(Buffer *key, const char *text) {
    size_t n = strlen(text) + 1;
    return append((char *)text, 1, n, key) == n;
}

static int tracking(git_repository *repo, Request *r) {
    git_reference_iterator *it = NULL;
    if (git_reference_iterator_glob_new(&it, repo, "refs/remotes/*")) return 0;
    git_reference *ref;
    int rc;
    while ((rc = git_reference_next(&ref, it)) == 0) {
        const char *name = git_reference_name(ref) + strlen("refs/remotes/");
        if (git_reference_type(ref) == GIT_REFERENCE_DIRECT) {
            for (size_t i = 0; i < r->count; i++) {
                Remote *m = &r->remotes[i];
                size_t len = strlen(m->name);
                if (!strncmp(name, m->name, len) && name[len] == '/' && !part(&m->key, name)) rc = -1;
            }
        }
        git_reference_free(ref);
        if (rc) break;
    }
    git_reference_iterator_free(it);
    return rc == GIT_ITEROVER;
}

Request *oclive_open(const char *root, const char *scope) {
    if (git_libgit2_init() < 0) return &invalid;
    Request *r = calloc(1, sizeof(*r));
    git_repository *repo = NULL;
    git_strarray names = {0};
    int ok = 0;
    if (!r || git_repository_open_ext(&repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) ||
        git_remote_list(&names, repo) || names.count > SLOTS) goto done;
    r->remotes = calloc(names.count, sizeof(Remote));
    if (names.count && !r->remotes) goto done;
    r->count = names.count;
    for (size_t i = 0; i < names.count; i++) {
        Remote *m = &r->remotes[i];
        m->name = strdup(names.strings[i]);
        if (!m->name) goto done;
        git_remote *remote = NULL;
        if (git_remote_lookup(&remote, repo, m->name)) continue;
        const char *url = git_remote_url(remote);
        if (url) m->url = strdup(url);
        git_remote_free(remote);
        if (!m->url) continue;
        if (!part(&m->key, scope) || !part(&m->key, root) ||
            !part(&m->key, m->name) || !part(&m->key, m->url)) goto done;
        m->identity = m->key.size;
    }
    ok = !names.count || tracking(repo, r);
done:
    git_strarray_dispose(&names);
    git_repository_free(repo);
    if (ok) return r;
    if (r) oclive_close(r);
    else git_libgit2_shutdown();
    return &invalid;
}

int oclive_count(Request *r) { return r == &invalid ? -1 : (int)r->count; }

// The host grants an exact anonymous endpoint, never a URL from a query or
// the sanitized display URL. No credentials, ambiguous encodings or redirects.
void oclive_allow(Request *r, const char *url) {
    if (strlen(url) > 4096 || strpbrk(url, "@?#\\%")) return;
    for (const unsigned char *p = (const unsigned char *)url; *p; p++)
        if (*p <= 32 || *p >= 127) return;
    const char *path;
    if (!strncmp(url, "https://", 8)) {
        path = strchr(url + 8, '/');
        if (!path || path == url + 8) return;
    } else if (!strncmp(url, "http://127.0.0.1:", 17)) {
        path = url + 17;
        if (!isdigit((unsigned char)*path)) return;
        while (isdigit((unsigned char)*path)) path++;
        if (*path != '/') return;
    } else return;
    if (!path[1] || strstr(path, "//") || strstr(path, "/./") || strstr(path, "/../") ||
        !strcmp(strrchr(path, '/'), "/.") || !strcmp(strrchr(path, '/'), "/..")) return;
    for (size_t i = 0; i < r->count; i++) {
        Remote *m = &r->remotes[i];
        if (m->url && !strcmp(m->url, url)) m->allowed = 1;
    }
}

static int connect_transfer(Transfer *t, const char *url) {
    char endpoint[4200];
    snprintf(endpoint, sizeof(endpoint), "%s%sinfo/refs?service=git-upload-pack",
             url, url[strlen(url) - 1] == '/' ? "" : "/");
    t->handle = oc_http_start(endpoint, MAX_BYTES);
    return t->handle != 0;
}

static Transfer *join(Remote *m) {
    uint64_t now = millis();
    Transfer *slot = NULL;
    for (size_t i = 0; i < SLOTS; i++) {
        Transfer *t = &cache[i];
        if (!t->waiters && (!slot || slot->started > t->started)) slot = t;
        if (!t->key.data || t->stale || t->key.size < m->identity ||
            memcmp(t->key.data, m->key.data, m->identity)) continue;
        if (now - t->started < 30000 && (!t->state || t->accepted) &&
            t->key.size == m->key.size && !memcmp(t->key.data, m->key.data, m->key.size)) {
            t->waiters++;
            return t;
        }
        // A second local change back to the original names must query again.
        t->stale = 1;
    }
    if (!slot) return NULL;
    reset(slot);
    if (!connect_transfer(slot, m->url)) {
        reset(slot);
        return NULL;
    }
    slot->key = m->key;
    m->key = (Buffer){0};
    slot->started = now;
    slot->waiters = 1;
    return slot;
}

int oclive_start(Request *r) {
    int started = 0;
    pthread_mutex_lock(&lock);
    for (size_t i = 0; i < r->count; i++) {
        Remote *m = &r->remotes[i];
        if (m->allowed && (m->transfer = join(m))) started++;
    }
    pthread_mutex_unlock(&lock);
    return started;
}

static void advance(Transfer *t) {
    void *data = NULL;
    int n = oc_http_poll(t->handle, &data);
    if (!n) return;
#ifdef _WIN32
    // The Go DLL has a C heap of its own, so its memory cannot reach free().
    t->body.data = n > 0 ? malloc((size_t)n) : NULL;
    if (t->body.data) memcpy(t->body.data, data, (size_t)n);
    else n = -1;
    oc_http_free(data);
#else
    t->body.data = data;
#endif
    t->body.size = n > 0 ? (size_t)n : 0;
    int valid = n > 0 && advertisement(t->body.data, &t->body.size);
    disconnect_transfer(t);
    t->state = valid ? 1 : -1;
}

int oclive_poll(Request *r) {
    pthread_mutex_lock(&lock);
    for (size_t i = 0; i < r->count; i++) {
        Remote *m = &r->remotes[i];
        if (m->reported) continue;
        Transfer *t = m->transfer;
        if (t && !t->state) advance(t);
        if (t && !t->state) continue;
        r->current = m;
        m->reported = 1;
        int state = t ? t->state : -1;
        pthread_mutex_unlock(&lock);
        return state;
    }
    pthread_mutex_unlock(&lock);
#ifdef _WIN32
    ocwf_sleep(5000);
#else
    struct timespec delay = { .tv_nsec = 5000000 };
    nanosleep(&delay, NULL);
#endif
    return 0;
}

uint64_t oclive_read(Request *r, int field, void *dest, size_t capacity) {
    Remote *m = r->current;
    const char *data = field ? m->transfer->body.data : m->name;
    size_t n = field ? m->transfer->body.size : strlen(data);
    if (n && capacity >= n) memcpy(dest, data, n);
    return n;
}

void oclive_accept(Request *r) {
    pthread_mutex_lock(&lock);
    r->current->transfer->accepted = 1;
    pthread_mutex_unlock(&lock);
}
