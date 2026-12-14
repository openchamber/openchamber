import { Popover } from "@base-ui/react/popover";
import { useLayoutEffect } from "react";
import type { CSSProperties } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ArchivedWorktreeRow } from "@/components/views/archive/ArchivedWorktreeRow";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { archiveFixtureLocale, archivedWorktreeRowStates } from "../../../src/ui/archived-worktree-row.states";
import { Tagger } from "./tag";

function tagRowsAndTooltip(root: HTMLElement) {
  for (const { id, touch } of archivedWorktreeRowStates) {
    const row = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!row) continue;
    row.setAttribute("data-testid", id);
    const textParent = touch ? row.children[1] : row;
    textParent?.children[touch ? 0 : 1]?.setAttribute("data-testid", `${id}-label`);
    textParent?.children[touch ? 1 : 2]?.setAttribute("data-testid", `${id}-meta`);
    const [restore, remove] = row.querySelectorAll("button");
    restore?.setAttribute("data-testid", `${id}-restore`);
    restore?.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-spinner`);
    remove?.setAttribute("data-testid", `${id}-delete`);
    const tooltip = remove?.getAttribute("aria-describedby");
    if (tooltip) document.getElementById(tooltip)?.setAttribute("data-testid", `${id}-delete-tooltip`);
  }
}

export function ArchivedWorktreeRowFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    const { locale: previous, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: archiveFixtureLocale, dictionary: french });
    return () => useI18nStore.setState({ locale: previous, dictionary });
  }, []);

  if (locale !== archiveFixtureLocale) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <Tagger apply={tagRowsAndTooltip} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
              {archivedWorktreeRowStates.map(({ id, width, direction, archive, busy, touch }) => {
                const style: CSSProperties & { "--oc-ui-start": string } = {
                  width, "--oc-ui-start": direction === "rtl" ? "right" : "left",
                };
                return (
                  <div key={id} dir={direction} data-testid={`${id}-frame`} style={style}>
                    <ArchivedWorktreeRow archive={archive} busy={busy} touch={touch} onRestore={() => undefined} onDelete={() => undefined} />
                  </div>
                );
              })}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
