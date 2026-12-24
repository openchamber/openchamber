import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { FORM_SESSION, formDockStates } from "../../src/ui/form-dock.states";
import reactDark from "../../units/form-dock/react.dark.layout.json";
import reactLight from "../../units/form-dock/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const open = (state: string) => openUnit("form-dock", {}, { state });
const ids = ["dock-open", "dock-open-toggle", "dock-open-step-0", "dock-open-step-1", "dock-open-next", "dock-open-dismiss"];

describe("FormDock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the open dock matches React's measured controls in ${scheme}`, async () => {
      const app = await openUnit("form-dock", { colorScheme: scheme });
      for (const id of ids) {
        const node = react.nodes.find((candidate: { testID: string | null }) => candidate.testID === id);
        if (!node) throw new Error(`No React layout for ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("an empty or hidden dock draws no controls; each other mode draws a panel", async () => {
    for (const state of formDockStates) {
      const app = await open(state.id);
      expect(app.count(`id:${state.id}`)).toBe(state.hidden || (state.forms.length === 0 && !state.recovery) ? 0 : 1);
    }
  });

  test("the pointer reveals the form's own waiting block", async () => {
    const app = await open("dock-pointer");
    const button = app.accessibility("id:dock-pointer-reveal");
    expect({ role: button?.role, label: button?.label }).toEqual({ role: "button", label: t("chat.formDock.showInChatAria") });
    await app.press("id:dock-pointer-reveal");
    await app.waitUntil(() => Boolean(app.storage().revealed));
    expect(JSON.parse(app.storage().revealed)).toEqual({ sessionID: FORM_SESSION, blockId: `${FORM_SESSION}/form-1` });
  });

  test("reply requires every visible answer and submits the form's values", async () => {
    const app = await open("dock-open");
    await app.press("id:dock-open-next");
    expect(app.accessibility("id:dock-open-submit")?.disabled).toBe(true);
    expect(app.storage().reply).toBeUndefined();
    expect(app.accessibility("id:dock-open-step-1")?.selected).toBe(true);
    await app.press("id:dock-open-back");
    await app.press("id:dock-open-color-option-0");
    await app.press("id:dock-open-next");
    await app.type("id:dock-open-note-text", "The note");
    await app.press("id:dock-open-submit");
    await app.waitUntil(() => Boolean(app.storage().reply));
    expect(JSON.parse(app.storage().reply)).toEqual({ sessionID: FORM_SESSION, formID: "form-1", answer: { color: "red", note: "The note" } });
  });

  test("a form refresh preserves its draft and a runtime switch has its own draft", async () => {
    const app = await open("dock-disabled");
    await app.type("id:dock-disabled-note-text", "Answer for A");
    await app.keyboard.press("ctrl+e");
    await app.waitUntil(() => app.storage()["draft-a"]?.includes("Answer for A") === true);
    await app.keyboard.press("ctrl+b");
    await app.waitUntil(() => Boolean(app.storage()["draft-b"]));
    expect(JSON.parse(app.storage()["draft-b"]).values.note.text).toBe("");
    await app.type("id:dock-disabled-note-text", "Answer for B");
    await app.keyboard.press("ctrl+b");
    expect(JSON.parse(app.storage()["draft-a"]).values.note.text).toBe("Answer for A");
    expect(JSON.parse(app.storage()["draft-b"]).values.note.text).toBe("Answer for B");
  });

  test("typing keeps the field focused through every key and a refresh of the form", async () => {
    const app = await open("dock-disabled");
    await app.type("id:dock-disabled-note-text", "a");
    await app.keyboard.press("b");
    await app.keyboard.press("ctrl+e");
    for (const key of ["c", "d"]) await app.keyboard.press(key);
    await app.waitUntil(() => app.storage()["draft-a"]?.includes("abcd") === true);
  });

  test("a failed dismissal says it can be tried again", async () => {
    const app = await openUnit("form-dock", {}, { state: "dock-disabled", cancel: "fails" });
    await app.press("id:dock-disabled-dismiss");
    await app.waitUntil(() => app.texts().includes(t("chat.formCard.cancelFailed")));
    expect(app.texts()).toContain(t("chat.formCard.tryAgain"));
    expect(app.count("id:dock-disabled")).toBe(1);
  });

  test("reading collapses automatically; a user collapse survives reading", async () => {
    const app = await open("dock-open");
    await app.keyboard.press("ctrl+r");
    expect(app.accessibility("id:dock-open-toggle")?.expanded).toBe(false);
    expect(app.count("id:dock-open-next")).toBe(0);
    await app.keyboard.press("ctrl+r");
    expect(app.accessibility("id:dock-open-toggle")?.expanded).toBe(true);
    await app.press("id:dock-open-toggle");
    await app.keyboard.press("ctrl+r");
    await app.keyboard.press("ctrl+r");
    expect(app.accessibility("id:dock-open-toggle")?.expanded).toBe(false);
    expect(app.count("id:dock-open-next")).toBe(0);
  });

  test("dismissing a deferred question clears it without a reply", async () => {
    const app = await open("dock-deferred");
    expect(app.texts()).toContain(t("chat.formCard.deferredNotice"));
    await app.press("id:dock-deferred-dismiss");
    await app.waitUntil(() => Boolean(app.storage()["cancel-recovered"]));
    expect(JSON.parse(app.storage()["cancel-recovered"])).toEqual({ sessionID: FORM_SESSION, formID: "form-note" });
    expect(app.count("id:dock-deferred")).toBe(0);
    expect(app.storage().reply).toBeUndefined();
  });

  test("on a phone the crowded header keeps the toggle's 36 px, so no step covers its arrow", async () => {
    const app = await openUnit("form-dock", { platform: "ios", width: 390, height: 844 }, { state: "dock-crowded" });
    const toggle = app.layout("id:dock-crowded-toggle");
    const step = app.layout("id:dock-crowded-step-0");
    if (!toggle || !step) throw new Error("The crowded header is not drawn");
    expect(toggle.width).toBe(36);
    expect(step.x).toBeGreaterThanOrEqual(toggle.x + 36);
    expect(app.texts()).toContain(t("chat.formDock.progress", { current: "1", total: "5" }));
  });
});
