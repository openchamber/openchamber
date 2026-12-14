import { host, signal, View } from "nsh";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { icons } from "../../src/ui/icons";
import { MobileProjectEditSurface } from "../../src/ui/mobile-project-edit-surface";
import { fixtureSpace, mobileProjectEditSurfaceStates, projectFixtureImage } from "../../src/ui/mobile-project-edit-surface.states";
import { probe } from "../probe";

const choices = [
  ["code", "code-box", "Code"], ["terminal", "terminal-box", "Terminal"], ["rocket", "rocket", "Rocket"],
  ["flask", "flask", "Lab"], ["gamepad", "gamepad", "Game"], ["briefcase", "briefcase", "Work"],
  ["home", "home", "Home"], ["globe", "global", "Web"], ["leaf", "leaf", "Nature"],
  ["shield", "shield", "Security"], ["palette", "palette", "Design"], ["server", "server", "Server"],
  ["phone", "smartphone", "Mobile"], ["database", "database-2", "Data"], ["lightbulb", "lightbulb", "Idea"],
  ["music", "music", "Music"], ["camera", "camera", "Media"], ["book", "book-open", "Docs"],
  ["heart", "heart", "Favorite"], ["cpu", "cpu", "Hardware"], ["cloud", "cloud", "Cloud"],
  ["store", "store-2", "Store"], ["school", "graduation-cap", "Study"], ["chat", "chat-3", "Chat"],
  ["mail", "mail", "Mail"], ["map", "map-pin-2", "Places"], ["robot", "robot-2", "Bot"],
  ["ai", "brain-ai-3", "AI"], ["plugin", "puzzle-2", "Plugin"], ["tools", "tools", "Tools"],
  ["chart", "bar-chart-box", "Analytics"], ["writing", "pen-nib", "Writing"], ["image", "image-2", "Images"],
  ["film", "film", "Video"], ["trophy", "trophy", "Goals"], ["travel", "plane", "Travel"],
  ["coffee", "cup", "Coffee"], ["bug", "bug", "Bugs"], ["apple", "apple", "Apple"],
  ["android", "android", "Android"], ["windows", "windows", "Windows"], ["github", "github", "GitHub"],
  ["stack", "stack", "Stack"], ["finance", "bank", "Finance"], ["team", "team", "Team"],
  ["fire", "fire", "Hot"], ["planet", "planet", "Space"],
];

const isProjectIcon = (name: string): name is keyof typeof icons => Object.hasOwn(icons, name);
const projectIcons = choices.flatMap(([key, name, label]) => isProjectIcon(name) ? [{ key, name, label }] : []);

export function MobileProjectEditSurfaceFixture() {
  const state = mobileProjectEditSurfaceStates.find(({ id }) => id === host.params.state) ?? mobileProjectEditSurfaceStates[0];
  const { id, options, project, width, height, direction, worktrees } = state;
  const open = signal(options.open !== false);
  const projectIconImage = signal(options.image ? { source: options.image === "ready" ? `data:image/svg+xml,${encodeURIComponent(projectFixtureImage)}` : null } : null);
  const spaces = options.spaces === "populated" && project ? [fixtureSpace(project.path)] : options.spaces === "empty" ? [] : null;
  const removingPaths = new Set(options.removing ? worktrees.slice(0, 1).map(({ path }) => path) : []);
  useSessionUIStore.setState({ availableWorktreesByProject: new Map(project ? [[project.path, worktrees]] : []) });

  return (
    <View testID="fixture" style={{ width, height, direction }} class="flex-col bg-background">
      <View testID={`${id}-frame`} class="flex-1">
        <MobileProjectEditSurface
          testID={id}
          open={open()}
          project={project}
          projectIconImage={projectIconImage()}
          projectIcons={projectIcons}
          resolvedProjectColor={options.color === "keyword" ? "var(--syntax-keyword)" : undefined}
          onClose={() => {
            open.set(false);
            probe(`${id}:close`)();
          }}
          isGitRepo={options.git}
          isolatedSpacesEnabled={Boolean(options.spaces)}
          projectSpaces={spaces}
          removingWorktreePaths={removingPaths}
          updateProjectMeta={(projectId, patch) => probe(`${id}:save:${projectId}:${JSON.stringify(patch)}`)()}
          discoverProjectIcon={async (projectId) => {
            probe(`${id}:discover:${projectId}`)();
            if (options.discovery === "pending") return new Promise(() => undefined);
            if (options.discovery === "failure") return { ok: false, error: "Host unavailable" };
            if (options.discovery === "skip") return { ok: true, skipped: true };
            projectIconImage.set({ source: `data:image/svg+xml,${encodeURIComponent(projectFixtureImage)}` });
            return { ok: true };
          }}
          removeProjectIcon={async (projectId) => {
            probe(`${id}:remove-icon:${projectId}`)();
            projectIconImage.set(null);
            return { ok: true };
          }}
        />
      </View>
    </View>
  );
}
