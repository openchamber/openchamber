// Windows 10 1809 or later, x64. See winfs.h for the contract. Everything
// works on handles: a name is resolved once, relative to a pinned parent.
#define _CRT_RAND_S
#define _CRT_SECURE_NO_WARNINGS
#define _CRT_NONSTDC_NO_WARNINGS
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#define OCWF_IMPLEMENTATION
#include "winfs.h"
#include <stdarg.h>
#include <windows.h>
#include <winternl.h>
#include <winioctl.h>
#include <aclapi.h>

_Static_assert(sizeof(HANDLE) == 8, "x64 Windows required");

int32_t ocdl_trusted(uint64_t handle, int32_t exclusive); // windows.c

// The user-mode SDK does not declare these.
NTSTATUS NTAPI NtSetInformationFile(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
enum { LINK_CLASS = 11, RENAME_EX_CLASS = 65, DISPOSITION_EX_CLASS = 21 };
enum { RENAME_REPLACE = 1, RENAME_POSIX = 2, RENAME_IGNORE_READONLY = 0x40 };
enum { DELETE_FILE = 1, DELETE_POSIX = 2, DELETE_IGNORE_READONLY = 0x10 };
#define SHARE_ALL (FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
#define LOOK (FILE_READ_ATTRIBUTES | READ_CONTROL | SYNCHRONIZE)

typedef struct {
    ULONG flags; // The link class reads only the first byte, as a boolean.
    HANDLE root;
    ULONG bytes;
    WCHAR text[OCWF_PATH + 8];
} Target;

typedef struct {
    SECURITY_DESCRIPTOR sd;
    union { ACL acl; BYTE bytes[512]; } dacl;
} Private;

static HANDLE handle(int fd) { return (HANDLE)(intptr_t)fd; }

static int fail(int code) { errno = code; return -1; }

static int win_error(DWORD error) {
    switch (error) {
    case ERROR_FILE_NOT_FOUND: case ERROR_PATH_NOT_FOUND: return fail(ENOENT);
    case ERROR_ACCESS_DENIED: return fail(EACCES);
    case ERROR_SHARING_VIOLATION: case ERROR_LOCK_VIOLATION: case ERROR_DELETE_PENDING: return fail(EBUSY);
    case ERROR_DIR_NOT_EMPTY: return fail(ENOTEMPTY);
    case ERROR_FILE_EXISTS: case ERROR_ALREADY_EXISTS: return fail(EEXIST);
    case ERROR_DISK_FULL: return fail(ENOSPC);
    default: return fail(EIO);
    }
}

// A name whose delete is still pending stays busy: it is neither usable nor free.
static int nt_error(NTSTATUS status) {
    switch ((uint32_t)status) {
    case 0xC000000Fu: case 0xC0000034u: case 0xC000003Au: return fail(ENOENT);
    case 0xC0000035u: return fail(EEXIST);
    case 0xC0000022u: return fail(EACCES);
    case 0xC0000043u: case 0xC0000056u: return fail(EBUSY);
    case 0xC00000BAu: return fail(EISDIR);
    case 0xC0000103u: return fail(ENOTDIR);
    case 0xC0000101u: return fail(ENOTEMPTY);
    case 0xC0000033u: return fail(EINVAL);
    case 0xC000007Fu: return fail(ENOSPC);
    case 0xC00000D4u: return fail(EXDEV);
    default: return fail(EIO);
    }
}

// Handles use the low 32 bits, so a descriptor keeps the whole value.
static int descriptor(HANDLE h) {
    int fd = (int)(intptr_t)h;
    if (fd > 0 && handle(fd) == h) return fd;
    CloseHandle(h);
    return fail(EMFILE);
}

// Win32 strips trailing dots and spaces and gives ':' and wildcards a meaning.
static int component(const WCHAR *s, size_t n) {
    if (!n || n > 255 || s[n - 1] == L'.' || s[n - 1] == L' ') return 0;
    for (size_t i = 0; i < n; ++i)
        if (s[i] < 32 || wcschr(L"\\/:*?\"<>|", s[i])) return 0;
    return 1;
}

static int separator(WCHAR c) { return c == L'/' || c == L'\\'; }

// Produces one component, or an NT path from an absolute drive or share path.
static int target(int dir, const char *name, Target *out) {
    WCHAR text[OCWF_PATH];
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, text, OCWF_PATH);
    if (n <= 1) return fail(EINVAL);
    --n;
    memset(out, 0, offsetof(Target, text));
    size_t used = 0;
    if (dir != OCWF_CWD) {
        if (dir < 0) return fail(EBADF);
        if (!component(text, n)) return fail(EINVAL);
        out->root = handle(dir);
    } else {
        WCHAR drive = text[0] & ~0x20;
        int share = n > 4 && separator(text[0]) && separator(text[1]);
        if (!share && (n < 3 || drive < L'A' || drive > L'Z' || text[1] != L':' || !separator(text[2])))
            return fail(EINVAL);
        if (n > 3 && separator(text[n - 1])) --n;
        // component() refuses the "." and "?" that name devices.
        for (int at = share ? 2 : 3, end; at < n; at = end + 1) {
            for (end = at; end < n && text[end] != L'/' && text[end] != L'\\'; ++end) {}
            if (!component(text + at, end - at) || end == n - 1) return fail(EINVAL);
            if (end < n) text[end] = L'\\';
        }
        memcpy(out->text, L"\\??\\UNC", 7 * sizeof(WCHAR));
        used = share ? 7 : 4;
        // \\server becomes \??\UNC\server.
        if (share) memmove(text, text + 1, (size_t)n-- * sizeof(WCHAR));
        text[share ? 0 : 2] = L'\\';
    }
    memcpy(out->text + used, text, n * sizeof(WCHAR));
    out->bytes = (ULONG)((used + n) * sizeof(WCHAR));
    return 0;
}

