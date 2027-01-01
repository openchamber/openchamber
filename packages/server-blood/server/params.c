// The speech recognizer of the speech worker. It runs in a process of its own
// (speech_worker.blood), because Sherpa ends the process on a broken model.
#include <sherpa-onnx/c-api/c-api.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// `kind` and the order of `files` follow sherpa-recognizer.ts.
uint64_t oc_asr_open(const char *kind, const char *dir, const char *a, const char *b, const char *c,
                     const char *d, const char *language, int32_t threads, int32_t contextual) {
    const char *const files[] = {a, b, c, d};
    char paths[4][4096];
    for (int i = 0; i < 4; ++i) {
        paths[i][0] = 0;
        if (!files[i][0]) continue;
        int n = snprintf(paths[i], sizeof(paths[i]), "%s/%s", dir, files[i]);
        if (n <= 0 || (size_t)n >= sizeof(paths[i])) return 0;
    }
    SherpaOnnxOfflineRecognizerConfig config = {0};
    SherpaOnnxOfflineModelConfig *model = &config.model_config;
    config.feat_config.sample_rate = 16000;
    config.feat_config.feature_dim = 80;
    model->provider = "cpu";
    model->num_threads = threads;
    model->tokens = "";
    if (!strcmp(kind, "nemo_transducer")) {
        model->transducer.encoder = paths[0];
        model->transducer.decoder = paths[1];
        model->transducer.joiner = paths[2];
        model->tokens = paths[3];
        model->model_type = "nemo_transducer";
    } else if (!strcmp(kind, "whisper")) {
        model->whisper.encoder = paths[0];
        model->whisper.decoder = paths[1];
        model->whisper.language = language;
        model->whisper.task = "transcribe";
        model->whisper.tail_paddings = -1;
        model->tokens = paths[2];
        model->model_type = "whisper";
    } else if (!strcmp(kind, "qwen3_asr")) {
        model->qwen3_asr.conv_frontend = paths[0];
        model->qwen3_asr.encoder = paths[1];
        model->qwen3_asr.decoder = paths[2];
        model->qwen3_asr.tokenizer = paths[3];
        model->qwen3_asr.max_new_tokens = 512;
        model->qwen3_asr.hotwords = "";
    } else {
        return 0;
    }
    config.decoding_method = contextual ? "modified_beam_search" : "greedy_search";
    config.max_active_paths = 4;
    if (contextual) config.hotwords_score = 1.2f;
    return (uint64_t)(uintptr_t)SherpaOnnxCreateOfflineRecognizer(&config);
}

// Returns the length of the text plus one, or 0.
uint64_t oc_asr_decode(uint64_t handle, const char *hotwords, const char *language, const float *samples,
                       uint64_t count, uint8_t *out, uint64_t capacity) {
    const SherpaOnnxOfflineRecognizer *rec = (const SherpaOnnxOfflineRecognizer *)(uintptr_t)handle;
    if (!rec || !count || count > INT32_MAX || !capacity) return 0;
    const SherpaOnnxOfflineStream *stream = hotwords[0] ? SherpaOnnxCreateOfflineStreamWithHotwords(rec, hotwords)
                                                        : SherpaOnnxCreateOfflineStream(rec);
    if (!stream) return 0;
    if (language[0]) SherpaOnnxOfflineStreamSetOption(stream, "language", language);
    SherpaOnnxAcceptWaveformOffline(stream, 16000, samples, (int32_t)count);
    SherpaOnnxDecodeOfflineStream(rec, stream);
    const SherpaOnnxOfflineRecognizerResult *result = SherpaOnnxGetOfflineStreamResult(stream);
    uint64_t size = 0;
    if (result && result->text) {
        size_t n = strlen(result->text);
        if (n < capacity) {
            memcpy(out, result->text, n);
            size = n + 1;
        }
    }
    if (result) SherpaOnnxDestroyOfflineRecognizerResult(result);
    SherpaOnnxDestroyOfflineStream(stream);
    return size;
}

void oc_asr_free(uint64_t handle) {
    SherpaOnnxDestroyOfflineRecognizer((const SherpaOnnxOfflineRecognizer *)(uintptr_t)handle);
}
