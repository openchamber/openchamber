import { OpenCode } from "@opencode/client";

import { UiPageFrame } from "@/components/chat/message/parts/UiPageFrame";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { SyncProvider } from "@/sync/sync-context";

import { uiPageFramePart, uiPageFrameStates } from "../../../src/ui/ui-page-frame.states";
import { Tag, Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://ui-page-frame.test", fetch: () => new Promise<Response>(() => {}) });

const dark = new URLSearchParams(location.search).get("scheme") === "dark";
const lightTheme = getDefaultTheme(false);
const darkTheme = getDefaultTheme(true);
const currentTheme = dark ? darkTheme : lightTheme;
const theme: ThemeContextValue = {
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

const tagParts = (root: HTMLElement) => {
  for (const { id } of uiPageFrameStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!frame) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    tag(frame.firstElementChild, "block");
    tag(frame.querySelector("[data-html-render-status]"), "status");
    tag(frame.querySelector("fieldset button"), "decline");
  }
};

export function UiPageFrameFixture() {
  return (
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <ThemeSystemContext.Provider value={theme}>
          <Tagger apply={tagParts} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {uiPageFrameStates.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <Tag id={id}>
                  <UiPageFrame part={uiPageFramePart(id)} {...props} />
                </Tag>
              </div>
            ))}
          </div>
        </ThemeSystemContext.Provider>
      </I18nProvider>
    </SyncProvider>
  );
}
