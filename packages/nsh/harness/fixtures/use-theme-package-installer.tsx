import { direction, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { useThemePackageInstaller } from "../../src/ui/use-theme-package-installer";
import { installerFixtureData, installerFixtureIDs as ids, installerInspectionError, installerPreview, installerStateFor } from "../../src/ui/use-theme-package-installer.states";
import { probe } from "../probe";

import { getDefaultTheme } from "@/lib/theme/themes";
import { host, signal, View } from "nsh";

export function ThemePackageInstallerFixture() {
  const state = installerStateFor(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  return <If when={ready()}><Scenario id={state.id} /></If>;
}

function Scenario(props: { id: string }) {
  const state = installerStateFor(props.id);
  const links = signal(state.start === "link"
    ? [state.url, ...(state.nextURL ? [state.nextURL] : [])].map((url) => ({ url }))
    : []);
  const theme = getDefaultTheme(false);
  const inspect = probe("inspect");
  const installer = useThemePackageInstaller({
    get pendingLink() { return links()[0] ?? null; },
    takePendingLink: () => {
      probe("take-link")();
      const [first, ...rest] = links();
      if (!first) return null;
      links.set(rest);
      return state.staleLink ? null : first.url;
    },
    inspectThemePackage: host.params.noAdapter === "true" ? undefined : async (source) => {
      inspect();
      probe("url" in source ? `inspect:${source.url}` : "inspect:file")();
      const error = installerInspectionError(state.mode);
      if (error) throw Object.assign(new Error(error), { code: error });
      if (state.mode === "busy") return new Promise(() => {});
      if (state.mode === "connection") switchRuntimeEndpoint({ apiBaseUrl: "https://next.example.test" });
      const mode = host.params.queue === "true" && "url" in source ? "fresh" : state.mode;
      return installerPreview(mode, theme);
    },
    importTheme: async (request) => {
      probe("import")();
      probe(`digest:${request.digest}`)();
      if (request.replace) probe(`replace:${request.replace.id}:${request.replace.revision}`)();
      if (state.mode === "changed" || state.mode === "unsupported") {
        throw Object.assign(new Error(state.mode), { code: state.mode });
      }
      return { metadata: { name: installerFixtureData.name } };
    },
  });
  const start = () => {
    probe("start")();
    void installer.install(new Blob(["theme"])).then((result) => probe(`result:${result}`)());
  };
  if (state.start === "install") {
    start();
    if (host.params.queue === "true") {
      void installer.install({ url: state.url }).then((result) => probe(`queued-result:${result}`)());
    }
  }

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: state.height, direction: direction() }}>
      <View testID={`${state.id}-frame`} class="flex-1 items-start p-4" accessibilityElementsHidden={links().length > 0}>
        <Button
          testID={ids.start}
          label={t(installer.busy ? "settings.themeImport.busy" : "settings.themeImport.action")}
          size="sm"
          variant="outline"
          disabled={installer.busy}
          onPress={start}
        />
      </View>
      {installer.dialog}
      <Toaster rtl={direction() === "rtl"} testIDs={{ "toast-1": ids.toast, "toast-2": `${ids.toast}-next` }} />
    </View>
  );
}
