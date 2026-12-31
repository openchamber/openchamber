#define _GNU_SOURCE
#include <git2.h>
#if __has_include(<git2/sys/errors.h>)
#include <git2/sys/errors.h>
#endif
#include <git2/sys/mempack.h>
#include <git2/sys/odb_backend.h>
#ifdef _WIN32
#include <winfs.h>
// Text is only streamed into memory here.
#define FILE ocwf_stream
#define open_memstream(out, size) ocwf_memory(out, size)
#define fprintf(stream, ...) ocwf_print(stream, __VA_ARGS__)
#define fclose(stream) ocwf_finish(stream)
#define strcasecmp(a, b) _stricmp(a, b)
#define mode_t uint32_t
// Whole seconds. CTIME below has the full precision and moves with every write.
#define MTIME(s) ((struct timespec){ .tv_sec = (s).st_mtime })
#define CTIME(s) (s).st_ctim
// NTFS finds .GIT too.
#define GIT_DIR_NAME(part) (!_stricmp(part, ".git"))
#define GIT_DIR_INSIDE(path) (!_strnicmp(path, ".git/", 5))
static char *strndup(const char *text, size_t size) {
    char *copy = malloc(size + 1);
    if (copy) { memcpy(copy, text, size); copy[size] = 0; }
    return copy;
}
#else
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <unistd.h>
#define GIT_DIR_NAME(part) (!strcmp(part, ".git"))
#define GIT_DIR_INSIDE(path) (!strncmp(path, ".git/", 5))

#ifdef __APPLE__
#define MTIME(s) (s).st_mtimespec
#define CTIME(s) (s).st_ctimespec
#else
#define MTIME(s) (s).st_mtim
#define CTIME(s) (s).st_ctim
#endif
#endif

// Each request owns one reader. The index is a private copy in memory and is
// never written. Working-tree blobs go to an in-memory object backend that
// dies with the repository handle, so a comparison leaves no trace on disk.
typedef struct {
    git_repository *repo;
    git_tree *before, *after;
    git_index *index;
    git_odb_backend *memory;
    git_diff *diff;
    git_blob *blob;
    char *bytes, *branch;
    const void *data;
    size_t size;
    uint64_t held;
    git_oid commits[2];
    // Checked-out submodules with uncommitted changes to tracked files, by path.
    char **dirty;
    size_t dirties;
    int root, filemode, lfs;
#ifdef _WIN32
    int links;
#endif
} Reader;

enum { READ = -1, MISSING = -2, BUDGET = -4, CHANGED = -5, LINK = -6, OUTSIDE = -7,
       FILE_LIMIT = 50 * 1024 * 1024, HELD_LIMIT = 160 * 1024 * 1024, RENAME_LIMIT = 1000 };

// Blood rejects a NULL extern pointer before control returns to the caller.
static Reader unavailable;
int ocrange_valid(Reader *r) { return r != &unavailable; }

static void reset(Reader *r) {
    git_blob_free(r->blob);
    r->blob = NULL;
    free(r->bytes);
    r->bytes = NULL;
    r->data = NULL;
    r->size = 0;
}

void ocrange_close(Reader *r) {
    if (r == &unavailable) return;
    reset(r);
    free(r->branch);
    for (size_t i = 0; i < r->dirties; i++) free(r->dirty[i]);
    free(r->dirty);
    git_diff_free(r->diff);
    git_tree_free(r->before);
    git_tree_free(r->after);
    git_index_free(r->index);
    git_repository_free(r->repo);
    if (r->root >= 0) close(r->root);
    free(r);
    git_libgit2_shutdown();
}

Reader *ocrange_open(const char *root) {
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
    return r;
fail:
    ocrange_close(r);
    return &unavailable;
}

int ocrange_copy(Reader *r, void *out, size_t size) {
    if (!r->data || size != r->size) return -1;
    memcpy(out, r->data, size);
    reset(r);
    return 0;
}

static int64_t emit(Reader *r, const char *text) {
    reset(r);
    r->bytes = strdup(text);
    if (!r->bytes) return READ;
    r->data = r->bytes;
    r->size = strlen(text);
    return (int64_t)r->size;
}

static int64_t emit_oid(Reader *r, const git_oid *id) {
    char hex[GIT_OID_HEXSZ + 1];
    return emit(r, git_oid_tostr(hex, sizeof hex, id));
}

// Take ownership of a finished memory stream.
static int64_t emit_stream(Reader *r, FILE *out, char **text, size_t *size, int failed) {
    if (fclose(out)) failed = 1;
    if (failed) { free(*text); return READ; }
    reset(r);
    r->bytes = *text;
    r->data = r->bytes;
    r->size = *size;
    return (int64_t)r->size;
}

static int absent(int rc) {
    return rc == GIT_ENOTFOUND || rc == GIT_EINVALIDSPEC || rc == GIT_EAMBIGUOUS ||
        rc == GIT_EPEEL || rc == GIT_EUNBORNBRANCH;
}

static int commit(Reader *r, const char *name, git_commit **result) {
    git_object *object = NULL;
    int rc = git_revparse_single(&object, r->repo, name);
    if (!rc) rc = git_object_peel((git_object **)result, object, GIT_OBJECT_COMMIT);
    git_object_free(object);
    return rc ? (absent(rc) ? MISSING : READ) : 0;
}

// Slot 0 is the base and slot 1 the head of the next range. Slot 2 only reads.
int64_t ocrange_commit(Reader *r, const char *name, int slot) {
    git_commit *found = NULL;
    int rc = commit(r, name, &found);
    if (rc) return rc;
    git_oid id;
    git_oid_cpy(&id, git_commit_id(found));
    git_commit_free(found);
    if (slot < 2) git_oid_cpy(&r->commits[slot], &id);
    return emit_oid(r, &id);
}

int64_t ocrange_symbolic(Reader *r, const char *name) {
    git_reference *ref = NULL;
    int rc = git_reference_dwim(&ref, r->repo, name);
    if (rc) return absent(rc) ? MISSING : READ;
    int64_t size = emit(r, git_reference_name(ref));
    git_reference_free(ref);
    return size;
}

int64_t ocrange_upstream(Reader *r, const char *name) {
    git_buf buf = GIT_BUF_INIT;
    int rc = git_branch_upstream_name(&buf, r->repo, name);
    int64_t size = rc ? (absent(rc) ? MISSING : READ) : emit(r, buf.ptr);
    git_buf_dispose(&buf);
    return size;
}

int64_t ocrange_config(Reader *r, const char *key) {
    git_config *config = NULL;
    git_buf buf = GIT_BUF_INIT;
    if (git_repository_config_snapshot(&config, r->repo)) return READ;
    int rc = git_config_get_string_buf(&buf, config, key);
    int64_t size = rc ? (absent(rc) ? MISSING : READ) : emit(r, buf.ptr);
    git_buf_dispose(&buf);
    git_config_free(config);
    return size;
}

