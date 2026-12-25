import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { answeredPage, formAnswer, frameId, messageReply, pick, receivedPageFrameStates } from "../../src/ui/received-page-frame.states";
import reactDark from "../../units/received-page-frame/react.dark.layout.json";
import reactLight from "../../units/received-page-frame/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const openCase = (name: string, params = {}) => openUnit("received-page-frame", {}, { frameCase: frameId(name), ...params });
const selector = (name: string, part: string) => `id:${frameId(name)}-${part}`;
const messages = (app: App, name: string): Array<{ type: string; locked?: string }> => JSON.parse(app.storage()[`${frameId(name)}:messages`] ?? "[]");
const requests = (app: App, name: string): unknown[] => JSON.parse(app.storage()[`${frameId(name)}:requests`] ?? "[]");
const request = (receivedId: string, { data, summary }: { data: unknown; summary: string }) => ({ receivedId, data, summary });
const lastResult = (app: App, name: string) => messages(app, name).filter(({ type }) => type === "submit-result").at(-1);
const turn = "openchamber-share-viewer";

async function expectAnswered(app: App, name: string, payload: { data: typeof pick.data; summary: string }) {
  const state = receivedPageFrameStates.find(({ id }) => id === frameId(name));
  if (!state) throw new Error(`Unknown case ${name}`);
  await app.waitUntil(() => app.storage()[`${state.id}:answered`] !== undefined);
  expect(requests(app, name)).toEqual([request(name, payload)]);
  expect(JSON.parse(app.storage()[`${state.id}:answered`])).toEqual(answeredPage(state, payload));
  expect(probeCount(app, `answered:${state.id}`)).toBe(1);
  expect(lastResult(app, name)).toEqual({ source: turn, type: "submit-result", ok: true, error: null });
}

function expectButton(app: App, target: string, name: string, disabled = false) {
  expect(app.accessibility(target)).toMatchObject({ role: "button", name, disabled });
}

