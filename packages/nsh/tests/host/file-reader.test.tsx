import "../../src/host/install";

import { expect, test } from "nsh/test";

// Bun has no FileReader, so these hold the host reader to the File API and to what Chromium
// gives (WPT FileAPI/reading-data-section) instead of comparing with Bun.

const bytesOf = (...values: number[]) => new Uint8Array(values);
const loadend = (reader: FileReader) => new Promise<void>((resolve) => reader.addEventListener("loadend", () => resolve(), { once: true }));

type Seen = { type: string; readyState: number; loaded: number; total: number; lengthComputable: boolean };

const record = (reader: FileReader): Seen[] => {
  const seen: Seen[] = [];
  for (const type of ["loadstart", "progress", "load", "error", "abort", "loadend"]) {
    reader.addEventListener(type, (event) => {
      if (event instanceof ProgressEvent) seen.push({ type, readyState: reader.readyState, loaded: event.loaded, total: event.total, lengthComputable: event.lengthComputable });
    });
  }
  return seen;
};

const read = async (blob: Blob, start: (reader: FileReader, blob: Blob) => void) => {
  const reader = new FileReader();
  const done = loadend(reader);
  start(reader, blob);
  await done;
  return reader;
};

// A read of the same size started now, awaited to its end. A read's steps are tasks queued
// in order (the blob's bytes, loadstart, progress, load), so once this one has ended, every
// task an earlier read queued has run: what that read would still fire has fired.
const drained = async () => {
  await read(new Blob(["TEST"]), (reader, blob) => reader.readAsText(blob));
};

test("FileReader and ProgressEvent are globals with the spec's constants", () => {
  expect(FileReader instanceof Function).toBe(true);
  expect(FileReader.name).toBe("FileReader");
  expect([FileReader.EMPTY, FileReader.LOADING, FileReader.DONE]).toEqual([0, 1, 2]);
  const reader = new FileReader();
  expect([reader.EMPTY, reader.LOADING, reader.DONE, reader.readyState]).toEqual([0, 1, 2, 0]);
  expect([reader.result, reader.error]).toEqual([null, null]);
  expect(Object.prototype.toString.call(reader)).toBe("[object FileReader]");
  expect(reader instanceof EventTarget).toBe(true);
  expect(new ProgressEvent("progress") instanceof Event).toBe(true);
});

test("readAsDataURL writes the blob's type, application/octet-stream without one, as browsers do", async () => {
  const typed = await read(new Blob(["TEST"], { type: "text/plain" }), (reader, blob) => reader.readAsDataURL(blob));
  expect(typed.result).toBe("data:text/plain;base64,VEVTVA==");
  const untyped = await read(new Blob(["TEST"]), (reader, blob) => reader.readAsDataURL(blob));
  expect(untyped.result).toBe("data:application/octet-stream;base64,VEVTVA==");
  const empty = await read(new Blob([]), (reader, blob) => reader.readAsDataURL(blob));
  expect(empty.result).toBe("data:application/octet-stream;base64,");
  const binary = await read(new Blob([bytesOf(0, 255, 128, 10)], { type: "image/png" }), (reader, blob) => reader.readAsDataURL(blob));
  expect(binary.result).toBe("data:image/png;base64,AP+ACg==");
});

test("a read fires loadstart, progress, load and loadend, each later than the call, in that order", async () => {
  const reader = new FileReader();
  const seen = record(reader);
  const done = loadend(reader);
  reader.readAsDataURL(new Blob(["TEST"]));
  expect(reader.readyState).toBe(FileReader.LOADING);
  expect(reader.result).toBe(null);
  expect(seen).toEqual([]);
  await done;
  expect(seen).toEqual([
    { type: "loadstart", readyState: 1, loaded: 0, total: 4, lengthComputable: true },
    { type: "progress", readyState: 1, loaded: 4, total: 4, lengthComputable: true },
    { type: "load", readyState: 2, loaded: 4, total: 4, lengthComputable: true },
    { type: "loadend", readyState: 2, loaded: 4, total: 4, lengthComputable: true },
  ]);
  expect(reader.error).toBe(null);
});

test("an empty blob fires no progress", async () => {
  const reader = new FileReader();
  const seen = record(reader);
  const done = loadend(reader);
  reader.readAsArrayBuffer(new Blob([]));
  await done;
  expect(seen.map(({ type }) => type)).toEqual(["loadstart", "load", "loadend"]);
  expect(reader.result instanceof ArrayBuffer ? reader.result.byteLength : -1).toBe(0);
});

test("readAsArrayBuffer gives the bytes, the same buffer on every read of result", async () => {
  const reader = await read(new Blob([bytesOf(1, 2, 3, 250)]), (r, blob) => r.readAsArrayBuffer(blob));
  const { result } = reader;
  expect(result instanceof ArrayBuffer).toBe(true);
  expect(result instanceof ArrayBuffer ? Array.from(new Uint8Array(result)) : null).toEqual([1, 2, 3, 250]);
  expect(reader.result).toBe(result);
});

