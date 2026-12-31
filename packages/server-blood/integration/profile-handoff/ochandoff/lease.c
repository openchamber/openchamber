#define _GNU_SOURCE
#ifdef _WIN32
#include <winfs.h>
#else
#include <errno.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#endif

static int standalone(const char *path) {
#ifdef _WIN32
    // The path rules already refuse dot components and doubled separators.
    if (!path || !ocwf_absolute(path) || strstr(path,"/oc-test-") || strchr(path,'\\')) return -1;
#else
    if (!path || *path!='/' || strstr(path,"/../") || strstr(path,"/./") ||
        strstr(path,"//") || !strncmp(path,"/tmp/opencode/oc-test-",22) ||
        !strncmp(path,"/private/tmp/opencode/oc-test-",30)) return -1;
#endif
    const char *files[]={".openchamber-supervised-v1",".ocauthority-generation","native-waits-v1.json"};
    char name[PATH_MAX];
    struct stat s;
    if (lstat(path,&s) || !S_ISDIR(s.st_mode)) return -1;
    for (size_t i=0;i<sizeof files/sizeof files[0];i++) {
        int n=snprintf(name,sizeof name,"%s/%s",path,files[i]);
        if (n<0 || n>=(int)sizeof name || !lstat(name,&s) || errno!=ENOENT) return -1;
    }
    return 0;
}

#if (defined(__linux__) || defined(__APPLE__)) && !defined(OC_HANDOFF_STANDALONE_ONLY)
#include "pins.h"
#include "grant.h"
#include <stdatomic.h>
#ifdef __linux__
#include <sys/epoll.h>
#endif
#include <time.h>

// One process lifetime. The reactor only peeks at the lease; the writer
// owns the request sequence and the separate policy socket.
static atomic_int active;
static char generation[33];
static int core;
static uint64_t sequence;
static int held, opened;

static int stores_initialized;
static int channels, policy_source, policy_held;
#ifdef __APPLE__
#include "owner.h"
#else
static int typed_peer(int fd,int type) {
    struct ucred cred;
    socklen_t len=sizeof cred;
    int kind;
    socklen_t size=sizeof kind;
    return !getsockopt(fd,SOL_SOCKET,SO_TYPE,&kind,&size) && kind==type &&
        !getsockopt(fd,SOL_SOCKET,SO_PEERCRED,&cred,&len) &&
        cred.uid==geteuid() && cred.pid==getppid() && cred.pid>1 &&
        !fcntl(fd,F_SETFD,FD_CLOEXEC);
}
static int peer(int fd) { return typed_peer(fd,SOCK_STREAM); }

static int connected(int fd) {
    struct pollfd p={fd,POLLRDHUP,0};
    return TEMP_FAILURE_RETRY(poll(&p,1,0))==0;
}
static int core_watch(void) { return !fcntl(8,F_SETFD,FD_CLOEXEC); }
#endif

#if __has_include("projects.h")
#define OC_PAIRED_HANDOFF 1
static int project_view_fd(void);
#endif

static int sources_live(void) {
    return (!policy_source || connected(4)) &&
           (!(channels&BINDING) || connected(6)) &&
           (!(channels&UNLOCK) || connected(9)) &&
           (!(channels&MEMBERSHIP) || connected(10)) &&
           (!(channels&MANAGED_HOST) || connected(11));
}

static long ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC,&t);
    return t.tv_sec*1000+t.tv_nsec/1000000;
}

static int line(int fd,char *out,size_t cap) {
    size_t used=0;
    long end=ms()+3000;
    while (used+1<cap) {
        struct pollfd fds[]={{fd,POLLIN,0},{3,POLLIN,0}};
        long left=end-ms();
        if (left<=0) return 0;
        int status=poll(fds,fd==3?1:2,left);
        if (status<0 && errno==EINTR) continue;
        if (status<=0 || fds[1].revents) return 0;
        ssize_t n=recv(fd,out+used,cap-used-1,MSG_DONTWAIT);
        if (n<=0 || memchr(out+used,0,n)) return 0;
        char *lf=memchr(out+used,'\n',n);
        used+=n;
        if (lf) {
            *lf=0;
            return lf==out+used-1;
        }
    }
    return 0;
}

