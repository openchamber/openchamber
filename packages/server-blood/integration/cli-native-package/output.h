#pragma once
#include <stdbool.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

typedef struct {
    int port, pid, to_port;
    bool password, older;
    const char *host, *error;
    // Its process manager starts a foreground server again.
    bool foreground;
    // "desktop" and "unmanaged" servers have no record of this command.
    const char *runtime;
} OcInstance;

static struct {
    bool json, quiet, human, tty, spin, color, plain;
    const char *notice;
    char progress[96];
    long long since;
    unsigned frames;
    struct sigaction previous_int, previous_term;
} oc;

static inline void oc_output_init(bool json, bool quiet) {
    const char *term = getenv("TERM");
    const char *force = getenv("FORCE_COLOR");
    oc.json = json;
    oc.quiet = quiet && !json;
    oc.human = !quiet && !json;
    oc.tty = isatty(1);
    oc.spin = oc.human && oc.tty && isatty(0);
    oc.color = force ? strcmp(force, "0") != 0 :
        oc.tty && term && strcmp(term, "dumb") && !getenv("NO_COLOR");
}

static inline void oc_plain(void) { oc.plain = true; }

// JSON.stringify uses short escapes and leaves valid non-ASCII text intact.
static void oc_quote_to(FILE *out, const char *text, size_t len) {
    const unsigned char *p = (const unsigned char *)text;
    fputc('"', out);
    for (size_t i = 0; i < len; ++i) {
        unsigned c = p[i];
        switch (c) {
        case '"': case '\\': fputc('\\', out); fputc(c, out); break;
        case '\b': fputs("\\b", out); break;
        case '\f': fputs("\\f", out); break;
        case '\n': fputs("\\n", out); break;
        case '\r': fputs("\\r", out); break;
        case '\t': fputs("\\t", out); break;
        default:
            if (c < 32) fprintf(out, "\\u%04x", c);
            else if (c < 128) fputc(c, out);
            else {
                unsigned n = c < 194 || c > 244 ? 0 : c < 224 ? 2 : c < 240 ? 3 : 4;
                unsigned j = 1;
                while (j < n && i+j < len && (p[i+j] & 192) == 128) {
                    if (j == 1 && ((c == 224 && p[i+j] < 160) || (c == 237 && p[i+j] >= 160)
                        || (c == 240 && p[i+j] < 144) || (c == 244 && p[i+j] >= 144))) break;
                    ++j;
                }
                if (j == n) fwrite(p+i, 1, n, out);
                else fputs("�", out);
                i += j-1;
            }
        }
    }
    fputc('"', out);
}

static void oc_quote(const char *text, size_t len) { oc_quote_to(stdout, text, len); }

static void oc_symbol(int color, const char *symbol) {
    if (oc.color) printf("\033[%dm%s\033[39m", color, symbol);
    else fputs(symbol, stdout);
}

static void oc_bar(void) {
    oc_symbol(90, "│");
    putchar('\n');
}

static void oc_intro(const char *text) {
    oc_symbol(90, "┌");
    printf("  %s\n", text);
}

static void oc_outro(const char *text) {
    oc_bar();
    oc_symbol(90, "└");
    printf("  %s\n\n", text);
}

static void oc_log(int color, const char *text, const char *detail) {
    oc_bar();
    oc_symbol(color, color == 32 ? "◆" : color == 33 ? "▲" : color == 31 ? "■" : "●");
    printf("  %s\n", text);
    if (detail && *detail) {
        oc_symbol(90, "│");
        printf("  %s\n", detail);
    }
}

static long long oc_clock(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000LL + ts.tv_nsec / 1000000;
}

static void oc_cancel_spinner(int sig) {
    static const char reset[] = "\033[1G\033[J\033[?25h";
    ssize_t ignored = write(STDOUT_FILENO, reset, sizeof reset - 1);
    (void)ignored;
    _exit(128 + sig);
}

static void oc_spinner(const char *verb, const char *port) {
    struct sigaction action = {.sa_handler = oc_cancel_spinner};
    sigemptyset(&action.sa_mask);
    sigaction(SIGINT, &action, &oc.previous_int);
    sigaction(SIGTERM, &action, &oc.previous_term);
    snprintf(oc.progress, sizeof oc.progress, "%s OpenChamber on port %s", verb, port);
    oc.since = oc_clock();
    oc.frames = 0;
    fputs("\033[?25l", stdout);
    oc_bar();
    fflush(stdout);
}

