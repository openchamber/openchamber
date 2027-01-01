#define _GNU_SOURCE
#include <stdint.h>
#if defined(__linux__) || defined(__APPLE__)
#include <darwin-channel/local.h>
#include <pthread.h>
#include <sqlite3.h>
#include <stdio.h>
#include <stdlib.h>

// One private supervisor grant per writer process. Never reconnect in place.
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static sqlite3 *db;
static int channel = -1, tried;
static pid_t owner;
static uint64_t serial, cookie;
// All readers drain the same socket. Keep terminal notifications even when
// another membership lookup advances the live index first.
struct completion { char id[256]; uint64_t cursor; int64_t seq; int failed; };
static struct completion events[128];
static unsigned head, count_events;
static char key[1024], path[4096], device[32], inode[32], project[256], root[4096], upstream[256];

static void invalidate(void) {
    count_events = 0;
    if (db) sqlite3_close_v2(db);
    db = NULL;
    if (channel >= 0) close(channel);
    channel = -1;
}

int32_t ocsm_reset(void) {
    pthread_mutex_lock(&lock);
    invalidate();
    pthread_mutex_unlock(&lock);
    return 0;
}

static int same(const char *s, const char *b, uint64_t n) {
    return n && strlen(s) == n && !memcmp(s,b,n);
}

static int pin(int fd, uint64_t *id) {
    return oc_local_peer(fd,OC_PACKET,OC_SIBLING) && oc_local_id(fd,id);
}

static int pinned(void) {
    struct stat s;
    uint64_t id;
    char dev[32], ino[32];
    if (getpid() != owner || !pin(channel,&id) || id != cookie ||
        lstat(path,&s) || !S_ISREG(s.st_mode) || (geteuid() && s.st_uid != geteuid())) return 0;
    snprintf(dev,sizeof dev,"%llu",(unsigned long long)s.st_dev);
    snprintf(ino,sizeof ino,"%llu",(unsigned long long)s.st_ino);
    int moved = 1;
    return !strcmp(device,dev) && !strcmp(inode,ino) &&
        sqlite3_file_control(db,"main",SQLITE_FCNTL_HAS_MOVED,&moved) == SQLITE_OK && !moved;
}

// A signal is not a loss. See ocruntimebinding/client.c.
static int ready(void) {
    struct pollfd p = {channel,POLLIN|POLLRDHUP,0};
    int status = TEMP_FAILURE_RETRY(poll(&p,1,0));
    return status == 0 ? 0 : status == 1 && p.revents == POLLIN ? 1 : -1;
}

static sqlite3_stmt *packet(const char *sql) {
    char bytes[16384];
    ssize_t n = oc_packet_recv(channel,bytes,sizeof bytes);
    sqlite3_stmt *q = NULL;
    if (n <= 0 || n > (ssize_t)sizeof bytes || memchr(bytes,0,n) ||
        sqlite3_prepare_v2(db,sql,-1,&q,NULL) != SQLITE_OK ||
        sqlite3_bind_text(q,1,bytes,(int)n,SQLITE_TRANSIENT) != SQLITE_OK ||
        sqlite3_step(q) != SQLITE_ROW) {
        sqlite3_finalize(q);
        return NULL;
    }
    return q;
}

static int text(sqlite3_stmt *q, int i, char *out, size_t cap) {
    if (sqlite3_column_type(q,i) != SQLITE_TEXT) return 0;
    const unsigned char *v = sqlite3_column_text(q,i);
    int n = sqlite3_column_bytes(q,i);
    if (!v || n <= 0 || (size_t)n >= cap || memchr(v,0,n)) return 0;
    memcpy(out,v,n);
    out[n] = 0;
    return 1;
}

// Copy only the cursor and eligibility into memory. Recheck the live row and
// its committed sequence in the same statement on every read.
#define ROOT_ROW "s.parent_id IS NULL AND s.workspace_id IS NULL AND s.time_archived IS NULL " \
    "AND s.time_suspended IS NULL AND p.time_archived IS NULL " \
    "AND s.project_id=?1 AND s.directory=?2 "
