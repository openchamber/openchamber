// Git's worktree lifecycle on libgit2. Each command matches one exact shape
// that the lifecycle sends, prints what Git prints for it and returns the
// same exit code. No hook, filter, editor or maintenance can start, and only
// the repository's own configuration is read.
//
// Windows leaves the engine out, so tree_git stays NULL and index_process.c
// sends each command to its supervised Git child. The removal and the no-replace
// move below rely on POSIX descriptors and have no checked Windows version.
#ifndef _WIN32
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <git2.h>
#include <git2/sys/repository.h>
#include <pthread.h>
#include <setjmp.h>
#include <signal.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <dirent.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include "tree_git.h"

typedef struct { void *item; void (*release)(void *); } held;
typedef struct task {
    git_repository *repo;
    char *root, *args, *index, *input;
    const char *arg[6];
    const char *paths, *limit;
    size_t bytes;
    int identity;
    git_oid want;
    void (*run)(struct task *);
    held *items;
    size_t count;
    FILE *out;
    char *text;
    size_t size;
    char message[512];
    int code;
    jmp_buf leave;
    atomic_int stop, done;
    pthread_t thread;
} task;

static _Noreturn void end(task *t, int code) { t->code = code; longjmp(t->leave, 1); }
static _Noreturn void refuse(task *t, int code, const char *what) {
    const git_error *error = code == 128 ? git_error_last() : NULL;
    snprintf(t->message, sizeof t->message, "fatal: %s%s%s\n", what, error ? ": " : "", error ? error->message : "");
    end(t, code);
}
static void ok(task *t, int code, const char *what) {
    if (code >= 0) return;
    if (atomic_load(&t->stop)) end(t, -1);
    refuse(t, 128, what);
}
// Call before the first lasting effect. Never leave between two halves of one.
static void live(task *t) { if (atomic_load(&t->stop)) end(t, -1); }

static void *keep(task *t, void *item, void (*release)(void *)) {
    held *more = realloc(t->items, (t->count + 1) * sizeof *more);
    if (!more) { release(item); refuse(t, 128, "out of memory"); }
    t->items = more;
    t->items[t->count++] = (held){item, release};
    return item;
}
static void drop_object(void *p) { git_object_free(p); }
static void drop_ref(void *p) { git_reference_free(p); }
static void drop_index(void *p) { git_index_free(p); }
static void drop_config(void *p) { git_config_free(p); }
static void drop_tree(void *p) { git_worktree_free(p); }
static void drop_status(void *p) { git_status_list_free(p); }
static void drop_names(void *p) { git_strarray_dispose(p); free(p); }
static void drop_person(void *p) { git_signature_free(p); }
static void drop_text(void *p) { git_buf_dispose(p); free(p); }

static char *text(task *t, const char *format, ...) {
    char *out = NULL;
    va_list args;
    va_start(args, format);
    int n = vasprintf(&out, format, args);
    va_end(args);
    if (n < 0) refuse(t, 128, "out of memory");
    return keep(t, out, free);
}
static const char *hex(task *t, const git_oid *id) {
    char out[GIT_OID_HEXSZ + 1];
    return text(t, "%s", git_oid_tostr(out, sizeof out, id));
}
static git_object *find(task *t, const char *spec, git_object_t type) {
    git_object *raw = NULL, *out = NULL;
    if (git_revparse_single(&raw, t->repo, spec)) return NULL;
    keep(t, raw, drop_object);
    if (type == GIT_OBJECT_ANY) return raw;
    return git_object_peel(&out, raw, type) ? NULL : keep(t, out, drop_object);
}
static git_object *need(task *t, const char *spec, git_object_t type) {
    git_object *out = find(t, spec, type);
    if (!out) refuse(t, 128, "bad revision");
    return out;
}
static git_index *use_index(task *t) {
    git_index *index = NULL;
    if (t->index) {
        ok(t, git_index_open(&index, t->index), "index");
        keep(t, index, drop_index);
        ok(t, git_repository_set_index(t->repo, index), "index");
        return index;
    }
    ok(t, git_repository_index(&index, t->repo), "index");
    return keep(t, index, drop_index);
}

static void check_name(task *t) {
    int valid = 0;
    ok(t, git_reference_name_is_valid(&valid, t->arg[0]), "name");
    if (!valid) end(t, 1);
}
static void revision(task *t) {
    git_object *object = find(t, t->arg[0], GIT_OBJECT_ANY);
    if (!object) end(t, 1);
    fprintf(t->out, "%s\n", hex(t, git_object_id(object)));
}

static git_config *local_config(task *t) {
    git_config *config = NULL;
    ok(t, git_repository_config(&config, t->repo), "config");
    return keep(t, config, drop_config);
}
static void config_get(task *t) {
    git_buf *value = calloc(1, sizeof *value);
    if (!value) refuse(t, 128, "out of memory");
    keep(t, value, drop_text);
    int rc = git_config_get_string_buf(value, local_config(t), t->arg[0]);
    if (rc == GIT_ENOTFOUND) end(t, 1);
    ok(t, rc, "config");
    fprintf(t->out, "%s\n", value->ptr);
}
static void config_set(task *t) {
    git_config *config = local_config(t);
    live(t);
    ok(t, git_config_set_string(config, t->arg[0], t->arg[1]), "config");
}
static void config_unset(task *t) {
    git_config *config = local_config(t);
    live(t);
    int rc = git_config_delete_entry(config, t->arg[0]);
    if (rc == GIT_ENOTFOUND) end(t, 5);
    ok(t, rc, "config");
}

