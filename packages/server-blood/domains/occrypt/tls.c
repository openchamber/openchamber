/* Memory-BIO client over AWS-LC for TLS 1.2 and 1.3.
 *
 * A fork of pkg/tls/awslc/tls_shim.c from Blood 0.0.30 (MIT, see LICENSE). Upstream speaks TLS 1.3
 * alone and refuses certificates that Node accepts. Changes here:
 * - TLS 1.2 is offered too, with the forward secret AEAD and CBC suites and RSA key exchange that
 *   Node offers.
 * - A certificate the user trusts may be a CA itself, as `openssl req -x509` makes them.
 * - A certificate without any DNS name in its SAN is matched by its CN.
 * - P-521 certificates and groups are accepted.
 * - Weak keys and SHA-1 signatures are refused here, as upstream's own parser no longer sees them.
 * - The server side is gone.
 *
 * Never loads openssl.cnf or default CA files: the trust store holds exactly what add_anchor got.
 * Never keeps a caller's pointer past return and clears the error queue on entry and exit. Handles
 * belong to live.blood's SlotMap, which allows one caller per connection at a time. */

#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif

#include <limits.h>
#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include <openssl/asn1.h>
#include <openssl/bio.h>
#include <openssl/bn.h>
#include <openssl/crypto.h>
#include <openssl/ec.h>
#include <openssl/ec_key.h>
#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/objects.h>
#include <openssl/rsa.h>
#include <openssl/base.h>
#include <openssl/mem.h>
#include <openssl/ssl.h>
#include <openssl/x509.h>
#include <openssl/x509_vfy.h>
#include <openssl/x509v3.h>

#ifndef OPENSSL_IS_AWSLC
#error "pkg/tls/awslc requires AWS-LC headers"
#endif
#ifdef OPENSSL_NO_THREADS
#error "pkg/tls/awslc requires AWS-LC built with thread support"
#endif

enum {
    STATUS_OK = 0,
    STATUS_NEED_MORE = 1,
    STATUS_ESTABLISHED = 2,
    STATUS_DATA = 3,
    STATUS_HANDLED = 4,
    STATUS_PEER_CLOSED = 5,
    STATUS_SHUTDOWN_SENT = 6,

    STATUS_ERR_INVALID_ARG = -1,
    STATUS_ERR_NOMEM = -2,
    STATUS_ERR_STATE = -5,
    STATUS_ERR_BUF_TOO_SMALL = -6,
    STATUS_ERR_TLS = -7
};

enum {
    NAME_KIND_DNS = 0,
    NAME_KIND_IP4 = 1,
    NAME_KIND_IP6 = 2
};

enum {
    ERR_KIND_NONE = 0,
    ERR_KIND_CERT = 1,
    ERR_KIND_ALERT = 2,
    ERR_KIND_PROTOCOL = 3,
    ERR_KIND_TRUNCATED = 4
};

enum {
    PHASE_CLIENT_HELLO = 0,
    PHASE_SERVER_HELLO = 1,
    PHASE_ENCRYPTED_EXTENSIONS = 2,
    PHASE_CERTIFICATE = 3,
    PHASE_CERTIFICATE_VERIFY = 4,
    PHASE_FINISHED = 5,
    PHASE_CONNECTED = 6
};

enum {
    CERT_BAD_ENCODING = 0,
    CERT_NOT_VERSION3 = 1,
    CERT_UNSUPPORTED_KEY = 2,
    CERT_UNSUPPORTED_SIGNATURE = 3,
    CERT_BAD_SIGNATURE = 4,
    CERT_NOT_YET_VALID = 5,
    CERT_EXPIRED = 6,
    CERT_UNKNOWN_ISSUER = 7,
    CERT_NOT_CA = 8,
    CERT_CA_AS_LEAF = 9,
    CERT_PATH_LEN_EXCEEDED = 10,
    CERT_CHAIN_TOO_DEEP = 11,
    CERT_KEY_USAGE = 12,
    CERT_EXTENDED_KEY_USAGE = 13,
    CERT_UNKNOWN_CRITICAL_EXT = 14,
    CERT_NAME_MISMATCH = 15,
    CERT_NAME_CONSTRAINTS = 16
};

enum {
    RULE_BAD_RECORD = 0,
    RULE_RECORD_OVERFLOW = 1,
    RULE_BAD_RECORD_MAC = 2,
    RULE_SEQ_OVERFLOW = 3,
    RULE_UNEXPECTED_MESSAGE = 4,
    RULE_DECODE = 5,
    RULE_ILLEGAL_PARAMETER = 6,
    RULE_VERSION_DOWNGRADE = 7,
    RULE_UNSUPPORTED_EXTENSION = 8,
    RULE_MISSING_EXTENSION = 9,
    RULE_NO_APPLICATION_PROTOCOL = 10,
    RULE_NO_COMMON_SUITE = 11,
    RULE_NO_COMMON_SIGNATURE = 12,
    RULE_NO_COMMON_GROUP = 13,
    RULE_BAD_KEY_SHARE = 14,
    RULE_BAD_SIGNATURE_SCHEME = 15,
    RULE_BAD_CERTIFICATE_VERIFY = 16,
    RULE_BAD_FINISHED = 17,
    RULE_CHAIN_TOO_LARGE = 18,
    RULE_RENEGOTIATION = 19,
    RULE_BAD_CHANGE_CIPHER_SPEC = 20,
    RULE_INTERNAL_ERROR = 21,
    RULE_UNRECOGNIZED_NAME = 22
};

enum {
    STATE_INIT = 0,
    STATE_HANDSHAKING = 1,
    STATE_ESTABLISHED = 2,
    STATE_CLOSED = 3,
    STATE_FAILED = 4
};

#define MAX_PLAIN_RECORD 16384u
#define MAX_WRITE_CHUNK (MAX_PLAIN_RECORD * 64u)
#define MAX_DNS_LEN 253u
#define MAX_ALPN_PROTO_LEN 255u
#define MAX_CERT_LIST_BYTES 65536L
/* Matches pkg/tls X509_MAX_DEPTH = 8 (1 leaf + up to 7 intermediates below the anchor). */
#define MAX_VERIFY_DEPTH 7
#define MAX_SIG_SCHEMES 6u
#define MAX_GROUPS 4u
/* Matches pkg/tls HS_MAX_IDLE = 32 (consecutive zero-data records or messages). */
#define MAX_IDLE_RECORDS 32u

static const char TLS13_CIPHERSUITES[] =
    "TLS_AES_128_GCM_SHA256:TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256";
/* The suites of Node's default list that AWS-LC has. */
static const char TLS12_CIPHERS[] =
    "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:"
    "ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:"
    "ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:"
    "ECDHE-RSA-AES128-SHA256:"
    "ECDHE-RSA-AES256-SHA384:"
    "ECDHE-ECDSA-AES128-SHA:ECDHE-RSA-AES128-SHA:"
    "ECDHE-ECDSA-AES256-SHA:ECDHE-RSA-AES256-SHA:"
    "AES128-GCM-SHA256:AES256-GCM-SHA384:AES128-SHA256:AES128-SHA:AES256-SHA";
/* Offered besides the caller's schemes. TLS 1.3 never signs a handshake with the PKCS1 ones. */
#define EXTRA_SIGALGS 4u
static const uint16_t CERT_ONLY_SIGALGS[EXTRA_SIGALGS] = {
    SSL_SIGN_ECDSA_SECP521R1_SHA512,
    SSL_SIGN_RSA_PKCS1_SHA256,
    SSL_SIGN_RSA_PKCS1_SHA384,
    SSL_SIGN_RSA_PKCS1_SHA512,
};

typedef struct {
    uint32_t kind;
    uint32_t code;
    uint32_t phase;
    uint32_t depth;
} raw_error;

typedef struct {
    uint64_t consumed;
    uint64_t tx_pending;
    int64_t not_after;
    uint32_t verified_count;
    uint32_t chain_len;
    uint16_t suite_code;
    uint16_t group_code;
    uint16_t scheme_code;
    uint16_t alpn_len;
} raw_step_out;

typedef struct {
    uint64_t consumed;
    uint64_t plain_len;
    uint64_t tx_pending;
    uint32_t has_pending;
    uint32_t peer_closed;
} raw_open_out;

