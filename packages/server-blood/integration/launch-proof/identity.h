#pragma once
// Readable after the machine key changes or any of the three paths is
// replaced, removed or given other attributes. Never drained or re-armed.
#ifdef __APPLE__
#include <fcntl.h>
#include <sys/event.h>
#include <sys/stat.h>
#include <unistd.h>

static int identity_file(int queue,const char *path,mode_t kind,uint32_t extra) {
    // One generation per process. The descriptor pins the vnode until exit.
    int fd=open(path,O_EVTONLY|O_NOFOLLOW|O_CLOEXEC);
    struct stat held,visible;
    struct kevent change;
    if (fd<0) return 0;
    EV_SET(&change,(uintptr_t)fd,EVFILT_VNODE,EV_ADD|EV_CLEAR,
        NOTE_DELETE|NOTE_RENAME|NOTE_REVOKE|NOTE_ATTRIB|extra,0,NULL);
    // A replacement before registration shows up as a different file here.
    if (!kevent(queue,&change,1,NULL,0,NULL) && !fstat(fd,&held) && !lstat(path,&visible) &&
        (held.st_mode&S_IFMT)==kind && held.st_dev==visible.st_dev && held.st_ino==visible.st_ino) return 1;
    close(fd);
    return 0;
}

static int watch_identity(const char *key,const char *directory,const char *database) {
    int queue=kqueue();
    if (queue<0) return -1;
    if (!fcntl(queue,F_SETFD,FD_CLOEXEC) &&
        identity_file(queue,key,S_IFREG,NOTE_WRITE|NOTE_EXTEND|NOTE_LINK) &&
        identity_file(queue,directory,S_IFDIR,0) &&
        identity_file(queue,database,S_IFREG,NOTE_LINK)) return queue;
    close(queue);
    return -1;
}
#else
#include <stdint.h>
#include <sys/inotify.h>
#include <unistd.h>

static int watch_identity(const char *key,const char *directory,const char *database) {
    int queue=inotify_init1(IN_NONBLOCK|IN_CLOEXEC);
    const uint32_t invalidated=IN_DONT_FOLLOW|IN_ATTRIB|IN_MOVE_SELF|IN_DELETE_SELF;
    if (queue<0) return -1;
    if (inotify_add_watch(queue,key,invalidated|IN_MODIFY)>=0 &&
        inotify_add_watch(queue,directory,invalidated|IN_ONLYDIR)>=0 &&
        inotify_add_watch(queue,database,invalidated)>=0) return queue;
    close(queue);
    return -1;
}
#endif
