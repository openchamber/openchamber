// Windows only. POSIX-shaped file calls for the C adapters of this workspace,
// so each adapter keeps one body and one set of checks. Include it last: the
// macros below replace CRT names, whose descriptors and modes are not enough.
//
// Differences an adapter must know:
// * A descriptor is a kernel handle (they fit 32 bits). Never pass a CRT or
//   Blood descriptor here, or one of these to them. Handles are not inherited.
// * Every create is private to the user, SYSTEM and Administrators. The mode
//   argument is ignored.
// * st_uid equals geteuid() only for a trusted owner and a DACL that lets no
//   other account write. S_IRGRP and S_IROTH then report other readers.
// * Names relative to a descriptor are single components. 8.3 aliases and
//   names Win32 would rewrite are refused.
// * Junctions and symlinks are S_ISLNK. Any other reparse point has no type.
#ifndef OCWF_H
#define OCWF_H
#ifndef _WIN32
#error "winfs.h is for Windows"
#endif
#include <direct.h>
#include <errno.h>
#include <io.h>
#include <limits.h>
#include <process.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>

struct ocwf_stat {
    uint64_t st_dev;
    unsigned __int128 st_ino;
    int64_t st_size, st_mtime;
    struct timespec st_ctim;
    uint32_t st_mode, st_uid, st_nlink;
};
struct ocwf_dirent { char d_name[768]; };
typedef struct ocwf_dir ocwf_dir;
typedef struct ocwf_stream ocwf_stream;
typedef struct { void *state; } ocwf_mutex;

enum {
    OCWF_CWD = -100, OCWF_READ = 0, OCWF_WRITE = 1, OCWF_BOTH = 2, OCWF_CREATE = 4, OCWF_EXCL = 8,
    OCWF_DIR = 16, OCWF_NOFOLLOW = 32, OCWF_NONE = 0, OCWF_REMOVE_DIR = 1, OCWF_NO_REPLACE = 1,
    OCWF_PATH = 4096, OCWF_NAME = 765
};

int ocwf_absolute(const char *path);
int ocwf_openat(int dir, const char *name, int flags, ...);
// Opens a checked file that nobody can replace, rename or delete until close.
int ocwf_pin(const char *path);
int ocwf_close(int fd);
int ocwf_dup(int fd);
int64_t ocwf_read(int fd, void *out, uint64_t size);
int64_t ocwf_write(int fd, const void *data, uint64_t size);
int ocwf_sync(int fd);
int ocwf_fstat(int fd, struct ocwf_stat *st);
int ocwf_fstatat(int dir, const char *name, struct ocwf_stat *st, int flags);
int ocwf_stat(const char *path, struct ocwf_stat *st);
// Creation time, as Node's birthtimeMs derives it.
int ocwf_birth(const char *path, struct timespec *out);
int ocwf_mkdir(const char *path);
char *ocwf_mkdtemp(char *pattern);
int ocwf_unlinkat(int dir, const char *name, int flags);
int ocwf_linkat(int from, const char *old, int to, const char *name);
int ocwf_renameat(int from, const char *old, int to, const char *name, int flags);
int ocwf_restrict(int dir, const char *name);
int64_t ocwf_readlinkat(int dir, const char *name, char *out, size_t size);
char *ocwf_realpath(const char *path, char *out);
void ocwf_discard(const char *path);
// The lock Blood's ocdirlock takes. Returns a descriptor for ocwf_unlock.
int ocwf_lock(int dir);
void ocwf_unlock(int lock);
ocwf_dir *ocwf_fdopendir(int fd);
struct ocwf_dirent *ocwf_readdir(ocwf_dir *dir);
int ocwf_dirfd(ocwf_dir *dir);
int ocwf_closedir(ocwf_dir *dir);
int ocwf_getpid(void);
int ocwf_alive(int64_t pid);
int ocwf_hostname(char *out, size_t size);
void ocwf_sleep(unsigned microseconds);
int ocwf_clock(struct timespec *out);
struct tm *ocwf_gmtime(const time_t *time, struct tm *out);
int ocwf_dprintf(int fd, const char *format, ...);
int ocwf_asprintf(char **out, const char *format, ...);
ocwf_stream *ocwf_memory(char **out, size_t *size);
int ocwf_print(ocwf_stream *stream, const char *format, ...);
int ocwf_finish(ocwf_stream *stream);
void ocwf_mutex_lock(ocwf_mutex *mutex);
void ocwf_mutex_unlock(ocwf_mutex *mutex);

#undef S_IFMT
#undef S_IFREG
#undef S_IFDIR
#undef S_IFLNK
#undef S_ISREG
#undef S_ISDIR
#undef S_ISLNK
#define S_IFMT 0170000
#define S_IFREG 0100000
#define S_IFDIR 0040000
#define S_IFLNK 0120000
#define S_ISREG(m) (((m) & S_IFMT) == S_IFREG)
#define S_ISDIR(m) (((m) & S_IFMT) == S_IFDIR)
#define S_ISLNK(m) (((m) & S_IFMT) == S_IFLNK)