_Static_assert(sizeof(void *) <= sizeof(uint64_t), "opaque handle fits in u64");
_Static_assert(sizeof(raw_error) == 16u, "raw_error ABI size");
_Static_assert(sizeof(raw_step_out) == 40u, "raw_step_out ABI size");
_Static_assert(offsetof(raw_step_out, suite_code) == 32u, "raw_step_out suite_code offset");
_Static_assert(sizeof(raw_open_out) == 32u, "raw_open_out ABI size");

typedef struct octls_ctx {
    uint8_t alive;
} octls_ctx;

typedef struct octls_conn {
    SSL_CTX *ssl_ctx;
    SSL *ssl;
    BIO *rbio; /* owned by ssl once SSL_set_bio runs */
    BIO *wbio; /* owned by ssl once SSL_set_bio runs */
    uint8_t *alpn_wire;
    size_t alpn_len;
    int verify_err;
    uint8_t verify_depth;
    uint8_t rx_alert_seen;
    uint8_t rx_alert_code;
    uint8_t saw_app_header;
    uint8_t saw_non_app;
    uint8_t saw_rx_record;
    uint8_t hs_phase;
    uint8_t rx_hs_msgs; /* saturated at MAX_IDLE_RECORDS + 1u */
    uint8_t idle;
    uint8_t peer_closed;
    uint8_t state;
} octls_conn;

static void leave_ssl(void) {
    ERR_clear_error();
}

static void set_proto_err(raw_error *err, uint32_t rule, uint32_t phase) {
    if (err == NULL) return;
    err->kind = ERR_KIND_PROTOCOL;
    err->code = rule;
    err->phase = phase;
    err->depth = 0u;
}

static void set_cert_err(raw_error *err, uint32_t fault, uint32_t depth) {
    if (err == NULL) return;
    err->kind = ERR_KIND_CERT;
    err->code = fault;
    err->phase = PHASE_CERTIFICATE;
    err->depth = depth > 255u ? 255u : depth;
}

static void set_alert_err(raw_error *err, uint8_t code, uint32_t phase) {
    if (err == NULL) return;
    err->kind = ERR_KIND_ALERT;
    err->code = (uint32_t)code;
    err->phase = phase;
    err->depth = 0u;
}

static void clear_err(raw_error *err) {
    if (err != NULL) memset(err, 0, sizeof(*err));
}

static void ctx_destroy(octls_ctx *ctx) {
    if (ctx == NULL) return;
    ERR_clear_error();
    OPENSSL_cleanse(ctx, sizeof(*ctx));
    free(ctx);
}

static void conn_destroy(octls_conn *c) {
    if (c == NULL) return;
    if (c->wbio != NULL) (void)BIO_reset(c->wbio);
    if (c->ssl != NULL) SSL_free(c->ssl);
    if (c->ssl_ctx != NULL) SSL_CTX_free(c->ssl_ctx);
    if (c->alpn_wire != NULL) {
        OPENSSL_cleanse(c->alpn_wire, c->alpn_len);
        free(c->alpn_wire);
    }
    OPENSSL_cleanse(c, sizeof(*c));
    free(c);
}

static int fits_time_t(int64_t secs, time_t *out) {
    const int is_unsigned = ((time_t)-1 > (time_t)0);
    if (is_unsigned && secs < 0) return 0;
    if (sizeof(time_t) < sizeof(int64_t)) {
        if (sizeof(time_t) != 4u) return 0;
        if (is_unsigned) {
            if (secs > (int64_t)UINT32_MAX) return 0;
        } else if (secs < (int64_t)INT32_MIN || secs > (int64_t)INT32_MAX) {
            return 0;
        }
    }
    *out = (time_t)secs;
    return 1;
}

static int alpn_wire_contains(const uint8_t *wire, size_t wire_len,
                              const uint8_t *proto, size_t proto_len) {
    size_t off = 0u;
    while (off < wire_len) {
        size_t plen = (size_t)wire[off];
        if (plen > wire_len - off - 1u) return 0;
        if (plen == proto_len && memcmp(wire + off + 1u, proto, plen) == 0) return 1;
        off += 1u + plen;
    }
    return 0;
}

static int sig_code_supported(uint16_t code) {
    switch (code) {
        case SSL_SIGN_ECDSA_SECP256R1_SHA256:
        case SSL_SIGN_ECDSA_SECP384R1_SHA384:
        case SSL_SIGN_ED25519:
        case SSL_SIGN_RSA_PSS_RSAE_SHA256:
        case SSL_SIGN_RSA_PSS_RSAE_SHA384:
        case SSL_SIGN_RSA_PSS_RSAE_SHA512:
            return 1;
        default:
            return 0;
    }
}

static int build_sigalg_prefs(const uint16_t *codes, size_t count,
                              uint16_t *out, size_t cap, size_t *out_len) {
    if (codes == NULL || count == 0u || count > MAX_SIG_SCHEMES || count + EXTRA_SIGALGS > cap) return 0;
    for (size_t i = 0u; i < count; i++) {
        if (!sig_code_supported(codes[i])) return 0;
        for (size_t j = 0u; j < i; j++) {
            if (codes[j] == codes[i]) return 0;
        }
        out[i] = codes[i];
    }
    for (size_t i = 0u; i < EXTRA_SIGALGS; i++) out[count + i] = CERT_ONLY_SIGALGS[i];
    *out_len = count + EXTRA_SIGALGS;
    return 1;
}

/* Returns X509_V_OK iff cert has valid extensions and basicConstraints CA:TRUE. */
static int check_issuer_ca(X509 *cert) {
    if (cert == NULL) return X509_V_ERR_INVALID_CA;
    int is_ca = X509_check_ca(cert);
    uint32_t ex_flags = X509_get_extension_flags(cert);
    if ((ex_flags & EXFLAG_INVALID) != 0u) return X509_V_ERR_INVALID_EXTENSION;
    if (is_ca != 1 || (ex_flags & EXFLAG_CA) == 0u) return X509_V_ERR_INVALID_CA;
    return X509_V_OK;
}

/* OpenSSL's security level 2, which Node applies and AWS-LC does not have: no keys below 112 bits of
 * strength anywhere, and no MD5 or SHA-1 signature below the trust anchor. */
static int check_strength(X509 *cert, int depth, int is_anchor) {
    EVP_PKEY *key = cert != NULL ? X509_get0_pubkey(cert) : NULL;
    if (key == NULL) return X509_V_ERR_UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY;
    int type = EVP_PKEY_id(key);
    int bits = EVP_PKEY_bits(key);
    if (((type == EVP_PKEY_RSA || type == EVP_PKEY_RSA_PSS) && bits < 2048) ||
        (type == EVP_PKEY_EC && bits < 224)) {
        return depth == 0 ? X509_V_ERR_EE_KEY_TOO_SMALL : X509_V_ERR_CA_KEY_TOO_SMALL;
    }
    int digest = NID_undef;
    if (!is_anchor && OBJ_find_sigid_algs(X509_get_signature_nid(cert), &digest, NULL) == 1 &&
        (digest == NID_sha1 || digest == NID_md5 || digest == NID_md4)) {
        return X509_V_ERR_CA_MD_TOO_WEAK;
    }
    return X509_V_OK;
}

/* Checks strength, and basicConstraints CA:TRUE on issuers (depth >= 1), recording failure code and
 * depth. Never turns failed preverify_ok into success. */
static int verify_record_cb(int preverify_ok, X509_STORE_CTX *xctx) {
    if (xctx == NULL) return 0;
    int idx = SSL_get_ex_data_X509_STORE_CTX_idx();
    SSL *ssl = (idx >= 0) ? (SSL *)X509_STORE_CTX_get_ex_data(xctx, idx) : NULL;
    octls_conn *c = (ssl != NULL) ? (octls_conn *)SSL_get_app_data(ssl) : NULL;
    if (c == NULL) return 0;
    int depth = X509_STORE_CTX_get_error_depth(xctx);
    if (preverify_ok && depth >= 0) {
        X509 *cert = X509_STORE_CTX_get_current_cert(xctx);
        STACK_OF(X509) *chain = X509_STORE_CTX_get0_chain(xctx);
        int is_anchor = chain != NULL && (size_t)depth + 1u == sk_X509_num(chain);
        int verr = depth >= 1 ? check_issuer_ca(cert) : X509_V_OK;
        if (verr == X509_V_OK) verr = check_strength(cert, depth, is_anchor);
        if (verr != X509_V_OK) {
            X509_STORE_CTX_set_error(xctx, verr);
            preverify_ok = 0;
        }
    }
    if (!preverify_ok) {
        c->verify_err = X509_STORE_CTX_get_error(xctx);
        c->verify_depth = (depth < 0) ? 0u : (depth > 255 ? 255u : (uint8_t)depth);
    }
    return preverify_ok;
}

