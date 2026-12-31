// Included by git_fetch.c. The repository writer owns all fields below.
// The interrupt lane sees only lease, stopped and active under guard.
#include <stdio.h>

enum net_kind { PUBLISH, REMOVE, SYNC, PULL };
typedef struct {
    char name[1024];
    git_oid before, after;
} RefChange;

typedef struct {
    enum net_kind kind;
    char id[96], root[4096], branch[4096], name[201];
    char checkout[1024];
    git_oid pinned, integrated;
    RefChange tracking;
    Session session;
    git_repository *repo;
    git_remote *remote;
    git_transaction *updates;
    int negotiated, ack, refused, ready;
} NetAction;
static NetAction pending;

static void release_connection(NetAction *a) {
    pthread_mutex_lock(&guard);
    active = 0;
    pthread_mutex_unlock(&guard);
    git_remote_free(a->remote);
    a->remote = NULL;
    if (a->session.handle) oc_rpc_end(a->session.handle);
    a->session.handle = 0;
}

static int finish_action(NetAction *a, int rc) {
    release_connection(a);
    git_transaction_free(a->updates);
    git_repository_free(a->repo);
    a->repo = NULL;
    a->updates = NULL;
    pthread_mutex_lock(&guard);
    lease[0] = 0;
    if (stopped && rc == -1) rc = -2;
    pthread_mutex_unlock(&guard);
    a->ready = !rc && a->kind != SYNC;
    git_libgit2_shutdown();
    return rc;
}

static int read_direct(git_repository *repo, const char *name, git_oid *oid) {
    git_reference *ref = NULL;
    int rc = git_reference_lookup(&ref, repo, name);
    memset(oid, 0, sizeof(*oid));
    if (rc == GIT_ENOTFOUND) return 0;
    if (!rc && git_reference_target(ref)) *oid = *git_reference_target(ref);
    else rc = -1;
    git_reference_free(ref);
    return rc;
}

static int stage_change(git_repository *repo, git_transaction *tx, const RefChange *change) {
    git_oid current;
    if (git_transaction_lock_ref(tx, change->name) ||
        read_direct(repo, change->name, &current) || !git_oid_equal(&current, &change->before)) return -1;
    if (git_oid_is_zero(&change->after)) return git_transaction_remove(tx, change->name);
    return git_transaction_set_target(tx, change->name, &change->after, NULL, "network operation");
}

static int tracking_name(RefChange *change, const char *remote, const char *branch) {
    int valid = 0;
    if (strncmp(branch,"refs/heads/",11) || strlen(branch) >= 960 ||
        !strcmp(branch+11,"HEAD") || git_reference_name_is_valid(&valid,branch) || !valid) return -1;
    int n = snprintf(change->name,sizeof(change->name),"refs/remotes/%s/%s",remote,branch+11);
    if (n < 0 || (size_t)n >= sizeof(change->name) ||
        git_reference_name_is_valid(&valid,change->name) || !valid) return -1;
    return 0;
}

typedef struct {
    const char *url, *user, *secret;
    int ssh;
} ActionTarget;

static int discover(NetAction *a, const ActionTarget *target, int push) {
    const char *url = target->url;
    git_remote_create_options create = GIT_REMOTE_CREATE_OPTIONS_INIT;
    git_remote_connect_options opts = GIT_REMOTE_CONNECT_OPTIONS_INIT;
    create.repository = a->repo;
    create.flags = GIT_REMOTE_CREATE_SKIP_INSTEADOF | GIT_REMOTE_CREATE_SKIP_DEFAULT_FETCHSPEC;
    if (git_remote_create_with_opts(&a->remote,url,&create)) return -1;
    if (target->ssh)
        a->session.handle = oc_rpc_open_ssh((char *)url,(char *)target->user,push);
    else if (push)
        a->session.handle = oc_rpc_open_push((char *)url,(char *)target->user,(char *)target->secret);
    else
        a->session.handle = oc_rpc_open_bound((char *)url,(char *)target->user,(char *)target->secret);
    opts.callbacks.transport = connect_fetch;
    opts.callbacks.payload = &a->session;
    opts.follow_redirects = GIT_REMOTE_REDIRECT_NONE;
    opts.proxy_opts.type = GIT_PROXY_NONE;
    pthread_mutex_lock(&guard);
    active = a->session.handle;
    int cancel = stopped;
    pthread_mutex_unlock(&guard);
    if (cancel || !active) return -1;
    return git_remote_connect_ext(a->remote,push ? GIT_DIRECTION_PUSH : GIT_DIRECTION_FETCH,&opts);
}

