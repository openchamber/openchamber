import "../../src/host/install";

import { expect, test } from "nsh/test";

import { startDiagnosticCapture } from "@/lib/diagnostics/capture";
import { getDiagnosticEvents } from "@/lib/diagnostics/timeline";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";

test("with a server on this computer the diagnostics report holds the state at the start, its changes and console errors", () => {
  const server = "http://127.0.0.1:4096";
  window.__OPENCHAMBER_LOCAL_ORIGIN__ = server;
  switchRuntimeEndpoint({ apiBaseUrl: server, runtimeKey: "local" });
  const stop = startDiagnosticCapture({ captureConsole: true });
  useConfigStore.setState({ isInitialized: true });
  console.error("lab failure", new Error("lab failure"));
  stop();
  const actions = getDiagnosticEvents().map((event) => event.action);
  expect(actions).toContain("state snapshot");
  expect(actions).toContain("initialized changed");
  expect(getDiagnosticEvents().filter((event) => event.source === "renderer").length).toBe(1);
});
