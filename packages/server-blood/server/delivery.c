#define _GNU_SOURCE
#include <stdint.h>
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>

// Only the paired launcher installs this endpoint. Never reconnect by path.
static int delivery_fd = -1;
#if __has_include("account_event.h")
#include "account_event.h"
#endif
int32_t oclaunch_delivery_attach(void) {
    if (delivery_fd != -1 || !oc_local_peer(12,OC_PACKET,OC_SIBLING) ||
        fcntl(12,F_SETFD,FD_CLOEXEC)) return 0;
    delivery_fd = 12;
    return 1;
}

// One request under the host writer. Retire on timeout, so a late reply
// cannot prove delivery for another message.
// A signal is not a loss. See ocruntimebinding/client.c.
int32_t oclaunch_delivery(const char *request,uint64_t size) {
    if (delivery_fd < 0 || !size || size > 131072) return 0;
    struct pollfd peer = {delivery_fd,POLLIN,0};
    unsigned char result = 0;
    if (TEMP_FAILURE_RETRY(poll(&peer,1,0)) == 0 &&
        oc_packet_send(delivery_fd,request,size) &&
        TEMP_FAILURE_RETRY(poll(&peer,1,3000)) == 1 && peer.revents == POLLIN &&
        oc_packet_recv(delivery_fd,&result,1) == 1 && result <= 3) return result;
    shutdown(delivery_fd,SHUT_RDWR);
    close(delivery_fd);
    delivery_fd = -2;
    return 0;
}
#else
int32_t oclaunch_delivery_attach(void) { return 0; }
int32_t oclaunch_delivery(const char *request,uint64_t size) { (void)request; (void)size; return 0; }
#endif
