import { DiffPreview } from "@/components/chat/message/parts/toolRow/DiffPreview";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { getDefaultTheme } from "@/lib/theme/themes";

import { diffPreviewColumns, diffPreviewStates } from "../../../src/ui/tool-row-diff-preview.states";
import { Tagger } from "./tag";

const lightTheme = getDefaultTheme(false);
const darkTheme = getDefaultTheme(true);
const suspended = new Promise<never>(() => {});

function fixtureTheme(dark: boolean): ThemeContextValue {
  const currentTheme = dark ? darkTheme : lightTheme;
  return {
    currentTheme,
    availableThemes: [lightTheme, darkTheme],
    customThemeIds: [],
    setTheme: () => {},
    customThemesLoading: false,
    reloadCustomThemes: async () => {},
    importTheme: async () => currentTheme,
    deleteImportedTheme: async () => {},
    isSystemPreference: false,
    setSystemPreference: () => {},
    themeMode: dark ? "dark" : "light",
    setThemeMode: () => {},
    lightThemeId: lightTheme.metadata.id,
    darkThemeId: darkTheme.metadata.id,
    setLightThemePreference: () => {},
    setDarkThemePreference: () => {},
  };
}

function tagSettledPreviews(root: HTMLElement) {
  const frames = Object.values(diffPreviewStates).map(({ id }) => {
    const frame = root.querySelector(`[data-state-id="${id}"]`);
    const raw = id === diffPreviewStates.pending.id || id === diffPreviewStates.oversized.id;
    return { id, frame, preview: frame?.firstElementChild, raw };
  });
  if (frames.some(({ preview, raw }) => !preview || (preview.tagName === "PRE") !== raw)) return;

  for (const { id, frame, preview, raw } of frames) {
    frame?.setAttribute("data-testid", id);
    if (raw) preview?.setAttribute("data-testid", `${id}-raw`);
  }
}

export function ToolRowDiffPreviewFixture() {
  const theme = fixtureTheme(new URLSearchParams(location.search).get("scheme") === "dark");
  const pendingTheme: ThemeContextValue = {
    ...theme,
    get availableThemes() {
      throw suspended;
    },
  };
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 16, padding: 16 }}>
      {diffPreviewColumns.map((column) => (
        <div key={column[0]?.id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {column.map(({ id, width, direction, props }) => (
            <div key={id} data-state-id={id} dir={direction} style={{ width }}>
              <ThemeSystemContext.Provider value={props.toolPartDiffPreviewPending ? pendingTheme : theme}>
                <DiffPreview diff={props.diff} diffViewMode={props.diffViewMode} />
              </ThemeSystemContext.Provider>
            </div>
          ))}
        </div>
      ))}
      <Tagger apply={tagSettledPreviews} />
    </div>
  );
}
