import { describe, expect, test } from "nsh/test";

import { machineProviderLogoControlStates, machineProviderLogoSvg } from "../../src/ui/machine-provider-logo-control.states";
import interactions from "../../units/machine-provider-logo-control/interactions.json";
import reactDark from "../../units/machine-provider-logo-control/react.dark.layout.json";
import reactLight from "../../units/machine-provider-logo-control/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const unit = "machine-provider-logo-control";
const idFor = (state: string, part: string) => `${state}-controls-${part}`;
const upload = "Bild hochladen";
const remove = "Bild entfernen";
const unavailable = "Nicht verfügbar";

describe("MachineProviderLogoControl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all states match React's heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`text:${unavailable}`);
      for (const { id, props } of machineProviderLogoControlStates) {
        for (const required of [`${id}-frame`, id, `${id}-controls`, idFor(id, "upload")]) {
          expect(react.nodes.filter((node: { testID: string | null }) => node.testID === required)).toHaveLength(1);
        }
        for (const [part, visible] of [["preview", Boolean(props.preview)], ["remove", props.exists], ["error", props.failed]] as const) {
          const target = idFor(id, part);
          expect(react.nodes.filter((node: { testID: string | null }) => node.testID === target)).toHaveLength(Number(visible));
          expect(app.count(`id:${target}`)).toBe(Number(visible));
        }
      }
      expectReferenceBoxes(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });

    for (const interaction of interactions) {
      test(`${interaction.id} in ${scheme}`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme }, { state: interaction.from });
        const uploadID = idFor(interaction.from, "upload");
        const removeID = idFor(interaction.from, "remove");
        const previewID = idFor(interaction.from, "preview");
        await app.waitFor(`label:${upload}`);

        for (const step of interaction.steps) {
          if ("hover" in step) await app.hover(`id:${step.hover}`);
          if ("press" in step) await app.press(`id:${step.press}`);
          if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
        }

        const removing = /-remove-(press|enter|space)$/.test(interaction.id);
        expect(probeCount(app, `${interaction.from}:remove:0`)).toBe(Number(removing));
        expect(app.count(`id:${removeID}`)).toBe(Number(!removing));
        expect(app.count(`id:${previewID}`)).toBe(Number(!removing));
        expect(app.accessibility(`id:${uploadID}`)?.name).toBe(upload);

        for (const part of ["upload", "remove"]) {
          const target = idFor(interaction.from, part);
          const background = app.viewStyle(`id:${target}`)?.backgroundColor ?? null;
          const focused = interaction.id.endsWith(`-${part}-keyboard-focus`);
          if (interaction.id.endsWith(`-${part}-hover`) || (focused && part === "upload")) {
            const hovered = referenceState(react, target, "hover");
            expect(hovered).not.toBeNull();
            expectReactBox({ id: target, hover: background }, { id: target, hover: hovered });
          }
          if (focused && part === "remove") expect(background).toBeNull();
        }
      });
    }
  }

  test("exposes the real buttons and alert, with busy buttons disabled", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`text:${unavailable}`);
    for (const { id, props } of machineProviderLogoControlStates) {
      expect(app.accessibility(`id:${idFor(id, "upload")}`)).toMatchObject({ role: "button", name: upload, disabled: props.busy });
      const removeID = `id:${idFor(id, "remove")}`;
      if (props.exists) {
        expect(app.accessibility(removeID)).toMatchObject({ role: "button", name: remove, disabled: props.busy });
      } else {
        expect(app.count(removeID)).toBe(0);
      }
      const error = `id:${idFor(id, "error")}`;
      if (props.failed) {
        expect(app.accessibility(error)).toMatchObject({ role: "alert", name: unavailable });
      } else {
        expect(app.count(error)).toBe(0);
      }
    }
  });

  test("a stored logo can be removed even when there is no preview", async () => {
    const state = `${unit}-stored-without-preview`;
    const app = await openUnit(unit, {}, { state });
    await app.waitFor(`label:${remove}`);
    await app.press(`id:${idFor(state, "remove")}`);
    expect(probeCount(app, `${state}:remove:0`)).toBe(1);
    expect(app.count(`id:${idFor(state, "remove")}`)).toBe(0);
    expect(app.count(`id:${idFor(state, "preview")}`)).toBe(0);
  });

  test("a busy row cannot open the picker or remove its image by pointer or keyboard", async () => {
    const state = `${unit}-busy`;
    const app = await openUnit(unit, { platform: "linux" }, { state });
    const uploadID = `id:${idFor(state, "upload")}`;
    const removeID = `id:${idFor(state, "remove")}`;
    for (const target of [uploadID, removeID]) {
      expect(app.enabled(target)).toBe(false);
      await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.keyboard.press("space");
    expect(app.picks()).toHaveLength(0);
    expect(probeCount(app, `${state}:remove:0`)).toBe(0);
    expect(app.count(removeID)).toBe(1);
  });

  for (const key of [null, "enter", "space"]) {
    test(`passes the picked file to save exactly once by ${key ?? "pointer"}`, async () => {
      const state = `${unit}-empty`;
      const app = await openUnit(unit, { platform: "linux" }, { state });
      if (!headless(app)) return;
      const data = new TextEncoder().encode(machineProviderLogoSvg);
      app.onPick(() => [{ name: "brand.svg", type: "image/svg+xml", data }]);
      if (key) {
        await app.keyboard.press("tab");
        await app.keyboard.press(key);
      } else {
        await app.press(`id:${idFor(state, "upload")}`);
      }
      await app.waitFor(`id:${idFor(state, "preview")}`);
      expect(app.picks()).toHaveLength(1);
      expect(probeCount(app, `${state}:pick:brand.svg:image/svg+xml:${data.join(",")}`)).toBe(1);
      expect(probeCount(app, `${state}:remove:0`)).toBe(0);
      expect(app.count(`id:${idFor(state, "remove")}`)).toBe(1);
    });
  }

  test("cancelling the picker preserves the existing image", async () => {
    const state = `${unit}-ready`;
    const app = await openUnit(unit, {}, { state });
    if (!headless(app)) return;
    app.onPick(() => null);
    await app.press(`id:${idFor(state, "upload")}`);
    expect(app.picks()).toHaveLength(1);
    expect(app.count(`id:${idFor(state, "preview")}`)).toBe(1);
    expect(app.count(`id:${idFor(state, "remove")}`)).toBe(1);
    expect(probeCount(app, `${state}:remove:0`)).toBe(0);
    expect(Object.values(app.storage()).join("\n")).not.toContain(`${state}:pick:`);
  });
});
