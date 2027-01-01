#include <openssl/aead.h>
#include <openssl/hmac.h>
#include <openssl/mem.h>
#include <openssl/sha.h>

#include <openssl/digest.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#ifndef OPENSSL_IS_AWSLC
#error "These are the headers of another OpenSSL"
#endif

int32_t occrypt_compare(const uint8_t *a, size_t a_len, const uint8_t *b, size_t b_len) {
    return a_len == b_len && (a_len == 0u || CRYPTO_memcmp(a, b, a_len) == 0);
}

void occrypt_sha256(const uint8_t *data, size_t len, uint8_t *out) {
    static const uint8_t none[1] = {0};
    SHA256(len == 0u ? none : data, len, out);
}

void occrypt_hmac_sha256(const uint8_t *key, size_t key_len, const uint8_t *data, size_t len, uint8_t *out) {
    static const uint8_t none[1] = {0};
    unsigned int size = 0u;
    /* It fails only without memory. An answer made without the key must never leave here. */
    if (HMAC(EVP_sha256(), key_len == 0u ? none : key, key_len, len == 0u ? none : data, len, out, &size) == NULL ||
        size != 32u) abort();
}

/* AES-256-GCM. The tag of 16 bytes follows the text; `out` has room for both. */
static int32_t occrypt_aead(int seal, const uint8_t *key, size_t key_len, const uint8_t *nonce, size_t nonce_len,
    const uint8_t *aad, size_t aad_len, const uint8_t *data, size_t len, uint8_t *out, size_t room) {
    EVP_AEAD_CTX ctx;
    size_t size = 0u;
    int ok;
    if (key_len != 32u || nonce_len != 12u) return 0;
    if (seal ? room != len + 16u : len < 16u || room != len - 16u) return 0;
    if (!EVP_AEAD_CTX_init(&ctx, EVP_aead_aes_256_gcm(), key, key_len, 16u, NULL)) return 0;
    ok = seal ? EVP_AEAD_CTX_seal(&ctx, out, &size, room, nonce, nonce_len, data, len, aad, aad_len)
              : EVP_AEAD_CTX_open(&ctx, out, &size, room, nonce, nonce_len, data, len, aad, aad_len);
    EVP_AEAD_CTX_cleanup(&ctx);
    return ok && size == room;
}

int32_t occrypt_aes_seal(const uint8_t *key, size_t key_len, const uint8_t *nonce, size_t nonce_len,
    const uint8_t *aad, size_t aad_len, const uint8_t *data, size_t len, uint8_t *out, size_t room) {
    return occrypt_aead(1, key, key_len, nonce, nonce_len, aad, aad_len, data, len, out, room);
}

int32_t occrypt_aes_open(const uint8_t *key, size_t key_len, const uint8_t *nonce, size_t nonce_len,
    const uint8_t *aad, size_t aad_len, const uint8_t *data, size_t len, uint8_t *out, size_t room) {
    return occrypt_aead(0, key, key_len, nonce, nonce_len, aad, aad_len, data, len, out, room);
}