// Receive-pack omits HEAD. Require an unambiguous live upload-pack
// symref and the same tracked object in both advertisements.
static int deletable(NetAction *a, const ActionTarget *target) {
    const git_remote_head **refs;
    size_t count;
    int head = 0, found = 0;
    if (discover(a,target,0) || git_remote_ls(&refs,&count,a->remote)) return 0;
    for (size_t i=0; i<count; i++) {
        const git_remote_head *r = refs[i];
        if (!strcmp(r->name,"HEAD")) {
            if (!r->symref_target || strncmp(r->symref_target,"refs/heads/",11) ||
                !strcmp(r->symref_target,a->branch)) return 0;
            head++;
        }
        if (!strcmp(r->name,a->branch)) {
            if (r->symref_target || !git_oid_equal(&r->oid,&a->pinned)) return 0;
            found++;
        }
    }
    release_connection(a);
    return head == 1 && found == 1;
}

static int download_heads(NetAction *a) {
    git_fetch_options opts = GIT_FETCH_OPTIONS_INIT;
    const git_remote_head **refs;
    size_t count;
    char mapping[256];
    int written = snprintf(mapping,sizeof(mapping),"+refs/heads/*:refs/remotes/%s/*",a->name);
    if (written < 0 || (size_t)written >= sizeof(mapping)) return -1;
    char *source = a->kind == PULL ? a->branch : mapping;
    git_strarray specs = {&source,1};
    opts.download_tags = GIT_REMOTE_DOWNLOAD_TAGS_NONE;
    opts.prune = GIT_FETCH_NO_PRUNE;
    opts.update_fetchhead = 0;
    opts.follow_redirects = GIT_REMOTE_REDIRECT_NONE;
    opts.proxy_opts.type = GIT_PROXY_NONE;
    opts.callbacks.transport = connect_fetch;
    opts.callbacks.transfer_progress = progress;
    opts.callbacks.payload = &a->session;
    if (git_remote_ls(&refs,&count,a->remote) || count > 4096) return -1;
    // Capture tracking tips before the pack arrives. Acquire every lock
    // and check the whole batch before the first ref becomes visible.
    RefChange *changes = calloc(count ? count : 1,sizeof(*changes));
    if (!changes) return -1;
    int rc = -1;
    size_t n = 0;
    for (size_t i=0; i<count; i++) {
        const git_remote_head *r = refs[i];
        if (strncmp(r->name,"refs/heads/",11) || (a->kind == PULL && strcmp(r->name,a->branch))) continue;
        RefChange *c = &changes[n++];
        if (r->symref_target || tracking_name(c,a->name,r->name) || read_direct(a->repo,c->name,&c->before)) goto done;
        c->after = r->oid;
    }
    if (!n || (a->kind == PULL && n != 1) || git_remote_download(a->remote,&specs,&opts)) goto done;
    if (a->kind == SYNC && git_transaction_new(&a->updates,a->repo)) goto done;
    for (size_t i=0; i<n; i++) {
        RefChange *c = &changes[i];
        git_commit *commit = NULL;
        if (git_commit_lookup(&commit,a->repo,&c->after)) goto done;
        git_commit_free(commit);
        if (a->kind == PULL) {
            a->tracking.after = c->after;
            continue;
        }
        if (stage_change(a->repo,a->updates,c)) goto done;
    }
    rc = 0;
done:
    free(changes);
    return rc;
}

