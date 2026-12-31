#pragma once
// Names the step a check is in. A hang or a failure reports the step, the
// role and errno, never channel contents. A timeout still ends by SIGALRM.
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static const char *volatile phase_role = "supervisor", *volatile phase_name = "start";

static void phase(const char *name) { phase_name = name; }

static void phase_expired(int sig) {
    const char *part[] = {"FAIL timeout role=", phase_role, " phase=", phase_name, "\n"};
    for (int i = 0; i < 5; i++) if (write(2, part[i], strlen(part[i])) < 0) break;
    signal(sig, SIG_DFL);
    raise(sig);
}

// fork clears the alarm. A child gets less time, so that it reports first.
static void phase_watch(const char *role, unsigned seconds) {
    phase_role = role;
    signal(SIGALRM, phase_expired);
    alarm(seconds);
}

#define need(x) do { if (!(x)) { \
    int code_ = errno; \
    fprintf(stderr, "FAIL role=%s phase=%s line=%d errno=%d: %s\n", phase_role, phase_name, __LINE__, code_, #x); \
    _exit(1); } } while (0)
