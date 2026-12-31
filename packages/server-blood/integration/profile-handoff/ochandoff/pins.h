#pragma once
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __APPLE__
#include <darwin-channel/local.h>
#endif

#define MARKER ".openchamber-supervised-v1"
#ifdef __APPLE__
#define PREFIX "/private/tmp/opencode/oc-test-"
#else
#define PREFIX "/tmp/opencode/oc-test-"
#endif
#define OWNER_FILE "runtime/handoff.lock"

// Only the isolated fixture layout can receive an ownership channel.
static char base[64], profile[96];
static const char *names[] = {"", "home", "root", "runtime", "profile", ("profile/" MARKER), OWNER_FILE};
static int pins[] = {-1,-1,-1,-1,-1,-1,-1};

static int layout(const char *dir) {
    if (!dir || strncmp(dir,PREFIX,strlen(PREFIX)) || strlen(dir)!=strlen(PREFIX)+8 ||
        strspn(dir+strlen(PREFIX),"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")!=8) return 0;
    strcpy(base,dir);
    snprintf(profile,sizeof profile,"%s/profile",base);
    return 1;
}

static int pin_at(int i,int resolve) {
    char name[192], real[PATH_MAX];
    snprintf(name,sizeof name,"%s%s%s",base,i?"/":"",names[i]);
    if (resolve && (!realpath(name,real) || strcmp(name,real))) return 0;
    struct stat s, held;
    if (lstat(name,&s) || s.st_uid!=geteuid()) return 0;
    if (i<5 ? !S_ISDIR(s.st_mode) || (s.st_mode&07777)!=0700 :
        !S_ISREG(s.st_mode) || (s.st_mode&07777)!=0600 || s.st_nlink!=1) return 0;
    if (pins[i]<0) pins[i]=open(name,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
    if (pins[i]<0 || fstat(pins[i],&held) || held.st_dev!=s.st_dev || held.st_ino!=s.st_ino) return 0;
    if (i==5) {
        char marker[4];
        if (pread(pins[i],marker,sizeof marker,0)!=3 || memcmp(marker,"v1\n",3)) return 0;
    }
    return 1;
}

static inline int pin(int i) { return pin_at(i,1); }

// Runs many times a second. Only the base has directories above it that this
// loop does not check itself: every other name lies in one it has just found
// to be a real directory, and lstat refuses a link in the last part.
static int pinned(void) {
    for (int i=0;i<7;i++) if (!pin_at(i,i==0)) return 0;
    return 1;
}

// Go interrupts its own threads with signals, also inside this library. An
// interrupted poll says nothing about the peer, so never treat it as a loss.
static inline int quiet(int fd) {
    struct pollfd watch={fd,POLLIN,0};
    return TEMP_FAILURE_RETRY(poll(&watch,1,0))==0;
}

// Only for our own end of a pair. Never waits for the reader, even while
// another thread sends. A full buffer is a failure.
static int send_all(int fd,const char *s,size_t len) {
    while (len) {
#ifdef __APPLE__
        ssize_t n=oc_local_send(fd,s,len);
#else
        ssize_t n=send(fd,s,len,MSG_NOSIGNAL|MSG_DONTWAIT);
#endif
        if (n<=0) return 0;
        s+=n;
        len-=n;
    }
    return 1;
}
