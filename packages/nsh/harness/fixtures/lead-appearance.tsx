import { cleanup, computed, effect, host, platform, signal, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import type { LeadAvatar } from "@/lib/leadAvatar";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { LeadAppearanceHost } from "../../src/ui/lead-appearance";
import type { LeadAppearanceRequest } from "../../src/ui/lead-appearance";
import { LEAD_FIXTURE_HEIGHT, LEAD_FIXTURE_WIDTH, LEAD_MARK_AT, leadAppearanceHeldSession, leadAppearanceState, leadPickProbe, leadSession, leadWith } from "../../src/ui/lead-appearance.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function LeadAppearanceFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = leadAppearanceState(String(host.params.state ?? host.params.unit ?? ""));
  const { id } = state;
  const language = state.locale ?? "en";
  if (locale() !== language) void showLocale(language);
  const random = Math.random;
  Math.random = () => 0;
  cleanup(() => { Math.random = random; });
  const anchor = signal<ViewRef | null>(null);
  const shown = signal<LeadAvatar | undefined>(state.shownAvatar);
  const open = signal(true);
  const previous = useGlobalSessionsStore.getState().entityById;
  const hold = (session: typeof leadSession) => {
    useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().entityById).set(session.id, session) });
  };
  const held = leadAppearanceHeldSession(state);
  if (held) hold(held);
  cleanup(() => useGlobalSessionsStore.setState({ entityById: previous }));

  const request = computed((): LeadAppearanceRequest | null => {
    const at = anchor();
    if (locale() !== language || !open() || !at || state.request === "none") return null;
    return {
      session: leadSession,
      markAt: LEAD_MARK_AT,
      anchor: state.surface === "unanchored" ? null : { at, side: state.side ?? "bottom" },
      isCurrent: () => state.request !== "stale",
      returnFocus: at,
    };
  });
  effect(() => { anchor()?.focus(); });

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground" style={{ direction: direction() }}>
      <View testID={`${id}-frame`} style={{
        width: (state.surface || state.fail ? windowSize().width : state.width ?? LEAD_FIXTURE_WIDTH) - 32,
        height: (state.surface || state.fail ? windowSize().height : LEAD_FIXTURE_HEIGHT) - 32,
      }}>
        <View
          testID={`${id}-anchor`}
          ref={(ref: ViewRef) => anchor.set(ref)}
          focusable
          role="button"
          accessibilityLabel={t("sessions.leadAppearance.title")}
          onFocus={probe(`${id}:anchor-focus`)}
          onPress={probe(`${id}:anchor-press`)}
          class="h-6 w-24 self-start rounded-md bg-muted"
        />
        <LeadAppearanceHost
          testID={id}
          request={request()}
          isMobile={state.surface === "mobile"}
          onClose={() => {
            probe(`${id}:close`)();
            open.set(false);
          }}
          shownAvatar={shown()}
          pickAvatar={(sessionId, pick, onFailure) => {
            probe(leadPickProbe(id, sessionId, pick.at, pick.avatar))();
            if (state.fail) {
              shown.set(undefined);
              onFailure();
              return;
            }
            hold(leadWith(held ?? leadSession, pick.avatar, pick.at));
            shown.set(undefined);
          }}
        />
        {state.fail ? <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "lead-appearance-error-toast" }} /> : null}
      </View>
    </View>
  );
}