static git_status_list *status_of(task *t, git_repository *repo, unsigned flags) {
    git_status_options options;
    git_status_list *list = NULL;
    ok(t, git_status_options_init(&options, GIT_STATUS_OPTIONS_VERSION), "status");
    options.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED | GIT_STATUS_OPT_RENAMES_HEAD_TO_INDEX |
        GIT_STATUS_OPT_SORT_CASE_SENSITIVELY | flags;
    ok(t, git_status_list_new(&list, repo, &options), "status");
    return keep(t, list, drop_status);
}
// Changed, untracked and ignored rows, in Git's order. An unreadable entry
// must never look clean.
static void status_print(task *t, unsigned flags, int nul) {
    git_status_list *list = status_of(t, t->repo, flags);
    char stop = nul ? 0 : '\n';
    for (int pass = 0; pass < 3; pass++) for (size_t i = 0; i < git_status_list_entrycount(list); i++) {
        const git_status_entry *e = git_status_byindex(list, i);
        unsigned s = e->status;
        int kind = s & GIT_STATUS_IGNORED ? 2 : s == GIT_STATUS_WT_NEW ? 1 : 0;
        if (kind != pass || s == GIT_STATUS_CURRENT) continue;
        if (s & GIT_STATUS_WT_UNREADABLE) refuse(t, 128, "unreadable file");
        char x = kind == 1 ? '?' : kind == 2 ? '!' : ' ', y = x;
        if (!kind) {
            x = s & GIT_STATUS_INDEX_NEW ? 'A' : s & GIT_STATUS_INDEX_MODIFIED ? 'M' : s & GIT_STATUS_INDEX_DELETED ? 'D' :
                s & GIT_STATUS_INDEX_RENAMED ? 'R' : s & GIT_STATUS_INDEX_TYPECHANGE ? 'T' : ' ';
            y = s & GIT_STATUS_WT_MODIFIED ? 'M' : s & GIT_STATUS_WT_DELETED ? 'D' : s & GIT_STATUS_WT_TYPECHANGE ? 'T' : ' ';
            if (s & GIT_STATUS_CONFLICTED) x = y = 'U';
        }
        const git_diff_delta *d = e->index_to_workdir ? e->index_to_workdir : e->head_to_index;
        const char *path = d->new_file.path ? d->new_file.path : d->old_file.path;
        fprintf(t->out, "%c%c %s%c", x, y, path, stop);
        if (x == 'R') fprintf(t->out, "%s%c", e->head_to_index->old_file.path, stop);
    }
}
static void status_all(task *t) {
    status_print(t, GIT_STATUS_OPT_RECURSE_UNTRACKED_DIRS | GIT_STATUS_OPT_INCLUDE_IGNORED | GIT_STATUS_OPT_RECURSE_IGNORED_DIRS, 1);
}
static void status_nul(task *t) { status_print(t, 0, 1); }
// Callers only ask whether this output is empty, so names stay unquoted.
static void status_lines(task *t) { status_print(t, 0, 0); }

static void attributes(task *t) {
    git_index *index = use_index(t);
    for (size_t i = 0; i < git_index_entrycount(index); i++) {
        const char *path = git_index_get_byindex(index, i)->path, *name = strrchr(path, '/');
        if (!strcmp(name ? name + 1 : path, ".gitattributes")) fprintf(t->out, "%s%c", path, 0);
    }
}

