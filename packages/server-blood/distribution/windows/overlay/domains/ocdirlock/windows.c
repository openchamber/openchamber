// Windows x64. Reads the security descriptor of an already pinned handle, so
// replacing the path cannot change the answer. Any doubt returns 0.
#include <windows.h>
#include <winternl.h>
#include <aclapi.h>
#include <objbase.h>
#include <shlobj.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

_Static_assert(sizeof(HANDLE) == sizeof(uint64_t), "x64 Windows required");

// Rights that change the object, its children or its protection.
static const DWORD CHANGE = FILE_WRITE_DATA | FILE_APPEND_DATA | FILE_WRITE_EA |
    FILE_WRITE_ATTRIBUTES | FILE_DELETE_CHILD | DELETE | WRITE_DAC | WRITE_OWNER |
    GENERIC_WRITE | GENERIC_ALL | MAXIMUM_ALLOWED | ACCESS_SYSTEM_SECURITY;

static void *token_info(HANDLE token, TOKEN_INFORMATION_CLASS kind) {
    DWORD size = 0;
    GetTokenInformation(token, kind, NULL, 0, &size);
    void *data = size ? malloc(size) : NULL;
    if (data && GetTokenInformation(token, kind, data, size, &size)) return data;
    free(data);
    return NULL;
}

// SYSTEM and Administrators can take any file, like root on POSIX. The owner
// is checked separately, so an owner rights entry adds nobody.
static int trusted_sid(PSID sid, PSID user, BYTE flags) {
    return EqualSid(sid, user) || IsWellKnownSid(sid, WinLocalSystemSid) ||
        IsWellKnownSid(sid, WinBuiltinAdministratorsSid) ||
        IsWellKnownSid(sid, WinCreatorOwnerRightsSid) ||
        ((flags & INHERIT_ONLY_ACE) && IsWellKnownSid(sid, WinCreatorOwnerSid));
}

// Inherit-only entries count: they decide who can reach files created later.
extern int ocdl_installer(PSID sid);
// A drive root can let users add siblings without letting them replace a
// checked child. The leaf itself must also refuse writes by other users.
enum { ANCESTOR = 2, LEAF = 3, PROFILE = 4 };
static int trusted_acl(PACL acl, PSID user, int exclusive) {
    for (DWORD i = 0; i < acl->AceCount; ++i) {
        ACE_HEADER *ace = NULL;
        if (!GetAce(acl, i, (void **)&ace)) return 0;
        switch (ace->AceType) {
        case ACCESS_DENIED_ACE_TYPE:
        case ACCESS_DENIED_CALLBACK_ACE_TYPE:
            continue;
        case ACCESS_ALLOWED_ACE_TYPE:
        case ACCESS_ALLOWED_CALLBACK_ACE_TYPE:
            break;
        default:
            return 0;
        }
        // Both allowed layouts begin with the header, mask and SID.
        ACCESS_ALLOWED_ACE *entry = (ACCESS_ALLOWED_ACE *)ace;
        if (trusted_sid((PSID)&entry->SidStart, user, ace->AceFlags)) continue;
        if (exclusive >= ANCESTOR && ocdl_installer((PSID)&entry->SidStart)) continue;
        // A profile kept on a drive or folder that inherits write access from its
        // volume still belongs to this user. Explicit entries stay checked.
        if (exclusive == PROFILE && (ace->AceFlags & INHERITED_ACE)) continue;
        if (exclusive == ANCESTOR) {
            if (ace->AceFlags & INHERIT_ONLY_ACE) continue;
            if (entry->Mask & (DELETE | FILE_DELETE_CHILD | WRITE_DAC | WRITE_OWNER |
                GENERIC_ALL | MAXIMUM_ALLOWED | ACCESS_SYSTEM_SECURITY)) return 0;
        } else if (exclusive == 1 || exclusive == PROFILE ? entry->Mask != 0 : (entry->Mask & CHANGE) != 0) return 0;
    }
    return 1;
}

