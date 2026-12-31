// Darwin counterpart of live-noexec.c.in. Loading it once ties the process to
// its parent and refuses fork, spawn and exec for good, or ends the process.
#ifndef __APPLE__
#error Use live-noexec.c.in
#endif
#include "process.h"
#include <crt_externs.h>
#include <sandbox.h>
#include <spawn.h>
#include <stdio.h>

// Names the step that refused, never its data.
static int failed(const char *step) {
    dprintf(2,"noexec: %s, errno %d\n",step,errno);
    return 1;
}

static int refused(void) {
    char *args[]={"true",NULL}, **env=*_NSGetEnviron();
    pid_t pid=fork();
    if (!pid) _exit(0);
    if (pid>0) return !failed("fork allowed");
    if (!posix_spawn(&pid,"/usr/bin/true",NULL,NULL,args,env)) return !failed("spawn allowed");
    // Without the filter this replaces the process, which then registers
    // nothing. The supervisor refuses a runtime that exits before it registers.
    return (execve("/usr/bin/true",args,env)==-1 && errno==EPERM) || !failed("exec not denied");
}

__attribute__((constructor)) static void restrict_child(void) {
    const struct rlimit none={0,0};
    char *error=NULL;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    int denied=sandbox_init("(version 1)(allow default)(deny process-fork)(deny process-exec*)",0,&error);
#pragma clang diagnostic pop
    if ((denied && failed("sandbox")) || (fcntl(3,F_SETFD,FD_CLOEXEC)<0 && failed("descriptor")) ||
        (setrlimit(RLIMIT_NPROC,&none) && failed("process limit")) || !refused() ||
        (!oc_parent_guard() && failed("parent guard"))) _exit(78);
}