static int core_alive(void) {
#ifdef __APPLE__
    return owner_alive() && (!core || (quiet(core_events) && connected(5)));
#else
    if (!core) return 1;
    struct pollfd watch={5,POLLRDHUP,0};
    return quiet(8) && TEMP_FAILURE_RETRY(poll(&watch,1,0))==0;
#endif
}

int och_live(void) {
    if (!atomic_load(&active)) return 0;
    if (!pinned() || !quiet(3) || !core_alive() || !sources_live()) atomic_store(&active,0);
    return atomic_load(&active);
}

// Every descriptor och_live() looks at, in one that a reactor can wait for.
// Replaced files give no signal, so the lease still needs its regular check.
static int watched=-1;
#ifdef __APPLE__
// No epoll descriptor. The reactor retains its periodic och_live check.
static void watch(void) {}
#else
static int watch_add(int set,int fd,uint32_t events) {
    struct epoll_event e={.events=events};
    return !epoll_ctl(set,EPOLL_CTL_ADD,fd,&e);
}

static void watch(void) {
    int low=epoll_create1(EPOLL_CLOEXEC);
    if (low<0) return;
    // The low numbers have a meaning in the launch protocol.
    int set=fcntl(low,F_DUPFD_CLOEXEC,64);
    close(low);
    if (set<0) return;
    if (watch_add(set,3,EPOLLIN) &&
        (!core || (watch_add(set,8,EPOLLIN) && watch_add(set,5,EPOLLRDHUP))) &&
        (!policy_source || watch_add(set,4,EPOLLRDHUP)) &&
        (!(channels&BINDING) || watch_add(set,6,EPOLLRDHUP)) &&
        (!(channels&UNLOCK) || watch_add(set,9,EPOLLRDHUP)) &&
        (!(channels&MEMBERSHIP) || watch_add(set,10,EPOLLRDHUP)) &&
        (!(channels&MANAGED_HOST) || watch_add(set,11,EPOLLRDHUP))) watched=set;
    else close(set);
}

#endif
int och_watch(void) { return watched; }
int och_stirred(void) { return watched>=0 && !quiet(watched); }

