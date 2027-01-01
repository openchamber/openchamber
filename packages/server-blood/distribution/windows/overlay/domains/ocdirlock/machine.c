// Windows x64. Reads a file that administrators install for the whole machine,
// such as the enterprise policy. ocdl_trusted accepts the current user, so it
// cannot answer here: the user must not be able to change this file.
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <winternl.h>
#include <aclapi.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

enum { REFUSED = 0, ABSENT = -1, NAME_UNITS = 1024, LARGEST = 1 << 20 };

// Rights that let someone rename, delete or take over a folder. Adding files is
// not one of them: ProgramData lets every user do that by default, and a file
// added that way belongs to its creator.
static const DWORD REPLACE = FILE_DELETE_CHILD | DELETE | WRITE_DAC | WRITE_OWNER |
    GENERIC_ALL | MAXIMUM_ALLOWED | ACCESS_SYSTEM_SECURITY;
static const DWORD MODIFY = FILE_WRITE_DATA | FILE_APPEND_DATA | FILE_WRITE_EA | FILE_WRITE_ATTRIBUTES | GENERIC_WRITE;

// NT SERVICE\TrustedInstaller owns the root of the system drive.
int ocdl_installer(PSID sid) {
    static const DWORD parts[] = {80, 956008885, 3418522649u, 1831038044, 1853292631, 2271478464u};
    static const SID_IDENTIFIER_AUTHORITY nt = SECURITY_NT_AUTHORITY;
    if (*GetSidSubAuthorityCount(sid) != 6 || memcmp(GetSidIdentifierAuthority(sid), &nt, sizeof nt)) return 0;
    for (DWORD i = 0; i < 6; ++i) if (*GetSidSubAuthority(sid, i) != parts[i]) return 0;
    return 1;
}

static int administrator(PSID sid, int folder) {
    return IsWellKnownSid(sid, WinLocalSystemSid) || IsWellKnownSid(sid, WinBuiltinAdministratorsSid) ||
        (folder && ocdl_installer(sid));
}

static int guarded_acl(PACL acl, int folder) {
    for (DWORD i = 0; i < acl->AceCount; ++i) {
        ACE_HEADER *ace = NULL;
        if (!GetAce(acl, i, (void **)&ace)) return 0;
        // These grant nothing here. Every object below is checked by itself.
        if (ace->AceFlags & INHERIT_ONLY_ACE) continue;
        if (ace->AceType == ACCESS_DENIED_ACE_TYPE || ace->AceType == ACCESS_DENIED_CALLBACK_ACE_TYPE) continue;
        if (ace->AceType != ACCESS_ALLOWED_ACE_TYPE && ace->AceType != ACCESS_ALLOWED_CALLBACK_ACE_TYPE) return 0;
        ACCESS_ALLOWED_ACE *entry = (ACCESS_ALLOWED_ACE *)ace;
        // An owner rights entry speaks of the owner, who is checked separately.
        PSID sid = (PSID)&entry->SidStart;
        if (administrator(sid, folder) || IsWellKnownSid(sid, WinCreatorOwnerRightsSid)) continue;
        if (entry->Mask & (folder ? REPLACE : REPLACE | MODIFY)) return 0;
    }
    return 1;
}

// Any doubt is a no. A missing DACL lets everyone in.
static int guarded(HANDLE file, int folder) {
    PSECURITY_DESCRIPTOR descriptor = NULL;
    PSID owner = NULL;
    PACL acl = NULL;
    int ok = GetSecurityInfo(file, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
        &owner, NULL, &acl, NULL, &descriptor) == ERROR_SUCCESS &&
        owner && acl && administrator(owner, folder) && guarded_acl(acl, folder);
    if (descriptor) LocalFree(descriptor);
    return ok;
}

static NTSTATUS open_at(HANDLE root, const wchar_t *name, size_t units, ACCESS_MASK access, ULONG options, HANDLE *out) {
    UNICODE_STRING text = {(USHORT)(units * sizeof *name), (USHORT)(units * sizeof *name), (PWSTR)name};
    OBJECT_ATTRIBUTES at;
    IO_STATUS_BLOCK io;
    InitializeObjectAttributes(&at, &text, OBJ_CASE_INSENSITIVE, root, NULL);
    *out = NULL;
    return NtCreateFile(out, access | READ_CONTROL | FILE_READ_ATTRIBUTES | SYNCHRONIZE, &at, &io, NULL, 0,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, FILE_OPEN,
        options | FILE_SYNCHRONOUS_IO_NONALERT, NULL, 0);
}

static int64_t missing(NTSTATUS status) {
    switch ((uint32_t)status) {
    case 0xC000000Fu: // no such file
    case 0xC0000034u: // object name not found
    case 0xC000003Au: // object path not found
    case 0xC0000103u: // not a directory
        return ABSENT;
    default: return REFUSED;
    }
}

// A link is never followed to a policy. One that leads nowhere holds none.
static int64_t linked(const wchar_t *path, size_t units) {
    HANDLE file;
    NTSTATUS status = open_at(NULL, path, units, 0, 0, &file);
    if (status < 0) return missing(status);
    CloseHandle(file);
    return REFUSED;
}

