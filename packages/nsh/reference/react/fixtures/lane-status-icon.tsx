import { LaneStatusIcon } from "@/components/multirun/LaneStatusIcon";
import { PauseClock } from "@/components/ui/pause-clock";
import { formatMessage, I18nProvider, LOCALES } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";

import { laneStatusIconStates } from "../../../src/ui/lane-status-icon.states";
import { Tagger } from "./tag";

const arabic: I18nContextValue = {
  locale: "ar",
  direction: "rtl",
  locales: LOCALES,
  setLocale: () => {},
  t: (key, params) => formatMessage(dict, key, params),
  label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
};

function tag(root: HTMLElement) {
  for (const { id } of laneStatusIconStates) {
    const icon = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    icon?.setAttribute("data-testid", id);
    icon?.firstElementChild?.setAttribute("data-testid", `${id}-glyph`);
  }
}

function Icons() {
  return (
    <>
      <PauseClock paused>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {laneStatusIconStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex" }}>
              <LaneStatusIcon status={props.status} className={props.className} />
            </div>
          ))}
        </div>
      </PauseClock>
      <Tagger apply={tag} />
    </>
  );
}

export function LaneStatusIconFixture() {
  return <I18nContext.Provider value={arabic}><Icons /></I18nContext.Provider>;
}

export function LaneStatusIconEnglishFixture() {
  return <I18nProvider><Icons /></I18nProvider>;
}
