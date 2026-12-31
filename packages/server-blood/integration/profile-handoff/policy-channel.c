#define _GNU_SOURCE
#include "policy-channel.h"
#include "../darwin-channel/local.h"
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>

static char request[160], identity[8192], generation[33];
static size_t used;
static uint64_t sequence;
static int active, acquired;

void oc_policy_channel_close(void) {
    oc_writer_close();
    active = acquired = 0;
    used = sequence = 0;
}

static int fail_channel(void) {
    oc_policy_channel_close();
    return 0;
}

// The managed profile is restricted to canonical disposable paths and IDs.
// Reject anything requiring JSON escaping rather than normalizing an ID.
static int literal(const char *text) {
    return text && *text && strspn(text,
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.:/") == strlen(text);
}

int oc_policy_channel_open(const struct oc_policy_context *ctx) {
    if (active || !oc_writer_open(ctx)) return fail_channel();
    const struct launch_proof *p = ctx->launch;
    if (!literal(p->instance) || !literal(p->machine) || !literal(p->runtime) ||
        !literal(ctx->project) || !literal(ctx->root)) return fail_channel();
    memcpy(generation,ctx->generation,sizeof generation);
    int n = snprintf(identity,sizeof identity,
        "\"instance\":\"%s\",\"epoch\":%" PRIu64 ",\"machine\":\"%s\","
        "\"runtime\":\"%s\",\"project\":\"%s\",\"directory\":\"%s\"",
        p->instance,p->epoch,p->machine,p->runtime,ctx->project,ctx->root);
    if (n < 0 || (size_t)n >= sizeof identity) return fail_channel();
    active = 1;
    return 1;
}

int oc_policy_readable(int fd) {
    if (!active) return 0;
    ssize_t n = recv(fd,request+used,sizeof request-used,MSG_DONTWAIT);
    if (n <= 0 || memchr(request+used,0,n)) return fail_channel();
    used += n;
    char *end = memchr(request,'\n',used);
    if (!end) return used < sizeof request ? 1 : fail_channel();
    if (end != request+used-1) return fail_channel();
    *end = 0;
    used = 0;
    if (!acquired && ++sequence == 0) return fail_channel();
    char prefix[112], reply[9216];
    int len = snprintf(prefix,sizeof prefix,
        "{\"generation\":\"%s\",\"request\":\"%" PRIu64 "\",",generation,sequence);
    if (len < 0 || (size_t)len >= sizeof prefix || strncmp(request,prefix,len)) return fail_channel();
    const char *op = request+len;
    if (acquired && !strcmp(op,"\"op\":\"release\"}")) {
        if (!oc_writer_release()) return fail_channel();
        acquired = 0;
        len = snprintf(reply,sizeof reply,"%s\"released\":true}\n",prefix);
    } else {
        struct oc_policy_snapshot s;
        if (strcmp(op,acquired ? "\"op\":\"current\"}" : "\"op\":\"acquire\"}") ||
            !(acquired ? oc_writer_current(&s) : oc_writer_acquire(&s))) return fail_channel();
        acquired = 1;
        len = snprintf(reply,sizeof reply,
            "%s\"policy\":{%s,\"serial\":%" PRIu64 ",\"settings\":%" PRIu64
            ",\"trust\":%" PRIu64 ",\"isolation\":%" PRIu64 ",\"clients\":%" PRIu64
            ",\"resource\":%" PRIu64 ",\"enabled\":%s,\"trusted\":%s,\"placement\":\"%s\"}}\n",
            prefix,identity,s.serial,s.policy.settings,s.policy.trust,s.isolation.isolation,
            s.policy.clients,s.policy.resource,s.policy.enabled?"true":"false",
            s.policy.trusted?"true":"false",s.isolation.managed_host?"managed-host":"denied");
    }
    if (len < 0 || (size_t)len >= sizeof reply ||
        oc_local_send(fd,reply,len) != len) return fail_channel();
    return 1;
}