int64_t ocrange_remotes(Reader *r) {
    git_strarray names = {0};
    char *text = NULL;
    size_t size = 0;
    if (git_remote_list(&names, r->repo)) return READ;
    FILE *out = open_memstream(&text, &size);
    if (!out) { git_strarray_dispose(&names); return READ; }
    for (size_t i = 0; i < names.count; i++) fprintf(out, "%s\n", names.strings[i]);
    git_strarray_dispose(&names);
    return emit_stream(r, out, &text, &size, 0);
}

// Lines of "<oid> <message>", newest first. Reading an absent log through
// libgit2 creates its file, so ask whether it exists first.
int64_t ocrange_reflog(Reader *r, const char *name) {
    int exists = git_reference_has_log(r->repo, name);
    if (exists <= 0) return !exists || absent(exists) ? MISSING : READ;
    git_reflog *log = NULL;
    if (git_reflog_read(&log, r->repo, name)) return READ;
    char *text = NULL, hex[GIT_OID_HEXSZ + 1];
    size_t size = 0;
    FILE *out = open_memstream(&text, &size);
    if (!out) { git_reflog_free(log); return READ; }
    for (size_t i = 0; i < git_reflog_entrycount(log); i++) {
        const git_reflog_entry *entry = git_reflog_entry_byindex(log, i);
        const char *message = git_reflog_entry_message(entry);
        git_oid_tostr(hex, sizeof hex, git_reflog_entry_id_new(entry));
        fprintf(out, "%s %s\n", hex, message ? message : "");
    }
    git_reflog_free(log);
    return emit_stream(r, out, &text, &size, 0);
}

// Lines of "<commit> <refname>" under a prefix.
int64_t ocrange_refs(Reader *r, const char *prefix) {
    git_reference_iterator *refs = NULL;
    git_reference *ref = NULL;
    char *text = NULL, hex[GIT_OID_HEXSZ + 1];
    size_t size = 0;
    if (git_reference_iterator_new(&refs, r->repo)) return READ;
    FILE *out = open_memstream(&text, &size);
    if (!out) { git_reference_iterator_free(refs); return READ; }
    int rc;
    while (!(rc = git_reference_next(&ref, refs))) {
        git_object *tip = NULL;
        if (!strncmp(git_reference_name(ref), prefix, strlen(prefix)) &&
            !git_reference_peel(&tip, ref, GIT_OBJECT_COMMIT)) {
            fprintf(out, "%s %s\n", git_oid_tostr(hex, sizeof hex, git_object_id(tip)), git_reference_name(ref));
        }
        git_object_free(tip);
        git_reference_free(ref);
    }
    git_reference_iterator_free(refs);
    return emit_stream(r, out, &text, &size, rc != GIT_ITEROVER);
}

// Whether child contains ancestor. A commit contains itself. An object that
// was pruned after a reflog recorded it is contained by nothing.
int ocrange_contains(Reader *r, const char *child, const char *ancestor) {
    git_commit *a = NULL, *b = NULL;
    int rc = commit(r, child, &a);
    if (!rc) rc = commit(r, ancestor, &b);
    if (!rc) rc = git_oid_equal(git_commit_id(a), git_commit_id(b)) ? 1 :
        git_graph_descendant_of(r->repo, git_commit_id(a), git_commit_id(b));
    git_commit_free(a);
    git_commit_free(b);
    return rc == MISSING ? 0 : rc < 0 ? READ : rc;
}

// First-parent commits of tip that lower does not contain, newest first.
int64_t ocrange_line(Reader *r, const char *tip, const char *lower) {
    git_revwalk *walk = NULL;
    git_oid from, hidden, id;
    char *text = NULL, hex[GIT_OID_HEXSZ + 1];
    size_t size = 0;
    if (git_oid_fromstr(&from, tip) || git_oid_fromstr(&hidden, lower) || git_revwalk_new(&walk, r->repo)) return READ;
    if (git_revwalk_sorting(walk, GIT_SORT_TOPOLOGICAL) || git_revwalk_simplify_first_parent(walk) ||
        git_revwalk_push(walk, &from) || git_revwalk_hide(walk, &hidden)) {
        git_revwalk_free(walk);
        return READ;
    }
    FILE *out = open_memstream(&text, &size);
    if (!out) { git_revwalk_free(walk); return READ; }
    int rc;
    while (!(rc = git_revwalk_next(&id, walk))) fprintf(out, "%s\n", git_oid_tostr(hex, sizeof hex, &id));
    git_revwalk_free(walk);
    return emit_stream(r, out, &text, &size, rc != GIT_ITEROVER);
}

int ocrange_linked(Reader *r) { return git_repository_is_worktree(r->repo); }

