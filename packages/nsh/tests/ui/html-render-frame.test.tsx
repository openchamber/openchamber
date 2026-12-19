import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { clampFrameHeight } from "../../src/ui/html-render-frame";
import { ANSWER_TEXT, FRAME_UNIT, PAGE_TEXT, TITLE, frameState, makePart } from "../../src/ui/html-render-frame.states";
import reactDark from "../../units/html-render-frame/react.dark.layout.json";
import reactLight from "../../units/html-render-frame/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:${FRAME_UNIT}-${part}`;
const open = (state?: string) => openUnit(state ? `${FRAME_UNIT}-${state}` : FRAME_UNIT);
const part = (state: string) => makePart(frameState(`${FRAME_UNIT}-${state}`));

describe("ShownPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the page frame matches React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(FRAME_UNIT, { colorScheme: scheme });
      for (const part of ["frame", "document"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${FRAME_UNIT}-${part}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(id(part))?.height, fill: app.viewStyle(id(part))?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      expect(app.texts()).toContain(PAGE_TEXT);
    });
  }

  test("the frame clamps the height to the same finite range as React", () => {
    expect([-4, 48, 73.2, 500000, Number.NaN].map(clampFrameHeight)).toEqual([48, 48, 74, 20000, 48]);
  });

  test("fullscreen opens a named dialog, preserves page content, and Escape closes", async () => {
    const app = await open();
    await app.hover(id("frame"));
    expect(app.accessibility(id("fullscreen"))).toMatchObject({ role: "button", label: "Open full screen" });
    await app.press(id("fullscreen"));
    expect(app.count("role:dialog")).toBe(1);
    expect(app.texts()).toContain(TITLE);
    expect(app.count(id("fullscreen-document"))).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count("role:dialog")).toBe(0);
    expect(app.count(id("document"))).toBe(1);
  });

  test("download sends the displayed title and original page to the host", async () => {
    const app = await open();
    await app.hover(id("frame"));
    expect(app.accessibility(id("download"))).toMatchObject({ role: "button", label: "Download as HTML" });
    await app.press(id("download"));
    expect(probeCount(app, `download:${TITLE}:true`)).toBe(1);
  });

  test("mobile hides the toolbar and VS Code hides download and annotation", async () => {
    const mobile = await open("mobile");
    expect(mobile.count(id("fullscreen"))).toBe(0);
    expect(mobile.count(id("download"))).toBe(0);
    const code = await open("vscode");
    expect(code.count(id("fullscreen"))).toBe(1);
    expect(code.count(id("download"))).toBe(0);
    expect(code.count(id("annotate"))).toBe(0);
  });

  test("a refused call draws no page, and a loading image does not open a blank fullscreen", async () => {
    const refused = await open("refused");
    expect(refused.count(`id:${FRAME_UNIT}`)).toBe(0);
    const loading = await open("loading");
    expect(loading.texts()).toContain("Loading images");
    expect(loading.count(id("document"))).toBe(0);
    expect(loading.count(id("fullscreen"))).toBe(0);
  });

  test("an inline page answer forwards its session, call, summary and structured data", async () => {
    const app = await open("inline-decline");
    const { sessionID: sessionId, callID: callId } = part("inline-decline");
    expect(app.count(id("decline"))).toBe(0);
    expect(app.count(id("document-decline"))).toBe(1);
    await app.press(id("document-answer"));
    await app.waitUntil(() => app.texts().includes(`Answered: ${ANSWER_TEXT}`));
    expect(probeCount(app, `answer:${JSON.stringify({ sessionId, callId, summary: ANSWER_TEXT, data: { layout: "b" } })}`)).toBe(1);
  });

  test("a page without an inline button offers Decline under the frame", async () => {
    const app = await open("waiting");
    const { sessionID: sessionId, callID: callId } = part("waiting");
    expect(app.accessibility(id("decline"))).toMatchObject({ role: "button", label: "Decline" });
    await app.press(id("decline"));
    await app.waitUntil(() => app.texts().includes("Declined"));
    expect(probeCount(app, `answer:${JSON.stringify({ sessionId, callId, declined: true })}`)).toBe(1);
  });

  test("answering with just a note sends a trimmed note and no other fields", async () => {
    const app = await open("waiting");
    const { sessionID: sessionId, callID: callId } = part("waiting");
    await app.press(id("note-toggle"));
    await app.type(id("note-input-field"), "  Looks good  ");
    await app.press(id("note-send"));
    await app.waitUntil(() => app.texts().some((line) => line.includes("Answered:") && line.includes("Looks good")));
    expect(probeCount(app, `answer:${JSON.stringify({ sessionId, callId, summary: "Note: Looks good", data: { note: "Looks good" } })}`)).toBe(1);
  });

  test("a failed decline keeps the page waiting, and a disconnected page disables Decline", async () => {
    const app = await open("rejected");
    await app.press(id("decline"));
    await app.waitUntil(() => app.texts().includes("Fixture rejected the answer"));
    expect(app.accessibility(id("decline"))?.disabled).toBe(false);
    expect(app.texts()).toContain("Waiting for your answer on the page");
    const offline = await open("offline");
    expect(offline.accessibility(id("decline"))?.disabled).toBe(true);
  });

  test("blocking waits reveal their frame but Answer Later does not block the turn", async () => {
    const app = await open("waiting");
    expect(probeCount(app, `waiting:${part("waiting").id}`)).toBeGreaterThan(0);
    const later = await open("later");
    expect(later.count(id("decline"))).toBe(1);
    expect(probeCount(later, `waiting:${part("later").id}`)).toBe(0);
  });

  test("a script error on a waiting page is reported once, and a failed report leaves Decline", async () => {
    const broken = await open("script-error");
    const { sessionID: sessionId, callID: callId } = part("script-error");
    await broken.waitUntil(() => broken.texts().includes("Sent back to the agent to fix"));
    expect(probeCount(broken, `answer:${JSON.stringify({ sessionId, callId, notDrawn: ["Fixture script failed"] })}`)).toBe(1);
    expect(broken.count(id("document"))).toBe(0);
    const failed = await open("report-failure");
    expect(failed.count(id("not-drawn"))).toBe(1);
    await failed.waitUntil(() => failed.accessibility(id("decline"))?.disabled === false);
    expect(failed.texts()).toContain("Waiting for your answer on the page");
  });
});
