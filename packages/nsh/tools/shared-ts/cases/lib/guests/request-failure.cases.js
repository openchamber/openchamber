import { describe, expect, test } from "bun:test";
import { describeGuestRequestFailure } from "@/lib/guests/request-failure";
const calls = [];
const t = (key, params) => {
  calls.push([key, params]);
  return params ? `${key}(${JSON.stringify(params)})` : `<${key}>`;
};

describe("describeGuestRequestFailure", () => {
  test("network", () => {
    expect(describeGuestRequestFailure({ method: "GET", path: "/api/guests", kind: "network" }, t));
  });
  test("invalid response", () => {
    expect(describeGuestRequestFailure({ method: "POST", path: "/api/guests/upload", kind: "invalid-response", status: 200 }, t));
  });
  test("http status", () => {
    expect(describeGuestRequestFailure({ method: "POST", path: "/api/guests", kind: "http", status: 500 }, t));
    expect(describeGuestRequestFailure({ method: "GET", path: "/api/guests/upload", kind: "http", status: 0 }, t));
    expect(describeGuestRequestFailure({ method: "GET", path: "/api/guests", kind: "http", status: 404 }, t));
  });
  test("translator calls", () => {
    expect(calls);
  });
});
