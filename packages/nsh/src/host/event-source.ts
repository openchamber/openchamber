const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;
const DEFAULT_RETRY_MS = 3000;
const RETRY = /^\d+$/;

type ReadyState = typeof CONNECTING | typeof OPEN | typeof CLOSED;
type HostEventSourceInit = { withCredentials?: boolean };
type HostMessageEventInit = EventInit & { data?: string; origin?: string; lastEventId?: string };
type Handler<Fired extends Event> = ((event: Fired) => void) | null;
type ParsedStreamSink = {
  readonly origin: string;
  deliver(event: HostMessageEvent): void;
  retry(milliseconds: number): void;
  lastEventId(id: string): void;
};

class HostMessageEvent extends Event {
  readonly data: string;
  readonly origin: string;
  readonly lastEventId: string;

  constructor(type: string, init: HostMessageEventInit = {}) {
    super(type, init);
    this.data = init.data ?? "";
    this.origin = init.origin ?? "";
    this.lastEventId = init.lastEventId ?? "";
  }
}

class StreamParser {
  #pendingLine = "";
  #skipLineFeed = false;
  #data = "";
  #eventType = "";
  #lastEventId = "";

  constructor(private readonly sink: ParsedStreamSink, lastEventId: string) {
    this.#lastEventId = lastEventId;
  }