#define ACTIVE ROOT_ROW "AND (s.metadata IS NULL OR " \
    "(json_type(s.metadata)='object' AND NOT EXISTS (SELECT 1 FROM json_each(s.metadata) " \
    "WHERE key IN ('hidden','openchamber'))))"
#define JOINED " FROM session_v2 s JOIN event_sequence e ON e.aggregate_id=s.id " \
    "JOIN project p ON p.id=s.project_id WHERE e.owner_id IS NULL AND typeof(e.seq)='integer' AND e.seq>=0 AND "
#define ROWS JOINED ACTIVE
#define LEAD JOINED ROOT_ROW " AND json_valid(s.metadata) AND json_type(s.metadata,'$.openchamber.lead.at') IN ('integer','real') "

static int query(const char *sql, const char *session, int n) {
    sqlite3_stmt *q = NULL;
    int ok = sqlite3_prepare_v2(db,sql,-1,&q,NULL) == SQLITE_OK &&
        sqlite3_bind_text(q,1,upstream,-1,SQLITE_STATIC) == SQLITE_OK &&
        sqlite3_bind_text(q,2,root,-1,SQLITE_STATIC) == SQLITE_OK &&
        (!session || sqlite3_bind_text(q,3,session,n,SQLITE_STATIC) == SQLITE_OK);
    int result = ok ? sqlite3_step(q) : SQLITE_ERROR;
    sqlite3_finalize(q);
    return result;
}

static int start(const char *k, uint64_t len) {
    if (sqlite3_open(":memory:",&db) != SQLITE_OK) return 0;
    sqlite3_stmt *q = packet("SELECT json_extract(?1,'$[0]'),json_extract(?1,'$[1]'),"
        "json_extract(?1,'$[2]'),json_extract(?1,'$[3]'),json_extract(?1,'$[4]'),"
        "json_extract(?1,'$[5]'),json_extract(?1,'$[6]') WHERE json_array_length(?1)=7");
    if (!q) return 0;
    int ok = text(q,0,key,sizeof key) && same(key,k,len) && text(q,1,path,sizeof path) &&
        text(q,2,device,sizeof device) && text(q,3,inode,sizeof inode) && text(q,4,project,sizeof project) &&
        text(q,5,root,sizeof root) && text(q,6,upstream,sizeof upstream);
    sqlite3_finalize(q);
    sqlite3_close(db);
    db = NULL;
    return ok && path[0]=='/' && root[0]=='/' &&
        sqlite3_open_v2(path,&db,SQLITE_OPEN_READONLY|SQLITE_OPEN_NOFOLLOW,NULL)==SQLITE_OK && pinned() &&
        sqlite3_exec(db,"PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;"
            "CREATE TEMP TABLE live(id TEXT PRIMARY KEY,seq INTEGER,lead INTEGER,wake INTEGER,previous INTEGER);",NULL,NULL,NULL)==SQLITE_OK &&
        query("INSERT INTO live SELECT s.id,e.seq,0,0,0" ROWS,NULL,0)==SQLITE_DONE &&
        query("INSERT INTO live SELECT s.id,e.seq,1,0,0" LEAD,NULL,0)==SQLITE_DONE && ready()==0;
}

int32_t ocsm_attach(int32_t fd, const char *k, uint64_t len) {
    pthread_mutex_lock(&lock);
    int ok = 0;
    if (!tried && fd==10 && !fcntl(fd,F_SETFD,FD_CLOEXEC) && pin(fd,&cookie)) {
        tried = 1;
        channel = fd;
        owner = getpid();
        // Release the sole DB writer only after the snapshot is fully pinned.
        ok = start(k,len) && oc_packet_send(channel,k,len);
        if (!ok) invalidate();
    }
    pthread_mutex_unlock(&lock);
    return ok;
}

