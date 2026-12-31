#include "guest_remove.c"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

static void folder(const char *path) { assert(!mkdir(path, 0700)); }
static void file(const char *path) {
    int fd = open(path, O_WRONLY | O_CREAT | O_EXCL, 0600);
    assert(fd >= 0);
    close(fd);
}
static int there(const char *path) {
    struct stat s;
    return !lstat(path, &s);
}

// With an argument, demo contains a mounted volume holding a keep file.
int main(int argc, char **argv) {
    char path[256];
    if (argc == 2) {
        assert(!ocguest_remove(argv[1], "demo"));
        snprintf(path, sizeof path, "%s/guest-data/demo/volume/keep", argv[1]);
        assert(there(path));
        puts("PASS: mounted volume refused, its file kept");
        return 0;
    }
    folder("profile");
    assert(ocguest_remove("profile", "demo") == 1);
    folder("profile/guest-data");
    assert(ocguest_remove("profile", "demo") == 1);
    folder("outside");
    file("outside/keep");

    const char *bad[] = {"", ".", "..", "../outside", "a/b", "Demo"};
    for (unsigned i = 0; i < sizeof bad / sizeof *bad; i++) assert(!ocguest_remove("profile", bad[i]));

    folder("profile/guest-data/other");
    file("profile/guest-data/other/keep");
    folder("profile/guest-data/demo");
    folder("profile/guest-data/demo/inner");
    folder("profile/guest-data/demo/inner/deep");
    assert(!symlink("../../../outside", "profile/guest-data/demo/link"));
    assert(!mkfifo("profile/guest-data/demo/pipe", 0600));
    for (int i = 0; i < 3000; i++) {
        snprintf(path, sizeof path, "profile/guest-data/demo/inner/item-%d", i);
        file(path);
    }
    assert(ocguest_remove("profile", "demo") == 1);
    assert(!there("profile/guest-data/demo") && there("outside/keep") && there("profile/guest-data/other/keep"));

    assert(!symlink("../../outside", "profile/guest-data/demo"));
    assert(!ocguest_remove("profile", "demo") && there("outside/keep"));
    assert(!unlink("profile/guest-data/demo"));
    assert(!symlink("profile", "alias"));
    assert(!ocguest_remove("alias", "other") && there("profile/guest-data/other/keep"));

    // 64 nested folders fit the limit, 65 do not.
    for (int depth = 64; depth <= 65; depth++) {
        int top = open("profile/guest-data", O_RDONLY | O_DIRECTORY), dir = top;
        for (int i = 0; i < depth; i++) {
            const char *name = i ? "d" : "demo";
            assert(!mkdirat(dir, name, 0700));
            int next = openat(dir, name, O_RDONLY | O_DIRECTORY);
            assert(next >= 0);
            close(dir);
            dir = next;
        }
        close(dir);
        assert(ocguest_remove("profile", "demo") == (depth == 64));
    }
#ifdef __APPLE__
    folder("profile/guest-data/locked");
    file("profile/guest-data/locked/file");
    assert(!chflags("profile/guest-data/locked/file", UF_IMMUTABLE));
    assert(!ocguest_remove("profile", "locked") && there("profile/guest-data/locked/file"));
    assert(!chflags("profile/guest-data/locked/file", 0));
    assert(ocguest_remove("profile", "locked") == 1);
#endif
    puts("PASS: scope, symlinks, sibling, 3000 entries, depth limit");
}
