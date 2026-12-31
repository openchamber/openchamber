#include <git2.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>

// Only ordinary files and directories. TREE has no filter, LFS or
// submodule bootstrap executor for this operation.
static int plain_entry(const char *root, const git_tree_entry *entry, void *unused) {
    (void)root;
    (void)unused;
    const char *name = git_tree_entry_name(entry);
    git_filemode_t mode = git_tree_entry_filemode(entry);
    if (!strcasecmp(name, ".gitattributes") || !strcasecmp(name, ".gitmodules") ||
        !strcasecmp(name, ".git")) return -1;
    return mode == GIT_FILEMODE_TREE || mode == GIT_FILEMODE_BLOB ||
        mode == GIT_FILEMODE_BLOB_EXECUTABLE ? 0 : -1;
}

static int absent(const char *path) {
    struct stat st;
    return lstat(path, &st) < 0 && errno == ENOENT;
}

static int owned_directory(const char *path) {
    struct stat st;
    return !lstat(path, &st) && S_ISDIR(st.st_mode) && st.st_uid == geteuid() && !(st.st_mode & 022);
}

static int new_ref_path(const char *common, const char *prefix, const char *branch) {
    char file[4096];
    int n = snprintf(file, sizeof file, "%s%s%s", common, prefix, branch);
    if (n < 0 || (size_t)n >= sizeof file) return 0;
    for (char *p = file + strlen(common); *p; ++p) {
        if (*p != '/') continue;
        *p = 0;
        if (!owned_directory(file)) return absent(file);
        *p = '/';
    }
    return absent(file);
}

// libgit2 1.7 emits an absolute commondir and a trailing slash on gitdir.
// Only rewrite the two exact freshly generated values to TREE's format.
static int canonical_link(const char *dir, const char *name, const char *old, const char *value) {
    int parent = open(dir, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_DIRECTORY);
    if (parent < 0) return 0;
    int fd = openat(parent, name, O_RDWR | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    close(parent);
    if (fd < 0) return 0;
    char text[8192];
    struct stat st;
    int ok = !fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_uid == geteuid() &&
        st.st_nlink == 1 && !(st.st_mode & 022) && st.st_size > 0 && st.st_size < (off_t)sizeof text &&
        read(fd, text, sizeof text) == st.st_size;
    if (ok) {
        size_t len = strlen(value);
        if ((size_t)st.st_size != len || memcmp(text, value, len))
            ok = (size_t)st.st_size == strlen(old) && !memcmp(text, old, strlen(old)) &&
                pwrite(fd, value, len, 0) == (ssize_t)len && !ftruncate(fd, len) && !fsync(fd);
    }
    return !close(fd) && ok;
}

// Probe the exact local branch and HEAD before TREE checkpoints. Repeat
// both checks when adding. Never force a ref, checkout, or delete on error.
int ocindex_session_tree(const char *root, const char *path, const char *branch,
                         const char *expected, unsigned char *oid, uint64_t len) {
    git_repository *repo = NULL;
    git_reference *ref = NULL;
    git_commit *commit = NULL;
    git_tree *tree = NULL;
    git_worktree *linked = NULL;
    git_worktree_add_options opts;
    int result = -1, valid = 0;
    const char *name = strrchr(path, '/');
    if (!name || !*++name || name[0] == '.' || len != GIT_OID_HEXSZ + 1 ||
        !*branch || branch[0] == '-' || !strcmp(branch, "HEAD") || git_libgit2_init() < 0) return -1;
    if (git_repository_open_ext(&repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) ||
        git_repository_is_bare(repo) || git_repository_is_worktree(repo) ||
        git_branch_name_is_valid(&valid, branch) || !valid ||
        git_worktree_add_options_init(&opts, GIT_WORKTREE_ADD_OPTIONS_VERSION)) goto done;
    char admin[4096], registry[4096];
    const char *common = git_repository_commondir(repo);
    int n = snprintf(registry, sizeof registry, "%sworktrees", common);
    if (n < 0 || (size_t)n >= sizeof registry || (!absent(registry) && !owned_directory(registry))) goto done;
    n = snprintf(admin, sizeof admin, "%s/%s", registry, name);
    if (n < 0 || (size_t)n >= sizeof admin) goto done;
    int rc = git_branch_lookup(&ref, repo, branch, GIT_BRANCH_LOCAL);
    if (!rc || !absent(path) || !absent(admin) ||
        !new_ref_path(common, "refs/heads/", branch) ||
        !new_ref_path(common, "logs/refs/heads/", branch)) { result = 1; goto done; }
    git_oid head;
    if (rc != GIT_ENOTFOUND || git_reference_name_to_id(&head, repo, "HEAD") ||
        git_commit_lookup(&commit, repo, &head) || git_commit_tree(&tree, commit) ||
        git_tree_walk(tree, GIT_TREEWALK_PRE, plain_entry, NULL)) goto done;
    git_oid_tostr((char *)oid, len, &head);
    if (!*expected) { result = 0; goto done; }
    if (strcmp(expected, (char *)oid) || git_branch_create(&ref, repo, branch, commit, 0)) goto done;
    opts.ref = ref;
    opts.checkout_options.checkout_strategy = GIT_CHECKOUT_SAFE;
    opts.checkout_options.disable_filters = 1;
    if (git_worktree_add(&linked, repo, name, path, &opts) ||
        !owned_directory(path) || !owned_directory(admin)) goto done;
    char old[4200], link[4200], absolute[4200];
    snprintf(old, sizeof old, "gitdir: %s/\n", admin);
    snprintf(link, sizeof link, "gitdir: %s\n", admin);
    snprintf(absolute, sizeof absolute, "%s\n", common);
    if (canonical_link(admin, "commondir", absolute, "../..\n") &&
        canonical_link(path, ".git", old, link)) result = 0;
done:
    git_worktree_free(linked);
    git_tree_free(tree);
    git_commit_free(commit);
    git_reference_free(ref);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return result;
}

int ocindex_session_clean(const char *root) {
    git_repository *repo = NULL;
    git_status_list *list = NULL;
    git_status_options opts;
    if (git_libgit2_init() < 0) return 0;
    int ok = !git_repository_open_ext(&repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) &&
        git_repository_is_worktree(repo) && !git_status_options_init(&opts, GIT_STATUS_OPTIONS_VERSION);
    if (ok) {
        opts.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED | GIT_STATUS_OPT_INCLUDE_IGNORED |
            GIT_STATUS_OPT_EXCLUDE_SUBMODULES;
        ok = !git_status_list_new(&list, repo, &opts) && !git_status_list_entrycount(list);
    }
    git_status_list_free(list);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return ok;
}
