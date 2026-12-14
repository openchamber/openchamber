import * as React from "react";

import { GitignoredToggleButton } from "@/components/layout/GitignoredToggleButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { gitignoredToggleButtonState } from "../../../src/ui/gitignored-toggle-button.states";

export function GitignoredToggleButtonFixture() {
  const params = new URLSearchParams(location.search);
  const { id, width, direction, locale, props } = gitignoredToggleButtonState(params.get("state") ?? params.get("unit") ?? undefined);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    let current = true;
    setFilesViewShowGitignored(props.showGitignored, { persist: false });
    void useI18nStore.getState().applyProfileLocale(locale).then((applied) => {
      if (current && applied) setReady(true);
    });
    return () => { current = false; };
  }, [locale, props.showGitignored]);

  if (!ready) return null;

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div className="flex w-fit flex-col items-start bg-background px-24 pt-4 pb-16 text-foreground">
          <div
            ref={(frame) => frame?.querySelector("button")?.setAttribute("data-testid", id)}
            data-testid={`${id}-frame`}
            dir={direction}
            className="flex flex-col items-start"
            style={{ width }}
          >
            <GitignoredToggleButton className={props.className} iconClassName={props.iconClassName} />
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