#ifdef _WIN32
// Packed objects under one object directory and its alternates. An alternate
// spelled with ".." is not followed: the total only sets how many digits an
// abbreviated name gets.
static uint64_t packed(const char *objects, int depth) {
    char path[PATH_MAX];
    uint64_t total = 0;
    int fd = snprintf(path, sizeof path, "%s/pack", objects) < (int)sizeof path
        ? open(path, O_RDONLY | O_DIRECTORY | O_CLOEXEC) : -1;
    DIR *dir = fd < 0 ? NULL : fdopendir(fd);
    if (!dir && fd >= 0) close(fd);
    for (struct dirent *entry; dir && (entry = readdir(dir));) {
        size_t n = strlen(entry->d_name);
        if (n < 4 || n > NAME_MAX || strcmp(entry->d_name + n - 4, ".idx")) continue;
        // An index without its pack holds no objects.
        char pack[NAME_MAX + 2];
        struct stat st;
        snprintf(pack, sizeof pack, "%.*s.pack", (int)n - 4, entry->d_name);
        if (fstatat(dirfd(dir), pack, &st, AT_SYMLINK_NOFOLLOW)) continue;
        int file = openat(dirfd(dir), entry->d_name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
        if (file < 0) continue;
        // The last fanout entry is the object count. Version 2 adds a header.
        unsigned char head[8 + 256 * 4];
        size_t held = 0;
        for (ssize_t got; held < sizeof head && (got = read(file, head + held, sizeof head - held)) > 0;) held += (size_t)got;
        close(file);
        size_t at = 255 * 4 + (held >= 4 && !memcmp(head, "\377tOc", 4) ? 8 : 0);
        if (held >= at + 4)
            total += (uint64_t)head[at] << 24 | (uint64_t)head[at + 1] << 16 | (uint64_t)head[at + 2] << 8 | head[at + 3];
    }
    if (dir) closedir(dir);
    char list[16384];
    size_t held = 0;
    fd = depth < 5 && snprintf(path, sizeof path, "%s/info/alternates", objects) < (int)sizeof path
        ? open(path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC) : -1;
    if (fd < 0) return total;
    for (ssize_t got; held < sizeof list - 1 && (got = read(fd, list + held, sizeof list - 1 - held)) > 0;) held += (size_t)got;
    close(fd);
    list[held] = 0;
    for (char *line = list, *end; *line; line = end) {
        end = line + strcspn(line, "\r\n");
        if (*end) *end++ = 0;
        if (!*line || *line == '#') continue;
        for (char *p = line; *p; p++) if (*p == '\\') *p = '/';
        int n = ocwf_absolute(line) ? snprintf(path, sizeof path, "%s", line) : snprintf(path, sizeof path, "%s/%s", objects, line);
        if (n < (int)sizeof path) total += packed(path, depth + 1);
    }
    return total;
}
#else
// Packed objects under one object directory and its alternates.
static uint64_t packed(const char *objects, int depth) {
    char path[PATH_MAX], line[PATH_MAX];
    uint64_t total = 0;
    snprintf(path, sizeof path, "%s/pack", objects);
    DIR *dir = opendir(path);
    for (struct dirent *entry; dir && (entry = readdir(dir));) {
        size_t n = strlen(entry->d_name);
        if (n < 4 || n > NAME_MAX || strcmp(entry->d_name + n - 4, ".idx")) continue;
        // An index without its pack holds no objects.
        char pack[NAME_MAX + 2];
        snprintf(pack, sizeof pack, "%.*s.pack", (int)n - 4, entry->d_name);
        if (faccessat(dirfd(dir), pack, F_OK, 0)) continue;
        int fd = openat(dirfd(dir), entry->d_name, O_RDONLY | O_CLOEXEC);
        if (fd < 0) continue;
        // The last fanout entry is the object count. Version 2 adds a header.
        unsigned char magic[4], count[4];
        off_t at = 255 * 4;
        if (pread(fd, magic, 4, 0) == 4 && !memcmp(magic, "\377tOc", 4)) at += 8;
        if (pread(fd, count, 4, at) == 4)
            total += (uint64_t)count[0] << 24 | (uint64_t)count[1] << 16 | (uint64_t)count[2] << 8 | count[3];
        close(fd);
    }
    if (dir) closedir(dir);
    snprintf(path, sizeof path, "%s/info/alternates", objects);
    FILE *list = depth < 5 ? fopen(path, "re") : NULL;
    while (list && fgets(line, sizeof line, list)) {
        line[strcspn(line, "\n")] = 0;
        if (!*line || *line == '#') continue;
        int n = snprintf(path, sizeof path, "%s%s%s", *line == '/' ? "" : objects, *line == '/' ? "" : "/", line);
        if (n < (int)sizeof path) total += packed(path, depth + 1);
    }
    if (list) fclose(list);
    return total;
}
#endif

// Git picks a length from the number of packed objects. Libgit2 always uses 7.
static int abbreviation(Reader *r) {
    git_config *config = NULL;
    const char *text = NULL;
    int32_t length = 0;
    int off = 1;
    if (git_repository_config_snapshot(&config, r->repo)) return 7;
    if (!git_config_get_string(&text, config, "core.abbrev") && strcasecmp(text, "auto")) {
        if (!git_config_parse_int32(&length, text)) length = length < 4 ? 4 : length > 40 ? 40 : length;
        else if (!git_config_parse_bool(&off, text) && !off) length = 40;
    }
    git_config_free(config);
    if (length) return length;
    char objects[PATH_MAX];
    int bits = 0;
    if (snprintf(objects, sizeof objects, "%sobjects", git_repository_commondir(r->repo)) >= (int)sizeof objects) return 7;
    for (uint64_t count = packed(objects, 0); count; count >>= 1) bits++;
    return bits > 14 ? (bits + 1) / 2 : 7;
}

static int brief(Reader *r, const git_oid *id, char *out) {
    git_odb *odb = NULL;
    git_oid found;
    int length = abbreviation(r), rc;
    if (git_repository_odb(&odb, r->repo)) return READ;
    while ((rc = git_odb_exists_prefix(&found, odb, id, (size_t)length)) == GIT_EAMBIGUOUS && length < 40) length++;
    git_odb_free(odb);
    git_oid_tostr(out, (size_t)length + 1, id);
    return rc ? READ : 0;
}

// "<sha>\t<short>\t<subject>" for one abbreviated object name.
int64_t ocrange_summary(Reader *r, const char *name) {
    git_commit *found = NULL;
    char *text = NULL, hex[GIT_OID_HEXSZ + 1], shorter[GIT_OID_HEXSZ + 1];
    size_t size = 0;
    int rc = commit(r, name, &found);
    if (rc) return rc;
    if (brief(r, git_commit_id(found), shorter)) { git_commit_free(found); return READ; }
    FILE *out = open_memstream(&text, &size);
    if (out) {
        const char *subject = git_commit_summary(found);
        fprintf(out, "%s\t%s\t%s", git_oid_tostr(hex, sizeof hex, git_commit_id(found)), shorter, subject ? subject : "");
    }
    git_commit_free(found);
    return out ? emit_stream(r, out, &text, &size, 0) : READ;
}

// A working-tree comparison belongs to the branch that is checked out. Pin
// its name and commit, then compare both again after reading files.
int ocrange_pin(Reader *r, const char *name) {
    git_reference *head = NULL, *wanted = NULL;
    int rc = git_reference_lookup(&head, r->repo, "HEAD");
    if (rc) return READ;
    int same = 0;
    if (git_reference_type(head) == GIT_REFERENCE_SYMBOLIC) {
        rc = git_reference_dwim(&wanted, r->repo, name);
        if (!rc) same = !strcmp(git_reference_symbolic_target(head), git_reference_name(wanted));
        else if (absent(rc)) rc = 0;
    }
    if (!rc && same) {
        r->branch = strdup(git_reference_symbolic_target(head));
        rc = !r->branch || git_reference_name_to_id(&r->commits[1], r->repo, r->branch);
    }
    git_reference_free(wanted);
    git_reference_free(head);
    return rc ? READ : same;
}

int ocrange_unchanged(Reader *r) {
    git_reference *head = NULL;
    git_oid id;
    if (git_reference_lookup(&head, r->repo, "HEAD")) return READ;
    int same = git_reference_type(head) == GIT_REFERENCE_SYMBOLIC &&
        !strcmp(git_reference_symbolic_target(head), r->branch) &&
        !git_reference_name_to_id(&id, r->repo, r->branch) && git_oid_equal(&id, &r->commits[1]);
    git_reference_free(head);
    return same;
}

static int tree_of(Reader *r, const git_oid *id, git_tree **tree) {
    git_commit *source = NULL;
    int rc = git_commit_lookup(&source, r->repo, id);
    if (!rc) rc = git_commit_tree(tree, source);
    git_commit_free(source);
    return rc;
}

// Select base...head. Returns the merge base.
int64_t ocrange_range(Reader *r) {
    git_oid base;
    git_oidarray bases = {0};
    git_time_t newest = 0;
    int rc = git_merge_bases(&bases, r->repo, &r->commits[0], &r->commits[1]);
    if (rc) return rc == GIT_ENOTFOUND ? MISSING : READ;
    // Git uses the newest of several merge bases.
    for (size_t i = 0; !rc && i < bases.count; i++) {
        git_commit *found = NULL;
        rc = git_commit_lookup(&found, r->repo, &bases.ids[i]);
        if (!rc && (!i || git_commit_time(found) > newest)) {
            newest = git_commit_time(found);
            git_oid_cpy(&base, &bases.ids[i]);
        }
        git_commit_free(found);
    }
    git_oidarray_dispose(&bases);
    if (rc) return READ;
    if (tree_of(r, &base, &r->before) || tree_of(r, &r->commits[1], &r->after)) return READ;
    return emit_oid(r, &base);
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
        if (next < 0) {
            // Linux and macOS report a refused symlink differently.
            struct stat st;
            if (!fstatat(fd, part, &st, AT_SYMLINK_NOFOLLOW) && S_ISLNK(st.st_mode)) saved = ELOOP;
        }
        close(fd);
        errno = saved;
        fd = next;
        path = end + 1;
    }
    return -1;
}

