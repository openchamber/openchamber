#pragma once
#include "launch.h"

// Borrowed for one generation. All strings are canonical, NUL-terminated
// and owned by the supervisor. No bearer or grant crosses this interface.
struct oc_policy_context {
    const char *profile, *root, *project, *generation;
    const struct launch_proof *launch;
};

struct oc_policy_state {
    uint64_t settings, trust, clients, resource;
    int enabled, trusted;
};

struct oc_isolation_state {
    uint64_t isolation;
    int managed_host;
};

// One instance per supervisor generation. Open installs continuous watches
// before any snapshot. Each successful acquire pins the source until release.
// Current rereads the held source. Release checks continuity before unlocking.
// Return exactly 1 for success, 0 for unknown/lost. A known refusal is a
// successful read with a zero verdict. Close also unwinds a held acquisition.
int oc_policy_open(const struct oc_policy_context *);
int oc_policy_acquire(struct oc_policy_state *);
int oc_policy_current(struct oc_policy_state *);
int oc_policy_release(void);
void oc_policy_close(void);

int oc_isolation_open(const struct oc_policy_context *);
int oc_isolation_acquire(struct oc_isolation_state *);
int oc_isolation_current(struct oc_isolation_state *);
int oc_isolation_release(void);
void oc_isolation_close(void);
