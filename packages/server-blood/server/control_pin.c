#define _GNU_SOURCE
#include <stdint.h>
#include <stdatomic.h>

#ifndef _WIN32
#include <unistd.h>
#endif
#include <string.h>
#include <sys/stat.h>
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <limits.h>
#ifdef _WIN32
#include <windows.h>
#include <tlhelp32.h>
#include <stdlib.h>
#include <io.h>

// libuv passes the client end of a synchronous duplex named pipe in the
// inherited CRT descriptor table. It is not a Winsock socket or HANDLE 3.
typedef struct { HANDLE in, out; } channel;
static channel desktop = {INVALID_HANDLE_VALUE, INVALID_HANDLE_VALUE};
static channel calls = {INVALID_HANDLE_VALUE, INVALID_HANDLE_VALUE};

static int desktop_user(HANDLE process, TOKEN_USER *user, DWORD size) {
    HANDLE token;
    DWORD used;
    if (!OpenProcessToken(process, TOKEN_QUERY, &token)) return 0;
    int ok = GetTokenInformation(token, TokenUser, user, size, &used);
    CloseHandle(token);
    return ok;
}

static int desktop_parent(ULONG pid) {
    HANDLE parent = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, pid);
    if (!parent) return 0;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    PROCESSENTRY32W entry = {.dwSize = sizeof entry};
    int found = 0;
    if (snapshot != INVALID_HANDLE_VALUE) {
        for (BOOL more = Process32FirstW(snapshot, &entry); more; more = Process32NextW(snapshot, &entry)) {
            if (entry.th32ProcessID != GetCurrentProcessId()) continue;
            found = entry.th32ParentProcessID == pid;
            break;
        }
        CloseHandle(snapshot);
    }
    // Pin the live process and exclude a reused parent PID.
    FILETIME before, after, end, kernel, user;
    struct { TOKEN_USER info; BYTE sid[SECURITY_MAX_SID_SIZE]; } self, peer;
    int ok = found &&
        GetProcessTimes(parent, &before, &end, &kernel, &user) &&
        GetProcessTimes(GetCurrentProcess(), &after, &end, &kernel, &user) &&
        CompareFileTime(&before, &after) <= 0 &&
        desktop_user(parent, &peer.info, sizeof peer) &&
        desktop_user(GetCurrentProcess(), &self.info, sizeof self) &&
        EqualSid(peer.info.User.Sid, self.info.User.Sid) &&
        WaitForSingleObject(parent, 0) == WAIT_TIMEOUT;
    CloseHandle(parent);
    return ok;
}

// The verified Windows launcher passes the npm host's two standard pipes
// through to Blood. Only the HTTP stream uses the AF_UNIX listener.
static int embedded_pipes(void) {
    char text[16], *end;
    DWORD size = GetEnvironmentVariableA("OPENCHAMBER_EMBEDDED_LAUNCHER", text, sizeof text);
    if (!size || size >= sizeof text) return 0;
    unsigned long pid = strtoul(text, &end, 10);
    if (*end || !pid || !desktop_parent(pid)) return 0;
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE), out = GetStdHandle(STD_OUTPUT_HANDLE);
    ULONG reader, writer;
    if (!GetNamedPipeServerProcessId(in, &reader) || !GetNamedPipeServerProcessId(out, &writer) ||
        reader != writer || !SetHandleInformation(in, HANDLE_FLAG_INHERIT, 0) ||
        !SetHandleInformation(out, HANDLE_FLAG_INHERIT, 0)) return 0;
    calls = (channel){in, out};
    return 1;
}

static int channel_open(channel *to, int fd) {
    STARTUPINFOW startup = {.cb = sizeof startup};
    GetStartupInfoW(&startup);
    // _get_osfhandle invokes the CRT invalid parameter handler on missing fds.
    int count;
    if (!startup.lpReserved2 || startup.cbReserved2 < sizeof count) return 0;
    memcpy(&count, startup.lpReserved2, sizeof count);
    if (count <= fd || (size_t)count > (startup.cbReserved2 - sizeof count) / (1 + sizeof(intptr_t)) ||
        !(startup.lpReserved2[sizeof count + fd] & 1)) return 0;
    HANDLE pipe = (HANDLE)_get_osfhandle(fd);
    DWORD flags, mode = PIPE_READMODE_BYTE | PIPE_NOWAIT;
    ULONG pid;
    if (pipe == INVALID_HANDLE_VALUE || GetFileType(pipe) != FILE_TYPE_PIPE ||
        !SetHandleInformation(pipe, HANDLE_FLAG_INHERIT, 0) ||
        !GetNamedPipeInfo(pipe, &flags, NULL, NULL, NULL) ||
        (flags & (PIPE_SERVER_END | PIPE_TYPE_MESSAGE)) ||
        !GetNamedPipeServerProcessId(pipe, &pid) || !desktop_parent(pid) ||
        !SetNamedPipeHandleState(pipe, &mode, NULL, NULL)) return 0;
    *to = (channel){pipe, pipe};
    return 1;
}

