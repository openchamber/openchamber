import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { resolveToolIcon } from "../../src/ui/tool-presentation";
import { toolPresentationStates } from "../../src/ui/tool-presentation.states";
import reactDark from "../../units/tool-presentation/react.dark.layout.json";
import reactLight from "../../units/tool-presentation/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = toolPresentationStates.flatMap((state) => [state.id, `${state.id}-frame`]);

describe("toolPresentation", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every icon is drawn where React draws one, with React's size, ${scheme}`, async () => {
      const app = await openUnit("tool-presentation", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const drawn = app.layout(`id:${id}`);
        // The frame is as wide as the tool's name, whose glyphs the test host only estimates.
        if (id.endsWith("-frame")) expectReactBox({ id, x: drawn?.x, height: drawn?.height }, { id, x: expected.bounds.x, height: expected.bounds.height });
        else expectReactBox({ id, x: drawn?.x, width: drawn?.width, height: drawn?.height }, { id, x: expected.bounds.x, width: expected.bounds.width, height: expected.bounds.height });
      }
    });
  }

  test("each tool name maps to React's icon", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["Read", "file-text"], ["apply_patch", "tools"], ["patch", "pencil"], ["bash", "terminal-box"], ["websearch", "global"],
      ["linear_list_issues", "linear"], ["claudflare_x", "cloudflare"], ["openchamber_memory", "brain-4"], ["git_diff", "git-branch"],
      ["plan_enter", "file-list-2"], ["whatever", "tools"],
    ];
    for (const [tool, icon] of cases) expect({ tool, icon: resolveToolIcon(tool).icon }).toEqual({ tool, icon });
  });

  test("a guest rule without an icon keeps the built-in icon", () => {
    expect(resolveToolIcon("bash", { match: "bash", guestId: "g", prefix: "", wildcard: false, linkSettings: {} }).icon).toBe("terminal-box");
  });
  test("a guest rule's sprite icon replaces the built-in one, a host product icon does not, a package svg loads from the guest", () => {
    const rule = (icon: string) => ({ match: "x", icon, guestId: "acme-guest", prefix: "", wildcard: false, linkSettings: {} });
    expect(resolveToolIcon("acme_docs", rule("book"))).toEqual({ icon: "book" });
    expect(resolveToolIcon("bash", rule("linear"))).toEqual({ icon: "terminal-box" });
    expect(resolveToolIcon("acme_deploy", rule("icons/deploy.svg"), (path) => `https://host${path}`)).toEqual({
      icon: "apps",
      iconSrc: "https://host/api/guests/acme-guest/icons/deploy.svg",
    });
  });

  test("the guest states draw one icon each", async () => {
    const app = await openUnit("tool-presentation");
    for (const id of ["tool-guest-sprite", "tool-guest-host-icon", "tool-guest-svg"]) {
      expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 1 });
    }
  });
});
