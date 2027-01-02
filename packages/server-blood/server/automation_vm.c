#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <openssl/sha.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <linux-floor.h>
#if __has_include(<automation_digest.h>)
#include <automation_digest.h>
#else
static const unsigned char automation_digest[32] = {0};
#endif
#ifndef OCWF_HAS_ENGINE
static const unsigned char engine_digest[32] = {0};
#endif

// Pin the image actually executed. Never resolve a worker relative to the
// project, PATH, a client field or the OpenCode installation.
static int image(const char *name, const unsigned char digest[32]) {
    char file[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe",file,sizeof(file)-1);
    if (n <= 0 || n >= (ssize_t)sizeof(file)-1) return -1;
    file[n] = 0;
    char *tail = strrchr(file,'/');
    if (!tail || tail-file + strlen(name) >= sizeof(file)) return -1;
    strcpy(tail,name);
    int src = open(file,O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK);
    if (src < 0) return -1;
    int fd = memfd_create(name+1, MFD_ALLOW_SEALING|MFD_CLOEXEC);
    struct stat st;
    if (fd < 3 || fstat(src,&st) || !S_ISREG(st.st_mode) ||
        st.st_size <= 0 || st.st_size > 512*1024*1024 || (st.st_mode & 0022)) goto fail;
    off_t copied = 0;
    char buf[65536];
    while (copied < st.st_size) {
        ssize_t got = read(src,buf,sizeof buf);
        if (got <= 0 || write(fd,buf,got) != got) goto fail;
        copied += got;
    }
    if (copied != st.st_size || fcntl(fd,F_ADD_SEALS,F_SEAL_WRITE|F_SEAL_GROW|F_SEAL_SHRINK|F_SEAL_SEAL)) goto fail;
    void *p = mmap(NULL,copied,PROT_READ,MAP_PRIVATE,fd,0);
    if (p == MAP_FAILED) goto fail;
    unsigned char hash[32];
    int valid = SHA256(p,copied,hash) && !memcmp(hash,digest,32);
    munmap(p,copied);
    if (!valid) goto fail;
    close(src);
    return fd;
fail:
    close(src);
    if (fd >= 0) close(fd);
    return -1;
}

// A sealed copy cannot change, so a busy workflow copies and hashes the
// images once instead of at every step. An idle server gives the memory back.
static pthread_mutex_t images = PTHREAD_MUTEX_INITIALIZER;
static int kept_vm = -1, kept_engine = -1;
static struct timespec used;

static int images_open(int *vm, int *engine) {
    *vm = *engine = -1;
    pthread_mutex_lock(&images);
    if (kept_vm < 0) kept_vm = image("/oc-workflow-vm",automation_digest);
    if (kept_vm >= 0) *vm = fcntl(kept_vm,F_DUPFD_CLOEXEC,3);
#ifndef OCWF_NATIVE_ONLY
    if (kept_engine < 0) kept_engine = image("/oc-workflow-engine",engine_digest);
    if (kept_engine >= 0) *engine = fcntl(kept_engine,F_DUPFD_CLOEXEC,3);
#endif
    clock_gettime(CLOCK_MONOTONIC,&used);
    pthread_mutex_unlock(&images);
#ifdef OCWF_NATIVE_ONLY
    return *vm >= 0;
#else
    if (*vm >= 0 && *engine >= 0) return 1;
    if (*vm >= 0) close(*vm);
    if (*engine >= 0) close(*engine);
    return 0;
#endif
}

void ocautomation_rest(void) {
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC,&now);
    pthread_mutex_lock(&images);
    if (now.tv_sec - used.tv_sec > 30) {
        if (kept_vm >= 0) close(kept_vm);
        if (kept_engine >= 0) close(kept_engine);
        kept_vm = kept_engine = -1;
    }
    pthread_mutex_unlock(&images);
}

uint64_t ocautomation_run(const char *src, uint64_t len, char *out, uint64_t cap) {
    if (!len || len > 33554432 || cap != 33554432) return 0;
    int vm, engine;
    if (!images_open(&vm,&engine)) return 0;
    int in = memfd_create("input",MFD_CLOEXEC), result = memfd_create("result",MFD_CLOEXEC);
    uint64_t size = 0;
    if (in < 3 || result < 3 || write(in,src,len) != (ssize_t)len || lseek(in,0,SEEK_SET)) goto done;
    pid_t parent = getpid(), pid = fork();
    if (pid == 0) {
        char *const argv[] = {"oc-workflow-vm",NULL};
        char *const env[] = {"HOME=/nonexistent","PATH=/nonexistent",
#ifndef OCWF_NATIVE_ONLY
                             "BUN_JSC_gcMaxHeapSize=268435456",
#endif
                             NULL};
        if (prctl(PR_SET_PDEATHSIG,SIGKILL) || getppid() != parent || prctl(PR_SET_NO_NEW_PRIVS,1,0,0,0) ||
            chdir("/") || dup2(in,0) < 0 || dup2(result,1) < 0 ||
            oc_close_range(2,1) ||
            (vm == 3 && (vm = fcntl(vm,F_DUPFD_CLOEXEC,4)) < 0) ||
            (engine >= 0 && (dup2(engine,3) < 0 || fcntl(3,F_SETFD,0))) ||
            setrlimit(RLIMIT_CORE,&(struct rlimit){0,0}) || setrlimit(RLIMIT_CPU,&(struct rlimit){10,10}) ||
            setrlimit(RLIMIT_FSIZE,&(struct rlimit){cap,cap})) _exit(126);
        fexecve(vm,argv,env);
        _exit(127);
    }
    if (pid < 0) goto done;
    for (int i=0; i<1500; i++) {
        int status = 0;
        pid_t ended = waitpid(pid,&status,WNOHANG);
        if (ended == pid) {
            if (WIFEXITED(status) && !WEXITSTATUS(status)) {
                ssize_t n = pread(result,out,cap,0);
                if (n > 0 && n < (ssize_t)cap && lseek(result,0,SEEK_END) == n) size = n;
            }
            goto done;
        }
        if (ended < 0 && errno != EINTR) goto done;
        nanosleep(&(struct timespec){0,10000000},NULL);
    }
    kill(pid,SIGKILL);
    while (waitpid(pid,NULL,0) < 0 && errno == EINTR) {}
done:
    close(vm);
    if (engine >= 0) close(engine);
    if (in >= 0) close(in);
    if (result >= 0) close(result);
    return size;
}
