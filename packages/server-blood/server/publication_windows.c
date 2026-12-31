// Keep the walkthrough wire format compatible with push_publication.go.
#include <windows.h>
#include <bcrypt.h>
#include <stdint.h>
#include <openssl/evp.h>
#include <openssl/kdf.h>
#include <openssl/rand.h>

typedef struct {
    BCRYPT_ECCKEY_BLOB header;
    unsigned char coordinates[96]; // JWK x, y, d in network order
} signing_blob;

int32_t ocpush_walk_sign(const unsigned char *raw, uint64_t size, const unsigned char *digest,
                        uint64_t len, unsigned char *out, uint64_t cap) {
    if (size != 96 || len != 32 || cap != 64) return 0;
    BCRYPT_ALG_HANDLE alg = NULL;
    BCRYPT_KEY_HANDLE key = NULL;
    signing_blob blob = {{ BCRYPT_ECDSA_PRIVATE_P256_MAGIC, 32 }};
    memcpy(blob.coordinates, raw, size);
    ULONG n = 0;
    int ok = BCryptOpenAlgorithmProvider(&alg, BCRYPT_ECDSA_P256_ALGORITHM, NULL, 0) == 0 &&
        BCryptImportKeyPair(alg, NULL, BCRYPT_ECCPRIVATE_BLOB, &key, (PUCHAR)&blob, sizeof(blob), 0) == 0 &&
        BCryptSignHash(key, NULL, (PUCHAR)digest, 32, out, 64, &n, 0) == 0 && n == 64 &&
        BCryptVerifySignature(key, NULL, (PUCHAR)digest, 32, out, n, 0) == 0;
    SecureZeroMemory(&blob, sizeof(blob));
    if (key) BCryptDestroyKey(key);
    if (alg) BCryptCloseAlgorithmProvider(alg, 0);
    return ok;
}

static int derive(const unsigned char *key, const unsigned char *salt, int len,
                  const char *info, unsigned char out[32]) {
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_HKDF, NULL);
    size_t n = 32;
    int ok = ctx && EVP_PKEY_derive_init(ctx) > 0 &&
        EVP_PKEY_CTX_set_hkdf_md(ctx, EVP_sha256()) > 0 &&
        EVP_PKEY_CTX_set1_hkdf_salt(ctx, salt, len) > 0 &&
        EVP_PKEY_CTX_set1_hkdf_key(ctx, key, 32) > 0 &&
        EVP_PKEY_CTX_add1_hkdf_info(ctx, (const unsigned char *)info, (int)strlen(info)) > 0 &&
        EVP_PKEY_derive(ctx, out, &n) > 0 && n == 32;
    EVP_PKEY_CTX_free(ctx);
    return ok;
}

int32_t ocpush_walk_seal(const unsigned char *key, uint64_t size, const unsigned char *salt,
                         uint64_t len, const unsigned char *doc, uint64_t bytes,
                         unsigned char *out, uint64_t cap, unsigned char *hash, uint64_t hash_size) {
    if (size != 32 || len > 64 || bytes > (32u << 20) - 29 || cap != bytes + 29 || hash_size != 32) return 0;
    static const unsigned char aad[] = "openchamber-share-v1 document";
    unsigned char auth[32], enc[32];
    EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
    int n = 0;
    out[0] = 1;
    int ok = ctx && derive(key, salt, len, "openchamber-share-v1 auth", auth) &&
        derive(key, salt, len, "openchamber-share-v1 enc", enc) &&
        EVP_Digest(auth, 32, hash, NULL, EVP_sha256(), NULL) == 1 &&
        RAND_bytes(out + 1, 12) == 1 &&
        EVP_EncryptInit_ex(ctx, EVP_aes_256_gcm(), NULL, enc, out + 1) == 1 &&
        EVP_EncryptUpdate(ctx, NULL, &n, aad, sizeof(aad) - 1) == 1 &&
        EVP_EncryptUpdate(ctx, out + 13, &n, doc, (int)bytes) == 1 && n == (int)bytes &&
        EVP_EncryptFinal_ex(ctx, out + 13 + bytes, &n) == 1 && n == 0 &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, 16, out + 13 + bytes) == 1;
    SecureZeroMemory(auth, sizeof(auth));
    SecureZeroMemory(enc, sizeof(enc));
    EVP_CIPHER_CTX_free(ctx);
    return ok;
}
