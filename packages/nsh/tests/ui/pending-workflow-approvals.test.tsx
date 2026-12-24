import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { APPROVALS_UNIT, DIRECTORY, SESSION } from "../../src/ui/pending-workflow-approvals.states";
import reactDark from "../../units/pending-workflow-approvals/react.dark.layout.json";
import reactLight from "../../units/pending-workflow-approvals/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const id = (suffix: string) => `id:${APPROVALS_UNIT}-${suffix}`;
const open = (state?: string) => openUnit(state ? `${APPROVALS_UNIT}-${state}` : APPROVALS_UNIT);

describe("PendingWorkflowApprovals", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the footer and both cards match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(APPROVALS_UNIT, { colorScheme: scheme });
      for (const testID of [APPROVALS_UNIT, `${APPROVALS_UNIT}-first`, `${APPROVALS_UNIT}-second`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) if (node.text) expectReactText(app.texts(), node.text);
    });
  }

  test("cards stand 8 px apart, with 8 px around them outside the column and React's side inset, in every width and direction", async () => {
    for (const state of ["", "narrow", "rtl", "uk"]) {
      const app = await open(state || undefined);
      await app.waitUntil(() => app.count(`id:${APPROVALS_UNIT}`) === 1);
      const [frame, column, first, second] = ["id:fixture", `id:${APPROVALS_UNIT}`, id("first"), id("second")].map((selector) => app.layout(selector));
      if (!frame || !column || !first || !second) throw new Error(`${state || "default"}: the cards are not drawn`);
      expect({
        above: first.y - column.y, between: second.y - (first.y + first.height), below: column.y + column.height - (second.y + second.height),
        outsideAbove: column.y - frame.y, outsideBelow: frame.y + frame.height - (column.y + column.height),
        side: Math.round(first.x - column.x),
      }).toEqual({ above: 0, between: 8, below: 0, outsideAbove: 8, outsideBelow: 8, side: state === "narrow" ? 16 : 22 });
    }
    const one = await open("one-missing");
    expect(one.layout(`id:${APPROVALS_UNIT}`)?.height).toBe(one.layout(id("second"))?.height);
  });

  test("shows each missing approval but not a run already shown by its proposing call", async () => {
    const empty = await open("empty");
    expect(empty.count(`id:${APPROVALS_UNIT}`)).toBe(0);
    const one = await open("one-missing");
    expect(one.count(id("first"))).toBe(0);
    expect(one.count(id("second"))).toBe(1);
    expect(one.texts()).toContain("Workflow second");
    const none = await open("all-deduplicated");
    expect(none.count(`id:${APPROVALS_UNIT}`)).toBe(0);
  });

  test("nonempty live parts override history; an empty live array keeps the snapshot", async () => {
    for (const state of ["live-parts", "empty-live-fallback"]) {
      const app = await open(state);
      expect(app.count(id("first"))).toBe(0);
      expect(app.count(id("second"))).toBe(1);
    }
  });

  test("a live proposal cedes its footer, a declined run disappears, and a session switch clears the old approvals", async () => {
    const app = await open("live-transition");
    expect(app.count(id("first"))).toBe(1);
    expect(app.count(id("second"))).toBe(1);
    await app.press("id:publish-live-proposal");
    expect(app.count(id("first"))).toBe(0);
    expect(app.count(id("second"))).toBe(1);
    await app.press("id:settle-second-approval");
    expect(app.count(id("second"))).toBe(0);
    await app.press("id:switch-approval-session");
    expect(app.count(`id:${APPROVALS_UNIT}`)).toBe(0);
  });

  test("panel questions appear in VS Code; chat questions appear everywhere; answered questions and declined runs disappear", async () => {
    const chat = await open("chat-question");
    expect(chat.count(id("chat-question"))).toBe(1);
    const panel = await open("panel-question");
    expect(panel.count(id("panel-question"))).toBe(0);
    const vscode = await open("vscode-question");
    expect(vscode.count(id("panel-question"))).toBe(1);
    expect(vscode.accessibility(id("panel-question-name"))?.role).not.toBe("button");
    const answered = await open("answered");
    expect(answered.count(`id:${APPROVALS_UNIT}`)).toBe(0);
    const declined = await open("declined");
    expect(declined.count(`id:${APPROVALS_UNIT}`)).toBe(0);
  });

  test("child approvals are shown even when the owning session has no card of its own", async () => {
    const app = await open("child");
    expect(app.count(`id:${APPROVALS_UNIT}`)).toBe(0);
    expect(app.texts()).toContain("Workflow child");
    expect(app.texts().some((text) => text.includes("Supporting research"))).toBe(true);
  });

  test("a name opens its own run with the right session and directory", async () => {
    const app = await open();
    const name = id("first-name");
    expect(app.accessibility(name)?.role).toBe("button");
    expect(app.accessibility(name)?.label).toContain("Workflow first");
    await app.press(name);
    expect(probeCount(app, `panel:${DIRECTORY}:${SESSION}:first`)).toBe(1);
  });

  test("approving and declining affect just the pressed run", async () => {
    const app = await open();
    await app.press(id("first-approve"));
    expect(probeCount(app, `action:${SESSION}:first:approve`)).toBe(1);
    expect(app.count(id("first"))).toBe(0);
    expect(app.count(id("second"))).toBe(1);
    await app.press(id("second-decline"));
    expect(probeCount(app, `action:${SESSION}:second:decline`)).toBe(1);
    expect(app.count(`id:${APPROVALS_UNIT}`)).toBe(0);
  });
});
