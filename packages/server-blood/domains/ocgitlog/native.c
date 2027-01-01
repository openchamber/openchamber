#include <git2.h>
#ifdef _WIN32
#include <winfs.h>
#else
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#endif

// Each request owns a repository and its cursors. No pointers into libgit2
// survive advancing the corresponding cursor. Blood copies every field.
typedef struct {
    git_repository *repo;
    git_revwalk *walk;
    git_reference_iterator *refs;
    git_reference *ref, *head;
    DIR *worktrees;
    git_commit *commit;
    git_diff *diff;
    git_patch *patch;
    git_buf text;
    git_blob *blob;
    char oid[GIT_OID_HEXSZ + 1], date[64], head_id[GIT_OID_HEXSZ + 1];
    char *head_name;
    size_t added, removed;
    git_time_t ref_time;
} Reader;

// Blood rejects a NULL extern pointer before control returns to the caller.
static Reader unavailable;
int oclog_valid(Reader *r) { return r != &unavailable; }

static void reset_diff(Reader *r) {
    git_patch_free(r->patch);
    git_diff_free(r->diff);
    r->patch = NULL;
    r->diff = NULL;
}

void oclog_close(Reader *r) {
    if (!r || r == &unavailable) return;
    reset_diff(r);
    git_blob_free(r->blob);
    git_buf_dispose(&r->text);
    git_commit_free(r->commit);
    free(r->head_name);
    git_reference_free(r->head);
    git_reference_free(r->ref);
    if (r->worktrees) closedir(r->worktrees);
    git_reference_iterator_free(r->refs);
    git_revwalk_free(r->walk);
    git_repository_free(r->repo);
    free(r);
    git_libgit2_shutdown();
}

Reader *oclog_open(const char *root, int topo) {
    if (!(git_libgit2_features() & GIT_FEATURE_THREADS)) return &unavailable;
    Reader *r = calloc(1, sizeof(*r));
    if (!r) return &unavailable;
    if (git_libgit2_init() < 0) { free(r); return &unavailable; }
    if (git_repository_open_ext(&r->repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) ||
        git_revwalk_new(&r->walk, r->repo) ||
        // The default walk inserts parents by date as it goes. GIT_SORT_TIME
        // reorders even a linear chain when several timestamps are equal.
        git_revwalk_sorting(r->walk, topo ? GIT_SORT_TOPOLOGICAL : GIT_SORT_NONE) ||
        git_reference_iterator_new(&r->refs, r->repo)) goto error;
    int status = git_repository_head(&r->head, r->repo);
    if (status == GIT_EUNBORNBRANCH) {
        git_reference *sym = NULL;
        if (!git_reference_lookup(&sym, r->repo, "HEAD")) {
            const char *target = git_reference_symbolic_target(sym);
            if (target) r->head_name = strdup(target);
            git_reference_free(sym);
        }
    } else if (status) goto error;
    return r;
error:
    oclog_close(r);
    return &unavailable;
}

static void set_oid(Reader *r, const git_oid *id) {
    git_oid_tostr(r->oid, sizeof(r->oid), id);
}

int oclog_ref(Reader *r) {
    for (;;) {
        git_reference_free(r->ref);
        r->ref = NULL;
        int rc = git_reference_next(&r->ref, r->refs);
        if (rc == GIT_ITEROVER) return 0;
        if (rc) return -1;
        git_object *object = NULL;
        rc = git_reference_peel(&object, r->ref, GIT_OBJECT_COMMIT);
        if (rc == GIT_EPEEL || rc == GIT_EINVALIDSPEC || rc == GIT_ENOTFOUND) continue;
        if (rc) return -1;
        set_oid(r, git_object_id(object));
        r->ref_time = git_commit_time((git_commit *)object);
        git_object_free(object);
        return 1;
    }
}

int64_t oclog_ref_time(Reader *r) { return r->ref_time; }

