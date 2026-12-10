import { describe, expect, test } from "bun:test";
import { uploadFailureOf } from "@/components/views/files/uploadFailure";
const error = (reason, maxBytes) => ({ reason, maxBytes, message: reason, name: "FilesystemError" });

describe("uploadFailureOf", () => {
  test("no error", () => {
    expect(uploadFailureOf("a.txt", null));
  });
  test("too large with limit", () => {
    expect(uploadFailureOf("big.bin", error("too-large", 10485760)));
  });
  test("too large without limit", () => {
    expect(uploadFailureOf("big.bin", error("too-large")));
  });
  test("permission", () => {
    expect(uploadFailureOf("p.txt", error("os-permission")));
  });
  test("outside workspace", () => {
    expect(uploadFailureOf("o.txt", error("outside-workspace")));
  });
  test("folder missing", () => {
    expect(uploadFailureOf("m.txt", error("not-found")));
  });
  test("other reasons", () => {
    expect(["already-exists", "unknown", ""].map((reason) => uploadFailureOf("x", error(reason))));
  });
  test("Unicode name", () => {
    expect(uploadFailureOf("звіт \uD83D\uDCC4.pdf", null));
  });
});
