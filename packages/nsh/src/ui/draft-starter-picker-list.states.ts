import type { PinnableItem, ResolvedStarter } from "@/components/chat/useDraftStarters";

type StarterPickerListState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  pinnable: PinnableItem[];
  overflow: ResolvedStarter[];
};

function command(name: string, label: string, group: ResolvedStarter["group"] = "global", shared = false): ResolvedStarter {
  return {
    id: `${group}:command:${name}`,
    ref: { type: "command", name },
    group,
    label,
    icon: "terminal-box",
    submitText: `/${name}`,
    shared,
  };
}

export const pickerFixturePrefix = "draft-starter-picker-list";

const first = command("first", "First");
const second = command("second", "Second");

export function fixtureMoveTarget(starter: ResolvedStarter) {
  return starter.id === second.id ? first.id : null;
}

export const draftStarterPickerListStates: readonly StarterPickerListState[] = [
  {
    id: `${pickerFixturePrefix}-base`, width: 352, height: 480, direction: "ltr",
    overflow: [first, second, command("verify", "Verify workspace", "project"), command("publish", "Publish docs", "project", true)],
    pinnable: [
      { type: "command", name: "explore", label: "Explore the codebase", icon: "compass-3", section: "built-in", scope: "user" },
      { type: "command", name: "check-release", label: "Check release", icon: "terminal-box", section: "command", scope: "project" },
      { type: "skill", name: "style-guide", label: "Style guide", icon: "book-open", section: "skill", scope: "user" },
    ],
  },
  {
    id: `${pickerFixturePrefix}-narrow`, width: 180, height: 120, direction: "ltr",
    overflow: [command("review", "Vérifier la documentation de toutes les interfaces publiques et des extensions", "project")],
    pinnable: [],
  },
  {
    id: `${pickerFixturePrefix}-rtl`, width: 292, height: 120, direction: "rtl",
    overflow: [command("audit", "مراجعة إعدادات المشروع", "project", true)],
    pinnable: [],
  },
  {
    id: `${pickerFixturePrefix}-empty`, width: 352, height: 104, direction: "ltr",
    overflow: [],
    pinnable: [],
  },
];
