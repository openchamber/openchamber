import { describe, expect, test } from "nsh/test";
import { buildItemMessage } from "@/lib/guests/host-bridge";

import {
  base64ToBytes,
  bytesToBase64,
  createGuestFrameChannel,
  decodeGuestWire,
  encodeGuestWire,
  LocalMessageChannel,
  parseGuestWire,
  type FrameValue,
} from "../../src/host/guest-frame-channel";
import { GUEST_FRAME_SHIM, installGuestShim, type GuestShimWindow, type ShimEvent, type ShimParent, type ShimPort, type ShimValue } from "../../src/host/guest-frame-shim";

type PageListener = (event: ShimEvent) => void;

class FakeMessageEvent implements ShimEvent {
  readonly type: string;
  readonly data: ShimValue;
  source: object | null = null;
  ports: readonly ShimPort[] = [];
  stopped = false;

  constructor(type: string, init: { data: ShimValue }) {
    this.type = type;
    this.data = init.data;
  }

  stopImmediatePropagation(): void {
    this.stopped = true;
  }
}

class FakeEventTarget {
  private readonly listeners: { listener: PageListener; capture: boolean }[] = [];

  addEventListener(type: string, listener: PageListener, capture = false): void {
    if (type === "message") this.listeners.push({ listener, capture });
  }

  removeEventListener(type: string, listener: PageListener): void {
    const at = this.listeners.findIndex((entry) => entry.listener === listener);
    if (type === "message" && at >= 0) this.listeners.splice(at, 1);
  }

  dispatchEvent(event: ShimEvent): boolean {
    const ordered = [...this.listeners.filter((entry) => entry.capture), ...this.listeners.filter((entry) => !entry.capture)];
    for (const { listener } of ordered) {
      if (event instanceof FakeMessageEvent && event.stopped) break;
      listener(event);
    }
    return true;
  }
}

class FakeWindow extends FakeEventTarget implements GuestShimWindow {
  readonly outbox: string[] = [];
  readonly nsh = { postMessage: (text: string) => void this.outbox.push(text) };
  readonly MessageEvent = FakeMessageEvent;
  parent: FakeWindow | ShimParent = this;
  location = { href: "https://localhost/api/guests/test/index.html" };
  top: object | null = this;
  open = (): object | null => this;
}

