import { describe, expect, test } from "bun:test";
import { errorToastKey, updateErrorToastKey } from "@/components/sections/extensions/extensionToasts";
const INSTALL_CODES = [
  "invalid-path",
  "invalid-url",
  "not-found",
  "invalid-manifest",
  "reserved-id",
  "id-taken",
  "already-installed",
  "missing-build",
  "invalid-opencode-plugin",
  "host-too-old",
  "clone-failed",
  "clone-auth-failed",
  "extract-failed",
  "too-large",
  "enterprise-mode",
  "invalid-folders",
  "unreadable",
  "failed",
  ""
];
const UPDATE_CODES = [
  "not-git",
  "enterprise-mode",
  "clone-failed",
  "clone-auth-failed",
  "invalid-manifest",
  "missing-build",
  "invalid-opencode-plugin",
  "swap-failed",
  "not-found",
  "failed",
  ""
];

describe("errorToastKey", () => {
  for (const code of INSTALL_CODES) {
    test(`code ${code || "(empty)"}`, () => {
      expect(errorToastKey(code));
    });
  }
});

describe("updateErrorToastKey", () => {
  for (const code of UPDATE_CODES) {
    test(`code ${code || "(empty)"}`, () => {
      expect(updateErrorToastKey(code));
    });
  }
});
