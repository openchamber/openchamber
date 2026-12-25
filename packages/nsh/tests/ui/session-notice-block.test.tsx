import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { noticeStates, noticeUrl, reportStates } from "../../src/ui/session-notice-block.states";
import reactDark from "../../units/session-notice-block/react.dark.layout.json";
import reactLight from "../../units/session-notice-block/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("session-notice-block", { platform: "linux" });

describe("Session notices and reports", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React boxes in ${scheme}`, async () => {
      const app = await openUnit("session-notice-block", { colorScheme: scheme });
      for (const state of [...noticeStates.map(({ id }) => ({ id, absent: false })), ...reportStates]) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === state.id);
        if (state.absent) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${state.id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`Missing React state ${state.id}`);
        const selector = `id:${state.id}`;
        expectReactBox({ id: state.id, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: state.id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("on a touch screen a report's row and its Open session button are 36 px high, as in React", async () => {
    const app = await openUnit("session-notice-block", { platform: "ios", width: 1000, height: 6000 });
    expect(app.layout("id:report-completed-toggle")?.height).toBe(36);
    await app.press("id:report-completed-toggle");
    await app.waitFor("id:report-completed-open");
    expect(app.layout("id:report-completed-open")?.height).toBe(36);
  });

  test("a pull request notice has an exact destination, a link role and no disclosure", async () => {
    const app = await open();
    const row = "id:notice-pr";
    expect(app.accessibility(row)?.role).toBe("link");
    expect(app.texts()).toContain("Pull request #7");
    expect(app.texts()).toContain("Checks failed: lint, unit · New comment or review from bob");
    expect(app.shows(`${row}-toggle`)).toBe(false);
    expect(app.texts().join(" ")).not.toContain("openchamber-pull-request");
    await app.press(row);
    expect(probeCount(app, `chat-link:${noticeUrl}`)).toBe(1);
    await app.keyboard.down("mod");
    try {
      await app.press(row);
    } finally {
      await app.keyboard.up("mod");
    }
    expect(probeCount(app, `chat-link:${noticeUrl}`)).toBe(1);
    expect(probeCount(app, `browser-link:${noticeUrl}`)).toBe(1);
  });

  test("opens and closes a page answer using its disclosure and leaves declined pages plain", async () => {
    const app = await open();
    const toggle = "id:notice-page-answer-toggle";
    expect(app.texts()).toContain("Answer to Schema: B");
    expect(app.texts()).toContain("You declined Schema");
    expect(app.texts().join(" ")).not.toContain("openchamber-page-answer");
    expect(app.shows("id:notice-page-declined-toggle")).toBe(false);
    expect(app.accessibility(toggle)?.name).toBe("Show what the agent received");
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.name).toBe("Hide what the agent received");
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(false);
  });

  test("keeps each terminal script outcome and removes the wire envelope", async () => {
    const app = await open();
    const titles = [
      "Script finished", "Script finished (exit 1)", "Script finished (SIGTERM)",
      "Script finished (command interrupted)", "Script failed", "Script stopped",
    ];
    for (const title of titles) expect(app.texts()).toContain(title);
    expect(app.texts().join(" ")).toContain("line 1 line 2");
    expect(app.texts().join(" ")).not.toContain("background-result");
    expect(app.shows("id:notice-code-empty-toggle")).toBe(false);
    expect(app.shows("id:notice-code-empty-shell-toggle")).toBe(false);
  });

  test("translates shell labels while preserving the signal, kill reason, path and tail", async () => {
    const app = await open();
    const en = app.texts().join(" ");
    for (const label of ["Signal: SIGKILL", "Killed: timeout", "Full output: /tmp/out.log", "Logs: done"]) expect(en).toContain(label);
    await app.press("id:notice-uk");
    await app.waitUntil(() => app.texts().join(" ").includes("Сигнал: SIGKILL"));
    const uk = app.texts().join(" ");
    for (const label of ["Сигнал: SIGKILL", "Перервано: timeout", "Повний вивід: /tmp/out.log", "Logs: done"]) expect(uk).toContain(label);
    expect(uk).not.toContain("Full output");
  });

  test("a reported decision takes precedence over a completed turn and opens that child only", async () => {
    const app = await open();
    expect(app.texts().join(" ").replace(/[\u2068\u2069]/g, "")).toContain("Session needs a decision: Review the release");
    await app.press("id:report-decision-toggle");
    const openReport = "id:report-decision-open";
    expect(app.accessibility(openReport)?.name).toBe("Open session");
    await app.press(openReport);
    expect(probeCount(app, "open-session:ses_child:null")).toBe(1);
    await app.press("id:report-workflow-completed-toggle");
    expect(app.shows("id:report-workflow-completed-open")).toBe(false);
  });
});