int och_open(const char *path) {
    if (opened++) return -1;
    const char *flag=getenv("OPENCHAMBER_HANDOFF");
    if (!flag) return standalone(path);
    if (strcmp(flag,"1") || !layout(getenv("OC_TEST_ROOT")) || strcmp(path,profile) ||
        !peer(3) || !peer(4) || !pinned()) return -1;
#ifdef OC_PAIRED_HANDOFF
    if (project_view_fd() && fcntl(16,F_SETFD,FD_CLOEXEC)) return -1;
#endif
    // The launcher has the same locked open file description on fd 7.
    struct stat lock,other;
    if (fstat(7,&lock) || fstat(pins[6],&other) || lock.st_dev!=other.st_dev ||
        lock.st_ino!=other.st_ino || fcntl(7,F_SETFD,FD_CLOEXEC) ||
        !flock(pins[6],LOCK_EX|LOCK_NB) || errno!=EWOULDBLOCK || flock(7,LOCK_EX|LOCK_NB)) return -1;
    char msg[256], expected[256];
    int pid;
    if (!line(3,msg,sizeof msg) || sscanf(msg,"grant %32[0-9a-f] %d %d",generation,&pid,&core)!=3 ||
        strlen(generation)!=32 || core<0 || (core && (!peer(5) || !core_watch()))) return -1;
    snprintf(expected,sizeof expected,"grant %s %d %d %s",generation,getpid(),core,profile);
    if (strncmp(msg,expected,strlen(expected))) return -1;
    const char *suffix=msg+strlen(expected);
    if (!strncmp(suffix," stores-v1",10)) {
        stores_initialized=1;
        suffix+=10;
    }
    for (channels=0;channels<FEATURE_COUNT;channels++)
        if (features[channels] && !strcmp(features[channels],suffix)) break;
    if (channels==FEATURE_COUNT || !line(4,msg,sizeof msg)) return -1;
    snprintf(expected,sizeof expected,"bind %s %d",generation,getpid());
    if (strcmp(msg,expected)) {
        // A parent socket and a bind line are not trusted launch evidence.
        return -1;
    }
    if (((channels&BINDING) && !peer(6)) || ((channels&UNLOCK) && !peer(9)) ||
        ((channels&MEMBERSHIP) && !typed_peer(10,SOCK_SEQPACKET)) ||
        ((channels&MANAGED_HOST) && !typed_peer(11,SOCK_SEQPACKET))) return -1;
#ifdef OC_PAIRED_HANDOFF
    policy_source=(channels&MANAGED_HOST)!=0;
    if ((channels&MANAGED_HOST) && !typed_peer(15,SOCK_SEQPACKET)) return -1;
#else
    policy_source=(channels&(MANAGED_HOST|UNLOCK))==(MANAGED_HOST|UNLOCK);
#endif
    atomic_store(&active,1);
    watch();
    return och_live()?1:-1;
}
extern uint64_t oc_login_observation(char *,uint64_t);
extern int oc_login_renewing(void);
int och_has(int feature) {
#ifdef OC_PAIRED_HANDOFF
    if (feature==UNLOCK && policy_source && !(channels&UNLOCK))
        return och_live() && oc_login_observation(NULL,0)==1;
    if (feature==256) return policy_source && och_live() && oc_login_renewing()==1;
#endif
    return och_live() && (channels&feature)==feature;
}

int och_stores_ready(uint64_t dev,uint64_t ino) {
    struct stat s;
    return och_live() && stores_initialized && (channels&MANAGED_HOST) &&
        !fstat(pins[4],&s) && (uint64_t)s.st_dev==dev && s.st_ino==ino;
}

uint64_t och_core_pid(void) { return och_live() ? (uint64_t)core : 0; }

int och_event(int event) {
    if (!generation[0]) return 0;
    if (event==0) {
        atomic_store(&active,0);
        shutdown(3,SHUT_RDWR);
        shutdown(4,SHUT_RDWR);
        return 0;
    }
    char msg[128];
    const char *name=event==1?"ready":event==2?"settled":"admissionClosed";
    if (event==3) atomic_store(&active,0);
    else if (!och_live()) return 0;
    int n=snprintf(msg,sizeof msg,"%s %s %d\n",name,generation,getpid());
    if (!send_all(3,msg,n)) atomic_store(&active,0);
    return 0;
}

#ifdef OC_PAIRED_HANDOFF
#include "projects.h"
#endif
uint64_t och_generation(char *out,uint64_t size) {
    if (!och_live() || size!=32) return 0;
    memcpy(out,generation,32);
    return 32;
}

int och_finish(void) {
    if (policy_source) {
        if (!policy_held) return och_live();
        policy_held=0;
        char msg[160],reply[160];
        int n=snprintf(msg,sizeof msg,"{\"generation\":\"%s\",\"request\":\"%lu\",\"op\":\"release\"}\n",
            generation,(unsigned long)sequence);
        if (och_live() && send_all(4,msg,n) && line(4,reply,sizeof reply)) {
            snprintf(msg,sizeof msg,"{\"generation\":\"%s\",\"request\":\"%lu\",\"released\":true}",
                generation,(unsigned long)sequence);
            if (!strcmp(msg,reply)) return och_live();
        }
        atomic_store(&active,0);
        return 0;
    }
    if (held) {
        char msg[160];
        int n=snprintf(msg,sizeof msg,"{\"generation\":\"%s\",\"request\":\"%lu\",\"finish\":true}\n",generation,(unsigned long)sequence);
        if (!send_all(4,msg,n)) atomic_store(&active,0);
        held=0;
    }
    return 0;
}

