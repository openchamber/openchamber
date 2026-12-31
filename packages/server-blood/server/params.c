#define _GNU_SOURCE
#include <sherpa-onnx/c-api/c-api.h>
#ifndef _WIN32
#include <dlfcn.h>
#include <pthread.h>
#endif
#include <stdbool.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static _Atomic uint64_t active;
static _Atomic uint64_t owner;

#ifdef _WIN32
// The optional GGUF adapter is a Linux shared object. Sherpa remains linked.
int oc_asr_available(void) { return 0; }

uint64_t oc_asr_gguf(const char *file, const char *language, uint64_t generation,
                     const float *pcm, int32_t count, uint8_t *out, uint64_t capacity) {
    return 0;
}

#else
typedef uint64_t (*decode_fn)(const char *, const char *, const float *, int32_t,
                              uint8_t *, uint64_t, bool (*)(void *), void *);
static decode_fn decode;
static pthread_once_t sdk_once = PTHREAD_ONCE_INIT;

// The optional adapter lives beside Sherpa, never in the writable model profile.
static void load_sdk(void) {
    Dl_info lib;
    if (!dladdr((void *)SherpaOnnxCreateOfflineRecognizer, &lib) ||
        !lib.dli_fname || lib.dli_fname[0] != '/') return;
    const char *slash = strrchr(lib.dli_fname, '/');
    char path[4096];
    int n = snprintf(path, sizeof(path), "%.*s/liboc_asr.so", (int)(slash - lib.dli_fname), lib.dli_fname);
    if (n <= 0 || (size_t)n >= sizeof(path)) return;
    void *adapter = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!adapter) return;
    decode = (decode_fn)dlsym(adapter, "oc_transcribe_pcm");
    if (!decode) dlclose(adapter);
}

int oc_asr_available(void) {
    pthread_once(&sdk_once, load_sdk);
    return decode != NULL;
}

static bool cancelled(void *token) {
    return active != *(const uint64_t *)token;
}

uint64_t oc_asr_gguf(const char *file, const char *language, uint64_t generation,
                     const float *pcm, int32_t count, uint8_t *out, uint64_t capacity) {
    if (!generation || active != generation || !oc_asr_available()) return 0;
    return decode(file, language, pcm, count, out, capacity, cancelled, &generation);
}

#endif

void oc_asr_cancel(uint64_t generation) {
    atomic_compare_exchange_strong(&active, &generation, 0);
}

int oc_asr_begin(uint64_t generation) {
    uint64_t idle = 0;
    if (!generation || !atomic_compare_exchange_strong(&owner, &idle, generation)) return 0;
    atomic_store(&active, generation);
    return 1;
}

void oc_asr_end(void) {
    oc_asr_cancel(owner);
    owner = 0;
}

// The Sherpa one-shot call cannot be interrupted. Cancellation invalidates
// the result, but only the decoder thread can destroy the stream and model.
uint64_t oc_asr_uk(const char *dir, uint64_t generation, const float *samples,
                   int32_t count, uint8_t *out, uint64_t capacity) {
    if (!dir || !samples || count <= 0 || count > 400000 || !out || !capacity ||
        !generation || active != generation) return 0;
    char paths[4][4096];
    const char *names[] = {"encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"};
    for (int i = 0; i < 4; ++i) {
        int n = snprintf(paths[i], sizeof(paths[i]), "%s/%s", dir, names[i]);
        if (n <= 0 || (size_t)n >= sizeof(paths[i])) return 0;
    }
    SherpaOnnxOfflineRecognizerConfig config = {0};
    config.feat_config.sample_rate = 16000;
    config.feat_config.feature_dim = 80;
    config.model_config.transducer.encoder = paths[0];
    config.model_config.transducer.decoder = paths[1];
    config.model_config.transducer.joiner = paths[2];
    config.model_config.tokens = paths[3];
    config.model_config.model_type = "nemo_transducer";
    config.model_config.provider = "cpu";
    config.model_config.num_threads = 2;
    config.decoding_method = "greedy_search";
    config.max_active_paths = 4;
    uint64_t size = 0;
    const SherpaOnnxOfflineRecognizer *rec = SherpaOnnxCreateOfflineRecognizer(&config);
    if (!rec) return 0;
    const SherpaOnnxOfflineStream *stream = SherpaOnnxCreateOfflineStream(rec);
    if (stream && active == generation) {
        SherpaOnnxAcceptWaveformOffline(stream, 16000, samples, count);
        SherpaOnnxDecodeOfflineStream(rec, stream);
        const SherpaOnnxOfflineRecognizerResult *result = SherpaOnnxGetOfflineStreamResult(stream);
        if (result && result->text && active == generation) {
            size_t n = strlen(result->text);
            if (n < capacity) {
                memcpy(out, result->text, n);
                size = n + 1;
            }
        }
        if (result) SherpaOnnxDestroyOfflineRecognizerResult(result);
    }
    if (stream) SherpaOnnxDestroyOfflineStream(stream);
    SherpaOnnxDestroyOfflineRecognizer(rec);
    return active == generation ? size : 0;
}

extern uint64_t oc_kokoro_begin(uint64_t);
extern void oc_kokoro_cancel(uint64_t);
static _Atomic uint64_t speaker;

uint64_t oc_kokoro_worker_begin(uint64_t generation) {
    uint64_t idle = 0;
    if (!generation || !atomic_compare_exchange_strong(&speaker, &idle, generation)) return 0;
    if (oc_kokoro_begin(generation)) return 1;
    atomic_store(&speaker, 0);
    return 0;
}

void oc_kokoro_worker_end(uint64_t generation) {
    oc_kokoro_cancel(generation);
    atomic_compare_exchange_strong(&speaker, &generation, 0);
}

