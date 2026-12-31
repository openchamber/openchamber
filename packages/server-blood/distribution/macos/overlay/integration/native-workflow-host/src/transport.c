// Darwin half of the image boundary. Linux applies these limits from the
// launcher. Darwin offers no parent-death signal or no_new_privs, so the
// verified image confines itself before main. fd 3 is an optional socket.
// The guardian starts the pinned engine on its other end on first use and
// refuses the result unless that engine also exits cleanly.
#include <errno.h>
#include <fcntl.h>
#include <mach/mach.h>
#include <pthread.h>
#include <sandbox.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define OCWF_DATA 268435456ULL

static int channel = -1;
static atomic_int limited;
static struct timespec started;
// Only the test image reports it.
__attribute__((unused)) static int kernel_limit = -1;

static int within_budget(void) {
    task_vm_info_data_t info;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    return task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count) == KERN_SUCCESS &&
        info.phys_footprint <= OCWF_DATA;
}

static void *watch(void *arg) {
    int queue = (int)(intptr_t)arg;
    for (;;) {
        struct kevent event;
        const struct timespec tick = {0, atomic_load(&limited) ? 1000000 : 5000000};
        int n = kevent(queue, NULL, 0, &event, 1, &tick);
        if (n > 0 || (n < 0 && errno != EINTR)) _exit(77);
        if (atomic_load(&limited) && !within_budget()) _exit(76);
    }
}

__attribute__((constructor)) static void confine(void) {
    if (clock_gettime(CLOCK_MONOTONIC, &started)) _exit(70);
    struct kevent change;
    pthread_attr_t attr;
    pthread_t thread;
    pid_t parent = getppid();
    int queue = kqueue();
    EV_SET(&change, (uintptr_t)parent, EVFILT_PROC, EV_ADD, NOTE_EXIT, 0, NULL);
    if (parent <= 1 || queue < 0 || fcntl(queue, F_SETFD, FD_CLOEXEC) ||
        kevent(queue, &change, 1, NULL, 0, NULL) || getppid() != parent) _exit(70);
    if (pthread_attr_init(&attr) || pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED) ||
        pthread_create(&thread, &attr, watch, (void *)(intptr_t)queue)) _exit(70);
    pthread_attr_destroy(&attr);
    // Forbids files, network, fork and exec. Open descriptors keep working.
    // SDK 27 no longer declares Apple's named profiles, so spell the policy out.
    char *error = NULL;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    if (sandbox_init("(version 1)(deny default)", 0, &error)) _exit(71);
#pragma clang diagnostic pop
    // Success must mean enforcement. The root directory is always readable otherwise.
    if (open("/", O_RDONLY | O_CLOEXEC) >= 0 || errno != EPERM) _exit(72);
}

// xnu can compare RLIMIT_DATA with the whole address space, reservations
// included. A fresh process may already be past the budget: the kernel then
// refuses the value or every later mapping. 1 applied, 0 unusable, -1 error.
static int limit_data(void) {
    struct rlimit before, limit;
    if (getrlimit(RLIMIT_DATA, &before)) return -1;
    if (before.rlim_cur <= OCWF_DATA) return 1;
    limit = before;
    limit.rlim_cur = OCWF_DATA;
    if (setrlimit(RLIMIT_DATA, &limit)) return errno == EINVAL ? 0 : -1;
    void *page = mmap(NULL, 1048576, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    if (page != MAP_FAILED) return munmap(page, 1048576) ? -1 : 1;
    return setrlimit(RLIMIT_DATA, &before) ? -1 : 0;
}

int32_t ocwf_native_limit(void) {
    // Apply after routing. A native continuation never starts the JS engine.
    // The footprint watch is the budget on Darwin and must work before any
    // program does. The kernel limit comes on top where it is usable.
    if (!within_budget()) _exit(76);
    atomic_store(&limited, 1);
    kernel_limit = limit_data();
    if (kernel_limit < 0) _exit(79);
    return 0;
}

// The engine is a sibling. It never inherits the VM's limits.
int32_t ocwf_engine_limit(void) { return within_budget() ? 0 : -1; }
int64_t ocwf_cpu_time(void) { return (int64_t)clock() * 1000000 / CLOCKS_PER_SEC; }
int64_t ocwf_wall_time(void) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) _exit(70);
    return (now.tv_sec - started.tv_sec) * 1000000LL + (now.tv_nsec - started.tv_nsec) / 1000;
}
int64_t ocwf_last(void) { return 14600000; }

