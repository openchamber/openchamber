import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { projectWorktreesTabStates } from "../../src/ui/project-worktrees-tab.states";
import reactDark from "../../units/project-worktrees-tab/react.dark.layout.json";
import reactLight from "../../units/project-worktrees-tab/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ProjectWorktreesTab", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-worktrees-tab", { colorScheme: scheme });
      for (const { id } of projectWorktreesTabStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-worktrees-tab");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("lists shared commands before personal ones, numbered from one", async () => {
    const app = await openUnit("project-worktrees-tab");
    const base = "project-worktrees-tab-commands-setup-commands-command";
    expect(app.value(`id:${base}-1-input`)).toBe("bun install --frozen-lockfile");
    expect(app.value(`id:${base}-3-input`)).toBe("bun run build:packages-that-take-a-while-to-compile-on-a-cold-cache");
    expect(app.count(`id:${base}-4`)).toBe(0);
    expect(app.value("id:project-worktrees-tab-commands-teardown-commands-command-1-input")).toBe("docker compose down");
  });

  test("replace mode marks shared setup commands skipped", async () => {
    const app = await openUnit("project-worktrees-tab");
    expect(app.texts()).toContain("Skipped for you");
  });

  test("an invalid shared file locks shared commands and keeps personal ones editable", async () => {
    const app = await openUnit("project-worktrees-tab");
    const base = "project-worktrees-tab-shared-invalid-setup-commands-command";
    expect(app.enabled(`id:${base}-1-menu`)).toBe(false);
    expect(app.enabled(`id:${base}-3-menu`)).toBe(true);
  });

  test("a press on Add command opens an empty field, and a typed command is added for you", async () => {
    const app = await openUnit("project-worktrees-tab");
    await app.press("id:project-worktrees-tab-empty-setup-commands-add");
    expect(app.count("id:project-worktrees-tab-empty-setup-commands-new-command")).toBe(1);
    await app.type("id:project-worktrees-tab-empty-setup-commands-new-command", "make deps");
    await app.submit("id:project-worktrees-tab-empty-setup-commands-new-command");
    expect(probeCount(app, "project-worktrees-tab-empty:personalCommands")).toBe(1);
    expect(probeCount(app, "project-worktrees-tab-empty:reload")).toBe(1);
    expect(app.count("id:project-worktrees-tab-empty-setup-commands-add")).toBe(1);
  });

  test("the wait checkbox saves once per press", async () => {
    const app = await openUnit("project-worktrees-tab");
    await app.press("id:project-worktrees-tab-empty-setup-commands-wait");
    expect(probeCount(app, "project-worktrees-tab-empty:saveWorktreeSetupWaitEnabled")).toBe(1);
  });

  test("the manage button opens worktrees once, and is absent without a handler", async () => {
    const app = await openUnit("project-worktrees-tab");
    await app.press("id:project-worktrees-tab-commands-manage-open");
    expect(probeCount(app, "project-worktrees-tab-commands:onOpenWorktrees")).toBe(1);
    expect(app.count("id:project-worktrees-tab-empty-manage-open")).toBe(0);
  });

  test("the command menu removes a personal command", async () => {
    const app = await openUnit("project-worktrees-tab");
    const row = "project-worktrees-tab-commands-setup-commands-command-3";
    await app.press(`id:${row}-menu`);
    await app.press(`id:${row}-remove`);
    expect(probeCount(app, "project-worktrees-tab-commands:personalCommands")).toBe(1);
  });

  test("controls carry React's labels", async () => {
    const app = await openUnit("project-worktrees-tab");
    const row = "project-worktrees-tab-commands-setup-commands-command-1";
    expect(app.accessibility(`id:${row}-menu`)?.label).toBe("Command options");
    expect(app.accessibility(`id:${row}-menu`)?.role).toBe("button");
  });

  test("the loading and failed states draw only the setup section", async () => {
    const app = await openUnit("project-worktrees-tab");
    expect(app.count("id:project-worktrees-tab-loading-create")).toBe(0);
    expect(app.count("id:project-worktrees-tab-failed-teardown")).toBe(0);
    expect(app.count("id:project-worktrees-tab-failed-setup")).toBe(1);
  });
});
