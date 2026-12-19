import type { Machine, SatelliteProject } from "@/lib/locations/nodes-api";

export type SatelliteProjectsFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  machine: Machine;
  failUnbind?: boolean;
};

const loadedAt = Date.now();
const minutesAgo = (minutes: number) => new Date(loadedAt - minutes * 60_000).toISOString();

const project = (identity: string, state: SatelliteProject["state"], extra: Partial<SatelliteProject> = {}): SatelliteProject => ({
  identity,
  files: [],
  state,
  directory: `/srv/satellite/${identity}`,
  fetchedAt: state === "ready" ? minutesAgo(5) : null,
  error: null,
  ...extra,
});

const machine = (satellite: SatelliteProject[], name = "build-box", id = "node_build_box"): Machine => ({
  id,
  linked: true,
  removal: null,
  name,
  serverId: "srv_build_box",
  source: "pairing",
  routes: [{ kind: "direct", label: "Direct", url: "https://build-box.example.com:4096" }],
  auto: false,
  addedAt: minutesAgo(600),
  lastSeenAt: minutesAgo(1),
  last: { version: "1.9.0", platform: "linux", capabilities: [] },
  reach: "online",
  route: "direct",
  error: null,
  errorCode: null,
  slots: { total: 4, busy: 1, free: 3 },
  projects: null,
  satellite,
  agents: true, checkedAt: minutesAgo(1),
});

const every = [
  project("github.com/example/openchamber", "ready", { files: [".env.local", "config/secrets.json"] }),
  project("github.com/example/website", "ready", { fetchedAt: minutesAgo(90) }),
  project("gitlab.com/example/infra", "cloning"),
  project("git.example.com/team/api", "needs_sign_in"),
  project("github.com/example/docs", "failed", { error: "fatal: could not read Username for 'https://github.com': terminal prompts disabled" }),
  project("github.com/example/mobile", "files_refused", {
    refusedFiles: [
      { path: ".env.local", reason: "The file is larger than 1 MB." },
      { path: "certs/dev.pem", reason: "insecure", code: "insecure_route" },
    ],
  }),
  project("github.com/example/cli", "sending_files"),
  project("github.com/example/sdk", "unknown"),
  project("github.com/example/old", "removing"),
];

export const satelliteProjectsStates: readonly SatelliteProjectsFixtureState[] = [
  { id: "satellite-projects-every-state", width: 560, direction: "ltr", machine: machine(every) },
  { id: "satellite-projects-duplicates", width: 560, direction: "ltr", machine: machine([every[0], { ...every[0], state: "cloning" }, every[2]], "build-box", "node_duplicates") },
  { id: "satellite-projects-empty", width: 560, direction: "ltr", machine: machine([]) },
  {
    id: "satellite-projects-long",
    width: 560,
    direction: "ltr",
    machine: machine([project("github.com/an-organization-with-a-long-name/a-repository-name-that-keeps-going-past-the-row", "needs_sign_in", {
      files: ["config/a-very-long-file-name-that-will-not-fit.json", "secrets/another-long-file-name.env", "third.env"],
    })], "a-machine-name-long-enough-to-wrap-the-sign-in-line", "node_long"),
  },
  { id: "satellite-projects-narrow", width: 240, direction: "ltr", machine: machine(every.slice(0, 4), "build-box", "node_narrow") },
  { id: "satellite-projects-rtl", width: 560, direction: "rtl", machine: machine(every.slice(0, 4), "build-box", "node_rtl") },
  {
    id: "satellite-projects-no-tab",
    width: 560,
    direction: "ltr",
    machine: { ...machine([every[3]], "build-box", "node_link_local"), routes: [{ kind: "direct", label: "Link-local", url: "http://169.254.1.20:4096" }] },
  },
  { id: "satellite-projects-offline", width: 560, direction: "ltr", machine: { ...machine([every[8]], "build-box", "node_offline"), reach: "unreachable" } },
  { id: "satellite-projects-unbind-error", width: 560, direction: "ltr", machine: machine([every[0]], "build-box", "node_error"), failUnbind: true },
];

export function beginSatelliteRemoval(machine: Machine, identity: string): SatelliteProject[] {
  return machine.satellite.map((project) => project.identity === identity ? { ...project, state: "removing" } : project);
}
