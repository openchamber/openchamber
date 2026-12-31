#pragma once
#include <sys/mman.h>
#include <stdint.h>

// Only the supervisor has a writable mapping. Readers check the revision on
// both sides of each copy. A new native lease gets a fresh mapping.
enum { PROJECT_BYTES=12288, PROJECT_LIMIT=32 };
struct project_view {
    uint64_t revision;
    char data[PROJECT_BYTES];
};

#ifdef PROJECT_CONTROLLER
static struct project_view *projects;
static int project_peer=-1, controller=-1;
static pid_t launcher;
static struct {
    char name[NAME_MAX+1];
    int fd;
} choices[PROJECT_LIMIT];
static size_t choice_count;
static int root_confirmed;

static int project_identity(int fd,const char *name,struct stat *s) {
    struct stat visible;
    return !fstat(fd,s) && s->st_uid==geteuid() && s->st_mode==(S_IFDIR|0700) &&
        !fstatat(pins[0],name,&visible,AT_SYMLINK_NOFOLLOW) &&
        s->st_dev==visible.st_dev && s->st_ino==visible.st_ino;
}

static void publish_projects(void) {
    if (!projects) return;
    uint64_t revision=__atomic_add_fetch(&projects->revision,1,__ATOMIC_SEQ_CST);
    char *data=projects->data;
    int n=snprintf(data,PROJECT_BYTES,"%s:%llu",generation,(unsigned long long)(revision+1));
    int valid=controller>=0 && quiet(controller) && launcher==getppid() && pinned();
    // Held descriptors keep each confirmed inode from being recycled. Native
    // compares these identities with the current directory on every write.
    for (size_t i=0;valid && i<choice_count;i++) {
        struct stat s;
        if (fstat(choices[i].fd,&s)) { valid=0; break; }
        int next=snprintf(data+n,PROJECT_BYTES-n,",%s:%llu:%llu",choices[i].name,
            (unsigned long long)s.st_dev,(unsigned long long)s.st_ino);
        if (next<=0 || next>=PROJECT_BYTES-n) { valid=0; break; }
        n+=next;
    }
    if (!valid || (!choice_count && !root_confirmed)) data[0]=0;
    __atomic_add_fetch(&projects->revision,1,__ATOMIC_SEQ_CST);
}

#ifdef __APPLE__
// Darwin has no sealed memory. The view is an unlinked private file that
// native receives through a second, read-only description. The mode of an
// open description never changes, and no name leads back to the file.
static void project_launch(void) {
    if (projects) munmap(projects,sizeof *projects);
    projects=NULL;
    static const char name[]=".managed-projects";
    int dir=pins[3], reader=-1;
    int fd=openat(dir,name,O_CREAT|O_EXCL|O_RDWR|O_NOFOLLOW|O_CLOEXEC,0600);
    if (fd<0) return;
    reader=openat(dir,name,O_RDONLY|O_NOFOLLOW|O_CLOEXEC);
    struct stat ours,theirs;
    int private=!unlinkat(dir,name,0) && reader>=0 && !ftruncate(fd,sizeof *projects) &&
        !fstat(fd,&ours) && !fstat(reader,&theirs) && !ours.st_nlink &&
        ours.st_dev==theirs.st_dev && ours.st_ino==theirs.st_ino;
    void *p=private?mmap(NULL,sizeof *projects,PROT_READ|PROT_WRITE,MAP_SHARED,fd,0):MAP_FAILED;
    close(fd);
    if (p==MAP_FAILED) { discard(&reader); return; }
    projects=p;
    publish_projects();
    project_peer=reader;
}

// Opens the directory behind the controller's descriptor and proves it is
// the one the controller still holds. The path only locates it.
static int project_open(const char *number,char target[PATH_MAX]) {
    struct vnode_fdinfowithpath held,again;
    struct stat s;
    const int theirs=atoi(number), size=sizeof held;
    if (proc_pidfdinfo(launcher,theirs,PROC_PIDFDVNODEPATHINFO,&held,size)!=size) return -1;
    held.pvip.vip_path[sizeof held.pvip.vip_path-1]=0;
    int fd=open(held.pvip.vip_path,O_RDONLY|O_CLOEXEC|O_DIRECTORY|O_NOFOLLOW);
    if (fd<0) return -1;
    const struct vinfo_stat *v=&again.pvip.vip_vi.vi_stat;
    if (!fcntl(fd,F_GETPATH,target) && !fstat(fd,&s) &&
        proc_pidfdinfo(launcher,theirs,PROC_PIDFDVNODEPATHINFO,&again,size)==size &&
        v->vst_dev==(uint32_t)s.st_dev && v->vst_ino==s.st_ino) return fd;
    close(fd);
    return -1;
}
#else
static void project_launch(void) {
    if (projects) munmap(projects,sizeof *projects);
    projects=NULL;
    int fd=memfd_create("managed-projects",MFD_CLOEXEC|MFD_ALLOW_SEALING);
    if (fd<0 || ftruncate(fd,sizeof *projects)) goto done;
    struct project_view *p=mmap(NULL,sizeof *p,PROT_READ|PROT_WRITE,MAP_SHARED,fd,0);
    if (p==MAP_FAILED) goto done;
    if (fcntl(fd,F_ADD_SEALS,F_SEAL_FUTURE_WRITE|F_SEAL_GROW|F_SEAL_SHRINK|F_SEAL_SEAL)) {
        munmap(p,sizeof *p);
        goto done;
    }
    projects=p;
    publish_projects();
    char path[64];
    snprintf(path,sizeof path,"/proc/self/fd/%d",fd);
    project_peer=open(path,O_RDONLY|O_CLOEXEC);
done:
    if (fd>=0) close(fd);
}

