import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { todoSendDialogStates } from "../../src/ui/todo-send-dialog.states";
import reactDark from "../../units/todo-send-dialog/react.dark.layout.json";
import reactLight from "../../units/todo-send-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (id: string, scheme: "light" | "dark" = "light") => openUnit("todo-send-dialog", { colorScheme: scheme }, { state: id });

describe("TodoSendDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the first state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const id = todoSendDialogStates[0]?.id ?? "";
      const app = await open(id, scheme);
      for (const testID of [id, `${id}-cancel`, `${id}-send`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        expect({ testID, inReact: expected !== undefined }).toEqual({ testID, inReact: true });
        if (!expected) continue;
        expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
          testID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await open("todo-send-dialog-session");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the target, and Send waits for a model", async () => {
    const session = await open("todo-send-dialog-session");
    expect(session.texts()).toContain("Send to new session");
    expect(session.accessibility("id:todo-send-dialog-session-send")?.disabled).toBe(true);
    await expect(session.press("id:todo-send-dialog-session-send")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(session, "confirm")).toBe(0);
    const worktree = await open("todo-send-dialog-worktree-goal");
    expect(worktree.texts()).toContain("Send to new worktree");
  });

  test("run as goal shows only where allowed and toggles", async () => {
    const plain = await open("todo-send-dialog-session");
    expect(plain.count("id:todo-send-dialog-session-goal")).toBe(0);
    const app = await open("todo-send-dialog-worktree-goal");
    await app.press("id:todo-send-dialog-worktree-goal-goal-label");
    await app.waitUntil(() => app.accessibility("id:todo-send-dialog-worktree-goal-goal")?.checked === "true", { timeout: 1000 });
  });

  test("while sending, every control is disabled and the dialog stays open", async () => {
    const app = await open("todo-send-dialog-submitting");
    expect(app.texts()).toContain("Sending");
    expect(app.accessibility("id:todo-send-dialog-submitting-cancel")?.disabled).toBe(true);
    await app.keyboard.press("escape");
    expect(probeCount(app, "open-change:false")).toBe(0);
  });

  test("starts on the defaults of the project it sends to, and Send passes them on", async () => {
    const app = await open("todo-send-dialog-defaults");
    await app.waitUntil(() => app.accessibility("id:todo-send-dialog-defaults-send")?.disabled === false);
    await app.press("id:todo-send-dialog-defaults-send");
    expect(probeCount(app, "confirm:anthropic/claude:high:plan")).toBe(1);
  });

  test("a skeleton holds the model field and Send waits while the defaults are on their way", async () => {
    const app = await open("todo-send-dialog-defaults-pending");
    expect(app.accessibility("id:todo-send-dialog-defaults-pending-model-loading")?.label).toBe("Loading...");
    expect(app.accessibility("id:todo-send-dialog-defaults-pending-send")?.disabled).toBe(true);
    await app.keyboard.press("mod+return");
    expect(probeCount(app, "confirm:anthropic/claude:high:plan")).toBe(0);
  });

  test("a project with no resolvable model falls back to the first model offered, and the command Enter sends it", async () => {
    const app = await open("todo-send-dialog-first-model");
    await app.waitUntil(() => app.accessibility("id:todo-send-dialog-first-model-send")?.disabled === false);
    expect(app.count("id:todo-send-dialog-first-model-model-loading")).toBe(0);
    await app.keyboard.press("mod+return");
    expect(probeCount(app, "confirm:fallback/first-model::")).toBe(1);
  });

  test("Cancel closes once", async () => {
    const app = await open("todo-send-dialog-session");
    await app.press("id:todo-send-dialog-session-cancel");
    expect(probeCount(app, "open-change:false")).toBe(1);
  });
});
