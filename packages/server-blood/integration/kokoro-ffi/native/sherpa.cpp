#include "sherpa-onnx/c-api/c-api.h"
#include "frontend.hpp"
#include <atomic>
#include <dlfcn.h>
#include <cstring>
#include <filesystem>
#include <mutex>

namespace {
using Engine = std::unique_ptr<const SherpaOnnxOfflineTts, decltype(&SherpaOnnxDestroyOfflineTts)>;
using Audio = std::unique_ptr<const SherpaOnnxGeneratedAudio, decltype(&SherpaOnnxDestroyOfflineTtsGeneratedAudio)>;
struct Job {
    uint64_t id;
    std::string dir;
    Engine engine{nullptr, SherpaOnnxDestroyOfflineTts};
    Audio audio{nullptr, SherpaOnnxDestroyOfflineTtsGeneratedAudio};
    uint64_t count = 0;
    int rate = 0;
};

// One serial synthesis worker per process. Only cancellation crosses threads.
std::unique_ptr<Job> job;
std::atomic<uint64_t> current{0};
std::once_flag init;
bool initialized = false;
// espeak-ng keeps global state. A Holos word may arrive while Kokoro speaks.
std::mutex speaking;

bool phonemizer() {
    std::call_once(init, [&] {
        Dl_info info{};
        if (!dladdr(reinterpret_cast<void *>(&phonemizer), &info) || !info.dli_fname) return;
        const auto data = std::filesystem::canonical(info.dli_fname).parent_path().parent_path() / "data";
        if (!std::filesystem::is_regular_file(data / "espeak-ng-data/phondata")) return;
        initialized = PiperPhonemizeInitialize(data.c_str()) > 0;
    });
    return initialized;
}

int32_t progress(const float *, int32_t, float, void *arg) {
    auto id = static_cast<Job *>(arg)->id;
    return current.load() == id;
}
}

extern "C" uint64_t oc_kokoro_current(uint64_t id) {
    return id && current.load() == id;
}

extern "C" void oc_kokoro_cancel(uint64_t id) {
    current.compare_exchange_strong(id, 0);
}

extern "C" uint64_t oc_kokoro_begin(uint64_t id) {
    uint64_t idle = 0;
    return id && !job && current.compare_exchange_strong(idle, id);
}

extern "C" void oc_kokoro_release(uint64_t id) {
    if (job && job->id == id) job.reset();
    oc_kokoro_cancel(id);
}

extern "C" uint64_t oc_kokoro_open(uint64_t id, const char *root, uint64_t size) try {
    if (job || !oc_kokoro_current(id) || !size || size > 200 || std::memchr(root, 0, size)) return 0;
    std::string base(root, size);
    auto next = std::make_unique<Job>();
    next->id = id;
    next->dir = base + "/kokoro-v1_0";
    for (auto file : {"model.onnx", "tokens.txt", "voices.bin", "lexicon-zh.txt"}) {
        if (!std::filesystem::is_regular_file(next->dir + "/" + file)) return 1;
    }
    if (!phonemizer() || std::strcmp(SherpaOnnxGetVersionStr(), "2.0.4") != 0) return 0;
    std::string model = next->dir + "/model.onnx", tokens = next->dir + "/tokens.txt";
    std::string voices = next->dir + "/voices.bin";
    SherpaOnnxOfflineTtsConfig cfg{};
    cfg.model.kokoro.model = model.c_str();
    cfg.model.kokoro.tokens = tokens.c_str();
    cfg.model.kokoro.voices = voices.c_str();
    cfg.model.kokoro.length_scale = 1;
    cfg.model.provider = "cpu";
    cfg.model.num_threads = 2;
    cfg.max_num_sentences = 1;
    next->engine.reset(SherpaOnnxCreateOfflineTts(&cfg));
    if (!next->engine) return 0;
    std::unique_ptr<const char, decltype(&SherpaOnnxDestroyOfflineTtsLang)> lang(
        SherpaOnnxOfflineTtsLang(next->engine.get()), SherpaOnnxDestroyOfflineTtsLang);
    if (!lang || !*lang || SherpaOnnxOfflineTtsNumSpeakers(next->engine.get()) != 54) return 0;
    next->rate = SherpaOnnxOfflineTtsSampleRate(next->engine.get());
    job = std::move(next);
    return 2;
} catch (...) { return 0; }

extern "C" uint64_t oc_kokoro_generate(uint64_t id, const char *text, uint64_t bytes,
                                        uint64_t sid, const char *voice, uint64_t length) try {
    if (!job || job->id != id || !oc_kokoro_current(id) || sid >= 54 || !bytes ||
        bytes > 65536 || !length || length > 8 || job->audio) return 0;
    kokoro::Frontend frontend(job->dir);
    kokoro::Sentences sentences;
    {
        std::lock_guard lock(speaking);
        sentences = frontend.run(job->dir, std::string(text, bytes), std::string(voice, length));
    }
    if (!oc_kokoro_current(id)) return 0;
    if (sentences.empty()) return 1;
    std::vector<int32_t> phones, lengths;
    for (const auto &line : sentences) {
        lengths.push_back(line.size());
        phones.insert(phones.end(), line.begin(), line.end());
    }
    SherpaOnnxGenerationConfig cfg{};
    cfg.speed = 1;
    cfg.sid = sid;
    cfg.phoneme_codepoints = phones.data();
    cfg.phoneme_codepoints_lens = lengths.data();
    cfg.phoneme_codepoints_num_sentences = lengths.size();
    job->audio.reset(SherpaOnnxOfflineTtsGenerateWithConfig(job->engine.get(), "", &cfg, progress, job.get()));
    auto audio = job->audio.get();
    if (!oc_kokoro_current(id) || !audio || audio->n < 0 || audio->n > 14400000 ||
        (audio->n && !audio->samples)) return 0;
    if (audio->sample_rate > 0) job->rate = audio->sample_rate;
    job->count = audio->n;
    return job->count + 1;
} catch (...) { return 0; }

extern "C" uint64_t oc_kokoro_copy(uint64_t id, float *out, uint64_t n) {
    if (!job || job->id != id || job->count != n || !oc_kokoro_current(id)) return 0;
    if (n && !job->audio) return 0;
    if (n) std::memcpy(out, job->audio->samples, n * sizeof(float));
    job->audio.reset();
    return job->rate > 0 ? job->rate : 24000;
}

// American English phonemes of one word as code points. Zero is a failure.
extern "C" uint64_t oc_kokoro_word(const char *text, uint64_t bytes, uint32_t *out, uint64_t cap) try {
    if (!bytes || bytes > 4096 || std::memchr(text, 0, bytes) || !phonemizer()) return 0;
    std::lock_guard lock(speaking);
    std::unique_ptr<PiperPhonemizeResult, decltype(&PiperPhonemizeDestroyResult)> result(
        PiperPhonemizeText(std::string(text, bytes).c_str(), "en-us"), PiperPhonemizeDestroyResult);
    if (!result) return 0;
    uint64_t size = 0;
    for (int i = 0; i < PiperPhonemizeResultGetNumSentences(result.get()); ++i) {
        const int n = PiperPhonemizeResultGetNumPhonemes(result.get(), i);
        const auto phones = PiperPhonemizeResultGetPhonemes(result.get(), i);
        if (n <= 0) continue;
        if (size + n + 1 > cap) return 0;
        if (size) out[size++] = ' ';
        for (int j = 0; j < n; ++j) out[size++] = phones[j];
    }
    return size;
} catch (...) { return 0; }
