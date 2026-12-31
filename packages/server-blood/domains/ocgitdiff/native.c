#define _GNU_SOURCE
#include <git2.h>
#ifdef _WIN32
#include <winfs.h>
// NTFS finds .GIT too.
#define GIT_DIR_NAME(part) (!_stricmp(part, ".git"))
#else
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#define GIT_DIR_NAME(part) (!strcmp(part, ".git"))
#endif

// Each request holds one snapshot of HEAD and the index, and one output slot.
typedef struct {
    git_repository *repo;
    git_tree *tree;
    git_index *index;
    git_blob *blob;
    char *bytes;
    const void *data;
    size_t size;
    int root;
} Reader;

enum { MISSING = -2, TOO_BIG = -3, BUDGET = -4, CHANGED = -5,
       FILE_LIMIT = 50 * 1024 * 1024, NO_INDEX_LIMIT = 20 * 1024 * 1024 };

// Blood rejects a NULL extern pointer before control returns to the caller.
// Only the address is used. It never owns a libgit2 reference or output slot.
static Reader unavailable;
int ocgd_valid(Reader *r) { return r != &unavailable; }

static void reset(Reader *r) {
    git_blob_free(r->blob);
    r->blob = NULL;
    free(r->bytes);
    r->bytes = NULL;
    r->data = NULL;
    r->size = 0;
}

void ocgd_close(Reader *r) {
    if (r == &unavailable) return;
    reset(r);
    git_tree_free(r->tree);
    git_index_free(r->index);
    git_repository_free(r->repo);
    if (r->root >= 0) close(r->root);
    free(r);
    git_libgit2_shutdown();
}

