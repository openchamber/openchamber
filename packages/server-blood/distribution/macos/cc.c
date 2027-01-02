// The Blood runtime parks its threads with os_sync_wait_on_address, which macOS
// has since 14.4. These are the same calls one level down. They exist since macOS 11,
// and the C++ library of macOS uses them too. Linked into every Blood program, so
// each system runs the same code.
#include <errno.h>
#include <stddef.h>
#include <stdint.h>

int __ulock_wait2(uint32_t operation, void *address, uint64_t value, uint64_t nanoseconds, uint64_t second_value);
int __ulock_wake(uint32_t operation, void *address, uint64_t value);

// UL_COMPARE_AND_WAIT, its 64 bit and cross-process forms, and ULF_WAKE_ALL.
static int operation(size_t size, uint32_t flags) {
    if (flags > 1 || (size != 4 && size != 8)) { errno = EINVAL; return -1; }
    return size == 4 ? (flags ? 3 : 1) : (flags ? 6 : 5);
}

__attribute__((visibility("hidden"))) int os_sync_wait_on_address(void *address, uint64_t value, size_t size, uint32_t flags) {
    int op = operation(size, flags);
    return op < 0 ? -1 : __ulock_wait2((uint32_t)op, address, value, 0, 0);
}

__attribute__((visibility("hidden"))) int os_sync_wait_on_address_with_timeout(void *address, uint64_t value, size_t size, uint32_t flags,
                                                                               uint32_t clock, uint64_t nanoseconds) {
    int op = operation(size, flags);
    if (op < 0) return -1;
    // No time at all means no limit one level down. 32 is the only clock there is.
    if (!nanoseconds || clock != 32) { errno = EINVAL; return -1; }
    return __ulock_wait2((uint32_t)op, address, value, nanoseconds, 0);
}

__attribute__((visibility("hidden"))) int os_sync_wake_by_address_any(void *address, size_t size, uint32_t flags) {
    int op = operation(size, flags);
    return op < 0 ? -1 : __ulock_wake((uint32_t)op, address, 0);
}

__attribute__((visibility("hidden"))) int os_sync_wake_by_address_all(void *address, size_t size, uint32_t flags) {
    int op = operation(size, flags);
    return op < 0 ? -1 : __ulock_wake((uint32_t)op | 0x100, address, 0);
}