// Blood opens directories and write-only files without READ_CONTROL. The empty
// name reopens the same object by handle, never by name. With ReOpenFile here
// the check passed for files and refused every directory on Server 2025.
static NTSTATUS readable(HANDLE same, HANDLE *out) {
    UNICODE_STRING name = {0};
    OBJECT_ATTRIBUTES at;
    IO_STATUS_BLOCK io;
    InitializeObjectAttributes(&at, &name, 0, same, NULL);
    return NtCreateFile(out, READ_CONTROL | SYNCHRONIZE, &at, &io, NULL, 0,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, FILE_OPEN,
        FILE_OPEN_REPARSE_POINT | FILE_SYNCHRONOUS_IO_NONALERT, NULL, 0);
}

// NULL when trusted, otherwise the step that refused. `error` is an NTSTATUS for
// "reopen", a Win32 code for "token" and "read access list", and 0 for the rest.
// Neither result names an account or a path, so both may be logged.
const char *ocdl_refusal(uint64_t handle, int32_t exclusive, uint32_t *error) {
    const char *step = "reopen";
    HANDLE file = NULL, token = NULL;
    TOKEN_USER *user = NULL;
    TOKEN_OWNER *creator = NULL;
    PSECURITY_DESCRIPTOR descriptor = NULL;
    PSID owner = NULL;
    PACL acl = NULL;
    NTSTATUS status = readable((HANDLE)(uintptr_t)handle, &file);
    *error = (uint32_t)status;
    if (status < 0) return step;
    step = "token";
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
        user = token_info(token, TokenUser);
        creator = token_info(token, TokenOwner);
    }
    if (!user || !creator) { *error = GetLastError(); goto done; }
    step = "read access list";
    *error = GetSecurityInfo(file, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
        &owner, NULL, &acl, NULL, &descriptor);
    if (*error != ERROR_SUCCESS) goto done;
    // A missing DACL grants everyone full access and is also what FAT volumes report.
    step = "no access list";
    if (!owner || !acl) goto done;
    // An elevated token creates files owned by Administrators.
    step = "owner";
    if (!EqualSid(owner, user->User.Sid) && !EqualSid(owner, creator->Owner) &&
        !(exclusive >= ANCESTOR && (IsWellKnownSid(owner, WinLocalSystemSid) ||
            IsWellKnownSid(owner, WinBuiltinAdministratorsSid) || ocdl_installer(owner)))) goto done;
    step = trusted_acl(acl, user->User.Sid, exclusive) ? NULL : "access entry";
done:
    if (descriptor) LocalFree(descriptor);
    free(creator);
    free(user);
    if (token) CloseHandle(token);
    CloseHandle(file);
    return step;
}

int32_t ocdl_trusted(uint64_t handle, int32_t exclusive) {
    uint32_t error;
    return !ocdl_refusal(handle, exclusive, &error);
}

// FOLDERID_LocalAppData. Defined here so nothing has to link uuid.lib.
static const GUID LOCAL_APP_DATA = {0xf1b32785, 0x6fba, 0x4fcf, {0x9d, 0x55, 0x7b, 0x8e, 0x7f, 0x15, 0x70, 0x91}};

// UTF-8 bytes in the longest Windows path.
enum { PATH_BYTES = 98304 };