int ocwf_absolute(const char *path) {
    Target t;
    return !target(OCWF_CWD, path, &t);
}

static int private_access(Private *p, DWORD inherit) {
    union { TOKEN_USER user; BYTE bytes[sizeof(TOKEN_USER) + SECURITY_MAX_SID_SIZE]; } self;
    BYTE sid[SECURITY_MAX_SID_SIZE];
    static const WELL_KNOWN_SID_TYPE others[] = {WinLocalSystemSid, WinBuiltinAdministratorsSid};
    HANDLE token;
    DWORD size;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return 0;
    int ok = GetTokenInformation(token, TokenUser, &self, sizeof self, &size);
    CloseHandle(token);
    PACL acl = &p->dacl.acl;
    ok = ok && InitializeAcl(acl, sizeof p->dacl, ACL_REVISION) &&
        AddAccessAllowedAceEx(acl, ACL_REVISION, inherit, FILE_ALL_ACCESS, self.user.User.Sid);
    for (int i = 0; ok && i < 2; ++i) {
        size = sizeof sid;
        ok = CreateWellKnownSid(others[i], NULL, sid, &size) &&
            AddAccessAllowedAceEx(acl, ACL_REVISION, inherit, FILE_ALL_ACCESS, sid);
    }
    return ok && InitializeSecurityDescriptor(&p->sd, SECURITY_DESCRIPTOR_REVISION) &&
        SetSecurityDescriptorDacl(&p->sd, TRUE, acl, FALSE) &&
        SetSecurityDescriptorControl(&p->sd, SE_DACL_PROTECTED, SE_DACL_PROTECTED);
}

static HANDLE nt_open(const Target *t, ACCESS_MASK access, ULONG share, ULONG disposition, ULONG options, Private *sd) {
    UNICODE_STRING name = {(USHORT)t->bytes, (USHORT)t->bytes, (PWSTR)t->text};
    OBJECT_ATTRIBUTES at;
    InitializeObjectAttributes(&at, &name, OBJ_CASE_INSENSITIVE, t->root, sd ? &sd->sd : NULL);
    IO_STATUS_BLOCK io;
    HANDLE h = NULL;
    NTSTATUS status = NtCreateFile(&h, access | SYNCHRONIZE, &at, &io, NULL, FILE_ATTRIBUTE_NORMAL,
        share, disposition, options | FILE_SYNCHRONOUS_IO_NONALERT, NULL, 0);
    if (status >= 0) return h;
    nt_error(status);
    return NULL;
}

// The same object with other rights. No name is resolved again.
static HANDLE reopen(HANDLE h, ACCESS_MASK access) {
    Target same = {.root = h};
    return nt_open(&same, access, SHARE_ALL, FILE_OPEN, FILE_OPEN_REPARSE_POINT, NULL);
}

// An 8.3 alias such as GIT~1 must not reach a file its caller filters by name.
static int exact(HANDLE h, const Target *t) {
    if (!t->root) return 1;
    WCHAR path[OCWF_PATH];
    DWORD n = GetFinalPathNameByHandleW(h, path, OCWF_PATH, FILE_NAME_NORMALIZED | VOLUME_NAME_NONE);
    if (!n || n >= OCWF_PATH) { fail(EIO); return 0; }
    DWORD start = n;
    while (start && path[start - 1] != L'\\') --start;
    if (CompareStringOrdinal(path + start, n - start, t->text, t->bytes / sizeof(WCHAR), TRUE) == CSTR_EQUAL) return 1;
    fail(ENOENT);
    return 0;
}

