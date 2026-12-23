import { effect, Picker, signal, Text, View } from "nsh";

import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { MAX_THEME_IMPORT_BYTES, type ThemeImportErrorCode } from "@/lib/theme/importErrors";
import { MAX_THEME_PACKAGE_BYTES } from "@/lib/theme/themePackage";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { settingsAnchor } from "./settings-anchors";
import { ThemeCatalogDialog, type ThemeCatalogDialogProps } from "./theme-catalog-dialog";
import { plainToast as toast } from "./toast";

export type ThemeFile = { name: string; size: number; text: () => Promise<string> };

export type ThemeImportResult = { ok: true; name: string } | { ok: false; code: ThemeImportErrorCode };

export type ThemePackageInstaller = {
  readonly busy: boolean;
  install: (file: Blob) => Promise<boolean>;
};

export type ThemeImportButtonProps = {
  installer: ThemePackageInstaller;
  customThemesLoading?: boolean;
  importThemeFile?: (file: ThemeFile) => Promise<ThemeImportResult>;
  isThemePackageFile?: (name: string) => boolean;
  catalog?: Pick<ThemeCatalogDialogProps, "searchThemeCatalog" | "readThemePackage" | "importTheme" | "isMobileDevice">;
  testID?: string;
};

const THEME_FILE_FILTER = { name: "Themes", extensions: ["json", "jsonc", "octheme"] };

const definitionErrorKey = (code: ThemeImportErrorCode) => {
  switch (code) {
    case "invalid": case "include": case "size": case "background": case "connection": case "unsupported": case "conflict":
      return `settings.themeImport.error.${code}` as const;
    default:
      return "settings.themeImport.error.save" as const;
  }
};

export function ThemeImportButton(props: ThemeImportButtonProps) {
  const anchor = settingsAnchor(() => "appearance.import-theme");
  const open = signal(false);
  const importing = signal(false);
  let runtimeGeneration = 0;
  const busy = () => importing() || props.installer.busy;
  const isPackage = (name: string) => props.isThemePackageFile?.(name) ?? false;

  effect(() => subscribeRuntimeEndpointChanged(() => {
    runtimeGeneration += 1;
    open.set(false);
  }));

  const isCurrent = (scope: { key: string; generation: number }) => scope.key === getRuntimeKey() && scope.generation === runtimeGeneration;

  const pickFile = async () => {
    if (busy()) return;
    const scope = { key: getRuntimeKey(), generation: runtimeGeneration };
    importing.set(true);
    try {
      const [picked] = await Picker.pickFiles({ filters: [THEME_FILE_FILTER], maxSize: MAX_THEME_PACKAGE_BYTES });
      if (!picked || !isCurrent(scope)) return;
      const blob = picked.file;
      const packaged = isPackage(picked.name);
      if (!blob || (!packaged && picked.size > MAX_THEME_IMPORT_BYTES)) {
        toast.error(t(packaged ? "settings.themePackage.error.size" : "settings.themeImport.error.size"));
        return;
      }
      if (packaged) {
        if (await props.installer.install(blob) && isCurrent(scope)) open.set(false);
        return;
      }
      const file: ThemeFile = {
        name: picked.name,
        size: picked.size,
        text: async () => {
          const text = await blob.text();
          if (!isCurrent(scope)) throw new Error("Theme file picker runtime changed");
          return text;
        },
      };
      const result: ThemeImportResult = props.importThemeFile ? await props.importThemeFile(file) : { ok: false, code: "invalid" };
      if (!isCurrent(scope)) return;
      if (result.ok) {
        toast.success(t("settings.themeImport.success", { name: result.name }));
        open.set(false);
      } else {
        toast.error(t(definitionErrorKey(result.code)));
      }
    } catch {
      if (isCurrent(scope)) toast.error(t("settings.themeImport.error.invalid"));
    } finally {
      importing.set(false);
    }
  };

  const label = () => t(busy() ? "settings.themeImport.busy" : "settings.themeImport.action");

  return (
    <View ref={anchor.ref} testID={props.testID} class={cx("flex-row items-center gap-2", anchor.highlightClass())}>
      <Button
        testID={props.testID ? `${props.testID}-button` : undefined}
        variant="outline"
        size="sm"
        disabled={busy() || props.customThemesLoading === true}
        accessibilityLabel={label()}
        class="w-7 px-0 @xl:w-auto @xl:px-2"
        onPress={() => open.set(true)}
      >
        <Icon name={busy() ? "loader" : "search"} class={cx("size-3.5", busy() && "animate-spin")} />
        <Text class="hidden @xl:inline">{label()}</Text>
      </Button>
      {() => (open() ? <ThemeCatalogDialog {...props.catalog} pickFile={() => void pickFile()} fileBusy={busy()} onClose={() => open.set(false)} /> : null)}
    </View>
  );
}