static int advance(void) {
    sqlite3_stmt *q = packet("SELECT json_extract(?1,'$[0]'),json_extract(?1,'$[1]'),"
        "json_extract(?1,'$[2]'),json_extract(?1,'$[3]') WHERE json_array_length(?1)=4");
    if (!q) return 0;
    char id[256], type[256];
    int64_t seq = sqlite3_column_int64(q,2);
    int ok = sqlite3_column_type(q,0)==SQLITE_INTEGER && sqlite3_column_type(q,2)==SQLITE_INTEGER &&
        seq>=0 && serial<INT64_MAX-1 && sqlite3_column_int64(q,0)==(int64_t)serial+1 &&
        text(q,1,id,sizeof id) && text(q,3,type,sizeof type);
    sqlite3_finalize(q);
    if (!ok) return 0;
    ++serial;
    if (strncmp(type,"session.",8)) return 0;
    if (strncmp(id,"ses_",4)) return 0;
    if (!strcmp(type,"session.created")) {
        return seq==0 && query("INSERT INTO live SELECT s.id,0,0,0,0" ROWS " AND s.id=?3",id,-1)==SQLITE_DONE &&
            query("INSERT INTO live SELECT s.id,0,1,0,0" LEAD " AND s.id=?3",id,-1)==SQLITE_DONE;
    }
    int started = !strcmp(type,"session.execution.started");
    const char *sql = (!strcmp(type,"session.moved") || !strcmp(type,"session.archived") ||
        !strcmp(type,"session.deleted")) ? "DELETE FROM live WHERE id=?1 AND ?2>=0" :
        started ? "UPDATE live SET seq=?2,previous=wake,wake=?3 WHERE id=?1 AND seq=?2-1" :
        "UPDATE live SET seq=?2 WHERE id=?1 AND seq=?2-1";
    q = NULL;
    ok = sqlite3_prepare_v2(db,sql,-1,&q,NULL)==SQLITE_OK &&
        sqlite3_bind_text(q,1,id,-1,SQLITE_STATIC)==SQLITE_OK &&
        sqlite3_bind_int64(q,2,seq)==SQLITE_OK &&
        (!started || sqlite3_bind_int64(q,3,(int64_t)serial+1)==SQLITE_OK) && sqlite3_step(q)==SQLITE_DONE;
    int failed = !strcmp(type,"session.execution.failed");
    if (ok && sqlite3_changes(db)==1 && (failed || !strcmp(type,"session.execution.succeeded"))) {
        if (count_events == 128) { head = (head + 1) % 128; --count_events; }
        struct completion *event = &events[(head + count_events++) % 128];
        strcpy(event->id,id);
        event->cursor = serial+1;
        event->seq = seq;
        event->failed = failed;
    }
    sqlite3_finalize(q);
    return ok;
}

// Zero capacity requests a registration fence. Never replay a DB snapshot.
uint64_t ocsm_push(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,char *out,uint64_t cap) {
    pthread_mutex_lock(&lock);
    uint64_t result = 0;
    if (!db || !same(key,k,kn) || !same(project,p,pn) || !same(root,dir,dn)) goto done;
    for (unsigned count=0; ready()==1; ++count)
        if (count>=4096 || !advance()) goto lost;
    if (!pinned() || ready()<0) goto lost;
    if (ready()!=0) goto done;
    if (!cap) { result=serial+1; goto done; }
    if (cap==1) {
        // A terminal commit can precede its membership packet. Do not put
        // that packet on the new side of a registration fence.
        if (query("SELECT 1" ROWS " AND NOT EXISTS (SELECT 1 FROM live WHERE live.id=s.id"
                  " AND live.lead=0 AND live.seq=e.seq) LIMIT 1",NULL,0)==SQLITE_DONE &&
            pinned() && ready()==0) result=serial+1;
        goto done;
    }
    while (count_events) {
        struct completion *e = &events[head];
        sqlite3_stmt *q = NULL;
        int ok = sqlite3_prepare_v2(db,
            "SELECT json_object('session',s.id,'title',substr(coalesce(s.title,''),1,256),"
            "'cursor',?4,'seq',?5,'kind',?6)" ROWS
            " AND s.id=?3 AND e.seq>=?5 AND EXISTS(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0 AND live.seq=e.seq)",
            -1,&q,NULL)==SQLITE_OK &&
            sqlite3_bind_text(q,1,upstream,-1,SQLITE_STATIC)==SQLITE_OK &&
            sqlite3_bind_text(q,2,root,-1,SQLITE_STATIC)==SQLITE_OK &&
            sqlite3_bind_text(q,3,e->id,-1,SQLITE_STATIC)==SQLITE_OK &&
            sqlite3_bind_int64(q,4,(int64_t)e->cursor)==SQLITE_OK &&
            sqlite3_bind_int64(q,5,e->seq)==SQLITE_OK &&
            sqlite3_bind_text(q,6,e->failed?"error":"ready",-1,SQLITE_STATIC)==SQLITE_OK &&
            sqlite3_step(q)==SQLITE_ROW && text(q,0,out,cap);
        sqlite3_finalize(q);
        if (!pinned() || ready()<0) goto lost;
        if (ready()!=0) goto done;
        head = (head + 1) % 128;
        --count_events;
        if (ok) { result=strlen(out); break; }
    }
    goto done;
lost:
    invalidate();
done:
    pthread_mutex_unlock(&lock);
    return result;
}

