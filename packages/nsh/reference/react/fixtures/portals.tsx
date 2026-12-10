import * as React from "react";

/**
 * Moves what the fixture portals into `document.body` (a tooltip, a select's
 * popup) into `#fixture`, where the unit dump looks for test ids. `#fixture`
 * is not positioned, so a moved popup keeps the page coordinates it was
 * placed at.
 */
export function PortalsInFixture() {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child === fixture || child.tagName === "SCRIPT") continue;
        if (child.querySelector("[data-testid]")) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
