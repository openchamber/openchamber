#define _GNU_SOURCE
#include <stdint.h>
#if (defined(__linux__) || defined(__APPLE__)) && __has_include("account_event.h")
#include <darwin-channel/local.h>

// One writer and one outstanding request. A late ACK must never be reused.
static int channel = -1;
int32_t oclaunch_prompt_attach(void) {
    if (channel != -1 || !oc_local_peer(13,OC_PACKET,OC_SIBLING) ||
        fcntl(13,F_SETFD,FD_CLOEXEC)) return 0;
    channel = 13;
    return 1;
}

// A signal is not a loss. See ocruntimebinding/client.c.
uint64_t oclaunch_prompt(const char *request,uint64_t size,char *out,uint64_t cap) {
    if (channel < 0 || !size || size > 131072 || cap != 65536) return 0;
    struct pollfd p = {channel,POLLIN,0};
    if (TEMP_FAILURE_RETRY(poll(&p,1,0)) == 0 &&
        oc_packet_send(channel,request,size) &&
        TEMP_FAILURE_RETRY(poll(&p,1,2500)) == 1 && p.revents == POLLIN) {
        ssize_t n = oc_packet_recv(channel,out,cap);
        if (n > 0 && n < (ssize_t)cap) return (uint64_t)n;
    }
    close(channel);
    channel = -2;
    return 0;
}
#endif
