// Windows x64. Whether a process works inside a directory: 1 for yes, 0 for no
// and -1 if the search failed. The caller must treat -1 as yes.
//
// NTFS names the processes that hold a file or folder, also those this user may
// not inspect. A current directory is such a held folder. A program or library
// can run after its file is closed, so the memory of every process that allows
// it is searched too. Separate from native.c, whose winfs.h replaces names that
// windows.h needs.
#define PSAPI_VERSION 2 // The K32 names, from kernel32.
#include <windows.h>
#include <winternl.h>
#include <psapi.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { USERS_CLASS = 47, USERS = 4096, NAME = 32768, PAGE = 65536, DEPTH = 64 };

typedef struct {
    struct { ULONG count; ULONG_PTR id[USERS]; } users; // FILE_PROCESS_IDS_USING_FILE_INFORMATION
    DWORD self;
    size_t volume; // Length of \Device\HarddiskVolume1\ in root.
    wchar_t root[NAME], name[NAME], full[NAME];
} search;

// `file` itself makes this process one of the users. An answer without it is
// not to be trusted. Another handle of this process cannot be told apart from
// it, but Windows renames no folder while a file or folder below it is open.
static int users(search *s, HANDLE file) {
    IO_STATUS_BLOCK io;
    memset(&s->users, 0, sizeof s->users);
    if (NtQueryInformationFile(file, &io, &s->users, sizeof s->users, (FILE_INFORMATION_CLASS)USERS_CLASS) < 0 ||
        s->users.count > USERS) return -1;
    int own = 0;
    for (ULONG i = 0; i < s->users.count; ++i) {
        if (s->users.id[i] != s->self) return 1;
        own = 1;
    }
    return own ? 0 : -1;
}

// Opens a listed name below its folder, never through a link. Reading only
// attributes succeeds whatever the other holders share.
static HANDLE child(HANDLE dir, const FILE_ID_BOTH_DIR_INFO *item, int folder) {
    UNICODE_STRING name = {(USHORT)item->FileNameLength, (USHORT)item->FileNameLength, (PWSTR)item->FileName};
    OBJECT_ATTRIBUTES at;
    IO_STATUS_BLOCK io;
    HANDLE file = NULL;
    InitializeObjectAttributes(&at, &name, 0, dir, NULL);
    NTSTATUS status = NtOpenFile(&file, SYNCHRONIZE | FILE_READ_ATTRIBUTES | (folder ? FILE_LIST_DIRECTORY : 0), &at, &io,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        FILE_OPEN_REPARSE_POINT | FILE_SYNCHRONOUS_IO_NONALERT | (folder ? FILE_DIRECTORY_FILE : 0));
    return status < 0 ? NULL : file;
}

