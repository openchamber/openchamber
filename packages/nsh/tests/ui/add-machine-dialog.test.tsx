import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { ADD_MACHINE_FRAME, ADD_MACHINE_ID } from "../../src/ui/add-machine-dialog.states";
import reactDark from "../../units/add-machine-dialog/react.dark.layout.json";
import reactLight from "../../units/add-machine-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ids = [ADD_MACHINE_ID, `${ADD_MACHINE_ID}-link`, `${ADD_MACHINE_ID}-submit`, `${ADD_MACHINE_ID}-cancel`, `${ADD_MACHINE_ID}-status`];
const frame = { width: ADD_MACHINE_FRAME.width, height: ADD_MACHINE_FRAME.height };
const id = (name: string) => `id:${ADD_MACHINE_ID}-${name}`;

describe("AddMachineDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog and its controls are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("add-machine-dialog", { ...frame, colorScheme: scheme });
      for (const testID of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        if (!expected) {
          expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
          continue;
        }
        const box = testID === `${ADD_MACHINE_ID}-link` ? `id:${testID}-field` : `id:${testID}`;
        expectReactBox({ testID, height: app.layout(box)?.height, fill: app.viewStyle(box)?.backgroundColor ?? null }, {
          testID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("add-machine-dialog", frame);
    expectReactTexts(app, reactLight.nodes, ["Close", t("settings.machines.description")]);
  });

  test("a pairing link is required, then added once as a pairing request", async () => {
    const app = await openUnit("add-machine-dialog", frame);
    await app.press(id("submit"));
    expect((app.storage().__probe__ ?? "").includes(`${ADD_MACHINE_ID}:add:`)).toBe(false);
    await app.type(id("link"), "oc://pair/abc");
    await app.press(id("submit"));
    expect(probeCount(app, `${ADD_MACHINE_ID}:add:${JSON.stringify({ method: "pairing", link: "oc://pair/abc" })}`)).toBe(1);
    await app.waitUntil(() => probeCount(app, `${ADD_MACHINE_ID}:added:node-1:false:false`) === 1);
  });

  test("ssh with install sends no command and reports the install", async () => {
    const app = await openUnit("add-machine-dialog", frame);
    await app.press(`text:${t("settings.machines.add.ssh")}`);
    await app.type(id("destination"), "me@build");
    await app.press(id("install"));
    expect(app.enabled(`${id("command")} >> label:${t("settings.machines.add.command")}`)).toBe(false);
    await app.press(id("submit"));
    expect(probeCount(app, `${ADD_MACHINE_ID}:add:${JSON.stringify({ method: "ssh", destination: "me@build", port: 3000, install: true })}`)).toBe(1);
    await app.waitUntil(() => probeCount(app, `${ADD_MACHINE_ID}:added:node-1:false:true`) === 1);
  });

  test("a failure shows its text and diagnostic, and switching the method clears it", async () => {
    const app = await openUnit("add-machine-dialog", frame, { fail: "true" });
    await app.type(id("link"), "oc://pair/abc");
    await app.press(id("submit"));
    await app.waitUntil(() => app.texts().includes("The machine did not answer"));
    expect(app.texts()).toContain("connection refused");
    await app.press(`text:${t("settings.machines.add.password")}`);
    expect(app.texts()).not.toContain("The machine did not answer");
  });

  test("cancel closes once", async () => {
    const app = await openUnit("add-machine-dialog", frame);
    await app.press(id("cancel"));
    expect(probeCount(app, `${ADD_MACHINE_ID}:close`)).toBe(1);
  });

  test("a press outside closes it on its own, but over another dialog it stays with the typed link", async () => {
    const alone = await openUnit("add-machine-dialog", frame);
    await alone.press(id("backdrop"), { position: { x: 3, y: 3 } });
    expect(probeCount(alone, `${ADD_MACHINE_ID}:close`)).toBe(1);

    const nested = await openUnit("add-machine-dialog", frame, { nested: "true" });
    await nested.type(id("link"), "oc://pair/abc");
    await nested.press(id("backdrop"), { position: { x: 3, y: 3 } });
    expect(probeCount(nested, `${ADD_MACHINE_ID}:close`)).toBe(0);
    expect(nested.value(id("link"))).toBe("oc://pair/abc");
    await nested.press(id("cancel"));
    expect(probeCount(nested, `${ADD_MACHINE_ID}:close`)).toBe(1);
  });
});