// Remove a directory without following links or crossing a mount. Leave the
// checkout's link to its repository for last, so a failure stays repairable.
static int clear(int dir, dev_t device, int top) {
    int fd = dup(dir);
    DIR *list = fd < 0 ? NULL : fdopendir(fd);
    if (!list) { if (fd >= 0) close(fd); return -1; }
    int rc = 0;
    struct dirent *item;
    while (!rc && (errno = 0, item = readdir(list))) {
        const char *name = item->d_name;
        struct stat st;
        if (!strcmp(name, ".") || !strcmp(name, "..") || (top && !strcmp(name, ".git"))) continue;
        if (fstatat(dir, name, &st, AT_SYMLINK_NOFOLLOW)) { rc = errno == ENOENT ? 0 : -1; continue; }
        if (!S_ISDIR(st.st_mode)) { rc = unlinkat(dir, name, 0) && errno != ENOENT ? -1 : 0; continue; }
        int child = openat(dir, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
        rc = child < 0 || st.st_dev != device || clear(child, device, 0) || unlinkat(dir, name, AT_REMOVEDIR) ? -1 : 0;
        if (child >= 0) close(child);
    }
    if (!rc && errno) rc = -1;
    closedir(list);
    return rc;
}
static int discard(const char *path) {
    struct stat st;
    int dir = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dir < 0) return -1;
    int rc = fstat(dir, &st) || clear(dir, st.st_dev, 1) || (unlinkat(dir, ".git", 0) && errno != ENOENT) ? -1 : 0;
    close(dir);
    return rc || rmdir(path) ? -1 : 0;
}
static int write_line(const char *path, const char *line) {
    char temp[4200];
    if (snprintf(temp, sizeof temp, "%s.lock", path) >= (int)sizeof temp) return -1;
    int fd = open(temp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0666);
    FILE *file = fd < 0 ? NULL : fdopen(fd, "w");
    if (!file) { if (fd >= 0) { close(fd); unlink(temp); } return -1; }
    int bad = fprintf(file, "%s\n", line) < 0;
    bad |= fclose(file) != 0;
    if (bad || rename(temp, path)) { unlink(temp); return -1; }
    return 0;
}
static int points(const char *file, const char *want) {
    char line[4200];
    int fd = open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    ssize_t n = fd < 0 ? -1 : read(fd, line, sizeof line);
    if (fd >= 0) close(fd);
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '/')) n--;
    return n > 0 && (size_t)n == strlen(want) && !memcmp(line, want, (size_t)n);
}
static int move_new(const char *from, const char *to) {
#ifdef __APPLE__
    return renamex_np(from, to, RENAME_EXCL);
#else
    return renameat2(AT_FDCWD, from, AT_FDCWD, to, RENAME_NOREPLACE);
#endif
}
static const char *admin_dir(task *t, const char *name) {
    return text(t, "%sworktrees/%s", git_repository_commondir(t->repo), name);
}
static git_worktree *registered(task *t, const char *path, const char **admin) {
    git_strarray *names = calloc(1, sizeof *names);
    if (!names) refuse(t, 128, "out of memory");
    keep(t, names, drop_names);
    ok(t, git_worktree_list(names, t->repo), "worktrees");
    for (size_t i = 0; i < names->count; i++) {
        git_worktree *tree = NULL;
        if (git_worktree_lookup(&tree, t->repo, names->strings[i])) continue;
        keep(t, tree, drop_tree);
        if (strcmp(git_worktree_path(tree), path)) continue;
        *admin = admin_dir(t, names->strings[i]);
        int locked = git_worktree_is_locked(NULL, tree);
        ok(t, locked, "lock");
        if (locked) refuse(t, 128, "locked working tree");
        ok(t, git_worktree_validate(tree), "worktree");
        return tree;
    }
    refuse(t, 128, "not a working tree");
}

static int checkout_going(git_checkout_notify_t why, const char *path, const git_diff_file *base,
                          const git_diff_file *target, const git_diff_file *disk, void *data) {
    (void)why; (void)path; (void)base; (void)target; (void)disk;
    // git_worktree_add takes a positive answer for success.
    return atomic_load(&((task *)data)->stop) ? GIT_EUSER : 0;
}
static void tree_add(task *t, git_reference *branch, const char *path) {
    struct stat st;
    if (*path != '/' || !lstat(path, &st) || errno != ENOENT) refuse(t, 128, "destination already exists");
    const char *base = strrchr(path, '/') + 1, *name = base, *admin = admin_dir(t, name);
    for (int i = 1; !lstat(admin, &st); i++) {
        if (i > 1000) refuse(t, 128, "no free worktree name");
        name = text(t, "%s%d", base, i);
        admin = admin_dir(t, name);
    }
    git_worktree_add_options options;
    git_worktree *tree = NULL;
    ok(t, git_worktree_add_options_init(&options, GIT_WORKTREE_ADD_OPTIONS_VERSION), "worktree");
    options.ref = branch;
    options.checkout_options.checkout_strategy = GIT_CHECKOUT_FORCE;
    options.checkout_options.notify_flags = GIT_CHECKOUT_NOTIFY_ALL;
    options.checkout_options.notify_cb = checkout_going;
    options.checkout_options.notify_payload = t;
    int rc = git_worktree_add(&tree, t->repo, name, path, &options);
    if (!rc) keep(t, tree, drop_tree);
    // libgit2 links by absolute path. Git stores this relative one.
    if (rc || write_line(text(t, "%s/commondir", admin), "../..") ||
        write_line(text(t, "%s/gitdir", admin), text(t, "%s/.git", path)) ||
        write_line(text(t, "%s/.git", path), text(t, "gitdir: %s", admin))) {
        // Like Git, take back a half made checkout. Anything that does not
        // name the other half came from someone else and stays.
        const char *link = text(t, "%s/.git", path), *back = text(t, "%s/gitdir", admin);
        if (points(link, text(t, "gitdir: %s", admin))) discard(path);
        else rmdir(path);
        if (lstat(path, &st) && points(back, link)) discard(admin);
        refuse(t, atomic_load(&t->stop) ? -1 : 128, "cannot add working tree");
    }
}
static void tree_add_new(task *t) {
    git_reference *branch = NULL;
    git_object *commit = need(t, t->arg[2], GIT_OBJECT_COMMIT);
    live(t);
    ok(t, git_branch_create(&branch, t->repo, t->arg[0], (git_commit *)commit, 0), "branch");
    tree_add(t, keep(t, branch, drop_ref), t->arg[1]);
}
static void tree_add_old(task *t) {
    git_reference *branch = NULL;
    ok(t, git_branch_lookup(&branch, t->repo, t->arg[1], GIT_BRANCH_LOCAL), "branch");
    keep(t, branch, drop_ref);
    live(t);
    tree_add(t, branch, t->arg[0]);
}
static void tree_move(task *t) {
    const char *from = t->arg[0], *to = t->arg[1], *admin = NULL;
    registered(t, from, &admin);
    const char *link = text(t, "%s/gitdir", admin), *next = text(t, "%s/.git", to);
    if (*to != '/') refuse(t, 128, "relative destination");
    live(t);
    if (move_new(from, to)) refuse(t, 128, "cannot move working tree");
    if (write_line(link, next)) {
        move_new(to, from);
        refuse(t, 128, "cannot update worktree link");
    }
}
static void remove_checkout(task *t, int force) {
    const char *path = t->arg[0], *admin = NULL;
    git_worktree *tree = registered(t, path, &admin);
    if (!force) {
        git_repository *inside = NULL;
        ok(t, git_repository_open_from_worktree(&inside, tree), "worktree");
        git_config *config = NULL;
        int rc = git_repository_config(&config, t->repo) || git_repository_set_config(inside, config);
        git_config_free(config);
        git_status_options options;
        git_status_list *list = NULL;
        if (!rc) rc = git_status_options_init(&options, GIT_STATUS_OPTIONS_VERSION);
        if (!rc) {
            options.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED;
            rc = git_status_list_new(&list, inside, &options);
        }
        size_t rows = rc ? 0 : git_status_list_entrycount(list);
        git_status_list_free(list);
        git_repository_free(inside);
        ok(t, rc ? -1 : 0, "status");
        if (rows) refuse(t, 128, "working tree contains modified or untracked files, use --force to delete it");
    }
    live(t);
    if (discard(path)) refuse(t, 128, "failed to delete working tree");
    git_worktree_prune_options options;
    ok(t, git_worktree_prune_options_init(&options, GIT_WORKTREE_PRUNE_OPTIONS_VERSION), "worktree");
    ok(t, git_worktree_prune(tree, &options), "worktree");
    // Git drops the folder of linked worktrees with the last of them.
    rmdir(text(t, "%sworktrees", git_repository_commondir(t->repo)));
}
static void tree_remove(task *t) { remove_checkout(t, 0); }
static void tree_discard(task *t) { remove_checkout(t, 1); }

