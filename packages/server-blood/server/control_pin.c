#define _GNU_SOURCE
#include <stdint.h>
#include <stdatomic.h>

// One request/reply at a time on the embedded host's inherited fd.
// Never reuse a desynchronised stream after an incomplete exchange.
static atomic_int embedded_state;
int32_t oclaunch_embedded_claim(void) {
    int expected = 0;
    return atomic_compare_exchange_strong(&embedded_state, &expected, 1) ? 1 : (expected == 1 ? 0 : -1);
}
void oclaunch_embedded_release(int32_t complete) {
    atomic_store(&embedded_state, complete ? 0 : -1);
}
#ifndef _WIN32
#include <unistd.h>
#endif
#include <string.h>
#include <sys/stat.h>
#include <stdio.h>
#include <errno.h>
#include <limits.h>
#ifdef _WIN32
#include <windows.h>
#include <tlhelp32.h>
#include <stdlib.h>
#include <io.h>

// libuv passes the client end of a synchronous duplex named pipe in the
// inherited CRT descriptor table. It is not a Winsock socket or HANDLE 3.
static HANDLE desktop_pipe = INVALID_HANDLE_VALUE;
static HANDLE embedded_output = INVALID_HANDLE_VALUE;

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
    desktop_pipe = in;
    embedded_output = out;
    return 1;
}

int32_t oclaunch_desktop_open(void) {
    if (!GetEnvironmentVariableW(L"OPENCHAMBER_LOCAL_DESKTOP_CHANNEL", NULL, 0) &&
        GetEnvironmentVariableW(L"OPENCHAMBER_EMBEDDED_LAUNCHER", NULL, 0)) return embedded_pipes();
    STARTUPINFOW startup = {.cb = sizeof startup};
    GetStartupInfoW(&startup);
    // _get_osfhandle invokes the CRT invalid parameter handler on missing fds.
    int count;
    if (!startup.lpReserved2 || startup.cbReserved2 < sizeof count) return 0;
    memcpy(&count, startup.lpReserved2, sizeof count);
    if (count < 4 || (size_t)count > (startup.cbReserved2 - sizeof count) / (1 + sizeof(intptr_t)) ||
        !(startup.lpReserved2[sizeof count + 3] & 1)) return 0;
    HANDLE pipe = (HANDLE)_get_osfhandle(3);
    DWORD flags, mode = PIPE_READMODE_BYTE | PIPE_NOWAIT;
    ULONG pid;
    if (pipe == INVALID_HANDLE_VALUE || GetFileType(pipe) != FILE_TYPE_PIPE ||
        !SetHandleInformation(pipe, HANDLE_FLAG_INHERIT, 0) ||
        !GetNamedPipeInfo(pipe, &flags, NULL, NULL, NULL) ||
        (flags & (PIPE_SERVER_END | PIPE_TYPE_MESSAGE)) ||
        !GetNamedPipeServerProcessId(pipe, &pid) || !desktop_parent(pid) ||
        !SetNamedPipeHandleState(pipe, &mode, NULL, NULL)) return 0;
    desktop_pipe = pipe;
    return 1;
}

int64_t oclaunch_desktop_recv(void *buf, uint64_t len) {
    DWORD n;
    if (len > MAXDWORD) return -1;
    if (embedded_output != INVALID_HANDLE_VALUE) {
        DWORD ready;
        if (!PeekNamedPipe(desktop_pipe, NULL, 0, NULL, &ready, NULL)) return -1;
        if (!ready) return 0;
        if (len > ready) len = ready;
    }
    if (ReadFile(desktop_pipe, buf, (DWORD)len, &n, NULL)) return n ? (int64_t)n : -1;
    return GetLastError() == ERROR_NO_DATA ? 0 : -1;
}

int64_t oclaunch_desktop_send(const void *buf, uint64_t len) {
    DWORD n;
    HANDLE out = embedded_output == INVALID_HANDLE_VALUE ? desktop_pipe : embedded_output;
    if (len > MAXDWORD || !WriteFile(out, buf, (DWORD)len, &n, NULL)) return -1;
    return n;
}
#else
#include <fcntl.h>
#include <sys/socket.h>
#ifdef __APPLE__
#include <sys/un.h>
#endif

// Only the desktop service owns the other end. Claim its socket before
// spawning any children. The reactor uses nonblocking reads on this fd.
int32_t oclaunch_desktop_open(void) {
    const int fd = 3;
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

static int64_t desktop_progress(ssize_t n) {
    if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return 0;
    return n <= 0 ? -1 : n;
}
int64_t oclaunch_desktop_recv(void *buf, uint64_t len) {
    return desktop_progress(recv(3, buf, len, 0));
}
int64_t oclaunch_desktop_send(const void *buf, uint64_t len) {
#ifdef __APPLE__
    return desktop_progress(send(3, buf, len, 0)); // SO_NOSIGPIPE above
#else
    return desktop_progress(send(3, buf, len, MSG_NOSIGNAL));
#endif
}
#endif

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
        } else if (!S_ISREG(st.st_mode) || st.st_uid!=geteuid() || st.st_nlink!=1 || (st.st_mode&077)) return 0;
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
