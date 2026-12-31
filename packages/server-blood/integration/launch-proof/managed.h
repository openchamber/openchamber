#pragma once
#include <inttypes.h>
#include "identity.h"
#include "../profile-handoff/policy-owner.h"
#include "../isolation-source/isolation.h"

static int host_request=-1, identity_watch=-1;
static char registered_instance[64], registered_machine[44];
static char registered_project[144], managed_root[96];
static struct oc_policy_context managed_context;

static int owned_lock(void) {
    struct stat held, expected;
    return pinned() && !fstat(lockfd,&held) && !fstat(pins[6],&expected) &&
        held.st_dev==expected.st_dev && held.st_ino==expected.st_ino &&
        flock(pins[6],LOCK_EX|LOCK_NB)<0 && errno==EWOULDBLOCK &&
        !flock(lockfd,LOCK_EX|LOCK_NB);
}

static int registration(int fd,pid_t pid,struct launch_proof *proof) {
    // The owner writes one bounded PIPE_BUF record before the ready byte.
    char row[320], echoed[33], tail;
    size_t i=0;
    while (i<sizeof row-1) {
        if (read(fd,row+i,1)!=1 || !row[i]) return 0;
        if (row[i]=='\n') break;
        i++;
    }
    if (i==sizeof row-1) return 0;
    row[i]=0;
    if (sscanf(row,"%63[0-9a-f-] %43[A-Za-z0-9_-] %" SCNu64 " %32[0-9a-f] %143[A-Za-z0-9_-]%c",
               registered_instance,registered_machine,&proof->epoch,echoed,registered_project,&tail)!=5 ||
        strncmp(registered_project,"path_",5) || !registered_project[5] ||
        !proof->epoch || strcmp(echoed,generation) || strlen(registered_machine)!=43) return 0;
    char prefix[24];
    int n=snprintf(prefix,sizeof prefix,"%d-",pid);
    if (strncmp(registered_instance,prefix,n) || strlen(registered_instance)!=n+36U) return 0;
    proof->instance=registered_instance;
    proof->machine=registered_machine;
    proof->runtime="opencode";
    proof->space="";
    return 1;
}

static int managed_current(void) {
    return owned_lock() && identity_watch>=0 && quiet(identity_watch) &&
        ociso_current(&source,generation);
}

int trusted_launch(const char *path,const char *gen,struct launch_proof *proof) {
    if (!preparing || !drained || web || native || core || helper || poisoned ||
        strcmp(path,profile) || strcmp(gen,generation) || !owned_lock()) return -1;
    // Build the child environment from pinned paths. Never forward provider,
    // account, module-loader or runtime override variables.
    static const char *keys[]={"HOME","USERPROFILE","XDG_CONFIG_HOME","XDG_DATA_HOME",
        "XDG_CACHE_HOME","XDG_STATE_HOME","XDG_RUNTIME_DIR","OPENCHAMBER_DATA_DIR",
        "OPENCODE_CONFIG_DIR","TMPDIR"};
    static const char *dirs[]={"home","home","config","data","cache","state","runtime",
        "profile","opencode","runtime"};
    char values[10][128],*env[12]={"PATH=/nonexistent"};
    for (int i=0;i<10;i++) {
        snprintf(values[i],sizeof values[i],"%s=%s/%s",keys[i],base,dirs[i]);
        env[i+1]=values[i];
    }
    char key[128],directory[192],database[224];
    snprintf(managed_root,sizeof managed_root,"%s/root",base);
    char *args[]={OC_BUN,"--no-env-file","--no-install",OC_RUNTIME,profile,managed_root,generation,
#ifdef OC_MANAGED_UNLOCK
        "account-endpoint",
#ifdef OC_PAIRED_CORE
        "paired-core",
#ifdef OC_PROMPT_OWNER
        "prompt-owner",
#endif
#endif
#endif
        NULL};
    if (start_owner(proof,args,env)!=1 || !owned_lock()) return -1;
    snprintf(key,sizeof key,"%s/relay-identity.json",profile);
    snprintf(directory,sizeof directory,"%s/run/instances/%s",profile,registered_instance);
    snprintf(database,sizeof database,"%s/runtime.db",profile);
    at("identity watch");
    identity_watch=watch_identity(key,directory,database);
    if (identity_watch<0 || at("Core placement") || !ociso_pin(proof,generation,owner_handle)) return -1;
    at("isolation channel");
    int pairfd[2];
    if (oc_packet_pair(pairfd,0)) return -1;
    host_request=pairfd[0];
    isolation_peer=pairfd[1];
    managed_context=(struct oc_policy_context){
        .profile=profile,.root=managed_root,.project=registered_project,
        .generation=generation,.launch=proof
    };
    return 1;
}

static int attached_owner(void) {
    struct pollfd ack[]={{source.watch,POLLIN,0},{owner_handle,POLLIN,0},{identity_watch,POLLIN,0}};
    char marker;
    return poll(ack,3,10000)==1 && ack[0].revents==POLLIN &&
        read(source.watch,&marker,1)==1 && marker=='A' && managed_current();
}
