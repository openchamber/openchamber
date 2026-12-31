#include "win_child.h"
#include <sddl.h>

// Blood serializes the two slots. Probes must never replace a running child.
struct child {
    win_child run;
    HANDLE out, reader, pipe, event;
    OVERLAPPED wait;
    char *secret;
    uint64_t size;
    int draining, sent;
    volatile LONG done;
    char tmp[1024];
};
static struct child children[2];

static DWORD WINAPI drain(void *arg) {
    struct child *c = arg;
    char buf[8192];
    while (!InterlockedCompareExchange(&c->done, 0, 0)) {
        int64_t n = win_child_read(c->out, buf, sizeof buf);
        if (n < 0) break;
        if (!n) Sleep(20);
    }
    return 0;
}

static void forget(struct child *c) {
    if (c->pipe) {
        DWORD n;
        if (CancelIoEx(c->pipe, &c->wait) || GetLastError() != ERROR_NOT_FOUND)
            GetOverlappedResult(c->pipe, &c->wait, &n, TRUE);
        CloseHandle(c->pipe);
    }
    if (c->event) CloseHandle(c->event);
    if (c->secret) SecureZeroMemory(c->secret, c->size);
    free(c->secret);
    c->pipe = c->event = NULL;
    c->secret = NULL;
}

// The kernel names the process that opened the pipe. Only a member of this
// child's job gets the token. Closing after the write leaves the bytes to it.
static void deliver(struct child *c) {
    if (!c->pipe || WaitForSingleObject(c->event, 0) != WAIT_OBJECT_0) return;
    DWORD n = 0;
    if (!GetOverlappedResult(c->pipe, &c->wait, &n, FALSE) || c->sent) { forget(c); return; }
    ULONG pid = 0;
    BOOL member = FALSE;
    HANDLE peer = GetNamedPipeClientProcessId(c->pipe, &pid) ? OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid) : NULL;
    if (peer && !IsProcessInJob(peer, c->run.job, &member)) member = FALSE;
    if (peer) CloseHandle(peer);
    if (!member) { forget(c); return; }
    c->sent = 1;
    ResetEvent(c->event);
    if (WriteFile(c->pipe, c->secret, (DWORD)c->size, NULL, &c->wait) || GetLastError() != ERROR_IO_PENDING) forget(c);
}

// Windows has no path for an inherited handle. A single-use pipe with a
// random name stands in for /proc/self/fd/3.
static int offer(struct child *c, const char *token, uint64_t size, char *path, size_t cap) {
    unsigned id[4];
    for (int i = 0; i < 4; i++) if (rand_s(&id[i])) return 0;
    snprintf(path, cap, "\\\\.\\pipe\\LOCAL\\oc-tunnel-%08x%08x%08x%08x", id[0], id[1], id[2], id[3]);
    wchar_t *name = win_child_wide(path);
    SECURITY_ATTRIBUTES owner = {sizeof owner, NULL, FALSE};
    if (!name || !ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:P(A;;GA;;;OW)", SDDL_REVISION_1,
            &owner.lpSecurityDescriptor, NULL)) { free(name); return 0; }
    HANDLE pipe = CreateNamedPipeW(name, PIPE_ACCESS_OUTBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
        PIPE_TYPE_BYTE | PIPE_REJECT_REMOTE_CLIENTS, 1, (DWORD)size, 0, 0, &owner);
    LocalFree(owner.lpSecurityDescriptor);
    free(name);
    if (pipe == INVALID_HANDLE_VALUE) return 0;
    c->event = CreateEventW(NULL, TRUE, FALSE, NULL);
    c->secret = malloc(size);
    if (!c->event || !c->secret) { CloseHandle(pipe); forget(c); return 0; }
    memcpy(c->secret, token, size);
    c->size = size;
    c->wait = (OVERLAPPED){0};
    c->wait.hEvent = c->event;
    if (ConnectNamedPipe(pipe, &c->wait) || GetLastError() != ERROR_IO_PENDING) { CloseHandle(pipe); forget(c); return 0; }
    c->pipe = pipe;
    return 1;
}

static void clear(struct child *c) {
    if (c->draining) {
        InterlockedExchange(&c->done, 1);
        WaitForSingleObject(c->reader, INFINITE);
        CloseHandle(c->reader);
    }
    forget(c);
    if (c->out) CloseHandle(c->out);
    if (c->tmp[0]) unlinkat(AT_FDCWD, c->tmp, AT_REMOVEDIR);
    *c = (struct child){0};
}

// There is no signal a windowless program could handle first.
void octunnel_stop(int slot) {
    struct child *c = &children[slot];
    if (!c->run.job) return;
    win_child_end(&c->run);
    clear(c);
}

// A read on the reactor never reaps a worker's job.
int octunnel_running(void) {
    HANDLE process = children[1].run.process;
    return process && WaitForSingleObject(process, 0) == WAIT_TIMEOUT;
}