static inline void oc_tick(void) {
    if (!oc.progress[0] || oc_clock() - oc.since < 80) return;
    static const char *frames[] = {"◒","◐","◓","◑"};
    oc.since = oc_clock();
    if (oc.frames) fputs("\033[1G\033[J", stdout);
    oc_symbol(35, frames[oc.frames % 4]);
    printf("  %s%.*s", oc.progress, (int)(oc.frames % 33 / 8), "...");
    ++oc.frames;
    fflush(stdout);
}

static void oc_end_spinner(const char *text, bool failed) {
    if (!oc.progress[0]) return;
    if (oc.frames) fputs("\033[1G\033[J", stdout);
    if (text) {
        oc_symbol(failed ? 31 : 32, failed ? "▲" : "◇");
        printf("  %s\n", text);
    }
    fputs("\033[?25h", stdout);
    oc.progress[0] = 0;
    fflush(stdout);
    sigaction(SIGINT, &oc.previous_int, NULL);
    sigaction(SIGTERM, &oc.previous_term, NULL);
}

static _Noreturn void oc_error(int code, const char *message) {
    oc_end_spinner("Failed to start OpenChamber", true);
    if (oc.json) {
        fputs("{\n  \"status\": \"error\",\n  \"error\": {\n    \"message\": ", stdout);
        oc_quote(message, strlen(message));
        puts("\n  }\n}");
    } else if (oc.tty && !oc.plain) {
        const char *no = getenv("NO_COLOR");
        oc_intro(no && !strcmp(no, "1") ? "Error" : "\033[1mError\033[22m");
        oc_log(31, message, NULL);
        oc_outro("failed");
    } else fprintf(stderr, "Error: %s\n", message);
    exit(code);
}

static inline _Noreturn void oc_unknown(const char *command, const char *suggestion) {
    char *message;
    if (asprintf(&message, "Unknown command '%s'.%s%s%s", command, suggestion ? " Did you mean '" : "",
                 suggestion ? suggestion : "", suggestion ? "'?" : "") < 0) oc_error(1, "Out of memory");
    if (oc.json) {
        fputs("{\n  \"status\": \"error\",\n  \"error\": {\n    \"message\": ", stdout);
        oc_quote(message, strlen(message));
        puts("\n  },\n  \"messages\": [\n    {\n      \"level\": \"info\",\n      \"code\": \"USAGE_HELP\","
             "\n      \"message\": \"Use --help to see available commands\"\n    }\n  ]\n}");
    } else fprintf(stderr, "Error: %s\nUse --help to see available commands\n", message);
    exit(2);
}

static inline void oc_reassigned(const char *runtime) {
    oc.notice = !runtime ? "Port 3000 in use; using a free port" : !strcmp(runtime, "desktop") ?
        "Port 3000 is used by OpenChamber Desktop; using a free port" :
        "Port 3000 is used by an existing OpenChamber instance; using a free port";
    if (oc.human) oc_log(33, oc.notice, NULL);
}

#define OC_PASSWORD_LINE "OPENCHAMBER_UI_PASSWORD is not set"
#define OC_PASSWORD_DETAIL "browser UI is unsecured. Use --ui-password or OPENCHAMBER_UI_PASSWORD."

static inline void oc_starting(int port, bool password) {
    if (oc.human && !password) oc_log(33, OC_PASSWORD_LINE, OC_PASSWORD_DETAIL);
    if (oc.spin) {
        char number[16];
        snprintf(number, sizeof number, "%d", port);
        oc_spinner("Starting", port ? number : "auto");
    }
}

// Web builds the link from OPENCHAMBER_HOST and 127.0.0.1, never from --host.
static void oc_url(char out[300], int port) {
    const char *host = getenv("OPENCHAMBER_HOST");
    size_t n = host ? strlen(host += strspn(host, " \t\r\n")) : 0;
    while (n && strchr(" \t\r\n", host[n-1])) --n;
    if (!n || n > 255 || (n == 7 && !strncmp(host, "0.0.0.0", 7))) { host = "127.0.0.1"; n = 9; }
    if ((n == 2 && !strncmp(host, "::", 2)) || (n == 4 && !strncmp(host, "[::]", 4))) { host = "::1"; n = 3; }
    if (n > 2 && *host == '[' && host[n-1] == ']') { ++host; n -= 2; }
    bool wide = memchr(host, ':', n) != NULL;
    snprintf(out, 300, "http://%s%.*s%s:%d/", wide ? "[" : "", (int)n, host, wide ? "]" : "", port);
}

