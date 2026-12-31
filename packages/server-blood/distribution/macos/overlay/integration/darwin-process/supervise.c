// Inert Core, native writer and controller for the real supervisor. Each
// role is a separate build. See supervise.sh.
#define _GNU_SOURCE
#include "process.h"
#include "../darwin-channel/local.h"
#include <dlfcn.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>

#define check(x) do { if (!(x)) { fprintf(stderr,"%s:%d: %s: %s\n",ROLE,__LINE__,#x,strerror(errno)); exit(1); } } while (0)

#if defined(ROLE_CORE)
#define ROLE "core"
static void file(const char *dir,const char *name) {
    char path[512];
    snprintf(path,sizeof path,"%s/%s",dir,name);
    int fd=open(path,O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC,0600);
    check(fd>=0 && write(fd,"{}",2)==2 && !close(fd));
}

int main(int argc,char **argv) {
    check(argc>=7);
    const char *profile=argv[4], *root=argv[5], *generation=argv[6];
    char path[512], row[512];
    struct stat s;
    snprintf(path,sizeof path,"%s/hang",root);
    // A runtime stuck before it could guard itself.
    if (!stat(path,&s)) for (;;) pause();
    void *guard=dlopen(OC_NOEXEC,RTLD_NOW);
    if (!guard) fprintf(stderr,"core: %s\n",dlerror());
    check(guard && ((pid_t (*)(void))dlsym(guard,"getpid"))()==getpid());
    pid_t pid=fork();
    if (!pid) _exit(0);
    check(pid<0);
    char *args[]={"true",NULL}, *env[]={NULL};
    check(posix_spawn(&pid,"/usr/bin/true",NULL,NULL,args,env));
    check(execve("/usr/bin/true",args,env)<0 && errno==EPERM);
    file(profile,"relay-identity.json");
    file(profile,"runtime.db");
    snprintf(path,sizeof path,"%s/run",profile);
    check(!mkdir(path,0700));
    strcat(path,"/instances");
    check(!mkdir(path,0700));
    char instance[64];
    snprintf(instance,sizeof instance,"%d-01234567-89ab-cdef-0123-456789abcdef",getpid());
    strcat(strcat(path,"/"),instance);
    check(!mkdir(path,0700));
    int n=snprintf(row,sizeof row,"%s %043d 7 %s path_eA\nN",instance,0,generation);
    check(write(4,row,n)==n && oc_packet_send(3,"membership",10) && write(4,"R",1)==1);
    // As in the real Core, attachment waits for the writer to take over.
    struct pollfd reply={3,POLLIN,0};
    char ack;
    check(poll(&reply,1,10000)==1 && oc_packet_recv(3,&ack,1)==1 && ack=='k' && write(4,"A",1)==1);
    for (;;) pause();
}

#elif defined(ROLE_NATIVE)
#define ROLE "native"
int och_open(const char *);
int och_live(void);
int och_event(int);
uint64_t och_core_pid(void);
uint64_t och_projects(char *out,uint64_t size);
uint64_t oc_login_observation(char *out,uint64_t size) { (void)out; (void)size; return 0; }
int oc_login_renewing(void) { return 0; }

int main(void) {
    check(och_open(getenv("OPENCHAMBER_DATA_DIR"))==1);
    check(och_live() && och_core_pid()>1);
    char packet[32];
    check(oc_packet_recv(10,packet,sizeof packet)==10 && !memcmp(packet,"membership",10));
    check(oc_packet_send(10,"k",1));
    och_event(1);
    // The view of confirmed projects must be readable and nothing else.
    check(pwrite(16,"x",1,0)<0 && mmap(NULL,4096,PROT_READ|PROT_WRITE,MAP_SHARED,16,0)==MAP_FAILED);
    char projects[12288], path[256];
    int seen=0;
    while (och_live()) {
        uint64_t n=och_projects(projects,sizeof projects);
        if (!seen && n && memmem(projects,n,",picked:",8)) {
            snprintf(path,sizeof path,"%s/seen",getenv("OPENCHAMBER_LOCAL_DIRECTORY"));
            check(!mkdir(path,0700));
            seen=1;
        }
        usleep(2000);
    }
    och_event(3);
    return 0;
}

#else
#define ROLE "controller"
#ifdef __APPLE__
#define BASE "/private/tmp/opencode"
#else
#define BASE "/tmp/opencode"
#endif
static char base[64], input[8192];
static pid_t supervisor;
static int in, out, control;
static size_t used;

