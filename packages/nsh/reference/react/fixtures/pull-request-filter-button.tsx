import * as React from "react";

import { DEFAULT_PULL_REQUEST_FILTER } from "@/components/views/git/pullRequestFilter";
import { PullRequestFilterButton } from "@/components/views/git/PullRequestFilterButton";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { fixtureComparison, pullRequestFilterFrames } from "../../../src/ui/pull-request-filter-button.states";
import { Tag } from "./tag";

type Frame = ReturnType<typeof pullRequestFilterFrames>[number];

function tagPanel(panel: Element, id: string, mobile: boolean, labels: { search: string; clear: string; clearAll: string }) {
  const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${id}-${part}`);
  tag(panel, "panel");
  if (mobile) tag(panel.querySelector("h2 + button"), "close");

  const groupSelector = mobile ? '[role="group"]:not(:has([aria-expanded]))' : '[data-slot="dropdown-menu-radio-group"]';
  const rowSelector = mobile ? "button" : '[role="menuitemradio"]';
  panel.querySelectorAll(groupSelector).forEach((group, groupIndex) => {
    group.querySelectorAll(rowSelector).forEach((row, rowIndex) => tag(row, `group-${groupIndex}-option-${rowIndex}`));
  });

  const disclosure = panel.querySelector('button[aria-expanded]');
  tag(disclosure, "labels");
  const input = [...panel.querySelectorAll("input")].find((element) => element.getAttribute("aria-label") === labels.search);
  tag(input, "labels-search");
  const buttons = [...panel.querySelectorAll(mobile ? "button" : '[role="menuitem"]')];
  tag(buttons.find((button) => button.textContent === labels.clearAll), "clear-all");
  if (!input || !disclosure) return;
  const section = mobile ? disclosure.closest('[role="group"]') : disclosure.parentElement;
  const options = section?.querySelectorAll(mobile ? 'button:not([aria-expanded])' : '[role="option"]');
  for (const option of options ?? []) {
    const name = option.textContent ?? "";
    tag(option, name === labels.clear ? "labels-clear" : `label-${name}`);
  }
}

function FilterFrame({ frame }: { frame: Frame }) {
  const { t } = useI18n();
  const [filter, setFilter] = React.useState(() => ({ ...DEFAULT_PULL_REQUEST_FILTER, ...frame.filter }));
  const [mobileActive, setMobileActive] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    if (!frame.open) return;
    const trigger = root.current?.querySelector<HTMLButtonElement>("button");
    trigger?.focus();
    trigger?.click();
  }, [frame.open]);

  React.useLayoutEffect(() => {
    const container = frame.mobile ? document.getElementById("mobile-overlay-root") : root.current;
    if (!container || (frame.mobile && !mobileActive)) return;
    if (frame.mobile && container.parentElement === document.body) {
      document.getElementById("fixture")?.append(container);
    }
    const apply = () => {
      const panel = container.querySelector(frame.mobile ? '[role="dialog"]' : '[data-slot="dropdown-menu-content"]');
      if (!panel) return;
      tagPanel(panel, frame.id, frame.mobile === true, {
        search: t("references.picker.filter.labels.search"),
        clear: t("references.picker.filter.labels.clear"),
        clearAll: t("session.githubPrPicker.filter.clearAll"),
      });
    };
    const observer = new MutationObserver(apply);
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    apply();
    return () => observer.disconnect();
  }, [frame.id, frame.mobile, mobileActive, t]);

  return (
    <div
      ref={root}
      dir={frame.direction}
      data-testid={`${frame.id}-frame`}
      data-slot="dialog-content"
      style={{ width: frame.width, display: "flex", flexDirection: "column", alignItems: "flex-end" }}
      onClickCapture={frame.mobile ? () => setMobileActive(true) : undefined}
    >
      <Tag id={frame.id}>
        <PullRequestFilterButton
          comparison={fixtureComparison(frame, filter, setFilter)}
          mobile={frame.mobile}
          positionerClassName={frame.positionerClassName}
        />
      </Tag>
    </div>
  );
}

export function PullRequestFilterButtonFixture() {
  const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  const frames = pullRequestFilterFrames(state);
  const locale = frames.length === 1 ? frames[0]?.locale : undefined;
  const [ready, setReady] = React.useState(!locale);
  React.useEffect(() => {
    if (locale) void useI18nStore.getState().setLocale(locale).then(() => setReady(true));
  }, [locale]);

  return (
    <I18nProvider>
      {ready && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {frames.map((frame) => <FilterFrame key={frame.id} frame={frame} />)}
        </div>
      )}
    </I18nProvider>
  );
}
