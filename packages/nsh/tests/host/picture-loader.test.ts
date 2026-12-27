import { expect, test } from "nsh/test";

import { pictureLoader } from "../../src/host/save-image";

test("a picture held in its own address is read without a request, which the page's policy refuses", async () => {
  const before = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  try {
    const blob = await pictureLoader({ url: "data:image/jpeg;base64,AQID" })?.();
    expect(blob?.type).toBe("image/jpeg");
    expect([...new Uint8Array(await blob?.arrayBuffer() ?? new ArrayBuffer(0))]).toEqual([1, 2, 3]);
  } finally {
    globalThis.fetch = before;
  }
});

test("a picture somewhere else has nothing to save", () => {
  expect(pictureLoader({ url: "https://example.test/a.png" })).toBeNull();
});
