export const HISTORY_BYTES = 512 * 1024;
const continuation = (byte: number | undefined) => ((byte ?? 0) & 0xc0) === 0x80;

export class TerminalHistory {
  #data = Buffer.alloc(0);
  #start = 0;
  #end = 0;
  #original: string | null = '';

  get bytes() { return this.#end - this.#start; }
  get truncated() { return this.#original === null; }
  toString() { return this.#original ?? this.#data.toString('utf8', this.#start, this.#end); }
  append(text: string) {
    if (!text) return;
    let encoded = text;
    const last = this.#original?.at(-1) ?? '';
    if (/[\uD800-\uDBFF]/.test(last) && /^[\uDC00-\uDFFF]/.test(text)) {
      this.#end -= 3;
      encoded = last + text;
    }
    let bytes = Buffer.from(encoded);
    const overflow = this.bytes + bytes.length > HISTORY_BYTES;
    if (bytes.length >= HISTORY_BYTES && overflow) {
      this.#start = this.#end = 0;
      let from = bytes.length - HISTORY_BYTES;
      while (continuation(bytes[from])) from++;
      bytes = bytes.subarray(from);
    }
    this.#reserve(bytes.length);
    this.#end += bytes.copy(this.#data, this.#end);
    if (!overflow) {
      if (this.#original !== null) this.#original += text;
      return;
    }
    this.#original = null;
    if (this.bytes <= HISTORY_BYTES) return;
    this.#start = this.#end - HISTORY_BYTES;
    while (this.#start < this.#end && continuation(this.#data[this.#start])) this.#start++;
  }
  #reserve(count: number) {
    if (this.#end + count <= this.#data.length) return;
    const live = this.bytes;
    const size = Math.min(Math.max(2 * (live + count), 8192), 2 * HISTORY_BYTES);
    const data = size > this.#data.length ? Buffer.allocUnsafe(size) : this.#data;
    this.#data.copy(data, 0, this.#start, this.#end);
    this.#data = data;
    this.#start = 0;
    this.#end = live;
  }
}