static int calls_open(int window) {
    if (!window && GetEnvironmentVariableW(L"OPENCHAMBER_EMBEDDED_LAUNCHER", NULL, 0)) return embedded_pipes();
    return channel_open(&calls, window ? 4 : 3);
}

static int64_t channel_recv(channel *from, void *buf, uint64_t len) {
    DWORD n;
    if (len > MAXDWORD) return -1;
    if (from->in != from->out) {
        DWORD ready;
        if (!PeekNamedPipe(from->in, NULL, 0, NULL, &ready, NULL)) return -1;
        if (!ready) return 0;
        if (len > ready) len = ready;
    }
    if (ReadFile(from->in, buf, (DWORD)len, &n, NULL)) return n ? (int64_t)n : -1;
    return GetLastError() == ERROR_NO_DATA ? 0 : -1;
}

static int64_t channel_send(channel *to, const void *buf, uint64_t len) {
    DWORD n;
    if (len > MAXDWORD || !WriteFile(to->out, buf, (DWORD)len, &n, NULL)) return -1;
    return n;
}

static void channel_wait(void) { Sleep(1); }
#else
#include <fcntl.h>
#include <sys/socket.h>
#ifdef __APPLE__
#include <sys/un.h>
#endif

// Only the desktop service owns the other end. Claim its socket before
// spawning any children. The reactor uses nonblocking reads on this fd.
typedef int channel;
static channel desktop = -1, calls = -1;

static int channel_open(channel *to, int fd) {
    *to = fd;
#ifdef __linux__
    struct ucred peer;
    socklen_t len = sizeof peer;
    int domain, type;
    socklen_t size = sizeof(int);
    int flags = fcntl(fd, F_GETFL);
    return flags >= 0 &&
        !getsockopt(fd, SOL_SOCKET, SO_DOMAIN, &domain, &size) && domain == AF_UNIX &&
        !getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &size) && type == SOCK_STREAM &&
        !getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &len) && len == sizeof peer &&
        peer.uid == geteuid() && peer.pid == getppid() &&
        !fcntl(fd, F_SETFD, FD_CLOEXEC) && !fcntl(fd, F_SETFL, flags | O_NONBLOCK);
#elif defined(__APPLE__)
    struct sockaddr_un addr;
    pid_t pid;
    uid_t uid;
    gid_t gid;
    int type, on = 1, flags = fcntl(fd, F_GETFL);
    socklen_t address = sizeof addr, size = sizeof type, len = sizeof pid;
    return flags >= 0 &&
        !getpeername(fd, (struct sockaddr *)&addr, &address) && addr.sun_family == AF_UNIX &&
        !getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &size) && type == SOCK_STREAM &&
        !getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &len) && len == sizeof pid &&
        !getpeereid(fd, &uid, &gid) && uid == geteuid() && pid == getppid() &&
        !setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on) &&
        !fcntl(fd, F_SETFD, FD_CLOEXEC) && !fcntl(fd, F_SETFL, flags | O_NONBLOCK);
#else
    return 0;
#endif
}

static int calls_open(int window) { return channel_open(&calls, window ? 4 : 3); }

static int64_t channel_progress(ssize_t n) {
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return 0;
    return n <= 0 ? -1 : n;
}
static int64_t channel_recv(channel *from, void *buf, uint64_t len) {
    return channel_progress(recv(*from, buf, len, 0));
}
static int64_t channel_send(channel *to, const void *buf, uint64_t len) {
#ifdef __APPLE__
    return channel_progress(send(*to, buf, len, 0)); // SO_NOSIGPIPE above
#else
    return channel_progress(send(*to, buf, len, MSG_NOSIGNAL));
#endif
}

static void channel_wait(void) { usleep(1000); }
#endif

// The descriptor that reports bytes from the window. A pipe of Windows has none to wait for.
#ifdef _WIN32
int32_t oclaunch_desktop_watch(void) { return -1; }
#else
int32_t oclaunch_desktop_watch(void) { return desktop; }
#endif
int32_t oclaunch_desktop_open(void) { return channel_open(&desktop, 3); }
int64_t oclaunch_desktop_recv(void *buf, uint64_t len) { return channel_recv(&desktop, buf, len); }
int64_t oclaunch_desktop_send(const void *buf, uint64_t len) { return channel_send(&desktop, buf, len); }

// Calls from workers to the program that owns this server. Each line carries
// the call's number, so a slow update check never holds up an SSH port, and
// the answer to an abandoned call is dropped.
enum { CALL_SLOTS = 32, CALL_ANSWER = 262144 };
static struct { uint64_t id; char *text; uint64_t len; } call_slots[CALL_SLOTS];
static atomic_flag call_lock = ATOMIC_FLAG_INIT;
static int call_open;
static uint64_t call_last;
static char call_line[CALL_ANSWER + 32];
static uint64_t call_used;

static void call_enter(void) { while (atomic_flag_test_and_set(&call_lock)) channel_wait(); }
static void call_leave(void) { atomic_flag_clear(&call_lock); }

static int call_slot(uint64_t id) {
    for (int i = 0; i < CALL_SLOTS; i++) if (call_slots[i].id == id) return i;
    return -1;
}

