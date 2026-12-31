#include "policy-writer.h"
#include <string.h>

// The supervisor event loop serializes these operations. No locks survive a
// release, including a rejected commit. A broken source ends the generation.
static int policy_open, isolation_open, held;
static char last_generation[33];
static struct oc_policy_snapshot pinned;

void oc_writer_close(void) {
    if (isolation_open) oc_isolation_close();
    if (policy_open) oc_policy_close();
    policy_open = isolation_open = held = 0;
}

static int lost(void) {
    oc_writer_close();
    return 0;
}

int oc_writer_open(const struct oc_policy_context *ctx) {
    if (policy_open || !ctx || !ctx->generation || strlen(ctx->generation) != 32 ||
        strspn(ctx->generation,"0123456789abcdef") != 32 ||
        !strcmp(ctx->generation,last_generation)) return lost();
    memcpy(last_generation,ctx->generation,sizeof last_generation);
    pinned = (struct oc_policy_snapshot){0};
    const struct launch_proof *proof = ctx->launch;
    if (!ctx->profile || *ctx->profile != '/' || !ctx->root || *ctx->root != '/' ||
        !ctx->project || !*ctx->project || !proof || !proof->epoch ||
        !proof->space || *proof->space || !proof->instance || !*proof->instance ||
        !proof->machine || !*proof->machine || !proof->runtime || !*proof->runtime ||
        proof->watch < 0 || proof->unlock < 0 || proof->membership < 0) return lost();
    if (oc_policy_open(ctx) != 1) return lost();
    policy_open = 1;
    if (oc_isolation_open(ctx) != 1) return lost();
    isolation_open = 1;
    return 1;
}

static int validate(struct oc_policy_snapshot *s) {
    const struct oc_policy_state *p = &s->policy;
    const struct oc_isolation_state *i = &s->isolation;
    if ((unsigned)p->enabled > 1 || (unsigned)p->trusted > 1 ||
        (unsigned)i->managed_host > 1) return 0;
    // Exactly one serial increment per source transition, including ABA.
    uint64_t counts[] = {p->settings, p->trust, p->clients, p->resource, i->isolation};
    s->serial = 1;
    for (unsigned j = 0; j < sizeof counts / sizeof counts[0]; ++j) {
        if (!counts[j] || counts[j]-1 > UINT64_MAX-s->serial) return 0;
        s->serial += counts[j]-1;
    }
    if (!pinned.serial) return 1;
    const struct oc_policy_state *prev = &pinned.policy;
    return p->settings >= prev->settings && p->trust >= prev->trust &&
        p->clients >= prev->clients && p->resource >= prev->resource &&
        i->isolation >= pinned.isolation.isolation &&
        (p->enabled == prev->enabled || p->settings != prev->settings) &&
        (p->trusted == prev->trusted || p->trust != prev->trust) &&
        (i->managed_host == pinned.isolation.managed_host ||
            i->isolation != pinned.isolation.isolation);
}

int oc_writer_acquire(struct oc_policy_snapshot *out) {
    struct oc_policy_snapshot row = {0};
    if (!isolation_open || held || !out ||
        oc_policy_acquire(&row.policy) != 1 ||
        oc_isolation_acquire(&row.isolation) != 1 ||
        !validate(&row)) return lost();
    held = 1;
    *out = pinned = row;
    return 1;
}

int oc_writer_current(struct oc_policy_snapshot *out) {
    struct oc_policy_snapshot row = {0};
    if (!held || !out || oc_policy_current(&row.policy) != 1 ||
        oc_isolation_current(&row.isolation) != 1 || !validate(&row) ||
        row.serial != pinned.serial) return lost();
    *out = row;
    return 1;
}

int oc_writer_release(void) {
    struct oc_policy_snapshot row;
    if (!oc_writer_current(&row)) return 0;
    int isolation = oc_isolation_release();
    int policy = oc_policy_release();
    held = 0;
    if (isolation != 1 || policy != 1) return lost();
    return 1;
}
