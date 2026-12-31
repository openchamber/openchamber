#pragma once
// Force-include only when compiling ocruntimebinding/registry.c for Darwin.
// The registry stays as it is: its pidfd argument is an exit watch here, and
// the zero signal that proves a live pidfd becomes a check of that watch.
#include "process.h"
#include <poll.h>
#include <sys/socket.h>
#include <sys/syscall.h>

static inline int oc_watch_live(int fd) {
    struct pollfd watch={fd,POLLIN,0};
    return poll(&watch,1,0)?-1:0;
}
#define SYS_pidfd_send_signal 0
#define syscall(call,fd,...) oc_watch_live(fd)
#ifndef POLLRDHUP
#define POLLRDHUP 0
#endif
#ifndef MSG_NOSIGNAL
// The helper inherits the supervisor's ignored SIGPIPE and never runs exec.
#define MSG_NOSIGNAL 0
#endif
