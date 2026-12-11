import { describe, expect, test } from "bun:test";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";

describe("RuntimeAPIContext", () => {
  test("is a context with no default runtime", () => {
    expect(RuntimeAPIContext === null);
    expect(Object.keys(RuntimeAPIContext).includes("Provider"));
  });
});