// Read detached tips from shared metadata only. Opening a sibling checkout
// could touch an unauthorized or offline worktree. Symbolic heads already
// entered the walk through their branches.
static int detached_tip(Reader *r, int directory) {
    int fd = openat(directory, "HEAD", O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (fd < 0) return errno == ENOENT ? 0 : -1;
    char line[GIT_OID_HEXSZ + 3];
    ssize_t n;
    do { n = read(fd, line, sizeof(line)); } while (n < 0 && errno == EINTR);
    close(fd);
    if (n < 0) return -1;
    if (n && line[n - 1] == '\n') n--;
    if (n && line[n - 1] == '\r') n--;
    git_oid id;
    if (n != GIT_OID_HEXSZ || git_oid_fromstrn(&id, line, n)) return 0;
    git_commit *head = NULL;
    if (git_commit_lookup(&head, r->repo, &id)) return -1;
    set_oid(r, &id);
    r->ref_time = git_commit_time(head);
    git_commit_free(head);
    return 1;
}

int oclog_next_head(Reader *r, int first) {
    const int flags = O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW;
    if (first) {
        int common = open(git_repository_commondir(r->repo), flags);
        if (common < 0) return -1;
        int rc = detached_tip(r, common);
        int entries = openat(common, "worktrees", flags);
        int error = errno;
        close(common);
        if (entries < 0) return error == ENOENT ? rc : -1;
        r->worktrees = fdopendir(entries);
        if (!r->worktrees) { close(entries); return -1; }
        if (rc) return rc;
    }
    if (!r->worktrees) return 0;
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(r->worktrees);
        if (!entry) return errno ? -1 : 0;
        if (!strcmp(entry->d_name, ".") || !strcmp(entry->d_name, "..")) continue;
        int dir = openat(dirfd(r->worktrees), entry->d_name, flags);
        if (dir < 0) {
            if (errno == ENOENT || errno == ENOTDIR || errno == ELOOP) continue;
            return -1;
        }
        int rc = detached_tip(r, dir);
        close(dir);
        if (rc) return rc;
    }
}

int oclog_push(Reader *r, const char *revision, int hide) {
    git_object *object = NULL, *commit = NULL;
    int rc = git_revparse_single(&object, r->repo, revision);
    if (!rc) rc = git_object_peel(&commit, object, GIT_OBJECT_COMMIT);
    git_object_free(object);
    if (rc) return rc == GIT_ENOTFOUND || rc == GIT_EINVALIDSPEC ||
        rc == GIT_EAMBIGUOUS || rc == GIT_EPEEL || rc == GIT_EUNBORNBRANCH ? 0 : -1;
    const git_oid *oid = git_object_id(commit);
    rc = hide ? git_revwalk_hide(r->walk, oid) : git_revwalk_push(r->walk, oid);
    git_object_free(commit);
    return rc ? -1 : 1;
}

int oclog_next(Reader *r, int iso) {
    git_oid id;
    int rc = git_revwalk_next(&id, r->walk);
    if (rc == GIT_ITEROVER) return 0;
    if (rc) return -1;
    git_commit_free(r->commit);
    r->commit = NULL;
    if (git_commit_lookup(&r->commit, r->repo, &id)) return -1;
    set_oid(r, &id);
    const git_time when = git_commit_author(r->commit)->when;
    if (when.offset < -1440 || when.offset > 1440 ||
        when.time < -62135596800LL || when.time > 253402300799LL) return -1;
    time_t local = when.time + when.offset * 60;
    struct tm tm;
    if (!gmtime_r(&local, &tm)) return -1;
    // All branches are read with --date=iso, one branch with %aI.
    size_t len = strftime(r->date, sizeof(r->date), iso ? "%Y-%m-%d %H:%M:%S " : "%Y-%m-%dT%H:%M:%S", &tm);
    if (!len) return -1;
    snprintf(r->date + len, sizeof(r->date) - len, iso ? "%c%02d%02d" : "%c%02d:%02d",
        when.offset < 0 ? '-' : '+', abs(when.offset) / 60, abs(when.offset) % 60);
    return 1;
}

int oclog_parent(Reader *r, uint64_t index) {
    if (index >= git_commit_parentcount(r->commit)) return 0;
    set_oid(r, git_commit_parent_id(r->commit, (unsigned)index));
    return 1;
}

static int tree(Reader *r, int parent, git_tree **result) {
    if (!parent) return git_commit_tree(result, r->commit);
    if (!git_commit_parentcount(r->commit)) return 0;
    git_commit *base = NULL;
    int rc = git_commit_parent(&base, r->commit, 0);
    if (!rc) rc = git_commit_tree(result, base);
    git_commit_free(base);
    return rc;
}

int64_t oclog_diff(Reader *r, const char *path, const char *old, uint64_t context) {
    git_tree *before = NULL, *after = NULL;
    git_diff_options opts = GIT_DIFF_OPTIONS_INIT;
    git_diff_find_options find = GIT_DIFF_FIND_OPTIONS_INIT;
    reset_diff(r);
    char *paths[2] = {(char *)path, (char *)old};
    opts.flags |= GIT_DIFF_DISABLE_PATHSPEC_MATCH | GIT_DIFF_INCLUDE_TYPECHANGE;
    opts.context_lines = context > UINT32_MAX ? UINT32_MAX : (uint32_t)context;
    opts.pathspec.strings = paths;
    opts.pathspec.count = !*path ? 0 : *old ? 2 : 1;
    find.flags = GIT_DIFF_FIND_RENAMES;
    int rc = tree(r, 1, &before) || tree(r, 0, &after) ||
        git_diff_tree_to_tree(&r->diff, r->repo, before, after, &opts) ||
        git_diff_find_similar(r->diff, &find);
    git_tree_free(before);
    git_tree_free(after);
    if (rc) return -1;
    return (int64_t)git_diff_num_deltas(r->diff);
}

