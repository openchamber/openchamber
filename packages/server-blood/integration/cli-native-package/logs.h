#pragma once
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>

typedef struct {
    int port;
    char *path;
    dev_t dev;
    ino_t ino;
    off_t position;
    size_t pending;
    char *line;
    FILE *stream;
} OcLog;

static volatile sig_atomic_t oc_done;
static void oc_interrupt(int sig) { oc_done = sig; }

static int oc_log_open(int dir, int port, struct stat *st) {
    if (dir < 0) return -1;
    char name[64];
    snprintf(name, sizeof name, "openchamber-%d.log", port);
    int fd = openat(dir, name, O_RDONLY|O_NONBLOCK|O_NOFOLLOW|O_CLOEXEC);
    if (fd < 0 && errno == ENOENT) return -1;
    if (fd < 0 || fstat(fd, st) || !S_ISREG(st->st_mode) || st->st_uid != geteuid() ||
        st->st_nlink != 1 || (st->st_mode & 077)) oc_error(1, "Cannot read local log");
    return fd;
}

// Search from the captured end so tail and follow share one byte offset.
static off_t oc_tail_offset(int fd, off_t end, size_t lines) {
    char buf[8192];
    off_t pos = end;
    while (pos > 0) {
        ssize_t n = pos < (off_t)sizeof buf ? pos : (off_t)sizeof buf;
        pos -= n;
        if (pread(fd, buf, n, pos) != n) oc_error(1, "Cannot read local log");
        while (n > 0) {
            --n;
            if (buf[n] == '\n' && pos+n+1 < end && !--lines) return pos+n+1;
        }
    }
    return 0;
}

static void oc_line(OcLog *log, bool prefix, bool first) {
    if (oc.json) {
        fputs(first ? "\n        " : ",\n        ", log->stream);
        oc_quote_to(log->stream, log->line, log->pending);
    } else {
        if (prefix) printf("[%d] ", log->port);
        if (log->pending) fwrite(log->line, 1, log->pending, stdout);
        putchar('\n');
    }
    log->pending = 0;
}

static void oc_read_lines(OcLog *log, int fd, off_t end, bool prefix, bool initial) {
    bool first = true;
    char buf[8192];
    while (log->position < end && !oc_done) {
        off_t left = end - log->position;
        ssize_t n = pread(fd, buf, left < (off_t)sizeof buf ? (size_t)left : sizeof buf, log->position);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) oc_error(1, "Cannot read local log");
        if (!n) break;
        log->position += n;
        for (char *p = buf; p < buf+n;) {
            char *nl = memchr(p, '\n', buf+n-p);
            size_t len = (nl ? nl : buf+n) - p;
            if (len) {
                char *line = realloc(log->line, log->pending + len);
                if (!line) oc_error(1, "Cannot allocate log line");
                log->line = line;
                memcpy(line + log->pending, p, len);
                log->pending += len;
            }
            if (!nl) break;
            if (log->pending && log->line[log->pending-1] == '\r') --log->pending;
            oc_line(log, prefix, first);
            first = false;
            p = nl+1;
        }
    }
    if (initial && log->pending) {
        oc_line(log, prefix, first);
        first = false;
    }
    if (oc.json && !first) fputs("\n      ", log->stream);
}

