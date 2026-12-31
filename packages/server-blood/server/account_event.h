#define OC_ACCOUNT_FRAMES (65536u)
#define OC_ACCOUNT_EVENT (2097152u + 4096u)

void oclaunch_account_event(const char *event,uint64_t size) {
    static char packet[OC_ACCOUNT_FRAMES];
    if (!size || size>OC_ACCOUNT_EVENT || event[size-1]!='\n' || memchr(event,'\n',size-1) ||
        !oc_local_peer(14,OC_PACKET,OC_SUPERVISOR) || fcntl(14,F_SETFD,FD_CLOEXEC)) return;
    // Keep short JSON records intact. Large ones carry a NUL and a
    // native-endian offset; only the last fragment contains the LF.
    uint32_t offset=0;
    int waits=0;
    while (offset<size) {
        char prefix[5]={0};
        memcpy(prefix+1,&offset,sizeof offset);
        size_t header=size>OC_ACCOUNT_FRAMES ? sizeof prefix : 0;
        size_t count=size-offset;
        if (count>OC_ACCOUNT_FRAMES-header) count=OC_ACCOUNT_FRAMES-header;
        memcpy(packet,prefix,header);
        memcpy(packet+header,event+offset,count);
        if (oc_packet_send(14,packet,header+count)) { offset+=count; continue; }
        struct pollfd fd={14,POLLOUT,0};
        if (errno!=EAGAIN || ++waits>32 || TEMP_FAILURE_RETRY(poll(&fd,1,100))!=1 || fd.revents!=POLLOUT) return;
    }
}
