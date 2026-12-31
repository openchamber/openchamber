#include <crt_externs.h>
#include <stdint.h>
#include <string.h>

uint64_t oc_guard_path(uint64_t index, uint8_t *out, size_t room) {
    static const char *const paths[] = {
        #include "owner_paths.inc"
    };
    if (index >= 2 || strlen(paths[index]) > room) return 0;
    size_t n = strlen(paths[index]);
    memcpy(out, paths[index], n);
    return n;
}

// The block a Linux process reads from /proc/self/environ. Nothing has
// modified the environment yet. Returns -1 if it does not fit.
int64_t oc_guard_environment(uint8_t *out, size_t room) {
    size_t used = 0;
    for (char **entry = *_NSGetEnviron(); *entry; entry++) {
        size_t size = strlen(*entry) + 1;
        if (size > room - used) return -1;
        memcpy(out + used, *entry, size);
        used += size;
    }
    return (int64_t)used;
}
