// Windows only. One child per kernel job for the C adapters of this package.
//
// * The program is an absolute path. Only win_child_find searches, in the folders it is given.
// * The child receives its 3 standard handles and nothing else.
// * It is born inside a kill-on-close job, so neither it nor a descendant can
//   outlive the server, and none can start before the job holds it. Only
//   win_child_leave lets the descendants go.
// * The environment is exactly the caller's plus the Windows system folders.
#ifndef OC_WIN_CHILD_H
#define OC_WIN_CHILD_H
#define _CRT_RAND_S // Before the first stdlib.h, for rand_s.
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <winfs.h>

_Static_assert(sizeof(HANDLE) == 8, "x64 Windows required");

#ifndef PROC_THREAD_ATTRIBUTE_JOB_LIST
#define PROC_THREAD_ATTRIBUTE_JOB_LIST 0x0002000D
#endif

int64_t ocdl_temporary(uint8_t *out, uint64_t capacity); // windows.c

typedef struct {
    HANDLE process, job;
    HANDLE *tree; // Every member of the job when win_child_stop ran.
    DWORD held;
    int stopped, lost;
} win_child;

// Appends one argument the way the C runtime splits it back. Backslashes are
// literal unless they precede a quote. Returns the new length, 0 on overflow.
static inline size_t win_child_quote(char *out, size_t used, size_t cap, const char *arg) {
#define PUT(c) do { if (used >= cap) return 0; out[used++] = (c); } while (0)
    if (used) PUT(' ');
    int quote = !*arg || strpbrk(arg, " \t\n\v\r\"") != NULL;
    size_t slashes = 0;
    if (quote) PUT('"');
    for (; *arg; ++arg) {
        if (*arg == '"') for (size_t i = 0; i <= slashes; ++i) PUT('\\');
        slashes = *arg == '\\' ? slashes + 1 : 0;
        PUT(*arg);
    }
    if (quote) {
        for (size_t i = 0; i < slashes; ++i) PUT('\\');
        PUT('"');
    }
#undef PUT
    return used;
}

static inline wchar_t *win_child_wide(const char *text) {
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, -1, NULL, 0);
    wchar_t *out = n > 0 ? malloc((size_t)n * sizeof *out) : NULL;
    if (out && MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, -1, out, n) == n) return out;
    free(out);
    return NULL;
}

static inline wchar_t *win_child_native(const char *path) {
    wchar_t *out = win_child_wide(path);
    for (wchar_t *p = out; p && *p; ++p) if (*p == L'/') *p = L'\\';
    return out;
}

// The system folder as the kernel reports it, such as C:\Windows.
static inline int win_child_system(char *out, int cap) {
    wchar_t root[MAX_PATH];
    UINT n = GetSystemWindowsDirectoryW(root, MAX_PATH);
    return n > 3 && n < MAX_PATH && root[1] == L':' && !wcschr(root, L';') &&
        WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, root, -1, out, cap, NULL, NULL) > 0;
}

// The first `name` in the folders of `path`, which the caller has checked.
static inline int win_child_find(const char *path, const wchar_t *name, char *out, int cap) {
    wchar_t found[MAX_PATH], *folders = win_child_wide(path);
    DWORD n = folders && *folders ? SearchPathW(folders, name, NULL, MAX_PATH, found, NULL) : 0;
    free(folders);
    return n && n < MAX_PATH && WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, found, -1, out, cap, NULL, NULL) > 0;
}

// The host's own variable, without a value when it is absent or too long.
static inline int win_child_env(const wchar_t *name, char *out, int cap) {
    wchar_t *value = malloc(32768 * sizeof *value);
    DWORD n = value ? GetEnvironmentVariableW(name, value, 32768) : 0;
    int ok = n && n < 32768 &&
        WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value, -1, out, cap, NULL, NULL) > 0;
    if (value) SecureZeroMemory(value, 32768 * sizeof *value);
    free(value);
    if (!ok && cap) *out = 0;
    return ok;
}

static inline int win_child_order(const void *a, const void *b) {
    const wchar_t *x = *(wchar_t *const *)a, *y = *(wchar_t *const *)b;
    int order = CompareStringOrdinal(x, (int)wcscspn(x, L"="), y, (int)wcscspn(y, L"="), TRUE);
    return order == CSTR_LESS_THAN ? -1 : order == CSTR_GREATER_THAN;
}