static int gone(int error) { return error == ENOENT || error == ENOTDIR; }

// 0 absent, 1 present, 2 a directory holding its own repository.
static int metadata(Reader *r, const char *path, struct stat *st) {
    const char *name;
    int fd = parent(r, path, &name);
    if (fd < 0) return gone(errno) || errno == ELOOP ? 0 : READ;
    int result = !fstatat(fd, name, st, AT_SYMLINK_NOFOLLOW) ? 1 : gone(errno) ? 0 : READ;
    if (result == 1 && S_ISDIR(st->st_mode)) {
        int child = openat(fd, name, O_DIRECTORY | O_RDONLY | O_NOFOLLOW | O_CLOEXEC);
        struct stat dot;
        if (child >= 0) {
            if (!fstatat(child, ".git", &dot, AT_SYMLINK_NOFOLLOW)) result = 2;
            close(child);
        }
    }
    close(fd);
    return result;
}

static int stamp(Reader *r, const char *path, char *text, size_t size) {
    struct stat st;
    if (metadata(r, path, &st) <= 0) return 0;
    long long modified = (long long)MTIME(st).tv_sec * 1000000000LL + MTIME(st).tv_nsec;
    long long changed = (long long)CTIME(st).tv_sec * 1000000000LL + CTIME(st).tv_nsec;
    snprintf(text, size, "%lld:%lld:%lld:%lu:%llu", (long long)st.st_size, modified, changed,
        (unsigned long)st.st_mode, (unsigned long long)st.st_ino);
    return 1;
}

int64_t ocrange_stamp(Reader *r, const char *path) {
    char text[160];
    return emit(r, stamp(r, path, text, sizeof text) ? text : "missing");
}

// 0 missing, 1 nested repository, 2 untracked directory, 3 comparable.
int ocrange_probe(Reader *r, const char *path) {
    git_index *index = NULL;
    git_object *head = NULL;
    git_tree_entry *entry = NULL;
    if (git_repository_index(&index, r->repo)) return READ;
    int tracked = 0;
    for (int stage = 0; !tracked && stage <= 3; stage++) tracked = git_index_get_bypath(index, path, stage) != NULL;
    git_index_free(index);
    if (tracked) return 3;
    int rc = git_revparse_single(&head, r->repo, "HEAD^{tree}");
    if (!rc) rc = git_tree_entry_bypath(&entry, (git_tree *)head, path);
    git_tree_entry_free(entry);
    git_object_free(head);
    if (!rc) return 3;
    if (!absent(rc)) return READ;
    struct stat st;
    int disk = metadata(r, path, &st);
    if (disk < 0) return READ;
    if (disk && (S_ISREG(st.st_mode) || S_ISLNK(st.st_mode))) return 3;
    // A file deleted on the branch and on disk still exists at the merge base.
    if (!disk) {
        rc = git_tree_entry_bypath(&entry, r->before, path);
        git_tree_entry_free(entry);
        return !rc ? 3 : absent(rc) ? 0 : READ;
    }
    return S_ISDIR(st.st_mode) ? (disk == 2 ? 1 : 2) : 0;
}

// Read one regular file or link target without following any symlink.
static int64_t load(Reader *r, const char *path, mode_t *mode) {
    const char *name;
    reset(r);
    *mode = 0;
    int dir = parent(r, path, &name);
    if (dir < 0) return gone(errno) ? MISSING : errno == ELOOP ? OUTSIDE : READ;
    struct stat st, opened;
    int64_t rc = READ;
    if (fstatat(dir, name, &st, AT_SYMLINK_NOFOLLOW)) {
        if (gone(errno)) rc = MISSING;
    } else if (S_ISLNK(st.st_mode)) {
        *mode = st.st_mode;
        r->bytes = malloc(PATH_MAX);
        if (r->bytes) rc = readlinkat(dir, name, r->bytes, PATH_MAX);
        if (rc == PATH_MAX) rc = BUDGET;
    } else if (S_ISREG(st.st_mode)) {
        *mode = st.st_mode;
        int fd = openat(dir, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK);
        if (fd >= 0) {
            if (!fstat(fd, &opened) && S_ISREG(opened.st_mode)) {
                if (opened.st_size > FILE_LIMIT) rc = BUDGET;
                else if (st.st_ino != opened.st_ino || st.st_dev != opened.st_dev) rc = CHANGED;
                else if ((r->bytes = malloc((size_t)opened.st_size + 1))) {
                    rc = 0;
                    while (rc <= opened.st_size) {
                        ssize_t n = read(fd, r->bytes + rc, (size_t)(opened.st_size - rc) + 1);
                        if (n < 0 && errno == EINTR) continue;
                        if (n < 0) { rc = READ; break; }
                        if (!n) break;
                        rc += n;
                    }
                    if (rc >= 0 && rc != opened.st_size) rc = CHANGED;
                }
            }
            close(fd);
        }
    } else rc = MISSING;
    close(dir);
    if (rc >= 0) { r->data = r->bytes; r->size = (size_t)rc; }
    return rc;
}

// The version reader serves raw bytes, so a link has no version to compare.
int64_t ocrange_file(Reader *r, const char *path) {
    mode_t mode;
    int64_t size = load(r, path, &mode);
    if (size == OUTSIDE) {
        // A linked directory may stay inside the checkout. Read the resolved
        // path without links, so a later swap cannot leave the checkout.
        char full[PATH_MAX], real[PATH_MAX];
        const char *root = git_repository_workdir(r->repo);
        size_t n = strlen(root);
        if (snprintf(full, sizeof full, "%s%s", root, path) >= (int)sizeof full) return READ;
        if (!realpath(full, real)) return gone(errno) ? MISSING : READ;
        // Git's own directory stays closed. load refuses that name everywhere.
        if (strncmp(real, root, n) || GIT_DIR_NAME(real + n) || GIT_DIR_INSIDE(real + n)) return OUTSIDE;
        size = load(r, real + n, &mode);
    }
    return S_ISLNK(mode) ? LINK : size;
}