static int by_name(const void *a, const void *b) { return strcmp(*(char *const *)a, *(char *const *)b); }
static void each_ref(task *t, const char *prefix, int (*show)(task *, git_reference *)) {
    git_strarray *names = calloc(1, sizeof *names);
    if (!names) refuse(t, 128, "out of memory");
    keep(t, names, drop_names);
    ok(t, git_reference_list(names, t->repo), "refs");
    if (names->count) qsort(names->strings, names->count, sizeof *names->strings, by_name);
    for (size_t i = 0; i < names->count; i++) {
        git_reference *ref = NULL;
        if (strncmp(names->strings[i], prefix, strlen(prefix))) continue;
        int rc = git_reference_lookup(&ref, t->repo, names->strings[i]);
        if (rc == GIT_ENOTFOUND) continue;
        ok(t, rc, "ref");
        if (show(t, keep(t, ref, drop_ref))) return;
        live(t);
    }
}
static int show_target(task *t, git_reference *ref) {
    fprintf(t->out, "%s\n", git_reference_type(ref) == GIT_REFERENCE_SYMBOLIC ? git_reference_symbolic_target(ref) : "");
    return 0;
}
static void remote_heads(task *t) { each_ref(t, "refs/remotes/", show_target); }
static int show_holder(task *t, git_reference *ref) {
    git_object *tip = NULL;
    if (git_reference_peel(&tip, ref, GIT_OBJECT_COMMIT)) return 0;
    keep(t, tip, drop_object);
    int holds = git_oid_equal(git_object_id(tip), &t->want) ? 1 : git_graph_descendant_of(t->repo, git_object_id(tip), &t->want);
    ok(t, holds, "history");
    if (holds) fprintf(t->out, "%s\n", git_reference_name(ref));
    return holds;
}
static void holder(task *t) {
    git_oid_cpy(&t->want, git_object_id(need(t, t->arg[0], GIT_OBJECT_COMMIT)));
    each_ref(t, "refs/", show_holder);
}
static int show_archive(task *t, git_reference *ref) {
    git_object *object = NULL;
    ok(t, git_reference_peel(&object, ref, GIT_OBJECT_ANY), "ref");
    keep(t, object, drop_object);
    fprintf(t->out, "%s%c%s%c", git_reference_name(ref), 0, hex(t, git_object_id(object)), 0);
    if (git_object_type(object) == GIT_OBJECT_COMMIT) {
        git_commit *commit = (git_commit *)object;
        for (unsigned i = 0; i < git_commit_parentcount(commit); i++)
            fprintf(t->out, "%s%s", i ? " " : "", hex(t, git_commit_parent_id(commit, i)));
        fprintf(t->out, "%c%s%c\n", 0, git_commit_message(commit), 0);
    } else fprintf(t->out, "%c%c\n", 0, 0);
    return 0;
}
static void archives(task *t) { each_ref(t, "refs/openchamber/archive/", show_archive); }