int32_t ocfetch_action_prepare(const char *root,const char *url,const char *id,
    const char *kind,const char *remote,const char *branch,const char *oid,
    const char *approved,const char *user,const char *secret) {
    ActionTarget target = { url, user, secret, !strncmp(user,"ocgit:v1:ssh:",13) && !*secret };
    if (*approved || *user || *secret) {
        if (strcmp(url,approved) || !*user || strpbrk(user,"\r\n") || strpbrk(secret,"\r\n")) return -1;
        if (!target.ssh && (strncmp(url,"https://",8) || !*secret || strchr(user,':'))) return -1;
    }
    NetAction *a = &pending;
    struct timespec now;
    if (!valid_remote(remote,strlen(remote)) || !*id || strlen(id) >= sizeof(a->id) || strlen(root) >= sizeof(a->root) ||
        strlen(branch) >= sizeof(a->branch) || clock_gettime(CLOCK_MONOTONIC,&now) ||
        (!target.ssh && strncmp(url,"http://127.0.0.1:",17) && strncmp(url,"https://",8)) ||
        git_libgit2_init() < 0) return -1;
    memset(a,0,sizeof(*a));
    strcpy(a->id,id);
    strcpy(a->root,root);
    strcpy(a->branch,branch);
    strcpy(a->name,remote);
    a->session.deadline = now.tv_sec + 15;
    pthread_mutex_lock(&guard);
    strcpy(lease,id);
    stopped = stopping;
    pthread_mutex_unlock(&guard);
    if (!strcmp(kind,"push")) a->kind = PUBLISH;
    else if (!strcmp(kind,"delete-remote-branch")) a->kind = REMOVE;
    else if (!strcmp(kind,"pull")) a->kind = PULL;
    else if (!strcmp(kind,"fetch")) a->kind = SYNC;
    else return finish_action(a,-1);
    if (a->kind == PULL) {
        char *split = strchr(a->branch, ':');
        int valid = 0;
        if (!split || strlen(split+1) >= sizeof(a->checkout) || strncmp(split+1,"refs/heads/",11) ||
            git_reference_name_is_valid(&valid,split+1) || !valid) return finish_action(a,-1);
        *split = 0;
        strcpy(a->checkout,split+1);
        branch = a->branch;
    }
    if (open_repo(&a->repo,root)) return finish_action(a,-1);
    int review = a->kind == PUBLISH && !strncmp(branch,"refs/for/",9);
    if (a->kind != SYNC && (strlen(oid) != 40 || git_oid_fromstr(&a->pinned,oid) ||
        (!review && (tracking_name(&a->tracking,a->name,branch) || read_direct(a->repo,a->tracking.name,&a->tracking.before)))))
        return finish_action(a,-1);
    // A cancelled discovery proves no conflict.
    if (a->kind == REMOVE && (!git_oid_equal(&a->pinned,&a->tracking.before) ||
        !deletable(a,&target))) return finish_action(a,cancelled() ? -1 : -3);
    if (a->kind == PUBLISH) a->tracking.after = a->pinned;
    int push = a->kind == PUBLISH || a->kind == REMOVE;
    if (discover(a,&target,push)) return finish_action(a,-1);
    int rc = push ? 0 : download_heads(a);
    return rc ? finish_action(a,rc) : 0;
}

static int negotiate(const git_push_update **updates,size_t n,void *payload) {
    (void)payload;
    NetAction *a = &pending;
    if (n != 1 || strcmp(updates[0]->dst_refname,a->branch) ||
        !git_oid_equal(&updates[0]->dst,&a->tracking.after) ||
        (a->kind == REMOVE && !git_oid_equal(&updates[0]->src,&a->pinned))) {
        a->refused = 1;
        return -1;
    }
    a->negotiated = 1;
    return 0;
}

static int push_status(const char *name,const char *status,void *payload) {
    (void)payload;
    if (status || strcmp(name,pending.branch) || pending.ack) pending.refused = 1;
    else pending.ack = 1;
    return 0;
}

