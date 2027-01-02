#include <git2.h>
#include <git2/sys/repository.h>
#ifdef _WIN32
#include <winfs.h>
// Only the tip list writes to a stream here, and it lives in memory.
#define FILE ocwf_stream
#define open_memstream(out,size) ocwf_memory(out,size)
#define fprintf(stream,...) ocwf_print(stream,__VA_ARGS__)
#define fclose(stream) ocwf_finish(stream)
#define ROOTED(path) ocwf_absolute(path)
#define STAMP_SIZE 192
#else
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <strings.h>
#include <signal.h>
#include <time.h>
#include <dirent.h>
#ifdef __APPLE__
#include <libproc.h>
#include <sys/proc_info.h>
#define st_ctim st_ctimespec
#endif
#define ROOTED(path) (*(path)=='/')
#define STAMP_SIZE 160
#endif

typedef struct {
    git_repository *repo;
    char *fields[9];
    int dir, lock;
} request;

static const char file[] = "git-identities.json";
static const char lock[] = "git-identities.json.lock";

request *ocrepo_new(void) {
    request *r = calloc(1,sizeof *r);
    if (!r) return NULL;
    if (git_libgit2_init() < 0) { free(r); return NULL; }
    // The first start of the library reads every system certificate. Keep it
    // started, or each look at a repository pays for that again.
    static int kept;
    if (!__atomic_exchange_n(&kept,1,__ATOMIC_ACQ_REL)) {
        git_libgit2_init();
        // Git does not hash an object again each time it reads one. Packs are
        // still verified when they arrive.
        git_libgit2_opts(GIT_OPT_ENABLE_STRICT_HASH_VERIFICATION,0);
    }
    r->dir = r->lock = -1;
    return r;
}

int ocrepo_valid(request *r) { return r != NULL; }

void ocrepo_free(request *r) {
    if (!r) return;
    if (r->lock >= 0) {
        struct stat st, owned;
        if (!fstat(r->lock,&owned) && !fstatat(r->dir,lock,&st,AT_SYMLINK_NOFOLLOW)
            && st.st_dev == owned.st_dev && st.st_ino == owned.st_ino)
            unlinkat(r->dir,lock,0);
        close(r->lock);
    }
    if (r->dir >= 0) close(r->dir);
    for (int i=0;i<9;i++) free(r->fields[i]);
    git_repository_free(r->repo);
    git_libgit2_shutdown();
    free(r);
}

uint64_t ocrepo_read(request *r,int field,unsigned char *out,uint64_t size) {
    if (field < 0 || field >= 9 || !r->fields[field]) return 0;
    size_t n = strlen(r->fields[field]);
    if (size >= n && n) memcpy(out,r->fields[field],n);
    return n;
}

static int stamp(char *dst,size_t cap,const char *root,const char *admin,const char *common) {
    struct stat a,b,c;
    if (lstat(root,&a) || !S_ISDIR(a.st_mode) || lstat(admin,&b) || !S_ISDIR(b.st_mode)
        || lstat(common,&c) || !S_ISDIR(c.st_mode)) return 0;
#ifdef _WIN32
    // ReFS identities use all 128 bits.
#define ID(s) (unsigned long long)(s).st_dev,(unsigned long long)((s).st_ino>>64),(unsigned long long)(s).st_ino
    int n = snprintf(dst,cap,"%llu:%llx.%llx/%llu:%llx.%llx/%llu:%llx.%llx",ID(a),ID(b),ID(c));
#undef ID
#else
    int n = snprintf(dst,cap,"%ju:%ju/%ju:%ju/%ju:%ju",(uintmax_t)a.st_dev,(uintmax_t)a.st_ino,
        (uintmax_t)b.st_dev,(uintmax_t)b.st_ino,(uintmax_t)c.st_dev,(uintmax_t)c.st_ino);
#endif
    return n>0 && (size_t)n<cap;
}

int ocrepo_open(request *r,const char *root) {
    if (!ROOTED(root) || r->repo || git_repository_open_ext(&r->repo,root,GIT_REPOSITORY_OPEN_NO_SEARCH,NULL)) return 0;
    const char *wd = git_repository_workdir(r->repo);
    // A bare repository has no files of its own. Its root is the folder that was opened.
    if (!wd && !git_repository_is_bare(r->repo)) return 0;
    if (wd) {
        char *actual = realpath(wd,NULL);
        int same = actual && !strcmp(actual,root);
        free(actual);
        if (!same) return 0;
    }
    r->fields[0] = realpath(git_repository_path(r->repo),NULL);
    r->fields[1] = realpath(git_repository_commondir(r->repo),NULL);
    char id[STAMP_SIZE+1];
    if (!r->fields[0] || !r->fields[1] || !stamp(id,STAMP_SIZE,root,r->fields[0],r->fields[1])) return 0;
    if (!wd) strcat(id,"-");
    r->fields[2] = strdup(id);
    return r->fields[2]!=NULL;
}

