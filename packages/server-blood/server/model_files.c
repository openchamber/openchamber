#define _GNU_SOURCE
#ifdef _WIN32
#include <winfs.h>
#else
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <unistd.h>
#endif

static int exclusive(int from, const char *name, int to) {
#ifdef __APPLE__
    return renameatx_np(from, name, to, name, RENAME_EXCL);
#else
    return renameat2(from, name, to, name, RENAME_NOREPLACE);
#endif
}

// Both names are fixed. Move back to the local inbox on uninstall, never
// recursively delete a model and never overwrite an existing destination.
int32_t oc_model_move(const char *profile, int32_t speech, int32_t install) {
    const int flags = O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW;
    const int root = open(profile, flags);
    if (root < 0) return 0;
    const int live = openat(root, "speech-models", flags);
    const int inbox = openat(root, "speech-inbox", flags);
    close(root);
    const char *name = speech ? "kokoro-v1_0" : "sherpa-onnx-parakeet-uk-v3-int8-8edc8db7";
    const int ok = live >= 0 && inbox >= 0 &&
        exclusive(install ? inbox : live, name, install ? live : inbox) == 0;
    if (live >= 0) close(live);
    if (inbox >= 0) close(inbox);
    return ok;
}
