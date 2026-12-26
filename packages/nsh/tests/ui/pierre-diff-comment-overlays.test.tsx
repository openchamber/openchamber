import { expectReactBox } from "../helpers/react-box";
import { expectReactText } from "../helpers/react-text";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { EDIT_TEXT, FILE, overlayFixture, overlayID, pierreDiffCommentOverlaysStates } from "../../src/ui/pierre-diff-comment-overlays.states";
import reactDark from "../../units/pierre-diff-comment-overlays/react.dark.layout.json";
import reactLight from "../../units/pierre-diff-comment-overlays/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("pierre-diff-comment-overlays", {}, { only });
const draftID = (state: string) => `id:${overlayID(state)}-draft-saved`;
const selectionID = (state: string) => `id:${overlayID(state)}-new-comment-additions-15-17`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`annotation slots match React heights and fills in ${colorScheme}`, async () => {
    const app = await openUnit("pierre-diff-comment-overlays", { colorScheme, height: 3600 });
    for (const state of pierreDiffCommentOverlaysStates) {
      const id = overlayID(state.id);
      const { ids } = overlayFixture(state);
      for (const testID of [id, ...ids.map((annotation) => `${id}-slot-${annotation}`)]) {
        const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
        expect({ testID, found: !!node }).toEqual({ testID, found: true });
        // Without a container React's note is 2 px wide, one letter to a line. NSH gives it the whole width.
        if (state.id === "fallback") continue;
        expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
          testID, height: node?.bounds.height, fill: node?.background ?? null,
        });
      }
    }
    const values = pierreDiffCommentOverlaysStates.flatMap((state) => overlayFixture(state).ids.map((id) => app.value(`id:${overlayID(state.id)}-${id}-text-field`) ?? ""));
    for (const node of reference.nodes) if (node.text) expectReactText([...app.texts(), ...values], node.text);
  });
}

test("unmounted annotation targets render no content, even when their drafts and reviews exist", async () => {
  const app = await open("missing");
  const id = overlayID("missing");
  expect(app.layout("id:fixture")?.height).toBe(32);
  expect(app.texts()).toEqual([]);
  expect(app.count(draftID("missing"))).toBe(0);
  expect(app.count(selectionID("missing"))).toBe(0);
  expect(app.count(`id:${id}-review-draft`)).toBe(0);
});

test("editing a draft suppresses the new-selection field and sends the deletion-side draft range", async () => {
  const app = await open("editing-original");
  expect(app.shows(draftID("editing-original"))).toBe(true);
  expect(app.count(selectionID("editing-original"))).toBe(0);
  await app.press(`label:${t("review.action.attach")}`);
  const range = JSON.stringify({ start: 4, end: 7, side: "deletions" });
  expect(probeCount(app, `${overlayID("editing-original")}:save:${EDIT_TEXT}:${range}`)).toBe(1);
});

test("edit and delete act on the selected draft and leave the other card mounted", async () => {
  const app = await open("saved");
  const edit = `${draftID("saved")} >> label:${t("inlineComment.actions.editComment")}`;
  const remove = `${draftID("saved")} >> label:${t("inlineComment.actions.deleteComment")}`;
  expect(app.accessibility(edit)).toMatchObject({ role: "button" });
  await app.press(edit);
  expect(probeCount(app, `${overlayID("saved")}:edit:saved`)).toBe(1);
  const label = `${FILE} • ${t("inlineComment.range.lines", { start: 4, end: 7 })}`;
  expect(app.accessibility(`label:${label}`)?.name).toBe(label);
  await app.press(`label:${t("inlineComment.actions.cancel")}`);
  expect(probeCount(app, `${overlayID("saved")}:cancel`)).toBe(1);
  await app.press(remove);
  expect(probeCount(app, `${overlayID("saved")}:delete:saved`)).toBe(1);
  expect(app.count(draftID("saved"))).toBe(0);
  expect(app.shows(`id:${overlayID("saved")}-draft-latest`)).toBe(true);
});

test("a refused save retains the field and passes the selected range", async () => {
  const app = await open("refused");
  const input = selectionID("refused");
  await app.type(input, "Check coverage");
  await app.press(`label:${t("review.action.attach")}`);
  expect(app.shows(input)).toBe(true);
  expect(probeCount(app, `${overlayID("refused")}:save:Check coverage:${JSON.stringify({ start: 15, end: 17, side: "additions" })}`)).toBe(1);
});

test("review data draws a pending draft and resolved thread alongside the agent card", async () => {
  const app = await open("review");
  const id = overlayID("review");
  expect(app.shows(draftID("review"))).toBe(true);
  expect(app.shows(`id:${id}-review-draft`)).toBe(true);
  expect(app.shows(`id:${id}-review-thread`)).toBe(true);
  expect(app.texts()).toContain(t("review.card.forAgent"));
});
