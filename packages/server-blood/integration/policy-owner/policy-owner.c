#define _GNU_SOURCE
#include "../profile-handoff/policy-owner.h"
#include "policy_watch.c"
#ifdef __linux__
#include <fcntl.h>
#include <sqlite3.h>
#include <stdlib.h>

// Supervisor variant: the serialized generation loop is the only publisher.
// Only atomic replacements can advance a source without losing coverage.
static struct oc_policy_context ctx;
static uint64_t counts[4];
static int data = -1, held;
static sqlite3 *db;
static char generation[33];

void oc_policy_close(void) {
    if (data >= 0) close(data);
    data = -1;
    if (db) sqlite3_close(db);
    db = NULL;
    held = 0;
    ctx = (struct oc_policy_context){0};
    lost();
}

static int fail(void) {
    oc_policy_close();
    return 0;
}

int oc_policy_open(const struct oc_policy_context *c) {
    const char prefix[] = "/tmp/opencode/oc-test-";
    size_t len = sizeof prefix - 1 + 8;
    if (data >= 0 || !c || !c->profile || !c->root || !c->project || !*c->project ||
        !c->generation || strlen(c->generation) != 32 || !strcmp(c->generation, generation) ||
        strspn(c->generation, "0123456789abcdef") != 32 ||
        strncmp(c->profile, prefix, sizeof prefix - 1) || strlen(c->profile) != len + 8 ||
        strspn(c->profile + sizeof prefix - 1, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") != 8 ||
        strcmp(c->profile + len, "/profile") || strncmp(c->root, c->profile, len) ||
        strcmp(c->root + len, "/root")) return fail();
    memcpy(generation, c->generation, sizeof generation);
    queue = -1;
    if (ocpolicywatch_start((const uint8_t *)c->profile, len) != 1 ||
        !absent(c->root, "opencode.json")) return fail();
    data = open(c->profile, O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW);
    struct stat s;
    if (data < 0 || fstat(data, &s) || s.st_uid != geteuid() || (s.st_mode & 07777) != 0700 ||
        sqlite3_open_v2(":memory:", &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_PRIVATECACHE, NULL)
            != SQLITE_OK) return fail();
    for (unsigned i = 0; i < 4; ++i) counts[i] = 1;
    ctx = *c;
    return 1;
}

static char *document(const char *name) {
    int fd = openat(data, name, O_RDONLY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return NULL;
    struct stat s;
    char *raw = NULL;
    if (!fstat(fd, &s) && S_ISREG(s.st_mode) && s.st_uid == geteuid() && s.st_nlink == 1 &&
        (s.st_mode & 07777) == 0600 && s.st_size > 0 && s.st_size <= 8388608) {
        size_t n = (size_t)s.st_size;
        raw = malloc(n + 1);
        if (raw) {
            if (read(fd, raw, n + 1) != s.st_size || memchr(raw, 0, n)) {
                free(raw);
                raw = NULL;
            } else raw[n] = 0;
        }
    }
    close(fd);
    return raw;
}

// A profile with executable configuration needs the native fingerprint
// evaluator and cannot enter this no-config supervisor path.
static int verdict(const char *name, const char *query) {
    char *raw = document(name);
    sqlite3_stmt *stmt = NULL;
    int value = -1;
    if (raw && !strstr(raw, "\\u") &&
        sqlite3_prepare_v2(db, query, -1, &stmt, NULL) == SQLITE_OK &&
        sqlite3_bind_text(stmt, 1, raw, -1, SQLITE_STATIC) == SQLITE_OK &&
        (sqlite3_bind_parameter_count(stmt) == 1 ||
         (sqlite3_bind_text(stmt, 2, ctx.project, -1, SQLITE_STATIC) == SQLITE_OK &&
          sqlite3_bind_text(stmt, 3, ctx.root, -1, SQLITE_STATIC) == SQLITE_OK)) &&
        sqlite3_step(stmt) == SQLITE_ROW && sqlite3_column_type(stmt, 0) == SQLITE_INTEGER) {
        value = sqlite3_column_int(stmt, 0);
    }
    sqlite3_finalize(stmt);
    free(raw);
    return value;
}

static int sample(struct oc_policy_state *out, int acquiring) {
    if (!out || data < 0 || !ctx.generation || strcmp(ctx.generation, generation)) return fail();
    int changed = drain_changes(0, counts);
    if (changed < 0 || (!acquiring && changed)) return fail();
    int enabled = verdict("settings.json",
        "SELECT CASE WHEN json_valid(?1) AND json_type(?1,'$.projects')='array' AND "
        "NOT EXISTS (SELECT 1 FROM json_tree(?1) GROUP BY parent,key HAVING count(*)>1) "
        "THEN CASE WHEN json_array_length(?1,'$.projects')=0 THEN 0 "
        "WHEN json_array_length(?1,'$.projects')=1 AND json_extract(?1,'$.projects[0].id')=?2 "
        "AND json_extract(?1,'$.projects[0].path')=?3 THEN 1 END END");
    int trusted = verdict("opencode-trust.json",
        "SELECT CASE WHEN json_valid(?1) AND json_type(?1,'$.version')='integer' AND "
        "json_extract(?1,'$.version')=1 AND json_type(?1,'$.repositories')='object' AND "
        "NOT EXISTS (SELECT 1 FROM json_tree(?1) GROUP BY parent,key HAVING count(*)>1) AND "
        "NOT EXISTS (SELECT 1 FROM json_each(?1,'$.repositories') AS repo "
        "WHERE repo.type IS NOT 'object' OR json_type(repo.value,'$.fingerprints') IS NOT 'array' OR "
        "EXISTS (SELECT 1 FROM json_each(repo.value,'$.fingerprints') WHERE type!='text')) AND "
        "coalesce(json_type(?1,'$.seeded'),'false') IN ('true','false') THEN 1 END");
    if (enabled < 0 || trusted < 0 || drain_changes(0, counts) != 0) return fail();
    *out = (struct oc_policy_state){counts[0], counts[1], counts[2], counts[3], enabled, trusted};
    return 1;
}

int oc_policy_acquire(struct oc_policy_state *out) {
    if (held || !sample(out, 1)) return fail();
    held = 1;
    return 1;
}

int oc_policy_current(struct oc_policy_state *out) {
    return held ? sample(out, 0) : fail();
}

int oc_policy_release(void) {
    struct oc_policy_state row;
    if (!oc_policy_current(&row)) return 0;
    held = 0;
    return 1;
}
#else
int oc_policy_open(const struct oc_policy_context *c) { (void)c; return 0; }
int oc_policy_acquire(struct oc_policy_state *out) { (void)out; return 0; }
int oc_policy_current(struct oc_policy_state *out) { (void)out; return 0; }
int oc_policy_release(void) { return 0; }
void oc_policy_close(void) {}
#endif
