import type { SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";
import type { SpacePlace } from "@/lib/spaces/spaces-api";

export const NEW_SPACE_FRAME = { width: 900, height: 560 };

export const NEW_SPACE_PROJECT = { id: "project-openchamber", path: "/home/dev/openchamber" };

export const NEW_SPACE_PLACES: SpacePlace[] = [
  { id: "docker-local", machine: null, available: true, hostIsolation: true, version: "27.3.1", setup: null },
];

export const NEW_SPACE_CHANGED_FILES = ["src/app.ts", "packages/ui/src/components/session/spaces/NewSpaceDialog.tsx"];

export const NEW_SPACE_CURRENT_PROVIDER = "anthropic";

export const NEW_SPACE_CATALOG = [
  { id: "anthropic", name: "Anthropic", supported: true, storedKey: true, storedLogin: false },
  { id: "openai", name: "OpenAI", supported: true, storedKey: false, storedLogin: false },
];

export const NEW_SPACE_PROVIDERS: SpaceModelProviderOption[] = [
  { id: "anthropic", name: "Anthropic", key: { upstream: "https://api.anthropic.com/v1", envName: "ANTHROPIC_API_KEY" }, storedKey: true, storedLogin: false, custom: null },
  { id: "openai", name: "OpenAI", key: { upstream: "https://api.openai.com/v1", envName: "OPENAI_API_KEY" }, storedKey: false, storedLogin: false, custom: null },
];

export const NEW_SPACE_TEST_ID = "new-space";

export const newSpaceFixtureScenarios = {
  default: { mobile: false, places: NEW_SPACE_PLACES, files: NEW_SPACE_CHANGED_FILES },
  mobile: { mobile: true, places: NEW_SPACE_PLACES, files: NEW_SPACE_CHANGED_FILES },
  clean: { mobile: false, places: NEW_SPACE_PLACES, files: [] },
  missing: { mobile: false, places: [], files: NEW_SPACE_CHANGED_FILES },
  multi: {
    mobile: false,
    places: [
      ...NEW_SPACE_PLACES,
      { id: "docker-workshop", machine: "Workshop", available: true, hostIsolation: false, version: "27.2.2", setup: null },
    ] satisfies SpacePlace[],
    files: NEW_SPACE_CHANGED_FILES,
  },
};

export function newSpaceFixtureScenario(scenario: string | null | undefined) {
  if (scenario === "mobile") return newSpaceFixtureScenarios.mobile;
  if (scenario === "clean") return newSpaceFixtureScenarios.clean;
  if (scenario === "missing") return newSpaceFixtureScenarios.missing;
  if (scenario === "multi") return newSpaceFixtureScenarios.multi;
  return newSpaceFixtureScenarios.default;
}

export type NewSpaceDialogState = { id: string; width: number; direction: "ltr" | "rtl" };

export const newSpaceDialogStates: readonly NewSpaceDialogState[] = [
  { id: `${NEW_SPACE_TEST_ID}-popup`, width: NEW_SPACE_FRAME.width, direction: "ltr" },
];
