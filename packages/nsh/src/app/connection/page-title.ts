import { effect } from "nsh";

import { useOpenProjectLabel } from "@/components/session/useOpenProjectLabel";

import { setPageTitle } from "../../host/page";
import { webContextWindowOwner } from "../../host/web-context-window";
import { t } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";

export const pageTitle = (project: string | null, panel: string | null): string =>
  [project, panel, "OpenChamber"].filter((part) => part?.trim()).join(" | ");

export function followPageTitle(): void {
  const project = useHook(useOpenProjectLabel);
  const panel = webContextWindowOwner() !== null;
  effect(() => {
    setPageTitle(pageTitle(project(), panel ? t("contextPanel.window.title") : null));
  });
}
