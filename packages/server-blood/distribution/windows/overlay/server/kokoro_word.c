#include <windows.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// The frozen Windows oc_kokoro.dll predates the multi-voice API and has no
// oc_kokoro_word export. Its Kokoro 1.0 job API is adapted here so the server
// builds and Kokoro speech works; newer DLL exports are used when present.
typedef uint64_t (*KokoroWord)(const char *, uint64_t, uint32_t *, uint64_t);
typedef uint64_t (*KokoroBegin)(uint64_t);
typedef uint64_t (*KokoroCurrent)(uint64_t);
typedef void (*KokoroRelease)(uint64_t);
typedef uint64_t (*KokoroOpen)(uint64_t, const char *, uint64_t);
typedef uint64_t (*KokoroGenerate)(uint64_t, const char *, uint64_t, uint64_t, const char *, uint64_t);
typedef uint64_t (*KokoroCopy)(uint64_t, float *, uint64_t);

static HMODULE module(void) {
    return GetModuleHandleW(L"oc_kokoro.dll");
}

uint64_t oc_kokoro_word(const char *text, uint64_t bytes, uint32_t *out, uint64_t cap) {
    HMODULE m = module();
    if (!m) return 0;
    KokoroWord word = (KokoroWord)(void *)GetProcAddress(m, "oc_kokoro_word");
    return word ? word(text, bytes, out, cap) : 0;
}

struct Voice {
    uint64_t handle;
    char root[201];
    int used;
};

static struct Voice voices[32];
static uint64_t next_handle = 0x10000;
static uint64_t active = 0;

static KokoroBegin old_begin(void) { return (KokoroBegin)(void *)GetProcAddress(module(), "oc_kokoro_begin"); }
static KokoroCurrent old_current(void) { return (KokoroCurrent)(void *)GetProcAddress(module(), "oc_kokoro_current"); }
static KokoroRelease old_release(void) { return (KokoroRelease)(void *)GetProcAddress(module(), "oc_kokoro_release"); }
static KokoroOpen old_open(void) { return (KokoroOpen)(void *)GetProcAddress(module(), "oc_kokoro_open"); }
static KokoroGenerate old_generate(void) { return (KokoroGenerate)(void *)GetProcAddress(module(), "oc_kokoro_generate"); }
static KokoroCopy old_copy(void) { return (KokoroCopy)(void *)GetProcAddress(module(), "oc_kokoro_copy"); }

static struct Voice *find(uint64_t handle) {
    for (int i = 0; i < 32; ++i) if (voices[i].used && voices[i].handle == handle) return &voices[i];
    return NULL;
}

static int activate(struct Voice *v) {
    if (active == v->handle) return 1;
    KokoroRelease release = old_release();
    KokoroBegin begin = old_begin();
    KokoroOpen open = old_open();
    if (!release || !begin || !open) return 0;
    if (active) release(active);
    active = 0;
    if (!begin(v->handle)) return 0;
    if (open(v->handle, v->root, strlen(v->root)) != 2) {
        release(v->handle);
        return 0;
    }
    active = v->handle;
    return 1;
}

uint64_t oc_kokoro_open(const char *kind, const char *dir, const char *file, int32_t threads) {
    (void)file; (void)threads;
    if (!kind || !dir || strcmp(kind, "kokoro") != 0) return 0;
    char path[256];
    size_t n = strlen(dir);
    if (n == 0 || n >= sizeof path) return 0;
    memcpy(path, dir, n + 1);
    while (n > 1 && (path[n - 1] == '/' || path[n - 1] == '\\')) path[--n] = 0;
    char *slash = strrchr(path, '/');
    char *bslash = strrchr(path, '\\');
    if (bslash && (!slash || bslash > slash)) slash = bslash;
    const char *name = slash ? slash + 1 : path;
    if (strcmp(name, "kokoro-v1_0") != 0 || !slash) return 0;
    *slash = 0;
    if (strlen(path) == 0 || strlen(path) > 200) return 0;
    struct Voice *slot = NULL;
    for (int i = 0; i < 32; ++i) if (!voices[i].used) { slot = &voices[i]; break; }
    if (!slot) return 0;
    uint64_t handle = next_handle++;
    memset(slot, 0, sizeof *slot);
    slot->handle = handle;
    slot->used = 1;
    strcpy(slot->root, path);
    if (!activate(slot)) { slot->used = 0; return 0; }
    return handle;
}

uint64_t oc_kokoro_generate(uint64_t handle, const char *text, int32_t speaker, const char *language) {
    struct Voice *v = find(handle);
    if (!v || !text) return 0;
    if (!activate(v)) return 0;
    KokoroGenerate generate = old_generate();
    if (!generate) return 0;
    const char *lang = language && *language ? language : "en-us";
    return generate(handle, text, strlen(text), (uint64_t)(uint32_t)speaker, lang, strlen(lang));
}

uint64_t oc_kokoro_copy(uint64_t handle, float *out, uint64_t n) {
    struct Voice *v = find(handle);
    if (!v || active != handle) return 0;
    KokoroCopy copy = old_copy();
    return copy ? copy(handle, out, n) : 0;
}
