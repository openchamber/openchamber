import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { replyCommandStates } from "../../src/ui/reply-command.states";
import reactDark from "../../units/reply-command/react.dark.layout.json";
import reactLight from "../../units/reply-command/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...replyCommandStates];
const RUN = t("markdownRenderer.code.actions.runTitle");
const STOP = t("markdownRenderer.code.actions.stopTitle");
const TERMINAL = t("markdownRenderer.code.actions.runInTerminalTitle");

describe("ReplyCommandCode", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reply-command", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("reply-command");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an idle command offers Run and Run in terminal as named buttons, and no output", async () => {
    const app = await openUnit("reply-command");
    expect(app.accessibility("id:reply-command-idle-run")).toMatchObject({ role: "button", name: RUN, disabled: false });
    expect(app.accessibility("id:reply-command-idle-terminal")).toMatchObject({ role: "button", name: TERMINAL, disabled: false });
    expect(app.count("id:reply-command-idle-output")).toBe(0);
  });

  test("pressing Run starts the command once, and while it starts the button takes no press", async () => {
    const app = await openUnit("reply-command");
    await app.press("id:reply-command-idle-run");
    expect(probeCount(app, "reply-command-idle:start")).toBe(1);
    expect(probeCount(app, "reply-command-idle:stop")).toBe(0);
    expect(app.enabled("id:reply-command-idle-run")).toBe(false);
    await expect(app.press("id:reply-command-idle-run")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "reply-command-idle:start")).toBe(1);
  });

  test("a running command's button is Stop and stops it once", async () => {
    const app = await openUnit("reply-command");
    expect(app.accessibility("id:reply-command-running-run")?.name).toBe(STOP);
    await app.press("id:reply-command-running-run");
    expect(probeCount(app, "reply-command-running:stop")).toBe(1);
    expect(probeCount(app, "reply-command-running:start")).toBe(0);
  });

  test("a finished command can run again: its button is Run", async () => {
    const app = await openUnit("reply-command");
    for (const id of ["reply-command-finished", "reply-command-failed", "reply-command-stopped"]) {
      expect(app.accessibility(`id:${id}-run`)?.name).toBe(RUN);
    }
  });

  test("Run in terminal starts one terminal and takes no press until it has started", async () => {
    const app = await openUnit("reply-command");
    await app.press("id:reply-command-idle-terminal");
    expect(probeCount(app, "reply-command-idle:terminal")).toBe(1);
    expect(app.enabled("id:reply-command-idle-terminal")).toBe(false);
    await expect(app.press("id:reply-command-idle-terminal")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "reply-command-idle:terminal")).toBe(1);
  });

  test("without a terminal there is no Run in terminal button", async () => {
    const app = await openUnit("reply-command");
    expect(app.count("id:reply-command-no-terminal-run")).toBe(1);
    expect(app.count("id:reply-command-no-terminal-terminal")).toBe(0);
  });

  test("each outcome says what happened", async () => {
    const app = await openUnit("reply-command");
    const texts = app.texts();
    expect(texts).toContain(t("markdownRenderer.code.run.running"));
    expect(texts).toContain(t("markdownRenderer.code.run.finished"));
    expect(texts).toContain(t("markdownRenderer.code.run.stopped"));
    expect(texts).toContain(t("markdownRenderer.code.run.failed", { code: 1 }));
    expect(texts).toContain(t("markdownRenderer.code.run.failed", { code: 128 }));
  });

  test("output shows only when there is some: a running or stopped command without live output has only its status", async () => {
    const app = await openUnit("reply-command");
    for (const id of ["reply-command-running", "reply-command-stopped", "reply-command-finished-empty"]) {
      expect(app.count(`id:${id}-output-status`)).toBe(1);
      expect(app.count(`id:${id}-output-scroller`)).toBe(0);
    }
    for (const id of ["reply-command-finished", "reply-command-failed", "reply-command-long"]) {
      expect(app.count(`id:${id}-output-scroller`)).toBe(1);
    }
  });

  test("hovering Run shows its label as a tooltip", async () => {
    const app = await openUnit("reply-command");
    await app.hover("id:reply-command-idle-run");
    await app.waitFor("id:reply-command-idle-run-tooltip");
    expect(app.texts()).toContain(RUN);
  });
});
