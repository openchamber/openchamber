#include <stdint.h>
#ifdef _WIN32
#include <windows.h>
static uint64_t ticks(FILETIME t) {
    return ((uint64_t)t.dwHighDateTime << 32) | t.dwLowDateTime;
}
#else
#include <errno.h>
#include <sys/statvfs.h>
#ifdef __APPLE__
#include <mach/mach.h>
#include <stdlib.h>
#endif
#endif

// The account owner of this process answers here. A build without one never
// registers, so its account clients stay refused.
typedef int32_t (*ocnode_lease)(char *, uint64_t, char *, uint64_t, uint64_t);
static _Atomic(ocnode_lease) lease;

void ocnode_account_lease(ocnode_lease next) { lease = next; }

int32_t ocnode_account(const uint8_t *account, uint64_t an, const uint8_t *device, uint64_t dn) {
    ocnode_lease ask = lease;
    // Any access epoch: a renewed epoch ends browser sessions, not machines.
    return ask ? ask((char *)account, an, (char *)device, dn, UINT64_MAX) : 0;
}

// Only retry a missing path on its parent volume.
int32_t ocnode_metrics(const char *path, uint64_t *disk, uint64_t *memory,
                       uint64_t *idle, uint64_t *total, double *load) {
#ifdef _WIN32
    FILETIME i, k, u;
    if (GetSystemTimes(&i, &k, &u)) {
        *idle = ticks(i);
        *total = ticks(k) + ticks(u);
    }
    MEMORYSTATUSEX m = { .dwLength = sizeof(m) };
    if (GlobalMemoryStatusEx(&m)) *memory = m.ullAvailPhys;
    WCHAR name[32768];
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, name, 32768)) return 0;
    ULARGE_INTEGER bytes;
    if (!GetDiskFreeSpaceExW(name, &bytes, NULL, NULL)) {
        DWORD error = GetLastError();
        return error == ERROR_PATH_NOT_FOUND || error == ERROR_FILE_NOT_FOUND;
    }
    *disk = bytes.QuadPart;
    (void)load;
#else
#ifdef __APPLE__
    double avg;
    if (getloadavg(&avg, 1) == 1) *load = avg;
    mach_port_t host = mach_host_self();
    vm_statistics64_data_t stats;
    mach_msg_type_number_t n = HOST_VM_INFO64_COUNT;
    vm_size_t size;
    if (host_page_size(host, &size) == KERN_SUCCESS &&
        host_statistics64(host, HOST_VM_INFO64, (host_info64_t)&stats, &n) == KERN_SUCCESS) {
        // Darwin's free_count already includes speculative pages.
        *memory = ((uint64_t)stats.free_count + stats.inactive_count) * size;
    }
    mach_port_deallocate(mach_task_self(), host);
#endif
    (void)memory; (void)idle; (void)total; (void)load;
    struct statvfs volume;
    if (statvfs(path, &volume)) return errno == ENOENT;
    if (volume.f_frsize && volume.f_bavail <= UINT64_MAX / volume.f_frsize)
        *disk = volume.f_bavail * volume.f_frsize;
#endif
    return 0;
}
