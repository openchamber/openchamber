// Included by git_fetch.c. Reads one skill repository into a private folder
// chosen by the caller. Nothing here checks files out or runs hooks, filters
// from configuration, or submodules. One thread at a time uses a handle: the
// request, or the job it waits for.

// The largest file or delta result that is unpacked in memory. A larger file
// stays packed and reads as an error. Tests set a small one.
#ifndef SKILL_OBJECT_BYTES
#define SKILL_OBJECT_BYTES (32u*1024*1024)
#endif

typedef struct {
    git_repository *repo;
    git_commit *commit;
    char *listing;
    size_t size, room;
    unsigned entries;
    git_blob *blob;
    git_buf text;
    // The request stays open until every needed file has been read.
    Session session;
    git_oid tip;
    int partial;
    uint64_t unread; // Bytes of files this request may still read.
    char dir[256], url[4096];
} SkillRepo;

// Downloads in progress. A stopping server cancels them instead of waiting.
static uintptr_t skill_active[16];
static int skill_stopping;

// The deadline has passed or the server is stopping. It covers the whole
// request, so everything that reads objects after the download asks too.
static int skill_ended(const Session *session) {
    struct timespec now;
    pthread_mutex_lock(&guard);
    int stop = skill_stopping;
    pthread_mutex_unlock(&guard);
    return stop || clock_gettime(CLOCK_MONOTONIC, &now) || now.tv_sec >= session->deadline;
}

// Called after every piece of data and every unpacked delta.
static __thread int skill_over;

static int skill_progress(const git_indexer_progress *p, void *arg) {
    // An answer is no longer about the sign-in once data came.
    if (skill_ended(arg) || p->received_bytes > 128u*1024*1024 || p->total_objects > 1000000) { skill_over = 1; return -1; }
    return 0;
}

static int skill_admit(uintptr_t handle, int enter) {
    int done = 0;
    pthread_mutex_lock(&guard);
    for (int i = 0; handle && i < 16 && !done && !(enter && skill_stopping); ++i) {
        if (skill_active[i] != (enter ? 0 : handle)) continue;
        skill_active[i] = enter ? handle : 0;
        done = 1;
    }
    pthread_mutex_unlock(&guard);
    return done;
}

void ocfetch_skill_stop(void) {
    pthread_mutex_lock(&guard);
    skill_stopping = 1;
    for (int i = 0; i < 16; ++i) if (skill_active[i]) oc_rpc_cancel(skill_active[i]);
    pthread_mutex_unlock(&guard);
}

static void skill_unread(SkillRepo *s) {
    git_buf_dispose(&s->text);
    git_blob_free(s->blob);
    s->blob = NULL;
}

static void skill_clear(SkillRepo *s) {
    skill_unread(s);
    git_commit_free(s->commit);
    git_repository_free(s->repo);
    s->commit = NULL;
    s->repo = NULL;
}

void ocfetch_skill_close(uint64_t handle) {
    SkillRepo *s = (SkillRepo *)(uintptr_t)handle;
    if (!s) return;
    skill_clear(s);
    skill_admit(s->session.handle, 0);
    if (s->session.handle) oc_rpc_end(s->session.handle);
    free(s->listing);
    free(s);
    git_libgit2_shutdown();
}

// Prefer the branch, then the tag, like git clone --branch.
static const git_remote_head *skill_head(const git_remote_head **heads, size_t count, const char *ref) {
    char name[1100];
    const char *kinds[] = {"refs/heads/", "refs/tags/"};
    for (int k = 0; k < (*ref ? 2 : 1); ++k) {
        int n = *ref ? snprintf(name, sizeof(name), "%s%s", kinds[k], ref) : snprintf(name, sizeof(name), "HEAD");
        if (n <= 0 || (size_t)n >= sizeof(name)) return NULL;
        for (size_t i = 0; i < count; ++i) if (!strcmp(heads[i]->name, name)) return heads[i];
    }
    return NULL;
}

// An empty bare repository with an empty configuration.
static int skill_init(SkillRepo *s, const char *folder) {
    char path[300];
    git_config *empty = NULL;
    git_repository_init_options init = GIT_REPOSITORY_INIT_OPTIONS_INIT;
    init.flags = GIT_REPOSITORY_INIT_BARE | GIT_REPOSITORY_INIT_NO_REINIT | GIT_REPOSITORY_INIT_MKDIR;
    skill_clear(s);
    if (snprintf(path, sizeof(path), "%s/%s", s->dir, folder) >= (int)sizeof(path) ||
        git_repository_init_ext(&s->repo, path, &init) || git_config_new(&empty)) return -1;
    int rc = git_repository_set_config(s->repo, empty);
    git_config_free(empty);
    return rc ? -1 : 0;
}

