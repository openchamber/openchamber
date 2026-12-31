// Git smart HTTP v0. Parse in place, keeping only newline-separated short
// names. A truncated packet or a missing final flush invalidates the response.
static int advertisement(char *data, size_t *length) {
    static const char preamble[] = "001e# service=git-upload-pack\n0000";
    size_t pos = sizeof(preamble) - 1, out = 0, oid = 0;
    if (*length < pos || memcmp(data, preamble, pos)) return 0;
    while (*length - pos >= 4) {
        size_t n = 0;
        for (int i = 0; i < 4; i++) {
            unsigned char c = data[pos++];
            if (!isxdigit(c)) return 0;
            n = n * 16 + (isdigit(c) ? c - '0' : tolower(c) - 'a' + 10);
        }
        if (!n) {
            if (pos != *length) return 0;
            *length = out;
            return 1;
        }
        if (n <= 4 || n > 65520 || n - 4 > *length - pos) return 0;
        char *line = data + pos;
        pos += n - 4;
        size_t len = n - 4;
        if (line[len - 1] == '\n') len--;
        char *caps = memchr(line, 0, len);
        if (caps) {
            if (oid || memchr(caps + 1, 0, line + len - caps - 1)) return 0;
            len = caps - line;
        }
        size_t digits = 0;
        while (digits < len && isxdigit((unsigned char)line[digits])) digits++;
        if ((digits != 40 && digits != 64) || (oid && oid != digits)
            || len <= digits + 1 || line[digits] != ' ') return 0;
        oid = digits;
        char *ref = line + digits + 1;
        if (len == n - 4) {
            memmove(ref - 1, ref, len - digits - 1);
            ref--;
            len--;
        }
        line[len] = 0;
        if (!strcmp(ref, "HEAD") || !strcmp(ref, "capabilities^{}")) continue;
        if (strncmp(ref, "refs/", 5)) return 0;
        size_t size = strlen(ref);
        if (!strncmp(ref, "refs/tags/", 10) && size > 13 && !strcmp(ref + size - 3, "^{}"))
            ref[size - 3] = 0;
        int valid = 0;
        if (git_reference_name_is_valid(&valid, ref) || !valid) return 0;
        if (strncmp(ref, "refs/heads/", 11)) continue;
        if (out) data[out++] = '\n';
        memmove(data + out, ref + 11, size - 11);
        out += size - 11;
    }
    return 0;
}
