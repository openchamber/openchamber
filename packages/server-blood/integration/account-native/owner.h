#pragma once
// The OFF image accepts no unlock and exposes no Account request socket.
// The only remaining channel carries native page notifications to the parent.
static int page_events=-1, account_http=-1;
static pid_t account_pid;

static void start_account(char **env) {
    (void)env;
#ifdef __APPLE__
    if (oc_local_pid(3)!=getppid() || !oc_parent_is(getppid())) exit(92);
#else
    struct ucred peer;
    socklen_t len=sizeof peer;
    if (getsockopt(3,SOL_SOCKET,SO_PEERCRED,&peer,&len) ||
        peer.pid!=getppid() || peer.uid!=geteuid()) exit(92);
#endif
}

static int drained_children(void) {
    return waitpid(-1,NULL,WNOHANG)==-1 && errno==ECHILD;
}

static int offer_account(int responder, const char *instance,char *capability) {
    (void)instance;
    if (close(responder) || *capability!='N' || account_http!=-1) return 0;
    discard(&page_events);
    int pairfd[2];
    // xnu answers ENOTCONN when a direction is already shut, and closing our
    // write side also ends the reads of the other end. Close those first.
    if (oc_packet_pair(pairfd,0) || shutdown(pairfd[1],SHUT_RD) ||
        (shutdown(pairfd[0],SHUT_WR) && errno!=ENOTCONN)) return 0;
    page_events=pairfd[0];
    account_http=pairfd[1];
    return 1;
}
