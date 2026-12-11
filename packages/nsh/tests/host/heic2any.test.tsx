import "../../src/host/install";

import { expect, test } from "nsh/test";

import heic2any from "../../src/host/heic2any";

const heic = () => new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99])], "photo.HEIC", { type: "image/heic" });

test("heic2any rejects as unavailable instead of returning an image", async () => {
  await expect(heic2any({ blob: heic(), toType: "image/jpeg", quality: 0.9 })).rejects.toMatchObject({ code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" });
});

test("the rejection is an Error that says the conversion is unavailable", async () => {
  await expect(heic2any({ blob: heic(), toType: "image/jpeg" })).rejects.toThrow("HEIC conversion is not available");
});
