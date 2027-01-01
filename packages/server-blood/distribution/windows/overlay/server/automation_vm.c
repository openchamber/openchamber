#include "win_child.h"
#include <openssl/sha.h>
#include "automation_digest.h"

// Pin the image actually executed. Never resolve a worker relative to the
// project, PATH, a client field or the OpenCode installation. Without write
// and delete sharing nobody can change, replace or move the file while the
// handle is open, which stands in for the sealed copy on Linux.
static HANDLE image(const wchar_t *name, const unsigned char digest[32], char *path, int cap) {
    wchar_t file[32768];
    DWORD n = GetModuleFileNameW(NULL, file, 32768);
    wchar_t *tail = n && n < 32700 ? wcsrchr(file, L'\\') : NULL;
    if (!tail) return NULL;
    wcscpy(tail, name);
    HANDLE src = CreateFileW(file, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (src == INVALID_HANDLE_VALUE) return NULL;
    BY_HANDLE_FILE_INFORMATION info;
    LARGE_INTEGER size;
    unsigned char hash[32];
    int valid = 0;
    if (GetFileType(src) == FILE_TYPE_DISK && GetFileInformationByHandle(src, &info) && GetFileSizeEx(src, &size) &&
        !(info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) &&
        size.QuadPart > 0 && size.QuadPart <= 512*1024*1024) {
        HANDLE map = CreateFileMappingW(src, NULL, PAGE_READONLY, 0, 0, NULL);
        void *p = map ? MapViewOfFile(map, FILE_MAP_READ, 0, 0, 0) : NULL;
        valid = p && SHA256(p, (size_t)size.QuadPart, hash) && !memcmp(hash, digest, 32);
        if (p) UnmapViewOfFile(p);
        if (map) CloseHandle(map);
    }
    if (valid && WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, file, -1, path, cap, NULL, NULL) > 0) return src;
    CloseHandle(src);
    return NULL;
}

// Runs the native workflow VM alone. The compatibility engine is executed
// from a descriptor on Linux. Windows cannot do that and the job allows one
// process, so a script that needs the engine fails instead of running.
uint64_t ocautomation_run(const char *src, uint64_t len, char *out, uint64_t cap) {
    if (!len || len > 33554432 || cap != 33554432) return 0;
    char folder[1024] = "", path[PATH_MAX], system[MAX_PATH * 3], text[4][MAX_PATH * 3 + 48];
    int in = -1, result = -1;
    uint64_t size = 0;
    win_child run = {0};
    HANDLE vm = image(L"\\oc-workflow-vm.exe", automation_digest, path, sizeof path);
    if (!vm) return 0;
    if (!win_child_system(system, sizeof system) || !win_child_folder(folder, sizeof folder, "oc-vm") ||
        (in = win_child_file(folder, src, len)) < 0 || (result = win_child_file(folder, NULL, 0)) < 0) goto done;
    // The absent folder sits where only administrators could create it.
    snprintf(text[0], sizeof text[0], "PATH=%s\\System32", system);
    snprintf(text[1], sizeof text[1], "HOME=%s\\System32\\nonexistent", system);
    snprintf(text[2], sizeof text[2], "USERPROFILE=%s\\System32\\nonexistent", system);
    snprintf(text[3], sizeof text[3], "TEMP=%s\\System32\\nonexistent", system);
    char *const argv[] = {"oc-workflow-vm", NULL};
    char *const env[] = {text[0], text[1], text[2], text[3], "BUN_JSC_gcMaxHeapSize=268435456", NULL};
    HANDLE file = (HANDLE)(intptr_t)result, standard[3] = {(HANDLE)(intptr_t)in, file, NULL};
    if (!win_child_start(&run, path, argv, env, system, standard, 1, 10)) goto done;
    for (ULONGLONG until = GetTickCount64() + 15000; GetTickCount64() < until;) {
        DWORD code;
        LARGE_INTEGER end, start = {0};
        if (!GetFileSizeEx(file, &end) || end.QuadPart >= (LONGLONG)cap) break;
        if (win_child_exit(&run, &code)) {
            // The last write may have landed after the size was read.
            if (code || !GetFileSizeEx(file, &end) || end.QuadPart <= 0 || end.QuadPart >= (LONGLONG)cap ||
                !SetFilePointerEx(file, start, NULL, FILE_BEGIN)) break;
            uint64_t got = 0;
            while (got < (uint64_t)end.QuadPart) {
                int64_t n = read(result, out + got, (uint64_t)end.QuadPart - got);
                if (n <= 0) break;
                got += (uint64_t)n;
            }
            if (got == (uint64_t)end.QuadPart) size = got;
            break;
        }
        WaitForSingleObject(run.process, 10);
    }
done:
    win_child_end(&run);
    CloseHandle(vm);
    if (in >= 0) close(in);
    if (result >= 0) close(result);
    if (folder[0]) unlinkat(AT_FDCWD, folder, AT_REMOVEDIR);
    return size;
}

// Nothing is kept between steps here.
void ocautomation_rest(void) {}
