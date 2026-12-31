#pragma once
#include "../darwin-process/process.h"
// Save every source before replacing any target, including cycles and aliases.
static void remap_child(int map[static 17]) {
    for (int i=0;i<17;i++) if (map[i]>=0) {
        map[i]=fcntl(map[i],F_DUPFD_CLOEXEC,17);
        if (map[i]<0) _exit(75);
    }
    for (int i=0;i<17;i++) {
        if (map[i]<0) close(i);
        else if (dup2(map[i],i)<0) _exit(75);
    }
    if (oc_close_from(17)) _exit(75);
}
