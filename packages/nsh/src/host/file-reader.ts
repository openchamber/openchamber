// FileReader (File API, https://w3c.github.io/FileAPI/#APIASynch) on NSH's native Blob, which
// NSH 0.9.0 lacks. packages/ui reads blobs only with readAsDataURL and onload/onerror
// (lib/opencode/client.ts, history-image.ts, customProviderLogos.ts, fontLoader.ts,
// browser/uploads.ts, stores/useProjectsStore.ts, useSessionDraftsStore.ts, sync/input-store.ts,
// markdownImageAssets.ts, officeDocument.ts); the rest follows the spec so a caller written
// for a browser reads the same here.
//
// The reader is NSH's native EventTarget, so addEventListener and the on* handlers share one
// listener list in registration order, as in a browser. A read takes the blob's bytes in one
// chunk (Blob.arrayBuffer): each event is its own task, in the spec's order: loadstart,
// progress (one, skipped for an empty blob), then load or error, then loadend unless a handler
// started another read. Events are ProgressEvents with lengthComputable true, loaded and total
// in bytes, as Chromium fires them; they are untrusted (isTrusted false), since only the
// runtime makes trusted events. abort() sets error to an AbortError and fires abort and loadend
// at once, as Chromium and Firefox do; a failed read sets a NotReadableError.
//
// readAsText decodes with NSH's TextDecoder: the label, else the blob type's charset, else
// UTF-8, with a byte-order mark winning over both. NSH decodes UTF-8, UTF-16LE/BE and
// windows-1252 (latin1 and ASCII labels); a label it does not know decodes as UTF-8, where a
// browser would decode e.g. Shift_JIS.

const EMPTY = 0;
const LOADING = 1;
const DONE = 2;

const BINARY_CHUNK = 0x2000;

type ProgressEventInit = EventInit & { lengthComputable?: boolean; loaded?: number; total?: number };

class HostProgressEvent<T extends EventTarget = EventTarget> extends Event {
  declare readonly target: T | null;
  readonly lengthComputable: boolean;
  readonly loaded: number;
  readonly total: number;

  constructor(type: string, init?: ProgressEventInit) {
    super(type, init);
    this.lengthComputable = init?.lengthComputable ?? false;
    this.loaded = init?.loaded ?? 0;
    this.total = init?.total ?? 0;
  }
}

type ReadKind = "arrayBuffer" | "binaryString" | "dataURL" | "text";
type Handler = ((this: HostFileReader, event: HostProgressEvent<HostFileReader>) => unknown) | null;
type HandlerSlot = { value: NonNullable<Handler>; listener: (event: Event) => void };

const binaryString = (bytes: Uint8Array): string => {
  let binary = "";
  for (let start = 0; start < bytes.length; start += BINARY_CHUNK) binary += String.fromCharCode(...bytes.subarray(start, start + BINARY_CHUNK));
  return binary;
};

// The encoding a label names, as TextDecoder knows it; null for one it does not.
const encodingOf = (label: string | null | undefined): string | null => {
  if (label === null || label === undefined) return null;
  try {
    return new TextDecoder(label).encoding;
  } catch {
    return null;
  }
};

// The charset parameter of a MIME type, quotes removed.
const charsetOf = (type: string): string | null => {
  for (const parameter of type.split(";").slice(1)) {
    const equals = parameter.indexOf("=");
    if (equals < 0 || parameter.slice(0, equals).trim().toLowerCase() !== "charset") continue;
    const value = parameter.slice(equals + 1).trim();
    if (!value.startsWith("\"")) return value;
    const close = value.indexOf("\"", 1);
    return close < 0 ? value.slice(1) : value.slice(1, close);
  }
  return null;
};

const bomEncoding = (bytes: Uint8Array): string | null => {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  return null;
};

const decodeText = (bytes: Uint8Array, label: string | undefined, type: string): string => {
  const encoding = bomEncoding(bytes) ?? encodingOf(label) ?? encodingOf(charsetOf(type)) ?? "utf-8";
  return new TextDecoder(encoding).decode(bytes);
};

const packageData = (bytes: Uint8Array, buffer: ArrayBuffer, kind: ReadKind, type: string, label: string | undefined): string | ArrayBuffer => {
  switch (kind) {
    case "arrayBuffer":
      return buffer;
    case "binaryString":
      return binaryString(bytes);
    case "dataURL":
      return `data:${type || "application/octet-stream"};base64,${btoa(binaryString(bytes))}`;
    case "text":
      return decodeText(bytes, label, type);
  }
};

class HostFileReader extends EventTarget {
  static readonly EMPTY = EMPTY;
  static readonly LOADING = LOADING;
  static readonly DONE = DONE;

  get EMPTY(): typeof EMPTY { return EMPTY; }
  get LOADING(): typeof LOADING { return LOADING; }
  get DONE(): typeof DONE { return DONE; }
  get [Symbol.toStringTag](): string { return "FileReader"; }

  #state: number = EMPTY;
  #result: string | ArrayBuffer | null = null;
  #error: DOMException | null = null;
  #loaded = 0;
  #total = 0;
  // Each read's number; a queued task of an older read (aborted or replaced) does nothing.
  #read = 0;
  readonly #handlers = new Map<string, HandlerSlot>();

