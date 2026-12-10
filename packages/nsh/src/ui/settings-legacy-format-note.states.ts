type SettingsLegacyFormatNoteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { legacy: boolean; path?: string | null };
};

const path = "/workspace/Example Project/.opencode/agents/Review & café.md";
const wide = 560;
const narrow = 200;

export const settingsLegacyFormatNoteStates: readonly SettingsLegacyFormatNoteState[] = [
  { id: "legacy-note-off", width: wide, direction: "ltr", props: { legacy: false, path } },
  { id: "legacy-note-omitted-path", width: wide, direction: "ltr", props: { legacy: true } },
  { id: "legacy-note-null-path", width: wide, direction: "ltr", props: { legacy: true, path: null } },
  { id: "legacy-note-with-path", width: wide, direction: "ltr", props: { legacy: true, path } },
  { id: "legacy-note-narrow", width: narrow, direction: "ltr", props: { legacy: true, path } },
  { id: "legacy-note-narrow-rtl", width: narrow, direction: "rtl", props: { legacy: true, path } },
];