static inline void oc_logs(const char *data_dir, const OcInstance *items, size_t count,
                           int target, bool all, bool follow, size_t lines) {
    char text[128];
    if (!all && target >= 0) {
        size_t i = 0;
        while (i < count && items[i].port != target) ++i;
        if (i == count) {
            snprintf(text, sizeof text, "No running OpenChamber instance found on port %d.", target);
            oc_error(1, text);
        }
        items += i;
        count = 1;
    }
    if (!count) oc_error(1, "No running OpenChamber instance found.");
    if (!all && target < 0) {
        items += count-1;
        count = 1;
        if (oc.human) {
            snprintf(text, sizeof text, "no port specified; using latest started instance on port %d", items->port);
            oc_log(34, text, NULL);
        }
    }
    if (oc.json && follow)
        oc_error(1, "`openchamber logs --json` requires `--no-follow` for deterministic JSON output.");

    int root = open(data_dir, O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (root < 0) oc_error(1, "Cannot open local data directory");
    int dir = openat(root, "logs", O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if (dir < 0 && errno != ENOENT) oc_error(1, "Cannot open local logs directory");
    close(root);
    OcLog *logs = calloc(count, sizeof *logs);
    if (!logs) oc_error(1, "Cannot allocate logs");
    bool prefix = all || !oc.human;
    // Stage JSON until all files have been read. A failed read must emit only the error.
    FILE *stream = NULL;
    char *body = NULL;
    size_t length = 0;
    if (oc.json) {
        stream = open_memstream(&body, &length);
        if (!stream) oc_error(1, "Cannot allocate log output");
        fputs("{\n  \"status\": \"ok\",\n  \"entries\": [", stream);
    } else if (oc.human) oc_intro("OpenChamber Logs");
    for (size_t i = 0; i < count; ++i) {
        OcLog *log = &logs[i];
        log->port = items[i].port;
        if (asprintf(&log->path, "%s/logs/openchamber-%d.log", data_dir, log->port) < 0)
            oc_error(1, "Cannot allocate log path");
        if (oc.json) {
            log->stream = stream;
            fprintf(stream, "%s\n    {\n      \"port\": %d,\n      \"logPath\": ", i ? "," : "", log->port);
            oc_quote_to(stream, log->path, strlen(log->path));
            fputs(",\n      \"lines\": [", stream);
        } else if (oc.human) {
            snprintf(text, sizeof text, "port %d", log->port);
            oc_log(34, text, log->path);
        }
        struct stat st;
        int fd = oc_log_open(dir, log->port, &st);
        if (fd >= 0) {
            log->dev = st.st_dev;
            log->ino = st.st_ino;
            log->position = oc_tail_offset(fd, st.st_size, lines ? lines : 200);
            oc_read_lines(log, fd, st.st_size, prefix, true);
            close(fd);
        }
        if (oc.json) fputs("]\n    }", stream);
    }
    if (oc.json) {
        fputs("\n  ]\n}\n", stream);
        if (fclose(stream)) oc_error(1, "Cannot allocate log output");
        fwrite(body, 1, length, stdout);
        free(body);
    } else if (oc.human) oc_outro(follow ? "following (Ctrl+C to stop)" : "tail complete");
    if (follow) {
        struct sigaction action = {.sa_handler = oc_interrupt}, previous_int, previous_term;
        sigemptyset(&action.sa_mask);
        sigaction(SIGINT, &action, &previous_int);
        sigaction(SIGTERM, &action, &previous_term);
        while (!oc_done) {
            fflush(stdout);
            usleep(400000);
            for (size_t i = 0; i < count && !oc_done; ++i) {
                OcLog *log = &logs[i];
                struct stat st;
                int fd = oc_log_open(dir, log->port, &st);
                if (fd < 0) continue;
                if (log->ino != st.st_ino || log->dev != st.st_dev || st.st_size < log->position) {
                    log->position = log->pending = 0;
                    log->dev = st.st_dev;
                    log->ino = st.st_ino;
                }
                oc_read_lines(log, fd, st.st_size, prefix, false);
                close(fd);
            }
        }
        sigaction(SIGINT, &previous_int, NULL);
        sigaction(SIGTERM, &previous_term, NULL);
    }
    if (dir >= 0) close(dir);
    for (size_t i = 0; i < count; ++i) {
        free(logs[i].path);
        free(logs[i].line);
    }
    free(logs);
    // The global CLI handler runs before the command-local follow handler.
    if (oc_done == SIGINT) {
        oc_symbol(90, "└");
        fputs("  ", stdout);
        oc_symbol(31, "Operation cancelled.");
        fputs("\n\n", stdout);
        exit(130);
    }
}
