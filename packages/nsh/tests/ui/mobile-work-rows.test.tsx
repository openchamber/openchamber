import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mobileWorkRowsCases } from "../../src/ui/mobile-work-rows.states";
import reactDark from "../../units/mobile-work-rows/react.dark.layout.json";
import reactLight from "../../units/mobile-work-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-work-rows";
const open = (name: string) => openUnit(unit, {}, { state: `${unit}-${name}` });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the work, run and draft rows match their React frames in ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const { id } of mobileWorkRowsCases("")) {
      const frame = `${id}-frame`;
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === frame);
      if (!expected) throw new Error(`Missing React frame: ${frame}`);
      expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
      expect(app.count(`id:${id}`)).toBe(1);
      expect(app.count(`id:${frame}`)).toBe(1);
      expectReactBox({ id: frame, height: app.layout(`id:${frame}`)?.height }, { id: frame, height: expected.bounds.height });
      expectReactBox({ id: frame, fill: app.viewStyle(`id:${frame}`)?.backgroundColor ?? null }, {
        id: frame, fill: expected.background ?? null,
      });
    }
  });
}

test("opening and expanding a worktree call different actions with the right identity", async () => {
  const app = await open("work");
  const id = `${unit}-work`;
  expect(app.accessibility(`id:${id}-open`)).toMatchObject({ role: "button", name: t("sessions.sidebar.work.openAria", { label: "Review changes" }) });
  expect(app.accessibility(`id:${id}-expand`)?.expanded).toBe("false");
  await app.press(`id:${id}-open`);
  expect(probeCount(app, `${id}:open:session-work`)).toBe(1);
  await app.press(`id:${id}-expand`);
  expect(probeCount(app, `${id}:toggle:group-work`)).toBe(1);
  expect(app.accessibility(`id:${id}-expand`)?.expanded).toBe("true");
});

test("empty work and runs have no disclosure", async () => {
  for (const name of ["work-empty", "run-empty"]) {
    const app = await open(name);
    const id = `${unit}-${name}`;
    expect(app.count(`id:${id}-open`)).toBe(1);
    expect(app.count(`id:${id}-expand`)).toBe(0);
  }
});

test("a run discloses its exact parent key and retains the one-lane label", async () => {
  const app = await open("run-single");
  const id = `${unit}-run-single`;
  expect(app.texts()).toContain(t("sessions.sidebar.run.laneCountSingle", { count: 1 }));
  await app.press(`id:${id}-expand`);
  expect(probeCount(app, `${id}:toggle:expand-run-single`)).toBe(1);
  expect(app.accessibility(`id:${id}-expand`)?.expanded).toBe("false");
});

test("Escape cancels rename and restores the original run title", async () => {
  const app = await open("run-rename");
  const id = `${unit}-run-rename`;
  const field = `id:${id}-rename-input`;
  const original = "Порівняння відповідей з довгою назвою";
  expect(app.value(field)).toBe(original);
  await app.type(field, " revised");
  await app.keyboard.press("escape");
  expect(app.count(field)).toBe(0);
  expect(app.texts()).toContain(original);
  expect(probeCount(app, `${id}:rename:${original} revised`)).toBe(0);
});

test("a tap on an exposed row dismisses its actions before opening the draft", async () => {
  const app = await open("draft-revealed");
  const id = `${unit}-draft-revealed`;
  await app.press(`id:${id}-open`);
  expect(probeCount(app, `${id}:swipe:row-draft-revealed:false`)).toBe(1);
  expect(probeCount(app, `${id}:open:draft-revealed`)).toBe(0);
  await app.press(`id:${id}-open`);
  expect(probeCount(app, `${id}:open:draft-revealed`)).toBe(1);
});

test("discard targets the selected draft and removes the row", async () => {
  const app = await open("draft-revealed");
  const id = `${unit}-draft-revealed`;
  const discard = `id:${id}-swipe-discard`;
  expect(app.accessibility(discard)).toMatchObject({ role: "button", name: t("sessions.sidebar.draft.discard"), disabled: false });
  await app.press(discard);
  expect(probeCount(app, `${id}:discard:draft-revealed`)).toBe(1);
  expect(app.count(`id:${id}`)).toBe(0);
});

test("the detailed RTL draft retains the attachment indicator, and a file-only draft shows its count", async () => {
  const detailed = await open("draft-detail");
  expect(detailed.count(`id:${unit}-draft-detail-attachment`)).toBe(1);
  const fileOnly = await open("draft-attachment");
  expect(fileOnly.count(`id:${unit}-draft-attachment-attachment`)).toBe(0);
  expect(fileOnly.texts()).toContain(t("sessions.sidebar.draft.attachmentsSingle", { count: 1 }));
});