test("readAsBinaryString gives one character per byte", async () => {
  const reader = await read(new Blob([bytesOf(0, 255, 65, 233)]), (r, blob) => r.readAsBinaryString(blob));
  expect(reader.result).toBe("\u0000ÿAé");
});

test("readAsText decodes UTF-8 by default, non-ASCII and astral text included", async () => {
  const text = "Привіт, 世界 🎉 é";
  const reader = await read(new Blob([text]), (r, blob) => r.readAsText(blob));
  expect(reader.result).toBe(text);
});

test("readAsText takes the label, then the type's charset, then UTF-8, and a byte-order mark wins over both", async () => {
  const text = async (blob: Blob, label?: string) => (await read(blob, (r, b) => r.readAsText(b, label))).result;
  expect(await text(new Blob([bytesOf(0xe9, 0x80)]), "windows-1252")).toBe("é€");
  expect(await text(new Blob([bytesOf(0xe9)]), "latin1")).toBe("é");
  expect(await text(new Blob([bytesOf(0x41, 0, 0x42, 0)], { type: "text/plain; charset=\"UTF-16LE\"" }))).toBe("AB");
  expect(await text(new Blob([bytesOf(0x41, 0, 0x42, 0)], { type: "text/plain;charset=utf-16le" }), "utf-8")).toBe("A\u0000B\u0000");
  expect(await text(new Blob(["é"]), "no-such-encoding")).toBe("é");
  expect(await text(new Blob([bytesOf(0xef, 0xbb, 0xbf, 0x68, 0x69)]))).toBe("hi");
  expect(await text(new Blob([bytesOf(0xff, 0xfe, 0x68, 0, 0x69, 0)]), "utf-8")).toBe("hi");
  expect(await text(new Blob([bytesOf(0xfe, 0xff, 0, 0x68, 0, 0x69)]), "windows-1252")).toBe("hi");
  expect(await text(new Blob([bytesOf(0x68, 0xff, 0x69)]))).toBe("h�i");
});

test("reading while a read is loading throws InvalidStateError and leaves that read going", async () => {
  const reader = new FileReader();
  const done = loadend(reader);
  reader.readAsText(new Blob(["first"]));
  let failure: string | null = null;
  try {
    reader.readAsText(new Blob(["second"]));
  } catch (error) {
    failure = error instanceof DOMException ? error.name : String(error);
  }
  expect(failure).toBe("InvalidStateError");
  await done;
  expect(reader.result).toBe("first");
});

test("a reader reads again once done, and a read started in onload suppresses the first read's loadend", async () => {
  const reader = new FileReader();
  const seen = record(reader);
  const ended = loadend(reader);
  const second = new Promise<void>((resolve) => {
    let loads = 0;
    reader.onload = () => {
      loads += 1;
      if (loads === 1) reader.readAsText(new Blob(["two"]));
      else resolve();
    };
  });
  reader.readAsText(new Blob(["one"]));
  await second;
  await ended;
  expect(reader.result).toBe("two");
  expect(seen.map(({ type }) => type)).toEqual(["loadstart", "progress", "load", "loadstart", "progress", "load", "loadend"]);
});

test("abort while loading fires abort and loadend at once, sets AbortError, and nothing of the read follows", async () => {
  const reader = new FileReader();
  const seen = record(reader);
  reader.readAsDataURL(new Blob(["TEST"]));
  reader.abort();
  expect(seen.map(({ type }) => type)).toEqual(["abort", "loadend"]);
  expect(reader.readyState).toBe(FileReader.DONE);
  expect(reader.result).toBe(null);
  expect(reader.error?.name).toBe("AbortError");
  await drained();
  expect(seen.map(({ type }) => type)).toEqual(["abort", "loadend"]);
});

test("abort from loadstart stops the read before progress and load", async () => {
  const reader = new FileReader();
  const seen = record(reader);
  reader.onloadstart = () => reader.abort();
  const ended = loadend(reader);
  reader.readAsText(new Blob(["TEST"]));
  await ended;
  await drained();
  expect(seen.map(({ type }) => type)).toEqual(["loadstart", "abort", "loadend"]);
  expect(reader.result).toBe(null);
});

test("abort when nothing is loading fires nothing and clears result", async () => {
  const idle = new FileReader();
  const seen = record(idle);
  idle.abort();
  expect([seen.length, idle.readyState, idle.result]).toEqual([0, 0, null]);
  const done = await read(new Blob(["x"]), (r, blob) => r.readAsText(blob));
  done.abort();
  expect([done.readyState, done.result, done.error]).toEqual([2, null, null]);
});

test("a blob that cannot be read fires error and loadend with NotReadableError, no loadstart", async () => {
  class Unreadable extends Blob {
    arrayBuffer(): Promise<ArrayBuffer> {
      return Promise.reject(new Error("gone"));
    }
  }
  const reader = new FileReader();
  const seen = record(reader);
  const done = loadend(reader);
  reader.readAsDataURL(new Unreadable(["x"]));
  await done;
  expect(seen.map(({ type }) => type)).toEqual(["error", "loadend"]);
  expect(reader.error?.name).toBe("NotReadableError");
  expect(reader.result).toBe(null);
  expect(reader.readyState).toBe(FileReader.DONE);
});