static git_reference *direct(task *t, const char *name) {
    git_reference *ref = NULL;
    if (strncmp(name, "refs/", 5)) refuse(t, 128, "refusing to update ref with bad name");
    int rc = git_reference_lookup(&ref, t->repo, name);
    if (rc == GIT_ENOTFOUND) return NULL;
    ok(t, rc, "ref");
    keep(t, ref, drop_ref);
    if (git_reference_type(ref) != GIT_REFERENCE_DIRECT) refuse(t, 128, "symbolic ref");
    return ref;
}
static void ref_store(task *t, const char *old) {
    git_reference *made = NULL;
    git_object *object = need(t, t->arg[1], GIT_OBJECT_ANY);
    direct(t, t->arg[0]);
    live(t);
    git_oid expected;
    int rc = old && *old && git_oid_fromstr(&expected, old) ? -1 :
        old && *old ? git_reference_create_matching(&made, t->repo, t->arg[0], git_object_id(object), 1, &expected, NULL) :
        git_reference_create(&made, t->repo, t->arg[0], git_object_id(object), !old, NULL);
    git_reference_free(made);
    if (rc) refuse(t, 128, "cannot lock ref");
}
static void ref_set(task *t) { ref_store(t, NULL); }
static void ref_swap(task *t) { ref_store(t, t->arg[2]); }
static void ref_delete(task *t) {
    git_reference *ref = direct(t, t->arg[0]);
    git_oid want;
    if (!ref || git_oid_fromstr(&want, t->arg[1]) || !git_oid_equal(&want, git_reference_target(ref))) refuse(t, 1, "cannot lock ref");
    live(t);
    // libgit2 compares the old value again under the ref lock.
    if (git_reference_delete(ref)) refuse(t, 1, "cannot lock ref");
}

static void read_tree(task *t) {
    git_object *tree = need(t, t->arg[0], GIT_OBJECT_TREE);
    git_index *index = use_index(t);
    live(t);
    ok(t, git_index_read_tree(index, (git_tree *)tree), "read-tree");
    ok(t, git_index_write(index), "index");
}
static void write_tree(task *t) {
    git_oid id;
    ok(t, git_index_write_tree(&id, use_index(t)), "write-tree");
    fprintf(t->out, "%s\n", hex(t, &id));
}
typedef struct { task *t; int modes; } listing;
static int list_entry(const char *root, const git_tree_entry *e, void *data) {
    listing *list = data;
    git_object_t type = git_tree_entry_type(e);
    char id[GIT_OID_HEXSZ + 1];
    if (type == GIT_OBJECT_TREE) return 0;
    if (list->modes) fprintf(list->t->out, "%06o\n", git_tree_entry_filemode_raw(e));
    else fprintf(list->t->out, "%06o %s %s\t%s%s%c", git_tree_entry_filemode_raw(e), git_object_type2string(type),
        git_oid_tostr(id, sizeof id, git_tree_entry_id(e)), root, git_tree_entry_name(e), 0);
    return 0;
}
static void list_tree(task *t, int modes) {
    listing list = {t, modes};
    git_object *tree = need(t, t->arg[0], GIT_OBJECT_TREE);
    ok(t, git_tree_walk((git_tree *)tree, GIT_TREEWALK_PRE, list_entry, &list), "ls-tree");
}
static void tree_entries(task *t) { list_tree(t, 0); }
static void tree_modes(task *t) { list_tree(t, 1); }
static void index_info(task *t) {
    git_index *index = use_index(t);
    for (char *row = t->input, *stop = t->input + t->bytes; row < stop; row += strlen(row) + 1) {
        unsigned mode;
        char id[GIT_OID_HEXSZ + 1];
        char *path = strchr(row, '\t');
        git_index_entry entry = {0};
        if (!path || sscanf(row, "%o %*15s %40s", &mode, id) != 2 || git_oid_fromstr(&entry.id, id)) refuse(t, 128, "malformed index info");
        entry.mode = mode;
        entry.path = path + 1;
        ok(t, git_index_add(index, &entry), "index");
    }
    ok(t, git_index_write(index), "index");
}
static int adding(const char *path, const char *spec, void *data) {
    (void)path; (void)spec;
    return atomic_load(&((task *)data)->stop) ? -1 : 0;
}
static void add_all(task *t) {
    git_index *index = use_index(t);
    char *every = "*";
    git_strarray paths = {&every, 1};
    ok(t, git_index_add_all(index, &paths, GIT_INDEX_ADD_DEFAULT, adding, t), "add");
    ok(t, git_index_write(index), "index");
}
static void commit(task *t, int parents, const char *message) {
    const git_commit *list[2];
    git_signature *person = NULL;
    git_oid id;
    if (!t->identity) refuse(t, 128, "identity unknown");
    ok(t, git_signature_now(&person, "OpenChamber", "snapshot@openchamber.local"), "identity");
    keep(t, person, drop_person);
    git_object *tree = need(t, t->arg[0], GIT_OBJECT_TREE);
    for (int i = 0; i < parents; i++) list[i] = (git_commit *)need(t, t->arg[i + 1], GIT_OBJECT_COMMIT);
    ok(t, git_commit_create(&id, t->repo, NULL, person, person, NULL, text(t, "%s\n", message),
        (git_tree *)tree, (size_t)parents, list), "commit-tree");
    fprintf(t->out, "%s\n", hex(t, &id));
}
static void commit_one(task *t) { commit(t, 1, t->arg[2]); }
static void commit_two(task *t) { commit(t, 2, t->arg[3]); }

