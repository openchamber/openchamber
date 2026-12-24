import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { transcriptFormsStates } from "../../src/ui/transcript-forms.states";
import reactDark from "../../units/transcript-forms/react.dark.layout.json";
import reactLight from "../../units/transcript-forms/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const unit = "transcript-forms";
const pending = `id:${unit}-pending-pending/form-1-card`;
// A title on a second line makes the header 36 px high instead of the 20 px of its buttons.
const SECOND_TITLE_LINE = 16;
const recovered = `id:${unit}-recovered-recovered/earlier-1`;

describe("TranscriptForms", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("transcript-forms", { colorScheme: scheme });
      for (const { id, forms, recovered } of transcriptFormsStates) {
        for (const target of [id, ...[...forms, ...recovered.map(({ form }) => form)].map((form) => `${id}-${form.sessionID}/${form.id}`)]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          if (!expected) throw new Error(`Missing React layout for ${target}`);
          if (isEmptyInBoth(app, target, expected)) continue;
          expect(app.count(`id:${target}`)).toBe(1);
          expectReactHeightAroundLines(app, react.nodes, target, { lines: [SECOND_TITLE_LINE] });
          expectReactBox({ id: target, fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, { id: target, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("transcript-forms");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the chat announces each scoped pending form once and draws recovered forms after pending forms", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => probeCount(app, `${unit}-mixed:waiting:mixed/earlier-1`) === 1);
    expect(probeCount(app, `${unit}-pending:waiting:pending/form-1`)).toBe(1);
    expect(probeCount(app, `${unit}-pending:waiting:pending/form-2`)).toBe(1);
    expect(app.texts()).toContain("Pick another");
    const mixedPending = app.layout(`id:${unit}-mixed-mixed/form-1`);
    const mixedRecovered = app.layout(`id:${unit}-mixed-mixed/earlier-1`);
    expect(mixedPending).not.toBeNull();
    expect(mixedRecovered).not.toBeNull();
    expect(mixedRecovered?.y ?? 0).toBeGreaterThan(mixedPending?.y ?? 0);
  });

  test("Enter waits for every answer and Submit sends the scoped field values", async () => {
    const app = await openUnit(unit);
    const submit = `${pending}-submit`;
    expect(app.accessibility(submit)).toMatchObject({ name: "Submit", role: "button", disabled: true });
    await app.press(`${pending}-color-option-0`);
    await app.type(`${pending}-note-text`, "\n");
    expect(app.accessibility(submit)?.disabled).toBe(true);
    await app.type(`${pending}-note-text`, "My note");
    expect(app.accessibility(submit)?.disabled).toBe(false);
    await app.press(submit);
    await app.waitUntil(() => probeCount(app, `${unit}-pending:reply:pending/form-1:{"color":"red","note":"My note"}`) === 1);
    expect(app.count(pending)).toBe(0);
    expect(app.count(`id:${unit}-pending-pending/form-2-card`)).toBe(1);
  });

  test("Cancel dismisses only the selected recovered form", async () => {
    const app = await openUnit(unit);
    const cancel = `${recovered}-card-cancel`;
    expect(app.accessibility(cancel)).toMatchObject({ name: "Cancel", role: "button", disabled: false });
    await app.press(cancel);
    await app.waitUntil(() => probeCount(app, `${unit}-recovered:dismiss:recovered/earlier-1`) === 1);
    expect(app.count(recovered)).toBe(0);
    expect(app.count(`id:${unit}-recovered-recovered/earlier-2`)).toBe(1);
  });
});
