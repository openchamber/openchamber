import { expect, test } from "nsh/test";

import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { openChildSession } from "../../src/app/surfaces/open-child";

test("a subagent opens in one read-only tab beside its parent", () => {
  useUIStore.setState({ isMobile: false, contextPanelByDirectory: {} });
  useSessionUIStore.setState({ currentSessionId: "ses_parent" });
  openChildSession("/work/app", "ses_child", "Explore", "/work/tree");
  openChildSession("/work/app", "ses_child", "Explore", "/work/tree");
  const tabs = useUIStore.getState().contextPanelByDirectory["/work/app"]?.tabs.filter((tab) => tab.mode === "chat") ?? [];
  expect(tabs.length).toBe(1);
  expect(tabs[0]?.dedupeKey).toBe("session:ses_child");
  expect(tabs[0]?.readOnly).toBe(true);
  expect(tabs[0]?.targetDirectory).toBe("/work/tree");
  expect(useSessionUIStore.getState().currentSessionId).toBe("ses_parent");
});
