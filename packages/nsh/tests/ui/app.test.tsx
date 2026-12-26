import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import dark from "../../units/app/react.dark.layout.json";
import light from "../../units/app/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "app";
const target = (part: string) => `id:app-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `app-${part}` });
type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("Application startup", () => {
  for (const [colorScheme, reference] of [["light", light], ["dark", dark]] as const) {
    test(`startup diagnostics match React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const part of ["diagnostics", "diagnostics-title", "diagnostics-description"]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === `app-${part}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(target(part))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id: `app-${part}`, fill: app.viewStyle(target(part))?.backgroundColor ?? null }, {
          id: `app-${part}`, fill: expected?.background,
        });
      }
      const title = t("startup.initRecovery.title");
      expect(app.texts()).toContain(title);
      expect(reference.nodes.some((node: ReferenceRow) => node.text === title)).toBe(true);
    });
  }

  test("desktop splash waits for a valid main outcome while non-desktop starts without it", async () => {
    for (const part of ["desktop-splash", "desktop-malformed"]) {
      const app = await openCase(part);
      expect(app.count(target(`${part}-splash`))).toBe(1);
    }
    for (const part of ["desktop-main", "uninitialized", "vscode", "server-unavailable"]) {
      const app = await openCase(part);
      expect(app.count(target(part))).toBe(1);
      expect(app.count(target(`${part}-splash`))).toBe(0);
      expect(app.count(target(`${part}-retry`))).toBe(0);
    }
    for (const part of ["chooser", "remote-only", "local-unavailable", "remote-unreachable", "remote-wrong-service", "remote-incompatible", "remote-missing"]) {
      const app = await openCase(part);
      expect(app.count(target(part))).toBe(1);
      expect(app.count(target(`${part}-splash`))).toBe(0);
      expect(app.count(target(`${part}-retry`))).toBe(0);
    }
  });

  test("server diagnostics outrank the client error and older servers have their own recovery", async () => {
    const diagnostics = await openCase("diagnostics");
    expect(diagnostics.texts()).toContain("/workspace/bin/opencode");
    expect(diagnostics.texts()).toContain("The service closed before it accepted a connection.");
    expect(diagnostics.texts()).not.toContain("This stale client error is superseded.");
    const client = await openCase("client-error");
    expect(client.texts()).toContain(t("startup.initRecovery.loadAgentsFailed"));
    expect(client.texts()).toContain("The agent catalog did not respond.");
    const older = await openCase("older-server");
    expect(older.texts()).toContain(t("startup.serverOutdated.title"));
    expect(older.texts()).not.toContain(t("startup.initRecovery.title"));
  });

  test("keyboard retry calls the owner once and lets it show the shell while retrying", async () => {
    const app = await openUnit(unit, { clock: {} }, { case: "app-retry" });
    const retry = target("retry-retry");
    expect(app.accessibility(retry)?.role).toBe("button");
    expect(app.accessibility(retry)?.name).toBe(t("startup.initRecovery.retry"));
    expect(app.accessibility(retry)?.disabled).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "app-retry:retry")).toBe(1);
    expect(app.count(retry)).toBe(0);
    await app.clock.runFor(200);
    await app.waitFor(retry);
  });

  test("CLI incompatibility replaces startup and reconnect returns to the same gate when still incompatible", async () => {
    const app = await openCase("compatibility");
    const reconnect = target("compatibility-compatibility-check");
    await app.waitFor(reconnect);
    expect(app.count(target("compatibility"))).toBe(0);
    expect(app.accessibility(reconnect)?.name).toBe(t("opencodeCompatibility.reconnect"));
    await app.press(reconnect);
    expect(probeCount(app, "app-compatibility:compatibility-recheck")).toBe(1);
    expect(probeCount(app, "app-compatibility:reload")).toBe(0);
    expect(app.count(reconnect)).toBe(1);
  });
});
