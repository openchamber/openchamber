#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winternl.h>
#include <git2.h>
#include <winfs.h>

extern uint32_t ocdl_private_dir(uint64_t dir, const uint8_t *name, uint64_t size);

static int mkdirat(int dir, const char *name, int mode) {
    (void)mode;
    return ocdl_private_dir(dir, (const uint8_t *)name, strlen(name)) ? -1 : 0;
}

static int beneath(int parent, const char *name, int flags) {
    return openat(parent, name, flags | O_NOFOLLOW);
}

#include "clone_checkout.h"

// A plain checkout needs no external Git process. Inspect the new index
// before publishing. Any uncertainty goes through the full setup path.
static int plain_checkout(git_repository *repo) {
    git_index *index = NULL;
    git_odb *odb = NULL;
    int plain = !git_repository_index(&index, repo) && !git_repository_odb(&odb, repo);
    for (size_t i = 0; plain && i < git_index_entrycount(index); ++i) {
        const git_index_entry *entry = git_index_get_byindex(index, i);
        const char *filter = NULL;
        size_t size;
        git_object_t type;
        if (!entry || entry->mode == GIT_FILEMODE_COMMIT || !_stricmp(entry->path, ".lfsconfig") ||
            git_attr_get(&filter, repo, GIT_ATTR_CHECK_INDEX_ONLY | GIT_ATTR_CHECK_NO_SYSTEM, entry->path, "filter") ||
            (GIT_ATTR_HAS_VALUE(filter) && !strcmp(filter, "lfs")) ||
            git_odb_read_header(&size, &type, odb, &entry->id) || type != GIT_OBJECT_BLOB) {
            plain = 0;
        } else if (size <= 1024) {
            git_blob *blob = NULL;
            if (git_blob_lookup(&blob, repo, &entry->id)) { plain = 0; break; }
            const char *text = git_blob_rawcontent(blob);
            while (size && (unsigned char)*text <= ' ') { ++text; --size; }
            static const char marker[] = "version https://git-lfs.github.com/spec/v1";
            if (size >= sizeof marker - 1 && !memcmp(text, marker, sizeof marker - 1)) plain = 0;
            git_blob_free(blob);
        }
    }
    git_odb_free(odb);
    git_index_free(index);
    return plain;
}

// libgit2 reopens the stage by name. Deny rename/delete on every directory
// in that path, checking each pin against the handle-relative traversal.
struct pins {
    int *fds;
    size_t count;
};

static int pin_dir(struct pins *pins, int parent, const char *name, const char *path) {
    int fd = ocwf_pin(path);
    if (fd < 0) return -1;
    pins->fds[pins->count++] = fd;
    struct stat held, child;
    if (fstat(fd, &held) || !S_ISDIR(held.st_mode)) return -1;
    if (parent >= 0 && (fstatat(parent, name, &child, AT_SYMLINK_NOFOLLOW) ||
        held.st_dev != child.st_dev || held.st_ino != child.st_ino)) return -1;
    return fd;
}

static int directory(struct pins *pins, int parent, char *path, size_t start) {
    for (char *part = path + start; *part;) {
        char *end = strchr(part, '/');
        if (end) *end = 0;
        parent = pin_dir(pins, parent, part, path);
        if (parent < 0 || !end) break;
        *end = '/';
        part = end + 1;
    }
    return parent;
}

// Some filesystems lack FileDispositionInfoEx. Retry only an unsupported
// class, on the same handle. Never follow a link while removing the stage.
static int discard_entry(int parent, const char *name, unsigned depth, const struct stat *stage) {
    WCHAR text[256];
    int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, text, 256);
    if (!depth || n < 2 || strpbrk(name, "\\/:") || !strcmp(name, ".") || !strcmp(name, "..")) return 0;
    UNICODE_STRING leaf = { (USHORT)((n - 1) * 2), (USHORT)(n * 2), text };
    OBJECT_ATTRIBUTES at;
    InitializeObjectAttributes(&at, &leaf, OBJ_CASE_INSENSITIVE, (HANDLE)(intptr_t)parent, NULL);
    IO_STATUS_BLOCK io;
    HANDLE h;
    NTSTATUS status = NtCreateFile(&h, DELETE | FILE_GENERIC_READ | SYNCHRONIZE, &at, &io, NULL, 0,
        FILE_SHARE_READ | FILE_SHARE_WRITE, FILE_OPEN, FILE_OPEN_REPARSE_POINT | FILE_SYNCHRONOUS_IO_NONALERT, NULL, 0);
    if (status < 0) return 0;
    FILE_ATTRIBUTE_TAG_INFO tag;
    int ok = GetFileInformationByHandleEx(h, FileAttributeTagInfo, &tag, sizeof tag);
    if (ok && stage) {
        struct stat now;
        ok = !fstat((int)(intptr_t)h, &now) && S_ISDIR(now.st_mode) &&
            now.st_dev == stage->st_dev && now.st_ino == stage->st_ino;
    } else if (ok && (tag.FileAttributes & FILE_ATTRIBUTE_DIRECTORY) && !(tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) {
        int copy = dup((int)(intptr_t)h);
        DIR *dir = copy < 0 ? NULL : fdopendir(copy);
        if (!dir && copy >= 0) close(copy);
        ok = dir != NULL;
        while (ok) {
            errno = 0;
            struct dirent *entry = readdir(dir);
            if (!entry) { ok = !errno; break; }
            if (!strcmp(entry->d_name, ".") || !strcmp(entry->d_name, "..")) continue;
            ok = discard_entry(copy, entry->d_name, depth - 1, NULL);
        }
        if (dir) closedir(dir);
    }
    if (ok) {
        DWORD flags = 1 | 2 | 0x10; // DELETE, POSIX semantics, ignore read-only
        ok = SetFileInformationByHandle(h, (FILE_INFO_BY_HANDLE_CLASS)21, &flags, sizeof flags);
        if (!ok) {
            DWORD error = GetLastError();
            if (error == ERROR_INVALID_PARAMETER || error == ERROR_NOT_SUPPORTED || error == ERROR_INVALID_FUNCTION ||
                error == ERROR_CALL_NOT_IMPLEMENTED) {
                FILE_DISPOSITION_INFO info = { TRUE };
                ok = SetFileInformationByHandle(h, FileDispositionInfo, &info, sizeof info);
            }
        }
    }
    CloseHandle(h);
    return ok;
}

