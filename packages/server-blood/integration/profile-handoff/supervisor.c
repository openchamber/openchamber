#define _GNU_SOURCE
#include "ochandoff/pins.h"
#include "stage.h"
#include <signal.h>
#include "../darwin-process/process.h"
#include "../darwin-channel/local.h"
#if defined(__APPLE__) && !defined(OC_LAUNCH_PROOF)
// Without a subreaper nothing can prove that a web writer has drained.
#error Darwin supports only the managed launch
#endif

// Private launcher ABI. stdin and stdout belong to a trusted controller;
// 3 is the policy authority and 4 (optional) is the disposable core observer.
static int lease=-1, policy=-1, seed=-1, core_control=-1, core_peer=-1, core_handle=-1;
static pid_t web, native, core;
static int stopping, drained, preparing, revoked, poisoned, web_ready, observe_core;
static char generation[33];
static char **web_args, **native_args, **core_args;

static void discard(int *fd) {
    if (*fd>=0) close(*fd);
    *fd=-1;
}

#include "bootstrap.h"

#include "../account-native/owner.h"
#include "binding.h"
#include "remap.h"
#define PROJECT_CONTROLLER
#include "ochandoff/projects.h"

static pid_t launch(char **args,int out,int a,int b,int c,int d) {
    if (!pinned()) exit(72);
    pid_t parent=getpid(), pid=fork();
    if (pid<0) exit(73);
    if (pid) return pid;
    if (setsid()<0 || (args!=native_args && oc_child_bind(parent)) ||
        getppid()!=parent) _exit(74);
    int null=open("/dev/null",O_RDONLY);
#ifdef __APPLE__
    // An exit watch is not inherited. The lease opens its own from the grant.
    const int core_watch=-1;
#else
    const int core_watch=core_handle;
#endif
    int map[]={null,out,2,a,b,c,d,lockfd,args==native_args?core_watch:-1,
        args==native_args && (flags&UNLOCK)?source.unlock:-1,
        args==native_args && (flags&MEMBERSHIP)?source.membership:-1,
        args==native_args && (flags&MANAGED_HOST)?isolation_peer:-1,
#ifdef OC_MANAGED_DELIVERY
        args==native_args && (flags&MANAGED_HOST)?delivery_peer:-1,
#else
        -1,
#endif
#ifdef OC_PAIRED_CORE
        args==native_args?prompt_peer:-1
#else
        -1
#endif
        ,args==native_args?account_http:-1,args==native_args?status_peer:-1
        ,args==native_args?project_peer:-1
    };
    remap_child(map);
    signal(SIGPIPE,SIG_DFL);
    char root[96];
    snprintf(root,sizeof root,"%s/root",base);
    if (args!=core_args && (setenv("OPENCHAMBER_DATA_DIR",profile,1) ||
        setenv("OPENCHAMBER_LOCAL_DIRECTORY",root,1) ||
        setenv("OPENCHAMBER_LOCAL_PROFILE",profile,1))) _exit(76);
    if (args==native_args && setenv("OPENCHAMBER_HANDOFF","1",1)) _exit(76);
    if (args!=native_args) unsetenv("OPENCHAMBER_LOCAL_TOKEN");
    unsetenv("OPENCHAMBER_LOCAL_OPENCODE_PORT");
    unsetenv("OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION");
    if (args==core_args) close(7);
    execvp(args[0],args);
    _exit(77);
}

static void event(const char *name,const char *role,pid_t pid) {
    printf("%s %s %d %s\n",name,role,pid,!strcmp(role,"web")?"-":generation);
}

static void prepare(void) {
    at("prepare");
    unsigned char bytes[16];
    if (!pinned() || oc_random(bytes,sizeof bytes)) exit(78);
    for (int i=0;i<16;i++) snprintf(generation+2*i,3,"%02x",bytes[i]);
    preparing=1;
    if (core_args) {
        int side=pair(&core_peer), events=observe_core?pair(&core_control):-1;
        core=launch(core_args,2,-1,-1,side,events);
        core_handle=oc_exit_watch(core);
        if (core_handle<0) exit(83);
        close(side);
        if (events>=0) close(events);
        event("spawn","core",core);
    }
    event("prepare","native",0);
}

