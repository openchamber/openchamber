import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { autocompleteRowPartsStates, autocompleteRowPartsAutocompleteRowDetailStates } from "../../src/ui/autocomplete-row-parts.states";
import reactDark from "../../units/autocomplete-row-parts/react.dark.layout.json";
import reactLight from "../../units/autocomplete-row-parts/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...autocompleteRowPartsStates, ...autocompleteRowPartsAutocompleteRowDetailStates];

describe("AutocompleteLoadingRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("autocomplete-row-parts", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("autocomplete-row-parts");
    // CSS draws the extension in capitals and leaves textContent as written.
    const extensions = new Map(autocompleteRowPartsAutocompleteRowDetailStates.map(({ id, props }) => [id, props.extension ?? ""]));
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => {
      const extension = extensions.get(node.testID ?? "");
      return extension ? { ...node, text: node.text?.endsWith(extension) ? `${node.text.slice(0, -extension.length)}${extension.toUpperCase()}` : node.text } : node;
    }));
  });
});
