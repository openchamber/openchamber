#define _GNU_SOURCE
#include <git2.h>
#include <git2/sys/repository.h>
#include <git2/sys/transport.h>
#include "libocgittransport.h"
#ifdef _WIN32
#include <winfs.h>
#define pthread_mutex_t ocwf_mutex
#define PTHREAD_MUTEX_INITIALIZER {0}
#define pthread_mutex_lock(m) ocwf_mutex_lock(m)
#define pthread_mutex_unlock(m) ocwf_mutex_unlock(m)
#else
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>
#include <stdlib.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#endif

// One pinned checkout and one network writer per standalone server.
// Only cancel runs outside the writer. Never expose a freed remote to it.
static pthread_mutex_t guard = PTHREAD_MUTEX_INITIALIZER;
static uintptr_t active;
static char lease[96];
static int stopped;
static int stopping; // The server is stopping. No new transfer may start.
// The files writer can clone while a repository operation owns active.
static uintptr_t cloning;
static char clone_id[96];
static int clone_stopped;

struct born { double at; uint64_t dev, ino; struct timespec changed; };

static int born_read(const char *dir, struct born *out) {
#ifdef __linux__
    struct statx st;
    if (statx(AT_FDCWD, dir, AT_SYMLINK_NOFOLLOW, STATX_BASIC_STATS | STATX_BTIME, &st) ||
        !(st.stx_mask & STATX_BTIME)) return -1;
    out->at = st.stx_btime.tv_sec * 1000.0 + st.stx_btime.tv_nsec / 1000000.0;
    out->dev = (uint64_t)st.stx_dev_major << 32 | st.stx_dev_minor;
    out->ino = st.stx_ino;
    out->changed = (struct timespec){st.stx_ctime.tv_sec, st.stx_ctime.tv_nsec};
#else
    struct stat st;
    if (lstat(dir, &st)) return -1;
    out->dev = st.st_dev;
    out->ino = st.st_ino;
#ifdef _WIN32
    struct timespec at;
    if (ocwf_birth(dir, &at)) return -1;
    out->changed = st.st_ctim;
#else
    struct timespec at = st.st_birthtimespec;
    out->changed = st.st_ctimespec;
#endif
    out->at = at.tv_sec * 1000.0 + at.tv_nsec / 1000000.0;
#endif
    return out->at > 0 ? 0 : -1;
}

// Creation time as Node's birthtimeMs derives it, or 0 without one. A probe
// touches the directory: a creation time that moves along is really its ctime.
double ocfetch_born(const char *dir, int32_t probe) {
    struct born before, after;
    if (born_read(dir, &before)) return 0;
    if (!probe) return before.at;
    for (int tries = 0; tries < 4; ++tries) {
        char *path = NULL;
        // Coarse clocks need a pause between two writes.
        if (tries) usleep(10000);
        if (asprintf(&path, "%s/.openchamber-birthtime-XXXXXX", dir) < 0) return 0;
        int touched = mkdtemp(path) != NULL;
        if (touched && unlinkat(AT_FDCWD, path, AT_REMOVEDIR)) {
            unlinkat(AT_FDCWD, path, AT_REMOVEDIR);
            touched = 0;
        }
        free(path);
        if (!touched || born_read(dir, &after) || after.at != before.at ||
            after.dev != before.dev || after.ino != before.ino) return 0;
        if (after.changed.tv_sec != before.changed.tv_sec || after.changed.tv_nsec != before.changed.tv_nsec) return before.at;
    }
    return 0;
}

// The name Node reports, or 0.
int32_t ocfetch_hostname(unsigned char *out, uint64_t len) {
    if (len < 2 || gethostname((char *)out, len)) return 0;
    out[len - 1] = 0;
    return (int32_t)strlen((char *)out);
}

int32_t ocfetch_exited(int32_t pid) { return kill(pid, 0) && errno == ESRCH; }

