import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sourceControlAccountListStates } from "../../src/ui/source-control-account-list.states";
import reactDark from "../../units/source-control-account-list/react.dark.layout.json";
import reactLight from "../../units/source-control-account-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = sourceControlAccountListStates.flatMap(({ id }) => [
  id,
  ...[0, 1].flatMap((group) => [
    `${id}-group-${group}`,
    `${id}-group-${group}-avatar`,
    `${id}-group-${group}-name`,
    `${id}-group-${group}-username`,
    ...[0, 1, 2].flatMap((row) => [
      `${id}-group-${group}-account-${row}`,
      `${id}-group-${group}-account-${row}-source`,
      `${id}-group-${group}-account-${row}-status`,
      `${id}-group-${group}-account-${row}-handle`,
      `${id}-group-${group}-account-${row}-current`,
    ]),
  ]),
]);

describe("SourceControlAccountList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-control-account-list", { colorScheme: scheme });
      for (const id of partIds) {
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
    const app = await openUnit("source-control-account-list");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("credentials of one person share one header, and only same-source credentials show their handle", async () => {
    const app = await openUnit("source-control-account-list");
    expect(app.count("id:accounts-credentials-group-1")).toBe(0);
    expect(app.shows("id:accounts-credentials-group-0-account-2")).toBe(true);
    expect(app.shows("id:accounts-credentials-group-0-account-0-handle")).toBe(false);
    expect(app.texts()).toContain("4f2a9c1e");
    expect(app.texts()).toContain("9b8c7d6e");
  });

  test("the current credential is marked only when the person has more than one", async () => {
    const app = await openUnit("source-control-account-list");
    expect(app.shows("id:accounts-credentials-group-0-account-0-current")).toBe(true);
    expect(app.shows("id:accounts-single-group-0-account-0-current")).toBe(false);
  });

  test("a person's name falls back to the username, and an avatar names its person", async () => {
    const app = await openUnit("source-control-account-list");
    expect(app.texts()).toContain("The Octocat");
    expect(app.accessibility("id:accounts-people-group-1-avatar")?.label).toBe("monalisa avatar");
  });

  test("each credential's actions run for that credential once", async () => {
    const app = await openUnit("source-control-account-list");
    await app.press("id:accounts-credentials-action-4f2a9c1e-7b3d-4e8f-9a01-123456789abc");
    expect(probeCount(app, "accounts-credentials:remove:4f2a9c1e-7b3d-4e8f-9a01-123456789abc")).toBe(1);
    expect(probeCount(app, "accounts-credentials:remove:a2")).toBe(0);
  });
});
