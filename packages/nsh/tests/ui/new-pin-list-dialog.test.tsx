import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { SIDEBAR_SECTION_NAME_MAX } from "@/lib/sidebarSections";

import { PROBE_KEY } from "../../harness/probe";
import { newPinListDialogState, newPinListDialogStates } from "../../src/ui/new-pin-list-dialog.states";
import interactions from "../../units/new-pin-list-dialog/interactions.json";
import reactDark from "../../units/new-pin-list-dialog/react.dark.layout.json";
import reactLight from "../../units/new-pin-list-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "new-pin-list-dialog";
const empty = `${unit}-empty`;

function openState(id: string = empty, colorScheme: "light" | "dark" = "light") {
  const { width, height } = newPinListDialogState(id);
  return openUnit(unit, { width, height, colorScheme }, { state: id });
}

async function play(app: App, interaction: string) {
  const scenario = interactions.find(({ id }) => id === `${unit}-${interaction}`);
  if (!scenario) throw new Error(`Missing interaction: ${interaction}`);
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if (step.type) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

function expectCalls(app: App, expected: string[]) {
  const calls = app.storage()[PROBE_KEY]?.split("\n") ?? [];
  expect(calls).toEqual(expected);
  for (const call of expected) expect(probeCount(app, call)).toBe(1);
}

describe("NewPinListDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`popup and controls have React's height and fill, ${scheme}`, async () => {
      const app = await openState(empty, scheme);
      const ids = [empty, ...["header", "form", "name", "footer", "cancel", "create"].map((part) => `${empty}-${part}`)];
      for (const id of ids) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        if (!node) throw new Error(`Missing React measurement for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, height: node.bounds.height, fill: node.background });
      }
      const texts = app.texts();
      for (const node of react.nodes) {
        if (node.text && node.testID !== empty) expect(texts).toContain(node.text);
      }
      expect(app.viewStyle(`id:${empty}-create`)?.opacity).toBe(0.5);
    });

    test(`hover changes the fill on active controls, ${scheme}`, async () => {
      const app = await openState(empty, scheme);
      const cancel = `id:${empty}-cancel`;
      const base = app.viewStyle(cancel)?.backgroundColor;
      await play(app, "cancel-hover");
      expect(app.viewStyle(cancel)?.backgroundColor).not.toBe(base);
      await play(app, "create-hover");
      const create = `id:${empty}-create`;
      const hover = app.viewStyle(create)?.backgroundColor;
      await app.hover(cancel);
      expect(hover).not.toBe(app.viewStyle(create)?.backgroundColor);
      expectCalls(app, []);
    });
  }

  for (const state of newPinListDialogStates) {
    test(`${state.id} shows the requested dialog state`, async () => {
      const app = await openState(state.id);
      if (state.closed) {
        expect(app.count(`id:${state.id}`)).toBe(0);
        expect(app.accessibility(`id:${state.id}-open`)).toMatchObject({ role: "button", name: "New list…" });
        await play(app, "opened");
        expect(app.value("label:Name")).toBe("");
        expectCalls(app, ["open"]);
        return;
      }
      await app.waitFor(`id:${state.id}`);
      expect(app.enabled(`id:${state.id}-create`)).toBe(false);
      const popup = app.layout(`id:${state.id}`);
      if (state.sheet) {
        expect({ x: popup?.x, width: popup?.width, bottom: (popup?.y ?? 0) + (popup?.height ?? 0) })
          .toEqual({ x: 0, width: state.width, bottom: state.height });
      } else {
        expect(popup?.width).toBe(Math.min(384, state.width - 32));
      }
      if (state.locale === "ar") {
        expect(app.accessibility("role:dialog")?.name).toBe("قائمة تثبيت جديدة");
        const create = app.layout(`id:${state.id}-create`);
        const cancel = app.layout(`id:${state.id}-cancel`);
        expect((create?.x ?? 0) < (cancel?.x ?? 0)).toBe(true);
        await play(app, "long-name");
        const typed = "مشاريع الإصدار والمراجعات والتوثيق للفرق المشتركة والمتابعة الأسبوعية";
        expect(app.value(`id:${state.id}-name`)).toBe(typed.slice(0, SIDEBAR_SECTION_NAME_MAX));
        expect(app.enabled(`id:${state.id}-create`)).toBe(true);
      }
    });
  }

  test("the dialog and all its controls have accessible names; typing starts in Name", async () => {
    const app = await openState();
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "New pin list",
      description: "The list gets its own section in the sidebar, under Pinned.",
    });
    expect(app.accessibility(`id:${empty}-title`)?.role).toBe("header");
    expect(app.accessibility("label:Name")).toMatchObject({ name: "Name", disabled: false });
    expect(app.accessibility(`id:${empty}-cancel`)).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(app.accessibility(`id:${empty}-create`)).toMatchObject({ role: "button", name: "Create and pin", disabled: true });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close", disabled: false });
    await app.keyboard.press("x");
    expect(app.value("label:Name")).toBe("x");
    expect(app.enabled(`id:${empty}-create`)).toBe(true);
  });

  test("Tab moves from Name to Cancel when Create and pin is disabled", async () => {
    const app = await openState();
    await play(app, "cancel-focus");
    await app.keyboard.press("return");
    await app.waitFor(`id:${empty}`, { state: "gone" });
    expectCalls(app, ["close"]);
  });

  test("empty and whitespace-only names cannot create a list", async () => {
    const app = await openState();
    await expect(app.press(`id:${empty}-create`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await play(app, "whitespace");
    expect(app.value("label:Name")).toBe("   ");
    expect(app.enabled(`id:${empty}-create`)).toBe(false);
    expect(app.shows(`id:${empty}`)).toBe(true);
    expectCalls(app, []);
  });

  for (const [interaction, name] of [["created", "Release"], ["enter", "Follow-up"], ["keyboard-create", "Docs"]]) {
    test(`${interaction} creates once with a trimmed name, closes, and pins the returned ID`, async () => {
      const app = await openState();
      await play(app, interaction);
      await app.waitFor(`id:${empty}`, { state: "gone" });
      expectCalls(app, [`create:${name}`, "close", "pin:created-list"]);
    });
  }

  for (const interaction of ["cancelled", "escape", "keyboard-close"]) {
    test(`${interaction} closes once without creating or pinning`, async () => {
      const app = await openState();
      await play(app, interaction);
      await app.waitFor(`id:${empty}`, { state: "gone" });
      expectCalls(app, ["close"]);
    });
  }

  test("backdrop and close button dismiss without creating or pinning", async () => {
    const backdrop = await openState();
    await backdrop.press(`id:${empty}-backdrop`, { position: { x: 8, y: 8 } });
    await backdrop.waitFor(`id:${empty}`, { state: "gone" });
    expectCalls(backdrop, ["close"]);

    const close = await openState();
    await close.press("label:Close");
    await close.waitFor(`id:${empty}`, { state: "gone" });
    expectCalls(close, ["close"]);
  });

  test("a new request clears the draft", async () => {
    const app = await openState();
    await play(app, "reopened");
    expect(app.value("label:Name")).toBe("");
    expect(app.enabled(`id:${empty}-create`)).toBe(false);
    await app.keyboard.press("r");
    expect(app.value("label:Name")).toBe("r");
    expectCalls(app, ["close", "open"]);
  });

  test("a refused create still closes the dialog and never pins", async () => {
    const id = `${unit}-at-capacity`;
    const app = await openState(id);
    await play(app, "refused");
    await app.waitFor(`id:${id}`, { state: "gone" });
    expectCalls(app, ["create:Release", "close"]);
  });
});