Reader *ocgd_open(const char *root) {
    Reader *r = calloc(1, sizeof *r);
    if (!r) return &unavailable;
    if (git_libgit2_init() < 0) { free(r); return &unavailable; }
    r->root = -1;
    if (!(git_libgit2_features() & GIT_FEATURE_THREADS)) goto fail;
    r->root = open(root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (r->root < 0 || git_repository_open_ext(&r->repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL)) goto fail;
    const char *wd = git_repository_workdir(r->repo);
    size_t n = strlen(root);
    if (!wd || strncmp(wd, root, n) || strcmp(wd + n, "/")) goto fail;
    if (git_repository_index(&r->index, r->repo)) goto fail;
    if (git_repository_head_unborn(r->repo) != 1 &&
        git_revparse_single((git_object **)&r->tree, r->repo, "HEAD^{tree}")) goto fail;
    return r;
fail:
    ocgd_close(r);
    return &unavailable;
}

int ocgd_copy(Reader *r, void *out, size_t size) {
    if (!r->data || size != r->size) return -1;
    memcpy(out, r->data, size);
    reset(r);
    return 0;
}

// The final component may be a symlink. No parent may be one.
static int parent(Reader *r, const char *path, const char **name) {
    int fd = fcntl(r->root, F_DUPFD_CLOEXEC, 0);
    while (fd >= 0) {
        const char *end = strchr(path, '/');
        size_t n = end ? (size_t)(end - path) : strlen(path);
        char part[NAME_MAX + 1];
        if (!n || n > NAME_MAX) { close(fd); errno = EINVAL; return -1; }
        memcpy(part, path, n);
        part[n] = 0;
        if (!strcmp(part, ".") || !strcmp(part, "..") || GIT_DIR_NAME(part)) {
            close(fd); errno = EINVAL; return -1;
        }
        if (!end) { *name = path; return fd; }
        int next = openat(fd, part, O_DIRECTORY | O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
        int saved = errno;
        close(fd);
        errno = saved;
        fd = next;
        path = end + 1;
    }
    return -1;
}

static int metadata(Reader *r, const char *path, struct stat *st) {
    const char *name;
    int fd = parent(r, path, &name);
    if (fd < 0) return errno == ENOENT ? 0 : -1;
    int err = fstatat(fd, name, st, AT_SYMLINK_NOFOLLOW);
    int result = !err ? 1 : errno == ENOENT ? 0 : -1;
    if (result == 1 && S_ISDIR(st->st_mode)) {
        int child = openat(fd, name, O_DIRECTORY | O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
        if (child < 0) result = -1;
        else {
            struct stat dot;
            if (!fstatat(child, ".git", &dot, AT_SYMLINK_NOFOLLOW)) result = 2;
            close(child);
        }
    }
    close(fd);
    return result;
}

// Returns the Git mode or zero for an absent entry.
static int mode(Reader *r, const char *path, int index, git_oid *id) {
    if (index) {
        const git_index_entry *entry = git_index_get_bypath(r->index, path, index - 1);
        if (!entry) return 0;
        git_oid_cpy(id, &entry->id);
        return entry->mode;
    }
    if (!r->tree) return 0;
    git_tree_entry *entry = NULL;
    int rc = git_tree_entry_bypath(&entry, r->tree, path);
    if (rc) return rc == GIT_ENOTFOUND ? 0 : -1;
    git_oid_cpy(id, git_tree_entry_id(entry));
    int result = git_tree_entry_filemode(entry);
    git_tree_entry_free(entry);
    return result;
}

// 0 missing, 1 nested, 2 directory, 3 ordinary, 4 gitlink, 5/6 tracked/untracked link.
int ocgd_probe(Reader *r, const char *path) {
    struct stat st = {0};
    int disk = metadata(r, path, &st);
    if (disk < 0) return -1;
    git_oid id;
    int head = mode(r, path, 0, &id), index = mode(r, path, 1, &id);
    if (head < 0) return -1;
    int tracked = index;
    for (int i = 2; !tracked && i <= 4; i++) tracked = mode(r, path, i, &id);
    if (head == GIT_FILEMODE_COMMIT || tracked == GIT_FILEMODE_COMMIT) return 4;
    if (S_ISLNK(st.st_mode)) return tracked ? 5 : 6;
    if (S_ISREG(st.st_mode) || tracked || (head && head != GIT_FILEMODE_TREE)) return 3;
    if (S_ISDIR(st.st_mode)) return disk == 2 ? 1 : 2;
    return 0;
}

static int64_t worktree(Reader *r, const char *path) {
    const char *name;
    int dir = parent(r, path, &name);
    if (dir < 0) return errno == ENOENT ? MISSING : -1;
    struct stat st;
    int64_t rc = -1;
    if (fstatat(dir, name, &st, AT_SYMLINK_NOFOLLOW)) {
        if (errno == ENOENT) rc = MISSING;
    } else if (S_ISLNK(st.st_mode)) {
        r->bytes = malloc(PATH_MAX);
        if (r->bytes) {
            rc = readlinkat(dir, name, r->bytes, PATH_MAX);
            if (rc == PATH_MAX) rc = TOO_BIG;
        }
    } else if (S_ISREG(st.st_mode)) {
        int fd = openat(dir, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK);
        if (fd >= 0) {
            struct stat opened;
            if (!fstat(fd, &opened) && S_ISREG(opened.st_mode)) {
                if (opened.st_size < 0 || opened.st_size > FILE_LIMIT) rc = BUDGET;
                else if (st.st_size != opened.st_size || st.st_ino != opened.st_ino ||
                         st.st_dev != opened.st_dev) rc = CHANGED;
                else if ((r->bytes = malloc((size_t)opened.st_size + 1))) {
                    rc = 0;
                    while (rc <= opened.st_size) {
                        size_t left = (size_t)(opened.st_size - rc) + 1;
                        ssize_t n = read(fd, r->bytes + rc, left > 65536 ? 65536 : left);
                        if (n < 0 && errno == EINTR) continue;
                        if (n < 0) { rc = -1; break; }
                        if (!n) break;
                        rc += n;
                    }
                    if (fstat(fd, &st)) rc = CHANGED;
                    else if (rc > FILE_LIMIT || st.st_size > FILE_LIMIT) rc = BUDGET;
                    else if (st.st_size != opened.st_size || (rc >= 0 && rc != opened.st_size)) rc = CHANGED;
                }
            }
            close(fd);
        }
    } else rc = MISSING;
    close(dir);
    if (rc >= 0) { r->size = rc; r->data = r->bytes; }
    return rc;
}

// Query the object header before expanding a possibly compressed blob.
static int blob_limit(Reader *r, const git_oid *id) {
    git_odb *odb = NULL;
    git_object_t type;
    size_t size;
    if (git_repository_odb(&odb, r->repo)) return -1;
    int rc = git_odb_read_header(&size, &type, odb, id);
    git_odb_free(odb);
    if (rc || type != GIT_OBJECT_BLOB) return -1;
    return size > FILE_LIMIT ? BUDGET : 0;
}

int64_t ocgd_side(Reader *r, const char *path, int source) {
    reset(r);
    if (source == 2) return worktree(r, path);
    git_oid id;
    int m = mode(r, path, source, &id);
    if (!m || m == GIT_FILEMODE_TREE) return MISSING;
    if (m < 0) return -1;
    int limit = blob_limit(r, &id);
    if (limit) return limit;
    if (git_blob_lookup(&r->blob, r->repo, &id)) return -1;
    if (git_blob_rawsize(r->blob) > FILE_LIMIT) return BUDGET;
    r->data = git_blob_rawcontent(r->blob);
    r->size = git_blob_rawsize(r->blob);
    return r->size;
}

int ocgd_conflict(Reader *r, const char *path) {
    return git_index_get_bypath(r->index, path, 1) ||
        git_index_get_bypath(r->index, path, 2) || git_index_get_bypath(r->index, path, 3);
}

// A placeholder created by git add -N is invisible on the cached side.
// Remove it only from this request's in-memory diff index. A placeholder
// missing on disk still produces a working-tree deletion.
static int hide_intent(Reader *r, const char *path, int staged) {
    const git_index_entry *entry = git_index_get_bypath(r->index, path, 0);
    if (!entry || !(entry->flags_extended & GIT_INDEX_ENTRY_INTENT_TO_ADD)) return 0;
    struct stat st;
    if (!staged && metadata(r, path, &st) == 0) return 0;
    return git_index_remove(r->index, path, 0);
}

// Git scores renames by copied bytes in newline-terminated or 64-byte
// spans. Libgit2's default line metric gives short and long lines equal weight.
typedef struct {
    size_t size;
    size_t counts[107927];
} Spans;

static int spans(void **out, const git_diff_file *file, const char *buf, size_t n, void *payload) {
    (void)file;
    (void)payload;
    Spans *s = calloc(1, sizeof *s);
    if (!s) return -1;
    s->size = n;
    unsigned a = 0, b = 0, len = 0;
    int text = !memchr(buf, 0, n < 8000 ? n : 8000);
    for (size_t i = 0; i < n; i++) {
        unsigned char c = buf[i];
        if (text && c == '\r' && i + 1 < n && buf[i + 1] == '\n') continue;
        unsigned high = a >> 25;
        a = ((a << 7) ^ (b >> 25)) + c;
        b = (b << 7) ^ high;
        if (++len == 64 || c == '\n') {
            s->counts[(a + b * 0x61u) % 107927] += len;
            a = b = len = 0;
        }
    }
    *out = s;
    return 0;
}

static int similarity(int *score, void *left, void *right, void *payload) {
    (void)payload;
    Spans *a = left, *b = right;
    size_t copied = 0, size = a->size > b->size ? a->size : b->size;
    for (int i = 0; i < 107927; i++)
        copied += a->counts[i] < b->counts[i] ? a->counts[i] : b->counts[i];
    *score = size ? (int)(copied * 100 / size) : 100;
    return 0;
}

static void release_spans(void *data, void *payload) {
    (void)payload;
    free(data);
}

// libgit2 reads worktree paths itself during patch and binary detection.
// Check each side first, and verify disk sizes again after materialization.
static int check_input(Reader *r, const char *path, int staged, off_t *disk) {
    int conflict = ocgd_conflict(r, path);
    *disk = -1;
    if (!staged || conflict) {
        struct stat st = {0};
        if (metadata(r, path, &st) < 0) return -1;
        if (S_ISREG(st.st_mode)) {
            if (st.st_size < 0 || st.st_size > FILE_LIMIT) return BUDGET;
            *disk = st.st_size;
        }
    }
    for (int source = staged || conflict ? 0 : 1; source <= 1; source++) {
        git_oid id;
        int m = mode(r, path, source, &id);
        if (m < 0) return -1;
        if (m == GIT_FILEMODE_BLOB || m == GIT_FILEMODE_BLOB_EXECUTABLE || m == GIT_FILEMODE_LINK) {
            int rc = blob_limit(r, &id);
            if (rc) return rc;
        }
    }
    return 0;
}

static int verify_size(Reader *r, const char *path, off_t before) {
    if (before < 0) return 0;
    struct stat after;
    if (metadata(r, path, &after) != 1 || !S_ISREG(after.st_mode)) return CHANGED;
    if (after.st_size > FILE_LIMIT) return BUDGET;
    return after.st_size == before ? 0 : CHANGED;
}

static int changes(git_diff **diff, Reader *r, const char *path, const char *previous, int staged, uint64_t context) {
    git_diff_options opt;
    if (git_diff_options_init(&opt, GIT_DIFF_OPTIONS_VERSION)) return -1;
    char *names[] = { (char *)path, (char *)previous };
    opt.pathspec.strings = names;
    opt.pathspec.count = strcmp(path, previous) ? 2 : 1;
    opt.flags = GIT_DIFF_DISABLE_PATHSPEC_MATCH;
    opt.ignore_submodules = GIT_SUBMODULE_IGNORE_UNTRACKED;
    opt.id_abbrev = 40;
    opt.max_size = FILE_LIMIT;
    opt.context_lines = context > INT_MAX ? INT_MAX : (uint32_t)context;
    if (ocgd_conflict(r, path)) return git_diff_tree_to_workdir(diff, r->repo, r->tree, &opt);
    if (hide_intent(r, path, staged) ||
        (opt.pathspec.count == 2 && hide_intent(r, previous, staged))) return -1;
    if (!staged) {
        opt.flags |= GIT_DIFF_INCLUDE_UNTRACKED | GIT_DIFF_SHOW_UNTRACKED_CONTENT |
            GIT_DIFF_RECURSE_UNTRACKED_DIRS;
        return git_diff_index_to_workdir(diff, r->repo, r->index, &opt);
    }
    int err = git_diff_tree_to_index(diff, r->repo, r->tree, r->index, &opt);
    if (!err && opt.pathspec.count == 2) {
        git_diff_find_options find;
        if (git_diff_find_options_init(&find, GIT_DIFF_FIND_OPTIONS_VERSION)) return -1;
        find.flags = GIT_DIFF_FIND_RENAMES;
        git_diff_similarity_metric metric = {
            .buffer_signature = spans, .free_signature = release_spans, .similarity = similarity
        };
        find.metric = &metric;
        err = git_diff_find_similar(*diff, &find);
    }
    return err;
}

typedef struct {
    char *data;
    size_t used, capacity, limit;
    int error;
} PatchBuffer;

// git_diff_to_buf cannot stop at a byte boundary. Keep only the formatted
// bytes that could still fit in this response, even for a single long line.
static int patch_line(const git_diff_delta *delta, const git_diff_hunk *hunk,
                      const git_diff_line *line, void *payload) {
    (void)delta;
    (void)hunk;
    PatchBuffer *buf = payload;
    size_t prefix = line->origin == GIT_DIFF_LINE_CONTEXT || line->origin == GIT_DIFF_LINE_ADDITION ||
                    line->origin == GIT_DIFF_LINE_DELETION;
    size_t left = buf->limit - buf->used;
    if (prefix > left || line->content_len > left - prefix) {
        buf->error = BUDGET;
        return -1;
    }
    size_t need = buf->used + prefix + line->content_len;
    if (need > buf->capacity) {
        size_t next = buf->capacity ? buf->capacity * 2 : 4096;
        if (next < need) next = need;
        if (next > buf->limit) next = buf->limit;
        char *data = realloc(buf->data, next);
        if (!data) return -1;
        buf->data = data;
        buf->capacity = next;
    }
    if (prefix) buf->data[buf->used++] = line->origin;
    if (line->content_len) memcpy(buf->data + buf->used, line->content, line->content_len);
    buf->used = need;
    return 0;
}

int64_t ocgd_patch(Reader *r, const char *path, const char *previous, int staged, uint64_t context, uint64_t available) {
    reset(r);
    off_t disk, prior = -1;
    int rc = check_input(r, path, staged, &disk);
    if (!rc && strcmp(path, previous)) rc = check_input(r, previous, staged, &prior);
    if (rc) return rc;
    git_diff *diff = NULL;
    rc = changes(&diff, r, path, previous, staged, context);
    int untracked = !staged && !git_index_get_bypath(r->index, path, 0) && !ocgd_conflict(r, path);
    PatchBuffer buf = { .limit = untracked && available > NO_INDEX_LIMIT ? NO_INDEX_LIMIT : available };
    if (!rc) rc = git_diff_print(diff, GIT_DIFF_FORMAT_PATCH, patch_line, &buf);
    git_diff_free(diff);
    r->bytes = buf.data;
    int changed = verify_size(r, path, disk);
    if (!changed) changed = verify_size(r, previous, prior);
    if (changed) return changed;
    if (buf.error) return untracked && available > NO_INDEX_LIMIT ? TOO_BIG : BUDGET;
    if (rc) return -1;
    if (untracked && !buf.used) {
        // Explicit requests for ignored files still get a no-index diff.
        int64_t len = worktree(r, path);
        if (len < 0 && len != MISSING) return len;
        if (len >= 0) {
            git_patch *patch = NULL;
            git_diff_options opt;
            if (git_diff_options_init(&opt, GIT_DIFF_OPTIONS_VERSION)) return -1;
            opt.id_abbrev = 40;
            opt.context_lines = context > INT_MAX ? INT_MAX : (uint32_t)context;
            rc = git_patch_from_buffers(&patch, NULL, 0, path, r->bytes, len, path, &opt);
            if (!rc && patch) rc = git_patch_print(patch, patch_line, &buf);
            git_patch_free(patch);
            free(r->bytes);
            r->bytes = buf.data;
            if (buf.error) return available > NO_INDEX_LIMIT ? TOO_BIG : BUDGET;
            if (rc) return -1;
        } else if (disk >= 0) return CHANGED;
    }
    r->data = r->bytes;
    r->size = buf.used;
    return r->size;
}

int ocgd_binary(Reader *r, const char *path, int staged) {
    off_t disk;
    int limit = check_input(r, path, staged, &disk);
    if (limit) return limit;
    const char *name;
    int dir = parent(r, path, &name);
    if (dir >= 0) {
        int fd = openat(dir, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK);
        close(dir);
        if (fd >= 0) {
            char sample[8192];
            struct stat st;
            ssize_t n = !fstat(fd, &st) && S_ISREG(st.st_mode) ? read(fd, sample, sizeof sample) : 0;
            close(fd);
            if (n > 0 && memchr(sample, 0, n)) {
                limit = verify_size(r, path, disk);
                return limit ? limit : 1;
            }
        }
    }
    git_diff *diff = NULL;
    int rc = changes(&diff, r, path, path, staged, 0);
    if (!rc && git_diff_num_deltas(diff)) {
        git_patch *patch = NULL;
        rc = git_patch_from_diff(&patch, diff, 0);
        if (!rc) rc = !!(git_diff_get_delta(diff, 0)->flags & GIT_DIFF_FLAG_BINARY);
        git_patch_free(patch);
    }
    git_diff_free(diff);
    limit = verify_size(r, path, disk);
    return limit ? limit : (rc < 0 ? -1 : rc);
}

static void oid_text(char *dst, const git_oid *id, int present) {
    if (!present) { strcpy(dst, "null"); return; }
    dst[0] = '"';
    git_oid_tostr(dst + 1, 41, id);
    strcpy(dst + 41, "\"");
}

int64_t ocgd_submodule(Reader *r, const char *path) {
    reset(r);
    char head[43], index[43], work[43];
    git_oid id;
    int unmerged = ocgd_conflict(r, path);
    oid_text(head, &id, mode(r, path, 0, &id) == GIT_FILEMODE_COMMIT);
    oid_text(index, &id, !unmerged && mode(r, path, 1, &id) == GIT_FILEMODE_COMMIT);
    int initialized = 0, tracked = 0, untracked = 0;
    struct stat st = {0};
    if (metadata(r, path, &st) == 2) {
        git_repository *sub = NULL;
        git_status_list *list = NULL;
        char dir[PATH_MAX];
        if (snprintf(dir, sizeof dir, "%s%s", git_repository_workdir(r->repo), path) >= (int)sizeof dir ||
            git_repository_open_ext(&sub, dir, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL)) return -1;
        initialized = !git_reference_name_to_id(&id, sub, "HEAD");
        int rc = git_status_list_new(&list, sub, NULL);
        if (!rc) {
            for (size_t i = 0; i < git_status_list_entrycount(list); i++) {
                unsigned status = git_status_byindex(list, i)->status;
                if (status & GIT_STATUS_WT_NEW) untracked = 1;
                if (status & ~(GIT_STATUS_WT_NEW | GIT_STATUS_IGNORED)) tracked = 1;
            }
        }
        git_status_list_free(list);
        git_repository_free(sub);
        if (rc) return -1;
    }
    oid_text(work, &id, initialized);
    int n = asprintf(&r->bytes, "{\"headCommit\":%s,\"indexCommit\":%s,\"worktreeCommit\":%s,"
        "\"hasTrackedChanges\":%s,\"hasUntrackedFiles\":%s,\"hasConflict\":%s}",
        head, index, work, tracked ? "true" : "false", untracked ? "true" : "false", unmerged ? "true" : "false");
    if (n < 0) { r->bytes = NULL; return -1; }
    r->data = r->bytes;
    r->size = n;
    return n;
}
