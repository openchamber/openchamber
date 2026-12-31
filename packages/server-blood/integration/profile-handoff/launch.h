#pragma once
#include <stdint.h>

// Trusted owner supplies fresh native ends of supervisor-created socketpairs.
// The watch must signal loss of the proof. All three fds transfer ownership.
struct launch_proof {
    const char *instance,*machine,*runtime,*space;
    uint64_t epoch;
    int watch,unlock,membership;
};
#ifdef OC_TRUSTED_LAUNCH
#ifdef OC_MANAGED_OWNER
extern int start_owner(struct launch_proof *proof, char **args, char **env);
#endif
extern int trusted_launch(const char *profile,const char *generation,struct launch_proof *proof);
#else
static inline int trusted_launch(const char *path,const char *gen,struct launch_proof *proof) {
    (void)path; (void)gen; (void)proof;
    return 0;
}
#endif
