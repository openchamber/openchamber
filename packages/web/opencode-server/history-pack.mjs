import zlib from 'node:zlib';

const { ZSTD_c_compressionLevel, ZSTD_c_checksumFlag, ZSTD_c_enableLongDistanceMatching } = zlib.constants;

export const PACK_TABLE = 'openchamber_pack';
export const PACK_REF_TABLE = 'openchamber_pack_ref';
export const PACK_STATE_TABLE = 'openchamber_pack_state';

export const PACK_SCHEMA = `
  CREATE TABLE IF NOT EXISTS ${PACK_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT,
    hash BLOB,
    head TEXT,
    bytes INTEGER NOT NULL,
    data BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ${PACK_TABLE}_session_idx ON ${PACK_TABLE} (session_id) WHERE session_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS ${PACK_TABLE}_hash_idx ON ${PACK_TABLE} (hash) WHERE hash IS NOT NULL;
  CREATE TABLE IF NOT EXISTS ${PACK_REF_TABLE} (
    session_id TEXT NOT NULL,
    pack_id INTEGER NOT NULL,
    PRIMARY KEY (session_id, pack_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ${PACK_REF_TABLE}_pack_idx ON ${PACK_REF_TABLE} (pack_id);
  CREATE TABLE IF NOT EXISTS ${PACK_STATE_TABLE} (
    session_id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL,
    time_updated INTEGER NOT NULL
  ) WITHOUT ROWID;
`;

// The words are for a reader without this patch: OpenCode's own CLI shows them in place of the stored text.
const MARKER_START = '[Compressed by OpenChamber] ocpack:1:';
export const packMarker = (pack, index) => `${MARKER_START}${pack}:${index}`;
export const MIN_PACKED_CHARS = 160;
export const PACK_CHARS = 1024 * 1024;

const PACKED_LITERAL = /(?<!\\)"\[Compressed by OpenChamber\] ocpack:1:(\d{1,15}):(\d{1,9})"/g;
const PACKED_VALUE = /^\[Compressed by OpenChamber\] ocpack:1:(\d{1,15}):(\d{1,9})$/;
const DECODED_BYTES_KEPT = 24 * 1024 * 1024;

const stringEnd = (json, start) => {
  for (let end = json.indexOf('"', start + 1); end !== -1; end = json.indexOf('"', end + 1)) {
    let before = end - 1;
    while (json.charCodeAt(before) === 92) before--;
    if ((end - before) % 2 === 1) return end + 1;
  }
  return -1;
};

/**
 * Moves the long string values of one stored JSON text out through `put`, which returns the marker that takes a
 * value's place. Works on the text itself, so putting the values back restores the same bytes.
 */
export const packJson = (json, put, kept = undefined) => {
  let out = '';
  let from = 0;
  for (let start = json.indexOf('"'); start !== -1; start = json.indexOf('"', start)) {
    const end = stringEnd(json, start);
    if (end === -1) return json;
    if (end - start >= MIN_PACKED_CHARS && json.charCodeAt(end) !== 58) {
      const literal = json.slice(start, end);
      if (!kept?.has(literal)) {
        out += `${json.slice(from, start)}${JSON.stringify(put(literal))}`;
        from = end;
      }
    }
    start = end;
  }
  return from === 0 ? json : out + json.slice(from);
};

export const encodePack = (literals, level) => zlib.zstdCompressSync(Buffer.from(literals.join('\n')), {
  params: {
    [ZSTD_c_compressionLevel]: level,
    [ZSTD_c_checksumFlag]: 1,
    [ZSTD_c_enableLongDistanceMatching]: 1,
  },
});

// JSON escapes a line break inside a string, so the separator cannot occur in a literal.
const NEWLINE = 10;
const openPack = (data) => {
  const bytes = zlib.zstdDecompressSync(data);
  const ends = [];
  for (let end = bytes.indexOf(NEWLINE); end !== -1; end = bytes.indexOf(NEWLINE, end + 1)) ends.push(end);
  ends.push(bytes.length);
  // A page of messages needs a few values out of a block, so only those become strings.
  return (index) => (index < ends.length ? bytes.toString('utf8', index === 0 ? 0 : ends[index - 1] + 1, ends[index]) : undefined);
};

const MIN_MEDIA_CHARS = 1024;
const MEDIA = /^"(data:[^,"\\]{1,200};base64,|(?=iVBOR|\/9j\/|R0lG|UklGR|JVBER))/;

/** An image or document kept as base64, split into its prefix and raw bytes, or undefined when that would not restore the same text. */
export const splitMedia = (literal) => {
  if (literal.length < MIN_MEDIA_CHARS) return undefined;
  const match = MEDIA.exec(literal);
  if (!match) return undefined;
  const text = literal.slice(match[0].length, -1);
  const data = Buffer.from(text, 'base64');
  return data.toString('base64') === text ? { head: match[1], data } : undefined;
};

/** Puts packed values back into the rows SQLite returned. `db` is the connection that returned them. */
export const createUnpacker = (db, report = console.error) => {
  const decoded = new Map();
  let kept = 0;
  let select;
  const reported = new Set();
  const load = (id) => {
    const known = decoded.get(id);
    if (known) {
      decoded.delete(id);
      decoded.set(id, known);
      return known.value;
    }
    select ??= db.prepare(`SELECT head, bytes, data FROM ${PACK_TABLE} WHERE id = ?`);
    const row = select.get(Number(id));
    if (!row) throw new Error('the pack is missing');
    const media = row.head === null ? undefined : `"${row.head}${Buffer.from(row.data).toString('base64')}"`;
    const value = media === undefined ? openPack(row.data) : (index) => (index === 0 ? media : undefined);
    const entry = { value, bytes: Number(row.bytes) };
    decoded.set(id, entry);
    kept += entry.bytes;
    for (const [oldest, { bytes }] of decoded) {
      if (kept <= DECODED_BYTES_KEPT || oldest === id) break;
      decoded.delete(oldest);
      kept -= bytes;
    }
    return entry.value;
  };
  const literal = (marker, id, index) => {
    try {
      const value = load(id)(Number(index));
      if (value === undefined) throw new Error('the pack has no such value');
      return value;
    } catch (error) {
      if (!reported.has(id)) report(`[history-pack] cannot read pack ${id}: ${error instanceof Error ? error.message : error}`);
      reported.add(id);
      return marker;
    }
  };
  const unpackText = (text) => {
    if (!text.includes(MARKER_START)) return text;
    const whole = PACKED_VALUE.exec(text);
    if (whole) return JSON.parse(literal(JSON.stringify(text), whole[1], whole[2]));
    return text.replace(PACKED_LITERAL, literal);
  };
  const unpackRows = (rows) => {
    for (const row of rows) {
      for (const key in row) {
        const value = row[key];
        if (typeof value === 'string' && value.length > MARKER_START.length) {
          const unpacked = unpackText(value);
          if (unpacked !== value) row[key] = unpacked;
        }
      }
    }
    return rows;
  };
  return { unpackText, unpackRows };
};