static void info_alert_cb(const SSL *ssl, int where, int ret) {
    if ((where & SSL_CB_READ_ALERT) != SSL_CB_READ_ALERT || ssl == NULL) return;
    octls_conn *c = (octls_conn *)SSL_get_app_data(ssl);
    if (c == NULL) return;
    int level = (ret >> 8) & 0xff;
    int desc = ret & 0xff;
    if (level == SSL3_AL_FATAL ||
        (desc != SSL_AD_CLOSE_NOTIFY && desc != SSL_AD_USER_CANCELLED)) {
        c->rx_alert_seen = 1u;
        c->rx_alert_code = (uint8_t)desc;
    }
}

/* Follows the handshake and observes inbound post-handshake TLS 1.3 records (marking
 * application-data records so empty ones report STATUS_DATA) and complete handshake messages. */
static void msg_record_cb(int write_p, int version, int content_type,
                          const void *buf, size_t len, SSL *ssl, void *arg) {
    (void)version;
    (void)arg;
    if (buf == NULL || ssl == NULL || len == 0u) return;
    octls_conn *c = (octls_conn *)SSL_get_app_data(ssl);
    if (c == NULL) return;
    const uint8_t *bytes = (const uint8_t *)buf;
    if (write_p != 0) {
        if (c->state == STATE_HANDSHAKING && content_type == SSL3_RT_HANDSHAKE) {
            if (bytes[0] == SSL3_MT_CLIENT_HELLO) c->hs_phase = PHASE_SERVER_HELLO;
            else if (bytes[0] == SSL3_MT_FINISHED) c->hs_phase = PHASE_FINISHED;
        }
        return;
    }
    if (c->state == STATE_HANDSHAKING) {
        if (content_type == SSL3_RT_HANDSHAKE) {
            switch (bytes[0]) {
                case SSL3_MT_SERVER_HELLO:
                    c->hs_phase = PHASE_SERVER_HELLO;
                    break;
                case SSL3_MT_ENCRYPTED_EXTENSIONS:
                    c->hs_phase = PHASE_ENCRYPTED_EXTENSIONS;
                    break;
                case SSL3_MT_CERTIFICATE_REQUEST:
                    c->hs_phase = PHASE_CERTIFICATE;
                    break;
                case SSL3_MT_CERTIFICATE:
                    c->hs_phase = PHASE_CERTIFICATE;
                    break;
                case SSL3_MT_CERTIFICATE_VERIFY:
                    c->hs_phase = PHASE_CERTIFICATE_VERIFY;
                    break;
                case SSL3_MT_FINISHED:
                    c->hs_phase = PHASE_FINISHED;
                    break;
                default:
                    break;
            }
        }
        return;
    }
    if (c->state != STATE_ESTABLISHED) return;
    if (content_type == SSL3_RT_HEADER && len >= 5u) {
        c->saw_rx_record = 1u;
        /* AWS-LC does not emit SSL3_RT_INNER_CONTENT_TYPE and discards empty inner handshake
         * records without calling msg_record_cb, so a 17-byte outer application_data record
         * (1-byte inner content type + 16-byte AEAD tag) cannot be distinguished from an empty
         * inner handshake record via the public API. Both report 0-byte STATUS_DATA (preserving
         * Opened.Data for unpadded empty app-data) and both charge MAX_IDLE_RECORDS. Padded empty
         * app-data and partial post-handshake fragments report STATUS_HANDLED and charge idle. */
        uint16_t rlen = (uint16_t)(((uint16_t)bytes[3] << 8) | (uint16_t)bytes[4]);
        if (bytes[0] == SSL3_RT_APPLICATION_DATA && rlen == 17u) c->saw_app_header = 1u;
        else c->saw_non_app = 1u;
    } else if (content_type == SSL3_RT_HANDSHAKE) {
        c->saw_non_app = 1u;
        if (c->rx_hs_msgs <= MAX_IDLE_RECORDS) c->rx_hs_msgs++;
    } else if (content_type == SSL3_RT_ALERT || content_type == SSL3_RT_CHANGE_CIPHER_SPEC) {
        c->saw_non_app = 1u;
    }
}

static int charge_idle(octls_conn *c, uint32_t count, raw_error *err) {
    if (count > MAX_IDLE_RECORDS || (uint32_t)c->idle > MAX_IDLE_RECORDS - count) {
        (void)BIO_reset(c->wbio);
        c->state = STATE_FAILED;
        set_proto_err(err, RULE_UNEXPECTED_MESSAGE, PHASE_CONNECTED);
        return 0;
    }
    c->idle = (uint8_t)((uint32_t)c->idle + count);
    return 1;
}

static uint32_t current_phase(const octls_conn *c, uint32_t fallback) {
    if (c->state == STATE_ESTABLISHED) return PHASE_CONNECTED;
    if (c->state == STATE_INIT) return PHASE_CLIENT_HELLO;
    if (c->hs_phase <= PHASE_CONNECTED) return (uint32_t)c->hs_phase;
    return fallback;
}

static void map_verify_error(long vr, uint32_t depth, raw_error *err) {
    switch (vr) {
        case X509_V_ERR_CERT_NOT_YET_VALID:
            set_cert_err(err, CERT_NOT_YET_VALID, depth); return;
        case X509_V_ERR_CERT_HAS_EXPIRED:
            set_cert_err(err, CERT_EXPIRED, depth); return;
        case X509_V_ERR_HOSTNAME_MISMATCH:
        case X509_V_ERR_IP_ADDRESS_MISMATCH:
            set_cert_err(err, CERT_NAME_MISMATCH, depth); return;
        case X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT:
        case X509_V_ERR_UNABLE_TO_GET_ISSUER_CERT_LOCALLY:
        case X509_V_ERR_UNABLE_TO_VERIFY_LEAF_SIGNATURE:
        case X509_V_ERR_DEPTH_ZERO_SELF_SIGNED_CERT:
        case X509_V_ERR_SELF_SIGNED_CERT_IN_CHAIN:
        case X509_V_ERR_CERT_UNTRUSTED:
        case X509_V_ERR_CERT_REJECTED:
        case X509_V_ERR_CERT_REVOKED:
        case X509_V_ERR_SUBJECT_ISSUER_MISMATCH:
        case X509_V_ERR_AKID_SKID_MISMATCH:
        case X509_V_ERR_AKID_ISSUER_SERIAL_MISMATCH:
            set_cert_err(err, CERT_UNKNOWN_ISSUER, depth); return;
        case X509_V_ERR_CERT_SIGNATURE_FAILURE:
        case X509_V_ERR_UNABLE_TO_DECRYPT_CERT_SIGNATURE:
            set_cert_err(err, CERT_BAD_SIGNATURE, depth); return;
        case X509_V_ERR_CA_MD_TOO_WEAK:
            set_cert_err(err, CERT_UNSUPPORTED_SIGNATURE, depth); return;
        case X509_V_ERR_UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY:
        case X509_V_ERR_EE_KEY_TOO_SMALL:
        case X509_V_ERR_CA_KEY_TOO_SMALL:
        case X509_V_ERR_EC_KEY_EXPLICIT_PARAMS:
            set_cert_err(err, CERT_UNSUPPORTED_KEY, depth); return;
        case X509_V_ERR_INVALID_CA:
            set_cert_err(err, CERT_NOT_CA, depth); return;
        case X509_V_ERR_INVALID_NON_CA:
            set_cert_err(err, CERT_CA_AS_LEAF, depth); return;
        case X509_V_ERR_PATH_LENGTH_EXCEEDED:
        case X509_V_ERR_PROXY_PATH_LENGTH_EXCEEDED:
            set_cert_err(err, CERT_PATH_LEN_EXCEEDED, depth); return;
        case X509_V_ERR_CERT_CHAIN_TOO_LONG:
            set_cert_err(err, CERT_CHAIN_TOO_DEEP, depth); return;
        case X509_V_ERR_KEYUSAGE_NO_CERTSIGN:
        case X509_V_ERR_KEYUSAGE_NO_DIGITAL_SIGNATURE:
            set_cert_err(err, CERT_KEY_USAGE, depth); return;
        case X509_V_ERR_INVALID_PURPOSE:
            set_cert_err(err, CERT_EXTENDED_KEY_USAGE, depth); return;
        case X509_V_ERR_UNHANDLED_CRITICAL_EXTENSION:
            set_cert_err(err, CERT_UNKNOWN_CRITICAL_EXT, depth); return;
        case X509_V_ERR_PERMITTED_VIOLATION:
        case X509_V_ERR_EXCLUDED_VIOLATION:
        case X509_V_ERR_SUBTREE_MINMAX:
        case X509_V_ERR_UNSUPPORTED_CONSTRAINT_TYPE:
        case X509_V_ERR_UNSUPPORTED_CONSTRAINT_SYNTAX:
        case X509_V_ERR_UNSUPPORTED_NAME_SYNTAX:
        case X509_V_ERR_NAME_CONSTRAINTS_WITHOUT_SANS:
            set_cert_err(err, CERT_NAME_CONSTRAINTS, depth); return;
        case X509_V_ERR_OUT_OF_MEM:
        case X509_V_ERR_INVALID_CALL:
        case X509_V_ERR_STORE_LOOKUP:
            set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CERTIFICATE); return;
        case X509_V_ERR_INVALID_EXTENSION:
        default:
            set_cert_err(err, CERT_BAD_ENCODING, depth); return;
    }
}

