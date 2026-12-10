import { describe, expect, test } from "bun:test";
import { clearSurfaceViewerId, getSurfaceViewerId, setSurfaceViewerId } from "@/lib/guests/surface-viewers";

describe("surface viewers", () => {
  test("unknown guest", () => {
    expect(getSurfaceViewerId("none"));
  });
  test("set and get", () => {
    setSurfaceViewerId("g1", "v1");
    expect(getSurfaceViewerId("g1"));
    clearSurfaceViewerId("g1", "v1");
  });
  test("replace viewer", () => {
    setSurfaceViewerId("g2", "v1");
    setSurfaceViewerId("g2", "v2");
    expect(getSurfaceViewerId("g2"));
    clearSurfaceViewerId("g2", "v2");
    expect(getSurfaceViewerId("g2"));
  });
  test("clear with a stale viewer keeps the current one", () => {
    setSurfaceViewerId("g3", "new");
    clearSurfaceViewerId("g3", "old");
    expect(getSurfaceViewerId("g3"));
    clearSurfaceViewerId("g3", "new");
    expect(getSurfaceViewerId("g3"));
  });
  test("clear an unknown guest", () => {
    clearSurfaceViewerId("ghost", "v");
    expect(getSurfaceViewerId("ghost"));
  });
  test("guests are separate", () => {
    setSurfaceViewerId("a", "1");
    setSurfaceViewerId("b", "2");
    clearSurfaceViewerId("a", "1");
    expect([getSurfaceViewerId("a"), getSurfaceViewerId("b")]);
    clearSurfaceViewerId("b", "2");
  });
  test("empty and unicode ids", () => {
    setSurfaceViewerId("", "");
    expect(getSurfaceViewerId(""));
    clearSurfaceViewerId("", "");
    expect(getSurfaceViewerId(""));
    setSurfaceViewerId("гість \uD83D\uDE42", "глядач");
    expect(getSurfaceViewerId("гість \uD83D\uDE42"));
  });
});