static HANDLE existing(int dir, const char *name, ACCESS_MASK access, ULONG share, ULONG options) {
    Target t;
    if (target(dir, name, &t)) return NULL;
    HANDLE h = nt_open(&t, access, share, FILE_OPEN, options, NULL);
    if (!h || exact(h, &t)) return h;
    int saved = errno;
    CloseHandle(h);
    errno = saved;
    return NULL;
}

static int attributes(HANDLE h, FILE_ATTRIBUTE_TAG_INFO *tag) {
    if (GetFileInformationByHandleEx(h, FileAttributeTagInfo, tag, sizeof *tag)) return 0;
    return win_error(GetLastError());
}

int ocwf_openat(int dir, const char *name, int flags, ...) {
    ULONG options = (flags & OCWF_DIR ? FILE_DIRECTORY_FILE : 0) | (flags & OCWF_NOFOLLOW ? FILE_OPEN_REPARSE_POINT : 0);
    ACCESS_MASK access = LOOK;
    if (!(flags & OCWF_WRITE)) access |= FILE_GENERIC_READ;
    if (flags & (OCWF_WRITE | OCWF_BOTH)) access |= FILE_GENERIC_WRITE;
    if (flags & OCWF_DIR) access |= FILE_TRAVERSE;
    HANDLE h;
    if (flags & OCWF_CREATE) {
        Target t;
        Private sd;
        if (!(flags & OCWF_EXCL) || (flags & OCWF_DIR)) return fail(EINVAL);
        if (target(dir, name, &t)) return -1;
        if (!private_access(&sd, 0)) return fail(EACCES);
        h = nt_open(&t, access, SHARE_ALL, FILE_CREATE, FILE_NON_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT, &sd);
        return h ? descriptor(h) : -1;
    }
    h = existing(dir, name, access, SHARE_ALL, options);
    if (!h) return -1;
    FILE_ATTRIBUTE_TAG_INFO tag;
    if ((flags & OCWF_NOFOLLOW) && (attributes(h, &tag) || (tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT))) {
        CloseHandle(h);
        return fail(ELOOP);
    }
    return descriptor(h);
}

int ocwf_pin(const char *path) {
    HANDLE h = existing(OCWF_CWD, path, LOOK | FILE_READ_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, FILE_OPEN_REPARSE_POINT);
    return h ? descriptor(h) : -1;
}

int ocwf_close(int fd) {
    return CloseHandle(handle(fd)) ? 0 : fail(EBADF);
}

int ocwf_dup(int fd) {
    HANDLE copy, self = GetCurrentProcess();
    if (!DuplicateHandle(self, handle(fd), self, &copy, 0, FALSE, DUPLICATE_SAME_ACCESS)) return fail(EBADF);
    return descriptor(copy);
}

int64_t ocwf_read(int fd, void *out, uint64_t size) {
    DWORD n = 0;
    if (ReadFile(handle(fd), out, size > 0x40000000 ? 0x40000000 : (DWORD)size, &n, NULL)) return n;
    return GetLastError() == ERROR_HANDLE_EOF ? 0 : win_error(GetLastError());
}

int64_t ocwf_write(int fd, const void *data, uint64_t size) {
    DWORD n = 0;
    if (WriteFile(handle(fd), data, size > 0x40000000 ? 0x40000000 : (DWORD)size, &n, NULL)) return n;
    return win_error(GetLastError());
}

// Flushing a directory needs a write right that a traversal handle lacks.
int ocwf_sync(int fd) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    if (attributes(handle(fd), &tag)) return -1;
    HANDLE h = handle(fd);
    if (tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) h = reopen(h, FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY);
    if (!h) return -1;
    int rc = FlushFileBuffers(h) ? 0 : win_error(GetLastError());
    if (h != handle(fd)) CloseHandle(h);
    return rc;
}

static struct timespec unix_time(LARGE_INTEGER time) {
    int64_t ticks = time.QuadPart - 116444736000000000LL, part = ticks % 10000000;
    if (part < 0) part += 10000000;
    struct timespec t = {.tv_sec = (time_t)((ticks - part) / 10000000), .tv_nsec = (long)part * 100};
    return t;
}

