#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <openssl/evp.h>
#include <unicode/unorm2.h>
#include <unicode/ustring.h>

int32_t ocui_hmac(const unsigned char *key, size_t keylen,
                  const unsigned char *data, size_t length,
                  unsigned char *out, size_t capacity) {
    size_t written = 0;
    return capacity == 32 &&
        EVP_Q_mac(NULL, "HMAC", NULL, "SHA256", NULL, key, keylen,
                  data, length, out, capacity, &written) == out && written == capacity;
}

int32_t ocui_digest(const unsigned char *data, size_t length,
                    unsigned char *out, size_t capacity) {
    size_t written = 0;
    return capacity == 32 &&
        EVP_Q_digest(NULL, "SHA256", NULL, data, length, out, &written) == 1 &&
        written == capacity;
}

// Unlike an absent override, an unreadable one must never select the disk key.
int32_t ocui_override(char *out, size_t capacity) {
    const char *s = getenv("OPENCODE_JWT_SECRET");
    if (!s || !*s) return 0;
    size_t n = strlen(s);
    if (n > capacity || n > INT32_MAX) return -1;
    memcpy(out, s, n);
    return (int32_t)n;
}

// ECMAScript WhiteSpace + LineTerminator differs from ICU White_Space.
static int trim_char(UChar c) {
    return c == 0xfeff || (c != 0x85 && u_isUWhiteSpace(c));
}

int32_t ocui_normalize(const char *input, size_t length, char *out, size_t capacity) {
    if (!length || length > INT32_MAX || capacity > INT32_MAX) return 0;
    UErrorCode status = U_ZERO_ERROR;
    const UNormalizer2 *nfc = unorm2_getNFCInstance(&status);
    UChar *source = malloc(length * sizeof(UChar));
    UChar *normalized = malloc(capacity * sizeof(UChar));
    int32_t n = 0, written = 0;
    if (!source || !normalized || U_FAILURE(status)) goto done;
    u_strFromUTF8(source, length, &n, input, length, &status);
    if (U_FAILURE(status)) goto done;
    n = unorm2_normalize(nfc, source, n, normalized, capacity, &status);
    if (U_FAILURE(status)) goto done;
    int32_t start = 0;
    while (start < n && trim_char(normalized[start])) ++start;
    while (start < n && trim_char(normalized[n - 1])) --n;
    u_strToUTF8(out, capacity, &written, normalized + start, n - start, &status);
done:
    free(normalized);
    free(source);
    return U_FAILURE(status) ? 0 : written;
}
