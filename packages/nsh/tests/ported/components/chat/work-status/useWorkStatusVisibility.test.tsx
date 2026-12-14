import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { CONTEXT_ZONE_DEFAULT_WIDTH } from "@/lib/workspace/zones";

import { WORK_STATUS_REQUIRED_ROW_WIDTH as required } from "../../../../../src/ported/components/chat/work-status/useWorkStatusVisibility";

const both = required + CONTEXT_ZONE_DEFAULT_WIDTH;
const fit = "true:true:true:false";
const room = "true:true:true:true";
const blocked = "false:false:true:false";
const narrow = "false:false:false:false";

function fixture(params: Record<string, string> = {}) {
  return open("./work-status-visibility-app.tsx", { width: 4096, height: 800, host: { params } });
}

async function assertFit(app: App, expected: string) {
  await app.waitFor(`text:${expected}`);
  expect(app.texts()).toContain(expected);
}

const cases: { name: string; params: Record<string, string>; expected: string }[] = [
  { name: "row fits at the threshold", params: { area: String(required) }, expected: fit },
  { name: "row does not fit one point below", params: { area: String(required - 1) }, expected: narrow },
  { name: "chat area wins over the squeezed row", params: { measureArea: "true" }, expected: fit },
  { name: "left zone does not share the right slot", params: { left: "true" }, expected: fit },
  { name: "right pane takes precedence, leaving the column measured", params: { right: "true" }, expected: blocked },
  { name: "both fit at the exact combined width", params: { right: "true", area: String(both) }, expected: room },
  { name: "both miss one point below the combined width", params: { right: "true", area: String(both - 1) }, expected: blocked },
  { name: "closed pane still reports the combined fit", params: { area: String(both) }, expected: room },
  { name: "the file tree uses its own width", params: { right: "true", file: "true", area: String(required + 240) }, expected: room },
  { name: "expanded panel overrides available space", params: { right: "true", expanded: "true", area: String(required * 4) }, expected: blocked },
  { name: "the effective directory selects the right panel", params: { right: "true", otherDirectory: "true" }, expected: fit },
  { name: "open panel without a tab takes no space", params: { right: "true", emptyTab: "true" }, expected: fit },
  { name: "disabled panel keeps reporting fit", params: { disabled: "true" }, expected: "false:true:true:false" },
  { name: "disabled panel cannot fit in a narrow row", params: { disabled: "true", area: String(required - 1) }, expected: narrow },
  { name: "mobile never uses the docked panel", params: { mobile: "true", area: String(both) }, expected: narrow },
  { name: "VS Code uses the room alone", params: { vscode: "true", right: "true" }, expected: fit },
  { name: "VS Code also respects the threshold", params: { vscode: "true", area: String(required - 1) }, expected: narrow },
];

for (const { name, params, expected } of cases) {
  test(name, async () => assertFit(await fixture(params), expected));
}

test("native layout changes cross the visibility threshold without rendering for every layout", async () => {
  const app = await fixture();
  await assertFit(app, fit);
  const renders = Number(app.storage().renders);
  await app.press("id:grow-one");
  await app.press("id:grow-one");
  expect(Number(app.storage().renders)).toBe(renders);
  await app.press("id:shrink");
  await assertFit(app, narrow);
  await app.press("id:grow");
  await assertFit(app, fit);
});

test("a row attached after the initial layout is measured", async () => {
  const app = await fixture({ late: "true" });
  await assertFit(app, narrow);
  await app.press("id:attach");
  await assertFit(app, fit);
});

test("opening and resizing the side panel retargets the width without waiting for row layout", async () => {
  const app = await fixture({ right: "true", panelWidth: "400", area: String(required + 450), measureArea: "true" });
  await assertFit(app, room);
  await app.press("id:resize-panel");
  await assertFit(app, blocked);
  await app.press("id:close-right");
  await assertFit(app, fit);
});

test("sidebar animation uses the settled width before, during, and after motion", async () => {
  const app = await fixture({ right: "true", area: String(both + 100), measureArea: "true" });
  await assertFit(app, room);
  for (const step of ["sidebar-open", "sidebar-half", "sidebar-done"]) {
    await app.press(`id:${step}`);
    await assertFit(app, blocked);
  }
});