static void call_free(int slot) {
    free(call_slots[slot].text);
    call_slots[slot].text = NULL;
    call_slots[slot].id = 0;
}

static void call_deliver(const char *text, uint64_t len) {
    uint64_t id = 0, at = 0;
    while (at < len && at < 19 && text[at] >= '0' && text[at] <= '9') id = id * 10 + (uint64_t)(text[at++] - '0');
    if (!id || at == len || text[at] != ' ') { call_open = 0; return; }
    int slot = call_slot(id);
    if (slot < 0 || call_slots[slot].text) return;
    len -= ++at;
    char *copy = malloc(len + 1);
    if (!copy) return;
    memcpy(copy, text + at, len);
    call_slots[slot].text = copy;
    call_slots[slot].len = len;
}

static void call_pump(void) {
    while (call_open) {
        int64_t n = channel_recv(&calls, call_line + call_used, sizeof call_line - call_used);
        if (n < 0) call_open = 0;
        if (n <= 0) return;
        call_used += (uint64_t)n;
        char *end;
        while (call_open && (end = memchr(call_line, '\n', call_used))) {
            uint64_t len = (uint64_t)(end - call_line);
            call_deliver(call_line, len);
            call_used -= len + 1;
            memmove(call_line, end + 1, call_used);
        }
        if (call_used == sizeof call_line) call_open = 0;
    }
}

int32_t oclaunch_calls_open(int32_t window) { return call_open = calls_open(window); }

// The number of the call, 0 when all slots are taken, -1 when the owner is gone.
int64_t oclaunch_call(const void *buf, uint64_t len) {
    char line[4096];
    if (len > sizeof line - 32) return -1;
    call_enter();
    int slot = call_slot(0);
    int64_t id = !call_open ? -1 : slot < 0 ? 0 : (int64_t)++call_last;
    if (id > 0) {
        uint64_t size = (uint64_t)snprintf(line, 32, "%lld ", (long long)id), sent = 0;
        memcpy(line + size, buf, len);
        size += len;
        line[size++] = '\n';
        for (int tries = 0; sent < size && tries < 1000; ) {
            int64_t n = channel_send(&calls, line + sent, size - sent);
            if (n < 0) break;
            sent += (uint64_t)n;
            if (!n) { tries++; channel_wait(); }
        }
        // A half-written line would corrupt the next call.
        if (sent < size) { call_open = 0; id = -1; }
        else call_slots[slot].id = (uint64_t)id;
    }
    call_leave();
    return id;
}

// The length of the answer, 0 while there is none, -1 when none will come.
int64_t oclaunch_call_answer(uint64_t id, void *buf, uint64_t len) {
    call_enter();
    call_pump();
    int slot = call_slot(id);
    int64_t n = slot < 0 ? -1 : 0;
    if (slot >= 0 && call_slots[slot].text) {
        n = call_slots[slot].len && call_slots[slot].len <= len ? (int64_t)call_slots[slot].len : -1;
        if (n > 0) memcpy(buf, call_slots[slot].text, (size_t)n);
    } else if (!call_open) n = -1;
    if (n && slot >= 0) call_free(slot);
    call_leave();
    return n;
}

void oclaunch_call_drop(uint64_t id) {
    call_enter();
    int slot = call_slot(id);
    if (slot >= 0) call_free(slot);
    call_leave();
}

#ifdef __APPLE__
#define st_ctim st_ctimespec
#endif

// Do not open and close a second SQLite fd: that could release process locks.
uint64_t oclaunch_store(const char *profile,uint64_t len,char *out,uint64_t cap) {
#if defined(__linux__) || defined(__APPLE__)
    char path[PATH_MAX];
    const char *names[]={"openchamber.sqlite","openchamber.sqlite-wal","dispatch-results.blood.json"};
    if (!len || len>=PATH_MAX || *profile!='/' || memchr(profile,0,len)) return 0;
    uint64_t used=0;
    for (unsigned i=0;i<3;i++) {
        int n=snprintf(path,sizeof path,"%.*s/%s",(int)len,profile,names[i]);
        if (n<0 || (size_t)n>=sizeof path) return 0;
        struct stat st;
        if (lstat(path,&st)) {
            if (errno!=ENOENT) return 0;
            memset(&st,0,sizeof st);
        } else if (!S_ISREG(st.st_mode) || (geteuid() && st.st_uid!=geteuid()) || st.st_nlink!=1) return 0;
        // A read-only connection can create an empty WAL beside a clean DB.
        if (i==1 && !st.st_size) memset(&st,0,sizeof st);
        n=snprintf(out+used,cap-used,"%llu:%llu:%lld:%lld:%ld;",(unsigned long long)st.st_dev,
            (unsigned long long)st.st_ino,(long long)st.st_size,(long long)st.st_ctim.tv_sec,st.st_ctim.tv_nsec);
        if(n<0 || (uint64_t)n>=cap-used) return 0;
        used+=(uint64_t)n;
    }
    return used;
#else
    (void)profile; (void)len; (void)out; (void)cap;
    return 0;
#endif
}
