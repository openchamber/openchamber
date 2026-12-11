import "../../src/host/install";

import { platform } from "nsh";
import { expect, test } from "nsh/test";

import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";

type Seen = { url: string; init: RequestInit };

async function withFetch<T>(answer: (seen: Seen) => Response, run: (seen: Seen[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const seen: Seen[] = [];
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    seen.push(call);
    return answer(call);
  };
  try {
    return await run(seen);
  } finally {
    globalThis.fetch = original;
  }
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
    return "resolved";
  } catch (error) {
    // SAFETY: the shim rejects with a CapacitorException, which carries a string code.
    return (error as { code?: string }).code ?? String(error);
  }
};

test("CapacitorHttp sends an object body as JSON and parses a JSON answer", async () => {
  await withFetch(
    () => new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } }),
    async (seen) => {
      const response = await CapacitorHttp.request({ url: "https://example.invalid/v1/x", method: "post", params: { a: "1" }, data: { b: 2 }, disableRedirects: true });
      expect(response.status).toBe(201);
      expect(response.data).toEqual({ ok: true });
      expect(response.headers["content-type"]).toBe("application/json");
      expect(seen[0].url).toBe("https://example.invalid/v1/x?a=1");
      expect(seen[0].init.method).toBe("POST");
      expect(seen[0].init.body).toBe('{"b":2}');
      expect(seen[0].init.redirect).toBe("manual");
      expect(new Headers(seen[0].init.headers).get("content-type")).toBe("application/json");
    },
  );
});

test("CapacitorHttp keeps text when asked for text, and a failed request rejects", async () => {
  await withFetch(
    () => new Response('{"a":1}', { status: 200, headers: { "content-type": "application/json" } }),
    async () => {
      const response = await CapacitorHttp.request({ url: "https://example.invalid/", responseType: "text" });
      expect(response.data).toBe('{"a":1}');
    },
  );
  await withFetch(
    () => {
      throw new TypeError("network refused");
    },
    async () => {
      expect(await codeOf(CapacitorHttp.request({ url: "https://example.invalid/" }))).toBe("TypeError: network refused");
    },
  );
});

type FileShareOptions = { fileName: string; mimeType: string; data: string };
type FileSharePlugin = { share(options: FileShareOptions): Promise<void> };

test("a plugin the app lacks rejects as unimplemented, file sharing included", async () => {
  const share = registerPlugin<FileSharePlugin>("FileShare");
  expect(await codeOf(share.share({ fileName: "a.txt", mimeType: "text/plain", data: "" }))).toBe("UNIMPLEMENTED");
  expect(Capacitor.isPluginAvailable("FileShare")).toBe(false);
  expect(Capacitor.Plugins.BarcodeScanner).toBe(undefined);
  const phone = platform.os === "ios" || platform.os === "android";
  expect(Object.keys(Capacitor.Plugins).sort()).toEqual(phone ? ["ClipboardText", "WindowLayout"] : []);
});
