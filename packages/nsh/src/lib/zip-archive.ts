// A ZIP reader for the archive preview: React hands fflate the bytes; the NSH window has no fflate,
// so the central directory is parsed here and an entry's bytes are inflated with the host's
// DecompressionStream("deflate-raw") (nsh's own CompressionStream shim).
//
// ZIP bytes come from repositories, so nothing here trusts them: names that could escape the archive
// are never surfaced, the entry count and the decompressed sizes are capped, and a damaged or
// truncated directory raises an Error the preview shows as its unreadable state.
export type ZipEntryInfo = { name: string; originalSize: number };
export type ZipFilter = (info: ZipEntryInfo) => boolean;
export type UnzipArchive = (data: Uint8Array, filter: ZipFilter) => Promise<Record<string, Uint8Array>>;

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** Enough for real bundles, small enough that a hostile directory cannot exhaust the window. */
const MAX_ENTRIES = 4096;
/** The most a single entry may decompress to (React's own entry cap is 25 MiB). */
const MAX_ENTRY_BYTES = 25 * 1024 * 1024;
/** The most all opened entries of one archive may decompress to. */
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

type CentralEntry = { name: string; method: number; compressedSize: number; size: number; offset: number };

const u16 = (bytes: Uint8Array, at: number): number => bytes[at] | (bytes[at + 1] << 8);
const u32 = (bytes: Uint8Array, at: number): number =>
  (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

const damaged = (reason: string) => new Error(`damaged zip archive: ${reason}`);

/** A name the preview may show: relative, inside the archive, printable and not a traversal. */
export function isArchiveEntryNameSafe(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("\\")) return false;
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return false;
  const segments = name.split("/");
  if (segments.some((segment) => segment === ".." || segment === ".")) return false;
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f]/.test(name);
}

function endOfCentralDirectory(bytes: Uint8Array): number {
  if (bytes.length < 22) throw damaged("too short for an end of central directory");
  const earliest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= earliest; at--) {
    if (u32(bytes, at) === END_SIGNATURE) return at;
  }
  throw damaged("no end of central directory");
}

function centralEntries(bytes: Uint8Array): CentralEntry[] {
  const end = endOfCentralDirectory(bytes);
  const declared = u16(bytes, end + 10);
  if (declared > MAX_ENTRIES) throw damaged(`more than ${MAX_ENTRIES} entries`);
  let at = u32(bytes, end + 16);
  if (at + 46 > bytes.length) throw damaged("directory offset outside the file");
  const entries: CentralEntry[] = [];
  const decoder = new TextDecoder();
  for (let index = 0; index < declared; index++) {
    if (at + 46 > bytes.length) throw damaged("central directory is truncated");
    if (u32(bytes, at) !== CENTRAL_SIGNATURE) throw damaged("central directory entry has no signature");
    const method = u16(bytes, at + 10);
    const compressedSize = u32(bytes, at + 20);
    const size = u32(bytes, at + 24);
    const nameLength = u16(bytes, at + 28);
    const extraLength = u16(bytes, at + 30);
    const commentLength = u16(bytes, at + 32);
    const offset = u32(bytes, at + 42);
    if (at + 46 + nameLength + extraLength + commentLength > bytes.length) throw damaged("entry record is truncated");
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, method, compressedSize, size, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function entryBytes(bytes: Uint8Array, entry: CentralEntry): Uint8Array {
  if (entry.offset + 30 > bytes.length || u32(bytes, entry.offset) !== LOCAL_SIGNATURE) throw damaged("local header is missing");
  const nameLength = u16(bytes, entry.offset + 26);
  const extraLength = u16(bytes, entry.offset + 28);
  const start = entry.offset + 30 + nameLength + extraLength;
  if (start + entry.compressedSize > bytes.length) throw damaged("entry data runs past the end of the file");
  return bytes.subarray(start, start + entry.compressedSize);
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (!("DecompressionStream" in globalThis)) throw new Error("deflate-raw is unavailable");
  const stream = new Blob([new Uint8Array(compressed)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const unzipArchive: UnzipArchive = async (bytes, filter) => {
  const result: Record<string, Uint8Array> = {};
  let total = 0;
  for (const entry of centralEntries(bytes)) {
    // A directory carries no data; the preview lists files only, as React's filter does.
    if (entry.name.endsWith("/")) continue;
    // An entry that could escape the archive is never listed or opened.
    if (!isArchiveEntryNameSafe(entry.name)) continue;
    const info: ZipEntryInfo = { name: entry.name, originalSize: entry.size };
    if (!filter(info)) continue;
    if (entry.size > MAX_ENTRY_BYTES) throw new Error(`zip entry ${entry.name} is larger than the preview allows`);
    total += entry.size;
    if (total > MAX_TOTAL_BYTES) throw new Error("zip contents are larger than the preview allows");
    const raw = entryBytes(bytes, entry);
    if (entry.method === 0) result[entry.name] = raw;
    else if (entry.method === 8) result[entry.name] = await inflateRaw(raw);
    else throw new Error(`unsupported zip compression method ${entry.method}`);
  }
  return result;
};
