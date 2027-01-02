#include <unicode/ucal.h>
#include <unicode/ustring.h>
#ifdef _WIN32
#include <winfs.h>
#else
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/syscall.h>
#endif
#endif

// Gives a finished file its name unless the name is taken. A disk without hard links, such as exFAT, gets a
// plain rename after a look.
static int name_new(int dir, const char *from, const char *to) {
    struct stat st;
    if (linkat(dir, from, dir, to, 0) == 0) {
        unlinkat(dir, from, 0);
        return 0;
    }
    if (errno == EEXIST) return -1;
    if (fstatat(dir, to, &st, AT_SYMLINK_NOFOLLOW) == 0) {
        errno = EEXIST;
        return -1;
    }
    return errno == ENOENT ? renameat(dir, from, dir, to) : -1;
}

// Use a calendar per operation. Changing TZ would race other worker threads.
static UCalendar *calendar(const char *zone) {
    UChar name[256], canonical[256];
    UErrorCode err = U_ZERO_ERROR;
    UBool system = 0;
    u_strFromUTF8(name, 256, NULL, zone, -1, &err);
    if (err != U_ZERO_ERROR) return NULL;
    ucal_getCanonicalTimeZoneID(name, -1, canonical, 256, &system, &err);
    if (!system || U_FAILURE(err)) return NULL;
    UCalendar *cal = ucal_open(name, -1, "en_US_POSIX", UCAL_GREGORIAN, &err);
    if (!cal || U_FAILURE(err)) return NULL;
    ucal_setAttribute(cal, UCAL_SKIPPED_WALL_TIME, UCAL_WALLTIME_NEXT_VALID);
    ucal_setAttribute(cal, UCAL_REPEATED_WALL_TIME, UCAL_WALLTIME_FIRST);
    return cal;
}

int64_t ocusage_date(const char *zone, int64_t ms) {
    UCalendar *cal = calendar(zone);
    if (!cal || ms < -62135596800000LL || ms > 253402300799999LL) {
        if (cal) ucal_close(cal);
        return -1;
    }
    UErrorCode err = U_ZERO_ERROR;
    ucal_setMillis(cal, (double)ms, &err);
    int64_t year = ucal_get(cal, UCAL_YEAR, &err);
    int month = ucal_get(cal, UCAL_MONTH, &err) + 1;
    int day = ucal_get(cal, UCAL_DATE, &err);
    ucal_close(cal);
    return U_FAILURE(err) ? -1 : year * 10000 + month * 100 + day;
}

// Minutes from UTC at this moment, daylight saving included. An unknown zone is UTC.
int64_t ocusage_offset(const char *zone, int64_t ms) {
    UCalendar *cal = calendar(zone);
    if (!cal) return 0;
    UErrorCode err = U_ZERO_ERROR;
    ucal_setMillis(cal, (double)ms, &err);
    int64_t offset = (int64_t)ucal_get(cal, UCAL_ZONE_OFFSET, &err) + ucal_get(cal, UCAL_DST_OFFSET, &err);
    ucal_close(cal);
    return U_FAILURE(err) ? 0 : offset / 60000;
}

int64_t ocusage_start(const char *zone, int64_t date, int32_t add) {
    UCalendar *cal = calendar(zone);
    if (!cal) return INT64_MIN;
    UErrorCode err = U_ZERO_ERROR;
    ucal_clear(cal);
    ucal_setDateTime(cal, date / 10000, date / 100 % 100 - 1, date % 100, 12, 0, 0, &err);
    ucal_add(cal, UCAL_DATE, add, &err);
    ucal_set(cal, UCAL_HOUR_OF_DAY, 0);
    int64_t ms = (int64_t)ucal_getMillis(cal, &err);
    ucal_close(cal);
    return U_FAILURE(err) ? INT64_MIN : ms;
}

static const char lock[] = "usage-history.lock";
static const char file[] = "usage-history.json";