// Sorted by name, as CreateProcess documents. A repeated name is refused.
static inline wchar_t *win_child_block(char *const env[]) {
    char root[MAX_PATH * 3], fixed[5][MAX_PATH * 3 + 32];
    if (!win_child_system(root, sizeof root)) return NULL;
    snprintf(fixed[0], sizeof fixed[0], "SystemRoot=%s", root);
    snprintf(fixed[1], sizeof fixed[1], "windir=%s", root);
    snprintf(fixed[2], sizeof fixed[2], "SystemDrive=%.2s", root);
    snprintf(fixed[3], sizeof fixed[3], "ComSpec=%s\\System32\\cmd.exe", root);
    snprintf(fixed[4], sizeof fixed[4], "PATHEXT=.COM;.EXE;.BAT;.CMD");
    wchar_t *items[1100] = {0}, *block = NULL;
    size_t count = 0, units = 1;
    // The caller's own spelling of these wins.
    for (size_t i = 0; i < 5; ++i) {
        size_t name = strcspn(fixed[i], "=") + 1;
        int given = 0;
        for (char *const *at = env; *at; ++at) given |= !_strnicmp(*at, fixed[i], name);
        if (!given && !(items[count++] = win_child_wide(fixed[i]))) goto done;
    }
    for (; *env; ++env, ++count)
        if (count == 1100 || !(items[count] = win_child_wide(*env)) || !wcschr(items[count], L'=')) goto done;
    qsort(items, count, sizeof *items, win_child_order);
    for (size_t i = 0; i < count; ++i) {
        if (i && !win_child_order(&items[i-1], &items[i])) goto done;
        units += wcslen(items[i]) + 1;
    }
    if (!(block = malloc(units * sizeof *block))) goto done;
    wchar_t *at = block;
    for (size_t i = 0; i < count; ++i) {
        size_t n = wcslen(items[i]) + 1;
        memcpy(at, items[i], n * sizeof *at);
        at += n;
    }
    *at = 0;
done:
    for (size_t i = 0; i < 1100; ++i) if (items[i]) {
        SecureZeroMemory(items[i], wcslen(items[i]) * sizeof(wchar_t));
        free(items[i]);
    }
    return block;
}

static inline void win_child_free_block(wchar_t *block) {
    if (!block) return;
    size_t n = 0;
    while (block[n]) n += wcslen(block + n) + 1;
    SecureZeroMemory(block, n * sizeof *block);
    free(block);
}

// The job stops counting a process before that process has closed its handles
// and become signaled, so the count alone does not prove that it is gone.
static inline int win_child_empty(const win_child *c) {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION info;
    if (!QueryInformationJobObject(c->job, JobObjectBasicAccountingInformation, &info, sizeof info, NULL) ||
        info.ActiveProcesses || WaitForSingleObject(c->process, 0) != WAIT_OBJECT_0) return 0;
    for (DWORD i = 0; i < c->held; ++i)
        if (WaitForSingleObject(c->tree[i], 0) != WAIT_OBJECT_0) return 0;
    return 1;
}

// Holds every member of the job. Returns 0 if one could not be held.
static inline int win_child_hold(win_child *c) {
    JOBOBJECT_BASIC_PROCESS_ID_LIST *ids = NULL;
    int ok = 0;
    for (DWORD room = 64; !ok && room <= 65536; room *= 4) {
        DWORD size = (DWORD)(sizeof *ids + room * sizeof ids->ProcessIdList[0]);
        free(ids);
        if (!(ids = malloc(size))) return 0;
        ok = QueryInformationJobObject(c->job, JobObjectBasicProcessIdList, ids, size, NULL) != 0;
        if (!ok && GetLastError() != ERROR_MORE_DATA) break;
    }
    DWORD count = ok ? ids->NumberOfProcessIdsInList : 0;
    if (count && !(c->tree = malloc(count * sizeof *c->tree))) ok = count = 0;
    for (DWORD i = 0; i < count; ++i) {
        BOOL member = FALSE;
        HANDLE one = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, (DWORD)ids->ProcessIdList[i]);
        if (!one) {
            if (GetLastError() != ERROR_INVALID_PARAMETER) ok = 0; // Otherwise it is gone.
            continue;
        }
        if (!IsProcessInJob(one, c->job, &member)) ok = 0;
        // Outside the job it is a stranger that took over the number.
        if (member) c->tree[c->held++] = one;
        else CloseHandle(one);
    }
    free(ids);
    return ok;
}

