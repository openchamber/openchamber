import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { failureMessage, readError } from "../../src/ui/reference-picker-dialog.states";
import reactDark from "../../units/reference-picker-dialog/react.dark.layout.json";
import reactLight from "../../units/reference-picker-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "reference-picker-dialog";
const row = (id: string, number: 11 | 29) => `id:${id}-list-row-linear:APP-${number}`;

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`desktop dialog and its Attach control match React's layout, ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(row(unit, 11));
    for (const id of [unit, `${unit}-confirm`, `${unit}-cancel`]) {
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
  });
}

test("a closed dialog renders no controls", async () => {
  const alias = `${unit}-closed`;
  const app = await openUnit(alias);
  expect(app.count(`id:${alias}`)).toBe(0);
  expect(app.count(`id:${alias}-confirm`)).toBe(0);
});

test("Enter chooses only the highlighted item in single-select mode", async () => {
  const alias = `${unit}-single`;
  const app = await openUnit(alias);
  await app.waitFor(row(alias, 29));
  expect(app.accessibility(`id:${alias}-confirm`)).toMatchObject({ role: "button", name: "Choose" });
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "confirm:linear:APP-29") === 1 && probeCount(app, "open:false") === 1);
  expect(probeCount(app, "confirm:linear:APP-11")).toBe(0);
});

test("Escape in the search field closes the dialog without confirming", async () => {
  const app = await openUnit(unit);
  await app.waitFor(row(unit, 11));
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("escape");
  await app.waitUntil(() => probeCount(app, "open:false") === 1);
  expect(probeCount(app, "confirm:linear:APP-29")).toBe(0);
});

test("the preview names the tracker and keeps its links at the end of the header", async () => {
  const app = await openUnit(unit);
  const link = `id:${unit}-preview-host-link`;
  await app.waitFor(link);
  expect(app.accessibility(link)?.name).toBe("Linear");
  const preview = app.layout(`id:${unit}-preview`);
  const host = app.layout(link);
  if (!preview || !host) throw new Error("The preview header is not drawn");
  expect(host.x).toBeGreaterThan(preview.x + preview.width / 2);
});

test("Shift+Enter checks references; after partial failure only failed keys are retried", async () => {
  const alias = `${unit}-partial`;
  const app = await openUnit(alias);
  await app.waitFor(row(alias, 11));
  await app.keyboard.press("shift+enter");
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("shift+enter");
  const attach = `id:${alias}-confirm`;
  expect(app.accessibility(attach)).toMatchObject({ role: "button", name: "Attach 2" });
  await app.press(attach);
  await app.waitFor(`id:${alias}-error`);
  expect(app.texts()).toContain(failureMessage);
  expect(probeCount(app, "confirm:linear:APP-11,linear:APP-29")).toBe(1);
  expect(probeCount(app, "open:false")).toBe(0);
  await app.press(attach);
  await app.waitUntil(() => probeCount(app, "confirm:linear:APP-29") === 1 && probeCount(app, "open:false") === 1);
});

test("an in-flight confirmation disables Attach and rejects repeat activation", async () => {
  const alias = `${unit}-confirming`;
  const app = await openUnit(alias);
  await app.waitFor(row(alias, 11));
  const attach = `id:${alias}-confirm`;
  await app.press(attach);
  await app.waitUntil(() => probeCount(app, "confirm:linear:APP-11") === 1);
  expect(app.accessibility(attach)?.disabled).toBe(true);
  await expect(app.press(attach)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
});

test("the mobile list disables Attach until preview opens; Select and Back preserve the selection", async () => {
  const alias = `${unit}-mobile`;
  const app = await openUnit(alias, { width: 390, height: 750 });
  await app.waitFor(row(alias, 11));
  const attach = `id:${alias}-confirm`;
  expect(app.accessibility(attach)).toMatchObject({ role: "button", name: "Attach", disabled: true });
  await app.press(row(alias, 29));
  await app.waitFor(`id:${alias}-back`);
  const select = `id:${alias}-select`;
  expect(app.accessibility(select)).toMatchObject({ role: "button", name: "Select" });
  await app.press(select);
  expect(app.accessibility(select)?.name).toBe("Unselect");
  expect(app.texts()).toContain("Selected: 1");
  await app.press(`id:${alias}-back`);
  await app.waitFor(row(alias, 11));
  expect(app.accessibility(attach)?.disabled).toBe(false);
  await app.press(attach);
  await app.waitUntil(() => probeCount(app, "confirm:linear:APP-29") === 1);
});

test("the repository preview forwards the selected diff flag", async () => {
  const alias = `${unit}-repository`;
  const app = await openUnit(alias);
  const diff = `id:${alias}-preview-include-diff`;
  await app.waitFor(diff);
  expect(app.accessibility(diff)).toMatchObject({ role: "checkbox", name: "Also send the diff", checked: "false" });
  await app.press(diff);
  expect(app.accessibility(diff)?.checked).toBe("true");
  await app.press(`id:${alias}-confirm`);
  await app.waitUntil(() => probeCount(app, "confirm:github:acme/app!42") === 1 && probeCount(app, "diff:42:true") === 1);
});

test("loading, empty and read error are separate, and retry returns results", async () => {
  const loading = await openUnit(`${unit}-loading`);
  await loading.waitFor("text:Loading…");
  const empty = await openUnit(`${unit}-empty`);
  await empty.waitFor("text:No open issues.");
  const alias = `${unit}-error`;
  const failed = await openUnit(alias);
  await failed.waitFor(`id:${alias}-list-retry`);
  expect(failed.texts().some((text) => text.includes(readError))).toBe(true);
  await failed.press(`id:${alias}-list-retry`);
  await failed.waitFor(row(alias, 11));
});

test("Open settings and Cancel dismiss without confirming", async () => {
  const alias = `${unit}-disconnected`;
  const disconnected = await openUnit(alias);
  await disconnected.waitFor("text:Connect Linear to pick issues.");
  expect(disconnected.accessibility(`id:${alias}-list-open-settings`)).toMatchObject({ role: "button", name: "Open settings" });
  await disconnected.press(`id:${alias}-list-open-settings`);
  await disconnected.waitUntil(() => probeCount(disconnected, "open:false") === 1);
  const app = await openUnit(unit);
  await app.waitFor(`id:${unit}-cancel`);
  expect(app.accessibility(`id:${unit}-cancel`)).toMatchObject({ role: "button", name: "Cancel" });
  await app.press(`id:${unit}-cancel`);
  await app.waitUntil(() => probeCount(app, "open:false") === 1);
  expect(probeCount(app, "confirm:linear:APP-11")).toBe(0);
});