  feed(text: string): void {
    let chunk = text;
    if (this.#skipLineFeed && chunk.startsWith("\n")) chunk = chunk.slice(1);
    this.#skipLineFeed = false;
    let start = 0;
    for (let at = 0; at < chunk.length; at += 1) {
      const character = chunk.charAt(at);
      if (character !== "\r" && character !== "\n") continue;
      this.#line(this.#pendingLine + chunk.slice(start, at));
      this.#pendingLine = "";
      if (character === "\r") {
        if (at + 1 === chunk.length) this.#skipLineFeed = true;
        else if (chunk.charAt(at + 1) === "\n") at += 1;
      }
      start = at + 1;
    }
    this.#pendingLine += chunk.slice(start);
  }

  #line(line: string): void {
    if (line === "") {
      this.#dispatch();
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const raw = colon === -1 ? "" : line.slice(colon + 1);
    const value = raw.startsWith(" ") ? raw.slice(1) : raw;
    if (field === "event") this.#eventType = value;
    else if (field === "data") this.#data += `${value}\n`;
    else if (field === "id" && !value.includes("\0")) this.#lastEventId = value;
    else if (field === "retry" && RETRY.test(value)) this.sink.retry(Number.parseInt(value, 10));
  }

  #dispatch(): void {
    this.sink.lastEventId(this.#lastEventId);
    if (this.#data === "") {
      this.#eventType = "";
      return;
    }
    const data = this.#data.endsWith("\n") ? this.#data.slice(0, -1) : this.#data;
    const type = this.#eventType === "" ? "message" : this.#eventType;
    this.#data = "";
    this.#eventType = "";
    this.sink.deliver(new HostMessageEvent(type, { data, origin: this.sink.origin, lastEventId: this.#lastEventId }));
  }
}

function pageHref(): string {
  return globalThis.location?.href ?? "http://nsh.invalid/";
}

class HostEventSource extends EventTarget {
  static readonly CONNECTING = CONNECTING;
  static readonly OPEN = OPEN;
  static readonly CLOSED = CLOSED;
  readonly CONNECTING = CONNECTING;
  readonly OPEN = OPEN;
  readonly CLOSED = CLOSED;

  readonly url: string;
  readonly withCredentials: boolean;
  onopen: Handler<Event> = null;
  onmessage: Handler<HostMessageEvent> = null;
  onerror: Handler<Event> = null;

  readonly #origin: string;
  #state: ReadyState = CONNECTING;
  #lastEventId = "";
  #retryMs = DEFAULT_RETRY_MS;
  #connection: AbortController | null = null;
  #reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(url: string | URL, init: HostEventSourceInit = {}) {
    super();
    let resolved: URL;
    try {
      resolved = new URL(String(url), pageHref());
    } catch {
      throw new DOMException(`The URL '${String(url)}' is invalid.`, "SyntaxError");
    }
    this.url = resolved.href;
    this.#origin = resolved.origin;
    this.withCredentials = init.withCredentials === true;
    queueMicrotask(() => void this.#connect());
  }

  get readyState(): ReadyState {
    return this.#state;
  }

  close(): void {
    this.#state = CLOSED;
    this.#connection?.abort();
    this.#connection = null;
    if (this.#reconnectTimer !== null) clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = null;
  }

  #deliver(event: HostMessageEvent): void {
    if (this.#state === CLOSED) return;
    this.dispatchEvent(event);
    if (event.type === "message") this.onmessage?.call(this, event);
  }

  #fire(type: "open" | "error"): void {
    const event = new Event(type);
    this.dispatchEvent(event);
    (type === "open" ? this.onopen : this.onerror)?.call(this, event);
  }

  async #connect(): Promise<void> {
    if (this.#state === CLOSED) return;
    const connection = new AbortController();
    this.#connection = connection;
    const headers = new Headers({ accept: "text/event-stream", "cache-control": "no-store" });
    if (this.#lastEventId !== "") headers.set("last-event-id", this.#lastEventId);
    let response: Response;
    try {
      response = await fetch(this.url, { headers, cache: "no-store", credentials: this.withCredentials ? "include" : "same-origin", signal: connection.signal });
    } catch {
      this.#reconnect(connection);
      return;
    }
    if (this.#connection !== connection) {
      void response.body?.cancel();
      return;
    }
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    if (response.status !== 200 || contentType !== "text/event-stream" || !response.body) {
      void response.body?.cancel();
      this.#state = CLOSED;
      this.#connection = null;
      this.#fire("error");
      return;
    }
    this.#state = OPEN;
    this.#fire("open");
    const parser = new StreamParser({
      origin: this.#origin,
      deliver: (event) => this.#deliver(event),
      retry: (milliseconds) => {
        this.#retryMs = milliseconds;
      },
      lastEventId: (id) => {
        this.#lastEventId = id;
      },
    }, this.#lastEventId);
    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (this.#connection !== connection) return;
        if (done) break;
        parser.feed(decoder.decode(value, { stream: true }));
      }
      parser.feed(decoder.decode());
    } catch {
      if (this.#connection !== connection) return;
    }
    this.#reconnect(connection);
  }

  #reconnect(connection: AbortController): void {
    if (this.#connection !== connection || this.#state === CLOSED) return;
    this.#state = CONNECTING;
    this.#fire("error");
    if (this.#state !== CONNECTING || this.#connection !== connection) return;
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      if (this.#connection === connection && this.#state === CONNECTING) void this.#connect();
    }, this.#retryMs);
  }
}

if (!("MessageEvent" in globalThis)) Object.defineProperty(globalThis, "MessageEvent", { value: HostMessageEvent, writable: true, configurable: true });
if (!("EventSource" in globalThis)) Object.defineProperty(globalThis, "EventSource", { value: HostEventSource, writable: true, configurable: true });

export { HostEventSource, HostMessageEvent };

declare global {
  interface MessageEvent extends Event {
    readonly data: string;
    readonly origin: string;
    readonly lastEventId: string;
  }

  interface EventSourceInit {
    withCredentials?: boolean;
  }

  interface EventSource extends EventTarget {
    readonly url: string;
    readonly withCredentials: boolean;
    readonly readyState: number;
    readonly CONNECTING: 0;
    readonly OPEN: 1;
    readonly CLOSED: 2;
    onopen: ((event: Event) => void) | null;
    onmessage: ((event: MessageEvent) => void) | null;
    onerror: ((event: Event) => void) | null;
    close(): void;
  }

  var MessageEvent: { readonly prototype: MessageEvent; new (type: string, init?: HostMessageEventInit): MessageEvent };
  var EventSource: { readonly prototype: EventSource; new (url: string | URL, init?: EventSourceInit): EventSource; readonly CONNECTING: 0; readonly OPEN: 1; readonly CLOSED: 2 };
}