static int skill_peel(SkillRepo *s) {
    git_object *found = NULL;
    int rc = git_object_lookup(&found, s->repo, &s->tip, GIT_OBJECT_ANY) ||
        git_object_peel((git_object **)&s->commit, found, GIT_OBJECT_COMMIT) ? -1 : 0;
    git_object_free(found);
    return rc;
}

// Store the named objects. See oc_rpc_want for what.
static int skill_want(SkillRepo *s, const char *oids, int what) {
    git_odb *odb = NULL;
    git_odb_writepack *pack = NULL;
    git_indexer_progress stats = {0};
    char data[65536];
    int rc = -1, n = -1;
    if (oc_rpc_want(s->session.handle, (char *)oids, what) || git_repository_odb(&odb, s->repo) ||
        git_odb_write_pack(&pack, odb, skill_progress, &s->session)) goto done;
    while ((n = oc_rpc_read(s->session.handle, 0, data, sizeof(data))) > 0)
        if (pack->append(pack, data, (size_t)n, &stats) || skill_progress(&stats, &s->session)) goto done;
    rc = n == 0 && !pack->commit(pack, &stats) ? 0 : -1;
done:
    if (pack) pack->free(pack);
    git_odb_free(odb);
    oc_rpc_reset(s->session.handle);
    return rc;
}

// Read everything in the commit, for a server that cannot send a part.
// The branch can move between two requests. Only the listed commit counts.
static int skill_full(SkillRepo *s) {
    char oid[41];
    if (oc_rpc_denied(s->session.handle) || oc_rpc_refused(s->session.handle)) return -1;
    git_oid_tostr(oid, sizeof(oid), &s->tip);
    s->partial = 0;
    return skill_init(s, "full") || skill_want(s, oid, 2) || skill_peel(s) ? -1 : 0;
}

// Opens the bare repository "own" that Git of this machine has put into the folder, without its configuration.
static int skill_own(SkillRepo *s) {
    char path[300];
    git_config *empty = NULL;
    if (snprintf(path, sizeof(path), "%s/own", s->dir) >= (int)sizeof(path) ||
        git_repository_open_ext(&s->repo, path, GIT_REPOSITORY_OPEN_NO_SEARCH | GIT_REPOSITORY_OPEN_BARE, NULL) || git_config_new(&empty)) return -1;
    int rc = git_repository_set_config(s->repo, empty);
    git_config_free(empty);
    if (rc) return -1;
    rc = git_reference_name_to_id(&s->tip, s->repo, "HEAD");
    if (rc == GIT_ENOTFOUND || rc == GIT_EUNBORNBRANCH) return 1;
    return rc || skill_peel(s) ? -1 : 0;
}

