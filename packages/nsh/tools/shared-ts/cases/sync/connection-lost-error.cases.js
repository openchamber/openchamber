import { describe, expect, test } from "bun:test";
import { ConnectionLostError } from "@/sync/connection-lost-error";
const fields = (error) => ({
  name: error.name,
  message: error.message,
  reason: error.reason,
  everConnected: error.everConnected,
  isError: error instanceof Error
});

describe("ConnectionLostError", () => {
  test("reason given", () => {
    expect(fields(new ConnectionLostError({ reason: "socket closed", everConnected: true })));
  });
  test("reason given, never connected", () => {
    expect(fields(new ConnectionLostError({ reason: "timeout", everConnected: false })));
  });
  test("no reason, was connected", () => {
    expect(fields(new ConnectionLostError({ reason: null, everConnected: true })));
  });
  test("no reason, never connected", () => {
    expect(fields(new ConnectionLostError({ reason: null, everConnected: false })));
  });
  test("empty reason", () => {
    expect(fields(new ConnectionLostError({ reason: "", everConnected: false })));
  });
  test("unicode reason", () => {
    expect(fields(new ConnectionLostError({ reason: "мережа \uD83D\uDCE1", everConnected: true })));
  });
  test("as error value", () => {
    expect(new ConnectionLostError({ reason: null, everConnected: true }));
  });
});