static int upload_branch(NetAction *a) {
    git_push_options opts = GIT_PUSH_OPTIONS_INIT;
    char spec[sizeof(a->branch) + GIT_OID_SHA1_HEXSIZE + 2], source[GIT_OID_SHA1_HEXSIZE + 1] = {0};
    if (a->kind == PUBLISH) git_oid_fmt(source,&a->pinned);
    snprintf(spec,sizeof(spec),"%s:%s",source,a->branch);
    char *ptr = spec;
    git_strarray specs = {&ptr,1};
    opts.pb_parallelism = 1;
    opts.follow_redirects = GIT_REMOTE_REDIRECT_NONE;
    opts.proxy_opts.type = GIT_PROXY_NONE;
    opts.callbacks.transport = connect_fetch;
    opts.callbacks.payload = &a->session;
    opts.callbacks.push_negotiation = negotiate;
    opts.callbacks.push_update_reference = push_status;
    int rc = git_remote_upload(a->remote,&specs,&opts);
    if (a->refused) return -3;
    if (rc == GIT_ENONFASTFORWARD && a->kind == PUBLISH) return -4;
    if (!a->negotiated) return -1;
    return rc || !a->ack ? -5 : 0;
}

int32_t ocfetch_action_publish(const char *id,int32_t allow) {
    NetAction *a = &pending;
    struct timespec now;
    int rc = -1;
    pthread_mutex_lock(&guard);
    int ok = allow && !stopped && !strcmp(id,lease) && !clock_gettime(CLOCK_MONOTONIC,&now) &&
        now.tv_sec < a->session.deadline;
    if (ok && a->kind == SYNC) rc = git_transaction_commit(a->updates) ? -6 : 0;
    pthread_mutex_unlock(&guard);
    if (ok && a->kind != SYNC) rc = a->kind == PULL ? 0 : upload_branch(a);
    return finish_action(a,rc);
}

// A pull holds an operation-private tip in memory. No temporary ref is
// created, so crashes cannot leave a ref that a later process could delete.
int32_t ocfetch_action_fetched(const char *id,unsigned char *out,uint64_t len) {
    NetAction *a = &pending;
    if (!a->ready || a->kind != PULL || strcmp(a->id,id) || (len != 40 && len != 80)) return 0;
    git_oid_fmt((char *)out,&a->tracking.after);
    if (len == 80) git_oid_fmt((char *)out+40,&a->integrated);
    return 1;
}

// Replay linear local history in memory. An unmerged index never reaches
// the working tree. Reject unrelated histories, merge commits and rewrites
// of the previous upstream where we cannot establish the fork point.
static int replay(git_oid *result,git_repository *repo,NetAction *a) {
    git_oid base, cursor = a->pinned;
    git_annotated_commit *branch = NULL, *upstream = NULL;
    git_rebase_options options = GIT_REBASE_OPTIONS_INIT;
    git_rebase *rebase = NULL;
    git_commit *original = NULL;
    int rc = -1;
    size_t count = 0;
    options.inmemory = 1;
    if (git_merge_base(&base,repo,&cursor,&a->tracking.after)) goto done;
    if (!git_oid_is_zero(&a->tracking.before) && !git_oid_equal(&a->tracking.before,&a->tracking.after) &&
        git_graph_descendant_of(repo,&a->tracking.after,&a->tracking.before) != 1) goto done;
    while (!git_oid_equal(&cursor,&base)) {
        if (++count > 256 || git_commit_lookup(&original,repo,&cursor) ||
            git_commit_parentcount(original) != 1) goto done;
        cursor = *git_commit_parent_id(original,0);
        git_commit_free(original);
        original = NULL;
    }
    if (git_annotated_commit_lookup(&branch,repo,&a->pinned) ||
        git_annotated_commit_lookup(&upstream,repo,&a->tracking.after) ||
        git_rebase_init(&rebase,repo,branch,upstream,NULL,&options) ||
        git_rebase_operation_entrycount(rebase) != count) goto done;
    *result = a->tracking.after;
    for (size_t i=0; i<count; i++) {
        git_rebase_operation *op;
        git_oid next;
        if (git_rebase_next(&op,rebase) || op->type != GIT_REBASE_OPERATION_PICK ||
            git_commit_lookup(&original,repo,&op->id)) goto done;
        int applied = git_rebase_commit(&next,rebase,NULL,git_commit_committer(original),NULL,NULL);
        if (!applied) *result = next;
        else if (applied != GIT_EAPPLIED) goto done;
        git_commit_free(original);
        original = NULL;
    }
    rc = 0;
done:
    git_commit_free(original);
    git_rebase_free(rebase);
    git_annotated_commit_free(branch);
    git_annotated_commit_free(upstream);
    return rc;
}

