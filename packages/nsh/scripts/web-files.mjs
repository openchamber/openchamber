import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

const PACKED = new Set(["css", "js", "wasm"]);

export function writeHashed(site, stem, extension, bytes) {
  const name = `${stem}.${createHash("sha256").update(bytes).digest("hex").slice(0, 10)}.${extension}`;
  const path = join(site, name);
  writeFileSync(path, bytes);
  if (process.env.OPENCHAMBER_NSH_UNCOMPRESSED || !PACKED.has(extension)) return name;
  writeFileSync(`${path}.gz`, gzipSync(bytes));
  writeFileSync(`${path}.br`, brotliCompressSync(bytes));
  return name;
}
