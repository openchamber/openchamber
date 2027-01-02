#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

int occli_write(unsigned long long pipe, const unsigned char *bytes, unsigned long long size) {
    while (size) {
        DWORD sent = 0;
        if (!WriteFile((HANDLE)(uintptr_t)pipe, bytes, size > 65536 ? 65536 : (DWORD)size, &sent, NULL) || !sent) return 0;
        bytes += sent;
        size -= sent;
    }
    return 1;
}

// 1 when a read returns at once. The console also signals mouse moves, resizing and released keys,
// and a read would wait on those.
int occli_wait_key(unsigned timeout) {
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
    ULONGLONG until = GetTickCount64() + timeout;
    for (;;) {
        ULONGLONG now = GetTickCount64();
        DWORD left = timeout == INFINITE ? INFINITE : now < until ? (DWORD)(until - now) : 0;
        DWORD ready = WaitForSingleObject(input, left);
        if (ready != WAIT_OBJECT_0) return ready == WAIT_TIMEOUT ? 0 : 1;
        INPUT_RECORD event;
        DWORD count = 0;
        if (!PeekConsoleInputW(input, &event, 1, &count)) return 1;
        if (!count) continue;
        if (event.EventType == KEY_EVENT && event.Event.KeyEvent.uChar.UnicodeChar &&
            (event.Event.KeyEvent.bKeyDown || event.Event.KeyEvent.wVirtualKeyCode == VK_MENU)) return 1;
        if (!ReadConsoleInputW(input, &event, 1, &count)) return 1;
    }
}

// Turns the console to single keys and returns the mode to put back. -1 when input is not a console.
long long occli_raw(long long mode) {
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
    DWORD before;
    if (mode >= 0) return SetConsoleMode(input, (DWORD)mode);
    if (!GetConsoleMode(input, &before)) return -1;
    DWORD raw = before & ~(ENABLE_PROCESSED_INPUT | ENABLE_LINE_INPUT | ENABLE_ECHO_INPUT);
    return SetConsoleMode(input, raw | ENABLE_VIRTUAL_TERMINAL_INPUT) ? before : -1;
}

unsigned occli_columns(void) {
    HANDLE output = GetStdHandle(STD_OUTPUT_HANDLE);
    CONSOLE_SCREEN_BUFFER_INFO info;
    DWORD mode;
    // Older consoles print escape sequences as text until asked.
    if (GetConsoleMode(output, &mode)) SetConsoleMode(output, mode | ENABLE_PROCESSED_OUTPUT | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
    return GetConsoleScreenBufferInfo(output, &info) ? info.srWindow.Right - info.srWindow.Left + 1 : 80;
}

// The IPv4 address this computer reaches the internet from, highest byte first. Nothing is sent. 0 without one.
unsigned occli_route_address(void) {
    WSADATA data;
    if (WSAStartup(MAKEWORD(2, 2), &data)) return 0;
    struct sockaddr_in address = { .sin_family = AF_INET, .sin_port = htons(80) };
    address.sin_addr.s_addr = htonl(0x08080808);
    int size = sizeof address;
    unsigned found = 0;
    SOCKET s = socket(AF_INET, SOCK_DGRAM, 0);
    if (s != INVALID_SOCKET) {
        if (!connect(s, (struct sockaddr *)&address, sizeof address) && !getsockname(s, (struct sockaddr *)&address, &size))
            found = ntohl(address.sin_addr.s_addr);
        closesocket(s);
    }
    WSACleanup();
    return found;
}
