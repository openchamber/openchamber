import { describe, expect, test } from "bun:test";
import * as m from "@/lib/pairingHeaders";

const parse = (value) => {
  const result = m.pairingHeadersSchema.safeParse(value);
  return result.success ? { ok: true, data: result.data ?? null } : { ok: false };
};

describe("lib/pairingHeaders", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("headers a link may carry", () => {
    expect([
      parse(undefined),
      parse({}),
      parse({ "X-Api-Key": "secret" }),
      parse({ "X-Api-Key": "  padded  " }),
      parse({ "CF-Access-Client-Id": "id", "CF-Access-Client-Secret": "s" }),
    ]);
  });

  test("headers a link may not carry", () => {
    expect([
      parse({ Host: "x" }),
      parse({ authorization: "Bearer x" }),
      parse({ "Sec-Fetch-Mode": "cors" }),
      parse({ "Proxy-Authorization": "x" }),
      parse({ "bad name": "x" }),
      parse({ "X-Empty": "   " }),
      parse({ "X-Line": "a\nb" }),
      parse({ "X-A": "1", "x-a": "2" }),
      parse(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`X-H${i}`, "v"]))),
      parse({ ["X".repeat(129)]: "v" }),
      parse({ "X-Long": "v".repeat(1025) }),
    ]);
  });

  test("the origin a header link may send to", () => {
    expect([
      m.pairingHeaderOrigin([{ type: "tunnel", url: "https://box.example.com/path" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://192.168.1.20:3000" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://localhost:3000" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://box.local:3000" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://100.64.1.2:3000" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://[fd12::1]:3000" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "http://example.com" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "not a url" }]),
      m.pairingHeaderOrigin([{ type: "lan" }]),
      m.pairingHeaderOrigin([{ type: "relay", url: "https://relay.example.com" }]),
      m.pairingHeaderOrigin([{ type: "lan", url: "https://a.example" }, { type: "lan", url: "https://b.example" }]),
    ]);
  });

  test("masked header lines", () => {
    expect([m.maskedPairingHeaderLines([]), m.maskedPairingHeaderLines(["X-Api-Key"]), m.maskedPairingHeaderLines(["X-A", "X-B"])]);
  });
});
