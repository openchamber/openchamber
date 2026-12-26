import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { officePreviewDocument } from "../../src/ui/office-artifact";
import { officeArtifactStates } from "../../src/ui/office-artifact.states";
import reactDark from "../../units/office-artifact/react.dark.layout.json";
import reactLight from "../../units/office-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "office-artifact";
const target = (suffix: string) => `id:${unit}-${suffix}`;

describe("OfficeArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("office-artifact", { colorScheme: scheme });
      for (const { id } of officeArtifactStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("office-artifact");
    await app.waitUntil(() => app.texts().includes("Loading"));
    // NSH draws the row numbers and column names after the cells, so the whole table reads in another order.
    expectReactTexts(app, reactLight.nodes.filter((node: { testID: string | null }) => !["editable", "workbook", "protected"].some((state) => node.testID === `${unit}-${state}`)));
  });

  test("a document is passed to a sandbox with its own origin and no network sources", () => {
    const output = officePreviewDocument('<p title="a">Deck & contents</p>', 'A "deck"');
    expect(output).toContain('sandbox="allow-scripts"');
    expect(output).not.toContain("allow-same-origin");
    expect(output).toContain('title="A &quot;deck&quot;"');
    expect(output).toContain('srcdoc="&lt;p title=&quot;a&quot;&gt;Deck &amp; contents&lt;/p&gt;"');
    expect(output).toContain("default-src 'none'");
  });

  test("a page shows its slide count while a workbook shows letters, row labels, and data columns", async () => {
    const app = await openUnit(unit);
    await app.waitFor(target("deck-page"));
    await app.waitFor(target("workbook-workbook-table"));
    expect(app.texts().join("\n")).toContain("3 slides");
    expect(app.texts().join("\n")).toContain("1 slide");
    expect(app.texts()).toContain("A");
    expect(app.texts()).toContain("B");
    expect(app.texts()).toContain("3");
    expect(app.texts().join("\n")).toContain("3 rows · 2 columns");
  });

  test("parse failure retains the download action and reports the unreadable document", async () => {
    const app = await openUnit(unit);
    await app.waitFor(target("parse-error-download"));
    expect(app.texts().join("\n")).toContain("damaged or protected with a password");
    await app.press(target("parse-error-download"));
    expect(probeCount(app, `${unit}-parse-error:download`)).toBe(1);
  });

  test("read failure offers a named Retry button and the next read opens the document", async () => {
    const app = await openUnit(unit);
    const retry = target("retry-retry");
    await app.waitFor(retry);
    expect(app.texts()).toContain("Couldn't read doc.docx");
    const access = app.accessibility(retry);
    expect({ role: access?.role, label: access?.label, disabled: access?.disabled }).toEqual({ role: "button", label: "Retry", disabled: false });
    await app.press(retry);
    await app.waitFor(target("retry-page"));
    expect(probeCount(app, `${unit}-retry:read`)).toBe(2);
  });

  test("the sheet picker loads the selected sheet and failed layouts offer a retry", async () => {
    const app = await openUnit(unit);
    const select = target("workbook-workbook-sheet");
    await app.waitFor(select);
    expect(app.accessibility(select)?.label).toBe("Sheet");
    await app.press(select);
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, `${unit}-workbook:layout:1:false`) === 1);
    await app.waitFor(target("sheet-error-workbook-retry-layout"));
    await app.press(target("sheet-error-workbook-retry-layout"));
    await app.waitUntil(() => probeCount(app, `${unit}-sheet-error:read`) === 2);
  });

  test("protected sheets never enter editable layout even if a save action is provided", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => probeCount(app, `${unit}-editable:layout:0:true`) === 1);
    await app.waitUntil(() => probeCount(app, `${unit}-protected:layout:0:false`) === 1);
    expect(probeCount(app, `${unit}-protected:layout:0:true`)).toBe(0);
  });
});
