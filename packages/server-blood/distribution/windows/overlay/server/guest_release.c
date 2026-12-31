#include <stdint.h>

// Requires a handle-relative implementation on Windows.
int64_t ocguest_release_tip(const char *root, const char *name, unsigned char *out, uint64_t size) {
    return -1;
}
int64_t ocguest_release_blob(const char *root, const char *hex, const char *path, unsigned char *out, uint64_t size) {
    return -1;
}
