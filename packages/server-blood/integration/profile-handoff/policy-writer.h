#pragma once
#include "policy-owner.h"

// One writer in the generation owner, driven only by the native policy
// channel. Never call into native or wait for a mutation while pinned.
struct oc_policy_snapshot {
    struct oc_policy_state policy;
    struct oc_isolation_state isolation;
    uint64_t serial;
};

int oc_writer_open(const struct oc_policy_context *);
int oc_writer_acquire(struct oc_policy_snapshot *);
int oc_writer_current(struct oc_policy_snapshot *);
int oc_writer_release(void);
void oc_writer_close(void);
