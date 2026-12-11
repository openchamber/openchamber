// Structured clone for the host IndexedDB: a value is serialized when it is stored, as a
// browser's store does, so later changes to the caller's object never reach the
// database, a read gives a fresh copy, and the same bytes go to disk.
//
// Kept: undefined, null, booleans, numbers, bigints, strings, Date, RegExp (source and
// flags), ArrayBuffer, DataView and the typed arrays (copies of their bytes), arrays (with
// their own enumerable properties), plain objects, Map, Set, Error (name and message),
// Blob and File, and shared or cyclic references. A function, a symbol or a platform
// object (a CryptoKey, a Promise, a WeakMap) throws DataCloneError, as in a browser;
// nothing is dropped silently. Blobs are immutable, so the clone holds the Blob itself;
// its bytes are read when a transaction is written to disk.

export type Clone = { readonly bytes: Uint8Array; readonly blobs: readonly Blob[] };

const Tag = {
  undefined: 0,
  null: 1,
  false: 2,
  true: 3,
  number: 4,
  string: 5,
  bigint: 6,
  date: 7,
  regexp: 8,
  buffer: 9,
  view: 10,
  dataView: 11,
  array: 12,
  object: 13,
  map: 14,
  set: 15,
  blob: 16,
  reference: 17,
  error: 18,
} as const;

const TYPED = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array] as const;

const utf8 = new TextEncoder();
const text = new TextDecoder();

export class Writer {
  #buffer = new Uint8Array(256);
  #view = new DataView(this.#buffer.buffer);
  #length = 0;

  #reserve(size: number): number {
    const at = this.#length;
    if (at + size > this.#buffer.length) {
      let capacity = this.#buffer.length * 2;
      while (capacity < at + size) capacity *= 2;
      const grown = new Uint8Array(capacity);
      grown.set(this.#buffer.subarray(0, at));
      this.#buffer = grown;
      this.#view = new DataView(grown.buffer);
    }
    this.#length = at + size;
    return at;
  }

  u8(value: number): void {
    // Reserve first: it may replace #buffer and #view, which must be read after it.
    const at = this.#reserve(1);
    this.#view.setUint8(at, value);
  }

  u32(value: number): void {
    const at = this.#reserve(4);
    this.#view.setUint32(at, value, true);
  }

  f64(value: number): void {
    const at = this.#reserve(8);
    this.#view.setFloat64(at, value, true);
  }

  bytes(value: Uint8Array): void {
    this.u32(value.length);
    const at = this.#reserve(value.length);
    this.#buffer.set(value, at);
  }

  string(value: string): void {
    this.bytes(utf8.encode(value));
  }

  finish(): Uint8Array {
    return this.#buffer.slice(0, this.#length);
  }
}

export class Reader {
  #bytes: Uint8Array;
  #view: DataView;
  #at = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get done(): boolean {
    return this.#at >= this.#bytes.length;
  }

  #take(size: number): number {
    const at = this.#at;
    if (at + size > this.#bytes.length) throw new RangeError("IndexedDB data ends early");
    this.#at = at + size;
    return at;
  }

  u8(): number {
    return this.#view.getUint8(this.#take(1));
  }

  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }

  f64(): number {
    return this.#view.getFloat64(this.#take(8), true);
  }

  bytes(): Uint8Array {
    const length = this.u32();
    const at = this.#take(length);
    return this.#bytes.slice(at, at + length);
  }

  string(): string {
    return text.decode(this.bytes());
  }
}

const cloneError = (what: string) => new DOMException(`${what} could not be cloned.`, "DataCloneError");

const viewBytes = (view: ArrayBufferView) => new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer);

function writeEntries(writer: Writer, source: object, memo: Map<object, number>, blobs: Blob[] | null) {
  const keys = Object.keys(source);
  writer.u32(keys.length);
  for (const key of keys) {
    writer.string(key);
    writeValue(writer, (source as Record<string, unknown>)[key], memo, blobs);
  }
}

/** Writes `value` in the clone format. `blobs` collects Blobs; null refuses them (keys). */
export function writeValue(writer: Writer, value: unknown, memo = new Map<object, number>(), blobs: Blob[] | null = null): void {
  switch (typeof value) {
    case "undefined": writer.u8(Tag.undefined); return;
    case "boolean": writer.u8(value ? Tag.true : Tag.false); return;
    case "number": writer.u8(Tag.number); writer.f64(value); return;
    case "string": writer.u8(Tag.string); writer.string(value); return;
    case "bigint": writer.u8(Tag.bigint); writer.string(value.toString()); return;
    case "symbol": throw cloneError("A symbol");
    case "function": throw cloneError("A function");
  }
  if (value === null) {
    writer.u8(Tag.null);
    return;
  }
  const object = value as object;
  const seen = memo.get(object);
  if (seen !== undefined) {
    writer.u8(Tag.reference);
    writer.u32(seen);
    return;
  }
  memo.set(object, memo.size);
  if (object instanceof Date) {
    writer.u8(Tag.date);
    writer.f64(object.getTime());
  } else if (object instanceof RegExp) {
    writer.u8(Tag.regexp);
    writer.string(object.source);
    writer.string(object.flags);
  } else if (object instanceof ArrayBuffer) {
    writer.u8(Tag.buffer);
    writer.bytes(new Uint8Array(object.slice(0)));
  } else if (object instanceof DataView) {
    writer.u8(Tag.dataView);
    writer.bytes(viewBytes(object));
  } else if (ArrayBuffer.isView(object)) {
    const kind = TYPED.findIndex((Typed) => object instanceof Typed);
    if (kind < 0) throw cloneError("This typed array");
    writer.u8(Tag.view);
    writer.u8(kind);
    writer.bytes(viewBytes(object));
  } else if (object instanceof Blob) {
    if (!blobs) throw cloneError("A Blob in a key");
    writer.u8(Tag.blob);
    writer.u32(blobs.push(object) - 1);
  } else if (Array.isArray(object)) {
    writer.u8(Tag.array);
    writer.u32(object.length);
    writeEntries(writer, object, memo, blobs);
  } else if (object instanceof Map) {
    writer.u8(Tag.map);
    writer.u32(object.size);
    for (const [key, entry] of object) {
      writeValue(writer, key, memo, blobs);
      writeValue(writer, entry, memo, blobs);
    }
  } else if (object instanceof Set) {
    writer.u8(Tag.set);
    writer.u32(object.size);
    for (const entry of object) writeValue(writer, entry, memo, blobs);
  } else if (object instanceof Error) {
    writer.u8(Tag.error);
    writer.string(object.name);
    writer.string(object.message);
  } else if (Object.prototype.toString.call(object) === "[object Object]") {
    writer.u8(Tag.object);
    writeEntries(writer, object, memo, blobs);
  } else {
    throw cloneError(Object.prototype.toString.call(object).slice(8, -1));
  }
}