static void project_reset(request *r) {
    free(r->fields[8]);
    r->fields[8]=NULL;
}

int ocrepo_project_file(request *r,int shallow) {
    project_reset(r);
    int dir=open(r->fields[1],O_DIRECTORY|O_RDONLY|O_NOFOLLOW|O_CLOEXEC);
    if (dir<0) return 0;
    int fd=openat(dir,shallow ? "shallow" : "opencode",O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK);
    int missing=errno==ENOENT;
    close(dir);
    if (fd<0) return missing;
    struct stat st;
    int ok=!fstat(fd,&st) && S_ISREG(st.st_mode) && st.st_size>=0 && st.st_size<=(shallow ? 16777216 : 65536);
    if (ok) {
        size_t n=(size_t)st.st_size;
        char *data=r->fields[8]=calloc(n+1,1);
        ok=data && read(fd,data,n)==(ssize_t)n && !memchr(data,0,n);
    }
    close(fd);
    return ok;
}

// Each line is a full object ID. Peel annotated tags, skipping non-commit tips.
static int project_tip(git_reference *ref,void *payload) {
    git_object *object=NULL;
    int rc=git_reference_peel(&object,ref,GIT_OBJECT_ANY);
    if (!rc && git_object_type(object)==GIT_OBJECT_COMMIT) {
        char hex[GIT_OID_HEXSZ+1];
        git_oid_tostr(hex,sizeof hex,git_object_id(object));
        if (fprintf(payload,"%s\n",hex)<0) rc=-1;
    }
    git_object_free(object);
    return rc;
}

static int project_ref(git_reference *ref,void *payload) {
    // --all skips dangling symbolic refs, but missing objects still fail the walk.
    git_reference *resolved=NULL;
    int rc=0;
    if (git_reference_type(ref)==GIT_REFERENCE_SYMBOLIC) {
        rc=git_reference_resolve(&resolved,ref);
        if (rc==GIT_ENOTFOUND) rc=0;
        else if (!rc) rc=project_tip(resolved,payload);
    } else rc=project_tip(ref,payload);
    git_reference_free(resolved);
    git_reference_free(ref);
    return rc;
}

static int project_head(git_repository *repo,FILE *out) {
    git_reference *ref=NULL;
    int rc=git_repository_head(&ref,repo);
    if (!rc) rc=project_tip(ref,out);
    git_reference_free(ref);
    return rc==GIT_EUNBORNBRANCH ? 0 : rc;
}

int ocrepo_project_tips(request *r) {
    project_reset(r);
    size_t size=0;
    FILE *out=open_memstream(&r->fields[8],&size);
    if (!out) return 0;
    git_repository *main=NULL;
    git_strarray names={0};
    int ok=!git_repository_open(&main,r->fields[1]) &&
        !git_reference_foreach(main,project_ref,out) && !project_head(main,out) &&
        !git_worktree_list(&names,main);
    // --all includes detached HEADs that no branch points to.
    for (size_t i=0;ok && i<names.count;i++) {
        git_worktree *tree=NULL;
        git_repository *linked=NULL;
        ok=!git_worktree_lookup(&tree,main,names.strings[i]) &&
            !git_repository_open_from_worktree(&linked,tree) && !project_head(linked,out);
        git_repository_free(linked);
        git_worktree_free(tree);
    }
    git_strarray_dispose(&names);
    git_repository_free(main);
    return !fclose(out) && ok;
}

int ocrepo_project_parents(request *r,const char *hex) {
    project_reset(r);
    git_oid id;
    git_commit *commit=NULL;
    if (git_oid_fromstr(&id,hex) || git_commit_lookup(&commit,r->repo,&id)) return 0;
    size_t count=git_commit_parentcount(commit);
    char *data=r->fields[8]=calloc(count*(GIT_OID_HEXSZ+1)+1,1);
    for (size_t i=0;data && i<count;i++) {
        git_oid_fmt(data,git_commit_parent_id(commit,i));
        data[GIT_OID_HEXSZ]='\n';
        data+=GIT_OID_HEXSZ+1;
    }
    git_commit_free(commit);
    return data!=NULL;
}

