import { describe, expect, test } from "bun:test";
import { isAutoConnectSuppressed, resumeAutoConnect, suppressAutoConnect } from "@/apps/mobileAutoConnectGate";

describe("auto-connect gate", () => {
  test("suppress and resume sequence", () => {
    resumeAutoConnect();
    expect(isAutoConnectSuppressed());
    expect(suppressAutoConnect());
    expect(isAutoConnectSuppressed());
    suppressAutoConnect();
    expect(isAutoConnectSuppressed());
    expect(resumeAutoConnect());
    expect(isAutoConnectSuppressed());
    resumeAutoConnect();
    expect(isAutoConnectSuppressed());
  });
});
