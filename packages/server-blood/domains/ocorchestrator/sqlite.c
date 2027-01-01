#include <sqlite3.h>
#include <string.h>
#include <unicode/ucasemap.h>
#ifdef _WIN32
#include <winfs.h>
#else
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

// Root locale matches JS toLowerCase, including contextual final sigma.
int ocorch_lower(const char *text, size_t n, char *out, size_t cap) {
    if (n > INT32_MAX || cap > INT32_MAX) return -1;
    UErrorCode status = U_ZERO_ERROR;
    UCaseMap *map = ucasemap_open("", 0, &status);
    if (U_FAILURE(status)) return -1;
    int32_t bytes = ucasemap_utf8ToLower(map, out, (int32_t)cap, text, (int32_t)n, &status);
    ucasemap_close(map);
    return U_SUCCESS(status) ? bytes : -1;
}

// Blood MutPtr requires a non-null address even on failure.
static unsigned char invalid;
int ocorch_valid(void *p) { return p != &invalid; }

int ocorch_present(const char *path) {
    struct stat s;
    if (lstat(path, &s)) return errno == ENOENT ? 0 : -1;
    return S_ISREG(s.st_mode) && (!geteuid() || s.st_uid == geteuid()) && s.st_nlink == 1 ? 1 : -1;
}

static int ensure_parent(const char *path) {
    char copy[PATH_MAX];
#ifdef _WIN32
    const size_t root = 3;
    if (!ocwf_absolute(path) || strlen(path) >= sizeof copy) return 0;
#else
    const size_t root = 1;
    if (*path != '/' || strlen(path) >= sizeof copy) return 0;
#endif
    strcpy(copy, path);
    for (char *p = copy + root; *p; ++p) {
        if (*p != '/') continue;
        *p = 0;
        if (mkdir(copy, 0700) && errno != EEXIST) return 0;
        *p = '/';
    }
    return 1;
}

sqlite3 *ocorch_open(const char *path, int create) {
    if (!sqlite3_threadsafe()) return (void *)&invalid;
    if (create) {
        if (!ensure_parent(path)) return (void *)&invalid;
        // Closing another fd for an existing SQLite file can drop this
        // process's POSIX locks, including locks held by other services.
        int fd = open(path, O_CREAT | O_EXCL | O_RDWR | O_CLOEXEC, 0600);
        if (fd >= 0) close(fd);
        else if (errno != EEXIST) return (void *)&invalid;
    }
    if (ocorch_present(path) != 1) return (void *)&invalid;
    if (create && fchmodat(AT_FDCWD, path, 0600, AT_SYMLINK_NOFOLLOW)) return (void *)&invalid;
    sqlite3 *db = NULL;
    int flags = SQLITE_OPEN_NOFOLLOW | SQLITE_OPEN_FULLMUTEX |
                (create ? SQLITE_OPEN_READWRITE : SQLITE_OPEN_READONLY);
    if (sqlite3_open_v2(path, &db, flags, NULL) || !sqlite3_db_mutex(db) ||
        sqlite3_busy_timeout(db, 3000)) {
        sqlite3_close(db);
        return (void *)&invalid;
    }
    return db;
}

int ocorch_exec(sqlite3 *db, const char *sql) {
    return sqlite3_exec(db, sql, NULL, NULL, NULL);
}

sqlite3_stmt *ocorch_prepare(sqlite3 *db, const char *sql) {
    sqlite3_stmt *stmt = NULL;
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) || !stmt) return (void *)&invalid;
    return stmt;
}

int ocorch_bind(sqlite3_stmt *s, int i, int blob, const char *data, size_t n) {
    if (n > INT_MAX) return SQLITE_TOOBIG;
    return blob ? sqlite3_bind_blob(s, i, n ? data : "", (int)n, SQLITE_TRANSIENT)
                : sqlite3_bind_text(s, i, n ? data : "", (int)n, SQLITE_TRANSIENT);
}

int ocorch_copy(sqlite3_stmt *s, int i, char *out, size_t n) {
    const void *p = sqlite3_column_blob(s, i);
    if (n != (size_t)sqlite3_column_bytes(s, i) || (!p && n)) return 0;
    if (n) memcpy(out, p, n);
    return 1;
}