// `exposed` names a network address. It is NULL for a launch that stays on this computer.
static inline void oc_started(int port, int pid, bool password, const char *exposed, const char *generated) {
    oc_end_spinner(NULL, false);
    char detail[512] = OC_PASSWORD_DETAIL, url[300];
    oc_url(url, port);
    if (exposed) snprintf(detail, sizeof detail, "server is bound to %s and reachable on your network with no UI auth. "
        "Set --ui-password or OPENCHAMBER_UI_PASSWORD before exposing it over LAN.", exposed);
    if (oc.human && !password && exposed) oc_log(33, OC_PASSWORD_LINE, detail);
    if (oc.json) {
        printf("{\n  \"status\": \"%s\",\n  \"port\": %d,\n  \"pid\": %d,\n"
               "  \"url\": \"%s\",\n  \"logs\": \"openchamber logs -p %d\",\n"
               "  \"launchMode\": \"daemon\",\n  \"messages\": [\n", !password || oc.notice ? "warning" : "ok", port, pid, url, port);
        if (oc.notice) printf("    {\n      \"level\": \"warning\",\n      \"code\": \"PORT_REASSIGNED\",\n"
                              "      \"message\": \"%s\"\n    }%s\n", oc.notice, password ? "" : ",");
        if (!password) {
            char message[600];
            snprintf(message, sizeof message, "%s; %s", OC_PASSWORD_LINE, detail);
            fputs("    {\n      \"level\": \"warning\",\n      \"code\": \"UI_PASSWORD_MISSING\",\n      \"message\": ", stdout);
            oc_quote(message, strlen(message));
            puts("\n    }");
        }
        if (generated) printf("  ],\n  \"password\": \"%s\"\n}\n", generated);
        else puts("  ]\n}");
    } else if (oc.quiet && generated) printf("%d pass:%s\n", port, generated);
    else if (oc.quiet) printf("%d\n", port);
    else {
        char text[96];
        oc_intro("OpenChamber Started");
        snprintf(text, sizeof text, "port %d (PID: %d)", port, pid);
        oc_log(32, text, NULL);
        if (generated) oc_log(32, "UI password", generated);
        char visit[320];
        snprintf(visit, sizeof visit, "visit: %s", url);
        oc_log(34, visit, NULL);
        snprintf(text, sizeof text, "logs: openchamber logs -p %d", port);
        oc_log(34, text, NULL);
        oc_outro("daemon running");
    }
}

static inline const char *oc_mode(const OcInstance *item) { return item->foreground ? "foreground" : "daemon"; }

static inline void oc_status(const OcInstance *items, size_t count) {
    char text[160];
    if (oc.json) printf("{\n  \"status\": \"ok\",\n  \"state\": \"%s\",\n  \"runningCount\": %zu,\n"
                        "  \"instances\": [", count ? "running" : "stopped", count);
    else if (oc.human) oc_intro("OpenChamber Status");
    for (size_t i = 0; i < count; ++i) {
        int port = items[i].port, pid = items[i].pid;
        const char *runtime = items[i].runtime ? items[i].runtime : "cli";
        bool desktop = !strcmp(runtime, "desktop");
        const char *password = items[i].runtime ? "unknown" : items[i].password ? "yes" : "no";
        if (oc.json) {
            char number[16] = "null";
            if (pid) snprintf(number, sizeof number, "%d", pid);
            printf("%s\n    {\n      \"runtime\": \"%s\",\n      \"port\": %d,\n      \"pid\": %s,\n"
                            "      \"launchMode\": %s%s%s,\n      \"passwordProtected\": %s,\n"
                            "      \"bindHost\": ", i ? "," : "", runtime, port, number,
                            desktop ? "" : "\"", desktop ? "null" : oc_mode(&items[i]), desktop ? "" : "\"",
                            items[i].runtime ? "null" : items[i].password ? "true" : "false");
            if (items[i].runtime) fputs("null", stdout);
            else oc_quote(items[i].host, strlen(items[i].host));
            if (items[i].older) fputs(",\n      \"olderVersion\": true", stdout);
            fputs("\n    }", stdout);
        }
        else if (oc.quiet) printf("port %d mode:%s pass:%s\n", port, desktop ? "n/a" : oc_mode(&items[i]), password);
        else {
            char tail[32] = "", detail[64];
            if (pid) snprintf(tail, sizeof tail, " (PID: %d)", pid);
            snprintf(text, sizeof text, "%sport %d%s", desktop ? "desktop app on " : "", port, tail);
            if (desktop) snprintf(detail, sizeof detail, "password: %s", password);
            else snprintf(detail, sizeof detail, "mode: %s; password: %s", oc_mode(&items[i]), password);
            oc_log(desktop ? 34 : 32, text, detail);
        }
    }
    if (oc.json) puts(count ? "\n  ]\n}" : "]\n}");
    else if (oc.human) {
        if (!count) oc_log(33, "stopped", NULL);
        snprintf(text, sizeof text, "%zu running runtime(s)", count);
        oc_outro(count ? text : "no running instances");
    } else if (!count) puts("stopped");
}