static uint64_t projection(const char *id,uint64_t n,char *out,uint64_t cap,const char *sql) {
    if (n<=4 || n>=256 || memchr(id,0,n)) return 0;
    pthread_mutex_lock(&lock);
    uint64_t size=0;
    for (unsigned count=0; db && ready()==1; ++count) {
        if (count>=4096 || !advance()) { invalidate(); break; }
    }
    sqlite3_stmt *q=NULL;
    if (db && pinned() && ready()==0 && sqlite3_prepare_v2(db,sql,-1,&q,NULL)==SQLITE_OK &&
        sqlite3_bind_text(q,1,upstream,-1,SQLITE_STATIC)==SQLITE_OK && sqlite3_bind_text(q,2,root,-1,SQLITE_STATIC)==SQLITE_OK &&
        sqlite3_bind_text(q,3,id,(int)n,SQLITE_STATIC)==SQLITE_OK && (sqlite3_bind_parameter_count(q)==3 || (sqlite3_bind_int64(q,4,(sqlite3_int64)serial+1)==SQLITE_OK &&
            sqlite3_bind_text(q,5,project,-1,SQLITE_STATIC)==SQLITE_OK)) && sqlite3_step(q)==SQLITE_ROW &&
        text(q,0,out,cap) && pinned() && ready()==0) size=strlen(out);
    sqlite3_finalize(q);
    pthread_mutex_unlock(&lock);
    return size;
}

#define LIVE_LEAD LEAD " AND s.id=?3 AND EXISTS(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=1 AND live.seq=e.seq)"
uint64_t ocsm_lead(const char *id,uint64_t n,char *out,uint64_t cap) {
    return projection(id,n,out,cap,"SELECT json_object('id',s.id,'directory',s.directory,'metadata',json(s.metadata),'seq',e.seq)" LIVE_LEAD);
}

// The two sets are disjoint. Never admit a lead through the ordinary WAIT reader.
#define AGENT_ROW "SELECT json_object('id',s.id,'directory',s.directory,'metadata',json(s.metadata),'seq',e.seq,'revision',?4,'project',?5)"
#define RUNNING_ROOT "s.parent_id IS NULL AND s.workspace_id IS NULL AND s.time_archived IS NULL " \
    "AND s.time_suspended IS NOT NULL AND p.time_archived IS NULL " \
    "AND s.project_id=?1 AND s.directory=?2 "
#define RUNNING_ACTIVE RUNNING_ROOT "AND (s.metadata IS NULL OR " \
    "(json_type(s.metadata)='object' AND NOT EXISTS (SELECT 1 FROM json_each(s.metadata) " \
    "WHERE key IN ('hidden','openchamber'))))"
// Never used for idle admission or recovery. The caller must also prove
// a live Session runner or exact managed execute in this generation.
uint64_t ocsm_running(const char *id,uint64_t n,char *out,uint64_t cap) {
    return projection(id,n,out,cap,AGENT_ROW JOINED RUNNING_ACTIVE
        " AND s.id=?3 AND EXISTS(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0 AND live.seq=e.seq)");
}
// The indexed session still has its trusted row, whatever its activity and
// cursor. A lookup that just failed can succeed later. Admits nothing.
int32_t ocsm_eligible(const char *id,uint64_t n) {
    if (n<=4 || n>=256 || memchr(id,0,n)) return 0;
    pthread_mutex_lock(&lock);
    int ok = db && pinned() && ready()>=0 &&
        query("SELECT 1" JOINED "((" ACTIVE ") OR (" RUNNING_ACTIVE ")) AND s.id=?3 AND EXISTS"
              "(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0)",id,(int)n)==SQLITE_ROW;
    pthread_mutex_unlock(&lock);
    return ok;
}
uint64_t ocsm_agent(const char *id,uint64_t n,char *out,uint64_t cap) {
    return projection(id,n,out,cap,AGENT_ROW LIVE_LEAD " UNION ALL " AGENT_ROW ROWS
        " AND s.id=?3 AND EXISTS(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0 AND live.seq=e.seq)");
}

