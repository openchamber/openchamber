#pragma once
// Darwin side of the lease. Opened once, before the reactor and the writer
// start. Both watches stay readable after an event, so nobody drains them.
#include <darwin-process/process.h>
#include <darwin-channel/local.h>

static pid_t launcher;
static int owner_events=-1, core_events=-1;

// The supervisor itself holds the other end of 3, 4 and 11. One of its
// direct children uses the rest.
static int typed_peer(int fd,int type) {
    const int holder=fd==3 || fd==4 || fd==11?OC_SUPERVISOR:OC_SIBLING;
    if (fd==3) {
        launcher=getppid();
        owner_events=oc_process_watch(launcher,NOTE_EXIT|NOTE_EXEC);
    }
    return owner_events>=0 && oc_parent_is(launcher) &&
        oc_local_peer(fd,type==SOCK_SEQPACKET?OC_PACKET:type,holder) && !fcntl(fd,F_SETFD,FD_CLOEXEC);
}
static int peer(int fd) { return typed_peer(fd,SOCK_STREAM); }
static int connected(int fd) { return !oc_local_lost(fd); }

// No exit watch arrives on fd 8. The supervisor closes the lease before it
// can reuse the number, and fd 5 ends with the Core.
static int core_watch(void) {
    struct proc_bsdinfo info;
    core_events=oc_exit_watch(core);
    return core_events>=0 && oc_process(core,&info) && info.pbi_ppid==(uint32_t)launcher && quiet(core_events);
}

static int owner_alive(void) { return getppid()==launcher && quiet(owner_events) && connected(3) && connected(4); }