const ERRORS: Record<string, ErrorConstructor> = { Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError };

function readEntries(reader: Reader, target: Record<string, unknown>, memo: unknown[], blobs: readonly Blob[]) {
  const count = reader.u32();
  for (let i = 0; i < count; i++) {
    const key = reader.string();
    target[key] = readValue(reader, memo, blobs);
  }
}

/** Reads one value `writeValue` wrote. */
export function readValue(reader: Reader, memo: unknown[] = [], blobs: readonly Blob[] = []): unknown {
  const tag = reader.u8();
  switch (tag) {
    case Tag.undefined: return undefined;
    case Tag.null: return null;
    case Tag.false: return false;
    case Tag.true: return true;
    case Tag.number: return reader.f64();
    case Tag.string: return reader.string();
    case Tag.bigint: return BigInt(reader.string());
    case Tag.reference: {
      const at = reader.u32();
      if (at >= memo.length) throw new RangeError("IndexedDB data refers to a value it does not hold");
      return memo[at];
    }
  }
  const remember = <T>(value: T): T => {
    memo.push(value);
    return value;
  };
  switch (tag) {
    case Tag.date: return remember(new Date(reader.f64()));
    case Tag.regexp: {
      const slot = memo.push(null) - 1;
      const value = new RegExp(reader.string(), reader.string());
      memo[slot] = value;
      return value;
    }
    case Tag.buffer: {
      const slot = memo.push(null) - 1;
      const value = reader.bytes().buffer;
      memo[slot] = value;
      return value;
    }
    case Tag.dataView: {
      const slot = memo.push(null) - 1;
      const value = new DataView(reader.bytes().buffer);
      memo[slot] = value;
      return value;
    }
    case Tag.view: {
      const slot = memo.push(null) - 1;
      const Typed = TYPED[reader.u8()];
      if (!Typed) throw new RangeError("IndexedDB data holds an unknown typed array");
      const value = new Typed(reader.bytes().buffer);
      memo[slot] = value;
      return value;
    }
    case Tag.blob: {
      const slot = memo.push(null) - 1;
      const value = blobs[reader.u32()];
      if (!value) throw new RangeError("IndexedDB data refers to a Blob it does not hold");
      memo[slot] = value;
      return value;
    }
    case Tag.array: {
      const value = remember(new Array<unknown>(reader.u32()));
      readEntries(reader, value as unknown as Record<string, unknown>, memo, blobs);
      return value;
    }
    case Tag.object: {
      const value = remember({} as Record<string, unknown>);
      readEntries(reader, value, memo, blobs);
      return value;
    }
    case Tag.map: {
      const value = remember(new Map<unknown, unknown>());
      const count = reader.u32();
      for (let i = 0; i < count; i++) {
        const key = readValue(reader, memo, blobs);
        value.set(key, readValue(reader, memo, blobs));
      }
      return value;
    }
    case Tag.set: {
      const value = remember(new Set<unknown>());
      const count = reader.u32();
      for (let i = 0; i < count; i++) value.add(readValue(reader, memo, blobs));
      return value;
    }
    case Tag.error: {
      const slot = memo.push(null) - 1;
      const name = reader.string();
      const value = new (ERRORS[name] ?? Error)(reader.string());
      if (!(name in ERRORS)) value.name = name;
      memo[slot] = value;
      return value;
    }
  }
  throw new RangeError(`IndexedDB data holds an unknown tag ${tag}`);
}

/** Serializes `value`; throws DataCloneError for what cannot be cloned. */
export function clone(value: unknown): Clone {
  const writer = new Writer();
  const blobs: Blob[] = [];
  writeValue(writer, value, new Map(), blobs);
  return { bytes: writer.finish(), blobs };
}

/** A fresh copy of a cloned value. */
export function revive(stored: Clone): unknown {
  return readValue(new Reader(stored.bytes), [], stored.blobs);
}

/** What a clone takes in memory and on disk, roughly. */
export const cloneSize = (stored: Clone): number => stored.bytes.length + stored.blobs.reduce((sum, blob) => sum + blob.size, 0);
