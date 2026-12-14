import { useLayoutEffect } from "react";

import { Button } from "@/components/ui/button";
import { BinaryArtifact } from "@/components/views/files/previews/BinaryArtifact";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { getDefaultTheme } from "@/lib/theme/themes";

import { binaryArtifactFrame, binaryArtifactLocale, binaryArtifactStates } from "../../../src/ui/binary-artifact.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of binaryArtifactStates.flat()) {
    const artifact = root.querySelector(`[data-testid="${id}-frame"] > div`);
    artifact?.setAttribute("data-testid", id);
    artifact?.querySelector(":scope > .border-edge-muted")?.setAttribute("data-testid", `${id}-meta`);
    const content = artifact?.querySelector(":scope > .justify-center");
    content?.setAttribute("data-testid", `${id}-content`);
    content?.querySelector(".typography-ui-header")?.setAttribute("data-testid", `${id}-content-title`);
    content?.querySelector(".typography-ui")?.setAttribute("data-testid", `${id}-content-description`);
  }
}

function Action({ id, open, disabled }: { id: string; open?: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <Button data-testid={id} type="button" size="sm" variant="outline" disabled={disabled}>
      {open ? t("sidebarFilesTree.menu.openInDefaultApp") : t("filesView.editor.saveFile")}
    </Button>
  );
}

function States() {
  const { locale, t } = useI18n();
  const { width: defaultWidth, height, gap, padding } = binaryArtifactFrame;
  if (locale !== binaryArtifactLocale) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap, padding }}>
      {binaryArtifactStates.map((row) => (
        <div key={row[0].id} style={{ display: "flex", gap }}>
          {row.map(({ id, width = defaultWidth, direction = "ltr", props, descriptionKey, actions }) => (
            <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width, height }}>
              <BinaryArtifact
                {...props}
                description={descriptionKey ? t(descriptionKey) : props.description}
                download={actions === "download" ? <Action id={`${id}-download`} /> : actions && (
                  <>
                    <Action id={`${id}-download`} disabled />
                    <Action id={`${id}-open`} open />
                  </>
                )}
              />
            </div>
          ))}
        </div>
      ))}
      <Tagger apply={tag} />
    </div>
  );
}

export function BinaryArtifactFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: binaryArtifactLocale, dictionary: dict });
  }, []);
  const light = getDefaultTheme(false);
  const dark = getDefaultTheme(true);
  const currentTheme = document.documentElement.style.colorScheme === "dark" ? dark : light;
  return (
    <ThemeSystemContext.Provider value={{
      currentTheme,
      availableThemes: [light, dark],
      customThemeIds: [],
      customThemesLoading: false,
      isSystemPreference: false,
      themeMode: currentTheme.metadata.variant,
      lightThemeId: light.metadata.id,
      darkThemeId: dark.metadata.id,
      setTheme: () => {},
      setSystemPreference: () => {},
      setThemeMode: () => {},
      setLightThemePreference: () => {},
      setDarkThemePreference: () => {},
      reloadCustomThemes: async () => {},
      importTheme: async () => currentTheme,
      deleteImportedTheme: async () => {},
    }}>
      <I18nProvider>
        <States />
      </I18nProvider>
    </ThemeSystemContext.Provider>
  );
}
