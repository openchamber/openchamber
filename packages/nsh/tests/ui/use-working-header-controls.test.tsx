import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { useGitHeaderActions } from "../../src/ui/use-working-header-controls";
import { useWorkingHeaderControlsStates } from "../../src/ui/use-working-header-controls.states";
import reactDark from "../../units/use-working-header-controls/react.dark.layout.json";
import reactLight from "../../units/use-working-header-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...useWorkingHeaderControlsStates];

describe("useWorkingHeaderControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-working-header-controls", { colorScheme: scheme });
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
    const app = await openUnit("use-working-header-controls");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("useGitHeaderActions sends each remote action through runSyncAction and the rest to their sources", async () => {
    const calls: string[] = [];
    const remote = { name: "origin", fetchUrl: "https://example.com/r.git", pushUrl: "https://example.com/r.git" };
    const actions = useGitHeaderActions({
      runSyncAction: async (action, target, forceChoose) => {
        calls.push(`${action}:${target?.name ?? "-"}:${String(forceChoose ?? false)}`);
      },
      removeRemote: (target) => calls.push(`remove:${target.name}`),
      checkoutBranch: (branch) => calls.push(`checkout:${branch}`),
      createBranch: async (name) => {
        calls.push(`create:${name}`);
      },
      renameBranch: async (from, to) => {
        calls.push(`rename:${from}:${to}`);
      },
      applyIdentity: () => calls.push("identity"),
      configureRepository: () => calls.push("configure"),
      openIdentityMenu: () => calls.push("identityMenu"),
      openUpdateBranch: () => calls.push("updateBranch"),
      openReintegrateCommits: () => calls.push("reintegrate"),
      startReview: () => calls.push("review"),
      openWalkthrough: () => calls.push("walkthrough"),
      openPullRequest: () => calls.push("pullRequest"),
    });
    actions.onFetch(remote);
    actions.onPull(remote);
    actions.onSync(remote);
    actions.onPublish();
    actions.onChooseSyncTargets();
    actions.onRemoveRemote(remote);
    actions.onCheckoutBranch("main");
    await actions.onCreateBranch("feature");
    await actions.onRenameBranch("feature", "topic");
    actions.onStartReview();
    actions.onSelectRepository("/workspace/other");
    expect(calls).toEqual([
      "fetch:origin:false",
      "pull:origin:false",
      "sync:origin:false",
      "publish:-:false",
      "sync:-:true",
      "remove:origin",
      "checkout:main",
      "create:feature",
      "rename:feature:topic",
      "review",
    ]);
  });
});

describe("useWorkingHeaderControls controls", () => {
  const base = "use-working-header-controls-base";
  test("the scope menu dispatches the picked scope once and closes", async () => {
    const app = await openUnit("use-working-header-controls");
    await app.press(`id:${base}-scope`);
    expect(app.accessibility(`id:${base}-scope-working`)?.role).toBe("menuitemradio");
    expect(app.count(`id:${base}-scope-staged`)).toBe(0);
    await app.press(`id:${base}-scope-turn`);
    expect(probeCount(app, `${base}:scope:turn`)).toBe(1);
    // The menu leaves after its closing fade.
    await app.waitUntil(() => app.count(`id:${base}-scope-turn`) === 0);
  });

  test("Escape closes the scope menu without a scope change", async () => {
    const app = await openUnit("use-working-header-controls");
    await app.press(`id:${base}-scope`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(`id:${base}-scope-turn`) === 0);
    expect(probeCount(app, `${base}:scope:turn`)).toBe(0);
  });

  test("the view options toggle each setting through its own callback", async () => {
    const app = await openUnit("use-working-header-controls");
    await app.press(`id:${base}-options`);
    await app.press(`id:${base}-options-unreviewed`);
    expect(probeCount(app, `${base}:unreviewedOnly:true`)).toBe(1);
    await app.press(`id:${base}-options`);
    await app.press(`id:${base}-options-wrap`);
    expect(probeCount(app, `${base}:wrapLines`)).toBe(1);
    await app.press(`id:${base}-options`);
    await app.press(`id:${base}-options-whitespace`);
    expect(probeCount(app, `${base}:hideWhitespace`)).toBe(1);
  });

  test("a state without the unreviewed filter or expand control leaves them out of the menu", async () => {
    const app = await openUnit("use-working-header-controls");
    const plain = "use-working-header-controls-plain";
    await app.press(`id:${plain}-options`);
    expect(app.count(`id:${plain}-options-unreviewed`)).toBe(0);
    expect(app.count(`id:${plain}-options-expand`)).toBe(0);
    expect(app.count(`id:${plain}-options-wrap`)).toBe(1);
  });
});
