#pragma once
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>
#include "../darwin-process/process.h"
#include "../profile-handoff/stage.h"
#include "../darwin-channel/local.h"

// One owner per generation. The supervisor is the sole reaper.
static pid_t owner_pid;
#ifdef OC_PAIRED_CORE
#if !defined(OC_MANAGED_UNLOCK) || !defined(OC_LAUNCH_PROOF)
#error Paired Core requires managed launch and unlock support
#endif
static int prompt_peer = -1, status_peer = -1;
#endif
static int owner_handle = -1;
#ifdef OC_MANAGED_DELIVERY
static int delivery_peer = -1;
#endif
#ifdef OC_MANAGED_UNLOCK
#include "../managed-unlock/endpoint.h"
#endif

static void stop_owner(void) {
    if (owner_pid > 0) {
        int status = 0;
        pid_t ended;
        kill(owner_pid, SIGKILL);
        while ((ended = waitpid(owner_pid, &status, 0)) < 0 && errno == EINTR) {}
        if (ended == owner_pid) stage_reaped("Core", status);
    }
    if (owner_handle >= 0) close(owner_handle);
    owner_handle = -1;
#ifdef OC_MANAGED_DELIVERY
    discard(&delivery_peer);
#endif
    owner_pid = 0;
#ifdef OC_PAIRED_CORE
    discard(&core_peer);
    discard(&prompt_peer);
    discard(&status_peer);
    core_handle=-1; // borrowed from owner_handle
    core=0;
#endif
}

// Called only by the trusted launch adapter, with a pinned executable,
// private environment, and authority-provided instance and epoch.
int start_owner(struct launch_proof *proof, char **args, char **env) {
    int data[2], watch[2];
    if (owner_pid ||
#ifndef OC_LAUNCH_PROOF
        !proof->epoch || !proof->instance ||
#endif
        oc_packet_pair(data, 1)) return -1;
    if (oc_pipe(watch, 1)) {
        close(data[0]);
        close(data[1]);
        return -1;
    }
#ifdef OC_MANAGED_UNLOCK
    int unlock[2];
    if (pending_unlock >= 0 || unlock_launch ||
        stream_pair(unlock)) {
        close(data[0]); close(data[1]); close(watch[0]); close(watch[1]);
        return -1;
    }
#endif
#ifdef OC_PAIRED_CORE
    if (core || core_args || core_peer>=0 || prompt_peer>=0) exit(84);
    int status[2];
    if (status_peer>=0 || oc_packet_pair(status,0)) exit(84);
    status_peer=status[0];
    int execute=pair(&core_peer);
#ifdef OC_PROMPT_OWNER
    int submit[2];
    if (oc_packet_pair(submit,0)) exit(84);
    prompt_peer=submit[0];
#endif
#endif
#ifdef OC_MANAGED_DELIVERY
    int channel[2];
    if (delivery_peer >= 0 || oc_packet_pair(channel,0)) exit(84);
#endif
    at("controller peer");
    start_account(env);
    at("Core start");
    pid_t parent = getpid();
    owner_pid = fork();
    if (!owner_pid) {
        if (oc_child_bind(parent)) _exit(90);
#ifdef OC_MANAGED_DELIVERY
        int delivery = fcntl(channel[1], F_DUPFD_CLOEXEC, 9);
#endif
        int sender = fcntl(data[1], F_DUPFD_CLOEXEC, 9);
        int signal_fd = fcntl(watch[1], F_DUPFD_CLOEXEC, 9);
#ifdef OC_MANAGED_UNLOCK
        close(unlock[1]);
#endif
#ifdef OC_PAIRED_CORE
        int status_fd=fcntl(status[1],F_DUPFD_CLOEXEC,10);
        int tool=fcntl(execute,F_DUPFD_CLOEXEC,9);
#ifdef OC_PROMPT_OWNER
        int prompt=fcntl(submit[1],F_DUPFD_CLOEXEC,9);
#endif
#endif
        int null = open("/dev/null", O_RDWR);
        if (sender < 0 || signal_fd < 0 || null < 0 ||
            dup2(null, 0) < 0 || dup2(null, 1) < 0 ||
            dup2(sender, 3) < 0 || dup2(signal_fd, 4) < 0 ||
#ifdef OC_MANAGED_UNLOCK
            (close(5) && errno!=EBADF) ||
#ifdef OC_MANAGED_DELIVERY
            delivery < 0 || dup2(delivery, 6) < 0 ||
#else
            (close(6) && errno!=EBADF) ||
#endif
#ifdef OC_PAIRED_CORE
            tool<0 || dup2(tool,7)<0 ||
#ifdef OC_PROMPT_OWNER
            prompt<0 || dup2(prompt,8)<0 ||
#else
            (close(8) && errno!=EBADF) ||
#endif
            status_fd<0 || dup2(status_fd,9)<0 || oc_close_from(10)) _exit(91);
#else
            oc_close_from(7)) _exit(91);
#endif
#else
            oc_close_from(5)) _exit(91);
#endif
        execve(args[0], args, env);
        _exit(92);
    }
#ifdef OC_PAIRED_CORE
    close(status[1]);
    close(execute);
#ifdef OC_PROMPT_OWNER
    close(submit[1]);
#endif
#endif
#ifdef OC_MANAGED_DELIVERY
    close(channel[1]);
    delivery_peer = channel[0];
#endif
    close(data[1]);
    close(watch[1]);
#ifdef OC_MANAGED_UNLOCK
    char capability;
#endif
    if (owner_pid > 0) owner_handle = oc_exit_watch(owner_pid);
    struct pollfd startup[] = {{watch[0], POLLIN, 0}, {owner_handle, POLLIN, 0}};
    char marker;
    // Leave the actual packet in the kernel for the native reader.
    if (owner_handle < 0 || at("Core registration") || poll(startup, 2, 10000) != 1 ||
#ifdef OC_LAUNCH_PROOF
        startup[0].revents != POLLIN || !registration(watch[0],owner_pid,proof) ||
#ifdef OC_MANAGED_UNLOCK
        read(watch[0], &capability, 1) != 1 || (capability != 'U' && capability != 'N') ||
        at("notification channel") || capability!='N' || !offer_account(unlock[1],proof->instance,&capability) ||
#endif
        at("Core membership") || poll(startup, 2, 10000) != 1 ||
#endif
        startup[0].revents != POLLIN || read(watch[0], &marker, 1) != 1 || marker != 'R' ||
        recv(data[0], &marker, 1, MSG_PEEK | MSG_DONTWAIT) != 1) {
        stage_failed();
        stop_owner();
        close(data[0]);
        close(watch[0]);
#ifdef OC_MANAGED_UNLOCK
        close(unlock[0]);
#endif
        return -1;
    }
#ifdef OC_MANAGED_UNLOCK
    if (capability=='U') pending_unlock=unlock[0];
    else close(unlock[0]);
#endif
#ifdef OC_PAIRED_CORE
    core=owner_pid;
    core_handle=owner_handle;
#endif
    proof->membership = data[0];
    proof->watch = watch[0];
    return 1;
}
