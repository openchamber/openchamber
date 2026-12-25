import { host, platform, signal, View } from "nsh";

import { WORK_STATUS_SECTION_IDS } from "@/components/chat/work-status/sections";
import type { SessionTodo } from "@/stores/useSessionTodosStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileStatusPane } from "../../src/ui/mobile-status-pane";
import { DIRECTORY, MOBILE_STATUS, mobileStatusState, SESSION, TASK } from "../../src/ui/mobile-status-pane.states";
import { probe } from "../probe";

const withTasks = WORK_STATUS_SECTION_IDS.filter((id) => id !== "tasks");
const sample: SessionTodo = { content: TASK, status: "in_progress" };

export function MobileStatusPaneFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = mobileStatusState(String(host.params.unit ?? ""));
  useUIStore.setState({ isMobile: true, mobileWorkStatusHiddenSections: state.allHidden ? [...WORK_STATUS_SECTION_IDS] : withTasks, workStatusExpandedSections: {} });
  const visible = signal(!state.invisible);
  const dialog = signal(state.dialog === true);
  const todos = signal<SessionTodo[]>(state.allHidden || state.lifecycle ? [] : [sample]);
  const available = signal(!state.lifecycle);
  const unavailable = () => available() ? ["usage", "workflows"] as const : ["usage", "workflows", "tasks"] as const;
  let shown = false;
  let stale = state.allHidden === true;
  const refresh = () => {
    if (!shown) { stale = true; return; }
    stale = false;
    probe(`read:${SESSION}:${DIRECTORY}`)();
    available.set(true);
    todos.set([sample]);
  };
  const demand = (session: string, directory: string) => {
    shown = true;
    probe(`demand:${session}:${directory}`)();
    if (stale) refresh();
    return () => { shown = false; };
  };
  if (state.empty) requestAnimationFrame(() => todos.set([]));
  host.on("mobile-status-pane:restore", () => todos.set([sample]));
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  return () => ready() ? (
    <View testID="fixture" style={{ width: state.width ?? 360, height: 460, direction: state.locale === "ar" ? "rtl" : "ltr" }} class="bg-background">
      {state.lifecycle ? (
        <View class="flex-row gap-2">
          <Button size="sm" label="Refresh tasks" testID={`${MOBILE_STATUS}-refresh`} onPress={refresh} />
          <Button size="sm" label="Toggle status" testID={`${MOBILE_STATUS}-toggle`} onPress={() => visible.set(!visible())} />
        </View>
      ) : null}
      <View class="min-h-0 flex-1">
        <MobileStatusPane
          testID={MOBILE_STATUS}
          visible={visible()}
          onLeave={() => visible.set(false)}
          sectionsDialogOpen={dialog()}
          onSectionsDialogOpenChange={(open) => { dialog.set(open); probe(`sections:${open}`)(); }}
          sessionId={SESSION}
          directory={DIRECTORY}
          unavailableSections={unavailable()}
          onTodoDemand={demand}
          sections={{ tasks: { todos: todos() } }}
        />
      </View>
    </View>
  ) : null;
}