uint64_t ocfetch_now_ms(void) {
    struct timespec now;
    timespec_get(&now, TIME_UTC);
    return (uint64_t)now.tv_sec * 1000 + now.tv_nsec / 1000000;
}

void ocfetch_pause_ms(int32_t ms) { usleep(ms * 1000); }

int32_t ocfetch_stop(const char *id) {
    pthread_mutex_lock(&guard);
    if (*id && !strcmp(clone_id, id)) {
        clone_stopped = 1;
        if (cloning) oc_rpc_cancel(cloning);
    }
    if (*id && !strcmp(lease, id)) {
        stopped = 1;
        if (active) oc_rpc_cancel(active);
    }
    pthread_mutex_unlock(&guard);
    return 0;
}

// Cancels the transfer in progress and every later one, so a stopping server
// does not wait for a silent peer. Local ref and checkout updates still finish.
void ocfetch_git_stop(void) {
    pthread_mutex_lock(&guard);
    stopping = stopped = 1;
    if (cloning) oc_rpc_cancel(cloning);
    if (active) oc_rpc_cancel(active);
    pthread_mutex_unlock(&guard);
}

static int cancelled(void) {
    pthread_mutex_lock(&guard);
    int stop = stopped;
    pthread_mutex_unlock(&guard);
    return stop;
}

typedef struct {
    git_smart_subtransport base;
    uintptr_t handle;
    git_smart_subtransport_stream *ssh;
} Channel;

typedef struct {
    git_smart_subtransport_stream base;
    uintptr_t handle;
    int ad;
} Stream;

static int receive(git_smart_subtransport_stream *s, char *out, size_t size, size_t *n) {
    Stream *stream = (Stream *)s;
    int count = oc_rpc_read(stream->handle, stream->ad, out, size);
    if (count < 0) return -1;
    *n = (size_t)count;
    return 0;
}

static int send_data(git_smart_subtransport_stream *s, const char *data, size_t n) {
    return oc_rpc_write(((Stream *)s)->handle, (void *)data, n);
}

static void release_stream(git_smart_subtransport_stream *s) {
    Channel *c = (Channel *)s->subtransport;
    if (c->ssh == s) c->ssh = NULL;
    free(s);
}
static void release_channel(git_smart_subtransport *s) { free(s); }
static int close_channel(git_smart_subtransport *s) { (void)s; return 0; }

static int action(git_smart_subtransport_stream **out, git_smart_subtransport *s,
    const char *url, git_smart_service_t op) {
    (void)url; // The handle carries the authoritative URL.
    if (op != GIT_SERVICE_UPLOADPACK_LS && op != GIT_SERVICE_UPLOADPACK &&
        op != GIT_SERVICE_RECEIVEPACK_LS && op != GIT_SERVICE_RECEIVEPACK) return -1;
    Channel *c = (Channel *)s;
    if (c->ssh) {
        *out = c->ssh;
        return 0;
    }
    Stream *stream = calloc(1, sizeof(*stream));
    if (!stream) return -1;
    stream->base = (git_smart_subtransport_stream){s, receive, send_data, release_stream};
    stream->handle = ((Channel *)s)->handle;
    stream->ad = op == GIT_SERVICE_UPLOADPACK_LS || op == GIT_SERVICE_RECEIVEPACK_LS;
    if (oc_rpc_stateful(stream->handle)) c->ssh = &stream->base;
    else oc_rpc_reset(stream->handle);
    *out = &stream->base;
    return 0;
}

static int channel(git_smart_subtransport **out, git_transport *owner, void *arg) {
    (void)owner;
    Channel *c = calloc(1, sizeof(*c));
    if (!c) return -1;
    c->base = (git_smart_subtransport){action, close_channel, release_channel};
    c->handle = *(uintptr_t *)arg;
    *out = &c->base;
    return 0;
}

