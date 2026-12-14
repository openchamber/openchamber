import { useCallback, useEffect, useState } from "react";
import type { KeyboardEvent } from "react";

import { SessionSearchInput } from "@/components/session/SessionSearchInput";
import { getIntlLocale, I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { normalizeLocale } from "@/lib/i18n/runtime";

import {
  SESSION_SEARCH_CLEAR_KEY,
  SESSION_SEARCH_EXTERNAL_VALUE,
  SESSION_SEARCH_LIVE_ID,
  SESSION_SEARCH_PLACEHOLDER_KEY,
  sessionSearchInputStates,
} from "../../../src/ui/session-search-input.states";
import { Tag, Tagger } from "./tag";

const ids = [...sessionSearchInputStates.map((state) => state.id), SESSION_SEARCH_LIVE_ID];

function tagParts(root: HTMLElement) {
  for (const id of ids) {
    const field = root.querySelector(`[data-testid="${id}"][data-session-search-input]`);
    if (!field) continue;
    field.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    field.querySelector("button")?.setAttribute("data-testid", `${id}-clear`);
  }
}

function LiveSearch() {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [active, setActive] = useState(true);
  const [mounted, setMounted] = useState(true);
  const lifecycleKey = (event: KeyboardEvent) => {
    if (event.key === "F2") setValue((current) => current === "" ? SESSION_SEARCH_EXTERNAL_VALUE : "");
    else if (event.key === "F3") setActive((current) => !current);
    else if (event.key === "F4") setMounted(false);
    else return;
    event.preventDefault();
  };
  return (
    <div data-testid={`${SESSION_SEARCH_LIVE_ID}-frame`} style={{ width: 320 }} onKeyDown={lifecycleKey}>
      {mounted ? <Tag id={SESSION_SEARCH_LIVE_ID}>
        <SessionSearchInput
          value={value}
          active={active}
          placeholder={t(SESSION_SEARCH_PLACEHOLDER_KEY)}
          clearLabel={t(SESSION_SEARCH_CLEAR_KEY)}
          onSearch={setValue}
          onClose={() => setMounted(false)}
        />
      </Tag> : null}
    </div>
  );
}

function States() {
  const { t, locale } = useI18n();
  const apply = useCallback(tagParts, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {sessionSearchInputStates.map(({ id, width, direction, placeholderKey, clearKey, labelKey, trailingCount, closable, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <Tag id={id}>
            <SessionSearchInput
              {...props}
              placeholder={t(placeholderKey)}
              label={labelKey ? t(labelKey) : undefined}
              clearLabel={t(clearKey ?? SESSION_SEARCH_CLEAR_KEY)}
              trailing={
                trailingCount === undefined ? undefined : (
                  <span
                    data-testid={`${id}-trailing`}
                    className="shrink-0 whitespace-nowrap px-1 typography-micro tabular-nums text-muted-foreground"
                    aria-label={t("sessions.sidebar.header.search.matchCountPlural", { count: trailingCount })}
                  >
                    {new Intl.NumberFormat(getIntlLocale(locale)).format(trailingCount)}
                  </span>
                )
              }
              onSearch={() => undefined}
              onClose={closable ? () => undefined : undefined}
            />
          </Tag>
        </div>
      ))}
      <LiveSearch />
      <Tagger apply={apply} />
    </div>
  );
}

export function SessionSearchInputFixture() {
  useEffect(() => {
    const requestedLocale = new URLSearchParams(location.search).get("locale");
    if (requestedLocale) void useI18nStore.getState().setLocale(normalizeLocale(requestedLocale));
  }, []);
  return (
    <I18nProvider>
      <States />
    </I18nProvider>
  );
}
