import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  USE_BRANCH_PUSH_ID, branchPushContext, branchPushError, branchPushId, branchPushReview, useBranchPushScenarios,
} from "../../src/ui/use-branch-push.states";
import type { UseBranchPushScenario } from "../../src/ui/use-branch-push.states";
import reactDark from "../../units/use-branch-push/react.dark.layout.json";
import reactLight from "../../units/use-branch-push/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const push = (scenario: UseBranchPushScenario) => `id:${branchPushId(scenario)}-push`;
const review = (scenario: UseBranchPushScenario) => `id:${branchPushId(scenario)}-review`;
const toast = `id:${USE_BRANCH_PUSH_ID}-toast`;
const busy = "Another Git transfer is still running. Try again once it finishes.";

describe("useBranchPush", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all resting cases and controls match React's height, fill and text, ${scheme}`, async () => {
      const app = await openUnit(USE_BRANCH_PUSH_ID, { colorScheme: scheme });
      const containers = useBranchPushScenarios.map(branchPushId);
      const ids = useBranchPushScenarios.flatMap((scenario) => {
        const id = branchPushId(scenario);
        return [id, `${id}-push`, `${id}-review`];
      });
      for (const id of [...ids, `${USE_BRANCH_PUSH_ID}-language-en`]) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
        if (!containers.includes(id)) {
          expect(expected?.text).toBeTruthy();
          expect(app.accessibility(`id:${id}`)?.name).toBe(expected?.text);
        }
      }
    });
    test(`hover on the two actions matches React, ${scheme}`, async () => {
      const app = await openUnit(USE_BRANCH_PUSH_ID, { colorScheme: scheme });
      for (const action of ["push", "review"]) {
        const id = `${branchPushId("ok")}-${action}`;
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected?.states?.hover).toBeDefined();
        await app.hover(`id:${id}`);
        expectReactBox({ id, hover: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, hover: expected?.states?.hover?.background,
        });
      }
    });
  }

  test("push and review have distinct button names, are available while busy, and respect disabled", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    for (const scenario of useBranchPushScenarios) {
      expect(app.accessibility(push(scenario))).toMatchObject({ role: "button", name: "Push" });
      expect(app.accessibility(review(scenario))).toMatchObject({ role: "button", name: "Push for review" });
      expect(app.enabled(push(scenario))).toBe(scenario !== "disabled");
      expect(app.enabled(review(scenario))).toBe(scenario !== "disabled");
    }
    for (const id of [push("disabled"), review("disabled")]) {
      await expect(app.press(id)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, "disabled:finish")).toBe(0);
    expect(app.accessibility(`id:${USE_BRANCH_PUSH_ID}-language-en`)).toMatchObject({ role: "button", name: "Arabic" });
    for (let step = 0; step < (useBranchPushScenarios.length - 1) * 2 + 1; step += 1) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.shows(`id:${USE_BRANCH_PUSH_ID}-language-ar`));
  });

  test("Tab focuses Push; Enter runs the prepared transfer with its operation callback even without a branch prop", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, "ok:result:true") === 1);
    expect(probeCount(app, `ok:operation:${branchPushId("ok")}-operation:planned`)).toBe(1);
    expect(probeCount(app, `ok:pushed:refs/heads/${branchPushContext("ok").status.current}`)).toBe(1);
    expect(probeCount(app, "ok:finish")).toBe(1);
    expect(app.count(toast)).toBe(0);
  });

  test("the next Tab focuses Push for review; Space passes the entire intent and recovery callback", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitUntil(() => probeCount(app, "ok:review-result:true") === 1);
    expect(probeCount(app, `ok:review:${JSON.stringify(branchPushReview)}`)).toBe(1);
    expect(probeCount(app, `ok:operation:${branchPushId("ok")}-operation:planned`)).toBe(1);
    expect(probeCount(app, "ok:finish")).toBe(1);
  });

  test("a tracked branch uses the prepared upstream rather than the local name", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(push("tracked"));
    await app.waitUntil(() => probeCount(app, "tracked:result:true") === 1);
    expect(probeCount(app, "tracked:pushed:refs/heads/published")).toBe(1);
    expect(app.shows(`id:${branchPushId("tracked")}-open`)).toBe(false);
  });

  test("busy says why and no operation runs", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(push("busy"));
    await app.waitUntil(() => probeCount(app, "busy:result:false") === 1 && app.shows(toast));
    expect(app.texts()).toContain(busy);
    expect(probeCount(app, "busy:finish")).toBe(0);
  });

  test("with no directory, review returns false without attempting recovery or showing a toast", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(review("no-directory"));
    await app.waitUntil(() => probeCount(app, "no-directory:review-result:false") === 1);
    expect(probeCount(app, "no-directory:finish")).toBe(0);
    expect(app.count(toast)).toBe(0);
  });

  for (const [scenario, description] of [["fails", branchPushError], ["pending", "pending"], ["unreported", null], ["stale", null]] as const) {
    test(`${scenario} returns false and releases the operation`, async () => {
      const app = await openUnit(USE_BRANCH_PUSH_ID);
      await app.press(push(scenario));
      await app.waitUntil(() => probeCount(app, `${scenario}:result:false`) === 1);
      expect(probeCount(app, `${scenario}:finish`)).toBe(1);
      if (scenario === "stale") {
        expect(app.count(toast)).toBe(0);
      } else {
        await app.waitUntil(() => app.shows(toast));
        expect(app.accessibility(toast)?.name).toBe(description ? `Publish failed. ${description}` : "Publish failed");
      }
    });
  }

  test("invalid review options get their translated explanation, not the generic review error", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(review("invalid-review"));
    await app.waitUntil(() => probeCount(app, "invalid-review:review-result:false") === 1 && app.shows(toast));
    expect(app.texts()).toContain("Topic and hashtags take letters, digits, dots, dashes and underscores only.");
    expect(probeCount(app, "invalid-review:finish")).toBe(1);
  });

  for (const scenario of ["publish", "contributor", "contributor-empty"] as const) {
    test(`${scenario} opens Publish and Escape returns a null selection`, async () => {
      const app = await openUnit(USE_BRANCH_PUSH_ID);
      const open = `id:${branchPushId(scenario)}-open`;
      expect(app.shows(open)).toBe(false);
      await app.press(push(scenario));
      await app.waitUntil(() => app.shows(open) && app.shows("role:dialog[Publish]"));
      expect(probeCount(app, `${scenario}:finish`)).toBe(0);
      expect(app.accessibility("role:button[Cancel]")).toMatchObject({ role: "button", name: "Cancel" });
      if (scenario === "publish") expect(app.enabled("role:button[Publish]")).toBe(false);
      await app.keyboard.press("escape");
      await app.waitUntil(() => probeCount(app, `${scenario}:result:false`) === 1);
      expect(app.shows(open)).toBe(false);
      expect(probeCount(app, `${scenario}:${scenario === "publish" ? "publish" : "contributor"}-select:null`)).toBe(1);
      expect(probeCount(app, `${scenario}:finish`)).toBe(1);
    });
  }

  test("Publish gives the chosen remote and ref back to the pending transfer", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(push("publish-ready"));
    await app.waitUntil(() => app.shows("role:dialog[Publish]"));
    expect(app.enabled("role:button[Publish]")).toBe(true);
    await app.press("role:button[Publish]");
    await app.waitUntil(() => probeCount(app, "publish-ready:result:true") === 1);
    expect(probeCount(app, 'publish-ready:publish-select:{"push":{"remoteName":"origin","ref":"refs/heads/feature/sidebar"}}')).toBe(1);
    expect(probeCount(app, "publish-ready:pushed:refs/heads/feature/sidebar")).toBe(1);
  });

  test("a contributor choice passes the remote name to the pending transfer", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(push("contributor"));
    await app.waitUntil(() => app.shows("role:dialog[Publish]"));
    expect(app.accessibility("role:button[origin Your fork]")?.name).toBe("origin Your fork");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, "contributor:result:true") === 1);
    expect(probeCount(app, "contributor:contributor-select:origin")).toBe(1);
  });

  test("switching to Arabic changes the control name and the busy message", async () => {
    const app = await openUnit(USE_BRANCH_PUSH_ID);
    await app.press(`id:${USE_BRANCH_PUSH_ID}-language-en`);
    await app.waitUntil(() => app.shows(`id:${USE_BRANCH_PUSH_ID}-language-ar`));
    expect(app.accessibility(push("busy"))?.name).not.toBe("Push");
    await app.press(push("busy"));
    await app.waitUntil(() => app.shows(toast));
    expect(app.accessibility(toast)?.name).toMatch(/[\u0600-\u06ff]/);
  });
});