// Starts ending the whole tree without waiting. win_child_empty tells when it
// is gone. The limit comes first: a member may start nothing more, so the list
// of processes to wait for is complete.
static inline void win_child_stop(win_child *c) {
    if (!c->job || c->stopped) return;
    c->stopped = 1;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit;
    int sealed = QueryInformationJobObject(c->job, JobObjectExtendedLimitInformation, &limit, sizeof limit, NULL);
    if (sealed) {
        limit.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limit.BasicLimitInformation.ActiveProcessLimit = 1;
        sealed = SetInformationJobObject(c->job, JobObjectExtendedLimitInformation, &limit, sizeof limit);
    }
    int held = win_child_hold(c);
    c->lost = !sealed || !held;
    TerminateJobObject(c->job, 255);
}

// Ends the whole tree and waits until every process in it is gone. Returns 0
// if one is still leaving after 5 seconds or could not be watched.
static inline int win_child_end(win_child *c) {
    if (!c->job) return 1;
    win_child_stop(c);
    int empty = win_child_empty(c);
    for (ULONGLONG until = GetTickCount64() + 5000; !empty && GetTickCount64() < until; empty = win_child_empty(c))
        Sleep(5);
    empty = empty && !c->lost;
    while (c->held) CloseHandle(c->tree[--c->held]);
    free(c->tree);
    CloseHandle(c->process);
    CloseHandle(c->job);
    *c = (win_child){0};
    return empty;
}

// After the program itself has ended: forgets the tree and lets what it left in
// the background go on. Returns 0 if the job had to end it instead.
static inline int win_child_leave(win_child *c) {
    if (!c->job) return 1;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit = {0};
    int ok = SetInformationJobObject(c->job, JobObjectExtendedLimitInformation, &limit, sizeof limit) != 0;
    if (!ok) fprintf(stderr, "Could not let go of background programs, system error %lu\n", GetLastError());
    CloseHandle(c->process);
    CloseHandle(c->job);
    *c = (win_child){0};
    return ok;
}

// 1 with the exit code of the program itself, 0 while it runs.
static inline int win_child_exit(const win_child *c, DWORD *code) {
    if (WaitForSingleObject(c->process, 0) == WAIT_TIMEOUT) return 0;
    if (!GetExitCodeProcess(c->process, code)) *code = 255;
    return 1;
}

// `only` limits the job to one process with `seconds` of processor time.
// A NULL standard handle becomes the null device. The caller keeps its own.
static inline int win_child_start(win_child *c, const char *path, char *const argv[], char *const env[],
                                  const char *cwd, const HANDLE standard[3], int only, unsigned seconds) {
    int ok = 0, live = 0;
    HANDLE given[3] = {0};
    size_t size = 0, used = 0;
    const char *step = "paths or variables";
    SetLastError(0);
    LPPROC_THREAD_ATTRIBUTE_LIST list = NULL;
    char *line = malloc(131072);
    wchar_t *app = win_child_native(path), *dir = win_child_native(cwd), *block = win_child_block(env), *command = NULL;
    *c = (win_child){0};
    if (!line || !app || !dir || !block || !app[0] || app[1] != L':' || app[2] != L'\\') goto done;
    step = "command line";
    for (; *argv; ++argv) if (!(used = win_child_quote(line, used, 131071, *argv))) goto done;
    line[used] = 0;
    command = win_child_wide(line);
    if (!command || wcslen(command) >= 32767) goto done;

    step = "job";
    c->job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit = {0};
    limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    if (only) {
        limit.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_TIME |
            JOB_OBJECT_LIMIT_PROCESS_MEMORY;
        limit.ProcessMemoryLimit = 268435456;
        limit.BasicLimitInformation.ActiveProcessLimit = 1;
        limit.BasicLimitInformation.PerProcessUserTimeLimit.QuadPart = seconds * 10000000LL;
    }
    if (!c->job || !SetInformationJobObject(c->job, JobObjectExtendedLimitInformation, &limit, sizeof limit)) goto done;

    step = "standard handles";
    // Inheritable copies live only for this call. Every other launch in the
    // server names its handles too, so none of them can pick these up.
    for (int i = 0; i < 3; ++i) {
        if (standard[i]) {
            if (!DuplicateHandle(GetCurrentProcess(), standard[i], GetCurrentProcess(), &given[i], 0, TRUE,
                                 DUPLICATE_SAME_ACCESS)) { given[i] = NULL; goto done; }
        } else {
            SECURITY_ATTRIBUTES inherit = {sizeof inherit, NULL, TRUE};
            given[i] = CreateFileW(L"\\\\.\\NUL", i ? GENERIC_WRITE : GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                                   &inherit, OPEN_EXISTING, 0, NULL);
            if (given[i] == INVALID_HANDLE_VALUE) { given[i] = NULL; goto done; }
        }
    }
    InitializeProcThreadAttributeList(NULL, 2, 0, &size);
    if (!size || !(list = malloc(size)) || !InitializeProcThreadAttributeList(list, 2, 0, &size)) goto done;
    live = 1;
    if (!UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, given, sizeof given, NULL, NULL) ||
        !UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, &c->job, sizeof c->job, NULL, NULL)) goto done;
    step = "CreateProcess";
    STARTUPINFOEXW start = {0};
    start.StartupInfo.cb = sizeof start;
    start.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    start.StartupInfo.hStdInput = given[0];
    start.StartupInfo.hStdOutput = given[1];
    start.StartupInfo.hStdError = given[2];
    start.lpAttributeList = list;
    PROCESS_INFORMATION made;
    if (!CreateProcessW(app, command, NULL, NULL, TRUE,
                        CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT,
                        block, dir, &start.StartupInfo, &made)) goto done;
    CloseHandle(made.hThread);
    c->process = made.hProcess;
    ok = 1;