// A handle, 0 for an empty repository, -1 failed, -2 authentication required,
// -3 no such branch or tag. The user is empty for a request without an account.
// system is 1 without a chosen identity. Only then is the saved proxy used. 3 opens what is in the folder already.
// commit, when not empty, is read instead of the branch, and nothing else is accepted for it.
// All files read through the handle may take files * SKILL_OBJECT_BYTES together.
int64_t ocfetch_skill_open(const char *dir, const char *url, const char *user, const char *secret,
    const char *proxy, const char *ref, const char *commit, int32_t system, uint64_t seconds, uint64_t files) {
    int ssh = system == 2; // The user is the path of a key, the secret its phrase.
    if (seconds < 1 || seconds > 120 || (!ssh && strncmp(url, "https://", 8)) || (ssh && *commit) || git_libgit2_init() < 0) return -1;
    SkillRepo *s = calloc(1, sizeof(*s));
    if (!s) { git_libgit2_shutdown(); return -1; }
    git_remote *remote = NULL;
    const git_remote_head **heads;
    size_t count;
    struct timespec now;
    int rc = -1;
    if (clock_gettime(CLOCK_MONOTONIC, &now) || snprintf(s->dir, sizeof(s->dir), "%s", dir) >= (int)sizeof(s->dir) ||
        snprintf(s->url, sizeof(s->url), "%s", url) >= (int)sizeof(s->url)) goto done;
    s->session.deadline = now.tv_sec + (time_t)seconds;
    s->unread = files * SKILL_OBJECT_BYTES;
    if (system == 3) { rc = skill_own(s); goto done; }
    if (ssh) s->session.handle = oc_rpc_open_clone((char *)url, (char *)url, "ssh", (char *)user, (char *)secret);
    else s->session.handle = oc_rpc_open_skill((char *)url, (char *)user, (char *)secret, (char *)proxy, system,
        seconds, SKILL_OBJECT_BYTES);
    git_remote_create_options create = GIT_REMOTE_CREATE_OPTIONS_INIT;
    create.flags = GIT_REMOTE_CREATE_SKIP_INSTEADOF | GIT_REMOTE_CREATE_SKIP_DEFAULT_FETCHSPEC;
    if (!s->session.handle || !skill_admit(s->session.handle, 1) || skill_init(s, "part")) goto done;
    create.repository = s->repo;
    if (git_remote_create_with_opts(&remote, s->url, &create)) goto done;
    git_remote_callbacks calls = GIT_REMOTE_CALLBACKS_INIT;
    git_proxy_options none = GIT_PROXY_OPTIONS_INIT; // The channel chooses the proxy itself.
    none.type = GIT_PROXY_NONE;
    calls.transport = connect_fetch;
    calls.payload = &s->session;
    if (git_remote_connect(remote, GIT_DIRECTION_FETCH, &calls, &none, NULL) ||
        git_remote_ls(&heads, &count, remote)) goto done;
    if (*commit) {
        if (strlen(commit) != 40 || git_oid_fromstr(&s->tip, commit)) goto done;
    } else {
        const git_remote_head *head = skill_head(heads, count, ref);
        if (!head) { rc = *ref ? -3 : 1; goto done; }
        s->tip = head->oid;
        if (ssh) {
            // One connection carries one fetch, so it brings everything in the commit at once.
            git_fetch_options fetch = GIT_FETCH_OPTIONS_INIT;
            char *name = head->name;
            git_strarray specs = {&name, 1};
            fetch.download_tags = GIT_REMOTE_DOWNLOAD_TAGS_NONE;
            fetch.update_fetchhead = 0;
            fetch.depth = 1;
            fetch.callbacks = calls;
            fetch.callbacks.transfer_progress = skill_progress;
            fetch.callbacks.payload = &s->session;
            rc = git_remote_download(remote, &specs, &fetch) || skill_peel(s) ? -1 : 0;
            goto done;
        }
    }
    git_remote_disconnect(remote);
    char oid[41];
    git_oid_tostr(oid, sizeof(oid), &s->tip);
    s->partial = 1;
    rc = skill_want(s, oid, 1) || skill_peel(s) ? -1 : 0;
    if (rc) rc = skill_full(s);
    // A tag can carry the asked ID and lead to another commit.
    if (!rc && *commit && git_oid_cmp(git_commit_id(s->commit), &s->tip)) rc = -1;
done:
    // Git names every refused connection as a sign-in it could not use.
    if (rc == -1 && ((ssh && !skill_over) || (s->session.handle && oc_rpc_denied(s->session.handle)))) rc = -2;
    git_remote_free(remote);
    if (!rc) return (int64_t)(uintptr_t)s;
    ocfetch_skill_close((uintptr_t)s);
    return rc > 0 ? 0 : rc;
}

// The size without unpacking the object. -1 when it is not here.
static int64_t skill_size(SkillRepo *s, const git_oid *id) {
    git_odb *odb = NULL;
    size_t size = 0;
    git_object_t type;
    int rc = git_repository_odb(&odb, s->repo) || git_odb_read_header(&size, &type, odb, id);
    git_odb_free(odb);
    return rc ? -1 : (int64_t)size;
}

// libgit2 keeps every parsed .gitattributes of the commit, many times larger
// than the text, so all of them together get a much smaller limit.
static int skill_attributes(SkillRepo *s) {
    static const char name[] = ".gitattributes";
    int64_t total = 0;
    for (size_t at = 0; at + 48 < s->size; at += strlen(s->listing + at) + 1) {
        const char *path = s->listing + at + 48; // After "mode oid ".
        size_t n = strlen(path), m = sizeof(name) - 1;
        git_oid id;
        if (n < m || strcmp(path + n - m, name) || (n > m && path[n-m-1] != '/')) continue;
        if (git_oid_fromstrn(&id, path - 41, 40)) return -1;
        if (skill_ended(&s->session)) return -1;
        int64_t size = skill_size(s, &id);
        if (size > 0) total += size;
        if (total > SKILL_OBJECT_BYTES / 32) return -1;
    }
    return 0;
}

