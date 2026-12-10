import { describe, expect, test } from "bun:test";
import { PROVIDER_FALLBACK_ICON, providerIconSrc, providerSpriteName } from "@/components/sourceControl/providerIconSprite";
const descriptor = (icon) => ({ id: "x", icon });

describe("PROVIDER_FALLBACK_ICON", () => {
  test("value", () => {
    expect(PROVIDER_FALLBACK_ICON);
  });
});

describe("providerSpriteName", () => {
  test("line variant with known sprite", () => {
    expect(providerSpriteName(descriptor({ sprite: "github", filledSprite: "github-fill" }), "line"));
  });
  test("fill variant prefers filled sprite", () => {
    expect(providerSpriteName(descriptor({ sprite: "github", filledSprite: "github-fill" }), "fill"));
  });
  test("fill variant falls back to sprite", () => {
    expect(providerSpriteName(descriptor({ sprite: "gitlab" }), "fill"));
  });
  test("unknown sprite", () => {
    expect(providerSpriteName(descriptor({ sprite: "no-such-icon" }), "line"));
  });
  test("unknown filled sprite does not fall back", () => {
    expect(providerSpriteName(descriptor({ sprite: "github", filledSprite: "no-such-fill" }), "fill"));
  });
  test("no sprite", () => {
    expect([providerSpriteName(descriptor({}), "line"), providerSpriteName(descriptor({}), "fill")]);
  });
  test("prototype names are not sprites", () => {
    expect(providerSpriteName(descriptor({ sprite: "toString" }), "line"));
  });
});

describe("providerIconSrc", () => {
  test("known sprite", () => {
    expect(providerIconSrc(descriptor({ sprite: "github" })));
  });
  test("path only", () => {
    expect(providerIconSrc(descriptor({ path: "M0 0L24 24Z" })));
  });
  test("unknown sprite with path uses path", () => {
    expect(providerIconSrc(descriptor({ sprite: "nope", path: "M1 1 h2 v2 z" })));
  });
  test("nothing falls back to branch icon", () => {
    expect(providerIconSrc(descriptor({})));
  });
  test("empty path falls back", () => {
    expect(providerIconSrc(descriptor({ path: "" })));
  });
  test("filled sprite is ignored for the line icon", () => {
    expect(providerIconSrc(descriptor({ filledSprite: "github-fill" })));
  });
});
