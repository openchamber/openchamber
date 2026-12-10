import "../../src/host/install";
import { expect, test } from "nsh/test";
import { directoryAction } from "../../src/chat/contracts/directory-action";
import { useTerminalStore } from "@/stores/useTerminalStore";

test("server reconciliation changes only the action's exact directory", () => {
  const own = directoryAction("/contracts/repo/");
  const neighbor = directoryAction("/contracts/repo-other");
  const session = {
    sessionId: "contract-action", cwd: own.directory, createdAt: 1,
    mode: "command" as const, status: "running" as const,
    purpose: { type: "project-action" as const, actionId: "build", executionId: "contract-run" },
  };
  const store = useTerminalStore.getState();
  expect(own.directory).toBe("/contracts/repo");
  expect(own.active()).toBe(false);
  store.reconcileServerSessions(own.directory, [session]);
  expect(own.active()).toBe(true);
  expect(neighbor.active()).toBe(false);
  store.reconcileServerSessions(own.directory, [{ ...session, status: "exited" }]);
  expect(own.active()).toBe(false);
  expect(neighbor.active()).toBe(false);
});