done:
    // Callers answer only that nothing started, so the cause goes to the server's log.
    if (!ok) fprintf(stderr, "Could not start %s in %s: %s, system error %lu\n", path, cwd, step, GetLastError());
    if (live) DeleteProcThreadAttributeList(list);
    for (int i = 0; i < 3; ++i) if (given[i]) CloseHandle(given[i]);
    if (!ok && c->job) { CloseHandle(c->job); c->job = NULL; }
    win_child_free_block(block);
    free(command);
    free(dir);
    free(app);
    free(line);
    free(list);
    return ok;
}

// Bytes read, 0 when nothing waits, -1 once every writer has closed and the
// pipe is empty, -2 on any other failure.
static inline int64_t win_child_read(HANDLE pipe, void *out, uint64_t cap) {
    DWORD waiting = 0, n = 0;
    if (!PeekNamedPipe(pipe, NULL, 0, NULL, &waiting, NULL))
        return GetLastError() == ERROR_BROKEN_PIPE ? -1 : -2;
    if (!waiting || !cap) return 0;
    if (waiting > cap) waiting = (DWORD)cap;
    return ReadFile(pipe, out, waiting, &n, NULL) ? (int64_t)n : -2;
}

// A private folder that only this user, SYSTEM and Administrators can open.
static inline int win_child_folder(char *out, size_t cap, const char *name) {
    int64_t n = cap > 32 ? ocdl_temporary((uint8_t *)out, cap - 32) : 0;
    if (n <= 0) { if (cap) *out = 0; return 0; }
    out[n] = 0;
    if (snprintf(out + n, 32, "/%s-XXXXXX", name) < 32 && mkdtemp(out)) return 1;
    *out = 0;
    return 0;
}

// An unnamed file for a child's standard stream, holding `data`. The name is
// gone before any child starts.
static inline int win_child_file(const char *folder, const char *data, uint64_t size) {
    char path[PATH_MAX];
    if (snprintf(path, sizeof path, "%s/stream", folder) >= (int)sizeof path) return -1;
    int fd = open(path, O_RDWR | O_CREAT | O_EXCL, 0600);
    if (fd < 0) return -1;
    LARGE_INTEGER start = {0};
    int ok = !unlink(path);
    while (ok && size) {
        int64_t n = write(fd, data, size);
        if (n <= 0) ok = 0;
        else { data += n; size -= (uint64_t)n; }
    }
    if (ok && SetFilePointerEx((HANDLE)(intptr_t)fd, start, NULL, FILE_BEGIN)) return fd;
    close(fd);
    return -1;
}
#endif