// A name that vanishes between the listing and the open means that someone is
// at work here, so it counts as a failure.
static int held(search *s, HANDLE dir, unsigned depth) {
    int use = users(s, dir);
    if (use) return use;
    BYTE *page = depth ? malloc(PAGE) : NULL;
    if (!page) return -1;
    FILE_INFO_BY_HANDLE_CLASS kind = FileIdBothDirectoryRestartInfo;
    while (!use) {
        if (!GetFileInformationByHandleEx(dir, kind, page, PAGE)) {
            if (GetLastError() != ERROR_NO_MORE_FILES) use = -1;
            break;
        }
        kind = FileIdBothDirectoryInfo;
        const FILE_ID_BOTH_DIR_INFO *item = (void *)page;
        for (;; item = (const void *)((const BYTE *)item + item->NextEntryOffset)) {
            size_t n = item->FileNameLength / sizeof(wchar_t);
            if (!(n == 1 && item->FileName[0] == L'.') && !(n == 2 && !wcsncmp(item->FileName, L"..", 2))) {
                int folder = (item->FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == FILE_ATTRIBUTE_DIRECTORY;
                HANDLE file = child(dir, item, folder);
                use = !file ? -1 : folder ? held(s, file, depth - 1) : users(s, file);
                if (file) CloseHandle(file);
            }
            if (use || !item->NextEntryOffset) break;
        }
    }
    free(page);
    return use;
}

static int below(const search *s, const wchar_t *name) {
    int n = (int)wcslen(s->root);
    return (int)wcslen(name) >= n && (!name[n] || name[n] == L'\\') &&
        CompareStringOrdinal(name, n, s->root, n, TRUE) == CSTR_EQUAL;
}

// Whether s->name, as the kernel spells it, lies inside. It keeps an 8.3 alias
// it was opened by, so a name that may hold one is looked up again.
static int within(search *s) {
    static const wchar_t prefix[] = L"\\\\?\\GLOBALROOT";
    if (below(s, s->name)) return 1;
    size_t n = wcslen(s->name), before = sizeof prefix / sizeof *prefix - 1;
    if (!wcschr(s->name, L'~') || n < s->volume ||
        CompareStringOrdinal(s->name, (int)s->volume, s->root, (int)s->volume, TRUE) != CSTR_EQUAL) return 0;
    if (before + n >= NAME) return -1;
    memcpy(s->full, prefix, before * sizeof *prefix);
    memcpy(s->full + before, s->name, (n + 1) * sizeof *s->name);
    HANDLE file = CreateFileW(s->full, FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        NULL, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (file == INVALID_HANDLE_VALUE) {
        DWORD error = GetLastError(); // A name that is gone is not in the folder.
        return error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND ? 0 : -1;
    }
    DWORD got = GetFinalPathNameByHandleW(file, s->full, NAME, FILE_NAME_NORMALIZED | VOLUME_NAME_NT);
    CloseHandle(file);
    return !got || got >= NAME ? -1 : below(s, s->full);
}

// An ended process stays listed while someone holds its handle.
static int running(HANDLE process) {
    DWORD code;
    return !GetExitCodeProcess(process, &code) || code == STILL_ACTIVE;
}

// Memory without a file name is private or belongs to the page file.
static int mapped(search *s, HANDLE process) {
    MEMORY_BASIC_INFORMATION part;
    const void *last = NULL;
    int use = 0;
    for (uintptr_t at = 0; !use && VirtualQueryEx(process, (const void *)at, &part, sizeof part) == sizeof part;
         at = (uintptr_t)part.BaseAddress + part.RegionSize) {
        if ((part.Type != MEM_IMAGE && part.Type != MEM_MAPPED) || part.AllocationBase == last) continue;
        last = part.AllocationBase;
        DWORD n = K32GetMappedFileNameW(process, part.AllocationBase, s->name, NAME);
        if (n) use = n >= NAME - 1 ? -1 : within(s);
    }
    // The walk ends past the last address, or early when the process ends.
    if (!use && GetLastError() != ERROR_INVALID_PARAMETER && running(process)) use = -1;
    return use;
}

// Processes of other accounts, elevated ones and those that forbid inspection
// hide their memory. Every login has some, so that alone does not count as use.
// The files they hold were found above.
static int working(search *s, DWORD id) {
    HANDLE process = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, id);
    int open = process != NULL, use = 0;
    if (!open && GetLastError() == ERROR_ACCESS_DENIED) process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, id);
    if (!process) {
        DWORD error = GetLastError(); // ERROR_INVALID_PARAMETER: it is gone.
        return error == ERROR_ACCESS_DENIED || error == ERROR_INVALID_PARAMETER ? 0 : -1;
    }
    if (running(process)) {
        DWORD n = NAME;
        if (QueryFullProcessImageNameW(process, PROCESS_NAME_NATIVE, s->name, &n)) use = within(s);
        if (!use && open) use = mapped(s, process);
    }
    CloseHandle(process);
    return use;
}

static int processes(search *s) {
    for (DWORD room = 4096; room <= 1048576; room *= 4) {
        DWORD size = 0, *ids = malloc(room * sizeof *ids);
        if (!ids || !K32EnumProcesses(ids, room * sizeof *ids, &size)) { free(ids); return -1; }
        int use = 0, seen = 0;
        DWORD count = size / sizeof *ids;
        for (DWORD i = 0; count < room && !use && i < count; ++i) {
            if (ids[i] == s->self) seen = 1;
            if (ids[i]) use = working(s, ids[i]);
        }
        free(ids);
        if (count < room) return use || seen ? use : -1;
    }
    return -1;
}

// Takes the spelling the server keeps, C:/dir/name or //server/share/dir, and never
// a whole drive.
static HANDLE start(search *s, const char *root) {
    int share = root[0] == '/' && root[1] == '/' && root[2] && root[2] != '?' && root[2] != '.';
    size_t at = share ? 7 : 4;
    memcpy(s->full, share ? L"\\\\?\\UNC" : L"\\\\?\\", at * sizeof(wchar_t));
    if (!root[0] || (!share && (root[1] != ':' || root[2] != '/' || !root[3])) || strchr(root, '\\') ||
        !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, root + share, -1, s->full + at, (int)(NAME - at))) return NULL;
    for (wchar_t *p = s->full + 4; *p; ++p) if (*p == L'/') *p = L'\\';
    HANDLE dir = CreateFileW(s->full, FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (dir == INVALID_HANDLE_VALUE) return NULL;
    FILE_ATTRIBUTE_TAG_INFO tag;
    DWORD n = GetFinalPathNameByHandleW(dir, s->root, NAME, FILE_NAME_NORMALIZED | VOLUME_NAME_NT);
    // \Device\HarddiskVolume1\dir
    const wchar_t *end = n && n < NAME && !wcsncmp(s->root, L"\\Device\\", 8) ? wcschr(s->root + 8, L'\\') : NULL;
    if (end && end[1] && GetFileInformationByHandleEx(dir, FileAttributeTagInfo, &tag, sizeof tag) &&
        (tag.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == FILE_ATTRIBUTE_DIRECTORY) {
        s->volume = (size_t)(end - s->root) + 1;
        return dir;
    }
    CloseHandle(dir);
    return NULL;
}

int ocrepo_tree_use(const char *root) {
    search *s = calloc(1, sizeof *s);
    if (!s) return -1;
    s->self = GetCurrentProcessId();
    HANDLE dir = start(s, root);
    int use = dir ? held(s, dir, DEPTH) : -1;
    if (dir) CloseHandle(dir);
    if (!use) use = processes(s);
    free(s);
    return use;
}
