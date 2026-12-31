#pragma once
#include "../profile-handoff/policy-owner.h"

// Include after managed.h in the supervisor. Its event loop is the only
// writer. A failed operation or a close consumes this placement generation.
static struct {
    char generation[33];
    int active, held;
} ociso_policy;

void oc_isolation_close(void) {
    ociso_policy.active = ociso_policy.held = 0;
}

static int ociso_lost(void) {
    oc_isolation_close();
    return 0;
}

int oc_isolation_open(const struct oc_policy_context *ctx) {
    if (ociso_policy.active || !ctx || ctx->launch != &source || !ctx->generation ||
        strcmp(ctx->generation, generation) || !ctx->profile || strcmp(ctx->profile, profile) ||
        !ctx->root || strcmp(ctx->root, managed_root) ||
        !ctx->project || strcmp(ctx->project, registered_project) ||
        !strcmp(generation, ociso_policy.generation) || !managed_current()) return ociso_lost();
    memcpy(ociso_policy.generation, generation, sizeof ociso_policy.generation);
    ociso_policy.active = 1;
    return 1;
}

int oc_isolation_current(struct oc_isolation_state *out) {
    if (out) *out = (struct oc_isolation_state){0};
    if (!out || !ociso_policy.active || !ociso_policy.held ||
        strcmp(ociso_policy.generation, generation) || !managed_current()) return ociso_lost();
    *out = (struct oc_isolation_state){.isolation = 1, .managed_host = 1};
    return 1;
}

int oc_isolation_acquire(struct oc_isolation_state *out) {
    if (ociso_policy.held) {
        if (out) *out = (struct oc_isolation_state){0};
        return ociso_lost();
    }
    ociso_policy.held = 1;
    return oc_isolation_current(out);
}

int oc_isolation_release(void) {
    struct oc_isolation_state state;
    if (!oc_isolation_current(&state)) return 0;
    ociso_policy.held = 0;
    return 1;
}
