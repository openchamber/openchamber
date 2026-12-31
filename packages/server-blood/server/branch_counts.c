#include <git2.h>
#include <stdint.h>
#if __has_include("session_tree.h")
#include "session_tree.h"
#endif

// Read local tracking refs only. No transport, credential or subprocess API.
int64_t ocbranch_ahead(const char *root, const char *name) {
    git_repository *repo = NULL;
    git_reference *local = NULL, *upstream = NULL;
    size_t ahead = 0, behind = 0;
    int64_t result = -1;
    if (git_libgit2_init() < 0) return -1;
    if (git_repository_open_ext(&repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL)) goto done;
    int rc = git_branch_lookup(&local, repo, name, GIT_BRANCH_LOCAL);
    if (!rc) rc = git_branch_upstream(&upstream, local);
    if (rc == GIT_ENOTFOUND || rc == GIT_EINVALIDSPEC) result = 0;
    if (rc || !git_reference_target(local) || !git_reference_target(upstream)) goto done;
    if (!git_graph_ahead_behind(&ahead, &behind, repo, git_reference_target(local), git_reference_target(upstream)) && ahead <= INT64_MAX)
        result = (int64_t)ahead;
done:
    git_reference_free(upstream);
    git_reference_free(local);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return result;
}

#include <time.h>
#ifdef _WIN32
#include <winfs.h>
#endif

// A binary change has no lines, so its patch ID says nothing. Compare the
// contents as `git cherry` does.
static int same_binaries(git_diff *a, git_diff *b) {
    size_t n = git_diff_num_deltas(a);
    if (n != git_diff_num_deltas(b)) return 0;
    for (size_t i = 0; i < n; i++) {
        const git_diff_delta *x = git_diff_get_delta(a, i), *y = git_diff_get_delta(b, i);
        if ((x->flags | y->flags) & GIT_DIFF_FLAG_BINARY && (!git_oid_equal(&x->old_file.id, &y->old_file.id) || !git_oid_equal(&x->new_file.id, &y->new_file.id))) return 0;
    }
    return 1;
}

// The change of a commit with exactly one parent.
static git_diff *commit_change(git_repository *repo, const git_oid *id, git_oid *patch) {
    git_commit *commit = NULL, *parent = NULL;
    git_tree *after = NULL, *before = NULL;
    git_diff *diff = NULL;
    if (!git_commit_lookup(&commit, repo, id) && git_commit_parentcount(commit) == 1 && !git_commit_parent(&parent, commit, 0) &&
        !git_commit_tree(&after, commit) && !git_commit_tree(&before, parent) &&
        !git_diff_tree_to_tree(&diff, repo, before, after, NULL) && git_diff_patchid(patch, diff, NULL)) {
        git_diff_free(diff);
        diff = NULL;
    }
    git_tree_free(before);
    git_tree_free(after);
    git_commit_free(parent);
    git_commit_free(commit);
    return diff;
}

// 1 when HEAD contains the commit, or one of its own commits makes the same
// change. The search stops after five seconds, as it does in web.
int64_t ocbranch_holds(const char *root, const char *sha) {
    git_repository *repo = NULL;
    git_revwalk *walk = NULL;
    git_diff *wanted = NULL;
    git_oid tip, id, next, patch, other;
    int64_t result = 0;
    struct timespec start, now;
    if (git_libgit2_init() < 0) return 0;
    clock_gettime(CLOCK_MONOTONIC, &start);
    if (git_repository_open_ext(&repo, root, GIT_REPOSITORY_OPEN_NO_SEARCH, NULL) || git_oid_fromstr(&id, sha) ||
        git_reference_name_to_id(&tip, repo, "HEAD")) goto done;
    if (git_oid_equal(&tip, &id) || git_graph_descendant_of(repo, &tip, &id) == 1) { result = 1; goto done; }
    if (!(wanted = commit_change(repo, &id, &patch)) || git_revwalk_new(&walk, repo) || git_revwalk_push(walk, &tip) || git_revwalk_hide(walk, &id)) goto done;
    while (!result && !git_revwalk_next(&next, walk)) {
        git_diff *diff = commit_change(repo, &next, &other);
        result = diff && git_oid_equal(&patch, &other) && same_binaries(wanted, diff);
        git_diff_free(diff);
        clock_gettime(CLOCK_MONOTONIC, &now);
        if (now.tv_sec - start.tv_sec >= 5) break;
    }
done:
    git_diff_free(wanted);
    git_revwalk_free(walk);
    git_repository_free(repo);
    git_libgit2_shutdown();
    return result;
}