// Test only. The product never looks a process up by number.
static int children(pid_t pids[16]) {
#ifdef __APPLE__
    int n=proc_listchildpids(supervisor,pids,16*sizeof *pids);
    return n<0?0:n;
#else
    char path[64], row[256]={0};
    snprintf(path,sizeof path,"/proc/%d/task/%d/children",supervisor,supervisor);
    FILE *f=fopen(path,"re");
    check(f);
    int n=0;
    if (fgets(row,sizeof row,f)) for (char *p=strtok(row," "); p && n<16; p=strtok(NULL," ")) pids[n++]=atoi(p);
    fclose(f);
    return n;
#endif
}

static long ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC,&t);
    return t.tv_sec*1000L+t.tv_nsec/1000000;
}

static long gone(const pid_t *pids,int n,long limit) {
    long start=ms();
    for (;;) {
        int alive=0;
        for (int i=0;i<n;i++) if (!kill(pids[i],0) || errno!=ESRCH) alive++;
        if (!alive) return ms()-start;
        if (ms()-start>limit) {
            for (int i=0;i<n;i++) if (!kill(pids[i],0)) fprintf(stderr,"survivor %d\n",pids[i]);
            exit(1);
        }
        usleep(2000);
    }
}

static int reap(void);

static int saw(const char *text,long limit) {
    long start=ms();
    while (!strstr(input,text)) {
        struct pollfd p={out,POLLIN,0};
        if (ms()-start>limit) { fprintf(stderr,"missing \"%s\" in:\n%s",text,input); return 0; }
        if (poll(&p,1,50)<=0) continue;
        ssize_t n=read(out,input+used,sizeof input-1-used);
        if (n<=0) {
            int status=reap();
            fprintf(stderr,"EOF before \"%s\", supervisor exit=%d signal=%d, after:\n%s",text,
                WIFEXITED(status)?WEXITSTATUS(status):-1,WIFSIGNALED(status)?WTERMSIG(status):0,input);
            return 0;
        }
        used+=n;
        input[used]=0;
    }
    return 1;
}

static void start(const char *managed,int hang) {
    snprintf(base,sizeof base,"%s/oc-test-XXXXXXXX",BASE);
    check(mkdtemp(base));
    const char *dirs[]={"home","root","runtime","root/hang"};
    for (int i=0;i<3+hang;i++) {
        char path[128];
        snprintf(path,sizeof path,"%s/%s",base,dirs[i]);
        check(!mkdir(path,0700));
    }
    int command[2], result[2], pairfd[2];
    check(!oc_pipe(command,0) && !oc_pipe(result,0) && !socketpair(AF_UNIX,SOCK_STREAM,0,pairfd));
    used=0;
    input[0]=0;
    fflush(NULL);
    supervisor=fork();
    check(supervisor>=0);
    if (!supervisor) {
        int fds[3]={command[0],result[1],pairfd[1]}, to[3]={0,1,3};
        for (int i=0;i<3;i++) fds[i]=fcntl(fds[i],F_DUPFD_CLOEXEC,32);
        for (int i=0;i<3;i++) check(dup2(fds[i],to[i])==to[i]);
        oc_close_from(4);
        execl(managed,managed,base,(char *)NULL);
        _exit(127);
    }
    close(command[0]); close(result[1]); close(pairfd[1]);
    in=command[1]; out=result[0]; control=pairfd[0];
}

static void finish(const char *name,long spent) {
    char command[128];
    close(in); close(out); close(control);
    // Only the directory that mkdtemp created above.
    snprintf(command,sizeof command,"rm -rf -- '%s'",base);
    check(!system(command));
    if (spent<0) printf("PASS %s\n",name);
    else printf("PASS %s: all children gone after %ld ms\n",name,spent);
}

// A supervisor that never exits must fail the run, not hang it.
static int reap(void) {
    int status;
    pid_t ended;
    for (long end=ms()+15000;!(ended=waitpid(supervisor,&status,WNOHANG)) && ms()<end;) usleep(2000);
    if (!ended) fprintf(stderr,"supervisor %d still runs after:\n%s",supervisor,input);
    check(ended==supervisor);
    return status;
}

// Darwin's status macros take the address of their argument.
static void killed(void) {
    check(!kill(supervisor,SIGKILL));
    int status=reap();
    check(WIFSIGNALED(status) && WTERMSIG(status)==SIGKILL);
}

