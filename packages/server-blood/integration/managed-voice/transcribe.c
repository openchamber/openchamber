#include <transcribe.h>
#include <string.h>

// Only the serial decoder calls this adapter. The caller owns the cancellation
// token until the session and its callback have both been destroyed.
uint64_t oc_transcribe_pcm(const char *file, const char *language, const float *pcm,
                          int32_t count, uint8_t *out, uint64_t capacity,
                          bool (*cancelled)(void *), void *token) {
    struct transcribe_model *model = NULL;
    struct transcribe_session *session = NULL;
    struct transcribe_session_params options;
    struct transcribe_run_params run;
    uint64_t size = 0;
    if (cancelled(token) || transcribe_init_backends_default() != TRANSCRIBE_OK ||
        transcribe_model_load_file(file, NULL, &model) != TRANSCRIBE_OK) return 0;
    transcribe_session_params_init(&options);
    options.n_threads = 2;
    if (!cancelled(token) && transcribe_session_init(model, &options, &session) == TRANSCRIBE_OK) {
        transcribe_set_abort_callback(session, cancelled, token);
        transcribe_run_params_init(&run);
        if (*language) run.language = language;
        if (!cancelled(token) && transcribe_run(session, pcm, count, &run) == TRANSCRIBE_OK &&
            !transcribe_was_aborted(session) && !transcribe_was_truncated(session)) {
            const char *text = transcribe_full_text(session);
            if (text && strlen(text) < capacity) {
                size = strlen(text) + 1;
                memcpy(out, text, size);
            }
        }
        transcribe_session_free(session);
    }
    transcribe_model_free(model);
    return cancelled(token) ? 0 : size;
}