typedef struct {
    time_t deadline;
    uintptr_t handle;
    git_smart_subtransport_definition def;
} Session;

static int connect_fetch(git_transport **out, git_remote *remote, void *payload) {
    Session *session = payload;
    session->def = (git_smart_subtransport_definition){channel, !oc_rpc_stateful(session->handle), &session->handle};
    return git_transport_smart(out, remote, &session->def);
}

// The files writer uses a separate session for remote clones.
int oc_clone_remote(git_repository **out, const char *url, const char *work, git_clone_options *opts,
                    const char *approved, const char *mode, const char *user, const char *secret, const char *operation) {
    Session session = {0};
    if (strlen(operation) >= sizeof clone_id) return 400;
    session.handle = oc_rpc_open_clone((char *)url, (char *)approved, (char *)mode, (char *)user, (char *)secret);
    if (!session.handle) return 400;
    pthread_mutex_lock(&guard);
    if (stopping || cloning) {
        pthread_mutex_unlock(&guard);
        oc_rpc_end(session.handle);
        return -1;
    }
    cloning = session.handle;
    strcpy(clone_id, operation);
    clone_stopped = 0;
    pthread_mutex_unlock(&guard);
    opts->fetch_opts.callbacks.transport = connect_fetch;
    opts->fetch_opts.callbacks.payload = &session;
    int result = git_clone(out, url, work, opts);
    pthread_mutex_lock(&guard);
    if (clone_stopped || stopping) result = -1;
    cloning = 0;
    clone_id[0] = 0;
    pthread_mutex_unlock(&guard);
    oc_rpc_end(session.handle);
    return result;
}

static int progress(const git_indexer_progress *p, void *arg) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now) || now.tv_sec >= ((Session *)arg)->deadline ||
        p->received_bytes > 128u*1024*1024 || p->total_objects > 1000000) return -1;
    return cancelled() ? -1 : 0;
}

#include "project_checkout.h"

static int open_repo(git_repository **out, const char *root) {
    git_config *empty = NULL;
    if (git_repository_open_ext(out, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) ||
        git_config_new(&empty)) return -1;
    int rc = git_repository_set_config(*out, empty);
    git_config_free(empty);
    return rc;
}

int32_t ocfetch_tip(const char *root, const char *dst, unsigned char *out, uint64_t len) {
    if (len != 40 || git_libgit2_init() < 0) return -1;
    git_repository *repo = NULL;
    git_reference *ref = NULL;
    int rc = -1;
    if (!open_repo(&repo, root)) {
        int found = git_reference_lookup(&ref, repo, dst);
        if (found == GIT_ENOTFOUND) rc = 0;
        if (!found && git_reference_target(ref)) {
            git_oid_fmt((char *)out, git_reference_target(ref));
            rc = 1;
        }
    }
    git_reference_free(ref);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return rc;
}

static int valid_remote(const char *s, size_t n) {
    if (!n || n > 200 || s[0] == '-' || s[0] == '.' || s[n-1] == '.' ||
        (n >= 5 && !memcmp(s+n-5, ".lock", 5))) return 0;
    for (size_t i = 0; i < n; ++i) {
        unsigned char c = s[i];
        if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
            (c >= '0' && c <= '9') || c == '_' || c == '-' ||
            (c == '.' && i && s[i-1] != '.')) continue;
        return 0;
    }
    return 1;
}

