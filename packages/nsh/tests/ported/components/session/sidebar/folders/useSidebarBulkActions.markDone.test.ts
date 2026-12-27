import { describe, expect, open, test } from "nsh/test";

import { selectSessionsToMarkDone } from "../../../../../../src/ported/components/session/sidebar/folders/useSidebarBulkActions";
import { sessions } from "./useSidebarBulkActions.fixture";

const openBulk = (scenario: string) => open("./useSidebarBulkActions.fixture.tsx", { host: { params: { scenario } } });

describe("bulk Mark done", () => {
  test("selects only known roots that are still in work", () => {
    expect(selectSessionsToMarkDone(["root", "btw", "subagent", "finished", "archived", "gone"], sessions).map(({ id }) => id)).toEqual(["root", "btw"]);
  });

  test("submits the eligible roots and leaves only the failure selected", async () => {
    const app = await openBulk("partial");
    expect(app.texts()).toContain("show:true enabled:true");
    await app.press("id:done");
    expect(app.texts()).toContain("submitted:root,btw,other selected:other");
  });

  test("renders the recorded failure cause and preserves the failed target", async () => {
    const app = await openBulk("failure");
    await app.press("id:done");
    await app.waitFor("text:folder is gone");
    expect(app.texts()).toContain("submitted:root,other selected:other");
  });

  for (const scenario of ["whole", "relist"]) {
    test(`finishes complete work only, including a whole work removed mid-batch (${scenario})`, async () => {
      const app = await openBulk(scenario);
      await app.press("id:done");
      expect(app.texts()).toContain("finished:whole:root,btw");
    });
  }

  test("a stale batch leaves its selection intact", async () => {
    const app = await openBulk("stale");
    await app.press("id:done");
    expect(app.texts()).toContain("submitted:root,other selected:root,other");
  });

  test("no eligible roots disables the action, and turning work off hides it", async () => {
    const disabled = await openBulk("disabled");
    expect(disabled.texts()).toContain("show:true enabled:false");
    await disabled.press("id:done");
    expect(disabled.texts()).toContain("submitted: selected:finished,subagent");
    const off = await openBulk("off");
    expect(off.texts()).toContain("show:false enabled:false");
  });
});

describe("Escape in selection mode", () => {
  for (const scenario of ["chat-idle", "chat-running"]) {
    test(`leaves the selection though a chat that opened after it began bound Escape too (${scenario})`, async () => {
      const app = await openBulk(scenario);
      expect(app.texts()).toContain("submitted: selected:root,btw,subagent,other");
      await app.press("id:open-chat");
      await app.keyboard.press("Escape");
      expect(app.texts()).toContain("submitted: selected:");
    });
  }
});