static int letter(wchar_t c) { return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z'); }

// Where the names below the root begin in \\?\X:\ or \\?\UNC\server\share\, 0 for
// any other spelling. The end of the text when a share is named alone.
static size_t root_end(const wchar_t *path) {
    if (wcsncmp(path, L"\\\\?\\", 4)) return 0;
    if (letter(path[4]) && path[5] == L':' && path[6] == L'\\') return 7;
    if (wcsncmp(path + 4, L"UNC\\", 4)) return 0;
    const wchar_t *server = path + 8, *share = wcschr(server, L'\\');
    if (!share || share == server || wcscspn(server, L":/") < (size_t)(share - server)) return 0;
    size_t size = wcscspn(++share, L"\\");
    if (!size || wcscspn(share, L":/") < size) return 0;
    return (size_t)(share - path) + size + (share[size] != 0);
}

// Win32 trims a trailing dot or space and splits at a colon, so a name with
// either would later open another object.
static int plain(const wchar_t *path) {
    size_t root = root_end(path);
    if (!root) return 0;
    for (const wchar_t *p = path + root; *p; ++p) {
        int last = !p[1] || p[1] == L'\\';
        if (*p == L':' || *p == L'/' || (last && (*p == L'.' || *p == L' '))) return 0;
    }
    return 1;
}

static int slash(uint8_t c) { return c == '/' || c == '\\'; }

// Any absolute drive or share spelling to \\?\..., without touching the filesystem.
static wchar_t *verbatim(const uint8_t *path, uint64_t length) {
    if (length < 3 || length > PATH_BYTES || memchr(path, 0, length)) return NULL;
    int share = slash(path[0]) && slash(path[1]);
    // \\?\ and \\.\ name devices.
    if (share ? slash(path[2]) || path[2] == '?' || path[2] == '.' : path[1] != ':' || !slash(path[2])) return NULL;
    int units = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)path, (int)length, NULL, 0);
    if (units <= 0) return NULL;
    wchar_t *text = calloc((size_t)units + 1, sizeof(*text)), *full = NULL;
    if (!text) return NULL;
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)path, (int)length, text, units) != units) goto done;
    DWORD size = GetFullPathNameW(text, 0, NULL, NULL);
    if (!size || size > 32767 || !(full = calloc((size_t)size + 8, sizeof(*full)))) goto done;
    // \\server\share becomes \\?\UNC\server\share, over its own two backslashes.
    size_t ahead = share ? 6 : 4;
    DWORD got = GetFullPathNameW(text, size, full + ahead, NULL);
    if (!got || got >= size) { free(full); full = NULL; goto done; }
    memcpy(full, share ? L"\\\\?\\UNC\\" : L"\\\\?\\", (share ? 8 : 4) * sizeof(*full));
    if (got > 3 && full[got + ahead - 1] == L'\\') full[got + ahead - 1] = 0;
    // GetFullPathNameW turns a device name such as NUL into \\.\NUL.
    if (!plain(full)) { free(full); full = NULL; }
done:
    free(text);
    return full;
}

// The stored name of an open object. Volume paths have no \\?\X:\.
static wchar_t *final_name(HANDLE file) {
    for (DWORD size = 512; size <= 32768;) {
        wchar_t *name = calloc(size, sizeof(*name));
        if (!name) return NULL;
        DWORD got = GetFinalPathNameByHandleW(file, name, size, FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
        if (got && got < size && plain(name)) {
            // A share named alone may come with or without its last backslash.
            if (name[5] != L':' && name[got - 1] == L'\\') name[got - 1] = 0;
            return name;
        }
        free(name);
        if (got < size) return NULL;
        size = got + 1;
    }
    return NULL;
}

// The stored name as seen from `drive`. Windows answers with the share behind a
// network drive and with the folder behind a substituted one, while people and
// the old server keep writing the drive. 0 when the caller used no drive.
static wchar_t *stored(HANDLE file, wchar_t drive) {
    wchar_t *name = final_name(file);
    if (!name || !drive || (name[5] == L':' && (name[4] & ~0x20) == (drive & ~0x20))) return name;
    wchar_t root[] = L"\\\\?\\X:\\";
    root[4] = drive;
    HANDLE top = CreateFileW(root, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, NULL);
    if (top == INVALID_HANDLE_VALUE) return name;
    wchar_t *behind = final_name(top);
    CloseHandle(top);
    size_t have = wcslen(name), used = behind ? wcslen(behind) : 0;
    if (used && behind[used - 1] == L'\\') --used;
    if (used && used <= have && (name[used] == L'\\' || !name[used]) &&
        CompareStringOrdinal(name, (int)used, behind, (int)used, TRUE) == CSTR_EQUAL) {
        // At least \\?\X:, so the shorter root always fits in front.
        size_t from = used + (name[used] == L'\\');
        memmove(name + 7, name + from, (have - from + 1) * sizeof(*name));
        memcpy(name, root, 7 * sizeof(*name));
    }
    free(behind);
    return name;
}

// Compares after expanding short names. A link or junction in any component
// gives the object another stored name.
static int direct(const wchar_t *given, const wchar_t *name) {
    if (CompareStringOrdinal(given, -1, name, -1, TRUE) == CSTR_EQUAL) return 1;
    DWORD size = GetLongPathNameW(given, NULL, 0);
    if (!size || size > 32768) return 0;
    wchar_t *text = calloc(size, sizeof(*text));
    if (!text) return 0;
    DWORD got = GetLongPathNameW(given, text, size);
    int same = got && got < size && CompareStringOrdinal(text, -1, name, -1, TRUE) == CSTR_EQUAL;
    free(text);
    return same;
}

// Writes X:/dir/name or //server/share/name. Returns the byte length or 0.
static int64_t publish(wchar_t *name, uint8_t *out, uint64_t capacity) {
    if (capacity > PATH_BYTES) capacity = PATH_BYTES;
    wchar_t *from = name + 4;
    if (name[5] != L':') {
        from = name + 6;
        *from = L'\\';
    } else if (name[4] >= L'a') name[4] = (wchar_t)(name[4] - L'a' + L'A');
    for (wchar_t *p = from; *p; ++p) if (*p == L'\\') *p = L'/';
    return WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, from, (int)wcslen(from), (char *)out, (int)capacity, NULL, NULL);
}

