import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { toolDirectory, toolExpandedContentStates } from "../../src/ui/tool-expanded-content.states";
import reactDark from "../../units/tool-expanded-content/react.dark.layout.json";
import reactLight from "../../units/tool-expanded-content/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("tool-expanded-content");

describe("ToolExpandedContent", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`compares every populated React fixture box in ${scheme}`, async () => {
      const app = await openUnit("tool-expanded-content", { colorScheme: scheme });
      for (const { id } of toolExpandedContentStates) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React tool fixture ${id}`);
        const frame = reference.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        if (!frame) throw new Error(`Missing React tool frame ${id}`);
        const selector = `id:${id}`;
        expectReactBox({ id, height: app.layout(`${selector}-frame`)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id, height: frame.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows posed question options, recorded answers, and the actual error text", async () => {
    const app = await open();
    expect(app.accessibility("id:tool-question-pending-question-0-option-0")?.name).toBe("Stable");
    expect(app.shows("id:tool-question-answer-answer-1 >> text:A note with \"quotes\", kept.")).toBe(true);
    expect(app.texts()).not.toContain("A stale value");
    expect(app.shows("id:tool-question-error-error >> text:The question timed out")).toBe(true);
    expect(app.texts()).toContain("Awaiting response...");
  });

  test("preserves streaming output and shows the settled terminal line", async () => {
    const app = await open();
    expect(app.shows("id:tool-shell-running-output")).toBe(true);
    expect(app.texts().join("\n")).toContain("Building the package…");
    expect(app.texts().join("\n")).toContain("100%\nBuild completed");
    expect(app.texts().join("\n")).not.toContain("0%\r100%");
    expect(app.shows("id:tool-shell-error-error >> text:Could not start check-build")).toBe(true);
    expect(app.shows("id:tool-no-output-empty-output >> text:No output produced")).toBe(true);
  });

  test("guest presentation replaces the result without leaking the hidden generic input", async () => {
    const app = await open();
    expect(app.shows("id:tool-guest-override-input-code")).toBe(true);
    expect(app.shows("id:tool-guest-override-guest-output")).toBe(true);
    expect(app.shows("id:tool-guest-override-input")).toBe(false);
    expect(app.shows("id:tool-guest-no-output-input-code")).toBe(true);
    expect(app.shows("id:tool-guest-no-output-empty-output")).toBe(true);
  });

  test("shows diagnostic positions and hides duplicate write input when a reported patch is visible", async () => {
    const app = await open();
    expect(app.shows("id:tool-write-diagnostics-diagnostic-0 >> text:[7:2]")).toBe(true);
    expect(app.shows("id:tool-write-diagnostics-diagnostic-4 >> text:Missing type 5")).toBe(true);
    expect(app.texts()).not.toContain("Missing type 6");
    expect(app.shows("id:tool-write-preview-input")).toBe(true);
    expect(app.shows("id:tool-write-reported-input")).toBe(false);
    expect(app.shows("id:tool-write-reported-diffs")).toBe(true);
  });

  test("header actions only mount while expanded and pass the exact first changed line", async () => {
    const app = await open();
    const file = "id:tool-diff-header-diff-fallback-0-file";
    const changes = "id:tool-diff-header-diff-fallback-0-changes";
    expect(app.shows("id:tool-diff-header-header >> id:tool-diff-header-diff-fallback-0-file")).toBe(true);
    expect(app.shows("id:tool-diff-header-collapsed-diff-fallback-0-file")).toBe(false);
    expect(app.accessibility(file)?.name).toBe("Open file at first change");
    expect(app.accessibility(changes)?.name).toBe("Open file diff");
    expect(app.accessibility(file)?.role).toBe("button");
    await app.press(file);
    await app.press(changes);
    expect(probeCount(app, `file:${toolDirectory}/src/app.ts:7`)).toBe(1);
    expect(probeCount(app, "diff:src/app.ts:7")).toBe(1);
    expect(app.shows("id:tool-diff-plain-diff-fallback-0-mode")).toBe(false);
  });

  test("the raw answer toggle restores the exact error card when switched back", async () => {
    const app = await open();
    const toggle = "id:tool-openchamber-error-raw-toggle";
    expect(app.shows("id:tool-openchamber-error-openchamber-error >> text:The link must name a change or issue.")).toBe(true);
    await app.press(toggle);
    expect(app.shows("id:tool-openchamber-error-openchamber-error")).toBe(false);
    expect(app.shows("id:tool-openchamber-error-output")).toBe(true);
    await app.press(toggle);
    expect(app.shows("id:tool-openchamber-error-openchamber-error")).toBe(true);
    expect(app.shows("id:tool-openchamber-error-output")).toBe(false);
  });

  test("draws todo labels, subagent text, search and attachments in their own branch", async () => {
    const app = await open();
    expect(app.shows("id:tool-todos-todo-0 >> text:Read the plan")).toBe(true);
    expect(app.shows("id:tool-todos-todo-3 >> text:Open old draft")).toBe(true);
    expect(app.shows("id:tool-todos-input")).toBe(false);
    expect(app.shows("id:tool-subagent-subagent >> text:Readiness report")).toBe(true);
    expect(app.texts()).not.toContain("task_result");
    expect(app.shows("id:tool-search-web")).toBe(true);
    expect(app.shows("id:tool-search-empty-web")).toBe(true);
    expect(app.texts()).toContain("summary.txt");
  });

  test("a script's tool calls and truncation path remain readable", async () => {
    const app = await open();
    expect(app.shows("id:tool-execute-script")).toBe(true);
    expect(app.shows("id:tool-execute-call-0 >> text:fixture.find")).toBe(true);
    expect(app.shows("id:tool-execute-call-1 >> text:running")).toBe(true);
    expect(app.shows("id:tool-execute-call-2 >> text:error")).toBe(false);
    expect(app.texts().some((text) => text.includes("/workspace/demo/result.txt"))).toBe(true);
  });
});
