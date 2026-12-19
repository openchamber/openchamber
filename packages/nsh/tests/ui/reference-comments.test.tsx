import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { referenceCommentsStates } from "../../src/ui/reference-comments.states";
import reactDark from "../../units/reference-comments/react.dark.layout.json";
import reactLight from "../../units/reference-comments/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PARTS = ["avatar", "meta", "chip", "commit-0", "commit-1", "thread-replies", "thread-show", "thread-actions", "thread-reply", "thread-resolve", "thread-answer", "thread-collapse", "menu-trigger", "attach"];
const ids = referenceCommentsStates.flatMap((state) => [
  state.id,
  ...state.entries.flatMap((entry) => [`${state.id}-${entry.key}`, ...PARTS.map((name) => `${state.id}-${entry.key}-${name}`)]),
]);

describe("ReferenceComments", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every entry and part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("reference-comments", { colorScheme: scheme });
      let compared = 0;
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-comments");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("relative times, the commit count, short SHAs and the reference label", async () => {
    const app = await openUnit("reference-comments");
    const texts = app.texts();
    expect(texts).toContain(t("common.relative.justNow"));
    expect(texts).toContain(t("common.relative.minutesAgoShort", { count: 40 }));
    expect(texts).toContain(t("references.picker.preview.commitsPlural", { count: 2 }));
    expect(texts).toContain("a1b2c3d");
    expect(texts).toContain("#1842");
    expect(texts).toContain(t("sourceBoard.references.mentionedIn"));
  });

  test("a resolved thread folds to its summary and opens on a press", async () => {
    const app = await openUnit("reference-comments");
    const show = "id:comments-threads-t2-thread-show";
    expect(app.accessibility(show)).toMatchObject({ role: "button", expanded: false });
    expect(app.texts()).toContain(t("references.picker.thread.resolvedReplies", { count: 2 }));
    expect(app.texts()).toContain(t("review.card.outdated"));
    await app.press(show);
    await app.waitFor("id:comments-threads-t2-thread-replies");
    expect(app.texts()).toContain("Done.");
  });

  test("without actions a thread offers no reply, resolve or menu", async () => {
    const app = await openUnit("reference-comments");
    expect(app.count("id:comments-threads-t1-thread-reply")).toBe(0);
    expect(app.count("id:comments-threads-t1-thread-resolve")).toBe(0);
    expect(app.count("id:comments-conversation-c1-menu-trigger")).toBe(0);
    expect(app.count("id:comments-conversation-c1-attach")).toBe(0);
  });

  test("a reply is written and posted once, then the editor closes", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t1-thread-reply");
    await app.waitFor("id:comments-actions-t1-thread-reply-editor");
    expect(app.enabled("id:comments-actions-t1-thread-reply-send")).toBe(false);
    await app.press("id:comments-actions-t1-thread-reply-cancel");
    await app.waitFor("id:comments-actions-t1-thread-reply-editor", { state: "gone" });
  });

  test("resolve and the answer mark call their action once with the new state", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t1-thread-resolve");
    expect(probeCount(app, "comments-actions:resolve:T1:true")).toBe(1);
    await app.press("id:comments-actions-t2-thread-show");
    await app.press("id:comments-actions-t2-thread-resolve");
    expect(probeCount(app, "comments-actions:resolve:T2:false")).toBe(1);
    await app.press("id:comments-actions-t3-thread-answer");
    expect(probeCount(app, "comments-actions:answer:T3:false")).toBe(1);
  });

  test("a resolved thread collapses again from its actions", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t2-thread-show");
    await app.press("id:comments-actions-t2-thread-collapse");
    await app.waitFor("id:comments-actions-t2-thread-show");
  });

  test("send to agent attaches the comment once", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-c1-attach");
    expect(probeCount(app, "comments-actions:attach:c1")).toBe(1);
  });

  test("the comment menu edits a conversation comment and deletes it after confirming", async () => {
    const app = await openUnit("reference-comments");
    expect(app.accessibility("id:comments-actions-c1-menu-trigger")?.name).toBe(t("sourceBoard.comment.actions"));
    await app.press("id:comments-actions-c1-menu-trigger");
    await app.press("id:comments-actions-c1-delete");
    await app.waitFor("id:comments-actions-c1-confirm-popup");
    await app.press("id:comments-actions-c1-confirm-action");
    await app.waitUntil(() => probeCount(app, "comments-actions:remove:c1") === 1);
    await app.press("id:comments-actions-c1-menu-trigger");
    await app.press("id:comments-actions-c1-edit");
    await app.waitFor("id:comments-actions-c1-editor");
    expect(app.enabled("id:comments-actions-c1-edit-save")).toBe(false);
  });

  test("a review comment on a line has no menu: only conversation comments are edited here", async () => {
    const app = await openUnit("reference-comments");
    expect(app.count("id:comments-actions-t1-menu-trigger")).toBe(0);
  });

  test("the reference chip and a commit's SHA open their links once", async () => {
    const app = await openUnit("reference-comments");
    expect(app.accessibility("id:comments-conversation-ref-1-chip")?.name).toBe(t("sourceBoard.references.open", { reference: "#1842" }));
    await app.press("id:comments-conversation-ref-1-chip");
    expect(probeCount(app, "comments-conversation:open:https://github.com/example/repo/pull/1842")).toBe(1);
    await app.press("id:comments-conversation-commits-1-commit-0-sha");
    expect(probeCount(app, "comments-conversation:open:https://github.com/example/repo/commit/a1b2c3d")).toBe(1);
  });

  test("the reply opens the editor named for a reply; Send posts its text once and closes it", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t1-thread-reply");
    await app.waitFor("id:comments-actions-t1-thread-reply-editor");
    expect(app.count("id:comments-actions-t1-thread-reply")).toBe(0);
    await app.type("id:comments-actions-t1-thread-reply-editor", "Looks good to me");
    expect(app.enabled("id:comments-actions-t1-thread-reply-send")).toBe(true);
    await app.press("id:comments-actions-t1-thread-reply-send");
    await app.waitUntil(() => probeCount(app, "comments-actions:reply:T1:Looks good to me") === 1);
    await app.waitFor("id:comments-actions-t1-thread-reply-editor", { state: "gone" });
  });

  test("Mod+Return in the reply posts it", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t1-thread-reply");
    await app.type("id:comments-actions-t1-thread-reply-editor", "Ship it");
    await app.keyboard.press("mod+return");
    await app.waitUntil(() => probeCount(app, "comments-actions:reply:T1:Ship it") === 1);
    await app.waitFor("id:comments-actions-t1-thread-reply-editor", { state: "gone" });
  });

  test("Escape closes a reply with text in it, and the text is back when it reopens", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-t1-thread-reply");
    await app.type("id:comments-actions-t1-thread-reply-editor", "Keep this draft");
    await app.keyboard.press("escape");
    await app.waitFor("id:comments-actions-t1-thread-reply-editor", { state: "gone" });
    expect(probeCount(app, "comments-actions:reply:T1:Keep this draft")).toBe(0);
    await app.press("id:comments-actions-t1-thread-reply");
    expect(app.value("id:comments-actions-t1-thread-reply-editor")).toBe("Keep this draft");
  });

  test("resolved summaries name no reply, one reply or several", async () => {
    const app = await openUnit("reference-comments");
    const texts = app.texts();
    expect(texts).toContain(t("references.picker.thread.resolved"));
    expect(texts).toContain(t("references.picker.thread.resolvedOneReply"));
    expect(texts).toContain(t("references.picker.thread.resolvedReplies", { count: 2 }));
  });

  test("a single commit, a reference to another repository and an unmarked answer", async () => {
    const app = await openUnit("reference-comments");
    const texts = app.texts();
    expect(texts).toContain(t("references.picker.preview.commitsSingle"));
    expect(texts).toContain("1234567");
    expect(texts).toContain("other/lib#77");
    expect(app.accessibility("id:comments-variants-v2-thread-answer")?.name).toBe(t("references.picker.discussion.markAnswer"));
    await app.press("id:comments-variants-v2-thread-answer");
    expect(probeCount(app, "comments-variants:answer:V2:true")).toBe(1);
  });

  test("a comment that can only be deleted offers delete and no edit", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-variants-v1-menu-trigger");
    expect(app.count("id:comments-variants-v1-delete")).toBe(1);
    expect(app.count("id:comments-variants-v1-edit")).toBe(0);
  });

  test("an unchanged edit cannot be saved, and a changed one saves the new body once", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-c1-menu-trigger");
    await app.press("id:comments-actions-c1-edit");
    await app.waitFor("id:comments-actions-c1-editor");
    expect(app.enabled("id:comments-actions-c1-edit-save")).toBe(false);
    await app.type("id:comments-actions-c1-editor", " Fixed.");
    await app.press("id:comments-actions-c1-edit-save");
    const body = "The cache is read before the lock is taken, so two writers can both commit. Fixed.";
    await app.waitUntil(() => probeCount(app, `comments-actions:update:c1:${body}`) === 1);
    await app.waitFor("id:comments-actions-c1-editor", { state: "gone" });
  });

  test("cancelling the delete confirm removes nothing", async () => {
    const app = await openUnit("reference-comments");
    await app.press("id:comments-actions-c1-menu-trigger");
    await app.press("id:comments-actions-c1-delete");
    await app.waitFor("id:comments-actions-c1-confirm-popup");
    await app.keyboard.press("escape");
    await app.waitFor("id:comments-actions-c1-confirm-popup", { state: "gone" });
    expect(probeCount(app, "comments-actions:remove:c1")).toBe(0);
  });
});