// Download objects only. Blood must revalidate the checkout and grant before
// installing the advertised commit. Neither FETCH_HEAD nor tags are written.
int32_t ocfetch_download(const char *root, const char *url, const char *src,
    const char *dst, const char *id, const char *approved, const char *user, const char *secret,
    unsigned char *out, uint64_t len) {
    const char *separator = strncmp(dst,"refs/remotes/",13) ? NULL : strchr(dst+13,'/');
    int ssh = !strncmp(user,"ocgit:v1:ssh:",13) && !*secret && !strcmp(approved,url);
    if (len != 80 || !*id || strlen(id) >= sizeof(lease) ||
        (!ssh && strncmp(url, "http://127.0.0.1:", 17) && strncmp(url, "https://", 8)) ||
        strncmp(src, "refs/heads/", 11) ||
        !separator || !valid_remote(dst+13,(size_t)(separator-(dst+13))) ||
        !strcmp(src+11,"HEAD") || strcmp(src+11, separator+1) ||
        git_libgit2_init() < 0) return -1;
    git_repository *repo = NULL;
    git_remote *remote = NULL;
    git_reference *old = NULL;
    git_commit *commit = NULL;
    git_remote_create_options create = GIT_REMOTE_CREATE_OPTIONS_INIT;
    git_fetch_options fetch = GIT_FETCH_OPTIONS_INIT;
    const git_remote_head **heads;
    size_t count;
    struct timespec start;
    int rc = -1;
    Session session = {0};
    char *source = (char *)src;
    git_strarray specs = { &source, 1 };
    if (open_repo(&repo, root) || clock_gettime(CLOCK_MONOTONIC, &start)) goto done;
    int found = git_reference_lookup(&old, repo, dst);
    if (found == GIT_ENOTFOUND) memset(out, '0', 40);
    else if (found || !git_reference_target(old)) goto done;
    else git_oid_fmt((char *)out, git_reference_target(old));
    create.repository = repo;
    create.flags = GIT_REMOTE_CREATE_SKIP_INSTEADOF | GIT_REMOTE_CREATE_SKIP_DEFAULT_FETCHSPEC;
    if (git_remote_create_with_opts(&remote, url, &create)) goto done;
    fetch.download_tags = GIT_REMOTE_DOWNLOAD_TAGS_NONE;
    fetch.prune = GIT_FETCH_NO_PRUNE;
    fetch.update_fetchhead = 0;
    fetch.follow_redirects = GIT_REMOTE_REDIRECT_NONE;
    fetch.proxy_opts.type = GIT_PROXY_NONE;
    session.deadline = start.tv_sec + 15;
    if (ssh) {
        session.handle = oc_rpc_open_ssh((char *)url,(char *)user,0);
        if (!session.handle) goto done;
    } else if (*approved || *user || *secret) {
        if (!*user || !*secret || strcmp(url, approved) || strpbrk(user, ":\r\n") || strpbrk(secret, "\r\n")) goto done;
        session.handle = oc_rpc_open_bound((char *)url, (char *)user, (char *)secret);
    } else {
        session.handle = oc_rpc_open((char *)url);
    }
    fetch.callbacks.transport = connect_fetch;
    fetch.callbacks.transfer_progress = progress;
    fetch.callbacks.payload = &session;
    pthread_mutex_lock(&guard);
    strcpy(lease, id);
    stopped = stopping;
    active = session.handle;
    if (stopped && active) oc_rpc_cancel(active);
    pthread_mutex_unlock(&guard);
    if (git_remote_download(remote, &specs, &fetch) ||
        git_remote_ls(&heads, &count, remote) || clock_gettime(CLOCK_MONOTONIC, &start) ||
        start.tv_sec >= session.deadline) goto done;
    for (size_t i = 0; i < count; ++i) {
        if (strcmp(heads[i]->name, src)) continue;
        if (commit || heads[i]->symref_target || git_commit_lookup(&commit, repo, &heads[i]->oid)) {
            rc = -1;
            goto done;
        }
        git_oid_fmt((char *)out+40, &heads[i]->oid);
        rc = 0;
    }
done:
    pthread_mutex_lock(&guard);
    active = 0;
    if (stopped) rc = -2;
    if (rc) lease[0] = 0;
    pthread_mutex_unlock(&guard);
    git_commit_free(commit);
    git_reference_free(old);
    git_remote_free(remote);
    git_repository_free(repo);
    if (session.handle) oc_rpc_end(session.handle);
    git_libgit2_shutdown();
    return rc;
}