static int advance_checkout(git_repository *repo,NetAction *a) {
    git_transaction *tx = NULL;
    git_reference *head = NULL;
    git_object *tip = NULL;
    git_status_list *status = NULL;
    git_status_options clean = GIT_STATUS_OPTIONS_INIT;
    git_checkout_options opts = GIT_CHECKOUT_OPTIONS_INIT;
    git_oid current, target = a->tracking.after;
    int rc = -7;
    clean.flags = GIT_STATUS_OPT_EXCLUDE_SUBMODULES;
    if (git_repository_state(repo) != GIT_REPOSITORY_STATE_NONE ||
        git_transaction_new(&tx,repo) || git_transaction_lock_ref(tx,"HEAD") ||
        git_transaction_lock_ref(tx,a->checkout) || git_reference_lookup(&head,repo,"HEAD") ||
        !git_reference_symbolic_target(head) || strcmp(git_reference_symbolic_target(head),a->checkout) ||
        read_direct(repo,a->checkout,&current) || !git_oid_equal(&current,&a->pinned) ||
        git_status_list_new(&status,repo,&clean) || git_status_list_entrycount(status)) goto done;
    if (git_oid_equal(&current,&a->tracking.after) ||
        git_graph_descendant_of(repo,&current,&a->tracking.after) == 1) { a->integrated = current; rc = 0; goto done; }
    int forward = git_graph_descendant_of(repo,&target,&current);
    if (forward < 0 || (!forward && replay(&target,repo,a)) ||
        git_object_lookup(&tip,repo,&target,GIT_OBJECT_COMMIT)) goto done;
    opts.checkout_strategy = GIT_CHECKOUT_SAFE | GIT_CHECKOUT_DONT_OVERWRITE_IGNORED;
    opts.disable_filters = 1;
    if (git_transaction_set_target(tx,a->checkout,&target,NULL,forward ? "pull: fast-forward" : "pull: rebase")) goto done;
    rc = -6;
    if (!git_checkout_tree(repo,tip,&opts) && !git_transaction_commit(tx)) { a->integrated = target; rc = 0; }
done:
    git_object_free(tip);
    git_reference_free(head);
    git_status_list_free(status);
    git_transaction_free(tx);
    return rc;
}

int32_t ocfetch_action_apply(const char *id,const char *name,const char *value) {
    NetAction *a = &pending;
    git_repository *repo = NULL;
    git_transaction *tx = NULL;
    char expected[41] = {0};
    if (!a->ready || strcmp(id,a->id)) return -6;
    if (a->kind != REMOVE) git_oid_fmt(expected,&a->tracking.after);
    if (strcmp(value,expected)) return -6;
    if (a->kind == PULL && !strcmp(name,"cleanup")) { a->ready = 0; return 0; }
    if (git_libgit2_init() < 0) return -6;
    int rc = -6;
    if (!open_repo(&repo,a->root)) {
        if (a->kind == PULL && !strcmp(name,"rebase")) rc = advance_checkout(repo,a);
        else if (!strcmp(name,a->tracking.name) && !git_transaction_new(&tx,repo) &&
            !stage_change(repo,tx,&a->tracking) && !git_transaction_commit(tx)) rc = 0;
    }
    if (a->kind != PULL) a->ready = 0;
    git_transaction_free(tx);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return rc;
}
