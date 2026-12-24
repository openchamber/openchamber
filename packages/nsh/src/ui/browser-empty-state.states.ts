import type { DevServerDiscovery } from "@/lib/browser/devServers";

import type { BrowserServer } from "./browser-empty-state";

type DiscoveredServer = Extract<DevServerDiscovery, { kind: "ready" }>["servers"][number];
type ServerFixture = {
  candidate: BrowserServer;
  discovery?: DiscoveredServer;
  folder?: { path: string; label: string; worktree?: boolean };
};

export const project = { path: "/nodes/000000000003/studio", label: "Studio" };
export const worktree = { path: "/nodes/000000000003/landing-page", label: "Landing page", worktree: true };
const space = { path: "/spaces/000000000001", label: "Preview lab" };
const stoppedSpace = { path: "/spaces/000000000002", label: "Paused lab" };
const favicon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14'%3E%3Cpath fill='%235b42c9' d='M1 1h12v12H1z'/%3E%3C/svg%3E";

function server(
  port: number,
  address: string,
  command: string,
  options: {
    title?: string;
    icon?: string;
    folder?: ServerFixture["folder"];
    outsideWork?: boolean;
    notWebPage?: boolean;
    browserProcess?: boolean;
    loopback?: boolean;
    announced?: boolean;
  } = {},
): ServerFixture {
  const url = `http://${address}`;
  const page = options.notWebPage ? null : options.title || options.icon
    ? { title: options.title ?? null, icon: options.icon ?? null }
    : undefined;
  return {
    candidate: {
      port, url, address, command, page,
      announced: options.announced ?? false,
      loopback: options.loopback ?? false,
      outsideWork: options.outsideWork ?? false,
      notWebPage: options.notWebPage ?? false,
      browserProcess: options.browserProcess ?? false,
    },
    discovery: options.announced ? undefined : {
      port, url, command, page,
      directory: options.outsideWork ? "/tmp/outside-project" : options.folder?.path,
    },
    folder: options.folder,
  };
}

export type BrowserEmptyStateState = {
  id: `browser-empty-state-${string}`;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  directory: string;
  visible: boolean;
  discovery?: "ready" | "unavailable";
  remoteOnly?: boolean;
  space?: { name: string; stopped?: boolean };
  servers: readonly ServerFixture[];
};

export const initialHiddenPorts = [4301, 4600, 4601];
export const browserEmptyStateLocale = "fr";

export const browserEmptyStateColumns: readonly (readonly BrowserEmptyStateState[])[] = [
  [
    { id: "browser-empty-state-base", width: 240, height: 236, direction: "ltr", directory: "/fixture/loading", visible: false, servers: [] },
    { id: "browser-empty-state-ready", width: 240, height: 236, direction: "ltr", directory: "/nodes/000000000001", visible: true, discovery: "ready", servers: [] },
    { id: "browser-empty-state-unavailable", width: 240, height: 268, direction: "ltr", directory: "/nodes/000000000002", visible: true, discovery: "unavailable", servers: [] },
  ],
  [
    {
      id: "browser-empty-state-grouped", width: 304, height: 485, direction: "ltr",
      directory: project.path, visible: true, discovery: "ready",
      servers: [
        server(4300, "studio.example:4300/design", "vite", { title: "Design preview", icon: favicon, folder: project }),
        server(4301, "tools.example:4301", "docs dev", { folder: project }),
        server(4302, "branches.example:4302", "pnpm dev", { folder: worktree }),
        server(4303, "storybook.example:4303", "Storybook"),
      ],
    },
    {
      id: "browser-empty-state-announced", width: 304, height: 340, direction: "ltr",
      directory: "/nodes/000000000006", visible: false,
      servers: [server(4200, "localhost:4200", "", { announced: true, loopback: true })],
    },
  ],
  [
    {
      id: "browser-empty-state-space", width: 255, height: 380, direction: "ltr",
      directory: space.path, visible: true, discovery: "ready", remoteOnly: true, space: { name: space.label },
      servers: [server(4400, "lab.example:4400", "Lab preview", { folder: space })],
    },
    {
      id: "browser-empty-state-remote", width: 255, height: 440, direction: "ltr",
      directory: "/fixture/remote", visible: true, discovery: "ready", remoteOnly: true,
      servers: [server(4500, "localhost:4500/report", "Report preview", { loopback: true })],
    },
  ],
  [
    {
      id: "browser-empty-state-all-hidden", width: 220, height: 360, direction: "ltr",
      directory: "/nodes/000000000007", visible: true, discovery: "ready",
      servers: [
        server(4600, "outside.example:4600", "External preview", { outsideWork: true }),
        server(4601, "worker.example:4601", "Queue worker", { notWebPage: true }),
        server(4602, "debug.example:4602", "chromium --remote-debugging-port=4602", { browserProcess: true }),
      ],
    },
    {
      id: "browser-empty-state-stopped", width: 220, height: 252, direction: "ltr",
      directory: stoppedSpace.path, visible: true, space: { name: stoppedSpace.label, stopped: true }, servers: [],
    },
  ],
  [
    {
      id: "browser-empty-state-narrow", width: 180, height: 460, direction: "ltr",
      directory: "/nodes/000000000004", visible: true, discovery: "ready",
      servers: [server(4700, "preview.example:4700/some/particularly/long/address", "vite", { title: "Documentation previews for the customer dashboard and billing settings" })],
    },
    {
      id: "browser-empty-state-rtl", width: 180, height: 460, direction: "rtl",
      directory: "/nodes/000000000005", visible: true, discovery: "ready",
      servers: [server(4800, "preview.example:4800/account", "vite", { title: "واجهة إعدادات الحساب والفواتير" })],
    },
  ],
];

export const browserEmptyStateStates = browserEmptyStateColumns.flat();