// Bring the contents of these files, given as object IDs separated by spaces.
int32_t ocfetch_skill_need(uint64_t handle, const char *oids) {
    SkillRepo *s = (SkillRepo *)(uintptr_t)handle;
    if (s->partial && *oids && skill_want(s, oids, 0) && skill_full(s))
        return oc_rpc_denied(s->session.handle) ? -2 : -1;
    return skill_attributes(s);
}

static int skill_add(SkillRepo *s, const void *data, size_t n) {
    if (s->size + n > 64u*1024*1024) return -1;
    if (s->size + n > s->room) {
        size_t room = (s->room ? s->room * 2 : 65536) + n;
        char *next = realloc(s->listing, room);
        if (!next) return -1;
        s->listing = next;
        s->room = room;
    }
    memcpy(s->listing + s->size, data, n);
    s->size += n;
    return 0;
}

// A crafted tree can name an entry "..", ".git" or "a/b". Such an entry is
// listed with mode 000000 and its name is never used as a path.
static int skill_name(const char *s) {
    return *s && strcmp(s, ".") && strcmp(s, "..") && !strchr(s, '/') && strcasecmp(s, ".git");
}

static int skill_walk(SkillRepo *s, const git_tree *tree, const char *prefix, int depth) {
    if (depth > 64) return -1;
    for (size_t i = 0; i < git_tree_entrycount(tree); ++i) {
        const git_tree_entry *e = git_tree_entry_byindex(tree, i);
        const char *name = git_tree_entry_name(e);
        int good = skill_name(name);
        char path[4096], head[56], oid[41];
        int n = snprintf(path, sizeof(path), "%s%s", prefix, good ? name : "?");
        if (n <= 0 || (size_t)n + 2 > sizeof(path) || ++s->entries > 500000) return -1;
        git_oid_tostr(oid, sizeof(oid), git_tree_entry_id(e));
        if (good && git_tree_entry_type(e) == GIT_OBJECT_TREE) {
            git_tree *child = NULL;
            path[n] = '/';
            path[n+1] = 0;
            int rc = skill_ended(&s->session) || git_tree_lookup(&child, s->repo, git_tree_entry_id(e)) || skill_walk(s, child, path, depth + 1);
            git_tree_free(child);
            if (rc) return -1;
            continue;
        }
        int h = snprintf(head, sizeof(head), "%06o %s ", good ? (unsigned)git_tree_entry_filemode(e) : 0, oid);
        if (skill_add(s, head, (size_t)h) || skill_add(s, path, (size_t)n + 1)) return -1;
    }
    return 0;
}

// "mode oid path\0" for every entry, in Git order. Submodules are listed, not read.
int64_t ocfetch_skill_list(uint64_t handle, unsigned char *out, uint64_t len) {
    SkillRepo *s = (SkillRepo *)(uintptr_t)handle;
    if (!s->listing) {
        git_tree *tree = NULL;
        int rc = git_commit_tree(&tree, s->commit) || skill_walk(s, tree, "", 0);
        git_tree_free(tree);
        if (rc) return -1;
    }
    if (len && len == s->size) memcpy(out, s->listing, len);
    return (int64_t)s->size;
}

int32_t ocfetch_skill_commit(uint64_t handle, unsigned char *out, uint64_t len) {
    if (len != 40) return -1;
    git_oid_fmt((char *)out, git_commit_id(((SkillRepo *)(uintptr_t)handle)->commit));
    return 0;
}

