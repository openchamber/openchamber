import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  dirtyBranchSwitchDialogState,
  dirtyBranchSwitchDialogStates,
  generatedCommitMessage,
} from "../../src/ui/dirty-branch-switch-dialog.states";
import interactions from "../../units/dirty-branch-switch-dialog/interactions.json";
import reactDark from "../../units/dirty-branch-switch-dialog/react.dark.layout.json";
import reactLight from "../../units/dirty-branch-switch-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "dirty-branch-switch-dialog";
const base = `${unit}-base`;
const deferred = `${unit}-deferred`;
const selector = (id: string, part: string) => `id:${id}-${part}`;
const keys = { Tab: "tab", Space: "space", Enter: "return", Escape: "escape" };

type ReferenceLayout = { nodes: (ReferenceNode & { text?: string | null })[] };
type InteractionStep = { press: string } | { hover: string } | { waitFor: string } | { type: string; text: string } | { key: string };

function expectReferenceState(app: App, react: ReferenceLayout, id: string) {
  const nodes = react.nodes.filter((node) => node.testID === id || node.testID.startsWith(`${id}-`));
  if (id === base) expect(nodes.some((node) => node.testID === id)).toBe(true);
  expectHeightsAndFills(app, { nodes });
  const texts = app.texts();
  for (const node of nodes) {
    if (node.text && node.testID !== `${id}-close`) expect(texts).toContain(node.text);
  }
}

function openState(id: string, colorScheme: "light" | "dark" = "light") {
  const { width, height } = dirtyBranchSwitchDialogState(id);
  return openUnit(unit, { width, height, colorScheme }, { state: id });
}

function checked(app: App, id: string) {
  return app.accessibility(selector(id, "push"))?.checked;
}

function calls(app: App, id: string, action: string) {
  return probeCount(app, `${id}:${action}`);
}

function closed(app: App, id: string) {
  return app.waitFor(`id:${id}`, { state: "gone" });
}

async function play(app: App, steps: readonly InteractionStep[]) {
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step) await app.waitFor(`id:${step.waitFor}`);
    else if ("type" in step) await app.type(`id:${step.type}`, step.text);
    else {
      const key = Object.entries(keys).find(([name]) => name === step.key)?.[1];
      if (!key) throw new Error(`Unknown key: ${step.key}`);
      await app.keyboard.press(key);
    }
  }
}

const interactionAssertions = {
  opened(app, id) {
    expect(calls(app, id, "open:true")).toBe(1);
    expect(app.value(selector(id, "message"))).toBe("");
  },
  "generate-hint"(app, id) {
    expect(app.texts()).toContain("Generate commit message");
    expect(calls(app, id, "generate")).toBe(0);
  },
  edited(app, id) {
    expect(app.value(selector(id, "message"))).toBe("Preserve the sidebar layout");
  },
  "push-checked": (app, id) => expect(checked(app, id)).toBe("true"),
  "push-label-checked": (app, id) => expect(checked(app, id)).toBe("true"),
  "push-keyboard-checked": (app, id) => expect(checked(app, id)).toBe("true"),
  async "message-generated"(app, id) {
    await app.waitUntil(() => app.value(selector(id, "message")) === generatedCommitMessage);
    expect(calls(app, id, "generate")).toBe(1);
    expect(app.enabled(selector(id, "generate"))).toBe(true);
  },
  generating(app, id) {
    expect(calls(app, id, "generate")).toBe(1);
  },
  committing(app, id) {
    expect(calls(app, id, "commit:Preserve changes:false")).toBe(1);
    expect(calls(app, id, "generate")).toBe(0);
  },
  "generating-for-commit"(app, id) {
    expect(calls(app, id, "generate")).toBe(1);
  },
  reverting(app, id) {
    expect(calls(app, id, "revert")).toBe(1);
  },
  "missing-message"(app, id) {
    expect(calls(app, id, "generate")).toBe(1);
    expect(calls(app, id, "commit::false")).toBe(0);
    expect(app.texts()).toContain("Enter a commit message");
    expect(app.enabled(selector(id, "commit"))).toBe(true);
  },
  "action-failed"(app, id) {
    expect(calls(app, id, "revert")).toBe(1);
    expect(app.texts()).toContain("The action failed; the branch was not switched.");
    expect(app.enabled(selector(id, "revert"))).toBe(true);
  },
  async "committed-by-enter"(app, id) {
    await closed(app, id);
    expect(calls(app, id, "commit:Preserve changes:true")).toBe(1);
    expect(calls(app, id, "generate")).toBe(0);
  },
  async reverted(app, id) {
    await closed(app, id);
    expect(calls(app, id, "revert")).toBe(1);
  },
  async "closed-with-escape"(app, id) {
    await closed(app, id);
    expect(calls(app, id, "open:false")).toBe(1);
  },
  async "closed-with-button"(app, id) {
    await closed(app, id);
    expect(calls(app, id, "open:false")).toBe(1);
  },
} satisfies Record<string, (app: App, id: string) => void | Promise<void>>;

