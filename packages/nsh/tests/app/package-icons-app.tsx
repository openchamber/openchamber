import "../../src/host/install";

import { computed, mount, View } from "nsh";
import { Data } from "openchamber-native";

import { GuestTabIcon } from "../../src/app/context-panel/tab-icons";
import { status } from "../../src/sources/desktop-data";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { CommandPalette } from "../../src/ui/command-palette/command-palette";

const SERVER = "http://icons.test";
Data.connect(SERVER, null, "token-icons");
switchRuntimeEndpoint({ apiBaseUrl: SERVER, runtimeKey: "local" });

const connected = computed(() => status().server === SERVER);
const iconSrc = (id: string) => `${SERVER}/api/guests/${id}/icon.svg`;
const charts = { id: "charts", label: "Charts", score: 1, guestIcon: { icon: "task" as const, iconSrc: iconSrc("in-palette") }, select: () => {} };
const surface = { id: "context" as const, mode: "context" as const, icon: "task" as const, iconSrc: iconSrc("in-tab"), labelKey: "contextPanel.mode.context" as const, availability: "always" as const, descriptionKey: "contextRail.surface.context.description" as const };
const labels = {
  openFiles: "", commands: "Commands", settings: "", sessions: "", archivedSessions: "", files: "", projects: "", messages: "", archivedMessages: "",
  title: "Command Palette", placeholder: "", messagePlaceholder: "", empty: "", back: "", allMessages: "", loadMore: "", loading: "",
  searchingFiles: "", error: "", navigate: "", open: "", close: "",
};

mount(() => (
  <View class="flex-1">
    {() => (connected() ? <GuestTabIcon surface={surface} /> : null)}
    <CommandPalette open onOpenChange={() => {}} directory="/project" labels={labels} local={() => ({ commands: [charts] })} />
  </View>
));
