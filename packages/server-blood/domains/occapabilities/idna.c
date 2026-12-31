#include <stdint.h>
#include <unicode/uidna.h>

// WHATWG domain-to-ASCII uses nontransitional UTS #46 without DNS length
// or hyphen checks. The caller checks forbidden host bytes and numeric hosts.
int32_t occap_ascii(const char *input, uint64_t length, char *out, uint64_t capacity) {
    if (!length || length > INT32_MAX || capacity > INT32_MAX) return 0;
    UErrorCode status = U_ZERO_ERROR;
    UIDNA *idna = uidna_openUTS46(UIDNA_CHECK_BIDI | UIDNA_CHECK_CONTEXTJ |
                                  UIDNA_NONTRANSITIONAL_TO_ASCII, &status);
    if (U_FAILURE(status) || !idna) return 0;
    UIDNAInfo info = UIDNA_INFO_INITIALIZER;
    int32_t size = uidna_nameToASCII_UTF8(idna, input, (int32_t)length, out,
                                          (int32_t)capacity, &info, &status);
    uidna_close(idna);
    if (U_FAILURE(status) && status != U_BUFFER_OVERFLOW_ERROR) return 0;
    uint32_t ignored = UIDNA_ERROR_EMPTY_LABEL | UIDNA_ERROR_LABEL_TOO_LONG |
                       UIDNA_ERROR_DOMAIN_NAME_TOO_LONG | UIDNA_ERROR_LEADING_HYPHEN |
                       UIDNA_ERROR_TRAILING_HYPHEN | UIDNA_ERROR_HYPHEN_3_4;
    return (info.errors & ~ignored) || size <= 0 ? 0 : size;
}
