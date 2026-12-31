#ifndef OC_RUNTIME_REGISTRY_H
#define OC_RUNTIME_REGISTRY_H
#include <stdint.h>

// Supervisor only. Borrow all three descriptors for one immutable launch.
int ocrb_serve_epoch(int channel, int pidfd, int lifetime, const char *generation,
                     const char *instance, const char *machine, const char *runtime,
                     const char *space, uint64_t epoch);
int ocrb_serve(int channel, int pidfd, int lifetime, const char *generation,
               const char *instance, const char *machine, const char *runtime,
               const char *space);
#endif
