#ifdef __linux__
#include <malloc.h>
#endif

// Request bodies are large and short-lived. By default glibc stops returning
// such blocks to the system after the first ones are freed, so a burst leaves
// the process at almost twice the memory it uses. A fixed threshold keeps
// every block from 128 KiB up in a mapping of its own.
int occore_heap(void) {
#ifdef __GLIBC__
    return mallopt(M_MMAP_THRESHOLD, 131072);
#else
    return 1;
#endif
}