static inline void oc_begin(bool restart) {
    if (oc.human) oc_intro(restart ? "OpenChamber Restart" : "OpenChamber Stop");
}

static inline void oc_progress(bool restart, int port, int pid, const char *mode) {
    char text[96], detail[32];
    snprintf(detail, sizeof detail, "mode: %s", mode);
    if (oc.spin) {
        snprintf(text, sizeof text, "%d", port);
        oc_spinner(restart ? "Restarting" : "Stopping", text);
    } else if (oc.human) {
        if (restart) snprintf(text, sizeof text, "restarting port %d", port);
        else snprintf(text, sizeof text, "stopping port %d (PID: %d)", port, pid);
        oc_log(34, text, restart ? detail : NULL);
    }
}

static inline void oc_result(bool restart, OcInstance item) {
    char text[96];
    int port = restart && !item.error ? item.to_port : item.port;
    if (oc.spin) {
        const char *verb = item.error ? (restart ? "Failed to restart" : "Failed to stop")
                                     : (restart ? "Restarted" : "Stopped");
        if (restart && item.foreground && !item.error)
            snprintf(text, sizeof text, "Stopped foreground instance on port %d (process manager will restart)", port);
        else snprintf(text, sizeof text, "%s OpenChamber on port %d", verb, port);
        oc_end_spinner(text, item.error != NULL);
    }
    if (oc.human && (!oc.spin || (!restart && item.error))) {
        if (item.error) snprintf(text, sizeof text, restart ? "failed to restart port %d" : "error stopping port %d", port);
        else snprintf(text, sizeof text, restart ? item.foreground ? "port %d stopped" : "port %d restarted" : "stopped port %d", port);
        oc_log(item.error ? 31 : 32, text, item.error ? item.error : !restart ? NULL : item.foreground ? "process manager will restart" : "mode: daemon");
    }
    if (restart && item.error) oc_error(1, item.error);
}

static inline void oc_finish(bool restart, const OcInstance *items, size_t count, int target, const char *generated) {
    char text[96];
    bool missing = !restart && !count && target >= 0;
    if (oc.human) {
        if (!count) {
            snprintf(text, sizeof text, "no OpenChamber instance found on port %d", target);
            oc_log(34, missing ? text : restart ? "No running OpenChamber instances to restart"
                                                : "No running OpenChamber instances found", NULL);
            oc_outro(restart ? "nothing to restart" : "nothing to stop");
        } else {
            if (generated) oc_log(32, "UI password", generated);
            snprintf(text, sizeof text, "%zu instance(s)%s", count, restart ? " restarted" : "");
            oc_outro(text);
        }
        return;
    }
    if (oc.quiet) {
        if (restart && generated) printf("restarted %zu pass:%s\n", count, generated);
        else if (restart) printf("restarted %zu\n", count);
        else if (missing) fprintf(stderr, "failed %d not-found\n", target);
        else if (!count) puts("none");
        else for (size_t i = 0; i < count; ++i) {
            if (items[i].error) fprintf(stderr, "failed %d %s\n", items[i].port, items[i].error);
            else printf("stopped %d\n", items[i].port);
        }
        return;
    }
    size_t success = 0;
    for (size_t i = 0; i < count; ++i) if (!items[i].error) ++success;
    printf("{\n  \"status\": \"%s\",\n  \"%sCount\": %zu,\n  \"results\": [",
           success == count ? "ok" : "error", restart ? "restarted" : "stopped", success);
    if (missing) printf("\n    {\n      \"port\": %d,\n      \"stopped\": false,\n      \"reason\": \"not-found\"\n    }", target);
    for (size_t i = 0; i < count; ++i) {
        OcInstance item = items[i];
        if (i) putchar(',');
        if (restart) printf("\n    {\n      \"fromPort\": %d,\n      \"toPort\": %d,\n"
                            "      \"launchMode\": \"%s\",\n      \"ok\": true\n    }", item.port, item.to_port, oc_mode(&item));
        else {
            printf("\n    {\n      \"port\": %d,\n      \"pid\": %d,\n      \"stopped\": ", item.port, item.pid);
            if (item.error) {
                fputs("false,\n      \"reason\": ", stdout);
                oc_quote(item.error, strlen(item.error));
            } else fputs("true", stdout);
            fputs("\n    }", stdout);
        }
    }
    if (generated) printf("\n  ],\n  \"password\": \"%s\"\n}\n", generated);
    else puts(count || missing ? "\n  ]\n}" : "]\n}");
}

