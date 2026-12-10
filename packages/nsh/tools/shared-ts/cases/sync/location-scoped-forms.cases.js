import { describe, expect, test } from "bun:test";
import { LOCATION_SCOPED_FORM_SESSION_ID } from "@/sync/location-scoped-forms";

describe("LOCATION_SCOPED_FORM_SESSION_ID", () => {
  test("value", () => {
    expect(LOCATION_SCOPED_FORM_SESSION_ID);
  });
});
