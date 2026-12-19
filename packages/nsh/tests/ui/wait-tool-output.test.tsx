import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { waitToolOutputStates } from "../../src/ui/wait-tool-output.states";
import reactDark from "../../units/wait-tool-output/react.dark.layout.json";
import reactLight from "../../units/wait-tool-output/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...waitToolOutputStates];

describe("WaitToolOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("wait-tool-output", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(0);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("wait-tool-output");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a script wait shows its code", async () => {
    const app = await openUnit("wait-tool-output");
    expect(app.accessibility("id:wait-tool-output-script-code")?.name).toContain("until curl -sf localhost:5173; do");
  });

  test("a list shows each waiting entry, and malformed data draws nothing", async () => {
    const app = await openUnit("wait-tool-output");
    expect(app.count("id:wait-tool-output-listed-wait-w1")).toBe(1);
    expect(app.count("id:wait-tool-output-listed-wait-w3")).toBe(1);
    expect(app.count("id:wait-tool-output-listed-empty-waiting")).toBe(0);
    expect(app.count("id:wait-tool-output-invalid-waiting")).toBe(0);
  });

  test("a watched pull request is named by its number and title, with its translated status", async () => {
    const app = await openUnit("wait-tool-output");
    const texts = app.texts();
    expect(texts).toContain("#42 Keep the composer focused");
    expect(texts).toContain(t("chat.toolPart.openchamber.pr.status.pending"));
    expect(texts).toContain("#47");
    expect(texts).toContain("https://github.com/acme/app/pull/43");
    expect(texts).toContain(t("chat.toolPart.openchamber.pr.status.waking"));
  });

  test("a pull request wait shows its status only when the label is one, and without a link it is a plain wait row", async () => {
    const app = await openUnit("wait-tool-output");
    const texts = app.texts();
    expect(texts).toContain("#45 Ship the reply editor");
    expect(texts).toContain(t("chat.toolPart.openchamber.pr.status.open"));
    expect(texts).toContain("#46 Label that is no status");
    expect(texts).not.toContain("reviewing");
    expect(texts).toContain("#51 Pull request without a link (pending)");
    expect(texts).toContain(t("chat.waits.timer", { minutes: 10 }));
    expect(texts).toContain("Linear");
  });

  test("sources take the translated names of built-in sources and their own title otherwise", async () => {
    const app = await openUnit("wait-tool-output");
    const texts = app.texts();
    expect(texts).toContain(t("chat.waits.source.timer"));
    expect(texts).toContain(t("chat.waits.source.script"));
    expect(texts).toContain(t("chat.waits.source.pr"));
    expect(texts).toContain("Issue closes");
    expect(texts).toContain("Deploy finishes");
    expect(texts).toContain(t("chat.toolPart.openchamber.wait.sources"));
    expect(app.count("id:wait-tool-output-listed-sources-only-waiting")).toBe(0);
  });
});
