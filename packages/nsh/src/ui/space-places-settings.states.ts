import type { SpaceCleanUp, SpaceDisk, SpaceEntry, SpacePlace } from "@/lib/spaces/spaces-api";

export const spacePlacesSettingsStates = [
  { id: "space-places-settings", variant: "ready", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-reading", variant: "reading", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-read-failed", variant: "failed", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-unavailable", variant: "unavailable", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-setup", variant: "setup", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-disk-reading", variant: "disk-reading", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-disk-failed", variant: "disk-failed", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-image-missing", variant: "image-missing", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-image-pulling", variant: "image-pulling", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-image-failed", variant: "image-failed", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-cleanup-failed", variant: "cleanup-failed", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-cleanup-running", variant: "cleanup-running", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-machine-saving", variant: "machine-saving", width: 620, direction: "ltr", mobile: false },
  { id: "space-places-settings-mobile", variant: "mobile", width: 360, direction: "rtl", mobile: true },
  { id: "space-places-settings-orphans", variant: "orphans", width: 360, direction: "ltr", mobile: true },
  { id: "space-places-settings-translated", variant: "translated", width: 360, direction: "ltr", mobile: true },
] as const;

export type SpacePlacesSettingsState = typeof spacePlacesSettingsStates[number];
export const testMachine = "builder.example.test";
export const unexpected = "The fixture host is unavailable.";
const diskError = "The fixture disk could not be read.";

const docker: SpacePlace = { id: "docker", machine: null, available: true, hostIsolation: true, version: "29.0", setup: null };
const remote = (machine: string, engine: "colima" | "docker_desktop" = "colima"): SpacePlace => ({
  ...docker,
  id: "docker-ssh",
  machine,
  setup: { remedy: null, job: null, memory: { bytes: 12_000_000_000, engine, low: false } },
});
const readyDisk: SpaceDisk = { imageBytes: 1_600_000_000, imagePulling: false, imageFailure: null, toolsBytes: 40_000_000, spacesBytes: 360_000_000, bytesBySpace: {}, freeBytes: 1_000_000_000, freesImage: true };
const missingDisk: SpaceDisk = { ...readyDisk, imageBytes: null, toolsBytes: 0, spacesBytes: 0, freeBytes: 0, freesImage: false };

function entry(id: string, name: string, state: SpaceEntry["state"], placeId: string): SpaceEntry {
  return {
    id, name, state, placeId, machine: placeId === "docker-ssh" ? testMachine : null,
    projectDirectory: null, directory: null, projectFolder: { path: null, found: null },
    stoppedIdle: false, step: null, failure: null, network: null, grants: [],
    access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
  };
}

const localSpaces = [
  entry("000000000001", "Docs", "running", "docker"),
  entry("000000000002", "Build", "exited", "docker"),
  entry("000000000003", "Old prototype", "missing", "docker"),
];
const remoteSpaces = [
  entry("000000000004", "بناء نسخة تجريبية للاختبار على جهاز بعيد", "missing", "docker-ssh"),
  entry("000000000005", "Staging", "unreachable", "docker-ssh"),
];

const pending = <T,>() => new Promise<T>(() => {});

export function makeSpacePlacesScenario(state: SpacePlacesSettingsState) {
  const { variant } = state;
  let reads = 0;
  let image = variant === "image-missing" || variant === "image-failed" ? missingDisk : readyDisk;
  let ssh = variant === "ready" ? remote(testMachine) : variant === "mobile" ? remote(testMachine, "docker_desktop") : null;
  const spaces = variant === "ready" ? localSpaces : variant === "unavailable" ? [...localSpaces.slice(0, 1), ...remoteSpaces]
    : variant === "orphans" ? remoteSpaces : [];
  let pulling = false;
  return {
    spaces,
    journeyError: variant === "disk-failed" ? new Error(unexpected) : null,
    async listPlaces(): Promise<SpacePlace[]> {
      reads += 1;
      if (variant === "reading") return pending();
      if (variant === "failed" && reads === 1) throw new Error(unexpected);
      if (variant === "unavailable" || variant === "setup") {
        const place: SpacePlace = {
          id: "docker", machine: null, available: false,
          code: "docker_cli_missing", message: unexpected,
          setup: variant === "setup" ? { remedy: "get_brew", job: null, memory: null } : null,
        };
        return variant === "unavailable" ? [place, { ...place, id: "docker-ssh", machine: testMachine }] : [place];
      }
      return ssh ? [docker, ssh] : [docker];
    },
    async readDisk(placeId: string): Promise<SpaceDisk> {
      if (variant === "disk-reading") return pending();
      if (variant === "disk-failed") throw new Error(diskError);
      if (variant === "image-pulling") return { ...missingDisk, imagePulling: true };
      if (pulling) {
        pulling = false;
        image = readyDisk;
      }
      if (variant === "image-failed") return { ...image, imageFailure: { code: "image_pull_failed", message: unexpected } };
      return placeId === "docker-ssh" ? { ...readyDisk, freeBytes: 0, freesImage: false } : image;
    },
    async pullImage(): Promise<SpaceDisk> {
      if (variant === "image-failed") throw new Error(unexpected);
      pulling = true;
      return { ...missingDisk, imagePulling: true };
    },
    async cleanUpDisk(): Promise<SpaceCleanUp> {
      if (variant === "cleanup-failed") throw new Error(unexpected);
      if (variant === "cleanup-running") return pending();
      image = { ...missingDisk, spacesBytes: 340_000_000 };
      return { freedBytes: 1_000_000_000, kept: [{ kind: "space", reason: "in_use" }, { kind: "image", reason: "failed" }], disk: image };
    },
    async setMachine(machine: string): Promise<SpacePlace | null> {
      if (variant === "machine-saving") return pending();
      if (machine === "broken") throw new Error(unexpected);
      ssh = machine ? remote(machine) : null;
      return ssh;
    },
  };
}