int64_t ocrange_blob(Reader *r, const char *path, int after) {
    git_tree_entry *entry = NULL;
    git_odb *odb = NULL;
    git_object_t type;
    size_t size;
    reset(r);
    if (git_tree_entry_bypath(&entry, after ? r->after : r->before, path)) return MISSING;
    int64_t rc = MISSING;
    // Query the header before expanding a possibly compressed blob.
    if (git_tree_entry_type(entry) == GIT_OBJECT_BLOB && !git_repository_odb(&odb, r->repo) &&
        !git_odb_read_header(&size, &type, odb, git_tree_entry_id(entry)) && size <= FILE_LIMIT &&
        !git_blob_lookup(&r->blob, r->repo, git_tree_entry_id(entry))) {
        r->data = git_blob_rawcontent(r->blob);
        r->size = git_blob_rawsize(r->blob);
        rc = (int64_t)r->size;
    }
    git_odb_free(odb);
    git_tree_entry_free(entry);
    return rc;
}

// Write to our backend directly. git_odb_write would first refresh the
// timestamp of an equal object that already exists on disk.
static int hold(Reader *r, const void *data, size_t size, git_oid *id) {
    if (git_odb_hash(id, data, size, GIT_OBJECT_BLOB)) return READ;
    if ((r->memory->write)(r->memory, id, data, size, GIT_OBJECT_BLOB)) return READ;
    r->held += size;
    return 0;
}

static int put(Reader *r, const char *path, uint32_t mode, const git_oid *id) {
    git_index_entry entry = { .path = path, .mode = mode };
    git_oid_cpy(&entry.id, id);
    return git_index_add(r->index, &entry) ? READ : 0;
}

// Git's default compares tracked files inside a submodule and ignores
// untracked ones. diff.ignoreSubmodules and submodule.<name>.ignore apply.
static int note_dirty(Reader *r, git_repository *sub, const char *path) {
    git_submodule *module = NULL;
    git_config *config = NULL;
    git_object *tree = NULL;
    git_diff *diff = NULL;
    git_diff_options opts;
    const char *text = NULL;
    int skip = 0;
    if (!git_repository_config_snapshot(&config, r->repo) && !git_config_get_string(&text, config, "diff.ignoreSubmodules"))
        skip = !strcmp(text, "all") || !strcmp(text, "dirty");
    git_config_free(config);
    if (!git_submodule_lookup(&module, r->repo, path)) {
        git_submodule_ignore_t ignore = git_submodule_ignore(module);
        if (ignore == GIT_SUBMODULE_IGNORE_ALL || ignore == GIT_SUBMODULE_IGNORE_DIRTY) skip = 1;
    }
    git_submodule_free(module);
    git_error_clear();
    if (skip || git_diff_options_init(&opts, GIT_DIFF_OPTIONS_VERSION)) return 0;
    opts.ignore_submodules = GIT_SUBMODULE_IGNORE_UNTRACKED;
    int rc = git_revparse_single(&tree, sub, "HEAD^{tree}");
    if (!rc) rc = git_diff_tree_to_workdir_with_index(&diff, sub, (git_tree *)tree, &opts);
    int changed = !rc && git_diff_num_deltas(diff) > 0;
    git_diff_free(diff);
    git_object_free(tree);
    git_error_clear();
    if (!changed) return 0;
    char **next = realloc(r->dirty, (r->dirties + 1) * sizeof *next);
    if (!next) return READ;
    r->dirty = next;
    if (!(r->dirty[r->dirties] = strdup(path))) return READ;
    r->dirties++;
    return 0;
}

static int is_dirty(const Reader *r, const char *path) {
    for (size_t i = 0; i < r->dirties; i++) if (!strcmp(r->dirty[i], path)) return 1;
    return 0;
}

static int submodule(Reader *r, const char *path) {
    char dir[PATH_MAX];
    git_repository *sub = NULL;
    git_oid id;
    struct stat st;
    if (metadata(r, path, &st) != 2) return 0;
    if (snprintf(dir, sizeof dir, "%s%s", git_repository_workdir(r->repo), path) >= (int)sizeof dir) return READ;
    // An unreadable or empty nested repository keeps its indexed commit.
    int rc = git_repository_open_ext(&sub, dir, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL);
    if (!rc) rc = git_reference_name_to_id(&id, sub, "HEAD");
    git_repository_free(sub);
    if (!rc) rc = put(r, path, GIT_FILEMODE_COMMIT, &id);
    if (rc) git_error_clear();
    return 0;
}

