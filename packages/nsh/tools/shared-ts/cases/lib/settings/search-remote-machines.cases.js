import { describe, expect, test } from "bun:test";
import { REMOTE_MACHINE_SEARCH_ITEMS } from "@/lib/settings/search-remote-machines";
const base = {
  isVSCode: false,
  isWeb: true,
  isDesktop: false,
  isMobile: false,
  routingAvailable: true,
  enterpriseMode: false,
  jevBlockedByEnterprise: false,
  accountsAvailable: true
};
const contexts = [
  ["web", base],
  ["vscode", { ...base, isVSCode: true, isWeb: false }],
  ["mobile", { ...base, isMobile: true }],
  ["desktop enterprise", { ...base, isWeb: false, isDesktop: true, enterpriseMode: true, outboundProxySupported: true }],
  ["no routing, no accounts", { ...base, routingAvailable: false, accountsAvailable: false }],
  ["proxy supported", { ...base, outboundProxySupported: true }],
  ["policy unknown", { ...base, policyKnown: false }],
  ["no remote machines", { ...base, policyKnown: true, remoteMachines: false }],
  ["devices blocked", { ...base, remoteMachines: true, devicesBlocked: true }]
];
const availability = (items) => contexts.map(([name, ctx]) => [name, items.map((item) => [item.id, item.isAvailable ? item.isAvailable(ctx) : "always"])]);

describe("REMOTE_MACHINE_SEARCH_ITEMS", () => {
  test("items", () => {
    expect(REMOTE_MACHINE_SEARCH_ITEMS);
  });
  test("availability by runtime", () => {
    expect(availability(REMOTE_MACHINE_SEARCH_ITEMS));
  });
});
