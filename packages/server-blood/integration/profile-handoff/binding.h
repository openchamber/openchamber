#pragma once
#include "ochandoff/grant.h"
#include "registry.h"

#include "launch.h"
#ifdef OC_LAUNCH_PROOF
static int registration(int fd,pid_t pid,struct launch_proof *proof);
#endif
#ifdef OC_MANAGED_OWNER
#include "../trusted-launch/owner.h"
#endif

static int activation_policy;
static struct launch_proof source;
static pid_t helper;
static int lifetime=-1,registry=-1,flags;
static int isolation_peer=-1;
#ifdef OC_LAUNCH_PROOF
#include "../launch-proof/managed.h"
#include "../isolation-source/policy-isolation.h"
#include "policy-channel.h"
#ifdef OC_MANAGED_UNLOCK
int managed_unlock(const char *,const char *,struct launch_proof *);
int managed_unlock_current(const struct launch_proof *,const char *);
void managed_unlock_stop(void);
#endif
#endif

static void withdraw(void) {
#ifdef OC_LAUNCH_PROOF
    activation_policy=0;
    oc_policy_channel_close();
#endif
    discard(&lifetime);
    if (!flags) return;
    int *fds[]={&source.unlock,&source.membership};
    for (int i=0;i<2;i++) if (*fds[i]>=0) {
        shutdown(*fds[i],SHUT_RDWR);
        discard(fds[i]);
    }
    discard(&source.watch);
#ifdef OC_MANAGED_UNLOCK
    managed_unlock_stop();
#endif
#ifdef OC_MANAGED_OWNER
    stop_owner();
#ifdef OC_LAUNCH_PROOF
    ociso_reset();
    discard(&host_request);
    discard(&identity_watch);
#endif
#endif
    // A stopped helper cannot observe EOF. It is still our unreaped child
    // and holds no mutable state; never wait for it in the command loop.
    if (helper>0) kill(helper,SIGKILL);
    flags=0;
}

static int prepare_binding(void) {
    source=(struct launch_proof){.watch=-1,.unlock=-1,.membership=-1};
    int result=trusted_launch(profile,generation,&source);
    if (!result) {
        if (source.watch!=-1 || source.unlock!=-1 || source.membership!=-1 || source.epoch) exit(84);
        return -1;
    }
    if (result!=1 || !source.instance || !source.machine || !source.runtime ||
        !source.space || source.watch<0 || !quiet(source.watch) ||
        (source.membership>=0)!=(source.epoch!=0)) exit(84);
#ifdef OC_LAUNCH_PROOF
    if (source.membership<0 || source.unlock>=0 || !managed_current()) exit(84);
#ifdef OC_MANAGED_UNLOCK
    int unlocked=managed_unlock(profile,generation,&source);
    if ((unlocked!=0 && unlocked!=1) || (source.unlock>=0)!=unlocked ||
        (unlocked && managed_unlock_current(&source,generation)!=1)) {
        managed_unlock_stop();
        exit(84);
    }
#endif
#endif
    flags=BINDING|(source.unlock>=0?UNLOCK:0)|(source.membership>=0?MEMBERSHIP:0);
#ifdef OC_LAUNCH_PROOF
    flags|=MANAGED_HOST;
#endif
    return pair(&registry);
}

static void serve_binding(void) {
    int pipefd[2];
#ifdef __APPLE__
    int ready[2];
    if (oc_pipe(pipefd,0) || oc_pipe(ready,0)) exit(85);
#else
    int writer=oc_exit_watch(native);
    if (writer<0 || oc_pipe(pipefd,0)) exit(85);
#endif
    lifetime=pipefd[1];
    pid_t parent=getpid();
    helper=fork();
    if (helper<0) exit(86);
    if (!helper) {
#ifdef __APPLE__
        // This process never runs exec, so it guards its parent itself and
        // opens its own watch while the supervisor still holds both numbers.
        // The watch takes the lowest free number, so nothing copies a kqueue.
        int fds[]={registry,ready[1],pipefd[0],ready[1]};
        for (int i=0;i<4;i++) {
            int fd=fcntl(fds[i],F_DUPFD_CLOEXEC,16);
            if (fd<0 || dup2(fd,i)<0) _exit(87);
        }
        if (oc_close_from(4) || getppid()!=parent || !oc_parent_guard()) _exit(87);
        if (close(1) || oc_exit_watch(native)!=1 ||
            write(3,"R",1)!=1 || close(3)) _exit(87);
#else
        if (oc_child_bind(parent)) _exit(87);
        int fds[]={registry,writer,pipefd[0]};
        for (int i=0;i<3;i++) {
            int fd=fcntl(fds[i],F_DUPFD_CLOEXEC,16);
            if (fd<0 || dup2(fd,i)<0) _exit(87);
        }
        if (oc_close_from(3)) _exit(87);
#endif
        int rc=source.epoch?
            ocrb_serve_epoch(0,1,2,generation,source.instance,source.machine,source.runtime,source.space,source.epoch):
            ocrb_serve(0,1,2,generation,source.instance,source.machine,source.runtime,source.space);
        _exit(rc?88:0);
    }
    // Only the helper owns the peer of native fd6. Its death must signal
    // EOF to native even while this supervisor is suspended.
    discard(&registry);
    close(pipefd[0]);
#ifdef __APPLE__
    // Do not reap either process before the helper has its watch. A helper
    // that could not get one has exited, and child_exit withdraws the launch.
    close(ready[1]);
    struct pollfd started={ready[0],POLLIN,0};
    if (poll(&started,1,3000)!=1) exit(86);
    close(ready[0]);
#else
    close(writer);
#endif
    if (!quiet(source.watch)) exit(89);
}
