import "../../src/host/install";

import { expect, test } from "nsh/test";

import heic2any from "heic2any";

import { HeicConversionError, prepareAttachmentFile } from "@/sync/attachment-files";

const heic = () => new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99])], "photo.HEIC", { type: "image/heic" });

test("heic2any rejects as unavailable instead of returning an image", async () => {
  let failure: unknown = null;
  try {
    await heic2any({ blob: heic(), toType: "image/jpeg", quality: 0.9 });
  } catch (error) {
    failure = error;
  }
  // SAFETY: the shim rejects with an Error that carries a string code.
  expect((failure as { code?: string } | null)?.code).toBe("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM");
});

test("a HEIC attachment takes packages/ui's HeicConversionError path, which names the file", async () => {
  const file = heic();
  let failure: unknown = null;
  try {
    await prepareAttachmentFile(file);
  } catch (error) {
    failure = error;
  }
  expect(failure instanceof HeicConversionError).toBe(true);
});
