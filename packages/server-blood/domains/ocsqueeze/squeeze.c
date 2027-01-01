// The compressors of Node: brotli for `br`, zlib for `gzip` and `deflate`, with
// the levels the compression package of the old server used.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <brotli/encode.h>
#include "zlib.h"

enum { OC_BR = 1, OC_GZIP = 2, OC_DEFLATE = 3 };

typedef struct {
  uint32_t coding;
  BrotliEncoderState *br;
  z_stream z;
  uint8_t *out;
  size_t len, cap;
} oc_squeeze;

static int room(oc_squeeze *s, size_t more) {
  if (more <= s->cap - s->len) return 1;
  if (more > SIZE_MAX / 2 - s->len) return 0;
  size_t cap = s->cap ? s->cap : 4096;
  while (cap - s->len < more) cap *= 2;
  uint8_t *out = realloc(s->out, cap);
  if (!out) return 0;
  s->out = out;
  s->cap = cap;
  return 1;
}

void ocsqueeze_close(uint64_t handle) {
  oc_squeeze *s = (oc_squeeze *)(uintptr_t)handle;
  if (!s) return;
  if (s->coding == OC_BR) BrotliEncoderDestroyInstance(s->br);
  else deflateEnd(&s->z);
  free(s->out);
  free(s);
}

uint64_t ocsqueeze_open(uint32_t coding) {
  if (coding < OC_BR || coding > OC_DEFLATE) return 0;
  oc_squeeze *s = calloc(1, sizeof *s);
  if (!s) return 0;
  s->coding = coding;
  if (coding == OC_BR) {
    s->br = BrotliEncoderCreateInstance(NULL, NULL, NULL);
    if (!s->br) { free(s); return 0; }
    BrotliEncoderSetParameter(s->br, BROTLI_PARAM_QUALITY, 4);
  } else if (deflateInit2(&s->z, Z_DEFAULT_COMPRESSION, Z_DEFLATED, coding == OC_GZIP ? 31 : 15, 8, Z_DEFAULT_STRATEGY) != Z_OK) {
    free(s);
    return 0;
  }
  return (uint64_t)(uintptr_t)s;
}

static int push_br(oc_squeeze *s, const uint8_t *data, size_t n, uint32_t step) {
  BrotliEncoderOperation op = step == 2 ? BROTLI_OPERATION_FINISH : step == 1 ? BROTLI_OPERATION_FLUSH : BROTLI_OPERATION_PROCESS;
  for (;;) {
    size_t none = 0;
    if (!BrotliEncoderCompressStream(s->br, op, &n, &data, &none, NULL, NULL)) return 0;
    size_t size = 0;
    const uint8_t *piece = BrotliEncoderTakeOutput(s->br, &size);
    if (size) {
      if (!room(s, size)) return 0;
      memcpy(s->out + s->len, piece, size);
      s->len += size;
    }
    if (n || BrotliEncoderHasMoreOutput(s->br)) continue;
    if (step != 2 || BrotliEncoderIsFinished(s->br)) return 1;
  }
}

static int push_z(oc_squeeze *s, const uint8_t *data, size_t n, uint32_t step) {
  int last = step == 2 ? Z_FINISH : step == 1 ? Z_SYNC_FLUSH : Z_NO_FLUSH;
  do {
    uInt part = n > 1u << 30 ? 1u << 30 : (uInt)n;
    s->z.next_in = (Bytef *)(uintptr_t)data;
    s->z.avail_in = part;
    data += part;
    n -= part;
    int flush = n ? Z_NO_FLUSH : last;
    do {
      if (!room(s, 16384)) return 0;
      size_t space = s->cap - s->len;
      uInt give = space > 1u << 30 ? 1u << 30 : (uInt)space;
      s->z.next_out = s->out + s->len;
      s->z.avail_out = give;
      int code = deflate(&s->z, flush);
      s->len += give - s->z.avail_out;
      if (code == Z_STREAM_ERROR) return 0;
      if (code == Z_STREAM_END) return 1;
    } while (s->z.avail_out == 0 || (flush == Z_FINISH));
  } while (n);
  return 1;
}

// step: 0 more follows, 1 the reader gets everything so far, 2 the end.
// Returns how many bytes wait in ocsqueeze_take, or -1.
int64_t ocsqueeze_push(uint64_t handle, const uint8_t *data, size_t n, uint32_t step) {
  oc_squeeze *s = (oc_squeeze *)(uintptr_t)handle;
  int good = s->coding == OC_BR ? push_br(s, data, n, step) : push_z(s, data, n, step);
  return good ? (int64_t)s->len : -1;
}

int32_t ocsqueeze_take(uint64_t handle, uint8_t *out, size_t n) {
  oc_squeeze *s = (oc_squeeze *)(uintptr_t)handle;
  if (n != s->len) return 0;
  if (n) memcpy(out, s->out, n);
  s->len = 0;
  // One long piece must not keep its buffer for the whole answer.
  if (s->cap > 1u << 18) { free(s->out); s->out = NULL; s->cap = 0; }
  return 1;
}
