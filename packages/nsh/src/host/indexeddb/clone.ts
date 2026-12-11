export type Cloneable =
  | undefined
  | null
  | boolean
  | number
  | bigint
  | string
  | Date
  | RegExp
  | ArrayBuffer
  | ArrayBufferView
  | Blob
  | Error
  | readonly Cloneable[]
  | ReadonlyMap<Cloneable, Cloneable>
  | ReadonlySet<Cloneable>
  | CloneableRecord;

export type CloneableRecord = { readonly [key: string]: Cloneable };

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

function typedView(kind: number, buffer: ArrayBuffer): ArrayBufferView {
  switch (kind) {
    case 0: return new Int8Array(buffer);
    case 1: return new Uint8Array(buffer);
    case 2: return new Uint8ClampedArray(buffer);
    case 3: return new Int16Array(buffer);
    case 4: return new Uint16Array(buffer);
    case 5: return new Int32Array(buffer);
    case 6: return new Uint32Array(buffer);
    case 7: return new Float32Array(buffer);
    case 8: return new Float64Array(buffer);
    case 9: return new BigInt64Array(buffer);
    case 10: return new BigUint64Array(buffer);
    default: throw new RangeError("IndexedDB data holds an unknown typed array");
  }
}

const isPrimitive = (value: Cloneable): boolean => Object(value) !== value;

export const isString = (value: Cloneable): value is string => isPrimitive(value) && Object(value) instanceof String;

export const isNumber = (value: Cloneable): value is number => isPrimitive(value) && Object(value) instanceof Number;

const isBigInt = (value: Cloneable): value is bigint => isPrimitive(value) && Object(value) instanceof BigInt;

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

  bytes(): Uint8Array<ArrayBuffer> {
    const length = this.u32();
    const at = this.#take(length);
    return this.#bytes.slice(at, at + length);
  }

  string(): string {
    return text.decode(this.bytes());
  }
}

const cloneError = (what: string) => new DOMException(`${what} could not be cloned.`, "DataCloneError");

const viewBytes = (view: ArrayBufferView) => new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));

function writeEntries(writer: Writer, entries: readonly (readonly [string, Cloneable])[], memo: Map<object, number>, blobs: Blob[] | null) {
  writer.u32(entries.length);
  for (const [key, entry] of entries) {
    writer.string(key);
    writeValue(writer, entry, memo, blobs);
  }
}

function writeObject(writer: Writer, object: Exclude<Cloneable, undefined | null | boolean | number | bigint | string>, memo: Map<object, number>, blobs: Blob[] | null) {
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
    writeEntries(writer, Object.entries(object), memo, blobs);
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
  } else if (object instanceof Function) {
    throw cloneError("A function");
  } else if (Object.prototype.toString.call(object) === "[object Object]") {
    writer.u8(Tag.object);
    writeEntries(writer, Object.entries(object), memo, blobs);
  } else {
    throw cloneError(Object.prototype.toString.call(object).slice(8, -1));
  }
}

export function writeValue(writer: Writer, value: Cloneable, memo = new Map<object, number>(), blobs: Blob[] | null = null): void {
  if (value === undefined) writer.u8(Tag.undefined);
  else if (value === null) writer.u8(Tag.null);
  else if (value === true) writer.u8(Tag.true);
  else if (value === false) writer.u8(Tag.false);
  else if (isNumber(value)) {
    writer.u8(Tag.number);
    writer.f64(value);
  } else if (isString(value)) {
    writer.u8(Tag.string);
    writer.string(value);
  } else if (isBigInt(value)) {
    writer.u8(Tag.bigint);
    writer.string(value.toString());
  } else if (isPrimitive(value)) {
    throw cloneError("A symbol");
  } else {
    writeObject(writer, value, memo, blobs);
  }
}

const ERRORS = new Map<string, ErrorConstructor>([
  ["Error", Error],
  ["EvalError", EvalError],
  ["RangeError", RangeError],
  ["ReferenceError", ReferenceError],
  ["SyntaxError", SyntaxError],
  ["TypeError", TypeError],
  ["URIError", URIError],
]);

function readEntries(reader: Reader, memo: Cloneable[], blobs: readonly Blob[]): [string, Cloneable][] {
  const count = reader.u32();
  const entries: [string, Cloneable][] = [];
  for (let i = 0; i < count; i++) {
    const key = reader.string();
    entries.push([key, readValue(reader, memo, blobs)]);
  }
  return entries;
}

function readShared(reader: Reader, tag: number, memo: Cloneable[], blobs: readonly Blob[]): Cloneable {
  const slot = memo.push(null) - 1;
  const value = readLeaf(reader, tag, blobs);
  memo[slot] = value;
  return value;
}

function readLeaf(reader: Reader, tag: number, blobs: readonly Blob[]): Cloneable {
  switch (tag) {
    case Tag.date: return new Date(reader.f64());
    case Tag.regexp: return new RegExp(reader.string(), reader.string());
    case Tag.buffer: return reader.bytes().buffer;
    case Tag.dataView: return new DataView(reader.bytes().buffer);
    case Tag.view: {
      const kind = reader.u8();
      return typedView(kind, reader.bytes().buffer);
    }
    case Tag.blob: {
      const value = blobs[reader.u32()];
      if (!value) throw new RangeError("IndexedDB data refers to a Blob it does not hold");
      return value;
    }
    case Tag.error: {
      const name = reader.string();
      const message = reader.string();
      const Known = ERRORS.get(name);
      const value = new (Known ?? Error)(message);
      if (!Known) value.name = name;
      return value;
    }
    default: throw new RangeError(`IndexedDB data holds an unknown tag ${tag}`);
  }
}

function readContainer(reader: Reader, tag: number, memo: Cloneable[], blobs: readonly Blob[]): Cloneable {
  switch (tag) {
    case Tag.array: {
      const value = new Array<Cloneable>(reader.u32());
      memo.push(value);
      for (const [key, entry] of readEntries(reader, memo, blobs)) Object.assign(value, { [key]: entry });
      return value;
    }
    case Tag.object: {
      const value: { [key: string]: Cloneable } = {};
      memo.push(value);
      for (const [key, entry] of readEntries(reader, memo, blobs)) value[key] = entry;
      return value;
    }
    case Tag.map: {
      const value = new Map<Cloneable, Cloneable>();
      memo.push(value);
      const count = reader.u32();
      for (let i = 0; i < count; i++) {
        const key = readValue(reader, memo, blobs);
        value.set(key, readValue(reader, memo, blobs));
      }
      return value;
    }
    case Tag.set: {
      const value = new Set<Cloneable>();
      memo.push(value);
      const count = reader.u32();
      for (let i = 0; i < count; i++) value.add(readValue(reader, memo, blobs));
      return value;
    }
    default: return readShared(reader, tag, memo, blobs);
  }
}

export function readValue(reader: Reader, memo: Cloneable[] = [], blobs: readonly Blob[] = []): Cloneable {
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
    default: return readContainer(reader, tag, memo, blobs);
  }
}

export function clone(value: Cloneable): Clone {
  const writer = new Writer();
  const blobs: Blob[] = [];
  writeValue(writer, value, new Map(), blobs);
  return { bytes: writer.finish(), blobs };
}

export function revive(stored: Clone): Cloneable {
  return readValue(new Reader(stored.bytes), [], stored.blobs);
}

export const cloneSize = (stored: Clone): number => stored.bytes.length + stored.blobs.reduce((sum, blob) => sum + blob.size, 0);
