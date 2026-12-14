import { host, platform, signal, View } from "nsh";
import type { ScheduledTaskTargetRow } from "@/components/session/scheduledTaskTargetResults";

import { showLocale } from "../../src/lib/i18n";
import { ScheduledTaskTargetPicker } from "../../src/ui/scheduled-task-target-picker";
import type { ScheduledTaskTargetResults } from "../../src/ui/scheduled-task-target-picker";
import {
  scheduledTaskTargetPickerStates,
  scheduledTaskTargetEligible,
  scheduledTaskTargetSessions,
} from "../../src/ui/scheduled-task-target-picker.states";
import type { ScheduledTaskTargetPickerState } from "../../src/ui/scheduled-task-target-picker.states";
import { probe } from "../probe";

const queryMatches = new Map([["lint", "ses_d"], ["retry", "ses_orphan"], ["ses_b", "ses_b"]]);

function fixtureResults(state: ScheduledTaskTargetPickerState, value: string, query: string): ScheduledTaskTargetResults {
  const byId = new Map(state.sessions.map((session) => [session.id, session]));
  const toRow = (id: string): ScheduledTaskTargetRow => {
    const session = byId.get(id);
    if (!session) return { id, title: id, subagent: false, parentTitle: null };
    const parent = session.parentID ? byId.get(session.parentID) : undefined;
    return session.parentID
      ? { id, title: session.title, subagent: true, parentTitle: parent?.title ?? null }
      : { id, title: session.title.trim() || id, subagent: false, parentTitle: null };
  };
  const eligible = state.eligibleIds ?? state.sessions.map((session) => session.id);
  const search = query.trim().toLowerCase();
  if (search) {
    const match = queryMatches.get(search);
    return { selected: null, rows: match && eligible.includes(match) ? [toRow(match)] : [], more: false };
  }
  const order = state.id === "target-ordered" ? ["ses_order_c", "ses_order_b", "ses_order_a"] : eligible;
  const listed = order.filter((id) => id !== value);
  const roots = listed.filter((id) => !byId.get(id)?.parentID);
  return {
    selected: value ? toRow(value) : null,
    rows: roots.map(toRow),
    more: roots.length < listed.length,
  };
}

function PickerFrame({ state }: { state: ScheduledTaskTargetPickerState }) {
  const known = scheduledTaskTargetSessions(state);
  const eligible = scheduledTaskTargetEligible(state, known);
  const value = signal(state.value);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <ScheduledTaskTargetPicker
        testID={state.id}
        value={value()}
        eligible={eligible}
        known={known}
        load={state.load}
        isMobile={state.isMobile}
        targetResults={known.length ? (query) => fixtureResults(state, value(), query) : undefined}
        onSelect={(sessionId) => {
          value.set(sessionId);
          probe(`${state.id}:select:${sessionId}`)();
        }}
      />
    </View>
  );
}

export function ScheduledTaskTargetPickerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const localized = host.params.locale === "ar";
  const ready = signal(!localized);
  if (localized) void showLocale("ar").then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? scheduledTaskTargetPickerStates.map((state) => <PickerFrame state={state} />) : null}
    </View>
  );
}
