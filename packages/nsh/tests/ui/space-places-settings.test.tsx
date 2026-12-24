import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { nextDiskReadDelay } from "@/components/sections/openchamber/spacePlacesDisk";

import { testMachine, unexpected } from "../../src/ui/space-places-settings.states";
import reactDark from "../../units/space-places-settings/react.dark.layout.json";
import reactLight from "../../units/space-places-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "space-places-settings";
const disk = `id:${unit}-docker-disk`;
const machine = `id:${unit}-machine`;

for (const [scheme, fixture] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the completed settings has the React height, fill and text in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(`${disk}-ready`);
    await app.waitFor("text:Spaces here: 1 running, 1 stopped.");
    for (const id of [unit, `${unit}-frame`, `${unit}-machine-check`]) {
      const expected = fixture.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
    expect(app.texts()).toContain("The space image is downloaded.");
    expect(app.texts()).toContain("Docker 29.0 is running in Colima.");
  });
}

test("places loading and failure are separate; retry reads both places and spaces", async () => {
  const pending = await openUnit(`${unit}-reading`);
  await pending.waitFor(`id:${unit}-reading-reading`);
  expect(pending.texts()).toContain("Checking places…");
  const app = await openUnit(`${unit}-read-failed`);
  await app.waitFor(`id:${unit}-read-failed-error`);
  expect(app.texts().some((text) => text.includes(unexpected))).toBe(true);
  const retry = `id:${unit}-read-failed-retry`;
  expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Try again" });
  await app.press(retry);
  await app.waitFor(`id:${unit}-read-failed-docker-disk-ready`);
  expect(probeCount(app, "refresh")).toBe(1);
});

test("an unavailable host keeps its last-seen space names visible", async () => {
  const app = await openUnit(`${unit}-unavailable`);
  await app.waitFor(`id:${unit}-unavailable-docker-ssh-space-000000000005`);
  expect(app.texts()).toContain("Last seen here: 1 space. Can't reach it now.");
  expect(app.texts()).toContain("Last seen here: 2 spaces. Can't reach them now.");
  expect(app.texts()).toContain("Staging");
});

test("a space whose container is gone says so and Delete asks to delete that space", async () => {
  const app = await openUnit(unit);
  const action = `id:${unit}-docker-space-000000000003-status-row-0-action`;
  await app.waitFor(action);
  expect(app.texts()).toContain("The container of this space is gone.");
  expect(app.accessibility(action)).toMatchObject({ role: "button", name: "Delete…" });
  await app.press(action);
  expect(probeCount(app, "delete:000000000003")).toBe(1);
});

test("disk and journey read failures show both reasons", async () => {
  const app = await openUnit(`${unit}-disk-failed`);
  await app.waitFor(`id:${unit}-disk-failed-docker-disk-read-error`);
  await app.waitFor(`id:${unit}-disk-failed-docker-journey-error`);
  expect(app.texts().some((text) => text.includes("The fixture disk could not be read."))).toBe(true);
  expect(app.texts().some((text) => text.includes(unexpected))).toBe(true);
});

test("download starts for the selected place and shows the downloaded image after a poll", async () => {
  const alias = `${unit}-image-missing`;
  const app = await openUnit(alias);
  const button = `id:${alias}-docker-disk-download`;
  await app.waitFor(button);
  expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Download now" });
  await app.press(button);
  await app.waitFor(`id:${alias}-docker-disk-pulling`);
  await app.waitFor(`id:${alias}-docker-disk-ready`, { timeout: 7000 });
  expect(probeCount(app, "pull:docker")).toBe(1);
  expect(probeCount(app, "disk:docker")).toBe(2);
});

test("cleanup requires confirmation; cancellation and Escape do not call the host", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${disk}-cleanup`);
  expect(app.accessibility(`${disk}-cleanup`)).toMatchObject({ role: "button", name: "Free up 1 GB…" });
  await app.press(`${disk}-cleanup`);
  await app.waitFor(`${disk}-confirm-cancel`);
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Clean up disk?" });
  expect(app.texts()).toContain("The image downloads again when you create a space.");
  await app.press(`${disk}-confirm-cancel`);
  await app.waitUntil(() => app.count(`${disk}-confirm-confirm`) === 0);
  await app.press(`${disk}-cleanup`);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(`${disk}-confirm-confirm`) === 0);
  expect(probeCount(app, "clean:docker")).toBe(0);
});

test("confirming cleanup shows freed bytes, kept items and the new disk usage", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${disk}-cleanup`);
  await app.press(`${disk}-cleanup`);
  await app.waitFor(`${disk}-confirm-confirm`);
  expect(app.accessibility(`${disk}-confirm-confirm`)).toMatchObject({ role: "button", name: "Clean up" });
  await app.press(`${disk}-confirm-confirm`);
  await app.waitFor(`${disk}-outcome`);
  expect(probeCount(app, "clean:docker")).toBe(1);
  expect(app.texts()).toContain("Freed 1 GB.");
  expect(app.texts()).toContain("Kept what is still in use.");
  expect(app.texts()).toContain("Some items could not be deleted. Try again.");
  expect(app.texts()).toContain("Spaces and their image take 340 MB of disk.");
});

