import "../../src/host/install";
import { expect, test } from "nsh/test";

import { tunnelQrImage } from "../../src/app/settings-pages/tunnel-qr";

const PREFIX = "data:image/svg+xml,";

test("each connect link gets a QR code of its own, as a drawing that needs no canvas", async () => {
  const image = await tunnelQrImage("https://example.trycloudflare.com/connect?token=abc");
  expect(image.startsWith(PREFIX)).toBe(true);
  const svg = decodeURIComponent(image.slice(PREFIX.length));
  expect(svg).toContain('width="256"');
  expect(svg).toContain("<path");
  expect(await tunnelQrImage("https://example.trycloudflare.com/connect?token=abd")).not.toBe(image);
});