static int describe(HANDLE h, struct ocwf_stat *st) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    FILE_BASIC_INFO basic;
    FILE_STANDARD_INFO standard;
    FILE_ID_INFO id;
    memset(st, 0, sizeof *st);
    if (attributes(h, &tag)) return -1;
    if (!GetFileInformationByHandleEx(h, FileBasicInfo, &basic, sizeof basic) ||
        !GetFileInformationByHandleEx(h, FileStandardInfo, &standard, sizeof standard) ||
        !GetFileInformationByHandleEx(h, FileIdInfo, &id, sizeof id)) return win_error(GetLastError());
    _Static_assert(sizeof st->st_ino == sizeof id.FileId, "file ID size");
    memcpy(&st->st_ino, &id.FileId, sizeof st->st_ino);
    // A volume without stable identities cannot back any same-file check.
    if (!st->st_ino || !~st->st_ino) return fail(EIO);
    st->st_dev = id.VolumeSerialNumber;
    st->st_size = standard.EndOfFile.QuadPart;
    st->st_nlink = standard.NumberOfLinks;
    st->st_ctim = unix_time(basic.ChangeTime);
    st->st_mtime = unix_time(basic.LastWriteTime).tv_sec;
    if (tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) {
        if (tag.ReparseTag == IO_REPARSE_TAG_SYMLINK || tag.ReparseTag == IO_REPARSE_TAG_MOUNT_POINT) st->st_mode = S_IFLNK;
    } else st->st_mode = tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY ? S_IFDIR | 0100 : S_IFREG;
    if (ocdl_trusted((uint64_t)h, 1)) st->st_mode |= 0600;
    else if (ocdl_trusted((uint64_t)h, 0)) st->st_mode |= 0644;
    else {
        st->st_mode |= 0666;
        st->st_uid = 1;
    }
    return 0;
}

int ocwf_fstat(int fd, struct ocwf_stat *st) { return describe(handle(fd), st); }

int ocwf_fstatat(int dir, const char *name, struct ocwf_stat *st, int flags) {
    HANDLE h = existing(dir, name, LOOK, SHARE_ALL, flags & OCWF_NOFOLLOW ? FILE_OPEN_REPARSE_POINT : 0);
    if (!h) return -1;
    int rc = describe(h, st), saved = errno;
    CloseHandle(h);
    errno = saved;
    return rc;
}

int ocwf_stat(const char *path, struct ocwf_stat *st) { return ocwf_fstatat(OCWF_CWD, path, st, 0); }