static void start_native(void) {
    at("lease");
    int l=pair(&lease), p=pair(&policy);
    int binding=prepare_binding();
    at("native start");
    project_launch();
    native=launch(native_args,2,l,p,core_peer,binding);
    discard(&project_peer);
    discard(&account_http);
    discard(&status_peer);
    discard(&isolation_peer);
#ifdef OC_MANAGED_DELIVERY
    discard(&delivery_peer);
#endif
#ifdef OC_PAIRED_CORE
    discard(&prompt_peer);
#endif
    if (binding>=0) {
        close(binding);
        at("binding helper");
        serve_binding();
    }
    close(l);
    close(p);
    discard(&core_peer);
    preparing=revoked=0;
    event("spawn","native",native);
    at("grant");
    if (!pinned() || (core && !quiet(core_handle)) ||
        dprintf(lease,"grant %s %d %d %s%s%s\n",generation,native,core,profile,
            stores_initialized?" stores-v1":"",features[flags])<0 ||
        dprintf(policy,"bind %s %d\n",generation,native)<0) exit(79);
#ifdef OC_LAUNCH_PROOF
    if (at("Core attachment") || !attached_owner() || ((flags&UNLOCK) && !oc_policy_channel_open(&managed_context))) {
        stage_failed();
        withdraw();
        exit(89);
    }
#endif
    event("grant","native",native);
    stage=NULL;
}

static void stop_native(int drop) {
    withdraw();
    if (!revoked) event("admissionLost","native",native);
    revoked=1;
    if (drop) discard(&lease);
    else if (lease>=0) shutdown(lease,SHUT_WR);
}

static void command(char *s) {
    char arg[40]={0}, op[40]={0}, extra;
    int count=sscanf(s,"%39s %39s %c",op,arg,&extra);
    if (poisoned || !pinned()) { puts("refused"); return; }
    int idle=!native && !preparing && !stopping && !core && !helper && drained_children();
    if (count==1 && !strcmp(op,"web") && web_args && idle && !web) {
        int side=pair(&seed);
        web=launch(web_args,side,-1,-1,-1,-1);
        close(side);
        web_ready=drained=0;
        event("spawn","web",web);
    } else if (count==1 && !strcmp(op,"native") && idle && ((web && web_ready) || drained)) {
        if (web) {
            stopping=1;
            if (kill(web,SIGTERM)) exit(80);
        } else prepare();
    } else if (!web && drained && (preparing || (native && !revoked)) && accept_project(s)) {
        // The confirmation belongs to this controller and profile across native leases.
    } else if (count==2 && !strcmp(arg,generation) && !strcmp(op,"launch") && preparing && !web && drained) {
        start_native();
    } else if (count==2 && !strcmp(arg,generation) && native && !revoked &&
               (!strcmp(op,"revoke") || !strcmp(op,"drop"))) {
        stop_native(!strcmp(op,"drop"));
    } else { puts("refused"); return; }
    puts("ok");
}

struct buffer { char line[384]; size_t used; };
static void drain_lease(struct buffer *signals);

static void child_exit(struct buffer *signals) {
    int status;
    pid_t pid;
    while ((pid=waitpid(-1,&status,WNOHANG))>0) {
        if (pid==account_pid) { withdraw(); exit(93); }
#ifdef OC_MANAGED_OWNER
        if (pid==owner_pid) {
            owner_pid=0;
            if (native && !revoked) stop_native(0);
            continue;
        }
#endif
        if (pid==helper) {
            helper=0;
            if (native && !revoked) stop_native(0);
            if (!native && !core && !drained_children()) poisoned=1;
            continue;
        }
        if (pid==native) {
            withdraw();
            // The writer can finish during withdrawal, after the last poll.
            // Consume its final notification before publishing exit.
            drain_lease(signals);
        }
        const char *role=pid==web?"web":pid==native?"native":pid==core?"core":"unknown";
        printf("exit %s %d %s %d %d\n",role,pid,pid==web?"-":generation,
            WIFEXITED(status)?WEXITSTATUS(status):-1,WIFSIGNALED(status)?WTERMSIG(status):0);
        if (pid==web) {
            web=0;
            discard(&seed);
            // A reparented writer, an unsuccessful drain or unexpected exit
            // permanently invalidates this generation of the launcher.
            if (!stopping || status || waitpid(-1,NULL,WNOHANG)!=-1 || errno!=ECHILD) poisoned=1;
            stopping=0;
            if (!poisoned) {
                drained=1;
                prepare();
            }
        } else if (pid==native) {
            native=0;
#ifdef __APPLE__
            // Its orphans belong to launchd now. Never start a second
            // generation beside a writer that nobody can account for.
            poisoned=1;
#endif
            discard(&lease);
            discard(&policy);
            if (core_control>=0) shutdown(core_control,SHUT_WR);
            if (!helper && !core && !drained_children()) poisoned=1;
        } else if (pid==core) {
            core=0;
            discard(&core_handle);
            discard(&core_control);
            if (native) stop_native(0);
            if (preparing || (!helper && !native && (waitpid(-1,NULL,WNOHANG)!=-1 || errno!=ECHILD))) poisoned=1;
        } else poisoned=1;
    }
}