int32_t ocfetch_finish(const char *root, const char *dst, const char *id, const char *oids) {
    int rc = -1;
    pthread_mutex_lock(&guard);
    if (!*id || strcmp(id, lease)) goto done;
    lease[0] = 0;
    if (stopped) { rc = -2; goto done; }
    if (strlen(oids) != 80 || git_libgit2_init() < 0) goto done;
    git_repository *repo = NULL;
    git_reference *out = NULL;
    git_oid before, after;
    if (!open_repo(&repo, root) && !git_oid_fromstrn(&before, oids, 40) &&
        !git_oid_fromstrn(&after, oids+40, 40)) {
        rc = git_oid_is_zero(&before)
            ? git_reference_create(&out, repo, dst, &after, 0, "fetch")
            : git_reference_create_matching(&out, repo, dst, &after, 1, &before, "fetch");
        if (rc) rc = -1;
    }
    git_reference_free(out);
    git_repository_free(repo);
    git_libgit2_shutdown();
done:
    pthread_mutex_unlock(&guard);
    return rc;
}

#include "git_actions.h"
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#include <dirent.h>
#include <errno.h>
#include <unistd.h>
#endif
#include "skill_repo.h"

// Check each component of the selected loose namespace (and its reflogs)
// without following links. A lock already held by another writer is a veto.
static int prune_tree(int parent, const char *part, int depth, unsigned *budget) {
    struct stat st;
    if (fstatat(parent,part,&st,AT_SYMLINK_NOFOLLOW)) return errno == ENOENT && depth <= 0 ? 0 : -1;
    if (!*budget || depth > 32 || st.st_uid != geteuid() || (st.st_mode & 0022)) return -1;
    --*budget;
    if (S_ISREG(st.st_mode)) return depth > 0 && st.st_nlink == 1 ? 0 : -1;
    if (!S_ISDIR(st.st_mode)) return -1;
    int fd = openat(parent,part,O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (fd < 0) return -1;
    DIR *dir = fdopendir(fd);
    if (!dir) { close(fd); return -1; }
    int rc = 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(dir);
        if (!entry) { if (errno) rc = -1; break; }
        const char *s = entry->d_name;
        if (!strcmp(s,".") || !strcmp(s,"..")) continue;
        size_t n = strlen(s);
        if (s[0] == '.' || (n >= 5 && !strcmp(s+n-5,".lock")) || prune_tree(fd,s,depth+1,budget)) {
            rc = -1;
            break;
        }
    }
    closedir(dir);
    return rc;
}

