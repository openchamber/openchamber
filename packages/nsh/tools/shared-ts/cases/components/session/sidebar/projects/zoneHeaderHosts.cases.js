import { describe, expect, test } from "bun:test";
import {
  fillStuckZoneHeaders,
  registerZoneHeaderHost,
  ZONE_HEADER_SLOT_ATTRIBUTE
} from "@/components/session/sidebar/projects/zoneHeaderHosts";
const element = (log, name, inside = []) => ({
  name,
  inside,
  contains: (other) => inside.includes(other),
  cloneNode: (deep) => ({ clone: name, deep }),
  replaceChildren: (...children) => log.push(`${name} <- ${JSON.stringify(children)}`)
});
const container = (log, slots) => ({
  querySelectorAll: (selector) => {
    log.push(`query ${selector}`);
    return slots;
  }
});

describe("ZONE_HEADER_SLOT_ATTRIBUTE", () => {
  test("constant", () => {
    expect(ZONE_HEADER_SLOT_ATTRIBUTE);
  });
});

describe("zone header hosts", () => {
  test("fills copies of registered slots", () => {
    const log = [];
    const host = element(log, "host");
    const slotA = element(log, "slotA");
    const slotB = element(log, "slotB");
    const copyA = element(log, "copyA");
    const copyB = element(log, "copyB");
    const unregister = registerZoneHeaderHost(slotA, host);
    fillStuckZoneHeaders(container(log, [slotA, slotB]), container(log, [copyA, copyB]));
    expect(log.splice(0));
    unregister();
    fillStuckZoneHeaders(container(log, [slotA]), container(log, [copyA]));
    expect(log.splice(0));
  });
  test("host still inside its slot is skipped", () => {
    const log = [];
    const host = element(log, "host");
    const slot = element(log, "slot", [host]);
    const copy = element(log, "copy");
    const unregister = registerZoneHeaderHost(slot, host);
    fillStuckZoneHeaders(container(log, [slot]), container(log, [copy]));
    expect(log);
    unregister();
  });
  test("fewer copies than slots", () => {
    const log = [];
    const host = element(log, "host");
    const slot0 = element(log, "slot0");
    const slot1 = element(log, "slot1");
    const unregister0 = registerZoneHeaderHost(slot0, host);
    const unregister1 = registerZoneHeaderHost(slot1, host);
    fillStuckZoneHeaders(container(log, [slot0, slot1]), container(log, [element(log, "copy0")]));
    expect(log);
    unregister0();
    unregister1();
  });
  test("re-registering replaces the host", () => {
    const log = [];
    const slot = element(log, "slot");
    registerZoneHeaderHost(slot, element(log, "old"));
    const unregister = registerZoneHeaderHost(slot, element(log, "new"));
    fillStuckZoneHeaders(container(log, [slot]), container(log, [element(log, "copy")]));
    expect(log);
    unregister();
  });
});
