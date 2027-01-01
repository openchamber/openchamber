#include <sqlite3.h>
#include <string.h>
#ifdef _WIN32
#include <winfs.h>
#else
#include <fcntl.h>
#include <limits.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

// Blood 0.0.19 requires a non-null MutPtr even on failure. Only compare
// the address of this sentinel, never dereference it.
static unsigned char invalid;
int ocsearch_valid(void *p) { return p != &invalid; }

// Keep handles opaque. The Blood caller closes them on every structured exit.
sqlite3 *ocsearch_open(const char *path, int create) {
    if (!sqlite3_threadsafe()) return (void *)&invalid;
    if (create) {
        int fd = open(path, O_CREAT | O_EXCL | O_RDWR | O_CLOEXEC, 0600);
        if (fd >= 0) close(fd);
    }
    struct stat s;
    if (lstat(path, &s) || !S_ISREG(s.st_mode) || s.st_nlink != 1 || (geteuid() && s.st_uid != geteuid()))
        return (void *)&invalid;
    sqlite3 *db = NULL;
    if (sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_NOFOLLOW | SQLITE_OPEN_FULLMUTEX, NULL) != SQLITE_OK
        || !sqlite3_db_mutex(db)) {
        sqlite3_close(db);
        return (void *)&invalid;
    }
    sqlite3_busy_timeout(db, 2500);
    return db;
}

int ocsearch_exec(sqlite3 *db, const char *sql) {
    return sqlite3_exec(db, sql, NULL, NULL, NULL);
}

sqlite3_stmt *ocsearch_prepare(sqlite3 *db, const char *sql) {
    sqlite3_stmt *stmt = NULL;
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK || !stmt) return (void *)&invalid;
    return stmt;
}

int ocsearch_bind(sqlite3_stmt *stmt, int index, const char *data, size_t size) {
    if (size > INT_MAX) return SQLITE_TOOBIG;
    return sqlite3_bind_text(stmt, index, size ? data : "", (int)size, SQLITE_TRANSIENT);
}

int ocsearch_copy(sqlite3_stmt *stmt, int col, char *out, size_t size) {
    const unsigned char *text = sqlite3_column_text(stmt, col);
    if (!text || size != (size_t)sqlite3_column_bytes(stmt, col)) return 0;
    if (size) memcpy(out, text, size);
    return 1;
}
