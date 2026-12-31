#include <stdint.h>
#include <time.h>

// Offset-free log timestamps use the host's local zone, including DST.
int64_t oc_diag_local(int64_t utc) {
    time_t seconds = (time_t)utc;
    struct tm parts;
#ifdef _WIN32
    if (gmtime_s(&parts, &seconds)) return -1;
#else
    if (!gmtime_r(&seconds, &parts)) return -1;
#endif
    parts.tm_isdst = -1;
    return (int64_t)mktime(&parts);
}
