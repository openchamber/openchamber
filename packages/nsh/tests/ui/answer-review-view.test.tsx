import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { answerReviewViewStates } from "../../src/ui/answer-review-view.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactions from "../../units/answer-review-view/interactions.json";
import reactDark from "../../units/answer-review-view/react.dark.layout.json";
import reactLight from "../../units/answer-review-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "answer-review-view";
const form = `${unit}-form`;
const label = "Détails techniques";
const trigger = (id: string) => `id:${id}-technical-trigger`;
const body = (id: string) => `id:${id}-technical-body`;
type AnswerReviewReference = { nodes: (ReferenceNode & { text?: string | null })[] };
const reference = {
  light: reactLight,
  dark: reactDark,
};

async function openReview(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme: scheme });
  await app.waitFor(`id:${form}`);
  // The reviews appear after the locale loads, so openUnit could not fit the window to them.
  await app.setViewport(1280, Math.max(800, Math.ceil(app.layout("id:fixture")?.height ?? 0)));
  return app;
}

function expectDisclosure(app: App, id: string, open: boolean) {
  expect(app.accessibility(trigger(id))).toMatchObject({ role: "button", name: label, expanded: open, disabled: false });
  expect(app.shows(body(id))).toBe(open);
}

describe("AnswerReviewView", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every review matches the reference height, fill, and text (${scheme})`, async () => {
      const app = await openReview(scheme);
      const dump: AnswerReviewReference = reference[scheme];
      const ids = answerReviewViewStates.flatMap(({ id }) => [id, `${id}-frame`, `${id}-technical-trigger`]);
      ids.push(`${unit}-data-open-technical-field-4-value`, `${unit}-data-unkeyed-scroll-technical-field-0-value`);
      for (const id of ids) expect(dump.nodes.some((node) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, dump, ids);

      const texts = app.texts();
      const expected = dump.nodes.flatMap((node) => node.text?.trim() ? [node.text] : []);
      expect(expected).toContain(label);
      for (const text of expected) expect(texts).toContain(text);
    });

    for (const interaction of interactions) {
      test(`${interaction.id} (${scheme})`, async () => {
        const app = await openReview(scheme);
        const id = interaction.from;
        const startsOpen = id === `${unit}-data-open`;
        expectDisclosure(app, id, startsOpen);
        const triggerText = `${trigger(id)} >> text:${label}`;
        expect(app.spanStyle(triggerText).color).toBe(theme.cssVars[scheme]["muted-foreground"]);

        for (const step of interaction.steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
          if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
          if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }

        const finalOpen = interaction.id === `${unit}-pressed-open` || interaction.id === `${unit}-enter`;
        expectDisclosure(app, id, finalOpen);
        const openedOnce = finalOpen || interaction.id === `${unit}-space-toggle`;
        const closedOnce = startsOpen || interaction.id === `${unit}-space-toggle`;
        expect(probeCount(app, `${id}:open`)).toBe(openedOnce ? 1 : 0);
        expect(probeCount(app, `${id}:close`)).toBe(closedOnce ? 1 : 0);
        if (interaction.id === `${unit}-hover`) {
          expect(app.spanStyle(triggerText).color).toBe(theme.cssVars[scheme].foreground);
          expect(app.viewStyle(trigger(id))?.backgroundColor ?? null).toBeNull();
        }
        if (interaction.id === `${unit}-keyboard-focus`) {
          expect(app.viewStyle(trigger(id))?.backgroundColor).toBe(theme.cssVars[scheme]["interactive-hover"]);
        }
      });
    }
  }

  test("shows the whole reply with its spaces and newlines, plan comments in order, and approval without comments", async () => {
    const app = await openReview();
    const reply = "Rendez-vous à la gare.\nApportez le dossier  bleu.\n\nJe réserverai une table.";
    for (const frame of ["message", "narrow"]) {
      expect(app.count(`id:${unit}-${frame}-content >> text:${reply}`)).toBe(1);
      expect(app.count(`id:${unit}-${frame}-content >> text:Pizza`)).toBe(0);
      expect(app.count(`id:${unit}-${frame}-technical-body`)).toBe(0);
    }
    const plan = `id:${unit}-plan-content`;
    expect(app.accessibility(plan)?.role).toBe("list");
    expect(app.count(`${plan}-step-0 >> text:2.`)).toBe(1);
    expect(app.count(`${plan}-step-0 >> text:Migrate`)).toBe(1);
    expect(app.count(`${plan}-step-0 >> text:Not before Friday`)).toBe(1);
    expect(app.count(`${plan}-step-1 >> text:4.`)).toBe(1);
    expect(app.count(`${plan}-step-1 >> text:Review the results`)).toBe(1);
    expect(app.shows(`${plan}-step-2`)).toBe(false);
    expect(app.count(`id:${unit}-plan-approved-content >> text:Le plan me convient`)).toBe(1);
    expect(app.count(`id:${unit}-data-unknown-plan-content >> text:Approve`)).toBe(1);
  });

  test("only the disclosure shows the raw form payload and generated Send button", async () => {
    const app = await openReview();
    expect(app.count(`id:${form}-content >> text:Which color?`)).toBe(1);
    expect(app.count(`id:${form}-content >> text:Blue`)).toBe(1);
    expect(app.count(`id:${form} >> text:values`)).toBe(0);
    expect(app.count(`id:${form} >> text:"Send"`)).toBe(0);

    await app.press(trigger(form));
    await app.waitFor(body(form));
    expect(app.count(`${body(form)} >> text:Which color? Blue`)).toBe(1);
    expect(app.count(`${body(form)} >> text:"Send"`)).toBe(1);
    expect(app.count(`${body(form)} >> text:values`)).toBe(1);
    expect(app.count(`${body(form)} >> text:{\n  "color": "Blue"\n}`)).toBe(1);
    expect(app.count(`id:${form}-content >> text:"Send"`)).toBe(0);
  });

  test("shows author-defined actions, notes, and form summary fallbacks", async () => {
    const app = await openReview();
    const content = `id:${unit}-form-action-content`;
    expect(app.count(`${content}-row-0 >> text:Action choisie`)).toBe(1);
    expect(app.count(`${content}-row-0 >> text:Approve · approved`)).toBe(1);
    expect(app.count(`${content}-row-1 >> text:Comment`)).toBe(1);
    expect(app.count(`${content}-row-1 >> text:Ready to ship`)).toBe(1);
    expect(app.count(`${content}-row-2 >> text:No further changes`)).toBe(1);
    expect(app.shows(`${content}-row-2-label`)).toBe(false);
    expect(app.count(`${content} >> text:Note: darker is fine`)).toBe(1);
    expect(app.shows(`${content}-row-3-value`)).toBe(false);
    expect(app.count(`${content} >> text:thanks`)).toBe(1);
    expect(app.count(`id:${unit}-form-note-only-content >> text:Une remarque sans réponse.`)).toBe(1);
    expect(app.count(`id:${unit}-form-summary-content >> text:Aucune réponse aux champs.`)).toBe(1);
  });

  test("distinguishes quoted strings, typed literals, and nested JSON, and scrolls the unkeyed payload", async () => {
    const app = await openReview();
    const data = body(`${unit}-data-open`);
    expect(app.count(`${data} >> text:Résumé que voit l’expéditeur`)).toBe(1);
    expect(app.count(`${data} >> text:Approve`)).toBe(1);
    expect(app.count(`${data} >> text:"true"`)).toBe(1);
    expect(app.count(`${data} >> text:true`)).toBe(1);
    expect(app.count(`${data} >> text:2`)).toBe(1);
    expect(app.count(`${data} >> text:null`)).toBe(1);
    expect(app.count(`${data} >> text:{\n  "pick": [\n    "a",\n    "b"\n  ]\n}`)).toBe(1);

    const field = `id:${unit}-data-unkeyed-scroll-technical-field-0`;
    const viewport = `${field}-value`;
    expect(app.shows(`${field}-key`)).toBe(false);
    expect(app.layout(viewport)?.height).toBe(160);
    const review = answerReviewViewStates.find(({ id }) => id === `${unit}-data-unkeyed-scroll`)?.review;
    const text = `${viewport} >> text:${review?.fields[0]?.value}`;
    const initial = app.layout(text);
    if (!initial) throw new Error("Missing unkeyed JSON text");
    await app.scroll(text, 24);
    expect(app.layout(text)?.x).toBe(initial.x - 24);
    expect(app.layout(text)?.y).toBe(initial.y);
    await app.scroll(viewport, 24);
    expect(app.layout(text)?.y).toBe(initial.y - 24);
  });

  test("announces all three validation problems without disabling Technical details", async () => {
    const app = await openReview();
    const problems = [
      ["empty-summary", "La page n’a fourni aucun résumé de cette réponse, elle ne peut donc pas être envoyée."],
      ["summary-too-long", "Le résumé dépasse les 500 caractères autorisés pour une réponse, elle ne peut donc pas être envoyée."],
      ["data-too-large", "La réponse dépasse les 16000 caractères qu’une page accepte, elle ne peut donc pas être envoyée."],
    ] as const;
    for (const [problem, message] of problems) {
      expect(app.accessibility(`id:${unit}-${problem}-problem`)).toMatchObject({ role: "alert", name: message });
      expect(app.enabled(trigger(`${unit}-${problem}`))).toBe(true);
    }
  });
});