uint64_t och_query(const char *scope,uint64_t len,char *out,uint64_t size) {
    // The policy source cannot read or write grants. Do not mix protocols.
    int observe=len==1 && scope[0]=='#';
    if (observe!=policy_source) return 0;
#ifdef OC_PAIRED_HANDOFF
    if (observe && !och_has(UNLOCK)) return 0;
#endif
    if (observe) len=0;
    int bind_create=len && scope[0]=='+', resolve_create=len && scope[0]=='?';
    int create_auth=len && scope[0]=='@';
    int endpoint=bind_create || resolve_create || create_auth || (len && scope[0]=='!');
    if (!och_live() || held!=endpoint || len>32768 || size<65536 ||
        (!endpoint && !policy_held && ++sequence==0)) return 0;
    if (endpoint) { scope++; len--; }
    char prefix[160];
    int n=snprintf(prefix,sizeof prefix,"{\"generation\":\"%s\",\"request\":\"%lu\",",generation,(unsigned long)sequence);
    int batch=len && scope[0]=='[';
    const char *field=observe?(policy_held?"\"op\":\"current\"":"\"op\":\"acquire\"") :
        bind_create?"\"op\":\"bindCreate\",\"scope\":" :
        create_auth?"\"op\":\"createAuthorization\",\"scope\":" :
        resolve_create?"\"op\":\"resolveCreate\",\"scope\":" :
        endpoint?"\"op\":\"endpoint\",\"scope\":" :
        batch?"\"op\":\"lookup_all\",\"targets\":" : len?"\"scope\":" : "\"op\":\"identity\"";
    if (!send_all(4,prefix,n) || !send_all(4,field,strlen(field)) ||
        !send_all(4,scope,len) || !send_all(4,"}\n",2)) goto bad;
    held=len!=0;
    if (!line(4,out,size) || !och_live()) goto bad;
    strcat(prefix,observe?"\"policy\":" : bind_create?"\"bound\":" : create_auth?"\"authorization\":" : resolve_create?"\"session\":" :
        endpoint?"\"endpoint\":" : batch?"\"snapshots\":" : len?"\"snapshot\":" : "\"identity\":");
    size_t skip=strlen(prefix), total=strlen(out);
    if (total<=skip+1 || strncmp(out,prefix,skip) || out[total-1]!='}') goto bad;
    if (observe) policy_held=1;
    memmove(out,out+skip,total-skip-1);
    return total-skip-1;
bad:
    atomic_store(&active,0);
    return 0;
}
#else
// No supervised backend here. Never inspect, close or write to an
// inherited descriptor when the platform cannot authenticate its peer.
int och_open(const char *path) {
    return getenv("OPENCHAMBER_HANDOFF") ? -1 : standalone(path);
}
int och_live(void) { return 0; }
uint64_t och_projects(char *out,uint64_t size) { (void)out; (void)size; return 0; }
int och_watch(void) { return -1; }
int och_stirred(void) { return 0; }
int och_stores_ready(uint64_t dev,uint64_t ino) { (void)dev; (void)ino; return 0; }
int och_has(int feature) { (void)feature; return 0; }
int och_event(int event) { (void)event; return 0; }
int och_finish(void) { return 0; }
uint64_t och_core_pid(void) { return 0; }
uint64_t och_generation(char *out,uint64_t size) {
    (void)out; (void)size;
    return 0;
}
uint64_t och_query(const char *scope,uint64_t len,char *out,uint64_t size) {
    (void)scope; (void)len; (void)out; (void)size;
    return 0;
}
#endif