int ocrepo_head(request *r) {
    git_reference *ref=NULL;
    if (!r->repo || git_reference_lookup(&ref,r->repo,"HEAD")) return 0;
    const char *name = git_reference_symbolic_target(ref);
    if (name) r->fields[3] = strdup(!strncmp(name,"refs/heads/",11) ? name+11 : name);
    else {
        char oid[8];
        git_oid_tostr(oid,sizeof oid,git_reference_target(ref));
        r->fields[3] = strdup(oid);
    }
    int kind = name ? 1 : 2;
    git_reference_free(ref);
    if (!r->fields[3]) return 0;
    const char *reason=NULL;
    int state=git_repository_state(r->repo);
    if (state==GIT_REPOSITORY_STATE_MERGE) reason="merge";
    if (state==GIT_REPOSITORY_STATE_REBASE || state==GIT_REPOSITORY_STATE_REBASE_INTERACTIVE ||
        state==GIT_REPOSITORY_STATE_REBASE_MERGE || state==GIT_REPOSITORY_STATE_APPLY_MAILBOX ||
        state==GIT_REPOSITORY_STATE_APPLY_MAILBOX_OR_REBASE) reason="rebase";
    if (!reason) {
        git_index *index=NULL;
        if (git_repository_index(&index,r->repo)) return 0;
        if (git_index_has_conflicts(index)) {
            if (state==GIT_REPOSITORY_STATE_CHERRYPICK || state==GIT_REPOSITORY_STATE_CHERRYPICK_SEQUENCE) reason="cherry-pick";
            if (state==GIT_REPOSITORY_STATE_REVERT || state==GIT_REPOSITORY_STATE_REVERT_SEQUENCE) reason="revert";
        }
        git_index_free(index);
    }
    if (reason && !(r->fields[4]=strdup(reason))) return 0;
    return kind;
}

static int config_path(request *r,char *dst,size_t cap) {
    if (!r->fields[1]) return 0;
    int n=snprintf(dst,cap,"%s/config",r->fields[1]);
    struct stat st;
    return n>0 && (size_t)n<cap && !lstat(dst,&st) && S_ISREG(st.st_mode);
}

// work.name reads only the common, local config. A second worktree-specific
// config could override ownership or tracking, so refuse that layout.
static int name_config(request *r,git_config **cfg) {
    char path[4096];
    struct stat st;
    if (!r->repo || !git_repository_is_worktree(r->repo) ||
        !config_path(r,path,sizeof path) || lstat(path,&st) || st.st_nlink!=1 ||
        git_config_open_ondisk(cfg,path)) return 0;
    int enabled=0;
    int rc=git_config_get_bool(&enabled,*cfg,"extensions.worktreeconfig");
    return rc==GIT_ENOTFOUND || (!rc && !enabled);
}

int ocrepo_name_valid(const char *name) {
    int valid=0;
    if (git_libgit2_init()<0) return 0;
    int ok=*name && *name!='-' && strcmp(name,"HEAD") && strlen(name)<1024 &&
        !git_branch_name_is_valid(&valid,name) && valid;
    git_libgit2_shutdown();
    return ok;
}

static int name_published(git_repository *repo,const char *branch) {
    git_reference_iterator *it=NULL;
    const char *name;
    if (git_reference_iterator_new(&it,repo)) return -1;
    int rc;
    size_t n=strlen(branch);
    while (!(rc=git_reference_next_name(&name,it))) {
        size_t len=strlen(name);
        if (!strncmp(name,"refs/remotes/",13) && len>14+n && name[len-n-1]=='/' && !strcmp(name+len-n,branch)) break;
    }
    git_reference_iterator_free(it);
    return rc==GIT_ITEROVER ? 0 : rc ? -1 : 1;
}

static int name_snapshot(request *r,git_config *cfg) {
    git_reference *head=NULL,*tip=NULL;
    if (git_reference_lookup(&head,r->repo,"HEAD")) return 0;
    const char *ref=git_reference_symbolic_target(head);
    int ok=ref && !strncmp(ref,"refs/heads/",11) && ocrepo_name_valid(ref+11) &&
        !git_reference_lookup(&tip,r->repo,ref) && git_reference_target(tip);
    if (ok) {
        char hex[GIT_OID_HEXSZ+1];
        git_oid_tostr(hex,sizeof hex,git_reference_target(tip));
        ok=(r->fields[3]=strdup(ref+11)) && (r->fields[4]=strdup(hex));
    }
    git_reference_free(head);
    git_reference_free(tip);
    if (!ok) return 0;
    const char *branch=r->fields[3];
    const char *keys[]={"description","openchamberagenttitle","openchambergeneratedprefix","openchambergeneratedname","remote"};
    for (int i=0;i<5;i++) {
        char key[1100];
        snprintf(key,sizeof key,"branch.%s.%s",branch,keys[i]);
        git_buf buf=GIT_BUF_INIT;
        int rc=git_config_get_string_buf(&buf,cfg,key);
        if (rc && rc!=GIT_ENOTFOUND) ok=0;
        if (i<3) ok=ok && (r->fields[5+i]=strdup(buf.size ? buf.ptr : ""));
        if (i==3 && buf.size && !strcmp(buf.ptr,branch)) ok=ok && (r->fields[8]=strdup("1"));
        if (i==4 && buf.size) { free(r->fields[8]); r->fields[8]=NULL; }
        git_buf_dispose(&buf);
        if (!ok) return 0;
    }
    if (r->fields[8]) {
        int published=name_published(r->repo,branch);
        if (published<0) return 0;
        if (published) { free(r->fields[8]); r->fields[8]=NULL; }
    }
    return 1;
}

