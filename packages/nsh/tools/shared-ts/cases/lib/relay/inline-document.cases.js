import { describe, expect, test } from "bun:test";
import { inlineRelayHtmlDocument, toDataUrl } from "@/lib/relay/inline-document";

const settle = (promise) => promise.then((value) => ({ value }), (error) => ({ error: error instanceof Error ? error.message : String(error) }));

const origin = "https://relay.example";
const prefix = "/doc/";
const respond = (body, init) => () => Promise.resolve(new Response(body, init));

describe("toDataUrl", () => {
  test("a typed text blob", async () => {
    expect(await toDataUrl(new Blob(["hello, world"], { type: "text/plain" })));
  });
  test("a blob without a type falls back to octet-stream", async () => {
    expect(await toDataUrl(new Blob([new Uint8Array([0, 1, 2, 250, 255])])));
  });
  test("an empty blob", async () => {
    expect(await toDataUrl(new Blob([], { type: "image/png" })));
  });
  test("bytes across several 8192-byte chunks", async () => {
    const bytes = new Uint8Array(20000);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 31) % 256;
    const url = await toDataUrl(new Blob([bytes], { type: "application/wasm" }));
    expect(url.length);
    expect(url.slice(0, 60));
    expect(url.slice(-40));
  });
  test("unicode text", async () => {
    expect(await toDataUrl(new Blob(["привіт ✓"], { type: "text/plain;charset=utf-8" })));
  });
});

describe("inlineRelayHtmlDocument entry checks", () => {
  test("an entry that is not HTML", async () => {
    const paths = [];
    const load = (path) => {
      paths.push(path);
      return Promise.resolve(new Response("body {}", { headers: { "content-type": "text/css; charset=utf-8" } }));
    };
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "style.css?v=1", load, strictSubresources: true })));
    expect(paths);
  });
  test("an entry without a body or content type", async () => {
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "index.html", load: respond(null, { status: 200 }), strictSubresources: false })));
  });
  test("an entry that fails to load", async () => {
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "index.html", load: respond("missing", { status: 404 }), strictSubresources: false })));
  });
  test("an entry outside the prefix", async () => {
    let called = false;
    const load = () => {
      called = true;
      return Promise.resolve(new Response(""));
    };
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "../secret.html", load, strictSubresources: false })));
    expect(called);
  });
  test("an entry on another origin", async () => {
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "https://other.example/doc/index.html", load: respond(""), strictSubresources: false })));
  });
  test("an already aborted signal never loads", async () => {
    let called = false;
    const load = () => {
      called = true;
      return Promise.resolve(new Response(""));
    };
    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    expect(await settle(inlineRelayHtmlDocument({ origin, prefix, entry: "index.html", load, strictSubresources: false, signal: controller.signal })));
    expect(called);
  });
});
