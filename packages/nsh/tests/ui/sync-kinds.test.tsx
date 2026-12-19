import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { syncKindsStates } from "../../src/ui/sync-kinds.states";
import reactDark from "../../units/sync-kinds/react.dark.layout.json";
import reactLight from "../../units/sync-kinds/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = syncKindsStates.flatMap((state) => [state.id, ...Object.keys(state.sync.kinds).map((kind) => `${state.id}-${kind}`)]);

describe("SyncKinds", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every group and kind is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("sync-kinds", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("sync-kinds");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each kind's state shows as its note", async () => {
    const app = await openUnit("sync-kinds");
    const texts = app.texts();
    expect(texts).toContain(t("settings.account.storage.kindState.dirty"));
    expect(texts).toContain(t("settings.account.storage.kindState.error", { message: "The agent file could not be read" }));
    expect(texts).toContain(t("settings.account.storage.kindState.retired"));
    expect(texts).toContain(t("settings.account.storage.kindState.conflict"));
  });

  test("toggling a kind reports it once with the new value", async () => {
    const app = await openUnit("sync-kinds");
    await app.press("id:sync-kinds-themes");
    expect(probeCount(app, "sync-kinds:toggle:themes:true")).toBe(1);
    await app.press("id:sync-kinds-profile");
    expect(probeCount(app, "sync-kinds:toggle:profile:false")).toBe(1);
  });

  test("a kind blocked by policy or retired cannot be toggled and has no menu", async () => {
    const app = await openUnit("sync-kinds");
    expect(app.count("id:sync-kinds-mcp-more")).toBe(0);
    expect(app.count("id:sync-kinds-notes-more")).toBe(0);
    expect(app.count("id:sync-kinds-profile-more")).toBe(1);
  });

  test("pending deletes, bring back and a plan conflict call their actions once", async () => {
    const app = await openUnit("sync-kinds");
    expect(app.texts()).toContain(t("settings.account.storage.kindState.confirmDeletes", { count: 3 }));
    await app.press("id:sync-kinds-skills-confirm-deletes");
    expect(probeCount(app, "sync-kinds:confirm:skills:tok")).toBe(1);
    await app.press("id:sync-kinds-notes-bring-back");
    expect(probeCount(app, "sync-kinds:retire:notes:false")).toBe(1);
    await app.press("id:sync-kinds-plans-resolve-plan-1");
    expect(probeCount(app, "sync-kinds:resolve:plans:plan-1")).toBe(1);
  });

  test("the kind menu is named after its kind and removes it once", async () => {
    const app = await openUnit("sync-kinds");
    const label = t("settings.account.storage.kind.profile");
    expect(app.accessibility("id:sync-kinds-profile-more")?.name).toBe(t("settings.account.storage.kind.more", { kind: label }));
    await app.press("id:sync-kinds-profile-more");
    await app.press("id:sync-kinds-profile-more-remove");
    expect(probeCount(app, "sync-kinds:retire:profile:true")).toBe(1);
  });

  test("while busy the kinds take no presses", async () => {
    const app = await openUnit("sync-kinds");
    await app.press("id:sync-kinds-busy-profile").catch(() => undefined);
    expect(probeCount(app, "sync-kinds-busy:toggle:profile:false")).toBe(0);
    expect(app.enabled("id:sync-kinds-busy-profile-more")).toBe(false);
  });
});