int ocwf_birth(const char *path, struct timespec *out) {
    FILE_BASIC_INFO basic;
    HANDLE h = existing(OCWF_CWD, path, LOOK, SHARE_ALL, FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    int ok = GetFileInformationByHandleEx(h, FileBasicInfo, &basic, sizeof basic) && basic.CreationTime.QuadPart > 0;
    CloseHandle(h);
    if (!ok) return fail(EIO);
    *out = unix_time(basic.CreationTime);
    return 0;
}

int ocwf_mkdir(const char *path) {
    Target t;
    Private sd;
    if (target(OCWF_CWD, path, &t)) return -1;
    if (!private_access(&sd, CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE)) return fail(EACCES);
    HANDLE h = nt_open(&t, LOOK, SHARE_ALL, FILE_CREATE, FILE_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT, &sd);
    if (!h) return -1;
    CloseHandle(h);
    return 0;
}

// For Blood, whose directory handles are not descriptors. Returns a Win32 code.
uint32_t ocdl_private_dir(uint64_t dir, const uint8_t *name, uint64_t size) {
    char text[255 * 3 + 1];
    Target t;
    Private sd;
    int fd = (int)dir;
    if (fd <= 0 || handle(fd) != (HANDLE)(uintptr_t)dir) return ERROR_INVALID_HANDLE;
    if (!size || size >= sizeof text || memchr(name, 0, size)) return ERROR_INVALID_NAME;
    memcpy(text, name, size);
    text[size] = 0;
    if (target(fd, text, &t)) return ERROR_INVALID_NAME;
    if (!private_access(&sd, CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE)) return ERROR_ACCESS_DENIED;
    HANDLE h = nt_open(&t, LOOK, SHARE_ALL, FILE_CREATE, FILE_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT, &sd);
    if (h) {
        CloseHandle(h);
        return ERROR_SUCCESS;
    }
    switch (errno) {
    case EEXIST: return ERROR_ALREADY_EXISTS;
    case ENOENT: return ERROR_PATH_NOT_FOUND;
    case EACCES: case EBUSY: return ERROR_ACCESS_DENIED;
    case ENOSPC: return ERROR_DISK_FULL;
    default: return ERROR_GEN_FAILURE;
    }
}

char *ocwf_mkdtemp(char *pattern) {
    static const char set[] = "abcdefghijklmnopqrstuvwxyz234567";
    size_t n = strlen(pattern);
    if (n < 6 || strcmp(pattern + n - 6, "XXXXXX")) { fail(EINVAL); return NULL; }
    for (int tries = 0; tries < 100; ++tries) {
        unsigned value;
        if (rand_s(&value)) { fail(EIO); return NULL; }
        for (int i = 0; i < 6; ++i, value >>= 5) pattern[n - 6 + i] = set[value & 31];
        if (!ocwf_mkdir(pattern)) return pattern;
        if (errno != EEXIST) return NULL;
    }
    return NULL;
}

// Like unlink, this removes a link to a directory and never what it points to.
int ocwf_unlinkat(int dir, const char *name, int flags) {
    HANDLE h = existing(dir, name, DELETE | FILE_READ_ATTRIBUTES, SHARE_ALL, FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    FILE_ATTRIBUTE_TAG_INFO tag;
    int rc = attributes(h, &tag);
    if (!rc) {
        int folder = (tag.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == FILE_ATTRIBUTE_DIRECTORY;
        ULONG how = DELETE_FILE | DELETE_POSIX | DELETE_IGNORE_READONLY;
        if (folder && !(flags & OCWF_REMOVE_DIR)) rc = fail(EISDIR);
        else if (!folder && (flags & OCWF_REMOVE_DIR)) rc = fail(ENOTDIR);
        else if (!SetFileInformationByHandle(h, (FILE_INFO_BY_HANDLE_CLASS)DISPOSITION_EX_CLASS, &how, sizeof how)) rc = win_error(GetLastError());
    }
    int saved = errno;
    CloseHandle(h);
    errno = saved;
    return rc;
}

static int place(HANDLE h, int dir, const char *name, int kind, ULONG flags) {
    Target t;
    IO_STATUS_BLOCK io;
    if (target(dir, name, &t)) return -1;
    t.flags = flags;
    // The system refuses a buffer below its padded structure, so pass all of it.
    memset(t.text + t.bytes / sizeof(WCHAR), 0, sizeof t.text - t.bytes);
    NTSTATUS status = NtSetInformationFile(h, &io, &t, sizeof t, (FILE_INFORMATION_CLASS)kind);
    return status < 0 ? nt_error(status) : 0;
}

int ocwf_linkat(int from, const char *old, int to, const char *name) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    HANDLE h = existing(from, old, FILE_READ_ATTRIBUTES | FILE_WRITE_ATTRIBUTES, SHARE_ALL,
        FILE_NON_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    int rc = attributes(h, &tag);
    if (!rc) rc = tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT ? fail(ELOOP) : place(h, to, name, LINK_CLASS, 0);
    int saved = errno;
    CloseHandle(h);
    errno = saved;
    return rc;
}

// A directory never replaces anything here, not even an empty directory.
int ocwf_renameat(int from, const char *old, int to, const char *name, int flags) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    HANDLE h = existing(from, old, DELETE | FILE_READ_ATTRIBUTES, SHARE_ALL, FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    int rc = attributes(h, &tag);
    if (!rc) {
        int keep = (flags & OCWF_NO_REPLACE) || (tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY);
        rc = place(h, to, name, RENAME_EX_CLASS, RENAME_POSIX | (keep ? 0 : RENAME_REPLACE | RENAME_IGNORE_READONLY));
    }
    int saved = errno;
    CloseHandle(h);
    errno = saved;
    return rc;
}

int ocwf_restrict(int dir, const char *name) {
    FILE_ATTRIBUTE_TAG_INFO tag;
    Private sd;
    if (!private_access(&sd, 0)) return fail(EACCES);
    HANDLE h = existing(dir, name, LOOK | WRITE_DAC, SHARE_ALL, FILE_NON_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    int rc = attributes(h, &tag);
    if (!rc && (tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) rc = fail(ELOOP);
    if (!rc) {
        DWORD error = SetSecurityInfo(h, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
            NULL, NULL, &sd.dacl.acl, NULL);
        if (error) rc = win_error(error);
    }
    int saved = errno;
    CloseHandle(h);
    errno = saved;
    return rc;
}

// Gives an existing directory a protected DACL that its children inherit.
// Used for a profile folder on a volume whose inherited access is broader.
uint32_t ocdl_protect(const uint8_t *path, uint64_t size) {
    if (!size || size > 65535 || memchr(path, 0, size)) return ERROR_INVALID_NAME;
    char *text = malloc((size_t)size + 1);
    if (!text) return ERROR_NOT_ENOUGH_MEMORY;
    memcpy(text, path, size);
    text[size] = 0;
    Target t;
    Private sd;
    if (target(OCWF_CWD, text, &t)) { free(text); return ERROR_INVALID_NAME; }
    free(text);
    if (!private_access(&sd, CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE)) return ERROR_ACCESS_DENIED;
    // SetSecurityInfo reads the old descriptor through the same handle.
    HANDLE h = nt_open(&t, READ_CONTROL | WRITE_DAC, SHARE_ALL, FILE_OPEN, FILE_DIRECTORY_FILE | FILE_OPEN_REPARSE_POINT, NULL);
    if (!h) return ERROR_ACCESS_DENIED;
    DWORD error = SetSecurityInfo(h, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
        NULL, NULL, &sd.dacl.acl, NULL);
    CloseHandle(h);
    return error;
}

static int utf8(const WCHAR *text, int n, char *out, int size) {
    int used = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, text, n, out, size, NULL, NULL);
    return used > 0 ? used : fail(EILSEQ);
}

// Git stores link targets with forward slashes.
int64_t ocwf_readlinkat(int dir, const char *name, char *out, size_t size) {
    union { ULONG tag; USHORT words[8192]; } data;
    char text[OCWF_PATH];
    DWORD n = 0;
    HANDLE h = existing(dir, name, FILE_READ_ATTRIBUTES, SHARE_ALL, FILE_OPEN_REPARSE_POINT);
    if (!h) return -1;
    int ok = DeviceIoControl(h, FSCTL_GET_REPARSE_POINT, NULL, 0, &data, sizeof data, &n, NULL);
    CloseHandle(h);
    if (!ok || n < 20 || (data.tag != IO_REPARSE_TAG_SYMLINK && data.tag != IO_REPARSE_TAG_MOUNT_POINT)) return fail(EINVAL);
    // Header, then substitute and print name ranges in bytes, then link flags.
    size_t base = data.tag == IO_REPARSE_TAG_SYMLINK ? 20 : 16, at = base + data.words[6], bytes = data.words[7];
    if (!bytes || (at | bytes) & 1 || at + bytes > n) return fail(EINVAL);
    int used = utf8((const WCHAR *)data.words + at / 2, (int)(bytes / 2), text, sizeof text);
    if (used < 0) return -1;
    for (int i = 0; i < used; ++i) if (text[i] == '\\') text[i] = '/';
    if ((size_t)used > size) used = (int)size;
    memcpy(out, text, used);
    return used;
}

// C:/a/b with the case on disk, the form Blood uses for canonical paths.
extern int64_t ocdl_target(const uint8_t *path, uint64_t length, uint8_t *out, uint64_t capacity);

char *ocwf_realpath(const char *path, char *out) {
    WCHAR text[OCWF_PATH];
    char full[OCWF_PATH];
    // Seen from the drive the person wrote, as ocdirlock.resolve answers. The folder
    // behind a network or substituted drive would not be the opened one.
    if (((path[0] | 32) >= 'a' && (path[0] | 32) <= 'z') && path[1] == ':' && (path[2] == '/' || path[2] == '\\')) {
        int64_t size = ocdl_target((const uint8_t *)path, strlen(path), (uint8_t *)full, sizeof full - 1);
        if (size > 0) {
            if (!out && !(out = malloc((size_t)size + 1))) return NULL;
            memcpy(out, full, (size_t)size);
            out[size] = 0;
            return out;
        }
    }
    HANDLE h = existing(OCWF_CWD, path, FILE_READ_ATTRIBUTES, SHARE_ALL, 0);
    if (!h) return NULL;
    DWORD n = GetFinalPathNameByHandleW(h, text, OCWF_PATH, FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
    CloseHandle(h);
    int share = n > 8 && n < OCWF_PATH && !wcsncmp(text, L"\\\\?\\UNC\\", 8);
    if (n < 7 || n >= OCWF_PATH || wcsncmp(text, L"\\\\?\\", 4) || (!share && text[5] != L':')) { fail(EINVAL); return NULL; }
    int from = share ? 6 : 4;
    if (share) text[6] = L'\\';
    int used = utf8(text + from, (int)n - from, full, sizeof full - 1);
    if (used < 0) return NULL;
    full[used] = 0;
    for (int i = 0; i < used; ++i) if (full[i] == '\\') full[i] = '/';
    if (!out && !(out = malloc((size_t)used + 1))) return NULL;
    return memcpy(out, full, (size_t)used + 1);
}

struct ocwf_dir {
    int fd, started, done;
    ULONG at;
    struct ocwf_dirent entry;
    union { FILE_ID_BOTH_DIR_INFO info; BYTE bytes[16384]; } page;
};

ocwf_dir *ocwf_fdopendir(int fd) {
    ocwf_dir *dir = malloc(sizeof *dir);
    if (!dir) return NULL;
    dir->fd = fd;
    dir->started = dir->done = 0;
    return dir;
}

// Sets errno only on failure, so callers can tell it from the end.
struct ocwf_dirent *ocwf_readdir(ocwf_dir *dir) {
    if (dir->done) return NULL;
    FILE_ID_BOTH_DIR_INFO *info = (void *)(dir->page.bytes + (dir->started ? dir->at : 0));
    if (dir->started && info->NextEntryOffset) dir->at += info->NextEntryOffset;
    else {
        FILE_INFO_BY_HANDLE_CLASS kind = dir->started ? FileIdBothDirectoryInfo : FileIdBothDirectoryRestartInfo;
        if (!GetFileInformationByHandleEx(handle(dir->fd), kind, &dir->page, sizeof dir->page)) {
            DWORD error = GetLastError();
            if (error != ERROR_NO_MORE_FILES && (dir->started || error != ERROR_FILE_NOT_FOUND)) win_error(error);
            dir->done = 1;
            return NULL;
        }
        dir->started = 1;
        dir->at = 0;
    }
    info = (void *)(dir->page.bytes + dir->at);
    int n = utf8(info->FileName, (int)(info->FileNameLength / sizeof(WCHAR)), dir->entry.d_name, sizeof dir->entry.d_name - 1);
    if (n < 0) return NULL;
    dir->entry.d_name[n] = 0;
    return &dir->entry;
}

int ocwf_dirfd(ocwf_dir *dir) { return dir->fd; }

int ocwf_closedir(ocwf_dir *dir) {
    int rc = ocwf_close(dir->fd);
    free(dir);
    return rc;
}

static int purge(int fd, unsigned depth) {
    ocwf_dir *dir = depth ? ocwf_fdopendir(fd) : NULL;
    if (!dir) { ocwf_close(fd); return -1; }
    int rc = 0;
    struct ocwf_dirent *entry;
    while (!rc && (entry = ocwf_readdir(dir))) {
        const char *name = entry->d_name;
        if (!strcmp(name, ".") || !strcmp(name, "..")) continue;
        rc = ocwf_unlinkat(fd, name, 0);
        if (!rc || errno != EISDIR) continue;
        int child = ocwf_openat(fd, name, OCWF_READ | OCWF_DIR | OCWF_NOFOLLOW);
        rc = child < 0 ? -1 : purge(child, depth - 1);
        if (!rc) rc = ocwf_unlinkat(fd, name, OCWF_REMOVE_DIR);
    }
    ocwf_closedir(dir);
    return rc;
}

void ocwf_discard(const char *path) {
    int fd = ocwf_openat(OCWF_CWD, path, OCWF_READ | OCWF_DIR | OCWF_NOFOLLOW);
    if (fd >= 0 && !purge(fd, 64)) ocwf_unlinkat(OCWF_CWD, path, OCWF_REMOVE_DIR);
}

// Name, offset and length must match ocdirlock/lock.blood and std.os.flock.
int ocwf_lock(int dir) {
    static const char name[] = ".openchamber.lock";
    OVERLAPPED at = {.OffsetHigh = 0x7FFFFFFF};
    struct ocwf_stat held, now;
    int fd = -1;
    for (int tries = 0; fd < 0 && tries < 3; ++tries) {
        fd = ocwf_openat(dir, name, OCWF_BOTH | OCWF_NOFOLLOW);
        if (fd < 0 && errno == ENOENT) fd = ocwf_openat(dir, name, OCWF_BOTH | OCWF_CREATE | OCWF_EXCL);
        if (fd < 0 && errno != EEXIST) return -1;
    }
    if (fd < 0) return -1;
    if (!LockFileEx(handle(fd), LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &at)) { ocwf_close(fd); return fail(EIO); }
    // Someone may have replaced the name before the lock was granted.
    if (ocwf_fstat(fd, &held) || ocwf_fstatat(dir, name, &now, OCWF_NOFOLLOW) || !S_ISREG(held.st_mode) ||
        held.st_nlink != 1 || held.st_dev != now.st_dev || held.st_ino != now.st_ino) {
        ocwf_unlock(fd);
        return fail(EIO);
    }
    return fd;
}

void ocwf_unlock(int lock) {
    OVERLAPPED at = {.OffsetHigh = 0x7FFFFFFF};
    UnlockFileEx(handle(lock), 0, 1, 0, &at);
    ocwf_close(lock);
}

int ocwf_getpid(void) { return (int)GetCurrentProcessId(); }

// Like kill(pid, 0): only a certain absence reports ESRCH. OpenProcess rounds
// a PID down to a multiple of 4, and an open handle keeps an exited one alive.
int ocwf_alive(int64_t pid) {
    if (pid <= 0 || pid > UINT32_MAX) return 0;
    HANDLE h = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, (DWORD)pid);
    if (!h) return GetLastError() == ERROR_INVALID_PARAMETER ? fail(ESRCH) : fail(EPERM);
    int gone = GetProcessId(h) != (DWORD)pid || WaitForSingleObject(h, 0) == WAIT_OBJECT_0;
    CloseHandle(h);
    return gone ? fail(ESRCH) : 0;
}

int ocwf_hostname(char *out, size_t size) {
    WCHAR name[256];
    DWORD n = 256;
    if (!size || size > INT_MAX || !GetComputerNameExW(ComputerNameDnsHostname, name, &n)) return fail(EIO);
    int used = utf8(name, (int)n, out, (int)size - 1);
    if (used < 0) return -1;
    out[used] = 0;
    return 0;
}

void ocwf_sleep(unsigned microseconds) { Sleep((microseconds + 999) / 1000); }

int ocwf_clock(struct timespec *out) {
    ULONGLONG ms = GetTickCount64();
    out->tv_sec = (time_t)(ms / 1000);
    out->tv_nsec = (long)(ms % 1000) * 1000000;
    return 0;
}

// The CRT refuses dates before 1970. Commits may carry them.
struct tm *ocwf_gmtime(const time_t *time, struct tm *out) {
    int64_t days = *time / 86400, second = *time % 86400;
    if (second < 0) { second += 86400; --days; }
    int64_t z = days + 719468, era = (z >= 0 ? z : z - 146096) / 146097, doe = z - era * 146097;
    int64_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    int64_t mp = (5 * doy + 2) / 153, month = mp < 10 ? mp + 2 : mp - 10, year = yoe + era * 400 + (month < 2);
    if (year < 0 || year > 9999) { fail(EOVERFLOW); return NULL; }
    static const int before[] = {0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334};
    int leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    memset(out, 0, sizeof *out);
    out->tm_year = (int)year - 1900;
    out->tm_mon = (int)month;
    out->tm_mday = (int)(doy - (153 * mp + 2) / 5 + 1);
    out->tm_yday = before[month] + out->tm_mday - 1 + (month > 1 && leap);
    out->tm_wday = (int)(((days + 4) % 7 + 7) % 7);
    out->tm_hour = (int)(second / 3600);
    out->tm_min = (int)(second / 60 % 60);
    out->tm_sec = (int)(second % 60);
    return out;
}

static int format(char **out, const char *pattern, va_list args) {
    va_list again;
    va_copy(again, args);
    int n = vsnprintf(NULL, 0, pattern, again);
    va_end(again);
    if (n < 0 || !(*out = malloc((size_t)n + 1))) return -1;
    return vsnprintf(*out, (size_t)n + 1, pattern, args);
}

int ocwf_asprintf(char **out, const char *pattern, ...) {
    va_list args;
    va_start(args, pattern);
    int n = format(out, pattern, args);
    va_end(args);
    return n;
}

int ocwf_dprintf(int fd, const char *pattern, ...) {
    char *text = NULL;
    va_list args;
    va_start(args, pattern);
    int n = format(&text, pattern, args);
    va_end(args);
    if (n >= 0 && ocwf_write(fd, text, n) != n) n = -1;
    free(text);
    return n;
}

struct ocwf_stream { char **out; size_t *size, capacity; int failed; };

ocwf_stream *ocwf_memory(char **out, size_t *size) {
    ocwf_stream *s = calloc(1, sizeof *s);
    char *data = s ? calloc(1, 4096) : NULL;
    if (!data) { free(s); return NULL; }
    *s = (ocwf_stream){out, size, 4096, 0};
    *out = data;
    *size = 0;
    return s;
}

int ocwf_print(ocwf_stream *s, const char *pattern, ...) {
    char *text = NULL;
    va_list args;
    va_start(args, pattern);
    int n = format(&text, pattern, args);
    va_end(args);
    size_t need = n < 0 ? 0 : *s->size + (size_t)n + 1;
    if (need > s->capacity) {
        size_t next = s->capacity * 2 > need ? s->capacity * 2 : need;
        char *data = realloc(*s->out, next);
        if (data) { *s->out = data; s->capacity = next; } else n = -1;
    }
    if (n >= 0) {
        memcpy(*s->out + *s->size, text, (size_t)n + 1);
        *s->size += (size_t)n;
    } else s->failed = 1;
    free(text);
    return n;
}

int ocwf_finish(ocwf_stream *s) {
    int rc = s->failed ? EOF : 0;
    free(s);
    return rc;
}

_Static_assert(sizeof(ocwf_mutex) == sizeof(SRWLOCK), "zeroed ocwf_mutex is SRWLOCK_INIT");
void ocwf_mutex_lock(ocwf_mutex *m) { AcquireSRWLockExclusive((SRWLOCK *)m); }
void ocwf_mutex_unlock(ocwf_mutex *m) { ReleaseSRWLockExclusive((SRWLOCK *)m); }
