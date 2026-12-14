import type { DockerRemedy, DockerSetupJob, SpacePlace } from "@/lib/spaces/spaces-api";

export const FIXTURE_LOCALE = "ar";
export const FIXTURE_COLUMN_WIDTH = 392;
export const FAILURE_OUTPUT = "Docker did not answer.\nCheck the Docker log for more information.";
export const LONG_FAILURE_OUTPUT = Array.from({ length: 14 }, (_, index) =>
  `Step ${index + 1}: Docker did not answer.`,
).join("\n");

type Setup = NonNullable<SpacePlace["setup"]>;

type NoticeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  empty: boolean;
  props: { place: SpacePlace; withCheck?: boolean };
};

function place(setup: Partial<Setup> | null, available: boolean): SpacePlace {
  const base = { id: "local", machine: null, setup: setup && { remedy: null, memory: null, job: null, ...setup } };
  return available
    ? { ...base, available: true, hostIsolation: true, version: "" }
    : { ...base, available: false, code: "docker_daemon_unreachable", message: "" };
}

function state(
  name: string,
  setup: Partial<Setup> | null,
  { available = false, withCheck = false, width = FIXTURE_COLUMN_WIDTH, direction = "ltr", empty = false }: {
    available?: boolean;
    withCheck?: boolean;
    width?: number;
    direction?: NoticeState["direction"];
    empty?: boolean;
  } = {},
): NoticeState {
  return {
    id: `docker-setup-notice-${name}`,
    width,
    direction,
    empty,
    props: { place: place(setup, available), withCheck },
  };
}

const withRemedy = (remedy: DockerRemedy) => ({ remedy });
const running = (action: DockerSetupJob["action"]): Setup => ({ remedy: action, memory: null, job: { action, running: true, failure: null } });
export const failedJob = (action: DockerSetupJob["action"], output: string): DockerSetupJob => ({
  action,
  running: false,
  failure: { code: "docker_setup_failed", message: "", output },
});
const memory = (engine: NonNullable<Setup["memory"]>["engine"], low = true): Setup["memory"] =>
  ({ bytes: 3.25 * 1024 ** 3, engine, low });

export const dockerSetupNoticeStates: readonly NoticeState[] = [
  state("failure-details", { remedy: "install_cli", job: failedJob("install_cli", FAILURE_OUTPUT) }, { withCheck: true }),
  state("install-all", withRemedy("install_all"), { withCheck: true }),
  state("install-cli", withRemedy("install_cli")),
  state("start-colima", withRemedy("start_colima"), { withCheck: true }),
  state("start-desktop", withRemedy("start_desktop")),
  state("get-brew", withRemedy("get_brew")),
  state("linux-install", withRemedy("linux_install"), { withCheck: true }),
  state("linux-start", withRemedy("linux_start"), { withCheck: true }),
  state("permission", withRemedy("permission"), { withCheck: true }),
  state("windows-install", withRemedy("windows_install"), { withCheck: true }),
  state("windows-start", withRemedy("windows_start"), { withCheck: true }),
  state("running-install-all", running("install_all"), { withCheck: true }),
  state("running-install-cli", running("install_cli")),
  state("running-colima", running("start_colima")),
  state("running-desktop", running("start_desktop")),
  state("failed-install-all", { job: failedJob("install_all", "") }, { withCheck: true }),
  state("failed-colima", { job: failedJob("start_colima", "") }),
  state("failed-desktop", { job: failedJob("start_desktop", LONG_FAILURE_OUTPUT) }, { direction: "rtl" }),
  state("memory-colima", { memory: memory("colima") }, { available: true, direction: "rtl" }),
  state("memory-desktop", { memory: memory("docker_desktop") }, { available: true }),
  state("memory-other", { memory: memory("other") }, { available: true }),
  state("narrow", { memory: memory("colima") }, { available: true, width: 156 }),
  state("rtl", withRemedy("linux_start"), { direction: "rtl", withCheck: true }),
  state("no-setup", null, { withCheck: true, empty: true }),
  state("no-remedy", {}, { withCheck: true, empty: true }),
  state("memory-ok", { remedy: "install_all", memory: memory("other", false) }, { available: true, empty: true }),
  state("unavailable-memory", { memory: memory("colima") }, { empty: true }),
];

export const dockerSetupNoticeColumns = [
  dockerSetupNoticeStates.slice(0, 9),
  dockerSetupNoticeStates.slice(9, 18),
  dockerSetupNoticeStates.slice(18),
];