describe("ReceivedPageFrame", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all frame, page and review boxes match React in ${scheme}`, async () => {
      const app = await openUnit("received-page-frame", { colorScheme: scheme, height: Math.ceil(react.root.height) });
      for (const { id, draft } of receivedPageFrameStates) {
        await app.waitFor(`id:${id}-page`);
        if (draft) await app.waitFor(`id:${id}-draft`);
        else expect(app.count(`id:${id}-draft`)).toBe(0);
        for (const part of ["frame", "", "page", ...(draft ? ["draft", "draft-label", "send", "edit"] : [])]) {
          const testID = part ? `${id}-${part}` : id;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React did not draw ${testID}`);
          const layout = app.layout(`id:${testID}`);
          expect(layout).not.toBeNull();
          expectReactBox({ id: expected?.testID, height: layout?.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: expected.background,
          });
          if (expected.text && (part === "draft-label" || part === "send" || part === "edit")) expect(app.texts()).toContain(expected.text);
        }
      }
    });
  }

  test("unverified answers ask for confirmation, Cancel or Escape refuse, and Send accepts", async () => {
    const app = await openCase("open");
    const unverified = selector("open", "unverified");
    const dialog = selector("open", "confirm-popup");
    await app.press(unverified);
    await app.waitFor(dialog);
    expect(app.accessibility("role:dialog[Send this answer?]")?.name).toBe("Send this answer?");
    expect(app.texts()).toContain(pick.summary);
    expectButton(app, selector("open", "confirm-decline"), "Cancel");
    expectButton(app, selector("open", "confirm-action"), "Send");
    await app.keyboard.press("return");
    await app.waitFor(dialog, { state: "gone" });
    expect(requests(app, "open")).toEqual([]);
    expect(lastResult(app, "open")).toEqual({ source: turn, type: "submit-result", ok: false, error: "The answer wasn't sent." });
    await app.press(unverified);
    await app.waitFor(dialog);
    await app.keyboard.press("escape");
    await app.waitFor(dialog, { state: "gone" });
    expect(requests(app, "open")).toEqual([]);
    await app.press(unverified);
    await app.waitFor(dialog);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await expectAnswered(app, "open", pick);
  });

  test("a message without the shell's token is not taken for an answer", async () => {
    const app = await openCase("open");
    await app.host.send(`${frameId("open")}:message`, { ...pick, token: "guess" });
    expect(lastResult(app, "open")).toBeUndefined();
    expect(requests(app, "open")).toEqual([]);
    await app.press(selector("open", "verified"));
    await expectAnswered(app, "open", pick);
  });

  test("a verified answer skips confirmation and returns the page supplied by the API", async () => {
    const app = await openCase("open");
    expect(app.accessibility(selector("open", "page"))?.name).toBe("Migration plan");
    await app.press(selector("open", "verified"));
    await expectAnswered(app, "open", pick);
    expect(app.shows(selector("open", "confirm-popup"))).toBe(false);
  });

  test("a live answer sends init only; reloading for a theme change carries that answer inline", async () => {
    const app = await openCase("open");
    await app.waitUntil(() => messages(app, "open").some(({ type }) => type === "init"));
    const pages = () => messages(app, "open").filter(({ type }) => type === "page");
    expect(pages()).toHaveLength(1);
    expect(pages()[0]?.locked).not.toContain("oc-share-answer");
    const answer = { pick: "b" };
    await app.host.send(`${frameId("open")}:answer`, answer);
    expect(pages()).toHaveLength(1);
    expect(messages(app, "open").at(-1)).toEqual({ source: turn, type: "init", wantsAnswer: false, locale: "en", answer });
    await app.setColorScheme("dark");
    await app.waitUntil(() => pages().length === 2);
    expect(pages().at(-1)?.locked).toContain('<script type="application/json" id="oc-share-answer">{"pick":"b"}</script>');
    expect(messages(app, "open").at(-1)).toEqual({ source: turn, type: "init", wantsAnswer: false, locale: "en", answer });
    await app.press(selector("open", "verified"));
    expect(lastResult(app, "open")).toMatchObject({ ok: false });
    expect(requests(app, "open")).toEqual([]);
  });

  test("an account answer is only a draft until Send answer", async () => {
    const app = await openCase("narrow");
    await app.waitFor(selector("narrow", "draft"));
    expect(app.texts()).toContain("Pick B");
    expect(requests(app, "narrow")).toEqual([]);
    expect(app.shows(selector("narrow", "confirm-popup"))).toBe(false);
    expectButton(app, selector("narrow", "send"), "Send answer");
    expectButton(app, selector("narrow", "edit"), "Edit");
    await app.press(selector("narrow", "send"));
    await expectAnswered(app, "narrow", pick);
    await app.waitFor(selector("narrow", "draft"), { state: "gone" });
  });

  test("Edit returns the answer to the page without sending it, including for an unverified draft", async () => {
    const app = await openCase("narrow");
    await app.waitFor(selector("narrow", "draft"));
    await app.press(selector("narrow", "edit"));
    expect(app.texts()).not.toContain("Pick B");
    await app.host.send(`${frameId("narrow")}:message`, { ...pick, verified: false });
    await app.waitFor(selector("narrow", "edit"));
    await app.press(selector("narrow", "edit"));
    expect(requests(app, "narrow")).toEqual([]);
    expect(lastResult(app, "narrow")).toEqual({ source: turn, type: "submit-result", ok: false, error: "Not sent. Change your answer and send it again." });
    expect(app.texts()).not.toContain("Pick B");
  });

  test("Tab moves from Technical details to Send and Edit; Enter sends and Space edits", async () => {
    const send = await openCase("narrow");
    await send.waitFor("text:Technical details");
    await send.keyboard.press("tab");
    await send.keyboard.press("tab");
    await send.keyboard.press("return");
    await expectAnswered(send, "narrow", pick);

    const edit = await openCase("narrow");
    await edit.waitFor("text:Technical details");
    await edit.keyboard.press("tab");
    await edit.keyboard.press("tab");
    await edit.keyboard.press("tab");
    await edit.keyboard.press("space");
    await edit.waitFor(selector("narrow", "draft"), { state: "gone" });
    expect(requests(edit, "narrow")).toEqual([]);
    expect(lastResult(edit, "narrow")).toMatchObject({ ok: false, error: "Not sent. Change your answer and send it again." });
  });

  test("form questions and answers show first; the signed payload stays under Technical details", async () => {
    const app = await openCase("form");
    await app.waitFor("text:Technical details");
    expect(app.texts()).toContain("Which color?");
    expect(app.texts()).toContain("Blue");
    expect(app.texts()).not.toContain("values");
    await app.press("text:Technical details");
    await app.waitFor("text:values");
    expect(app.texts()).toContain('{\n  "color": "Blue"\n}');
    await app.press("text:Technical details");
    await app.press(selector("form", "send"));
    await app.waitFor(selector("form", "posting"));
    expectButton(app, selector("form", "send"), "Send answer", true);
    expectButton(app, selector("form", "edit"), "Edit", true);
    await expect(app.press(selector("form", "edit"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.host.send(`${frameId("form")}:finish`, null);
    await expectAnswered(app, "form", formAnswer);
  });

  test("a message sends the reply shown in the review and discards the page's claimed summary", async () => {
    const app = await openCase("message");
    await app.waitFor(selector("message", "draft"));
    expect(app.texts()).toContain(messageReply);
    expect(app.texts()).not.toContain("Pizza");
    await app.press(selector("message", "send"));
    await expectAnswered(app, "message", { data: { reply: messageReply }, summary: messageReply });
  });

  test("validation disables Send and leaves Edit available", async () => {
    for (const name of ["invalid", "long-summary", "large-data"]) {
      const app = await openCase(name);
      await app.waitFor(selector(name, "draft"));
      expectButton(app, selector(name, "send"), "Send answer", true);
      expectButton(app, selector(name, "edit"), "Edit");
      await expect(app.press(selector(name, "send"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(requests(app, name)).toEqual([]);
    }
  });

  test("failed reviewed sends clear the draft and hand the specific error back", async () => {
    const app = await openCase("form");
    await app.waitFor(selector("form", "send"));
    await app.press(selector("form", "send"));
    await app.waitFor(selector("form", "posting"));
    await app.host.send(`${frameId("form")}:finish`, "Offline");
    await app.waitFor(selector("form", "draft"), { state: "gone" });
    expect(requests(app, "form")).toEqual([request("form", formAnswer)]);
    expect(lastResult(app, "form")).toEqual({ source: turn, type: "submit-result", ok: false, error: "Offline" });
    expect(probeCount(app, `answered:${frameId("form")}`)).toBe(0);
  });

  test("a missing send API refuses with the localized fallback", async () => {
    const app = await openCase("open", { withoutApi: "true" });
    await app.press(selector("open", "verified"));
    expect(lastResult(app, "open")).toEqual({ source: turn, type: "submit-result", ok: false, error: "The answer wasn't sent." });
    expect(probeCount(app, `answered:${frameId("open")}`)).toBe(0);
  });

  test("the RTL case sends the locale to the page and translates the review controls", async () => {
    const app = await openCase("rtl", { frameLocale: "ar" });
    await app.waitFor(selector("rtl", "draft"));
    expect(app.accessibility(selector("rtl", "page"))?.name).toBe("خطة ترحيل الشريط الجانبي");
    expectButton(app, selector("rtl", "send"), "إرسال الإجابة");
    expect(messages(app, "rtl").at(-1)).toEqual({ source: turn, type: "init", wantsAnswer: true, locale: "ar" });
  });
});
