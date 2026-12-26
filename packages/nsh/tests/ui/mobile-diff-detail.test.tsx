import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/mobile-diff-detail/react.dark.layout.json";
import reactLight from "../../units/mobile-diff-detail/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "mobile-diff-detail";

describe("MobileDiffDetail", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`) || node.testID.startsWith(`${P}-text-body`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    // The line under "Working tree clean" is picked at random.
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => ({ ...node, text: node.text?.replace(/^(Working tree clean).+$/, "$1") })));
  });

  test("the header names the file and its folder, and back goes back once", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain("reconnect.ts");
    expect(texts).toContain("packages/ui/src/sync");
    expect(app.accessibility(`id:${P}-loading-back`)?.name).toBe(t("header.actions.backAria"));
    await app.press(`id:${P}-loading-back`);
    expect(probeCount(app, `${P}-loading:back`)).toBe(1);
  });

  test("each state says what React says", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    for (const key of [
      "diffView.state.loadingDiff",
      "mobile.changes.diffDetail.missingTitle",
      "diffView.unavailable.nestedRepositoryTitle",
      "diffView.unavailable.untrackedDirectoryTitle",
      "mobile.changes.diffDetail.loadFailed",
      "diffView.binary.unavailable",
      "mobile.changes.diffDetail.imageUnavailable",
      "gitView.empty.cleanTitle",
    ] as const) {
      expect(texts).toContain(t(key));
    }
    expect(texts).toContain(t("diffView.change.renamedFrom", { from: "packages/ui/src/sync/reconnect.ts" }));
    expect(texts).toContain("fatal: bad object HEAD");
  });

  test("retry runs once", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-error-retry`);
    expect(probeCount(app, `${P}-error:retry`)).toBe(1);
  });

  test("the review button says what pressing it does and a missing file has none", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-loading-reviewed`)?.name).toBe(t("diffView.actions.markReviewed"));
    expect(app.accessibility(`id:${P}-error-reviewed`)?.name).toBe(t("diffView.actions.unmarkReviewed"));
    expect(app.count(`id:${P}-missing-reviewed`)).toBe(0);
    await app.press(`id:${P}-loading-reviewed`);
    expect(probeCount(app, `${P}-loading:toggleReviewed`)).toBe(1);
  });

  test("the comment button is named for commenting on the file", async () => {
    const app = await openUnit(P);
    expect(app.accessibility(`id:${P}-loading-comment`)?.name).toBe(t("inlineComment.actions.commentOnFile"));
  });
});
