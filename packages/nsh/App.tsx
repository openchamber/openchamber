import "./src/host/install";
import { host, mount, platform, Storage, Text, UrlScheme, View } from "nsh";
import { Window } from "nsh/desktop";
import { Data, Native, Perf } from "openchamber-native";

import { ChatScreen } from "./src/chat/ChatScreen";
import { LiveChatScreen } from "./src/chat/LiveChatScreen";
import { direction, initializeLocale } from "./src/lib/i18n";
import { MobileChat } from "./src/mobile/MobileChat";
import { SELECTION_KEY } from "./src/perf/selection-probe";
import { DataScreen } from "./src/session/session-screen";
import { fixtureSource } from "./src/sources/transcript-source";

const fixtures = host.params.fixtures ? String(host.params.fixtures) : undefined;
const perf = Perf.flags();
const phone = platform.os === "ios" || platform.os === "android" || host.params.layout === "phone";
const replay = fixtures !== undefined || perf.marks || perf.scrollLog || perf.autoSendMs != null;
const diagnostics = host.params.dataDiagnostics === "true";
const onSelection = host.params.selectionProbe ? (text: string) => void Storage.setItem(SELECTION_KEY, text) : undefined;

// On the web the page's address names the server and the project (`?server=<origin>&project=<dir>`),
// the server defaulting to the one that served the page; natively the environment does.
if (!phone && !replay) {
  if (platform.os === "web") {
    const pageUrl = UrlScheme.url();
    const address = new URL(pageUrl && URL.canParse(pageUrl) ? pageUrl : "http://localhost/");
    Data.connect(address.searchParams.get("server") || address.origin, address.searchParams.get("project") ?? undefined);
  } else {
    Data.connect();
  }
}
void initializeLocale();

function Shell() {
  return (
    <View style={{ direction: direction() }} class="flex-1 bg-background">
      <View class="flex-row items-center gap-2 border-b border-border px-3 py-2">
        <Text class="text-foreground">OpenChamber</Text>
        <Text testID="native-version" class="text-xs text-foreground opacity-60">{`native ${Native.version()}`}</Text>
      </View>
      {diagnostics ? <DataScreen /> : <LiveChatScreen />}
    </View>
  );
}

mount(() => (
  <Window id="main" title="OpenChamber">
    {() => phone ? (
      <MobileChat source={fixtureSource({ dir: fixtures })} />
    ) : replay ? (
      <View style={{ direction: direction() }} class="flex-1">
        <ChatScreen source={fixtureSource({ dir: fixtures })} onSelection={onSelection} />
      </View>
    ) : <Shell />}
  </Window>
));