// Stopping the one server on --port that has no record here. `who` is its runtime.
// `state`: 0 failed, 1 stopped, 2 asked to stop and still there.
static inline void oc_foreign_stop(int port, const char *who, int state) {
    bool stopped = state == 1;
    char text[128];
    bool desktop = !strcmp(who, "desktop");
    const char *reason = desktop ? "desktop-managed" : state ? "shutdown-requested-port-busy" : "stop-failed";
    if (oc.json) {
        printf("{\n  \"status\": \"%s\",\n  \"stoppedCount\": %d,\n  \"results\": [\n    {\n      \"port\": %d,\n"
               "      \"runtime\": \"%s\",\n      \"stopped\": %s%s%s%s\n    }\n  ]", stopped ? "ok" : desktop || state ? "warning" : "error", stopped, port,
               desktop ? who : "unmanaged", stopped ? "true" : "false", stopped ? "" : ",\n      \"reason\": \"", stopped ? "" : reason, stopped ? "" : "\"");
        if (!stopped) printf(",\n  \"messages\": [\n    {\n      \"level\": \"%s\",\n      \"code\": \"%s\",\n      \"message\": \"", desktop || state ? "warning" : "error", desktop ? "DESKTOP_MANAGED_PORT" : state ? "SHUTDOWN_PARTIAL" : "STOP_FAILED");
        if (desktop) printf("Port %d is managed by OpenChamber Desktop and cannot be stopped with this command.", port);
        else if (state == 2) printf("Shutdown was requested for port %d, but the port is still occupied.", port);
        else if (!stopped) printf("Could not stop OpenChamber on port %d.", port);
        puts(stopped ? "\n}" : "\"\n    }\n  ]\n}");
    } else if (oc.quiet) {
        if (stopped) printf("stopped %d\n", port);
        else fprintf(stderr, "failed %d %s\n", port, reason);
    } else if (desktop) {
        snprintf(text, sizeof text, "port %d is managed by OpenChamber Desktop", port);
        oc_log(33, text, "cannot be stopped with this command");
        oc_outro("no changes applied");
    } else if (state == 2) {
        snprintf(text, sizeof text, "shutdown requested on port %d", port);
        oc_log(33, text, "port is still occupied");
        oc_outro("partial stop");
    } else {
        snprintf(text, sizeof text, stopped ? "stopped OpenChamber on port %d" : "could not stop OpenChamber on port %d", port);
        oc_log(stopped ? 32 : 31, text, NULL);
        oc_outro(stopped ? "stop complete" : "failed");
    }
}

static inline void oc_desktop_restart(int port) {
    char text[128];
    if (oc.json) printf("{\n  \"status\": \"warning\",\n  \"restartedCount\": 0,\n  \"results\": [\n    {\n      \"fromPort\": %d,\n"
        "      \"runtime\": \"desktop\",\n      \"ok\": false,\n      \"reason\": \"desktop-managed\"\n    }\n  ],\n  \"messages\": [\n    {\n"
        "      \"level\": \"warning\",\n      \"code\": \"DESKTOP_MANAGED_PORT\",\n"
        "      \"message\": \"Port %d is managed by OpenChamber Desktop and cannot be restarted with this command.\"\n    }\n  ]\n}\n", port, port);
    else if (oc.quiet) puts("restarted 0");
    else {
        snprintf(text, sizeof text, "port %d is managed by OpenChamber Desktop", port);
        oc_log(33, text, "cannot be restarted with this command");
        oc_outro("no changes applied");
    }
}

#include "logs.h"