static uint32_t map_ssl_reason(int reason, uint32_t phase) {
    switch (reason) {
        case SSL_R_DECRYPTION_FAILED:
        case SSL_R_DECRYPTION_FAILED_OR_BAD_RECORD_MAC:
            return RULE_BAD_RECORD_MAC;
        case SSL_R_RECORD_TOO_LARGE:
        case SSL_R_ENCRYPTED_LENGTH_TOO_LONG:
        case SSL_R_DATA_LENGTH_TOO_LONG:
            return RULE_RECORD_OVERFLOW;
        case SSL_R_RECORD_LENGTH_MISMATCH:
        case SSL_R_UNEXPECTED_RECORD:
            return RULE_BAD_RECORD;
        case SSL_R_BAD_CHANGE_CIPHER_SPEC:
            return RULE_BAD_CHANGE_CIPHER_SPEC;
        case SSL_R_UNEXPECTED_MESSAGE:
        case SSL_R_EXCESS_HANDSHAKE_DATA:
        case SSL_R_TOO_MANY_KEY_UPDATES:
        case SSL_R_TOO_MANY_WARNING_ALERTS:
        case SSL_R_TOO_MANY_EMPTY_FRAGMENTS:
            return RULE_UNEXPECTED_MESSAGE;
        case SSL_R_DECODE_ERROR:
        case SSL_R_BAD_HANDSHAKE_RECORD:
        case SSL_R_BAD_PACKET_LENGTH:
        case SSL_R_BAD_LENGTH:
        case SSL_R_LENGTH_MISMATCH:
        case SSL_R_BAD_DIGEST_LENGTH:
            return RULE_DECODE;
        case SSL_R_UNSUPPORTED_PROTOCOL:
        case SSL_R_VERSION_TOO_LOW:
        case SSL_R_VERSION_TOO_HIGH:
        case SSL_R_WRONG_VERSION_NUMBER:
        case SSL_R_WRONG_SSL_VERSION:
        case SSL_R_NO_PROTOCOLS_AVAILABLE:
        case SSL_R_INAPPROPRIATE_FALLBACK:
            return RULE_VERSION_DOWNGRADE;
        case SSL_R_UNEXPECTED_EXTENSION:
            return RULE_UNSUPPORTED_EXTENSION;
        case SSL_R_MISSING_EXTENSION:
        case SSL_R_MISSING_KEY_SHARE:
            return RULE_MISSING_EXTENSION;
        case SSL_R_NO_APPLICATION_PROTOCOL:
            return RULE_NO_APPLICATION_PROTOCOL;
        case SSL_R_NO_SHARED_CIPHER:
        case SSL_R_NO_CIPHERS_AVAILABLE:
            return RULE_NO_COMMON_SUITE;
        case SSL_R_NO_COMMON_SIGNATURE_ALGORITHMS:
            return RULE_NO_COMMON_SIGNATURE;
        case SSL_R_NO_SHARED_GROUP:
        case SSL_R_WRONG_CURVE:
            return RULE_NO_COMMON_GROUP;
        case SSL_R_BAD_ECPOINT:
            return RULE_BAD_KEY_SHARE;
        case SSL_R_WRONG_SIGNATURE_TYPE:
            return RULE_BAD_SIGNATURE_SCHEME;
        case SSL_R_BAD_SIGNATURE:
            return RULE_BAD_CERTIFICATE_VERIFY;
        case SSL_R_DIGEST_CHECK_FAILED:
            return RULE_BAD_FINISHED;
        case SSL_R_EXCESSIVE_MESSAGE_SIZE:
            return (phase == PHASE_CERTIFICATE) ? RULE_CHAIN_TOO_LARGE : RULE_DECODE;
        case SSL_R_ERROR_PARSING_EXTENSION:
        case SSL_R_BAD_ALERT:
        case SSL_R_WRONG_CIPHER_RETURNED:
            return RULE_ILLEGAL_PARAMETER;
        case SSL_R_RENEGOTIATION_ENCODING_ERR:
        case SSL_R_RENEGOTIATION_MISMATCH:
        case SSL_R_RENEGOTIATION_EMS_MISMATCH:
            return RULE_RENEGOTIATION;
        default:
            return RULE_INTERNAL_ERROR;
    }
}

static void capture_ssl_error(const octls_conn *c, int ssl_err,
                              uint32_t fallback, raw_error *err) {
    uint32_t phase = current_phase(c, fallback);
    int ssl_reason = 0;
    uint32_t code = 0;
    while ((code = ERR_get_error()) != 0u) {
        if (ERR_GET_LIB(code) == ERR_LIB_SSL) {
            int r = ERR_GET_REASON(code);
            if (r == SSL_R_CERTIFICATE_VERIFY_FAILED || ssl_reason == 0) {
                ssl_reason = r;
            }
        }
    }
    if (c->rx_alert_seen) {
        set_alert_err(err, c->rx_alert_code, phase);
        return;
    }
    if (ssl_err == SSL_ERROR_ZERO_RETURN) {
        if ((SSL_get_shutdown(c->ssl) & SSL_RECEIVED_SHUTDOWN) != 0) {
            set_alert_err(err, (uint8_t)SSL_AD_CLOSE_NOTIFY, phase);
        } else if (err != NULL) {
            err->kind = ERR_KIND_TRUNCATED;
            err->code = 0u;
            err->phase = phase;
            err->depth = 0u;
        }
        return;
    }
    long vr = SSL_get_verify_result(c->ssl);
    if (c->state != STATE_ESTABLISHED && vr != X509_V_OK &&
        (ssl_reason == SSL_R_CERTIFICATE_VERIFY_FAILED || c->verify_err != X509_V_OK)) {
        uint32_t depth = (c->verify_err == vr) ? (uint32_t)c->verify_depth : 0u;
        map_verify_error(vr, depth, err);
        return;
    }
    if (ssl_reason >= SSL_AD_REASON_OFFSET && ssl_reason <= SSL_AD_REASON_OFFSET + 255) {
        set_alert_err(err, (uint8_t)(ssl_reason - SSL_AD_REASON_OFFSET), phase);
        return;
    }
    /* msg_record_cb advances hs_phase to PHASE_CERTIFICATE only once a complete Certificate
     * arrives, so an oversized Certificate after EncryptedExtensions fails while phase is still
     * PHASE_ENCRYPTED_EXTENSIONS. Because AWS-LC rejects before msg_record_cb sees the type byte,
     * any other oversized handshake message right after EncryptedExtensions also maps here. */
    if (ssl_reason == SSL_R_EXCESSIVE_MESSAGE_SIZE &&
        phase == PHASE_ENCRYPTED_EXTENSIONS) {
        phase = PHASE_CERTIFICATE;
    }
    set_proto_err(err, map_ssl_reason(ssl_reason, phase), phase);
}

