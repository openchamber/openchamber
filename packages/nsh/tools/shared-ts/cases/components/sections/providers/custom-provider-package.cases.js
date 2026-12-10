import { describe, expect, test } from "bun:test";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  keptLivePackage,
  keptStoredPackage,
  knownProtocolOf,
  NATIVE_CUSTOM_PROVIDER_PACKAGES,
  packageForSave,
  protocolFromPackage
} from "@/components/sections/providers/custom-provider-package";
const PACKAGES = [
  undefined,
  "",
  "@opencode/ai/providers/openai-compatible",
  "@opencode/ai/providers/openai-compatible/responses",
  "@opencode/ai/providers/openai-compatible-responses",
  "@opencode/ai/providers/openai",
  "@opencode/ai/providers/openai/chat",
  "@opencode/ai/providers/openai/responses",
  "@opencode/ai/providers/anthropic",
  "@opencode/ai/providers/anthropic-compatible",
  "aisdk:@ai-sdk/openai-compatible",
  "@ai-sdk/openai-compatible",
  "aisdk:@ai-sdk/openai",
  "@ai-sdk/openai",
  "aisdk:@ai-sdk/anthropic",
  "@ai-sdk/anthropic",
  "aisdk:@opencode/something",
  "@ai-sdk/google",
  "my-custom-package",
  "toString",
  "constructor"
];

describe("constants", () => {
  test("CUSTOM_PROVIDER_PROTOCOLS", () => {
    expect(CUSTOM_PROVIDER_PROTOCOLS);
  });
  test("NATIVE_CUSTOM_PROVIDER_PACKAGES", () => {
    expect(NATIVE_CUSTOM_PROVIDER_PACKAGES);
  });
});

describe("knownProtocolOf", () => {
  test("every package", () => {
    expect(PACKAGES.map((pkg) => [pkg, knownProtocolOf(pkg)]));
  });
});

describe("protocolFromPackage", () => {
  test("every package", () => {
    expect(PACKAGES.map((pkg) => [pkg, protocolFromPackage(pkg)]));
  });
});

describe("keptStoredPackage", () => {
  test("every package", () => {
    expect(PACKAGES.map((pkg) => [pkg, keptStoredPackage(pkg)]));
  });
});

describe("keptLivePackage", () => {
  test("every package", () => {
    expect(PACKAGES.map((pkg) => [pkg, keptLivePackage(pkg)]));
  });
});

describe("packageForSave", () => {
  for (const protocol of ["openai-chat", "openai-responses", "anthropic-messages"]) {
    test(`protocol ${protocol}`, () => {
      expect(PACKAGES.map((pkg) => [pkg, packageForSave(pkg, protocol)]));
    });
  }
});