static void generation(char text[33]) {
    char *row=strstr(input,"ready native ");
    check(row && sscanf(row,"ready native %*d %32s",text)==1);
}

static void watches(void) {
    // The exit watch must be level triggered, precede the reap and never be
    // consumed by poll. The number is ours until waitpid.
    int hold[2];
    check(!oc_pipe(hold,0));
    pid_t pid=fork();
    if (!pid) { close(hold[1]); char c; _exit(read(hold[0],&c,1)); }
    int watch=oc_exit_watch(pid);
    struct pollfd p={watch,POLLIN,0};
    check(watch>=0 && !poll(&p,1,50));
    close(hold[1]);
    for (int i=0;i<3;i++) check(poll(&p,1,2000)==1 && p.revents&POLLIN);
    check(waitpid(pid,NULL,0)==pid && poll(&p,1,0)==1);
    close(watch);
    close(hold[0]);
    // A socketpair must identify its other end, and closing must be visible
    // behind unread data.
    int s[2];
    check(!oc_packet_pair(s,0) && oc_packet_send(s[0],"x",1));
    check(oc_local_pid(s[1])==getpid() && !oc_local_lost(s[1]));
    close(s[0]);
    check(oc_local_lost(s[1]));
    close(s[1]);
    puts("PASS exit watch, peer and EOF primitives");
}

int main(int argc,char **argv) {
    check(argc==3);
    signal(SIGPIPE,SIG_IGN);
    setbuf(stdout,NULL);
    pid_t pids[16];
    char gen[40], text[128];
    int n;
    watches();

    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    close(in);
    check(reap()==0);
    finish("controller EOF",gone(pids,n,3000));

    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    killed();
    finish("supervisor SIGKILL",gone(pids,n,3000));

    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    generation(gen);
    snprintf(text,sizeof text,"revoke %s\n",gen);
    check(write(in,text,strlen(text))>0 && saw("admissionLost native",3000) && saw("exit native",3000));
    long spent=gone(pids,n,3000);
#ifdef __APPLE__
    check(write(in,"native\n",7)==7 && saw("refused",3000) && !children(pids));
#endif
    close(in);
    check(reap()==0);
    finish("revoke",spent);

    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    generation(gen);
    char dir[128];
    struct stat s;
    snprintf(dir,sizeof dir,"%s/picked",base);
    int picked=-1, foreign=open("/usr",O_RDONLY|O_DIRECTORY|O_CLOEXEC);
    check(!mkdir(dir,0700) && (picked=open(dir,O_RDONLY|O_DIRECTORY|O_CLOEXEC))>=0 && foreign>=0);
    snprintf(text,sizeof text,"project-pick %s %d\n",gen,foreign);
    check(write(in,text,strlen(text))>0 && saw("refused",3000));
    snprintf(text,sizeof text,"project-pick %s %d\n",gen,picked);
    check(write(in,text,strlen(text))>0);
    snprintf(dir,sizeof dir,"%s/root/seen",base);
    for (int i=0;i<1500 && stat(dir,&s);i++) usleep(2000);
    check(!stat(dir,&s) && !strstr(input,"admissionLost"));
    close(picked);
    close(foreign);
    close(in);
    check(reap()==0);
    finish("confirmed project reaches the writer",gone(pids,n,3000));

    // The first child in launch order is the Core.
    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    pid_t first=pids[0];
    for (int i=1;i<n;i++) if (pids[i]<first) first=pids[i];
    check(!kill(first,SIGKILL) && saw("admissionLost native",3000) && saw("exit native",3000));
    spent=gone(pids,n,3000);
    close(in);
    check(reap()==0);
    finish("Core SIGKILL",spent);

    start(argv[1],0);
    check(saw("ready native",15000) && (n=children(pids))==3);
    snprintf(text,sizeof text,"%s/profile/relay-identity.json",base);
    int fd=open(text,O_WRONLY|O_APPEND);
    check(fd>=0 && write(fd," ",1)==1 && !close(fd) && saw("admissionLost native",3000));
    spent=gone(pids,n,3000);
    close(in);
    check(reap()==0);
    finish("machine key change",spent);

    // Nothing in the Core cooperates yet. The kernel must still end it.
    start(argv[1],1);
    for (int i=0;i<500 && (n=children(pids))!=1;i++) usleep(10000);
    check(n==1);
    usleep(300000);
    killed();
    finish("supervisor SIGKILL before the Core guards itself",gone(pids,n,(atoi(argv[2])+2)*1000L));
    return 0;
}
#endif
