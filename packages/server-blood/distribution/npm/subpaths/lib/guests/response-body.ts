type Bytes = { tooLarge: true } | { tooLarge: false; bytes: Buffer };

export async function readBoundedResponseBytes(response: Response, maxBytes: number): Promise<Bytes> {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { tooLarge: true };
  }
  const reader = response.body?.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  while (reader) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { tooLarge: true };
    }
    parts.push(chunk.value);
  }
  return { tooLarge: false, bytes: Buffer.concat(parts, total) };
}

export async function readBoundedResponseText(response: Response, maxBytes: number) {
  const result = await readBoundedResponseBytes(response, maxBytes);
  return result.tooLarge ? result : { tooLarge: false, text: result.bytes.toString('utf8') };
}
