import { useState } from "react";

import { MobileSessionGoalGlyph, MobileSessionPendingBadges, MobileSessionPendingBadgeButtons } from "@/apps/MobileSessionStateBadges";
import { formatMessage, LOCALES } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";
import type { BlockingRequestKind } from "@/sync/session-request-hooks";

import { mobileSessionStateBadgesStates } from "../../../src/ui/mobile-session-state-badges.states";
import { Tag, Tagger } from "./tag";

const i18n: I18nContextValue = {
  locale: "ar",
  direction: "rtl",
  locales: LOCALES,
  setLocale: () => {},
  label: (locale) => formatMessage(arabic, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(arabic, key, params),
};

function tagPendingBadges(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-badge-frame]").forEach((frame) => {
    const id = frame.dataset.testid;
    for (const [kind, icon] of [["permission", "shield"], ["form", "question"]]) {
      const badge = frame.querySelector(`[data-pending-request-badge="${kind}"], span:has(> svg > use[href="#oc-${icon}"])`);
      badge?.setAttribute("data-testid", `${id}-${kind}`);
    }
  });
}

function BadgeFrame({ state }: { state: (typeof mobileSessionStateBadgesStates)[number] }) {
  const { id, width, direction, height } = state;
  const [opened, setOpened] = useState<BlockingRequestKind | null>(null);
  return (
    <div
      data-testid={id}
      data-badge-frame
      dir={direction}
      className="relative flex items-center gap-2.5 px-2"
      style={{ width, height }}
    >
      {state.kind === "goal" ? <Tag id={`${id}-glyph`}><MobileSessionGoalGlyph {...state.props} /></Tag> : null}
      {state.kind === "pending" ? <MobileSessionPendingBadges {...state.props} /> : null}
      {state.kind === "buttons" ? <MobileSessionPendingBadgeButtons onOpen={setOpened} {...state.props} /> : null}
      {opened ? <div data-testid={`${id}-opened-${opened}`} className="absolute size-2 rounded-full bg-status-warning" style={{ insetInlineEnd: 8, top: 14 }} /> : null}
    </div>
  );
}

export function MobileSessionStateBadgesFixture() {
  return (
    <I18nContext.Provider value={i18n}>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tagPendingBadges} />
        {mobileSessionStateBadgesStates.map((state) => <BadgeFrame key={state.id} state={state} />)}
      </div>
    </I18nContext.Provider>
  );
}
