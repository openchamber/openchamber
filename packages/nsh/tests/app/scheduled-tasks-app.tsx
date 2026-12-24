import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { createProjectIdFromPath } from "@/lib/projectId";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { ScheduledTasksPage } from "../../src/app/scheduled-tasks/scheduled-tasks-page";
import { bridgeThemes } from "../../src/state/theme-bridge";
import { Toaster } from "../../src/ui/sonner";
import { installScreenProviders } from "./screen-providers";

const TASK: ScheduledTask = {
  id: "nightly",
  name: "Nightly triage",
  enabled: false,
  schedule: { kind: "weekly", times: ["09:00"], weekdays: [1], timezone: "UTC" },
  execution: { prompt: "Triage the new issues.", providerID: "anthropic", modelID: "claude-sonnet-5-5" },
  state: { createdAt: 1, updatedAt: 1 },
};
const SETTINGS = {
  projects: ["/work/alpha", "/work/beta"].map((path) => ({ id: createProjectIdFromPath(path), path })),
  activeProjectId: createProjectIdFromPath("/work/beta"),
};
const requests = signal<string[]>([]);
const stored = signal<ScheduledTask[]>(host.params.tasks === "one" ? [TASK] : []);
type Answer = Partial<typeof SETTINGS> & { task?: ScheduledTask; tasks?: ScheduledTask[]; error?: string };
const json = (body: Answer, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://stand.invalid").pathname;
  if (path === "/api/config/settings") return json(SETTINGS);
  if (!path.endsWith("/scheduled-tasks")) return json({});
  const method = init?.method ?? "GET";
  requests.set([...requests(), `${method} ${path}`]);
  if (host.params.locked === "true") return json({ error: "Task store is locked" }, 503);
  if (method === "PUT") {
    const { task } = JSON.parse(String(init?.body));
    stored.set([{ ...TASK, ...task }]);
    return json({ task: stored()[0], tasks: stored() });
  }
  return json({ tasks: stored() });
};

installScreenProviders("/work/beta");
bridgeThemes();
useProjectsStore.setState(SETTINGS);

mount(() => (
  <View class="size-full bg-background">
    <Text testID="requests">{requests().join("|")}</Text>
    <Text testID="stored">{stored().map(({ name, enabled, execution }) => `${name}:${enabled}:${execution.prompt}`).join("|")}</Text>
    <View class="flex-1"><ScheduledTasksPage /></View>
    <Toaster />
  </View>
));
