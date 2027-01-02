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

/* Division of two 128-bit numbers comes from the runtime of Blood 0.0.30. */

/* Only for the text of a failed name lookup inside a BIO nobody here opens. */
char *gai_strerrorA(int code) {
    (void)code;
    return (char *)"lookup failed";
}