static int publish(struct pins *pins, int src, int parent, const char *path, const char *leaf,
                   const char *origin, struct clone_settings settings) {
    struct stat st;
    if (!fstatat(parent, leaf, &st, AT_SYMLINK_NOFOLLOW)) return 409;
    if (errno != ENOENT) return 403;
    char stage[OCWF_PATH], peer[OCWF_PATH], work[OCWF_PATH];
    if (strlen(path) + 32 >= sizeof stage) return 403;
    snprintf(stage, sizeof stage, "%s%s.oc-clone-XXXXXX", path, path[strlen(path)-1] == '/' ? "" : "/");
    if (!mkdtemp(stage)) return 403;
    size_t before = pins->count;
    int temp = pin_dir(pins, parent, strrchr(stage, '/') + 1, stage);
    int result = 403;
    int owned = temp >= 0 && !fstat(temp, &st) && st.st_uid == geteuid() && !(st.st_mode & 077);
    if (owned) {
        snprintf(peer, sizeof peer, "%s/peer.git", stage);
        snprintf(work, sizeof work, "%s/work", stage);
        result = 500;
        if ((src < 0 || peer_copy(src, peer)) && git_libgit2_init() >= 0) {
            git_repository *repo = NULL;
            int rc = configured_checkout(&repo, peer, work, origin, src >= 0, settings);
            int plain = !rc && plain_checkout(repo);
            git_repository_free(repo);
            git_libgit2_shutdown();
            if (rc == 400 || rc == 422) result = rc;
            if (!rc) {
                if (!renameat2(temp, "work", parent, leaf, RENAME_NOREPLACE)) result = plain ? 201 : 200;
                else if (errno == EEXIST) result = 409;
            }
        }
        if (src >= 0) discard_entry(temp, "peer.git", 72, NULL);
        if (result != 200 && result != 201) discard_entry(temp, "work", 256, NULL);
    }
    while (pins->count > before) close(pins->fds[--pins->count]);
    if (owned) discard_entry(parent, strrchr(stage, '/') + 1, 1, &st);
    return result;
}

static int child_path(const char *root, const char *path) {
    size_t n = strlen(root);
    return ocwf_absolute(path) && !strchr(path, '\\') && !strncmp(root, path, n) &&
        (n == 3 || path[n] == '/') && path[n + (n != 3)];
}

int64_t oc_file_clone(const char *root, uint64_t dev, uint64_t inode, const char *source, const char *destination,
                      const char *approved, const char *name, const char *email, int32_t global,
                      const char *mode, const char *user, const char *secret, const char *operation) {
    int local = ocwf_absolute(source);
    if (!ocwf_absolute(root) || !child_path(root, destination) || (local && !child_path(root, source))) return 403;
    size_t n = strlen(root), start = n + (n != 3);
    struct pins pins = { calloc(strlen(destination) + (local ? strlen(source) : 0) + 2, sizeof(int)), 0 };
    char *path = strdup(destination), *from = local ? strdup(source) : NULL;
    int result = 403, src = -1;
    if (!pins.fds || !path || (local && !from)) goto done;
    char drive[] = { root[0], ':', '/', 0 };
    int base = pin_dir(&pins, -1, NULL, drive);
    if (base < 0) goto done;
    path[n] = 0;
    base = directory(&pins, base, path, 3);
    path[n] = destination[n];
    struct stat st;
    if (base < 0 || fstat(base, &st) || st.st_dev != dev || st.st_ino != inode) goto done;
    if (local) {
        src = directory(&pins, base, from, start);
        if (src < 0) goto done;
        int git = beneath(src, ".git", O_DIRECTORY);
        if (git >= 0) pins.fds[pins.count++] = src = git;
        else if (errno != ENOENT) goto done;
    }
    char *leaf = strrchr(path, '/') + 1;
    int parent = base;
    if (leaf > path + start) {
        leaf[-1] = 0;
        parent = directory(&pins, base, path, start);
    } else path[n] = 0;
    if (parent >= 0) {
        struct clone_settings settings = { approved, name, email, global, mode, user, secret, operation };
        result = publish(&pins, src, parent, path, strrchr(destination, '/') + 1, source, settings);
    }
done:
    while (pins.count) close(pins.fds[--pins.count]);
    free(pins.fds);
    free(from);
    free(path);
    return result;
}