const btoa = (binary: string): string => bytesToBase64(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
const atob = (text: string): string => String.fromCharCode(...(base64ToBytes(text) ?? []));

const loadPage = () => {
  const window = new FakeWindow();
  installGuestShim(window, FakeEventTarget, btoa, atob);
  const deliver = (text: string) => window.dispatchEvent(new FakeMessageEvent("message", { data: text }));
  const parent = () => {
    const current = window.parent;
    if (current instanceof FakeWindow) throw new Error("the shim did not replace the page's parent");
    return current;
  };
  return { window, deliver, parent };
};

const fieldOf = (value: FrameValue | ShimValue, key: string) => new Map(Object.entries(value ?? {})).get(key);

const settle = async () => {
  for (let turn = 0; turn < 4; turn++) await Promise.resolve();
};

describe("guest frame shim", () => {
  test("bytes and typed arrays survive the trip both ways, and a key named $oc stays a key", () => {
    const page = loadPage();
    const seen: ShimEvent[] = [];
    page.window.addEventListener("message", (event) => seen.push(event));
    const sent = { bytes: new Uint8Array([0, 1, 254, 255]), floats: new Float32Array([1.5, -2]), buffer: new Int16Array([-3, 7]).buffer, nested: { $oc: "keep", list: [1, "two", null] } };
    page.deliver(JSON.stringify({ kind: "message", data: encodeGuestWire(sent), ports: [] }));
    expect(seen.length).toBe(1);
    const shown = seen[0].data;
    expect(fieldOf(shown, "bytes") instanceof Uint8Array).toBe(true);
    expect([...fieldOf(shown, "bytes")]).toEqual([0, 1, 254, 255]);
    expect(fieldOf(shown, "floats") instanceof Float32Array).toBe(true);
    expect([...fieldOf(shown, "floats")]).toEqual([1.5, -2]);
    expect(fieldOf(shown, "buffer") instanceof ArrayBuffer).toBe(true);
    expect([...new Int16Array(fieldOf(shown, "buffer"))]).toEqual([-3, 7]);
    expect(fieldOf(shown, "nested")).toEqual({ $oc: "keep", list: [1, "two", null] });

    page.parent().postMessage({ samples: new Float32Array([0.25, 0.5]), raw: new Uint8Array([9]), nested: { $oc: "keep" } }, "*");
    expect(page.window.outbox.length).toBe(1);
    const received = createGuestFrameChannel().receive(page.window.outbox[0]);
    expect(received?.ports).toEqual([]);
    const data = received?.data ?? null;
    expect(fieldOf(data, "samples") instanceof Float32Array).toBe(true);
    expect([...fieldOf(data, "samples")]).toEqual([0.25, 0.5]);
    expect(fieldOf(data, "raw") instanceof Uint8Array).toBe(true);
    expect(fieldOf(data, "nested")).toEqual({ $oc: "keep" });
  });

  test("the host codec round-trips on its own", () => {
    const value = { a: new Uint8Array([1, 2, 3]), b: [new Float32Array([4]), "x"], c: { $oc: "bytes", type: "Uint8Array", base64: "AQ==" } };
    const back = decodeGuestWire(JSON.parse(JSON.stringify(encodeGuestWire(value))));
    expect(fieldOf(back, "a") instanceof Uint8Array).toBe(true);
    expect([...fieldOf(back, "a")]).toEqual([1, 2, 3]);
    expect(fieldOf(back, "b")[0] instanceof Float32Array).toBe(true);
    expect(fieldOf(back, "c")).toEqual({ $oc: "bytes", type: "Uint8Array", base64: "AQ==" });
  });

  test("inside a browser's frame it hears only the document around it, and only a framed page starts it", () => {
    const outer = new FakeWindow();
    const framed = new FakeWindow();
    framed.top = outer;
    framed.parent = outer;
    installGuestShim(framed, FakeEventTarget, btoa, atob);
    expect(framed.parent).toBe(outer);
    installGuestShim(framed, FakeEventTarget, btoa, atob, "", "", true);
    expect(framed.parent === outer).toBe(false);
    const seen: ShimValue[] = [];
    framed.addEventListener("message", (event) => { if (event.source === framed.parent) seen.push(event.data); });
    const deliver = (source: FakeWindow | null) => {
      const event = new FakeMessageEvent("message", { data: JSON.stringify({ kind: "message", data: { type: "ready" }, ports: [] }) });
      event.source = source;
      framed.dispatchEvent(event);
    };
    deliver(framed);
    expect(seen).toEqual([]);
    deliver(outer);
    expect(seen).toEqual([{ type: "ready" }]);
  });

  test("an SDK-like listener hears only the fake parent, and nothing else reaches the page", () => {
    const page = loadPage();
    const accepted: ShimValue[] = [];
    const all: ShimEvent[] = [];
    page.window.addEventListener("message", (event) => {
      all.push(event);
      if (event.source === page.window.parent) accepted.push(event.data);
    });
    expect(page.window.parent === page.window).toBe(false);
    expect(Object.isFrozen(page.window.parent)).toBe(true);

    page.deliver(JSON.stringify({ kind: "message", data: { type: "ready" }, ports: [] }));
    expect(accepted).toEqual([{ type: "ready" }]);

    const selfPost = new FakeMessageEvent("message", { data: JSON.stringify({ kind: "message", data: { type: "forged" }, ports: [] }) });
    selfPost.source = page.window;
    page.window.dispatchEvent(selfPost);
    expect(accepted.length).toBe(1);
    expect(all.length).toBe(2);

    page.deliver("not json");
    page.deliver(JSON.stringify({ kind: "something-else" }));
    page.deliver(JSON.stringify(["message"]));
    expect(all.length).toBe(2);
  });

  test("a receipt the page posts on a transferred port reaches the host's port, and close ends it", async () => {
    const page = loadPage();
    const channel = createGuestFrameChannel();
    channel.attach((text) => page.deliver(text));
    const seen: ShimEvent[] = [];
    page.window.addEventListener("message", (event) => seen.push(event));
    const { port1, port2 } = new LocalMessageChannel();
    let receipts = 0;
    port1.onmessage = () => {
      receipts += 1;
    };
    channel.post(buildItemMessage(null), [port2]);
    expect(seen.length).toBe(1);
    expect(seen[0].ports.length).toBe(1);
    const receipt = seen[0].ports[0];
    receipt.postMessage(null);
    receipt.close();
    for (const text of page.window.outbox.splice(0)) channel.receive(text);
    await settle();
    expect(receipts).toBe(1);

    receipt.postMessage(null);
    for (const text of page.window.outbox.splice(0)) channel.receive(text);
    await settle();
    expect(receipts).toBe(1);
  });

  test("a frame inside the guest page keeps its real parent", () => {
    const outer = new FakeWindow();
    const inner = new FakeWindow();
    Object.defineProperty(inner, "top", { value: outer });
    inner.parent = outer;
    installGuestShim(inner, FakeEventTarget, btoa, atob);
    expect(inner.parent).toBe(outer);
  });

  test("the installed parent cannot be replaced", () => {
    const page = loadPage();
    expect(Reflect.defineProperty(page.window, "parent", { value: page.window })).toBe(false);
    expect(Reflect.set(page.window, "parent", page.window)).toBe(false);
    expect(page.parent()).toBe(page.window.parent);
  });

  test("an unexpected URL or an unreplaceable parent receives no bridge", () => {
    const window = new FakeWindow();
    installGuestShim(window, FakeEventTarget, btoa, atob, "channel:", "https://localhost/another-page");
    expect(window.parent).toBe(window);
    Object.defineProperty(window, "parent", { value: window, configurable: false });
    installGuestShim(window, FakeEventTarget, btoa, atob, "channel:", window.location.href);
    expect(window.parent).toBe(window);
    expect(window.outbox).toEqual([]);
  });

  test("a second install on the same page changes nothing", () => {
    const page = loadPage();
    const parent = page.window.parent;
    const seen: ShimEvent[] = [];
    page.window.addEventListener("message", (event) => seen.push(event));
    installGuestShim(page.window, FakeEventTarget, btoa, atob);
    expect(page.window.parent).toBe(parent);
    page.deliver(JSON.stringify({ kind: "message", data: { type: "ready" }, ports: [] }));
    expect(seen.length).toBe(1);
  });

  test("the injected script is the generated call of installGuestShim with the page's globals", () => {
    expect(GUEST_FRAME_SHIM.startsWith('(function installGuestShim(window, EventTarget, btoa, atob, channelKey, url, framed) {\n  "use strict";\n')).toBe(true);
    expect(GUEST_FRAME_SHIM.endsWith("\n})(window, EventTarget, btoa, atob);")).toBe(true);
    expect(GUEST_FRAME_SHIM.includes("[native code]")).toBe(false);
    expect(GUEST_FRAME_SHIM.includes("stopImmediatePropagation")).toBe(true);
  });

  test("the host's channel ignores what is not an envelope", () => {
    const channel = createGuestFrameChannel();
    expect(channel.receive("garbage")).toBeNull();
    expect(channel.receive(JSON.stringify({ kind: "message", data: 1 }))).toBeNull();
    expect(channel.receive(JSON.stringify({ kind: "port", id: "" }))).toBeNull();
    expect(parseGuestWire(JSON.stringify({ kind: "message", data: { fn: "x" }, ports: [] }))).not.toBeNull();
  });
});