static int relay(int from,int to) {
    char buf[32768];
    ssize_t n=recv(from,buf,sizeof buf,MSG_DONTWAIT);
#ifdef __APPLE__
    // 3 and 4 came from the controller, which may share them.
    if (to==3 || to==4) return n>0 && oc_local_bounded(to,buf,n,3200)==(size_t)n;
#endif
    return n>0 && send_all(to,buf,n);
}

static void consume(int fd,struct buffer *buf,const char *bytes,ssize_t n,int final) {
    for (int i=0;i<n;i++) {
        if (buf->used>=sizeof buf->line-1 || !bytes[i]) exit(81);
        if (bytes[i]!='\n') { buf->line[buf->used++]=bytes[i]; continue; }
        buf->line[buf->used]=0;
        if (!fd) command(buf->line);
        else if (fd==seed) {
            if (!strcmp(buf->line,"READY") && !web_ready) {
                web_ready=1;
                event("ready","web",web);
            }
        } else {
            char msg[40],gen[40],tail;
            int pid;
            if (sscanf(buf->line,"%39s %39s %d %c",msg,gen,&pid,&tail)==3 &&
                native==pid && !strcmp(gen,generation)) {
                // Native may see source EOF before we reap the helper.
                if (!strcmp(msg,"admissionClosed")) {
                    if (!revoked) stop_native(0);
                    event(msg,"native",pid);
                } else if (!final && !revoked && (!strcmp(msg,"ready") || !strcmp(msg,"settled"))) {
                    event(msg,"native",pid);
                }
            }
        }
        buf->used=0;
    }
}

static void drain_lease(struct buffer *signals) {
    char bytes[256];
    while (lease>=0) {
        ssize_t n=recv(lease,bytes,sizeof bytes,MSG_DONTWAIT);
        if (n<0 && errno==EINTR) continue;
        if (n<=0) break;
        consume(lease,signals,bytes,n,1);
    }
}

static void receive(int fd,struct buffer *buf) {
    char bytes[256];
    ssize_t n;
    do { n=read(fd,bytes,sizeof bytes); } while (n<0 && errno==EINTR);
    if (n>0) {
        consume(fd,buf,bytes,n,0);
        return;
    }
    if (fd==0) { stage=NULL; withdraw(); exit(0); }
    if (fd==lease) stop_native(1);
    else discard(&seed);
    buf->used=0;
}

#define OC_ACCOUNT_FRAMES (65536u)
#define OC_ACCOUNT_EVENT (2097152u + 4096u)

static inline int forward_account_packet(const char *packet,size_t n) {
    static char record[OC_ACCOUNT_EVENT], owner[sizeof generation];
    static size_t used;
    if (!n || n>OC_ACCOUNT_FRAMES || revoked || !pinned()) return 0;
    if (!packet[0]) {
        uint32_t offset;
        if (n<=5) return 0;
        memcpy(&offset,packet+1,sizeof offset);
        packet+=5;
        n-=5;
        if (!offset) {
            used=0;
            memcpy(owner,generation,sizeof owner);
        }
        if (offset!=used || memcmp(owner,generation,sizeof owner) || n>sizeof record-used) return 0;
        memcpy(record+used,packet,n);
        used+=n;
        if (packet[n-1]!='\n') return 1;
        packet=record;
        n=used;
    }
    used=0;
    if (packet[n-1]!='\n' || memchr(packet,'\n',n-1) || memchr(packet,0,n)) return 0;
#ifdef __APPLE__
    // The controller may share this descriptor. A short record stays the last
    // thing written: the caller revokes, and no second generation follows.
    if (oc_local_bounded(3,packet,n,3200)!=n) return 0;
#else
    // FD3 is a stream: one send need not write the whole record.
    int waits=0;
    while (n) {
        ssize_t sent=oc_local_send(3,packet,n);
        if (sent>0) { packet+=sent; n-=sent; continue; }
        struct pollfd fd={3,POLLOUT,0};
        if (!sent || errno!=EAGAIN || ++waits>32 || TEMP_FAILURE_RETRY(poll(&fd,1,100))!=1 || fd.revents!=POLLOUT || !pinned()) return 0;
    }
#endif
    return 1;
}
#include "observer.h"

// Darwin poll cannot ask for a peer's close alone.
static short closed(const struct pollfd *watch) {
#ifdef __APPLE__
    return watch->fd>=0 && oc_local_lost(watch->fd);
#else
    return watch->revents;
#endif
}

