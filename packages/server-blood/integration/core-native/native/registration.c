#define _GNU_SOURCE
#ifdef __APPLE__
#define LIBRARY "registration.dylib"
#else
#define LIBRARY "registration.so"
#endif
#include <dlfcn.h>
#include <limits.h>
#include <stdint.h>
#include <string.h>

// Blood cannot call through a function pointer from an exported callback.
// The registration library sits beside core.node and is never unloaded.
static void *symbol(const char *name) {
    static void *library;
    if (!library) {
        Dl_info self;
        char path[PATH_MAX];
        if (!dladdr((void *)symbol, &self) || !self.dli_fname) return NULL;
        const char *end = strrchr(self.dli_fname, '/');
        size_t n = end ? (size_t)(end - self.dli_fname) + 1 : 0;
        if (!n || n + sizeof LIBRARY > sizeof path) return NULL;
        memcpy(path, self.dli_fname, n);
        memcpy(path + n, LIBRARY, sizeof LIBRARY);
        library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
        if (!library) return NULL;
    }
    return dlsym(library, name);
}

int32_t oc_go_delivery_step(int32_t fd, int32_t start, const uint8_t *in, size_t n, uint8_t *out, size_t cap) {
    static int (*step)(int, int, const void *, int, void *, int);
    if (n > INT32_MAX || cap > INT32_MAX) return 0;
    if (!step) step = symbol("oc_delivery_step");
    return step ? step(fd, start, in, (int)n, out, (int)cap) : 0;
}

int32_t oc_go_register(const char *profile, const char *instance, char *id, size_t cap) {
    int (*call)(const char *, const char *, char *) = symbol("oc_core_register");
    return call && cap == 43 ? call(profile, instance, id) : -1;
}