static int asn1_time_to_unix(const ASN1_TIME *t, int64_t *out) {
    if (t == NULL) return 0;
    ASN1_TIME *epoch = ASN1_TIME_new();
    if (epoch == NULL) return 0;
    int ok = 0;
    int days = 0;
    int secs = 0;
    if (ASN1_TIME_set_string_X509(epoch, "19700101000000Z") == 1 &&
        ASN1_TIME_diff(&days, &secs, epoch, t) == 1) {
        int64_t d = (int64_t)days;
        int64_t s = (int64_t)secs;
        if (d <= INT64_MAX / 86400 && d >= INT64_MIN / 86400) {
            int64_t base = d * 86400;
            if ((s >= 0 && base <= INT64_MAX - s) || (s < 0 && base >= INT64_MIN - s)) {
                *out = base + s;
                ok = 1;
            }
        }
    }
    ASN1_TIME_free(epoch);
    return ok;
}

static uint16_t map_group_id(uint16_t id) {
    if (id == 0x001du || id == 0x0017u || id == 0x0018u) return id;
    return 0u;
}

static int build_group_prefs(const uint16_t *codes, size_t count,
                             uint16_t out[MAX_GROUPS], size_t *out_len) {
    if (count == 0u) {
        out[0] = 0x001du;
        out[1] = 0x0017u;
        out[2] = 0x0018u;
        out[3] = 0x0019u;
        *out_len = 4u;
        return 1;
    }
    if (codes == NULL || count > MAX_GROUPS) return 0;
    for (size_t i = 0u; i < count; i++) {
        if (map_group_id(codes[i]) == 0u) return 0;
        for (size_t j = 0u; j < i; j++) {
            if (codes[j] == codes[i]) return 0;
        }
        out[i] = codes[i];
    }
    *out_len = count;
    return 1;
}

static uint16_t map_peer_sig_scheme(const SSL *ssl) {
    uint16_t alg = SSL_get_peer_signature_algorithm(ssl);
    return sig_code_supported(alg) ? alg : 0u;
}

static int extract_peer_info(octls_conn *c, uint8_t *alpn_out, size_t alpn_cap,
                             raw_step_out *out, raw_error *err) {
    const int version = SSL_version(c->ssl);
    if (version != TLS1_3_VERSION && version != TLS1_2_VERSION) {
        set_proto_err(err, RULE_VERSION_DOWNGRADE, PHASE_SERVER_HELLO);
        return 0;
    }
    long vr = SSL_get_verify_result(c->ssl);
    if (vr != X509_V_OK) {
        map_verify_error(vr, (uint32_t)c->verify_depth, err);
        return 0;
    }
    STACK_OF(X509) *chain = SSL_get0_verified_chain(c->ssl);
    size_t count = (chain != NULL) ? sk_X509_num(chain) : 0u;
    if (count == 0u) {
        set_cert_err(err, CERT_UNKNOWN_ISSUER, 0u);
        return 0;
    }
    /* pkg/tls PeerInfo.chain_len excludes the signing anchor; a pinned leaf has length 1. */
    size_t chain_len = (count == 1u) ? 1u : (count - 1u);
    if (chain_len > 255u || count > 256u) {
        set_cert_err(err, CERT_CHAIN_TOO_DEEP, 255u);
        return 0;
    }
    X509 *leaf = sk_X509_value(chain, 0);
    if (leaf == NULL) {
        set_cert_err(err, CERT_UNKNOWN_ISSUER, 0u);
        return 0;
    }
    const SSL_CIPHER *cipher = SSL_get_current_cipher(c->ssl);
    if (cipher == NULL) {
        set_proto_err(err, RULE_ILLEGAL_PARAMETER, PHASE_SERVER_HELLO);
        return 0;
    }
    /* tls.PeerInfo can name TLS 1.3 parameters only. Whatever it cannot name is reported as the
     * nearest one it can. Nothing here decides on these fields. */
    uint16_t suite = SSL_CIPHER_get_protocol_id(cipher);
    if (version == TLS1_2_VERSION) suite = (SSL_CIPHER_get_bits(cipher, NULL) == 256) ? 0x1302u : 0x1301u;
    uint16_t group = map_group_id(SSL_get_group_id(c->ssl));
    if (group == 0u) group = 0x0018u;
    uint16_t scheme = map_peer_sig_scheme(c->ssl);
    if (scheme == 0u) scheme = SSL_SIGN_RSA_PSS_RSAE_SHA256;
    int64_t not_after = 0;
    if (!asn1_time_to_unix(X509_get0_notAfter(leaf), &not_after)) {
        set_cert_err(err, CERT_BAD_ENCODING, 0u);
        return 0;
    }
    const unsigned char *alpn = NULL;
    unsigned int alpn_len = 0u;
    SSL_get0_alpn_selected(c->ssl, &alpn, &alpn_len);
    if (alpn_len > 0u) {
        if (c->alpn_len == 0u) {
            set_proto_err(err, RULE_UNSUPPORTED_EXTENSION, PHASE_ENCRYPTED_EXTENSIONS);
            return 0;
        }
        if (alpn == NULL || alpn_len > MAX_ALPN_PROTO_LEN ||
            !alpn_wire_contains(c->alpn_wire, c->alpn_len, alpn, (size_t)alpn_len)) {
            set_proto_err(err, RULE_ILLEGAL_PARAMETER, PHASE_ENCRYPTED_EXTENSIONS);
            return 0;
        }
        if (alpn_out == NULL || (size_t)alpn_len > alpn_cap) {
            set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_ENCRYPTED_EXTENSIONS);
            return 0;
        }
        memcpy(alpn_out, alpn, (size_t)alpn_len);
    }
    out->not_after = not_after;
    out->verified_count = (uint32_t)count;
    out->chain_len = (uint32_t)chain_len;
    out->suite_code = suite;
    out->group_code = group;
    out->scheme_code = scheme;
    out->alpn_len = (uint16_t)alpn_len;
    return 1;
}

static int ssl_write_all(octls_conn *c, const uint8_t *data, size_t len, raw_error *err) {
    size_t off = 0u;
    while (off < len) {
        size_t chunk = len - off;
        if (chunk > MAX_WRITE_CHUNK) chunk = MAX_WRITE_CHUNK;
        size_t written = 0u;
        ERR_clear_error();
        int wr = SSL_write_ex(c->ssl, data + off, chunk, &written);
        if (wr != 1 || written != chunk) {
            int se = SSL_get_error(c->ssl, wr);
            capture_ssl_error(c, se, PHASE_CONNECTED, err);
            c->state = STATE_FAILED;
            return 0;
        }
        off += written;
    }
    return 1;
}

octls_ctx *octls_ctx_new(void) {
    ERR_clear_error();
    octls_ctx *ctx = calloc(1u, sizeof(*ctx));
    if (ctx == NULL) return NULL;
    ctx->alive = 1u;
    return ctx;
}

void octls_ctx_free(octls_ctx *ctx) {
    if (ctx == NULL) return;
    ctx_destroy(ctx);
}

static int configure_server_name(SSL *ssl, X509_VERIFY_PARAM *param,
                                 uint32_t name_kind, const uint8_t *name, size_t name_len) {
    if (name == NULL) return 0;
    X509_VERIFY_PARAM_set_hostflags(
        param, X509_CHECK_FLAG_NO_PARTIAL_WILDCARDS);
    if (name_kind == NAME_KIND_DNS) {
        if (name_len == 0u || name_len > MAX_DNS_LEN) return 0;
        char host[MAX_DNS_LEN + 1u];
        memcpy(host, name, name_len);
        host[name_len] = '\0';
        int ok = (SSL_set_tlsext_host_name(ssl, host) == 1 &&
                  X509_VERIFY_PARAM_set1_host(param, host, name_len) == 1);
        OPENSSL_cleanse(host, name_len + 1u);
        return ok;
    }
    /* RFC 6066: never send SNI for IP literals. */
    if (name_kind == NAME_KIND_IP4 && name_len == 4u) {
        return X509_VERIFY_PARAM_set1_ip(param, name, 4u) == 1;
    }
    if (name_kind == NAME_KIND_IP6 && name_len == 16u) {
        return X509_VERIFY_PARAM_set1_ip(param, name, 16u) == 1;
    }
    return 0;
}

