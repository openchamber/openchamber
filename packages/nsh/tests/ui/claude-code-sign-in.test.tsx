import { describe, expect, test } from "nsh/test";
import { hasClaudeConnection } from "@/components/sections/usage/claudeConnection";

import { claudeCodeSignInStates } from "../../src/ui/claude-code-sign-in.states";
import reactDark from "../../units/claude-code-sign-in/react.dark.layout.json";
import reactLight from "../../units/claude-code-sign-in/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";
import { literal } from "../helpers/selector";

const unit = "claude-code-sign-in";
const command = "claude auth login";
const buttonName = "Connecter";
const textIDs = claudeCodeSignInStates.flatMap(({ id, view }) => {
  if (view === "command") return [`${id}-title`, `${id}-hint`, `${id}-command`];
  if (view === "not-configured") return [`${id}-fallback-title`, `${id}-fallback-description`];
  if (view === "methods") return [`${id}-title`];
  return [];
});

type TextReference = ReferenceNode & {
  text: string | null;
  color: string;
  font: { size: number; weight: number; lineHeight: number | null };
};

describe("ClaudeCodeSignIn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${unit}-narrow-command`);
      const ids = [...claudeCodeSignInStates.map(({ id }) => id), ...textIDs];
      const reference: { nodes: TextReference[] } = react;
      for (const id of ids) {
        expect(reference.nodes.filter((node) => node.testID === id)).toHaveLength(1);
      }
      expectHeightsAndFills(app, reference, ids);
      for (const node of reference.nodes) {
        if (!textIDs.includes(node.testID)) continue;
        const selector = `id:${node.testID}`;
        expect(node.text).toBeTruthy();
        expect(app.accessibility(selector)?.name).toBe(node.text);
        const style = app.spanStyle(`${selector} >> text:${literal(node.text ?? "")}`);
        expectReactBox({ id: node.testID, fill: style?.color ?? null }, { id: node.testID, fill: node.color });
        expect(style).toMatchObject({
          fontSize: node.font.size,
          fontWeight: node.font.weight,
          lineHeight: node.font.lineHeight,
        });
      }
    });
  }

  test("keeps loading empty and uses the caller's fallback only for a known disconnected catalog", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${unit}-narrow-command`);
    for (const { id, view, signInMethods } of claudeCodeSignInStates) {
      expect(app.count(`id:${id}-title`)).toBe(Number(view === "command" || view === "methods"));
      expect(app.count(`id:${id}-fallback-title`)).toBe(Number(view === "not-configured"));
      expect(app.count(`id:${id}-command`)).toBe(Number(view === "command"));
      if (view === "command") expect(app.accessibility(`id:${id}-command`)?.name).toBe(command);
      const connect = `id:${id} >> role:button[${buttonName}]`;
      expect(app.count(connect)).toBe(Number(view === "methods"));
      if (view === "methods") {
        for (const { label } of signInMethods) expect(app.texts()).toContain(label);
        expect(app.accessibility(connect)).toMatchObject({ role: "button", name: buttonName, disabled: false });
        expect(probeCount(app, `${id}:onSignedIn`)).toBe(0);
      }
    }
  });

  test("tabbing to the first Connect button does not sign in", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${unit}-external >> role:button[${buttonName}]`);
    await app.keyboard.press("tab");
    expect(probeCount(app, `${unit}-external:onSignedIn`)).toBe(0);
    expect(app.enabled(`id:${unit}-external >> role:button[${buttonName}]`)).toBe(true);
  });

  test("recognizes connected Claude aliases and ignores connections for other providers", () => {
    const unrelated = {
      id: "github-copilot",
      connections: [{ type: "credential", id: "fixture-credential", label: "Fixture", method: "oauth" } as const],
    };
    expect(hasClaudeConnection([unrelated, { id: "claude-agent", connections: [] }, { id: "anthropic", connections: [] }])).toBe(false);
    for (const id of ["claude-agent", "anthropic", "claude", "claude-code"]) {
      expect(hasClaudeConnection([unrelated, { ...unrelated, id }])).toBe(true);
    }
  });
});