static int holder(int dir) {
    char buf[64] = {0};
    int fd = openat(dir, lock, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return errno == ENOENT ? 0 : -1;
    struct stat s;
    ssize_t n = fstat(fd, &s) == 0 && S_ISREG(s.st_mode) ? read(fd, buf, sizeof(buf)-1) : -1;
    close(fd);
    if (n < 0) return -1;
    long pid = strtol(buf, NULL, 10);
    return pid > 0 && pid <= INT_MAX ? (int)pid : 0;
}

// kill() also finds a thread by its number. After a crash in a container the old
// number often belongs to a thread of the new server, which is not the owner.
static int process_lives(pid_t pid) {
#ifdef __linux__
    return syscall(SYS_tgkill, pid, pid, 0) == 0 || errno != ESRCH;
#else
    return kill(pid, 0) == 0 || errno != ESRCH;
#endif
}

// Serialize stale-lock takeover among native writers. The PID hard link is also
// visible to the web server and survives until the last network read settles.
int32_t ocusage_lock(const char *path, int32_t acquire) {
    int dir = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dir < 0) return -1;
    int result = -1;
    // Only the owner gives the lock back, so that needs no turn. The stop command holds the profile folder while it
    // waits for this server to end.
    if (!acquire) {
        int owner = holder(dir);
        if (owner >= 0) result = owner == getpid() ? unlinkat(dir, lock, 0) : 0;
        close(dir);
        return result;
    }
#ifdef _WIN32
    // Windows locks a file in the directory, the same one as ocdirlock.
    int guard = ocwf_lock(dir);
    if (guard < 0) goto done;
#else
    for (int i = 0; flock(dir, LOCK_EX | LOCK_NB) != 0; i++) {
        if (errno != EWOULDBLOCK || i == 100) { if (errno == EWOULDBLOCK) result = 0; goto done; }
        usleep(10000);
    }
#endif
    int owner = holder(dir);
    if (owner < 0) goto done;
    if (owner > 0 && owner != getpid() && process_lives(owner)) {
        result = 0;
        goto done;
    }
    if (unlinkat(dir, lock, 0) && errno != ENOENT) goto done;
    char claim[80], pid[32];
    snprintf(claim, sizeof(claim), ".usage-claim-%d", getpid());
    int len = snprintf(pid, sizeof(pid), "%d", getpid());
    unlinkat(dir, claim, 0);
    int fd = openat(dir, claim, O_CREAT | O_EXCL | O_CLOEXEC | O_WRONLY, 0600);
    if (fd < 0) goto done;
    int ok = write(fd, pid, len) == len;
    if (close(fd) == 0 && ok) result = name_new(dir, claim, lock) == 0 ? 1 : errno == EEXIST ? 0 : -1;
    unlinkat(dir, claim, 0);
done:
#ifdef _WIN32
    if (guard >= 0) ocwf_unlock(guard);
#endif
    close(dir);
    return result;
}

int32_t ocusage_aside(const char *path, int64_t now) {
    int dir = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dir < 0) return -1;
    char backup[100];
    snprintf(backup, sizeof(backup), "%s.unreadable-%lld", file, (long long)now);
    int result = -1;
    if (holder(dir) == getpid()) result = name_new(dir, file, backup);
    close(dir);
    return result;
}

int32_t ocusage_save(const char *path, const uint8_t *bytes, uint64_t len) {
    int dir = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dir < 0) return -1;
    int result = -1;
    if (holder(dir) != getpid()) goto done;
    const char tmp[] = ".usage-history.json.tmp";
    unlinkat(dir, tmp, 0);
    int fd = openat(dir, tmp, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
    if (fd < 0) goto done;
    while (len) {
        ssize_t n = write(fd, bytes, len);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) break;
        len -= n;
        bytes += n;
    }
    int ok = !len && fsync(fd) == 0;
    if (close(fd) == 0 && ok) result = renameat(dir, tmp, dir, file);
    if (result) unlinkat(dir, tmp, 0);
    else fsync(dir);
done:
    close(dir);
    return result;
}
