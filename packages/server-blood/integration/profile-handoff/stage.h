#pragma once
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

// Why the supervisor gave up: fixed names, numbers and an exit status. Never
// a path, an identifier or a byte from a channel.
static const char *stage;
static int stage_errno;
static pid_t stage_owner;

// Always false, so a chain of conditions can name its next step.
static int at(const char *name) {
    stage=name;
    stage_errno=errno=0;
    return 0;
}

static void stage_failed(void) { if (!stage_errno) stage_errno=errno; }

// The status of a Core that ended by itself. Signal 9 is normally our own.
static void stage_reaped(const char *role,int status) {
    if (!stage || getpid()!=stage_owner) return;
    if (WIFSIGNALED(status)) fprintf(stderr,"supervisor: %s ended by signal %d\n",role,WTERMSIG(status));
    else fprintf(stderr,"supervisor: %s exited with %d\n",role,WEXITSTATUS(status));
}

static void stage_report(void) {
    if (stage && getpid()==stage_owner) fprintf(stderr,"supervisor: stopped at %s, errno %d\n",stage,stage_errno?stage_errno:errno);
}

static int stage_open(void) {
    stage_owner=getpid();
    return atexit(stage_report);
}