// A lone ? stands for any one argument. The first match wins.
static const struct { const char *shape; void (*run)(task *); } commands[] = {
    {"check-ref-format ?", check_name},
    {"rev-parse --verify --quiet --end-of-options ?", revision},
    {"config --get ?", config_get},
    {"config --unset ?", config_unset},
    {"config branch.? ?", config_set},
    {"--no-optional-locks status --porcelain --untracked-files=all --ignored -z", status_all},
    {"status --porcelain -z", status_nul},
    {"status --porcelain --ignore-submodules=none", status_lines},
    {"ls-files -z -- .gitattributes :(glob)**/.gitattributes", attributes},
    {"worktree add --quiet -b ? -- ? ?", tree_add_new},
    {"worktree add --quiet -- ? ?", tree_add_old},
    {"worktree move -- ? ?", tree_move},
    {"worktree remove -- ?", tree_remove},
    {"worktree remove --force -- ?", tree_discard},
    {"for-each-ref --format=%(symref) refs/remotes/", remote_heads},
    {"for-each-ref --count=1 --format=%(refname) --contains ?", holder},
    {"for-each-ref --format=%(refname)%00%(objectname)%00%(parent)%00%(contents)%00 refs/openchamber/archive/", archives},
    {"update-ref -d ? ?", ref_delete},
    {"update-ref ? ?", ref_set},
    {"update-ref ? ? ?", ref_swap},
    {"read-tree ?", read_tree},
    {"write-tree", write_tree},
    {"ls-tree -r -z ?", tree_entries},
    {"ls-tree -r --format=%(objectmode) ?", tree_modes},
    {"update-index -z --index-info", index_info},
    {"add -A", add_all},
    {"commit-tree ? -p ? -m ?", commit_one},
    {"commit-tree ? -p ? -p ? -m ?", commit_two},
};
static int matches(task *t, const char *shape, size_t len) {
    const char *arg = t->args, *stop = t->args + len;
    int n = 0;
    while (*shape) {
        size_t word = strcspn(shape, " ");
        if (arg == stop) return 0;
        if (!strcmp(shape, "PATHS")) {
            t->paths = arg;
            t->limit = stop;
            for (; arg < stop; arg += strlen(arg) + 1)
                if (strncmp(arg, ":(literal)", 10) || !arg[10]) return 0;
            return 1;
        }
        if (shape[word - 1] == '?') {
            // Only a shape's own words may be options.
            if (strncmp(arg, shape, word - 1) || (word == 1 && *arg == '-' && strcmp(shape, "?"))) return 0;
            t->arg[n++] = arg;
        } else if (strlen(arg) != word || memcmp(arg, shape, word)) return 0;
        arg += strlen(arg) + 1;
        shape += word + (shape[word] == ' ');
    }
    return arg == stop;
}

// Resolve untracked names through status so ignored files and nested
// repositories cannot become additions merely by naming them.
static int local_untracked(task *t, const char *name) {
    git_status_options options;
    git_status_list *list = NULL;
    ok(t, git_status_options_init(&options, GIT_STATUS_OPTIONS_VERSION), "status");
    options.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED | GIT_STATUS_OPT_RECURSE_UNTRACKED_DIRS |
        GIT_STATUS_OPT_DISABLE_PATHSPEC_MATCH;
    char *path = (char *)name;
    options.pathspec = (git_strarray){&path, 1};
    ok(t, git_status_list_new(&list, t->repo, &options), "status");
    int found = 0;
    for (size_t i = 0; i < git_status_list_entrycount(list); i++) {
        const git_status_entry *e = git_status_byindex(list, i);
        if (e->status & GIT_STATUS_WT_NEW && !strcmp(name, e->index_to_workdir->new_file.path)) found = 1;
    }
    git_status_list_free(list);
    return found;
}

static void local_add(task *t) {
    git_index *index = use_index(t);
    for (const char *p = t->paths; p < t->limit; p += strlen(p) + 1) {
        const char *name = p + 10;
        const git_index_entry *entry = git_index_get_bypath(index, name, 0);
        if (entry && (strcmp(entry->path, name) || entry->mode == GIT_FILEMODE_COMMIT))
            refuse(t, 1, "unsupported index entry");
        if (!entry && !local_untracked(t, name)) refuse(t, 1, "unavailable file");
        struct stat st;
        char *path = text(t, "%s/%s", t->root, name);
        for (char *part = path + strlen(t->root) + 1; (part = strchr(part, '/')); part++) {
            *part = 0;
            int rc = lstat(path, &st);
            *part = '/';
            if (rc && errno == ENOENT) break;
            if (rc || !S_ISDIR(st.st_mode)) refuse(t, 1, "unsupported parent directory");
        }
        if (lstat(path, &st)) {
            if (!entry || errno != ENOENT) refuse(t, 1, "unavailable file");
            ok(t, git_index_remove_bypath(index, name), "remove");
        } else {
            if (!S_ISREG(st.st_mode) && !S_ISLNK(st.st_mode)) refuse(t, 1, "unsupported file");
            const char *filter = NULL;
            ok(t, git_attr_get(&filter, t->repo, GIT_ATTR_CHECK_NO_SYSTEM, name, "filter"), "attributes");
            if (!GIT_ATTR_IS_UNSPECIFIED(filter) && !GIT_ATTR_IS_FALSE(filter)) refuse(t, 1, "unsupported filter");
            size_t expected = git_index_entrycount(index) + !entry;
            ok(t, git_index_add_bypath(index, name), "add");
            // A file/directory replacement can silently evict other paths.
            if (git_index_entrycount(index) != expected) refuse(t, 1, "overlapping paths");
        }
    }
    live(t);
    ok(t, git_index_write(index), "index");
}