static int prune_safe(const char *root, const char *remote) {
    int base = open(root,O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (base < 0) return -1;
    int git = openat(base,".git",O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    close(base);
    if (git < 0) return -1;
    struct stat st;
    int rc = fstatat(git,"packed-refs",&st,AT_SYMLINK_NOFOLLOW)
        ? (errno != ENOENT) : (!S_ISREG(st.st_mode) || st.st_nlink != 1 || st.st_uid != geteuid() || (st.st_mode & 0022));
    unsigned budget = 8192;
    const char *parts[] = {"logs","refs","remotes"};
    for (int start = 0; !rc && start <= 1; ++start) {
        int parent = dup(git);
        if (parent < 0) { rc = -1; break; }
        for (int i = start; i < 3; ++i) {
            int fd = openat(parent,parts[i],O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
            if (fd < 0 && errno != ENOENT) rc = -1;
            close(parent);
            parent = fd;
            if (fd < 0) break;
            if (fstat(fd,&st) || st.st_uid != geteuid() || (st.st_mode & 0022)) { rc = -1; break; }
        }
        if (parent >= 0) {
            if (!rc) rc = prune_tree(parent,remote,0,&budget);
            close(parent);
        }
    }
    close(git);
    return rc;
}

typedef struct {
    git_repository *repo;
    git_transaction *tx;
    unsigned count;
} Prune;

int32_t ocfetch_prune_finish(uint64_t handle, int32_t allow) {
    Prune *plan = (Prune *)(uintptr_t)handle;
    if (!plan) return -1;
    int rc = allow && (!plan->count || !git_transaction_commit(plan->tx)) ? 0 : -1;
    git_transaction_free(plan->tx);
    git_repository_free(plan->repo);
    free(plan);
    git_libgit2_shutdown();
    return rc;
}

// Config.lock is held by the caller. Lock and compare every selected ref
// before publishing any removal. Never resolve a symbolic ref to delete it.
uint64_t ocfetch_prune(const char *root, const char *remote) {
    if (!valid_remote(remote,strlen(remote)) || !strcmp(remote,"origin") ||
        prune_safe(root,remote) || git_libgit2_init() < 0) return 0;
    Prune *plan = calloc(1,sizeof(*plan));
    if (!plan) { git_libgit2_shutdown(); return 0; }
    git_repository *repo = NULL;
    git_transaction *tx = NULL;
    git_reference_iterator *it = NULL;
    git_reference *ref = NULL;
    char prefix[224];
    int len = snprintf(prefix,sizeof(prefix),"refs/remotes/%s/",remote);
    int rc = -1, step;
    unsigned count = 0;
    if (len <= 0 || (size_t)len >= sizeof(prefix) || open_repo(&repo,root) ||
        git_transaction_new(&tx,repo) || git_reference_iterator_new(&it,repo)) goto done;
    while ((step = git_reference_next(&ref,it)) == 0) {
        const char *name = git_reference_name(ref);
        if (!strncmp(name,prefix,len)) {
            int valid = 0;
            if (++count > 2048 || git_reference_name_is_valid(&valid,name) || !valid) goto done;
            if (git_reference_target(ref)) {
                RefChange change = {0};
                if (strlen(name) >= sizeof(change.name)) goto done;
                strcpy(change.name,name);
                change.before = *git_reference_target(ref);
                if (stage_change(repo,tx,&change)) goto done;
            } else {
                const char *target = git_reference_symbolic_target(ref);
                git_reference *live = NULL;
                if (strcmp(name+len,"HEAD") || !target || strncmp(target,prefix,len) ||
                    git_transaction_lock_ref(tx,name) || git_reference_lookup(&live,repo,name)) goto done;
                int same = git_reference_cmp(ref,live) == 0;
                git_reference_free(live);
                if (!same || git_transaction_remove(tx,name)) goto done;
            }
        }
        git_reference_free(ref);
        ref = NULL;
    }
    if (step != GIT_ITEROVER) goto done;
    rc = 0;
done:
    git_reference_free(ref);
    git_reference_iterator_free(it);
    plan->repo = repo;
    plan->tx = tx;
    plan->count = count;
    if (rc) {
        ocfetch_prune_finish((uintptr_t)plan,0);
        return 0;
    }
    return (uintptr_t)plan;
}

// A transfer can wait 15 seconds for its peer, and a large repository keeps the
// other calls busy. They run on their own thread, so the request can wait in
// Blood and give its turn to other tasks. The repository writer runs one at a
// time, so one job is enough. The strings stay the caller's until
// ocfetch_job_result.
static struct {
#ifdef _WIN32
    HANDLE thread;
#else
    pthread_t thread;
#endif
    int64_t (*run)(void);
    const char *text[10];
    uint64_t handle;
    int32_t allow;
    unsigned char tips[80];
    int64_t result;
    int threaded, done;
} job;

#ifdef _WIN32
static DWORD WINAPI job_work(void *arg) {
#else
static void *job_work(void *arg) {
#endif
    (void)arg;
    job.result = job.run();
    __atomic_store_n(&job.done, 1, __ATOMIC_RELEASE);
#ifdef _WIN32
    return 0;
#else
    return NULL;
#endif
}

// Without a thread the work runs here: publish and prune_finish also release
// what the call before them holds.
static void job_start(int64_t (*run)(void)) {
    job.run = run;
    __atomic_store_n(&job.done, 0, __ATOMIC_RELAXED);
#ifdef _WIN32
    job.thread = CreateThread(NULL, 0, job_work, NULL, 0, NULL);
    job.threaded = job.thread != NULL;
#else
    job.threaded = !pthread_create(&job.thread, NULL, job_work, NULL);
#endif
    if (!job.threaded) job_work(NULL);
}

static int64_t run_download(void) {
    int64_t rc = ocfetch_download(job.text[0], job.text[1], job.text[2], job.text[3], job.text[4],
        job.text[5], job.text[6], job.text[7], job.tips, sizeof(job.tips));
    job.text[5] = job.text[6] = job.text[7] = NULL;
    return rc;
}
static int64_t run_prepare(void) {
    int64_t rc = ocfetch_action_prepare(job.text[0], job.text[1], job.text[2], job.text[3], job.text[4], job.text[5],
        job.text[6], job.text[7], job.text[8], job.text[9]);
    job.text[7] = job.text[8] = job.text[9] = NULL;
    return rc;
}
static int64_t run_publish(void) { return ocfetch_action_publish(job.text[0], job.allow); }
static int64_t run_apply(void) { return ocfetch_action_apply(job.text[0], job.text[1], job.text[2]); }
static int64_t run_prune(void) { return (int64_t)ocfetch_prune(job.text[0], job.text[1]); }
static int64_t run_prune_finish(void) { return ocfetch_prune_finish(job.handle, job.allow); }

void ocfetch_download_start(const char *root, const char *url, const char *src, const char *dst, const char *id,
    const char *approved, const char *user, const char *secret) {
    job.text[0] = root; job.text[1] = url; job.text[2] = src; job.text[3] = dst; job.text[4] = id;
    job.text[5] = approved; job.text[6] = user; job.text[7] = secret;
    job_start(run_download);
}

void ocfetch_action_prepare_start(const char *root, const char *url, const char *id,
    const char *kind, const char *remote, const char *branch, const char *oid,
    const char *approved, const char *user, const char *secret) {
    job.text[0] = root; job.text[1] = url; job.text[2] = id; job.text[3] = kind;
    job.text[4] = remote; job.text[5] = branch; job.text[6] = oid;
    job.text[7] = approved; job.text[8] = user; job.text[9] = secret;
    job_start(run_prepare);
}

void ocfetch_action_publish_start(const char *id, int32_t allow) {
    job.text[0] = id; job.allow = allow;
    job_start(run_publish);
}

void ocfetch_action_apply_start(const char *id, const char *name, const char *value) {
    job.text[0] = id; job.text[1] = name; job.text[2] = value;
    job_start(run_apply);
}

void ocfetch_prune_start(const char *root, const char *remote) {
    job.text[0] = root; job.text[1] = remote;
    job_start(run_prune);
}

void ocfetch_prune_finish_start(uint64_t handle, int32_t allow) {
    job.handle = handle; job.allow = allow;
    job_start(run_prune_finish);
}

int32_t ocfetch_job_done(void) { return __atomic_load_n(&job.done, __ATOMIC_ACQUIRE); }

// Call once, after ocfetch_job_done.
int64_t ocfetch_job_result(void) {
#ifdef _WIN32
    if (job.threaded) {
        WaitForSingleObject(job.thread, INFINITE);
        CloseHandle(job.thread);
    }
#else
    if (job.threaded) pthread_join(job.thread, NULL);
#endif
    return job.result;
}

// The old and the new tip of the last download, 40 hex characters each.
void ocfetch_job_tips(unsigned char *out, uint64_t len) {
    if (len == sizeof(job.tips)) memcpy(out, job.tips, len);
}
