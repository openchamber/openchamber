import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { workflowsPanelSaved, workflowsPanelSession } from "../../src/ui/workflows-panel.states";
import reactDark from "../../units/workflows-panel/react.dark.layout.json";
import reactLight from "../../units/workflows-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "workflows-panel";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });

type ReferenceRow = { testID?: string; bounds: { width: number; height: number }; background?: string | null; text?: string | null };

describe("Workflows panel", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`wide panel matches the React frame and sidebar control in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const id of [`${unit}-wide`, `${unit}-wide-lead`]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((row: ReferenceRow) => row.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      const title = workflowsPanelSaved.name;
      expect(app.texts()).toContain(title);
      expect(reference.nodes.some((row: ReferenceRow) => row.text?.includes(title))).toBe(true);
    });
  }

  test("wide navigation is hideable while narrow and touch navigation uses Back", async () => {
    const wide = await openCase("wide");
    const lead = target("wide-lead");
    expect(wide.accessibility(lead)?.role).toBe("button");
    expect(wide.accessibility(lead)?.pressed).toBe("true");
    expect(wide.accessibility(lead)?.name).toBe(t("workflows.panel.nav.hideList"));
    expect(wide.count(target("wide-sidebar"))).toBe(1);
    await wide.press(lead);
    expect(wide.accessibility(lead)?.name).toBe(t("workflows.panel.nav.showList"));
    expect(wide.count(target("wide-sidebar"))).toBe(0);
    await wide.press(lead);
    expect(wide.count(target("wide-sidebar"))).toBe(1);
    for (const part of ["narrow", "mobile"]) {
      const app = await openCase(part);
      const back = target(`${part}-lead`);
      expect(app.accessibility(back)?.name).toBe(t("workflows.panel.nav.back"));
      await app.press(back);
      expect(app.count(target(`${part}-navigator`))).toBe(1);
      expect(app.count(target(`${part}-run`))).toBe(0);
      expect(probeCount(app, `${unit}-${part}:screen:{"scope":"/workspace/${part}","next":{"kind":"list"}}`)).toBe(1);
    }
  });

  test("the saved-only scope opens the list and can enter the saved workflow page", async () => {
    const part = "saved-list-fallback";
    const app = await openCase(part);
    expect(app.count(target(`${part}-navigator`))).toBe(1);
    await app.press(target(`${part}-navigator-saved-release-notes-open`));
    expect(app.texts()).toContain(workflowsPanelSaved.description);
    expect(probeCount(app, `${unit}-${part}:screen:{"scope":"/workspace/${part}","next":{"kind":"saved","name":"release-notes"}}`)).toBe(1);
  });

  test("starting a saved workflow targets the visible session or opens the new owner", async () => {
    for (const part of ["saved", "saved-ownerless"]) {
      const app = await openCase(part);
      await app.press(target(`${part}-saved-run`));
      const ownerless = part === "saved-ownerless";
      const note = t(ownerless ? "workflows.panel.saved.confirmNew" : "workflows.panel.saved.confirmHere");
      await app.waitFor(target(`${part}-request-popup`));
      expect(app.texts()).toContain(note);
      if (ownerless) await app.type(target(`${part}-request-arg-tag-control`), "v2");
      await app.press(target(`${part}-request-confirm`));
      const args = ownerless ? { tag: "v2" } : undefined;
      const directory = `/workspace/${part}`;
      const started = { directory, scriptDirectory: directory, sessionId: ownerless ? null : workflowsPanelSession, name: "release-notes", args };
      expect(probeCount(app, `${unit}-${part}:start:${JSON.stringify(started)}`)).toBe(1);
      if (ownerless) expect(probeCount(app, `${unit}-${part}:session:{"sessionId":"ses_new_workflow","directory":"/workspace/${part}"}`)).toBe(1);
    }
  });

  test("Run again explains which script will run and forwards prior args", async () => {
    const path = ".openchamber/workflows/release-notes.js";
    for (const [version, note] of [
      ["same", t("workflows.panel.runDialog.versionSame", { path })],
      ["changed", t("workflows.panel.runDialog.versionChanged", { path })],
      ["missing", t("workflows.panel.runDialog.versionMissing", { path })],
      ["script", t("workflows.panel.runDialog.versionScript")],
    ] as const) {
      const part = `run-again-${version}`;
      const app = await openCase(part);
      await app.press(target(`${part}-run-again`));
      await app.waitFor(target(`${part}-request-popup`));
      expect(app.texts()).toContain(note);
      const hasArguments = version === "same" || version === "changed";
      if (hasArguments) expect(app.value(target(`${part}-request-arg-tag-control`))).toBe("v1");
      await app.press(target(`${part}-request-confirm`));
      const input = { runId: "own", scriptDirectory: `/workspace/${part}`, args: hasArguments ? { tag: "v1" } : undefined };
      expect(probeCount(app, `${unit}-${part}:rerun:${JSON.stringify(input)}`)).toBe(1);
    }
  });

  test("decline dispatches the pending run and holds both approval buttons in flight", async () => {
    const app = await openCase("approval");
    const approve = target("approval-run-approve");
    const decline = target("approval-run-decline");
    expect(app.accessibility(approve)?.name).toBe(t("chat.workflow.action.run"));
    expect(app.accessibility(decline)?.name).toBe(t("chat.workflow.action.decline"));
    await app.press(decline);
    expect(probeCount(app, `${unit}-approval:action:{"runId":"approval-run","action":"decline"}`)).toBe(1);
    expect(app.accessibility(approve)?.disabled).toBe(true);
    expect(app.accessibility(decline)?.disabled).toBe(true);
    await app.press(target("approval-finish"));
    await app.waitUntil(() => app.enabled(approve) && app.enabled(decline));
  });

  test("revealing the same run returns from Script to its open question", async () => {
    const app = await openCase("question");
    const script = target("question-run-script");
    const progress = target("question-run-progress");
    await app.press(script);
    expect(app.accessibility(script)?.selected).toBe(true);
    await app.press(target("question-reveal"));
    expect(app.accessibility(progress)?.selected).toBe(true);
    expect(app.accessibility(script)?.selected).toBe(false);
  });
});
