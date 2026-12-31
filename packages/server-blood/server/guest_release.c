#include <git2.h>
#include <git2/sys/repository.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>

// Object and ref reads only. No transport, credential, hook or subprocess API.
// An empty configuration keeps profile includes out of the result.
static int open_mirror(git_repository **out, const char *root) {
    char path[4096];
    struct stat st;
    git_config *empty = NULL;
    if (*root != '/') return 0;
    // Alternates could supply objects from outside the installed mirror.
    int n = snprintf(path, sizeof path, "%s/objects/info/alternates", root);
    if (n < 0 || (size_t)n >= sizeof path || !lstat(path, &st)) return 0;
    if (git_repository_open_ext(out, root, GIT_REPOSITORY_OPEN_NO_SEARCH | GIT_REPOSITORY_OPEN_BARE, NULL) ||
        git_config_new(&empty)) return 0;
    int rc = git_repository_set_config(*out, empty);
    git_config_free(empty);
    return !rc;
}

static int peel(git_oid *out, git_reference *ref) {
    git_object *commit = NULL;
    int ok = !git_reference_peel(&commit, ref, GIT_OBJECT_COMMIT);
    if (ok) git_oid_cpy(out, git_object_id(commit));
    git_object_free(commit);
    return ok;
}

static int resolve(git_repository *repo, const char *name, git_oid *out) {
    git_reference *ref = NULL;
    if (!*name) {
        int ok = !git_repository_head(&ref, repo) && peel(out, ref);
        git_reference_free(ref);
        return ok;
    }
    // Web clones a branch first but fetches a tag first. Refuse a name that
    // selects two different commits instead of choosing between them.
    static const char *const spaces[] = {"refs/heads/", "refs/tags/"};
    int found = 0;
    for (int i = 0; i < 2; i++) {
        char full[300];
        git_oid id;
        int n = snprintf(full, sizeof full, "%s%s", spaces[i], name);
        if (n < 0 || (size_t)n >= sizeof full) return 0;
        int rc = git_reference_lookup(&ref, repo, full);
        if (rc == GIT_ENOTFOUND) continue;
        int ok = !rc && peel(&id, ref);
        git_reference_free(ref);
        ref = NULL;
        if (!ok || (found && !git_oid_equal(&id, out))) return 0;
        git_oid_cpy(out, &id);
        found = 1;
    }
    return found;
}

int64_t ocguest_release_tip(const char *root, const char *name, unsigned char *out, uint64_t size) {
    git_repository *repo = NULL;
    git_oid id;
    if (size != GIT_OID_HEXSZ || git_libgit2_init() < 0) return -1;
    int ok = open_mirror(&repo, root) && resolve(repo, name, &id);
    if (ok) git_oid_fmt((char *)out, &id);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return ok ? GIT_OID_HEXSZ : -1;
}

// Returns the blob size. Copies only when the whole blob fits.
int64_t ocguest_release_blob(const char *root, const char *hex, const char *path, unsigned char *out, uint64_t size) {
    git_repository *repo = NULL;
    git_commit *commit = NULL;
    git_tree *tree = NULL;
    git_tree_entry *entry = NULL;
    git_blob *blob = NULL;
    git_oid id;
    int64_t result = -1;
    if (strlen(hex) != GIT_OID_HEXSZ || git_libgit2_init() < 0) return -1;
    if (!open_mirror(&repo, root) || git_oid_fromstr(&id, hex) || git_commit_lookup(&commit, repo, &id) ||
        git_commit_tree(&tree, commit) || git_tree_entry_bypath(&entry, tree, path)) goto done;
    git_filemode_t mode = git_tree_entry_filemode(entry);
    if ((mode != GIT_FILEMODE_BLOB && mode != GIT_FILEMODE_BLOB_EXECUTABLE) ||
        git_blob_lookup(&blob, repo, git_tree_entry_id(entry))) goto done;
    git_object_size_t bytes = git_blob_rawsize(blob);
    if (bytes > 8388608) goto done;
    if (bytes && size >= bytes) memcpy(out, git_blob_rawcontent(blob), bytes);
    result = (int64_t)bytes;
done:
    git_blob_free(blob);
    git_tree_entry_free(entry);
    git_tree_free(tree);
    git_commit_free(commit);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return result;
}
