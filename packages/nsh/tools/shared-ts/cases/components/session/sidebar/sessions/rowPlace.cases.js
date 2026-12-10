import { describe, expect, test } from "bun:test";
import { rowPlaceIcon, rowPlaceMark } from "@/components/session/sidebar/sessions/rowPlace";
const labels = { space: "Isolated space", machine: "Другий ПК" };

describe("rowPlaceIcon", () => {
  test("space", () => {
    expect(rowPlaceIcon("space"));
  });
  test("machine", () => {
    expect(rowPlaceIcon("machine"));
  });
});

describe("rowPlaceMark", () => {
  test("space", () => {
    expect(rowPlaceMark("space", labels));
  });
  test("machine", () => {
    expect(rowPlaceMark("machine", labels));
  });
  test("null", () => {
    expect(rowPlaceMark(null, labels));
  });
  test("undefined", () => {
    expect(rowPlaceMark(undefined, labels));
  });
});
