import type { RunningImageJob } from "@/lib/opencode/background-image";
import type { TrackedShell } from "@/sync/background-shells";

type Contents = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string | null;
  directory: string;
  childSessionId: string;
  unrelatedSessionId: string;
  shells: readonly TrackedShell[];
  images: readonly RunningImageJob[];
  foregroundStoppingIds: readonly string[];
  defaultExpanded: boolean;
  stopResult: "await-end" | "end" | "fail";
};

const PREFIX = "background-shells-strip";
export const FIXTURE_CLOCK_AHEAD_MS = 60 * 60 * 1000;
export const CHILD_SESSION_DIRECTORY = "/repo/child-session";
const rootDirectory = "/repo";
const childDirectory = "/repo/preview";
const longCommand = "bun run dev --filter @openchamber/واجهة-المستخدم --host localhost --port 5391 --config ./configs/development-preview.config.ts";

function state(
  name: string,
  options: {
    width?: number;
    direction?: Contents["direction"];
    shells?: readonly (readonly [command: string, owner?: "child" | "unrelated", foreground?: boolean])[];
    images?: readonly (readonly [path: string, owner?: "child"])[];
    foregroundStopping?: readonly number[];
    expanded?: boolean;
    noSession?: boolean;
    stopResult?: Contents["stopResult"];
  } = {},
): Contents {
  const id = `${PREFIX}-${name}`;
  const childSessionId = `${id}-child`;
  const unrelatedSessionId = `${id}-other`;
  const shells = (options.shells ?? []).map(([command, owner, foreground], index): TrackedShell => ({
    id: `${id}-${index + 1}`,
    sessionID: owner === "child" ? childSessionId : owner === "unrelated" ? unrelatedSessionId : id,
    command,
    file: `/tmp/${id}-${index + 1}.out`,
    startedAt: (index - 65) * 1000,
    directory: owner === "child" ? childDirectory : rootDirectory,
    background: !foreground,
  }));
  const images = (options.images ?? []).map(([path, owner], index): RunningImageJob => ({
    id: `image_${id}-${index + 1}`,
    sessionID: owner === "child" ? childSessionId : id,
    path,
    model: "openai/gpt-image-2",
    startedAt: (index - 5) * 1000,
  }));
  return {
    id,
    width: options.width ?? 420,
    direction: options.direction ?? "ltr",
    sessionId: options.noSession ? null : id,
    directory: rootDirectory,
    childSessionId,
    unrelatedSessionId,
    shells,
    images,
    foregroundStoppingIds: (options.foregroundStopping ?? []).map((index) => shells[index].id),
    defaultExpanded: options.expanded ?? false,
    stopResult: options.stopResult ?? "await-end",
  };
}

export const backgroundShellsStripStates = [
  state("collapsed", { shells: [["bun run dev"], ["bun run watch"], ["vite preview", "child"]] }),
  state("single", { shells: [["vite preview", "child"]], stopResult: "end" }),
  state("expanded", { shells: [["bun run dev"], ["python -m http.server", "child"]], expanded: true }),
  state("image", { images: [["/repo/assets/hero.png"]] }),
  state("images", { images: [["/repo/assets/cover.png"], ["C:\\repo\\assets\\splash.png", "child"]] }),
  state("images-open", { images: [["/repo/assets/cover.png"], ["C:\\repo\\assets\\splash.png", "child"]], expanded: true }),
  state("mixed", { shells: [["bun run preview"]], images: [["/repo/assets/cover.png", "child"]], expanded: true }),
  state("disabled", { shells: [["bun run test"], ["bun run e2e"]], foregroundStopping: [0, 1], expanded: true }),
  state("partial", { shells: [["bun run test"], ["bun run dev"]], foregroundStopping: [0] }),
  state("failure", { shells: [["bun run check"], ["bun run lint", "child"]], stopResult: "fail" }),
  state("narrow", { width: 215, shells: [[longCommand]] }),
  state("rtl", { width: 360, direction: "rtl", shells: [[longCommand, "child"]], images: [["/repo/assets/رسم-توضيحي.png"]], expanded: true }),
  state("empty", { shells: [["bun run dev", "unrelated"], ["bun run check", undefined, true]] }),
  state("no-session", { noSession: true, shells: [["bun run serve"]] }),
];

export type BackgroundShellsStripState = (typeof backgroundShellsStripStates)[number];
