import { host, platform, signal, View } from "nsh";

import { requireTheme, type ThemeDefinition } from "@/lib/theme/definition";
import { getDefaultTheme, getThemeById } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { ThemeCatalogDialog } from "../../src/ui/theme-catalog-dialog";
import type { ThemeVariants } from "../../src/ui/theme-catalog-dialog";
import { themeCatalogDialogState, themeCatalogResults, themePackageItemsOf } from "../../src/ui/theme-catalog-dialog.states";
import { probe } from "../probe";

export function ThemeCatalogDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = themeCatalogDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const open = signal(true);
  useUIStore.setState({ isMobile: state.mobile === true });
  const variants = (): ThemeVariants => themePackageItemsOf(state).map((item, index) => {
    const key = `${index}:${item.path}`;
    try {
      if (item.error) throw new Error("invalid");
      const light = item.text.includes('"light"');
      const source = getThemeById(light ? "catppuccin-light" : "catppuccin-dark") ?? getDefaultTheme(!light);
      const definition: ThemeDefinition = { ...source, metadata: { ...source.metadata, name: item.name, author: "catppuccin" } };
      return { status: "ready" as const, key, name: item.name, definition, theme: requireTheme(definition) };
    } catch {
      return { status: "invalid" as const, key, name: item.name };
    }
  });
  return (
    <View
      testID="fixture"
      class="self-start bg-background text-foreground"
      style={{ width: state.frame.width, height: state.frame.height, direction: state.direction }}
    >
      {open() ? <ThemeCatalogDialog
        testID={state.id}
        fileBusy={state.fileBusy === true}
        pickFile={probe(`${state.id}:pickFile`)}
        onClose={() => {
          probe(`${state.id}:onClose`)();
          open.set(false);
        }}
        searchThemeCatalog={(query) => {
          probe(`${state.id}:search:${query}`)();
          if (state.search === "pending") return new Promise(() => undefined);
          if (state.search === "error") return Promise.reject(new Error("catalog"));
          return Promise.resolve(state.search === "empty" ? [] : themeCatalogResults);
        }}
        readThemePackage={(extension) => {
          probe(`${state.id}:package:${extension.namespace}.${extension.name}`)();
          if (state.package === "pending") return new Promise(() => undefined);
          if (state.package === "error") return Promise.reject(new Error("catalog"));
          return Promise.resolve(variants());
        }}
        importTheme={(definition, { activate }) => {
          probe(`${state.id}:importTheme:${definition.metadata.name}`)();
          probe(`${state.id}:activate:${activate}`)();
          return state.importOutcome === "fail" && definition.metadata.name === "Catppuccin Latte"
            ? Promise.reject(new Error("save"))
            : Promise.resolve(requireTheme(definition));
        }}
      /> : null}
    </View>
  );
}
