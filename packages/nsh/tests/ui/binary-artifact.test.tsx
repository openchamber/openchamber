import { describe, expect, test } from "nsh/test";

import { binaryArtifactStates } from "../../src/ui/binary-artifact.states";
import interactions from "../../units/binary-artifact/interactions.json";
import reactDark from "../../units/binary-artifact/react.dark.layout.json";
import reactLight from "../../units/binary-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

type ArtifactReference = { nodes: (ReferenceNode & { text: string | null })[] };

const unit = "binary-artifact";
const states = binaryArtifactStates.flat();
const download = `${unit}-base-download`;
const disabled = `${unit}-disabled-download`;
const openOutside = `${unit}-disabled-open`;
const controls = [download, disabled, openOutside];

function referenceFor(scheme: "light" | "dark"): ArtifactReference {
  return scheme === "light" ? reactLight : reactDark;
}

async function openArtifact(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
  await app.waitFor(`id:${unit}-base`);
  return app;
}

describe("BinaryArtifact", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state has React's height, fill, and text (${scheme})`, async () => {
      const app = await openArtifact(scheme);
      const reference = referenceFor(scheme);
      const required = states.flatMap(({ id }) => [id, `${id}-frame`, `${id}-content`]).concat(controls);
      for (const id of required) {
        expect(reference.nodes.filter((node) => node.testID === id)).toHaveLength(1);
        expect(app.count(`id:${id}`)).toBe(1);
      }

      expectHeightsAndFills(app, reference, required.concat(
        reference.nodes.filter((node) => node.testID.endsWith("-meta")).map((node) => node.testID),
      ));

      for (const { id, props } of states) {
        const titleID = `${id}-content-title`;
        const descriptionID = `${id}-content-description`;
        expect(reference.nodes.find((node) => node.testID === titleID)?.text).toBe(props.name);
        expect(app.accessibility(`id:${titleID}`)?.name).toBe(props.name);
        const description = reference.nodes.find((node) => node.testID === descriptionID)?.text;
        if (props.description === "") {
          expect(description).toBeUndefined();
          expect(app.count(`id:${descriptionID}`)).toBe(0);
        } else {
          expect(description).toBeTruthy();
          expect(app.accessibility(`id:${descriptionID}`)?.name).toBe(description);
        }
      }
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("type comes from the path; missing size and extension do not leave separators or an empty bar", async () => {
    const app = await openArtifact();
    const texts = app.texts();
    for (const text of ["ZIP · 1.5 KB", "DOC", "0 B", "BIN · 42 B", "ZIP · 2.0 GB", "WAV · 10 MB"]) {
      expect(texts).toContain(text);
    }
    expect(app.count(`id:${unit}-no-metadata-meta`)).toBe(0);
    expect(app.accessibility(`id:${unit}-unreadable-content-description`)?.name)
      .toBe("Cette archive est illisible. Le fichier est peut-être endommagé.");
  });

  test("the supplied actions keep their accessible names and disabled behavior", async () => {
    const app = await openArtifact();
    for (const id of controls) {
      const expected = referenceFor("light").nodes.find((node) => node.testID === id);
      expect(expected?.text).toBeTruthy();
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "button",
        name: expected?.text,
        disabled: id === disabled,
      });
    }
    expect(app.enabled(`id:${disabled}`)).toBe(false);
    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, disabled)).toBe(0);
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openArtifact();
      for (const step of scenario.steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else await app.keyboard.press(step.key.toLowerCase());
      }

      const target = scenario.from === `${unit}-base` ? download : openOutside;
      const activation = scenario.steps.some((step) => "press" in step || ("key" in step && (step.key === "Enter" || step.key === "Space")));
      for (const id of controls) {
        expect(probeCount(app, id)).toBe(id === target && activation ? 1 : 0);
      }
      if (!activation) {
        const expected = referenceFor("light").nodes.find((node) => node.testID === target)?.states?.hover?.background;
        expect(expected).toBeTruthy();
        expectReactBox({ id: target, hover: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, { id: target, hover: expected });
      }
    });
  }
});
