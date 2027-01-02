#include <sys/mman.h>
#include <locale.h>
#include <wchar.h>
#include <wctype.h>

// The Linux build host may have only the runtime SONAME, as for the
// server's libsodium bindings. Use the stable crypto_secretbox_easy ABI.
extern int sodium_init(void);
extern void randombytes_buf(void *, size_t);
extern int crypto_secretbox_easy(unsigned char *, const unsigned char *, unsigned long long,
                                const unsigned char *, const unsigned char *);
extern int crypto_secretbox_open_easy(unsigned char *, const unsigned char *, unsigned long long,
                                     const unsigned char *, const unsigned char *);

enum { nonce_bytes = 24, tag_bytes = 16, overhead = nonce_bytes + tag_bytes,
       max_password = 131072 - sizeof "OPENCHAMBER_LOCAL_UI_PASSWORD=", restart_fd = 3 };
#ifndef __APPLE__
enum { seals = F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_SEAL };
#endif

// Reject malformed bytes before exec: an invalid UTF-8 environment entry
// can look absent to the server. Match JS trim for password files.
static size_t password_text(const char **text);

static bool blank(const char *text) { return !text || !password_text(&text); }

static size_t password_text(const char **text) {
    if (!setlocale(LC_CTYPE, "C.UTF-8") && !setlocale(LC_CTYPE, "en_US.UTF-8")) fail("Cannot validate UI password");
    const char *at = *text, *first = NULL, *end = NULL;
    mbstate_t state = {0};
    while (*at) {
        wchar_t ch;
        size_t n = mbrtowc(&ch, at, MB_CUR_MAX, &state);
        if (n == (size_t)-1 || n == (size_t)-2 || ch > 0x10ffff)
            fail("UI password must be valid UTF-8");
        if (!iswspace(ch) && ch != 0xa0 && ch != 0x2007 && ch != 0x202f && ch != 0xfeff) {
            if (!first) first = at;
            end = at + n;
        }
        at += n;
    }
    if (!first) return 0;
    *text = first;
    return end - first;
}

// The state file never holds the password, only the record web had does. A new
// key and anonymous sealed descriptor belong to each launch. File-based
// launches skip this entirely so a removed file cannot be bypassed.
static void seal_password(Password *password) {
    size_t n = strlen(password->value);
    unsigned char *box = malloc(n + overhead);
    if (!box || n > max_password || sodium_init() < 0) fail("Cannot prepare protected restart");
    randombytes_buf(password->key, sizeof password->key);
    randombytes_buf(box, nonce_bytes);
    if (crypto_secretbox_easy(box + nonce_bytes, (const unsigned char *)password->value,
                              n, box, password->key)) fail("Cannot encrypt protected restart");
#ifdef __APPLE__
    password->box = box;
    password->box_size = n + overhead;
#else
    int fd = memfd_create("oc-restart", MFD_ALLOW_SEALING | MFD_CLOEXEC);
    if (fd < 0 ||
        write(fd, box, n + overhead) != (ssize_t)(n + overhead) || fcntl(fd, F_ADD_SEALS, seals))
        fail("Cannot seal protected restart");
    free(box);
    password->sealed = fd;
#endif
}

static char *resume_password(const Record *rec) {
#ifdef __APPLE__
    int fd = control_request(rec, 'R');
    size_t size;
    if (fd < 0 || !oc_transfer(fd, &size, sizeof size, 0) || size <= overhead ||
        size > max_password + overhead) fail("Cannot verify protected restart");
#else
    char name[64];
    snprintf(name, sizeof name, "/proc/%d/fd/%d", rec->pid, restart_fd);
    int fd = open(name, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    struct stat st;
    if (fd < 0 || !matches(rec) || fstat(fd, &st) || !S_ISREG(st.st_mode) ||
        st.st_uid != geteuid() || st.st_nlink || st.st_size <= overhead ||
        st.st_size > max_password + overhead || fcntl(fd, F_GET_SEALS) != seals)
        fail("Cannot verify protected restart");
    size_t size = st.st_size;
#endif
    size_t n = size - overhead;
    unsigned char *box = malloc(size);
    char *value = malloc(n + 1);
    if (!box || !value || sodium_init() < 0 ||
#ifdef __APPLE__
        !oc_transfer(fd, box, size, 0) ||
#else
        read(fd, box, size) != (ssize_t)size ||
#endif
        crypto_secretbox_open_easy((unsigned char *)value, box + nonce_bytes, n + tag_bytes,
                                   box, rec->key) || memchr(value, 0, n))
        fail("Cannot restore protected restart");
    close(fd);
    free(box);
    value[n] = 0;
    return value;
}