  get readyState(): number {
    return this.#state;
  }

  get result(): string | ArrayBuffer | null {
    return this.#result;
  }

  get error(): DOMException | null {
    return this.#error;
  }

  readAsArrayBuffer(blob: Blob): void {
    this.#start(blob, "arrayBuffer", "readAsArrayBuffer");
  }

  readAsBinaryString(blob: Blob): void {
    this.#start(blob, "binaryString", "readAsBinaryString");
  }

  readAsDataURL(blob: Blob): void {
    this.#start(blob, "dataURL", "readAsDataURL");
  }

  readAsText(blob: Blob, encoding?: string): void {
    this.#start(blob, "text", "readAsText", encoding === undefined ? undefined : String(encoding));
  }

  abort(): void {
    if (this.#state !== LOADING) {
      this.#result = null;
      return;
    }
    this.#read += 1;
    this.#state = DONE;
    this.#result = null;
    this.#error = new DOMException("The read was aborted.", "AbortError");
    this.#fire("abort");
    if (this.#state !== LOADING) this.#fire("loadend");
  }

  get onloadstart(): Handler { return this.#handler("loadstart"); }
  set onloadstart(value: Handler) { this.#setHandler("loadstart", value); }
  get onprogress(): Handler { return this.#handler("progress"); }
  set onprogress(value: Handler) { this.#setHandler("progress", value); }
  get onload(): Handler { return this.#handler("load"); }
  set onload(value: Handler) { this.#setHandler("load", value); }
  get onabort(): Handler { return this.#handler("abort"); }
  set onabort(value: Handler) { this.#setHandler("abort", value); }
  get onerror(): Handler { return this.#handler("error"); }
  set onerror(value: Handler) { this.#setHandler("error", value); }
  get onloadend(): Handler { return this.#handler("loadend"); }
  set onloadend(value: Handler) { this.#setHandler("loadend", value); }

  #start(blob: Blob, kind: ReadKind, method: string, label?: string): void {
    if (!(blob instanceof Blob)) throw new TypeError(`Failed to execute '${method}' on 'FileReader': parameter 1 is not of type 'Blob'.`);
    if (this.#state === LOADING) throw new DOMException("The object is already busy reading Blobs.", "InvalidStateError");
    this.#state = LOADING;
    this.#result = null;
    this.#error = null;
    this.#loaded = 0;
    this.#total = blob.size;
    this.#read += 1;
    const read = this.#read;
    const type = blob.type;
    // A task of this read: runs only while this read is still the reader's.
    const task = (run: () => void) => {
      setTimeout(() => {
        if (this.#read === read) run();
      }, 0);
    };
    blob.arrayBuffer().then(
      (buffer) => {
        const bytes = new Uint8Array(buffer);
        const finish = () => {
          this.#state = DONE;
          this.#result = packageData(bytes, buffer, kind, type, label);
          this.#fire("load");
          if (this.#state !== LOADING) this.#fire("loadend");
        };
        task(() => {
          this.#fire("loadstart");
          if (bytes.byteLength === 0) {
            task(finish);
            return;
          }
          task(() => {
            this.#loaded = bytes.byteLength;
            this.#fire("progress");
            task(finish);
          });
        });
      },
      (cause: unknown) => {
        task(() => {
          this.#state = DONE;
          this.#result = null;
          const reason = cause instanceof Error ? cause.message : String(cause);
          this.#error = new DOMException(`The file could not be read: ${reason}`, "NotReadableError");
          this.#fire("error");
          if (this.#state !== LOADING) this.#fire("loadend");
        });
      },
    );
  }

  #fire(type: string): void {
    this.dispatchEvent(new HostProgressEvent(type, { lengthComputable: true, loaded: this.#loaded, total: this.#total }));
  }

  #handler(type: string): Handler {
    return this.#handlers.get(type)?.value ?? null;
  }

  // An on* handler is one listener, added where it was first set and removed when set to null,
  // as the DOM's event handler attributes are.
  #setHandler(type: string, value: Handler): void {
    const slot = this.#handlers.get(type);
    if (typeof value !== "function") {
      if (slot) this.removeEventListener(type, slot.listener);
      this.#handlers.delete(type);
      return;
    }
    if (slot) {
      slot.value = value;
      return;
    }
    const entry: HandlerSlot = {
      value,
      listener: (event: Event) => {
        if (event instanceof HostProgressEvent) entry.value.call(this, event);
      },
    };
    this.#handlers.set(type, entry);
    this.addEventListener(type, entry.listener);
  }
}

Object.defineProperty(HostFileReader, "name", { value: "FileReader", configurable: true });
Object.defineProperty(HostProgressEvent, "name", { value: "ProgressEvent", configurable: true });

for (const [name, value] of [["FileReader", HostFileReader], ["ProgressEvent", HostProgressEvent]] as const) {
  if (!(name in globalThis)) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

export { HostFileReader, HostProgressEvent };

declare global {
  var FileReader: typeof HostFileReader;
  type FileReader = HostFileReader;
  var ProgressEvent: typeof HostProgressEvent;
  type ProgressEvent<T extends EventTarget = EventTarget> = HostProgressEvent<T>;
}
