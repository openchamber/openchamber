#define _GNU_SOURCE
// Both real halves of every packet channel, in the roles they have in the app.
#include "local.h"
#include "phase.h"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>
int32_t oclaunch_delivery_attach(void); int32_t oclaunch_delivery(const char *,uint64_t); void oclaunch_account_event(const char *,uint64_t);
int32_t oclaunch_prompt_attach(void); uint64_t oclaunch_prompt(const char *,uint64_t,char *,uint64_t);
int32_t ociso_check(const char *,uint64_t); int32_t ocunlock_attach(int32_t); uint64_t ocunlock_read(char *,uint64_t);
uint64_t occore_exchange(const char *,uint64_t,char *,uint64_t);
int32_t oc_wire_recv_packet(int32_t,uint8_t *,size_t), oc_wire_send_packet(int32_t,const uint8_t *,size_t), oc_wire_watch(int32_t);
int32_t oc_wire_write(int32_t,const uint8_t *,size_t), oc_wire_read(uint8_t *,size_t), oc_wire_endpoint(int32_t), oc_wire_recv(int32_t,uint8_t *,size_t), oc_wire_send(int32_t,const uint8_t *,size_t);
int32_t oc_runtime_peer(int32_t), oc_runtime_send(int32_t,const uint8_t *,size_t);
enum { MEMBER, DELIVERY, PROMPT, STATUS, HOST, EVENTS, UNLOCK, EXEC, N };
static int p[N][2];
static uint8_t big[131073], in[262144];
static void move(int from,int to){ need(dup2(from,to)==to); }
static int ready(int fd){ struct pollfd q={fd,POLLIN,0}; return poll(&q,1,5000)==1; }
static void place(int side,const int *to){ int t[N]; for(int i=0;i<N;i++) t[i]=to[i]<0?-1:fcntl(p[i][side],F_DUPFD,40); for(int i=0;i<N;i++) if(to[i]>=0){move(t[i],to[i]);} for(int i=16;i<100;i++) close(i); }
int main(void){
    signal(SIGPIPE,SIG_IGN); phase_watch("supervisor",40); phase("pairs");
    for (size_t i=0;i<sizeof big;i++) big[i]='a'+i%26;
    for (int i=0;i<20;i++) { int f=open("/dev/null",O_RDWR); need(f>=0); }
    for (int i=0;i<N;i++) need(!(i<UNLOCK?oc_packet_pair(p[i],i==MEMBER):socketpair(AF_UNIX,SOCK_STREAM,0,p[i])));
    pid_t native=fork();
    if(!native){ phase_watch("native",30); phase("attach");
        const int to[N]={10,12,13,15,11,14,9,5}; place(0,to);
        need(!ocunlock_attach(5)); need(oclaunch_delivery_attach() && oclaunch_prompt_attach());
        phase("host fd11"); need(ociso_check("the-key",7)); need(ociso_check("the-key",7)); need(!ociso_check("other",5)); need(!ociso_check("the-key",7));
        phase("delivery fd12"); for(int i=0;i<5;i++){ need(oclaunch_delivery((char*)big,131072-i)==3); }
        phase("prompt fd13"); need(oclaunch_prompt((char*)big,131072,(char*)in,65536)==65000 && !memcmp(in,big,65000));
        need(oclaunch_prompt("hi",2,(char*)in,65536)==2);
        need(!oclaunch_prompt("huge",4,(char*)in,65536)); need(!oclaunch_prompt("hi",2,(char*)in,65536));
        phase("execute fd5"); static char out[1048576]; need(occore_exchange("ping",4,out,sizeof out)==4 && !memcmp(out,"pong",4));
        phase("events fd14"); char *event=malloc(2000001); memset(event,'e',2000000); event[1999999]='\n';
        oclaunch_account_event("{}\n",3); oclaunch_account_event(event,2000000);
        phase("status fd15"); need(ready(15) && oc_packet_recv(15,in,sizeof in)==6 && !memcmp(in,"before",6));
        phase("membership fd10"); need(ready(10) && oc_packet_recv(10,in,sizeof in)==5); need(oc_packet_send(10,"key",3));
        for(int i=0;i<300;i++) need(ready(10) && oc_packet_recv(10,in,sizeof in)==100);
        _exit(0);
    }
    pid_t core=fork();
    if(!core){ phase_watch("Core",30); phase("attach");
        const int to[N]={3,6,8,9,-1,-1,5,7}; place(1,to);
        need(oc_wire_endpoint(7) && !oc_wire_endpoint(4) && (OC_PACKET==SOCK_STREAM || !oc_wire_endpoint(8)));
        need(oc_runtime_peer(9)==getppid());
        phase("delivery fd6"); int w=oc_wire_watch(6); need(w>=0);
        for(int i=0;i<5;i++){ char b=1; need(write(w,&b,1)==1 && ready(w) && read(w,&b,1)==1 && b==1);
            need(oc_wire_recv_packet(6,in,131073)==131072-i && !memcmp(in,big,131072-i)); b=3; need(oc_wire_send_packet(6,(uint8_t*)&b,1)==1); }
        phase("prompt fd8"); need(ready(8) && oc_wire_recv_packet(8,in,131073)==131072); need(oc_wire_send_packet(8,big,65000)==65000);
        need(ready(8) && oc_wire_recv_packet(8,in,131073)==2); need(oc_wire_send_packet(8,(uint8_t*)"ok",2)==2);
        need(ready(8) && oc_wire_recv_packet(8,in,131073)==4); need(oc_wire_send_packet(8,big,65536)==65536);
        need(ready(8)); need(oc_wire_recv_packet(8,in,131073)<=0);
        // The line and its end are two writes, so they can arrive apart.
        phase("execute fd7"); int got=0; while(got<5){ need(ready(7)); int n=oc_wire_recv(7,in+got,100); need(n>0); got+=n; }
        need(got==5 && !memcmp(in,"ping\n",5) && oc_wire_send(7,(uint8_t*)"pong\n",5)==5);
        phase("status fd9"); need(oc_runtime_send(9,(uint8_t*)"before",6));
        phase("membership fd3"); need(oc_wire_read(in,4)==-2); need(oc_wire_write(3,(uint8_t*)"row..",5));
        need(ready(3) && oc_wire_read(in,4)==3);
        for(int i=0;i<300;i++){ int k=0; while(!oc_wire_write(3,big,100)) { need(errno==EAGAIN && ++k<2000); poll(NULL,0,1); } }
        need(ready(3)); need(oc_wire_read(in,100)<=0);
        _exit(0);
    }
    for(int i=0;i<N;i++){ if(i!=HOST) close(p[i][0]); if(i!=HOST && i!=EVENTS) close(p[i][1]); }
    close(p[HOST][0]);
    int h=p[HOST][1], e=p[EVENTS][1];
    phase("host replies"); for (uint64_t seq=1;seq<=3;seq++){ uint64_t q; char r[15]; need(ready(h) && oc_packet_recv(h,&q,8)==8 && q==seq); memcpy(r,&q,8); memcpy(r+8,"the-key",7); need(oc_packet_send(h,r,15)); }
    phase("events"); need(ready(e) && oc_packet_recv(e,in,sizeof in)==3 && !memcmp(in,"{}\n",3));
    size_t got=0; while(got<2000000){ need(ready(e)); poll(NULL,0,3); ssize_t n=oc_packet_recv(e,in,65536); need(n>5 && n<=65536 && !in[0]); uint32_t off; memcpy(&off,in+1,4); need(off==got); got+=n-5; }
    need(got==2000000 && in[(2000000-1)%65531+5]=='\n');
    phase("wait for children"); int s; need(waitpid(native,&s,0)==native); need(!s); need(waitpid(core,&s,0)==core); need(!s); puts("joint ok");
}
uint64_t oc_login_observation(char *o,uint64_t n){(void)o;(void)n;return 0;}
