import { describe, expect, test } from "bun:test";
import {
  isAmbiguousTransportFailure,
  isDefiniteTransportFailure,
  isUndeliveredTransportFailure,
  markAmbiguousTransportFailure,
  markDefiniteTransportFailure,
  markUndeliveredTransportFailure
} from "@/lib/relay/transport-error";
const flags = (error) => [
  isDefiniteTransportFailure(error),
  isUndeliveredTransportFailure(error),
  isAmbiguousTransportFailure(error)
];

describe("transport failure marks", () => {
  test("unmarked error", () => {
    expect(flags(new Error("plain")));
  });
  test("definite mark returns the same error", () => {
    const error = new Error("definite");
    expect(markDefiniteTransportFailure(error) === error);
    expect(flags(error));
  });
  test("undelivered also marks definite", () => {
    const error = new Error("undelivered");
    expect(markUndeliveredTransportFailure(error) === error);
    expect(flags(error));
  });
  test("ambiguous mark", () => {
    const error = new TypeError("ambiguous");
    expect(markAmbiguousTransportFailure(error) === error);
    expect(flags(error));
    expect(Object.keys(error));
    expect(error);
  });
  test("ambiguous mark twice", () => {
    const error = markAmbiguousTransportFailure(markAmbiguousTransportFailure(new Error("twice")));
    expect(flags(error));
  });
  test("all marks together", () => {
    const error = markAmbiguousTransportFailure(markUndeliveredTransportFailure(new Error("all")));
    expect(flags(error));
  });
});

describe("non-error inputs", () => {
  test("isUndeliveredTransportFailure", () => {
    expect([null, undefined, "x", 1, {}, []].map(isUndeliveredTransportFailure));
  });
  test("isAmbiguousTransportFailure", () => {
    expect([null, undefined, "x", 0, {}, [], () => {
      return;
    }].map(isAmbiguousTransportFailure));
  });
  test("plain object carrying the flag", () => {
    expect([
      isAmbiguousTransportFailure({ __openchamberAmbiguousTransport: true }),
      isAmbiguousTransportFailure({ __openchamberAmbiguousTransport: "true" }),
      isAmbiguousTransportFailure({ __openchamberAmbiguousTransport: 1 })
    ]);
  });
});
