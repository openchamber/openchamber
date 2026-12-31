#include <stdint.h>
#include <unicode/ucasemap.h>
#include <unicode/ucol.h>
#include <unicode/uchar.h>

int32_t oc_model_word(uint32_t c) {
    return (U_GET_GC_MASK(c) & (U_GC_L_MASK | U_GC_N_MASK)) != 0;
}

int32_t oc_model_lower(const char *text, size_t n, char *out, size_t cap) {
    if (n > INT32_MAX || cap > INT32_MAX) return -1;
    UErrorCode status = U_ZERO_ERROR;
    UCaseMap *map = ucasemap_open("", 0, &status);
    if (!map) return -1;
    int32_t size = ucasemap_utf8ToLower(map, out, (int32_t)cap, text, (int32_t)n, &status);
    ucasemap_close(map);
    return U_SUCCESS(status) ? size : -1;
}

// Compare the distinct provider IDs with the same ICU locale as the web host.
int32_t oc_model_compare(const char *a, size_t an, const char *b, size_t bn) {
    if (an > INT32_MAX || bn > INT32_MAX) return 2;
    UErrorCode status = U_ZERO_ERROR;
    UCollator *collator = ucol_open("en-US", &status);
    if (!collator) return 2;
    UCollationResult result = ucol_strcollUTF8(collator, a, (int32_t)an, b, (int32_t)bn, &status);
    ucol_close(collator);
    return U_SUCCESS(status) ? result : 2;
}
