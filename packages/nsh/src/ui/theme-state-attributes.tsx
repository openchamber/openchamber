import { computed, effect, lifecycle, signal, untracked } from "nsh";

import { daypartAt, msUntilNextDaypart } from "@/lib/theme/daypart";
import type { Daypart } from "@/lib/theme/daypart";
import type { useSessionTurnActivity } from "@/sync/global-session-status";

export type ThemeState = {
  activity: "idle" | "busy" | "waiting" | "failed";
  agent: string | undefined;
  daypart: Daypart;
};

export type ThemeStateAttributesProps = {
  sessionId?: string | null;
  sessionDirectory?: string | null;
  agentName?: string | null;
  sessionTurnActivity?: ReturnType<typeof useSessionTurnActivity>;
  sessionFailed?: boolean;
  hasBlockingPermissions?: boolean;
  hasBlockingForms?: boolean;
  daypart?: Daypart;
  onThemeStateChange?: (state: ThemeState | undefined) => void;
};

export function ThemeStateAttributes(props: ThemeStateAttributesProps = {}) {
  const daypart = signal(untracked(() => props.daypart ?? daypartAt(new Date().getHours())));
  const activity = computed<ThemeState["activity"]>(() => {
    if (!props.sessionId) return "idle";
    if (props.sessionDirectory && (props.hasBlockingPermissions || props.hasBlockingForms)) return "waiting";
    if (props.sessionTurnActivity) return "busy";
    return props.sessionFailed ? "failed" : "idle";
  });
  const agent = computed(() => props.agentName || undefined);
  const visible = computed(() => lifecycle() !== "background");

  effect(() => {
    const fixed = props.daypart;
    if (fixed !== undefined) {
      daypart.set(fixed);
      return;
    }

    visible();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const now = new Date();
      timer = setTimeout(refresh, msUntilNextDaypart(now) + 1000);
      daypart.set(daypartAt(now.getHours()));
    };
    refresh();
    return () => clearTimeout(timer);
  });

  effect(() => {
    const publish = props.onThemeStateChange;
    if (!publish) return;
    effect(() => {
      const state = { activity: activity(), agent: agent(), daypart: daypart() };
      untracked(() => publish(state));
    });
    return () => untracked(() => publish(undefined));
  });

  return null;
}