int main(int argc,char **argv) {
    umask(077);
    signal(SIGPIPE,SIG_IGN);
    setbuf(stdout,NULL);
    if (stage_open()) return 66;
    at("profile claim");
    launcher=getppid();
    controller=oc_exit_watch(launcher);
#ifdef OC_LAUNCH_PROOF
    if (argc!=2 || fcntl(3,F_GETFD)<0 || oc_adopt_orphans() ||
        !claim(argv[1]) || setenv("OC_TEST_ROOT",base,1)) return 66;
    char *managed_args[]={OC_NATIVE,"--port","0",NULL};
    native_args=managed_args;
    drained=1;
    puts("claimed");
    prepare();
    start_native();
#else
    // Arguments: web ... : native ... [ :core core ... ]. A second plain
    // colon opts the test harness into an additional observer socket.
    web_args=argv+1;
    for (int i=1;i<argc;i++) if (!strcmp(argv[i],":") || !strcmp(argv[i],":core")) {
        int observer=!strcmp(argv[i],":");
        argv[i]=NULL;
        if (!native_args && observer) native_args=argv+i+1;
        else if (native_args && !core_args) {
            core_args=argv+i+1;
            observe_core=observer;
        }
        else return 64;
    }
    if (!*web_args || !native_args || !*native_args || (core_args && !*core_args)) return 64;
    if (core_args) {
        size_t count=argv+argc-core_args;
        char **args=calloc(count+2,sizeof *args);
        if (!args) return 65;
        memcpy(args,core_args,count*sizeof *args);
        args[count]=generation;
        core_args=args;
    }
    if (fcntl(3,F_GETFD)<0 || (observe_core && fcntl(4,F_GETFD)<0) ||
        oc_adopt_orphans() || !claim(getenv("OC_TEST_ROOT"))) return 66;
    puts("claimed");
#endif
    struct buffer input={0}, signals={0}, output={0};
    for (;;) {
        struct pollfd fds[]={{0,POLLIN,0},{lease,POLLIN,0},{seed,POLLIN,0},
            {policy,POLLIN,0},{policy<0 || (flags&MANAGED_HOST) || revoked?-1:3,POLLIN,0},
            {core_control,POLLIN,0},{core_control<0?-1:4,POLLIN,0},
            {flags?source.watch:-1,POLLIN,0},{flags?source.unlock:-1,POLLRDHUP,0},
            {flags?source.membership:-1,POLLRDHUP,0},
#ifdef OC_MANAGED_OWNER
            {owner_handle,POLLIN,0},
#ifdef OC_LAUNCH_PROOF
            {host_request,POLLIN|POLLRDHUP,0},
            {page_events,POLLIN,0},
#endif
#endif
        };
        if (poll(fds,sizeof fds/sizeof *fds,20)<0 && errno!=EINTR) return 82;
        fds[8].revents=closed(&fds[8]);
        fds[9].revents=closed(&fds[9]);
        if (!revoked && (fds[7].revents || ((flags&UNLOCK) && fds[8].revents) || fds[9].revents)) stop_native(0);
#ifdef OC_MANAGED_OWNER
        if (fds[10].revents && !revoked) stop_native(0);
#ifdef OC_LAUNCH_PROOF
#ifdef OC_MANAGED_UNLOCK
        if ((flags&UNLOCK) && managed_unlock_current(&source,generation)!=1) stop_native(0);
#endif
        if (flags && (!managed_current() || (fds[11].revents &&
            (fds[11].revents!=POLLIN || !ociso_reply(host_request,&source,generation))))) stop_native(0);
#endif
#endif
        if (!(flags&UNLOCK) && fds[8].revents) discard(&source.unlock);
        if (fds[12].revents && page_events>=0) activation_packet();
        if (fds[1].revents) receive(lease,&signals);
        if (fds[2].revents) receive(seed,&output);
#ifdef OC_LAUNCH_PROOF
        if (fds[3].revents && (revoked || (!(flags&UNLOCK) && (!activation_policy || source.unlock<0 || !quiet(source.unlock))) || fds[3].revents!=POLLIN ||
            !oc_policy_readable(policy))) {
#else
        if ((fds[3].revents && !relay(policy,3)) || (fds[4].revents && !relay(3,policy))) {
#endif
            discard(&policy);
            if (native && !revoked) stop_native(0);
        }
        if ((fds[5].revents && !relay(core_control,4)) || (fds[6].revents && !relay(4,core_control))) {
            discard(&core_control);
            if (native && !revoked) stop_native(0);
        }
        if (fds[0].revents) receive(0,&input);
        child_exit(&signals);
        if (lease<0) signals.used=0;
        if (seed<0) output.used=0;
        if (!pinned()) {
            poisoned=1;
            if (native && !revoked) stop_native(0);
        }
    }
}