// SHA-256, for Git LFS pointers.
static void sha256_block(uint32_t h[8], const unsigned char *p) {
    static const uint32_t k[64] = {
        0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
        0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
        0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
        0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
        0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2 };
#define ROR(x, n) ((x) >> (n) | (x) << (32 - (n)))
    uint32_t w[64], v[8];
    for (int i = 0; i < 16; i++)
        w[i] = (uint32_t)p[i * 4] << 24 | (uint32_t)p[i * 4 + 1] << 16 | (uint32_t)p[i * 4 + 2] << 8 | p[i * 4 + 3];
    for (int i = 16; i < 64; i++)
        w[i] = w[i - 16] + w[i - 7] + (ROR(w[i - 15], 7) ^ ROR(w[i - 15], 18) ^ w[i - 15] >> 3) +
            (ROR(w[i - 2], 17) ^ ROR(w[i - 2], 19) ^ w[i - 2] >> 10);
    memcpy(v, h, sizeof v);
    for (int i = 0; i < 64; i++) {
        uint32_t a = v[7] + (ROR(v[4], 6) ^ ROR(v[4], 11) ^ ROR(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + k[i] + w[i];
        uint32_t b = (ROR(v[0], 2) ^ ROR(v[0], 13) ^ ROR(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
        memmove(v + 1, v, 7 * sizeof *v);
        v[4] += a;
        v[0] = a + b;
    }
#undef ROR
    for (int i = 0; i < 8; i++) h[i] += v[i];
}

// Write what "git lfs clean" would store: a pointer with the hash and size.
// 0 means that the file needs no pointer, and 1 that text holds one. The file
// is streamed, so its size does not matter.
static int lfs_pointer(Reader *r, const char *path, char *text, size_t capacity) {
    const char *filter = NULL, *name;
    if (!r->lfs || git_attr_get(&filter, r->repo, GIT_ATTR_CHECK_FILE_THEN_INDEX, path, "filter") ||
        git_attr_value(filter) != GIT_ATTR_VALUE_STRING || strcmp(filter, "lfs")) return 0;
    int dir = parent(r, path, &name);
    if (dir < 0) return 0;
    int fd = openat(dir, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK);
    close(dir);
    struct stat st;
    if (fd < 0) return 0;
    if (fstat(fd, &st) || !S_ISREG(st.st_mode) || !st.st_size) { close(fd); return 0; }
    static const char head[] = "version https://git-lfs.github.com/spec/v1\n";
    uint32_t h[8] = { 0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19 };
    unsigned char *buf = malloc(65536 + 128);
    size_t held = 0;
    uint64_t total = 0;
    int rc = buf ? 1 : READ;
    while (rc == 1) {
        ssize_t n = read(fd, buf + held, 65536);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) { rc = READ; break; }
        // A file that was never downloaded already holds its pointer.
        if (!total && st.st_size < 1024 && (size_t)n >= sizeof head - 1 && !memcmp(buf, head, sizeof head - 1)) { rc = 0; break; }
        if (!n) break;
        total += (uint64_t)n;
        held += (size_t)n;
        size_t used = held & ~(size_t)63;
        for (size_t i = 0; i < used; i += 64) sha256_block(h, buf + i);
        memmove(buf, buf + used, held - used);
        held -= used;
    }
    close(fd);
    if (rc == 1 && total != (uint64_t)st.st_size) rc = CHANGED;
    if (rc == 1) {
        buf[held++] = 0x80;
        size_t end = held > 56 ? 128 : 64;
        memset(buf + held, 0, end - held);
        for (int i = 0; i < 8; i++) buf[end - 1 - i] = (unsigned char)(total * 8 >> (8 * i));
        for (size_t i = 0; i < end; i += 64) sha256_block(h, buf + i);
        int n = snprintf(text, capacity, "%soid sha256:", head);
        for (int i = 0; i < 8; i++) n += snprintf(text + n, capacity - (size_t)n, "%08x", h[i]);
        snprintf(text + n, capacity - (size_t)n, "\nsize %llu\n", (unsigned long long)total);
    }
    free(buf);
    return rc;
}

// Put the disk version of one path into the private index. The list view only
// needs to know that a path differs, so unreadable or oversized content gets a
// stand-in there. A patch must never show one, so strict reads fail.
static int include(Reader *r, const char *path, int strict) {
    const git_index_entry *old = git_index_get_bypath(r->index, path, 0);
    uint32_t previous = old ? old->mode : 0;
    struct stat st;
    if (metadata(r, path, &st) > 0 && S_ISDIR(st.st_mode)) {
        if (previous == GIT_FILEMODE_COMMIT) return submodule(r, path);
        if (old) git_index_remove(r->index, path, 0);
        return 0;
    }
    mode_t mode;
    char pointer[256];
    int large = lfs_pointer(r, path, pointer, sizeof pointer);
    int64_t size = large < 0 ? large : 0;
    if (large > 0) {
        reset(r);
        mode = metadata(r, path, &st) > 0 ? st.st_mode : S_IFREG;
    } else if (!large) size = load(r, path, &mode);
    else mode = S_IFREG;
    if (size == MISSING) {
        if (old) git_index_remove(r->index, path, 0);
        return 0;
    }
    if (size >= 0 && r->held + (uint64_t)size > HELD_LIMIT) size = BUDGET;
    uint32_t kind = S_ISLNK(mode) ? GIT_FILEMODE_LINK :
        r->filemode ? (mode & 0100 ? GIT_FILEMODE_BLOB_EXECUTABLE : GIT_FILEMODE_BLOB) :
        previous == GIT_FILEMODE_BLOB_EXECUTABLE ? GIT_FILEMODE_BLOB_EXECUTABLE : GIT_FILEMODE_BLOB;
#ifdef _WIN32
    // Git leaves a plain file in place of a link unless core.symlinks is on.
    if (previous == GIT_FILEMODE_LINK && !r->links && !S_ISLNK(mode)) kind = GIT_FILEMODE_LINK;
#endif
    git_oid id;
    int rc;
    if (size < 0) {
        if (strict) return (int)size;
        char text[160];
        if (!stamp(r, path, text, sizeof text)) return CHANGED;
        rc = hold(r, text, strlen(text), &id);
    } else if (large > 0) {
        rc = hold(r, pointer, strlen(pointer), &id);
    } else if (S_ISLNK(mode)) {
        rc = hold(r, r->data, r->size, &id);
    } else {
        // Line endings and ident follow the attributes. Libgit2 never runs
        // external filter drivers.
        git_filter_list *filters = NULL;
        git_buf clean = GIT_BUF_INIT;
        rc = git_filter_list_load(&filters, r->repo, NULL, path, GIT_FILTER_TO_ODB, GIT_FILTER_ALLOW_UNSAFE);
        if (!rc && filters) {
            rc = git_filter_list_apply_to_buffer(&clean, filters, r->data, r->size);
            if (!rc) rc = hold(r, clean.ptr ? clean.ptr : "", clean.size, &id);
        } else if (!rc) rc = hold(r, r->data, r->size, &id);
        git_buf_dispose(&clean);
        git_filter_list_free(filters);
        if (rc) rc = READ;
    }
    reset(r);
    return rc ? rc : put(r, path, kind, &id);
}

static int selected(const char *path, const char *a, const char *b) {
    if (!*a) return 1;
    const char *names[] = { a, b };
    for (int i = 0; i < 2; i++) {
        size_t n = strlen(names[i]);
        if (n && !strncmp(path, names[i], n) && (!path[n] || path[n] == '/')) return 1;
    }
    return 0;
}

static int apply(Reader *r, const git_diff_delta *delta, int removal, int strict) {
    const char *path = delta->new_file.path ? delta->new_file.path : delta->old_file.path;
    if ((delta->status == GIT_DELTA_DELETED) != removal) return 0;
    if (removal) {
        const git_index_entry *entry = git_index_get_bypath(r->index, path, 0);
        if (!entry || entry->flags & GIT_INDEX_ENTRY_VALID ||
            entry->flags_extended & GIT_INDEX_ENTRY_SKIP_WORKTREE) return 0;
        // A submodule that was never checked out leaves an empty directory.
        struct stat st;
        if (entry->mode == GIT_FILEMODE_COMMIT && metadata(r, path, &st) > 0) return 0;
        return git_index_remove(r->index, path, 0) ? READ : 0;
    }
    if (delta->status == GIT_DELTA_UNMODIFIED || delta->status == GIT_DELTA_IGNORED) return 0;
    if (delta->status == GIT_DELTA_CONFLICTED) git_index_conflict_remove(r->index, path);
    size_t n = strlen(path);
    if (!n || path[n - 1] != '/') return include(r, path, strict);
    // Untracked directories are walked, except for one with its own repository.
    char *nested = strndup(path, n - 1);
    if (!nested) return READ;
    int rc = submodule(r, nested);
    free(nested);
    return rc;
}

// Overlay the checkout on the index. Comparing the result with a tree gives
// "git diff <tree>" with untracked files included, without a temporary index.
int ocrange_snapshot(Reader *r, const char *path, const char *previous, int strict) {
    git_odb *odb = NULL;
    git_config *config = NULL;
    git_diff *diff = NULL;
    git_diff_options opts;
    if (git_repository_odb(&odb, r->repo)) return READ;
    int rc = git_mempack_new(&r->memory);
    if (!rc) rc = git_odb_add_backend(odb, r->memory, 999);
    git_odb_free(odb);
    if (rc || git_repository_index(&r->index, r->repo) ||
        git_repository_config_snapshot(&config, r->repo)) return READ;
    r->filemode = 1;
    rc = git_config_get_bool(&r->filemode, config, "core.filemode");
#ifdef _WIN32
    if (git_config_get_bool(&r->links, config, "core.symlinks")) r->links = 0;
#endif
    const char *clean = NULL;
    r->lfs = !git_config_get_string(&clean, config, "filter.lfs.clean") ||
        !git_config_get_string(&clean, config, "filter.lfs.process");
    git_config_free(config);
    if ((rc && rc != GIT_ENOTFOUND) || git_diff_options_init(&opts, GIT_DIFF_OPTIONS_VERSION)) return READ;
    char *names[] = { (char *)path, (char *)previous };
    opts.pathspec.strings = names;
    opts.pathspec.count = !*path ? 0 : *previous ? 2 : 1;
    opts.flags = GIT_DIFF_DISABLE_PATHSPEC_MATCH | GIT_DIFF_INCLUDE_TYPECHANGE |
        GIT_DIFF_INCLUDE_UNTRACKED | GIT_DIFF_RECURSE_UNTRACKED_DIRS;
    opts.ignore_submodules = GIT_SUBMODULE_IGNORE_DIRTY;
    if (git_diff_index_to_workdir(&diff, r->repo, r->index, &opts)) return READ;
    rc = 0;
    // Remove first, so that a directory can replace a file of the same name.
    for (int removal = 1; !rc && removal >= 0; removal--)
        for (size_t i = 0; !rc && i < git_diff_num_deltas(diff); i++)
            rc = apply(r, git_diff_get_delta(diff, i), removal, strict);
    git_diff_free(diff);
    // "git add -N" leaves an empty placeholder that may look unmodified.
    for (size_t i = 0; !rc && i < git_index_entrycount(r->index);) {
        const git_index_entry *entry = git_index_get_byindex(r->index, i);
        if (!(entry->flags_extended & GIT_INDEX_ENTRY_INTENT_TO_ADD) || !selected(entry->path, path, previous)) {
            i++;
            continue;
        }
        // Drop the placeholder before include, which adds a plain entry or none.
        char *name = strdup(entry->path);
        if (!name || git_index_remove(r->index, name, 0)) rc = READ;
        else rc = include(r, name, strict);
        free(name);
    }
    // The index is sorted, so the dirty list is too.
    for (size_t i = 0; !rc && i < git_index_entrycount(r->index); i++) {
        const git_index_entry *entry = git_index_get_byindex(r->index, i);
        struct stat st;
        git_repository *sub = NULL;
        char dir[PATH_MAX];
        if (entry->mode != GIT_FILEMODE_COMMIT || !selected(entry->path, path, previous) ||
            metadata(r, entry->path, &st) != 2 ||
            snprintf(dir, sizeof dir, "%s%s", git_repository_workdir(r->repo), entry->path) >= (int)sizeof dir) continue;
        if (!git_repository_open_ext(&sub, dir, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL)) rc = note_dirty(r, sub, entry->path);
        git_repository_free(sub);
        git_error_clear();
    }
    return rc;
}

// Git scores renames by copied bytes in newline-terminated or 64-byte spans.
// Libgit2's default metric weighs short and long lines equally. A range can
// hold thousands of files, so keep sorted spans instead of a table per file.
typedef struct { uint32_t hash, size; } Span;
typedef struct { size_t size, count; Span spans[]; } Spans;

static int by_hash(const void *left, const void *right) {
    uint32_t a = ((const Span *)left)->hash, b = ((const Span *)right)->hash;
    return (a > b) - (a < b);
}

static int spans(void **out, const git_diff_file *file, const char *buf, size_t n, void *payload) {
    (void)file;
    (void)payload;
    int text = !memchr(buf, 0, n < 8000 ? n : 8000);
    size_t capacity = 64, count = 0;
    Spans *s = malloc(sizeof *s + capacity * sizeof(Span));
    if (!s) return -1;
    uint32_t a = 0, b = 0, len = 0;
    for (size_t i = 0; i < n; i++) {
        unsigned char c = (unsigned char)buf[i];
        if (text && c == '\r' && i + 1 < n && buf[i + 1] == '\n') continue;
        uint32_t high = a >> 25;
        a = ((a << 7) ^ (b >> 25)) + c;
        b = (b << 7) ^ high;
        if (++len < 64 && c != '\n') continue;
        if (count == capacity) {
            capacity *= 2;
            Spans *next = realloc(s, sizeof *s + capacity * sizeof(Span));
            if (!next) { free(s); return -1; }
            s = next;
        }
        s->spans[count++] = (Span){ (a + b * 0x61u) % 107927, len };
        a = b = len = 0;
    }
    qsort(s->spans, count, sizeof(Span), by_hash);
    size_t unique = 0;
    for (size_t i = 0; i < count; i++) {
        if (unique && s->spans[unique - 1].hash == s->spans[i].hash) s->spans[unique - 1].size += s->spans[i].size;
        else s->spans[unique++] = s->spans[i];
    }
    s->size = n;
    s->count = unique;
    *out = s;
    return 0;
}

static int similarity(int *score, void *left, void *right, void *payload) {
    (void)payload;
    Spans *a = left, *b = right;
    size_t copied = 0, size = a->size > b->size ? a->size : b->size;
    for (size_t i = 0, j = 0; i < a->count && j < b->count;) {
        Span x = a->spans[i], y = b->spans[j];
        if (x.hash == y.hash) copied += x.size < y.size ? x.size : y.size;
        if (x.hash <= y.hash) i++;
        if (y.hash <= x.hash) j++;
    }
    *score = size ? (int)(copied * 100 / size) : 100;
    return 0;
}

static void release_spans(void *data, void *payload) {
    (void)payload;
    free(data);
}

// Compare the selected range, or the merge base with the snapshot. The list
// view looks for copies like "git diff -C". A patch follows diff.renames.
int ocrange_compare(Reader *r, const char *path, const char *previous, uint64_t context, int list) {
    git_diff_options opts;
    git_diff_find_options find;
    if (git_diff_options_init(&opts, GIT_DIFF_OPTIONS_VERSION) ||
        git_diff_find_options_init(&find, GIT_DIFF_FIND_OPTIONS_VERSION)) return READ;
    char *names[] = { (char *)path, (char *)previous };
    opts.pathspec.strings = names;
    opts.pathspec.count = !*path ? 0 : *previous ? 2 : 1;
    // Without the flag a type change prints as a deletion and an addition,
    // which is how Git formats it in a patch.
    opts.flags = GIT_DIFF_DISABLE_PATHSPEC_MATCH | (list ? GIT_DIFF_INCLUDE_TYPECHANGE : 0);
    // Git places hunk borders by indentation unless configured otherwise.
    git_config *config = NULL;
    int indent = 1;
    if (git_repository_config_snapshot(&config, r->repo)) return READ;
    if (git_config_get_bool(&indent, config, "diff.indentHeuristic")) indent = 1;
    git_config_free(config);
    git_error_clear();
    if (indent) opts.flags |= GIT_DIFF_INDENT_HEURISTIC;
    if (!list) opts.id_abbrev = (uint16_t)abbreviation(r);
    opts.context_lines = context > INT_MAX ? INT_MAX : (uint32_t)context;
    opts.old_prefix = "a";
    opts.new_prefix = "b";
    opts.max_size = FILE_LIMIT;
    if (r->index ? git_diff_tree_to_index(&r->diff, r->repo, r->before, r->index, &opts)
                 : git_diff_tree_to_tree(&r->diff, r->repo, r->before, r->after, &opts)) return READ;
    uint64_t added = git_diff_num_deltas_of_type(r->diff, GIT_DELTA_ADDED);
    uint64_t deleted = git_diff_num_deltas_of_type(r->diff, GIT_DELTA_DELETED);
    uint64_t modified = git_diff_num_deltas_of_type(r->diff, GIT_DELTA_MODIFIED);
    const uint64_t most = (uint64_t)RENAME_LIMIT * RENAME_LIMIT;
    find.flags = list ? GIT_DIFF_FIND_RENAMES : GIT_DIFF_FIND_BY_CONFIG;
    // Like Git, give up on copies first and then on inexact renames.
    if (list && added * (deleted + modified) <= most) find.flags |= GIT_DIFF_FIND_COPIES;
    if (added * deleted > most) find.flags = GIT_DIFF_FIND_RENAMES | GIT_DIFF_FIND_EXACT_MATCH_ONLY;
    find.rename_limit = RENAME_LIMIT;
    git_diff_similarity_metric metric = {
        .buffer_signature = spans, .free_signature = release_spans, .similarity = similarity
    };
    find.metric = &metric;
    return git_diff_find_similar(r->diff, &find) ? READ : 0;
}

// "<status><path>\0<old path>\0" for each delta.
int64_t ocrange_files(Reader *r) {
    char *text = NULL;
    size_t size = 0;
    FILE *out = open_memstream(&text, &size);
    if (!out) return READ;
    size_t next = 0;
    for (size_t i = 0; i < git_diff_num_deltas(r->diff); i++) {
        const git_diff_delta *delta = git_diff_get_delta(r->diff, i);
        for (; next < r->dirties; next++) {
            int order = strcmp(r->dirty[next], delta->new_file.path);
            if (order > 0) break;
            if (order < 0) fprintf(out, "M%s%c%c", r->dirty[next], 0, 0);
        }
        fprintf(out, "%c%s%c%s%c", git_diff_status_char(delta->status), delta->new_file.path, 0, delta->old_file.path, 0);
    }
    for (; next < r->dirties; next++) fprintf(out, "M%s%c%c", r->dirty[next], 0, 0);
    return emit_stream(r, out, &text, &size, 0);
}

typedef struct {
    Reader *reader;
    char *data;
    size_t used, capacity, limit, next;
    int full;
} PatchBuffer;

static int append(PatchBuffer *buf, const char *data, size_t size) {
    if (size > buf->limit - buf->used) { buf->full = 1; return -1; }
    size_t need = buf->used + size;
    if (need > buf->capacity) {
        size_t next = buf->capacity ? buf->capacity * 2 : 65536;
        if (next < need) next = need;
        if (next > buf->limit) next = buf->limit;
        char *grown = realloc(buf->data, next);
        if (!grown) return -1;
        buf->data = grown;
        buf->capacity = next;
    }
    if (size) memcpy(buf->data + buf->used, data, size);
    buf->used = need;
    return 0;
}

// A submodule at its indexed commit has no delta of its own, so write the
// patch for its uncommitted changes in path order.
static int patch_dirty(PatchBuffer *buf, const char *before) {
    Reader *r = buf->reader;
    for (; buf->next < r->dirties; buf->next++) {
        const char *path = r->dirty[buf->next];
        int order = before ? strcmp(path, before) : -1;
        if (order > 0) break;
        const git_index_entry *entry = git_index_get_bypath(r->index, path, 0);
        if (!order || !entry) continue;
        char *text = NULL, hex[GIT_OID_HEXSZ + 1];
        size_t size = 0;
        FILE *out = open_memstream(&text, &size);
        if (!out) return -1;
        git_oid_tostr(hex, sizeof hex, &entry->id);
        fprintf(out, "diff --git a/%s b/%s\n--- a/%s\n+++ b/%s\n@@ -1 +1 @@\n-Subproject commit %s\n+Subproject commit %s-dirty\n",
            path, path, path, path, hex, hex);
        int rc = fclose(out) ? -1 : append(buf, text, size);
        free(text);
        if (rc) return rc;
    }
    return 0;
}

// git_diff_to_buf cannot stop at a byte limit.
static int patch_line(const git_diff_delta *delta, const git_diff_hunk *hunk, const git_diff_line *line, void *payload) {
    (void)hunk;
    PatchBuffer *buf = payload;
    if (line->origin == GIT_DIFF_LINE_FILE_HDR && patch_dirty(buf, delta->new_file.path)) return -1;
    if ((line->origin == GIT_DIFF_LINE_CONTEXT || line->origin == GIT_DIFF_LINE_ADDITION ||
        line->origin == GIT_DIFF_LINE_DELETION) && append(buf, &line->origin, 1)) return -1;
    if (line->origin == GIT_DIFF_LINE_ADDITION && delta->new_file.mode == GIT_FILEMODE_COMMIT &&
        is_dirty(buf->reader, delta->new_file.path) && line->content_len && line->content[line->content_len - 1] == '\n')
        return append(buf, line->content, line->content_len - 1) || append(buf, "-dirty\n", 7) ? -1 : 0;
    return append(buf, line->content, line->content_len);
}

int64_t ocrange_patch(Reader *r, uint64_t limit) {
    reset(r);
    PatchBuffer buf = { .reader = r, .limit = limit };
    int rc = git_diff_print(r->diff, GIT_DIFF_FORMAT_PATCH, patch_line, &buf);
    if (!rc) rc = patch_dirty(&buf, NULL);
    r->bytes = buf.data;
    if (buf.full) return BUDGET;
    if (rc) return READ;
    r->data = r->bytes;
    r->size = buf.used;
    return (int64_t)r->size;
}