static int project_open(const char *number,char target[PATH_MAX]) {
    char path[96];
    snprintf(path,sizeof path,"/proc/%d/fd/%s",launcher,number);
    int fd=open(path,O_RDONLY|O_CLOEXEC|O_DIRECTORY);
    if (fd<0) return -1;
    snprintf(path,sizeof path,"/proc/self/fd/%d",fd);
    ssize_t n=readlink(path,target,PATH_MAX-1);
    if (n>0) {
        target[n]=0;
        return fd;
    }
    close(fd);
    return -1;
}
#endif

static int pick_project(const char *number) {
    if (!*number || strlen(number)>9 || number[0]=='0' || strspn(number,"0123456789")!=strlen(number)) return 0;
    char target[PATH_MAX];
    int fd=project_open(number,target);
    if (fd<0) return 0;
    if (!quiet(controller)) goto refused;
    size_t prefix=strlen(base);
    if (strncmp(target,base,prefix) || target[prefix]!='/') goto refused;
    const char *name=target+prefix+1;
    if (!*name || strlen(name)>NAME_MAX || strpbrk(name,"/\\,:\r\n") ||
        !strcmp(name,".") || !strcmp(name,"..") || !strcmp(name,"opencode")) goto refused;
    struct stat s,other;
    if (!project_identity(fd,name,&s)) goto refused;
    for (int i=0;i<5;i++) {
        if (fstat(pins[i],&other)) goto refused;
        if (s.st_dev==other.st_dev && s.st_ino==other.st_ino) {
            close(fd);
            if (i!=2 || strcmp(name,"root")) return 0;
            root_confirmed=1;
            return 1;
        }
    }
    for (size_t i=0;i<choice_count;i++) {
        if (fstat(choices[i].fd,&other)) goto refused;
        if (s.st_dev==other.st_dev && s.st_ino==other.st_ino) {
            close(fd);
            if (strcmp(choices[i].name,name)) return 0;
            return 1;
        }
        if (!strcmp(choices[i].name,name)) {
            // The person picked the directory that now has this name.
            close(choices[i].fd);
            choices[i].fd=fd;
            return 1;
        }
    }
    if (choice_count==PROJECT_LIMIT || !quiet(controller)) goto refused;
    strcpy(choices[choice_count].name,name);
    choices[choice_count++].fd=fd;
    return 1;
refused:
    close(fd);
    return 0;
}

static void clear_projects(void) {
    while (choice_count) discard(&choices[--choice_count].fd);
    root_confirmed=0;
}

static int accept_project(const char *line) {
    if (!pinned() || controller<0 || !quiet(controller) || launcher!=getppid()) return 0;
    char command[96];
    snprintf(command,sizeof command,"project-clear %s",generation);
    if (!strcmp(line,command)) {
        clear_projects();
    } else {
        snprintf(command,sizeof command,"project-pick %s ",generation);
        if (!strncmp(line,command,strlen(command))) {
            if (!pick_project(line+strlen(command))) return 0;
        } else {
            // A cold supervisor starts empty. Validate the entire set through
            // the normal picker before publishing even its first directory.
            snprintf(command,sizeof command,"project-restore %s ",generation);
            if (choice_count || root_confirmed || strncmp(line,command,strlen(command))) return 0;
            char numbers[10*(PROJECT_LIMIT+1)];
            if (strlen(line+strlen(command))>=sizeof numbers) return 0;
            strcpy(numbers,line+strlen(command));
            char *rest=numbers;
            while (rest) {
                size_t before=choice_count+root_confirmed;
                if (!pick_project(strsep(&rest,",")) || choice_count+root_confirmed!=before+1) {
                    clear_projects();
                    return 0;
                }
            }
        }
    }
    publish_projects();
    return 1;
}
#else
#ifdef __APPLE__
static int project_view_fd(void) {
    struct stat s;
    int mode=fcntl(16,F_GETFL);
    return mode>=0 && (mode&O_ACCMODE)==O_RDONLY && !fstat(16,&s) && S_ISREG(s.st_mode) &&
        !s.st_nlink && s.st_uid==geteuid() && s.st_size==sizeof(struct project_view);
}
static int project_sealed(void) { return project_view_fd(); }
#else
static int project_view_fd(void) { return fcntl(16,F_GET_SEALS)>=0; }
static int project_sealed(void) {
    return fcntl(16,F_GET_SEALS)==(F_SEAL_FUTURE_WRITE|F_SEAL_GROW|F_SEAL_SHRINK|F_SEAL_SEAL);
}
#endif

uint64_t och_projects(char *out,uint64_t size) {
    if (!och_live() || size!=PROJECT_BYTES || !project_sealed()) return 0;
    struct project_view view;
    uint64_t before,after;
    if (pread(16,&before,sizeof before,0)!=sizeof before || !before || (before&1) ||
        pread(16,&view,sizeof view,0)!=sizeof view || view.revision!=before ||
        pread(16,&after,sizeof after,0)!=sizeof after || before!=after ||
        strncmp(view.data,generation,32) || view.data[32]!=':' || !och_live()) return 0;
    size_t len=strnlen(view.data,size);
    if (len>=size) return 0;
    memcpy(out,view.data,len);
    return len;
}
#endif
