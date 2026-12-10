import { describe, expect, test } from "bun:test";
import { isLocationNotFoundError } from "@/lib/opencode/location-errors";
const tagged = (tag) => Object.assign(new Error("x"), { tag });

describe("isLocationNotFoundError", () => {
  test("undefined", () => {
    expect(isLocationNotFoundError(undefined));
  });
  test("plain error", () => {
    expect(isLocationNotFoundError(new Error("LocationNotFoundError")));
  });
  test("matching tag", () => {
    expect(isLocationNotFoundError(tagged("LocationNotFoundError")));
  });
  test("other tags", () => {
    expect(["NotFoundError", "locationnotfounderror", "", null, undefined].map((tag) => isLocationNotFoundError(tagged(tag))));
  });
  test("error named like the tag", () => {
    const error = new Error("x");
    error.name = "LocationNotFoundError";
    expect(isLocationNotFoundError(error));
  });
  test("plain object with tag", () => {
    expect(isLocationNotFoundError({ tag: "LocationNotFoundError" }));
  });
});
