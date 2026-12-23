import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { providerPageActionsStates, providerPaths } from "../../src/ui/provider-page-actions.states";
import interactions from "../../units/provider-page-actions/interactions.json";
import reactDark from "../../units/provider-page-actions/react.dark.layout.json";
import reactLight from "../../units/provider-page-actions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "provider-page-actions";
const id = (part: string) => `id:${unit}-${part}`;
const calls = (app: App, name: string) => probeCount(app, `${unit}-${name}`);

async function play(app: App, name: string) {
  const interaction = interactions.find((item) => item.id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown provider action scenario: ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

async function confirmRemoval(app: App, state: string) {
  await app.press(id(`${state}-remove`));
  await app.waitFor(id(`${state}-confirm-popup`));
  await app.press(id(`${state}-confirm-action`));
}

describe("ProviderPageActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      expectHeightsAndFills(app, react);
      await play(app, "edit-hover");
      const button = react.nodes.find((node: { testID: string }) => node.testID === `${unit}-base-edit`);
      expectReactBox({ id: `${unit}-base-edit`, hover: app.viewStyle(id("base-edit"))?.backgroundColor ?? null }, {
        id: `${unit}-base-edit`, hover: button?.states?.hover?.background ?? null,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only shows available actions, with button roles and labels", async () => {
    const app = await openUnit(unit);
    for (const state of providerPageActionsStates) {
      for (const [part, name, available] of [
        ["edit", "Edit", state.edit],
        ["disable", "Disable", state.disable],
        ["remove", "Remove", state.props.removableFrom !== null],
      ] as const) {
        const selector = `id:${state.id}-${part}`;
        if (!available) {
          expect(app.shows(selector)).toBe(false);
        } else {
          expect(app.accessibility(selector)).toMatchObject({ role: "button", name, disabled: part === "disable" && Boolean(state.locked) });
        }
      }
    }
  });

  test("Edit and Disable each call their handler once", async () => {
    const app = await openUnit(unit);
    await play(app, "edit-press");
    await play(app, "disable-press");
    expect(calls(app, "base:edit")).toBe(1);
    expect(calls(app, "base:disable")).toBe(1);
  });

  test("Tab and Return activate Edit once", async () => {
    const app = await openUnit(unit);
    await play(app, "edit-keyboard");
    expect(calls(app, "base:edit")).toBe(1);
    expect(calls(app, "base:disable")).toBe(0);
  });

  test("a locked Disable cannot run", async () => {
    const app = await openUnit(unit);
    await expect(app.press(id("locked-disable"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(app, "locked:disable")).toBe(0);
  });

  test("a checkout only warns about its own file before any removal", async () => {
    const app = await openUnit(unit);
    await play(app, "checkout-confirmation");
    expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Remove Example Provider?" });
    expect(app.accessibility(id("base-confirm-decline"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(id("base-confirm-action"))).toMatchObject({ role: "button", name: "Remove" });
    expect(app.accessibility("role:button[Close]")).toMatchObject({ role: "button", name: "Close" });
    const text = app.texts().join("\n");
    expect(text).toContain(`Its entry is deleted from:\n${providerPaths.project}\n\n`);
    expect(text).not.toContain(providerPaths.custom);
    expect(text).not.toContain(providerPaths.user);
    expect(calls(app, "base:check")).toBe(0);
    expect(calls(app, "base:remove")).toBe(0);
  });

  test("the narrow frame preserves the long name and omits missing files", async () => {
    const app = await openUnit(unit);
    await play(app, "long-confirmation");
    const text = app.texts().join("\n");
    expect(text).toContain("Remove Example Provider for the Northern and Southern Research and Development Teams?");
    expect(text).toContain(`Its entry is deleted from:\n${providerPaths.project}\n\n`);
    expect(text).not.toContain(providerPaths.user);
  });

  for (const method of ["cancel", "escape", "return-cancels", "close"] as const) {
    test(`${method} leaves the provider untouched`, async () => {
      const app = await openUnit(unit);
      if (method === "close") {
        await play(app, "checkout-confirmation");
        await app.press("role:button[Close]");
      } else {
        await play(app, method);
      }
      await app.waitFor(id("base-confirm-popup"), { state: "gone" });
      expect(calls(app, "base:check")).toBe(0);
      expect(calls(app, "base:settled:false")).toBe(0);
      expect(calls(app, "base:settled:true")).toBe(0);
    });
  }

  test("Remove stays disabled while the confirmed write is in flight", async () => {
    const app = await openUnit(unit);
    await play(app, "removing");
    await app.waitUntil(() => calls(app, "busy:remove") === 1);
    expect(app.enabled(id("busy-remove"))).toBe(false);
    await expect(app.press(id("busy-remove"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(app, "busy:check")).toBe(1);
    expect(calls(app, "busy:remove")).toBe(1);
    expect(calls(app, "busy:settled:true")).toBe(0);
  });

  test("checkout removal runs the check and write once, without machine-wide cleanup", async () => {
    const app = await openUnit(unit);
    await confirmRemoval(app, "base");
    await app.waitUntil(() => calls(app, "base:settled:true") === 1);
    expect(calls(app, "base:check")).toBe(1);
    expect(calls(app, "base:remove")).toBe(1);
    expect(calls(app, "base:logo")).toBe(0);
    expect(calls(app, "base:icon")).toBe(0);
    await app.waitFor("text:Example Provider is removed");
  });

  test("switching servers during the check skips the removal write", async () => {
    const app = await openUnit(unit, {}, { switchOnCheck: "true" });
    await confirmRemoval(app, "base");
    await app.waitUntil(() => calls(app, "base:settled:false") === 1);
    expect(calls(app, "base:check")).toBe(1);
    expect(calls(app, "base:remove")).toBe(0);
    expect(app.enabled(id("base-remove"))).toBe(true);
  });

  test("local removal clears credentials and appearance", async () => {
    const app = await openUnit(unit);
    await confirmRemoval(app, "remove-only");
    await app.waitUntil(() => calls(app, "remove-only:settled:true") === 1);
    expect(calls(app, "remove-only:check")).toBe(0);
    expect(calls(app, "remove-only:credentials")).toBe(1);
    expect(calls(app, "remove-only:remove")).toBe(1);
    expect(calls(app, "remove-only:appearance")).toBe(1);
  });

  test("machine settings lists all files and reports partial appearance cleanup", async () => {
    const app = await openUnit(unit);
    await app.press(id("edit-remove-remove"));
    await app.waitFor(id("edit-remove-confirm-popup"));
    expect(app.texts().join("\n")).toContain(Object.values(providerPaths).join("\n"));
    await app.press(id("edit-remove-confirm-action"));
    await app.waitUntil(() => calls(app, "edit-remove:settled:true") === 1);
    expect(calls(app, "edit-remove:logo")).toBe(1);
    expect(calls(app, "edit-remove:icon")).toBe(1);
    await app.waitFor("text:Example Provider is removed: Logo");
  });

  test("a missing provider and a refused check have different results", async () => {
    const missing = await openUnit(unit);
    await confirmRemoval(missing, "disable-remove");
    await missing.waitUntil(() => calls(missing, "disable-remove:settled:false") === 1);
    expect(calls(missing, "disable-remove:remove")).toBe(1);
    await missing.waitFor("text:Example Provider was not found in your OpenCode config files. Its saved keys were deleted.");

    const failure = await openUnit(unit);
    await confirmRemoval(failure, "failure");
    await failure.waitUntil(() => calls(failure, "failure:settled:false") === 1);
    expect(calls(failure, "failure:check")).toBe(1);
    expect(calls(failure, "failure:remove")).toBe(0);
    await failure.waitFor("text:Could not remove Example Provider");
    expect(failure.enabled(id("failure-remove"))).toBe(true);
  });

  test("the translated right-to-left row keeps all three actions", async () => {
    const app = await openUnit(unit);
    await play(app, "arabic");
    expect(app.accessibility(id("rtl-edit"))).toMatchObject({ role: "button", name: "تعديل" });
    const edit = app.layout(id("rtl-edit"));
    const remove = app.layout(id("rtl-remove"));
    expect(edit !== null && remove !== null && edit.x > remove.x).toBe(true);
  });
});