test("the mobile confirmation shows the same payload and can be cancelled", async () => {
  const alias = `${unit}-mobile`;
  const app = await openUnit(alias);
  const prefix = `id:${alias}-docker-disk`;
  await app.waitFor(`${prefix}-cleanup`);
  await app.press(`${prefix}-cleanup`);
  await app.waitFor(`${prefix}-confirm-cancel`);
  expect(app.texts()).toContain("Frees 1 GB.");
  await app.press(`${prefix}-confirm-cancel`);
  expect(probeCount(app, "clean:docker")).toBe(0);
});

test("cleanup failure leaves the existing disk usage; pending cleanup shows progress without another action", async () => {
  for (const [alias, result] of [["cleanup-failed", "cleanup-error"], ["cleanup-running", "cleaning"]]) {
    const app = await openUnit(`${unit}-${alias}`);
    const prefix = `id:${unit}-${alias}-docker-disk`;
    await app.waitFor(`${prefix}-cleanup`);
    await app.press(`${prefix}-cleanup`);
    await app.waitFor(`${prefix}-confirm-confirm`);
    await app.press(`${prefix}-confirm-confirm`);
    await app.waitFor(`${prefix}-${result}`);
    expect(probeCount(app, "clean:docker")).toBe(1);
    expect(app.texts()).toContain("Spaces and their image take 2 GB of disk.");
    expect(app.count(`${prefix}-cleanup`)).toBe(result === "cleaning" ? 0 : 1);
  }
});

test("the entered machine is trimmed; removing it sends an empty machine", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${machine}-input`);
  expect(app.value(`${machine}-input`)).toBe(testMachine);
  expect(app.accessibility(`${machine}-check`)).toMatchObject({ role: "button", name: "Check", disabled: true });
  await expect(app.press(`${machine}-check`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.clear(`${machine}-input`);
  await app.type(`${machine}-input`, "  lab.example.test  ");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "machine:lab.example.test") === 1 && probeCount(app, "save:saved") === 1);
  expect(app.value(`${machine}-input`)).toBe("lab.example.test");
  await app.press(`${machine}-remove`);
  await app.waitUntil(() => probeCount(app, "machine:") === 1 && app.count(`${machine}-remove`) === 0);
  expect(app.value(`${machine}-input`)).toBe("");
});

test("a failed machine change is reported; the pending state disables both controls", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${machine}-input`);
  await app.clear(`${machine}-input`);
  await app.type(`${machine}-input`, "broken");
  await app.press(`${machine}-check`);
  await app.waitFor(`${machine}-error`);
  expect(app.accessibility(`${machine}-error`)?.role).toBe("alert");
  expect(probeCount(app, "machine:broken")).toBe(1);
  expect(probeCount(app, "save:error")).toBe(1);

  const alias = `${unit}-machine-saving`;
  const pending = await openUnit(alias);
  await pending.waitFor(`id:${alias}-machine-input`);
  await pending.type(`id:${alias}-machine-input`, "lab.example.test");
  await pending.press(`id:${alias}-machine-check`);
  await pending.waitUntil(() => probeCount(pending, "save:saving") === 1);
  expect(pending.accessibility(`id:${alias}-machine-input`)?.children[0]).toMatchObject({ name: "Machine", disabled: true });
  expect(pending.accessibility(`id:${alias}-machine-check`)).toMatchObject({ name: "Checking…", disabled: true });
});

test("disk polling keeps React's active and settle delays, then stops", () => {
  expect(nextDiskReadDelay({ imagePulling: true, imageBytes: null }, 0)).toBe(3000);
  expect(nextDiskReadDelay({ imagePulling: true, imageBytes: 0 }, 5)).toBe(3000);
  expect(nextDiskReadDelay({ imagePulling: false, imageBytes: 0 }, 0)).toBe(1000);
  expect(nextDiskReadDelay({ imagePulling: false, imageBytes: 0 }, 4)).toBe(1000);
  expect(nextDiskReadDelay({ imagePulling: false, imageBytes: 0 }, 5)).toBeNull();
  expect(nextDiskReadDelay({ imagePulling: false, imageBytes: 1_647_000_000 }, 0)).toBeNull();
  expect(nextDiskReadDelay({ imagePulling: false, imageBytes: null }, 0)).toBeNull();
});
