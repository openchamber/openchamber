import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { closeFailure, sessionId, workspace } from "../../src/ui/vs-code-app.states";
import dark from "../../units/vs-code-app/react.dark.layout.json";
import light from "../../units/vs-code-app/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "vs-code-app";

for (const [colorScheme, reference] of [["light", light], ["dark", dark]] as const) {
  test(`the VS Code chat app has React's bounds and background in ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const id of [unit, `${unit}-frame`]) {
      await app.waitFor(`id:${id}`);
      const node = reference.nodes.find((candidate: ReferenceNode) => candidate.testID === id);
      if (!node) throw new Error(`React did not render ${id}`);
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
    }
  });
}

test("the chat app mounts chat listeners and gives sync the current workspace", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`id:${unit}`);
  await app.waitUntil(() => probeCount(app, "mount-chat-listeners") === 1);
  expect(probeCount(app, `sync-directory:${workspace}`)).toBe(1);
  expect(probeCount(app, "global-polling:true")).toBe(1);
  expect(probeCount(app, "openchamber.settingsReady")).toBe(0);
  expect(probeCount(app, "refresh-source-control")).toBe(1);
});

test("the settings app sends ready and skips chat polling and directory sync", async () => {
  const name = `${unit}-settings`;
  const app = await openUnit(name);
  await app.waitFor(`id:${name}`);
  await app.waitUntil(() => probeCount(app, "openchamber.settingsReady") === 1);
  expect(probeCount(app, "mount-settings-shortcuts")).toBe(1);
  expect(probeCount(app, "session-defaults")).toBe(1);
  expect(probeCount(app, "global-polling:false")).toBe(1);
  expect(probeCount(app, "mount-chat-listeners")).toBe(0);
  expect(probeCount(app, "sync-directory:")).toBe(1);
});

test("close and opening a session go back to the extension with the requested ID", async () => {
  const name = `${unit}-settings-narrow`;
  const app = await openUnit(name);
  await app.waitUntil(() => probeCount(app, "openchamber.settingsReady") === 1);
  const open = `id:${name}-open-session`;
  expect(app.accessibility(open)).toMatchObject({ role: "button", name: "Open the session from a toast" });
  await app.press(open);
  await app.waitUntil(() => probeCount(app, `openchamber.internal.openSession:${sessionId}`) === 1);
  await app.press(`id:${name}-close-state`);
  await app.waitUntil(() => probeCount(app, "openchamber.closeSettings") === 1);
  await app.press(`id:${name}-close-state`);
  expect(probeCount(app, "openchamber.closeSettings")).toBe(1);
});

test("a rejected settings command shows the extension error", async () => {
  const app = await openUnit(`${unit}-settings-command-error`);
  await app.waitFor(`text:${closeFailure}`);
  expect(probeCount(app, "openchamber.settingsReady")).toBe(1);
});
