#pragma once

#include "phon/src/c-api.h"
#include <unicode/uchar.h>
#include <unicode/uscript.h>
#ifdef _WIN32
#include <unicode/ucnv.h>
#include <unicode/ustring.h>
#else
#include <unicode/unistr.h>
#endif
#include <algorithm>
#include <fstream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace kokoro {
using Sentence = std::vector<int32_t>;
using Sentences = std::vector<Sentence>;
using Text = std::u32string;

inline Text decode(const std::string &bytes, const char *encoding = "UTF-8") {
#ifdef _WIN32
    Text result;
    if (bytes.empty()) return result;
    UErrorCode error = U_ZERO_ERROR;
    UConverter *converter = ucnv_open(encoding, &error);
    if (U_FAILURE(error) || !converter) return result;
    std::vector<UChar> utf16(std::max<size_t>(16, bytes.size() * 2 + 2));
    error = U_ZERO_ERROR;
    const int32_t length = ucnv_toUChars(converter, utf16.data(), static_cast<int32_t>(utf16.size()),
        bytes.data(), static_cast<int32_t>(bytes.size()), &error);
    ucnv_close(converter);
    if (U_FAILURE(error) || length < 0) return result;
    for (int32_t i = 0; i < length;) {
        uint32_t cp = utf16[i++];
        if (cp >= 0xD800 && cp <= 0xDBFF && i < length && utf16[i] >= 0xDC00 && utf16[i] <= 0xDFFF)
            cp = 0x10000 + ((cp - 0xD800) << 10) + (utf16[i++] - 0xDC00);
        result.push_back(static_cast<char32_t>(cp));
    }
    return result;
#else
    icu::UnicodeString value(bytes.data(), static_cast<int32_t>(bytes.size()), encoding);
    Text result;
    for (int i = 0; i < value.length();) {
        auto cp = value.char32At(i);
        result.push_back(cp);
        i += U16_LENGTH(cp);
    }
    return result;
#endif
}

inline std::string encode(const Text &text) {
#ifdef _WIN32
    std::vector<UChar> utf16;
    utf16.reserve(text.size() * 2);
    for (char32_t cp : text) {
        if (cp <= 0xFFFF) utf16.push_back(static_cast<UChar>(cp));
        else {
            const uint32_t c = static_cast<uint32_t>(cp) - 0x10000;
            utf16.push_back(static_cast<UChar>(0xD800 + (c >> 10)));
            utf16.push_back(static_cast<UChar>(0xDC00 + (c & 0x3FF)));
        }
    }
    if (utf16.empty()) return std::string();
    UErrorCode error = U_ZERO_ERROR;
    int32_t need = 0;
    u_strToUTF8WithSub(nullptr, 0, &need, utf16.data(), static_cast<int32_t>(utf16.size()),
        0xFFFD, nullptr, &error);
    if (error != U_BUFFER_OVERFLOW_ERROR && U_FAILURE(error)) return std::string();
    std::string result(static_cast<size_t>(need), '\0');
    error = U_ZERO_ERROR;
    int32_t written = 0;
    u_strToUTF8WithSub(result.empty() ? nullptr : &result[0], static_cast<int32_t>(result.size()),
        &written, utf16.data(), static_cast<int32_t>(utf16.size()), 0xFFFD, nullptr, &error);
    if (U_FAILURE(error) || written < 0) return std::string();
    result.resize(static_cast<size_t>(written));
    return result;
#else
    icu::UnicodeString value;
    for (char32_t cp : text) value.append(static_cast<UChar32>(cp));
    std::string result;
    return value.toUTF8String(result);
#endif
}

// Match japanese-readings.ts: cheapest reading per word, then longest match.
struct Readings {
    struct Entry { int cost; Text reading; };
    std::unordered_map<Text, Entry> words;
    size_t longest = 1;
};

inline void load(Readings &known, const std::string &dir) {
    auto &[words, longest] = known;
    for (auto file : {"Adj", "Adverb", "Noun.adjv", "Noun.adverbal", "Noun", "Noun.place",
                      "Noun.proper", "Noun.verbal", "Prefix", "Suffix", "Verb"}) {
        std::ifstream csv(dir + "/" + file + ".csv");
        if (!csv) throw std::runtime_error("Missing readings");
        std::string line;
        while (std::getline(csv, line)) {
            std::istringstream row(line);
            std::string word, cost, field;
            for (int i = 0; i <= 12; ++i) {
                if (!std::getline(row, field, ',')) { field.clear(); break; }
                if (i == 0) word = field;
                if (i == 3) cost = field;
            }
            if (word.empty() || field.empty()) continue;
            Text key = decode(word, "EUC-JP");
            if (std::none_of(key.begin(), key.end(), [](char32_t cp) {
                    return u_getIntPropertyValue(cp, UCHAR_SCRIPT) == USCRIPT_HAN;
                })) continue;
            int score = std::stoi(cost);
            auto old = words.find(key);
            if (old != words.end() && old->second.cost <= score) continue;
            longest = std::max(longest, key.size());
            words[key] = {score, decode(field, "EUC-JP")};
        }
    }
}