// The sandbox denies fork. Replay and its nested search have immutable Blood
// inputs. Isolate their only mutable host state and publish a complete answer
// only before the branch deadline. The guardian still bounds the whole frame.
struct scope { int32_t former, met; int64_t deadline; };
static struct scope active, saved[2];
static int depth;
static char *answer;
static uint64_t length;

int32_t ocwf_former(void) { active.met = 1; return active.former; }
void ocwf_select_former(int32_t value) { active.former = value; }
int32_t ocwf_met_special(void) { int seen = active.met; active.met = 0; return seen; }
int32_t ocwf_close(void);
int64_t ocwf_branch(int64_t wall) {
    if (depth >= 2 || answer || ocwf_close() || ocwf_wall_time() >= wall) return -1;
    saved[depth++] = active;
    active.deadline = wall;
    return 0;
}
int64_t ocwf_leave(const char *data, uint64_t size) {
    if (!depth || answer) _exit(70);
    int64_t deadline = active.deadline;
    active = saved[--depth];
    if (!size || size > 33554432 || ocwf_wall_time() >= deadline) return -1;
    answer = malloc(size);
    if (!answer) return -1;
    memcpy(answer, data, size);
    length = size;
    return (int64_t)size;
}
int32_t ocwf_result(char *out, uint64_t size) {
    if (!answer || size != length) return -1;
    memcpy(out, answer, size);
    free(answer);
    answer = NULL;
    return 0;
}

int32_t ocwf_available(void) {
    struct stat st;
    return !fstat(3, &st) && S_ISSOCK(st.st_mode);
}

static void transfer(void *data, size_t size, int sending) {
    unsigned char *p = data;
    while (size) {
        // The guardian sets SO_NOSIGPIPE on both ends.
        ssize_t n = sending ? write(channel, p, size) : read(channel, p, size);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) _exit(73);
        p += n;
        size -= (size_t)n;
    }
}

uint64_t ocwf_next(const char *input, uint64_t len, char *out, uint64_t cap) {
    if (!len || len > 33554432 || cap != 33554432) _exit(74);
    if (channel < 0) {
        if (!ocwf_available()) _exit(70);
        // The guardian sends only the socket of a fresh verified engine.
        char byte = 'E';
        struct iovec io = {&byte, 1};
        union { struct cmsghdr align; char bytes[CMSG_SPACE(sizeof(int))]; } control;
        struct msghdr msg = {.msg_iov=&io, .msg_iovlen=1, .msg_control=control.bytes, .msg_controllen=sizeof control.bytes};
        if (write(3, &byte, 1) != 1 || recvmsg(3, &msg, 0) != 1 || byte != 'E' || (msg.msg_flags & MSG_CTRUNC)) _exit(70);
        struct cmsghdr *c = CMSG_FIRSTHDR(&msg);
        if (!c || c->cmsg_level != SOL_SOCKET || c->cmsg_type != SCM_RIGHTS || c->cmsg_len != CMSG_LEN(sizeof(int))) _exit(70);
        memcpy(&channel, CMSG_DATA(c), sizeof channel);
    }
    uint32_t size = (uint32_t)len;
    transfer(&size, sizeof size, 1);
    transfer((void *)input, size, 1);
    transfer(&size, sizeof size, 0);
    if (!size || size > cap) _exit(75);
    transfer(out, size, 0);
    return size;
}

int32_t ocwf_close(void) {
    if (channel >= 0 && close(channel)) return -1;
    channel = -1;
    return 0;
}