describe("DirtyBranchSwitchDialog", () => {
  for (const { id, from, steps } of interactions) {
    const scenario = id.slice(unit.length + 1);
    test(scenario, async () => {
      const app = await openState(from);
      const assert = Object.entries(interactionAssertions).find(([name]) => name === scenario)?.[1];
      if (!assert) throw new Error(`Missing assertion for ${scenario}`);
      await play(app, steps);
      await assert(app, from);
    });
  }

  test("the modal and its controls have their accessible names and roles", async () => {
    const app = await openState(base);
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Uncommitted changes",
      description: "Switching to feature/git-history is paused so your 3 changed files are not lost. Commit them, or revert them first.",
    });
    for (const [part, role, name] of [
      ["push", "checkbox", "Push after commit"],
      ["generate", "button", "Generate"],
      ["commit", "button", "Commit and switch"],
      ["revert", "button", "Revert and switch"],
      ["close", "button", "Close"],
    ]) {
      expect(app.accessibility(selector(base, part))).toMatchObject({ role, name, disabled: false });
    }
    expect(app.accessibility(selector(base, "message"))).toMatchObject({ name: "Commit message", disabled: false });
    expect(app.value(selector(base, "message"))).toBe("");
    expect(checked(app, base)).toBe("false");
  });

  test("commit with a blank draft generates a message and switches once", async () => {
    const app = await openState(base);
    await app.press(selector(base, "commit"));
    await closed(app, base);
    expect(calls(app, base, "generate")).toBe(1);
    expect(calls(app, base, `commit:${generatedCommitMessage}:false`)).toBe(1);
  });

  test("while generating, controls take no new actions and dismissal is ignored", async () => {
    const app = await openState(deferred);
    await app.press(selector(deferred, "generate"));
    await app.waitFor(selector(deferred, "generate-spinner"));
    for (const part of ["generate", "push", "commit", "revert"]) {
      await expect(app.press(selector(deferred, part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.enabled(selector(deferred, "message"))).toBe(false);
    await app.press(selector(deferred, "push-label"));
    await app.press(selector(deferred, "close"));
    await app.keyboard.press("escape");
    await app.press(selector(deferred, "backdrop"), { position: { x: 8, y: 8 } });
    expect(app.shows(`id:${deferred}`)).toBe(true);
    expect(checked(app, deferred)).toBe("false");
    expect(calls(app, deferred, "generate")).toBe(1);
    expect(calls(app, deferred, "revert")).toBe(0);
    expect(calls(app, deferred, "open:false")).toBe(0);
  });

  test("backdrop dismissal clears the draft and push choice when reopened", async () => {
    const app = await openState(base);
    await app.keyboard.press("x");
    expect(app.value(selector(base, "message"))).toBe("x");
    await app.press(selector(base, "push"));
    await app.press(selector(base, "backdrop"), { position: { x: 8, y: 8 } });
    await closed(app, base);
    expect(calls(app, base, "open:false")).toBe(1);
    await app.press(selector(base, "open"));
    expect(app.value(selector(base, "message"))).toBe("");
    expect(checked(app, base)).toBe("false");
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    for (const { id, props, width } of dirtyBranchSwitchDialogStates) {
      test(`${id} has React's height, fill, and text (${scheme})`, async () => {
        const app = await openState(id, scheme);
        if (props.open) await app.waitFor(`id:${id}`);
        expect(app.shows(`id:${id}`)).toBe(props.open);
        if (props.open) expect(app.layout(`id:${id}`)?.width).toBe(Math.min(448, width - 32));
        expectReferenceState(app, react, id);
      });
    }
  }
});
