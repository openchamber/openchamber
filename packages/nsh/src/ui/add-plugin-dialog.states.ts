import interactions from "../../units/add-plugin-dialog/interactions.json";

export const ADD_PLUGIN_DIALOG = "add-plugin-dialog";
const STANDARD_FRAME = { width: 1280, height: 800 };

export type AddPluginDialogFrame = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  open: boolean;
  directory?: string | null;
  defaultScope?: "user" | "project";
  outcome?: "rejected" | "error" | "reload" | "pending";
};

const normal = { ...STANDARD_FRAME, locale: "en", direction: "ltr", open: true } as const;

export const addPluginDialogFrames: readonly AddPluginDialogFrame[] = [
  { ...normal, id: ADD_PLUGIN_DIALOG },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-closed`, open: false },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-project`, directory: "/work/project", defaultScope: "project" },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-user-only`, directory: null },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-narrow`, width: 390 },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-rtl`, locale: "ar", direction: "rtl" },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-rejects`, outcome: "rejected" },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-fails`, outcome: "error" },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-reload-fails`, outcome: "reload" },
  { ...normal, id: `${ADD_PLUGIN_DIALOG}-slow`, outcome: "pending" },
];

export const addPluginDialogStates = [
  ...addPluginDialogFrames,
  ...interactions.map(({ id, from }) => ({ id, from })),
];

export function addPluginDialogFrame(id: string | undefined): AddPluginDialogFrame {
  const start = interactions.find((state) => state.id === id)?.from ?? id;
  return addPluginDialogFrames.find((frame) => frame.id === start) ?? addPluginDialogFrames[0];
}

type FixtureResult = { ok: boolean; invalidSpec?: boolean; reloadFailed?: boolean };

export async function addPluginResult(outcome: AddPluginDialogFrame["outcome"]): Promise<FixtureResult> {
  switch (outcome) {
    case "pending": return new Promise<FixtureResult>(() => {});
    case "rejected": return { ok: false, invalidSpec: true };
    case "error": return { ok: false };
    case "reload": return { ok: true, reloadFailed: true };
    default: return { ok: true };
  }
}
