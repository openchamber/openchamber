import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { wholeFileCases, wholeFileDraftText } from "../../src/ui/use-whole-file-comment.states";
import reactDark from "../../units/use-whole-file-comment/react.dark.layout.json";
import reactLight from "../../units/use-whole-file-comment/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-whole-file-comment";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, {}, { case: `${unit}-${part}` });
const assist = (key: "review.action.attach" | "review.action.addToReview" | "inlineComment.actions.editComment" | "inlineComment.actions.deleteComment") => `label:${t(key)}`;

// The test font is wider than React's, so the one-line notice gets a frame that much wider.
const WIDE = { [`${unit}-review-unavailable-width`]: "440" };

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("whole-file comments", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each named panel has the React height and fill in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme }, WIDE);
      for (const { id } of wholeFileCases) {
        const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === id);
        expect(row).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: row?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: row?.background });
      }
      const unavailable = t("review.threadsUnavailable");
      expect(app.texts()).toContain(unavailable);
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(unavailable))).toBe(true);
    });
  }

  test("the named toggle works by keyboard and Escape discards the open editor", async () => {
    const app = await openCase("empty");
    expect(app.count(target("empty-cards"))).toBe(0);
    const toggle = target("empty-toggle");
    expect(app.accessibility(toggle)?.role).toBe("button");
    expect(app.accessibility(toggle)?.name).toBe(t("inlineComment.actions.commentOnFile"));
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(toggle)?.pressed).toBe("true");
    const field = app.accessibility("label:src/empty.ts");
    expect(field?.name).toBe("src/empty.ts");
    if (!headless(app)) expect(field?.role).toBe("textbox");
    expect(app.accessibility(assist("review.action.attach"))?.disabled).toBe(true);
    await app.keyboard.press("escape");
    expect(app.count(target("empty-editor"))).toBe(0);
    expect(app.accessibility(toggle)?.pressed).toBe("false");
    await app.press(toggle);
    await app.press(toggle);
    expect(app.count(target("empty-editor"))).toBe(0);
  });

  test("attach sends the text and the exact whole-file range; rejected attach keeps the text", async () => {
    const app = await openCase("attached");
    await app.press(target("attached-toggle"));
    await app.type("label:src/attached.ts", "Note for the agent");
    await app.press(assist("review.action.attach"));
    expect(probeCount(app, `${unit}-attached-save:0:0:file:src/attached.ts:Note for the agent`)).toBe(1);
    expect(app.count(target("attached-editor"))).toBe(0);
    expect(app.texts()).toContain("Note for the agent");

    const refused = await openCase("attach-refused");
    await refused.type("label:src/attach-refused.ts", "Keep this text");
    await refused.press(assist("review.action.attach"));
    expect(refused.value("label:src/attach-refused.ts")).toBe("Keep this text");
    expect(refused.count(target("attach-refused-cards"))).toBe(0);
  });

  test("editing hides only the edited draft and saves back to it", async () => {
    const app = await openCase("editing");
    expect(app.value("label:src/editing.ts")).toBe(wholeFileDraftText);
    expect(app.count(target("editing-cards"))).toBe(0);
    await app.clear("label:src/editing.ts");
    await app.type("label:src/editing.ts", "Keep the new public name");
    await app.press(assist("review.action.attach"));
    expect(probeCount(app, `${unit}-editing-save:0:0:diff:src/editing.ts:Keep the new public name`)).toBe(1);
    expect(app.count(target("editing-draft-editing-whole"))).toBe(1);
    expect(app.texts()).toContain("Keep the new public name");
    await app.press(assist("inlineComment.actions.deleteComment"));
    expect(probeCount(app, `${unit}-editing-delete:editing-whole`)).toBe(1);
    expect(app.count(target("editing-cards"))).toBe(0);
  });

  test("switching files cancels the previous draft and switches the field name", async () => {
    const app = await openCase("open");
    await app.type("label:src/open.ts", "Unattached text");
    await app.press(target("open-switch"));
    expect(app.count(target("open-editor"))).toBe(0);
    await app.press(target("open-toggle"));
    expect(app.value("label:src/next.ts")).toBe("");
    expect(app.count("label:src/open.ts")).toBe(0);
  });

  test("only whole-file threads, review drafts and agent drafts on this file appear", async () => {
    const app = await openCase("review-cards");
    for (const part of ["review-thread-whole", "review-thread-not-outdated", "review-draft-whole", "draft-review-cards-whole"]) {
      expect(app.count(target(`review-cards-${part}`))).toBe(1);
    }
    for (const part of ["review-thread-outdated", "review-thread-line", "review-thread-other-path", "review-draft-line", "review-draft-elsewhere", "draft-review-cards-line", "draft-review-cards-other-source", "draft-review-cards-other-origin"]) {
      expect(app.count(target(`review-cards-${part}`))).toBe(0);
    }
    expect(app.texts()).toContain(t("review.card.forAgent"));
  });

  test("review submission sends a path without line data and closes only when accepted", async () => {
    for (const part of ["review-write", "review-refused"]) {
      const app = await openCase(part);
      const button = target(`${part}-input-add-to-review`);
      expect(app.accessibility(button)?.disabled).toBe(true);
      await app.type(`label:src/${part}.ts`, "Review the file");
      expect(app.accessibility(button)?.disabled).toBe(false);
      await app.press(button);
      expect(probeCount(app, `${unit}-${part}-review:{"path":"src/${part}.ts"}:Review the file`)).toBe(1);
      if (part === "review-write") expect(app.count(target(`${part}-editor`))).toBe(0);
      else expect(app.value(`label:src/${part}.ts`)).toBe("Review the file");
    }
  });

  test("review action is hidden when unavailable, read-only, or editing an agent draft", async () => {
    for (const part of ["review-no-file-comments", "review-no-write", "review-editing-agent"]) {
      const app = await openCase(part);
      expect(app.count(assist("review.action.addToReview"))).toBe(0);
      expect(app.count(assist("review.action.attach"))).toBe(1);
    }
    const failed = await openCase("review-unavailable");
    expect(failed.texts()).toContain(t("review.threadsUnavailable"));
    const stale = await openCase("review-stale");
    expect(stale.texts()).not.toContain(t("review.threadsUnavailable"));
    expect(stale.count(target("review-stale-review-thread-whole"))).toBe(1);
  });
});
