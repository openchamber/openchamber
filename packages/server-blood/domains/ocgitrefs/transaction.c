#include <git2.h>
#include <stdlib.h>
#include <string.h>

// Keep the ref locked while Blood checks the reflog and applies the index.
typedef struct {
    git_repository *repo;
    git_transaction *tx;
} stash_lock;

void ocrefs_release(stash_lock *lock) {
    if (!lock) return;
    git_transaction_free(lock->tx);
    git_repository_free(lock->repo);
    free(lock);
    git_libgit2_shutdown();
}

stash_lock *ocrefs_lock(const char *root) {
    stash_lock *lock = calloc(1, sizeof(*lock));
    if (!lock) return NULL;
    git_libgit2_init();
    if (git_repository_open_ext(&lock->repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL)
        || git_transaction_new(&lock->tx, lock->repo)
        || git_transaction_lock_ref(lock->tx, "refs/stash")) {
        ocrefs_release(lock);
        return NULL;
    }
    return lock;
}

int ocrefs_valid(stash_lock *lock) { return lock != NULL; }

int ocrefs_delete(stash_lock *lock, const char *expected) {
    git_reference *ref = NULL;
    if (git_reference_lookup(&ref, lock->repo, "refs/stash")) return 0;
    const git_oid *oid = git_reference_target(ref);
    int matches = oid && !strcmp(git_oid_tostr_s(oid), expected);
    git_reference_free(ref);
    if (!matches || git_transaction_remove(lock->tx, "refs/stash")
        || git_transaction_commit(lock->tx)) return 0;
    // libgit2 can leave a stale reflog after deleting the last ref. Protect
    // cleanup against a concurrent push and never delete its new log.
    git_transaction_free(lock->tx);
    lock->tx = NULL;
    ref = NULL;
    if (git_transaction_new(&lock->tx, lock->repo)
        || git_transaction_lock_ref(lock->tx, "refs/stash")) return 0;
    int status = git_reference_lookup(&ref, lock->repo, "refs/stash");
    git_reference_free(ref);
    if (status != GIT_ENOTFOUND) return 0;
    status = git_reflog_delete(lock->repo, "refs/stash");
    return status == 0 || status == GIT_ENOTFOUND;
}
