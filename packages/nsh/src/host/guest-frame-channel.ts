import type { HostMessage } from "@openchamber/sdk";
import { z } from "zod";

type Bytes = ArrayBuffer | Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array;

export type FrameValue = string | number | boolean | null | undefined | Bytes | readonly FrameValue[] | FrameRecord;
export type FrameRecord = { readonly [key: string]: FrameValue };

export type WireValue = string | number | boolean | null | readonly WireValue[] | WireRecord;
export type WireRecord = { readonly [key: string]: WireValue };

export type FrameMessageEvent = { readonly data: FrameValue };
type MessageListener = (event: FrameMessageEvent) => void;

export type FramePort = {
  postMessage(data: FrameValue): void;
  close(): void;
  start(): void;
  onmessage: MessageListener | null;
};

const TYPED_ARRAYS = {
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
} as const;

const typedArrayNameSchema = z.enum(["Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array"]);

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_INDEX = new Map([...BASE64].map((char, index) => [char, index]));

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let at = 0; at < bytes.length; at += 3) {
    const a = bytes[at];
    const b = at + 1 < bytes.length ? bytes[at + 1] : 0;
    const c = at + 2 < bytes.length ? bytes[at + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += BASE64[(triple >> 18) & 63] + BASE64[(triple >> 12) & 63];
    out += at + 1 < bytes.length ? BASE64[(triple >> 6) & 63] : "=";
    out += at + 2 < bytes.length ? BASE64[triple & 63] : "=";
  }
  return out;
}

export function base64ToBytes(text: string): Uint8Array | null {
  const clean = text.replace(/=+$/, "");
  if (clean.length % 4 === 1) return null;
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let written = 0;
  for (let at = 0; at < clean.length; at += 4) {
    let triple = 0;
    let chars = 0;
    for (let offset = 0; offset < 4; offset++) {
      const char = clean[at + offset];
      if (char === undefined) {
        triple <<= 6;
        continue;
      }
      const value = BASE64_INDEX.get(char);
      if (value === undefined) return null;
      triple = (triple << 6) | value;
      chars++;
    }
    bytes[written++] = (triple >> 16) & 255;
    if (chars > 2) bytes[written++] = (triple >> 8) & 255;
    if (chars > 3) bytes[written++] = triple & 255;
  }
  return bytes.subarray(0, written);
}

const primitiveSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const wireValueSchema: z.ZodType<WireValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(wireValueSchema), z.record(z.string(), wireValueSchema)]),
);

const bytesTagSchema = z.object({ $oc: z.literal("bytes"), type: z.union([z.literal("ArrayBuffer"), typedArrayNameSchema]), base64: z.string() });

const objectTagSchema = z.object({ $oc: z.literal("object"), value: z.record(z.string(), wireValueSchema) });

const bytesTag = (type: z.infer<typeof bytesTagSchema>["type"], bytes: Uint8Array): WireValue => ({ $oc: "bytes", type, base64: bytesToBase64(bytes) });

export function encodeGuestWire(value: HostMessage | FrameValue): WireValue {
  if (value === undefined || value === null) return null;
  if (Number.isNaN(value) || value === Infinity || value === -Infinity) return null;
  if (value instanceof ArrayBuffer) return bytesTag("ArrayBuffer", new Uint8Array(value));
  if (ArrayBuffer.isView(value)) {
    const name = typedArrayNameSchema.safeParse(value.constructor.name);
    return name.success ? bytesTag(name.data, new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) : null;
  }
  if (Array.isArray(value)) return value.map((entry) => encodeGuestWire(entry));
  const primitive = primitiveSchema.safeParse(value);
  if (primitive.success) return primitive.data;
  const out: { [key: string]: WireValue } = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) out[key] = encodeGuestWire(entry);
  }
  return "$oc" in out ? { $oc: "object", value: out } : out;
}

const bytesFromTag = (tag: z.infer<typeof bytesTagSchema>): FrameValue => {
  const bytes = base64ToBytes(tag.base64);
  if (!bytes) return null;
  const buffer = bytes.slice().buffer;
  if (tag.type === "ArrayBuffer") return buffer;
  const Ctor = TYPED_ARRAYS[tag.type];
  return buffer.byteLength % Ctor.BYTES_PER_ELEMENT ? null : new Ctor(buffer);
};

export function decodeGuestWire(value: WireValue): FrameValue {
  if (value === null) return null;
  if (Array.isArray(value)) return value.map((entry) => decodeGuestWire(entry));
  const bytes = bytesTagSchema.safeParse(value);
  if (bytes.success) return bytesFromTag(bytes.data);
  const primitive = primitiveSchema.safeParse(value);
  if (primitive.success) return primitive.data;
  const wrapped = objectTagSchema.safeParse(value);
  const source = wrapped.success ? wrapped.data.value : value;
  const out: { [key: string]: FrameValue } = {};
  for (const [key, entry] of Object.entries(source)) out[key] = decodeGuestWire(entry);
  return out;
}

const portIdSchema = z.string().min(1).max(64);

export const guestWireEnvelopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("message"), data: wireValueSchema, ports: z.array(portIdSchema).max(8) }),
  z.object({ kind: z.literal("port"), id: portIdSchema, data: wireValueSchema }),
  z.object({ kind: z.literal("port-close"), id: portIdSchema }),
]);