static void local_paths(task *t) {
    git_index *index = use_index(t);
    int resolve = !strcmp(t->args + sizeof("ls-files") + sizeof("-z"), "--cached");
    int staged = !strcmp(t->args + sizeof("ls-files"), "--stage");
    for (const char *p = t->paths; p < t->limit; p += strlen(p) + 1) {
        const char *name = p + 10;
        const git_index_entry *e = git_index_get_bypath(index, name, 0);
        if (e && strcmp(e->path, name)) refuse(t, 1, "ambiguous path");
        if (e && staged) fprintf(t->out, "%06o blob %s\t", e->mode, hex(t, &e->id));
        if (e || (resolve && (find(t, text(t, "HEAD:%s", name), GIT_OBJECT_BLOB) || local_untracked(t, name))))
            fprintf(t->out, "%s%c", name, 0);
    }
}
static void local_remove(task *t) {
    if (!t->index) refuse(t, 1, "private index required");
    git_index *index = use_index(t);
    for (char *p = t->input; p < t->input + t->bytes; p += strlen(p) + 1)
        ok(t, git_index_remove_bypath(index, p), "remove");
    ok(t, git_index_write(index), "index");
}
static void local_status(task *t) { status_print(t, GIT_STATUS_OPT_RECURSE_UNTRACKED_DIRS, 1); }
static void no_global(task *t) { end(t, 1); }
static void drop_diff(void *p) { git_diff_free(p); }
static void drop_stats(void *p) { git_diff_stats_free(p); }
static void local_commit(task *t) {
    git_signature *who = NULL;
    git_reference *head = NULL;
    git_oid tree_id, id;
    git_diff *diff = NULL;
    git_diff_stats *stats = NULL;
    if (!t->arg[0][strspn(t->arg[0], " \r\n\t")]) refuse(t, 1, "empty message");
    ok(t, git_signature_default(&who, t->repo), "identity");
    keep(t, who, drop_person);
    ok(t, git_repository_head(&head, t->repo), "head");
    keep(t, head, drop_ref);
    if (!git_reference_is_branch(head)) refuse(t, 1, "branch required");
    const git_commit *parent = (git_commit *)need(t, "HEAD", GIT_OBJECT_COMMIT);
    if (!git_oid_equal(git_reference_target(head), git_commit_id(parent))) refuse(t, 1, "head changed");
    git_tree *before = (git_tree *)need(t, hex(t, git_commit_tree_id(parent)), GIT_OBJECT_TREE);
    git_index *index = use_index(t);
    if (t->paths) {
        // Without stageFiles the caller sends a literal path commit after add.
        git_index *selected = NULL;
        ok(t, git_index_new(&selected), "index");
        keep(t, selected, drop_index);
        ok(t, git_index_read_tree(selected, before), "read-tree");
        for (const char *p = t->paths; p < t->limit; p += strlen(p) + 1) {
            const char *name = p + 10;
            const git_index_entry *entry = git_index_get_bypath(index, name, 0);
            if (entry) ok(t, git_index_add(selected, entry), "index");
            else ok(t, git_index_remove_bypath(selected, name), "remove");
        }
        index = selected;
    }
    ok(t, git_index_write_tree_to(&tree_id, index, t->repo), "tree");
    git_tree *tree = (git_tree *)need(t, hex(t, &tree_id), GIT_OBJECT_TREE);
    ok(t, git_diff_tree_to_tree(&diff, t->repo, before, tree, NULL), "diff");
    keep(t, diff, drop_diff);
    if (!git_diff_num_deltas(diff)) refuse(t, 1, "nothing to commit");
    ok(t, git_diff_get_stats(&stats, diff), "stats");
    keep(t, stats, drop_stats);
    char *message = text(t, "%s\n", t->arg[0]);
    live(t);
    ok(t, git_commit_create(&id, t->repo, "HEAD", who, who, NULL, message, tree, 1, &parent), "commit");
    char hash[GIT_OID_HEXSZ + 1];
    fprintf(t->out, "[%s %s]\n %zu files changed, %zu insertions(+), %zu deletions(-)\n",
        git_reference_shorthand(head), git_oid_tostr(hash, sizeof hash, &id),
        git_diff_stats_files_changed(stats), git_diff_stats_insertions(stats), git_diff_stats_deletions(stats));
}
static void local_check(task *t) {
    if (git_repository_state(t->repo) != GIT_REPOSITORY_STATE_NONE) refuse(t, 1, "operation in progress");
    git_config *config = local_config(t);
    git_config_entry *entry = NULL;
    int rc;
    const char *keys[] = {"core.hooksPath", "commit.gpgSign", "extensions.worktreeConfig", "i18n.commitEncoding"};
    for (size_t i = 0; i < sizeof keys / sizeof *keys; i++) {
        rc = git_config_get_entry(&entry, config, keys[i]);
        if (!rc) git_config_entry_free(entry);
        if (rc != GIT_ENOTFOUND) refuse(t, 1, "unsupported commit configuration");
    }
    struct stat st;
    const char *common = git_repository_commondir(t->repo);
    const char *hooks[] = {"pre-commit", "prepare-commit-msg", "commit-msg", "post-commit", "reference-transaction"};
    for (size_t i = 0; i < sizeof hooks / sizeof *hooks; i++)
        if (!lstat(text(t, "%shooks/%s", common, hooks[i]), &st) || errno != ENOENT) refuse(t, 1, "commit hook");
    git_index *index = NULL;
    ok(t, git_repository_index(&index, t->repo), "index");
    keep(t, index, drop_index);
    if (git_index_has_conflicts(index)) refuse(t, 1, "unmerged index");
}
static void select_local(task *t, size_t len) {
    static const struct { const char *shape; void (*run)(task *); int temporary; } local[] = {
        {"config --local --get ?", config_get, 0},
        {"config --global --get ?", no_global, 0},
        {"ls-files -z --cached --others -- PATHS", local_paths, 0},
        {"status --porcelain -u -z", local_status, 0},
        {"add -- PATHS", local_add, 0},
        {"rev-parse --verify --quiet ?", revision, 0},
        {"read-tree ?", read_tree, 1},
        {"ls-files -z -- PATHS", local_paths, 1},
        {"ls-files --stage -z -- PATHS", local_paths, 0},
        {"update-index --force-remove -z --stdin", local_remove, 1},
        {"update-index -z --index-info", index_info, 1},
        {"-c core.abbrev=40 commit -m ?", local_commit, 1},
        {"-c core.abbrev=40 commit -m ?", local_commit, 0},
        {"-c core.abbrev=40 commit -m ? -- PATHS", local_commit, 0},
    };
    for (size_t i = 0; i < sizeof local / sizeof *local; i++)
        if (local[i].temporary == !!t->index && matches(t, local[i].shape, len)) {
            t->run = local[i].run;
            return;
        }
}

