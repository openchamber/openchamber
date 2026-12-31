#ifndef OC_RUNTIME_WIRE_H
#define OC_RUNTIME_WIRE_H
#include <stdint.h>
#include <string.h>

struct ocrb_query {
    char generation[32];
    unsigned char challenge[16];
};
struct ocrb_reply {
    struct ocrb_query query;
    char record[1024];
};
static inline int ocrb_hex(const char *s, size_t n) {
    return s && strlen(s) == n && strspn(s, "0123456789abcdef") == n;
}
#endif
