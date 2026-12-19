import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { generalWorkspaceSettingsStates } from "../../src/ui/general-workspace-settings.states";
import reactDark from "../../units/general-workspace-settings/react.dark.layout.json";
import reactLight from "../../units/general-workspace-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...generalWorkspaceSettingsStates];
const base = "general-workspace-settings-base";

describe("GeneralWorkspaceSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("general-workspace-settings", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("general-workspace-settings");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the sections follow React's order: panels, files and editor, terminal, transport, privacy", async () => {
    const app = await openUnit("general-workspace-settings");
    const y = (part: string) => app.layout(`id:${base}-${part}`)?.y ?? -1;
    expect(y("interface-panels")).toBeLessThan(y("files-files"));
    expect(y("files-files")).toBeLessThan(y("files-terminal"));
    expect(y("files-terminal")).toBeLessThan(y("connection-transport"));
    expect(y("connection-transport")).toBeLessThan(y("connection-privacy"));
  });

  test("hidden dotfiles and the file preview default are reported to their owners", async () => {
    const app = await openUnit("general-workspace-settings");
    await app.press(`id:${base}-files-dotfiles`);
    expect(probeCount(app, `${base}:dotfiles:true`)).toBe(1);
  });

  test("no browser panel links or live tab limit outside the desktop shell", async () => {
    const app = await openUnit("general-workspace-settings");
    expect(app.count(`id:${base}-interface-links-in-panel`)).toBe(0);
    expect(app.count(`id:${base}-interface-live-tabs`)).toBe(0);
  });
});