octls_conn *octls_conn_new(octls_ctx *ctx,
                                   uint32_t name_kind, const uint8_t *name, size_t name_len,
                                   const uint8_t *alpn_wire, size_t alpn_len,
                                   const uint16_t *sig_codes, size_t sig_count,
                                   const uint16_t *group_codes, size_t group_count,
                                   int64_t now_secs, raw_error *err) {
    clear_err(err);
    if (ctx == NULL || ctx->alive == 0u) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        return NULL;
    }
    time_t check_time = 0;
    uint16_t sigalgs[MAX_SIG_SCHEMES + EXTRA_SIGALGS];
    size_t sigalgs_len = 0u;
    uint16_t groups[MAX_GROUPS];
    size_t groups_len = 0u;
    if (name == NULL ||
        (alpn_len > 0u && (alpn_wire == NULL || alpn_len > (size_t)UINT_MAX)) ||
        !fits_time_t(now_secs, &check_time) ||
        !build_sigalg_prefs(sig_codes, sig_count, sigalgs, MAX_SIG_SCHEMES + EXTRA_SIGALGS, &sigalgs_len) ||
        !build_group_prefs(group_codes, group_count, groups, &groups_len)) {
        set_proto_err(err, RULE_ILLEGAL_PARAMETER, PHASE_CLIENT_HELLO);
        return NULL;
    }

    ERR_clear_error();
    uint32_t fail_rule = RULE_INTERNAL_ERROR;
    octls_conn *c = calloc(1u, sizeof(*c));
    if (c == NULL) goto fail;
    c->hs_phase = PHASE_CLIENT_HELLO;
    c->verify_err = X509_V_OK;
    c->state = STATE_INIT;

    if (alpn_len > 0u) {
        c->alpn_wire = malloc(alpn_len);
        if (c->alpn_wire == NULL) goto fail;
        memcpy(c->alpn_wire, alpn_wire, alpn_len);
        c->alpn_len = alpn_len;
    }

    c->ssl_ctx = SSL_CTX_new(TLS_client_method());
    if (c->ssl_ctx == NULL) goto fail;
    if (SSL_CTX_set_min_proto_version(c->ssl_ctx, TLS1_2_VERSION) != 1 ||
        SSL_CTX_set_max_proto_version(c->ssl_ctx, TLS1_3_VERSION) != 1 ||
        SSL_CTX_set_strict_cipher_list(c->ssl_ctx, TLS12_CIPHERS) != 1 ||
        SSL_CTX_set_ciphersuites(c->ssl_ctx, TLS13_CIPHERSUITES) != 1 ||
        SSL_CTX_set1_group_ids(c->ssl_ctx, groups, groups_len) != 1) {
        goto fail;
    }
    if (SSL_CTX_set_verify_algorithm_prefs(c->ssl_ctx, sigalgs, sigalgs_len) != 1) {
        fail_rule = RULE_ILLEGAL_PARAMETER;
        goto fail;
    }
    /* No session caching or resumption; TLS 1.3 NewSessionTicket records are discarded. */
    (void)SSL_CTX_set_session_cache_mode(c->ssl_ctx, SSL_SESS_CACHE_OFF);
    (void)SSL_CTX_set_options(c->ssl_ctx, SSL_OP_NO_TICKET);
#ifdef SSL_OP_NO_RX_CERTIFICATE_COMPRESSION
    (void)SSL_CTX_set_options(c->ssl_ctx, SSL_OP_NO_RX_CERTIFICATE_COMPRESSION);
#endif
    (void)SSL_CTX_clear_mode(c->ssl_ctx, SSL_MODE_ENABLE_PARTIAL_WRITE);
    (void)SSL_CTX_set_max_cert_list(c->ssl_ctx, MAX_CERT_LIST_BYTES);
    SSL_CTX_set_verify(c->ssl_ctx, SSL_VERIFY_PEER, verify_record_cb);
    SSL_CTX_set_verify_depth(c->ssl_ctx, MAX_VERIFY_DEPTH);

    c->ssl = SSL_new(c->ssl_ctx);
    if (c->ssl == NULL || SSL_set_app_data(c->ssl, c) != 1) goto fail;
    SSL_set_info_callback(c->ssl, info_alert_cb);
    SSL_set_msg_callback(c->ssl, msg_record_cb);
    SSL_set_connect_state(c->ssl);

    X509_VERIFY_PARAM *param = SSL_get0_param(c->ssl);
    if (param == NULL || !configure_server_name(c->ssl, param, name_kind, name, name_len)) {
        fail_rule = RULE_ILLEGAL_PARAMETER;
        goto fail;
    }
    X509_VERIFY_PARAM_set_time(param, check_time);
    if (X509_VERIFY_PARAM_set_flags(
            param, X509_V_FLAG_USE_CHECK_TIME | X509_V_FLAG_TRUSTED_FIRST) != 1) {
        goto fail;
    }
    if (alpn_len > 0u && SSL_set_alpn_protos(c->ssl, alpn_wire, (unsigned int)alpn_len) != 0) {
        fail_rule = RULE_ILLEGAL_PARAMETER;
        goto fail;
    }

    BIO *rbio = BIO_new(BIO_s_mem());
    BIO *wbio = BIO_new(BIO_s_mem());
    if (rbio == NULL || wbio == NULL) {
        BIO_free(rbio);
        BIO_free(wbio);
        goto fail;
    }
    (void)BIO_set_mem_eof_return(rbio, -1);
    SSL_set_bio(c->ssl, rbio, wbio);
    c->rbio = rbio;
    c->wbio = wbio;

    leave_ssl();
    return c;

fail:
    set_proto_err(err, fail_rule, PHASE_CLIENT_HELLO);
    conn_destroy(c);
    leave_ssl();
    return NULL;
}

int32_t octls_conn_add_anchor(octls_conn *c,
                                  const uint8_t *der, size_t der_len, raw_error *err) {
    clear_err(err);
    if (c == NULL) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        return STATUS_ERR_INVALID_ARG;
    }
    if (der == NULL || der_len == 0u || der_len > (size_t)LONG_MAX) {
        set_cert_err(err, CERT_BAD_ENCODING, 0u);
        return STATUS_ERR_INVALID_ARG;
    }
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_INIT) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        rc = STATUS_ERR_STATE;
        goto done;
    }
    X509 *cert = X509_new();
    if (cert == NULL) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        rc = STATUS_ERR_NOMEM;
        goto done;
    }
    const unsigned char *p = der;
    if (d2i_X509(&cert, &p, (long)der_len) == NULL || p != der + der_len) {
        X509_free(cert);
        set_cert_err(err, CERT_BAD_ENCODING, 0u);
        rc = STATUS_ERR_TLS;
        goto done;
    }
    X509_STORE *store = SSL_CTX_get_cert_store(c->ssl_ctx);
    if (store == NULL) {
        X509_free(cert);
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        rc = STATUS_ERR_TLS;
        goto done;
    }
    if (X509_STORE_add_cert(store, cert) != 1) {
        uint32_t e = ERR_peek_last_error();
        if (ERR_GET_LIB(e) != ERR_LIB_X509 ||
            ERR_GET_REASON(e) != X509_R_CERT_ALREADY_IN_HASH_TABLE) {
            X509_free(cert);
            set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
            rc = STATUS_ERR_TLS;
            goto done;
        }
    }
    X509_free(cert);

done:
    leave_ssl();
    return rc;
}

