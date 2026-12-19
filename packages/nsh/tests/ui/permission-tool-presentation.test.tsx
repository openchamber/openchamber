import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { getToolDisplayName } from "../../src/ui/permission-tool-presentation";
import { permissionToolPresentationStates } from "../../src/ui/permission-tool-presentation.states";
import reactDark from "../../units/permission-tool-presentation/react.dark.layout.json";
import reactLight from "../../units/permission-tool-presentation/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number; width: number };
  background: string | null;
  text: string | null;
};

describe("Permission tool presentation", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's row and icon heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit("permission-tool-presentation", { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const { id } of permissionToolPresentationStates) {
        for (const testID of [id, `${id}-icon`, `${id}-name`]) {
          const expected = nodes.find((node) => node.testID === testID);
          const native = app.layout(`id:${testID}`);
          if (!expected || !native) throw new Error(`Expected ${testID} in both fixtures`);
          expectReactBox({
            testID,
            height: native.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
          if (testID.endsWith("-icon")) expect(native.width).toBe(expected.bounds.width);
        }
      }
      const texts = app.texts();
      for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("normalizes the built-in aliases without changing other action names", () => {
    const aliases = [
      ["edit", ["EDIT", "patch", "str_replace", "str_replace_based_edit_tool"]],
      ["write", ["WRITE", "create", "file_write"]],
      ["shell", ["SHELL", "bash", "cmd", "terminal", "shell_command"]],
      ["webfetch", ["WEBFETCH", "fetch", "curl", "wget"]],
    ] as const;
    for (const [name, actions] of aliases) {
      for (const action of actions) expect(getToolDisplayName(action)).toBe(name);
    }
    for (const action of ["Linear", "Linearity", "Cloudflare", "CLAUDFLARE", "ReadNotebook", " edit ", "constructor", ""]) {
      expect(getToolDisplayName(action)).toBe(action);
    }
  });

  test("the decorative icon and unmodified name follow RTL order", async () => {
    const app = await openUnit("permission-tool-presentation");
    const prefix = "id:permission-tool-presentation-rtl";
    const icon = app.layout(`${prefix}-icon`);
    const name = app.layout(`${prefix}-name`);
    if (!icon || !name) throw new Error("Expected the RTL name and icon");
    expect(icon.x).toBeGreaterThan(name.x);
    expect(app.texts()).toContain("مراجعة مستندات المشروع والملاحظات المرفقة قبل النشر");
  });

  test("renders the unknown fallback and exposes no controls or decorative icons", async () => {
    const app = await openUnit("permission-tool-presentation");
    expect(app.texts()).toContain("unknown");
    expect(app.texts()).toContain("ReadNotebook");
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:image")).toBe(0);
  });
});
