import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  DISMISSED_KEY, OPEN_CODE_UPDATE_UNIT, SERVER_ERROR, VERSION, openCodeUpdateToastStates,
  selectUpdateToastState,
} from "../../src/ui/open-code-update-toast.states";
import interactions from "../../units/open-code-update-toast/interactions.json";
import reactDark from "../../units/open-code-update-toast/react.dark.layout.json";
import reactLight from "../../units/open-code-update-toast/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = openCodeUpdateToastStates[0];
const OFFER = `${BASE.id}-offer`;
const UPGRADE_CALL = "upgrade:The OpenCode upgrade failed.";
const RELOAD_CALL = "reload:Restarting OpenCode...:all";
const CHECK_STATUS = "check-status";

type Node = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string;
};

function openState(id = BASE.id, params: Record<string, string> = {}, colorScheme: "light" | "dark" = "light") {
  return openUnit(OPEN_CODE_UPDATE_UNIT, { clock: {}, colorScheme }, { state: id, ...params });
}

function button(app: App, id: string, name: string) {
  const accessibility = app.accessibility(`id:${id}`);
  expect(accessibility?.role).toBe("button");
  expect(accessibility?.name).toBe(name);
  expect(app.enabled(`id:${id}`)).toBe(true);
}

describe("OpenCodeUpdateToast", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the reference height, fill and text, ${scheme}`, async () => {
      const app = await openState(BASE.id, {}, scheme);
      await app.waitFor(`id:${OFFER}-action`);
      await app.clock?.runFor(500);
      const nodes: Node[] = react.nodes;
      for (const id of [OFFER, `${OFFER}-title`, `${OFFER}-description`, `${OFFER}-action`]) {
        const expected = nodes.find(({ testID }) => testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      for (const { text } of nodes) if (text) expect(app.texts()).toContain(text);
    });
  }

  for (const state of openCodeUpdateToastStates) {
    test(`${state.id} shows the applicable controls`, async () => {
      const app = await openState(state.id);
      const id = `${state.id}-${state.visible ?? "offer"}`;
      if (!state.visible) {
        await app.clock?.runFor(6_000);
        expect(app.count(`id:${id}`)).toBe(0);
        await expect(app.press(`id:${id}-action`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
        expect(probeCount(app, UPGRADE_CALL)).toBe(0);
        return;
      }
      await app.waitFor(`id:${id}`);
      await app.clock?.runFor(500);
      if (state.locale === "en") button(app, `${id}-close`, "Close");
      else {
        expect(app.accessibility(`id:${id}-close`)?.role).toBe("button");
        expect(app.accessibility(`id:${id}-close`)?.name).not.toBe("Close");
        expect(app.texts().join(" ")).toContain("2.3.0-preview.2026-12-10-extended-support");
      }
      const actionLabel = state.visible === "offer"
        ? state.status.upgrade?.supported ? "Update" : undefined
        : state.outcome === "error" || state.outcome === "fallback-error" ? "Copy"
          : state.outcome === "pending" ? undefined : "Reload OpenCode";
      if (actionLabel) button(app, `${id}-action`, actionLabel);
      else expect(app.count(`id:${id}-action`)).toBe(0);
      if (state.visible === "progress") {
        const description = {
          pending: "Keep OpenChamber open.",
          version: `Version ${VERSION} installed.`,
          "no-version": "Update installed.",
          error: SERVER_ERROR,
          "fallback-error": "The OpenCode upgrade failed.",
        }[state.outcome];
        expect(app.texts()).toContain(description);
      }
    });
  }

  test("retries an unknown latest version after 10 seconds and announces the new version once", async () => {
    const app = await openState(BASE.id, { initialCheck: "true", statusCase: "retry" });
    await app.clock?.runFor(4_999);
    expect(probeCount(app, CHECK_STATUS)).toBe(0);
    await app.clock?.runFor(1);
    expect(probeCount(app, CHECK_STATUS)).toBe(1);
    expect(app.count(`id:${OFFER}`)).toBe(0);
    await app.clock?.runFor(9_999);
    expect(probeCount(app, CHECK_STATUS)).toBe(1);
    await app.clock?.runFor(1);
    await app.waitFor(`id:${OFFER}`);
    expect(probeCount(app, CHECK_STATUS)).toBe(2);
    expect(app.count(`id:${OFFER}`)).toBe(1);
    expect(app.texts()).toContain(`Version ${VERSION} available.`);
    await app.clock?.runFor(120_000);
    expect(probeCount(app, CHECK_STATUS)).toBe(2);
    expect(app.count(`id:${OFFER}`)).toBe(1);
  });

  for (const statusCase of ["up-to-date", "unmanaged", "bridge-error"]) {
    test(`a ${statusCase} answer settles the check without retry or announcement`, async () => {
      const app = await openState(BASE.id, { initialCheck: "true", statusCase });
      await app.clock?.runFor(5_000);
      expect(probeCount(app, CHECK_STATUS)).toBe(1);
      expect(app.count(`id:${OFFER}`)).toBe(0);
      await app.clock?.runFor(120_000);
      expect(probeCount(app, CHECK_STATUS)).toBe(1);
      expect(app.count(`id:${OFFER}`)).toBe(0);
    });
  }

  test("remembers a user dismissal when the server changes during the close animation", async () => {
    const app = await openState();
    await app.waitFor(`id:${OFFER}-close`);
    await app.clock?.runFor(500);
    await app.press(`id:${OFFER}-close`);
    await app.host.send("update-toast.switch-runtime");
    await app.clock?.runFor(1_000);
    expect(probeCount(app, CHECK_STATUS)).toBe(2);
    expect(app.storage()[DISMISSED_KEY]).toBe(VERSION);
    expect(app.count(`id:${OFFER}`)).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const state = selectUpdateToastState(from);
      const initial = `${from}-${state.visible}`;
      const app = await openState(from);
      await app.waitFor(`id:${initial}`);
      await app.clock?.runFor(500);
      const initialFill = app.viewStyle(`id:${initial}-action`)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("focus" in step && step.focus) {
          expect(app.enabled(`id:${step.focus}`)).toBe(true);
          await app.keyboard.press("tab");
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      if (steps.some((step) => "hover" in step)) {
        expect(app.viewStyle(`id:${initial}-action`)?.backgroundColor).not.toBe(initialFill);
        expect(probeCount(app, UPGRADE_CALL)).toBe(0);
        return;
      }
      await app.clock?.runFor(1_000);
      expect(app.count(`id:${initial}`)).toBe(0);
      if (id.includes("-update-press") || id.includes("-update-enter")) {
        expect(probeCount(app, UPGRADE_CALL)).toBe(1);
        expect(app.storage()[DISMISSED_KEY]).toBeUndefined();
        button(app, `${from}-progress-action`, "Reload OpenCode");
      } else if (id.includes("-reload-")) {
        expect(probeCount(app, RELOAD_CALL)).toBe(1);
      } else if (id.includes("-copy-error")) {
        expect(app.clipboard()).toBe(SERVER_ERROR);
      } else if (state.visible === "offer") {
        expect(app.storage()[DISMISSED_KEY]).toBe(VERSION);
        expect(probeCount(app, UPGRADE_CALL)).toBe(0);
      }
    });
  }
});
