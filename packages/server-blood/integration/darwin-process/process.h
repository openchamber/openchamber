#pragma once
// Child supervision for the managed launch. Only the direct parent may wait,
// so an unreaped child's number stays reserved until the parent collects it.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stddef.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

#ifdef __APPLE__
#include <libproc.h>
#include <pthread.h>
#include <stdint.h>
#include <sys/event.h>
#include <sys/proc.h>
#include <sys/proc_info.h>
#include <sys/random.h>
#include <sys/resource.h>

// Seconds a new runtime may live before it guards its own parent.
#ifndef OC_UNGUARDED
#define OC_UNGUARDED 30
#endif

// Becomes readable once pid exits, like a pidfd. Never read it. A fork does
// not inherit it: each process opens its own while the number is reserved.
static inline int oc_process_watch(pid_t pid,uint32_t notes) {
    int queue=kqueue();
    if (queue<0) return -1;
    struct kevent change;
    EV_SET(&change,(uintptr_t)pid,EVFILT_PROC,EV_ADD,notes,0,NULL);
    if (pid<=1 || fcntl(queue,F_SETFD,FD_CLOEXEC) || kevent(queue,&change,1,NULL,0,NULL)) {
        close(queue);
        return -1;
    }
    return queue;
}
static inline int oc_exit_watch(pid_t pid) { return oc_process_watch(pid,NOTE_EXIT); }
static inline int oc_process_open(pid_t pid) { return oc_exit_watch(pid); }

static inline int oc_process(pid_t pid,struct proc_bsdinfo *info) {
    return pid>1 && proc_pidinfo(pid,PROC_PIDTBSDINFO,0,info,sizeof *info)==(int)sizeof *info &&
        info->pbi_pid==(uint32_t)pid && info->pbi_status!=SZOMB && info->pbi_uid==geteuid();
}

// The live direct parent, running as this user. The second check proves that
// the number still named the parent while its owner was read.
static inline int oc_parent_is(pid_t pid) {
    struct proc_bsdinfo info;
    return getppid()==pid && oc_process(pid,&info) && getppid()==pid;
}

// Darwin has no parent-death signal. The kernel ends an unguarded runtime by
// alarm, which survives exec, and refuses every fork or spawn it attempts.
static inline int oc_child_bind(pid_t parent) {
    const struct rlimit none={0,0};
    sigset_t alarms;
    if (signal(SIGALRM,SIG_DFL)==SIG_ERR || sigemptyset(&alarms) || sigaddset(&alarms,SIGALRM) ||
        sigprocmask(SIG_UNBLOCK,&alarms,NULL) || setrlimit(RLIMIT_NPROC,&none)) return -1;
    alarm(OC_UNGUARDED);
    return getppid()==parent?0:-1;
}

static void *oc_parent_wait(void *arg) {
    struct kevent event;
    int n;
    do n=kevent((int)(intptr_t)arg,NULL,0,&event,1,NULL); while (n<0 && errno==EINTR);
    // An error means that nobody watches the parent any more.
    kill(getpid(),SIGKILL);
    _exit(90);
}

// A process may always signal itself, so no recycled number is ever at risk.
// Call once. On failure the caller must exit without doing any work.
static inline int oc_parent_guard(void) {
    pid_t parent=getppid();
    int queue=oc_exit_watch(parent);
    if (queue<0) return 0;
    sigset_t all,old;
    pthread_t thread;
    if (oc_parent_is(parent) && !sigfillset(&all) && !pthread_sigmask(SIG_SETMASK,&all,&old)) {
        int failed=pthread_create(&thread,NULL,oc_parent_wait,(void *)(intptr_t)queue);
        if (!pthread_sigmask(SIG_SETMASK,&old,NULL) && !failed && !pthread_detach(thread)) {
            alarm(0);
            return 1;
        }
        if (!failed) return 0;
    }
    close(queue);
    return 0;
}

// Only for a freshly forked child of a single-threaded parent.
static inline int oc_close_from(int first) {
    struct proc_fdinfo fds[256];
    for (;;) {
        int size=proc_pidinfo(getpid(),PROC_PIDLISTFDS,0,fds,sizeof fds), closed=0;
        if (size<=0) return -1;
        for (int i=0;i<size/(int)sizeof *fds;i++) if (fds[i].proc_fd>=first) {
            if (close(fds[i].proc_fd)) return -1;
            closed++;
        }
        if (!closed) return size<(int)sizeof fds?0:-1;
    }
}

static inline int oc_pipe(int fds[2],int nonblock) {
    if (pipe(fds)) return -1;
    for (int i=0;i<2;i++) if (fcntl(fds[i],F_SETFD,FD_CLOEXEC) ||
        (nonblock && fcntl(fds[i],F_SETFL,O_NONBLOCK))) {
        close(fds[0]);
        close(fds[1]);
        return -1;
    }
    return 0;
}

static inline int oc_random(void *out,size_t size) { return getentropy(out,size); }

// Orphans go to launchd, which reports nothing. The caller must not reuse
// a profile after running a child that could have left descendants.
static inline int oc_adopt_orphans(void) { return 0; }
#else
#include "../linux-floor.h"
#include <sys/prctl.h>
#include <sys/random.h>

// For poll. Needs Linux 5.3, so only the private Account launch uses it. What has
// to start on older kernels takes oc_process_open and oc_process_ended.
static inline int oc_exit_watch(pid_t pid) { return (int)syscall(oc_sys_pidfd_open,pid,0); }
static inline int oc_child_bind(pid_t parent) {
    return prctl(PR_SET_PDEATHSIG,SIGKILL) || getppid()!=parent?-1:0;
}
static inline int oc_close_from(int first) { return oc_close_range((unsigned)first,0); }
static inline int oc_pipe(int fds[2],int nonblock) {
    return pipe2(fds,O_CLOEXEC|(nonblock?O_NONBLOCK:0));
}
static inline int oc_random(void *out,size_t size) {
    return getrandom(out,size,0)==(ssize_t)size?0:-1;
}
static inline int oc_adopt_orphans(void) { return prctl(PR_SET_CHILD_SUBREAPER,1); }
#endif
