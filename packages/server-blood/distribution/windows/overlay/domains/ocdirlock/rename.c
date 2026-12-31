// Windows x64. Renames one entry between two pinned directories. With
// `replace` it replaces the target atomically, otherwise a taken name fails. Neither parent is looked up by path.
#include <windows.h>
#include <winternl.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

_Static_assert(sizeof(HANDLE) == sizeof(uint64_t), "x64 Windows required");

// FILE_RENAME_INFORMATION_EX, absent from some SDK headers.
typedef struct {
    ULONG Flags;
    HANDLE RootDirectory;
    ULONG FileNameLength;
    WCHAR FileName[1];
} Rename;
_Static_assert(offsetof(Rename, RootDirectory) == 8 && offsetof(Rename, FileName) == 20, "rename layout");

enum { RENAME_INFORMATION = 10, RENAME_INFORMATION_EX = 65, REPLACE = 1, POSIX = 2, IGNORE_READONLY = 0x40, LONGEST = 255 };

typedef NTSTATUS (NTAPI *Create)(PHANDLE, ACCESS_MASK, POBJECT_ATTRIBUTES, PIO_STATUS_BLOCK,
    PLARGE_INTEGER, ULONG, ULONG, ULONG, ULONG, PVOID, ULONG);
typedef NTSTATUS (NTAPI *SetInfo)(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, ULONG);
typedef ULONG (NTAPI *DosError)(NTSTATUS);

// One component only. A colon would name an alternate data stream.
static int wide(const uint8_t *name, uint64_t size, WCHAR out[LONGEST]) {
    if (!size || size > LONGEST * 3) return 0;
    for (uint64_t i = 0; i < size; ++i)
        if (!name[i] || name[i] == '/' || name[i] == '\\' || name[i] == ':') return 0;
    if (name[0] == '.' && (size == 1 || (size == 2 && name[1] == '.'))) return 0;
    return MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)name, (int)size, out, LONGEST);
}

uint32_t ocdl_rename(uint64_t old_dir, const uint8_t *old, uint64_t old_size,
    uint64_t new_dir, const uint8_t *name, uint64_t name_size, int32_t replace) {
    WCHAR from[LONGEST], to[LONGEST];
    int from_length = wide(old, old_size, from), to_length = wide(name, name_size, to);
    if (!from_length || !to_length) return ERROR_INVALID_NAME;
    HMODULE module = GetModuleHandleW(L"ntdll.dll");
    if (!module) return ERROR_CALL_NOT_IMPLEMENTED;
    Create create = (Create)(void *)GetProcAddress(module, "NtCreateFile");
    SetInfo set = (SetInfo)(void *)GetProcAddress(module, "NtSetInformationFile");
    DosError translate = (DosError)(void *)GetProcAddress(module, "RtlNtStatusToDosError");
    if (!create || !set || !translate) return ERROR_CALL_NOT_IMPLEMENTED;

    UNICODE_STRING entry = { (USHORT)(from_length * 2), (USHORT)(from_length * 2), from };
    OBJECT_ATTRIBUTES object;
    InitializeObjectAttributes(&object, &entry, OBJ_CASE_INSENSITIVE, (HANDLE)(uintptr_t)old_dir, NULL);
    IO_STATUS_BLOCK io = {0};
    HANDLE file = NULL;
    NTSTATUS status = create(&file, DELETE | SYNCHRONIZE, &object, &io, NULL, FILE_ATTRIBUTE_NORMAL,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, FILE_OPEN,
        FILE_OPEN_REPARSE_POINT | FILE_OPEN_FOR_BACKUP_INTENT | FILE_SYNCHRONOUS_IO_NONALERT, NULL, 0);
    if (status < 0) return translate(status);

    ULONG size = (ULONG)(offsetof(Rename, FileName) + (size_t)to_length * sizeof(WCHAR));
    if (size < sizeof(Rename)) size = sizeof(Rename);
    Rename *info = calloc(1, size);
    if (!info) {
        CloseHandle(file);
        return ERROR_NOT_ENOUGH_MEMORY;
    }
    // Zero is ReplaceIfExists = FALSE in the older class, which every file system has.
    info->Flags = replace ? REPLACE | POSIX | IGNORE_READONLY : 0;
    info->RootDirectory = (HANDLE)(uintptr_t)new_dir;
    info->FileNameLength = (ULONG)to_length * sizeof(WCHAR);
    CopyMemory(info->FileName, to, info->FileNameLength);
    status = set(file, &io, info, size, replace ? RENAME_INFORMATION_EX : RENAME_INFORMATION);
    // Windows 10 before 1809 has no read-only flag. Never drop POSIX: without
    // it an open target blocks the replacement.
    if (replace && status == (NTSTATUS)0xC000000D) {
        info->Flags = REPLACE | POSIX;
        status = set(file, &io, info, size, RENAME_INFORMATION_EX);
    }
    uint32_t error = status < 0 ? translate(status) : ERROR_SUCCESS;
    free(info);
    CloseHandle(file);
    return error;
}