/* Feeds at most one caller-framed record (or offending 5-byte header) and runs SSL_do_handshake. */
int32_t octls_conn_step(octls_conn *c,
                            const uint8_t *rec, size_t rec_len,
                            uint8_t *alpn_out, size_t alpn_cap,
                            raw_step_out *out, raw_error *err) {
    clear_err(err);
    if (c == NULL || out == NULL || (rec_len > 0u && rec == NULL) ||
        (alpn_cap > 0u && alpn_out == NULL)) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CLIENT_HELLO);
        return STATUS_ERR_INVALID_ARG;
    }
    memset(out, 0, sizeof(*out));
    ERR_clear_error();
    int32_t rc = STATUS_NEED_MORE;
    if (c->state == STATE_INIT) {
        c->state = STATE_HANDSHAKING;
    } else if (c->state != STATE_HANDSHAKING) {
        set_proto_err(err, RULE_INTERNAL_ERROR,
                      c->state == STATE_ESTABLISHED ? PHASE_CONNECTED : PHASE_CLIENT_HELLO);
        rc = STATUS_ERR_STATE;
        goto done;
    }

    if (rec_len > 0u) {
        size_t written = 0u;
        if (BIO_write_ex(c->rbio, rec, rec_len, &written) != 1 || written != rec_len) {
            out->consumed = (uint64_t)written;
            set_proto_err(err, RULE_INTERNAL_ERROR, current_phase(c, PHASE_SERVER_HELLO));
            c->state = STATE_FAILED;
            rc = STATUS_ERR_TLS;
            goto finish;
        }
        out->consumed = (uint64_t)written;
    }

    ERR_clear_error();
    int hr = SSL_do_handshake(c->ssl);
    if (hr == 1) {
        if (!extract_peer_info(c, alpn_out, alpn_cap, out, err)) {
            (void)BIO_reset(c->wbio);
            c->state = STATE_FAILED;
            rc = STATUS_ERR_TLS;
        } else {
            if (c->alpn_wire != NULL) {
                OPENSSL_cleanse(c->alpn_wire, c->alpn_len);
                free(c->alpn_wire);
                c->alpn_wire = NULL;
                c->alpn_len = 0u;
            }
            c->state = STATE_ESTABLISHED;
            /* Leave wbio buffered so the caller checks the verified chain before draining. */
            rc = STATUS_ESTABLISHED;
        }
    } else {
        int se = SSL_get_error(c->ssl, hr);
        if (se == SSL_ERROR_WANT_READ) {
            if (err != NULL) err->phase = current_phase(c, PHASE_SERVER_HELLO);
            rc = STATUS_NEED_MORE;
        } else if (se == SSL_ERROR_WANT_WRITE) {
            (void)BIO_reset(c->wbio);
            c->state = STATE_FAILED;
            set_proto_err(err, RULE_INTERNAL_ERROR, current_phase(c, PHASE_FINISHED));
            rc = STATUS_ERR_TLS;
        } else {
            capture_ssl_error(c, se, PHASE_SERVER_HELLO, err);
            c->state = STATE_FAILED;
            rc = STATUS_ERR_TLS;
        }
    }

finish:
    out->tx_pending = (uint64_t)BIO_ctrl_pending(c->wbio);

done:
    leave_ssl();
    return rc;
}

int32_t octls_conn_chain_cert(octls_conn *c, uint32_t index,
                                  uint8_t *out, size_t out_cap, uint64_t *need_len) {
    if (c == NULL || need_len == NULL || (out_cap > 0u && out == NULL)) {
        return STATUS_ERR_INVALID_ARG;
    }
    *need_len = 0u;
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_ESTABLISHED) { rc = STATUS_ERR_STATE; goto done; }
    STACK_OF(X509) *chain = SSL_get0_verified_chain(c->ssl);
    size_t count = (chain != NULL) ? sk_X509_num(chain) : 0u;
    if (count == 0u || (size_t)index >= count) { rc = STATUS_ERR_INVALID_ARG; goto done; }
    X509 *cert = sk_X509_value(chain, (size_t)index);
    if (cert == NULL) { rc = STATUS_ERR_TLS; goto done; }
    int n = i2d_X509(cert, NULL);
    if (n <= 0) { rc = STATUS_ERR_TLS; goto done; }
    *need_len = (uint64_t)n;
    if (out_cap < (size_t)n) { rc = STATUS_ERR_BUF_TOO_SMALL; goto done; }
    unsigned char *p = out;
    int w = i2d_X509(cert, &p);
    rc = (w == n) ? STATUS_OK : STATUS_ERR_TLS;

done:
    leave_ssl();
    return rc;
}

/* AWS-LC queues a peer-requested KeyUpdate until SSL_write; flush it with a zero-length write. */
static int flush_pending_key_update(octls_conn *c, raw_error *err) {
    if (SSL_get_key_update_type(c->ssl) == SSL_KEY_UPDATE_NONE) return 1;
    ERR_clear_error();
    int wr = SSL_write(c->ssl, NULL, 0);
    if (wr < 0 || SSL_get_key_update_type(c->ssl) != SSL_KEY_UPDATE_NONE) {
        int ke = SSL_get_error(c->ssl, wr);
        capture_ssl_error(c, ke, PHASE_CONNECTED, err);
        c->state = STATE_FAILED;
        return 0;
    }
    return 1;
}

/* Trusted certificates that the reader of Blood does not take, such as a CA with a P-521 key.
 * main fills this before the first connection and nothing changes it later. */
static X509 *kept_roots[256];
static size_t kept_count;

int32_t octls_keep_root(const uint8_t *der, size_t der_len) {
    int32_t rc = STATUS_ERR_INVALID_ARG;
    if (der != NULL && der_len > 0u && der_len <= (size_t)LONG_MAX &&
        kept_count < sizeof kept_roots / sizeof *kept_roots) {
        const unsigned char *p = der;
        X509 *cert = d2i_X509(NULL, &p, (long)der_len);
        if (cert != NULL && p == der + der_len) {
            kept_roots[kept_count++] = cert;
            rc = STATUS_OK;
        } else {
            X509_free(cert);
        }
    }
    leave_ssl();
    return rc;
}

int32_t octls_conn_add_kept(octls_conn *c) {
    if (c == NULL || c->state != STATE_INIT) return STATUS_ERR_INVALID_ARG;
    X509_STORE *store = SSL_CTX_get_cert_store(c->ssl_ctx);
    if (store == NULL) return STATUS_ERR_TLS;
    for (size_t i = 0u; i < kept_count; i++) (void)X509_STORE_add_cert(store, kept_roots[i]);
    leave_ssl();
    return STATUS_OK;
}