export type GuestWireEnvelope = z.infer<typeof guestWireEnvelopeSchema>;

export const GUEST_WIRE_MAX_CHARS = 32 * 1024 * 1024;
const GUEST_WIRE_MAX_DEPTH = 64;

const nestingWithin = (text: string, limit: number): boolean => {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") inString = false;
    } else if (char === "\"") inString = true;
    else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > limit) return false;
    } else if (char === "}" || char === "]") depth -= 1;
  }
  return true;
};

export const parseGuestWire = (text: string): GuestWireEnvelope | null => {
  if (text.length > GUEST_WIRE_MAX_CHARS || !nestingWithin(text, GUEST_WIRE_MAX_DEPTH)) return null;
  try {
    const parsed = guestWireEnvelopeSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export class LocalMessagePort implements FramePort {
  other: LocalMessagePort | null = null;
  private readonly listeners = new Set<MessageListener>();
  private readonly queue: FrameValue[] = [];
  private started = false;
  private closed = false;
  private handler: MessageListener | null = null;
  onpeerclose: (() => void) | null = null;

  get onmessage(): MessageListener | null {
    return this.handler;
  }

  set onmessage(next: MessageListener | null) {
    this.handler = next;
    if (next) this.start();
  }

  postMessage(data: FrameValue): void {
    const other = this.other;
    if (this.closed || !other) return;
    void Promise.resolve().then(() => other.receive(data));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue.length = 0;
    const other = this.other;
    if (other) void Promise.resolve().then(() => other.peerClosed());
  }

  private peerClosed(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue.length = 0;
    this.onpeerclose?.();
  }

  start(): void {
    this.started = true;
    this.flush();
  }

  addEventListener(type: "message", listener: MessageListener): void {
    if (type === "message") this.listeners.add(listener);
  }

  removeEventListener(type: "message", listener: MessageListener): void {
    if (type === "message") this.listeners.delete(listener);
  }

  private receive(data: FrameValue): void {
    if (this.closed) return;
    this.queue.push(data);
    this.flush();
  }

  private flush(): void {
    if (!this.started) return;
    for (const data of this.queue.splice(0)) {
      const event = { data };
      this.handler?.(event);
      for (const listener of [...this.listeners]) listener(event);
    }
  }
}

export class LocalMessageChannel {
  readonly port1 = new LocalMessagePort();
  readonly port2 = new LocalMessagePort();

  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}

export const framePortsOf = (transfer: readonly object[] | undefined): FramePort[] =>
  (transfer ?? []).flatMap((item) => (item instanceof LocalMessagePort ? [item] : []));

export type GuestFrameReceived = { kind: "message"; data: FrameValue; ports: FramePort[] };

export type GuestFrameChannel = {
  attach(send: ((text: string) => void) | null): void;
  post(message: HostMessage, transfer?: readonly FramePort[]): void;
  receive(text: string): GuestFrameReceived | null;
  reset(): void;
};

const GUEST_FRAME_MAX_PORTS = 64;

export function createGuestFrameChannel(): GuestFrameChannel {
  let send: ((text: string) => void) | null = null;
  const ports = new Map<string, FramePort>();
  let nextPort = 0;
  const write = (envelope: GuestWireEnvelope) => send?.(JSON.stringify(envelope));

  const register = (id: string, port: FramePort) => {
    ports.set(id, port);
    if (port instanceof LocalMessagePort) {
      port.onpeerclose = () => {
        if (ports.get(id) !== port) return;
        ports.delete(id);
        write({ kind: "port-close", id });
      };
    }
    port.onmessage = (event) => {
      if (ports.get(id) === port) write({ kind: "port", id, data: encodeGuestWire(event.data) });
    };
    port.start();
  };

  const closeAll = () => {
    for (const port of ports.values()) port.close();
    ports.clear();
  };

  return {
    attach(next) {
      if (send !== next) closeAll();
      send = next;
    },
    post(message, transfer = []) {
      if (!send) {
        for (const port of transfer) port.close();
        return;
      }
      const ids: string[] = [];
      for (const port of transfer) {
        nextPort += 1;
        const id = `h${nextPort}`;
        register(id, port);
        ids.push(id);
      }
      write({ kind: "message", data: encodeGuestWire(message), ports: ids });
    },
    receive(text) {
      const envelope = parseGuestWire(text);
      if (!envelope) return null;
      if (envelope.kind === "port") {
        ports.get(envelope.id)?.postMessage(decodeGuestWire(envelope.data));
        return null;
      }
      if (envelope.kind === "port-close") {
        const port = ports.get(envelope.id);
        ports.delete(envelope.id);
        port?.close();
        return null;
      }
      const received: FramePort[] = [];
      for (const id of envelope.ports) {
        if (!id.startsWith("g") || ports.has(id) || ports.size >= GUEST_FRAME_MAX_PORTS) continue;
        const { port1, port2 } = new LocalMessageChannel();
        register(id, port2);
        received.push(port1);
      }
      return { kind: "message", data: decodeGuestWire(envelope.data), ports: received };
    },
    reset: closeAll,
  };
}