int ocrepo_naming(request *r) {
    git_config *cfg=NULL;
    int ok=name_config(r,&cfg) && name_snapshot(r,cfg);
    git_config_free(cfg);
    return ok;
}

// Keep all local branch settings, including unknown keys. Refuse ambiguous
// multivars and orphan destination sections instead of merging them.
static int name_settings(git_config *cfg,const char *old,const char *name,const char *title) {
    char key[2100],src[1100],dest[1100];
    size_t a=snprintf(src,sizeof src,"branch.%s.",old);
    size_t b=snprintf(dest,sizeof dest,"branch.%s.",*name ? name : old);
    if (*name) {
        git_config_iterator *iter=NULL;
        git_config_entry *entry=NULL;
        int rc=git_config_iterator_new(&iter,cfg);
        while (!rc && !(rc=git_config_next(&entry,iter))) {
            if (!strncmp(entry->name,dest,b) && !strchr(entry->name+b,'.')) { rc=-1; break; }
            if (strncmp(entry->name,src,a) || strchr(entry->name+a,'.')) continue;
            const char *suffix=entry->name+a;
            if (entry->include_depth || !entry->value || strlen(suffix)>900) { rc=-1; break; }
            snprintf(key,sizeof key,"%s%s",dest,suffix);
            if (git_config_delete_entry(cfg,entry->name) ||
                git_config_set_string(cfg,key,entry->value)) { rc=-1; break; }
        }
        git_config_iterator_free(iter);
        if (rc!=GIT_ITEROVER) return 0;
    }
    if (*title) {
        snprintf(key,sizeof key,"%sdescription",dest);
        if (git_config_set_string(cfg,key,title)) return 0;
        snprintf(key,sizeof key,"%sopenchamberagenttitle",dest);
        if (git_config_set_string(cfg,key,title)) return 0;
    }
    return 1;
}

// Refuse indirect writes through symlinks or shared admin files, including
// the reflogs that libgit2 updates alongside the branch.
static int name_path(const char *root,const char *prefix,const char *name) {
    char path[4096];
    int n=snprintf(path,sizeof path,"%s/%s%s",root,prefix,name);
    if (n<0 || (size_t)n>=sizeof path) return 0;
    for (char *p=path+strlen(root)+1;;p++) {
        if (*p && *p!='/') continue;
        int last=!*p;
        *p=0;
        struct stat st;
        if (lstat(path,&st)) return errno==ENOENT;
        if (last) return S_ISREG(st.st_mode) && st.st_nlink==1;
        if (!S_ISDIR(st.st_mode)) return 0;
        *p='/';
    }
}

