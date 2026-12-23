import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fileExtensionNoticeStates } from "../../src/ui/render-file-extension-notice.states";
import interactions from "../../units/render-file-extension-notice/interactions.json";
import reactDark from "../../units/render-file-extension-notice/react.dark.layout.json";
import reactLight from "../../units/render-file-extension-notice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "render-file-extension-notice";
const install = `${unit}-install`;
const action = `${install}-action`;
const tooltip = `${action}-tooltip`;
const selector = (id: string) => `id:${id}`;

type NoticeReference = { nodes: (ReferenceDump["nodes"][number] & { text?: string | null })[] };

function referenceFor(scheme: "light" | "dark"): NoticeReference {
  return scheme === "light" ? reactLight : reactDark;
}

describe("renderFileExtensionNotice", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`each branch has React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const reference = referenceFor(scheme);
      expectReferenceBoxes(app, reference);
      const ids = reference.nodes.map((node) => node.testID);
      for (const { id, locale, fileKinds } of fileExtensionNoticeStates) {
        const { hasUnknownEncoding, suggestExcalidrawExtension } = fileKinds;
        const showsNotice = hasUnknownEncoding || suggestExcalidrawExtension;
        const showsAction = suggestExcalidrawExtension && !hasUnknownEncoding;
        expect(ids).toContain(`${id}-frame`);
        expect(ids.includes(id)).toBe(showsNotice);
        expect(app.count(selector(id))).toBe(showsNotice ? 1 : 0);
        expect(ids.includes(`${id}-action`)).toBe(showsAction);
        expect(app.count(selector(`${id}-action`))).toBe(showsAction ? 1 : 0);
        if (showsNotice) {
          const label = reference.nodes.find((node) => node.testID === `${id}-text`)?.text;
          expect(Boolean(label)).toBe(true);
          expect(app.texts()).toContain(label);
        }
        if (showsAction) {
          const label = locale === "ar" ? "تثبيت" : "Install";
          expect(app.accessibility(selector(`${id}-action`))).toMatchObject({ role: "button", label, disabled: false });
          expect(app.enabled(selector(`${id}-action`))).toBe(true);
          expect(app.texts()).toContain(label);
        }
      }
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      expect(app.shows(selector(tooltip))).toBe(false);
      for (const step of steps) {
        if ("hover" in step && step.hover !== undefined) await app.hover(selector(step.hover));
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(selector(step.waitFor));
        if ("press" in step && step.press !== undefined) await app.press(selector(step.press));
        if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
      }

      const activated = id.endsWith("-press") || id.endsWith("-enter") || id.endsWith("-space");
      const visible = id.endsWith("-hover") || id.endsWith("-focus");
      if (activated) await app.waitUntil(() => probeCount(app, from) >= 1);
      if (!visible) await app.waitUntil(() => !app.shows(selector(tooltip)));
      expect(app.shows(selector(tooltip))).toBe(visible);
      expect(probeCount(app, from)).toBe(activated ? 1 : 0);
      if (visible) {
        expect(app.texts()).toContain("Open the extension in Settings");
        const buttonBox = app.layout(selector(action));
        const tooltipBox = app.layout(selector(tooltip));
        expect(tooltipBox?.y).toBe((buttonBox?.y ?? 0) + (buttonBox?.height ?? 0) + 6);
        expectReactBox({ id: action, hover: app.viewStyle(selector(action))?.backgroundColor }, {
          id: action, hover: referenceState(referenceFor("light"), action, "hover"),
        });
      }
      if (id.endsWith("-dismiss")) {
        await app.keyboard.press("enter");
        await app.waitUntil(() => probeCount(app, from) >= 1);
        expect(probeCount(app, from)).toBe(1);
      }
    });
  }

  test("narrow and translated actions still invoke their own callback once", async () => {
    const app = await openUnit(unit);
    for (const id of [`${install}-narrow`, `${install}-rtl`]) {
      await app.press(selector(`${id}-action`));
      await app.waitUntil(() => probeCount(app, id) >= 1);
      expect(probeCount(app, id)).toBe(1);
    }
    expect(probeCount(app, install)).toBe(0);
  });

  test("a touch hold opens only the hint and a later tap opens Settings", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    expect(app.accessibility(selector(action))).toMatchObject({ role: "button", label: "Install" });
    await app.longPress(selector(action));
    await app.waitFor(selector(tooltip));
    expect(probeCount(app, install)).toBe(0);
    await app.waitUntil(() => !app.shows(selector(tooltip)));
    await app.press(selector(action));
    await app.waitUntil(() => probeCount(app, install) >= 1);
    expect(probeCount(app, install)).toBe(1);
  });
});
