// One local instance, created before Node starts. Never accept a reconnect.
#include <windows.h>
#include <sddl.h>
#include <string.h>

static SRWLOCK tool_lock = SRWLOCK_INIT;
static HANDLE tool_pipe = INVALID_HANDLE_VALUE, tool_process;
static uint64_t tool_epoch;
static ULONG tool_pid;

uint64_t occore_tool_bundled(const char *binary, uint64_t size) {
    wchar_t file[32768], path[32768];
    DWORD n = GetModuleFileNameW(NULL, file, 32768);
    if (!n || n >= 32768 || !size || size >= 32768 || memchr(binary, 0, size)) return 0;
    wchar_t *base = wcsrchr(file, L'\\');
    static const wchar_t suffix[] = L"\\opencode-server\\launch.exe";
    if (!base || base - file + sizeof suffix / sizeof *suffix > 32768) return 0;
    memcpy(base, suffix, sizeof suffix);
    int len = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, binary, (int)size, path, 32767);
    if (!len) return 0;
    path[len] = 0;
    for (int i = 0; i < len; i++) if (path[i] == L'/') path[i] = L'\\';
    return wcscmp(file, path) == 0;
}

static void tool_close(void) {
    if (tool_pipe != INVALID_HANDLE_VALUE) {
        CancelIoEx(tool_pipe, NULL);
        DisconnectNamedPipe(tool_pipe);
        CloseHandle(tool_pipe);
        tool_pipe = INVALID_HANDLE_VALUE;
    }
    if (tool_process) CloseHandle(tool_process);
    tool_process = NULL;
    tool_pid = 0;
}

uint64_t occore_tool_open(const char *name, uint64_t size, char *out, uint64_t cap) {
    char path[] = "\\\\.\\pipe\\LOCAL\\oc-tool-"
                  "0000000000000000000000000000000000000000000000000000000000000000";
    SECURITY_ATTRIBUTES owner = {sizeof owner, NULL, FALSE};
    uint64_t bytes = 0;
    AcquireSRWLockExclusive(&tool_lock);
    tool_close();
    if (size != 64 || cap < sizeof path - 1) goto done;
    for (size_t i = 0; i < size; i++)
        if (!name[i] || !strchr("0123456789abcdef", name[i])) goto done;
    memcpy(path + sizeof path - 1 - size, name, size);
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:P(A;;GA;;;OW)", SDDL_REVISION_1,
            &owner.lpSecurityDescriptor, NULL)) goto done;
    tool_pipe = CreateNamedPipeA(path, PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
        PIPE_TYPE_BYTE | PIPE_REJECT_REMOTE_CLIENTS, 1, 65536, 65536, 0, &owner);
    LocalFree(owner.lpSecurityDescriptor);
    if (tool_pipe != INVALID_HANDLE_VALUE) {
        bytes = sizeof path - 1;
        memcpy(out, path, bytes);
    }
done:
    ReleaseSRWLockExclusive(&tool_lock);
    return bytes;
}

static int tool_connected(uint64_t epoch, DWORD *available) {
    if (!tool_process || tool_epoch != epoch) return 0;
    if (WaitForSingleObject(tool_process, 0) == WAIT_TIMEOUT &&
        PeekNamedPipe(tool_pipe, NULL, 0, NULL, available, NULL)) return 1;
    tool_close();
    return 0;
}

uint64_t occore_tool_attach(uint64_t pid) {
    AcquireSRWLockExclusive(&tool_lock);
    // The preload connects before Core announces its port. A first instance
    // is already listening at creation; never wait here for a late client.
    if (tool_pipe != INVALID_HANDLE_VALUE && !tool_process) {
        if (pid > 1 && GetNamedPipeClientProcessId(tool_pipe, &tool_pid) && tool_pid == pid)
            tool_process = OpenProcess(SYNCHRONIZE, FALSE, tool_pid);
        if (tool_process) tool_epoch++;
        else tool_close();
    }
    uint64_t epoch = pid == tool_pid && tool_connected(tool_epoch, NULL) ? tool_epoch : 0;
    ReleaseSRWLockExclusive(&tool_lock);
    return epoch;
}

void occore_tool_close(uint64_t epoch) {
    AcquireSRWLockExclusive(&tool_lock);
    if (!epoch || epoch == tool_epoch) tool_close();
    ReleaseSRWLockExclusive(&tool_lock);
}

uint64_t occore_tool_current(uint64_t epoch) {
    AcquireSRWLockExclusive(&tool_lock);
    DWORD available;
    int ok = tool_connected(epoch, &available) && !available;
    ReleaseSRWLockExclusive(&tool_lock);
    return ok;
}

// Keep the handle and caller's buffer alive until completion, including
// when cancellation races a successful read. Never retry a timed-out write.
static uint64_t tool_io(uint64_t epoch, char *out, const char *src, uint64_t size) {
    OVERLAPPED op = {0};
    HANDLE pipe = NULL;
    DWORD n = 0;
    uint64_t result = 0;
    AcquireSRWLockExclusive(&tool_lock);
    if (!tool_connected(epoch, NULL)) goto done;
    op.hEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    if (!op.hEvent || !DuplicateHandle(GetCurrentProcess(), tool_pipe, GetCurrentProcess(), &pipe,
            0, FALSE, DUPLICATE_SAME_ACCESS)) goto failed;
    BOOL ok = out ? ReadFile(pipe, out, (DWORD)size, &n, &op) : WriteFile(pipe, src, (DWORD)size, &n, &op);
    if (!ok) {
        if (GetLastError() != ERROR_IO_PENDING) goto failed;
        ReleaseSRWLockExclusive(&tool_lock);
        DWORD wait = WaitForSingleObject(op.hEvent, out ? 1000 : 3000);
        if (wait != WAIT_OBJECT_0) CancelIoEx(pipe, &op);
        ok = GetOverlappedResult(pipe, &op, &n, TRUE);
        DWORD error = ok ? 0 : GetLastError();
        AcquireSRWLockExclusive(&tool_lock);
        if (!tool_connected(epoch, NULL)) goto done;
        if (out && wait == WAIT_TIMEOUT && error == ERROR_OPERATION_ABORTED) { result = 1; goto done; }
        if (!ok || wait == WAIT_FAILED) goto failed;
    }
    if (!n) goto failed;
    result = 1 + n;
    goto done;
failed:
    tool_close();
done:
    if (pipe) CloseHandle(pipe);
    if (op.hEvent) CloseHandle(op.hEvent);
    ReleaseSRWLockExclusive(&tool_lock);
    return result;
}

uint64_t occore_tool_read(uint64_t epoch, char *out, uint64_t size) {
    return tool_io(epoch, out, NULL, size);
}

uint64_t occore_tool_write(uint64_t epoch, const char *src, uint64_t size) {
    return tool_io(epoch, NULL, src, size);
}