// Content as git checkout would write it: line endings and ident follow the
// repository's own .gitattributes. libgit2 has no external filter drivers here.
// The size, -1 when this file cannot be read, -2 when the request ran out of time
// or the server is stopping, -3 when its files are too large together.
int64_t ocfetch_skill_blob(uint64_t handle, const char *oid, const char *path, unsigned char *out, uint64_t len) {
    SkillRepo *s = (SkillRepo *)(uintptr_t)handle;
    if (!len) {
        git_oid id;
        git_blob_filter_options opts = GIT_BLOB_FILTER_OPTIONS_INIT;
        skill_unread(s);
        if (skill_ended(&s->session)) return -2;
        if (git_oid_fromstr(&id, oid)) return -1;
        // Looking a file up unpacks it whole, so ask for the size first.
        int64_t size = skill_size(s, &id);
        if (size < 0 || size > SKILL_OBJECT_BYTES) return -1;
        // Many folders can name one file, and every read unpacks it again.
        if ((uint64_t)size > s->unread) return -3;
        s->unread -= (uint64_t)size;
        if (git_blob_lookup(&s->blob, s->repo, &id)) return -1;
        // CHECK_FOR_BINARY, the default, answers a binary file with an empty buffer.
        opts.flags = GIT_BLOB_FILTER_NO_SYSTEM_ATTRIBUTES | GIT_BLOB_FILTER_ATTRIBUTES_FROM_COMMIT;
        opts.attr_commit_id = *git_commit_id(s->commit);
        if (git_blob_filter(&s->text, s->blob, path, &opts) || s->text.size > SKILL_OBJECT_BYTES) return -1;
        // Line endings can make the text longer than the file.
        uint64_t more = s->text.size > (uint64_t)size ? s->text.size - (uint64_t)size : 0;
        if (more > s->unread) return -3;
        s->unread -= more;
        return (int64_t)s->text.size;
    }
    if (!s->blob || len != s->text.size) return -1;
    memcpy(out, s->text.ptr, len);
    skill_unread(s); // The caller has its copy. A large file is not kept twice.
    return (int64_t)len;
}

// A download can take a minute. It runs on its own thread, so the request can
// wait in Blood and give its turn to other tasks. The strings stay the caller's
// until ocfetch_skill_result.
typedef struct {
#ifdef _WIN32
    HANDLE thread;
#else
    pthread_t thread;
#endif
    const char *dir, *url, *user, *secret, *proxy, *ref, *commit, *oids;
    int32_t system;
    uint64_t seconds, files, handle;
    int64_t result;
    int done;
} SkillJob;

#ifdef _WIN32
static DWORD WINAPI skill_work(void *arg) {
#else
static void *skill_work(void *arg) {
#endif
    SkillJob *j = arg;
    j->result = j->oids ? ocfetch_skill_need(j->handle, j->oids) :
        ocfetch_skill_open(j->dir, j->url, j->user, j->secret, j->proxy, j->ref, j->commit, j->system, j->seconds, j->files);
    __atomic_store_n(&j->done, 1, __ATOMIC_RELEASE);
    return 0;
}

// 0 when no thread can start.
static uint64_t skill_start(SkillJob job) {
    SkillJob *j = malloc(sizeof(*j));
    if (!j) return 0;
    *j = job;
#ifdef _WIN32
    j->thread = CreateThread(NULL, 0, skill_work, j, 0, NULL);
    if (!j->thread) { free(j); return 0; }
#else
    if (pthread_create(&j->thread, NULL, skill_work, j)) { free(j); return 0; }
#endif
    return (uint64_t)(uintptr_t)j;
}

uint64_t ocfetch_skill_open_start(const char *dir, const char *url, const char *user, const char *secret,
    const char *proxy, const char *ref, const char *commit, int32_t system, uint64_t seconds, uint64_t files) {
    return skill_start((SkillJob){.dir = dir, .url = url, .user = user, .secret = secret, .proxy = proxy, .ref = ref,
        .commit = commit, .system = system, .seconds = seconds, .files = files});
}

uint64_t ocfetch_skill_need_start(uint64_t handle, const char *oids) {
    return skill_start((SkillJob){.handle = handle, .oids = oids});
}

int32_t ocfetch_skill_done(uint64_t job) {
    return __atomic_load_n(&((SkillJob *)(uintptr_t)job)->done, __ATOMIC_ACQUIRE);
}

// Call once, after ocfetch_skill_done.
int64_t ocfetch_skill_result(uint64_t job) {
    SkillJob *j = (SkillJob *)(uintptr_t)job;
#ifdef _WIN32
    // The acquire in skill_done already observed the worker's last access
    // to j. Always release the handle, even if the wait fails.
    WaitForSingleObject(j->thread, INFINITE);
    CloseHandle(j->thread);
#else
    pthread_join(j->thread, NULL);
#endif
    int64_t result = j->result;
    free(j);
    return result;
}
