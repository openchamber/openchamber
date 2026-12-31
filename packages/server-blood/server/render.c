// Port of speech-controls.ts. All DSP runs on the synthesis worker.
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static double factor(double x) {
    return isfinite(x) ? fmin(2, fmax(.5, x)) : 1;
}

static void le16(uint8_t *p, uint16_t x) {
    p[0] = x;
    p[1] = x >> 8;
}

static void le32(uint8_t *p, uint32_t x) {
    le16(p, x);
    le16(p + 2, x >> 16);
}

static int match_wave(const int16_t *src, const int16_t *dst, int n,
                      int center, int window, int overlap) {
    int radius = window / 4;
    int low = center < radius ? 0 : center - radius;
    int high = center + radius > n - window ? n - window : center + radius;
    int best = center;
    double score = 0;
    for (int step = 4; step; step /= 4) {
        for (int k = low; k <= high; k += step) {
            double dot = 0, power = 0;
            for (int j = 0; j < overlap; j += 3) {
                double sample = src[k + j];
                dot += sample * dst[j];
                power += sample * sample;
            }
            double similarity = dot / sqrt(1 + power) * (1 - .02 * abs(center - k) / radius);
            if (similarity > score) {
                score = similarity;
                best = k;
            }
        }
        if (low < best - 3) low = best - 3;
        if (high > best + 3) high = best + 3;
    }
    return best;
}

static void stretch(const int16_t *src, int n, int16_t *dst, int len, int rate) {
    int window = (int)floor(.032 * rate + .5);
    if (window > n / 2) window = n / 2;
    if (window > len / 2) window = len / 2;
    if (window < 4) {
        for (int i = 0; i < len; ++i) dst[i] = src[(int64_t)i * n / len];
        return;
    }
    memcpy(dst, src, window * sizeof(*src));
    int steps = (2 * (len - window) + window - 1) / window;
    int previous = 0;
    for (int i = 1; i <= steps; ++i) {
        int offset = (int)floor((double)(len - window) * i / steps + .5);
        int overlap = previous + window - offset;
        int center = (int)floor((double)(n - window) * i / steps + .5);
        int start = i == steps ? center : match_wave(src, dst + offset, n, center, window, overlap);
        for (int j = 0; j < overlap; ++j) {
            double mix = (double)j / overlap;
            dst[offset + j] = floor((1 - mix) * dst[offset + j] + mix * src[start + j] + .5);
        }
        memcpy(dst + offset + overlap, src + start + overlap, (window - overlap) * sizeof(*src));
        previous = offset;
    }
}

uint64_t oc_kokoro_render(const float *samples, uint64_t count, uint64_t rate,
                          double speed, double pitch, uint8_t *wav, uint64_t cap) {
    if (!wav || (count && !samples) || count > 14400000 || rate < 5 || rate > 192000) return 0;
    int n = count ? count : (rate + 2) / 5;
    int length = (int)floor(n / factor(speed) + .5);
    int len = (int)floor(length * factor(pitch) + .5);
    uint64_t bytes = 44 + 2 * length;
    if (bytes > cap) return 0;
    int16_t *input = calloc(n, sizeof(*input));
    if (!input) return 0;
    for (int i = 0; i < n && count; ++i) {
        double x = samples[i];
        input[i] = isnan(x) ? 0 : floor(fmax(-1, fmin(1, x)) * 32767 + .5);
    }
    int16_t *out = input;
    if (len != n) {
        out = malloc(len * sizeof(*out));
        if (out) stretch(input, n, out, len, rate);
        free(input);
        if (!out) return 0;
    }
    memcpy(wav, "RIFF", 4);
    le32(wav + 4, bytes - 8);
    memcpy(wav + 8, "WAVEfmt ", 8);
    le32(wav + 16, 16);
    le16(wav + 20, 1);
    le16(wav + 22, 1);
    le32(wav + 24, rate);
    le32(wav + 28, rate * 2);
    le16(wav + 32, 2);
    le16(wav + 34, 16);
    memcpy(wav + 36, "data", 4);
    le32(wav + 40, bytes - 44);
    for (int i = 0; i < length; ++i) {
        double position = (double)i * len / length;
        int index = (int)position;
        int left = out[index], right = index + 1 < len ? out[index + 1] : left;
        int sample = (int)floor(left + (right - left) * (position - index) + .5);
        le16(wav + 44 + 2 * i, sample);
    }
    free(out);
    return bytes;
}