static uint64_t read_current(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,const char *id,uint64_t n,uint64_t answer) {
    pthread_mutex_lock(&lock);
    uint64_t revision = 0;
    if (!db || !same(key,k,kn) || !pinned()) goto lost;
    int status;
    for (unsigned count=0; (status=ready())==1; ++count)
        if (count>=4096 || !advance()) goto lost;
    if (status<0) goto lost;
    if (!same(project,p,pn) || !same(root,dir,dn) || n<=4 || n>=256 || memchr(id,0,n)) goto done;
    // An answer cursor is not an admission proof. Its caller verifies a
    // live runner for a suspended row through prompt_settled.
    const char *sql = answer ?
        "SELECT 1" JOINED "((" ACTIVE ") OR (" RUNNING_ACTIVE ")) AND s.id=?3 AND EXISTS"
        "(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0 AND live.seq=e.seq)" :
        "SELECT 1" ROWS " AND s.id=?3 AND EXISTS"
        "(SELECT 1 FROM live WHERE live.id=s.id AND live.lead=0 AND live.seq=e.seq)";
    int result = query(sql,id,(int)n);
    if (result!=SQLITE_DONE && result!=SQLITE_ROW) goto lost;
    // The first turn after delivery may be the answer waking Core. Only
    // a second start in this session supersedes the pending notification.
    if (answer && result==SQLITE_ROW) {
        sqlite3_stmt *q=NULL;
        int ok=sqlite3_prepare_v2(db,"SELECT previous FROM live WHERE id=?1",-1,&q,NULL)==SQLITE_OK &&
            sqlite3_bind_text(q,1,id,(int)n,SQLITE_STATIC)==SQLITE_OK && sqlite3_step(q)==SQLITE_ROW;
        if (ok && (uint64_t)sqlite3_column_int64(q,0)>answer) result=SQLITE_DONE;
        sqlite3_finalize(q);
        if (!ok) goto lost;
    }
    if (!pinned() || ready()<0) goto lost;
    if (result==SQLITE_ROW && ready()==0) revision=serial+1;
    goto done;
lost:
    invalidate();
done:
    pthread_mutex_unlock(&lock);
    return revision;
}
uint64_t ocsm_read(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,const char *id,uint64_t n) {
    return read_current(k,kn,p,pn,dir,dn,id,n,0);
}
uint64_t ocsm_answer(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,const char *id,uint64_t n,uint64_t answer) {
    return read_current(k,kn,p,pn,dir,dn,id,n,answer);
}
#else
uint64_t ocsm_answer(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,const char *id,uint64_t n,uint64_t answer) { return 0; }
int32_t ocsm_eligible(const char *id,uint64_t n) { return 0; }
uint64_t ocsm_running(const char *id,uint64_t n,char *out,uint64_t cap) { return 0; }
uint64_t ocsm_agent(const char *id,uint64_t n,char *out,uint64_t cap) { return 0; }
int32_t ocsm_reset(void) { return 0; }
int32_t ocsm_attach(int32_t fd,const char *k,uint64_t len) { return 0; }
uint64_t ocsm_push(const char *k,uint64_t kn,const char *p,uint64_t pn,const char *dir,uint64_t dn,char *out,uint64_t cap) { return 0; }
uint64_t ocsm_lead(const char *id,uint64_t n,char *out,uint64_t cap) { return 0; }
uint64_t ocsm_read(const char *k,uint64_t kn,const char *p,uint64_t pn,
                   const char *dir,uint64_t dn,const char *id,uint64_t n) { return 0; }
#endif