/* Feeds at most one caller-framed record (or offending 5-byte header) unless data is buffered. */
int32_t octls_conn_open_record(octls_conn *c,
                                   const uint8_t *rec, size_t rec_len,
                                   uint8_t *plain_out, size_t plain_cap,
                                   raw_open_out *out, raw_error *err) {
    clear_err(err);
    if (c == NULL || out == NULL || plain_out == NULL || plain_cap == 0u ||
        (rec_len > 0u && rec == NULL)) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
        return STATUS_ERR_INVALID_ARG;
    }
    memset(out, 0, sizeof(*out));
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_ESTABLISHED) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
        rc = STATUS_ERR_STATE;
        goto done;
    }

    size_t wbio_before = BIO_ctrl_pending(c->wbio);
    int had_buffered = (SSL_has_pending(c->ssl) != 0) || (BIO_ctrl_pending(c->rbio) > 0u);
    size_t fed = 0u;
    if (!had_buffered) {
        if (c->peer_closed) {
            rc = STATUS_PEER_CLOSED;
            goto finish;
        }
        if (rec_len == 0u) {
            rc = STATUS_NEED_MORE;
            goto finish;
        }
        size_t written = 0u;
        if (BIO_write_ex(c->rbio, rec, rec_len, &written) != 1 || written != rec_len) {
            out->consumed = (uint64_t)written;
            set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
            c->state = STATE_FAILED;
            rc = STATUS_ERR_TLS;
            goto finish;
        }
        fed = written;
        out->consumed = (uint64_t)fed;
    }

    size_t read_cap = (plain_cap < MAX_PLAIN_RECORD) ? plain_cap : MAX_PLAIN_RECORD;
    size_t read_n = 0u;
    c->saw_app_header = 0u;
    c->saw_non_app = 0u;
    c->saw_rx_record = 0u;
    c->rx_hs_msgs = 0u;
    ERR_clear_error();
    int rr = SSL_read_ex(c->ssl, plain_out, read_cap, &read_n);
    if (rr == 1) {
        if (c->rx_hs_msgs > 0u && !charge_idle(c, (uint32_t)c->rx_hs_msgs, err)) {
            OPENSSL_cleanse(plain_out, read_cap);
            rc = STATUS_ERR_TLS;
        } else if (read_n > 0u) {
            c->idle = 0u;
            out->plain_len = (uint64_t)read_n;
            rc = STATUS_DATA;
        } else if (c->rx_hs_msgs == 0u && !charge_idle(c, 1u, err)) {
            OPENSSL_cleanse(plain_out, read_cap);
            rc = STATUS_ERR_TLS;
        } else {
            out->plain_len = 0u;
            rc = STATUS_DATA;
        }
        if (rc == STATUS_DATA && !flush_pending_key_update(c, err)) {
            OPENSSL_cleanse(plain_out, read_cap);
            out->plain_len = 0u;
            rc = STATUS_ERR_TLS;
        }
    } else {
        int se = SSL_get_error(c->ssl, rr);
        OPENSSL_cleanse(plain_out, read_cap);
        if (se == SSL_ERROR_ZERO_RETURN) {
            c->peer_closed = 1u;
            rc = STATUS_PEER_CLOSED;
        } else if (se == SSL_ERROR_WANT_READ || se == SSL_ERROR_WANT_WRITE) {
            if (c->saw_rx_record || c->rx_hs_msgs > 0u) {
                uint32_t charge = (c->rx_hs_msgs > 0u) ? (uint32_t)c->rx_hs_msgs : 1u;
                if (!charge_idle(c, charge, err)) rc = STATUS_ERR_TLS;
            }
            if (rc == STATUS_OK && !flush_pending_key_update(c, err)) {
                rc = STATUS_ERR_TLS;
            }
            if (rc == STATUS_OK) {
                int rbio_empty = (BIO_ctrl_pending(c->rbio) == 0u);
                int drained_buf = had_buffered && SSL_has_pending(c->ssl) == 0 && rbio_empty;
                int saw_empty_app = c->saw_app_header && !c->saw_non_app && c->rx_hs_msgs == 0u;
                if (se == SSL_ERROR_WANT_READ && read_n == 0u && saw_empty_app && rbio_empty) {
                    out->plain_len = 0u;
                    rc = STATUS_DATA;
                } else if (fed > 0u || BIO_ctrl_pending(c->wbio) > wbio_before || drained_buf) {
                    rc = STATUS_HANDLED;
                } else {
                    rc = STATUS_NEED_MORE;
                }
            }
        } else {
            capture_ssl_error(c, se, PHASE_CONNECTED, err);
            c->state = STATE_FAILED;
            rc = STATUS_ERR_TLS;
        }
    }

finish:
    out->tx_pending = (uint64_t)BIO_ctrl_pending(c->wbio);
    out->has_pending = (SSL_has_pending(c->ssl) != 0 || BIO_ctrl_pending(c->rbio) > 0u) ? 1u : 0u;
    out->peer_closed = c->peer_closed;

done:
    leave_ssl();
    return rc;
}

int32_t octls_conn_seal_pair(octls_conn *c,
                                 const uint8_t *head, size_t head_len,
                                 const uint8_t *body, size_t body_len,
                                 uint64_t *tx_pending, raw_error *err) {
    clear_err(err);
    if (c == NULL || tx_pending == NULL || (head_len > 0u && head == NULL) ||
        (body_len > 0u && body == NULL)) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
        return STATUS_ERR_INVALID_ARG;
    }
    *tx_pending = 0u;
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_ESTABLISHED) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
        rc = STATUS_ERR_STATE;
        goto done;
    }
    int ok = 1;
    if (head_len > 0u && body_len > 0u &&
        head_len <= MAX_PLAIN_RECORD && body_len <= MAX_PLAIN_RECORD - head_len) {
        uint8_t combined[MAX_PLAIN_RECORD];
        size_t total = head_len + body_len;
        memcpy(combined, head, head_len);
        memcpy(combined + head_len, body, body_len);
        ok = ssl_write_all(c, combined, total, err);
        OPENSSL_cleanse(combined, total);
    } else {
        if (head_len > 0u) ok = ssl_write_all(c, head, head_len, err);
        if (ok && body_len > 0u) ok = ssl_write_all(c, body, body_len, err);
    }
    if (ok && (head_len > 0u || body_len > 0u)) c->idle = 0u;
    *tx_pending = (uint64_t)BIO_ctrl_pending(c->wbio);
    rc = ok ? STATUS_OK : STATUS_ERR_TLS;

done:
    leave_ssl();
    return rc;
}

int32_t octls_conn_update_keys(octls_conn *c, uint32_t request,
                                   uint64_t *tx_pending, raw_error *err) {
    clear_err(err);
    if (c == NULL || tx_pending == NULL || request > 1u) {
        set_proto_err(err, RULE_ILLEGAL_PARAMETER, PHASE_CONNECTED);
        return STATUS_ERR_INVALID_ARG;
    }
    *tx_pending = 0u;
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_ESTABLISHED) {
        set_proto_err(err, RULE_INTERNAL_ERROR, PHASE_CONNECTED);
        rc = STATUS_ERR_STATE;
        goto done;
    }
    if (SSL_version(c->ssl) != TLS1_3_VERSION) goto done; /* TLS 1.2 has no key update */
    int mode = (request == 1u) ? SSL_KEY_UPDATE_REQUESTED : SSL_KEY_UPDATE_NOT_REQUESTED;
    int kr = SSL_key_update(c->ssl, mode);
    int wr = (kr == 1) ? SSL_write(c->ssl, NULL, 0) : -1;
    if (kr != 1 || wr < 0 || SSL_get_key_update_type(c->ssl) != SSL_KEY_UPDATE_NONE) {
        int se = SSL_get_error(c->ssl, kr == 1 ? wr : kr);
        capture_ssl_error(c, se, PHASE_CONNECTED, err);
        c->state = STATE_FAILED;
        rc = STATUS_ERR_TLS;
    }
    *tx_pending = (uint64_t)BIO_ctrl_pending(c->wbio);

done:
    leave_ssl();
    return rc;
}

int32_t octls_conn_take_tx(octls_conn *c,
                               uint8_t *out, size_t out_cap,
                               uint64_t *read_out, uint64_t *rem_out) {
    if (c == NULL || read_out == NULL || rem_out == NULL || (out_cap > 0u && out == NULL)) {
        return STATUS_ERR_INVALID_ARG;
    }
    *read_out = 0u;
    *rem_out = 0u;
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    size_t pending = BIO_ctrl_pending(c->wbio);
    if (pending > 0u && out_cap > 0u) {
        size_t want = (pending < out_cap) ? pending : out_cap;
        size_t got = 0u;
        if (BIO_read_ex(c->wbio, out, want, &got) != 1) {
            rc = STATUS_ERR_TLS;
            goto done;
        }
        *read_out = (uint64_t)got;
    }
    *rem_out = (uint64_t)BIO_ctrl_pending(c->wbio);

done:
    leave_ssl();
    return rc;
}

int32_t octls_conn_shutdown(octls_conn *c, uint64_t *tx_pending) {
    if (c == NULL || tx_pending == NULL) return STATUS_ERR_INVALID_ARG;
    *tx_pending = 0u;
    ERR_clear_error();
    int32_t rc = STATUS_OK;
    if (c->state != STATE_ESTABLISHED) goto done;
    int sr = SSL_shutdown(c->ssl);
    if (sr >= 0 && (SSL_get_shutdown(c->ssl) & SSL_SENT_SHUTDOWN) != 0) {
        c->state = STATE_CLOSED;
        *tx_pending = (uint64_t)BIO_ctrl_pending(c->wbio);
        rc = STATUS_SHUTDOWN_SENT;
    } else {
        c->state = STATE_FAILED;
    }

done:
    leave_ssl();
    return rc;
}

void octls_conn_free(octls_conn *c) {
    if (c == NULL) return;
    ERR_clear_error();
    conn_destroy(c);
    leave_ssl();
}
