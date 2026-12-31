#include <openssl/evp.h>
#include <openssl/rand.h>
#include <openssl/core_names.h>
#include <openssl/params.h>
#include <openssl/param_build.h>
#include <openssl/bn.h>
#include <string.h>
#ifdef _WIN32
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <sys/stat.h>
#endif

int ocpk_ipv6(const unsigned char *data, size_t n) {
    struct in6_addr addr;
    char text[INET6_ADDRSTRLEN];
    if (!n || n >= sizeof(text) || memchr(data, 0, n)) return 0;
    memcpy(text, data, n);
    text[n] = 0;
#ifdef _WIN32
    return inet_pton(AF_INET6, text, &addr) == 1;
}
#else
    return inet_pton(AF_INET6, text, &addr);
}

int ocpk_private_dir(int dir) {
    struct stat st;
    return fstat(dir, &st) == 0 && S_ISDIR(st.st_mode) && (st.st_mode & 07777) == 0700;
}

int ocpk_restrict(int fd) {
    return fchmod(fd, 0600);
}
#endif

int ocpk_random(unsigned char *out, size_t n) {
    return n <= 32 && RAND_bytes_ex(NULL, out, n, 0) == 1;
}

int ocpk_hash(const unsigned char *data, size_t n, unsigned char *out, size_t len) {
    return len == 32 && EVP_Digest(data, n, out, NULL, EVP_sha256(), NULL) == 1;
}

static EVP_PKEY *import_key(const char *type, OSSL_PARAM *params) {
    EVP_PKEY *key = NULL;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_name(NULL, type, NULL);
    int ok = ctx && EVP_PKEY_fromdata_init(ctx) == 1 &&
        EVP_PKEY_fromdata(ctx, &key, EVP_PKEY_PUBLIC_KEY, params) == 1;
    EVP_PKEY_CTX_free(ctx);
    ctx = ok ? EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL) : NULL;
    ok = ctx && EVP_PKEY_public_check(ctx) == 1;
    EVP_PKEY_CTX_free(ctx);
    if (ok) return key;
    EVP_PKEY_free(key);
    return NULL;
}

// COSE decoding checks the algorithm, curve, exponent and exact lengths.
static EVP_PKEY *public_key(const unsigned char *xy, size_t n) {
    if (n == 32)
        return EVP_PKEY_new_raw_public_key_ex(NULL, "ED25519", NULL, xy, n);
    if (n == 256) {
        BIGNUM *mod = BN_bin2bn(xy, 256, NULL);
        BIGNUM *e = BN_new();
        OSSL_PARAM_BLD *builder = OSSL_PARAM_BLD_new();
        OSSL_PARAM *params = NULL;
        if (mod && BN_num_bits(mod) == 2048 && e && BN_set_word(e, 65537) && builder &&
            OSSL_PARAM_BLD_push_BN(builder, OSSL_PKEY_PARAM_RSA_N, mod) &&
            OSSL_PARAM_BLD_push_BN(builder, OSSL_PKEY_PARAM_RSA_E, e))
            params = OSSL_PARAM_BLD_to_param(builder);
        EVP_PKEY *key = params ? import_key("RSA", params) : NULL;
        OSSL_PARAM_free(params);
        OSSL_PARAM_BLD_free(builder);
        BN_free(e);
        BN_free(mod);
        return key;
    }
    if (n != 64) return NULL;
    unsigned char point[65] = {4};
    memcpy(point + 1, xy, n);
    char group[] = "prime256v1";
    OSSL_PARAM params[] = {
        OSSL_PARAM_construct_utf8_string(OSSL_PKEY_PARAM_GROUP_NAME, group, 0),
        OSSL_PARAM_construct_octet_string(OSSL_PKEY_PARAM_PUB_KEY, point, sizeof(point)),
        OSSL_PARAM_construct_end()
    };
    return import_key("EC", params);
}

int ocpk_valid(const unsigned char *xy, size_t n) {
    EVP_PKEY *key = public_key(xy, n);
    if (!key) return 0;
    EVP_PKEY_free(key);
    return 1;
}

int ocpk_verify(const unsigned char *xy, size_t n,
                const unsigned char *data, size_t len,
                const unsigned char *sig, size_t size) {
    EVP_PKEY *key = public_key(xy, n);
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    int ok = key && ctx &&
        EVP_DigestVerifyInit(ctx, NULL, n == 32 ? NULL : EVP_sha256(), NULL, key) == 1 &&
        EVP_DigestVerify(ctx, sig, size, data, len) == 1;
    EVP_MD_CTX_free(ctx);
    EVP_PKEY_free(key);
    return ok;
}