#ifndef OCWF_IMPLEMENTATION
#undef PATH_MAX
#undef NAME_MAX
#undef O_RDONLY
#undef O_WRONLY
#undef O_RDWR
#undef O_CREAT
#undef O_EXCL
#undef O_NONBLOCK
#undef O_CLOEXEC
#undef O_DIRECTORY
#undef O_NOFOLLOW
#undef AT_FDCWD
#undef AT_SYMLINK_NOFOLLOW
#undef AT_REMOVEDIR
#define PATH_MAX OCWF_PATH
#define NAME_MAX OCWF_NAME
#define O_RDONLY OCWF_READ
#define O_WRONLY OCWF_WRITE
#define O_RDWR OCWF_BOTH
#define O_CREAT OCWF_CREATE
#define O_EXCL OCWF_EXCL
#define O_DIRECTORY OCWF_DIR
#define O_NOFOLLOW OCWF_NOFOLLOW
#define O_NONBLOCK OCWF_NONE
#define O_CLOEXEC OCWF_NONE
#define AT_FDCWD OCWF_CWD
#define AT_SYMLINK_NOFOLLOW OCWF_NOFOLLOW
#define AT_REMOVEDIR OCWF_REMOVE_DIR
#define RENAME_NOREPLACE OCWF_NO_REPLACE
#define F_DUPFD_CLOEXEC 1

#undef stat
#undef fstat
#undef lstat
#undef open
#undef read
#undef write
#undef close
#undef dup
#undef unlink
#undef mkdir
#undef rename
#undef getpid
#undef off_t
#undef ssize_t
#undef pid_t
#undef gmtime_r
#undef clock_gettime
#undef asprintf
#define stat ocwf_stat
#define fstat(fd, st) ocwf_fstat(fd, st)
#define lstat(path, st) ocwf_fstatat(OCWF_CWD, path, st, OCWF_NOFOLLOW)
#define fstatat(dir, name, st, flags) ocwf_fstatat(dir, name, st, flags)
#define open(path, ...) ocwf_openat(OCWF_CWD, path, __VA_ARGS__)
#define openat(dir, name, ...) ocwf_openat(dir, name, __VA_ARGS__)
#define read(fd, out, size) ocwf_read(fd, out, size)
#define write(fd, data, size) ocwf_write(fd, data, size)
#define close(fd) ocwf_close(fd)
#define dup(fd) ocwf_dup(fd)
// Only F_DUPFD_CLOEXEC exists. Any other command fails to compile.
#define fcntl(fd, command, arg) ((void)sizeof(char[(command) == F_DUPFD_CLOEXEC && (arg) == 0 ? 1 : -1]), ocwf_dup(fd))
#define fsync(fd) ocwf_sync(fd)
#define mkdir(path, mode) ocwf_mkdir(path)
#define mkdtemp(pattern) ocwf_mkdtemp(pattern)
#define unlink(path) ocwf_unlinkat(OCWF_CWD, path, 0)
#define unlinkat(dir, name, flags) ocwf_unlinkat(dir, name, flags)
#define linkat(from, old, to, name, flags) ((void)sizeof(char[(flags) == 0 ? 1 : -1]), ocwf_linkat(from, old, to, name))
#define rename(old, name) ocwf_renameat(OCWF_CWD, old, OCWF_CWD, name, 0)
#define renameat(from, old, to, name) ocwf_renameat(from, old, to, name, 0)
#define renameat2(from, old, to, name, flags) ocwf_renameat(from, old, to, name, flags)
#define fchmodat(dir, name, mode, flags) ((void)sizeof(char[(mode) == 0600 ? 1 : -1]), ocwf_restrict(dir, name))
#define readlinkat(dir, name, out, size) ocwf_readlinkat(dir, name, out, size)
#define realpath(path, out) ocwf_realpath(path, out)
#define DIR ocwf_dir
#define dirent ocwf_dirent
#define fdopendir(fd) ocwf_fdopendir(fd)
#define readdir(dir) ocwf_readdir(dir)
#define dirfd(dir) ocwf_dirfd(dir)
#define closedir(dir) ocwf_closedir(dir)
#define geteuid() 0u
#define getuid() 0u
#define getpid() ocwf_getpid()
#define kill(pid, signal) ((void)sizeof(char[(signal) == 0 ? 1 : -1]), ocwf_alive(pid))
#define gethostname(out, size) ocwf_hostname(out, size)
#define usleep(us) ocwf_sleep(us)
#define clock_gettime(clock, out) ocwf_clock(out)
#define gmtime_r(time, out) ocwf_gmtime(time, out)
#define dprintf(fd, ...) ocwf_dprintf(fd, __VA_ARGS__)
#define asprintf(out, ...) ocwf_asprintf(out, __VA_ARGS__)
#define strdup(s) _strdup(s)
#define off_t int64_t
#define ssize_t int64_t
#define pid_t int64_t

// SQLite on Windows ignores SQLITE_OPEN_NOFOLLOW and opens by name. The pin
// makes that name stay the checked file while SQLite opens it.
#ifdef SQLITE_VERSION
static inline int ocwf_sqlite_open(const char *path, sqlite3 **db, int flags) {
    struct ocwf_stat st;
    int pin = ocwf_pin(path);
    if (pin < 0) return SQLITE_CANTOPEN;
    int rc = !ocwf_fstat(pin, &st) && S_ISREG(st.st_mode) && st.st_nlink == 1 && !st.st_uid
        ? sqlite3_open_v2(path, db, flags, NULL) : SQLITE_CANTOPEN;
    ocwf_close(pin);
    return rc;
}
#define sqlite3_open_v2(path, db, flags, vfs) ((void)(vfs), ocwf_sqlite_open(path, db, flags))
#endif
#endif
#endif
