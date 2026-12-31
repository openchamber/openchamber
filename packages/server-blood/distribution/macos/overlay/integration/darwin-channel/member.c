// Membership between the real Core writer on fd 3 and the reader on fd 10.
// Run in a fresh directory. It creates runtime.db there.
#define _GNU_SOURCE
#include "local.h"
#include "phase.h"
#include <sqlite3.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/wait.h>
int32_t ocsm_attach(int32_t,const char *,uint64_t);
uint64_t ocsm_read(const char *,uint64_t,const char *,uint64_t,const char *,uint64_t,const char *,uint64_t);
int32_t oc_wire_write(int32_t,const uint8_t *,size_t), oc_wire_read(uint8_t *,size_t), oc_wire_stat(const char *,size_t,uint64_t *,size_t);
static char DB[1024];
static void sql(const char *q){ sqlite3 *d; need(sqlite3_open(DB,&d)==0); char *e=0; if(sqlite3_exec(d,q,0,0,&e)) { fprintf(stderr,"%s\n",e); _exit(1);} sqlite3_close(d); }
static int ready(int fd){ struct pollfd q={fd,POLLIN,0}; return poll(&q,1,5000)==1; }
#define READ(id) ocsm_read("key",3,"path_p",6,"/r",2,id,strlen(id))
int main(void){ int p[2],g[2]; phase_watch("supervisor",20); phase("database"); need(getcwd(DB,1000)); strcat(DB,"/runtime.db"); for(int i=0;i<20;i++) need(open("/dev/null",O_RDWR)>=0);
  sql("PRAGMA journal_mode=WAL; CREATE TABLE project(id TEXT,time_archived INTEGER); CREATE TABLE session_v2(id TEXT,project_id TEXT,directory TEXT,parent_id TEXT,workspace_id TEXT,time_archived INTEGER,time_suspended INTEGER,metadata TEXT,title TEXT); CREATE TABLE event_sequence(aggregate_id TEXT,owner_id TEXT,seq INTEGER);"
      "INSERT INTO project VALUES('up',NULL); INSERT INTO session_v2 VALUES('ses_a','up','/r',NULL,NULL,NULL,NULL,NULL,'t'); INSERT INTO event_sequence VALUES('ses_a',NULL,4);");
  need(!oc_packet_pair(p,1) && !pipe(g)); pid_t n=fork();
  if(!n){ phase_watch("native",15); phase("attach"); char c; int s=fcntl(p[0],F_DUPFD,40); need(dup2(s,10)==10); close(s); close(p[0]); close(p[1]); need(ready(10)); need(ocsm_attach(10,"key",3)); need(read(g[0],&c,1)==1);
    phase("read events"); need(READ("ses_a")==2); need(!READ("ses_b")); need(read(g[0],&c,1)==1); need(READ("ses_a")==3); need(read(g[0],&c,1)==1); need(!READ("ses_a")); need(!READ("ses_a")); _exit(0); }
  pid_t core=fork(); if(!core){ phase_watch("Core",15); phase("register"); uint8_t b[64]; uint64_t id[2]; char row[2048]; int s=fcntl(p[1],F_DUPFD,40); need(dup2(s,3)==3); close(s); close(p[0]); close(p[1]);
    need(oc_wire_stat(DB,strlen(DB)+1,id,2)); int k=snprintf(row,sizeof row,"[\"key\",\"%s\",\"%llu\",\"%llu\",\"path_p\",\"/r\",\"up\"]",DB,(unsigned long long)id[0],(unsigned long long)id[1]);
    need(oc_wire_write(3,(uint8_t*)row,k)); need(ready(3) && oc_wire_read(b,4)==3 && !memcmp(b,"key",3));
    phase("write events"); sql("UPDATE event_sequence SET seq=5"); need(oc_wire_write(3,(uint8_t*)"[1,\"ses_a\",5,\"session.updated\"]",31)); need(write(g[1],"1",1)==1); poll(0,0,100);
    sql("UPDATE event_sequence SET seq=6"); need(oc_wire_write(3,(uint8_t*)"[2,\"ses_a\",6,\"session.updated\"]",31)); need(write(g[1],"1",1)==1); poll(0,0,100);
    need(oc_wire_write(3,(uint8_t*)"[3,\"ses_a\",7,\"session.updated\"]",31)); close(3); need(write(g[1],"1",1)==1); _exit(0); }
  phase("wait for children"); close(p[0]); close(p[1]); int s; need(waitpid(core,&s,0)==core && !s); need(waitpid(n,&s,0)==n && !s); puts("member ok"); return 0; }
