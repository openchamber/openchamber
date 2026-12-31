// Windows runs the native interpreter in a dedicated one-process job.
#include <windows.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

int32_t ocwf_native_limit(void) {
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits;
    if (!QueryInformationJobObject(NULL, JobObjectExtendedLimitInformation, &limits, sizeof limits, NULL)) return -1;
    DWORD required = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY |
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_TIME;
    return (limits.BasicLimitInformation.LimitFlags & required) == required &&
        limits.BasicLimitInformation.ActiveProcessLimit == 1 && limits.ProcessMemoryLimit <= 268435456 ? 0 : -1;
}

int64_t ocwf_cpu_time(void) {
    FILETIME creation, exit, kernel, user;
    if (!GetProcessTimes(GetCurrentProcess(), &creation, &exit, &kernel, &user)) ExitProcess(70);
    return ((((uint64_t)kernel.dwHighDateTime << 32) | kernel.dwLowDateTime) +
            (((uint64_t)user.dwHighDateTime << 32) | user.dwLowDateTime)) / 10;
}

static ULONGLONG started;
__attribute__((constructor)) static void mark_start(void) { started = GetTickCount64(); }
int64_t ocwf_wall_time(void) { return (GetTickCount64() - started) * 1000; }
int64_t ocwf_last(void) { return 14600000; }

// Immutable Blood inputs, with nested search state local to the branch.
struct scope { int32_t former, met; int64_t deadline; };
static struct scope active, saved[2];
static int depth;
static char *answer;
static uint64_t length;

int32_t ocwf_former(void) { active.met = 1; return active.former; }
void ocwf_select_former(int32_t value) { active.former = value; }
int32_t ocwf_met_special(void) { int seen = active.met; active.met = 0; return seen; }
int64_t ocwf_branch(int64_t wall) {
    if (depth >= 2 || answer || ocwf_wall_time() >= wall) return -1;
    saved[depth++] = active;
    active.deadline = wall;
    return 0;
}
int64_t ocwf_leave(const char *data, uint64_t size) {
    if (!depth || answer) ExitProcess(70);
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

// The job cannot spawn a compatibility engine.
int32_t ocwf_available(void) { return 0; }
int32_t ocwf_engine_limit(void) { return -1; }
int32_t ocwf_close(void) { return 0; }
uint64_t ocwf_next(const char *input, uint64_t len, char *out, uint64_t cap) { ExitProcess(70); }
