import { describe, expect, test } from "bun:test";
import { appBootReadyPromise, markAppBootReady } from "@/apps/appBootReady";

describe("markAppBootReady", () => {
  test("resolves the promise once, repeat calls are no-ops", async () => {
    expect(appBootReadyPromise);
    expect(markAppBootReady());
    expect(markAppBootReady());
    expect(await appBootReadyPromise);
  });
});
