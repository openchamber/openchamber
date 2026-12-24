import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App, PickFile } from "nsh/test";

import { providerLogoImageControlStates } from "../../src/ui/provider-logo-image-control.states";
import interactions from "../../units/provider-logo-image-control/interactions.json";
import reactDark from "../../units/provider-logo-image-control/react.dark.layout.json";
import reactLight from "../../units/provider-logo-image-control/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";

const UNIT = "provider-logo-image-control";
const BASE = `${UNIT}-base`;
const PREVIEW = `${UNIT}-preview`;
const UPLOAD_LABEL = "Завантажити зображення";
const REMOVE_LABEL = "Прибрати зображення";
const MAX_BYTES = 1024 * 1024;

async function play(app: App, steps: typeof interactions[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("ProviderLogoImageControl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, props } of providerLogoImageControlStates) {
        const visibleParts = [id, `${id}-frame`, `${id}-upload`];
        if (props.preview) visibleParts.push(`${id}-preview`, `${id}-image`);
        if (props.exists ?? props.preview) visibleParts.push(`${id}-remove`);
        for (const part of [id, `${id}-frame`, `${id}-preview`, `${id}-image`, `${id}-upload`, `${id}-remove`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expect({ part, shown: Boolean(expected) }).toEqual({ part, shown: visibleParts.includes(part) });
          if (!expected) {
            expect({ part, shown: app.count(`id:${part}`) }).toEqual({ part, shown: 0 });
            continue;
          }
          expectReactBox({
            id: expected?.testID, part,
            height: app.layout(`id:${part}`)?.height,
            fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null,
            opacity: app.viewStyle(`id:${part}`)?.effectiveOpacity,
          }, {
            id: expected?.testID, part, height: expected.bounds.height, fill: expected.background, opacity: expected.effectiveOpacity,
          });
        }
      }
    });
  }

  test("shows React's texts and names every visible control", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id, props } of providerLogoImageControlStates) {
      const upload = app.accessibility(`id:${id}-upload`);
      expect(upload?.role).toBe("button");
      expect(upload?.name).toBe(UPLOAD_LABEL);
      expect(upload?.disabled === true).toBe(props.busy === true);
      if (props.exists ?? props.preview) {
        const remove = app.accessibility(`id:${id}-remove`);
        expect(remove?.role).toBe("button");
        expect(remove?.name).toBe(REMOVE_LABEL);
        expect(remove?.disabled === true).toBe(props.busy === true);
      } else {
        expect(app.count(`id:${id}-remove`)).toBe(0);
      }
      expect(app.count(`id:${id}-preview`)).toBe(Number(props.preview));
    }
  });

  for (const scenario of interactions) {
    test(`plays ${scenario.id}`, async () => {
      const app = await openUnit(UNIT);
      await play(app, scenario.steps);
      const uploads = scenario.id.endsWith("-uploaded") || scenario.id.endsWith("-keyboard-removed") ? 1 : 0;
      const removals = Number(scenario.id.endsWith("-removed"));
      expect(probeCount(app, `${scenario.from}:onPick`)).toBe(uploads);
      expect(probeCount(app, `${scenario.from}:onRemove`)).toBe(removals);
      if (removals) {
        expect(app.count(`id:${scenario.from}-preview`)).toBe(0);
        expect(app.count(`id:${scenario.from}-remove`)).toBe(0);
      }
      if (scenario.id.endsWith("-uploaded")) expect(app.count(`id:${BASE}-preview`)).toBe(1);
      const hover = scenario.steps.find((step) => "hover" in step);
      if (hover) {
        expectReactBox({ id: hover.hover, hover: app.viewStyle(`id:${hover.hover}`)?.backgroundColor ?? null }, {
          id: hover.hover, hover: referenceState(reactLight, hover.hover, "hover"),
        });
      }
      if (scenario.id.endsWith("-focused")) {
        await app.keyboard.press("space");
        await app.waitFor(`id:${BASE}-remove`);
        expect(probeCount(app, `${BASE}:onPick`)).toBe(1);
      }
    });
  }

  test("busy controls neither open the picker nor remove the image", async () => {
    const app = await openUnit(UNIT, {}, { nativePicker: "true" });
    const id = `${UNIT}-busy-preview`;
    for (const part of ["upload", "remove"]) {
      const selector = `id:${id}-${part}`;
      expect(app.enabled(selector)).toBe(false);
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(app.picks()).toHaveLength(0);
    expect(probeCount(app, `${id}:onPick`)).toBe(0);
    expect(probeCount(app, `${id}:onRemove`)).toBe(0);
  });

  test("a file picked after closing the control is ignored", async () => {
    const app = await openUnit(UNIT, { clock: {} }, { closeDuringPick: "true" });
    await app.press(`id:${BASE}-upload`);
    await app.waitUntil(() => !app.shows(`id:${BASE}`));
    await app.clock?.runFor(1);
    expect(probeCount(app, `${BASE}:pickerResolved`)).toBe(1);
    expect(probeCount(app, `${BASE}:onPick`)).toBe(0);
  });

  test("the system picker cancels silently and can deliver the same image twice", async () => {
    const app = await openUnit(UNIT, {}, { nativePicker: "true" });
    if (!headless(app)) return;
    app.onPick(() => null);
    await app.press(`id:${BASE}-upload`);
    expect(app.picks()).toHaveLength(1);
    expect(app.picks()[0]).toMatchObject({
      kind: "files", multiple: false, maxSize: MAX_BYTES,
      filters: [{ extensions: ["png", "jpg", "jpeg", "webp", "svg"] }],
    });
    expect(probeCount(app, `${BASE}:onPick`)).toBe(0);
    expect(app.count(`id:${BASE}-preview`)).toBe(0);

    app.onPick(() => [{ name: "LOGO.SVG", type: "application/octet-stream", data: new Uint8Array(MAX_BYTES) }]);
    for (const count of [1, 2]) {
      await app.press(`id:${BASE}-upload`);
      await app.waitUntil(() => probeCount(app, `${BASE}:file:LOGO.SVG:application/octet-stream:${MAX_BYTES}`) === count);
      expect(probeCount(app, `${BASE}:onPick`)).toBe(count);
    }
    expect(app.picks()).toHaveLength(3);
  });

  test("accepts a supported MIME type with an unfamiliar extension", async () => {
    const app = await openUnit(UNIT, {}, { nativePicker: "true" });
    if (!headless(app)) return;
    app.onPick(() => [{ name: "logo.bin", type: "image/webp", data: new Uint8Array(16) }]);
    await app.press(`id:${BASE}-upload`);
    await app.waitUntil(() => probeCount(app, `${BASE}:file:logo.webp:image/webp:16`) === 1);
    expect(probeCount(app, `${BASE}:onPick`)).toBe(1);
  });

  const rejected: readonly { file: PickFile; error: string }[] = [
    { file: { name: "logo.gif", type: "image/gif", data: new Uint8Array(0) }, error: "Виберіть зображення PNG, JPEG, WebP або SVG." },
    { file: { name: "logo.png", type: "image/png", data: new Uint8Array(0) }, error: "Виберіть зображення до 1 МБ." },
    { file: { name: "logo.png", type: "image/png", data: new Uint8Array(MAX_BYTES + 1) }, error: "Виберіть зображення до 1 МБ." },
  ];
  for (const { file, error } of rejected) {
    test(`rejects ${file.name} with ${file.data.length} bytes without replacing the logo`, async () => {
      const app = await openUnit(UNIT, {}, { nativePicker: "true" });
      if (!headless(app)) return;
      app.onPick(() => [file]);
      await app.press(`id:${PREVIEW}-upload`);
      await app.waitFor(`text:${error}`);
      expect(probeCount(app, `${PREVIEW}:onPick`)).toBe(0);
      expect(app.count(`id:${PREVIEW}-image`)).toBe(1);
    });
  }
});