// The stored name of what `given` leads to. Only a name reached without a link
// passes when `plainly` is set.
static int64_t canonical(const wchar_t *given, int plainly, uint8_t *out, uint64_t capacity) {
    HANDLE file = CreateFileW(given, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, NULL);
    if (file == INVALID_HANDLE_VALUE) {
        DWORD error = GetLastError();
        if (error != ERROR_FILE_NOT_FOUND && error != ERROR_PATH_NOT_FOUND) return 0;
        // A dangling link is present. Only a name that does not exist is missing.
        if (GetFileAttributesW(given) != INVALID_FILE_ATTRIBUTES) return 0;
        error = GetLastError();
        return error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND ? -1 : 0;
    }
    wchar_t *name = stored(file, given[5] == L':' ? given[4] : 0);
    int64_t size = name && (!plainly || direct(given, name)) ? publish(name, out, capacity) : 0;
    free(name);
    CloseHandle(file);
    return size;
}

// Byte length, 0 when refused, -1 when nothing has this name.
int64_t ocdl_canonical(const uint8_t *path, uint64_t length, uint8_t *out, uint64_t capacity) {
    wchar_t *given = verbatim(path, length);
    int64_t size = given ? canonical(given, 1, out, capacity) : 0;
    free(given);
    return size;
}

// The same for the file or folder behind a link or junction.
int64_t ocdl_target(const uint8_t *path, uint64_t length, uint8_t *out, uint64_t capacity) {
    wchar_t *given = verbatim(path, length);
    int64_t size = given ? canonical(given, 0, out, capacity) : 0;
    free(given);
    return size;
}

// Whether an open object's stored name is exactly `path`, including case.
int32_t ocdl_named(uint64_t handle, const uint8_t *path, uint64_t length) {
    wchar_t *name = stored((HANDLE)(uintptr_t)handle, length > 2 && path[1] == ':' && letter(path[0]) ? path[0] : 0);
    uint8_t *text = name ? malloc(PATH_BYTES) : NULL;
    int64_t size = text ? publish(name, text, PATH_BYTES) : 0;
    int32_t same = size > 0 && (uint64_t)size == length && !memcmp(text, path, length);
    free(text);
    free(name);
    return same;
}

// Blood opens no directory without O_DIRECTORY, so a caller with only a path
// asks here. One handle answers for the kind, the stored name and the access.
int32_t ocdl_access(const uint8_t *path, uint64_t length, int32_t directory, int32_t exclusive) {
    wchar_t *given = verbatim(path, length);
    if (!given) return 0;
    HANDLE file = CreateFileW(given, READ_CONTROL | FILE_READ_ATTRIBUTES,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    free(given);
    if (file == INVALID_HANDLE_VALUE) return 0;
    const uint64_t handle = (uint64_t)(uintptr_t)file;
    BY_HANDLE_FILE_INFORMATION info;
    int32_t ok = GetFileInformationByHandle(file, &info) &&
        !(info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) &&
        !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) == !directory &&
        ocdl_named(handle, path, length) && ocdl_trusted(handle, exclusive);
    CloseHandle(file);
    return ok;
}

extern uint32_t ocdl_private_dir(uint64_t dir, const uint8_t *name, uint64_t size);

