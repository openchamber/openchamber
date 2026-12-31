// fd14 is generation-private and one-way. Only the linked native owner
// supplies a descriptor. Ordinary event packets never carry authority.
static void activation_packet(void) {
    char packet[65536];
#ifdef __APPLE__
    int fds[OC_PACKET_FDS], count, fd;
    ssize_t n=oc_packet_recv_fds(page_events,packet,sizeof packet,fds,&count);
    if (n<=0 || n>(ssize_t)sizeof packet) { discard(&page_events); return; }
    if (!count) {
        if (!revoked && pinned() && !forward_account_packet(packet,n)) stop_native(0);
        return;
    }
    if (count!=1) exit(92);
    fd=fds[0];
    const int owned=oc_local_pid(fd)==native;
#else
    char control[CMSG_SPACE(sizeof(int))];
    struct iovec vec={packet,sizeof packet};
    struct msghdr msg={.msg_iov=&vec,.msg_iovlen=1,.msg_control=control,.msg_controllen=sizeof control};
    ssize_t n=recvmsg(page_events,&msg,MSG_CMSG_CLOEXEC|MSG_DONTWAIT);
    if (n<=0) { discard(&page_events); return; }
    struct cmsghdr *h=CMSG_FIRSTHDR(&msg);
    if (!h) {
        if (!revoked && pinned() && !(msg.msg_flags&(MSG_TRUNC|MSG_CTRUNC)) &&
            !forward_account_packet(packet,n)) stop_native(0);
        return;
    }
    if (h->cmsg_level!=SOL_SOCKET || h->cmsg_type!=SCM_RIGHTS || h->cmsg_len!=CMSG_LEN(sizeof(int)) ||
        CMSG_NXTHDR(&msg,h) || (msg.msg_flags&(MSG_TRUNC|MSG_CTRUNC))) exit(92);
    int fd;
    memcpy(&fd,CMSG_DATA(h),sizeof fd);
    struct ucred peer;
    socklen_t len=sizeof peer;
    const int owned=!getsockopt(fd,SOL_SOCKET,SO_PEERCRED,&peer,&len) &&
        peer.pid==native && peer.uid==geteuid();
#endif
    if (revoked || !native || !pinned() || !managed_current() || n!=32 || memcmp(packet,generation,32) || !owned ||
        !quiet(fd) || !(flags&MANAGED_HOST) || flags&UNLOCK) { close(fd); return; }
    discard(&source.unlock);
    source.unlock=fd;
    if (!activation_policy && !oc_policy_channel_open(&managed_context)) { stop_native(0); return; }
    activation_policy=1;
    if (oc_packet_send(fd,"\1",1)!=1) discard(&source.unlock);
}
