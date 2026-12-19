import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/remote-instances-page/react.dark.layout.json";
import reactLight from "../../units/remote-instances-page/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const open = (state: string) => openUnit("remote-instances-page", {}, { state });

describe("RemoteInstancesPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`shows the React add action in ${scheme}`, async () => {
      const app = await openUnit("remote-instances-page", { colorScheme: scheme });
      const id = "remote-direct-machines-add";
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected) throw new Error(`Missing React layout for ${id}`);
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      expect(app.texts()).toContain(t("settings.machines.add.short"));
    });
  }

  for (const state of ["remote-relay", "remote-relay-lan"]) {
    test(`renaming ${state} preserves credentials and endpoints`, async () => {
      const app = await open(state);
      await app.press(`label:${t("settings.machines.actions", { name: "Paired server" })}`);
      await app.press(`label:${t("settings.machines.window.edit")}`);
      await app.waitFor(`id:${state}-edit-label`);
      expect(app.count(`id:${state}-edit-url`)).toBe(0);
      expect(app.count(`id:${state}-edit-token`)).toBe(0);
      await app.type(`id:${state}-edit-label`, " renamed");
      await app.press(`id:${state}-edit-save`);
      await app.waitUntil(() => Boolean(app.storage().rename));
      expect(JSON.parse(app.storage().rename)).toEqual({ label: "Paired server renamed", sameUrl: true, sameApi: true, sameRelay: true, sameToken: true, sameHeaders: true });
      expect(app.count(`id:${state}-edit-dialog`)).toBe(0);
    });
  }

  test("Add machine is a named enabled button and Escape closes the chooser", async () => {
    const app = await open("remote-direct");
    const id = "id:remote-direct-machines-add";
    const node = app.accessibility(id);
    expect({ role: node?.role, name: node?.name, disabled: node?.disabled }).toEqual({ role: "button", name: t("settings.machines.add.short"), disabled: false });
    await app.press(id);
    await app.waitFor("id:remote-direct-add-dialog");
    await app.keyboard.press("escape");
    expect(app.count("id:remote-direct-add-dialog")).toBe(0);
    const blocked = await open("remote-policy-off");
    expect(blocked.count("id:remote-policy-off-machines-add")).toBe(0);
  });

  test("SSH errors retain the detail and a connected instance exposes Disconnect", async () => {
    const failed = await open("remote-ssh-error");
    expect(failed.texts()).toContain("Connection ended.");
    const ready = await open("remote-ssh-ready");
    expect(ready.accessibility("id:remote-ssh-ready-ssh-editor-connect")?.name).toBe(t("settings.remoteInstances.sidebar.actions.disconnect"));
    expect(ready.accessibility("id:remote-ssh-ready-ssh-editor-retry")?.disabled).toBe(true);
  });
});
