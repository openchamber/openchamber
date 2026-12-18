import "./src/host/install";
import { host, mount, setColorScheme, setTheme, signal, View } from "nsh";
import { resolveThemeTokens } from "./src/state/theme-tokens";
import { getDefaultTheme } from "@/lib/theme/themes";

setColorScheme("light");
setTheme({ cssVars: { theme: resolveThemeTokens(getDefaultTheme(false)) } });
function Entry() {
  const loaded = signal<typeof import("./harness/fixtures/form-dock").FormDockFixture | null>(null);
  void import("./harness/fixtures/form-dock").then(({ FormDockFixture }) => loaded.set(FormDockFixture));
  return <View testID={String(host.params.state ?? "form-dock")} class="flex-1 bg-background">{loaded()?.()}</View>;
}
mount(Entry);
