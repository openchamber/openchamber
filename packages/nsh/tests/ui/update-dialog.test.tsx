import { expect, open, test } from "nsh/test";

import reactLight from "../../units/update-dialog/react.light.layout.json";
import { probeCount } from "../helpers/open-unit";
import { matchesReactHeight } from "../helpers/react-box";

const openDialog = (scenario?: string) => open("../../harness/Harness.tsx", {
  platform: "macos",
  width: 960,
  height: 600,
  host: { params: { unit: "update-dialog", scenario } },
});

for (const scenario of ["queued", "rejected"]) {
  test(`idle install ${scenario === "queued" ? "closes" : "keeps"} the dialog after the request`, async () => {
    const app = await openDialog(scenario);
    await app.press("id:update-install-idle");
    expect(probeCount(app, "queue")).toBe(1);
    expect(probeCount(app, "open:false")).toBe(scenario === "queued" ? 1 : 0);
  });
}

test("desktop download and restart each call their own action", async () => {
  const available = await openDialog();
  expect(available.accessibility("id:update-modal")?.name).toBe("Update Available");
  await available.press("id:update-download");
  expect(probeCount(available, "download")).toBe(1);
  const downloaded = await openDialog("rejected");
  await downloaded.press("id:update-restart");
  expect(probeCount(downloaded, "restart")).toBe(1);
});

test("the dialog panel is centered and the surrounding backdrop dismisses it", async () => {
  const app = await openDialog();
  const panel = app.layout("id:update-dialog");
  expect(panel).not.toBe(null);
  if (!panel) return;
  expect(Math.abs(panel.x + panel.width / 2 - 480)).toBeLessThan(1);
  expect(Math.abs(panel.y + panel.height / 2 - 300)).toBeLessThan(1);
  await app.press("id:update-backdrop", { position: { x: 5, y: 5 } });
  expect(probeCount(app, "open:false")).toBe(1);
});

test("the dialog and its actions are as tall as React's", async () => {
  const app = await openDialog();
  for (const { testID, bounds } of reactLight.nodes) {
    const height = app.layout(`id:${testID}`)?.height;
    expect({ testID, height, same: matchesReactHeight(height, bounds.height) }).toEqual({ testID, height, same: true });
  }
});

test("a low window keeps the update button inside the dialog", async () => {
  const app = await open("../../harness/Harness.tsx", {
    platform: "macos", width: 800, height: 220, host: { params: { unit: "update-dialog" } },
  });
  const panel = app.layout("id:update-dialog");
  expect(panel?.height).toBeLessThanOrEqual(188);
  await app.press("id:update-download");
  expect(probeCount(app, "download")).toBe(1);
});

test("the queued countdown says one second and can be cancelled", async () => {
  const app = await openDialog("waiting");
  expect(app.texts()).toContain("Installing in 1 second");
  await app.press("id:update-cancel-idle");
  expect(probeCount(app, "cancel-idle")).toBe(1);
  expect(app.layout("id:update-restart")).toBe(null);
});

test("download progress shows and announces the percentage", async () => {
  const app = await openDialog("downloading");
  expect(app.texts()).toContain("30%");
  expect(app.layout("id:update-progress-fill")?.width).toBeGreaterThan(0);
  expect(app.layout("id:update-download")).toBe(null);
});

test("a web update waiting for the server cannot be dismissed with Escape", async () => {
  const app = await openDialog("reconnecting");
  expect(app.texts()).toContain("Waiting for server...");
  await app.keyboard.press("escape");
  expect(probeCount(app, "open:false")).toBe(0);
  expect(app.accessibility("id:update-close")?.disabled).toBe(true);
});

test("web permissions error shows the exact directory and offers the elevated command", async () => {
  const app = await openDialog("permissions");
  expect(app.texts()).toContain("Can't write to /usr/local/lib.");
  await app.press("id:update-copy");
  expect(probeCount(app, "copy:sudo openchamber update")).toBe(1);
  expect(app.accessibility("id:update-copy")?.name).toBe("Copied!");
});

test("an unsupported OpenCode version disables the web update", async () => {
  const app = await openDialog("blocked");
  expect(app.accessibility("id:update-now")?.disabled).toBe(true);
  expect(app.texts()).toContain("OpenChamber 1.9.0 needs OpenCode 2.1.0. This server has 2.0.0. Update OpenCode first.");
});

test("mobile opens the supplied download URL instead of invoking a local download", async () => {
  const app = await openDialog("mobile");
  await app.press("id:update-mobile");
  expect(probeCount(app, "open:https://openchamber.dev/download")).toBe(1);
  expect(probeCount(app, "download")).toBe(0);
});

test("stable release notes expand the remaining bullets and groups independently", async () => {
  const app = await openDialog("notes");
  expect(app.texts()).toContain("The December release");
  await app.press("text:Show 1 more");
  expect(app.texts()).toContain("Show less");
  await app.press("text:Show all");
  expect(app.texts()).not.toContain("Show all");
});

test("same-night Canary builds show their build numbers and link to the Canary release", async () => {
  const app = await openDialog("canary");
  expect(app.texts()).toContain("1.9.0 · Dec 8 #1");
  expect(app.texts()).toContain("1.9.0 · Dec 8 #2");
  await app.press("id:update-github");
  expect(probeCount(app, "open:https://github.com/openchamber/openchamber/releases/tag/canary")).toBe(1);
});
