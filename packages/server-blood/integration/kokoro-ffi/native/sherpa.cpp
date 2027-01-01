#include "sherpa-onnx/c-api/c-api.h"
#include "frontend.hpp"
#ifdef _WIN32
#include <windows.h>
#else
#include <dlfcn.h>
#endif
#include <cstring>
#include <filesystem>
#include <mutex>

#ifdef _WIN32
#define OC_KOKORO_API __declspec(dllexport)
#else
#define OC_KOKORO_API
#endif

namespace {
using Engine = std::unique_ptr<const SherpaOnnxOfflineTts, decltype(&SherpaOnnxDestroyOfflineTts)>;
using Audio = std::unique_ptr<const SherpaOnnxGeneratedAudio, decltype(&SherpaOnnxDestroyOfflineTtsGeneratedAudio)>;

// A loaded voice. The speech worker keeps it until the process ends.
struct Voice {
    Engine engine{nullptr, SherpaOnnxDestroyOfflineTts};
    Audio audio{nullptr, SherpaOnnxDestroyOfflineTtsGeneratedAudio};
    std::string lang;
    bool kokoro = false;
    bool lexicon = false;
    std::unique_ptr<kokoro::Frontend> frontend;
};

std::once_flag init;
bool initialized = false;
// espeak-ng keeps global state, and words for Holos come from several threads.
std::mutex speaking;

bool phonemizer() {
    std::call_once(init, [&] {
#ifdef _WIN32
        HMODULE module = nullptr;
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                reinterpret_cast<LPCWSTR>(&phonemizer), &module)) return;
        wchar_t file[32768];
        const DWORD length = GetModuleFileNameW(module, file, 32768);
        if (!length || length >= 32768) return;
        const auto data = std::filesystem::path(file).parent_path().parent_path() / L"data";
        if (!std::filesystem::is_regular_file(data / L"espeak-ng-data" / L"phondata")) return;
        const std::string root = data.u8string();
        initialized = PiperPhonemizeInitialize(root.c_str()) > 0;
#else
        Dl_info info{};
        if (!dladdr(reinterpret_cast<void *>(&phonemizer), &info) || !info.dli_fname) return;
        const auto data = std::filesystem::canonical(info.dli_fname).parent_path().parent_path() / "data";
        if (!std::filesystem::is_regular_file(data / "espeak-ng-data/phondata")) return;
        initialized = PiperPhonemizeInitialize(data.c_str()) > 0;
#endif
    });
    return initialized;
}

}

// The files and the order of work are those of sherpa-tts.ts. An exception
// ends the worker with its reason on stderr, which is what the server reports.
extern "C" OC_KOKORO_API uint64_t oc_kokoro_open(const char *kind, const char *dir, const char *file, int32_t threads) noexcept {
    const std::string base(dir), model = base + "/" + file, tokens = base + "/tokens.txt", voices = base + "/voices.bin";
    auto voice = std::make_unique<Voice>();
    voice->kokoro = std::strcmp(kind, "kokoro") == 0;
    if (!phonemizer()) return 0;
    SherpaOnnxOfflineTtsConfig cfg{};
    if (voice->kokoro) {
        cfg.model.kokoro.model = model.c_str();
        cfg.model.kokoro.tokens = tokens.c_str();
        cfg.model.kokoro.voices = voices.c_str();
        cfg.model.kokoro.length_scale = 1;
    } else {
        cfg.model.vits.model = model.c_str();
        cfg.model.vits.tokens = tokens.c_str();
        cfg.model.vits.length_scale = 1;
    }
    cfg.model.provider = "cpu";
    cfg.model.num_threads = threads;
    cfg.max_num_sentences = 1;
    voice->engine.reset(SherpaOnnxCreateOfflineTts(&cfg));
    if (!voice->engine) return 0;
    std::unique_ptr<const char, decltype(&SherpaOnnxDestroyOfflineTtsLang)> lang(
        SherpaOnnxOfflineTtsLang(voice->engine.get()), SherpaOnnxDestroyOfflineTtsLang);
    if (!lang || !*lang) return 1;
    voice->lang = lang.get();
    voice->lexicon = std::filesystem::is_regular_file(base + "/lexicon-zh.txt");
    if (voice->kokoro) voice->frontend = std::make_unique<kokoro::Frontend>(base);
    return reinterpret_cast<uintptr_t>(voice.release());
}

// `language` names the script rules of a Kokoro speaker, or is empty for a
// voice that has only its own. Returns the number of samples plus one.
extern "C" OC_KOKORO_API uint64_t oc_kokoro_generate(uint64_t handle, const char *text, int32_t speaker, const char *language) noexcept {
    auto voice = reinterpret_cast<Voice *>(static_cast<uintptr_t>(handle));
    kokoro::Sentences sentences;
    {
        std::lock_guard lock(speaking);
        if (!voice->kokoro) sentences = kokoro::espeak(text, voice->lang.c_str());
        else if (*language) sentences = voice->frontend->run(text, language, "en-us", std::strcmp(language, "zh") == 0);
        else sentences = voice->frontend->run(text, voice->lang, voice->lang, voice->lexicon);
    }
    voice->audio.reset();
    if (sentences.empty()) return 1;
    std::vector<int32_t> phones, lengths;
    for (const auto &line : sentences) {
        lengths.push_back(line.size());
        phones.insert(phones.end(), line.begin(), line.end());
    }
    SherpaOnnxGenerationConfig cfg{};
    cfg.speed = 1;
    cfg.sid = speaker;
    cfg.phoneme_codepoints = phones.data();
    cfg.phoneme_codepoints_lens = lengths.data();
    cfg.phoneme_codepoints_num_sentences = lengths.size();
    voice->audio.reset(SherpaOnnxOfflineTtsGenerateWithConfig(voice->engine.get(), "", &cfg, nullptr, nullptr));
    if (!voice->audio || voice->audio->n < 0 || (voice->audio->n && !voice->audio->samples)) return 0;
    return static_cast<uint64_t>(voice->audio->n) + 1;
}

// Hands over the samples and returns their rate.
extern "C" OC_KOKORO_API uint64_t oc_kokoro_copy(uint64_t handle, float *out, uint64_t n) noexcept {
    auto voice = reinterpret_cast<Voice *>(static_cast<uintptr_t>(handle));
    int rate = SherpaOnnxOfflineTtsSampleRate(voice->engine.get());
    if (voice->audio) {
        if (voice->audio->sample_rate > 0) rate = voice->audio->sample_rate;
        if (n && n == static_cast<uint64_t>(voice->audio->n)) std::memcpy(out, voice->audio->samples, n * sizeof(float));
        voice->audio.reset();
    }
    return rate > 0 ? rate : 24000;
}

// American English phonemes of one word as code points. Zero is a failure.
extern "C" OC_KOKORO_API uint64_t oc_kokoro_word(const char *text, uint64_t bytes, uint32_t *out, uint64_t cap) try {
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
