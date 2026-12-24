import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { quotaCredentialsReadPath, quotaCredentialsStates } from "../../src/ui/quota-credentials.states";
import interactions from "../../units/quota-credentials/interactions.json";
import reactDark from "../../units/quota-credentials/react.dark.layout.json";
import reactLight from "../../units/quota-credentials/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "quota-credentials";
const prefix = (state: string) => `${unit}-${state}`;
const part = (state: string, control: string) => `id:${prefix(state)}-${control}`;
const calls = (app: App, state: string, method: string, route: string) => probeCount(app, `${prefix(state)}:${method}:${quotaCredentialsReadPath}${route}`);

type Bounds = { x: number; y: number; width: number; height: number };

function wrappedHeights(boundsOf: (id: string) => Bounds | undefined) {
  const wrapped = new Map<string, number>();
  const rows = new Map<number, { full: number; single: number }>();
  for (const { id, props } of quotaCredentialsStates) {
    const fields = { "exe-dev": ["usageToken"], cursor: ["accessToken", "refreshToken"], zenmux: ["platformApiKey"] }[props.providerId];
    const blocks = [
      { target: `${id}-title`, line: 20, rest: 0 },
      ...(props.providerId === "cursor" ? [] : [{ target: `${id}-instructions`, line: 18, rest: 0 }]),
      ...(props.providerId === "exe-dev" ? [{ target: `${id}-command`, line: 16, rest: 12 }] : []),
      ...fields.map((field) => ({ target: `${id}-${field}-label`, line: 20, rest: 32 })),
    ];
    let total = 0;
    for (const { target, line, rest } of blocks) {
      const height = boundsOf(target)?.height ?? NaN;
      const lines = Math.round((height - rest) / line);
      expect({ target, height, wholeLines: lines > 0 && Math.abs(height - rest - lines * line) < 1 }).toEqual({ target, height, wholeLines: true });
      wrapped.set(target, (lines - 1) * line);
      total += (lines - 1) * line;
    }
    wrapped.set(id, total);
    wrapped.set(`${id}-frame`, total);
    const frame = boundsOf(`${id}-frame`);
    if (!frame) throw new Error(`${id}-frame has no box`);
    const row = rows.get(Math.round(frame.y)) ?? { full: 0, single: 0 };
    rows.set(Math.round(frame.y), { full: Math.max(row.full, frame.height), single: Math.max(row.single, frame.height - total) });
  }
  wrapped.set(`${unit}-ready`, [...rows.values()].reduce((sum, { full, single }) => sum + full - single, 0));
  return (id: string) => wrapped.get(id) ?? 0;
}

