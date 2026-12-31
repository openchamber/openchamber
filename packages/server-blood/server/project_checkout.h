// Included by git_fetch.c. Each receiver job owns its transport. A failed
// or cancelled clone is discarded before releasing the pinned staging dir.
#ifdef __linux__
#include <ftw.h>
#include <stdio.h>
#include <unistd.h>

typedef struct {
    Session session;
    pthread_t thread;
    const char *origin;
    int parent, staging, done, success, cancelled;
    char stage[96], work[96];
} ProjectJob;

static int project_remove(const char *path, const struct stat *st, int kind, struct FTW *info) {
    (void)st; (void)kind; (void)info;
    return remove(path);
}

static void project_free(ProjectJob *job) {
    if (job->staging >= 0) {
        nftw(job->work, project_remove, 16, FTW_PHYS | FTW_DEPTH);
        close(job->staging);
    }
    if (*job->stage) rmdir(job->stage);
    if (job->parent >= 0) close(job->parent);
    free(job);
}

static int project_progress(const git_indexer_progress *p, void *payload) {
    ProjectJob *job = payload;
    return __atomic_load_n(&job->cancelled, __ATOMIC_ACQUIRE) ||
        p->received_bytes > 128u*1024*1024 || p->total_objects > 1000000 ? -1 : 0;
}

static void *project_worker(void *arg) {
    ProjectJob *job = arg;
    if (git_libgit2_init() >= 0) {
        git_clone_options options;
        git_repository *repo = NULL;
        if (!git_clone_options_init(&options, GIT_CLONE_OPTIONS_VERSION)) {
            options.local = GIT_CLONE_NO_LOCAL;
            options.checkout_opts.disable_filters = 1;
            options.fetch_opts.follow_redirects = GIT_REMOTE_REDIRECT_NONE;
            options.fetch_opts.proxy_opts.type = GIT_PROXY_NONE;
            options.fetch_opts.callbacks.transport = connect_fetch;
            options.fetch_opts.callbacks.transfer_progress = project_progress;
            // Session is the first member, shared with connect_fetch.
            options.fetch_opts.callbacks.payload = job;
            job->success = git_clone(&repo, job->origin, job->work, &options) == 0;
        }
        git_repository_free(repo);
        git_libgit2_shutdown();
    }
    __atomic_store_n(&job->done, 1, __ATOMIC_RELEASE);
    return NULL;
}

uint64_t ocfetch_project_start(const char *parent, uint64_t dev, uint64_t ino, const char *origin) {
    ProjectJob *job = calloc(1, sizeof(*job));
    if (!job) return 0;
    job->staging = -1;
    job->parent = open(parent, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    struct stat st;
    if (job->parent < 0 || fstat(job->parent, &st) || st.st_dev != dev || st.st_ino != ino ||
        st.st_uid != geteuid() || (st.st_mode & 0022)) goto fail;
    snprintf(job->stage, sizeof job->stage, "/proc/self/fd/%d/.oc-project-XXXXXX", job->parent);
    if (!mkdtemp(job->stage)) { *job->stage = 0; goto fail; }
    job->staging = open(job->stage, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (job->staging < 0) goto fail;
    snprintf(job->work, sizeof job->work, "/proc/self/fd/%d/checkout", job->staging);
    job->origin = origin;
    job->session.handle = oc_rpc_open((char *)origin);
    if (!pthread_create(&job->thread, NULL, project_worker, job)) return (uintptr_t)job;
    oc_rpc_end(job->session.handle);
fail:
    project_free(job);
    return 0;
}

int32_t ocfetch_project_ready(uint64_t id, int32_t cancel) {
    ProjectJob *job = (void *)(uintptr_t)id;
    if (cancel && !__atomic_exchange_n(&job->cancelled, 1, __ATOMIC_ACQ_REL))
        oc_rpc_cancel(job->session.handle);
    return __atomic_load_n(&job->done, __ATOMIC_ACQUIRE);
}

int32_t ocfetch_project_finish(uint64_t id, const char *leaf, int32_t publish) {
    ProjectJob *job = (void *)(uintptr_t)id;
    pthread_join(job->thread, NULL);
    oc_rpc_end(job->session.handle);
    int ok = publish && job->success && !job->cancelled && *leaf && !strchr(leaf, '/') &&
        strcmp(leaf, ".") && strcmp(leaf, "..") &&
        !renameat2(job->staging, "checkout", job->parent, leaf, RENAME_NOREPLACE);
    project_free(job);
    return ok;
}
#else
uint64_t ocfetch_project_start(const char *parent, uint64_t dev, uint64_t ino, const char *origin) {
    (void)parent; (void)dev; (void)ino; (void)origin; return 0;
}
int32_t ocfetch_project_ready(uint64_t id, int32_t cancel) { (void)id; (void)cancel; return 1; }
int32_t ocfetch_project_finish(uint64_t id, const char *leaf, int32_t publish) {
    (void)id; (void)leaf; (void)publish; return 0;
}
#endif
