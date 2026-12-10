import { describe, expect, test } from "bun:test";
import * as runtime from "@/hooks/useRuntimeAPIs";

describe("useRuntimeAPIs", () => {
  test("exports", () => {
    expect(Object.keys(runtime).sort());
  });
});