test("a read of something other than a Blob throws TypeError", () => {
  const reader = new FileReader();
  // SAFETY: the call checks its argument at run time; the test hands it a plain object on purpose.
  const notBlob = {} as Blob;
  expect(() => reader.readAsText(notBlob)).toThrow(TypeError);
  expect(reader.readyState).toBe(FileReader.EMPTY);
});

test("on* handlers and listeners run in the order they were added, with the reader as this and the event's target", async () => {
  const reader = new FileReader();
  const calls: string[] = [];
  reader.addEventListener("load", () => calls.push("listener before"));
  const onload = function (this: FileReader, event: ProgressEvent<FileReader>) {
    calls.push(`handler ${this === reader} ${event.target === reader} ${event.type}`);
  };
  reader.onload = onload;
  reader.addEventListener("load", () => calls.push("listener after"));
  reader.onload = onload;
  expect(reader.onload).toBe(onload);
  reader.onerror = () => calls.push("error");
  reader.onerror = null;
  expect(reader.onerror).toBe(null);
  const done = loadend(reader);
  reader.readAsText(new Blob(["x"]));
  await done;
  expect(calls).toEqual(["listener before", "handler true true load", "listener after"]);
});

test("a handler set to null and set again runs after the listeners added meanwhile", async () => {
  const reader = new FileReader();
  const calls: string[] = [];
  reader.onload = () => calls.push("handler");
  reader.addEventListener("load", () => calls.push("listener"));
  reader.onload = null;
  reader.onload = () => calls.push("handler again");
  const done = loadend(reader);
  reader.readAsText(new Blob(["x"]));
  await done;
  expect(calls).toEqual(["listener", "handler again"]);
});

// The shapes packages/ui's callers read with, each as its source writes it.

test("lib/opencode/client.ts and history-image.ts: onload resolves the data URL, onerror rejects", async () => {
  const jpeg = new Blob([bytesOf(0xff, 0xd8, 0xff)], { type: "image/jpeg" });
  const client = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    // SAFETY: client.ts's own cast; a data URL read gives a string.
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(jpeg);
  });
  expect(client).toBe("data:image/jpeg;base64,/9j/");
  const history = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(jpeg);
  });
  expect(history).toBe(client);
});

test("lib/customProviderLogos.ts: the data URL's type is replaced with the checked MIME", async () => {
  const file = new File(["<svg/>"], "logo.svg", { type: "" });
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (result !== null && !(result instanceof ArrayBuffer)) resolve(result.replace(/^data:[^;,]*;/i, "data:image/svg+xml;"));
      else reject(new Error("Could not read the file"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(file);
  });
  expect(dataUrl).toBe("data:image/svg+xml;base64,PHN2Zy8+");
});

test("stores/useProjectsStore.ts, useSessionDraftsStore.ts and lib/fontLoader.ts: a string result, never an ArrayBuffer", async () => {
  const file = new File([bytesOf(0x89, 0x50, 0x4e, 0x47)], "icon.png", { type: "image/png" });
  const projects = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read icon file"));
    reader.onload = () => {
      const data = reader.result;
      const result = data !== null && !(data instanceof ArrayBuffer) ? data : "";
      if (!result) {
        reject(new Error("Failed to read icon file"));
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
  expect(projects).toBe("data:image/png;base64,iVBORw==");
  const drafts = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result instanceof ArrayBuffer ? null : reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
  expect(drafts).toBe(projects);
  const font = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = reader.result;
      if (data === null || data instanceof ArrayBuffer) reject(new Error("Unable to encode font"));
      else resolve(data);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytesOf(0x77, 0x4f, 0x46, 0x32)], { type: "font/woff2" }));
  });
  expect(font).toBe("data:font/woff2;base64,d09GMg==");
});

test("lib/browser/uploads.ts: the base64 after the comma, also of an empty file", async () => {
  const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(blob);
  });
  expect(await toBase64(new File(["hello"], "a.txt", { type: "text/plain" }))).toBe("aGVsbG8=");
  expect(await toBase64(new File([], "empty.bin"))).toBe("");
});

test("sync/input-store.ts, markdownImageAssets.ts and officeDocument.ts: a large file reads whole", async () => {
  const big = new Uint8Array(100_003);
  for (let index = 0; index < big.length; index += 1) big[index] = index % 251;
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (result !== null && !(result instanceof ArrayBuffer)) resolve(result);
      else reject(new Error("Unable to encode image"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Unable to encode image"));
    reader.readAsDataURL(new File([big], "big.bin", { type: "application/pdf" }));
  });
  expect(url.startsWith("data:application/pdf;base64,")).toBe(true);
  const decoded = atob(url.slice(url.indexOf(",") + 1));
  expect(decoded.length).toBe(big.length);
  expect([decoded.charCodeAt(0), decoded.charCodeAt(250), decoded.charCodeAt(251), decoded.charCodeAt(100_002)]).toEqual([0, 250, 0, 100_002 % 251]);
});
