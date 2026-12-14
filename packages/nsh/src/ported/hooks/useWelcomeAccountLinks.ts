import React from "react";
import type { ViewRef } from "nsh";

export type RouteWelcomeAccountLinks = (open: () => void) => () => void;

export const useWelcomeAccountLinks = (
  enabled: boolean,
  section: React.RefObject<ViewRef | null>,
  routeAccountLinksToWelcome?: RouteWelcomeAccountLinks,
): void => {
  React.useEffect(() => {
    if (!enabled || !routeAccountLinksToWelcome) return;
    return routeAccountLinksToWelcome(() => section.current?.reveal({
      vertical: "end",
      horizontal: "nearest",
      animated: true,
    }));
  }, [enabled, section, routeAccountLinksToWelcome]);
};
