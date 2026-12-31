#pragma once
#include "ochandoff/pins.h"

// Only claim() can establish the first state. Never repair missing documents
// on restart, or treat a document as permission to use credential storage.
static int lockfd, stores_initialized;
#ifdef OC_LAUNCH_PROOF
static int publish_initial(int dir,const char *tmp,const char *name) {
#ifdef __APPLE__
    return renameatx_np(dir,tmp,dir,name,RENAME_EXCL);
#else
    return renameat2(dir,tmp,dir,name,RENAME_NOREPLACE);
#endif
}

static int initial_store(const char *name,const char *body) {
    int dir=pins[4];
    const char *tmp=".oc-initial-store";
    if (!pinned()) return 0;
    int fd=openat(dir,tmp,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW|O_CLOEXEC,0600);
    if (fd<0) return 0;
    struct stat created,visible;
    size_t size=strlen(body);
    int ok=!fstat(fd,&created) && created.st_uid==geteuid() &&
        created.st_mode==(S_IFREG|0600) && created.st_nlink==1 &&
        write(fd,body,size)==(ssize_t)size && !fsync(fd) &&
        !publish_initial(dir,tmp,name) &&
        !fstatat(dir,name,&visible,AT_SYMLINK_NOFOLLOW) &&
        visible.st_dev==created.st_dev && visible.st_ino==created.st_ino &&
        visible.st_nlink==1 && visible.st_size==(off_t)size && !fsync(dir);
    return !close(fd) && ok && pinned();
}
#endif

static int claim(const char *directory) {
    if (!layout(directory)) return 0;
    for (int i=0;i<4;i++) if (!pin(i)) return 0;
    lockfd=openat(pins[3],"handoff.lock",O_CREAT|O_RDWR|O_CLOEXEC|O_NOFOLLOW,0600);
    if (lockfd<0 || flock(lockfd,LOCK_EX|LOCK_NB) || !pin(6)) return 0;
    // Never adopt pre-existing data, even if a marker or lock looks right.
    if (mkdirat(pins[0],"profile",0700) || !pin(4)) return 0;
    int fd=openat(pins[4],MARKER,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW|O_CLOEXEC,0600);
    if (fd<0 || write(fd,"v1\n",3)!=3 || fsync(fd) || close(fd) ||
        fsync(pins[4]) || fsync(pins[0])) return 0;
#ifdef OC_LAUNCH_PROOF
    stores_initialized=initial_store("environment.json","{\"version\":1}\n") &&
        initial_store("git-ssh-credentials.json","{\"version\":1,\"keys\":[]}\n");
#endif
    return pinned();
}

static int stream_pair(int s[2]) {
#ifdef __APPLE__
    // This supervisor is single-threaded. No fork can run during setup.
    // The default buffers hold 8 KiB, less than one policy reply.
    int on=1, room=262144;
    if (socketpair(AF_UNIX,SOCK_STREAM,0,s)) return -1;
    for (int i=0;i<2;i++) if (fcntl(s[i],F_SETFD,FD_CLOEXEC) ||
        setsockopt(s[i],SOL_SOCKET,SO_NOSIGPIPE,&on,sizeof on) ||
        setsockopt(s[i],SOL_SOCKET,SO_SNDBUF,&room,sizeof room) ||
        setsockopt(s[i],SOL_SOCKET,SO_RCVBUF,&room,sizeof room)) {
        close(s[0]);
        close(s[1]);
        return -1;
    }
    return 0;
#else
    return socketpair(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0,s);
#endif
}

static int pair(int *parent) {
    int s[2];
    if (stream_pair(s)) exit(71);
    *parent=s[0];
    return s[1];
}
