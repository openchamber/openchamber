import { Workspace } from "openchamber-native";

const inFlight = new Map<string, Promise<void>>();

/** The shell and its sidebar share the initial read while both are starting. */
export function loadSelectedSidebarPreview(server: string, directory: string): Promise<void> {
  const key = JSON.stringify([server, directory]);
  const existing = inFlight.get(key);
  if (existing) return existing;
  const request = Workspace.loadSidebarPreview(directory).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}