async function play(name: string) {
  const scenario = interactions.find((item) => item.id === prefix(name));
  if (!scenario) throw new Error(`Missing interaction: ${name}`);
  const app = await openUnit(unit, {}, { state: scenario.from, locale: "en" });
  for (const step of scenario.steps) {
    if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
  return app;
}

describe("QuotaCredentials", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws each frame, field and action with React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, width: 1280, height: 1200 });
      await app.waitFor(part("cursor-saved", "delete"));
      for (const { id } of quotaCredentialsStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      const texts = app.texts();
      const wrapped = wrappedHeights((id) => app.layout(`id:${id}`));
      const reactWrapped = wrappedHeights((id) => react.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds);
      for (const node of react.nodes) {
        if (!node.testID?.startsWith(unit)) continue;
        expectReactBox({ id: node.testID, height: (app.layout(`id:${node.testID}`)?.height ?? NaN) - wrapped(node.testID), fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height - reactWrapped(node.testID), fill: node.background,
        });
        if (node.text) expect(texts).toContain(node.text);
      }
    });
  }

  test("on a phone, text and fields take React's touch sizes", async () => {
    const app = await openUnit(unit, { platform: "ios", width: 390, height: 900 }, { state: prefix("cursor"), locale: "en" });
    const height = (target: string) => app.layout(part("cursor", target))?.height;
    expect({ title: height("title"), label: height("accessToken-label"), field: height("accessToken"), save: height("save") }).toEqual({ title: 23, label: 63, field: 36, save: 36 });
  });

  test("names every field and action, including when the status read is unavailable or pending", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    await app.waitFor(part("cursor-saved", "delete"));
    for (const [state, field, name] of [
      ["cursor", "accessToken", "Access token"], ["cursor", "refreshToken", "Refresh token"],
      ["cursor-saved", "accessToken", "Access token"], ["cursor-saved", "refreshToken", "Refresh token"],
      ["loading", "accessToken", "Access token"], ["loading", "refreshToken", "Refresh token"],
      ["exe", "usageToken", "Usage API token"], ["exe-narrow", "usageToken", "Usage API token"],
      ["error", "platformApiKey", "Platform API key"], ["rtl", "platformApiKey", "Platform API key"],
    ]) {
      expect(app.accessibility(part(state, field))).toMatchObject({ role: "textbox", name, disabled: false });
      expect(app.value(part(state, field))).toBe("");
    }
    for (const { id, props, status } of quotaCredentialsStates) {
      const configured = status !== "error" && status !== "loading" && status.configured;
      const button = (partName: string, name: string) => {
        expect(app.accessibility(`id:${id}-${partName}`)).toMatchObject({ role: "button", name, disabled: false });
      };
      button("save", configured ? "Replace" : "Save and validate");
      if (props.providerId === "cursor") button("import", "Connect");
      if (configured) {
        button("validate", "Validate");
        button("delete", "Delete");
      } else {
        expect(app.count(`id:${id}-validate`)).toBe(0);
        expect(app.count(`id:${id}-delete`)).toBe(0);
      }
    }
  });

  test("Tab reaches Save, Enter in a field does not submit, and Enter on Save sends once", async () => {
    const app = await play("saved-by-keyboard");
    await app.waitUntil(() => calls(app, "cursor", "PUT", "cursor") === 1);
    expect(app.value(part("cursor", "accessToken"))).toBe("");
    expect(app.value(part("cursor", "refreshToken"))).toBe("");
    expect(app.accessibility(part("cursor", "save"))?.name).toBe("Replace");
  });

  test("Space starts one validation and disables every action while allowing edits", async () => {
    const app = await play("busy");
    await app.waitUntil(() => calls(app, "cursor-saved", "POST", "cursor/validate") === 1);
    for (const action of ["save", "validate", "import", "delete"]) {
      const target = part("cursor-saved", action);
      expect(app.accessibility(target)?.disabled).toBe(true);
      await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await app.keyboard.press("space");
    await app.type(part("cursor-saved", "accessToken"), "another-draft");
    expect(app.value(part("cursor-saved", "accessToken"))).toBe("another-draft");
    expect(app.value(part("cursor-saved", "refreshToken"))).toBe("draft");
    expect(calls(app, "cursor-saved", "POST", "cursor/validate")).toBe(1);
    expect(calls(app, "cursor-saved", "POST", "cursor/import")).toBe(0);
    expect(calls(app, "cursor-saved", "PUT", "cursor")).toBe(0);
    expect(calls(app, "cursor-saved", "DELETE", "cursor")).toBe(0);
  });

  test("Connect, Validate, Delete and a failed Save each issue one request", async () => {
    const imported = await play("imported");
    await imported.waitUntil(() => calls(imported, "cursor", "POST", "cursor/import") === 1);
    expect(imported.accessibility(part("cursor", "save"))?.name).toBe("Replace");

    const validated = await play("validated");
    await validated.waitUntil(() => calls(validated, "exe", "POST", "exe-dev/validate") === 1);
    await validated.waitFor("text:exe.dev credentials saved.");
    expect(validated.accessibility(part("exe", "save"))?.name).toBe("Replace");

    const deleted = await play("deleted");
    await deleted.waitUntil(() => calls(deleted, "exe", "DELETE", "exe-dev") === 1);
    await deleted.waitUntil(() => !deleted.shows(part("exe", "delete")));
    expect(deleted.accessibility(part("exe", "save"))?.name).toBe("Save and validate");

    const rejected = await play("rejected");
    await rejected.waitUntil(() => calls(rejected, "error", "PUT", "zenmux") === 1);
    await rejected.waitFor("text:Invalid credential");
    expect(rejected.value(part("error", "platformApiKey"))).toBe("invalid-example");
    expect(rejected.enabled(part("error", "save"))).toBe(true);
  });

  test("draws input and action hover fills and only activates a focused action on a key press", async () => {
    const input = await play("input-hover");
    const untouched = await openUnit(unit, {}, { state: prefix("exe"), locale: "en" });
    const field = part("exe", "usageToken");
    expect(input.viewStyle(field)?.backgroundColor).not.toBe(untouched.viewStyle(field)?.backgroundColor);
    const hovered = await play("button-hover");
    const button = part("exe", "save");
    expect(hovered.viewStyle(button)?.backgroundColor).not.toBe(untouched.viewStyle(button)?.backgroundColor);

    const fieldFocused = await play("field-key-focus");
    expect(fieldFocused.value(part("cursor", "accessToken"))).toBe("x");
    expect(fieldFocused.value(part("cursor", "refreshToken"))).toBe("");

    const focused = await play("button-key-focus");
    expect(calls(focused, "cursor", "PUT", "cursor")).toBe(0);
    await focused.keyboard.press("space");
    await focused.waitFor(part("cursor", "validate"));
    expect(calls(focused, "cursor", "PUT", "cursor")).toBe(1);
  });

  test("provider changes clear drafts, ignore obsolete reads and preserve edits made during a save", async () => {
    const app = await openUnit(unit, {}, { race: "true", locale: "en" });
    const requests = () => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((line) => line.startsWith("request:")).map((line) => line.slice("request:".length));
    const answer = async (index: number, body: { configured: boolean; secretMasked?: string }) => {
      await app.waitUntil(() => requests().length > index);
      await app.host.send("quota-credentials:reply", { index, body });
    };
    const access = part("race", "accessToken");
    const refresh = part("race", "refreshToken");
    const usage = part("race", "usageToken");
    await app.type(access, "typed-access");
    await answer(0, { configured: true, secretMasked: "cur•••" });
    await app.waitFor(part("race", "validate"));
    expect([app.value(access), app.value(refresh)]).toEqual(["typed-access", ""]);
    expect(app.count("text:cur•••")).toBeGreaterThan(0);

    await app.press("id:show-exe");
    expect(app.value(usage)).toBe("");
    await app.press("id:show-cursor");
    expect([app.value(access), app.value(refresh)]).toEqual(["", ""]);
    await answer(1, { configured: true, secretMasked: "exe•••" });
    expect(app.count("text:exe•••")).toBe(0);

    await app.type(access, "new-access");
    await app.press(part("race", "save"));
    await app.waitUntil(() => requests().length === 4);
    expect(JSON.parse(requests()[3])).toEqual({
      path: `${quotaCredentialsReadPath}cursor`,
      init: { method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"accessToken":"new-access"}' },
    });
    await app.press("id:show-exe");
    expect(app.enabled(part("race", "save"))).toBe(false);
    await app.press("id:show-cursor");
    await app.type(refresh, "later-refresh");
    await answer(3, { configured: true, secretMasked: "new•••" });
    await app.waitFor(part("race", "validate"));
    await answer(5, { configured: false });
    expect([app.value(access), app.value(refresh)]).toEqual(["", "later-refresh"]);
    expect(app.count("text:new•••")).toBeGreaterThan(0);
    expect(app.enabled(part("race", "save"))).toBe(true);

    await app.press("id:show-exe");
    await answer(6, { configured: false });
    expect(app.count("text:new•••")).toBe(0);
    expect(app.value(usage)).toBe("");
  });
});
