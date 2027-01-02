// The wall clock of one server under test, moved by the signed milliseconds in
// the eight-byte file $PARITY_CLOCK. Timers keep the real monotonic clock, as
// they do on a computer that wakes up or changes its time.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <pthread.h>
#include <semaphore.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static volatile int64_t *shift;
static int (*real_clock)(clockid_t, struct timespec *);

__attribute__((constructor)) static void open_clock(void) {
    real_clock = dlsym(RTLD_NEXT, "clock_gettime");
    const char *path = getenv("PARITY_CLOCK");
    int fd = path ? open(path, O_RDONLY | O_CLOEXEC) : -1;
    if (fd < 0) return;
    void *page = mmap(NULL, 8, PROT_READ, MAP_SHARED, fd, 0);
    if (page != MAP_FAILED) shift = page;
    close(fd);
}

int clock_gettime(clockid_t id, struct timespec *out) {
    if (!real_clock) real_clock = dlsym(RTLD_NEXT, "clock_gettime");
    int result = real_clock(id, out);
    if (!result && shift && (id == CLOCK_REALTIME || id == CLOCK_REALTIME_COARSE)) {
        int64_t ns = out->tv_nsec + (*shift % 1000) * 1000000;
        out->tv_sec += *shift / 1000 + (ns >= 1000000000) - (ns < 0);
        out->tv_nsec = ns < 0 ? ns + 1000000000 : ns % 1000000000;
    }
    return result;
}

int gettimeofday(struct timeval *restrict out, void *restrict zone) {
    (void)zone;
    struct timespec now;
    if (clock_gettime(CLOCK_REALTIME, &now)) return -1;
    if (out) { out->tv_sec = now.tv_sec; out->tv_usec = now.tv_nsec / 1000; }
    return 0;
}

time_t time(time_t *out) {
    struct timespec now;
    clock_gettime(CLOCK_REALTIME, &now);
    if (out) *out = now.tv_sec;
    return now.tv_sec;
}

// A program reads the moved clock, adds its timeout and hands the sum to the
// kernel, which compares it with the real one. With the clock moved back every
// such wait ends at once, and threads that wait in a loop (the collector of Bun)
// take whole processors. So a moved deadline is moved back before the wait.
// A condition may count by the monotonic clock instead. That one starts near
// zero with the computer, so a deadline after 2001 belongs to the wall clock.
static const struct timespec *real_deadline(const struct timespec *moved, struct timespec *out) {
    if (!shift || !moved || moved->tv_sec < 1000000000) return moved;
    int64_t by = *shift, ns = moved->tv_nsec - (by % 1000) * 1000000;
    out->tv_sec = moved->tv_sec - by / 1000 + (ns >= 1000000000) - (ns < 0);
    out->tv_nsec = ns < 0 ? ns + 1000000000 : ns % 1000000000;
    return out;
}

int pthread_cond_timedwait(pthread_cond_t *restrict cond, pthread_mutex_t *restrict lock, const struct timespec *restrict until) {
    static int (*real)(pthread_cond_t *, pthread_mutex_t *, const struct timespec *);
    // glibc on x86-64 keeps an older condition under the same name, and dlsym may give that one.
    if (!real) real = dlvsym(RTLD_NEXT, "pthread_cond_timedwait", "GLIBC_2.3.2");
    if (!real) real = dlsym(RTLD_NEXT, "pthread_cond_timedwait");
    struct timespec own;
    return real(cond, lock, real_deadline(until, &own));
}

int sem_timedwait(sem_t *restrict sem, const struct timespec *restrict until) {
    static int (*real)(sem_t *, const struct timespec *);
    if (!real) real = dlsym(RTLD_NEXT, "sem_timedwait");
    struct timespec own;
    return real(sem, real_deadline(until, &own));
}