// 1 running, 0 clean exit, -1 absent or failed.
int octunnel_state(int slot) {
    struct child *c = &children[slot];
    DWORD code = 255;
    if (!c->run.job) return -1;
    deliver(c);
    if (!win_child_exit(&c->run, &code)) return 1;
    octunnel_stop(slot);
    return code ? -1 : 0;
}

int octunnel_drain(void) {
    struct child *c = &children[1];
    if (!c->run.job || c->draining || !(c->reader = CreateThread(NULL, 0, drain, c, 0, NULL))) return 0;
    c->draining = 1;
    return 1;
}

uint64_t octunnel_read(int slot, char *out, uint64_t cap) {
    struct child *c = &children[slot];
    if (!c->run.job || c->draining) return 0;
    for (int i = 0; i < 5; i++) {
        deliver(c);
        int64_t n = win_child_read(c->out, out, cap);
        if (n) return n > 0 ? (uint64_t)n : 0;
        Sleep(10);
    }
    return 0;
}

static int executable(const char *name, const char *paths, char *path) {
    while (*paths) {
        size_t n = strcspn(paths, ";");
        const char *dir = paths;
        paths += n + (paths[n] == ';');
        if (n > 1 && dir[0] == '"' && dir[n-1] == '"') { dir++; n -= 2; }
        while (n > 3 && (dir[n-1] == '\\' || dir[n-1] == '/')) n--;
        if (n < 3 || n >= PATH_MAX || dir[1] != ':' || (dir[2] != '\\' && dir[2] != '/') || memchr(dir, '"', n) ||
            snprintf(path, PATH_MAX, "%.*s\\%s.exe", (int)n, dir, name) >= PATH_MAX) continue;
        wchar_t *wide = win_child_native(path);
        DWORD kind = wide ? GetFileAttributesW(wide) : INVALID_FILE_ATTRIBUTES;
        free(wide);
        if (kind != INVALID_FILE_ATTRIBUTES && !(kind & FILE_ATTRIBUTE_DIRECTORY)) return 1;
    }
    return 0;
}

int octunnel_ngrok_env(void) {
    static char v[65536];
    int found = win_child_env(L"NGROK_AUTHTOKEN", v, sizeof v) && v[strspn(v, " \r\n\t")];
    SecureZeroMemory(v, sizeof v);
    return found;
}

int octunnel_begin(int slot, const char *args, uint64_t len, const char *token, uint64_t size, int temporary) {
    static const wchar_t *const inherited[] = {L"USERPROFILE", L"APPDATA", L"LOCALAPPDATA", L"TEMP", L"TMP", L"ProgramData"};
    struct child *c = &children[slot];
    if (c->run.job || !len || len >= 8192 || size > 65536) return 0;
    char storage[8192], *argv[10] = {0}, path[PATH_MAX], pipe[96];
    memcpy(storage, args, len);
    storage[len] = 0;
    size_t count = 0;
    for (size_t i = 0; i < len; i += strlen(storage+i) + 1) {
        if (count >= 9) return 0;
        argv[count++] = storage+i;
    }
    if (strcmp(argv[0],"cloudflared") && strcmp(argv[0],"tailscale") && strcmp(argv[0],"ngrok")) return 0;
    enum { SLOT = 98304 + 32 };
    char *text = calloc(10, SLOT), *env[11] = {0};
    int ok = 0, e = 0;
    HANDLE write = NULL;
    if (!text) return 0;
    strcpy(text, "PATH=");
    if (!win_child_env(L"PATH", text + 5, SLOT - 5) || !executable(argv[0], text + 5, path)) goto done;
    env[e++] = text;
    env[e++] = "LANG=C";
    if (temporary && !win_child_folder(c->tmp, sizeof c->tmp, "oc-tunnel")) goto done;
    for (int i = 0; i < 6; i++) {
        char *item = text + e * SLOT;
        int n = snprintf(item, SLOT, "%ls=", inherited[i]);
        if (temporary && i < 5) snprintf(item + n, SLOT - n, "%s", c->tmp);
        else if (!win_child_env(inherited[i], item + n, SLOT - n)) {
            if (!i) goto done;
            continue;
        }
        env[e++] = item;
    }
    if (!strcmp(argv[0],"ngrok") && octunnel_ngrok_env()) {
        char *item = text + e * SLOT;
        strcpy(item, "NGROK_AUTHTOKEN=");
        if (!win_child_env(L"NGROK_AUTHTOKEN", item + 16, SLOT - 16)) goto done;
        env[e++] = item;
    }
    if (size) {
        int last = (int)count - 1;
        if (strcmp(argv[last], "/proc/self/fd/3") || !offer(c, token, size, pipe, sizeof pipe)) goto done;
        argv[last] = pipe;
    }
    char system[MAX_PATH * 3];
    if (!win_child_system(system, sizeof system) || !CreatePipe(&c->out, &write, NULL, 65536)) goto done;
    HANDLE standard[3] = {NULL, write, write};
    ok = win_child_start(&c->run, path, argv, env, system, standard, 0, 0);
done:
    if (write) CloseHandle(write);
    SecureZeroMemory(text, 10 * (size_t)SLOT);
    free(text);
    if (!ok) clear(c);
    return ok;
}
