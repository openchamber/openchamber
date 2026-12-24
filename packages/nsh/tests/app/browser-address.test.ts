import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { DevTunnelUnavailableError } from "@/lib/browser/devTunnel";

import { resolveBrowserAddress } from "../../src/app/browser/browser-data";

const LOCAL = "http://localhost:5173/";
const SPACE = "/spaces/0123456789ab";
const resolver = (resolved: string, remote: boolean) => ({
  resolve: async () => resolved,
  reachesOnlyRemotely: () => remote,
});

describe("the browser panel's address resolution for a remote runtime or a space", () => {
  test("a local address the shared resolver leaves unchanged for a remote target is refused, not loaded from this computer", async () => {
    await expect(resolveBrowserAddress(LOCAL, "/repo/site", resolver(LOCAL, true))).rejects.toThrow(DevTunnelUnavailableError);
  });

  test("a local address a tunnel rewrote loads through the tunnel", async () => {
    await expect(resolveBrowserAddress(LOCAL, "/repo/site", resolver("http://127.0.0.1:61234/", true))).resolves.toBe("http://127.0.0.1:61234/");
  });

  test("a local address for this computer's own runtime loads as typed", async () => {
    await expect(resolveBrowserAddress(LOCAL, "/repo/site", resolver(LOCAL, false))).resolves.toBe(LOCAL);
  });

  test("with the shared modules, a space's local address is refused without a tunnel", async () => {
    await expect(resolveBrowserAddress(LOCAL, SPACE)).rejects.toThrow(DevTunnelUnavailableError);
  });

  test("with the shared modules, a public address loads as typed", async () => {
    await expect(resolveBrowserAddress("https://example.invalid/docs", SPACE)).resolves.toBe("https://example.invalid/docs");
  });
});
