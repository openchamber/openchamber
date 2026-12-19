import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { desktopConnectionRecoveryStates, desktopRecoveryID } from "../../src/ui/desktop-connection-recovery.states";
import interactions from "../../units/desktop-connection-recovery/interactions.json";
import reactDark from "../../units/desktop-connection-recovery/react.dark.layout.json";
import reactLight from "../../units/desktop-connection-recovery/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "desktop-connection-recovery";
const matrixHeight = 2400;
const selector = (state: string, part: string) => `id:${desktopRecoveryID(state)}-${part}`;
const actionID = (id: string, action: string) => `id:${id}-${action}`;
const reference = { light: reactLight, dark: reactDark };

describe("DesktopConnectionRecovery", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's fixed heights and button fills in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, height: matrixHeight });
      for (const { id } of desktopConnectionRecoveryStates) {
        for (const suffix of ["", "-badge", "-address", "-update", "-retry", "-local", "-remote"]) {
          const testID = `${id}${suffix}`;
          const expected = reference[scheme].nodes.find((node: ReferenceNode) => node.testID === testID);
          if (!expected) {
            expect({ testID, count: app.count(`id:${testID}`) }).toEqual({ testID, count: 0 });
            continue;
          }
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: expected.bounds.height });
          if (suffix !== "-address") {
            expect({ testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }).toEqual({ testID, fill: expected.background });
          }
        }
      }
    });
  }

  test("shows React's texts, including failure details and manual recovery", async () => {
    const app = await openUnit(unit, { height: matrixHeight });
    const texts = app.texts();
    for (const node of reference.light.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain("openchamber update");
    expect(app.shows(selector("refused-detail", "failure-detail"))).toBe(true);
    expect(app.shows(selector("refused", "failure-detail"))).toBe(false);
    expect(app.shows(selector("without-update", "failure"))).toBe(false);
  });

  test("shows the right actions and accessible labels for each recovery variant", async () => {
    const app = await openUnit(unit, { height: matrixHeight });
    for (const { id, props, actions } of desktopConnectionRecoveryStates) {
      const local = props.variant === "local-unavailable";
      const updating = props.serverUpdate?.kind === "updating";
      const busy = props.isRetrying === true || updating;
      const retryAllowed = local || props.variant === "remote-unreachable" || props.variant === "remote-incompatible";
      const labels = {
        update: updating ? "Updating the server..." : "Update server",
        retry: props.isRetrying ? "Retrying…" : local ? "Retry Local" : "Retry Connection",
        local: local ? "Set Up Local" : "Use Local",
        remote: "Use Remote",
      };
      for (const action of ["update", "retry", "local", "remote"] as const) {
        const target = actionID(id, action);
        if (actions.includes(action) && (action !== "retry" || retryAllowed)) {
          expect(app.accessibility(target)).toMatchObject({ role: "button", name: labels[action], disabled: busy });
        } else {
          expect(app.shows(target)).toBe(false);
        }
      }
    }
  });

  test("never displays raw host inputs and keeps the localized fallback when no safe value was supplied", async () => {
    const app = await openUnit(unit, { height: matrixHeight });
    const texts = app.texts().join("\n");
    for (const raw of ["fixture-token", "fixture-user", "fixture-password", "fixture-key", "Ignored server"]) {
      expect(texts).not.toContain(raw);
    }
    expect(texts).toContain('Could not connect to "https://recovery.example/connection?token=%5BREDACTED%5D".');
    expect(texts).toContain('The server at "https://wrong-service.example/?api_key=%5BREDACTED%5D"');
    expect(texts).toContain('The OpenChamber server at "Build server"');
    expect(texts).toContain('Could not connect to "the remote server".');
    expect(texts).toContain('The server at "unknown"');

    const bare = await openUnit(unit, {}, { case: desktopRecoveryID("wrong-service"), withoutPresentation: "true" });
    expect(bare.shows(selector("wrong-service", "address"))).toBe(false);
    expect(bare.texts().join("\n")).toContain('The server at "unknown"');
    expect(bare.texts().join("\n")).not.toContain("fixture-");
  });

  test("one press reaches each callback once; neither busy state takes presses", async () => {
    const app = await openUnit(unit, { height: matrixHeight });
    for (const [state, action] of [["compatible-update", "local"], ["compatible-update", "remote"], ["local", "retry"], ["compatible-update", "update"]] as const) {
      await app.press(selector(state, action));
      expect(probeCount(app, `${desktopRecoveryID(state)}:${action}`)).toBe(1);
    }
    for (const state of ["retrying", "updating"]) {
      for (const action of ["update", "retry", "local", "remote"]) {
        const target = selector(state, action);
        expect(app.enabled(target)).toBe(false);
        await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, `${desktopRecoveryID(state)}:${action}`)).toBe(0);
      }
    }
  });

  for (const { id, from, steps } of interactions) {
    test(`plays ${id}`, async () => {
      const app = await openUnit(unit, {}, { case: from });
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("hover" in step && step.hover) await expectHoverFill(app, reference.light, step.hover);
      }

      if (id === desktopRecoveryID("start-update")) {
        expect(probeCount(app, `${from}:update`)).toBe(1);
        expect(app.enabled(actionID(from, "retry"))).toBe(false);
      } else if (id === desktopRecoveryID("keyboard-retry")) {
        expect(probeCount(app, `${from}:retry`)).toBe(1);
        expect(app.accessibility(actionID(from, "retry"))).toMatchObject({ name: "Retrying…", disabled: true });
      } else if (id === desktopRecoveryID("keyboard-local")) {
        expect(probeCount(app, `${from}:local`)).toBe(1);
        expect(probeCount(app, `${from}:retry`)).toBe(0);
      } else if (id === desktopRecoveryID("focus-update")) {
        await app.keyboard.press("enter");
        expect(probeCount(app, `${from}:update`)).toBe(1);
      }
    });
  }

  test("mirrors the actions and translates their accessible names in Arabic", async () => {
    const app = await openUnit(unit, {}, { case: desktopRecoveryID("rtl") });
    const local = selector("rtl", "local");
    const remote = selector("rtl", "remote");
    await app.waitFor(local);
    expect(app.texts()).toContain("خادم غير متوافق");
    expect(app.accessibility(local)).toMatchObject({ role: "button", name: "استخدام المحلي" });
    expect(app.accessibility(remote)).toMatchObject({ role: "button", name: "استخدام البعيد" });
    expect(app.layout(local)?.x ?? 0).toBeGreaterThan(app.layout(remote)?.x ?? 0);
  });
});