static void prepare(task *t) {
    git_config *config = NULL;
    // Bind this exact checkout, then forget user and system configuration.
    ok(t, git_repository_open_ext(&t->repo, t->root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL), "repository");
    ok(t, git_config_new(&config), "config");
    int rc = git_config_add_file_ondisk(config, text(t, "%sconfig", git_repository_commondir(t->repo)), GIT_CONFIG_LEVEL_LOCAL, t->repo, 0);
    if (!rc) rc = git_repository_set_config(t->repo, config);
    git_config_free(config);
    ok(t, rc, "config");
    while (t->count) { held h = t->items[--t->count]; h.release(h.item); }
}
static void *work(void *data) {
    task *t = data;
    if (!setjmp(t->leave)) {
        live(t);
        prepare(t);
        if (t->identity == -1) local_check(t);
        t->run(t);
    }
    while (t->count) { held h = t->items[--t->count]; h.release(h.item); }
    free(t->items);
    git_repository_free(t->repo);
    if (fclose(t->out) || t->size > 16777216) t->code = -1;
    atomic_store(&t->done, 1);
    return NULL;
}
static void release(task *t) {
    free(t->text);
    free(t->root);
    free(t->args);
    free(t->index);
    free(t->input);
    free(t);
    git_libgit2_shutdown();
}
static void *engine_start(const char *root, const char *args, uint64_t len, const char *input,
                          uint64_t bytes, const char *index, int identity) {
    if (git_libgit2_init() < 0) return NULL;
    task *t = calloc(1, sizeof *t);
    if (!t) { git_libgit2_shutdown(); return NULL; }
    t->root = strdup(root);
    t->args = malloc(len);
    t->index = index ? strdup(index) : NULL;
    t->input = malloc(bytes + 1);
    if (!t->root || !t->args || !t->input || (index && !t->index)) goto no;
    memcpy(t->args, args, len);
    if (bytes) memcpy(t->input, input, bytes);
    t->input[bytes] = 0;
    t->bytes = bytes;
    t->identity = identity;
    if (identity == -1) select_local(t, len);
    else for (size_t i = 0; i < sizeof commands / sizeof *commands && !t->run; i++)
        if (matches(t, commands[i].shape, len)) t->run = commands[i].run;
    if (!t->run || !(t->out = open_memstream(&t->text, &t->size))) goto no;
    sigset_t every, before;
    sigfillset(&every);
    pthread_sigmask(SIG_SETMASK, &every, &before);
    int failed = pthread_create(&t->thread, NULL, work, t);
    pthread_sigmask(SIG_SETMASK, &before, NULL);
    if (!failed) return t;
    fclose(t->out);
no:
    release(t);
    return NULL;
}
static int engine_step(void *data) {
    task *t = data;
    for (int i = 0; i < 40; i++) {
        if (atomic_load(&t->done)) return t->code;
        nanosleep(&(struct timespec){0, 250000}, NULL);
    }
    return -2;
}
static const char *engine_read(void *data, int field, size_t *size) {
    task *t = data;
    *size = field ? strlen(t->message) : t->size;
    return field ? t->message : t->text;
}
static void engine_stop(void *data) {
    task *t = data;
    atomic_store(&t->stop, 1);
    pthread_join(t->thread, NULL);
    release(t);
}

static const tree_engine engine = {engine_start, engine_step, engine_read, engine_stop};
__attribute__((constructor)) static void enable(void) { tree_git = &engine; }
#endif
