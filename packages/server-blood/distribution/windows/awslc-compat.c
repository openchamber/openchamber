/* What the MinGW runtime would add to AWS-LC. The server links against the plain UCRT. */
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#undef RtlSecureZeroMemory
PVOID WINAPI RtlSecureZeroMemory(PVOID data, SIZE_T size) {
    volatile unsigned char *p = data;
    while (size--) *p++ = 0;
    return data;
}

/* Division of two 128-bit numbers, which both compilers call by these names.
 * ARM64 compiler-rt already provides them; MinGW x64 needs these stubs. */
#if !defined(__aarch64__) && !defined(_M_ARM64)
typedef unsigned __int128 wide;
static wide divide(wide a, wide b, wide *rest) {
    wide q = 0, r = 0;
    for (int i = 127; i >= 0; i--) {
        r = (r << 1) | ((a >> i) & 1);
        if (r >= b) { r -= b; q |= (wide)1 << i; }
    }
    *rest = r;
    return q;
}
wide __udivti3(wide a, wide b) {
    wide rest;
    return divide(a, b, &rest);
}
wide __umodti3(wide a, wide b) {
    wide rest;
    divide(a, b, &rest);
    return rest;
}
#endif

/* Only for the text of a failed name lookup inside a BIO nobody here opens. */
char *gai_strerrorA(int code) {
    (void)code;
    return (char *)"lookup failed";
}
