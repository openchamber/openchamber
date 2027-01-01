// Windows x64 only. Keep the optional ntdll imports behind named operations.
// Never dispatch through a caller-supplied address.
#include <windows.h>
#include <winternl.h>
#include <stdint.h>

_Static_assert(sizeof(void *) == sizeof(uint64_t), "x64 Windows required");

typedef NTSTATUS (NTAPI *Create)(PHANDLE, ACCESS_MASK, POBJECT_ATTRIBUTES,
    PIO_STATUS_BLOCK, PLARGE_INTEGER, ULONG, ULONG, ULONG, ULONG, PVOID, ULONG);
typedef NTSTATUS (NTAPI *SetInfo)(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
typedef NTSTATUS (NTAPI *QueryInfo)(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);
typedef ULONG (NTAPI *DosError)(NTSTATUS);

static FARPROC resolve(const char *name) {
    HMODULE module = GetModuleHandleA("ntdll.dll");
    return module ? GetProcAddress(module, name) : NULL;
}

uint32_t blood_win_nt_create_file(uint64_t *out, uint32_t access, uint64_t attrs,
    uint64_t iosb, uint64_t allocation, uint32_t flags, uint32_t sharing,
    uint32_t disposition, uint32_t options, uint64_t ea, uint32_t size) {
    Create create = (Create)(void *)resolve("NtCreateFile");
    if (!create) return 0xc0000002u;
    HANDLE handle = NULL;
    NTSTATUS status = create(&handle, access, (POBJECT_ATTRIBUTES)attrs,
        (PIO_STATUS_BLOCK)iosb, (PLARGE_INTEGER)allocation, flags, sharing,
        disposition, options, (PVOID)ea, size);
    *out = (uint64_t)handle;
    return (uint32_t)status;
}

uint32_t blood_win_nt_set_information_file(uint64_t handle, uint64_t iosb,
    uint64_t info, uint32_t length, uint32_t kind) {
    SetInfo set = (SetInfo)(void *)resolve("NtSetInformationFile");
    if (!set) return 0xc0000002u;
    return (uint32_t)set((HANDLE)handle, (PIO_STATUS_BLOCK)iosb,
        (PVOID)info, length, (FILE_INFORMATION_CLASS)kind);
}

uint32_t blood_win_nt_query_information_file(uint64_t handle, uint64_t iosb,
    uint64_t info, uint32_t length, uint32_t kind) {
    QueryInfo query = (QueryInfo)(void *)resolve("NtQueryInformationFile");
    if (!query) return 0xc0000002u;
    return (uint32_t)query((HANDLE)handle, (PIO_STATUS_BLOCK)iosb,
        (PVOID)info, length, (FILE_INFORMATION_CLASS)kind);
}

uint32_t blood_win_rtl_ntstatus_to_dos_error(uint32_t status) {
    DosError translate = (DosError)(void *)resolve("RtlNtStatusToDosError");
    return translate ? translate((NTSTATUS)status) : ERROR_MR_MID_NOT_FOUND;
}
