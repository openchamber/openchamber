#define _GNU_SOURCE
#define _POSIX_C_SOURCE 200809L
#ifdef _WIN32
#include <winfs.h>
#else
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/syscall.h>
#endif
#endif

// kill() also finds a thread by its number. After a crash in a container the old
// number often belongs to a thread of the new server, which is not the owner.
static int process_lives(pid_t pid) {
#ifdef __linux__
    return syscall(SYS_tgkill, pid, pid, 0) == 0 || errno != ESRCH;
#else
    return kill(pid, 0) == 0 || errno != ESRCH;
#endif
}

int ocsquad_alive(uint64_t pid) {
    return pid > INT32_MAX || process_lives((pid_t)pid);
}

int ocsquad_capture(const char *path, unsigned char *out, size_t cap) {
    struct stat before, current;
    if (lstat(path, &before) || !S_ISREG(before.st_mode) || before.st_nlink != 1) return -1;
    int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return -1;
    int result = -1;
    if (fstat(fd, &current) || !S_ISREG(current.st_mode) || current.st_nlink != 1 ||
        current.st_uid != getuid() || current.st_dev != before.st_dev || current.st_ino != before.st_ino ||
        current.st_size <= 0 || (uint64_t)current.st_size > cap) goto done;
    size_t count = 0;
    while (count < (size_t)current.st_size) {
        ssize_t n = read(fd, out + count, (size_t)current.st_size - count);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) goto done;
        count += (size_t)n;
    }
    result = (int)count;
done:
    close(fd);
    return result;
}

void ocsquad_discard(const char *path) {
    unlink(path);
}
