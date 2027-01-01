#include <stdint.h>
#include <string.h>

// The build supplies only quoted data rows. Empty slots are unavailable.
static const char *const rows[72] = {
#if __has_include(<oc_page.inc>)
#include <oc_page.inc>
#else
    [7] = "",
#endif
#if __has_include(<oc_builtin.inc>)
#include <oc_builtin.inc>
#endif
#if __has_include(<oc_guests.inc>)
#include <oc_guests.inc>
#endif
#if __has_include(<oc_account.inc>)
#include <oc_account.inc>
#endif
#if __has_include(<oc_shell.inc>)
#include <oc_shell.inc>
#endif
};

uint64_t occore_image_read(uint64_t slot, unsigned char *out, uint64_t size) {
    if (slot >= sizeof(rows) / sizeof(rows[0]) || !rows[slot]) return 0;
    size_t n = strlen(rows[slot]);
    if (size >= n && n) memcpy(out, rows[slot], n);
    return n;
}