int oclog_delta(Reader *r, uint64_t index) {
    git_patch_free(r->patch);
    r->patch = NULL;
    if (git_patch_from_diff(&r->patch, r->diff, index) || !r->patch ||
        git_patch_line_stats(NULL, &r->added, &r->removed, r->patch)) return -1;
    return !!(git_patch_get_delta(r->patch)->flags & GIT_DIFF_FLAG_BINARY);
}

uint64_t oclog_lines(Reader *r, int added) { return added ? r->added : r->removed; }

int oclog_patch(Reader *r) {
    return git_diff_to_buf(&r->text, r->diff, GIT_DIFF_FORMAT_PATCH);
}

int oclog_blob(Reader *r, const char *path, int parent) {
    git_tree *root = NULL;
    git_tree_entry *entry = NULL;
    git_blob_free(r->blob);
    r->blob = NULL;
    int rc = tree(r, parent, &root);
    if (!rc) rc = root ? git_tree_entry_bypath(&entry, root, path) : GIT_ENOTFOUND;
    if (!rc) rc = git_blob_lookup(&r->blob, r->repo, git_tree_entry_id(entry));
    git_tree_entry_free(entry);
    git_tree_free(root);
    return rc == GIT_ENOTFOUND ? 0 : rc ? -1 : 1;
}

static int worktree_entry(Reader *r, const char *path, int any) {
    const char *root = git_repository_workdir(r->repo);
    if (!root) return 0;
    size_t size = strlen(root) + strlen(path) + 1;
    char *absolute = malloc(size);
    if (!absolute) return -1;
    snprintf(absolute, size, "%s%s", root, path);
    struct stat s;
    int found = !lstat(absolute, &s) && (any || S_ISLNK(s.st_mode) || S_ISREG(s.st_mode));
    free(absolute);
    return found;
}

int oclog_present(Reader *r, const char *path, int worktree_only) {
    if (worktree_only) return worktree_entry(r, path, 1);
    git_index *index = NULL;
    if (git_repository_index(&index, r->repo)) return -1;
    int found = git_index_get_bypath(index, path, 0) != NULL;
    git_index_free(index);
    if (found) return 1;
    if (r->head) {
        git_tree *head = NULL;
        git_tree_entry *entry = NULL;
        if (git_reference_peel((git_object **)&head, r->head, GIT_OBJECT_TREE)) return -1;
        int rc = git_tree_entry_bypath(&entry, head, path);
        git_tree_entry_free(entry);
        git_tree_free(head);
        if (!rc) return 1;
        if (rc != GIT_ENOTFOUND) return -1;
    }
    return worktree_entry(r, path, 0);
}

// A zero-length slice requests the exact allocation size.
uint64_t oclog_read(Reader *r, int field, void *dest, size_t capacity) {
    const char *s = NULL;
    char status[2] = {0};
    size_t len;
    switch (field) {
    case 0: s = r->oid; break;
    case 1: s = r->head ? git_reference_name(r->head) : NULL; break;
    case 2: s = git_reference_name(r->ref); break;
    case 3: s = git_commit_author(r->commit)->name; break;
    case 4: s = git_commit_author(r->commit)->email; break;
    case 5: s = r->date; break;
    case 6: s = git_commit_summary(r->commit); break;
    case 7: s = git_commit_message_raw(r->commit); break;
    case 8: s = git_patch_get_delta(r->patch)->new_file.path; break;
    case 9: s = git_patch_get_delta(r->patch)->old_file.path; break;
    case 10:
        status[0] = git_diff_status_char(git_patch_get_delta(r->patch)->status);
        s = status;
        break;
    case 11: s = r->text.ptr; len = r->text.size; goto copy;
    case 12: s = git_blob_rawcontent(r->blob); len = git_blob_rawsize(r->blob); goto copy;
    case 13:
        if (r->head) {
            s = git_oid_tostr(r->head_id, sizeof(r->head_id), git_reference_target(r->head));
        }
        break;
    case 14: s = r->head_name; break;
    default: return 0;
    }
    len = s ? strlen(s) : 0;
copy:
    if (len && capacity >= len) memcpy(dest, s, len);
    return len;
}