// A fresh LocalAppData need not contain Temp. Create only that child,
// relative to the checked directory, with the usual private DACL.
static int prepare_temp(const wchar_t *local) {
    HANDLE dir = CreateFileW(local, READ_CONTROL | FILE_READ_ATTRIBUTES | FILE_ADD_SUBDIRECTORY,
        FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (dir == INVALID_HANDLE_VALUE) return 0;
    wchar_t *name = stored(dir, local[5] == L':' ? local[4] : 0);
    BY_HANDLE_FILE_INFORMATION info;
    uint64_t handle = (uint64_t)(uintptr_t)dir;
    int ok = name && direct(local, name) && GetFileInformationByHandle(dir, &info) &&
        (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == FILE_ATTRIBUTE_DIRECTORY &&
        ocdl_trusted(handle, LEAF);
    if (ok) {
        uint32_t error = ocdl_private_dir(handle, (const uint8_t *)"Temp", 4);
        ok = error == ERROR_SUCCESS || error == ERROR_ALREADY_EXISTS;
    }
    free(name);
    CloseHandle(dir);
    return ok;
}

static int64_t find_temporary(uint8_t *out, uint64_t capacity) {
    PWSTR folder = NULL;
    int64_t size = 0;
    // Resolve profile variables for the account even when the process
    // inherited a different USERPROFILE from its launcher.
    HANDLE token = NULL;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY | TOKEN_DUPLICATE, &token)) return 0;
    HRESULT hr = SHGetKnownFolderPath(&LOCAL_APP_DATA, KF_FLAG_DEFAULT, token, &folder);
    CloseHandle(token);
    // The caller must free the buffer on failure too.
    if (hr == S_OK) {
        size_t units = wcslen(folder);
        wchar_t *given = units && units < 32000 ? calloc(units + 10, sizeof(*given)) : NULL;
        if (given) {
            memcpy(given, L"\\\\?\\", 4 * sizeof(*given));
            memcpy(given + 4, folder, units * sizeof(*given));
            memcpy(given + 4 + units, L"\\Temp", 6 * sizeof(*given));
            size = plain(given) ? canonical(given, 1, out, capacity) : 0;
            if (size == -1) {
                given[4 + units] = 0;
                if (prepare_temp(given)) {
                    given[4 + units] = L'\\';
                    size = canonical(given, 1, out, capacity);
                }
            }
            free(given);
        }
    }
    CoTaskMemFree(folder);
    return size > 0 ? size : 0;
}

// Every profile check of a temporary launch asks for this name, several times
// in one request, and the known folder lookup is slow. The account's folder
// does not move while the process runs. Only the text is kept: callers still
// open and check what is there. A failure is asked again.
int64_t ocdl_temporary(uint8_t *out, uint64_t capacity) {
    static SRWLOCK lock = SRWLOCK_INIT;
    static uint8_t known[PATH_BYTES];
    static int64_t length;
    AcquireSRWLockExclusive(&lock);
    if (!length) length = find_temporary(known, sizeof(known));
    int64_t size = length > 0 && (uint64_t)length <= capacity ? length : 0;
    if (size) memcpy(out, known, (size_t)size);
    ReleaseSRWLockExclusive(&lock);
    return size;
}

// The last good looks at a folder, each for a second. `keep` records one, otherwise the answer says whether it still counts.
int32_t ocdl_look(const uint8_t *key, uint64_t length, int32_t keep) {
    enum { LOOKS = 8, LOOK_KEY = 2048, LOOK_MS = 1000 };
    static SRWLOCK lock = SRWLOCK_INIT;
    static struct { uint64_t until, length; uint8_t key[LOOK_KEY]; } looks[LOOKS];
    static unsigned next;
    if (!length || length > LOOK_KEY) return 0;
    uint64_t now = GetTickCount64();
    int32_t good = 0;
    AcquireSRWLockExclusive(&lock);
    unsigned i = 0;
    while (i < LOOKS && (looks[i].length != length || memcmp(looks[i].key, key, (size_t)length))) i++;
    if (keep) {
        if (i == LOOKS) {
            i = next++ % LOOKS;
            looks[i].length = length;
            memcpy(looks[i].key, key, (size_t)length);
        }
        looks[i].until = now + LOOK_MS;
    } else good = i < LOOKS && now < looks[i].until;
    ReleaseSRWLockExclusive(&lock);
    return good;
}
