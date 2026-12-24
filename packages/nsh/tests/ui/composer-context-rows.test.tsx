import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerContextRowsStates, SCREENSHOT_FILE } from "../../src/ui/composer-context-rows.states";
import reactDark from "../../units/composer-context-rows/react.dark.layout.json";
import reactLight from "../../units/composer-context-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...composerContextRowsStates];
const base = "composer-context-rows-base";
const row = (state: string, draft: string, part?: string) => `id:${state}-row-${draft}${part ? `-${part}` : ""}`;

describe("ComposerContextRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-context-rows", { colorScheme: scheme });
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
    const app = await openUnit("composer-context-rows");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      if (node.testID?.endsWith("-editor")) expect(app.value(`id:${node.testID}`)).toBe(node.text);
      else expect(texts).toContain(node.text);
    }
  });

  test("without a target or drafts nothing is drawn", async () => {
    const app = await openUnit("composer-context-rows");
    expect(app.count("id:composer-context-rows-empty")).toBe(0);
  });

  test("each source names itself and shows where it points", async () => {
    const app = await openUnit("composer-context-rows");
    expect(app.accessibility(row(base, "diff"))?.name).toBe("Comment on session.ts, lines 12-18");
    expect(app.accessibility(row(base, "diff", "snippet"))?.name).toBe("session.ts:12-18");
    expect(app.accessibility(row(base, "quote"))?.name).toBe("Comment on guide.md, line 3");
    expect(app.accessibility(row(base, "quote", "snippet"))?.name).toBe("guide.md:3");
    expect(app.accessibility(row(base, "quote", "placeholder"))?.name).toBe("Add an optional comment...");
    expect(app.accessibility(row(base, "terminal", "snippet"))?.name).toBe("Terminal 1, lines 4-9");
    expect(app.count(row(base, "terminal", "placeholder"))).toBe(0);
    expect(app.accessibility(row(base, "chat"))?.name).toBe("Quoted from an earlier message");
    expect(app.accessibility(row(base, "chat", "snippet"))?.name).toBe("Use the shared helper instead of a local copy.");
    for (const draft of ["diff", "quote", "terminal", "chat"]) {
      expect(app.accessibility(row(base, draft))?.role).toBe("button");
      expect(app.accessibility(row(base, draft))?.expanded).toBe(false);
      expect(app.accessibility(row(base, draft, "remove"))?.name).toBe("Remove");
    }
  });

  test("a whole-file comment, a selection without lines, a plan line and a quote without its message name themselves as React does", async () => {
    const app = await openUnit("composer-context-rows");
    const sources = "composer-context-rows-sources";
    expect(app.accessibility(row(sources, "whole-file"))?.name).toBe("Comment on session.ts");
    expect(app.accessibility(row(sources, "whole-file", "snippet"))?.name).toBe("session.ts");
    expect(app.accessibility(row(sources, "selection"))?.name).toBe("Selection from guide.md");
    expect(app.accessibility(row(sources, "selection", "snippet"))?.name).toBe("guide.md");
    expect(app.accessibility(row(sources, "plan"))?.name).toBe("Comment on release.md, line 7");
    expect(app.accessibility(row(sources, "plan", "snippet"))?.name).toBe("release.md:7");
    expect(app.accessibility(row(sources, "loose-quote"))?.name).toBe("Quoted from an earlier message");
    expect(app.count(row(sources, "loose-quote", "reveal"))).toBe(0);
    await app.press(row(sources, "plan"));
    expect(app.count(row(sources, "plan", "source"))).toBe(0);
    expect(app.shows(row(sources, "plan", "title"))).toBe(true);
    await app.press(row(sources, "whole-file"));
    expect(app.accessibility(row(sources, "whole-file", "source"))?.name).toBe("Open file");
  });

  test("Return on the focused row opens it, and Return on its header closes it", async () => {
    const app = await openUnit("composer-context-rows");
    const sources = "composer-context-rows-sources";
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.accessibility(row(sources, "whole-file", "header"))?.expanded).toBe(true);
    expect(app.accessibility(row(sources, "plan"))?.expanded).toBe(false);
    for (let step = 0; step < 3; step += 1) await app.keyboard.press("shift+tab");
    await app.keyboard.press("return");
    expect(app.count(row(sources, "whole-file", "header"))).toBe(0);
  });

  test("more than four rows fold behind a count that shows them all and back", async () => {
    const app = await openUnit("composer-context-rows");
    const folded = "composer-context-rows-folded";
    expect(app.count(row(folded, "pr-comment"))).toBe(0);
    expect(app.accessibility(`id:${folded}-more`)?.name).toBe("+2 more");
    await app.press(`id:${folded}-more`);
    expect(app.count(row(folded, "pr-comment"))).toBe(1);
    expect(app.accessibility(row(folded, "pr-check"))?.name).toBe("Failed GitHub PR check (lint)");
    expect(app.accessibility(row(folded, "pr-comment"))?.name).toBe("GitHub PR comment (#128)");
    expect(app.accessibility(`id:${folded}-more`)?.name).toBe("Show less");
    await app.press(`id:${folded}-more`);
    expect(app.count(row(folded, "pr-check"))).toBe(0);
    expect(app.count(`id:${base}-more`)).toBe(0);
  });

  test("a press opens a row with its quote and comment, and its header closes it", async () => {
    const app = await openUnit("composer-context-rows");
    await app.press(row(base, "diff"));
    expect(app.accessibility(row(base, "diff", "header"))?.expanded).toBe(true);
    expect(app.shows(row(base, "diff", "quote"))).toBe(true);
    expect(app.shows(row(base, "diff", "editor"))).toBe(true);
    await app.press(row(base, "terminal"));
    expect(app.count(row(base, "diff", "header"))).toBe(0);
    expect(app.shows(row(base, "terminal", "quote"))).toBe(true);
    expect(app.count(row(base, "terminal", "editor"))).toBe(0);
    await app.press(row(base, "terminal", "header"));
    expect(app.count(row(base, "terminal", "header"))).toBe(0);
    expect(app.accessibility(row(base, "terminal"))?.expanded).toBe(false);
  });

  test("remove drops the draft once", async () => {
    const app = await openUnit("composer-context-rows");
    await app.press(row(base, "quote", "remove"));
    expect(probeCount(app, `${base}:removeDraft:quote`)).toBe(1);
    expect(app.count(row(base, "quote"))).toBe(0);
  });

  test("a chat quote reveals its source message and focuses its mark on hover", async () => {
    const app = await openUnit("composer-context-rows");
    await app.hover(row(base, "chat"));
    expect(probeCount(app, `${base}:focusMark:chat`)).toBeGreaterThan(0);
    expect(app.accessibility(row(base, "chat", "reveal"))?.name).toBe("Show in the original message");
    await app.press(row(base, "chat", "reveal"));
    expect(probeCount(app, `${base}:reveal:msg_reply`)).toBe(1);
    expect(app.count(row(base, "diff", "reveal"))).toBe(0);
  });

  test("an openable source opens from the open row's title, and from the row itself on a phone", async () => {
    const app = await openUnit("composer-context-rows");
    await app.press(row(base, "diff"));
    expect(app.accessibility(row(base, "diff", "source"))?.name).toBe("Open file");
    await app.press(row(base, "diff", "source"));
    expect(probeCount(app, `${base}:openSource:diff`)).toBe(1);

    const mobile = "composer-context-rows-mobile";
    expect(app.count(row(mobile, "diff", "snippet"))).toBe(0);
    await app.press(row(mobile, "diff", "source"));
    expect(probeCount(app, `${mobile}:openSource:diff`)).toBe(1);
    expect(app.count(row(mobile, "chat", "snippet"))).toBe(0);
    expect(app.count(row(mobile, "chat", "source"))).toBe(0);
    expect(app.shows(row(mobile, "terminal", "snippet"))).toBe(true);
  });

  test("a draft being composed opens with its editor while the surface is active", async () => {
    const app = await openUnit("composer-context-rows");
    const composing = "composer-context-rows-composing";
    expect(app.accessibility(row(composing, "composing", "header"))?.expanded).toBe(true);
    expect(app.shows(row(composing, "composing", "editor"))).toBe(true);
    expect(app.accessibility(row(composing, "quote"))?.expanded).toBe(false);
  });

  test("a screenshot shows on the row, opens as an attachment and can be removed on its own", async () => {
    const app = await openUnit("composer-context-rows");
    const shot = "composer-context-rows-screenshot";
    expect(app.shows(row(shot, "annotation", "screenshot-icon"))).toBe(true);
    await app.press(row(shot, "annotation"));
    expect(app.accessibility(row(shot, "annotation", "screenshot-chip"))?.name).toBe(SCREENSHOT_FILE);
    await app.press(row(shot, "annotation", "screenshot-chip"));
    expect(probeCount(app, `${shot}:openAttachment:${SCREENSHOT_FILE}`)).toBe(1);
    expect(app.accessibility(row(shot, "annotation", "remove-screenshot"))?.name).toBe("Remove screenshot");
    await app.press(row(shot, "annotation", "remove-screenshot"));
    expect(probeCount(app, `${shot}:updateDraft:annotation`)).toBe(1);
    expect(probeCount(app, `${shot}:removeAttachedFile:file-annotation-1`)).toBe(1);
    expect(app.count(row(shot, "annotation", "screenshot"))).toBe(0);
  });
});
