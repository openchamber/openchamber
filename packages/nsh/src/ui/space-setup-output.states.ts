import type { SpaceEntry, SpaceSetupOutput } from "@/lib/spaces/spaces-api";

export const SPACE_ID = "0a12bc34de56";
export const SETUP_UNIT = "space-setup-output";
export const FIRST_DOMAIN = "registry.example.com";
export const SECOND_DOMAIN = "packages.example.org";
export const ALLOWED_DOMAIN = "cache.example.net";
export const BLOCKED_DOMAINS = [FIRST_DOMAIN, SECOND_DOMAIN, ALLOWED_DOMAIN];
export const READ_ERROR = "The output file is unavailable.";
export const DOMAIN_ERROR = "Could not allow this domain.";

export const FAILED_SETUP = {
  state: "failed",
  index: 1,
  total: 3,
  command: "npm ci",
  exitCode: 1,
  timedOut: false,
  startedAt: "2026-09-27T10:00:00.000Z",
  finishedAt: "2026-09-27T10:02:00.000Z",
} satisfies SpaceEntry["setup"];

export const SETUP_OUTPUT = "Resolving dependencies\nCould not download packages.";

const entry: SpaceEntry = {
  id: SPACE_ID,
  name: "Documentation",
  placeId: "fixture",
  machine: null,
  projectDirectory: null,
  directory: null,
  projectFolder: { path: null, found: null },
  state: "running",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: [ALLOWED_DOMAIN] },
  grants: [],
  access: null,
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: FAILED_SETUP,
};

type SetupCase = {
  id: string;
  closed?: boolean;
  mobile?: boolean;
  width?: number;
  locale?: "ar" | "uk";
  entry?: SpaceEntry;
  response?: SpaceSetupOutput | "failed";
  journal?: "ready" | "failed" | "loading";
  domainState?: "opening" | "failed";
};

const failure = { setup: FAILED_SETUP, output: SETUP_OUTPUT };
const single = { ...FAILED_SETUP, index: 0, total: 1 };
const missing = { ...single, command: "pnpm install", exitCode: 127 };

export const spaceSetupOutputStates: readonly SetupCase[] = [
  { id: SETUP_UNIT, entry, response: failure, journal: "ready" },
  { id: `${SETUP_UNIT}-closed`, closed: true, entry, response: failure, journal: "ready" },
  { id: `${SETUP_UNIT}-loading`, entry },
  { id: `${SETUP_UNIT}-read-error`, entry, response: "failed" },
  { id: `${SETUP_UNIT}-missing-entry`, response: { setup: null, output: null } },
  { id: `${SETUP_UNIT}-succeeded`, entry, response: { setup: { state: "done", total: 1 }, output: "Ignored" } },
  { id: `${SETUP_UNIT}-empty`, entry, response: { setup: single, output: "" } },
  { id: `${SETUP_UNIT}-timeout`, entry, response: { setup: { ...single, exitCode: null, timedOut: true }, output: null } },
  { id: `${SETUP_UNIT}-missing-program`, entry, response: { setup: missing, output: "sh: line 1: pnpm: command not found" } },
  { id: `${SETUP_UNIT}-unrecognized-127`, entry, response: { setup: missing, output: "Setup exited with code 127." } },
  { id: `${SETUP_UNIT}-setup-running`, entry: { ...entry, setup: { state: "running", index: 0, total: 1, command: "npm ci" } }, response: failure, journal: "failed" },
  { id: `${SETUP_UNIT}-stopped`, entry: { ...entry, state: "exited" }, response: failure, journal: "ready" },
  { id: `${SETUP_UNIT}-open-network`, entry: { ...entry, network: { mode: "open", domains: [] } }, response: failure, journal: "ready" },
  { id: `${SETUP_UNIT}-journal-loading`, entry, response: failure, journal: "loading" },
  { id: `${SETUP_UNIT}-domain-opening`, entry, response: failure, journal: "ready", domainState: "opening" },
  { id: `${SETUP_UNIT}-domain-error`, entry, response: failure, journal: "ready", domainState: "failed" },
  {
    id: `${SETUP_UNIT}-narrow`,
    width: 390,
    mobile: true,
    locale: "uk",
    entry: { ...entry, name: "Перевірка документації та залежностей в ізольованому просторі для нового випуску" },
    response: { setup: single, output: "Resolving workspace dependencies\n".repeat(42).trimEnd() },
  },
  {
    id: `${SETUP_UNIT}-rtl`,
    locale: "ar",
    entry: { ...entry, name: "مساحة التوثيق" },
    response: { setup: missing, output: "sh: pnpm: command not found" },
    journal: "ready",
  },
];

export const setupFixtureAliases = spaceSetupOutputStates.filter(({ id }) => id !== SETUP_UNIT).map(({ id }) => id);

export function setupFixtureState(id?: string) {
  return spaceSetupOutputStates.find((state) => state.id === id) ?? spaceSetupOutputStates[0];
}