#ifndef _WIN32
// libgit2 creates an empty config.lock with 0666 less the process umask.
// The new config keeps the mode of the one it replaces, as Git does: a shared
// repository stays writable for its group. A lock held by another writer stays.
static int name_lock_mode(const char *config,const struct stat *before,struct stat *locked) {
    char path[4102];
    snprintf(path,sizeof path,"%s.lock",config);
    int fd=open(path,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
    if (fd<0) return 0;
    struct stat st;
    int ok=!fstat(fd,&st) && S_ISREG(st.st_mode) && st.st_nlink==1 && !st.st_size;
    // A disk without modes, such as exFAT, refuses this.
    if (ok) (void)!fchmod(fd,before->st_mode&0777);
    ok=ok && !lstat(path,locked) && locked->st_dev==st.st_dev && locked->st_ino==st.st_ino;
    close(fd);
    return ok;
}
#endif

int ocrepo_name_commit(request *r,const char *root,const char *name,const char *title) {
    int status=409;
    git_config *cfg=NULL;
    git_transaction *settings=NULL,*refs=NULL;
    git_reference *existing=NULL;
    git_signature *sig=NULL;
    git_reflog *history=NULL,*moved=NULL;
    request *check=NULL;
    char old[1100],dest[1100];
    if (!r->fields[3] || (*name && (!r->fields[8] || !ocrepo_name_valid(name)))) goto done;
    snprintf(old,sizeof old,"refs/heads/%s",r->fields[3]);
    snprintf(dest,sizeof dest,"refs/heads/%s",name);
    if (!name_path(r->fields[0],"","HEAD") || !name_path(r->fields[0],"logs/","HEAD") ||
        !name_path(r->fields[1],"","packed-refs") || !name_path(r->fields[1],"",old) ||
        !name_path(r->fields[1],"logs/",old) ||
        (*name && (!name_path(r->fields[1],"",dest) || !name_path(r->fields[1],"logs/",dest)))) goto done;
    char config[4096];
    struct stat before,after;
#ifndef _WIN32
    struct stat locked;
#endif
    if (!config_path(r,config,sizeof config) || lstat(config,&before) ||
        !name_config(r,&cfg) || git_config_lock(&settings,cfg) ||
#ifndef _WIN32
        !name_lock_mode(config,&before,&locked) ||
#endif
        lstat(config,&after) || before.st_dev!=after.st_dev || before.st_ino!=after.st_ino ||
        before.st_size!=after.st_size || before.st_ctim.tv_sec!=after.st_ctim.tv_sec ||
        before.st_ctim.tv_nsec!=after.st_ctim.tv_nsec ||
        git_transaction_new(&refs,r->repo) ||
        (*name && git_transaction_lock_ref(refs,dest)) ||
        git_transaction_lock_ref(refs,"HEAD") || git_transaction_lock_ref(refs,old)) goto done;
    check=ocrepo_new();
    if (!check || !ocrepo_open(check,root) || !ocrepo_naming(check)) goto done;
    for (int i=0;i<9;i++) {
        if (strcmp(r->fields[i] ? r->fields[i] : "",check->fields[i] ? check->fields[i] : "")) goto done;
    }
    git_oid oid;
    if (*name) {
        int lookup=git_reference_lookup(&existing,check->repo,dest);
        if (!lookup) { status=410; goto done; }
        if (lookup!=GIT_ENOTFOUND || git_reference_has_log(check->repo,dest)!=0) goto done;
        if (git_oid_fromstr(&oid,r->fields[4]) ||
            git_signature_now(&sig,"OpenChamber","work@localhost") ||
            git_transaction_set_target(refs,dest,&oid,sig,"work.name") ||
            git_transaction_set_symbolic_target(refs,"HEAD",dest,sig,"work.name") ||
            git_transaction_remove(refs,old)) goto done;
    }
    if (!name_settings(cfg,r->fields[3],name,title)) goto done;
    if (*name && git_reference_has_log(check->repo,old)) {
        if (git_reflog_read(&history,check->repo,old) ||
            git_reflog_read(&moved,check->repo,dest) || git_reflog_entrycount(moved)) goto done;
        for (size_t i=git_reflog_entrycount(history);i>0;i--) {
            const git_reflog_entry *entry=git_reflog_entry_byindex(history,i-1);
            if (!entry || git_reflog_append(moved,git_reflog_entry_id_new(entry),
                git_reflog_entry_committer(entry),git_reflog_entry_message(entry))) goto done;
        }
        if (git_reflog_append(moved,&oid,sig,"work.name") ||
            git_transaction_set_reflog(refs,dest,moved)) goto done;
    }
    status=500;
    if (*name && git_transaction_commit(refs)) goto done;
    // The bundled libgit2 frees the config on rollback, but detaches it
    // on commit (even if the unlock reports a write error).
    int result=git_transaction_commit(settings);
    git_config_free(cfg);
    cfg=NULL;
    if (result) goto done;
#ifndef _WIN32
    if (lstat(config,&after) || after.st_dev!=locked.st_dev ||
        after.st_ino!=locked.st_ino) goto done;
#endif
    status=200;
done:
    git_reflog_free(history);
    git_reflog_free(moved);
    git_signature_free(sig);
    git_reference_free(existing);
    ocrepo_free(check);
    git_transaction_free(refs);
    if (settings) git_transaction_free(settings);
    else git_config_free(cfg);
    return status;
}

// Delete a local branch while it still names the expected commit. libgit2
// repeats the old value check under the ref lock and refuses a checked-out
// branch. Limit config to the repository so user settings are never edited.
int ocrepo_branch_drop(request *r,const char *name,const char *hex) {
    char path[4096];
    git_oid want;
    git_config *cfg=NULL;
    git_reference *ref=NULL;
    if (!r->repo || !ocrepo_name_valid(name) || strlen(hex)!=GIT_OID_HEXSZ || git_oid_fromstr(&want,hex) ||
        !config_path(r,path,sizeof path) || git_config_open_ondisk(&cfg,path)) return 0;
    int ok=!git_repository_set_config(r->repo,cfg) &&
        !git_branch_lookup(&ref,r->repo,name,GIT_BRANCH_LOCAL) &&
        git_reference_type(ref)==GIT_REFERENCE_DIRECT &&
        git_oid_equal(git_reference_target(ref),&want) && !git_branch_delete(ref);
    git_reference_free(ref);
    git_config_free(cfg);
    return ok;
}

#ifndef _WIN32 // See tree_use.c.
static int within(const char *path,const char *root) {
    size_t n=strlen(root);
    return !strncmp(path,root,n) && (!path[n] || path[n]=='/' || !strcmp(path+n," (deleted)"));
}

// Report whether a process of this user works inside a directory: 1 for yes,
// 0 for no and -1 if the search failed. Look at working directories, open
// files, programs and mapped files. Processes of other users, of other PID
// namespaces and those that forbid inspection, such as gpg-agent, are out of
// reach. Every Linux login has some, so they cannot count as users.
static int unseen(int error) {
    return error==ENOENT || error==ESRCH || error==EACCES || error==EPERM ? 0 : -1;
}

#ifdef __linux__
static int held(int proc,const char *name,const char *root) {
    char path[4200];
    ssize_t n=readlinkat(proc,name,path,sizeof path-1);
    if (n<0) return unseen(errno);
    path[n]=0;
    return within(path,root);
}

static int process_use(int proc,const char *root) {
    const char *links[]={"cwd","root","exe"};
    for (int i=0;i<3;i++) {
        int use=held(proc,links[i],root);
        if (use) return use;
    }
    int fd=openat(proc,"fd",O_RDONLY|O_DIRECTORY|O_CLOEXEC);
    if (fd<0) return unseen(errno);
    DIR *dir=fdopendir(fd);
    if (!dir) { close(fd); return -1; }
    int use=0;
    struct dirent *item;
    while (!use && (item=readdir(dir))) if (item->d_name[0]!='.') use=held(fd,item->d_name,root);
    closedir(dir);
    if (use) return use;
    fd=openat(proc,"maps",O_RDONLY|O_CLOEXEC);
    if (fd<0) return unseen(errno);
    FILE *maps=fdopen(fd,"r");
    if (!maps) { close(fd); return -1; }
    char *line=NULL;
    size_t cap=0;
    while (!use && getline(&line,&cap,maps)>0) {
        char *path=strchr(line,'/');
        if (!path) continue;
        path[strcspn(path,"\n")]=0;
        use=within(path,root);
    }
    free(line);
    fclose(maps);
    return use;
}

int ocrepo_tree_use(const char *root) {
    DIR *all=opendir("/proc");
    if (!all) return -1;
    int use=0,seen=0;
    struct dirent *item;
    while (!use && (item=readdir(all))) {
        if (item->d_name[strspn(item->d_name,"0123456789")]) continue;
        struct stat st;
        int proc=openat(dirfd(all),item->d_name,O_RDONLY|O_DIRECTORY|O_CLOEXEC);
        if (proc<0) continue;
        if (!fstat(proc,&st) && st.st_uid==geteuid()) {
            seen=1;
            use=process_use(proc,root);
        }
        close(proc);
    }
    closedir(all);
    return use || seen ? use : -1;
}
#elif defined(__APPLE__)
static int process_use(pid_t pid,const char *root) {
    struct proc_vnodepathinfo dirs;
    errno=0;
    if (proc_pidinfo(pid,PROC_PIDVNODEPATHINFO,0,&dirs,sizeof dirs)!=(int)sizeof dirs) return unseen(errno);
    if (within(dirs.pvi_cdir.vip_path,root) || within(dirs.pvi_rdir.vip_path,root)) return 1;
    char program[PROC_PIDPATHINFO_MAXSIZE];
    if (proc_pidpath(pid,program,sizeof program)>0 && within(program,root)) return 1;
    int size=proc_pidinfo(pid,PROC_PIDLISTFDS,0,NULL,0);
    if (size<=0) return unseen(errno);
    size+=64*(int)sizeof(struct proc_fdinfo);
    struct proc_fdinfo *fds=malloc((size_t)size);
    if (!fds) return -1;
    int got=proc_pidinfo(pid,PROC_PIDLISTFDS,0,fds,size),use=got==size ? -1 : 0;
    for (int i=0;!use && i<got/(int)sizeof *fds;i++) {
        struct vnode_fdinfowithpath file;
        if (fds[i].proc_fdtype!=PROX_FDTYPE_VNODE) continue;
        if (proc_pidfdinfo(pid,fds[i].proc_fd,PROC_PIDFDVNODEPATHINFO,&file,sizeof file)==(int)sizeof file)
            use=within(file.pvip.vip_path,root);
    }
    free(fds);
    return use;
}

int ocrepo_tree_use(const char *root) {
    int size=proc_listpids(PROC_UID_ONLY,geteuid(),NULL,0);
    if (size<=0) return -1;
    size+=256*(int)sizeof(pid_t);
    pid_t *pids=malloc((size_t)size);
    if (!pids) return -1;
    int got=proc_listpids(PROC_UID_ONLY,geteuid(),pids,size),use=got<=0 || got==size ? -1 : 0;
    for (int i=0;!use && i<got/(int)sizeof *pids;i++) if (pids[i]) use=process_use(pids[i],root);
    free(pids);
    return use;
}
#else
int ocrepo_tree_use(const char *root) { (void)root; return -1; }
#endif
#endif

int ocrepo_identity(request *r,const char *global) {
    char local[4096];
    const char *path=global;
    if (!*global) {
        if (!config_path(r,local,sizeof local)) return 0;
        path=local;
    } else {
        struct stat st;
        if (!ROOTED(global)) return 0;
        if (stat(global,&st)) return errno==ENOENT;
        if (!S_ISREG(st.st_mode)) return 0;
    }
    git_config *config=NULL;
    if (git_config_open_ondisk(&config,path)) return 0;
    // Explicit --local and --global reads ignore keys supplied by include.path.
    git_config_iterator *iter=NULL;
    git_config_entry *entry=NULL;
    char *selected[2]={NULL,NULL};
    int rc=git_config_iterator_new(&iter,config);
    while (!rc && !(rc=git_config_next(&entry,iter))) {
        if (entry->include_depth) continue;
        int i=!strcmp(entry->name,"user.name") ? 0 : !strcmp(entry->name,"user.email") ? 1 : -1;
        if (i<0) continue;
        free(selected[i]);
        selected[i]=strdup(entry->value ? entry->value : "");
        if (!selected[i]) rc=-1;
    }
    for (int i=0;i<2;i++) {
        if (selected[i] && *selected[i]) {
            free(r->fields[5+i]);
            r->fields[5+i]=selected[i];
        } else free(selected[i]);
    }
    git_config_iterator_free(iter);
    git_config_free(config);
    return rc==GIT_ITEROVER;
}

#ifndef _WIN32
// libgit2 keeps the header of a section after its last entry is deleted, Git
// removes it. Drop the sections ocrepo_set emptied, under Git's own lock file.
static int identity_header(const char *line,size_t n) {
    static const char *names[]={"user","gpg","commit"};
    for (int i=0;i<3;i++) {
        size_t m=strlen(names[i]);
        if (n<m+2 || line[0]!='[' || strncasecmp(line+1,names[i],m) || line[m+1]!=']') continue;
        for (size_t k=m+2;k<n;k++) if (!strchr(" \t\r\n",line[k])) return 0;
        return 1;
    }
    return 0;
}

static void prune_empty_sections(const char *path) {
    char lock[4200];
    if (snprintf(lock,sizeof lock,"%s.lock",path)>=(int)sizeof lock) return;
    // A section left empty is harmless, so a busy file keeps it.
    int w=open(lock,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600);
    if (w<0) return;
    struct stat st;
    char *src=NULL,*dst=NULL;
    size_t n=0,out=0;
    int fd=open(path,O_RDONLY|O_NOFOLLOW|O_CLOEXEC);
    int good=fd>=0 && !fstat(fd,&st) && S_ISREG(st.st_mode) && st.st_size>0 && st.st_size<=1048576;
    if (good) {
        n=(size_t)st.st_size;
        src=malloc(n+1);
        dst=malloc(n+1);
        good=src && dst && read(fd,src,n)==(ssize_t)n;
    }
    if (fd>=0) close(fd);
    for (size_t pos=0;good && pos<n;) {
        size_t end=pos;
        while (end<n && src[end]!='\n') end++;
        if (end<n) end++;
        if (identity_header(src+pos,end-pos)) {
            size_t next=end;
            while (next<n && strchr(" \t\r\n",src[next])) next++;
            if (next==n || src[next]=='[') {
                while (next>end && src[next-1]!='\n') next--;
                pos=next;
                continue;
            }
        }
        memcpy(dst+out,src+pos,end-pos);
        out+=end-pos;
        pos=end;
    }
    good=good && out<n && !fchmod(w,st.st_mode & 0777) && write(w,dst,out)==(ssize_t)out && !fsync(w);
    if (close(w) || !good || rename(lock,path)) unlink(lock);
    free(src);
    free(dst);
}
#endif

int ocrepo_set(request *r,const char *root,const char *name,const char *email,const char *key) {
    char path[4096];
    if (!config_path(r,path,sizeof path)) return 0;
    git_config *config=NULL;
    git_transaction *tx=NULL;
    if (git_config_open_ondisk(&config,path)) return 0;
    int ok=!git_config_lock(&tx,config);
    const char *keys[]={"user.name","user.email","gpg.format","user.signingkey","commit.gpgsign"};
    const char *values[]={name,email,"ssh",key,"true"};
    for (int i=0;ok && i<5;i++) {
        if (!*name) {
            int rc=git_config_delete_multivar(config,keys[i],".*");
            ok=!rc || rc==GIT_ENOTFOUND;
        } else if (i<2 || *key) ok=!git_config_set_string(config,keys[i],values[i]);
    }
    request *check=ocrepo_new();
    if (ok) ok=check && ocrepo_open(check,root) && !strcmp(check->fields[2],r->fields[2])
        && !strcmp(check->fields[0],r->fields[0]) && !strcmp(check->fields[1],r->fields[1])
        && !git_transaction_commit(tx);
    ocrepo_free(check);
    git_transaction_free(tx);
    git_config_free(config);
#ifndef _WIN32
    if (ok && !*name) prune_empty_sections(path);
#endif
    return ok;
}

// Cooperate with the web store's exclusive lock and reclaim guard. Only
// recognize a dead local owner when the hostname is an unescaped JSON string.
static int hostname(char *name,size_t n) {
    if (gethostname(name,n) || !memchr(name,0,n) || !*name) return 0;
    return strspn(name,"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._")==strlen(name);
}

static void reclaim(int dir) {
    const char *guard="git-identities.json.lock.guard";
    int g=openat(dir,guard,O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC,0600);
    if (g<0) return;
    int fd=openat(dir,lock,O_RDONLY|O_NONBLOCK|O_NOFOLLOW|O_CLOEXEC);
    struct stat saved,now;
    if (fd>=0 && !fstat(fd,&saved) && S_ISREG(saved.st_mode)) {
        char record[1024]={0},host[256]={0},owner[256]={0};
        ssize_t size=read(fd,record,sizeof(record)-1);
        long pid=0;
        int stale=difftime(time(NULL),saved.st_mtime)>300;
        if (size>0 && size==saved.st_size) {
            if (!strcmp(record,"{\"released\":true}\n")) stale=1;
            else if (sscanf(record,"{\"pid\":%ld,\"host\":\"%255[^\"]",&pid,owner)==2
                && pid>0 && pid<=INT32_MAX && hostname(host,sizeof host) && !strcmp(host,owner))
                stale=kill((pid_t)pid,0)<0 && errno==ESRCH;
        }
        if (stale && !fstatat(dir,lock,&now,AT_SYMLINK_NOFOLLOW)
            && now.st_dev==saved.st_dev && now.st_ino==saved.st_ino) unlinkat(dir,lock,0);
    }
    if (fd>=0) close(fd);
    close(g);
    unlinkat(dir,guard,0);
}

int ocrepo_load(request *r,const char *path) {
    if (!ROOTED(path) || r->dir>=0) return 0;
    r->dir=open(path,O_DIRECTORY|O_RDONLY|O_NOFOLLOW|O_CLOEXEC);
    if (r->dir<0) return 0;
    for (int i=0;i<=100;i++) {
        r->lock=openat(r->dir,lock,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0600);
        if (r->lock>=0) break;
        if (errno!=EEXIST || i==100) return 0;
        if (i==0) reclaim(r->dir);
        usleep(20000);
    }
    char host[256]={0};
    if (hostname(host,sizeof host) && dprintf(r->lock,"{\"pid\":%ld,\"host\":\"%s\"}\n",(long)getpid(),host)<0) return 0;
    int fd=openat(r->dir,file,O_RDONLY|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK);
    if (fd<0) return errno==ENOENT ? 1 : 0;
    struct stat st;
    int ok=!fstat(fd,&st) && S_ISREG(st.st_mode) && st.st_size>0 && st.st_size<=16777216;
    if (ok) {
        size_t n=(size_t)st.st_size;
        char *data=r->fields[7]=calloc(n+1,1);
        ok=data && read(fd,data,n)==(ssize_t)n && !memchr(data,0,n);
    }
    close(fd);
    return !ok ? 0 : (st.st_mode&077) ? 3 : 2;
}

int ocrepo_save(request *r,const char *data) {
    if (r->lock<0 || strlen(data)>16777216) return 0;
    char temp[96];
    snprintf(temp,sizeof temp,".git-identities.%ld.%d.tmp",(long)getpid(),r->lock);
    int fd=openat(r->dir,temp,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0600);
    if (fd<0) return 0;
    size_t n=strlen(data);
#ifdef _WIN32
    int ok=write(fd,data,n)==(ssize_t)n && !fsync(fd);
#else
    (void)!fchmod(fd,0600); // A disk without modes refuses this.
    int ok=write(fd,data,n)==(ssize_t)n && !fsync(fd);
#endif
    if (close(fd) || !ok || renameat(r->dir,temp,r->dir,file)) {
        unlinkat(r->dir,temp,0);
        return 0;
    }
    return fsync(r->dir)==0;
}