inline Text readings(const Readings &known, const Text &text) {
    const auto &[words, longest] = known;
    Text result;
    for (size_t i = 0; i < text.size();) {
        size_t n = std::min(longest, text.size() - i);
        while (n > 1 && !words.count(text.substr(i, n))) --n;
        auto it = words.find(text.substr(i, n));
        if (it == words.end()) result += text[i];
        else result += it->second.reading;
        i += n;
    }
    return result;
}

inline Sentences espeak(const std::string &text, const char *voice) {
    std::unique_ptr<PiperPhonemizeResult, decltype(&PiperPhonemizeDestroyResult)> result(
        PiperPhonemizeText(text.c_str(), voice), PiperPhonemizeDestroyResult);
    if (!result) throw std::runtime_error(std::string("espeak-ng failed to phonemize text with voice ") + voice);
    Sentences lines;
    for (int i = 0; i < PiperPhonemizeResultGetNumSentences(result.get()); ++i) {
        const int n = PiperPhonemizeResultGetNumPhonemes(result.get(), i);
        const auto phones = PiperPhonemizeResultGetPhonemes(result.get(), i);
        if (n > 0) lines.emplace_back(phones, phones + n);
    }
    return lines;
}

class Frontend {
    std::string dir;
    Readings japanese;
    std::unordered_set<int32_t> tokens;
    std::unordered_map<Text, Sentence> lexicon;
    static bool han(char32_t cp) { return cp >= U'一' && cp <= U'鿿'; }

    Sentences phonemes(const std::string &text, const char *voice) const {
        Sentences lines;
        for (const auto &phones : espeak(text, voice)) {
            Sentence line;
            for (auto cp : phones) {
                if (!tokens.count(cp)) continue;
                line.push_back(cp);
                if (cp == '.') line.push_back(' ');
            }
            if (!line.empty()) lines.push_back(std::move(line));
        }
        return lines;
    }

    Sentences chinese(const Text &run) const {
        Sentences lines;
        for (size_t i = 0; i < run.size();) {
            size_t n = std::min<size_t>(10, run.size() - i);
            while (n > 1 && !lexicon.count(run.substr(i, n))) --n;
            auto it = lexicon.find(run.substr(i, n));
            i += n;
            if (it == lexicon.end()) continue;
            const auto &phones = it->second;
            if (lines.empty() || lines.back().size() + phones.size() > 400) lines.emplace_back();
            lines.back().insert(lines.back().end(), phones.begin(), phones.end());
        }
        return lines;
    }

public:
    explicit Frontend(const std::string &root) : dir(root) {
        std::ifstream file(dir + "/tokens.txt");
        std::string row;
        while (std::getline(file, row)) {
            auto symbol = decode(row.substr(0, row.rfind(' ')));
            if (symbol.size() == 1) tokens.insert(symbol[0]);
        }
        if (tokens.empty()) throw std::runtime_error("Missing tokens");
    }

    // `latin` reads what is not Chinese in a Chinese text.
    Sentences run(const std::string &text, const std::string &voice, const std::string &latin, bool chinese_lexicon) {
        if (voice == "ja") {
            if (japanese.words.empty()) load(japanese, dir);
            return phonemes(encode(readings(japanese, decode(text))), "ja");
        }
        if (!chinese_lexicon) return phonemes(text, voice.c_str());
        std::ifstream file(dir + "/lexicon-zh.txt");
        if (!file) throw std::runtime_error("Missing lexicon");
        std::string row;
        if (!lexicon.empty()) file.setstate(std::ios::eofbit);
        while (std::getline(file, row)) {
            std::istringstream fields(row);
            std::string key, symbol;
            fields >> key;
            Sentence line;
            while (fields >> symbol) {
                auto cp = decode(symbol);
                if (cp.size() != 1 || !tokens.count(cp[0])) { line.clear(); break; }
                line.push_back(cp[0]);
            }
            if (!line.empty()) lexicon.emplace(decode(key), std::move(line));
        }
        Text normalized;
        const Text before = U"，:、；：。？！", after = U",,,;:.?!";
        for (auto cp : decode(text)) {
            auto pos = before.find(cp);
            if (pos != Text::npos) cp = after[pos];
            if (u_isUWhiteSpace(cp) || cp == 0xfeff) {
                if (!normalized.empty() && normalized.back() == ' ') continue;
                cp = ' ';
            }
            normalized += cp;
        }
        Sentences lines;
        for (size_t i = 0; i < normalized.size();) {
            size_t end = i + 1;
            while (end < normalized.size() && han(normalized[i]) == han(normalized[end])) ++end;
            auto run = normalized.substr(i, end - i);
            i = end;
            Sentences part;
            if (han(run[0])) part = chinese(run);
            else if (run.size() == 1 && Text(U";:,.!?—…\"()“”").find(run[0]) != Text::npos) {
                if (tokens.count(run[0])) part.push_back({static_cast<int32_t>(run[0])});
            } else part = phonemes(encode(run), latin.c_str());
            for (auto &line : part) {
                size_t len = line.size() + 2;
                if (!lines.empty() && len <= 12 && (lines.back().size() + 2 + len < 50 || len < 5)
                    && lines.back().size() + line.size() <= 400) {
                    lines.back().insert(lines.back().end(), line.begin(), line.end());
                } else lines.push_back(std::move(line));
            }
        }
        return lines;
    }
};
}