// The size of the file, which may exceed `capacity`. Nothing is written then.
static int64_t contents(HANDLE file, uint8_t *out, uint64_t capacity) {
    LARGE_INTEGER size;
    DWORD got = 0;
    uint64_t used = 0;
    if (!GetFileSizeEx(file, &size) || size.QuadPart <= 0 || size.QuadPart > LARGEST) return REFUSED;
    if ((uint64_t)size.QuadPart > capacity) return size.QuadPart;
    while (used < (uint64_t)size.QuadPart) {
        if (!ReadFile(file, out + used, (DWORD)(size.QuadPart - used), &got, NULL) || !got) return REFUSED;
        used += got;
    }
    return size.QuadPart;
}

// Opens each name through the previous handle, so nothing can be swapped
// between the check and the read. `path` starts with \GLOBAL??\X:\ and has
// `root` units there. A user can redirect a drive letter only outside GLOBAL??.
static int64_t installed(const wchar_t *path, size_t root, uint8_t *out, uint64_t capacity) {
    const size_t length = wcslen(path);
    HANDLE at;
    NTSTATUS status = open_at(NULL, path, root, 0, FILE_OPEN_REPARSE_POINT, &at);
    if (status < 0) return missing(status);
    int trusted = guarded(at, 1);
    int64_t result = REFUSED;
    for (size_t from = root;;) {
        size_t to = from;
        while (path[to] && path[to] != L'\\') ++to;
        const int last = to == length;
        HANDLE next;
        BY_HANDLE_FILE_INFORMATION info;
        if (to == from) break;
        status = open_at(at, path + from, to - from, last ? FILE_READ_DATA : 0, FILE_OPEN_REPARSE_POINT, &next);
        if (status < 0) { result = missing(status); break; }
        CloseHandle(at);
        at = next;
        if (!GetFileInformationByHandle(at, &info)) break;
        if (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) { result = linked(path, length); break; }
        const int folder = (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
        if (last) {
            // With a second name someone could pass off another administrator's file.
            if (!folder && info.nNumberOfLinks == 1 && trusted && guarded(at, 0)) result = contents(at, out, capacity);
            break;
        }
        if (!folder) { result = ABSENT; break; }
        trusted = trusted && guarded(at, 1);
        from = to + 1;
    }
    CloseHandle(at);
    return result;
}

// `path` is C:/dir/name. Returns its size, 0 when it is refused or unreadable,
// or -1 when there is no such file.
int64_t ocdl_installed(const uint8_t *path, uint64_t length, uint8_t *out, uint64_t capacity) {
    static const wchar_t space[] = L"\\GLOBAL??\\";
    enum { PREFIX = 10 };
    wchar_t text[PREFIX + NAME_UNITS + 1];
    if (length < 4 || length > NAME_UNITS || memchr(path, 0, length) || path[1] != ':' || path[2] != '/') return REFUSED;
    int units = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)path, (int)length, text + PREFIX, NAME_UNITS);
    if (units <= 0) return REFUSED;
    memcpy(text, space, PREFIX * sizeof *text);
    text[PREFIX + units] = 0;
    for (wchar_t *p = text + PREFIX; *p; ++p) if (*p == L'/') *p = L'\\';
    return installed(text, PREFIX + 3, out, capacity);
}

// The machine's ProgramData folder as C:/ProgramData. The user can change the
// environment, and the known folder API may expand variables from it. The registry
// value and the system folder are the administrator's. Returns 0 on failure.
int64_t ocdl_program_data(uint8_t *out, uint64_t capacity) {
    static const wchar_t drive[] = L"%SystemDrive%";
    enum { DRIVE = 13 };
    wchar_t text[NAME_UNITS] = {0}, system[MAX_PATH], full[NAME_UNITS + 2];
    DWORD size = sizeof text;
    UINT used = GetSystemWindowsDirectoryW(system, MAX_PATH);
    if (used < 3 || used >= MAX_PATH || system[1] != L':') return 0;
    LSTATUS status = RegGetValueW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList",
        L"ProgramData", RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND, NULL, text, &size);
    if (status == ERROR_FILE_NOT_FOUND) wcscpy(text, L"%SystemDrive%\\ProgramData");
    else if (status != ERROR_SUCCESS) return 0;
    if (!_wcsnicmp(text, drive, DRIVE)) {
        full[0] = system[0];
        full[1] = L':';
        wcscpy(full + 2, text + DRIVE);
    } else wcscpy(full, text);
    // Blood checks the rest of the spelling and refuses what is not X:/dir.
    if (wcschr(full, L'%')) return 0;
    if (full[0] >= L'a' && full[0] <= L'z') full[0] = (wchar_t)(full[0] - L'a' + L'A');
    size_t units = wcslen(full);
    while (units > 3 && full[units - 1] == L'\\') --units;
    for (size_t i = 0; i < units; ++i) if (full[i] == L'\\') full[i] = L'/';
    if (!units || capacity > INT32_MAX) return 0;
    return WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, full, (int)units, (char *)out, (int)capacity, NULL, NULL);
}

// This process's own variables as UTF-8, each ending with a zero.
int64_t ocdl_variables(uint8_t *out, uint64_t capacity) {
    wchar_t *block = GetEnvironmentStringsW();
    uint64_t used = 0;
    for (wchar_t *at = block; at && *at; at += wcslen(at) + 1) {
        int n = WideCharToMultiByte(CP_UTF8, 0, at, -1, (char *)out + used, (int)(capacity - used), NULL, NULL);
        if (n <= 0) break;
        used += n;
    }
    if (block) FreeEnvironmentStringsW(block);
    return (int64_t)used;
}
