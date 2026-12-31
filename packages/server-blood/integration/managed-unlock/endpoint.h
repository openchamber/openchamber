#pragma once
#ifndef OC_LAUNCH_PROOF
#error Managed unlock requires a managed launch proof
#endif
#include "../darwin-channel/local.h"

// Included by trusted-launch/owner.h in the supervisor translation unit.
// Only start_owner may populate pending, from the private registration pipe.
static int pending_unlock = -1;
static const struct launch_proof *unlock_launch;
static uint64_t unlock_cookie;
static char unlock_generation[33];

int managed_unlock_current(const struct launch_proof *proof, const char *gen) {
    uint64_t cookie;
    if (!proof || proof != unlock_launch || !gen || strcmp(gen, unlock_generation) ||
        proof->unlock < 0 || owner_handle < 0 || owner_pid <= 0 ||
        !oc_local_id(proof->unlock, &cookie) ||
        cookie != unlock_cookie) return 0;
    // The supervisor holds a duplicate of the native endpoint. Do not consume
    // or interpret the native writer's replies, even to check liveness.
    struct pollfd owner = {owner_handle, POLLIN, 0};
    return !oc_local_lost(proof->unlock) && poll(&owner, 1, 0) == 0;
}

int managed_unlock(const char *path, const char *gen, struct launch_proof *proof) {
    if (unlock_launch || !proof || proof->unlock >= 0 || !path || strcmp(profile, path) ||
        !gen || strcmp(generation, gen) || strlen(gen) != 32 || !pinned()) return -1;
    if (pending_unlock < 0) return 0;
    if (!oc_local_id(pending_unlock, &unlock_cookie)) return -1;
    memcpy(unlock_generation, gen, sizeof unlock_generation);
    unlock_launch = proof;
    proof->unlock = pending_unlock;
    pending_unlock = -1;
    return managed_unlock_current(proof, gen) ? 1 : -1;
}

void managed_unlock_stop(void) {
    // withdraw closes the transferred endpoint before calling us.
    discard(&pending_unlock);
    unlock_launch = NULL;
    unlock_generation[0] = 0;
    unlock_cookie = 0;
}
